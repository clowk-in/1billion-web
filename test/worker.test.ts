import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { beforeEach, test } from "node:test"
import vm from "node:vm"

const ORIGIN = "https://app.test"
const code = readFileSync(new URL("../dist/1billion-sw.js", import.meta.url), "utf8")

type Handler = (event: object) => void

interface Page {
  focus: () => Promise<void>
  postMessage: (message: { type: string }) => void
}

let handlers: Record<string, Handler>
let shown: { title: string; options: { tag?: string; icon?: string; data: object } }[]
let opened: string[]
let pages: Page[]
let kept: { at: number; notification: object } | undefined
let badge: number | undefined

function start(query = "") {
  const self = {
    location: { href: `${ORIGIN}/1billion-sw.js${query}`, origin: ORIGIN },
    navigator: { setAppBadge: async (count: number) => void (badge = count) },
    registration: { showNotification: async (title: string, options: (typeof shown)[0]["options"]) => void shown.push({ title, options }) },
    clients: { matchAll: async () => pages, openWindow: async (url: string) => void opened.push(url) },
    addEventListener: (name: string, handler: Handler) => (handlers[name] = handler),
  }

  const caches = { open: async () => ({ put: async (_: string, response: Response) => (kept = await response.json()) }) }

  vm.runInNewContext(code, { self, caches, URL, Response, JSON, Date })
}

async function fire(name: string, event: object) {
  let work: Promise<void> | undefined

  handlers[name]({ ...event, waitUntil: (promise: Promise<void>) => (work = promise) })
  await work
}

const pushed = (push: unknown) => fire("push", { data: { json: () => (typeof push === "string" ? JSON.parse(push) : push) } })

const tap = async (data: object | null) => {
  let closed = false

  await fire("notificationclick", { notification: { data, close: () => (closed = true) } })

  return closed
}

function page(messages: string[]): Page {
  return { focus: () => Promise.reject(new Error("not allowed")), postMessage: ({ type }) => messages.push(type) }
}

beforeEach(() => {
  handlers = {}
  shown = []
  opened = []
  pages = []
  kept = undefined
  badge = undefined
})

test("shows a push, with its tag, its badge and the icon of the site", async () => {
  const messages: string[] = []

  start("?icon=%2Ficon.png")
  pages = [page(messages)]

  await pushed({ id: "m1", title: "Conta", body: "Vence", tag: "bill-1", badge: 3 })

  assert.equal(shown[0].title, "Conta")
  assert.equal(shown[0].options.tag, "bill-1")
  assert.equal(shown[0].options.icon, "/icon.png")
  assert.equal(badge, 3)
  assert.deepEqual(messages, ["received"])
})

test("leaves the push of another sender alone", async () => {
  start()

  for (const other of ["{", null, { title: "no id" }, { id: 1, title: "x" }]) {
    await pushed(other)
  }

  assert.equal(shown.length, 0)
  assert.equal(await tap(null), false)
  assert.equal(await tap({ source: "other" }), false)
})

test("a tap with the site closed opens the address of the push, and keeps the tap", async () => {
  start()

  await pushed({ id: "m1", title: "Conta", body: "", tag: "t", data: { url: "/bills/1" } })

  assert.equal(await tap(shown[0].options.data), true)
  assert.deepEqual(opened, [`${ORIGIN}/bills/1`])
  assert.deepEqual({ ...(kept?.notification as object) }, { id: "m1", title: "Conta", body: "", data: { url: "/bills/1" } })
})

test("a tap never opens another site", async () => {
  start()

  for (const url of ["https://evil.test/", "//evil.test", "javascript:alert(1)", "http://["]) {
    await pushed({ id: "m1", title: "Conta", body: "", tag: "t", data: { url } })
    await tap(shown.at(-1)!.options.data)
  }

  assert.deepEqual(new Set(opened), new Set([ORIGIN]))
})

test("a tap with the site open tells the page, and does not move it", async () => {
  const messages: string[] = []

  start()
  pages = [page(messages)]

  await pushed({ id: "m1", title: "Conta", body: "", tag: "t", data: { url: "/bills/1" } })
  await tap(shown[0].options.data)

  assert.deepEqual(messages, ["received", "tapped"])
  assert.deepEqual(opened, [])
})
