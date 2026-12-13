/**
 * The logger contract, and the types that cross the boundary to the sinks.
 *
 * An operation's context lives in the **child logger**, not in a task-local:
 * `with()` returns another logger with the accumulated fields, and whoever
 * receives it carries the context along. It is Serilog's `ForContext`.
 *
 * The choice is not stylistic. Not every WinterTC runtime has task context
 * (`AsyncLocalStorage` and the like), and where it is missing a module
 * variable is read by the wrong request as soon as two arrive together. A
 * contract that depended on the task-local would work on some runtimes and lie
 * on the others — silently, the worst way to lie. Passing the logger along
 * works on all of them. For the workload that really has one context at a
 * time, `ambient.ts` offers the shortcut.
 *
 * @packageDocumentation
 */

/** The levels, from noisiest to most severe. `silent` turns everything off. */
export type LogLevel = 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'silent';

/** A level that produces a line — `silent` is not one of them. */
export type EmittedLevel = Exclude<LogLevel, 'silent'>;

/**
 * A line's structured fields.
 *
 * `unknown`, not `string`: whoever logs should not format the number before
 * handing it over, and the serializer knows how to handle the rest (including
 * `Error`, which `JSON.stringify` alone reduces to `{}`).
 */
export type Fields = Record<string, unknown>;

/** A line already resolved, ready for a sink to write. */
export interface LogEvent {
  /** Instant in ISO-8601 with milliseconds. */
  readonly timestamp: string;
  /** The line's severity. */
  readonly level: EmittedLevel;
  /** The name of the logger that emitted it. */
  readonly name: string;
  /** The free text. */
  readonly message: string;
  /** The logger's and the moment's fields, already merged. */
  readonly fields: Fields;
}

/**
 * A named logger, with accumulated fields.
 *
 * The name is **the logger's property**, not an argument of each call, for the
 * same reason as in the back end: whoever creates it already knows who it is,
 * and whoever writes the line should not have to repeat it.
 */
export interface Logger {
  /** The component this logger identifies. */
  readonly name: string;

  /**
   * A logger like this one, with more fields.
   *
   * It does not change this logger — it is Serilog's `ForContext`. This is how
   * a request's context propagates, since there is no task-local to carry it
   * underneath.
   *
   * @param fields Fields every line of the returned logger will carry.
   */
  with(fields: Fields): Logger;

  /**
   * A logger with a derived name, inheriting this one's fields.
   *
   * `create('http').child('render')` produces the name `http.render`. It lets
   * a part of the component identify itself without losing its caller's
   * context.
   *
   * @param name Segment to append to the name.
   */
  child(name: string): Logger;

  /**
   * Detail that only matters to whoever is following the flow step by step.
   *
   * @param message Free text.
   * @param fields  Fields for this line only.
   */
  trace(message: string, fields?: Fields): void;

  /**
   * Detail that only matters while investigating.
   *
   * @param message Free text.
   * @param fields  Fields for this line only.
   */
  debug(message: string, fields?: Fields): void;

  /**
   * A routine event.
   *
   * @param message Free text.
   * @param fields  Fields for this line only.
   */
  info(message: string, fields?: Fields): void;

  /**
   * Something suspicious that did not stop the operation.
   *
   * @param message Free text.
   * @param fields  Fields for this line only.
   */
  warn(message: string, fields?: Fields): void;

  /**
   * A failure.
   *
   * @param message Free text.
   * @param fields  Fields for this line only.
   */
  error(message: string, fields?: Fields): void;
}

/**
 * Creates named loggers and owns the sinks.
 *
 * Mirrors the back end's `LoggerFactory`. The level is the factory's because it
 * belongs to the process; the fields are the logger's because they belong to
 * the component.
 */
export interface LoggerFactory {
  /**
   * A logger for the given component.
   *
   * @param name   Identifies the source — `http`, `plan-list`, `api-client`.
   * @param fields That logger's fixed fields.
   */
  create(name: string, fields?: Fields): Logger;

  /**
   * Changes the level of every logger from this factory.
   *
   * @param level New level.
   */
  setLevel(level: LogLevel): void;

  /** The current level. */
  getLevel(): LogLevel;

  /**
   * Changes the level of one logger, without touching the others.
   *
   * @param name  The logger's name.
   * @param level New level.
   */
  setLevelFor(name: string, level: LogLevel): void;

  /** Waits for every sink to finish writing what was already emitted. */
  flush(): Promise<void>;

  /** Flushes and closes every sink. */
  close(): Promise<void>;
}
