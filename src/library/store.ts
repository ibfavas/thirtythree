import { openDB, type DBSchema } from 'idb'
import type { Track, Vinyl, Controls } from '../types'

export type SpotifyLogin = { clientId: string; refreshToken?: string }

interface Shelf extends DBSchema {
  spotify: { key: 'clientId' | 'refreshToken' | 'expiresAt'; value: string }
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
const db = openDB<Shelf>('thirtythree', 2, {
  upgrade(db, oldVersion) {
    db.createObjectStore('spotify')
    if (oldVersion >= 1) return
    db.createObjectStore('folders')
    db.createObjectStore('records')
    db.createObjectStore('settings')
  },
})
export const shelf = {
  async restore() {
    const store = await db
    const preferences = (await store.get('settings', 'preferences')) ?? defaults
    return { preferences, online: await store.getAll('records'), folders: await store.getAll('folders') }
  },
  async hasSpotifyRefresh() {
    return !!(await (await db).getKey('spotify', 'refreshToken'))
  },
  async spotify(): Promise<SpotifyLogin> {
    const store = (await db).transaction('spotify').store
    return { clientId: (await store.get('clientId')) ?? '', refreshToken: await store.get('refreshToken') }
  },
  async setSpotifyID(value: string) {
    const tx = (await db).transaction('spotify', 'readwrite')
    await tx.store.clear()
    if (value) await tx.store.put(value, 'clientId')
    await tx.done
  },
  async updateSpotifyRefresh(login: SpotifyLogin, token: string, expiresAt: number) {
    // A late response must not undo a wipe or replace a token rotated by another tab.
    const tx = (await db).transaction('spotify', 'readwrite')
    if (
      (await tx.store.get('clientId')) === login.clientId &&
      (await tx.store.get('refreshToken')) === login.refreshToken
    ) {
      if (token) {
        await tx.store.put(token, 'refreshToken')
        await tx.store.put(String(expiresAt), 'expiresAt')
      } else {
        await tx.store.delete('refreshToken')
        await tx.store.delete('expiresAt')
      }
    }
    await tx.done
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
