// Render eight bars once. The same media element can then seek and coast on every source.
export function groove(dub: boolean) {
  const rate = 24000,
    beat = 60 / (dub ? 72 : 84),
    frames = Math.round(beat * 32 * rate)
  const samples = new Float32Array(frames)
  const tau = Math.PI * 2
  const chords = dub
    ? [
        [38, 53, 57, 60, 65],
        [38, 53, 57, 60, 65],
        [34, 50, 53, 57, 60],
        [36, 52, 55, 58, 62],
      ]
    : [
        [41, 57, 60, 64, 67],
        [40, 55, 59, 62, 67],
        [38, 53, 57, 60, 64],
        [36, 52, 55, 59, 62],
      ]
  function note(at: number, pitch: number, length: number, level: number, bass = false) {
    const w = tau * 440 * Math.pow(2, (pitch - 69) / 12)
    const start = Math.round(at * beat * rate)
    for (let i = 0; i < length * rate; i++) {
      const t = i / rate,
        p = t * w
      const envelope = Math.min(1, t * 100, (length - t) * 9) * Math.exp(-t * (bass ? 1.5 : 1.85))
      const voice = Math.sin(p + Math.sin(p * (bass ? 2 : 3.002)) * (bass ? 0.21 : 0.78) * Math.exp(-t * 6))
      samples[(start + i) % frames] += level * envelope * (voice + 0.19 * Math.sin(p * 1.003))
    }
  }
  for (let bar = 0; bar < 8; bar++) {
    const start = bar * 4,
      chord = chords[bar % 4]
    for (let n = 1; n < 5; n++) {
      const offset = n * 0.009
      if (dub) {
        for (let k = 0; k < 4; k++) note(start + k + 0.53 + offset, chord[n], 0.24, 0.083)
      } else {
        note(start + offset, chord[n], 2.52, 0.088)
        note(start + 2.56 + offset, chord[n], 0.81, 0.051)
      }
    }
    note(start, chord[0] - (dub ? 12 : 0), 1.14, 0.26, true)
    note(start + 1.78, chord[0], 0.43, 0.14, true)
    note(start + 2.55, chord[0] + (bar % 2 ? 7 : 0), 0.78, 0.19, true)
    note(start + 3.52, chord[(bar % 3) + 1] + 12, 0.7, 0.039)
    if (bar % 2) note(start + 1.52, chord[3] + 12, 1.35, 0.049)
    for (let step = 0; step < 8; step++) {
      const index = Math.round((start + step / 2 + (step % 2) * 0.05) * beat * rate)
      let prev = 0
      for (let i = 0; i < rate * 0.34; i++) {
        const t = i / rate,
          noise = Math.random() * 2 - 1
        const kick = step === 0 || step === 5 || (bar % 2 && step === 3)
        const snare = step === 2 || step === 6
        let v = (noise - prev) * Math.exp(-t * 55) * (step % 2 ? 0.035 : 0.016)
        if (kick) v += 0.38 * Math.sin(tau * (52 * t + 1.55 * (1 - Math.exp(-t * 52)))) * Math.exp(-t * 14)
        if (snare) v += (0.1 * noise + 0.077 * Math.sin(tau * 177 * t)) * Math.exp(-t * 22)
        samples[(i + index) % frames] += v
        prev = noise
      }
    }
  }
  // Tape echoes and a PCM WAV container, generated entirely in memory.
  const bytes = new ArrayBuffer(44 + frames * 2),
    view = new DataView(bytes)
  const word = (i: number, n: number) => view.setUint32(i, n, true)
  const write = (i: number, s: string) => {
    for (let j = 0; j < s.length; j++) view.setUint8(i + j, s.charCodeAt(j))
  }
  write(0, 'RIFF')
  word(4, 36 + frames * 2)
  write(8, 'WAVEfmt ')
  word(16, 16)
  word(20, 65537)
  word(24, rate)
  word(28, rate * 2)
  word(32, 1048578)
  write(36, 'data')
  word(40, frames * 2)
  const delay = Math.round(beat * 0.75 * rate)
  for (let i = 0; i < frames; i++) {
    const v = samples[i] + (dub ? 0.33 : 0.127) * samples[(frames + i - delay) % frames]
    view.setInt16(44 + i * 2, Math.tanh(v * 1.45) * 31000, true)
  }
  return new Blob([bytes], { type: 'audio/wav' })
}
