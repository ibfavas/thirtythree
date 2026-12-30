import * as T from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { loadTurntable } from './loadTurntable'
import { canvasMap, desk, finishDeck, strobeGlow, vinylFinish } from './finishes'
import { interact } from './interactions'
import { clamp, wax, type Vinyl, type Controls, type Actions } from '../types'

const ease = (v: number) => v * v * (3 - 2 * v)
export async function setupScene(
  canvas: HTMLCanvasElement,
  state: Controls,
  actions: Actions,
  tip: HTMLElement,
) {
  const renderer = new T.WebGLRenderer({ canvas, powerPreference: 'high-performance', antialias: true })
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(33, 1, 0.012, 6)
  const mobile = window.matchMedia('(pointer: coarse)').matches || /Mobi|Android/i.test(navigator.userAgent)
  const anisotropy = Math.min(mobile ? 4 : 8, renderer.capabilities.getMaxAnisotropy())
  const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.04
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  const model = loadTurntable()
  const environment = new RoomEnvironment(),
    pmrem = new T.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(environment, 0.035).texture
  scene.environmentIntensity = 0.27
  pmrem.dispose()
  environment.dispose()
  scene.background = new T.Color(0x170f09)
  const light = new T.DirectionalLight(0xffdba9, 3.65)
  light.position.set(0.68, 0.84, -0.22)
  light.castShadow = true
  const span = 0.69
  Object.assign(light.shadow.camera, {
    near: 0.08,
    far: 2.6,
    left: -span,
    right: span,
    top: span,
    bottom: -span,
  })
  light.shadow.mapSize.setScalar(mobile ? 1024 : 2048)
  light.shadow.normalBias = 0.00052
  light.shadow.bias = -0.00007
  light.shadow.radius = 5
  const lamp = new T.PointLight(0xffae5a, 0.19, 0.86)
  lamp.position.set(-0.315, 0.39, 0.092)
  const red = new T.PointLight(0xff4806, 0.004, 0.068)
  red.position.set(-0.185, 0.097, 0.102)
  scene.add(light, lamp, red)
  let post: EffectComposer | undefined
  if (!mobile) {
    post = new EffectComposer(renderer, new T.WebGLRenderTarget(1, 1, { type: T.HalfFloatType, samples: 4 }))
    post.addPass(new RenderPass(scene, camera))
    post.addPass(new UnrealBloomPass(new T.Vector2(1, 1), 0.15, 0.14, 2.8))
    post.addPass(new OutputPass())
  }
  const root = await model
  const gltf = !!root.getObjectByName('badge_engraving')
  const get = (s: string) => root.getObjectByName(s)!
  function material(node: string, name: string) {
    let found: T.MeshStandardMaterial | undefined
    get(node).traverse((o) => {
      if (o instanceof T.Mesh && o.material.name === name) {
        found = o.material = o.material.clone()
      }
    })
    if (!found) throw Error('Missing ' + node + ' / ' + name)
    return found
  }
  root.traverse((o) => {
    if (o instanceof T.Mesh) {
      o.castShadow = o.receiveShadow = true
      if (o.material.name === 'satin_aluminium') o.material.roughness = 0.49
      if (o.material.name === 'polished_steel') o.material.roughness = 0.105
      if (o.material.name === 'paper_label') o.material.roughness = 0.93
    }
  })
  scene.add(root)
  desk(root, scene)
  finishDeck(root)
  const glow = mobile ? strobeGlow(get('Strobe_Lamp')) : undefined
  scene.traverse((object) => {
    if (!(object instanceof T.Mesh)) return
    const { map, normalMap, bumpMap } = object.material
    for (const texture of [map, normalMap, bumpMap]) {
      if (texture) texture.anisotropy = anisotropy
    }
  })
  const disc = get('Vinyl_Disc'),
    label = get('Vinyl_Label'),
    platter = get('Platter'),
    arm = get('Tonearm_Pivot')
  arm.rotation.order = 'YXZ'
  const power = get('Switch_Power'),
    lever = get('Lever_Cue'),
    fader = get('Fader_Pitch')
  const volume = get('Knob_Volume'),
    warmth = get('Knob_Warmth')
  const slow = get('Button_33'),
    fast = get('Button_45'),
    start = get('Button_Start')
  const led = material('Strobe_Lamp', 'amber_lens'),
    a = material('Button_33', gltf ? 'amber_lens' : 'recess'),
    b = material('Button_45', 'recess')
  for (const m of [led, a, b]) {
    m.emissive.set(0xff4903)
    m.color.set(0x351402)
  }
  const record = material('Vinyl_Disc', 'pressed_vinyl')
  vinylFinish(record)
  const center = material('Vinyl_Label', 'paper_label'),
    sleeve = material('NowPlaying_Sleeve', 'artwork')
  const crate = Array.from({ length: 6 }, (_, i) => get('Crate_Sleeve_' + i))
  const covers = crate.map((o) => material(o.name, 'artwork'))
  function replace(m: T.MeshStandardMaterial, image: HTMLCanvasElement) {
    if (m.map?.image === image) return
    m.map?.dispose()
    m.color.set(0xffffff)
    m.map = canvasMap(image, gltf)
    m.map.anisotropy = anisotropy
    m.needsUpdate = true
    dirty = true
  }

  const orbit = new OrbitControls(camera, canvas)
  orbit.enablePan = false
  orbit.minPolarAngle = 0.08
  orbit.maxPolarAngle = 1.39
  orbit.minAzimuthAngle = -1.24
  orbit.maxAzimuthAngle = 1.24
  orbit.minDistance = 0.23
  orbit.maxDistance = 3.3
  const from = new T.Vector3(),
    to = new T.Vector3(),
    lookFrom = new T.Vector3(),
    target = new T.Vector3()
  let preset = 0,
    moving = false,
    changeTime = 0,
    dirty = true
  let fromZoom = 1,
    toZoom = 1
  function view(index: number, animate = true) {
    preset = index
    from.copy(camera.position)
    lookFrom.copy(orbit.target)
    fromZoom = camera.zoom
    toZoom = 1
    if (index === 0) {
      // Fit the raised jackets and the front feet between the header and the transport.
      target.set(-0.137, 0.135, -0.032)
      to.set(-0.04, 0.728, 0.795)
      const widthFit = camera.aspect / 1.63
      const heightFit = Math.min(1, (canvas.clientHeight - 145) / (canvas.clientHeight * 0.81))
      toZoom =
        (Math.tan(T.MathUtils.degToRad(camera.fov / 2)) / Math.tan(T.MathUtils.degToRad(21.5))) *
        Math.min(widthFit, Math.max(0.65, heightFit))
    } else if (index === 1) {
      target.set(0.093, 0.099, 0.006)
      to.set(0.142, 0.211, 0.251).multiplyScalar(Math.max(1, 1 / camera.aspect))
    } else {
      target.set(-0.453, 0.131, -0.014)
      to.set(0.13, 0.38, 0.64).multiplyScalar(Math.max(1, 1.13 / camera.aspect))
    }
    to.add(target)
    changeTime = performance.now()
    moving = animate && !reduced
    if (!moving) {
      camera.zoom = toZoom
      camera.updateProjectionMatrix()
      camera.position.copy(to)
      orbit.target.copy(target)
      orbit.update()
    }
    dirty = true
  }
  function resize() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    camera.aspect = w / h
    camera.fov = camera.aspect < 1 ? 39 : 33
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(w, h, false)
    post?.setPixelRatio(renderer.getPixelRatio())
    post?.setSize(w, h)
    view(preset, false)
  }
  resize()
  window.addEventListener('resize', resize)
  orbit.addEventListener('start', () => {
    moving = false
  })
  orbit.addEventListener('change', () => {
    dirty = true
  })
  const gesture = interact(canvas, camera, root, state, actions, tip)

  let previous = 0,
    frame = 0,
    angle = 0,
    lower = 0,
    swing = 0,
    travel = -1,
    slot = 0
  let shadowAngle = 0
  let cachedVolume = -1,
    cachedWarmth = -1,
    cachedPitch = 10,
    cachedRpm = 0,
    cachedPower = false
  function animate(now: number) {
    if (document.hidden) return
    frame = requestAnimationFrame(animate)
    const dt = Math.min(0.5, (now - previous) / 1000)
    previous = now
    if (moving) {
      const t = clamp((now - changeTime) / 780)
      camera.zoom = T.MathUtils.lerp(fromZoom, toZoom, ease(t))
      camera.updateProjectionMatrix()
      camera.position.lerpVectors(from, to, ease(t))
      orbit.target.lerpVectors(lookFrom, target, ease(t))
      orbit.update()
      moving = t < 1
    }
    const pitch = state.spotifyActive ? 0 : state.pitch
    const rpm = state.spotifyActive ? 33 : state.rpm
    if (
      cachedVolume !== state.volume ||
      cachedWarmth !== state.warmth ||
      cachedPitch !== pitch ||
      cachedRpm !== rpm ||
      cachedPower !== state.powered
    ) {
      cachedVolume = state.volume
      cachedWarmth = state.warmth
      cachedPitch = pitch
      cachedRpm = rpm
      cachedPower = state.powered
      power.rotation.y = state.powered ? -0.65 : 0.65
      fader.position.z = -0.008 + pitch * 0.0084
      volume.rotation.y = (0.5 - state.volume) * 4.71
      warmth.rotation.y = (0.5 - state.warmth) * 4.71
      slow.position.y = rpm === 33 ? 0.0765 : 0.078
      fast.position.y = rpm === 45 ? 0.0765 : 0.078
      a.emissiveIntensity = rpm === 33 && state.powered ? 4 : 0
      b.emissiveIntensity = rpm === 45 && state.powered ? 4 : 0
      led.emissiveIntensity = state.powered ? 12 : 0
      if (glow) glow.visible = state.powered
      red.intensity = state.powered ? 0.009 : 0
      dirty = renderer.shadowMap.needsUpdate = true
    }
    if (travel >= 0) {
      const t = clamp((now - travel) / 1200),
        lift = Math.sin(t * Math.PI)
      const u = ease(clamp((t - 0.16) / 0.67))
      disc.position.x = label.position.x = T.MathUtils.lerp(-0.461, -0.058, u)
      disc.position.z = label.position.z = T.MathUtils.lerp(crate[slot].position.z, -0.012, u)
      disc.position.y = 0.1005 + 0.08 * (1 - u) + lift * 0.32
      disc.rotation.x = label.rotation.x = (1 - u) * 1.41
      label.position.y = disc.position.y + 0.00126 * Math.cos(disc.rotation.x)
      label.position.z = disc.position.z + 0.00126 * Math.sin(disc.rotation.x)
      crate[slot].position.y = 0.181 + lift * 0.085
      if (t === 1) travel = -1
      dirty = renderer.shadowMap.needsUpdate = true
    }
    const contact = (state.down || gesture.scrubbing) && travel < 0
    const prevS = swing,
      prevL = lower
    swing = clamp(swing + (contact ? 1 : lower > 0 ? 0 : -1) * dt * 2.8)
    lower = clamp(lower + (contact && !gesture.scrubbing && swing === 1 ? 1 : -1) * dt * 5)
    if (prevS !== swing || prevL !== lower || state.rate > 0 || dirty) {
      // Law of cosines at the gimbal, with a fixed offset for the S-shaped headshell.
      const radius = 0.146 - state.progress * 0.086
      const theta =
        1.006 - Math.acos(clamp((0.211 ** 2 + 0.2236 ** 2 - radius ** 2) / (0.422 * 0.2236), -1, 1))
      arm.rotation.y = -ease(swing) * theta
      arm.rotation.x = -0.066 * (1 - ease(lower))
      lever.rotation.x = lower * 0.78
      start.position.y = state.playing ? 0.076 : 0.078
      if (prevS !== swing || prevL !== lower || Math.abs(shadowAngle - arm.rotation.y) > 0.002) {
        renderer.shadowMap.needsUpdate = true
        shadowAngle = arm.rotation.y
      }
      angle = (angle - dt * state.rate * 3.490659) % (2 * Math.PI)
      platter.rotation.y = disc.rotation.y = label.rotation.y = angle
      if (post) post.render(dt)
      else renderer.render(scene, camera)
      dirty = false
    }
  }
  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(frame)
    if (!document.hidden) {
      previous = performance.now()
      dirty = true
      frame = requestAnimationFrame(animate)
    }
  })
  frame = requestAnimationFrame(animate)
  return {
    view,
    show(art: HTMLCanvasElement, stamp: HTMLCanvasElement, color: Vinyl, index = -1) {
      replace(sleeve, art)
      replace(center, stamp)
      record.color.set(wax[color])
      record.transparent = color === 'amber'
      record.opacity = color === 'amber' ? 0.86 : 1
      if (index >= 0 && !reduced) {
        crate[slot].position.y = 0.181
        slot = index % 6
        travel = performance.now()
        angle = 0
      }
      dirty = true
    },
    fill(images: HTMLCanvasElement[]) {
      covers.forEach((m, i) => replace(m, images[i % images.length]))
    },
    refresh() {
      dirty = true
    },
  }
}
