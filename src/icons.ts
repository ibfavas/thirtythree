const paths = {
  spotify:
    '<path stroke="none" fill="currentColor" fill-rule="evenodd" d="M12 0C5.4 0 0 5.4 0 12s5.4 12 12 12 12-5.4 12-12S18.6 0 12 0Zm5.52 17.29a.75.75 0 0 1-1.03.25c-2.82-1.72-6.37-2.11-10.55-1.15a.75.75 0 1 1-.33-1.46c4.57-1.04 8.5-.6 11.66 1.33.36.22.47.68.25 1.03Zm1.47-3.27a.94.94 0 0 1-1.29.31c-3.23-1.99-8.16-2.57-11.98-1.42a.94.94 0 0 1-.54-1.79c4.36-1.32 9.79-.68 13.51 1.61.44.27.57.85.3 1.29Zm.13-3.4C15.25 8.32 8.85 8.11 5.15 9.23a1.12 1.12 0 1 1-.65-2.15c4.25-1.29 11.32-1.04 15.77 1.6a1.13 1.13 0 0 1-1.15 1.94Z"/>',
  camera:
    '<path d="M4 6.5h3L9 4h6l2 2.5h3a2 2 0 0 1 2 2V18a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8.5a2 2 0 0 1 2-2Z"/><circle cx="12" cy="13" r="4"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  expand: '<path d="M9 4H4v5m11-5h5v5M4 15v5h5m6 0h5v-5"/>',
  exit: '<path d="M4 9h5V4m6 0v5h5M4 15h5v5m6 0v-5h5"/>',
  keys: '<rect x="2" y="5" width="20" height="14" rx="2.5"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 12h.01M10 12h.01M14 12h.01M18 12h.01M8 15h8"/>',
  crate: '<path d="M2 10h20v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Zm2 0V6h16v4M6 6V3h12v3M10 14h4"/>',
  heart:
    '<path d="M20.5 5.8a5.6 5.6 0 0 0-8 0l-.5.6-.5-.6a5.6 5.6 0 0 0-8 8l8.5 7.7 8.5-7.7a5.6 5.6 0 0 0 0-8Z"/>',
  share: '<path d="M12 15V3m-4.5 4.5L12 3l4.5 4.5M5 11H4v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8h-1"/>',
  prev: '<path fill="currentColor" d="M5 5v14M19 5 8 12l11 7Z" stroke-width="2.4"/>',
  next: '<path fill="currentColor" d="M19 5v14M5 5l11 7-11 7Z" stroke-width="2.4"/>',
  play: '<path fill="currentColor" d="M7.5 4.8a.8.8 0 0 1 1.2-.7l11.2 7.2a.82.82 0 0 1 0 1.4L8.7 20a.8.8 0 0 1-1.2-.7Z"/>',
  pause: '<path stroke-width="4" d="M8 5v14m8-14v14"/>',
  volume: '<path d="M3 9h4l5-4v14l-5-4H3Zm13-.5a5 5 0 0 1 0 7m3-10a9.4 9.4 0 0 1 0 13"/>',
  mute: '<path d="M3 9h4l5-4v14l-5-4H3Zm13 1 5 5m0-5-5 5"/>',
  close: '<path d="m6 6 12 12M6 18 18 6"/>',
  pencil: '<path d="m4 16-1 5 5-1L21 7l-4-4Zm10-10 4 4"/>',
  install: '<path d="M12 3v12m-5-5 5 5 5-5M3 15v5h18v-5"/>',
  folder: '<path d="M3 20V4h7l2 3h9v13Zm6-7h6m-3-3v6"/>',
  plus: '<path d="M5 12h14M12 5v14"/>',
  check: '<path d="m4 12 5 5L20 6"/>',
  search: '<circle cx="10" cy="10" r="7"/><path d="m15 15 6 6"/>',
  star: '<path d="m12 2 3 6.3 7 1-5 5 1.2 7L12 18l-6.2 3.3 1.2-7-5-5 7-1Z"/>',
}
export type Icon = keyof typeof paths
const templates = new Map<Icon, SVGSVGElement>()
export function icon(name: Icon) {
  let svg = templates.get(name)
  if (!svg) {
    const markup =
      '<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      paths[name] +
      '</svg>'
    svg = new DOMParser().parseFromString(markup, 'image/svg+xml').documentElement as unknown as SVGSVGElement
    templates.set(name, svg)
  }
  return document.importNode(svg, true)
}
export function icons() {
  document
    .querySelectorAll<HTMLElement>('i[data-icon]')
    .forEach((i) => i.replaceWith(icon(i.dataset.icon as Icon)))
  document
    .querySelectorAll('button[title]')
    .forEach((b) => b.setAttribute('aria-label', b.getAttribute('title')!))
}
