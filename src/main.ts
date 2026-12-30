import './style.css'
import { icons, icon, type Icon } from './icons'
import { TurntableAudio } from './audio/turntableAudio'
import { setupScene } from './scene/setupScene'
import { AudiusProvider, type Artist } from './library/AudiusProvider'
import { LocalLibraryProvider } from './library/LocalLibraryProvider'
import { art, stamp } from './library/art'
import { group, demos, shelf, defaults } from './library/store'
import { wax, type Actions, type Track, type Vinyl } from './types'

function readCallback() {
  if (location.pathname !== '/callback') return
  const params = new URLSearchParams(location.search)
  window.history.replaceState({}, '', '/')
  return params
}
let callback = readCallback()

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const input = (id: string) => el<HTMLInputElement>(id)
const dialog = (id: string) => el<HTMLDialogElement>(id)
const btn = (id: string) => el<HTMLButtonElement>(id)
const drawer = dialog('drawer'),
  list = el('list'),
  edit = dialog('edit')
const tabs = document.querySelectorAll<HTMLButtonElement>('.tabs button')
const local = new LocalLibraryProvider(),
  api = new AudiusProvider()
let toastTimer: number
function notify(message: string) {
  const t = el('toast')
  const host = document.querySelector('dialog[open]') ?? document.body
  host.append(t)
  t.textContent = message
  t.hidden = false
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    t.hidden = true
  }, 3600)
}
function buttonState(button: HTMLElement, pressed: boolean) {
  button.setAttribute('aria-pressed', String(pressed))
}
function symbol(button: HTMLElement, name: Icon, title: string) {
  if (button.title === title && button.dataset.symbol === name) return
  button.dataset.symbol = name
  button.title = title
  button.setAttribute('aria-label', title)
  button.replaceChildren(icon(name))
}
function range(id: string, v: number) {
  const node = input(id)
  node.value = String(v)
  node.style.setProperty('--p', (100 * (v - Number(node.min))) / (Number(node.max) - Number(node.min)) + '%')
}
function fmt(t: number) {
  return Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
}
const audio = new TurntableAudio(notify, update)
let spotifyLoading = false
async function initSpotify(callback?: URLSearchParams) {
  if (spotifyLoading) return
  spotifyLoading = true
  try {
    const { spotifyDrawer } = await import('./library/spotifyDrawer')
    audio.spotify = spotifyDrawer(
      audio.volume,
      callback,
      (track, paused) => {
        if (!track) {
          if (audio.spotifyActive) load(library[Math.max(0, index)])
          return
        }
        if (paused && !audio.spotifyActive) return
        const changed = current.source !== 'spotify' || current.id !== track.id
        audio.syncSpotify(track, paused)
        if (changed) {
          current = track
          if (edit.open) edit.close()
          void paint()
        }
      },
      (message) => {
        el('spotify-status').textContent = message
        if (!drawer.open) notify(message)
      },
    )
  } catch {
    spotifyLoading = false
    el('spotify-status').textContent = 'Could not load Spotify. Reopen this tab to try again.'
  }
}
let room: Awaited<ReturnType<typeof setupScene>> | undefined
function timeline() {
  range('seek', audio.progress * 1000)
  el('time').textContent = fmt(audio.time)
  el('duration').textContent = fmt(audio.duration)
}
function update() {
  symbol(btn('play'), audio.playing ? 'pause' : 'play', audio.playing ? 'Pause' : 'Play')
  symbol(btn('mute'), audio.volume === 0 ? 'mute' : 'volume', audio.volume === 0 ? 'Unmute' : 'Mute')
  range('volume', audio.volume * 100)
  const locked = audio.spotifyActive
  input('pitch').disabled = input('warmth').disabled = locked
  el('spotify-controls').hidden = !locked
  el('vinyl-controls').hidden = locked
  range('warmth', locked ? 0 : audio.warmth * 100)
  range('pitch', locked ? 0 : audio.pitch)
  el('pitch-value').textContent = locked ? '—' : audio.pitch.toFixed(1) + '%'
  el('warmth-value').textContent = locked ? '—' : Math.round(audio.warmth * 100) + '%'
  document.querySelectorAll<HTMLButtonElement>('[data-rpm]').forEach((b) => {
    b.disabled = locked
    buttonState(b, !locked && Number(b.dataset.rpm) === audio.rpm)
  })
  timeline()
  room?.refresh()
}
icons()
let installEvent: (Event & { prompt: () => Promise<void> }) | undefined
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault()
  installEvent = event as typeof installEvent
  btn('install').hidden = matchMedia('(display-mode: standalone)').matches
})
btn('install').onclick = async () => {
  await installEvent?.prompt()
  installEvent = undefined
  btn('install').hidden = true
}
window.addEventListener('appinstalled', () => (btn('install').hidden = true))
const {
  preferences: prefs,
  online,
  folders,
} = await shelf.restore().catch(() => {
  notify('Browser storage unavailable. This session won’t be saved.')
  return { preferences: defaults, online: [], folders: [] }
})
const library = [...demos, ...online]
let current = demos[0],
  index = 0,
  tab = 0,
  lastVolume = 0.75,
  saveTimer: number
