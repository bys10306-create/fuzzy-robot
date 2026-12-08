import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { AnalysisStore, type AnalysisJobRecord } from './analysis.store';
import { VisionClient, type StartVisionJobInput } from './vision.client';
import { NotificationsStore } from '../notifications/notifications.store';
import { PlayersStore } from '../players/players.store';
import { RequirePermissions } from '../auth/permissions.decorator';
import type { VisionSessionResult } from '@faa/contracts';

/** أدنى ثقة OCR لقبول الربط التلقائي بين المسار واللاعب. */
const AUTO_ASSIGN_MIN_CONFIDENCE = 0.7;

interface CalibrationBody {
  pointsPx?: [number, number][];
  pitchLengthM?: number;
  pitchWidthM?: number;
}

interface CreateJobBody {
  academyId?: string;
  videoPath?: string;
  cameraId?: string;
  assignments?: Record<
    string,
    { playerId?: string; jerseyNumber?: number; jerseyConfidence?: number }
  >;
  extractClips?: boolean;
  jerseyOcr?: boolean;
  calibration?: CalibrationBody;
}

interface AssignBody {
  playerId?: string;
  jerseyNumber?: number;
}

@Controller('analysis-jobs')
export class AnalysisController {
  constructor(
    @Inject(AnalysisStore) private readonly store: AnalysisStore,
    @Inject(VisionClient) private readonly vision: VisionClient,
    @Inject(PlayersStore) private readonly players: PlayersStore,
    @Inject(NotificationsStore) private readonly notifications: NotificationsStore,
  ) {}

  @Post()
  @RequirePermissions('video:upload')
  async create(@Body() body: CreateJobBody) {
    if (!body.academyId || !body.videoPath) {
      throw new BadRequestException('academyId و videoPath مطلوبان');
    }
    const calibration = this.normalizeCalibration(body.calibration);

    const job = await this.store.create({
      academyId: body.academyId,
      videoPath: body.videoPath,
      cameraId: body.cameraId,
    });

    try {
      await this.vision.start({
        jobId: job.id,
        academyId: job.academyId,
        videoPath: job.videoPath,
        cameraId: job.cameraId,
        assignments: body.assignments,
        extractClips: body.extractClips ?? true,
        jerseyOcr: body.jerseyOcr ?? false,
        calibration,
      });
    } catch (error) {
      await this.store.update(job.id, {
        status: 'failed',
        error: (error as Error).message,
      });
      throw error;
    }

    return { job: this.publicJob((await this.store.get(job.id)) ?? job) };
  }

  @Get()
  @RequirePermissions('video:read')
  async list(@Query('academyId') academyId?: string) {
    return {
      jobs: (await this.store.list(academyId)).map((job) => this.publicJob(job)),
    };
  }

  @Get(':id')
  @RequirePermissions('video:read')
  async get(@Param('id') id: string) {
    const job = await this.refresh(id);
    return { job: this.publicJob(job) };
  }

  @Get(':id/result')
  @RequirePermissions('video:read')
  async result(@Param('id') id: string) {
    const job = await this.refresh(id);
    if (job.status === 'failed') {
      throw new ConflictException(job.error ?? 'فشل التحليل');
    }
    if (job.status !== 'done' || !job.result) {
      throw new ConflictException(`المهمة بحالة: ${job.status}`);
    }
    return { result: job.result };
  }

  @Post(':id/tracks/:trackId/assign')
  @RequirePermissions('player:write')
  async assign(
    @Param('id') id: string,
    @Param('trackId') trackIdParam: string,
    @Body() body: AssignBody,
  ) {
    const job = await this.store.get(id);
    if (!job) {
      throw new NotFoundException(`المهمة غير موجودة: ${id}`);
    }
    if (!job.result) {
      throw new ConflictException('نتيجة التحليل غير جاهزة بعد');
    }

    const trackId = Number(trackIdParam);
    if (!Number.isInteger(trackId)) {
      throw new BadRequestException('trackId غير صالح');
    }

    const player = await this.players.get(body.playerId ?? '');
    const track = job.result.players.find((p) => p.trackId === trackId);
    if (!track) {
      throw new NotFoundException(`المسار غير موجود في النتيجة: ${trackId}`);
    }

    track.playerId = player.id;
    track.jerseyNumber = player.jerseyNumber;
    track.jerseyConfidence = 1;
    for (const clip of job.result.clips) {
      if (clip.trackId === trackId) {
        clip.playerId = player.id;
      }
    }
    await this.store.update(id, { result: job.result });

    return { result: job.result };
  }

