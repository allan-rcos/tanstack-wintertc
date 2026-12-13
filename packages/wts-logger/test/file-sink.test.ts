import { describe, expect, it } from 'vitest';

import { memoryFs } from './memory-fs.js';
import type { LogEvent } from '../src/logger.js';
import { fileSink } from '../src/sink/file-sink.js';


/**
 * A log line with the minimum filled in.
 *
 * @param message The message.
 * @param fields  Optional fields.
 */
function event(message: string, fields: Record<string, unknown> = {}): LogEvent {
  return {
    timestamp: '2026-08-29T21:32:28.847Z',
    level: 'info',
    name: 'test',
    message,
    fields,
  };
}

/** A line whose serialized size is predictable, for the rotation tests. */
function padded(index: number): LogEvent {
  return event(`line-${String(index).padStart(3, '0')}`);
}

/** The serialized size of one `padded` line, newline included. */
const ONE_LINE = `${JSON.stringify({
  ts: '2026-08-29T21:32:28.847Z',
  level: 'info',
  logger: 'test',
  msg: 'line-000',
})}\n`.length;

describe('fileSink', () => {
  it('creates the file directory before writing', async () => {
    const fs = memoryFs();
    const sink = fileSink({ path: '/var/log/flow/app.log', fs, flushOnSignal: false });

    sink.emit(event('first'));
    await sink.flush?.();

    expect(fs.dirs.has('/var/log/flow')).toBe(true);
    expect(fs.text('/var/log/flow/app.log')).toContain('first');
  });

  it('writes one line per event, ending in a newline', async () => {
    const fs = memoryFs();
    const sink = fileSink({ path: '/log/app.log', fs, flushOnSignal: false });

    sink.emit(event('one'));
    sink.emit(event('two'));
    await sink.flush?.();

    const lines = fs.text('/log/app.log').split('\n').filter(Boolean);
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0] as string)).toMatchObject({ msg: 'one', level: 'info' });
    expect(JSON.parse(lines[1] as string)).toMatchObject({ msg: 'two' });
  });

  it('keeps the emission order even with concurrent writes', async () => {
    const fs = memoryFs();
    const sink = fileSink({ path: '/log/app.log', fs, flushOnSignal: false });

    // Emitting without waiting is the normal use: `emit` is synchronous on
    // purpose, and the drain runs on the side. If it shuffled, the log would
    // be unreadable.
    for (let index = 0; index < 50; index += 1) {
      sink.emit(padded(index));
    }
    await sink.flush?.();

    const messages = fs
      .text('/log/app.log')
      .split('\n')
      .filter(Boolean)
      .map((line) => (JSON.parse(line) as { msg: string }).msg);

    expect(messages).toHaveLength(50);
    expect(messages[0]).toBe('line-000');
    expect(messages[49]).toBe('line-049');
  });

  it('rotates on crossing maxBytes and restarts the active file', async () => {
    const fs = memoryFs();

    // Two lines fit; the third forces the rotation.
    const sink = fileSink({
      path: '/log/app.log',
      fs,
      maxBytes: ONE_LINE * 2,
      flushOnSignal: false,
    });

    sink.emit(padded(0));
    sink.emit(padded(1));
    await sink.flush?.();
    expect(await fs.exists('/log/app.log.1')).toBe(false);

    sink.emit(padded(2));
    await sink.flush?.();

    expect(await fs.exists('/log/app.log.1')).toBe(true);
    expect(fs.text('/log/app.log.1')).toContain('line-000');
    expect(fs.text('/log/app.log.1')).toContain('line-001');
    expect(fs.text('/log/app.log')).toContain('line-002');
    expect(fs.text('/log/app.log')).not.toContain('line-000');
  });

  it('shifts the files and discards beyond maxFiles', async () => {
    const fs = memoryFs();

    const sink = fileSink({
      path: '/log/app.log',
      fs,
      maxBytes: ONE_LINE,
      maxFiles: 2,
      flushOnSignal: false,
    });

    // Every emission rotates, because one line already fills the file.
    for (let index = 0; index < 5; index += 1) {
      sink.emit(padded(index));
      await sink.flush?.();
    }

    expect(fs.text('/log/app.log')).toContain('line-004');
    expect(fs.text('/log/app.log.1')).toContain('line-003');
    expect(fs.text('/log/app.log.2')).toContain('line-002');
    // The third file never exists: `maxFiles: 2` keeps `.1` and `.2`.
    expect(await fs.exists('/log/app.log.3')).toBe(false);
  });

  it('writes a line larger than maxBytes instead of rotating forever', async () => {
    const fs = memoryFs();
    const sink = fileSink({ path: '/log/app.log', fs, maxBytes: 10, flushOnSignal: false });

    sink.emit(event('a message much longer than the file limit'));
    await sink.flush?.();

    // Overflowing is the lesser evil: rotating without ever writing would be an
    // infinite loop that eats disk and produces no log.
    expect(fs.text('/log/app.log')).toContain('much longer');
  });

  it('maxBytes zero turns rotation off', async () => {
    const fs = memoryFs();
    const sink = fileSink({ path: '/log/app.log', fs, maxBytes: 0, flushOnSignal: false });

    for (let index = 0; index < 20; index += 1) {
      sink.emit(padded(index));
    }
    await sink.flush?.();

    expect(await fs.exists('/log/app.log.1')).toBe(false);
    expect(fs.text('/log/app.log').split('\n').filter(Boolean)).toHaveLength(20);
  });

  it('continues from the size the file already had on disk', async () => {
    const fs = memoryFs();
    // Simulates a previous process that left the file almost full.
    fs.files.set('/log/app.log', new TextEncoder().encode('x'.repeat(90)));

    const sink = fileSink({ path: '/log/app.log', fs, maxBytes: 100, flushOnSignal: false });
    sink.emit(event('after the restart'));
    await sink.flush?.();

    // Without reading the size from disk, the sink would think it was at zero
    // and only rotate 100 bytes AFTER what was already there.
    expect(await fs.exists('/log/app.log.1')).toBe(true);
    expect(fs.text('/log/app.log.1')).toHaveLength(90);
  });

  it('does not lose the following lines when a write fails', async () => {
    const captured: unknown[] = [];
    const fs = memoryFs();
    const sink = fileSink({
      path: '/log/app.log',
      fs,
      flushOnSignal: false,
      onError: (error) => captured.push(error),
    });

    fs.failNextWrite('disk full');
    sink.emit(event('lost'));
    await sink.flush?.();

    sink.emit(event('next'));
    await sink.flush?.();

    expect(captured).toHaveLength(1);
    expect((captured[0] as Error).message).toBe('disk full');
    expect(fs.text('/log/app.log')).toContain('next');
  });

  it('flush is idempotent and safe with an empty queue', async () => {
    const fs = memoryFs();
    const sink = fileSink({ path: '/log/app.log', fs, flushOnSignal: false });

    await sink.flush?.();
    await sink.flush?.();

    sink.emit(event('only'));
    await sink.flush?.();
    await sink.flush?.();

    expect(fs.text('/log/app.log').split('\n').filter(Boolean)).toHaveLength(1);
  });

  it('close flushes what was queued and closes the descriptor', async () => {
    const fs = memoryFs();
    const sink = fileSink({ path: '/log/app.log', fs, flushOnSignal: false });

    sink.emit(event('before closing'));
    await sink.close?.();

    expect(fs.text('/log/app.log')).toContain('before closing');
    expect(fs.openHandles()).toBe(0);
  });

  it('after close, emitting neither writes nor throws', async () => {
    const fs = memoryFs();
    const sink = fileSink({ path: '/log/app.log', fs, flushOnSignal: false });

    await sink.close?.();
    expect(() => sink.emit(event('too late'))).not.toThrow();
    await sink.flush?.();

    expect(fs.text('/log/app.log')).not.toContain('too late');
  });

  it('closing twice neither reopens nor fails', async () => {
    const fs = memoryFs();
    const sink = fileSink({ path: '/log/app.log', fs, flushOnSignal: false });

    sink.emit(event('line'));
    await sink.close?.();
    await sink.close?.();

    expect(fs.openHandles()).toBe(0);
  });

  it('installs the shutdown handlers when there is a SignalPort', async () => {
    const installed: string[] = [];
    const removed: string[] = [];
    const signals = {
      add: (signal: string) => void installed.push(signal),
      remove: (signal: string) => void removed.push(signal),
      exit: () => undefined,
    };

    const fs = memoryFs();
    const sink = fileSink({ path: '/log/app.log', fs, signals });

    expect(installed).toEqual(['SIGINT', 'SIGTERM']);

    await sink.close?.();
    expect(removed).toEqual(['SIGINT', 'SIGTERM']);
  });

  it('exits the process after flushing, so SIGTERM is not swallowed', async () => {
    const exits: number[] = [];
    let handler: (() => void) | undefined;
    const signals = {
      add: (signal: string, fn: () => void) => {
        if (signal === 'SIGTERM') handler = fn;
      },
      remove: () => undefined,
      exit: (code: number) => void exits.push(code),
    };

    const fs = memoryFs();
    const sink = fileSink({ path: '/log/app.log', fs, signals });
    sink.emit(event('last line'));

    // Installing a listener replaces the signal's default disposition: without
    // exiting here, the supervisor's `stop` would hang until SIGKILL — which
    // kills without flushing, undoing the reason the handler exists.
    handler?.();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(fs.text('/log/app.log')).toContain('last line');
    expect(exits).toEqual([0]);
  });

  it('exitOnSignal false flushes and leaves exiting to the application', async () => {
    const exits: number[] = [];
    let handler: (() => void) | undefined;
    const signals = {
      add: (signal: string, fn: () => void) => {
        if (signal === 'SIGTERM') handler = fn;
      },
      remove: () => undefined,
      exit: (code: number) => void exits.push(code),
    };

    const fs = memoryFs();
    const sink = fileSink({ path: '/log/app.log', fs, signals, exitOnSignal: false });
    sink.emit(event('line'));

    handler?.();
    await new Promise((resolve) => setTimeout(resolve, 10));

    expect(fs.text('/log/app.log')).toContain('line');
    expect(exits).toEqual([]);
  });

  it('without a SignalPort, tries to install no handler', () => {
    const fs = memoryFs();
    expect(() => fileSink({ path: '/log/app.log', fs })).not.toThrow();
  });

  // The sink refuses creation instead of failing on `emit`: a sink that breaks
  // while recording swaps the error being logged for a logging error.
  it('without any FileSystemPort, refuses creation saying what is missing', () => {
    expect(() => fileSink({ path: '/log/app.log' })).toThrow(/FileSystemPort/);
  });
});
