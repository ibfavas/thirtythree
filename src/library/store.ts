import { openDB, type DBSchema } from 'idb'
import type { Track, Vinyl, Controls } from '../types'
import type { LocalTags } from './localTrack'

export interface LocalMeta extends LocalTags {
  id: string
  fingerprint: string
  coverHash: string | null
  updatedAt: number
}
export interface CoverArt {
  coverHash: string
  blob: Blob
  mimeType: 'image/webp'
  width: number
  height: number
}
interface Shelf extends DBSchema {
  localTrackMetaCache: { key: string; value: LocalMeta }
  coverArtCache: { key: string; value: CoverArt }
  folders: { key: string; value: FileSystemDirectoryHandle }
  records: { key: string; value: Track }
  settings: { key: string; value: Preferences }
}
interface Preferences extends Pick<Controls, 'volume' | 'warmth' | 'pitch' | 'rpm'> {
  likes: string[]
  artists: string[]
  edits: Record<string, { title: string; artist: string }>
  colors: Record<string, Vinyl>
}
export const defaults: Preferences = {
  likes: [],
  artists: [],
  edits: {},
  colors: {},
  volume: 0.76,
  warmth: 0.32,
  rpm: 33,
  pitch: 0,
}
export const db = openDB<Shelf>('thirtythree', 4, {
  upgrade(db, oldVersion) {
    const stores = ['folders', 'records', 'settings'] as const
    if (oldVersion === 0) {
      for (const name of stores) db.createObjectStore(name)
    } else if (oldVersion === 2) {
      // Version 2 added a separate credentials store. Preserve the three library stores.
      for (const name of Array.from(db.objectStoreNames)) {
        if (!stores.some((store) => store === name)) db.deleteObjectStore(name)
      }
      // An interrupted sign-in can leave a pending transaction in this tab.
      try {
        for (const key of Object.keys(sessionStorage)) {
          if (/^thirtythree\.[^.]+\.login$/.test(key)) sessionStorage.removeItem(key)
        }
      } catch {
        // Disabled tab storage must not roll back the database upgrade.
      }
    }
    db.createObjectStore('localTrackMetaCache', { keyPath: 'id' })
    db.createObjectStore('coverArtCache', { keyPath: 'coverHash' })
  },
})
export const shelf = {
  async restore() {
    const store = await db
    const preferences = (await store.get('settings', 'preferences')) ?? defaults
    return { preferences, online: await store.getAll('records'), folders: await store.getAll('folders') }
  },
  async folder(handle: FileSystemDirectoryHandle) {
    await (await db).put('folders', handle, handle.name)
  },
  async save(track: Track) {
    await (await db).put('records', track, track.id)
  },
  async settings(p: Preferences) {
    await (await db).put('settings', p, 'preferences')
  },
}

export const demos: Track[] = [
  {
    source: 'demo',
    id: 'rhodes',
    title: 'Midnight Rhodes Loop',
    artist: 'ThirtyThree',
    album: 'Midnight Rhodes',
    record: 'demo:rhodes',
    color: 'black',
    seconds: (32 * 60) / 84,
  },
  {
    source: 'demo',
    id: 'dub',
    title: 'Rainy Dub Study',
    artist: 'ThirtyThree',
    album: 'Rainy Dub Study',
    record: 'demo:dub',
    color: 'black',
    seconds: (32 * 60) / 72,
  },
]
export function group(tracks: Track[]) {
  const records = new Map<string, Track[]>()
  for (const t of tracks) {
    const album = records.get(t.record)
    if (!album) records.set(t.record, [t])
    else album.push(t)
  }
  return [...records.values()].map((a) => a.sort((x, y) => (x.number ?? 0) - (y.number ?? 0)))
}
