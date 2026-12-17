# Measuring changes to loading and rendering

There are two different waits. The game needs enough files to draw the first frame and let you drive. It can then fetch sharper textures and prepare the next race while you play. Moving work past the first frame would improve the stopwatch without saving any data. Measure both.

## Results on a cold browser

These measurements compare the deployed source at `37a98153` with the optimized build. Both were run locally on the same Apple M5, using Chrome 159 at 1440 × 900. Each timing is the median of three runs with a fresh browser and 75 ms of simulated latency. Driving School uses a new player at 10 Mbps. Each race uses an onboarded player at 60 Mbps, going straight to a stock race with the intro off.

| Course         |    Time to drive (s) |      Total data (MB) | Resource requests | Worker asset requests |
| -------------- | -------------------: | -------------------: | ----------------: | --------------------: |
| Driving School |   4.08 → 3.59 (−12%) | 187.8 → 108.4 (−42%) |          183 → 79 |               38 → 11 |
| Hill Country   | 24.15 → 17.36 (−28%) | 183.9 → 105.1 (−43%) |          162 → 64 |                35 → 8 |
| Neon Boulevard |   9.87 → 7.50 (−24%) |  193.6 → 54.5 (−72%) |          163 → 45 |                35 → 3 |
| Dune Bay       |   10.23 → 9.28 (−9%) |  183.9 → 47.5 (−74%) |          162 → 50 |                35 → 4 |

Each cell shows the original value followed by the updated value. Time starts at navigation and ends when the game sets `data-drive-status` to `running`. A separate unthrottled pass counts completed same-origin resource entries until downloads settle. It includes background work such as the next race during school and the video at Neon Boulevard. Bytes count encoded response bodies in decimal MB. The initial HTML navigation, protocol overhead and bytes sent by the client are excluded. A resource can finish just before or just after the first frame.

By the time the player could drive in Driving School, completed downloads fell from 4.55 MB to 3.51 MB. The rest of the school total includes preparation for Hill Country. In a separate hub check with Data Saver turned on in both builds, the game prepared one team preview instead of eleven. By 1.7 seconds after the full-size car appeared, downloads fell from 160.2 MB to 28.4 MB. The full-size car and its reflection were still present.

### Why fewer files arrive

- The build used to include parts of the Hill Country model that the game replaced at runtime. [`apps/client/hill-model.ts`](../apps/client/hill-model.ts) removes those parts before packing, and checks identical JPEGs before the game reuses them. The compressed road fell from 68.78 MB to 21.75 MB. Some textures now travel separately, so use the whole-race totals above to compare downloads.
- [`asset-groups.ts`](../apps/client/asset-groups.ts) combines files used together. In [`src/game/packed-files.ts`](../apps/client/src/game/packed-files.ts), each part becomes readable as the bytes arrive. The game can prepare a model before its paint finishes downloading. The individual files remain available if the group fails. Changing one member invalidates the group, so full-size player cars and optional upgrades stay separate.
- The pavement has a repeatable grain pattern. The build stores the difference between the original and the generated pattern in a lossless image. The player downloads a 0.68 MB tile instead of 1.72 MB, and a background thread adds the grain back. The build checks the round trip byte for byte, and the original PNG remains available if decoding fails.
- The game [reads saved high-resolution asphalt](../apps/client/src/game/training-ground.ts) immediately when available. On an empty cache the first surface still upgrades while you play. A fully dark race skips unused daylight sky files. The hub [prepares the selected event](../apps/client/src/game/warm-cache.ts) and leaves the other tracks for later. Changing tracks may require a download. Data Saver skips speculative downloads while keeping the selected race's graphics.

### Requests that reach Cloudflare

On the first visit after updating, the browser checks whether it already has each bundle’s original files. It joins them and checks the result against the content hash in the filename before saving it. A missing or damaged member falls back to the network. In a browser warmed on the previous release, loading Hill Country followed by Neon Boulevard reused all 56 files. That saved another 9.8 MB compared with downloading the three new bundles. These update savings are separate from the cold-browser results.

