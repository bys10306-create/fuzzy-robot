import {
  BadRequestException,
  Controller,
  Get,
  Inject,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { mkdirSync } from 'node:fs';
import { RequirePermissions } from '../auth/permissions.decorator';
import {
  ALLOWED_VIDEO_EXTENSIONS,
  VideosStorage,
  assertVideoExtension,
  maxUploadBytes,
  resolveUploadDir,
  type StoredVideo,
  type UploadedVideoFile,
} from './videos.storage';

@Controller('videos')
export class VideosController {
  constructor(@Inject(VideosStorage) private readonly storage: VideosStorage) {}

  /** معلومات الرفع للتشخيص (المجلد، الحد الأقصى، الصيغ المسموحة). */
  @Get()
  @RequirePermissions('video:read')
  info() {
    return {
      uploadDirectory: this.storage.directory,
      maxUploadBytes: maxUploadBytes(process.env.VIDEO_MAX_UPLOAD_BYTES),
      allowedExtensions: ALLOWED_VIDEO_EXTENSIONS,
    };
  }

  /**
   * رفع ملف فيديو واحد (multipart/form-data، الحقل `file`).
   * التخزين المحلي هو مسار التطوير؛ يُستبدل برفع MinIO الموقّع عند توفر البنية التحتية.
   */
  @Post()
  @RequirePermissions('video:upload')
  @UseInterceptors(
    FileInterceptor('file', {
      dest: resolveUploadDir(process.env.VIDEO_UPLOAD_DIR),
      limits: {
        fileSize: maxUploadBytes(process.env.VIDEO_MAX_UPLOAD_BYTES),
        files: 1,
      },
      fileFilter: (_req, file, callback) => {
        try {
          assertVideoExtension(file.originalname);
          mkdirSync(resolveUploadDir(process.env.VIDEO_UPLOAD_DIR), { recursive: true });
          callback(null, true);
        } catch (error) {
          callback(error as Error, false);
        }
      },
    }),
  )
  upload(@UploadedFile() file?: UploadedVideoFile): { video: StoredVideo } {
    if (!file) {
      throw new BadRequestException(
        'لم يُرفع ملف. أرسل الحقل "file" بصيغة multipart/form-data.',
      );
    }
    return { video: this.storage.finalize(file) };
  }
}
