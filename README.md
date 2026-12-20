# Hot Swing

Film a tennis swing, get it analyzed, and duel other players for style points.

Pose detection runs in the browser with MediaPipe Pose Landmarker, so the video
never leaves your device.

## Status

- [x] Upload a clip, detect the player's pose in every frame, draw the skeleton
- [x] Draw a box around the player; the analyzed area follows them through the swing
- [x] Per-frame measurements: elbow angle, knee angle, wrist height, shoulder–hip separation
- [x] Swing speed (top wrist speed) and swing path angle: low to high (topspin), flat, or high to low (slice)
- [x] Uses the clip's real frame rate (up to 120 fps analyzed) and a slow-motion setting for slo-mo clips
- [x] Finds each swing in a clip with several shots; long clips are analyzed in a range you pick
- [x] Set the contact frame by hand; body points the model is unsure about are skipped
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
- Clips up to 30 seconds are analyzed whole; for longer ones, pause before the swing and tap Start here
- If you are small in the frame, draw a box around yourself before analyzing
- Slow motion works well: set Clip speed to match (iPhone slo-mo played at normal speed is usually ¼ or ⅛)

## How it works

| File | What it does |
|---|---|
| `src/pose/poseLandmarker.js` | Loads the MediaPipe pose model |
| `src/pose/frameRate.js` | Measures the video's real frame rate |
| `src/pose/analyzeVideo.js` | Steps through the video frame by frame, crops to the player and detects the pose |
| `src/analysis/angles.js` | Turns body points into joint angles and other measurements |
| `src/analysis/motion.js` | Wrist speed, swing path and swing detection from how the wrist moves between frames |
| `src/analysis/scoring.js` | Summarizes the swing; the style score goes here |
| `src/components/SwingAnalyzer.jsx` | Upload, skeleton overlay and measurement panels |

## Built with

- [React](https://react.dev) and [Vite](https://vite.dev)
- [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) for pose detection
