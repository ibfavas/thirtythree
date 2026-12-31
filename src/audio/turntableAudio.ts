import { clamp, type Controls, type Track } from '../types'
import { groove } from './grooves'

export class TurntableAudio implements Controls {
  volume = 0.76
  warmth = 0.32
  rpm: 33 | 45 = 33
  pitch = 0
  powered = true
  playing = false
  rate = 0
  down = false
  private media = new Audio()
  private ctx?: AudioContext
  private master?: GainNode
  private dust?: GainNode
  private drive?: WaveShaperNode
  private input?: MediaElementAudioSourceNode
  private url = ''
  private direct = false
  private runout = false
  private ramp?: number
  private drop?: number
  private seekTo = 0
  private scrubPosition?: number
  private lastScrubSeek = -Infinity
  private track?: Track
  private demos = new Map<string, Blob>()
  private curve = new Float32Array(1024)
  constructor(
    private notify: (message: string) => void,
    private updated: () => void,
  ) {}
  get duration() {
    return this.media.duration || this.track?.seconds || 0
  }
  get time() {
    if (this.scrubPosition !== undefined) return this.scrubPosition * this.duration
    return this.media.currentTime || this.seekTo
  }
  get progress() {
    return this.scrubPosition ?? (this.duration ? clamp(this.time / this.duration) : 0)
  }
  private get target() {
    return (this.rpm === 45 ? 1.35 : 1) * (1 + this.pitch / 100)
  }

