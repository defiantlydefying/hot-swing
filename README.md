# Hot Swing

Film a tennis swing, get it analyzed, and duel other players for style points.

Pose detection runs in the browser with MediaPipe Pose Landmarker, so the video
never leaves your device.

## Status

- [x] Upload a clip, detect the player's pose in every frame, draw the skeleton
- [x] Draw a box around the player; the analyzed area follows them through the swing
- [x] Per-frame measurements: elbow angle, knee angle, wrist height, shoulder–hip separation
- [x] Swing speed (top wrist speed) and swing path angle: low to high (topspin), flat, or high to low (slice)
- [ ] Style score and feedback
- [ ] Accounts and profiles
- [ ] Feed, duels, ELO and leaderboard

## Run it locally

Requires Node.js 20 or newer.

```bash
git clone <this repo's URL>
cd hot-swing
npm install
npm run dev
```

Open the URL it prints (usually http://localhost:5173).

## Filming tips

- Phone on a tripod or fence, filming from the side
- Your whole body in frame for the whole swing
- Good light, 60fps if your phone can do it
- One swing per clip, under 15 seconds
- If you are small in the frame, draw a box around yourself before analyzing

## How it works

| File | What it does |
|---|---|
| `src/pose/poseLandmarker.js` | Loads the MediaPipe pose model |
| `src/pose/analyzeVideo.js` | Steps through the video frame by frame, crops to the player and detects the pose |
| `src/analysis/angles.js` | Turns body points into joint angles and other measurements |
| `src/analysis/motion.js` | Wrist speed and swing path from how the wrist moves between frames |
| `src/analysis/scoring.js` | Summarizes the swing; the style score goes here |
| `src/components/SwingAnalyzer.jsx` | Upload, skeleton overlay and measurement panels |

## Built with

- [React](https://react.dev) and [Vite](https://vite.dev)
- [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) for pose detection