let slots: Track[] = [],
  revision = 0
const persist = () => shelf.settings(prefs).catch(() => notify('Changes could not be saved in this browser.'))
const key = (t: Track) => t.source + ':' + t.id
function edited(t: Track): Track {
  return { ...t, ...prefs.edits[key(t)], color: prefs.colors[t.record] ?? t.color }
}
function readout() {
  el('title').textContent = current.title
  el('artist').textContent = current.artist
  buttonState(btn('like'), prefs.likes.includes(key(current)))
  const linked = current.source === 'spotify'
  btn('details').disabled = btn('editing').disabled = btn('like').hidden = linked
  const link = el<HTMLAnchorElement>('spotify-track')
  link.hidden = !linked
  if (linked) link.href = audio.spotify!.link('track', current.id)
  else link.removeAttribute('href')
  symbol(btn('share'), 'share', current.source === 'audius' || linked ? 'Share record' : 'Share player')
  document.title = current.title + ' — ThirtyThree'
}
async function paint(selected = -1) {
  const t = current
  readout()
  const cover = await art(t)
  if (current !== t) return
  const src = cover.toDataURL('image/jpeg', 0.92)
  el<HTMLImageElement>('cover').src = src
  audio.metadata(t, src)
  room?.show(cover, stamp(t, cover), t.color, selected)
}
function load(t: Track, slot = -1, play = false, shared = false) {
  current = edited(t)
  if (shared) current.color = t.color
  else if (slot >= 0 && location.hash.includes('track=')) history.replaceState(null, '', '/')
  index = library.findIndex((x) => key(t) === key(x))
  audio.load(current)
  void paint(slot)
  if (play) audio.play()
}
async function fill() {
  const version = ++revision
  const records = group(library.map(edited))
  const i = records.findIndex((a) => a[0].record === current.record)
  slots = records.slice(Math.max(0, i - 5), Math.max(6, i + 1)).map((a) => a[0])
  // Lead with another record when the current jacket is already on the stand.
  if (slots.length > 1 && slots[0].record === current.record) slots.push(slots.shift()!)
  const covers = await Promise.all(slots.map(art))
  if (version === revision) room?.fill(covers)
}
function choose(t: Track, slot?: number) {
  drawer.close()
  const s =
    slot ??
    Math.max(
      0,
      slots.findIndex((x) => x.record === t.record),
    )
  load(t, s)
  void fill()
}
function skip(offset: number) {
  if (audio.spotifyActive) {
    audio.spotify!.control(offset > 0 ? 'nextTrack' : 'previousTrack')
    return
  }
  const i = index < 0 ? 0 : (index + offset + library.length) % library.length
  load(library[i], i, audio.playing)
  void fill()
}
const actions: Actions = {
  play: () => (audio.playing ? audio.stop() : audio.play()),
  cue: () => (audio.down ? audio.stop(true) : audio.play()),
  power: () => audio.power(),
  seek: (progress) => audio.seek(progress),
  select: (i) => choose(slots[i % slots.length], i),
  change(k, v) {
    if (audio.spotifyActive && k !== 'volume') return
    audio.adjust(k, v)
    Object.assign(prefs, { [k]: audio[k] })
    clearTimeout(saveTimer)
    saveTimer = window.setTimeout(persist, 120)
  },
  crate() {
    render()
    drawer.showModal()
    btn('open').setAttribute('aria-expanded', 'true')
  },
}
for (const name of ['rpm', 'volume', 'warmth', 'pitch'] as const) audio.adjust(name, prefs[name])
btn('prev').onclick = () => skip(-1)
btn('next').onclick = () => skip(1)
btn('play').onclick = actions.play
btn('open').onclick = actions.crate
drawer.onclose = () => btn('open').setAttribute('aria-expanded', 'false')
btn('help').onclick = () => dialog('controls').showModal()
btn('mute').onclick = () => {
  if (audio.volume) lastVolume = audio.volume
  actions.change('volume', audio.volume ? 0 : lastVolume)
}
input('volume').oninput = () => actions.change('volume', +input('volume').value / 100)
input('warmth').oninput = () => actions.change('warmth', +input('warmth').value / 100)
input('pitch').oninput = () => actions.change('pitch', +input('pitch').value)
input('seek').oninput = () => audio.seek(+input('seek').value / 1000)
document
  .querySelectorAll<HTMLElement>('[data-rpm]')
  .forEach((b) => (b.onclick = () => actions.change('rpm', Number(b.dataset.rpm))))
