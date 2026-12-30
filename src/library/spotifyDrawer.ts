import { icon } from '../icons'
import { authorize, redirectURI, SpotifyProvider } from './spotifyProvider'
import { shelf } from './store'

export function spotifyDrawer(
  volume: number,
  callback: URLSearchParams | undefined,
  ...listeners: ConstructorParameters<typeof SpotifyProvider>
) {
  const provider = new SpotifyProvider(...listeners)
  const panel = document.querySelector<HTMLElement>('#spotify-panel')!
  const form = panel.querySelector('form')!
  const client = form.querySelector<HTMLInputElement>('#client-id')!
  const remember = form.querySelector<HTMLInputElement>('#spotify-remember')!
  const submit = form.querySelector('button')!
  const status = panel.querySelector<HTMLElement>('#spotify-status')!
  const session = panel.querySelector<HTMLElement>('#spotify-session')!
  const list = panel.querySelector<HTMLElement>('#spotify-library')!
  const wipe = panel.querySelector<HTMLButtonElement>('#wipe')!
  form.querySelector('code')!.textContent = redirectURI || 'http://127.0.0.1:3333/callback'
  submit.disabled = true
  if (!redirectURI) status.textContent = 'Use the local Go server at 127.0.0.1:3333 or open the HTTPS site.'
  let cleared = false
  form.onsubmit = async (e) => {
    e.preventDefault()
    submit.disabled = true
    wipe.disabled = true
    try {
      await authorize(client.value.trim(), remember.checked)
    } catch {
      status.textContent = 'Could not start sign-in. Check the Client ID and browser storage.'
      submit.disabled = wipe.disabled = false
    }
  }
  wipe.onclick = async () => {
    cleared = true
    wipe.disabled = true
    submit.disabled = true
    client.value = ''
    remember.checked = false
    list.replaceChildren()
    try {
      await provider.wipe()
      session.hidden = true
      form.hidden = false
      status.textContent = 'Disconnected. Client ID and session cleared.'
    } catch {
      status.textContent = 'Could not finish clearing Spotify data. Check browser storage and retry.'
    } finally {
      wipe.disabled = false
      submit.disabled = !redirectURI
    }
  }
  if (callback) {
    form.hidden = true
    status.textContent = 'Verifying Spotify sign-in…'
  }
  void shelf
    .spotify()
    .then(async (login) => {
      if (cleared) return
      if (!client.value) client.value = login.clientId
      session.hidden = !login.clientId
      if (!callback) {
        if (!redirectURI || !login.clientId || !login.refreshToken) {
          submit.disabled = !redirectURI
          return
        }
        form.hidden = true
        status.textContent = 'Reconnecting Spotify…'
      }
      await provider.connect(volume, login, callback)
      if (cleared) return
      try {
        const items = await provider.library()
        if (cleared) return
        for (const item of items) {
          const link = document.createElement('a')
          link.href = provider.link(item.type, item.id)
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
      submit.disabled = !redirectURI
      status.textContent =
        error instanceof Error && error.message.startsWith('Login expired')
          ? error.message
          : 'Could not connect Spotify. Check your app settings and try again.'
    })
  return provider
}
