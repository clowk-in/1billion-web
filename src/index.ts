export const VERSION = "0.1.0"

/** What the person decided about notifications. `unsupported`: this browser can not receive push here. */
export type Permission = "granted" | "denied" | "prompt" | "unsupported"

/** The device, as your backend registers it: `POST /push/devices` takes these fields and a `user_id`. */
export interface Device {
  token: string
  platform: "web"
  sandbox: false
}

export interface RegisterOptions {
  /** The public key of the app, from the 1billion console (Push, Web). */
  publicKey: string
  /** The address of the service worker in your site. Default: `/1billion-sw.js`. */
  serviceWorker?: string
  /** An image for each notification, when `serviceWorker` is our file. */
  icon?: string
}

export interface Notification {
  id: string
  title: string
  body: string
  data: Record<string, string>
}

export type PushErrorCode = "unsupported" | "bad_public_key" | "failed"

export class PushError extends Error {
  readonly code: PushErrorCode

  constructor(code: PushErrorCode, message: string, options?: ErrorOptions) {
    super(message, options)

    this.name = "PushError"
    this.code = code
  }
}

const MESSAGE = "1billion-push"
/** The service worker (sw.ts) uses the same names. */
const TAPS = "1billion-push-taps"
const TAP_URL = "/__1billion_push_tap"
/** A page that listens to no tap leaves it there: an old one must not open anything days later. */
const TAP_LIFE = 5 * 60 * 1000

/**
 * An iPhone has push only in a site that is on the home screen, so there it is `unsupported` in a tab.
 */
export function isSupported(): boolean {
  return typeof window !== "undefined" && window.isSecureContext && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window
}

export function permission(): Permission {
  if (!isSupported()) return "unsupported"

  const state = window.Notification.permission

  return state === "default" ? "prompt" : state
}

/** Asks the person. Call it from a click: the browsers refuse the question at the start of a page. */
export async function requestPermission(): Promise<Permission> {
  if (permission() !== "prompt") return permission()

  await window.Notification.requestPermission()

  return permission()
}

/**
 * Asks for the permission when nobody answered yet, and returns the device. It is `null` when the person
 * said no, which is an answer and not an error.
 *
 * Call it at each start of the page too, when `permission()` is `granted`: the browser can change the
 * token, and it asks nothing then.
 */
export async function register(options: RegisterOptions): Promise<Device | null> {
  if (!isSupported()) throw new PushError("unsupported", "this browser can not receive push here")

  const key = decode(options.publicKey)

  if ((await requestPermission()) !== "granted") return null

  try {
    const worker = await navigator.serviceWorker.register(address(options))

    await active(worker)

    return device(await subscribe(worker, key))
  } catch (error) {
    throw new PushError("failed", `the browser did not register for push: ${error instanceof Error ? error.message : error}`, { cause: error })
  }
}

/** The device of this browser now, with no question and no change. `null` when it is not registered. */
export async function current(): Promise<Device | null> {
  const subscription = await find()

  return subscription && device(subscription)
}

/**
 * The sign-out. It returns the device that stopped, so that your backend removes it too
 * (`DELETE /push/devices`).
 */
export async function unregister(): Promise<Device | null> {
  const subscription = await find()

  if (!subscription) return null

  const gone = device(subscription)

  await subscription.unsubscribe()

  return gone
}

/** A push that arrived with the page open. The browser shows the notification too. */
export function onReceived(listener: (notification: Notification) => void): () => void {
  return listen("received", listener)
}

/** A tap on a notification, also the one that opened this page. */
export function onTapped(listener: (notification: Notification) => void): () => void {
  let stopped = false

  const take = async () => {
    const tap = stopped ? null : await takeTap()

    if (tap && !stopped) listener(tap)
  }

  const stop = listen("tapped", () => void take())

  void take()

  return () => {
    stopped = true
    stop()
  }
}

function listen(type: string, listener: (notification: Notification) => void): () => void {
  if (!isSupported()) return () => {}

  const handle = (event: MessageEvent) => {
    if (event.data?.source === MESSAGE && event.data.type === type) listener(event.data.notification)
  }

  navigator.serviceWorker.addEventListener("message", handle)
  navigator.serviceWorker.startMessages()

  return () => navigator.serviceWorker.removeEventListener("message", handle)
}

/** The worker keeps the tap in a cache, because it can stop before the page is ready. One page takes it. */
async function takeTap(): Promise<Notification | null> {
  if (!isSupported()) return null

  const taps = await caches.open(TAPS)
  const kept = await taps.match(TAP_URL)

  if (!kept || !(await taps.delete(TAP_URL))) return null

  const { at, notification } = await kept.json()

  return Date.now() - at < TAP_LIFE ? notification : null
}

function address({ serviceWorker = "/1billion-sw.js", icon }: RegisterOptions): string {
  if (!icon) return serviceWorker

  return `${serviceWorker}${serviceWorker.includes("?") ? "&" : "?"}icon=${encodeURIComponent(icon)}`
}

async function find(): Promise<PushSubscription | null> {
  if (!isSupported()) return null

  const workers = await navigator.serviceWorker.getRegistrations()
  const found = await Promise.all(workers.map((worker) => worker.pushManager.getSubscription()))

  return found.find((subscription) => subscription !== null) ?? null
}

async function subscribe(worker: ServiceWorkerRegistration, key: Uint8Array<ArrayBuffer>): Promise<PushSubscription> {
  const kept = await worker.pushManager.getSubscription()

  if (kept && same(kept.options.applicationServerKey, key)) return kept

  // The key of the app changed: the browser refuses a second key while the first one stays.
  await kept?.unsubscribe()

  return worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key })
}

/** A subscription needs an active worker, and `serviceWorker.ready` waits for ever with another scope. */
function active(registration: ServiceWorkerRegistration): Promise<void> {
  const worker = registration.installing ?? registration.waiting

  if (registration.active || !worker) return Promise.resolve()

  return new Promise((resolve, reject) => {
    worker.addEventListener("statechange", () => {
      if (worker.state === "activated") resolve()

      if (worker.state === "redundant") reject(new Error("the service worker did not install"))
    })
  })
}

function device(subscription: PushSubscription): Device {
  const { endpoint, keys } = subscription.toJSON()

  return { token: JSON.stringify({ endpoint, keys }), platform: "web", sandbox: false }
}

function same(kept: ArrayBuffer | null, key: Uint8Array): boolean {
  if (!kept || kept.byteLength !== key.length) return false

  const bytes = new Uint8Array(kept)

  return key.every((byte, index) => byte === bytes[index])
}

function decode(publicKey: string): Uint8Array<ArrayBuffer> {
  try {
    const text = atob(publicKey.replaceAll("-", "+").replaceAll("_", "/"))
    const bytes = Uint8Array.from(text, (character) => character.charCodeAt(0))

    if (bytes.length === 65) return bytes
  } catch {
    // The error below says it.
  }

  throw new PushError("bad_public_key", "publicKey is not the public key of the 1billion console")
}
