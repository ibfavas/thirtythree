import { getCover, parseFromTokenizer } from 'music-metadata'
import {
  AbstractRandomAccessTokenizer,
  EndOfStreamError,
  ReadAheadTokenizer,
  type INormalizedReadChunkOptions,
} from 'strtok3/core'
import { localTags } from './localTrack'
import type { ServerFile } from './serverLibrary'

// Seek directly to tag blocks, including those at the end of a large file.
class RangeSource extends AbstractRandomAccessTokenizer {
  readonly fileInfo
  private readonly url: string
  constructor(file: ServerFile) {
    super()
    this.fileInfo = { size: file.size, path: file.name }
    this.url = '/api/track/' + file.id
  }
  protected async readAt(target: Uint8Array, { position, length, mayBeLess }: INormalizedReadChunkOptions) {
    const count = Math.max(0, Math.min(length, this.fileInfo.size - position))
    if (count < length && !mayBeLess) throw new EndOfStreamError()
    if (!count) return 0
    const response = await fetch(this.url, {
      cache: 'no-store',
      headers: { Range: `bytes=${position}-${position + count - 1}` },
    })
    if (response.status !== 206) throw Error('Range unavailable')
    const bytes = await response.arrayBuffer()
    if (bytes.byteLength !== count) throw Error('File changed during scan')
    target.set(new Uint8Array(bytes))
    return count
  }
}

async function readMetadata(file: ServerFile) {
  const source = new RangeSource(file)
  const reader = new ReadAheadTokenizer(source)
  try {
    const metadata = await parseFromTokenizer(reader)
    const tags = localTags(file.name, metadata)
    const picture = getCover(metadata)
    if (!picture) return { tags }
    const bytes = new Uint8Array(picture.data)
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
    const hash = Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('')
    return { tags, hash, picture: new Blob([bytes], { type: picture.format }) }
  } finally {
    await reader.close()
    await source.close()
  }
}
export type ParsedFile = Awaited<ReturnType<typeof readMetadata>>

self.onmessage = async ({ data }: MessageEvent<ServerFile>) => {
  // A failed read leaves the filename playable and eligible for retry on the next sync.
  self.postMessage(await readMetadata(data).catch(() => null))
}
