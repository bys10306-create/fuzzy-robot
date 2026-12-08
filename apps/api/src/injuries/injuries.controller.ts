import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { RequirePermissions } from '../auth/permissions.decorator';
import { NotificationsStore } from '../notifications/notifications.store';
import { PlayersStore } from '../players/players.store';
import { InjuriesStore } from './injuries.store';

interface CreateInjuryBody {
  academyId?: string;
  diagnosis?: string;
  bodyLocation?: string;
  side?: string;
  mechanism?: string;
  severity?: string;
  onsetDate?: string;
  expectedReturnDate?: string;
  isRecurrence?: boolean;
  notes?: string;
}

interface UpdateInjuryBody {
  rtpStage?: number;
  returnDate?: string;
  severity?: string;
  expectedReturnDate?: string;
  notes?: string;
}

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SEVERITIES = new Set(['minimal', 'minor', 'moderate', 'major', 'severe']);
const SIDES = new Set(['left', 'right', 'bilateral']);
const MECHANISMS = new Set(['non_contact', 'contact', 'overuse']);

/** سجل الإصابات ومراحل العودة للتدريب (RTP) لكل لاعب. */
@Controller('players')
export class InjuriesController {
  constructor(
    @Inject(InjuriesStore) private readonly store: InjuriesStore,
    @Inject(PlayersStore) private readonly players: PlayersStore,
    @Inject(NotificationsStore) private readonly notifications: NotificationsStore,
  ) {}

  @Get(':id/injuries')
  @RequirePermissions('medical:read')
  async list(
    @Param('id') playerId: string,
    @Query('academyId') academyId?: string,
  ) {
    await this.players.get(playerId);
    return { injuries: await this.store.list(playerId, academyId) };
  }

  @Post(':id/injuries')
  @RequirePermissions('medical:write')
  async create(@Param('id') playerId: string, @Body() body: CreateInjuryBody) {
    const player = await this.players.get(playerId);
    const academyId = body.academyId ?? player.academyId;
    if (academyId !== player.academyId) {
      throw new BadRequestException('معرّف الأكاديمية لا يطابق اللاعب');
    }
    if (!body.diagnosis?.trim()) {
      throw new BadRequestException('diagnosis مطلوب');
    }
    if (!body.onsetDate || !DATE_PATTERN.test(body.onsetDate)) {
      throw new BadRequestException('onsetDate مطلوب بصيغة YYYY-MM-DD');
    }
    if (body.expectedReturnDate && !DATE_PATTERN.test(body.expectedReturnDate)) {
      throw new BadRequestException('expectedReturnDate بصيغة YYYY-MM-DD');
    }
    if (body.severity && !SEVERITIES.has(body.severity)) {
      throw new BadRequestException(
        'severity يجب أن تكون: minimal|minor|moderate|major|severe',
      );
    }
    if (body.side && !SIDES.has(body.side)) {
      throw new BadRequestException('side يجب أن تكون: left|right|bilateral');
    }
    if (body.mechanism && !MECHANISMS.has(body.mechanism)) {
      throw new BadRequestException(
        'mechanism يجب أن تكون: non_contact|contact|overuse',
      );
    }

    const injury = await this.store.create({
      academyId,
      playerId,
      diagnosis: body.diagnosis.trim(),
      bodyLocation: body.bodyLocation,
      side: body.side,
      mechanism: body.mechanism,
      severity: body.severity,
      onsetDate: body.onsetDate,
      expectedReturnDate: body.expectedReturnDate,
      isRecurrence: Boolean(body.isRecurrence),
      notes: body.notes,
    });
    await this.notifications.create({
      academyId,
      playerId,
      kind: 'injury_created',
      title: `إصابة جديدة: ${player.firstName} ${player.lastName}`,
      body: injury.diagnosis,
      link: `/players/${playerId}`,
    });
    return { injury };
  }

  @Patch(':id/injuries/:injuryId')
  @RequirePermissions('medical:write')
  async update(
    @Param('id') playerId: string,
    @Param('injuryId') injuryId: string,
    @Body() body: UpdateInjuryBody,
  ) {
    const player = await this.players.get(playerId);
    if (body.rtpStage !== undefined) {
      const stage = Number(body.rtpStage);
      if (!Number.isInteger(stage) || stage < 0 || stage > 5) {
        throw new BadRequestException('rtpStage يجب أن يكون بين 0 و5');
      }
    }
    if (body.returnDate && !DATE_PATTERN.test(body.returnDate)) {
      throw new BadRequestException('returnDate بصيغة YYYY-MM-DD');
    }
    if (body.severity && !SEVERITIES.has(body.severity)) {
      throw new BadRequestException(
        'severity يجب أن تكون: minimal|minor|moderate|major|severe',
      );
    }
    if (body.expectedReturnDate && !DATE_PATTERN.test(body.expectedReturnDate)) {
      throw new BadRequestException('expectedReturnDate بصيغة YYYY-MM-DD');
    }

    const injury = await this.store.update(injuryId, player.academyId, {
      rtpStage: body.rtpStage,
      returnDate: body.returnDate,
      severity: body.severity,
      expectedReturnDate: body.expectedReturnDate,
      notes: body.notes,
    });
    if (!injury) {
      throw new NotFoundException(`الإصابة غير موجودة: ${injuryId}`);
    }
    if (body.returnDate) {
      await this.notifications.create({
        academyId: player.academyId,
        playerId,
        kind: 'injury_returned',
        title: `عودة للتدريب: ${player.firstName} ${player.lastName}`,
        body: `مرحلة RTP ${injury.rtpStage}`,
        link: `/players/${playerId}`,
      });
    }
    return { injury };
  }
}
