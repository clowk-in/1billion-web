<p align="center">
  <a href="https://1billion.clowk.in">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/clowk-in/1billion-web/main/.github/assets/logo-white.svg">
      <img src="https://raw.githubusercontent.com/clowk-in/1billion-web/main/.github/assets/logo-color.svg" alt="1billion" height="64">
    </picture>
  </a>
</p>

<p align="center">
  <b>Push notifications in the browser, with 1billion.</b><br>
  The official SDK for web apps.
</p>

<p align="center">
  <a href="https://1billion.clowk.in"><b>Website</b></a> ·
  <a href="https://app.1billion.clowk.in"><b>Console</b></a> ·
  <a href="CHANGELOG.md"><b>Changelog</b></a>
</p>

> Push is in closed beta: it works only for the accounts that we turned on.

It asks for the permission, gives you the token of the browser, shows the push and tells your page about a
tap. Chrome, Edge, Firefox and Safari, with the standard Web Push protocol.

- **No dependencies, and no Firebase.**
- **It never talks to 1billion.** The API key stays in your backend, and your backend registers the token.
- **A "no" of the person is an answer**, not an error.

## Install

```bash
pnpm add @clowk/1billion-web
```

Then copy the service worker to the root of your site, so that it is at `/1billion-sw.js`:

```bash
cp node_modules/@clowk/1billion-web/dist/1billion-sw.js public/
```

Copy it again when you update the package. If your site has a service worker already, load ours in it, and
give its address to `register`:

```js
importScripts('/1billion-sw.js')
```

The site needs HTTPS. `http://localhost` works too.

## Ask for the permission

`register()` asks by itself, so most sites need nothing more. To show a screen of your own first, look at the answer and
ask when you want:

```ts
import { permission, requestPermission } from '@clowk/1billion-web'

if (permission() === 'prompt') {
  // Nobody asked yet. Say why a push is useful, then ask in a click of the person:
  button.addEventListener('click', () => requestPermission()) // granted or denied
}
```

With `denied`, only the settings of the browser change it. `requestPermission()` only asks: to get the token, call
`register()`.

## Register the browser

Make the key in the console: your app, card **Push**, **Web**. Then, in a click of the person:

```ts
import { register } from '@clowk/1billion-web'

button.addEventListener('click', async () => {
  const device = await register({ publicKey: 'B…', icon: '/icon-192.png' })

  if (!device) return // the person said no

  await fetch('/devices', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(device),
  })
})
```

Your backend knows who is signed in, and registers the device:

```bash
curl https://api.1billion.clowk.in/push/devices \
  -H "Authorization: Bearer $ONEBILLION_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"user_id": "user_42", "platform": "web", "token": "<device.token>"}'
```

A browser can change its token. So call `register` at each start of the page too, when the person already said
yes. It asks nothing then:

```ts
if (permission() === 'granted') await saveDevice(await register({ publicKey }))
```

## Pushes and taps

```ts
import { onReceived, onTapped } from '@clowk/1billion-web'

onReceived((push) => refreshBills())
onTapped((push) => router.push(push.data.url))
```

`onTapped` also gives the tap that opened the page. With the site closed, a tap opens `data.url` when it is an
address of your site, else the first page. With the site open, the page gets the focus and decides where to go.

## Sign-out

```ts
import { unregister } from '@clowk/1billion-web'

const device = await unregister()
```

Send `device.token` to your backend, for `DELETE /push/devices`. Without it, the next person in this browser can
get a push of the one before.

## All the calls

| Call | What |
|---|---|
| `isSupported()` | if this browser can receive push here |
| `permission()` | `granted`, `denied`, `prompt` or `unsupported` |
| `requestPermission()` | asks the person, and gives the same answers |
| `register({ publicKey, serviceWorker?, icon? })` | asks when needed, and gives `{ token, platform, sandbox }` or `null` |
| `current()` | the device now, with no question |
| `unregister()` | stops the push in this browser, and gives the device that stopped |
| `onReceived(listener)`, `onTapped(listener)` | `{ id, title, body, data }`; each gives a function that stops it |

`register` throws a `PushError` with a `code`: `unsupported`, `bad_public_key` or `failed`.

## Good to know

- **iPhone and iPad:** Safari has push only in a site that the person put on the home screen. In a tab,
  `permission()` is `unsupported`.
- **After a "no"**, a page can not ask again. Say first why a push is useful, and ask after a click.
- **Brave** needs "Use Google services for push messaging" on in its settings.

## License

[MIT](LICENSE)
