# Hot Swing

Film a tennis swing, get it analyzed, and duel other players for style points.

Pose detection runs in the browser with MediaPipe Pose Landmarker, so the video
never leaves your device.

## Status

- [x] Upload a clip, detect the player's pose in every frame, draw the skeleton
- [x] Draw a box around the player; the analyzed area follows them through the swing
- [x] Automatically locate distant players using overlapping zoomed regions; track the player while keeping the original wide replay
- [x] Per-frame measurements: elbow angle, knee angle, wrist height, shoulder–hip separation
- [x] Swing speed (top wrist speed) and swing path angle: low to high (topspin), flat, or high to low (slice)
- [x] Uses the clip's real frame rate (up to 120 fps analyzed) and a slow-motion setting for slo-mo clips
- [x] Finds each swing in a clip with several shots, then analyzes only those moments in full; results appear swing by swing
- [x] Long clips (over 60 seconds) are searched in a range you pick
- [x] Set the contact frame by hand; body points the model is unsure about are skipped
- [x] Experimental groundstroke style score with a points breakdown and swing feedback; withheld when tracking is weak
- [x] Arcade replay with joint callouts, knee-angle rings, swing phases and a contact/peak-speed burst
- [x] Automatic swing search, slow-motion-aware sampling and cached search results for reanalysis
- [x] Streaming annotated replay: starts after four ready swings, buffers at unfinished sections and resumes as analysis completes
- [ ] Accounts and profiles
- [ ] Feed, duels, ELO and leaderboard

## Run it locally

Requires Node.js 22.12+; the project pins 22.22.3 in `.nvmrc`.
If you use nvm, run `nvm use` before installing dependencies or starting Vite.

```bash
git clone <this repo's URL>
cd hot-swing
npm install
npm run dev
```

Open the URL it prints (usually http://localhost:5173).

Run `npm test` for analysis lifecycle and scoring regression checks, `npm run lint`
for linting, and `npm run build` for a production build.

## Style score

The experimental score uses transparent game rules for groundstrokes: knee bend
(35 points), shoulder–hip separation (35), and wrist height after contact (30).
The UI explains the thresholds. These are not validated coaching standards or a
skill rating; slice and other shot types may score lower. Camera angle affects
the measurements, so compare clips filmed from the same position.

A total appears only when a swing is detected, the player and hitting arm are
tracked reliably, each scoring measurement has at least 70% coverage, and the
clip includes at least 0.15 real-time seconds after contact. Missing data is never
treated as zero or rescaled into a full score. Setting contact manually updates
the finish measurement and score.

## Filming tips

- Phone on a tripod or fence, filming from the side
- Your whole body in frame for the whole swing
- Good light, 60fps if your phone can do it
- Clips with several swings work: each swing is found and analyzed on its own
- Clips up to 60 seconds are searched whole; for longer ones, use the static frame preview in Clip settings and tap Start at playhead
- Distant players are located automatically; use Focus on player in Clip settings if the wrong player is selected
- Slow motion works well: set Clip speed to match (iPhone slo-mo played at normal speed is usually ¼ or ⅛)

## Simple controls and replay

The main flow is **Choose clip → Analyze swing**. Clip settings holds handedness,
slow-motion correction, player focus and (for long clips) the selected range.
Measurements, contact correction and score breakdown stay collapsed until opened.

Swing search chooses its own sampling: six pose samples per real-action second
first, with an automatic ten-sample retry if no swing is found. Slow-motion clips
need proportionally fewer samples per video second. Both passes can be cached for
reanalysis, and playback can accelerate when decoding and inference keep up.
Each found swing is still measured at full detail.

For distant match footage, a separate image-mode pose detector searches overlapping
regions at two zoom levels and chooses a confident foreground player. The video
tracker then follows a crop around that player. Cropped landmark coordinates are
mapped back onto the original video, so the replay keeps the full court in view.
Full-detail swing analysis reuses the tracked search crop. Manual focus overrides
automatic acquisition. If tracking is lost, reacquisition stays near the previous
player rather than switching to a distant opponent.

Fences, occluded legs and low-detail footage can still make individual measurements
unreliable. Finding a swing does not guarantee enough data for a style score.

The visible clip is paused until four completed swings are ready (or until analysis
finishes for a shorter clip), then the annotated replay starts automatically.
Remaining swings are analyzed on a hidden video while replay continues. The player
skips idle gaps, pauses at the last analyzed frame if it catches up, and resumes
after four more swings are ready. If it catches up again, the refill cushion
grows to six and then eight swings. Finishing analysis releases any smaller final
batch immediately. A manual pause prevents automatic resume. Seeking is
limited to ready swings. Source video and overlays are composited into one visible
canvas, which holds its last annotated frame while buffering. Browser autoplay
restrictions can require pressing Play once.

Before analysis, long clips can be scrubbed as paused frames in Clip settings to
choose a range; raw playback stays locked.

Replay emphasizes a bright wrist trajectory showing the last 0.65 seconds of real
action. Trails break across untrusted tracking and use a bounded drawing budget.
Fixed corner panels show whole-swing stats (deepest knee bend, max body turn and
peak wrist speed); their positions and values stay constant within each swing.
Only the phase indicator changes during playback. Fine knee-angle and contact
rings remain attached to the body. Detailed current-frame values stay in the
measurements section.

## How it works

| File | What it does |
|---|---|
| `src/pose/poseLandmarker.js` | Loads the MediaPipe pose model as soon as the page opens |
| `src/pose/playerFocus.js` | Searches zoomed regions for distant players and maps their crop coordinates back to the source |
| `public/models/` | The pose model file, served from this site so browsers keep it |
| `src/pose/frameRate.js` | Measures the video's real frame rate |
| `src/pose/analyzeSwings.js` | Finds the swings with a quick first pass, then analyzes each one frame by frame |
| `src/pose/analyzeVideo.js` | Plays through the video, crops to the player and detects the pose in each frame |
| `src/pose/hiddenVideo.js` | An invisible copy of the video for analysis, so the visible one stays free to watch |
| `src/analysis/angles.js` | Turns body points into joint angles and other measurements |
| `src/analysis/motion.js` | Wrist speed, swing path and swing detection from how the wrist moves between frames |
| `src/analysis/scoring.js` | Summarizes each swing and calculates the experimental style score |
| `src/components/arcadeOverlay.js` | Draws the fixed HUD, knee rings and replay phases |
| `src/components/analyzedPlayback.js` | Gates playback to completed swings, buffers and resumes the replay |
| `src/components/SwingAnalyzer.jsx` | Upload, skeleton overlay and measurement panels |

## Built with

- [React](https://react.dev) and [Vite](https://vite.dev)
- [MediaPipe Pose Landmarker](https://ai.google.dev/edge/mediapipe/solutions/vision/pose_landmarker) for pose detection
