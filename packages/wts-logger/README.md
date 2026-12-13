# wts-logger

**Structured logging for WinterTC runtimes — the same logger in the browser, on the server and on whatever comes next.**

A **named** logger, created by a factory, with structured fields per line and [Serilog](https://serilog.net)-style pluggable sinks (`Sink` + `Formatter`). It knows no framework — no UI, no router, no server — **and knows no runtime**: what it needs from the environment comes in through ports.

![TypeScript](https://img.shields.io/badge/typescript-%23007ACC.svg?style=for-the-badge&logo=typescript&logoColor=white)
![WinterTC](https://img.shields.io/badge/WinterTC-1F6FEB?style=for-the-badge&logo=javascript&logoColor=white)
![Apache-2.0](https://img.shields.io/badge/Apache--2.0-green?style=for-the-badge)

---

## ✨ Highlights

* **One logger, on both sides.** The application writes the same line in the browser and on the server, and does not ask where it is running. The composition root is what knows that.
* **Context that travels in the logger.** `with()` returns a new logger with the accumulated fields — Serilog's `ForContext`. It is what replaces task context on runtimes that have none.
* **Runtime ports, not runtime `if`s.** Environment, file system and signals come in through `configureRuntime`. The package knows the name of no runtime, and that is how it stays right when the server switches.
* **Separate sinks and formatters.** The same `jsonFormatter` serves console and file; the same `fileSink` accepts any format.
* **`Error` survives serialization.** `JSON.stringify(new Error('x'))` returns `{}` — on any runtime, because that is what the specification says. Here it becomes `{name, message, stack, cause}`.
* **No `Intl`, no `process`, no `node:*`.** It runs on an embedded QuickJS as is.

---

## 🚀 Usage

```ts
import { createLoggerFactory, consoleSink, jsonFormatter } from 'wts-logger';

const factory = createLoggerFactory({
  level: 'info',                                   // or LOG_LEVEL from the environment
  sinks: [consoleSink({ formatter: jsonFormatter })],
  base: { service: 'ssr' },                        // on every line from every source
});

const log = factory.create('http');                // the name belongs to the logger

log.info('server up', { port: 3000 });
log.with({ requestId: 'r-42' }).child('render').error('failed', { error });
//        └ context that goes along                 └ name becomes "http.render"
```

---

## 🔌 Runtime ports

Nothing here is standardized across WinterTC runtimes, so nothing here is picked by the package:

```ts
import { configureRuntime } from 'wts-logger';

configureRuntime({
  env: (name) => myRuntime.env[name],    // without it, falls back to process.env
  fs: myFileSystemPort,                  // without it, there is no fileSink
  signals: mySignalPort,                 // without it, no flush on SIGTERM
});
```

Install the ports **before** creating sinks and factories: `fileSink` resolves the file system and the signals at creation. The environment is read on every lookup, so the `env` port still applies to whoever asks later.

> **Why this exists.** Reading `process.env` on a runtime without `process` is a mistake `tsc`, lint, tests and build **do not catch** — none of them runs on the target runtime. The port does not prevent the mistake; it moves it to a single place, where one line fixes it.

---

## 🧭 Context: when ambient works, and when it lies

Where the process serves **one context at a time** — an open page, a dedicated worker, a script — the context can live in a module variable:

```ts
import { ambientLogger, setAmbientContext } from 'wts-logger';

setAmbientContext({ route: location.pathname });
ambientLogger('checkout').warn('coupon expired', { code });
```

**Under concurrent requests the same shape reads wrong.** Measured, with two requests in flight: the second installs its context while the first is at an `await`, and the first comes back reading the second's context.

```
{"req":"B","context_read":"A"}   ← request B read request A's context
```

And it cannot always be fixed underneath: some WinterTC runtimes have no `AsyncLocalStorage` and no `node:async_hooks`, and a userland Zone does not work because the native `await` **does not go** through the userland `Promise.prototype.then` (measured: zero interceptions).

That is why the contract is the same in both cases: **the context travels in the logger**, via `with()`, and the composition root creates it. Ambient is a shortcut for when the workload allows it, not a second way of logging — the application receives a `Logger` and does not know which of the two it came from.

---

## 🗄️ Sinks

| Sink | Needs | Note |
|---|---|---|
| `consoleSink({ formatter })` | nothing | the default, and almost always the right one |
| `fileSink({ path, maxBytes, maxFiles })` | a `FileSystemPort` | size-based rotation and flush on `SIGTERM` |

`fileSink` creates the directory tree, picks up the size the file already had on disk, and shifts the files (`.1` … `.N`) on crossing `maxBytes`. Without a file-system port it **refuses creation**, instead of failing on `emit`: a sink that breaks while recording swaps the error being logged for a logging error.

```ts
fileSink({ path: '/var/log/app.log', fs: myFileSystemPort });
```

> **`exitOnSignal` is `true` for a reason.** Installing a `SIGTERM` listener **replaces the signal's default disposition**: the process no longer dies on receiving it. Flushing without exiting would turn the supervisor's `stop` into a hang until `SIGKILL` — which kills without flushing, undoing exactly what the handler exists to guarantee. Turn it off only if your application installs its own shutdown handler.

> **Where there is already a supervisor, do not turn on `fileSink`.** It creates a second owner for the same file: the application picking the path and rotating, and the infrastructure needing to know the same path for the rotator and the container drain. There the right thing is `consoleSink` and nothing else.

---

## 🔍 What `loglevel` does here, and what it stopped doing

The package is built on [`loglevel`](https://github.com/pimterry/loglevel) for what it delivers: a registry of named loggers, per-logger levels, and the `methodFactory` hook, through which the output is diverted to the sinks.

**What is lost, and it is honest to say:** `loglevel`'s original value — the `bind` trick that keeps the call's file and line in devtools — dies the moment the output starts being formatted and routed. What is left of it is level management.

> **`LOG_LEVEL` and the server's `localStorage`.** Some server runtimes have a real `localStorage`, persisted on disk. Where it exists, `loglevel`'s default persistence would make a level saved once survive the restart and override `LOG_LEVEL` — with no warning. This package always calls `setLevel(level, false)`.

---

## 🧪 Tests

```bash
bun run test    # the logic, against an in-memory FileSystemPort
```

Vitest covers rotation, ordering, pruning and write failure without touching the disk — the port is what makes that possible.

**What it cannot cover** is whether the runtime API is as it was read. That is the contract of whoever **fills** the port, and the test lives there: see `test/tjs/` in [`vike-txiki-adapter`](https://github.com/allan-rcos/vike-txiki-adapter), which exercises recursive `makeDir`, `open(path,'a')`, `rename` of an open file and the `SIGTERM` handler finishing async I/O before the process exits.

`bun run build` ends in a `verify-bundle`, which imports the published artifact and checks it delivers everything `src/index.ts` promises — the list is **derived from the barrel**, not kept by hand. It exists because of a concrete mistake: with `"sideEffects": false` in `package.json`, `bun build` pruned the whole barrel and emitted a 249-byte `index.mjs` exporting names with no declaration — **and exited with code 0**. None of this is checkable in the source, which is why it remains a build step rather than a lint rule.
