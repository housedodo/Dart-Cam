# Dart-Cam

A web app that watches a dartboard through a phone camera and keeps the score.
Everything runs on the phone; no video leaves it and there is no server-side part.

## Features
- 1 to 8 players
- X01 (101 to 1001; straight/double in; straight/master/double out), Cricket
  (standard and cut-throat), Around the Clock, Count-Up; legs and sets
- Automatic dart detection, turn change when the darts are pulled
- Tap-to-correct, undo, miss/bounce-out, checkout suggestions, spoken scores
- Four alternative looks under ☰ → Look
- Statistics (3-dart and first-9 average, 100+/140+/180, checkout %, marks per
  round, grouping and more), heatmap per player, CSV export

## Run it
Phones only allow camera access over HTTPS.

- **Any static HTTPS host** (GitHub Pages, Cloudflare Pages, Netlify): upload the
  repository as is. There is no build step.
- **On your own Wi-Fi:** `npm run start -- --https` (needs Node 20+ and openssl),
  open the printed address on the phone and accept the certificate warning.

## Set up the camera
1. Fix the phone on a tripod. It must not move; the whole board must be visible.
2. Put it somewhat off to one side or below the throwing line, roughly 20 to 45
   degrees from straight on. Head-on, a dart looks like a dot and its tip cannot
   be located. It must be out of the line of fire.
3. Light the board evenly. Avoid moving shadows and flickering light.
4. Press **Start camera** and tap the four calibration points. Drag them until
   the blue lines sit on the wires.
5. With an empty board, press **Start tracking**.

## Limits
One camera cannot always see where a dart enters. Expect mistakes when darts
are tightly grouped or one hides another, and near wires. Check the three dart
boxes before pulling the darts; tap a wrong one, then tap the right spot on the
drawn board. Detection has been tested only on synthetic images, not on a real board.

## Develop
    npm test            # unit tests
    npm run test:e2e    # full app in Chromium with a simulated camera (needs Playwright)