  /** يتحقق من نقاط معايرة الملعب ويطبّعها قبل إرسالها لخدمة الرؤية. */
  private normalizeCalibration(
    input: CalibrationBody | undefined,
  ): StartVisionJobInput['calibration'] {
    if (!input) return undefined;
    const points = input.pointsPx;
    const validPoints =
      Array.isArray(points) &&
      points.length === 4 &&
      points.every(
        (point) =>
          Array.isArray(point) &&
          point.length === 2 &&
          point.every((value) => Number.isFinite(Number(value))),
      );
    if (!validPoints) {
      throw new BadRequestException(
        'calibration.pointsPx يجب أن تكون 4 نقاط [x, y] رقمية',
      );
    }
    const pitchLengthM = Number(input.pitchLengthM ?? 105);
    const pitchWidthM = Number(input.pitchWidthM ?? 68);
    if (!(pitchLengthM > 0) || !(pitchWidthM > 0)) {
      throw new BadRequestException('أبعاد الملعب يجب أن تكون موجبة');
    }
    return {
      pointsPx: points.map(([x, y]) => [Number(x), Number(y)]),
      pitchLengthM,
      pitchWidthM,
    };
  }

  private async refresh(id: string): Promise<AnalysisJobRecord> {    const job = await this.store.get(id);
    if (!job) {
      throw new NotFoundException(`المهمة غير موجودة: ${id}`);
    }
    if (['done', 'failed', 'cancelled'].includes(job.status)) {
      return job;
    }

    const status = await this.vision.status(id);
    await this.store.update(id, {
      status: status.status,
      progress: status.progress,
      error: status.error ?? undefined,
    });

    if (status.status === 'done' && !job.result) {
      const result = await this.vision.result(id);
      await this.autoAssignPlayers(job, result);
      await this.store.update(id, { result });
      await this.notifications.create({
        academyId: job.academyId,
        kind: 'analysis_done',
        title: 'اكتمل تحليل الفيديو',
        body: `${result.players.length} لاعب، ${result.clips.length} لقطة`,
        link: '/analysis',
      });
    }

    return (await this.store.get(id)) ?? job;
  }

  /**
   * ربط تلقائي مقترح: مسار قرأ OCR رقم قميصه بثقة كافية → لاعب بنفس الرقم
   * في نفس الأكاديمية. المدرب يبقى قادرًا على التصحيح من الواجهة.
   */
  private async autoAssignPlayers(
    job: AnalysisJobRecord,
    result: VisionSessionResult,
  ): Promise<void> {
    for (const track of result.players) {
      if (track.playerId || track.jerseyNumber === null || track.jerseyNumber === undefined) {
        continue;
      }
      if ((track.jerseyConfidence ?? 0) < AUTO_ASSIGN_MIN_CONFIDENCE) {
        continue;
      }
      const player = await this.players.findByJersey(job.academyId, track.jerseyNumber);
      if (!player) {
        continue;
      }
      track.playerId = player.id;
      for (const clip of result.clips) {
        if (clip.trackId === track.trackId) {
          clip.playerId = player.id;
        }
      }
    }
  }

  private publicJob(job: AnalysisJobRecord) {
    return {
      id: job.id,
      academyId: job.academyId,
      videoPath: job.videoPath,
      cameraId: job.cameraId,
      status: job.status,
      progress: job.progress,
      error: job.error,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      playerCount: job.result?.players.length ?? 0,
      clipCount: job.result?.clips.length ?? 0,
    };
  }
}
