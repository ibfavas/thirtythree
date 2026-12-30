export const wax = { black: '#111015', amber: '#e27818', bone: '#efe4c9', forest: '#146044' }
export type Vinyl = keyof typeof wax
export interface Track {
  id: string
  title: string
  album: string
  artist: string
  record: string
  artistId?: string
  color: Vinyl
  cover?: string
  file?: File
  number?: number
  seconds?: number
  source: 'demo' | 'local' | 'audius' | 'spotify'
}
export interface Controls {
  readonly spotifyActive: boolean
  volume: number
  warmth: number
  rpm: 33 | 45
  pitch: number
  powered: boolean
  playing: boolean
  rate: number
  progress: number
  down: boolean
}
export interface Actions {
  play(): void
  cue(): void
  power(): void
  change(key: 'volume' | 'warmth' | 'pitch' | 'rpm', value: number): void
  seek(progress: number): void
  select(index: number): void
  crate(): void
}
export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value))
