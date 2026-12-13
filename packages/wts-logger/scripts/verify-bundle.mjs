// Checks that the published bundle delivers what the barrel promises.
//
// It exists because of a concrete mistake: with `"sideEffects": false` in
// package.json, `bun build` pruned the whole barrel and emitted a 249-byte
// `index.mjs` containing `export { createLoggerFactory, ... }` — names with no
// declaration behind them. And it exited with **code 0**. The package was
// empty, the build said all was well, and the error would only show up for
// whoever imported it.
//
// `tsc` does not catch this (it validates the source, not the bundle), the
// tests do not either (they import `src/`, not `dist/`) and ESLint even less:
// none of it is checkable in the source, because the defect only exists AFTER
// the bundler. This script is the only point that looks at the artifact
// actually published — which is why it remains a `build` step rather than a
// lint rule.
//
// The list of what is expected is **derived from `src/index.ts`**, not kept by
// hand. The previous version was a manual copy and was already wrong: it
// demanded two names from the bundle that the barrel no longer exported. A
// list parallel to the barrel is exactly the kind of drift this script exists
// to catch — it made no sense for it to be one itself.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(import.meta.dirname, '..');

/**
 * The VALUE names `src/index.ts` re-exports.
 *
 * Values only: `export type { … }` and the `type X` inside a list vanish at
 * compile time and do not exist in the bundle — demanding them would flag
 * every correct build as a failure.
 *
 * @param source The content of `src/index.ts`.
 */
function exportedValues(source) {
  const names = new Set();

  for (const block of source.matchAll(/export\s+(type\s+)?\{([^}]*)\}/g)) {
    const [, isTypeBlock, body] = block;
    if (isTypeBlock) continue;

    for (const raw of body.split(',')) {
      const entry = raw.trim();
      if (entry === '' || entry.startsWith('type ')) continue;
      // `a as b` publishes `b`; the outer name is what the consumer imports.
      const [, exported] = /^(?:\S+)\s+as\s+(\S+)$|^(\S+)$/.exec(entry) ?? [];
      const name = exported ?? entry;
      if (name !== undefined && name !== '') names.add(name);
    }
  }

  return [...names];
}

const barrel = readFileSync(resolve(root, 'src', 'index.ts'), 'utf8');
const expected = exportedValues(barrel);

if (expected.length === 0) {
  console.error(
    '[wts-logger] found no value export at all in src/index.ts.\n' +
      'Either the barrel is empty, or the format changed and this script stopped seeing it — ' +
      'both need a human eye.',
  );
  process.exit(1);
}

const bundle = resolve(root, 'dist', 'index.mjs');
const loaded = await import(pathToFileURL(bundle).href);

const missing = expected.filter((name) => loaded[name] === undefined);

if (missing.length > 0) {
  console.error(
    `[wts-logger] the bundle in dist/index.mjs does not deliver: ${missing.join(', ')}.\n` +
      'Typical symptom: the bundler pruned the barrel. Check whether `sideEffects` came back to package.json.',
  );
  process.exit(1);
}

console.log(`[wts-logger] bundle verified — ${expected.length} exports present.`);
