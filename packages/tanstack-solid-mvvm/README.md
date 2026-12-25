# tanstack-solid-mvvm

The shell between TanStack Start (Solid) and an MVVM application. It is
architecture, not business: no file here knows a screen, a ViewModel or a
brand.

| Piece | What it does |
|---|---|
| `screen()` | a screen route's options: on-demand loader and ViewModel factory, View via `import()`, `<head>` with chunk preloads, remount on new data |
| `toPageInput()` | runs a loader and translates the failure: redirect, 404, or the status marked for the server |
| `Document`, `Root`, `ErrorView`, `NotFoundView` | the `<html>` (measured positions for `HydrationScript` and `HeadContent`), intercepted links, the outcome screens — the error one logs the failure nobody logged and marks the 500 |
| `routing()`, `rootHead` | the per-router-instance context, the locale `rewrite`, canonical and `hreflang` |
| `appServerEntry()` (`/server`) | per-request `requestId`, logger and IP, `x-forwarded-proto`, the status the router does not emit |
| `errorAdapter` | the `Error` goes down to the browser with neither stack nor message; `PageStatusError` is rebuilt on the other side |

## How an app uses it

One file wires the package to the app — `pages/shell.ts`:

```ts
export const shell = createShell({
  site: { name, description, icon },
  locales: { all, default, split, switch },
  page: { request: (raw) => toPageRequest(…), failure: resolvePageFailure },
  errorScreen: { vm: (failure) => createErrorPageVM(…), view: ErrorScreen },
  fallbackLog: appLogger,
  htmlAttributes: () => ({ 'data-theme': … }), // optional, server only
  onClientMount: ({ clientIp }) => { … },      // optional
});
export const { screen, toPageInput } = shell;
```

The rest of `pages/` is routes: `router.tsx` (root, tree, `getRouter`,
`Register`), the subpath routers, and the two entries Start looks for by
convention — `server.ts` (`export default appServerEntry({ service })`) and
`start.ts` (`createStart(() => ({ serializationAdapters: [errorAdapter] }))`).

## What the user reads is the app's

The package renders no text of its own. A 403, a 404 or a 500 shows the app's
`errorScreen`, in the app's language, and that is the only failure screen a
user normally sees. The package's English strings are log messages, for
whoever reads the log. The one exception is the plain-text
`Internal Server Error` of `appServerEntry`, the last resort when Start itself
fails outside the router — before there is any route to render.

## Requirements

- `tanstack-wintertc-adapter`: `screenPreload` fills `virtual:screen-chunks`
  and `InterceptLinks` makes `<a href>` navigate through the router.
- `wts-logger`: the `Logger` type and the server entry's factory.

## Rules the package carries

- `screen()` returns options to spread into `createRoute`, never the route:
  wrapping `createRoute` costs the link typing.
- The per-request logger travels in a `WeakMap` keyed by the `Request`, never
  in a `beforeLoad` (its context is dehydrated, and the `Logger` has methods).
- An address in another locale loads a new document, from a link or from the
  ViewModel's `navigate`: `/x` and `/en-US/x` are the same route, and the
  router would keep the mounted screen in the old locale.
- The `<html>` attributes are a closed set (`data-theme`, `class`, `dir`),
  written one by one: a spread on `<html>` shifts the hydration keys, and the
  old title stays in the document on every client-side navigation.
- Every failure that reaches the error screen has one log line, and only one:
  `toPageInput` logs the loader's before throwing the `PageStatusError`;
  `ErrorView` logs the rest (render, chunk, the app's own contract) and marks
  the 500 — without it, the router serves a render failure as 200.
- The status is never read from text: `failureOf` only trusts `instanceof
  PageStatusError`, which `errorAdapter` keeps valid in the browser.
