import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import {
  DEFAULT_MAX_UPLOAD_BYTES,
  VideosStorage,
  assertVideoExtension,
  maxUploadBytes,
  resolveUploadDir,
} from './videos.storage';

describe('videos storage helpers', () => {
  it('accepts known extensions case-insensitively', () => {
    expect(assertVideoExtension('match.MP4')).toBe('.mp4');
    expect(assertVideoExtension('clip.mkv')).toBe('.mkv');
  });

  it('rejects unsupported extensions', () => {
    expect(() => assertVideoExtension('notes.txt')).toThrow(/غير مدعومة/);
    expect(() => assertVideoExtension('README')).toThrow();
  });

  it('parses the max upload size with a safe default', () => {
    expect(maxUploadBytes(undefined)).toBe(DEFAULT_MAX_UPLOAD_BYTES);
    expect(maxUploadBytes('not-a-number')).toBe(DEFAULT_MAX_UPLOAD_BYTES);
    expect(maxUploadBytes('1048576')).toBe(1048576);
  });

  it('resolves relative and absolute upload directories', () => {
    expect(resolveUploadDir('uploads')).toBe(resolve(process.cwd(), 'uploads'));
    const absolute = join(tmpdir(), 'faa-uploads');
    expect(resolveUploadDir(absolute)).toBe(resolve(absolute));
  });
});

describe('VideosStorage.finalize', () => {
  let tempDir: string;
  let previous: string | undefined;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'faa-videos-'));
    previous = process.env.VIDEO_UPLOAD_DIR;
    process.env.VIDEO_UPLOAD_DIR = tempDir;
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.VIDEO_UPLOAD_DIR;
    else process.env.VIDEO_UPLOAD_DIR = previous;
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('renames the temp upload to a final name with the original extension', () => {
    const storage = new VideosStorage();
    const tempPath = join(tempDir, 'multer-random-name');
    writeFileSync(tempPath, 'video-bytes');

    const stored = storage.finalize({
      originalname: 'Match.MP4',
      filename: 'multer-random-name',
      path: tempPath,
      size: 11,
      mimetype: 'video/mp4',
    });

    expect(stored.key).toBe('multer-random-name.mp4');
    expect(stored.videoPath).toBe(join(tempDir, 'multer-random-name.mp4'));
    expect(stored.originalName).toBe('Match.MP4');
    expect(stored.sizeBytes).toBe(11);
    expect(existsSync(tempPath)).toBe(false);
    expect(existsSync(stored.videoPath)).toBe(true);
  });

  it('refuses unsupported files without touching the temp file', () => {
    const storage = new VideosStorage();
    const tempPath = join(tempDir, 'temp-file');
    writeFileSync(tempPath, 'x');

    expect(() =>
      storage.finalize({
        originalname: 'notes.txt',
        filename: 'temp-file',
        path: tempPath,
        size: 1,
        mimetype: 'text/plain',
      }),
    ).toThrow();
    expect(existsSync(tempPath)).toBe(true);
  });
});
