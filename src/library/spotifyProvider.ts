import { shelf, type SpotifyLogin } from './store'
import type { Track } from '../types'

const scopes = 'streaming user-library-read user-follow-read user-read-private'
const transaction = 'thirtythree.spotify.login'
const refreshAhead = 60000
const allowedOrigin =
  location.origin === 'http://127.0.0.1:3333' ||
  (location.protocol === 'https:' && location.hostname !== 'localhost')
export const redirectURI = allowedOrigin ? location.origin + '/callback' : ''
const sdkURL = 'https://sdk.scdn.co/spotify-player.js'

type Song = {
  id: string
  name: string
  artists: { name: string }[]
  album: { name: string; images: { url: string }[] }
}
type Playback = { paused: boolean; duration: number; position: number; track_window: { current_track: Song } }
interface Player {
  addListener(event: 'player_state_changed', callback: (state: Playback | null) => void): void
  addListener(event: string, callback: () => void): void
  connect(): Promise<boolean>
  disconnect(): void
  activateElement(): Promise<void>
  resume(): Promise<void>
  pause(): Promise<void>
  previousTrack(): Promise<void>
  nextTrack(): Promise<void>
  seek(ms: number): Promise<void>
  setVolume(volume: number): Promise<void>
}
declare global {
  interface Window {
    Spotify?: {
      Player: new (options: {
        name: string
        volume: number
        getOAuthToken: (callback: (token: string) => void) => void
      }) => Player
    }
    onSpotifyWebPlaybackSDKReady?: () => void
  }
}

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}
const random = () => base64url(crypto.getRandomValues(new Uint8Array(32)))
function validID(id: string) {
  return typeof id === 'string' && /^[a-zA-Z0-9]{22}$/.test(id)
}
function coverURL(song: Song) {
  const url = song.album.images?.[0]?.url
  return /^https:\/\/[a-z0-9.-]+\.(scdn\.co|spotifycdn\.com)\//i.test(url) ? url : undefined
}

// Keep the verifier only across the same-tab redirect. Consume it once, even on denial.
export async function authorize(clientId: string, remember: boolean) {
  if (!redirectURI || !/^[a-f0-9]{32}$/i.test(clientId)) throw Error('Enter a valid Spotify Client ID.')
  const verifier = random(),
    state = random()
  const challenge = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  await shelf.setSpotifyID(clientId)
  sessionStorage.setItem(
    transaction,
    JSON.stringify({ verifier, state, clientId, remember, created: Date.now() }),
  )
  const params = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectURI,
    scope: scopes,
    code_challenge_method: 'S256',
    code_challenge: base64url(new Uint8Array(challenge)),
    state,
  })
  location.assign('https://accounts.spotify.com/authorize?' + params)
}

async function sdk() {
  if (window.Spotify) return window.Spotify
  await new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    const finish = (ok: boolean) => {
      clearTimeout(timeout)
      delete window.onSpotifyWebPlaybackSDKReady
      if (ok) resolve()
      else {
        script.remove()
        reject(Error('Spotify SDK could not load.'))
      }
    }
    const timeout = window.setTimeout(() => finish(false), 18000)
    window.onSpotifyWebPlaybackSDKReady = () => finish(true)
    script.onerror = () => finish(false)
    script.src = sdkURL
    document.head.append(script)
  })
  if (!window.Spotify) throw Error('Spotify SDK unavailable.')
  return window.Spotify
}

