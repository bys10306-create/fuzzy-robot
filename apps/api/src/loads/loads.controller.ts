import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { RequirePermissions } from '../auth/permissions.decorator';
import { PlayersStore } from '../players/players.store';
import { LoadsStore } from './loads.store';

interface CreateLoadBody {
  academyId?: string;
  date?: string;
  rpe?: number;
  durationMin?: number;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** أحمال التدريب لكل لاعب (إدخال يدوي: RPE × الدقائق). */
@Controller('players')
export class LoadsController {
  constructor(
    @Inject(LoadsStore) private readonly store: LoadsStore,
    @Inject(PlayersStore) private readonly players: PlayersStore,
  ) {}

  @Get(':id/loads')
  @RequirePermissions('player:read')
  async list(
    @Param('id') playerId: string,
    @Query('academyId') academyId?: string,
  ) {
    await this.players.get(playerId);
    return { loads: await this.store.list(playerId, academyId) };
  }

  @Post(':id/loads')
  @RequirePermissions('player:write')
  async create(@Param('id') playerId: string, @Body() body: CreateLoadBody) {
    const player = await this.players.get(playerId);
    const academyId = body.academyId ?? player.academyId;
    if (academyId !== player.academyId) {
      throw new BadRequestException('معرّف الأكاديمية لا يطابق اللاعب');
    }
    if (!body.date || !DATE_PATTERN.test(body.date)) {
      throw new BadRequestException('date مطلوب بصيغة YYYY-MM-DD');
    }
    const rpe = Number(body.rpe);
    if (!Number.isInteger(rpe) || rpe < 1 || rpe > 10) {
      throw new BadRequestException('rpe يجب أن يكون عددًا صحيحًا بين 1 و10');
    }
    const durationMin = Number(body.durationMin);
    if (!Number.isInteger(durationMin) || durationMin < 1 || durationMin > 600) {
      throw new BadRequestException('durationMin يجب أن يكون عددًا صحيحًا بين 1 و600');
    }

    const load = await this.store.create({
      academyId,
      playerId,
      date: body.date,
      rpe,
      durationMin,
    });
    return { load };
  }
}
