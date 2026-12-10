import fs from 'node:fs';
import path from 'node:path';

import { TestIdSchema } from './contracts.js';

/** Requires a confirmed-dead worker before recovering its private capture files. */
export function captureWorkerStopped(pid: number | undefined): boolean {
  if (!pid || !Number.isSafeInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return false;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ESRCH';
  }
}

/** Removes only one validated capture's temporary files without following symlinks. */
export function removeTemporaryCapture(
  resultsRoot: string,
  testId: string,
): void {
  TestIdSchema.parse(testId);
  const root = fs.realpathSync(resultsRoot);
  let directory = root;
  for (const part of ['.telescope', 'tmp', testId]) {
    directory = path.join(directory, part);
    let stat: fs.Stats;
    try {
      stat = fs.lstatSync(directory);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      throw error;
    }
    if (stat.isSymbolicLink() || !stat.isDirectory()) return;
  }
  fs.rmSync(directory, { recursive: true, force: true });
}
