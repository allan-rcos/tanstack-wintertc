/**
 * One line, one JSON object — the format for whoever reads the log by machine.
 *
 * @packageDocumentation
 */
import type { LogEvent } from '../logger.js';
import { safeStringify } from '../serialize.js';

/**
 * Serializes the line as a single-line JSON object.
 *
 * The fields are **nested** under `fields`, not spread at the root: a field
 * named `level` or `msg` would overwrite the envelope's key, and the symptom
 * would be a line the collector misclassifies without anyone noticing.
 *
 * @param event The line to format.
 */
export function jsonFormatter(event: LogEvent): string {
  return safeStringify({
    ts: event.timestamp,
    level: event.level,
    logger: event.name,
    msg: event.message,
    ...(Object.keys(event.fields).length > 0 ? { fields: event.fields } : {}),
  });
}
