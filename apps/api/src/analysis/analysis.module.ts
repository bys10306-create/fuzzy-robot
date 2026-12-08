import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { PlayersModule } from '../players/players.module';
import { AnalysisController } from './analysis.controller';
import { AnalysisStore } from './analysis.store';
import { PlayerAnalysisController } from './player-analysis.controller';
import { VisionClient } from './vision.client';

@Module({
  imports: [PlayersModule, NotificationsModule],
  controllers: [AnalysisController, PlayerAnalysisController],
  providers: [AnalysisStore, VisionClient],
})
export class AnalysisModule {}
