import assert from 'node:assert/strict'
import { test } from 'node:test'
import { focusFromLandmarks, locatePlayer, mapCropLandmarks, playerBounds, playerSearchCrops, squareCrop } from '../src/pose/playerFocus.js'

function person(cx, top, height) {
  const points = Array.from({ length: 33 }, () => ({ x: cx, y: top, visibility: 0 }))
  for (const [index, x, y] of [[0,0,0], [11,-.12,.2], [12,.12,.2], [13,-.2,.4], [14,.2,.4], [15,-.3,.5], [16,.3,.5], [23,-.1,.55], [24,.1,.55], [25,-.12,.78], [26,.12,.78], [27,-.14,1], [28,.14,1]]) {
    points[index] = { x: cx + x * height, y: top + y * height, visibility: 0.95 }
  }
  return points
}

test('search tiles cover wide and portrait footage and stay inside the source', () => {
  for (const [width, height] of [[1920,1080], [1080,1920]]) {
    const tiles = playerSearchCrops(width, height)
    for (const tile of tiles) {
      assert.ok(tile.x >= 0 && tile.y >= 0)
      assert.ok(tile.x + tile.w <= width + 1e-6 && tile.y + tile.h <= height + 1e-6)
    }
    for (let x = 0; x <= width; x += width / 20) {
      for (let y = 0; y <= height; y += height / 20) {
        assert.ok(tiles.some((tile) => x >= tile.x && x <= tile.x + tile.w && y >= tile.y && y <= tile.y + tile.h))
      }
    }
  }
})

test('crop coordinates map back into the original replay without losing visibility', () => {
  const [point] = mapCropLandmarks([{ x: .5, y: .5, visibility: .97 }], { x:600, y:200, w:600, h:600 }, 1920,1080)
  assert.equal(point.x, 900 / 1920)
  assert.equal(point.y, 500 / 1080)
  assert.equal(point.visibility, .97)
})

test('automatic focus enlarges a distant player with room around the body', () => {
  const landmarks = person(.38,.35,.2)
  const crop = focusFromLandmarks(landmarks,1920,1080)
  const bounds = playerBounds(landmarks,1920,1080)
  assert.ok(crop.w < 1080)
  assert.ok(crop.x <= bounds.x && crop.x + crop.w >= bounds.x + bounds.w)
  assert.ok(crop.y <= bounds.y && crop.y + crop.h >= bounds.y + bounds.h)
  assert.deepEqual(squareCrop(0,0,300,1920,1080), { x:0,y:0,w:300,h:300 })
})

test('missing or low-confidence torsos cannot produce a player crop', () => {
  assert.equal(focusFromLandmarks(null,1920,1080), null)
  const landmarks = person(.38,.35,.2)
  for (const index of [11,12]) landmarks[index].visibility = .1
  assert.equal(focusFromLandmarks(landmarks,1920,1080), null)
})

function fixture(people) {
  const video = { videoWidth:1920, videoHeight:1080 }
  let crop = null
  const canvas = { width:512, height:512, getContext: () => ({ drawImage(_video,x,y,w,h) { crop = {x,y,w,h} } }) }
  const model = { detect(source) {
    if (source === video) return { landmarks:[] }
    for (const global of people) {
      const local = global.map((p) => ({ ...p, x:(p.x*1920-crop.x)/crop.w, y:(p.y*1080-crop.y)/crop.h }))
      if (playerBounds(local,crop.w,crop.h)) return { landmarks:[local] }
    }
    return { landmarks:[] }
  } }
  return { video, model, canvas }
}

test('tiled acquisition finds the foreground player when the full frame misses them', () => {
  const { video,model,canvas } = fixture([person(.68,.3,.07),person(.38,.35,.2)])
  const crop = locatePlayer(video,model,canvas)
  assert.ok(Math.abs(crop.x+crop.w/2 - .38*1920) < 100)
  assert.ok(crop.w < 1080)
})

test('reacquisition does not jump to a distant opponent or fabricate an empty pose', () => {
  const { video,model,canvas } = fixture([person(.75,.3,.08)])
  assert.equal(locatePlayer(video,model,canvas,undefined,{x:500,y:300,w:350,h:350}),null)
  const empty = fixture([])
  assert.equal(locatePlayer(empty.video,empty.model,empty.canvas),null)
  const abort = new AbortController(); abort.abort()
  assert.throws(() => locatePlayer(video,model,canvas,abort.signal), { name:'AbortError' })
})
