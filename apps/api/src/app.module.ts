import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AnalysisModule } from './analysis/analysis.module';
import { AuthModule } from './auth/auth.module';
import { DbModule } from './db/db.module';
import { InjuriesModule } from './injuries/injuries.module';
import { LoadsModule } from './loads/loads.module';
import { MeasurementsModule } from './measurements/measurements.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PlayersModule } from './players/players.module';
import { VideosModule } from './videos/videos.module';

@Module({
  imports: [
    DbModule,
    AuthModule,
    PlayersModule,
    AnalysisModule,
    LoadsModule,
    InjuriesModule,
    MeasurementsModule,
    NotificationsModule,
    VideosModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
