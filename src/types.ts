export const wax = { black: '#111015', amber: '#e27818', bone: '#efe4c9', forest: '#146044' }
export type Vinyl = keyof typeof wax
export interface Track {
  id: string
  title: string
  album: string
  artist: string
  record: string
  color: Vinyl
  cover?: string
  file?: File
  serverId?: string
  number?: number
  seconds?: number
  source: 'demo' | 'local' | 'audius'
}
export interface Controls {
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
  scrub(progress: number): void
  endScrub(progress?: number): void
  select(index: number): void
  crate(): void
}
export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value))
