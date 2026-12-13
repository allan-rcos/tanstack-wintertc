/**
 * How an `Error` crosses over to the browser.
 *
 * An error thrown during SSR is **dehydrated** with the rest of the router
 * state, so the browser's error screen hydrates the same thing. Seroval carries
 * the whole `Error` — the `stack` included, with the server's file paths, in a
 * `<script>` on the page, and the message, which in an unexpected failure may
 * quote SQL, an internal URL or someone else's data.
 *
 * This adapter carries only what the screen may see:
 *
 * - a `PageStatusError` goes down with status and reason, and is **rebuilt** on
 *   the other side — `instanceof` holds in the browser;
 * - any other error goes down without a message. The cause stays in the
 *   server's log line, tied by the `requestId`.
 *
 * The app's adapters are consulted BEFORE Start's plugins, so this one wins
 * over the native `Error` handling. Registration, in `pages/start.ts`:
 *
 * ```ts
 * export const startInstance = createStart(() => ({
 *   serializationAdapters: [errorAdapter],
 * }));
 * ```
 *
 * @packageDocumentation
 */
import { createSerializationAdapter } from '@tanstack/solid-router';

import { PageStatusError, fromServer } from './failure';

/**
 * What goes down to the browser from an `Error`.
 *
 * The reason travels as JSON in a field of its own: the shell does not know
 * what type the app puts in it, and seroval only accepts what it knows how to
 * serialize. This adapter is the only one writing and reading that field — no
 * outside text is ever interpreted.
 */
type SerializedError =
  { kind: 'page'; status: number; reason?: string } | { kind: 'other'; name: string };

/** The `Error` reduced to what the screen may see. */
export const errorAdapter = createSerializationAdapter({
  key: 'mvvm-error',
  test: (value: unknown): value is Error => value instanceof Error,
  toSerializable: (error: Error): SerializedError =>
    error instanceof PageStatusError
      ? {
          kind: 'page',
          status: error.status,
          ...(error.reason === undefined ? {} : { reason: JSON.stringify(error.reason) }),
        }
      : { kind: 'other', name: error.name },
  fromSerializable: (value: SerializedError): Error =>
    // Flagged: its log line was written on the server.
    fromServer(
      value.kind === 'page'
        ? new PageStatusError(
            value.status,
            value.reason === undefined ? undefined : (JSON.parse(value.reason) as unknown),
          )
        : Object.assign(new Error(), { name: value.name }),
    ),
});
