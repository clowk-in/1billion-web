// The SDK in a real browser, over the DevTools protocol: `CHROME=<path of the program> pnpm test:browser`.
// It registers at the push service of the browser, so it needs the network. With SEND=<command>, the
// command gets the token on its input and sends a real push; with none, DevTools delivers one.
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { readFile, rm } from "node:fs/promises"
import { mkdtempSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { join } from "node:path"

const CHROME = process.env.CHROME ?? "google-chrome"
const files: Record<string, string> = { "/1billion-sw.js": "dist/1billion-sw.js", "/index.js": "dist/index.js" }

const server = createServer(async (request, response) => {
  const file = files[new URL(request.url ?? "/", "http://localhost").pathname]

  response.setHeader("Content-Type", file ? "text/javascript" : "text/html")
  response.end(file ? await readFile(file) : "<title>test</title>")
})

server.listen(0, "127.0.0.1")
await once(server, "listening")

const { port } = server.address() as { port: number }
const origin = `http://localhost:${port}`
const profile = mkdtempSync(join(tmpdir(), "1billion-web-"))
const chrome = spawn(CHROME, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--no-first-run", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] })

async function devtools(): Promise<string> {
  let text = ""

  for await (const chunk of chrome.stderr) {
    text += chunk

    const found = text.match(/DevTools listening on (ws:\S+)/)

    if (found) return found[1]
  }

  throw new Error(`the browser did not start: ${text}`)
}

interface Message {
  id?: number
  method?: string
  sessionId?: string
  params?: Record<string, never>
  result?: Record<string, never>
  error?: { message: string }
}

const socket = new WebSocket(await devtools())

await once(socket, "open")

const waiting = new Map<number, (message: Message) => void>()
const events: Message[] = []
let last = 0

socket.addEventListener("message", ({ data }) => {
  const message: Message = JSON.parse(data)

  if (message.id) waiting.get(message.id)?.(message)
  else events.push(message)
})

async function call(method: string, params: object = {}, sessionId?: string): Promise<Record<string, never>> {
  const id = ++last
  const answer = new Promise<Message>((resolve) => waiting.set(id, resolve))

  socket.send(JSON.stringify({ id, method, params, sessionId }))

  const { result, error } = await answer

  if (error) throw new Error(`${method}: ${error.message}`)

  return result ?? {}
}

async function until<T>(name: string, find: () => Promise<T | undefined> | T | undefined): Promise<T> {
  for (let tries = 0; tries < 150; tries++) {
    const found = await find()

    if (found) return found

    await new Promise((resolve) => setTimeout(resolve, 100))
  }

  throw new Error(`no ${name} after 15 s`)
}

async function run(session: string, code: string): Promise<unknown> {
  const answer = (await call("Runtime.evaluate", { expression: `(async () => { ${code} })()`, awaitPromise: true, returnByValue: true, userGesture: true }, session)) as {
    result?: { value?: unknown }
    exceptionDetails?: { exception?: { description?: string } }
  }

  if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description)

  return answer.result?.value
}

async function attach(targetId: string): Promise<string> {
  const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true })

  return sessionId
}

const PUSH = { id: "m1", title: "Conta de luz", body: "Vence amanhã", tag: "bill-1", data: { url: "/bills/1" } }

try {
  await call("Browser.grantPermissions", { origin, permissions: ["notifications"] })

  const { targetId } = await call("Target.createTarget", { url: `${origin}/` })
  const page = await attach(targetId)

  await call("ServiceWorker.enable", {}, page)
  await until("page", async () => (await run(page, "return document.title")) === "test")

  const key = process.env.PUBLIC_KEY
  const publicKey = key ? JSON.stringify(key) : `await (async () => {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"])
    const raw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))
    return btoa(String.fromCharCode(...raw)).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")
  })()`

  const device = (await run(page, `
    window.push = await import("/index.js")
    window.received = []
    window.tapped = []
    push.onReceived((notification) => received.push(notification))
    push.onTapped((notification) => tapped.push(notification))

    const publicKey = ${publicKey}
    const first = await push.register({ publicKey, icon: "/icon.png" })
    const again = await push.register({ publicKey, icon: "/icon.png" })
    const current = await push.current()

    if (first.token !== again.token || first.token !== current.token) throw new Error("the token changed")

    return first
  `)) as { token: string; platform: string }

  assert.equal(device.platform, "web")
  assert.ok(new URL(JSON.parse(device.token).endpoint).protocol === "https:")
  console.warn("registered at", new URL(JSON.parse(device.token).endpoint).host)

  if (process.env.SEND) {
    const send = spawn(process.env.SEND, { shell: true, stdio: ["pipe", "inherit", "inherit"] })

    send.stdin.end(device.token)

    const [code] = await once(send, "exit")

    assert.equal(code, 0)
  } else {
    const updated = await until("worker", () => events.findLast((event) => event.method === "ServiceWorker.workerRegistrationUpdated"))
    const { registrations } = updated.params as unknown as { registrations: { registrationId: string }[] }

    await call("ServiceWorker.deliverPushMessage", { origin, registrationId: registrations[0].registrationId, data: JSON.stringify(PUSH) }, page)
  }

  const received = await until("push in the page", async () => ((await run(page, "return received[0]")) ?? undefined) as typeof PUSH | undefined)

  assert.equal(received.title, PUSH.title)
  assert.deepEqual(received.data, PUSH.data)

  const shown = await run(page, "const [worker] = await navigator.serviceWorker.getRegistrations(); return (await worker.getNotifications()).map(({ title, body, icon }) => ({ title, body, icon }))")

  assert.deepEqual(shown, [{ title: PUSH.title, body: PUSH.body, icon: `${origin}/icon.png` }])

  const { targetInfos } = (await call("Target.getTargets")) as unknown as { targetInfos: { type: string; targetId: string }[] }
  const worker = await attach(targetInfos.find(({ type }) => type === "service_worker")!.targetId)

  await run(worker, "const [notification] = await registration.getNotifications(); self.dispatchEvent(new NotificationEvent('notificationclick', { notification }))")

  const tapped = await until("tap in the page", async () => ((await run(page, "return tapped[0]")) ?? undefined) as typeof PUSH | undefined)

  assert.equal(tapped.data.url, "/bills/1")

  const gone = (await run(page, "return [await push.unregister(), await push.current(), await push.unregister()]")) as [{ token: string }, null, null]

  assert.equal(gone[0].token, device.token)
  assert.deepEqual(gone.slice(1), [null, null])
  console.warn("ok: registered, shown, received, tapped and unregistered")
} finally {
  socket.close()
  server.close()
  server.closeAllConnections()
  chrome.kill()
  await once(chrome, "exit")
  await rm(profile, { recursive: true, force: true, maxRetries: 5 })
}
