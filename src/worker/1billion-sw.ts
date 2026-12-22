// The service worker of 1billion push. Copy the built file to the root of your site, or load it in your
// own worker with importScripts("/1billion-sw.js"). It has no import and no export, so both work.
{
  const worker = self as unknown as ServiceWorkerGlobalScope

  const MESSAGE = "1billion-push"
  const TAPS = "1billion-push-taps"
  const TAP_URL = "/__1billion_push_tap"

  interface Push {
    id: string
    title: string
    body: string
    tag: string
    badge?: number
    data?: Record<string, string>
  }

  interface Shown {
    source: string
    notification: { id: string; title: string; body: string; data: Record<string, string> }
  }

  const icon = new URL(worker.location.href).searchParams.get("icon") ?? undefined

  const pages = () => worker.clients.matchAll({ type: "window", includeUncontrolled: true })

  const tell = (page: WindowClient, type: string, notification: Shown["notification"]) => page.postMessage({ source: MESSAGE, type, notification })

  /** null for a push of another sender: a site can have more than one. */
  const read = (event: PushEvent): Push | null => {
    try {
      const push = event.data?.json()

      return typeof push?.id === "string" && typeof push.title === "string" ? push : null
    } catch {
      return null
    }
  }

  /** Only an address of this site: a notification must not open another one. */
  const target = (url: string | undefined): string => {
    try {
      const address = new URL(url ?? "/", worker.location.origin)

      return address.origin === worker.location.origin ? address.href : worker.location.origin
    } catch {
      return worker.location.origin
    }
  }

  const show = async (push: Push) => {
    const notification = { id: push.id, title: push.title, body: push.body, data: push.data ?? {} }
    const data: Shown = { source: MESSAGE, notification }

    await worker.registration.showNotification(push.title, { body: push.body, tag: push.tag, icon, data })

    if (typeof push.badge === "number" && "setAppBadge" in worker.navigator) {
      await worker.navigator.setAppBadge(push.badge).catch(() => {})
    }

    for (const page of await pages()) {
      tell(page, "received", notification)
    }
  }

  const open = async ({ notification }: Shown) => {
    const taps = await caches.open(TAPS)

    await taps.put(TAP_URL, new Response(JSON.stringify({ at: Date.now(), notification })))

    const [page] = await pages()

    if (!page) {
      await worker.clients.openWindow(target(notification.data.url))

      return
    }

    // The page decides where to go: it can have a form that is not saved.
    await page.focus().catch(() => {})
    tell(page, "tapped", notification)
  }

  worker.addEventListener("push", (event) => {
    const push = read(event)

    if (push) event.waitUntil(show(push))
  })

  worker.addEventListener("notificationclick", (event) => {
    const shown = event.notification.data as Shown | undefined

    if (shown?.source !== MESSAGE) return

    event.notification.close()
    event.waitUntil(open(shown))
  })
}
