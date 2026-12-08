import { BadRequestException } from '@nestjs/common';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { VideosController } from './videos.controller';
import { VideosStorage } from './videos.storage';

describe('VideosController', () => {
  let tempDir: string;
  let previous: string | undefined;

  beforeEach(() => {
    tempDir = mkdtempSync(join(tmpdir(), 'faa-videos-api-'));
    previous = process.env.VIDEO_UPLOAD_DIR;
    process.env.VIDEO_UPLOAD_DIR = tempDir;
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.VIDEO_UPLOAD_DIR;
    else process.env.VIDEO_UPLOAD_DIR = previous;
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('exposes upload settings', () => {
    const controller = new VideosController(new VideosStorage());

    const info = controller.info();

    expect(info.uploadDirectory).toBe(tempDir);
    expect(info.allowedExtensions).toContain('.mp4');
    expect(info.maxUploadBytes).toBeGreaterThan(0);
  });

  it('rejects a request without a file', () => {
    const controller = new VideosController(new VideosStorage());

    expect(() => controller.upload(undefined)).toThrow(BadRequestException);
  });

  it('stores an uploaded file and returns its absolute path', () => {
    const controller = new VideosController(new VideosStorage());
    const tempPath = join(tempDir, 'incoming');
    writeFileSync(tempPath, 'abc');

    const result = controller.upload({
      originalname: 'session.webm',
      filename: 'incoming',
      path: tempPath,
      size: 3,
      mimetype: 'video/webm',
    });

    expect(result.video.key).toBe('incoming.webm');
    expect(result.video.videoPath).toBe(join(tempDir, 'incoming.webm'));
  });
});
