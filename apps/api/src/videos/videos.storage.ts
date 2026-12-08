import { BadRequestException, Injectable } from '@nestjs/common';
import { mkdirSync, renameSync } from 'node:fs';
import { extname, isAbsolute, join, resolve } from 'node:path';

/** امتدادات الفيديو المدعومة للرفع. */
export const ALLOWED_VIDEO_EXTENSIONS = [
  '.mp4',
  '.mov',
  '.m4v',
  '.mkv',
  '.avi',
  '.webm',
] as const;

/** الحد الافتراضي لحجم الفيديو المرفوع: 2 GiB. */
export const DEFAULT_MAX_UPLOAD_BYTES = 2 * 1024 ** 3;

/** الملف كما يصل من multer (تخزين القرص). */
export interface UploadedVideoFile {
  originalname: string;
  filename: string;
  path: string;
  size: number;
  mimetype: string;
}

/** نتيجة الرفع كما تُعاد للواجهة. */
export interface StoredVideo {
  /** اسم الملف المخزَّن (UUID + الامتداد). */
  key: string;
  /** المسار المطلق الذي تقرؤه خدمة الرؤية. */
  videoPath: string;
  originalName: string;
  sizeBytes: number;
}

/**
 * مجلد رفع الفيديوهات.
 * الافتراضي `uploads` نسبيًا لمجلد تشغيل العملية (apps/api)، ويمكن ضبطه عبر
 * `VIDEO_UPLOAD_DIR` (يُفضَّل مسار مشترك تقرؤه خدمة الرؤية).
 */
export function resolveUploadDir(configured?: string): string {
  const target = configured?.trim() || 'uploads';
  return isAbsolute(target) ? resolve(target) : resolve(process.cwd(), target);
}

/** الحد الأقصى للحجم بالبايت من إعداد نصّي (يرجع للافتراضي عند القيمة غير الصالحة). */
export function maxUploadBytes(configured?: string): number {
  const parsed = Number(configured);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.floor(parsed)
    : DEFAULT_MAX_UPLOAD_BYTES;
}

/** يتحقق من امتداد اسم الفيديو الأصلي ويرجعه بأحرف صغيرة. */
export function assertVideoExtension(originalName: string): string {
  const ext = extname(originalName).toLowerCase();
  if (!ext || !(ALLOWED_VIDEO_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new BadRequestException(
      `صيغة الفيديو غير مدعومة. المسموح: ${ALLOWED_VIDEO_EXTENSIONS.join(', ')}`,
    );
  }
  return ext;
}

@Injectable()
export class VideosStorage {
  readonly directory: string;

  constructor() {
    this.directory = resolveUploadDir(process.env.VIDEO_UPLOAD_DIR);
  }

  ensureDirectory(): void {
    mkdirSync(this.directory, { recursive: true });
  }

  /**
   * يُنهي رفعًا تم كتابته مؤقتًا: يتحقق من الامتداد، يعيد تسمية الملف إلى
   * اسم نهائي يحمل الامتداد، ويرجع بياناته للواجهة.
   */
  finalize(file: UploadedVideoFile): StoredVideo {
    const ext = assertVideoExtension(file.originalname);
    this.ensureDirectory();
    const key = `${file.filename}${ext}`;
    const videoPath = join(this.directory, key);
    renameSync(file.path, videoPath);

    return {
      key,
      videoPath,
      originalName: file.originalname,
      sizeBytes: file.size,
    };
  }
}
