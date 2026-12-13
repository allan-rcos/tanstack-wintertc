# tanstack-wintertc

**TanStack Start, served on WinterTC runtimes — txiki.js and Bun — with zero lines of diff in TanStack.**

Start imports `node:async_hooks` and `node:stream`, so out of the box it does
not run on a runtime that only implements web standards. Everything needed to
change that is in this repository, and all of it happens at build time: Start
stays an ordinary npm dependency. Around the runtime adapter sit the two
packages that turn it into an application — the MVVM shell that a route plugs
into, and the logger that both use.

![TypeScript](https://img.shields.io/badge/typescript-%23007ACC.svg?style=for-the-badge&logo=typescript&logoColor=white)
![TanStack](https://img.shields.io/badge/TanStack-FF4154?style=for-the-badge&logo=reactquery&logoColor=white)
![Solid](https://img.shields.io/badge/Solid-2C4F7C?style=for-the-badge&logo=solid&logoColor=white)
![Bun](https://img.shields.io/badge/Bun-000000?style=for-the-badge&logo=bun&logoColor=white)
![WinterTC](https://img.shields.io/badge/WinterTC-1F6FEB?style=for-the-badge&logo=javascript&logoColor=white)
[![Apache-2.0](https://img.shields.io/badge/Apache--2.0-green?style=for-the-badge)](LICENSE)

-----

## ✨ The packages

| Package | What it is |
|---|---|
| [`tanstack-wintertc-adapter`](packages/tanstack-wintertc-adapter) | Bundles and serves a Start build on txiki.js and Bun: pure-JS `AsyncLocalStorage`, `async`/`await` lowered across the whole bundle, an AST build gate, the per-screen chunk preload, and the Solid link bridge |
| [`tanstack-solid-mvvm`](packages/tanstack-solid-mvvm) | The shell between Start and an MVVM app: `screen()`, the document, the outcome screens, locale in the URL, the per-request logger, the server entry. Knows no screen, no ViewModel and no brand — the app's contract enters through one `createShell(config)` |
| [`wts-logger`](packages/wts-logger) | Structured logging for WinterTC: named loggers from a factory, structured fields, Serilog-style pluggable sinks, runtime ports injected |

-----

## 🏗️ How Start runs without Node

Four pieces, and the reason each exists:

* **A pure-JS `AsyncLocalStorage`.** Start does not treat the ALS as an
  implementation detail — `getRequest()`, `getRequestHeader()` and the response
  reconciliation all read from it. So the adapter **provides** one instead of
  removing it: `runtime/als.ts` captures the context in
  `Promise.prototype.then`, `setTimeout`, `setInterval` and `queueMicrotask`.
  It is not the Node API, so the "no `node:*` in production" rule still holds.
* **`async`/`await` lowered to generators, across the whole bundle** —
  dependencies included, which is why it is esbuild and not `Bun.build`. A
  native `await` resumes without passing through any observable `.then`, and
  the context is simply gone.
* **`node:stream` stubbed.** It is a dead import in `router-core`; the stub
  throws, and nothing calls it.
* **A build gate, not a warning.** `build/check-await.ts` parses the output
  (oxc-parser) and **fails the build** if any native `async`, `await` or
  `for await` survives.

The gate is not zeal. An escaped `await` leaks one request's session into
another, silently. In the real migration it found **713** native occurrences in
the un-lowered bundle and **zero** in what ships. The negative control — the
same bundle without the lowering — answers 500 to *every* request, serial ones
included, because Start's `getRequest()` throws on an empty store.

-----

## ✅ What is validated, and how

Two real applications, both SSR with islands, both measured on the same machine
against the same API:

| | |
|---|---|
| **Isolation** | 1.000 concurrent requests with mixed sessions and random delay — no crossing, on both runtimes, from the same bundle |
| **SSR** | the full route table served and asserted on txiki **and** Bun; a failure on txiki only is treated as a spec deviation, never as a txiki bug |
| **Browser** | hydration without console errors, plain `<a href>` navigating through the router, the ViewModel rebuilt when the query changes, server functions as RPC |
| **Throughput** | a render-only route went from 111,7 to **173,4 req/s** against the Vike build it replaced; p50 from 425 to 289 ms |
| **Payload** | JS+CSS per route **−29%**, and 48 → **25** requests per page |

> **Test on txiki even when Bun is the target.** Bun is permissive: it accepted
> a `new Request(req, { signal })` with a streamed body and no `duplex: 'half'`,
> which the Fetch spec requires, and only txiki showed the error.

> **On txiki, run with `--stack-size`.** The default accepts ~217 nested calls
> (Bun: ~60.000), and lowering `async` to generators adds frames per `await`.
> A large screen's SSR overflows with `RangeError: Maximum call stack size
> exceeded`, which the router **catches and serializes into the HTML with
> status 200** — so a battery that only checks the status will not see it. With
> `--stack-size 8388608` the bytes come out identical to Bun's.

-----

## 🛠️ Using it

Not published to npm. Consume it as a submodule under your app's `packages/`,
where your package manager's workspace picks the three up:

```bash
git submodule add https://github.com/allan-rcos/tanstack-wintertc.git packages/tanstack-wintertc
bun install
```

Then in `vite.config.ts`, in this order:

```ts
screenPreload({ routeFiles: /pages\/.*router\.tsx$/ })
tanstackStart({ srcDirectory: 'pages' })
solid({ ssr: true })
```

and build with `tanstack-wintertc build tjs|bun|all`, which runs the lowering,
the aliases and the gate, and writes a single `dist/<runtime>/server.js` with no
`node_modules` beside it.

### Requirements

| | |
|---|---|
| **Bun** | the workspace's package manager, and one of the two target runtimes |
| **txiki.js** | the other target runtime — and the one that holds the spec honest |
| **TypeScript 6** | the packages ship as `.ts`; the app's build compiles them |

> `wts-logger` builds itself in a `prepare` script, which needs `tsc` — and on a
> fresh clone the first `bun install` can run it before the binaries are linked.
> If the build fails there, run `bun install` a second time.

-----

## 🔓 License

[![Apache-2.0](https://img.shields.io/badge/Apache--2.0-green?style=for-the-badge)](LICENSE)
