# Rules for agents working in this repo

- **Every browser you start must be silent.** The game plays the race engineer's voice, music and engine sound out loud on the developer's machine.
  - Start Chrome with both `--mute-audio` and `--disable-speech-api`. The engineer's voice uses the Web Speech API. On macOS the system speech engine speaks it, and `--mute-audio` does not stop that. `--disable-speech-api` removes `speechSynthesis`, and the game then shows the radio subtitles without speaking them.
  - Playwright tests get both switches from `launchOptions` in `playwright.config.ts`. Do not remove them. A second browser in a test should spread `launchOptions`, like `tests/support/rival-browser.ts`.
  - Any other script that launches Chrome must pass `args: ["--mute-audio", "--disable-speech-api"]`. This includes tools, one-off debug or screenshot scripts and scratch files.
  - `rules/muted-browsers.yml` fails `pnpm run lint` when a launch in the repo is missing either switch. Scripts outside the repo are not checked, so add the switches yourself.

## Circuit pictures and films follow the circuit

When a change alters how a circuit looks (buildings, lights, track, scenery, sky or cars), the same pull request updates every picture and film of that circuit, so the menus always show the circuit as it is in the game.

- **Check each of these:**
  - World map card: `content/tracks/<track>/show/hero*` and `thumb.webp`.
  - Loading film: `content/tracks/<track>/show/reel*`.
  - Weather pictures: `content/tracks/<track>/menu/`.
  - Opening film with all circuits: `apps/client/public/loading/reel*`.
  - README pictures: `docs/readme/`.
  - Race intro: it plays live from `apps/client/src/game/buildup-scenes.ts`, so check that its cameras show the change.
- **Show the change, not only film it again.** If no camera points at the new thing, move a shot in `tools/showcase/shots/` or in `buildup-scenes.ts` until it is clearly in the picture. The world map card must show the circuit's best-known sight.
- **Film with the repo's tool:**
  - `node tools/showcase/film.mjs --track <track>` films the map card and the loading film.
  - `node tools/showcase/film.mjs --montage --readme` then remakes the opening film and README pictures from the footage in `build/showcase`. They use shots of every circuit; film missing ones first with `--footage --track <other> --only <shots>`.
  - `node tools/showcase/film.mjs --track <track> --conditions` takes the 36 weather pictures.
- **Look at the results before you commit.** Put before and after pictures in the pull request.
- If a change cannot be seen in any of them, say so in one bullet of the pull request.

## Pull requests

- **Title:** a few words, at most 40 characters. Name the change, not the details. Examples: `Circuit leaderboards`, `Slipstream and dirty air`, `Notices below the mirror`.
- **Description: pictures first, very little text.**
  - Show every change a player can see with screenshots or a short GIF of the running game at 1920×1080. Use `before | after` side by side when something changed, and a single shot when it is new. Use a GIF for anything that moves (scrolling, animation, driving).
  - Give each picture a caption of one short line at most.
  - Use text only for what a picture cannot show, such as which rule applies, a database migration or a risk. Write at most five short bullets in total. Do not explain how the code works, and do not paste test logs. One line saying what was tested is enough.
  - If nothing on screen changed, write only those few bullets.
- **Where pictures live:** commit them under `docs/<topic>/`, as JPEG for stills and GIF for motion. Link them with `https://raw.githubusercontent.com/prayanshchh/revracers/<commit sha>/docs/<topic>/<file>` so they show in the PR.
- Capture in a muted browser: `--mute-audio` and `--disable-speech-api`.
