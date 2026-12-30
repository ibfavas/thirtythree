import { shelf } from './store'
import type { Track } from '../types'

type Directory = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>
  queryPermission(): Promise<PermissionState>
  requestPermission(): Promise<PermissionState>
}
type Entry = { file: File; path: string }
const music = /\.(mp3|m4a|mp4|ogg|oga|aac|wav|flac|opus|webm)$/i

async function* files(dir: Directory, path = dir.name): AsyncGenerator<Entry> {
  for await (const handle of dir.values()) {
    if (handle.kind === 'directory') yield* files(handle as Directory, path + '/' + handle.name)
    else if (music.test(handle.name)) {
      yield { file: await (handle as FileSystemFileHandle).getFile(), path: path + '/' + handle.name }
    }
  }
}

async function* dropped(item: FileSystemEntry): AsyncGenerator<Entry> {
  if (item.isFile) {
    const file = await new Promise<File>((resolve, reject) =>
      (item as FileSystemFileEntry).file(resolve, reject),
    )
    yield { file, path: item.fullPath.slice(1) }
  } else {
    const reader = (item as FileSystemDirectoryEntry).createReader()
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
        reader.readEntries(resolve, reject),
      )
      if (!batch.length) break
      for (const child of batch) yield* dropped(child)
    }
  }
}

export class LocalLibraryProvider {
  private artwork = new Map<string, string>()
  private picker = (window as Window & { showDirectoryPicker?: () => Promise<Directory> }).showDirectoryPicker
  async pick(input: HTMLInputElement) {
    if (!this.picker) {
      input.click()
      return
    }
    const handle = await this.picker.call(window)
    await shelf.folder(handle).catch(() => undefined)
    return this.parse(files(handle))
  }
  async connect(handle: FileSystemDirectoryHandle, prompt = false) {
    const dir = handle as Directory
    if ((await (prompt ? dir.requestPermission() : dir.queryPermission())) !== 'granted') return
    return this.parse(files(dir))
  }
  input(list: FileList) {
    return this.parse(Array.from(list, (file) => ({ file, path: file.webkitRelativePath || file.name })))
  }
  drop(transfer: DataTransfer) {
    const entries = Array.from(transfer.items, (i) => i.webkitGetAsEntry?.()).filter((e) => e != null)
    if (!entries.length) return this.input(transfer.files)
    return this.parse(
      (async function* () {
        for (const entry of entries) yield* dropped(entry)
      })(),
    )
  }
  private async parse(source: Iterable<Entry> | AsyncIterable<Entry>) {
    const { parseBlob } = await import('music-metadata')
    const tracks: Track[] = []
    for await (const { file, path } of source) {
      if (!music.test(file.name)) continue
      const tags = await parseBlob(file, { skipCovers: false }).catch(() => undefined)
      const meta = tags?.common
      const album = meta?.album || path.split('/').at(-2) || 'Loose tracks'
      const artist = meta?.artist || meta?.albumArtist || 'Unknown artist'
      const record =
        'folder:' +
        (meta?.album ? (meta.albumArtist || '') + '/' + album : path.slice(0, path.lastIndexOf('/') + 1))
      const pic = meta?.picture?.[0]
      if (pic && !this.artwork.has(record)) {
        this.artwork.set(
          record,
          URL.createObjectURL(new Blob([new Uint8Array(pic.data)], { type: pic.format })),
        )
      }
      tracks.push({
        source: 'local',
        file,
        album,
        artist,
        record,
        number: meta?.trackNumber,
        color: 'black',
        title: meta?.title || file.name.replace(music, ''),
        id: 'local:' + path,
        seconds: tags?.format.duration,
      })
    }
    for (const track of tracks) track.cover = this.artwork.get(track.record)
    return tracks
  }
}
