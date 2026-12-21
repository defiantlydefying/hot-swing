import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'

// Keep this version in sync with @mediapipe/tasks-vision in package.json.
const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm'

// "full" is a good balance of speed and accuracy. The file is served from
// this site (public/models) so browsers keep it between visits. It comes from
// https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task
// (Apache 2.0). "lite" was tested too: barely faster, and it lost the legs.
const MODEL_URL = '/models/pose_landmarker_full.task'

let landmarkerPromise = null

async function create(delegate) {
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL)
  return PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode: 'VIDEO',
    numPoses: 1,
  })
}

// Loads the model once and reuses it. Tries the GPU first and falls back
// to the CPU on devices where the GPU delegate is not available.
export function getPoseLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = create('GPU').catch(() => create('CPU'))
    landmarkerPromise.catch(() => {
      landmarkerPromise = null
    })
  }
  return landmarkerPromise
}
