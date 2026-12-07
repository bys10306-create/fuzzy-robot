import { BadRequestException, Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { PlayersStore } from './players.store';

interface CreatePlayerBody {
  academyId?: string;
  firstName?: string;
  lastName?: string;
  jerseyNumber?: number;
  team?: string;
  position?: string;
}

@Controller('players')
export class PlayersController {
  constructor(private readonly store: PlayersStore) {}

  @Get()
  list(@Query('academyId') academyId?: string) {
    return { players: this.store.list(academyId) };
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return { player: this.store.get(id) };
  }

  @Post()
  create(@Body() body: CreatePlayerBody) {
    if (!body.academyId || !body.firstName || !body.lastName) {
      throw new BadRequestException('academyId و firstName و lastName مطلوبة');
    }
    const jersey = Number(body.jerseyNumber);
    if (!Number.isInteger(jersey) || jersey < 0 || jersey > 99) {
      throw new BadRequestException('jerseyNumber يجب أن يكون عددًا بين 0 و99');
    }
    return {
      player: this.store.create({
        academyId: body.academyId,
        firstName: body.firstName,
        lastName: body.lastName,
        jerseyNumber: jersey,
        team: body.team,
        position: body.position,
      }),
    };
  }
}
