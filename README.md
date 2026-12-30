# ThirtyThree

ThirtyThree is a 3D record player for music on your computer and tracks on [Audius](https://audius.co/). Press **Space** to start *Midnight Rhodes Loop*. Pick *Rainy Dub Study* from the wooden crate to hear the other side. Both recordings are synthesized in the browser and work offline.

![The walnut turntable with Midnight Rhodes Loop on the platter](docs/screenshots/desk.jpg)

## Play a record

Click a sleeve to load it, then click the cue lever or press **C** to lower the needle. Drag the tonearm toward the spindle to skip ahead. The arrow keys move five seconds at a time.

Try switching from 33⅓ to 45 RPM while a chord is ringing. The music speeds up by 35% and rises in pitch. Drag the pitch fader for finer adjustments between −8% and +8%. Drag or scroll over the two knobs to change volume and warmth. The keyboard button opens the controls and shortcut list.

Drag the desk to orbit, scroll to zoom, or use the camera menu for the tonearm and crate views. Media keys also work in browsers that support Media Session.

![A close view of the chrome tonearm, cartridge and record grooves](docs/screenshots/tonearm.jpg)

## Fill the crate

Open **My Crate → Local → Add Music Folder** or drop a folder on the player. ThirtyThree reads tags and embedded covers with `music-metadata`. Tracks with the same album share a sleeve. Files without album tags are grouped by subfolder. Missing artwork gets a printed landscape generated from the record's name.

Browsers with the File System Access API can remember a folder handle. If access expires, choose **Reconnect Folder**. With the file picker or drag and drop, select the files again after a reload. Your audio stays on your device.

Under **Online**, browse trending tracks or search Audius by artist or title. The plus button saves a track to the crate. The share button copies a link or opens the system share sheet. A link such as `/#track=JNXQ74Z&vinyl=forest` loads that track on green vinyl and waits for the listener to press play. Sharing a local track only shares the app address.

Heart an album or a track to find it in **Favorites**. Star an artist to filter the crate under **Artists**. Click the cover or title in the player to change the title, artist or vinyl color. IndexedDB stores those changes, saved Audius tracks, likes, follows and playback settings in the current browser. The original files stay untouched.

![The crate drawer with the two built-in records and folder picker](docs/screenshots/library.jpg)

## Run locally

Use Node.js 22.12 or later and npm. The repository includes the Blender scene and exported model, so you can start the app immediately.

```sh
npm ci
npm run dev
```

To check the installable version, run the production build and open the localhost address printed by Vite.

```sh
npm run build
npm run preview
```

Visit once over HTTPS or localhost and let the service worker finish caching. Choose **Install App** when the browser offers it, or use **Add to Home Screen** on iOS. Workbox caches the app shell, fonts, model and local Draco decoders. Audius streaming still needs a network connection. Closing the player stops playback. The browser manages the service worker. The optional Go server below runs independently.

## Optional Spotify connection

Local folders and Audius work without an account. To play Spotify, you need Premium and your own app in the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard). Enable the Web Playback SDK and Web API. Register the exact redirect shown under **My Crate → Spotify**.

- On your computer, use `http://127.0.0.1:3333/callback` with the Go server below. Spotify requires the numeric loopback address instead of `localhost`.
- On Cloudflare Pages, register `https://your-domain.example/callback` with your actual hostname. Register each domain you use separately.

Paste only the **Client ID** and choose **Connect Spotify (BYOK)**. After authorization, open Spotify, choose **ThirtyThree** in its device picker and start a track. The drawer links to saved tracks and followed artists. This keeps the permissions limited to streaming, reading your library, followed artists and private profile. Selecting a track through the Web API would require a separate playback-control permission.

The browser uses PKCE and checks a single-use state value before exchanging the code. IndexedDB remembers the Client ID. Access and refresh tokens stay in memory, so reloads require a new connection. **Disconnect & Wipe** clears the local connection and ID. To revoke the app’s authorization at Spotify, use [Manage apps](https://www.spotify.com/account/apps/).

Spotify sends audio directly through its SDK. The platter and tonearm follow its transport. Speed, pitch and warmth controls remain available for local music, demos and Audius.

## Low-memory local server

Run these commands from the checkout with Go 1.22 or newer and the npm dependencies installed.

```sh
npm run build
go build -o thirtythree-server ./local-server
./thirtythree-server
```

Open [127.0.0.1:3333](http://127.0.0.1:3333/). The server listens only on IPv4 loopback and reads the security and caching rules from `dist/_headers` at startup. Restart it after changing the headers.

For automatic startup on Linux, stop the foreground server, then install the [user service](local-server/thirtythree.service). Replace both `/absolute/path/to/thirtythree` placeholders in the installed copy with the checkout’s absolute path before enabling it.

```sh
install -Dm644 local-server/thirtythree.service ~/.config/systemd/user/thirtythree.service
${EDITOR:-vi} ~/.config/systemd/user/thirtythree.service
systemctl --user daemon-reload
systemctl --user enable --now thirtythree.service
```

To stop it and turn off login startup, run `systemctl --user disable --now thirtythree.service`.

## How the deck works

[Blender's Python script](blender/build_thirtythree.py) builds the hardware at real scale. It bakes the walnut grain, brushed aluminum and groove normals into the asset. The platter and record share a spindle axis. The tonearm rotates at the gimbal. To rebuild both [the scene](blender/thirtythree_scene.blend) and [the GLB](public/models/thirtythree.glb), run this from the repository root with Blender 5.2 LTS and its glTF exporter.

```sh
blender --background --python blender/build_thirtythree.py
```

The checked-in export has 51,557 triangles and weighs about 4.1 MiB. Commit the binary directly when regenerating it. [Three.js](src/scene/) loads the Draco mesh, applies the current cover to the label and jackets, and maps pointer input to the named controls. A procedural deck takes over if the GLB is missing. Rendering stops while the tab is hidden. Audio can keep playing.

[The audio engine](src/audio/turntableAudio.ts) controls a media element with pitch correction disabled. Web Audio adds a needle thump, waveshaping and a loop of surface noise at the end of a side. A stream that blocks cross-origin audio processing can play directly, bypassing the waveshaper. [The demo generator](src/audio/grooves.ts) renders the chords, bass and drums to in-memory PCM.

The app uses TypeScript, Vite, Three.js, Web Audio and `vite-plugin-pwa`. The [build skills](skills/) include the Blender, Three.js, interface, performance, release and writing references used for this project.

## Deploy on Cloudflare Pages

1. In the Cloudflare dashboard, open **Workers & Pages → Pages** and connect the GitHub repository.
2. Select `main` as the production branch and leave the project root at the repository root.
3. Set the build command to `npm run build` and the output directory to `dist`.
4. Deploy and open the generated HTTPS address. Attach a custom domain in Pages if you want one.

Vite serves from `/`. [The Pages headers](public/_headers) cache hashed assets and GLBs for a year and revalidate the service worker and manifest. If you replace the model at its existing URL, purge the cached GLB when deploying.