interface SpotifyItem {
  type: 'track' | 'artist'
  id: string
  title: string
  artist?: string
}
export class SpotifyProvider {
  private player?: Player
  private login: SpotifyLogin = { clientId: '' }
  private remember = false
  private access = ''
  private expires = 0
  private refreshTimer?: number
  private renewing?: Promise<string>
  private lifetime = new AbortController()
  private offset = 0
  private since = 0
  private paused = true
  private length = 0
  constructor(
    private playback: (track: Track | null, paused: boolean) => void,
    private status: (message: string) => void,
  ) {}
  link(type: 'track' | 'artist', id: string) {
    return 'https://open.spotify.com/' + type + '/' + encodeURIComponent(id)
  }
  get time() {
    return Math.min(this.length, this.offset + (this.paused ? 0 : (performance.now() - this.since) / 1000))
  }
  private async exchange(params: Record<string, string>) {
    const { signal } = this.lifetime
    const login = this.login
    const res = await fetch('https://accounts.spotify.com/api/token', {
      method: 'POST',
      redirect: 'error',
      signal,
      body: new URLSearchParams({ client_id: login.clientId, ...params }),
    })
    if (!res.ok) {
      if (this.remember && login.refreshToken && (res.status === 400 || res.status === 401))
        await shelf.updateSpotifyRefresh(login, '', 0)
      throw Error('Spotify authorization failed. Reconnect to try again.')
    }
    const data = await res.json()
    signal.throwIfAborted()
    if (
      typeof data.access_token !== 'string' ||
      !data.access_token ||
      !Number.isFinite(data.expires_in) ||
      data.expires_in <= 0
    )
      throw Error('Invalid Spotify response.')
    // A refresh response may omit refresh_token when the existing one is still valid.
    const refreshToken = data.refresh_token ?? login.refreshToken
    if (!refreshToken || typeof refreshToken !== 'string') throw Error('Missing Spotify refresh token.')
    const expires = Date.now() + data.expires_in * 1000
    if (this.remember) {
      await shelf.updateSpotifyRefresh(login, refreshToken, expires)
      signal.throwIfAborted()
    }
    this.access = data.access_token
    this.login = { clientId: login.clientId, refreshToken }
    this.expires = expires
    clearTimeout(this.refreshTimer)
    this.refreshTimer = window.setTimeout(() => {
      void this.token().catch(() => {
        if (!signal.aborted) this.status('Could not refresh Spotify. Check your connection or sign in again.')
      })
    }, Math.max(1000, expires - Date.now() - refreshAhead))
    return this.access
  }
  private async token() {
    if (this.access && Date.now() + refreshAhead < this.expires) return this.access
    if (!this.login.refreshToken) throw Error('Reconnect Spotify to continue.')
    if (!this.renewing)
      this.renewing = this.exchange({
        grant_type: 'refresh_token',
        refresh_token: this.login.refreshToken,
      }).finally(() => {
        this.renewing = undefined
      })
    return this.renewing
  }

  private async callback(params: URLSearchParams) {
    const raw = sessionStorage.getItem(transaction)
    sessionStorage.removeItem(transaction)
    const pending = raw && JSON.parse(raw)
    const code = params.get('code')
    if (
      !redirectURI ||
      !pending ||
      typeof pending.state !== 'string' ||
      !/^[\w-]{43}$/.test(pending.state) ||
      params.get('state') !== pending.state ||
      params.getAll('state').length !== 1 ||
      !Number.isFinite(pending.created) ||
      Date.now() - pending.created > 600000 ||
      Date.now() < pending.created ||
      !/^[\w-]{43}$/.test(pending.verifier) ||
      !/^[a-f0-9]{32}$/i.test(this.login.clientId) ||
      pending.clientId !== this.login.clientId
    ) {
      throw Error('Login expired or not recognized. Start a new Spotify connection.')
    }
    if (params.has('error') || !code || params.getAll('code').length !== 1)
      throw Error('Spotify authorization canceled.')
    this.remember = pending.remember === true
    try {
      await this.exchange({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectURI,
        code_verifier: pending.verifier,
      })
    } finally {
      delete pending.verifier
    }
  }

