import { describe, expect, it } from 'vitest';

import { jsonFormatter } from '../src/format/json-formatter.js';
import { textFormatter } from '../src/format/text-formatter.js';
import type { EmittedLevel, Fields, LogEvent } from '../src/logger.js';
import { safeStringify } from '../src/serialize.js';

/**
 * A complete log line.
 *
 * @param overrides What to override in the default.
 */
function event(overrides: Partial<LogEvent> = {}): LogEvent {
  return {
    timestamp: '2026-08-29T21:32:28.847Z',
    level: 'info',
    name: 'plan-list',
    message: 'plans loaded',
    fields: {},
    ...overrides,
  };
}

describe('safeStringify', () => {
  it('serializes an Error instead of reducing it to an empty object', () => {
    // `JSON.stringify(new Error('x'))` returns `{}` — measured, and it is what
    // the specification says. Without this handling, the log would lose
    // exactly the information someone went to read it for.
    expect(JSON.stringify(new Error('boom'))).toBe('{}');

    const output = JSON.parse(safeStringify({ error: new TypeError('boom') })) as {
      error: { name: string; message: string; stack?: string };
    };

    expect(output.error.name).toBe('TypeError');
    expect(output.error.message).toBe('boom');
    expect(output.error.stack).toContain('TypeError');
  });

  it('keeps the cause, where the original network error usually is', () => {
    const error = new Error('fetch failed', { cause: new Error('ECONNREFUSED') });

    const output = JSON.parse(safeStringify({ error })) as {
      error: { cause: { message: string } };
    };

    expect(output.error.cause.message).toBe('ECONNREFUSED');
  });

  it('marks circular references instead of throwing', () => {
    const circular: Record<string, unknown> = { name: 'root' };
    circular.self = circular;

    expect(safeStringify(circular)).toContain('[Circular]');
  });

  it('does not mistake the same object in sibling branches for circular', () => {
    const shared = { id: 7 };

    const output = safeStringify({ a: shared, b: shared });

    // A module-level `WeakSet` (instead of one per call) would flag the second.
    expect(output).toBe('{"a":{"id":7},"b":{"id":7}}');
  });

  it('does not throw on BigInt, which JSON.stringify refuses', () => {
    expect(() => JSON.stringify({ n: 1n })).toThrow();
    expect(safeStringify({ n: 42n })).toBe('{"n":"42n"}');
  });

  it('describes functions and symbols instead of dropping them', () => {
    const output = JSON.parse(
      safeStringify({ fn: function alpha() {}, s: Symbol('mark') }),
    ) as Record<string, string>;

    expect(output.fn).toBe('[Function: alpha]');
    expect(output.s).toBe('Symbol(mark)');
  });

  it('returns a diagnostic object when not even the fallback works', () => {
    const explosive = {
      get bomb() {
        throw new Error('hostile getter');
      },
    };

    const output = safeStringify(explosive);
    expect(output).toContain('__serializationError');
    expect(output).toContain('hostile getter');
  });
});

describe('jsonFormatter', () => {
  it('produces a single line, with the expected envelope', () => {
    const line = jsonFormatter(event({ fields: { total: 12 } }));

    expect(line).not.toContain('\n');
    expect(JSON.parse(line)).toEqual({
      ts: '2026-08-29T21:32:28.847Z',
      level: 'info',
      logger: 'plan-list',
      msg: 'plans loaded',
      fields: { total: 12 },
    });
  });

  it('omits fields when there are none', () => {
    expect(Object.keys(JSON.parse(jsonFormatter(event())) as object)).toEqual([
      'ts',
      'level',
      'logger',
      'msg',
    ]);
  });

  it('a field named level does not overwrite the envelope one', () => {
    // Nesting the fields exists for this: spreading them at the root would make
    // the collector misclassify the line, without anyone noticing.
    const output = JSON.parse(
      jsonFormatter(event({ level: 'error', fields: { level: 'trace', msg: 'other' } })),
    ) as { level: string; msg: string; fields: Fields };

    expect(output.level).toBe('error');
    expect(output.msg).toBe('plans loaded');
    expect(output.fields).toEqual({ level: 'trace', msg: 'other' });
  });

  it('serializes an Error inside the fields', () => {
    const output = JSON.parse(
      jsonFormatter(event({ fields: { cause: new Error('404') } })),
    ) as { fields: { cause: { message: string } } };

    expect(output.fields.cause.message).toBe('404');
  });
});

describe('textFormatter', () => {
  it('renders clock, abbreviation, name and message', () => {
    expect(textFormatter(event())).toBe('[21:32:28.847 INF] plan-list plans loaded');
  });

  it('appends the fields in braces', () => {
    expect(textFormatter(event({ fields: { total: 12, tenant: 'acme' } }))).toBe(
      '[21:32:28.847 INF] plan-list plans loaded {total=12, tenant=acme}',
    );
  });

  it('strings come out unquoted, to read better', () => {
    expect(textFormatter(event({ fields: { route: '/backoffice/plans' } }))).toContain(
      'route=/backoffice/plans',
    );
  });

  it('summarizes an Error as name and message', () => {
    expect(textFormatter(event({ fields: { error: new TypeError('boom') } }))).toContain(
      'error=TypeError: boom',
    );
  });

  it('abbreviates every level in three letters', () => {
    const levels: EmittedLevel[] = ['trace', 'debug', 'info', 'warn', 'error'];

    expect(levels.map((level) => textFormatter(event({ level })).slice(14, 17))).toEqual([
      'TRC',
      'DBG',
      'INF',
      'WRN',
      'ERR',
    ]);
  });

  it('an event is always ONE line, even with a multi-line error', () => {
    // `ofetch`'s message spans several lines. An event that splits breaks
    // `grep`, the collector that matches one line to one event, and the
    // container FIFO's atomicity.
    const error = new Error('[GET] "http://api:8080/v1/auth/me": 404\n<no response>\n');

    const line = textFormatter(
      event({ message: 'failed\nbadly', fields: { error, note: 'a\nb' } }),
    );

    expect(line).not.toContain('\n');
    expect(line).toContain('failed\\nbadly');
    expect(line).toContain('note=a\\nb');
  });

  it('does not depend on Intl, which is optional in WinterTC', () => {
    const original = Reflect.get(globalThis, 'Intl') as unknown;
    Reflect.deleteProperty(globalThis, 'Intl');

    try {
      expect(textFormatter(event())).toContain('21:32:28.847');
    } finally {
      Reflect.set(globalThis, 'Intl', original);
    }
  });
});
