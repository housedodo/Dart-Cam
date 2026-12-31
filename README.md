# Dart-Cam

A web app that watches a dartboard through a phone camera and keeps the score.
Scoring runs on the phone and no video leaves it. There is no server of its own.
The optional second screen connects browser to browser; the public PeerJS
service is used only to introduce the two devices (on some networks its relay
also carries the encrypted scores).

## Features
- 1 to 8 players
- X01 (101 to 1001; straight/double in; straight/master/double out), Cricket
  (standard and cut-throat), Around the Clock, Count-Up; legs and sets
- Automatic dart detection, turn change when the darts are pulled
- Keypad entry and correction (0 = miss/bounce-out), undo, checkout suggestions, spoken scores
- Live scoreboard on a second phone or tablet (☰ → Second screen, scan the QR code)
- Statistics (3-dart and first-9 average, 100+/140+/180, checkout %, marks per
  round, grouping and more), heatmap per player, CSV export

## Run it
Phones only allow camera access over HTTPS.

- **Any static HTTPS host** (GitHub Pages, Cloudflare Pages, Netlify): upload the
  repository as is. There is no build step.
- **On your own Wi-Fi:** `npm run start -- --https` (needs Node 20+ and openssl),
  open the printed address on the phone and accept the certificate warning.

## Use it offline
Open the app once with internet and wait until ☰ says **Ready to use offline**.
After that it starts and scores without a connection. Adding it to the home
screen (Share → Add to Home Screen on iPhone, menu → Install app on Android)
opens it like any other app. On iPhone the home screen app keeps its own match
history, so add it before you start collecting statistics. The second screen is
the one feature that needs internet.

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
boxes before pulling the darts; tap a wrong one, then choose the right score on
the keypad. Detection has been tested only on synthetic images, not on a real board.

## Develop
    npm test            # unit tests
    npm run test:e2e    # full app in Chromium with a simulated camera (needs Playwright)
