import * as T from 'three'
import { clamp, type Actions, type Controls } from '../types'

const labels: Record<string, string> = {
  Switch_Power: 'Power',
  Button_33: '33⅓ RPM',
  Button_45: '45 RPM',
  Button_Start: 'Start / stop',
  Platter: 'Play / pause',
  Vinyl_Label: 'Play / pause',
  Vinyl_Disc: 'Play / pause',
  Lever_Cue: 'Cue needle',
  Tonearm_Pivot: 'Drag to seek',
  Knob_Volume: 'Volume',
  Knob_Warmth: 'Warmth',
  Fader_Pitch: 'Pitch',
  Record_Crate: 'Open crate',
  NowPlaying_Sleeve: 'Open crate',
}
const sliders = { Knob_Volume: 'volume', Knob_Warmth: 'warmth', Fader_Pitch: 'pitch' } as const
export function interact(
  canvas: HTMLCanvasElement,
  camera: T.Camera,
  root: T.Group,
  state: Controls,
  actions: Actions,
  tip: HTMLElement,
) {
  const ray = new T.Raycaster(),
    pointer = new T.Vector2(),
    hits: T.Intersection[] = []
  const plane = new T.Plane(new T.Vector3(0, 1, 0), -0.103),
    point = new T.Vector3()
  const gesture = { scrubbing: false }
  let selected = '',
    startX = 0,
    startY = 0,
    startValue = 0,
    drag = false,
    active = -1,
    lastScrub = 0
  const slider = (id: string) => sliders[id as keyof typeof sliders]
  function pointRay(e: MouseEvent) {
    const b = canvas.getBoundingClientRect()
    pointer.set(((e.clientX - b.left) * 2) / b.width - 1, 1 - ((e.clientY - b.top) * 2) / b.height)
    ray.setFromCamera(pointer, camera)
  }
  function scrubPosition(e: PointerEvent) {
    pointRay(e)
    if (!ray.ray.intersectPlane(plane, point)) return
    const radius = Math.hypot(point.x + 0.058, point.z + 0.012)
    return clamp((0.146 - radius) / 0.086)
  }
  function pick(e: MouseEvent) {
    pointRay(e)
    hits.length = 0
    let o: T.Object3D | null = ray.intersectObject(root, true, hits)[0]?.object
    while (o && o.parent !== root) o = o.parent
    return o && (labels[o.name] || o.name.startsWith('Crate_Sleeve')) ? o.name : ''
  }
  function tooltip(e: MouseEvent, id: string) {
    const prop = slider(id)
    const value = prop === 'pitch' ? state.pitch : prop ? state[prop] * 100 : 0
    tip.hidden = !id
    if (!id) return
    tip.textContent = (labels[id] || 'Load record') + (prop ? '  ' + Math.round(value) + '%' : '')
    tip.style.left = Math.min(innerWidth - 150, e.clientX + 15) + 'px'
    tip.style.top = Math.max(5, e.clientY - 39) + 'px'
  }
  canvas.addEventListener(
    'pointerdown',
    (e) => {
      if (active !== -1 || e.button !== 0) return
      selected = pick(e)
      if (!selected) return
      e.stopImmediatePropagation()
      active = e.pointerId
      canvas.setPointerCapture(active)
      startX = e.clientX
      startY = e.clientY
      startValue = state[slider(selected)]
      drag = false
    },
    true,
  )
  canvas.addEventListener('pointermove', (e) => {
    if (active !== -1 && active !== e.pointerId) return
    if (e.buttons && !selected) {
      tip.hidden = true
      return
    }
    const id = selected || pick(e)
    canvas.style.cursor = selected ? 'grabbing' : id ? (slider(id) ? 'ns-resize' : 'pointer') : 'grab'
    if (selected) {
      drag ||= Math.hypot(startX - e.clientX, startY - e.clientY) > 3
      const prop = slider(selected)
      if (prop) {
        const delta = startY - e.clientY
        actions.change(prop, prop === 'pitch' ? startValue - delta * 0.08 : startValue + delta / 150)
      } else if (selected === 'Tonearm_Pivot' && drag) {
        const progress = scrubPosition(e)
        if (progress !== undefined) {
          gesture.scrubbing = true
          lastScrub = progress
          actions.scrub(progress)
        }
      }
    }
    if (e.pointerType === 'mouse' || selected) tooltip(e, selected || id)
  })
  function end(e: PointerEvent) {
    if (active !== e.pointerId) return
    const id = selected
    const wasScrubbing = gesture.scrubbing
    gesture.scrubbing = false
    selected = ''
    active = -1
    tip.hidden = true
    canvas.style.cursor = 'grab'
    const released = e.type === 'pointerup'
    if (wasScrubbing) actions.endScrub(released ? scrubPosition(e) ?? lastScrub : undefined)
    if (!released) return
    if (id === 'Tonearm_Pivot') {
      if (!drag || !state.down) actions.cue()
    } else if (!drag) {
      if (id === 'Lever_Cue') actions.cue()
      else if (id === 'Switch_Power') actions.power()
      else if (id === 'Button_33' || id === 'Button_45') actions.change('rpm', Number(id.slice(-2)))
      else if (id.startsWith('Crate_Sleeve_')) actions.select(Number(id.slice(-1)))
      else if (id === 'Record_Crate' || id === 'NowPlaying_Sleeve') actions.crate()
      else if (!slider(id)) actions.play()
    }
  }
  canvas.addEventListener('pointerup', end)
  canvas.addEventListener('pointercancel', end)
  canvas.addEventListener('lostpointercapture', end)
  canvas.addEventListener('pointerleave', () => {
    tip.hidden = true
  })
  canvas.addEventListener(
    'wheel',
    (e) => {
      const id = pick(e),
        prop = slider(id)
      if (!prop) return
      e.preventDefault()
      e.stopImmediatePropagation()
      actions.change(prop, state[prop] - Math.sign(e.deltaY) * (prop === 'pitch' ? 0.25 : 0.04))
      tooltip(e, id)
    },
    { capture: true, passive: false },
  )
  return gesture
}
