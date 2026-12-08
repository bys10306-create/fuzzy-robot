import { Module } from '@nestjs/common';
import { PlayersModule } from '../players/players.module';
import { LoadsController } from './loads.controller';
import { LoadsStore } from './loads.store';

@Module({
  imports: [PlayersModule],
  controllers: [LoadsController],
  providers: [LoadsStore],
})
export class LoadsModule {}
