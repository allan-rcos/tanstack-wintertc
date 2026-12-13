/**
 * Wires the `fetch` handler to `tjs.serve`, and serves the build's static files.
 *
 * ## Besides serving, it NORMALIZES the Request
 *
 * Two things, both measured in the spike and both invisible under Bun — which
 * is exactly why the battery runs on both runtimes with the same bundle:
 *
 * 1. txiki's `request.signal` is not a complete `AbortSignal` (it lacks
 *    `throwIfAborted`), and `router-core` calls it.
 * 2. Recreating a `Request` with a streamed body requires `duplex: 'half'` —
 *    the Fetch spec asks for it, Bun lets it slide, and only txiki complains.
 *
 * Nothing here patches the runtime: it is standard API, on a new `Request`.
 *
 * ## What did NOT need a shim
 *
 * `Headers.getSetCookie`, which txiki 26.6.0 lacks. It was the hole that made
 * a sessionless login answer 500 on the Vike path, where the adapter plugged it
 * with a prototype patch. Start does not need it: `start-server-core`'s
 * `getSetCookieValues` checks `typeof … === 'function'` before calling and
 * falls back to `cookie-es`'s `splitSetCookieString`. One less guard to
 * maintain.
 *
 * @packageDocumentation
 */

declare const tjs: {
  env: Record<string, string | undefined>;
  readFile(path: string): Promise<Uint8Array>;
  serve(options: { port: number; fetch(request: Request): Response | Promise<Response> }): unknown;
};

/** Content type by extension. Anything not here goes down as octet-stream. */
const MIME: Readonly<Record<string, string>> = {
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ttf': 'font/ttf',
  '.map': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
};

export interface ServeOptions {
  /** The application's handler: `Request` in, `Response` out. */
  fetch: (request: Request) => Promise<Response>;
  /** Root of the client build's static files. */
  staticDir: URL;
  /** Listening port. */
  port: number;
}

/**
 * The file path of a `file://` URL, on any system.
 *
 * The raw `pathname` works on Linux and not on Windows, where it is `/C:/…` —
 * and `tjs.readFile` does not open it. txiki has no `node:url`, so the
 * conversion is this: drop the slash before the drive letter and undo `%20`.
 *
 * @param url The file's URL.
 */
function filePath(url: URL): string {
  return decodeURIComponent(url.pathname).replace(/^\/([A-Za-z]:)/, '$1');
}

/**
 * Starts the server.
 *
 * @param options Handler, static root and port.
 */
export function serve(options: ServeOptions): unknown {
  return tjs.serve({
    port: options.port,
    async fetch(incoming) {
      const { pathname } = new URL(incoming.url);

      if (pathname !== '/' && !pathname.endsWith('/') && !pathname.includes('..')) {
        try {
          const data = await tjs.readFile(filePath(new URL('.' + pathname, options.staticDir)));
          const extension = pathname.slice(pathname.lastIndexOf('.'));
          const headers: Record<string, string> = {
            'content-type': MIME[extension] ?? 'application/octet-stream',
          };
          // The names under `assets/` carry a content hash — immutable by
          // construction. The rest of the build does not, and a year of cache
          // on it would be a trap.
          if (pathname.startsWith('/assets/')) {
            headers['cache-control'] = 'public, max-age=31536000, immutable';
          }
          return new Response(data as unknown as BodyInit, { headers });
        } catch {
          // not a file: fall through to the application
        }
      }

      const request = new Request(incoming, {
        signal: new AbortController().signal,
        duplex: 'half',
      } as RequestInit);

      return options.fetch(request);
    },
  });
}

/** The process environment variables. */
export const env = (): Record<string, string | undefined> => tjs.env;
