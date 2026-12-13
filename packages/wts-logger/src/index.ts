/**
 * `wts-logger` — structured logging for WinterTC runtimes.
 *
 * A named logger, created by a factory, with structured fields per line and
 * Serilog-style pluggable sinks (`Sink` + `Formatter`).
 *
 * It **knows no runtime**: what it needs from the environment (variables, file
 * system, shutdown signals) comes in through ports, filled by the composition
 * root via `configureRuntime`. That is what lets the same logger serve the
 * browser, Node/Bun and an embedded runtime without the application asking
 * where it is running.
 *
 * @packageDocumentation
 */
export type {
  EmittedLevel,
  Fields,
  LogEvent,
  LogLevel,
  Logger,
  LoggerFactory,
} from './logger.js';

export { createLoggerFactory, type LoggerFactoryOptions } from './logger-factory.js';
export { silentLogger } from './silent-logger.js';

export type { Formatter, Sink } from './sink/sink.js';
export { consoleSink, type ConsoleSinkOptions } from './sink/console-sink.js';
export { fileSink, type FileSinkOptions } from './sink/file-sink.js';
export type { FileHandlePort, FileSystemPort } from './sink/fs-port.js';

export { jsonFormatter } from './format/json-formatter.js';
export { textFormatter } from './format/text-formatter.js';

export { safeStringify } from './serialize.js';
export {
  configureRuntime,
  isBrowser,
  isServer,
  runtimeEnv,
  runtimeFs,
  runtimeSignals,
  type RuntimePorts,
  type SignalPort,
} from './runtime.js';

export {
  ambientLogger,
  clearAmbientContext,
  configureAmbientLogging,
  setAmbientContext,
} from './ambient.js';
