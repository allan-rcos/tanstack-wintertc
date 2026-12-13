/**
 * The page failure: the one whose status is already decided, and all others.
 *
 * ## Two kinds, and only one is foreseen
 *
 * A `PageStatusError` is what [[toPageInput]] throws **after** the ViewModel
 * decided the outcome and the cause went to the log. Anything else reaching the
 * error screen — a component that blew up while rendering, the `import()` of a
 * chunk that failed, the app's own contract throwing — is an unexpected
 * failure: 500, and the error screen is what logs it.
 *
 * ## Why `instanceof` holds on both sides
 *
 * The `errorAdapter` rebuilds the `PageStatusError` in the browser, with status
 * and reason as fields. There is no text to interpret: a message that happens
 * to look like JSON (an API response body, for example) never becomes a status.
 *
 * ## One log line per failure
 *
 * Every failure that reaches the error screen is already in the log, or the
 * screen logs it. Already there: the `PageStatusError` (`toPageInput` logged it
 * before throwing) and the error the server dehydrated (the server's error
 * screen logged it, with the `requestId` the screen cites). The adapter flags
 * the latter when rebuilding it — hydration does not log it again in the
 * browser.
 *
 * @packageDocumentation
 */

/** The failure whose page status is already decided — and already logged. */
export class PageStatusError<Reason = unknown> extends Error {
  readonly status: number;
  readonly reason: Reason | undefined;

  /**
   * @param status The status the ViewModel decided.
   * @param reason The reason the screen explains.
   */
  constructor(status: number, reason?: Reason) {
    super(`page status ${status}`);
    this.name = 'PageStatusError';
    this.status = status;
    this.reason = reason;
  }
}

/** The errors that came dehydrated from the server — and were logged there. */
const loggedOnServer = new WeakSet<Error>();

/**
 * Flags an error rebuilt from the server's response.
 *
 * @param error The error the `errorAdapter` has just rebuilt.
 */
export function fromServer<E extends Error>(error: E): E {
  loggedOnServer.add(error);
  return error;
}

/** What the error screen knows about a failure. */
export interface PageFailure<Reason> {
  status: number;
  reason?: Reason;
  /** Whether the failure is already logged. When it is not, the error screen logs it. */
  logged: boolean;
}

/**
 * The status and reason of a page failure.
 *
 * @param error The error the router caught.
 */
export function failureOf<Reason = unknown>(error: unknown): PageFailure<Reason> {
  if (error instanceof PageStatusError)
    return { status: error.status, reason: error.reason as Reason | undefined, logged: true };
  return { status: 500, logged: error instanceof Error && loggedOnServer.has(error) };
}
