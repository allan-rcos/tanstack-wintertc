/**
 * The destination contract — Serilog's `Sink`.
 *
 * Separating destination from formatting is what lets one change without
 * touching the other: the same `jsonFormatter` serves console and file, and the
 * same `fileSink` accepts any format.
 *
 * @packageDocumentation
 */
import type { LogEvent } from '../logger.js';

/** Turns a resolved line into the text that goes to the destination. */
export type Formatter = (event: LogEvent) => string;

/** A log destination. */
export interface Sink {
  /**
   * Receives one line.
   *
   * It is **synchronous on purpose**: whoever logs should not wait on disk. A
   * slow-writing sink queues here and drains elsewhere — see `fileSink`.
   *
   * A sink must not throw. The caller is often inside a `catch`, and an
   * exception from here would swap the real error for a logging error.
   *
   * @param event The line to write.
   */
  emit(event: LogEvent): void;

  /** Waits for what was already emitted to reach the destination. */
  flush?(): Promise<void>;

  /** Flushes and releases the destination. */
  close?(): Promise<void>;
}
