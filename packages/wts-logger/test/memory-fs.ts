/**
 * An in-memory `FileSystemPort`, to exercise the file sink's logic.
 *
 * Rotation is the part of the package most likely to go wrong silently, and it
 * cannot be tested only on the real runtime: a test that writes to a real disk
 * is slow, leaves a mess and cannot simulate a write failure. The port exists
 * so the logic is exercised here and the **real runtime API's contract** is
 * proven separately, by the adapter that provides the port.
 *
 * @packageDocumentation
 */
import type { FileHandlePort, FileSystemPort } from '../src/sink/fs-port.js';

/** The fake file system, with its state exposed for the assertions. */
export interface MemoryFs extends FileSystemPort {
  /** The content of each path. */
  readonly files: Map<string, Uint8Array>;
  /** The directories created. */
  readonly dirs: Set<string>;
  /** How many descriptors were opened and never closed. */
  openHandles(): number;
  /** A path's content, as text. */
  text(path: string): string;
  /** Makes the next write fail with this message. */
  failNextWrite(message: string): void;
}

/**
 * Concatenates two buffers.
 *
 * @param left  What was already there.
 * @param right What arrives.
 */
function append(left: Uint8Array, right: Uint8Array): Uint8Array {
  const joined = new Uint8Array(left.length + right.length);
  joined.set(left, 0);
  joined.set(right, left.length);
  return joined;
}

/** Builds an in-memory file system. */
export function memoryFs(): MemoryFs {
  const files = new Map<string, Uint8Array>();
  const dirs = new Set<string>();
  let open = 0;
  let failWith: string | null = null;

  const fs: MemoryFs = {
    files,
    dirs,

    openHandles: () => open,

    text: (path) => new TextDecoder().decode(files.get(path) ?? new Uint8Array()),

    failNextWrite(message) {
      failWith = message;
    },

    async makeDir(path) {
      dirs.add(path);
    },

    async open(path, flags): Promise<FileHandlePort> {
      if (flags !== 'a') {
        files.set(path, new Uint8Array());
      } else if (!files.has(path)) {
        files.set(path, new Uint8Array());
      }
      open += 1;
      let closed = false;

      return {
        async write(data) {
          if (failWith !== null) {
            const message = failWith;
            failWith = null;
            throw new Error(message);
          }
          if (closed) {
            throw new Error(`write on closed descriptor: ${path}`);
          }
          files.set(path, append(files.get(path) ?? new Uint8Array(), data));
          return data.length;
        },
        async sync() {
          if (closed) {
            throw new Error(`sync on closed descriptor: ${path}`);
          }
        },
        async close() {
          if (!closed) {
            closed = true;
            open -= 1;
          }
        },
      };
    },

    async size(path) {
      const file = files.get(path);
      if (file === undefined) {
        throw new Error(`does not exist: ${path}`);
      }
      return file.length;
    },

    async rename(from, to) {
      const file = files.get(from);
      if (file === undefined) {
        throw new Error(`does not exist: ${from}`);
      }
      files.set(to, file);
      files.delete(from);
    },

    async remove(path) {
      files.delete(path);
    },

    async exists(path) {
      return files.has(path);
    },
  };

  return fs;
}
