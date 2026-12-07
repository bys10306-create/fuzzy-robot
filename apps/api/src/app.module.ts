import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AnalysisModule } from './analysis/analysis.module';
import { PlayersModule } from './players/players.module';

@Module({
  imports: [PlayersModule, AnalysisModule],
  controllers: [AppController],
})
export class AppModule {}
