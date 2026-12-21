/**
 * A muted, invisible copy of the video at `url`, ready to seek. Analysis
 * works on this copy so the visible video stays free to watch.
 *
 * It sits on the page (1 pixel, see-through) because some browsers only
 * decode or report frames for videos that are on the page. Call the
 * returned dispose() when done.
 */
export async function loadHiddenVideo(url) {
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  video.style.cssText =
    'position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none'
  document.body.appendChild(video)

  const dispose = () => {
    video.removeAttribute('src')
    video.load()
    video.remove()
  }

  try {
    await new Promise((resolve, reject) => {
      video.addEventListener('loadeddata', resolve, { once: true })
      video.addEventListener('error', () => reject(new Error('Could not load the video')), {
        once: true,
      })
      video.src = url
    })
  } catch (err) {
    dispose()
    throw err
  }
  return { video, dispose }
}
