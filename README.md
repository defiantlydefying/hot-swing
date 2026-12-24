# Hot Swing

Film a tennis swing, get it analyzed in your browser, and play it as a game with
your team: duels, ranks, a team feed and a daily off-court quiz.

**Live:** [hot-swing.vercel.app](https://hot-swing.vercel.app)

Pose and racket detection run on your device with MediaPipe, so your video is
never uploaded. Gemini writes the commentary from numbers only.

## What it does

### Swing analyzer

- Drop in a clip: every swing in it is found with a quick first pass, then each
  one is tracked frame by frame
- The replay starts once the first four swings are ready (or all of them, in a
  shorter clip) and keeps going while the rest are analyzed
- An arcade-style replay draws your skeleton, racket, swing trail, knee-angle
  rings, swing phases and a burst at contact
- Each swing gets a **style score**, **racket speed**, body turn, leg drive,
  swing path and the stroke it was (forehand, backhand or slice)
- An overall card sums up the clip: average and top racket speed, the best
  swing, consistency, and moves that were left out because they weren't strokes
- Works with slow motion (set Clip speed), distant players (found
  automatically, or use Focus on player) and long clips (pick a 60-second range)
- If part of the body is out of view, the swing is still scored from the parts
  that were measured, and marked as rough

### Team mode

The team side runs on a made-up demo team for now. Your own kudos, comments,
check-ins, duel entries and quiz answers are saved on your device.

- **Feed:** swing posts, kudos, threaded comments, duel results, the weekly
  team recap and the Hot Swing of the Day
- **On court now:** check in when you're hitting; check-ins end after 2 hours
- **Duels:** style, speed or turn duels. Each duel draws a random task of
  three strokes (like forehand, backhand, slice) that both players must film,
  in order. A clip that was already entered in a duel is refused
- **Ranks and profiles:** an ELO ladder with tiers and weekly streaks, and
  profiles with duel records and badges
- **Higher or Lower:** five quick questions a day on anonymous swings from your
  team, playable off court. Each day's round is the same for everyone
- **AI commentary:** Gemini writes the duel commentary, the weekly recap and
  the Hot Swing of the Day caption

## Run it locally

Requires Node.js 22.12+; the project pins 22.22.3 in `.nvmrc`. If you use nvm,
run `nvm use` first.

```bash
git clone https://github.com/defiantlydefying/hot-swing.git
cd hot-swing
npm install
npm run dev
```

Open the URL it prints (usually http://localhost:5173).

Everything works without an API key except the AI commentary, which falls back
to plain recaps. To turn it on, get a key from
[Google AI Studio](https://aistudio.google.com) and put it in a file named
`.env` in the project folder:

```
GEMINI_API_KEY=your-key-here
```

`.env` is gitignored. The key is read only on the server: `npm run dev` runs the
API route itself, and so does `vercel dev`. Never rename it to a `VITE_`
variable, which would put it in the page for every visitor.

```bash
npm test        # analysis, scoring, duels, ELO and AI checks
npm run lint    # oxlint
npm run build   # production build in dist/
```

## Deploying

The site deploys on Vercel: the Vite build is served as static files and
`api/ai.js` becomes a serverless function. Add `GEMINI_API_KEY` under
Project Settings → Environment Variables. The model files in `public/models/`
are cached for a year (see `vercel.json`).

## How the numbers work

### Style score

An experimental score out of 100 for groundstrokes, built from measurements
that research ties to better strokes:

| Part | Points | Full points |
|---|---|---|
| Body turn | 30 | Shoulders rotating at 750°/s or faster (none below 200°/s) |
| Leg drive | 25 | Knees straightening at 400°/s or faster (none below 100°/s) |
| Swing path | 25 | Hand moving low to high at +15° to +40° through contact |
| Contact in front | 20 | Hand at least 1 torso length ahead of the hips at contact (none below 0.3) |

Slices are scored on a high-to-low path instead (−35° to −10°). Forehand or
backhand comes from which way the shoulders turned into the shot.

A part only counts when it was tracked in at least half of the swing. Missing
parts never count as zero: the measured parts are scaled up to 100 and the score
is marked rough. With less than 50 points' worth measured, or unreliable
tracking of the player and hitting arm, there is no score.

These are game rules, not validated coaching standards. Camera angle affects the
measurements, so compare clips filmed from the same spot.

### Racket speed

EfficientDet-Lite0 finds the racket near contact. The speed is how fast a point
0.47 m along the racket from the hand (about the sweet spot) moves through
contact, scaled from the player's torso length. It is measured in the picture,
so it is most accurate from the side, and it is not ball speed. When the racket
can't be followed through contact, hand speed is shown instead.

### Moves that aren't strokes

In a clip with three or more swings, a move whose hand speed or body turn is
below half of the clip's typical swing is left out of the overall score (shadow
swings, bounces, walking back).

### Duels

The task is drawn when a duel is created and both players film the same
strokes in order. To stop one good clip being reused, each entered clip is saved
as a pose fingerprint: for every stroke, five joint-angle and hand-position
curves around contact. A new entry is refused when at least 3 strokes, and 60% of
them, match an earlier clip. The duel is decided on the mode's stat and settled
with ELO (K = 32).

### AI commentary

`api/ai.js` takes only numbers (scores, speeds, angles), checks each one, and
builds the prompt on the server, so nothing a visitor types reaches Gemini.
Players are sent as placeholders like `{A}` and the names are filled back in on
the page. Answers are cached by Vercel and in the browser, and the hand-written
text shows if Gemini is busy. It uses `gemini-2.5-flash`, falling back to
`gemini-2.5-flash-lite`.

## Filming tips

- Phone on a tripod or fence, filming from the side, about hip height
- Your whole body in frame for the whole swing
- Good light, 60 fps if your phone can do it
- Clips with several swings are fine
- For slow motion, set Clip speed to match (iPhone slo-mo is usually ¼ or ⅛)

## Project layout

| Path | What it does |
|---|---|
| `src/Landing.jsx` | Landing page with the analyzer, how it works, team mode and FAQ |
| `src/App.jsx`, `src/router.js` | Hash routing between the landing page and the app (`#/app/<page>`) |
| `src/components/SwingAnalyzer.jsx` | Upload, replay, overall card and swing panels |
| `src/components/analyzedPlayback.js` | Holds the replay until swings are ready, buffers and resumes |
| `src/components/arcadeOverlay.js`, `motionTrail.js` | The replay HUD, racket line and swing trail |
| `src/pose/analyzeSwings.js` | Finds swings with a quick pass, then analyzes each one in full |
| `src/pose/analyzeVideo.js` | Runs pose (and racket) detection through the video |
| `src/pose/playerFocus.js` | Finds distant players by searching zoomed regions |
| `src/pose/poseLandmarker.js`, `racketDetector.js` | Load the MediaPipe models |
| `src/pose/frameRate.js`, `hiddenVideo.js` | Real frame rate, and a hidden video for analysis |
| `src/analysis/angles.js`, `motion.js`, `technique.js` | Joint angles, swing detection, path, body turn, leg drive, contact |
| `src/analysis/racket.js` | Racket speed |
| `src/analysis/scoring.js` | Per-swing summaries, style score and the session score |
| `src/analysis/fingerprint.js` | Pose fingerprints for spotting a reused duel clip |
| `src/social/` | Team mode: store, demo data, duels, ELO, Higher or Lower and pages |
| `src/social/ai.js` | Asks `/api/ai` for texts and fills in names |
| `api/ai.js`, `api/_ai.js` | Serverless Gemini route: validation, prompts, model fallback |
| `public/models/` | Pose and racket models, served from the site |
| `tests/` | `node --test` suites |

## Not done yet

- Accounts and real teams: the team side uses demo data, and your activity is
  saved only on your device
- In-app recording for duels

## Built with

- [React](https://react.dev) and [Vite](https://vite.dev)
- [MediaPipe](https://ai.google.dev/edge/mediapipe) Pose Landmarker and Object
  Detector (EfficientDet-Lite0) for pose and racket detection
- [Gemini API](https://ai.google.dev/gemini-api) for commentary and recaps
- [Vercel](https://vercel.com) for hosting and the serverless API route