setInterval(() => {
  if (!document.hidden && audio.rate > 0) timeline()
}, 150)
document.addEventListener('visibilitychange', timeline)
if ('mediaSession' in navigator) {
  navigator.mediaSession.setActionHandler('play', () => audio.play())
  navigator.mediaSession.setActionHandler('pause', () => audio.stop())
  navigator.mediaSession.setActionHandler('nexttrack', () => skip(1))
  navigator.mediaSession.setActionHandler('previoustrack', () => skip(-1))
}
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') toggleViews(false)
  if (document.querySelector('dialog[open]') || e.altKey || e.metaKey || e.ctrlKey) return
  if (e.code === 'Space') {
    if (e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) return
    e.preventDefault()
    if (!e.repeat) actions.play()
  } else if (e.code === 'KeyC' && !e.repeat) actions.cue()
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
    if (e.target instanceof HTMLInputElement) return
    e.preventDefault()
    if (audio.duration) audio.seek(audio.progress + (e.key === 'ArrowLeft' ? -5 : 5) / audio.duration)
  }
})
function toggleViews(open: boolean) {
  el('presets').hidden = !open
  btn('views').setAttribute('aria-expanded', String(open))
}
btn('views').onclick = () => toggleViews(!!el('presets').hidden)
document.addEventListener('pointerdown', (e) => {
  if (!el('camera').contains(e.target as Node)) toggleViews(false)
})
const views = document.querySelectorAll<HTMLButtonElement>('[data-view]')
views.forEach(
  (b, i) =>
    (b.onclick = () => {
      room?.view(i)
      el('view-name').textContent = b.textContent
      views.forEach((v) => buttonState(v, v === b))
      toggleViews(false)
      btn('views').focus()
    }),
)
btn('fullscreen').hidden = !document.fullscreenEnabled
btn('fullscreen').onclick = () =>
  document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()
document.onfullscreenchange = () =>
  symbol(
    btn('fullscreen'),
    document.fullscreenElement ? 'exit' : 'expand',
    document.fullscreenElement ? 'Exit full screen' : 'Full screen',
  )
document.querySelectorAll('dialog').forEach((d) => {
  d.querySelector('button.close')!.addEventListener('click', () => d.close())
  d.onclick = (e) => {
    if (e.target !== d) return
    const r = d.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) d.close()
  }
})
btn('share').onclick = async () => {
  const url =
    current.source === 'spotify'
      ? audio.spotify!.link('track', current.id)
      : current.source === 'audius'
        ? api.link(current)
        : location.origin + '/'
  try {
    if (navigator.share && (current.source === 'audius' || current.source === 'spotify'))
      await navigator.share({ title: current.title, url })
    else {
      await navigator.clipboard.writeText(url)
      notify(
        current.source === 'audius' || current.source === 'spotify'
          ? 'Record link copied'
          : 'Player link copied. Audius records include the track.',
      )
    }
  } catch (e) {
    if ((e as DOMException).name !== 'AbortError') window.prompt('Copy link', url)
  }
}
for (const [color, hex] of Object.entries(wax)) {
  const label = document.createElement('label'),
    radio = document.createElement('input')
  radio.type = 'radio'
  radio.value = color
  radio.name = 'vinyl'
  radio.style.backgroundColor = hex
  label.append(radio, color[0].toUpperCase() + color.slice(1))
  el('colors').append(label)
}
btn('editing').onclick = btn('details').onclick = () => {
  input('song').value = current.title
  input('credit').value = current.artist
  edit.querySelector<HTMLInputElement>('input[value="' + current.color + '"]')!.checked = true
  edit.showModal()
}
el('metadata').onsubmit = (e) => {
  e.preventDefault()
  const title = input('song').value.trim(),
    artist = input('credit').value.trim()
  if (!title || !artist) {
    notify('Enter a title and an artist.')
    return
  }
  prefs.edits[key(current)] = { title, artist }
  prefs.colors[current.record] = edit.querySelector<HTMLInputElement>('input:checked')!.value as Vinyl
  current = edited(current)
  void persist()
  void paint()
  void fill()
  edit.close()
}

