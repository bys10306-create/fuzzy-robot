import { Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsStore } from './notifications.store';

@Module({
  controllers: [NotificationsController],
  providers: [NotificationsStore],
  exports: [NotificationsStore],
})
export class NotificationsModule {}
