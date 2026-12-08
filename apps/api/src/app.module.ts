import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AnalysisModule } from './analysis/analysis.module';
import { DbModule } from './db/db.module';
import { PlayersModule } from './players/players.module';
import { VideosModule } from './videos/videos.module';

@Module({
  imports: [DbModule, PlayersModule, AnalysisModule, VideosModule],
  controllers: [AppController],
})
export class AppModule {}
