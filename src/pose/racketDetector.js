import { FilesetResolver, ObjectDetector } from '@mediapipe/tasks-vision'

// Keep this version in sync with @mediapipe/tasks-vision in package.json.
const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm'

// EfficientDet-Lite0 (float16), trained on COCO, which has a "tennis racket"
// class. Served from this site like the pose model. It comes from
// https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/float16/latest/efficientdet_lite0.tflite
// (Apache 2.0). Tested against Lite2: it found the racket near contact just
// as often (87% vs 88% of frames) at a third of the size. The int8 version
// found it far less often (48%).
const MODEL_URL = '/models/efficientdet_lite0.tflite'

// Near contact the racket is a motion blur, so the detector's confidence
// drops; boxes this confident are still almost always the racket.
export const MIN_RACKET_SCORE = 0.1

let detector = null

async function create() {
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL)
  return ObjectDetector.createFromOptions(fileset, {
    // The CPU, so it never competes with the pose model for the GPU: it runs
    // only on the few frames around contact, where it is fast enough.
    baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
    runningMode: 'IMAGE',
    categoryAllowlist: ['tennis racket'],
    scoreThreshold: MIN_RACKET_SCORE,
    maxResults: 3,
  })
}

// One shared detector.
export function getRacketDetector() {
  if (!detector) {
    detector = create()
    detector.catch(() => {
      detector = null
    })
  }
  return detector
}
