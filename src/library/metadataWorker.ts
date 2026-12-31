import { getCover, parseBuffer, parseFromTokenizer, parseWebStream } from 'music-metadata'
import {
  AbstractRandomAccessTokenizer,
  EndOfStreamError,
  ReadAheadTokenizer,
  type INormalizedReadChunkOptions,
} from 'strtok3/core'
import { localTags, type LocalTags } from './localTrack'
import type { ServerFile } from './serverLibrary'

const scanLimit = 16 * 1024 * 1024
const options = { duration: false, skipPostHeaders: true, maxMemoryAllocation: scanLimit }
const requestOptions = { credentials: 'same-origin', cache: 'no-store' } as const

// WAV and MP4 can place metadata after the media payload. Jump over it with ranges.
class RangeSource extends AbstractRandomAccessTokenizer {
  readonly fileInfo
  private readonly url: string
  private remaining = scanLimit
  constructor(file: ServerFile, private readonly signal: AbortSignal) {
    super()
    this.fileInfo = { size: file.size, path: file.name }
    this.url = '/api/track/' + file.id
  }
  protected async readAt(target: Uint8Array, { position, length, mayBeLess }: INormalizedReadChunkOptions) {
    const count = Math.max(0, Math.min(length, this.fileInfo.size - position))
    if (count < length && !mayBeLess) throw new EndOfStreamError()
    if (!count) return 0
    if (count > this.remaining) throw Error('Metadata scan limit reached')
    this.remaining -= count
    const response = await fetch(this.url, {
      ...requestOptions,
      signal: this.signal,
      headers: { Range: `bytes=${position}-${position + count - 1}` },
    })
    if (response.status !== 206) throw Error('Range unavailable')
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength !== count) throw Error('File changed during scan')
    target.set(new Uint8Array(bytes))
    return count
  }
}

async function parseRanges(file: ServerFile) {
  const controller = new AbortController()
  const source = new RangeSource(file, controller.signal)
  const reader = new ReadAheadTokenizer(source)
  try {
    return await parseFromTokenizer(reader, options)
  } finally {
    controller.abort()
    await reader.close()
    await source.close()
  }
}

async function parseStream(file: ServerFile) {
  const controller = new AbortController()
  try {
    const end = Math.min(file.size, scanLimit) - 1
    if (end < 0) throw Error('Empty track')
    const response = await fetch('/api/track/' + file.id, {
      ...requestOptions,
      signal: controller.signal,
      headers: { Range: `bytes=0-${end}` },
    })
    if (response.status !== 206 || !response.body) throw Error('Metadata stream unavailable')
    return await parseWebStream(response.body, { path: file.name, size: file.size }, {
      ...options, signal: controller.signal,
    })
  } finally {
    controller.abort()
  }
}

async function parseMetadata(file: ServerFile) {
  if (file.ext === '.flac') {
    const response = await fetch('/api/meta/' + file.id, requestOptions)
    if (response.status === 200) {
      const size = Number(response.headers.get('X-ThirtyThree-Total-Size'))
      const length = Number(response.headers.get('Content-Length'))
      if (!Number.isSafeInteger(size) || !Number.isSafeInteger(length) || length <= 0 || length > scanLimit || size < length) {
        await response.body?.cancel()
        throw Error('Invalid FLAC metadata length')
      }
      const bytes = new Uint8Array(await response.arrayBuffer())
      if (bytes.length !== length) throw Error('Incomplete FLAC metadata')
      return parseBuffer(bytes, { mimeType: 'audio/flac', size }, options)
    }
    await response.body?.cancel()
    if (response.status !== 204 && response.status !== 404) throw Error('FLAC metadata unavailable')
  }
  if ((file.ext === '.wav' || file.ext === '.m4a') && file.size > 64 * 1024) {
    // A sequential parser must consume the audio to reach trailing chunks.
    return parseRanges(file)
  }
  return parseStream(file)
}

export interface ParsedFile {
  tags: LocalTags
  hash?: string
  picture?: Blob
}

async function readMetadata(file: ServerFile): Promise<ParsedFile> {
  const metadata = await parseMetadata(file)
  const tags = localTags(file.name, metadata)
  const picture = getCover(metadata)
  if (!picture) return { tags }
  const { buffer, byteOffset, byteLength } = picture.data
  const bytes = buffer instanceof ArrayBuffer
    ? new Uint8Array(buffer, byteOffset, byteLength)
    : new Uint8Array(picture.data)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const hash = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
  return { tags, hash, picture: new Blob([bytes], { type: picture.format }) }
}

self.onmessage = async ({ data }: MessageEvent<ServerFile>) => {
  // A failed read leaves the filename playable and eligible for retry on the next sync.
  self.postMessage(await readMetadata(data).catch(() => null))
}
