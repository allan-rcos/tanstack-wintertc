/**
 * The server entry: `fetch(Request) → Response`.
 *
 * It knows no runtime — `tanstack-wintertc-adapter` wires it to Bun or txiki.
 * It is the **request/response** middleware that does not fit in the router:
 *
 * 1. the request's `requestId`, logger and IP are born;
 * 2. the scheme the proxy reports (`x-forwarded-proto`) applies to the URL;
 * 3. the status the router does not emit (403, 410, 429, 503) is applied;
 * 4. a failure that escapes the router becomes a 500 with a structured log
 *    line (the ones it catches, the error screen logs and marks as 500).
 *
 * The plain-text 500 below is the last resort, for when Start itself fails
 * outside the router. It is not what a user normally sees: any failure inside
 * a route reaches the app's error screen, in the app's words.
 *
 * The app's `pages/server.ts` is one line: `export default appServerEntry({ … })`.
 *
 * @packageDocumentation
 */
import { createServerEntry, createStartHandler } from '@tanstack/solid-start/server';
import { defaultRenderHandler } from '@tanstack/solid-start-server';
import {
  consoleSink,
  createLoggerFactory,
  jsonFormatter,
  textFormatter,
  type Logger,
} from 'wts-logger';

import type { ServerContext } from './context';
import { attachRequestScope } from './request';

/**
 * The process environment, in any server runtime: Bun has `process.env`,
 * txiki has `tjs.env`.
 *
 * @param name The variable's name.
 */
function env(name: string): string | undefined {
  const scope = globalThis as {
    process?: { env?: Record<string, string | undefined> };
    tjs?: { env?: Record<string, string | undefined> };
  };
  return scope.process?.env?.[name] ?? scope.tjs?.env?.[name];
}

/**
 * The caller's IP: the first one in `x-forwarded-for`.
 *
 * The WinterTC handler receives only the `Request`, which carries no
 * connection. Behind the production proxy the header exists; without it, there
 * is no IP.
 *
 * @param request The incoming request.
 */
function clientIp(request: Request): string | undefined {
  const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return forwarded === undefined || forwarded === '' ? undefined : forwarded;
}

/**
 * The request with the scheme the proxy reported. Behind a TLS proxy the
 * connection arrives as `http:`, and the canonical would have the wrong scheme.
 *
 * The init is spelled out instead of passing the request itself: a body is a
 * stream, and the Fetch spec requires `duplex: 'half'` to build a request from
 * one. Bun lets it slide; txiki throws, and every `POST` with a body behind the
 * proxy answered 500.
 *
 * @param request The incoming request.
 */
function withForwardedProto(request: Request): Request {
  const proto = request.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  if (proto !== 'https' && proto !== 'http') return request;

  const url = new URL(request.url);
  if (url.protocol === `${proto}:`) return request;
  url.protocol = `${proto}:`;

  const init: RequestInit & { duplex?: 'half' } = {
    method: request.method,
    headers: request.headers,
    signal: request.signal,
    redirect: request.redirect,
  };
  if (request.body !== null) {
    init.body = request.body;
    init.duplex = 'half';
  }

  return new Request(url, init);
}

/** What the app decides about the entry. */
export interface AppServerOptions {
  /** The root logger's name in the log lines (`logger` in the JSON). */
  service: string;
  /**
   * Answers a request **before** the router sees the URL. Return `null` to let
   * it through.
   *
   * It exists for what the router cannot emit. A `redirect()` is always 307,
   * and an address that is never coming back needs **301** — a 307 asks the
   * browser to keep asking forever. The request scope is already open here, so
   * the answer is logged like any other.
   */
  before?: (scope: { request: Request; url: URL; log: Logger }) => Response | null | undefined;
}

/**
 * The app's server entry, wrapped by `createServerEntry`.
 *
 * The wrapper is not ceremony: it is what **establishes the request scope** in
 * the `AsyncLocalStorage`. Without it, `getRequest()` inside a loader — and
 * inside `getRouter()` — finds no request at all.
 *
 * The log is JSON by default (a server's destination is a collector);
 * `LOG_FORMAT=text` switches to the terminal format. The level comes from
 * `LOG_LEVEL`, which the `wts-logger` factory reads.
 *
 * @param options The service's name in the log.
 */
export function appServerEntry(options: AppServerOptions) {
  const factory = createLoggerFactory({
    sinks: [
      consoleSink({ formatter: env('LOG_FORMAT') === 'text' ? textFormatter : jsonFormatter }),
    ],
  });

  // `renderToString`: full HTML, no stream. The data is resolved BEFORE the
  // render, and a stream would have nothing to reveal gradually. Streaming has
  // **not** been exercised on the adapter's pure-JS `AsyncLocalStorage`.
  const handler = createStartHandler(defaultRenderHandler);

  return createServerEntry({
    /**
     * Serves one request.
     *
     * @param incoming The incoming request.
     */
    async fetch(incoming: Request): Promise<Response> {
      const request = withForwardedProto(incoming);
      const url = new URL(request.url);
      const requestId = crypto.randomUUID();
      const log: Logger = factory
        .create(options.service)
        .with({ requestId, method: request.method, url: url.pathname });

      // On both, when the proxy scheme recreated the request: the scope may
      // have been opened with the original, and that is what `getRequest()`
      // returns.
      const http: ServerContext['http'] = {};
      const scope = { log, requestId, clientIp: clientIp(request), http };
      attachRequestScope(incoming, scope);
      if (request !== incoming) attachRequestScope(request, scope);

      const early = options.before?.({ request, url, log });
      if (early) {
        log.info('answered before routing', {
          status: early.status,
          location: early.headers.get('location') ?? undefined,
        });
        return early;
      }

      // Reaches the routes as `args.serverContext`, at the TOP of the loader
      // arguments — not inside `args.context`.
      const serverContext: ServerContext = { requestId, log, http };

      let response: Response;
      try {
        response = await handler(request, { context: serverContext } as never);
      } catch (error) {
        // Without this the failure would reach the runtime: a 500 with the
        // stack on stderr, outside the structured log and without `requestId`.
        log.error('render failed', { error });
        return new Response('Internal Server Error', { status: 500 });
      }

      const status = serverContext.http.status;
      if (status !== undefined && status !== response.status) {
        log.info('page served', { status });
        return new Response(response.body, { status, headers: response.headers });
      }

      log.info('page served', { status: response.status });
      return response;
    },
  });
}
