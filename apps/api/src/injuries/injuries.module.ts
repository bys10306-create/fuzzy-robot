import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { PlayersModule } from '../players/players.module';
import { InjuriesController } from './injuries.controller';
import { InjuriesStore } from './injuries.store';

@Module({
  imports: [PlayersModule, NotificationsModule],
  controllers: [InjuriesController],
  providers: [InjuriesStore],
})
export class InjuriesModule {}
