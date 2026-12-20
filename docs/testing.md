# How I check Relay

The failure I care about most is a perfectly ordinary-looking screen that tells someone the wrong thing. A successful POST says very little about the position on a phone. The observer needs a second source of information.

## Reproduce the runs

Use the setup commands in the README first. The automated comparison owns a disposable simulator. Stop other local processes using ports 3121, 4000, 4100 or 4199. On Linux machines missing Chromium libraries use `npx playwright install --with-deps chromium`. If the system Chromium differs from the Playwright build, `CHROME_PATH` can select an executable.

| Command | Runs against | What to expect |
| --- | --- | --- |
| `npm test` | Model and temporary SQLite database | Boundary times, validation, scoped access, 64 duplicate delivery schedules and restart checks |
| `npm run bench` | Private lab on 3144 | Interactive window. Choose any combination and click Run. Close to exit |
| `npm run demo` | Private lab on 3121 | Baseline then map and camera defects together |
| `npm run prove` | Private lab on 3121 | Baseline then six individual defects. Nonzero exit on any mismatch |
| `npm run check` | An already running local Node server and its disposable starter | Same 17 observations each time. A failing check returns exit code 1 |
| `npm run explore` | Running app on 3000 | Four viewers. Vary the sender, recipient set, disconnect or reload, then verify private delivery and closed review |
| `npm run soak` | Running app on 3000 | Six independent contexts for 15 minutes by default. One rotating sender every ten seconds |
| `node tests/journey.mjs http://127.0.0.1:3000` | Any Relay instance you own | Owner and phone join, share position, area and decoded frame, close and find the area in review |
| `node tests/deployed.mjs http://127.0.0.1:3000` | Any Relay instance you own | Synthetic room, media ticket, retry, receipt of an ACK, permissions and closure |

Only use `check` against a disposable local simulator. It resets aircraft and controls network and video faults. The public site has no such controls. `ROOM_URL` selects the app for check, explore and soak. `USERS` and `MINUTES` size the soak. `SEED` and `ROUNDS` change the exploration, with defaults 623 and 10. Set `SHOW=1` to watch Chromium when running the individual observer.

For manual switching, run `npm run lab` in one terminal. In another, run `npm run mutate -- map camera` and then `npm run check`. Restore with `npm run mutate -- clean`. Reload open clients after changing switches. The lab module reads a file on the host, never a query parameter from the web. Standard startup ignores it.

## What stays independent

`tests/prove.mjs` and `tests/bench.mjs` select the product variant. `tests/observe.mjs` never imports the switch table, reads the active file or uses the variant in its decision. The matrix controller waits for the observer process to finish before matching failed checks with the intended effect. A missing report, interrupted journey or failed clean run cannot count as detection.

The observer sets up one owner, a phone crew and a medical participant. It compares behaviour at several boundaries.

- **L1** checks the complete flow, reachability, target size and viewport fit. A double click must still result in one roster entry. This is a structural visual check with screenshots for inspection. Colour and overall visual quality still need human judgement.
- **L2** compares a marker’s screen offset from the incident with a ground distance derived from simulator coordinates. It uses the visible scale, with 15 m allowed for rendering and sampling variation in this stationary fixture. Video checks compare time, decoded dimensions and a 12 × 8 colour sample. A different clip needs mean channel change above 4 in this kit. Telemetry compares the visible battery with the control API and checks an added nested field.
- **L3** checks propagation, privacy on screen and in the response, reload, denial of unauthorised actions, dropped replies, queued messages, offline warning, recovery and immutable review. A receipt establishes app delivery. Only an explicit acknowledgement counts as a response. The test also checks keyboard focus, the actual hit target and four named axe rules in the composer.

The simulator starts with seed 42. The observer resets it, starts video and injects a total socket message drop and a video freeze. It expects a stale value, then a recovery. It separately refuses socket connections for five seconds. Healthy handling of a fault passes. The camera and battery switches deliberately lie about freshness, which must fail.

## A negative check needs a stopping point

A message might be in transit when a bystander checks for it. In `explore`, the sender publishes a numbered public checkpoint after a targeted message is visible to the sender. Only after every viewer has received that later checkpoint does the test inspect the earlier report. It expects one copy for the sender and each intended recipient and zero everywhere else. It then checks that review contains the whole set. The seed and generated actions are recorded in `sequence.json`.

## Evidence and limits

Each standalone run produces `index.html`, `observations.json`, screenshots and local Playwright traces. Use `npx playwright show-trace path/to/browser-0.zip` to inspect a trace privately. Traces can contain session headers, room URLs and screenshots. Do not commit them. The shareable evidence bundle omits these traces. It uses synthetic users and contains the clean comparison, six single defects, a paired run, timings and additional checks.

The comparison does not certify field readiness. Chromium device emulation cannot reproduce a hot phone, background location limits or genuine radio loss. The video test catches stopped playback. Repeated identical images with advancing presentation times need a stronger source signal. An accessible composer is only one part of accessibility. A short load run is a useful regression check, with longer sessions still needed.