function toggle(collection: string[], id: string) {
  const i = collection.indexOf(id)
  if (i < 0) collection.push(id)
  else collection.splice(i, 1)
  void persist()
  readout()
  if (drawer.open) render()
}
async function saveRecord(t: Track) {
  if (t.source !== 'audius' || library.some((x) => key(x) === key(t))) return true
  try {
    await shelf.save(t)
    if (!library.some((x) => key(x) === key(t))) library.push(t)
    index = library.findIndex((x) => key(x) === key(current))
    void fill()
    return true
  } catch {
    notify('Could not save this record.')
    return false
  }
}
async function likeTrack(t: Track, id = key(t)) {
  if (await saveRecord(t)) toggle(prefs.likes, id)
}
btn('like').onclick = () => likeTrack(current)
function element<K extends keyof HTMLElementTagNameMap>(type: K, text = '') {
  const node = document.createElement(type)
  node.textContent = text
  return node
}
function action(name: Icon, label: string, fn: () => void, active?: boolean) {
  const b = element('button')
  b.className = 'fav'
  symbol(b, name, label)
  if (active !== undefined) buttonState(b, active)
  b.onclick = fn
  return b
}
function star(artist: string) {
  return action(
    'star',
    'Follow ' + artist,
    () => toggle(prefs.artists, artist),
    prefs.artists.includes(artist),
  )
}
function rowFor(t: Track, album?: Track[]) {
  const row = element('div'),
    pick = element('button'),
    info = element('div'),
    img = element('img')
  row.className = 'row'
  info.className = 'info'
  img.alt = ''
  const multi = album && album.length > 1
  info.append(
    element('b', multi ? t.album : t.title),
    element('span', t.artist + (multi ? ' · ' + album.length + ' tracks' : '')),
  )
  pick.append(img, info)
  pick.onclick = () => (multi ? showAlbum(album) : choose(t))
  row.append(pick)
  const like = multi ? t.record : key(t)
  row.append(
    action(
      'heart',
      multi ? 'Like record' : 'Like track',
      () => likeTrack(t, like),
      prefs.likes.includes(like),
    ),
    star(t.artist),
  )
  if (t.source === 'audius') {
    const saved = library.some((x) => key(x) === key(t))
    const save = action(saved ? 'check' : 'plus', saved ? 'Saved to crate' : 'Save to crate', async () => {
      if (await saveRecord(t)) render()
    })
    save.disabled = saved
    row.append(save)
  }
  list.append(row)
  thumbs.observe(img)
  artSources.set(img, t)
}
const artSources = new WeakMap<HTMLImageElement, Track>()
const thumbs = new IntersectionObserver((entries) => {
  for (const e of entries)
    if (e.isIntersecting) {
      const img = e.target as HTMLImageElement
      thumbs.unobserve(img)
      void art(artSources.get(img)!).then((c) => (img.src = c.toDataURL('image/jpeg', 0.85)))
    }
})
let albumId = '',
  results: Track[] = [],
  artists: Artist[] = [],
  message = '',
  onlineTitle = 'Trending on Audius'
