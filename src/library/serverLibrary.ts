import type { Track } from '../types'
import { localTags, localTrack } from './localTrack'
import type { ParsedFile } from './metadataWorker'
import { db, type CoverArt, type LocalMeta } from './store'

export interface ServerFile {
  id: string
  relPath: string
  name: string
  ext: string
  size: number
  mtimeMs: number
}
interface Feed {
  enabled: boolean
  rootName?: string
  tracks: ServerFile[]
}
const urls = new Map<string, string>()
const pending = new Map<string, { result: Promise<CoverArt>; users: number }>()
const fingerprint = (file: ServerFile) => `${file.size}:${file.mtimeMs}`

function coverURL(art: CoverArt) {
  let url = urls.get(art.coverHash)
  if (!url) {
    url = URL.createObjectURL(art.blob)
    urls.set(art.coverHash, url)
  }
  return url
}

async function resize(coverHash: string, picture: Blob): Promise<CoverArt> {
  const bitmap = await createImageBitmap(picture)
  try {
    const scale = Math.min(1, 512 / Math.max(bitmap.width, bitmap.height))
    const width = Math.max(1, Math.round(bitmap.width * scale))
    const height = Math.max(1, Math.round(bitmap.height * scale))
    const canvas = typeof OffscreenCanvas === 'function'
      ? new OffscreenCanvas(width, height)
      : Object.assign(document.createElement('canvas'), { width, height })
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, width, height)
    const blob = canvas instanceof HTMLCanvasElement
      ? await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 0.82))
      : await canvas.convertToBlob({ type: 'image/webp', quality: 0.82 })
    if (blob?.type !== 'image/webp') throw Error('WebP encoding unavailable')
    return { coverHash, blob, mimeType: 'image/webp', width, height }
  } finally {
    bitmap.close()
  }
}

async function save(meta: LocalMeta, art?: CoverArt) {
  const tx = (await db).transaction(['localTrackMetaCache', 'coverArtCache'], 'readwrite')
  const covers = tx.objectStore('coverArtCache')
  const putCover = async () => {
    if (art && (await covers.getKey(art.coverHash)) === undefined) await covers.add(art)
  }
  await Promise.all([tx.done, putCover(), tx.objectStore('localTrackMetaCache').put(meta)])
}

async function cacheMetadata(file: ServerFile, parsed: ParsedFile) {
  const { tags, hash } = parsed
  const meta: LocalMeta = {
    ...tags, id: file.id, fingerprint: fingerprint(file), coverHash: null, updatedAt: Date.now(),
  }
  if (!hash || !parsed.picture) {
    await save(meta).catch(() => undefined)
    return
  }
  let job = pending.get(hash)
  if (!job) {
    const picture = parsed.picture
    const result = db.then((store) => store.get('coverArtCache', hash))
      .catch(() => undefined)
      .then((cached) => cached ?? resize(hash, picture))
    job = { result, users: 0 }
    pending.set(hash, job)
  }
  parsed.picture = undefined
  job.users++
  try {
    const art = await job.result.catch(() => undefined)
    meta.coverHash = art?.coverHash ?? null
    await save(meta, art).catch(() => undefined)
    return art
  } finally {
    if (--job.users === 0) pending.delete(hash)
  }
}

async function prune(ids: Set<string>) {
  const tx = (await db).transaction(['localTrackMetaCache', 'coverArtCache'], 'readwrite')
  const metadata = tx.objectStore('localTrackMetaCache')
  const covers = tx.objectStore('coverArtCache')
  const clean = async () => {
    const [rows, hashes] = await Promise.all([metadata.getAll(), covers.getAllKeys()])
    const referenced = new Set<string>()
    const deletes: Promise<unknown>[] = []
    for (const row of rows) {
      if (!ids.has(row.id)) deletes.push(metadata.delete(row.id))
      else if (row.coverHash) referenced.add(row.coverHash)
    }
    const removed = hashes.filter((hash) => !referenced.has(hash))
    for (const hash of removed) deletes.push(covers.delete(hash))
    await Promise.all(deletes)
    return removed
  }
  const [, removed] = await Promise.all([tx.done, clean()])
  for (const hash of removed) {
    const url = urls.get(hash)
    if (url) URL.revokeObjectURL(url)
    urls.delete(hash)
  }
}

function idle() {
  return new Promise<void>((resolve) => {
    if (window.requestIdleCallback) window.requestIdleCallback(() => resolve(), { timeout: 150 })
    else setTimeout(resolve, 0)
  })
}

interface MetadataMiss {
  file: ServerFile
  path: string
  track: Track
}

async function scan(misses: MetadataMiss[], changed: (track: Track) => void) {
  let next = 0
  async function run() {
    const worker = new Worker(new URL('./metadataWorker.ts', import.meta.url), { type: 'module' })
    try {
      while (next < misses.length) {
        const { file, path, track } = misses[next++]
        await idle()
        const parsed = await new Promise<ParsedFile | null>((resolve, reject) => {
          worker.onmessage = (e) => resolve(e.data)
          worker.onerror = reject
          worker.postMessage(file)
        })
        if (!parsed) continue
        const art = await cacheMetadata(file, parsed)
        Object.assign(track, localTrack(path, parsed.tags))
        if (art) track.cover = coverURL(art)
        changed(track)
      }
    } finally {
      worker.terminate()
    }
  }
  await Promise.allSettled(Array.from({ length: Math.min(2, misses.length) }, run))
}

export async function serverLibrary() {
  const response = await fetch('/api/files', { credentials: 'same-origin', cache: 'no-store' })
  if (!response.ok) return
  const feed: Feed = await response.json()
  if (feed.enabled !== true || !Array.isArray(feed.tracks)) return
  const store = await db.catch(() => undefined)
  const rows = await store?.getAll('localTrackMetaCache').catch(() => []) ?? []
  const cache = new Map(rows.map((row) => [row.id, row]))
  const misses: MetadataMiss[] = []
  const coverStore = store?.transaction('coverArtCache').store
  const covers = new Map<string, Promise<CoverArt | undefined>>()
  const tracks = await Promise.all(feed.tracks.map(async (file) => {
    if (!/^[a-f0-9]{64}$/.test(file.id)) throw Error('Invalid local track ID')
    const path = feed.rootName ? feed.rootName + '/' + file.relPath : file.relPath
    const row = cache.get(file.id)
    const hit = row?.fingerprint === fingerprint(file) ? row : undefined
    const track = localTrack(path, hit ?? localTags(file.name))
    track.serverId = file.id
    if (hit?.coverHash && coverStore) {
      const hash = hit.coverHash
      if (!covers.has(hash)) covers.set(hash, coverStore.get(hash).catch(() => undefined))
      const art = await covers.get(hash)
      if (art) track.cover = coverURL(art)
    }
    if (!hit || (hit.coverHash && !track.cover)) misses.push({ file, path, track })
    return track
  }))
  return {
    tracks,
    async sync(changed: (track: Track) => void) {
      await scan(misses, changed)
      await prune(new Set(feed.tracks.map((file) => file.id))).catch(() => undefined)
    },
  }
}
