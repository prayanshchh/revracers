# Rules for agents working in this repo

## Pull requests

- **Title:** a few words, at most 40 characters. Name the change, not the details. Examples: `Circuit leaderboards`, `Slipstream and dirty air`, `Notices below the mirror`.
- **Description: pictures first, very little text.**
  - Show every change a player can see with screenshots or a short GIF of the running game at 1920×1080. Use `before | after` side by side when something changed, and a single shot when it is new. Use a GIF for anything that moves (scrolling, animation, driving).
  - Give each picture a caption of one short line at most.
  - Use text only for what a picture cannot show, such as which rule applies, a database migration or a risk. Write at most five short bullets in total. Do not explain how the code works, and do not paste test logs. One line saying what was tested is enough.
  - If nothing on screen changed, write only those few bullets.
- **Where pictures live:** commit them under `docs/<topic>/`, as JPEG for stills and GIF for motion. Link them with `https://raw.githubusercontent.com/prayanshchh/revracers/<commit sha>/docs/<topic>/<file>` so they show in the PR.
- Capture in a muted browser: `--mute-audio` and `--disable-speech-api`.
