import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { afterEach, test } from "node:test"
import { current, isSupported, onReceived, onTapped, permission, PushError, register, requestPermission, unregister, VERSION } from "../dist/index.js"

const PUBLIC_KEY = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 7)]).toString("base64url")

/** Only what comes before the browser itself. The rest is in browser.ts, on a real one. */
function browser(state: string, answer = state) {
  const notification = {
    permission: state,
    requestPermission: async () => {
      notification.permission = answer

      return answer
    },
  }

  Object.assign(globalThis, { window: { isSecureContext: true, PushManager: {}, Notification: notification } })
  Object.defineProperty(navigator, "serviceWorker", { value: { register: () => Promise.reject(new Error("404")) }, configurable: true })
}

afterEach(() => {
  delete (globalThis as { window?: unknown }).window
  delete (navigator as { serviceWorker?: unknown }).serviceWorker
})

test("the version is the one of the package", () => {
  assert.equal(VERSION, JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version)
})

test("on a server, or with no push, it answers and does not break", async () => {
  assert.equal(isSupported(), false)
  assert.equal(permission(), "unsupported")
  assert.equal(await requestPermission(), "unsupported")
  assert.equal(await current(), null)
  assert.equal(await unregister(), null)

  onReceived(() => {})()
  onTapped(() => {})()

  await assert.rejects(register({ publicKey: PUBLIC_KEY }), (error: PushError) => error.code === "unsupported")
})

test("a person who says no is an answer, not an error", async () => {
  browser("default", "denied")

  assert.equal(permission(), "prompt")
  assert.equal(await register({ publicKey: PUBLIC_KEY }), null)
  assert.equal(permission(), "denied")
})

test("a wrong key stops before the question to the person", async () => {
  browser("default", "granted")

  for (const publicKey of ["", "***", "YWJj"]) {
    await assert.rejects(register({ publicKey }), (error: PushError) => error.code === "bad_public_key")
  }

  assert.equal(permission(), "prompt")
})

test("a worker that is not there says so", async () => {
  browser("granted")

  await assert.rejects(register({ publicKey: PUBLIC_KEY }), (error: PushError) => error.code === "failed" && /404/.test(error.message))
})
