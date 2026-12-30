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

Visit once over HTTPS or localhost and let the service worker finish caching. Choose **Install App** when the browser offers it, or use **Add to Home Screen** on iOS. Workbox caches the app shell, fonts, model and local Draco decoders. Audius streaming still needs a network connection. No resident server, polling worker or background audio service runs after you close the app. The browser manages service worker lifetime.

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
