/**
 * The file sink, with size-based rotation and a flush on the shutdown signal.
 *
 * ## When it is NOT the answer
 *
 * Where a supervisor already routes and rotates the process's stdout, turning
 * this sink on creates **two owners for the same file** — the application
 * picking the path and rotating, and the infrastructure needing to know the
 * same path for the rotator, the container drain and the init script. There
 * the right thing is `consoleSink` and nothing else. This sink is for whoever
 * lacks that infrastructure.
 *
 * @packageDocumentation
 */
import { jsonFormatter } from '../format/json-formatter.js';
import type { LogEvent } from '../logger.js';
import { runtimeFs, runtimeSignals, type SignalPort } from '../runtime.js';
import type { FileHandlePort, FileSystemPort } from './fs-port.js';
import type { Formatter, Sink } from './sink.js';

/** The file sink's settings. */
export interface FileSinkOptions {
  /** The active file's path. Missing directories are created. */
  path: string;
  /**
   * The size from which the file rotates, in bytes.
   *
   * Default: 10 MiB — the same `size 10M` the most common rotation policies
   * use, so the two numbers do not have to be kept in two places. Zero turns
   * rotation off.
   */
  maxBytes?: number;
  /** How many rotated files to keep (`.1` … `.N`). Default: 5. */
  maxFiles?: number;
  /** How the line is rendered. Default: `jsonFormatter`. */
  formatter?: Formatter;
  /**
   * The file system.
   *
   * Default: the one installed by `configureRuntime({ fs })`. With neither
   * there is no way to write, and the sink refuses creation instead of failing
   * on the first line — a log sink that breaks on `emit` swaps the error being
   * recorded for a logging error.
   */
  fs?: FileSystemPort;
  /**
   * The shutdown signals.
   *
   * Default: the ones installed by `configureRuntime({ signals })`.
   */
  signals?: SignalPort;
  /**
   * Flush the queue on `SIGINT`/`SIGTERM`.
   *
   * Default: `true` when there is a `SignalPort`. Without it, what is queued
   * when the supervisor says stop is lost — and the last line before the stop
   * is usually the one that explains it. Only valid on a runtime whose signal
   * handler allows async I/O before the process exits; the port declares that,
   * by providing a `SignalPort` or not.
   */
  flushOnSignal?: boolean;
  /**
   * End the process after flushing, on the shutdown signal.
   *
   * Default: `true`, and the default matters. Installing a `SIGTERM` listener
   * **replaces the signal's default disposition**: the process no longer dies
   * on receiving it. Flushing without exiting would turn the supervisor's
   * `stop` into a hang until `SIGKILL` — which kills without flushing, undoing
   * exactly what this handler exists to guarantee.
   *
   * Turn it off only if the application installs its own shutdown handler; in
   * that case the application is the one that must exit.
   */
  exitOnSignal?: boolean;
  /**
   * What to do when a write fails.
   *
   * Default: one line on `console.error`. It does not rethrow: a throwing sink
   * swaps the error being recorded for a logging error.
   */
  onError?: (error: unknown) => void;
}

/** The signals on which the queue is flushed. */
const STOP_SIGNALS = ['SIGINT', 'SIGTERM'] as const;

/**
 * The directory containing the path.
 *
 * @param path The file's path.
 */
function parentDir(path: string): string | null {
  const cut = path.lastIndexOf('/');
  return cut <= 0 ? null : path.slice(0, cut);
}

/**
 * Joins the pieces into a single buffer.
 *
 * One write per batch, not one per line: under load the difference is one
 * system call versus hundreds.
 *
 * @param chunks The pieces.
 * @param total  The sum of their sizes.
 */
function concat(chunks: Uint8Array[], total: number): Uint8Array {
  if (chunks.length === 1) {
    return chunks[0] as Uint8Array;
  }
  const joined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    joined.set(chunk, offset);
    offset += chunk.length;
  }
  return joined;
}

/**
 * Resolves the file system, or explains what is missing.
 *
 * Failing here, not in `emit`, is deliberate: a sink that breaks while
 * recording a line swaps the error being logged for a logging error — the
 * worst possible moment to find out a port is missing.
 *
 * @param explicit What came in the sink's options, if anything.
 */
function resolveFs(explicit?: FileSystemPort): FileSystemPort {
  const fs = explicit ?? runtimeFs();
  if (fs === undefined) {
    throw new Error(
      'wts-logger: fileSink needs a FileSystemPort. Install it with ' +
        '`configureRuntime({ fs })` — usually in the runtime adapter — or pass ' +
        '`fileSink({ fs })`. In the browser, use consoleSink.',
    );
  }
  return fs;
}

/**
 * Writes the lines to a file, rotating by size.
 *
 * `emit` is synchronous and only queues; the write happens in a drain that
 * runs on the side. That keeps the disk out of the logging caller's path — and
 * that is why `flush()` exists, for whoever needs to know the line got there.
 *
 * @param options The sink's settings.
 */
