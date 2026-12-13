/**
 * The build gate: fails if **any** native `async` is left in the bundle.
 *
 * ## Why this exists, and why it fails instead of warning
 *
 * The pure-JS `AsyncLocalStorage` (`runtime/als.ts`) captures the context on
 * `.then` and on timers. A native `await` resumes the function without going
 * through an observable `.then`, so the context is lost — and lost
 * **silently**, handing one request's session to another. No exception, no
 * log, no 500: a `viewer` getting 200 where they should get 403, which is what
 * the measurement's negative control produced in 245 of 600 requests.
 *
 * A defect that does not show up in a functional test has to be prevented by
 * the build. Hence the `throw`, and hence it is wired into bundling
 * (`build-start.ts`) rather than into a script someone has to remember to run.
 *
 * ## Why an AST and not a regular expression
 *
 * `await` shows up inside strings, comments and identifier names
 * (`awaitSomething`), and the lowered bundle has three megabytes of
 * third-party code. A textual match would err in both directions.
 * `oxc-parser` gives the right node, on the right line, in under a second.
 *
 * @packageDocumentation
 */

import { readFileSync } from 'node:fs';
import { parseSync, Visitor } from 'oxc-parser';

/** One occurrence of native asynchrony, with where it is. */
export interface NativeAsync {
  /** What was found, in short prose. */
  readonly what: string;
  /** Line in the analyzed file, counting from 1. */
  readonly line: number;
}

/**
 * Looks for native asynchrony in an already bundled JavaScript file.
 *
 * @param file The bundle's path.
 * @returns Every occurrence, in the order the parser visited them.
 */
export function findNativeAsync(file: string): NativeAsync[] {
  const source = readFileSync(file, 'utf8');
  const { program, errors } = parseSync(file, source, { sourceType: 'module' });

  if (errors.length > 0) {
    throw new Error(`check-await: could not read ${file}: ${errors[0]?.message ?? 'parse error'}`);
  }

  const found: NativeAsync[] = [];
  const lineOf = (offset: number): number => source.slice(0, offset).split('\n').length;

  const onFunction = (node: { async?: boolean; generator?: boolean; start: number }): void => {
    if (node.async !== true) return;
    found.push({ what: `async${node.generator === true ? ' generator' : ''} function`, line: lineOf(node.start) });
  };

  new Visitor({
    FunctionDeclaration: onFunction,
    FunctionExpression: onFunction,
    ArrowFunctionExpression: onFunction,
    AwaitExpression: (node: { start: number }) => found.push({ what: 'await', line: lineOf(node.start) }),
    ForOfStatement: (node: { await?: boolean; start: number }) => {
      if (node.await === true) found.push({ what: 'for await', line: lineOf(node.start) });
    },
  }).visit(program);

  return found;
}

/**
 * Fails if the bundle has native asynchrony.
 *
 * @param file The bundle's path.
 * @throws When there is at least one occurrence; the message lists the first
 *         five, with their lines, because they are how you find the dependency
 *         esbuild did not lower.
 */
export function assertNoNativeAsync(file: string): void {
  const found = findNativeAsync(file);
  if (found.length === 0) return;

  const sample = found
    .slice(0, 5)
    .map((o) => `  ${o.what} (line ${o.line})`)
    .join('\n');

  throw new Error(
    `check-await: ${file} has ${found.length} native async occurrence(s) — ` +
      `the request context would leak from one request to another, silently.\n${sample}`,
  );
}
