import fs from 'node:fs';
import path from 'node:path';
import { decryptBuffer } from './crypto';

interface IndexEntry {
  path: string;
  offset: number;
  length: number;
}

/**
 * One-time (first launch only) extraction of the encrypted catalog shipped
 * inside the installer: writes the plain SQLite database to destDbPath and
 * every image to destImagesDir, preserving their relative paths. Runs
 * before the main window loads the app, so the user sees a "preparing"
 * screen instead of a blank window during the (few-second) decrypt.
 */
export function extractArchive(archivePath: string, destDbPath: string, destImagesDir: string, onProgress?: (done: number, total: number) => void): void {
  const fd = fs.openSync(archivePath, 'r');
  try {
    const lenBuf = Buffer.alloc(4);
    fs.readSync(fd, lenBuf, 0, 4, 0);
    const indexLen = lenBuf.readUInt32LE(0);
    const indexBuf = Buffer.alloc(indexLen);
    fs.readSync(fd, indexBuf, 0, indexLen, 4);
    const { entries } = JSON.parse(indexBuf.toString('utf8')) as { entries: IndexEntry[] };
    const dataStart = 4 + indexLen;

    fs.mkdirSync(path.dirname(destDbPath), { recursive: true });
    fs.mkdirSync(destImagesDir, { recursive: true });

    entries.forEach((e, i) => {
      const cipher = Buffer.alloc(e.length);
      fs.readSync(fd, cipher, 0, e.length, dataStart + e.offset);
      const plain = decryptBuffer(cipher);
      if (e.path === 'pos.db') {
        fs.writeFileSync(destDbPath, plain);
      } else {
        const outPath = path.join(destImagesDir, e.path);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, plain);
      }
      onProgress?.(i + 1, entries.length);
    });
  } finally {
    fs.closeSync(fd);
  }
}
