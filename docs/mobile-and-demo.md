# Phone app and hackathon demo

Hot Swing now has one React app with three ways to use it: the website,
an installable web app, and Capacitor projects for iOS and Android. Keep the
website link in your hackathon submission so judges can try it immediately.
A simulator is a way to demonstrate the native package, not a replacement
for the website.

## What saves

- Completed analysis summaries appear under Profile → Saved sessions, even
  without posting them. The 50 latest summaries are kept on this device.
- Feed posts, comments, kudos, duel results, ratings and entered-clip records
  survive refresh. These are local demo-team changes, not shared accounts.
- Navigating between app tabs keeps your selected clip, analysis job and
  replay in memory. Leaving Analyze pauses the visible replay; analysis can
  continue. If it finishes while hidden, playback waits until you return.
- Refreshing or closing the app discards the selected video and full replay
  frames. Choose the original clip again to replay/re-analyze. Videos are
  never saved to localStorage or uploaded.
- Clearing website/app data removes saved activity. Browser, installed web
  app and native app storage may be separate; there is no cross-device sync.
- If storage is blocked or full, an in-app notice explains that activity
  cannot survive refresh. Earlier saved data stays intact if a write fails.

## Install the web app

Deploy the normal website build to your HTTPS site. Open Profile for the
installation button (where supported) or instructions. On iPhone, use Safari
→ Share → Add to Home Screen. On Android, use the browser's Install app or
Add to Home screen option. Installed launches open directly in Analyze.

The shell is cached for offline use after a successful online visit. Tracking
models and WASM cache on first use, so complete an online analysis before
trying offline. Storage eviction can remove these caches. AI commentary needs
an internet connection and falls back to the existing local commentary.
Updates wait for the Profile → Update and reload button; they do not reload
the app in the middle of a clip. A reload discards any in-memory replay.

Test the production website locally:

```sh
npm install
npm run build
npm run preview
```

The service worker is deliberately disabled in the Vite development server
and native builds. A phone's `localhost` refers to the phone; use the deployed
HTTPS URL when installing on a real phone.

## Run the native app

Capacitor 8 is used because it supports this project's Node 22 environment.
The checked-in `ios/` and `android/` projects use `app.hotswing.tennis` as
the provisional bundle/application identifier. Change it before a store
release if your account needs a different identifier.

```sh
# Build current UI and copy it, both models and WASM into both native projects:
npm run mobile:sync

# Build, sync, and open a native IDE:
npm run mobile:ios
npm run mobile:android
```

For iOS, install full Xcode, complete its first-launch setup, and install an
iOS Simulator runtime. Select an iPhone simulator in Xcode and press Run.
This project uses Swift Package Manager, so CocoaPods is not required.
Running on your own iPhone also requires selecting your signing team.

For Android, install Android Studio, its recommended JDK, Android SDK 36 and
an emulator system image. Open Device Manager, create/start a virtual phone,
then run the app. These SDKs and IDEs were not installed on the development
machine when the wrapper was created, so native compilation and simulator
playback still need to be verified there.

The wrapper loads bundled assets, not a remote website or a development
server. Tracking runs locally; AI requests use Capacitor's native HTTP bridge
to `https://hot-swing.vercel.app/api/ai`. To use another deployed backend,
set `VITE_API_ORIGIN=https://your-site.example` when running `mobile:sync`.
This is a public API origin, never a Gemini secret. `GEMINI_API_KEY` belongs
only on the backend. Copying `dist/` does not package Vercel server functions.

The current app selects existing video clips. Direct camera recording is
still future work. There are no new blanket camera or photo-library
permissions. Verify video selection, MOV/HEVC decoding, orientation changes,
tracking speed and app background/resume on a real phone before presenting.
Native projects are scaffolds until that check passes, not store submissions.

Official setup guides:
[Capacitor 8 environment](https://capacitorjs.com/docs/v8/getting-started/environment-setup),
[iOS](https://capacitorjs.com/docs/v8/ios),
[Android](https://capacitorjs.com/docs/v8/android),
[web installation](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable).

## Two-minute demo

1. **0:00–0:15 — the problem.** “Tennis practice gives you video, but it is
   hard to see what to improve. Hot Swing turns that clip into feedback and
   a challenge you can bring to your team.”
2. **0:15–1:05 — the core experience.** Pick a short, rehearsed clip. Show
   analysis, the animated trail and callouts, then the score and one tip.
   If you edit out processing time, label the cut “Analysis time shortened.”
3. **1:05–1:35 — the loop.** Post the score or answer a duel whose three-stroke
   task matches a prepared clip. Show the feed or rating outcome. Explain
   that the team is seeded demo data and changes are saved on this device.
4. **1:35–2:00 — why it matters.** Show Saved sessions after reopening the
   app. Explain on-device video processing and how competition brings
   players back to practice. Share the website link or a QR code.

Use a real phone screen recording when possible. A simulator screen
recording is fine once the native build is tested; a responsive browser
recording should be described as the mobile web app. Focus on the working
flow rather than spending the demo installing the app or explaining IDEs.

Keep a backup recording of a successful analysis and a copy of the original
clip. Test once from a cold start (including model load), once offline after
warming the models, and once after refreshing a completed session. Present
speeds as estimates and the style score as the game's feedback, not a
validated coaching measurement. Follow the hackathon's actual video length
and submission requirements if they differ from this suggested script.