These are counts of asset URLs matched by `run_worker_first` in [`wrangler.jsonc`](../wrangler.jsonc) (`.glb`, `.hdr`, `.bin`). They exclude API calls and internal reads. [Cloudflare bills Worker invocations separately from static assets](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/). Actual spend depends on the plan, player traffic and cache hits. The local benchmark measures neither production CDN latency nor a bill.

A first lap that also sets a personal best used to send three writes. The browser keeps an [outgoing queue](../apps/client/src/game/race-log.ts), called the outbox, so it can retry a completed lap if the connection drops. It combines the session, lap and best in one request to `/api/sessions/:id/laps/:lap/record`. It keeps the individual entries until acknowledged, retries temporary failures and can replay the original calls against an older server. The API still checks ownership. The database can now check who owns a session and insert the lap [in a single query](../apps/api/src/store.ts). Saving a lap and retrying the same request produces one lap.

Successive lap times along the track usually change by similar amounts. [`apps/trace-codec.ts`](../apps/trace-codec.ts) transmits differences in their binary representation only when that saves bytes. The [engine test](../tests/engine/lap-transfer.test.ts) records a flying lap at 60 Hz on each track. The personal-best JSON fell from 29,284 to 13,132 bytes on Hill Country, from 33,143 to 14,851 on Neon Boulevard and from 29,019 to 13,029 on Dune Bay. Every saved timing bit survived the round trip. These figures cover the best-lap payload before HTTP compression. They vary with the lap. A private browser cache can revalidate a saved best and receive a 304 response without the trace body. This still makes a request.

The [phone controller](../apps/client/src/pad-updates.ts) sends changed inputs immediately, repeats them briefly in case a packet is lost, then sends a heartbeat. Ten seconds of unchanged input at 60 Hz produced 126 packets instead of 600. Steering is still full precision. These packets travel directly between devices after pairing, so the saving affects the local link. In a separate local phone simulation the 95th percentile of network delay was 4.04 ms for WebKit and 0.31 ms for Chrome. Real phones and Wi-Fi networks can differ.

## Rendering

The CPU decides which parts of the track the camera could see. Sending all of them to the GPU every frame wastes work. [`world-culler.ts`](../apps/client/src/game/world-culler.ts) groups nearby triangles so it can reject whole areas, keep large opaque meshes in GPU memory and draw just the ranges a camera needs. Mirrors still see scenery behind the car. Shadows use their own visibility checks. The game also skips inactive debris work. To place trackside objects, it first rules out distant buildings with a simple rectangle check. It reuses nearby road points across queries in the same patch of ground. Spectator outlines are calculated at build time, avoiding a per-race scan of the crowd image.

Rival cars draw all their wheels in a few instanced batches. Shadow maps skip cars that cannot cast into them, and nearby trackside casters are merged. The rear-view mirror draws from a list of what can appear behind the car. See-through double-sided ground marks draw once instead of twice. Scenery that never moves skips the renderer's per-frame refresh, and values shared by every object upload once per render instead of once per object.

| Course         | Index entries (millions) | Buffer writes (kB) | Indexed draws |
| -------------- | -----------------------: | -----------------: | ------------: |
| Hill Country   |       7.55 → 5.34 (−29%) |   346 → 164 (−53%) |     318 → 267 |
| Neon Boulevard |       5.37 → 2.43 (−55%) |    395 → 95 (−76%) |      98 → 138 |
| Dune Bay       |       4.87 → 3.39 (−30%) |   283 → 247 (−13%) |     164 → 181 |

Each cell compares `main` at `8e3e0a63` with this branch. The camera follows the same 240-frame path on each circuit. Index entries count submitted geometry, including instances, across indexed draws. Buffer writes count the bytes passed to WebGPU's `writeBuffer`. Drawing smaller regions can increase the draw count. These counts do not predict a proportional change in frame rate. Lighting, pixels, synchronization and display refresh also matter.