  private connect() {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext())
      this.master = ctx.createGain()
      this.master.connect(ctx.destination)
      this.drive = ctx.createWaveShaper()
      this.drive.connect(this.master)
      this.dust = ctx.createGain()
      this.dust.connect(this.master)
      const source = ctx.createBufferSource()
      const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * 1.8), ctx.sampleRate)
      const samples = buffer.getChannelData(0)
      let click = 0
      for (let i = 0; i < samples.length; i++) {
        if (Math.random() < 0.00073) click = Math.random() ** 3
        click *= 0.91
        samples[i] = (Math.random() * 2 - 1) * (0.008 + click)
      }
      source.buffer = buffer
      source.loop = true
      source.connect(this.dust)
      source.start()
    }
    if (!this.input && !this.direct) {
      this.input = this.ctx.createMediaElementSource(this.media)
      this.input.connect(this.drive!)
    }
    void this.ctx.resume()
    this.mix()
  }
  private mix() {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    this.master!.gain.setTargetAtTime(this.volume, now, 0.016)
    if (this.direct) this.media.volume = this.volume
    const amount = 1 + this.warmth * 2
    for (let i = 0; i < this.curve.length; i++) {
      const x = i / 511.5 - 1
      this.curve[i] = x * (1 - this.warmth) + (this.warmth * Math.tanh(x * amount)) / Math.tanh(amount)
    }
    this.drive!.curve = this.curve
    this.dust!.gain.setTargetAtTime(this.down ? (this.runout ? 0.16 : 0.064 * this.warmth) : 0, now, 0.018)
  }
  private thump() {
    const ctx = this.ctx!
    const osc = ctx.createOscillator(),
      g = ctx.createGain(),
      t = ctx.currentTime
    osc.frequency.setValueAtTime(122, t)
    osc.frequency.exponentialRampToValueAtTime(31, t + 0.11)
    g.gain.setValueAtTime(0.23, t)
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.21)
    osc.connect(g).connect(this.master!)
    osc.onended = () => {
      osc.disconnect()
      g.disconnect()
    }
    osc.start()
    osc.stop(t + 0.22)
  }
  private releaseMedia() {
    this.scrubPosition = undefined
    this.lastScrubSeek = -Infinity
    this.input?.disconnect()
    this.input = undefined
    this.media.onended = this.media.onerror = this.media.onloadedmetadata = null
    this.media.pause()
    this.media.removeAttribute('src')
    this.media.load()
  }
  private setSource(direct: boolean) {
    this.releaseMedia()
    const el = (this.media = new Audio())
    this.direct = direct
    if (!direct) el.crossOrigin = 'anonymous'
    el.preservesPitch = false
    el.preload = this.track?.source === 'audius' ? 'none' : 'metadata'
    el.onended = () => {
      if (el !== this.media || !this.playing) return
      this.runout = true
      this.playing = false
      this.mix()
      this.update()
    }
    el.onloadedmetadata = () => {
      if (el !== this.media) return
      if (this.seekTo) el.currentTime = this.seekTo
      this.updated()
    }
    el.onerror = () => {
      if (el !== this.media) return
      if (!direct && this.track?.source === 'audius') {
        this.setSource(true)
        if (this.playing) this.begin()
      } else {
        this.stop()
        this.notify('Can’t play this track. Check the connection or choose another record.')
      }
    }
    el.src = this.url
  }
  load(track: Track) {
    clearInterval(this.ramp)
    clearTimeout(this.drop)
    this.playing = this.down = this.runout = false
    this.rate = this.seekTo = 0
    this.track = track
    if (this.url.startsWith('blob:')) URL.revokeObjectURL(this.url)
    if (track.source === 'demo' && !this.demos.has(track.id))
      this.demos.set(track.id, groove(track.id === 'dub'))
    this.url =
      track.source === 'audius'
        ? 'https://api.audius.co/v1/tracks/' + encodeURIComponent(track.id) + '/stream?app_name=ThirtyThree'
        : track.serverId
          ? '/api/track/' + track.serverId
          : URL.createObjectURL(track.file ?? this.demos.get(track.id)!)
    this.setSource(false)
    this.mix()
    this.update()
  }
  metadata(track: Track, art: string) {
    if ('mediaSession' in navigator)
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album,
        artwork: [{ src: art, sizes: '512x512', type: 'image/jpeg' }],
      })
  }
  private update() {
    if ('mediaSession' in navigator)
      navigator.mediaSession.playbackState = this.playing ? 'playing' : 'paused'
    this.updated()
  }
  private setRate(speed: number) {
    this.rate = speed
    // Chromium rejects playbackRate below 1/16. Keep the mechanical rate independent.
    try {
      this.media.playbackRate = Math.max(0.05, speed)
    } catch {
      this.media.playbackRate = Math.max(0.0625, speed)
    }
  }
  private motor(target: number, ms: number) {
    clearInterval(this.ramp)
    const start = this.rate,
      at = performance.now()
    this.ramp = window.setInterval(() => {
      const f = clamp((performance.now() - at) / ms)
      this.setRate(start + (target - start) * f * f * (3 - 2 * f))
      if (f === 1) {
        clearInterval(this.ramp)
        if (target === 0) this.media.pause()
        this.updated()
      }
    }, 20)
  }
  private begin() {
    this.connect()
    this.setRate(this.rate || 0.05)
    const el = this.media
    el.play().catch((e) => {
      if (el !== this.media || e.name === 'AbortError' || el.error) return
      this.stop()
      this.notify('Playback blocked. Press play to try again.')
    })
    this.motor(this.target, 760)
    clearTimeout(this.drop)
    this.drop = window.setTimeout(() => {
      if (!this.playing) return
      this.thump()
      this.mix()
    }, 450)
  }
  play() {
    if (this.playing || !this.url) return
    if (this.runout || this.media.ended) this.media.currentTime = this.seekTo = 0
    this.powered = this.playing = this.down = true
    this.runout = false
    this.begin()
    this.update()
  }
  stop(lift = false) {
    clearTimeout(this.drop)
    this.playing = this.down = this.runout = false
    if (lift) this.media.pause()
    this.motor(0, lift ? 240 : 690)
    this.mix()
    this.update()
  }
  power() {
    this.powered = !this.powered
    if (!this.powered) this.stop()
    else this.update()
  }
  seek(f: number) {
    const t = clamp(f) * this.duration
    this.seekTo = t
    if (this.media.readyState) this.media.currentTime = t
    if (this.runout) {
      this.runout = false
      this.play()
    }
    this.updated()
  }
  scrub(progress: number) {
    this.scrubPosition = progress
    const now = performance.now()
    if (this.media.seeking || !this.media.readyState || now - this.lastScrubSeek < 110) return
    this.lastScrubSeek = now
    this.seek(progress)
  }
  endScrub(progress?: number) {
    this.scrubPosition = undefined
    this.lastScrubSeek = -Infinity
    // The release position takes precedence over any seek still in flight.
    if (progress !== undefined) this.seek(progress)
  }
  adjust(key: 'volume' | 'warmth' | 'rpm' | 'pitch', v: number) {
    if (key === 'rpm') this.rpm = v === 45 ? 45 : 33
    else if (key === 'pitch') this.pitch = clamp(v, -8, 8)
    else this[key] = clamp(v)
    if (key === 'rpm' || key === 'pitch') {
      if (this.playing || this.runout) this.motor(this.target, 145)
    } else this.mix()
    this.updated()
  }
}
