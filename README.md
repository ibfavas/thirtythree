# ThirtyThree

ThirtyThree is a personal 3D vinyl turntable that runs on your computer at [http://127.0.0.1:3333](http://127.0.0.1:3333). Press **Space** to play *Midnight Rhodes Loop*, or open **My Crate** to choose a local album or stream a track from [Audius](https://audius.co/).

Spotify and public hosting are left out so the player needs no account, stays off your LAN, and uses the same Web Audio turntable controls for every track.

![Midnight Rhodes Loop on the walnut turntable beside the record crate](docs/screenshots/desk.jpg)

## Localhost setup

The [Go server](local-server/main.go) serves the production build from `dist/`. Budget about 5 MB of RAM for the idle server, plus the browser's memory.

The server listens only on `127.0.0.1:3333`. Other devices on your network can't reach it. Browsers treat this loopback address as a secure context even over HTTP, so you can use the File System Access API and install the desktop PWA where supported.

Run the commands below from the repository root. You'll need Go 1.22 or newer to compile the server, plus Node.js 22.12 or newer and npm to build the player.

### Linux with systemd

Run the installer as your regular user.

```sh
./local-server/install.sh
```

The installer builds the player if needed, compiles the server and starts a systemd user service. Open [http://127.0.0.1:3333](http://127.0.0.1:3333). The service starts again at login. To check it, run `systemctl --user status thirtythree.service`.

The service uses the checkout's absolute path. Before moving or deleting the checkout, stop the service and remove its unit and binary.

```sh
./local-server/uninstall.sh
```

### Manual start without systemd

```sh
npm install
npm run build
go build -o local-server/thirtythree-server ./local-server
./local-server/thirtythree-server
```

Leave the terminal open while you use the server. Press **Ctrl+C** to stop it.

## How it works

Click a sleeve to load a record. Press **C** to lower the needle, then drag the tonearm toward the spindle to skip ahead. Drag the desk to orbit the camera or scroll to zoom.

The [Blender script](blender/build_thirtythree.py) uses `bpy` to build the deck and export a [Draco-compressed GLB](public/models/thirtythree.glb). [Three.js](src/scene/) loads the model, puts the artwork on each sleeve and label, and connects the knobs, fader and tonearm to playback.

Switch from 33⅓ to 45 RPM during a sustained chord and you'll hear the pitch rise as the record speeds up by 35%. The pitch fader adjusts speed by another ±8%. [Web Audio](src/audio/turntableAudio.ts) generates the needle-drop thump and surface noise. The warmth knob adds gentle distortion.

![The cartridge and tonearm above the record grooves](docs/screenshots/tonearm.jpg)

### My Crate

- In **Local**, choose **Add Music Folder** to read tags and covers from your files. The File System Access API lets ThirtyThree save a folder handle in IndexedDB. Your music stays on your device.
- **Online** searches and streams Audius without signing in. Click **+** to save a track to your crate.
- Click the heart on a track or album to add it to **Favorites**. Star a performer to find them under **Artists**.

IndexedDB also keeps your sleeve edits and playback settings. Editing a sleeve leaves the original file alone.

![My Crate with the two demo records and the folder picker](docs/screenshots/library.jpg)

### Desktop app and offline playback

Open the local address and choose **Install App** when your browser offers it. The service worker caches the player, fonts, model and Draco decoder. Both built-in grooves, *Midnight Rhodes Loop* and *Rainy Dub Study*, work offline. [Web Audio](src/audio/grooves.ts) synthesizes the chords, bass and drums in your browser.

## Limitations

- A phone can't connect to your PC's loopback address. On the phone, `127.0.0.1` points to the phone itself.
- Browsers without the File System Access directory picker, including Firefox, use the standard file or folder picker. You'll need to select your music again after a reload.
- Audius needs an internet connection. If a stream blocks cross-origin audio processing, it plays without the warmth effect.
- Touch devices and windows up to 820 pixels wide skip `EffectComposer` bloom and use native MSAA. Frame rate depends on the device.

## Local development

```sh
npm install
npm run dev
```

Vite's development and preview servers bind to `127.0.0.1`. Use the port Vite prints. Run `npm run build` to update the files the Go server serves on port 3333.

The repository includes the exported model. To regenerate the [Blender scene](blender/thirtythree_scene.blend) and GLB, run this from the repository root with Blender 5.2 LTS and its glTF exporter.

```sh
blender --background --python blender/build_thirtythree.py
```
