/**
 * The screen chunk's `modulepreload`, which Start's manifest has no way to give.
 *
 * ## The problem
 *
 * Start builds the manifest from the routes the **file generator** knows. Here
 * the route tree is code (`pages/router.tsx` and the subpath routers), so the
 * manifest does not know which chunk belongs to which screen — and without
 * that the browser only discovers the screen's chunk after running the entry,
 * which costs a serial network round trip right on the first render.
 *
 * ## How it solves it
 *
 * 1. `transform` marks every `() => import('…')` in the route files with the
 *    resolved module id, in an `Object.assign(fn, { moduleId })`. That gives
 *    the route a name the client and server builds recognize the same way.
 * 2. `generateBundle`, in the **client** build, records id → chunk, plus its
 *    imports that are not entries (Start already preloads the entry).
 * 3. `load` hands that map to the **server** build through
 *    `virtual:screen-chunks`. On the client the virtual module is an empty
 *    object: the map only serves to write `<link rel="modulepreload">` into the
 *    HTML.
 *
 * The build order (client before server) is the one Start already uses, and it
 * is what gives step 3 something to hand over.
 *
 * @packageDocumentation
 */

import type { Plugin } from 'vite';

const VIRTUAL = 'virtual:screen-chunks';
const RESOLVED = '\0' + VIRTUAL;

export interface ScreenPreloadOptions {
  /** Which files hold the screens as `() => import('…')`. */
  routeFiles: RegExp;
}

/**
 * The plugin.
 *
 * @param options Which files to scan for screens.
 */
export function screenPreload(options: ScreenPreloadOptions): Plugin {
  const chunks: Record<string, string[]> = {};

  return {
    name: 'tanstack-wintertc:screen-preload',

    resolveId(id) {
      return id === VIRTUAL ? RESOLVED : undefined;
    },

    load(id) {
      if (id !== RESOLVED) return undefined;
      const isServer = this.environment.config.consumer === 'server';
      return `export default ${JSON.stringify(isServer ? chunks : {})};`;
    },

    async transform(code, id) {
      if (!options.routeFiles.test(id)) return undefined;

      const pattern = /\(\)\s*=>\s*import\((['"])([^'"]+)\1\)/g;
      let out = '';
      let last = 0;

      for (let match = pattern.exec(code); match; match = pattern.exec(code)) {
        const specifier = match[2];
        if (specifier === undefined) continue;
        const resolved = await this.resolve(specifier, id);
        out +=
          code.slice(last, match.index) +
          `Object.assign(${match[0]}, { moduleId: ${JSON.stringify(resolved?.id ?? specifier)} })`;
        last = match.index + match[0].length;
      }

      return out ? { code: out + code.slice(last), map: null } : undefined;
    },

    generateBundle(_options, bundle) {
      if (this.environment.config.consumer !== 'client') return;

      const entries = new Set(
        Object.values(bundle).flatMap((chunk) =>
          chunk.type === 'chunk' && chunk.isEntry ? [chunk.fileName] : [],
        ),
      );

      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk' || !chunk.isDynamicEntry || !chunk.facadeModuleId) continue;
        chunks[chunk.facadeModuleId] = [
          chunk.fileName,
          ...chunk.imports.filter((file) => !entries.has(file)),
        ].map((file) => '/' + file);
      }
    },
  };
}
