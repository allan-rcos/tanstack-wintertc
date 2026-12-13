#!/usr/bin/env bun
/**
 * The bundling CLI: `tanstack-wintertc build <tjs|bun|all>`.
 *
 * Thin on purpose — it resolves paths from the project root, calls
 * `buildStart` and prints the size. Every decision lives in `build-start.ts`,
 * because that is where it must be for the Dagger build and the local build to
 * be the same.
 *
 * @packageDocumentation
 */

import { resolve } from 'node:path';

import { buildStart, type Runtime } from './build/build-start.ts';

const RUNTIMES: readonly Runtime[] = ['tjs', 'bun'];

const [command, target = 'all'] = process.argv.slice(2);

if (command !== 'build') {
  console.error('usage: tanstack-wintertc build [tjs|bun|all]');
  process.exit(2);
}

const targets: readonly Runtime[] =
  target === 'all' ? RUNTIMES : RUNTIMES.filter((runtime) => runtime === target);

if (targets.length === 0) {
  console.error(`tanstack-wintertc: unknown runtime '${target}' (use tjs, bun or all)`);
  process.exit(2);
}

const root = process.cwd();

for (const runtime of targets) {
  const bytes = await buildStart({
    runtime,
    root,
    serverEntry: resolve(root, 'dist/server/server.js'),
    outfile: resolve(root, `dist/${runtime}/server.js`),
    clientDir: '../client/',
    port: 3000,
  });

  console.log(`tanstack-wintertc: dist/${runtime}/server.js — ${bytes.toLocaleString('en-US')} bytes`);
}