  async connect(volume: number, login: SpotifyLogin, callback?: URLSearchParams) {
    this.login = login
    if (callback) await this.callback(callback)
    else {
      this.remember = true
      await this.token()
    }
    this.lifetime.signal.throwIfAborted()
    const spotify = await sdk()
    this.lifetime.signal.throwIfAborted()
    const player = (this.player = new spotify.Player({
      name: 'ThirtyThree',
      volume,
      getOAuthToken: (callback) => {
        void this.token()
          .then((token) => {
            if (this.player === player) callback(token)
          })
          .catch(() => {
            if (this.player === player) this.status('Session expired. Reconnect Spotify.')
          })
      },
    }))
    const listen = (event: string, message: string) =>
      player.addListener(event, () => {
        if (this.player !== player) return
        this.status(message)
        if (event !== 'ready' && event !== 'autoplay_failed') this.playback(null, true)
      })
    listen('ready', 'Choose ThirtyThree in Spotify’s device picker, then play a track.')
    listen('not_ready', 'Device offline. Reconnect Spotify to continue.')
    listen('account_error', 'Spotify Premium is required for browser playback.')
    listen('authentication_error', 'Spotify sign-in failed. Reconnect to continue.')
    listen('initialization_error', 'This browser cannot play protected Spotify audio.')
    listen('playback_error', 'Spotify could not play that track.')
    listen('autoplay_failed', 'Press Play to allow Spotify playback.')
    player.addListener('player_state_changed', (state) => {
      if (player !== this.player) return
      const song = state?.track_window?.current_track
      if (!state || !song || !validID(song.id)) {
        this.playback(null, true)
        return
      }
      this.offset = state.position / 1000
      this.since = performance.now()
      this.paused = state.paused
      this.length = state.duration / 1000
      this.playback(
        {
          source: 'spotify',
          id: song.id,
          title: song.name,
          artist: song.artists.map((a) => a.name).join(', '),
          album: song.album.name,
          record: 'spotify:' + song.id,
          cover: coverURL(song),
          color: 'black',
          seconds: this.length,
        },
        state.paused,
      )
    })
    if (!(await player.connect())) throw Error('Could not connect the Spotify player.')
  }

  async library(): Promise<SpotifyItem[]> {
    const { signal } = this.lifetime
    const token = await this.token()
    const get = async (path: string) => {
      const response = await fetch('https://api.spotify.com/v1/me/' + path, {
        headers: { Authorization: 'Bearer ' + token },
        signal,
        redirect: 'error',
      })
      if (!response.ok) return null
      return response.json()
    }
    const [saved, followed] = await Promise.all([
      get('tracks?limit=10'),
      get('following?type=artist&limit=10'),
    ])
    const items: SpotifyItem[] = []
    for (const { track } of saved?.items ?? [])
      if (track && validID(track.id)) {
        items.push({
          type: 'track',
          id: track.id,
          title: track.name,
          artist: track.artists.map((a: { name: string }) => a.name).join(', '),
        })
      }
    for (const artist of followed?.artists?.items ?? [])
      if (validID(artist.id)) {
        items.push({ type: 'artist', id: artist.id, title: artist.name })
      }
    signal.throwIfAborted()
    return items
  }
  control(action: 'resume' | 'pause' | 'previousTrack' | 'nextTrack' | 'seek' | 'setVolume', value = 0) {
    const p = this.player
    if (!p) return
    if (action === 'resume') void p.activateElement().catch(() => {})
    const result =
      action === 'seek'
        ? p.seek(Math.round(value * 1000))
        : action === 'setVolume'
          ? p.setVolume(value)
          : p[action]()
    void result.catch(() => {
      if (this.player === p) this.status('Spotify did not respond. Check the selected device.')
    })
  }
  async wipe() {
    const player = this.player
    this.player = undefined
    this.lifetime.abort()
    clearTimeout(this.refreshTimer)
    this.access = ''
    this.login = { clientId: '' }
    this.expires = 0
    this.renewing = undefined
    try {
      player?.disconnect()
    } finally {
      try {
        sessionStorage.removeItem(transaction)
        this.playback(null, true)
      } finally {
        await shelf.setSpotifyID('')
      }
    }
  }
}
