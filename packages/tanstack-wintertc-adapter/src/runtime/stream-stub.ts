/**
 * A `node:stream` stub — a dead import, not a missing feature.
 *
 * `router-core` imports `Readable` in `src/ssr/transformStreamWithRouter.ts`
 * for the Node stream path, which no WinterTC runtime takes (the same case was
 * already in the pure-Router CHANGELOG). The import is in the graph and must
 * resolve; the functions are never called.
 *
 * They throw instead of returning `undefined` on purpose: if Start ever starts
 * taking that path, the result is a stack that names the problem, not an
 * `undefined` that turns into an error three frames later.
 *
 * @packageDocumentation
 */

const unavailable = (): never => {
  throw new Error('node:stream is unavailable on this runtime (WinterTC). Use Web streams.');
};

/** Node's `Readable`, reduced to what the `router-core` graph references. */
export class Readable {
  /** Not implemented: see the module comment. */
  static fromWeb = unavailable;

  /** Not implemented: see the module comment. */
  static toWeb = unavailable;
}

export default { Readable };
