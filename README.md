# ThirtyThree

ThirtyThree is a 3D record player that runs in your browser. Press **Space** to play *Midnight Rhodes Loop*, or open **My Crate** to load an album from your computer or stream a track from [Audius](https://audius.co/). No account is required.

![Midnight Rhodes Loop on the walnut turntable beside the record crate](docs/screenshots/desk.jpg)

## Deploy to Cloudflare

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ibfavas/thirtythree)

1. For a manual Cloudflare Pages deployment, connect this GitHub repository and choose the `main` branch.
2. Set the build command to `npm run build` and the output directory to `dist`.

## How it works

Click a sleeve to load a record. Press **C** to lower the needle, then drag the tonearm toward the spindle to skip ahead. Drag the desk to orbit the camera or scroll to zoom.

The [Blender script](blender/build_thirtythree.py) uses `bpy` to build the deck and export a [Draco-compressed GLB](public/models/thirtythree.glb). [Three.js](src/scene/) loads the model, puts the cover art on the sleeve and label, and maps the knobs, fader and tonearm to playback controls.

Switch from 33⅓ to 45 RPM during a sustained chord and you'll hear it rise in pitch as the record speeds up by 35%. The pitch fader adjusts speed by another ±8%. [Web Audio](src/audio/turntableAudio.ts) generates the needle-drop thump and surface noise. The warmth knob adds gentle distortion. Audius streams that block audio processing play without that effect.

![The cartridge and tonearm above the record grooves](docs/screenshots/tonearm.jpg)

### The hybrid crate

- In **Local**, choose **Add Music Folder** to read tags and covers from your files. The File System Access API lets ThirtyThree save a folder handle in IndexedDB. Your music stays on your device. If permission expires, choose **Reconnect Folder**.
- **Online** lets you search and stream from Audius without signing in. Save a track with **+** or share a link. The URL fragment carries the track ID and vinyl color, as in `/#track=JNXQ74Z&vinyl=forest`. The listener presses Play to start.
- **Demo records** work offline. [Web Audio](src/audio/grooves.ts) synthesizes the chords, drums and bass for *Midnight Rhodes Loop* and *Rainy Dub Study* in your browser.

Click the heart to add a track or album to **Favorites**. Star an artist to find them under **Artists**. IndexedDB keeps these choices, saved Audius tracks, sleeve edits and playback settings in your browser. Editing a sleeve leaves the original file alone.

![My Crate with the two demo records and the folder picker](docs/screenshots/library.jpg)

You can install ThirtyThree as a progressive web app from your browser or use **Add to Home Screen** on iOS. After the first visit, the service worker caches the player, fonts, model and Draco decoder. Streaming from Audius requires an internet connection.

## Run on localhost at login (Linux)

The [Go server](local-server/main.go) serves `dist/` and reads the same [security and cache headers](public/_headers) as Cloudflare Pages. Budget roughly 5 MB of RAM for the idle server. Browser memory is separate.

From the checkout, run the installer as your regular user. It needs Go 1.22 or newer and a systemd user session. If the production build is missing, it also needs Node.js 22.12 or newer and npm.

```sh
./local-server/install.sh
```

Open [http://127.0.0.1:3333](http://127.0.0.1:3333). The server binds only to IPv4 loopback, so other machines on your network can't reach it. Browsers treat this address as a secure context even over HTTP. That lets you use the File System Access API and install the PWA where supported.

The installer builds the server, writes `~/.config/systemd/user/thirtythree.service` and starts it now and at login. Keep the checkout in place. To check the service, run `systemctl --user status thirtythree.service`.

To stop the server and remove the service and its binary, run the uninstaller before moving or deleting the checkout.

```sh
./local-server/uninstall.sh
```

## Mobile and browser limits

On phones, Three.js renders directly with native hardware MSAA and skips `EffectComposer` bloom to target 60 FPS. Frame rate depends on the device.

Browsers without the File System Access directory picker, including mobile Safari and Firefox, use the standard folder or file picker. They can't keep a folder handle across reloads, so you'll need to select your music again.

## Local development

Use Node.js 22.12 or newer. The repository includes the exported model, so you can run the player without Blender.

```sh
npm install
npm run dev
```

Build the production site in `dist/` with `npm run build`.

To regenerate the [Blender scene](blender/thirtythree_scene.blend) and GLB, run this from the repository root with Blender 5.2 LTS and its glTF exporter.

```sh
blender --background --python blender/build_thirtythree.py
```
