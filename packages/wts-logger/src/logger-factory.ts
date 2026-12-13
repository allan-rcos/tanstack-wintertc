/**
 * The logger factory, on top of `loglevel`.
 *
 * `loglevel` is used for what it actually delivers: a registry of named
 * loggers, per-logger levels, and the `methodFactory` hook, which is where the
 * output is diverted to the sinks. What it **no longer** delivers, and it is
 * honest to record: the `bind` trick that keeps the call's file and line in
 * devtools dies the moment the output starts being formatted and routed.
 *
 * @packageDocumentation
 */
import log from 'loglevel';

import type {
  EmittedLevel,
  Fields,
  LogEvent,
  LogLevel,
  Logger,
  LoggerFactory,
} from './logger.js';
import { runtimeEnv } from './runtime.js';
import { consoleSink } from './sink/console-sink.js';
import type { Sink } from './sink/sink.js';

/** Each level's numeric threshold, on `loglevel`'s scale. */
const THRESHOLD: Record<EmittedLevel, number> = {
  trace: 0,
  debug: 1,
  info: 2,
  warn: 3,
  error: 4,
};

/** The levels accepted in `LOG_LEVEL`. */
const LEVELS: readonly LogLevel[] = ['trace', 'debug', 'info', 'warn', 'error', 'silent'];

/**
 * Tells factories apart inside `loglevel`'s global registry.
 *
 * `loglevel` keeps loggers by name in a module map, so two factories that both
 * created `http` would share the same object — and the second would steal the
 * first one's output. Prefixing with the factory number isolates them. The
 * name that shows up on the line is still the one the caller asked for.
 */
let factoryCount = 0;

/** The factory's settings. */
export interface LoggerFactoryOptions {
  /** Initial level. Default: the one in `LOG_LEVEL`, or `info`. */
  level?: LogLevel;
  /** Where the lines go. Default: a `consoleSink`. */
  sinks?: Sink[];
  /**
   * Fields every line of every logger from this factory carries.
   *
   * It accepts a function, and that is what backs the ambient context: there
   * the context changes over the process's life, and an object fixed when the
   * factory was created would leave the existing loggers with the old value.
   * Resolved on every line, it is always correct.
   *
   * Only valid where there is **one context at a time** (see `ambient.ts`).
   * Under concurrent requests the fields come from the logger, via `with()`.
   */
  base?: Fields | (() => Fields);
}

/**
 * Reads `LOG_LEVEL` from the environment.
 *
 * An invalid value is not silently ignored: a mistyped `LOG_LEVEL=DEBUG` that
 * dropped the log to `info` without warning is the class of failure this
 * project hunts down.
 */
function levelFromEnv(): LogLevel {
  const raw = runtimeEnv('LOG_LEVEL');
  if (raw === undefined || raw === '') {
    return 'info';
  }

  const normalized = raw.trim().toLowerCase() as LogLevel;
  if (LEVELS.includes(normalized)) {
    return normalized;
  }


  console.warn(
    `[wts-logger] LOG_LEVEL="${raw}" is not a known level ` +
      `(${LEVELS.join(', ')}); using "info".`,
  );
  return 'info';
}

/**
 * Creates a logger factory.
 *
 * @param options Optional settings.
 */
export function createLoggerFactory(options: LoggerFactoryOptions = {}): LoggerFactory {
  const sinks = options.sinks ?? [consoleSink()];
  const base = options.base ?? {};

  /** The factory's fields, resolved at the moment of the line. */
  const resolveBase = (): Fields => (typeof base === 'function' ? base() : base);

  factoryCount += 1;
  const scope = `wts${factoryCount}`;

  let level: LogLevel = options.level ?? levelFromEnv();

  /** The `loglevel` loggers this factory already created, by name. */
  const backing = new Map<string, log.Logger>();

  /**
   * Hands the line to every sink.
   *
   * A throwing sink must not bring down whoever was logging — usually someone
   * inside a `catch`, whose real error would vanish in its place.
   *
   * @param event The line.
   */
  function dispatch(event: LogEvent): void {
    for (const sink of sinks) {
      try {
        sink.emit(event);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        console.error(`[wts-logger] a sink failed to emit: ${reason}`);
      }
    }
  }

  /**
   * The `loglevel` logger for a name, created the first time.
   *
   * @param name The component's name.
   */
  function backingFor(name: string): log.Logger {
    const existing = backing.get(name);
    if (existing !== undefined) {
      return existing;
    }

    const instance = log.getLogger(`${scope}:${name}`);
    instance.methodFactory = (methodName) => {
      const emitted = methodName as EmittedLevel;
      return (message: string, fields: Fields) => {
        dispatch({
          timestamp: new Date().toISOString(),
          level: emitted,
          name,
          message,
          fields,
        });
      };
    };
    applyLevel(instance, level);

    backing.set(name, instance);
    return instance;
  }

  /**
   * Sets a logger's level and rebuilds its methods.
   *
   * The `false` is mandatory and not a detail: some server runtimes have a real
   * `localStorage`, persisted on disk. Where it exists, `loglevel`'s default
   * persistence would make a level saved once survive the restart and override
   * `LOG_LEVEL` — with no warning, and with the operator looking at the right
   * environment variable.
   *
   * @param instance The `loglevel` logger.
   * @param next     The level to set.
   */
  function applyLevel(instance: log.Logger, next: LogLevel): void {
    instance.setLevel(next, false);
    instance.rebuild();
  }

  /**
   * Builds the public logger over a name and a set of fields.
   *
   * @param name   The component's name.
   * @param fields This logger's fixed fields.
   */
  function build(name: string, fields: Fields): Logger {
    const instance = backingFor(name);

    /**
     * Emits a line, if the level allows it.
     *
     * The level check comes before the merge, as in the back end
     * (`if tracing::enabled!(…)`): a disabled line does not even pay for
     * allocating the fields.
     */
    function emit(method: EmittedLevel, message: string, extra?: Fields): void {
      if (instance.getLevel() > THRESHOLD[method]) {
        return;
      }
      instance[method](message, { ...resolveBase(), ...fields, ...extra });
    }

    return {
      name,
      with: (more) => build(name, { ...fields, ...more }),
      child: (segment) => build(`${name}.${segment}`, fields),
      trace: (message, extra) => emit('trace', message, extra),
      debug: (message, extra) => emit('debug', message, extra),
      info: (message, extra) => emit('info', message, extra),
      warn: (message, extra) => emit('warn', message, extra),
      error: (message, extra) => emit('error', message, extra),
    };
  }

  return {
    create: (name, fields) => build(name, { ...fields }),

    setLevel(next) {
      level = next;
      for (const instance of backing.values()) {
        applyLevel(instance, next);
      }
    },

    getLevel: () => level,

    setLevelFor(name, next) {
      applyLevel(backingFor(name), next);
    },

    async flush() {
      await Promise.all(sinks.map((sink) => sink.flush?.()));
    },

    async close() {
      await Promise.all(sinks.map((sink) => sink.close?.()));
    },
  };
}
