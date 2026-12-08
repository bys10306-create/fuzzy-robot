import { Module } from '@nestjs/common';
import { PlayersModule } from '../players/players.module';
import { InjuriesController } from './injuries.controller';
import { InjuriesStore } from './injuries.store';

@Module({
  imports: [PlayersModule],
  controllers: [InjuriesController],
  providers: [InjuriesStore],
})
export class InjuriesModule {}
