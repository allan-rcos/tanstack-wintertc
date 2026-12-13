/**
 * The ambient-context logger — for where there is **one context at a time**.
 *
 * When the process serves one thing at a time (a page open in a browser, a
 * dedicated worker, a command-line script), the context can live in a module
 * variable: whoever logs needs to receive nothing, and whatever is installed
 * goes along with every line.
 *
 * **This is not a property of the runtime, it is a property of the workload.**
 * On a server handling concurrent requests the same shape reads wrong, and not
 * subtly: with two requests in flight, the second installs its context while
 * the first is at an `await`, and the first comes back reading the second's
 * context — one organization's log comes out with another's identifier.
 * Measured, on a runtime without task context (`AsyncLocalStorage` and the
 * like absent), where there is no way to fix it underneath.
 *
 * There the context travels **in the logger**, via `with()`, and the
 * composition root creates it — typically the adapter, which builds one logger
 * per request and hands it on. Both paths end in the same `Logger` type, and
 * whoever writes the line never knows which one served it.
 *
 * @packageDocumentation
 */
import { textFormatter } from './format/text-formatter.js';
import { createLoggerFactory, type LoggerFactoryOptions } from './logger-factory.js';
import type { Fields, Logger, LoggerFactory } from './logger.js';
import { consoleSink } from './sink/console-sink.js';

/** The ambient factory, built the first time someone asks for a logger. */
let factory: LoggerFactory | null = null;

/** The current context. */
let ambient: Fields = {};

/**
 * Builds (or rebuilds) the ambient factory.
 *
 * Calling it after loggers were already created is safe: the ambient fields
 * are read on every line, not at creation. Swapping the factory, however,
 * abandons the loggers already handed out — which is why the configuration
 * belongs to the composition root.
 *
 * @param options Settings; without them, `consoleSink` with the text format.
 */
export function configureAmbientLogging(options: LoggerFactoryOptions = {}): LoggerFactory {
  factory = createLoggerFactory({
    level: options.level ?? 'info',
    sinks: options.sinks ?? [consoleSink({ formatter: textFormatter })],
    // The ambient context goes in as a function, resolved at the moment of the line.
    base: options.base ?? (() => ambient),
  });
  return factory;
}

/** The ambient factory, created with the defaults if there is none yet. */
function ensureFactory(): LoggerFactory {
  factory ??= configureAmbientLogging();
  return factory;
}

/**
 * Adds fields to the ambient context.
 *
 * Nothing here clears itself, because the application is what knows when a
 * context ends.
 *
 * @param fields Fields to add.
 */
export function setAmbientContext(fields: Fields): void {
  ambient = { ...ambient, ...fields };
}

/** Empties the ambient context. */
export function clearAmbientContext(): void {
  ambient = {};
}

/**
 * A named logger over the ambient factory.
 *
 * @param name The component's name. Default: `app`.
 */
export function ambientLogger(name = 'app'): Logger {
  return ensureFactory().create(name);
}
