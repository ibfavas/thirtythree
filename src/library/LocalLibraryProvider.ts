import { localTrack, localTags, music } from './localTrack'
import { shelf } from './store'
import type { Track } from '../types'

type Directory = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>
  queryPermission(): Promise<PermissionState>
  requestPermission(): Promise<PermissionState>
}
type Entry = { file: File; path: string }
async function* files(dir: Directory, skip?: ReadonlySet<string>, path = dir.name): AsyncGenerator<Entry> {
  for await (const handle of dir.values()) {
    const child = path + '/' + handle.name
    if (handle.kind === 'directory') yield* files(handle as Directory, skip, child)
    else if (music.test(handle.name) && !skip?.has('local:' + child)) {
      yield { file: await (handle as FileSystemFileHandle).getFile(), path: child }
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
  async connect(handle: FileSystemDirectoryHandle, prompt = false, skip?: ReadonlySet<string>) {
    const dir = handle as Directory
    if ((await (prompt ? dir.requestPermission() : dir.queryPermission())) !== 'granted') return
    return this.parse(files(dir, skip))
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
    let parser: typeof import('music-metadata') | undefined
    const tracks: Track[] = []
    for await (const { file, path } of source) {
      if (!music.test(file.name)) continue
      parser ??= await import('music-metadata')
      const tags = await parser.parseBlob(file, { skipCovers: false }).catch(() => undefined)
      const track = localTrack(path, localTags(file.name, tags))
      const record = track.record
      const pic = tags?.common.picture?.[0]
      if (pic && !this.artwork.has(record)) {
        this.artwork.set(
          record,
          URL.createObjectURL(new Blob([new Uint8Array(pic.data)], { type: pic.format })),
        )
      }
      track.file = file
      tracks.push(track)
    }
    for (const track of tracks) track.cover = this.artwork.get(track.record)
    return tracks
  }
}
