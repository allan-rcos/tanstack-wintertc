/**
 * Bundles the TanStack Start handler into a single file, per runtime.
 *
 * ## The workaround's four pieces, and which is whose
 *
 * | Piece | Where |
 * |---|---|
 * | pure-JS `AsyncLocalStorage` | `runtime/als.ts`, via `alias` |
 * | `async`/`await` lowered to generators **across the whole bundle** | the `supported` here |
 * | `node:stream` stub | `runtime/stream-stub.ts`, via `alias` |
 * | AST build gate | `check-await.ts`, called at the end of this file |
 *
 * The lowering is the piece that cannot be forgotten, and that is why it lives
 * in the bundler and not in a project option: it has to apply to the
 * **dependencies too**. A native `await` anywhere in the graph resumes
 * execution without going through the `.then` the ALS observes, and the
 * request context is lost without a sound. The `assertNoNativeAsync` at the
 * end is what turns "we forgot" into a red build.
 *
 * ## Why esbuild, and not Vite's rolldown
 *
 * Selective lowering (`supported: { 'async-await': false }`) applied to the
 * whole graph, dependencies included, is an esbuild feature. It is also why
 * this step comes **after** `vite build`: Vite produces the server code, and
 * this file closes it into a WinterTC bundle.
 *
 * @packageDocumentation
 */

import { build } from 'esbuild';
import { mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { assertNoNativeAsync } from './check-await.ts';

/** The runtimes the adapter knows how to serve. */
export type Runtime = 'tjs' | 'bun';

export interface BuildStartOptions {
  /** Target runtime. Decides the `serve` shim and the output name. */
  runtime: Runtime;
  /** Project root. */
  root: string;
  /** The server entry `vite build` produced. */
  serverEntry: string;
  /** File to write. */
  outfile: string;
  /** The client's static folder, relative to `outfile`. */
  clientDir: string;
  /** Default port when the environment has no `PORT`. */
  port: number;
  /**
   * `false` turns the lowering off — only for the battery's negative control,
   * which proves the context leaks without it. In a real build, never.
   */
  lowerAsync?: boolean;
}

/** This package's folder, to resolve the runtime files. */
const here = dirname(fileURLToPath(import.meta.url));

/**
 * Builds the server bundle and fails the build if any native async is left.
 *
 * @param options Runtime, paths and port.
 * @returns The bundle's size, in bytes.
 */
export async function buildStart(options: BuildStartOptions): Promise<number> {
  const lower = options.lowerAsync !== false;
  const serveModule = resolve(here, `../runtime/${options.runtime}.ts`);
  const alsModule = resolve(here, '../runtime/als.ts');
  const streamStub = resolve(here, '../runtime/stream-stub.ts');

  const entry = resolve(options.root, `.tanstack-wintertc-entry-${options.runtime}.ts`);
  const envExpression = options.runtime === 'tjs' ? 'tjs.env.PORT' : 'process.env.PORT';

  // `als` is the FIRST line: it patches `Promise.prototype.then` and the
  // timers, and must be in place before any Start promise is born.
  writeFileSync(
    entry,
    [
      `import ${JSON.stringify(alsModule)};`,
      `import handler from ${JSON.stringify(options.serverEntry)};`,
      `import { serve } from ${JSON.stringify(serveModule)};`,
      ``,
      `const port = Number(${envExpression} ?? ${options.port});`,
      `serve({`,
      `  fetch: (request) => handler.fetch(request),`,
      `  staticDir: new URL(${JSON.stringify(options.clientDir)}, import.meta.url),`,
      `  port,`,
      `});`,
      `console.log('▶ ${options.runtime} — http://localhost:' + port);`,
      ``,
    ].join('\n'),
  );

  try {
    mkdirSync(dirname(options.outfile), { recursive: true });

    await build({
      entryPoints: [entry],
      bundle: true,
      format: 'esm',
      // `neutral`: neither Node nor browser. It is what keeps esbuild from
      // assuming built-ins that do not exist.
      platform: 'neutral',
      target: 'es2022',
      supported: lower ? { 'async-await': false, 'async-generator': false, 'for-await': false } : {},
      outfile: options.outfile,
      logLevel: 'warning',
      mainFields: ['module', 'main'],
      conditions: ['worker', 'import', 'module', 'default'],
      alias: {
        'node:async_hooks': alsModule,
        'node:stream': streamStub,
      },
      // `node:stream/web` and `node:http2` are only `import type` in the
      // `router-core` graph; marking them external is more honest than pointing
      // them at a stub nobody will call.
      external: ['node:stream/web', 'node:http2'],
      define: {
        'process.env.NODE_ENV': '"production"',
        'process.env.TSS_PRERENDERING': '"false"',
        'process.env.TSS_SHELL': '"false"',
      },
    });
  } finally {
    rmSync(entry, { force: true });
  }

  if (lower) assertNoNativeAsync(options.outfile);

  return statSync(options.outfile).size;
}
