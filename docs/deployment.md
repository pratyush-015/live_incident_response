# Deployment notes

[Public training room](https://relay-response-pd-7016.pastelraspberry32.chatgpt.site)

The landing page is public. Start a new room when evaluating. Share a guest link from the Invite button. Use fictional inputs only. The hosted service uses storage and compute provided by Sites. It requires no third-party API key. Limits and availability depend on the hosting account.

## Why there are two adapters

The original simulator runs continuously. Its control server, Socket.IO publisher and backend fit a local Node process. The hosted Worker runs in response to requests. To keep a shareable demo without a separately billed service, `hosted/generate.mjs` runs the pinned simulator for 140 half-second steps. Each room has its own clock into the resulting 70-second loop. Drone 1 takes off and lands. Aircraft telemetry is synchronized to that clock, while the short camera clips loop independently.

The public room handles real contributions from connected browsers. The Worker validates actions with the same domain rules as the local server. A D1 batch commits a version-checked room update and corresponding event inserts. A conflicting writer rereads and retries. The live API filters message audiences. A separate secret is needed for a closed review. Hosted snapshots and disconnect detection are request driven. No viewer means no new flight snapshots.

The demo has no public controls for mutations, simulator faults or Groq. These are local capabilities. Run the tests against the supplied local lab for the full assignment.

## Rebuild

From the root, after `npm ci` and `npm run setup`, run `npm run build:hosted`. It generates the flight and short WebM clips from the starter, bundles the client and Worker, then exercises the Worker against a temporary SQLite-backed D1 interface. Generated assets live under `hosted/` and are ignored by Git. The first build of both modes needs internet access to download the pinned kit.

For a separate deployment on an existing Workers account, create a D1 database with binding `DB`. Apply `hosted/drizzle/0000_rooms.sql` to that database. Use the generated `hosted/dist/server/index.js` as the module Worker. The example `wrangler.json` contains a placeholder database ID. Replace it with your binding details in the deployment environment. Keep all secrets out of browser files. The supplied public instance is already deployed. No redeployment is required to demonstrate it.

## Verify an instance you own

```sh
node tests/deployed.mjs https://relay-response-pd-7016.pastelraspberry32.chatgpt.site
node tests/journey.mjs https://relay-response-pd-7016.pastelraspberry32.chatgpt.site
```

These create and close synthetic incidents. The first checks room isolation, media access, duplicate writes, acknowledgement and closure over HTTP. The second uses two real browser contexts and checks a shared area, a manually placed responder, a frame from the second aircraft and the read-only record. The desktop path uses Chromium and the phone path uses Chromium device emulation. Prefer a current browser with WebM support for the hosted clips.

## Boundaries

- Credential possession grants access. Identity and agency affiliation are self-declared. The local SQLite log has database triggers against edits and writes after closure. The hosted version prevents edits and late writes in its application API. Database administrators remain trusted.
- Incident data persists, including locations, targeted reports and images. Losing an owner or reviewer link has no self-service recovery. A disconnected device can retain information it has already received until it reconnects. Closing blocks new authorised reads and writes.
- Local flight snapshots are sampled around every 2 s while viewed and every 30 s after a minute without viewers. The public demo samples on eligible polls around every 2.4 s or longer. This is a reconstruction of the recorded observations. Continuous raw video and every intermediate sensor packet are outside the record.
- The local process supports one server per SQLite database. The hosted room has a 60-person cap and a bounded state document. The demo does not provide operational authentication, guaranteed availability, a retention policy or guaranteed delivery. Keep it for training and evaluation.
- The base map is a bundled fictional site plan. The opt-in street layer requests tiles from OpenStreetMap with attribution. The adapter accepts unknown fields in subscribed topics. For brand-new simulator topics, set the local `EXTRA_TOPICS` list.
- Repeated playback frames can fool a progressing clock. Original starter WHEP viewers need network access to the media host. The portable adapter covers the freeze and video switch scenarios without testing WebRTC transport itself.
