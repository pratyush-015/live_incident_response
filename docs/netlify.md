# Deploy Relay on Netlify

[Open the existing demo](https://relay-response-pd-7016.pastelraspberry32.chatgpt.site/) to try the app without a new deployment. Use invented information only. Share the homepage with reviewers. Invitations and review URLs contain private access information.

## Update an existing manual deploy

1. Extract Relay-Netlify.zip. Open the folder that directly contains index.html, _headers, _redirects and leaflet/.
2. Open the intended project in Netlify and go to **Deploys**. Drag that folder to the manual deploy area. Use the existing project to keep its domain. Netlify Drop creates a separate project.
3. Visit the published URL in a private window. The page should list four aircraft. If it does not, visit /api/ready on that domain. A working proxy returns JSON with four drone IDs and mode replay.
4. Start a training incident and open an Invite link in another browser. Check that a shared mark reaches both screens. End the test incident and verify the review.

A manual upload serves files as provided. The full source archive has no homepage at its root. The public folder alone also lacks Leaflet and the room API. Uploading the source or a database could expose files that visitors should never receive. Replace or unpublish any earlier raw-source deploys you control and check access to their old deployment URLs.

## Build from a repository

Keep netlify.toml alongside package.json at the project root. If this directory is nested in a repository, select it as the base directory. The included configuration uses Node 24, the build command `npm run build:netlify` and the publish directory `dist/netlify`. No simulator setup or API key is needed.

To make the same manual upload locally, run `npm ci` followed by `npm run build:netlify`. Upload only the generated dist/netlify folder. See [the testing guide](testing.md) to run the full local lab.

## What runs where

Netlify serves the client and proxies /api/* to the existing public Worker. This shares the same D1 storage, usage limits and availability as the original demo. People collaborate live, and aircraft use a 70-second replay. The local fault switches and test bench stay private. If the original Worker goes offline, the Netlify client cannot open rooms. To migrate the backend, deploy the Worker and D1 first using [the hosted deployment guide](deployment.md), change apiOrigin in tools/build-netlify.mjs to that trusted origin, then rebuild.

Keep the _redirects rule intact. The 200 rewrite passes API requests to the Worker. A catch-all rewrite to index.html would return HTML where Relay expects JSON. The app uses URL fragments for its room links, so it needs no catch-all route.
