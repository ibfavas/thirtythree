import { canvas } from '../scene/finishes'
import type { Track } from '../types'

function generator(seed: number) {
  return () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296
}

// Layered screen print with seeded ink variation. Each album keeps the same print across loads.
function print(t: Track, stamp: boolean) {
  const c = canvas(512),
    rand = generator([...t.record].reduce((a, x) => (a * 31 + x.charCodeAt(0)) | 0, 37))
  const warm = t.id === 'rhodes',
    dub = t.id === 'dub'
  const hue = dub ? 198 : Math.floor(rand() * 320)
  const paper = warm ? '#f36a30' : dub ? '#5baab1' : 'hsl(' + hue + ' 54% 54%)'
  const cream = '#ffe5ad',
    ink = warm ? '#20161c' : '#102232'
  const sky = c.createLinearGradient(0, 0, 0, 512)
  sky.addColorStop(0, warm ? '#d93815' : paper)
  sky.addColorStop(0.7, warm ? '#ff9a44' : paper)
  sky.addColorStop(1, cream)
  c.fillStyle = sky
  c.fillRect(0, 0, 512, 512)
  c.fillStyle = cream
  c.beginPath()
  c.arc(stamp ? 256 : 318, stamp ? 226 : 260, stamp ? 138 : 121, 0, Math.PI * 2)
  c.fill()
  const horizon = stamp ? 265 : 283
  for (let line = 0; line < 14; line++) {
    c.fillStyle = paper
    c.fillRect(0, horizon - 72 + line * 7, 512, 1 + line * 0.24)
  }
  for (let j = 0; j < 6; j++) {
    c.fillStyle = ink
    c.globalAlpha = 0.26 + j * 0.14
    c.beginPath()
    c.moveTo(0, 512)
    const s = rand() * 10
    let n = 0
    for (let x = 0; x <= 512; x++) {
      n = n * 0.94 + (rand() - 0.5) * 3.6
      const y = horizon + 32 * j + (dub ? 14 : 36) * Math.sin(x * 0.012 + s) + 9 * Math.cos(x * 0.046 + s) + n
      c.lineTo(x, y)
    }
    c.lineTo(512, 512)
    c.fill()
  }
  c.globalAlpha = 1
  c.fillStyle = stamp ? ink : cream
  c.textAlign = stamp ? 'center' : 'left'
  if (stamp) {
    c.font = '900 italic 45px Arial'
    c.fillText('ThirtyThree', 256, 116)
    c.font = 'bold 15px monospace'
    c.fillText('S T E R E O     •     3 3  ⅓', 256, 148)
    c.fillStyle = cream
    c.font = 'bold 24px Arial'
    c.fillText(t.album.toUpperCase(), 256, 393, 315)
    c.font = 'bold 14px monospace'
    c.fillText('S I D E   A    /    T T - 0 1', 256, 422)
  } else {
    c.font = 'bold 16px monospace'
    c.fillText('T H I R T Y T H R E E     /     ' + (dub ? '02' : '01'), 26, 38)
    c.font = '900 67px Arial'
    c.letterSpacing = '-4px'
    const name = t.album.split(' ')
    c.fillText(name[0], 22, 109, 470)
    c.fillText(name.slice(1).join(' '), 22, 168, 472)
    c.letterSpacing = '1px'
    c.font = 'bold 14px monospace'
    c.fillText(t.artist.toUpperCase(), 27, 478, 345)
    c.fillText('STEREO', 417, 478)
    c.lineWidth = 7
    c.strokeStyle = cream
    c.strokeRect(1, 1, 510, 510)
  }
  const data = c.getImageData(0, 0, 512, 512)
  for (let i = 0; i < data.data.length; i += 4) {
    const grain = (rand() - 0.5) * 39
    for (let j = 0; j < 3; j++) data.data[i + j] += grain
  }
  c.putImageData(data, 0, 0)
  return c.canvas
}

export function stamp(t: Track, cover: HTMLCanvasElement) {
  // Keep Spotify cover art square and unobstructed on the stand.
  if (t.source === 'spotify') {
    const label = canvas(128)
    label.fillStyle = '#252421'
    label.fillRect(0, 0, 128, 128)
    label.strokeStyle = '#968265'
    label.lineWidth = 2
    label.beginPath()
    label.arc(64, 64, 59, 0, 2 * Math.PI)
    label.stroke()
    return label.canvas
  }
  return t.cover ? cover : print(t, true)
}
const cache = new Map<string, Promise<HTMLCanvasElement>>()
export function art(t: Track) {
  const key = t.cover || t.record + t.artist
  const hit = cache.get(key)
  if (hit) return hit
  const job = (async () => {
    if (t.cover && (!t.cover.startsWith('https:') || navigator.onLine)) {
      const image = new Image()
      image.crossOrigin = 'anonymous'
      image.src = t.cover
      try {
        await image.decode()
        const c = canvas(512)
        c.drawImage(image, 0, 0, 512, 512)
        return c.canvas
      } catch {
        /* Unavailable artwork still gets a playable sleeve. */
      }
    }
    return print(t, false)
  })()
  if (cache.size >= 24) cache.delete(cache.keys().next().value!)
  if (t.source !== 'spotify') cache.set(key, job)
  return job
}
