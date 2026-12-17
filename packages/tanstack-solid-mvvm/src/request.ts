/**
 * What is known about the current request, on both sides.
 *
 * ## Why a `WeakMap`, and not the root `beforeLoad`
 *
 * The loader receives the `ServerContext`, but the component does not. The
 * path that looks natural — returning the logger from the root `beforeLoad` —
 * **breaks SSR**: a `beforeLoad` context is dehydrated, and seroval blows up on
 * the first method of the `Logger` (`[Function: with]`). The `createRouter`
 * `context` is not serialized.
 *
 * So the server entry ties the logger to the `Request` object, and
 * `getRouter()` — which Start calls **inside** that request's scope — gets it
 * back through `getRequest()`. An object key, not a module variable: two
 * concurrent requests do not read each other's, and the entry dies with the
 * request.
 *
 * @packageDocumentation
 */
import { createIsomorphicFn } from '@tanstack/solid-start';
import {
  appendResponseHeader,
  getRequest,
  getRequestHeader,
  getRequestHeaders,
} from '@tanstack/solid-start/server';
import type { Logger } from 'wts-logger';

/** What the server knows about an in-flight request. */
export interface RequestScope {
  /** Its logger, with `requestId`, method and path inside. */
  log: Logger;
  /** Its identifier. */
  requestId: string;
  /** The caller's IP: the first one in `x-forwarded-for` behind a proxy. */
  clientIp: string | undefined;
  /**
   * The status the router does not emit — the SAME object as
   * `ServerContext.http`. Through it the error screen marks the 500 of a
   * render failure, which the router would serve as 200.
   */
  http: { status?: number };
}

const perRequest = new WeakMap<Request, RequestScope>();

/**
 * Ties what the server knows to this request.
 *
 * @param request The incoming request.
 * @param scope   What the server knows about it.
 */
export function attachRequestScope(request: Request, scope: RequestScope): void {
  perRequest.set(request, scope);
}

/**
 * What is known about the current request on the server, if there is one.
 *
 * `undefined` in the browser and on the server outside a request (`vite dev`
 * importing the module, for example).
 */
export const currentRequestScope = createIsomorphicFn()
  .server((): RequestScope | undefined => {
    try {
      return perRequest.get(getRequest());
    } catch {
      return undefined;
    }
  })
  .client((): RequestScope | undefined => undefined);

/**
 * A request header on the server; `undefined` in the browser.
 *
 * For what the first response decides and the browser does not need to
 * reread — the theme from a cookie, for example.
 */
export const requestHeader = createIsomorphicFn()
  .server((name: string): string | undefined => getRequestHeader(name))
  .client((_name: string): string | undefined => undefined);

/** The request headers on the server; `undefined` in the browser. */
export const requestHeaders = createIsomorphicFn()
  .server((): Headers | undefined => getRequestHeaders() as unknown as Headers)
  .client((): Headers | undefined => undefined);

/** Hands whole `Set-Cookie` headers back to the browser. */
export type CookieRelay = (cookies: readonly string[]) => void;

/**
 * The channel that returns a `Set-Cookie` to the browser; `undefined` in the
 * browser, where the agent itself stores what the API sends.
 *
 * It exists because a loader can renew a session during SSR: the API answers
 * the **server**, and without this the new cookie dies there — the user goes on
 * with the old token until the next page sends them to the login screen.
 *
 * Each cookie is its own header: joined by commas, `Expires` breaks the parse.
 */
export const cookieRelay = createIsomorphicFn()
  .server((): CookieRelay | undefined => (cookies) => {
    for (const cookie of cookies) appendResponseHeader('set-cookie', cookie);
  })
  .client((): CookieRelay | undefined => undefined);

/**
 * The content of a `<meta>` the server wrote into the `<head>`.
 *
 * It is how a value only the server has (IP, `requestId`) survives hydration:
 * the server writes it, the browser rereads it from the DOM.
 *
 * @param name The `<meta>` `name`.
 */
export function metaContent(name: string): string | undefined {
  return document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)?.content || undefined;
}
