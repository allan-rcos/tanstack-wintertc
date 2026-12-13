/**
 * The console sink — the default, and almost always the right one.
 *
 * Where there is a supervisor, the application writes to the process's stdout
 * and nothing else: routing and rotation belong to the infrastructure, the
 * path's only owner. This is the sink that honors that rule.
 *
 * @packageDocumentation
 */
import { textFormatter } from '../format/text-formatter.js';
import type { EmittedLevel, LogEvent } from '../logger.js';
import type { Formatter, Sink } from './sink.js';

/**
 * Which console method receives each level.
 *
 * `trace` goes to `console.debug`, not `console.trace`: the console's `trace`
 * prints the whole stack along, which in an already structured log is noise
 * that pushes the useful line off the screen.
 */
const METHOD: Record<EmittedLevel, 'debug' | 'info' | 'warn' | 'error'> = {
  trace: 'debug',
  debug: 'debug',
  info: 'info',
  warn: 'warn',
  error: 'error',
};

/** The console sink's settings. */
export interface ConsoleSinkOptions {
  /** How the line is rendered. Default: `textFormatter`. */
  formatter?: Formatter;
}

/**
 * Writes to the runtime's console.
 *
 * @param options Optional settings.
 */
export function consoleSink(options: ConsoleSinkOptions = {}): Sink {
  const formatter = options.formatter ?? textFormatter;

  return {
    emit(event: LogEvent): void {
      // This is the only point in the system that talks to the `console` — it
      // is what the `no-console` rule protects, and exactly where it pushes
      // everyone to.
      console[METHOD[event.level]](formatter(event));
    },
  };
}
