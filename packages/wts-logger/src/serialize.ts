/**
 * Field serialization, on top of the native `JSON.stringify`.
 *
 * It exists because of a measurement, which holds on any runtime because it is
 * what the specification says: `JSON.stringify(new Error('x'))` returns `{}`. A
 * logger that handed the raw error to the native serializer would lose
 * exactly the information someone went to the log for — without failing,
 * without warning, without a trace. It is the most expensive silent failure a
 * logger can have, so it is closed here, on the one path every field goes
 * through.
 *
 * @packageDocumentation
 */

/** An error reduced to what one reads in a log. */
interface SerializedError {
  name: string;
  message: string;
  stack?: string;
  cause?: unknown;
}

/**
 * Reduces an `Error` to what matters in a log.
 *
 * `cause` is included because it is where `ofetch` keeps the original network
 * failure — exactly what was missing when SSR returned a mute 500.
 *
 * @param error The error to reduce.
 */
function fromError(error: Error): SerializedError {
  const serialized: SerializedError = {
    name: error.name,
    message: error.message,
  };
  if (error.stack !== undefined) {
    serialized.stack = error.stack;
  }
  if ('cause' in error && error.cause !== undefined) {
    serialized.cause = error.cause;
  }
  return serialized;
}

/**
 * Builds the `JSON.stringify` replacer.
 *
 * What detects a cycle is the **ancestor stack**, not a set of everything seen
 * so far. The difference shows in the common case: the same object referenced
 * in two sibling branches — the same tenant in two fields, say — is not a
 * cycle, and an accumulated set would mark it `[Circular]`, erasing perfectly
 * serializable data. A cycle is a value reappearing **inside itself**, and
 * that is all the stack flags.
 *
 * The replacer's `this` is the object holding the value, which allows popping
 * back to the parent before each comparison.
 */
function replacer(): (this: unknown, key: string, value: unknown) => unknown {
  const ancestors: unknown[] = [];

  return function replace(this: unknown, _key: string, value: unknown): unknown {
    let replacement: unknown = value;

    if (value instanceof Error) {
      replacement = fromError(value);
    } else if (typeof value === 'bigint') {
      // `JSON.stringify` throws on BigInt instead of skipping it — dropping the
      // log line because of a big number would be worse than approximating it.
      return `${value.toString()}n`;
    } else if (typeof value === 'function') {
      return `[Function: ${value.name || 'anonymous'}]`;
    } else if (typeof value === 'symbol') {
      return value.toString();
    }

    if (typeof replacement !== 'object' || replacement === null) {
      return replacement;
    }

    while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) {
      ancestors.pop();
    }
    if (ancestors.includes(replacement)) {
      return '[Circular]';
    }
    ancestors.push(replacement);

    return replacement;
  };
}

/**
 * Serializes to JSON without ever throwing.
 *
 * A logger that throws destroys the error path it should be documenting: the
 * line vanishes AND the logging caller's `catch` is diverted. If not even the
 * fallback works, out comes an object that at least says what happened.
 *
 * @param value What to serialize.
 */
export function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value, replacer()) ?? 'null';
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return `{"__serializationError":${JSON.stringify(reason)}}`;
  }
}

/**
 * Serializes a loose value into a text line.
 *
 * Strings come out unquoted — `msg=failed` reads better than `msg="failed"` in
 * the text format, and the JSON format does not go through here.
 *
 * @param value The value.
 */
export function stringifyValue(value: unknown): string {
  if (typeof value === 'string') {
    return value;
  }
  if (value instanceof Error) {
    return `${value.name}: ${value.message}`;
  }
  return safeStringify(value);
}
