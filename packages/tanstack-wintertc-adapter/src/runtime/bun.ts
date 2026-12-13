/**
 * Wires the same `fetch` handler to `Bun.serve`.
 *
 * Bun is the production target of new projects (it trades memory for
 * throughput) and here it is the **second** runtime of the test battery: the
 * bundle is the same one that runs on txiki, and running it on both is what
 * keeps a Bun leniency from passing as conformance. That is how
 * `duplex: 'half'` showed up.
 *
 * @packageDocumentation
 */

declare const Bun: {
  serve(options: { port: number; fetch(request: Request): Response | Promise<Response> }): unknown;
  file(path: string | URL): Blob & { exists(): Promise<boolean> };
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
 * Starts the server.
 *
 * @param options Handler, static root and port.
 */
export function serve(options: ServeOptions): unknown {
  return Bun.serve({
    port: options.port,
    async fetch(request) {
      const { pathname } = new URL(request.url);

      if (pathname !== '/' && !pathname.endsWith('/') && !pathname.includes('..')) {
        // The `file://` URL itself, not its `.pathname`: on Windows the
        // `pathname` is `/C:/…`, which `Bun.file` does not open — and every
        // build asset answered 404, with perfect SSR HTML on top.
        const file = Bun.file(new URL('.' + pathname, options.staticDir));
        if (await file.exists()) {
          return new Response(file, {
            headers: pathname.startsWith('/assets/')
              ? { 'cache-control': 'public, max-age=31536000, immutable' }
              : {},
          });
        }
      }

      return options.fetch(request);
    },
  });
}

/** The process environment variables. */
export const env = (): Record<string, string | undefined> =>
  (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
