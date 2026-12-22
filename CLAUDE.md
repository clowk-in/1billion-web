# 1billion-web — guide for AI agents

Read this file first. It tells you what this repo is, how to test it, and its rules.

## What it is

The push SDK of [1billion](https://1billion.clowk.in) for web apps: the npm package `@clowk/1billion-web`. TypeScript,
ESM only, no runtime dependencies. It makes the token of a browser and shows the pushes. It never calls the API of
1billion: the backend of the app does that, with the API key.

| Path | What |
|---|---|
| `src/index.ts` | the page side: `register`, `permission`, `onTapped`…, `PushError`, `VERSION` |
| `src/worker/1billion-sw.ts` | the service worker. A classic script: no import and no export, so `importScripts` can load it |
| `test/*.test.ts` | `node:test`, over `dist/`, with fakes and no network |
| `test/browser.ts` | the whole way in a real browser, by hand: `CHROME=<program> pnpm test:browser` |

The other push SDKs (`1billion-swift`, `-kotlin`, `-tauri`) have the same calls. A change to one usually needs the same
change in the others.

## Run and test

```bash
pnpm install
make test lint build
```

## Rules

- **Test first.** Write the failing test, then the code. After a change of the worker or of `register`, run
  `test:browser` too: a fake does not know the browsers.
- **pnpm only.** No runtime dependencies.
- **A "no" of the person is `null`**, never an error.
- **The content of a push is not trusted:** it opens only an address of the same site.
- The names in the cache and in the messages are in the two files of `src/`. Change both.
- **Blank lines:** one before `return`, around `if`, `for`, `while`, `switch` and `try`, after a group of
  declarations, and between groups of lines that do different jobs.
- **Docs change with behavior**, in the same commit (`README.md`, `Unreleased` of `CHANGELOG.md`). Simple English.

## Release

- **Bump with a tag commit, always:** a commit on `main` whose subject is `tag(patch|minor|major): ...`.
  When CI passes, `tag.yml` runs `scripts/release.sh`, which makes the commit `release: X.Y.Z` and the tag.
  Do not run `make tag` from an agent session: the session can not push the tag (403), and a release commit
  without its tag leaves the version and `CHANGELOG.md` out of step. Bump only when the maintainer asks.
- `make tag patch|minor|major` (`scripts/release.sh`) bumps the version in `package.json` and in `VERSION` of
  `src/index.ts`, closes the `Unreleased` section of `CHANGELOG.md`, commits `release: X.Y.Z`, tags `vX.Y.Z` and
  asks before the push. `YES=1` pushes without asking. `make tag X.Y.Z` sets an exact version (higher than the latest tag), when needed. `make -n tag minor` is a dry run.
- A commit `tag(patch|minor|major): ...` on `main` does the same through `tag.yml`, after CI passes.
- CI tests the release commit, then `release.yml` makes the GitHub release and `publish.yml` publishes to npm.
- Never push a `v*` tag or publish by hand: the two versions must match the tag.

## Git

- **Conventional Commits** for every commit and PR title: `type(scope): summary`, lower case type, summary in
  the imperative, no period at the end. Types: `feat`, `fix`, `docs`, `refactor`, `perf`, `test`, `build`,
  `ci`, `chore`.
- Commit only when the maintainer asks. Do not watch CI: the maintainer follows it.
- Never credit Claude in a commit or a PR: no `Co-Authored-By: Claude` trailer, no "Generated with Claude Code"
  line. The author is always the maintainer.
