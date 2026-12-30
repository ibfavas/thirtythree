import { icon } from '../icons'
import { authorize, redirectURI, spotifyLink, type SpotifyProvider } from './spotifyProvider'
import { shelf } from './store'

export function spotifyDrawer(provider: SpotifyProvider, volume: number, show: () => void) {
  const panel = document.querySelector<HTMLElement>('#spotify-panel')!
  const form = panel.querySelector('form')!
  const client = form.querySelector('input')!
  const submit = form.querySelector('button')!
  const status = panel.querySelector<HTMLElement>('#spotify-status')!
  const session = panel.querySelector<HTMLElement>('#spotify-session')!
  const list = panel.querySelector<HTMLElement>('#spotify-library')!
  const wipe = panel.querySelector<HTMLButtonElement>('#wipe')!
  const callback = location.pathname === '/callback'
  form.querySelector('code')!.textContent = redirectURI || 'http://127.0.0.1:3333/callback'
  submit.disabled = !redirectURI
  if (!redirectURI) status.textContent = 'Use the local Go server at 127.0.0.1:3333 or open the HTTPS site.'
  let cleared = false
  void shelf
    .spotifyID()
    .then((id) => {
      if (!cleared && id) {
        if (!client.value) client.value = id
        session.hidden = false
      }
    })
    .catch(() => {
      status.textContent = 'Allow browser storage to save a Client ID.'
    })
  form.onsubmit = async (e) => {
    e.preventDefault()
    submit.disabled = true
    wipe.disabled = true
    try {
      await authorize(client.value.trim())
    } catch {
      status.textContent = 'Could not start sign-in. Check the Client ID and browser storage.'
      submit.disabled = wipe.disabled = false
    }
  }
  wipe.onclick = async () => {
    cleared = true
    wipe.disabled = true
    try {
      await provider.wipe()
      client.value = ''
      list.replaceChildren()
      session.hidden = true
      form.hidden = false
      status.textContent = 'Disconnected. Client ID and session cleared.'
    } catch {
      status.textContent = 'Disconnected. Could not erase the Client ID. Check browser storage and retry.'
    } finally {
      wipe.disabled = false
    }
  }
  if (!callback) return
  show()
  form.hidden = true
  status.textContent = 'Verifying Spotify sign-in…'
  void provider
    .callback(volume)
    .then(async () => {
      if (cleared) return
      session.hidden = false
      try {
        const items = await provider.library()
        if (cleared) return
        for (const item of items) {
          const link = document.createElement('a')
          link.href = spotifyLink(item.type, item.id)
          link.target = '_blank'
          link.rel = 'noopener noreferrer'
          const name = document.createElement('span')
          name.textContent = item.artist ? item.title + ' · ' + item.artist : item.title
          link.append(icon('spotify'), name)
          list.append(link)
        }
      } catch {
        if (!cleared) list.textContent = 'Spotify library unavailable.'
      }
    })
    .catch((error) => {
      if (cleared) return
      form.hidden = false
      status.textContent =
        error instanceof Error && error.message.startsWith('Login expired')
          ? error.message
          : 'Could not connect Spotify. Check your app settings and try again.'
    })
}
