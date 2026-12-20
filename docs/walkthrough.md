# Relay · narration guide

The screen track lasts 4 minutes 30 seconds. These are rehearsal notes. Adapt the explanation to your own decisions, including the help you used. Run the bench yourself and check the results before recording. The assignment requires your own voice.

1. Save Relay-screen.mp4 and Record-your-voice.html together. Open the HTML file in desktop Chrome or Edge, then choose the MP4. If your browser blocks local files, run `npm run narrate` from the source directory and open the printed localhost address. Keep that tab in front and allow microphone access when ready.
2. Use Record with microphone. The prompts change as the video plays. Only the screen track and your microphone are recorded. Save the result, watch it through and check the sound. If your browser doesn’t support capture, use OBS to record the MP4 window and your microphone at the same time.
3. Upload the narrated file to an unlisted video or Drive link with viewer access. Open the link in a signed-out window and check that it plays without requesting permission. Do not submit the silent track.

## 0:00  One place to point

I’m Pratyush Deoghare. Imagine a fire crew reporting a leak near tank three. The pilot sees four tanks, and the crew can’t see the drone feed. In Relay, they open the same map. A responder can pin the exact tank and attach a field report to it.

## 0:24  How the build was organised

The assignment encourages coding agents. Codex helped implement Relay in stages. First came incident access and the event record, then the map and media, then a separate browser observer. One useful mistake surfaced on mobile. An oversized panel clipped controls, but the page reported zero overflow. That led to a check on the bounds of each button.

## 0:49  Where state lives

The local server runs the FlytBase starter simulator. A Socket.IO adapter collects telemetry from the selected aircraft. Relay assigns a sequence number to each incident event in SQLite. Browsers request changes after their last cursor. When a phone retries a message, it reuses the operation ID. Even if the first response was lost after a commit, the server returns the original event number.

## 1:16  When the picture freezes

Watch the camera and battery separately. Drone two adds a nested cell health field, and the renderer discovers it at runtime. Now the simulator freezes the picture. The battery keeps updating. The camera ages from live to delayed at three seconds, then stale at eight. It needs a new decoded frame to recover. A healthy network connection alone can’t prove that the image is current.

## 1:44  What a receipt means

A frame can become a time-stamped report. For an urgent pull-back order, the audience is fixed when the server accepts it. The client sends a receipt when it gets the message. The responder has to acknowledge it separately. Here Asha has acknowledged and Ravi hasn’t. That open order also appears in the shift brief.

## 2:09  What the observer measures

I want the test to fail when the screen misleads someone. For the map, it converts the distance between two rendered markers into metres using the visible scale. It compares that with coordinates from the simulator API. For video, it samples decoded pixels across drones and checks the playback clock against the freshness label.

## 2:36  Switch on two bugs

Here’s the test bench. I’m switching on two defects together. One shifts the plotted drone north. The other lets a frozen camera keep its live badge. The observer runs in a separate process. It receives the same starting URL and runs all seventeen checks in three separate browser sessions.

## 3:00  Read the evidence

The first finding is a position error of about 134 metres. The tolerance is fifteen. Next the harness drops telemetry and freezes the camera through the starter control API. It waits for two readings of the playback clock. They agree, but the page still claims the picture is live. That’s the second finding. The suite keeps going through reconnection, closure and replay. Each finding has a screenshot and a recorded observation.

## 3:36  Compare with the baseline

The clean run passed all seventeen checks. Each of the six individual switches caused its expected failure. Two other examples are a duplicated report after a retry and a missing acknowledgement in review. The controller compares those results only after the observer exits. None of these decisions needs a model call.

## 4:01  What remains after closure

Ending the incident stops guest access. A separate review link lets the reviewer search for an acknowledgement and scrub back to what was known at that point. The public demo replays a flight from the simulator. The local build runs the simulator directly. With two more weeks, I’d prioritise real phone tests on unstable connections, secured media delivery, and much longer incident replays.
