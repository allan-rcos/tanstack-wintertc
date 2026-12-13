/**
 * The logger that does nothing — Serilog's `Logger.None`.
 *
 * It serves two concrete cases: a test that exercises instrumented code
 * without flooding the output, and a configuration that turns logging off
 * without making every caller check whether a logger exists. It is what avoids
 * a scattered `log?.info(...)`, which always ends up hiding a place the logger
 * should have reached and did not.
 *
 * @packageDocumentation
 */
import type { Logger } from './logger.js';

/** Nothing happens. */
function noop(): void {
  // Empty on purpose.
}

/**
 * A logger that discards everything.
 *
 * `with()` and `child()` return an equally silent logger, so swapping a real
 * logger for this one never changes the code path.
 *
 * @param name Name to report in `logger.name`. Default: `silent`.
 */
export function silentLogger(name = 'silent'): Logger {
  const instance: Logger = {
    name,
    with: () => instance,
    child: (segment) => silentLogger(`${name}.${segment}`),
    trace: noop,
    debug: noop,
    info: noop,
    warn: noop,
    error: noop,
  };
  return instance;
}
