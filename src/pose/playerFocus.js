const TORSO = [11, 12, 23, 24]
const BODY = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]
const visible = (p) => p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
  (p.visibility ?? 1) >= 0.5 && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1

export function squareCrop(cx, cy, side, width, height) {
  const size = Math.min(side, width, height)
  return {
    x: Math.min(Math.max(cx - size / 2, 0), width - size),
    y: Math.min(Math.max(cy - size / 2, 0), height - size),
    w: size, h: size,
  }
}

export function mapCropLandmarks(landmarks, crop, width, height) {
  if (!crop) return landmarks
  return landmarks.map((p) => ({ ...p,
    x: (crop.x + p.x * crop.w) / width,
    y: (crop.y + p.y * crop.h) / height,
  }))
}

export function playerBounds(landmarks, width, height) {
  if (!landmarks) return null
  const torso = TORSO.map((i) => landmarks[i]).filter(visible)
  // Avoid treating a fence, stray wrist or a pose guessed beyond a crop edge
  // as a player. Acquisition needs a confidently detected torso.
  if (torso.length < 3) return null
  const points = BODY.map((i) => landmarks[i]).filter(visible)
  const xs = points.map((p) => p.x * width)
  const ys = points.map((p) => p.y * height)
  const left = Math.min(...xs), right = Math.max(...xs)
  const top = Math.min(...ys), bottom = Math.max(...ys)
  const shoulder = [11, 12].map((i) => landmarks[i]).filter(visible)
  const hip = [23, 24].map((i) => landmarks[i]).filter(visible)
  if (!shoulder.length || !hip.length) return null
  const avg = (items, key) => items.reduce((sum, p) => sum + p[key], 0) / items.length
  const torsoLength = Math.hypot((avg(shoulder, 'x') - avg(hip, 'x')) * width,
    (avg(shoulder, 'y') - avg(hip, 'y')) * height)
  if (torsoLength < 5 || bottom - top < 20) return null
  return { x: left, y: top, w: right - left, h: bottom - top, torsoLength,
    confidence: torso.reduce((sum, p) => sum + (p.visibility ?? 1), 0) / torso.length }
}

export function focusFromLandmarks(landmarks, width, height) {
  const bounds = playerBounds(landmarks, width, height)
  if (!bounds) return null
  const size = Math.max(bounds.h * 1.8, bounds.w * 1.6, bounds.torsoLength * 5, Math.min(width, height) * 0.2)
  return squareCrop(bounds.x + bounds.w / 2, bounds.y + bounds.h / 2, size, width, height)
}

export function playerSearchCrops(width, height) {
  const crops = []
  for (const zoom of [0.6, 0.4]) {
    const size = Math.min(width, height) * zoom
    // Overlapping tiles, center first. This covers a player anywhere in the
    // frame without assuming a particular court orientation or camera angle.
    const columns = Math.max(1, Math.ceil((width - size) / (size * 0.65)) + 1)
    const rows = Math.max(1, Math.ceil((height - size) / (size * 0.65)) + 1)
    const tiles = []
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < columns; x++) {
        tiles.push({ x: columns === 1 ? 0 : x * (width - size) / (columns - 1),
          y: rows === 1 ? 0 : y * (height - size) / (rows - 1), w: size, h: size })
      }
    }
    tiles.sort((a, b) => Math.hypot(a.x + size / 2 - width / 2, a.y + size / 2 - height * 0.45) -
      Math.hypot(b.x + size / 2 - width / 2, b.y + size / 2 - height * 0.45))
    crops.push(...tiles)
  }
  return crops
}

// IMAGE mode is intentional: trying unrelated crops in VIDEO mode carries
// tracking state from one region into the next and can miss a visible person.
export function locatePlayer(video, model, canvas, signal, hint = null) {
  const width = video.videoWidth, height = video.videoHeight
  let best = null
  const evaluate = (crop) => {
    signal?.throwIfAborted()
    let source = video
    if (crop) {
      canvas.getContext('2d').drawImage(video, crop.x, crop.y, crop.w, crop.h, 0, 0, canvas.width, canvas.height)
      source = canvas
    }
    const result = model.detect(source)
    const local = result.landmarks[0]
    if (!playerBounds(local, crop?.w ?? width, crop?.h ?? height)) return
    const landmarks = mapCropLandmarks(local, crop, width, height)
    const bounds = playerBounds(landmarks, width, height)
    if (!bounds) return
    // Prefer the larger foreground player over an opponent or bystander.
    // During reacquisition, keep candidates close to the tracked player.
    const centerX = bounds.x + bounds.w / 2, centerY = bounds.y + bounds.h / 2
    const distance = hint ? Math.hypot(centerX - hint.x - hint.w / 2, centerY - hint.y - hint.h / 2) / hint.w : 0
    if (hint && distance > 0.75) return
    const score = bounds.h * bounds.confidence / (1 + distance * 2)
    if (!best || score > best.score) best = { score, bounds, landmarks,
      crop: focusFromLandmarks(landmarks, width, height) }
  }
  if (hint) evaluate(hint)
  else evaluate(null)
  if (best?.bounds.h >= height * 0.35) return best.crop
  const tiles = playerSearchCrops(width, height)
  for (const crop of tiles) {
    // Smaller tiles are a fallback only; keep the normal acquisition bounded.
    if (best && crop.w < Math.min(width, height) * 0.5) break
    evaluate(crop)
  }
  return best?.crop ?? null
}
