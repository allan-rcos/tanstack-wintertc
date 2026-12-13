/**
 * A pure-JS `AsyncLocalStorage` — what makes TanStack Start possible on txiki.
 *
 * ## Why PROVIDE it, rather than remove it
 *
 * Start imports `node:async_hooks` in two places
 * (`start-storage-context/src/async-local-storage.ts` and
 * `start-server-core/src/internal-request-response.ts`), and
 * `AsyncLocalStorage` is not an implementation detail there: the whole public
 * API depends on it — `getRequest()`, `getRequestHeader()`,
 * `setResponseHeader()` and `createServerFn` during SSR. Removing it would mean
 * rewriting that API, that is, a fork. Providing one costs eleven lines and
 * **zero** lines of diff in TanStack.
 *
 * Audited on the pinned versions (`@tanstack/solid-start` 1.169.7): both
 * stores use **only** `run()` and `getStore()`. Whoever bumps the versions
 * checks this again first — it is the fragile point of the workaround, and it
 * is written here because this is where the check matters.
 *
 * ## How the context survives
 *
 * One `Map` per context, swapped in on entry and restored on exit of every
 * callback the runtime schedules: `Promise.prototype.then`, `setTimeout`,
 * `setInterval` and `queueMicrotask`. `wrap` captures the context **at
 * scheduling time** and reinstalls it **at run time** — that pair is what the
 * native `AsyncLocalStorage` gets from V8's `async_hooks`.
 *
 * ## And that is why the bundle cannot have a native `await`
 *
 * A native `await` resumes the function **without going through an observable
 * `.then`**: the engine keeps the continuation internally, and the patch above
 * never sees it. The context is lost — and lost **silently**, serving one
 * request's session to another.
 *
 * Hence the lowering of `async`/`await` to generators across the whole bundle
 * (`build-start.ts`) and the AST gate that fails the build if any is left
 * (`check-await.ts`). The measurement's negative control — the same idea with
 * a global variable instead of the `Map` — swapped **245 of 600** contexts and
 * handed **200 to a `viewer` who should have received 403**. The gate is not
 * fussiness.
 *
 * ## What this ALS does NOT cover
 *
 * Callbacks scheduled through other paths: `addEventListener` on
 * `EventTarget`/`AbortSignal`, and `start`/`pull` of a `ReadableStream`.
 * Whoever calls `getRequest()` or `getRequestHeader()` from inside them gets
 * `undefined`. Start does not do this internally — server function streams are
 * built after the handler — but **app code must not**. It is a rule, and it
 * has a test.
 *
 * The `Promise.prototype.then` patch is global and applies to the whole
 * process. When QuickJS-ng implements TC39's `AsyncContext`, this file can be
 * replaced by it and the lowering stops being necessary.
 *
 * @packageDocumentation
 */

/** The current context: a `Map` from store (the ALS instance) to value. */
type Context = Map<unknown, unknown>;

let current: Context | undefined;

/**
 * Binds a callback to the context that held when it was scheduled.
 *
 * @param fn  The callback. Anything that is not a function comes back as is —
 *            `then(null, f)` is a legitimate call and must not become a function.
 * @param ctx The context captured at scheduling time.
 */
function wrap<F>(fn: F, ctx: Context | undefined): F {
  if (typeof fn !== 'function') return fn;

  return function (this: unknown, ...args: unknown[]): unknown {
    const previous = current;
    current = ctx;
    try {
      return (fn as (this: unknown, ...a: unknown[]) => unknown).apply(this, args);
    } finally {
      current = previous;
    }
  } as unknown as F;
}

const nativeThen = Promise.prototype.then;

Promise.prototype.then = function then(
  this: Promise<unknown>,
  onFulfilled?: ((value: unknown) => unknown) | null,
  onRejected?: ((reason: unknown) => unknown) | null,
): Promise<unknown> {
  return nativeThen.call(this, wrap(onFulfilled, current), wrap(onRejected, current));
} as typeof Promise.prototype.then;

type Scheduler = (callback: (...args: readonly unknown[]) => unknown, ...rest: readonly unknown[]) => unknown;

for (const name of ['setTimeout', 'setInterval', 'queueMicrotask'] as const) {
  const original = (globalThis as unknown as Record<string, Scheduler | undefined>)[name];
  if (typeof original !== 'function') continue;

  (globalThis as unknown as Record<string, Scheduler>)[name] = (callback, ...rest) =>
    original(wrap(callback, current), ...rest);
}

/**
 * The same shape as Node's `AsyncLocalStorage`, in what Start uses.
 *
 * `run` and `getStore` are the only two methods Start calls. `enterWith` is
 * here because it is trivial and its absence would be a silent difference if
 * some version starts using it; `exit`, `disable`, `snapshot` and `bind` are
 * deliberately missing — a `TypeError` on a missing method is easier to
 * diagnose than one that lies.
 */
export class AsyncLocalStorage<T> {
  /**
   * Runs `fn` with `store` visible to the whole async chain that leaves it.
   *
   * The context is a NEW `Map` on every `run`, copied from the outer one: two
   * nested `run`s do not step on each other, and a callback scheduled inside
   * the inner one keeps seeing the outer one after the inner one ends.
   *
   * @param store The value to keep.
   * @param fn    The function to run.
   * @param args  Arguments passed on to `fn`.
   */
  run<R, A extends readonly unknown[]>(store: T, fn: (...args: A) => R, ...args: A): R {
    const previous = current;
    current = new Map(previous);
    current.set(this, store);
    try {
      return fn(...args);
    } finally {
      current = previous;
    }
  }

  /** The value kept by the innermost `run` still wrapping this execution. */
  getStore(): T | undefined {
    return current?.get(this) as T | undefined;
  }

  /**
   * Installs `store` in the current context, without a function scope.
   *
   * @param store The value to keep.
   */
  enterWith(store: T): void {
    current = new Map(current);
    current.set(this, store);
  }
}