function showAlbum(album: Track[]) {
  albumId = album[0].record
  const back = element('button', 'Back to records')
  back.onclick = () => {
    albumId = ''
    render()
  }
  list.replaceChildren(back, element('h3', album[0].album))
  album.forEach((t) => rowFor(t))
}
function render() {
  const scroll = list.scrollTop
  thumbs.disconnect()
  list.replaceChildren()
  tabs.forEach((b, i) => buttonState(b, i === tab))
  el('local').hidden = tab !== 0
  el('search').hidden = tab !== 1
  el('spotify-panel').hidden = tab !== 4
  list.hidden = tab === 4
  if (tab === 4) {
    void initSpotify()
    return
  }
  const records = group(library.map(edited))
  if (albumId) {
    const album = records.find((a) => a[0].record === albumId)
    if (album) {
      showAlbum(album)
      return
    }
  }
  if (tab === 1) {
    if (message) list.append(element('p', message))
    else {
      for (const a of artists) {
        const row = element('div'),
          b = element('button', a.name)
        row.className = 'row'
        b.onclick = () => browse('', a)
        row.append(b, star(a.name))
        list.append(row)
      }
      list.append(element('h3', onlineTitle))
      results.forEach((t) => rowFor(edited(t)))
      if (!results.length) list.append(element('p', 'No tracks found. Try another name.'))
    }
  } else {
    if (tab === 3) {
      for (const artist of prefs.artists) {
        const row = element('div')
        row.className = 'row'
        const b = element('button', artist)
        b.onclick = () => {
          tab = 1
          input('query').value = artist
          void browse(artist)
        }
        row.append(b, star(artist))
        list.append(row)
      }
    }
    for (const album of records) {
      if (tab === 2 && !prefs.likes.includes(album[0].record)) {
        album.filter((t) => prefs.likes.includes(key(t))).forEach((t) => rowFor(t))
      } else if (tab !== 3 || album.some((t) => prefs.artists.includes(t.artist))) rowFor(album[0], album)
    }
    if (!list.childElementCount)
      list.append(
        element(
          'p',
          tab === 2
            ? 'Like a record or track to keep it here.'
            : 'Star an artist in the crate to follow them here.',
        ),
      )
  }
  list.scrollTop = scroll
}
async function browse(query = '', artist?: Artist) {
  message = 'Finding records…'
  render()
  try {
    const response = await api.browse(query, artist)
    results = response.tracks
    artists = response.artists
    onlineTitle = artist?.name ?? (query ? 'Tracks' : 'Trending on Audius')
    message = ''
  } catch (e) {
    if ((e as Error).name === 'AbortError') return
    message = 'Audius is unavailable. Check your connection and search again.'
  }
  if (tab === 1) render()
}
tabs.forEach(
  (b, i) =>
    (b.onclick = () => {
      tab = i
      albumId = ''
      list.scrollTop = 0
      if (i === 1 && !results.length) void browse(input('query').value.trim())
      else render()
    }),
)
el('search').onsubmit = (e) => {
  e.preventDefault()
  void browse(input('query').value.trim())
}

async function ingest(job: Promise<Track[] | undefined>, handle?: FileSystemDirectoryHandle) {
  try {
    const tracks = await job
    if (!tracks && handle) {
      const b = element('button', 'Reconnect Folder · ' + handle.name)
      b.onclick = () => {
        b.remove()
        void ingest(local.connect(handle, true), handle)
      }
      el('reconnect').append(b)
      return
    }
    if (!tracks) return
    if (!tracks.length) {
      notify('No supported audio files found.')
      return
    }
    const ids = new Map(library.map((track, i) => [key(track), i]))
    for (const t of tracks) {
      const position = ids.get(key(t))
      if (position === undefined) library.push(t)
      else library[position] = t
    }
    if (!handle) {
      tab = 0
      albumId = ''
      notify('Imported ' + tracks.length + ' tracks')
    }
    void fill()
    render()
  } catch (e) {
    if ((e as Error).name !== 'AbortError')
      notify('Could not open the folder. Try dropping audio files here.')
  }
}
btn('add').onclick = () => ingest(local.pick(input('files')))
input('files').onchange = () => {
  void ingest(local.input(input('files').files!))
  input('files').value = ''
}
document.ondragover = (e) => e.preventDefault()
document.ondrop = (e) => {
  e.preventDefault()
  if (e.dataTransfer) void ingest(local.drop(e.dataTransfer))
}
async function openShared() {
  const hash = location.hash
  if (!hash) return
  try {
    const track = await api.shared(hash)
    if (track && location.hash === hash) load(track, -1, false, true)
  } catch {
    notify('Could not load the shared Audius record.')
  }
}
load(current)
void fill()
for (const folder of folders) void ingest(local.connect(folder), folder)
el('spotify-form').querySelector('button')!.disabled = true
if (callback) {
  void initSpotify(callback)
  callback = undefined
  tab = 4
  actions.crate()
} else {
  void shelf.hasSpotifyRefresh().then((saved) => {
    if (saved) void initSpotify()
  }).catch(() => {})
}
window.onhashchange = openShared
void openShared()
try {
  room = await setupScene(el('room'), audio, actions, el('tip'))
  void fill()
  await paint()
  el('loading').hidden = true
} catch {
  el('loading').textContent = '3D view unavailable. Use the player below.'
}
