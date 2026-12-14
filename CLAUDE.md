# Rules for agents working in this repo

- **Every browser you start must be silent.** The game plays the race engineer's voice, music and engine sound out loud on the developer's machine.
  - Start Chrome with both `--mute-audio` and `--disable-speech-api`. The engineer's voice uses the Web Speech API. On macOS the system speech engine speaks it, and `--mute-audio` does not stop that. `--disable-speech-api` removes `speechSynthesis`, and the game then shows the radio subtitles without speaking them.
  - Playwright tests get both switches from `launchOptions` in `playwright.config.ts`. Do not remove them. A second browser in a test should spread `launchOptions`, like `tests/support/rival-browser.ts`.
  - Any other script that launches Chrome must pass `args: ["--mute-audio", "--disable-speech-api"]`. This includes tools, one-off debug or screenshot scripts and scratch files.
  - `rules/muted-browsers.yml` fails `pnpm run lint` when a launch in the repo is missing either switch. Scripts outside the repo are not checked, so add the switches yourself.
