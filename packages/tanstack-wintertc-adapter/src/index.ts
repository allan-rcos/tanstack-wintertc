/**
 * `tanstack-wintertc-adapter` — TanStack Start on WinterTC runtimes.
 *
 * This barrel exports what the **build** uses. What runs inside the bundle
 * comes in through its own path, on purpose: `./runtime/als`,
 * `./runtime/stream-stub`, `./runtime/tjs` and `./runtime/bun` are targeted by
 * esbuild `alias` or imported by the entry the bundler writes, not by
 * application code. A barrel re-exporting them would drag the
 * `Promise.prototype.then` patch into anyone importing the package.
 *
 * The Solid bridge lives in `./solid`, and the Vite plugin in `./vite`.
 *
 * @packageDocumentation
 */

export { buildStart, type BuildStartOptions, type Runtime } from './build/build-start.ts';
export { assertNoNativeAsync, findNativeAsync, type NativeAsync } from './build/check-await.ts';
export { screenPreload, type ScreenPreloadOptions } from './build/screen-preload.ts';