### Frame rate

The frame rate was measured on a MacBook Pro with an Apple M5 and a 120 Hz screen. Chrome ran the race in a maximised window of 1512 × 862 points, and both builds drew 2419 × 1379 pixels. Physics stopped 14 seconds after the start, so every run drew the same frame. Each run counted frames for 20 seconds, in the order `main`, this branch, this branch, `main`. The GPU was busy for the whole of every run, so the rate follows the GPU work per frame.

| Course               | `main` (fps) | This branch (fps) |
| -------------------- | -----------: | ----------------: |
| Hill Country, dry    |   79.5, 79.5 |      100.6, 101.6 |
| Dune Bay, heavy rain |   70.5, 71.1 |        85.3, 85.1 |

### Image checks

The 239 retained geometry arrays in the Hill Country model matched the previous build byte for byte. The reconstructed pavement matched every original RGBA pixel at GPU upload.

Each comparison ran `main` and this branch in headless Chrome at 1512 × 862, with the HUD shown. Both drew the same frames:

- Physics and shader time advanced exactly 1/60 s per frame.
- Every place in the code that draws random numbers got its own seeded sequence, so rain and spray repeat.
- The rear-view mirror redrew on the same frame of its four-frame cycle. This branch redraws it one frame earlier in that cycle, at the same rate.

| Course and weather   | Camera     | Time | Pixels changed | Changed by more than 4/255 | Largest change (of 255) |
| -------------------- | ---------- | ---: | -------------: | -------------------------: | ----------------------: |
| Hill Country, dry    | Near chase |  4 s |         0.065% |                     0.003% |                      47 |
| Hill Country, dry    | Near chase | 14 s |         0.178% |                     0.007% |                      55 |
| Hill Country, dry    | Far chase  |  4 s |         0.069% |                     0.004% |                      41 |
| Hill Country, dry    | Far chase  | 14 s |         0.190% |                     0.004% |                      52 |
| Neon Boulevard       | Near chase |  4 s |         0.084% |                     0.002% |                      41 |
| Neon Boulevard       | Near chase | 14 s |         0.084% |                     0.012% |                     178 |
| Dune Bay, heavy rain | Near chase |  4 s |         0.262% |                     0.001% |                      23 |
| Dune Bay, heavy rain | Near chase | 14 s |         0.756% |                     0.006% |                      24 |

Running `main` against itself changed no pixel by more than 1/255, in dry weather or in rain.

Almost every changed pixel differs by 1/255, where the same maths now runs in a different order: rain streaks, rival wheels and the mirror. The larger changes are single pixels of spectators in distant grandstands and one-pixel-wide edges. On Neon Boulevard, 399 pairs of pavement spectators stand on exactly the same spot in the crowd data. Their sprites overlap exactly, so rounding decides which one shows, on `main` as well. These checks found two real changes, both fixed before the results above. Every rival car showed one car's rear-light state, and a packed road texture moved the asphalt by 1/255.

## Repeat the measurements

Use the normal development setup with the full Git LFS assets, Emscripten and Chrome with WebGPU. To compare revisions, keep the first revision's built `apps/client/dist` in a separate directory before rebuilding. Use the same version of the script for both builds. Run on an otherwise idle machine.

```sh
pnpm run build
pnpm exec vitest run tests/engine/lap-transfer.test.ts
pnpm exec node tools/measure-game.mjs --mode=load --runs=3
pnpm exec node tools/measure-game.mjs --mode=bytes
pnpm exec node tools/measure-game.mjs --mode=frames
```

Add `--dist=path/to/other/dist` for a saved build, or append a course such as `neon-boulevard` to limit the run. Frame sampling skips school. The script uses a temporary local database, serves the build's precompressed assets and estimates text and WebAssembly delivery with Brotli quality 5. Chrome runs muted with speech synthesis disabled. Each output line is one JSON record. Use `readyMs` from load mode and `total` from bytes mode. `atStart` counts completed resources only.
