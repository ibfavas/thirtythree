import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'

export async function loadTurntable() {
  const decoder = new DRACOLoader().setWorkerLimit(2)
  // Reuse DRACOLoader's pool and task protocol with the worker emitted by Vite.
  if (import.meta.env.PROD)
    Object.assign(decoder, { workerSourceURL: '/draco-worker.js', decoderPending: Promise.resolve() })
  try {
    const loader = new GLTFLoader().setDRACOLoader(decoder)
    // Decode embedded textures as images. ImageBitmapLoader fetches blob URLs via connect-src.
    loader.register((parser) => {
      parser.textureLoader = new T.TextureLoader(parser.options.manager)
      return { name: 'EmbeddedImages' }
    })
    const file = await loader.loadAsync('/models/thirtythree.glb')
    return file.scene
  } catch {
    return fallback()
  } finally {
    decoder.dispose()
  }
}

// The chassis, stand and pivot base never move or receive clicks independently.
export function batchChassis(root: T.Group) {
  const batches = new Map<T.Material, T.Mesh[]>()
  for (const name of ['Turntable_Plinth', 'Tonearm_Base', 'Active_Sleeve_Stand', 'badge_engraving']) {
    root.getObjectByName(name)?.traverse((part) => {
      if (!(part instanceof T.Mesh)) return
      const batch = batches.get(part.material)
      if (batch) batch.push(part)
      else batches.set(part.material, [part])
    })
  }
  root.updateMatrixWorld()
  const inverse = root.matrixWorld.clone().invert()
  const local = new T.Matrix4()
  for (const [material, parts] of batches) {
    if (parts.length < 2) continue
    const geometry = mergeGeometries(
      parts.map((part) => part.geometry.clone().applyMatrix4(local.multiplyMatrices(inverse, part.matrixWorld))),
    )
    if (!geometry) continue
    for (const part of parts) part.removeFromParent()
    const chassis = new T.Mesh(geometry, material)
    chassis.name = 'Chassis'
    root.add(chassis)
  }
}

// Identical metre-scale pivots and material slots let a fresh checkout run without Blender.
function fallback() {
  const root = new T.Group()
  function part(name: string, x = 0, y = 0, z = 0) {
    const group = new T.Group()
    group.name = name
    group.position.set(x, y, z)
    root.add(group)
    return group
  }
  const paint = (color: number, name = '', metalness = 0.2) => {
    const m = new T.MeshStandardMaterial({ color, metalness, roughness: 0.36 })
    m.name = name
    return m
  }
  const steel = paint(0xd3cdc0, 'turned_aluminium', 0.7),
    dark = paint(0x151413),
    wood = paint(0x85472a)
  function mesh(group: T.Group, geometry: T.BufferGeometry, mat: T.Material, x = 0, y = 0, z = 0) {
    const m = new T.Mesh(geometry, mat)
    m.position.set(x, y, z)
    group.add(m)
    return m
  }
  const box = (w: number, h: number, d: number) => new T.BoxGeometry(w, h, d)
  const disk = (r: number, h: number) => new T.CylinderGeometry(r, r, h, 96)
  const base = part('Turntable_Plinth')
  mesh(base, box(0.5, 0.06, 0.39), wood, 0, 0.041)
  mesh(base, box(0.47, 0.005, 0.36), steel, 0, 0.073)
  mesh(part('Platter', -0.058, 0.089, -0.012), disk(0.16, 0.021), steel)
  mesh(part('Vinyl_Disc', -0.058, 0.1005, -0.012), disk(0.1524, 0.002), paint(0x111111, 'pressed_vinyl'))
  mesh(
    part('Vinyl_Label', -0.058, 0.10176, -0.012),
    new T.CircleGeometry(0.05, 96),
    paint(0xffffff, 'paper_label'),
  ).rotation.x = -Math.PI / 2
  mesh(base, disk(0.004, 0.018), steel, -0.058, 0.104, -0.012)
  mesh(part('Tonearm_Base'), disk(0.043, 0.048), dark, 0.128, 0.099, -0.112)
  const pivot = part('Tonearm_Pivot', 0.128, 0.1305, -0.112)
  mesh(pivot, disk(0.017, 0.03), steel)
  mesh(
    pivot,
    new T.TubeGeometry(
      new T.CatmullRomCurve3([
        new T.Vector3(0, 0, -0.05),
        new T.Vector3(),
        new T.Vector3(0.014, 0, 0.143),
        new T.Vector3(-0.016, 0, 0.223),
      ]),
      32,
      0.005,
      12,
    ),
    steel,
  )
  mesh(pivot, box(0.022, 0.024, 0.032), dark, -0.016, -0.011, 0.223)
  mesh(part('Lever_Cue', 0.161, 0.097, -0.059), box(0.013, 0.013, 0.046), dark, 0, 0, 0.015)
  mesh(part('Switch_Power', -0.207, 0.084, 0.111), disk(0.014, 0.021), dark)
  mesh(part('Strobe_Lamp', -0.187, 0.087, 0.102), box(0.006, 0.006, 0.012), paint(0xff5500, 'amber_lens'))
  for (const [i, x] of [-0.205, -0.157, -0.124].entries()) {
    const p = part('Button_' + ['Start', '33', '45'][i], x, 0.078, 0.155)
    mesh(p, box(i ? 0.03 : 0.036, 0.008, i ? 0.017 : 0.029), steel)
    if (i) mesh(p, box(0.003, 0.001, 0.003), paint(0x221100, 'recess'), -0.009, 0.004)
  }
  for (const [i, x] of [0.145, 0.202].entries()) {
    const k = part('Knob_' + (i ? 'Volume' : 'Warmth'), x, 0.079, 0.138)
    mesh(k, disk(0.017, 0.018), steel, 0, 0.009)
    mesh(k, box(0.002, 0.001, 0.009), dark, 0, 0.018, -0.012)
  }
  mesh(base, box(0.007, 0.002, 0.146), dark, 0.207, 0.076, -0.008)
  mesh(part('Fader_Pitch', 0.207, 0.081, -0.008), box(0.026, 0.012, 0.012), steel)
  const crate = part('Record_Crate')
  for (let i = 0; i < 3; i++) {
    mesh(crate, box(0.366, 0.05, 0.014), wood, -0.461, 0.046 + 0.061 * i, 0.055)
    for (const sign of [-1, 1])
      mesh(crate, box(0.014, 0.05, 0.248), wood, -0.461 + 0.18 * sign, 0.046 + 0.061 * i, -0.065)
  }
  mesh(part('Active_Sleeve_Stand'), box(0.25, 0.03, 0.09), wood, -0.07, 0.015, -0.296)
  for (let i = 0; i < 7; i++) {
    const p =
      i === 6
        ? part('NowPlaying_Sleeve', -0.07, 0.18, -0.315)
        : part('Crate_Sleeve_' + i, -0.461, 0.181, 0.018 - i * 0.032)
    mesh(p, box(0.311, 0.311, 0.005), paint(0xebddbf))
    mesh(p, new T.PlaneGeometry(0.31, 0.31), paint(0xffffff, 'artwork'), 0, 0, 0.0027)
    p.rotation.x = -0.15
  }
  return root
}
