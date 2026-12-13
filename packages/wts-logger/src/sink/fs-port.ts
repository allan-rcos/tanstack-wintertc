/**
 * The file-system port the file sink consumes.
 *
 * The sink talks to this interface rather than to a runtime API for two
 * reasons, and the second is the one that matters:
 *
 * 1. **The package is generic.** There is no standardized file system across
 *    WinterTC runtimes; picking one here would tie the logger to it. The
 *    composition root is what knows the process's, and it installs it — via
 *    `configureRuntime({ fs })` or the sink's own `fs` option.
 * 2. **The test runner does not run on the target runtime.** Without the port,
 *    the rotation logic could only be exercised by writing to a real disk, and
 *    a rotation test would become a slow integration test nobody runs. With
 *    it, the logic is tested in memory, and the runtime API's contract is
 *    proven separately, on the real runtime.
 *
 * @packageDocumentation
 */

/** A file open for writing. */
export interface FileHandlePort {
  /**
   * Writes the bytes and returns how many were written.
   *
   * @param data The bytes.
   */
  write(data: Uint8Array): Promise<number>;
  /** Forces the bytes to disk. */
  sync(): Promise<void>;
  /** Closes the descriptor. */
  close(): Promise<void>;
}

/** The minimum file system the file sink needs. */
export interface FileSystemPort {
  /**
   * Makes sure the directory exists.
   *
   * @param path    The directory's path.
   * @param options Whether to create the intermediate ones.
   */
  makeDir(path: string, options: { recursive: boolean }): Promise<void>;
  /**
   * Opens a file.
   *
   * @param path  The file's path.
   * @param flags Open mode (`'a'` to append).
   */
  open(path: string, flags: string): Promise<FileHandlePort>;
  /**
   * A file's size, in bytes.
   *
   * @param path The file's path.
   */
  size(path: string): Promise<number>;
  /**
   * Renames (or moves) a file.
   *
   * @param from Source.
   * @param to   Destination.
   */
  rename(from: string, to: string): Promise<void>;
  /**
   * Deletes a file. Does not fail if it does not exist.
   *
   * @param path The file's path.
   */
  remove(path: string): Promise<void>;
  /**
   * Whether the file exists.
   *
   * @param path The file's path.
   */
  exists(path: string): Promise<boolean>;
}
