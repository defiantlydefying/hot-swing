import { FilesetResolver, PoseLandmarker } from '@mediapipe/tasks-vision'

// Keep this version in sync with @mediapipe/tasks-vision in package.json.
const WASM_URL = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.4.0/wasm'

// "full" is a good balance of speed and accuracy. The file is served from
// this site (public/models) so browsers keep it between visits. It comes from
// https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/latest/pose_landmarker_full.task
// (Apache 2.0). "lite" was tested too: barely faster, and it lost the legs.
const MODEL_URL = '/models/pose_landmarker_full.task'

const landmarkers = new Map()

async function create(delegate, runningMode) {
  const fileset = await FilesetResolver.forVisionTasks(WASM_URL)
  return PoseLandmarker.createFromOptions(fileset, {
    baseOptions: { modelAssetPath: MODEL_URL, delegate },
    runningMode,
    numPoses: 1,
  })
}

// Cache one instance per mode. VIDEO is warmed when the page opens; IMAGE is
// loaded only for player acquisition so tile searches do not disturb temporal
// tracking. Both try the GPU first and fall back to the CPU.
export function getPoseLandmarker(runningMode = 'VIDEO') {
  if (!landmarkers.has(runningMode)) {
    const promise = create('GPU', runningMode).catch(() => create('CPU', runningMode))
    landmarkers.set(runningMode, promise)
    promise.catch(() => {
      landmarkers.delete(runningMode)
    })
  }
  return landmarkers.get(runningMode)
}
