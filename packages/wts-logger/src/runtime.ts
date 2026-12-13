/**
 * The runtime ports — what this package needs from the environment and does not
 * know how to get.
 *
 * A WinterTC logger cannot pick a favorite runtime. The environment, the file
 * system and the shutdown signals change from one to another, and none of them
 * is standardized: one runtime has `process.env`, another keeps the
 * environment in a global of its own; one has `node:fs`, another has an async
 * API all its own.
 *
 * So the package picks none. It declares **ports**, uses the portable standard
 * when there is one, and lets the composition root — typically the runtime's
 * adapter — fill in the rest via `configureRuntime`.
 *
 * A leak across this boundary is what kept FLOW's SSR without API credentials
 * until someone ran the real server: the code read `process.env` on a runtime
 * without `process`, and `tsc`, lint, tests and build all passed, because none
 * of them runs on the target runtime. The port does not prevent the mistake —
 * it moves it to a single place, where one line fixes it.
 *
 * @packageDocumentation
 */
import type { FileSystemPort } from './sink/fs-port.js';

/**
 * How the runtime announces the process is about to stop.
 *
 * It exists for `fileSink`, which must flush its queue before the process
 * dies — what is queued when the supervisor says stop is usually the very line
 * that explains the stop.
 */
export interface SignalPort {
  /**
   * Registers a handler for a shutdown signal.
   *
   * @param signal  The signal's name (`SIGINT`, `SIGTERM`).
   * @param handler What to do when it arrives.
   */
  add(signal: string, handler: () => void): void;
  /**
   * Removes a previously registered handler.
   *
   * @param signal  The signal's name.
   * @param handler The same handler passed to `add`.
   */
  remove(signal: string, handler: () => void): void;
  /**
   * Ends the process.
   *
   * @param code Exit code.
   */
  exit(code: number): void;
}

/** What the composition root may provide to the package. */
export interface RuntimePorts {
  /**
   * Where an environment variable comes from.
   *
   * Without it, `runtimeEnv` falls back to `globalThis.process.env` — the
   * carrier Node, Bun and Deno share. A runtime that keeps the environment
   * elsewhere fills this port.
   */
  env?: (name: string) => string | undefined;
  /** The file system `fileSink` uses. Without it, there is no file sink. */
  fs?: FileSystemPort;
  /** The shutdown signals. Without it, `fileSink` installs no handler. */
  signals?: SignalPort;
}

/** The ports installed so far. */
const ports: RuntimePorts = {};

/**
 * Installs (or replaces) the runtime ports.
 *
 * Call it before creating sinks and factories: `fileSink` resolves the file
 * system and the signals **at creation**, not on every line. The environment,
 * on the other hand, is read on every lookup, so an `env` port installed later
 * still applies to whoever asks next.
 *
 * Missing keys do not erase what was already installed — that is what lets the
 * adapter provide the file system in one call and the signals in another.
 *
 * @param next The ports to install.
 */
export function configureRuntime(next: RuntimePorts): void {
  if (next.env !== undefined) ports.env = next.env;
  if (next.fs !== undefined) ports.fs = next.fs;
  if (next.signals !== undefined) ports.signals = next.signals;
}

/**
 * Reads an environment variable.
 *
 * @param name The variable's name.
 */
export function runtimeEnv(name: string): string | undefined {
  if (ports.env !== undefined) {
    return ports.env(name);
  }
  const scope = globalThis as { process?: { env?: Record<string, string | undefined> } };
  return scope.process?.env?.[name];
}

/** The installed file system, if any. */
export function runtimeFs(): FileSystemPort | undefined {
  return ports.fs;
}

/** The installed shutdown signals, if any. */
export function runtimeSignals(): SignalPort | undefined {
  return ports.signals;
}

/**
 * Whether there is a DOM around.
 *
 * It is what decides the defaults of whoever writes for a pair of eyes rather
 * than a collector — not a question about which runtime is running.
 */
export function isBrowser(): boolean {
  return typeof document !== 'undefined';
}

/**
 * Whether this code is running outside a browser.
 *
 * Defined by the absence of a DOM, not by the presence of a specific runtime
 * global: that is what keeps the answer right when the server switches
 * runtimes.
 */
export function isServer(): boolean {
  return !isBrowser();
}
