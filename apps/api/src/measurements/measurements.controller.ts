import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
} from '@nestjs/common';
import { RequirePermissions } from '../auth/permissions.decorator';
import { PlayersStore } from '../players/players.store';
import { MeasurementsStore } from './measurements.store';

interface CreateMeasurementBody {
  measuredAt?: string;
  heightCm?: number;
  weightKg?: number;
  sittingHeightCm?: number;
  armSpanCm?: number;
  notes?: string;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function inRange(value: number | undefined, min: number, max: number): boolean {
  return value === undefined || (Number.isFinite(value) && value >= min && value <= max);
}

/** قياسات النمو لكل لاعب (طول/وزن/طول الجلوس) لحساب النضج البيولوجي. */
@Controller('players')
export class MeasurementsController {
  constructor(
    @Inject(MeasurementsStore) private readonly store: MeasurementsStore,
    @Inject(PlayersStore) private readonly players: PlayersStore,
  ) {}

  @Get(':id/measurements')
  @RequirePermissions('player:read')
  async list(@Param('id') playerId: string) {
    await this.players.get(playerId);
    return { measurements: await this.store.list(playerId) };
  }

  @Post(':id/measurements')
  @RequirePermissions('player:write')
  async create(
    @Param('id') playerId: string,
    @Body() body: CreateMeasurementBody,
  ) {
    await this.players.get(playerId);
    if (!body.measuredAt || !DATE_PATTERN.test(body.measuredAt)) {
      throw new BadRequestException('measuredAt مطلوب بصيغة YYYY-MM-DD');
    }
    const heightCm = body.heightCm === undefined ? undefined : Number(body.heightCm);
    const weightKg = body.weightKg === undefined ? undefined : Number(body.weightKg);
    const sittingHeightCm =
      body.sittingHeightCm === undefined ? undefined : Number(body.sittingHeightCm);
    const armSpanCm = body.armSpanCm === undefined ? undefined : Number(body.armSpanCm);

    if (!inRange(heightCm, 50, 250)) {
      throw new BadRequestException('heightCm يجب أن يكون بين 50 و250');
    }
    if (!inRange(weightKg, 10, 250)) {
      throw new BadRequestException('weightKg يجب أن يكون بين 10 و250');
    }
    if (!inRange(sittingHeightCm, 30, 150)) {
      throw new BadRequestException('sittingHeightCm يجب أن يكون بين 30 و150');
    }
    if (!inRange(armSpanCm, 50, 250)) {
      throw new BadRequestException('armSpanCm يجب أن يكون بين 50 و250');
    }
    if (heightCm === undefined && weightKg === undefined) {
      throw new BadRequestException('أدخل الطول أو الوزن على الأقل');
    }

    const measurement = await this.store.create({
      playerId,
      measuredAt: body.measuredAt,
      heightCm,
      weightKg,
      sittingHeightCm,
      armSpanCm,
      notes: body.notes,
    });
    return { measurement };
  }
}
