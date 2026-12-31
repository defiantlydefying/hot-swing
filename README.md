# Hot Swing

**See your swing. Feel the heat.**

Hot Swing turns tennis practice into a game for high school teams. Film your
swing on your phone, get an instant breakdown of your technique, then take it to
your team with duels, ranks and a live team feed.

**[Try Hot Swing →](https://hot-swing.vercel.app)**

---

## Analyze every swing

Drop in a clip from practice and Hot Swing finds every swing in it, then replays
each one with your skeleton, racket and swing trail drawn over the video, arcade
style.

Every swing gets:

- **Style score** out of 100, with a breakdown of what earned the points
- **Racket speed** at contact, in mph
- **Body turn** and **leg drive**, the power that comes from your core and legs
- **Swing path**, so you can see topspin, flat or slice at a glance
- **Stroke type**: forehand, backhand or slice, picked up automatically
- **One thing to work on**, in plain words

The session card sums up the whole clip: your average and top racket speed, your
best swing and how consistent you were. Your replay starts as soon as the first
swings are ready, so there's no waiting for a long clip to finish.

Hot Swing works with slow-motion video, long practice clips and players filmed
from far away.

## Play it with your team

- **Duels:** challenge a teammate to a style or speed duel. Every duel
  draws a random set of three strokes that both players have to film, so it's
  a fresh challenge each time. Hot Swing recognizes a clip that has already been
  entered, so you can't reuse your best swing. Winners climb the ladder.
- **Team ranks:** an ELO ladder for your team, with tiers from Rookie all the
  way to Hot Swing.
- **Profiles and badges:** your duel record, weekly streak and badges like Heat
  Check, Leg Day and Giant Killer.
- **Team feed:** post your swings, give kudos and talk it over in comment
  threads.
- **On court now:** check in when you're hitting so your team knows who's out
  there.
- **Higher or Lower:** off court today? Play five quick calls on anonymous swings
  from your team, with a new round every day.
- **AI commentary:** every duel gets a commentator's recap, your team gets a
  weekly roundup, and the day's best swing gets its own caption.

## Private by design

- **Your video never leaves your phone.** Pose and racket tracking run right in
  your browser. Nothing is uploaded.
- **The AI only sees numbers.** Commentary is written from scores, speeds and
  angles, never from your video, and never with anyone's name.
- **Higher or Lower is anonymous.** Swings are shown without names, so nobody is
  put on the spot.

## How scoring works

The style score is built from four things that research links to better
groundstrokes:

| Part | Points | What earns them |
|---|---|---|
| Body turn | 30 | A fast rotation of the shoulders into the shot |
| Leg drive | 25 | Pushing up through the legs as you swing forward |
| Swing path | 25 | A low-to-high swing through contact (high to low on a slice) |
| Contact in front | 20 | Meeting the ball well out in front of your body |

If part of your body is out of view, say your legs are behind the net, Hot
Swing scores the parts it could see and marks the score as rough instead of
leaving it blank.

**Racket speed** is how fast your racket's sweet spot is moving at contact.
It's not ball speed, and it reads best when you're filmed from the side.

Moves that aren't strokes, like a shadow swing or a ball bounce, are spotted
and left out of your session score.

The style score is a game, not an official coaching rating. Camera angle
changes the numbers, so compare clips filmed from the same spot.

## Get the best results

- Prop your phone on a fence, bag or tripod, filming from the side at about hip
  height
- Keep your whole body in frame for the whole swing
- Film in good light, at 60 fps if your phone can
- Filming in slow motion? Set Clip speed to match (iPhone slo-mo is usually ¼ or
  ⅛)

## Coming soon

- **Team accounts:** sign up with your real team. For now, team mode runs on a
  demo team you can try right away, and your activity is saved on your device.
- **Record in the app:** film duel entries straight from Hot Swing.

## Mobile and saved sessions

Completed session summaries save automatically in **Profile → Saved sessions**.
Posts, duel results and ratings persist on this device. Switching app tabs
preserves the active analysis and pauses the replay when you leave Analyze.
Source videos and full replays are kept only until the app is refreshed or closed.

The website can be installed from your phone's browser, and Capacitor projects
are included for iOS and Android. Use `npm run mobile:sync` to build and copy the
app, then `npm run mobile:ios` or `npm run mobile:android` to open its native IDE.
The appropriate IDE and SDK must be installed to run a simulator or phone build.

See [mobile setup and demo guide](docs/mobile-and-demo.md) for installation,
offline behavior, API configuration, native testing, and a two-minute demo script.

## Powered by

- [MediaPipe](https://ai.google.dev/edge/mediapipe) for on-device pose and
  racket tracking
- [Gemini](https://ai.google.dev/gemini-api) for duel commentary and team recaps
- [React](https://react.dev), [Vite](https://vite.dev) and
  [Vercel](https://vercel.com)
