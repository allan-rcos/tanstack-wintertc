/**
 * The human-readable format, Serilog style.
 *
 *     [21:32:28.847 INF] plan-list plans loaded {total=12, tenant=acme}
 *
 * @packageDocumentation
 */
import type { EmittedLevel, LogEvent } from '../logger.js';
import { stringifyValue } from '../serialize.js';

/** The three-letter abbreviations, as in Serilog. */
const ABBREV: Record<EmittedLevel, string> = {
  trace: 'TRC',
  debug: 'DBG',
  info: 'INF',
  warn: 'WRN',
  error: 'ERR',
};

/**
 * Extracts `HH:mm:ss.SSS` from an ISO-8601 string.
 *
 * By slicing, not by formatter: `Intl` is optional in WinterTC and missing on
 * real embedded runtimes — measured. Any `toLocaleTimeString` here would bring
 * the process down on the first log line.
 *
 * @param timestamp Instant in ISO-8601.
 */
function clock(timestamp: string): string {
  return timestamp.slice(11, 23);
}

/**
 * Escapes line breaks so an event is always ONE line.
 *
 * Not cosmetic. `ofetch`'s error message spans several lines, and an event
 * split in four breaks everything line-oriented: the operator's `grep`, the
 * collector that matches one line to one event, and the container FIFO's
 * atomicity guarantee — writes up to 4096 bytes on a pipe are atomic, but what
 * interleaves is the number of lines, not of events.
 *
 * @param text The text to normalize.
 */
function oneLine(text: string): string {
  return text.replace(/\r?\n/g, '\\n');
}

/**
 * Formats the line for human reading.
 *
 * @param event The line to format.
 */
export function textFormatter(event: LogEvent): string {
  const head = `[${clock(event.timestamp)} ${ABBREV[event.level]}] ${event.name} ${oneLine(event.message)}`;

  const entries = Object.entries(event.fields);
  if (entries.length === 0) {
    return head;
  }

  const rendered = entries
    .map(([key, value]) => `${key}=${oneLine(stringifyValue(value))}`)
    .join(', ');
  return `${head} {${rendered}}`;
}
