import { Module } from '@nestjs/common';
import { PlayersController } from './players.controller';
import { PlayersStore } from './players.store';

@Module({
  controllers: [PlayersController],
  providers: [PlayersStore],
  exports: [PlayersStore],
})
export class PlayersModule {}
