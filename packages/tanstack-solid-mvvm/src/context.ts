/**
 * The shell's two contexts, and how they differ.
 *
 * ## `RouterContext` — crosses over, but is never serialized
 *
 * Reaches every route, loader and component, on both sides. It carries
 * **accessors**, not values: each router instance closes over its own state,
 * and on the server there is one per request. The router context is never
 * dehydrated — what goes down to the browser is the `loaderData`, and nothing
 * else.
 *
 * ## `ServerContext` — exists only on the server
 *
 * What the server entry builds per request. It shows up at the **top** of the
 * loader arguments (`args.serverContext`), not inside `args.context`, and is
 * `undefined` in the browser.
 *
 * @packageDocumentation
 */
import type { Logger } from 'wts-logger';

/** The router context — present on both sides, never serialized. */
export interface RouterContext<L extends string = string> {
  /** The request's locale, read from the URL prefix by the `rewrite`. */
  locale: () => L;
  /**
   * The URL as it is in the browser's address bar, **with** the locale prefix.
   *
   * The `rewrite` strips the prefix before the router matches the route, so
   * the internal `location.href` does not have it. Everything visible from the
   * outside — canonical, `hreflang`, the links the ViewModel builds — uses this.
   */
  publicHref: () => string;
  /** This request's logger on the server, or the fallback in the browser. */
  log: Logger;
  /** The request's `requestId` on the server; `undefined` in the browser. */
  requestId: string | undefined;
}

/** What the server entry builds per request. Does not exist in the browser. */
export interface ServerContext {
  /** This request's identifier, the same one inside `log`. */
  requestId: string;
  /** The request's logger. */
  log: Logger;
  /**
   * The channel for the status the router does not emit.
   *
   * Start emits 200, 404, 500 and redirects; a 403 or a domain 410 is marked
   * here and applied by the server entry when it closes the response.
   */
  http: { status?: number };
}
