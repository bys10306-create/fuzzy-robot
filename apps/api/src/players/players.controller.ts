import { BadRequestException, Body, Controller, Get, Inject, Param, Post, Query } from '@nestjs/common';
import { RequirePermissions } from '../auth/permissions.decorator';
import { PlayersStore } from './players.store';

interface CreatePlayerBody {
  academyId?: string;
  firstName?: string;
  lastName?: string;
  dob?: string;
  jerseyNumber?: number;
  team?: string;
  position?: string;
}

const DOB_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

@Controller('players')
export class PlayersController {
  constructor(@Inject(PlayersStore) private readonly store: PlayersStore) {}

  @Get()
  @RequirePermissions('player:read')
  async list(@Query('academyId') academyId?: string) {
    return { players: await this.store.list(academyId) };
  }

  @Get(':id')
  @RequirePermissions('player:read')
  async get(@Param('id') id: string) {
    return { player: await this.store.get(id) };
  }

  @Post()
  @RequirePermissions('player:write')
  async create(@Body() body: CreatePlayerBody) {
    if (!body.academyId || !body.firstName || !body.lastName) {
      throw new BadRequestException('academyId و firstName و lastName مطلوبة');
    }
    if (!body.dob || !DOB_PATTERN.test(body.dob)) {
      throw new BadRequestException('dob مطلوب بصيغة YYYY-MM-DD');
    }
    const jersey = Number(body.jerseyNumber);
    if (!Number.isInteger(jersey) || jersey < 0 || jersey > 99) {
      throw new BadRequestException('jerseyNumber يجب أن يكون عددًا بين 0 و99');
    }
    return {
      player: await this.store.create({
        academyId: body.academyId,
        firstName: body.firstName,
        lastName: body.lastName,
        dob: body.dob,
        jerseyNumber: jersey,
        team: body.team,
        position: body.position,
      }),
    };
  }
}
