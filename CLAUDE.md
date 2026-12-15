# Rules for agents working in this repo

- **Every browser you start must be silent.** The game plays the race engineer's voice, music and engine sound out loud on the developer's machine.
  - Start Chrome with both `--mute-audio` and `--disable-speech-api`. The engineer's voice uses the Web Speech API. On macOS the system speech engine speaks it, and `--mute-audio` does not stop that. `--disable-speech-api` removes `speechSynthesis`, and the game then shows the radio subtitles without speaking them.
  - Playwright tests get both switches from `launchOptions` in `playwright.config.ts`. Do not remove them. A second browser in a test should spread `launchOptions`, like `tests/support/rival-browser.ts`.
  - Any other script that launches Chrome must pass `args: ["--mute-audio", "--disable-speech-api"]`. This includes tools, one-off debug or screenshot scripts and scratch files.
  - `rules/muted-browsers.yml` fails `pnpm run lint` when a launch in the repo is missing either switch. Scripts outside the repo are not checked, so add the switches yourself.

## Pull requests

- **Title:** a few words, at most 40 characters. Name the change, not the details. Examples: `Circuit leaderboards`, `Slipstream and dirty air`, `Notices below the mirror`.
- **Description: pictures first, very little text.**
  - Show every change a player can see with screenshots or a short GIF of the running game at 1920×1080. Use `before | after` side by side when something changed, and a single shot when it is new. Use a GIF for anything that moves (scrolling, animation, driving).
  - Give each picture a caption of one short line at most.
  - Use text only for what a picture cannot show, such as which rule applies, a database migration or a risk. Write at most five short bullets in total. Do not explain how the code works, and do not paste test logs. One line saying what was tested is enough.
  - If nothing on screen changed, write only those few bullets.
- **Where pictures live:** commit them under `docs/<topic>/`, as JPEG for stills and GIF for motion. Link them with `https://raw.githubusercontent.com/prayanshchh/revracers/<commit sha>/docs/<topic>/<file>` so they show in the PR.
- Capture in a muted browser: `--mute-audio` and `--disable-speech-api`.
