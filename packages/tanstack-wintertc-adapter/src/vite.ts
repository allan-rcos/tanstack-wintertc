/**
 * What the app's `vite.config.ts` imports from this package.
 *
 * Today it is only `screenPreload`. It exists as its own path (`./vite`) so
 * the Vite configuration does not drag in `esbuild` or `oxc-parser` — they
 * belong to bundling, which happens **after** `vite build`, and have no reason
 * to be in a config file's graph.
 *
 * @packageDocumentation
 */

export { screenPreload, type ScreenPreloadOptions } from './build/screen-preload.ts';
