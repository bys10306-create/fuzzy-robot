import { Module } from '@nestjs/common';
import { PlayersModule } from '../players/players.module';
import { MeasurementsController } from './measurements.controller';
import { MeasurementsStore } from './measurements.store';

@Module({
  imports: [PlayersModule],
  controllers: [MeasurementsController],
  providers: [MeasurementsStore],
})
export class MeasurementsModule {}