export function fileSink(options: FileSinkOptions): Sink {
  const {
    path,
    maxBytes = 10 * 1024 * 1024,
    maxFiles = 5,
    formatter = jsonFormatter,
    onError = defaultOnError,
  } = options;

  const fs = resolveFs(options.fs);
  const signals = options.signals ?? runtimeSignals();
  const flushOnSignal = options.flushOnSignal ?? signals !== undefined;
  const exitOnSignal = options.exitOnSignal ?? true;

  const encoder = new TextEncoder();

  let queue: string[] = [];
  let draining: Promise<void> | null = null;
  let handle: FileHandlePort | null = null;
  let currentSize = 0;
  let closed = false;

  /** One console line when the disk refuses the write. */
  function defaultOnError(error: unknown): void {
    const reason = error instanceof Error ? error.message : String(error);
    console.error(`[wts-logger] fileSink(${path}): ${reason}`);
  }

  /** Opens the file, creating the directory and recovering the current size. */
  async function ensureOpen(): Promise<FileHandlePort> {
    if (handle !== null) {
      return handle;
    }
    const dir = parentDir(path);
    if (dir !== null) {
      await fs.makeDir(dir, { recursive: true });
    }
    // The size comes from disk, not from zero: restarting the process must not
    // let the file grow past the limit before the first rotation.
    currentSize = (await fs.exists(path)) ? await fs.size(path) : 0;
    handle = await fs.open(path, 'a');
    return handle;
  }

  /** Closes the current descriptor, if any. */
  async function closeHandle(): Promise<void> {
    if (handle === null) {
      return;
    }
    const open = handle;
    handle = null;
    await open.sync();
    await open.close();
  }

  /**
   * Shifts the files one position and restarts the active one.
   *
   * The descriptor is closed BEFORE the rename and reopened after. Renaming
   * with it open works on Linux — and that is exactly what makes the failure
   * invisible: the process keeps writing to the old inode and the active file
   * stays at zero bytes forever. It is the same trap that forces
   * `copytruncate` on external rotators.
   */
  async function rotate(): Promise<void> {
    await closeHandle();

    await fs.remove(`${path}.${maxFiles}`);
    for (let index = maxFiles - 1; index >= 1; index -= 1) {
      const from = `${path}.${index}`;
      if (await fs.exists(from)) {
        await fs.rename(from, `${path}.${index + 1}`);
      }
    }
    await fs.rename(path, `${path}.1`);

    currentSize = 0;
  }

  /**
   * Writes a batch, rotating when the next line would cross the limit.
   *
   * @param lines The already formatted lines.
   */
  async function writeBatch(lines: string[]): Promise<void> {
    // Open BEFORE deciding about rotation, not on demand at write time:
    // `ensureOpen` is what recovers the size the file already had on disk. With
    // the open deferred, the first batch after a restart decided with
    // `currentSize` at zero and let the file pass the limit without rotating —
    // once per restart, which is when nobody is looking.
    await ensureOpen();

    let pending: Uint8Array[] = [];
    let pendingSize = 0;

    async function flushPending(): Promise<void> {
      if (pending.length === 0) {
        return;
      }
      const open = await ensureOpen();
      await open.write(concat(pending, pendingSize));
      currentSize += pendingSize;
      pending = [];
      pendingSize = 0;
    }

    for (const line of lines) {
      const bytes = encoder.encode(`${line}\n`);
      const written = currentSize + pendingSize;

      // `written > 0` prevents the infinite loop when a single line is larger
      // than the limit: it is written to a freshly rotated file and overflows,
      // which beats rotating forever without ever writing it.
      if (maxBytes > 0 && written > 0 && written + bytes.length > maxBytes) {
        await flushPending();
        await rotate();
      }

      pending.push(bytes);
      pendingSize += bytes.length;
    }

    await flushPending();
  }

  /** Consumes the queue until it is empty. */
  async function drain(): Promise<void> {
    while (queue.length > 0) {
      const batch = queue;
      queue = [];
      try {
        await writeBatch(batch);
      } catch (error) {
        onError(error);
        // The descriptor may have become unusable; the next round reopens it.
        handle = null;
      }
    }
  }

  /** Makes sure a drain is running. */
  function schedule(): void {
    if (draining !== null) {
      return;
    }
    draining = drain().finally(() => {
      draining = null;
    });
  }

  async function flush(): Promise<void> {
    // Waits for the queue to empty AND the running drain to finish. One round
    // is not enough: a line emitted during the drain goes into a new queue.
    while (queue.length > 0 || draining !== null) {
      schedule();
      await draining;
    }
    if (handle !== null) {
      await handle.sync();
    }
  }

  async function close(): Promise<void> {
    if (closed) {
      return;
    }
    closed = true;
    removeSignalHandlers();
    await flush();
    await closeHandle();
  }

  /** The handler installed on the shutdown signals. */
  async function onStopSignal(): Promise<void> {
    try {
      await close();
    } catch (error) {
      onError(error);
    }
    if (exitOnSignal) {
      signals?.exit(0);
    }
  }

  /** Uninstalls the signal handlers, if installed. */
  function removeSignalHandlers(): void {
    if (!flushOnSignal || signals === undefined) {
      return;
    }
    for (const signal of STOP_SIGNALS) {
      signals.remove(signal, onStopSignal);
    }
  }

  if (flushOnSignal && signals !== undefined) {
    for (const signal of STOP_SIGNALS) {
      signals.add(signal, onStopSignal);
    }
  }

  return {
    emit(event: LogEvent): void {
      if (closed) {
        return;
      }
      queue.push(formatter(event));
      schedule();
    },
    flush,
    close,
  };
}
