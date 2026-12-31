import type { IAudioMetadata } from 'music-metadata'
import type { Track } from '../types'

export const music = /\.(mp3|m4a|mp4|ogg|oga|aac|wav|flac|opus|webm)$/i

export function localTags(name: string, tags?: IAudioMetadata) {
  const meta = tags?.common
  return {
    title: meta?.title || name.replace(music, ''),
    artist: meta?.artist || meta?.albumArtist || 'Unknown artist',
    album: meta?.album || '',
    albumArtist: meta?.albumArtist || '',
    duration: tags?.format.duration,
    year: meta?.year,
    trackNo: meta?.trackNumber,
    discNo: meta?.discNumber,
    sampleRate: tags?.format.sampleRate,
    bitsPerSample: tags?.format.bitsPerSample,
    lossless: tags?.format.lossless,
  }
}
export type LocalTags = ReturnType<typeof localTags>

// Both import paths must produce the same preference keys, even for untagged files.
export function localTrack(path: string, tags: LocalTags): Track {
  const folder = path.slice(0, path.lastIndexOf('/') + 1)
  return {
    source: 'local',
    id: 'local:' + path,
    record: 'folder:' + (tags.album ? tags.albumArtist + '/' + tags.album : folder),
    album: tags.album || path.split('/').at(-2) || 'Loose tracks',
    title: tags.title,
    artist: tags.artist,
    number: tags.trackNo,
    seconds: tags.duration,
    color: 'black',
  }
}
