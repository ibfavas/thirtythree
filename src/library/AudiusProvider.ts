import { wax, type Track, type Vinyl } from '../types'

export interface Artist {
  id: string
  name: string
}
interface Song {
  id: string
  title: string
  user: Artist
  artwork?: { '480x480'?: string; '1000x1000'?: string }
  duration: number
  is_streamable?: boolean
  is_stream_gated?: boolean
}
const valid = (id: string) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id)
function song(t: Song): Track {
  if (!valid(t.id) || typeof t.user?.name !== 'string' || typeof t.title !== 'string' || !t.title)
    throw Error('Invalid Audius response')
  const cover = t.artwork?.['480x480'] ?? t.artwork?.['1000x1000']
  return {
    source: 'audius',
    id: t.id,
    artist: t.user.name,
    album: t.title,
    title: t.title,
    record: 'audius:' + t.id,
    color: 'black',
    seconds: t.duration,
    cover: cover?.startsWith('https://') ? cover : undefined,
  }
}

async function request<T>(path: string, query = '', signal?: AbortSignal) {
  const url = new URL('https://api.audius.co/v1/' + path)
  url.searchParams.set('app_name', 'ThirtyThree')
  url.searchParams.set('limit', '24')
  if (query) url.searchParams.set('query', query)
  const res = await fetch(url, { signal })
  if (!res.ok) throw Error('Audius returned ' + res.status)
  return (await res.json()).data as T
}

export class AudiusProvider {
  private controller?: AbortController
  async browse(query = '', artist?: Artist) {
    this.controller?.abort()
    const { signal } = (this.controller = new AbortController())
    const path = artist
      ? 'users/' + encodeURIComponent(artist.id) + '/tracks'
      : query
        ? 'tracks/search'
        : 'tracks/trending'
    const [tracks, artists] = await Promise.all([
      request<Song[]>(path, query, signal),
      query && !artist ? request<Artist[]>('users/search', query, signal) : [],
    ])
    return {
      tracks: tracks.filter((t) => t.is_streamable !== false && !t.is_stream_gated).map(song),
      artists: artists.filter((a) => valid(a.id) && typeof a.name === 'string').slice(0, 5),
    }
  }
  async shared(hash: string) {
    const match = /^#track=([a-zA-Z0-9_-]{1,64})(?:&vinyl=([a-z]+))?$/.exec(hash)
    if (!match) return
    const [, id, color = 'black'] = match
    if (!Object.hasOwn(wax, color)) return
    const t = song(await request<Song>('tracks/' + id))
    t.color = color as Vinyl
    return t
  }
  link(track: Track) {
    return location.origin + '/#track=' + encodeURIComponent(track.id) + '&vinyl=' + track.color
  }
}
