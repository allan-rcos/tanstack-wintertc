import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createLoggerFactory } from '../src/logger-factory.js';
import type { LogEvent } from '../src/logger.js';
import type { Sink } from '../src/sink/sink.js';

/** A sink that only keeps what it received. */
function recordingSink(): Sink & { events: LogEvent[] } {
  const events: LogEvent[] = [];
  return {
    events,
    emit(event) {
      events.push(event);
    },
  };
}

describe('createLoggerFactory', () => {
  it('the name is the logger property and goes on every line it writes', () => {
    const sink = recordingSink();
    const factory = createLoggerFactory({ level: 'trace', sinks: [sink] });

    factory.create('auth').info('signing in');
    factory.create('plan-list').info('loading');

    expect(sink.events.map((e) => e.name)).toEqual(['auth', 'plan-list']);
    expect(factory.create('auth').name).toBe('auth');
  });

  it('with() returns another logger and leaves the original untouched', () => {
    const sink = recordingSink();
    const factory = createLoggerFactory({ level: 'trace', sinks: [sink] });

    const root = factory.create('http');
    const withContext = root.with({ requestId: 'r-1' });

    root.info('no context');
    withContext.info('with context');

    expect(sink.events[0]?.fields).toEqual({});
    expect(sink.events[1]?.fields).toEqual({ requestId: 'r-1' });
  });

  it('with() accumulates, and the most recent field wins', () => {
    const sink = recordingSink();
    const factory = createLoggerFactory({ level: 'trace', sinks: [sink] });

    factory
      .create('http')
      .with({ tenant: 'acme', requestId: 'r-1' })
      .with({ tenant: 'globex' })
      .info('line');

    expect(sink.events[0]?.fields).toEqual({ tenant: 'globex', requestId: 'r-1' });
  });

  it('child() derives the name and inherits the fields', () => {
    const sink = recordingSink();
    const factory = createLoggerFactory({ level: 'trace', sinks: [sink] });

    factory.create('http').with({ requestId: 'r-1' }).child('render').info('rendering');

    expect(sink.events[0]?.name).toBe('http.render');
    expect(sink.events[0]?.fields).toEqual({ requestId: 'r-1' });
  });

  it('the call-site field wins over the logger one', () => {
    const sink = recordingSink();
    const factory = createLoggerFactory({ level: 'trace', sinks: [sink] });

    factory.create('http').with({ stage: 'start' }).info('line', { stage: 'end' });

    expect(sink.events[0]?.fields).toEqual({ stage: 'end' });
  });

  it('the factory fields go along with every logger', () => {
    const sink = recordingSink();
    const factory = createLoggerFactory({
      level: 'trace',
      sinks: [sink],
      base: { service: 'ssr' },
    });

    factory.create('http').info('one');
    factory.create('plan-list').info('another');

    expect(sink.events[0]?.fields).toEqual({ service: 'ssr' });
    expect(sink.events[1]?.fields).toEqual({ service: 'ssr' });
  });

  it('the base may be a function, resolved on every line', () => {
    const sink = recordingSink();
    let route = '/sign-in';
    const factory = createLoggerFactory({
      level: 'trace',
      sinks: [sink],
      base: () => ({ route }),
    });

    const log = factory.create('app');
    log.info('first');
    route = '/backoffice/plans';
    log.info('second');

    // This is what backs the browser's ambient context: a logger created before
    // the navigation stays correct after it.
    expect(sink.events[0]?.fields).toEqual({ route: '/sign-in' });
    expect(sink.events[1]?.fields).toEqual({ route: '/backoffice/plans' });
  });

  it('respects the level and emits nothing below it', () => {
    const sink = recordingSink();
    const factory = createLoggerFactory({ level: 'warn', sinks: [sink] });
    const log = factory.create('http');

    log.trace('t');
    log.debug('d');
    log.info('i');
    log.warn('w');
    log.error('e');

    expect(sink.events.map((e) => e.level)).toEqual(['warn', 'error']);
  });

  it('changing the level applies to loggers already created', () => {
    const sink = recordingSink();
    const factory = createLoggerFactory({ level: 'error', sinks: [sink] });
    const log = factory.create('http');

    log.info('not emitted');
    factory.setLevel('debug');
    log.info('emitted');

    expect(sink.events.map((e) => e.message)).toEqual(['emitted']);
    expect(factory.getLevel()).toBe('debug');
  });

  it('setLevelFor isolates one component without touching the others', () => {
    const sink = recordingSink();
    const factory = createLoggerFactory({ level: 'warn', sinks: [sink] });
    const noisy = factory.create('plan-list');
    const quiet = factory.create('http');

    factory.setLevelFor('plan-list', 'debug');
    noisy.debug('investigating');
    quiet.debug('not emitted');

    expect(sink.events.map((e) => e.name)).toEqual(['plan-list']);
  });

  it('two factories do not steal each other output', () => {
    // `loglevel` keeps loggers by name in a module map; without isolation, the
    // second factory would hijack the first one's `http` logger.
    const first = recordingSink();
    const second = recordingSink();

    const a = createLoggerFactory({ level: 'trace', sinks: [first] });
    const b = createLoggerFactory({ level: 'trace', sinks: [second] });

    a.create('http').info('from the first');
    b.create('http').info('from the second');

    expect(first.events.map((e) => e.message)).toEqual(['from the first']);
    expect(second.events.map((e) => e.message)).toEqual(['from the second']);
  });

  it('writes to every registered sink', () => {
    const one = recordingSink();
    const two = recordingSink();
    const factory = createLoggerFactory({ level: 'trace', sinks: [one, two] });

    factory.create('http').info('line');

    expect(one.events).toHaveLength(1);
    expect(two.events).toHaveLength(1);
  });

  it('a throwing sink does not bring down whoever was logging', () => {
    const good = recordingSink();
    const bad: Sink = {
      emit() {
        throw new Error('destination down');
      },
    };
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    try {
      const factory = createLoggerFactory({ level: 'trace', sinks: [bad, good] });
      // Whoever calls this is usually inside a `catch`; an exception from here
      // would swap the real error for a logging error.
      expect(() => factory.create('http').error('the real failure')).not.toThrow();
      expect(good.events).toHaveLength(1);
      expect(errors).toHaveBeenCalledOnce();
    } finally {
      errors.mockRestore();
    }
  });

  it('stamps the instant in ISO-8601 with milliseconds', () => {
    const sink = recordingSink();
    const factory = createLoggerFactory({ level: 'trace', sinks: [sink] });

    factory.create('http').info('line');

    expect(sink.events[0]?.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  });

  it('flush and close reach the sinks that implement them', async () => {
    const flush = vi.fn(async () => undefined);
    const close = vi.fn(async () => undefined);
    const factory = createLoggerFactory({
      level: 'trace',
      sinks: [{ emit: () => undefined, flush, close }, recordingSink()],
    });

    await factory.flush();
    await factory.close();

    expect(flush).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  });
});

describe('level from the environment', () => {
  beforeEach(() => {
    delete process.env.LOG_LEVEL;
  });

  it('reads LOG_LEVEL', () => {
    process.env.LOG_LEVEL = 'error';
    const sink = recordingSink();
    const factory = createLoggerFactory({ sinks: [sink] });

    factory.create('http').warn('not emitted');
    expect(factory.getLevel()).toBe('error');
    expect(sink.events).toHaveLength(0);
  });

  it('accepts upper case and spaces', () => {
    process.env.LOG_LEVEL = '  DEBUG ';
    expect(createLoggerFactory({ sinks: [recordingSink()] }).getLevel()).toBe('debug');
  });

  it('without LOG_LEVEL, the default is info', () => {
    expect(createLoggerFactory({ sinks: [recordingSink()] }).getLevel()).toBe('info');
  });

  it('an invalid LOG_LEVEL warns instead of silently downgrading', () => {
    process.env.LOG_LEVEL = 'verbose';
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    try {
      const factory = createLoggerFactory({ sinks: [recordingSink()] });
      expect(factory.getLevel()).toBe('info');
      expect(warnings).toHaveBeenCalledOnce();
      expect(String(warnings.mock.calls[0]?.[0])).toContain('verbose');
    } finally {
      warnings.mockRestore();
    }
  });

  it('the explicit level wins over the environment', () => {
    process.env.LOG_LEVEL = 'error';
    expect(createLoggerFactory({ level: 'trace', sinks: [recordingSink()] }).getLevel()).toBe(
      'trace',
    );
  });
});
