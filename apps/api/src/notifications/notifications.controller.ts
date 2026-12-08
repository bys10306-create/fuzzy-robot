import {
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { RequirePermissions } from '../auth/permissions.decorator';
import { NotificationsStore } from './notifications.store';

interface AcademyBody {
  academyId?: string;
}

/** إشعارات داخل التطبيق: قائمة، عدّ غير المقروء، تعليم كمقروء. */
@Controller('notifications')
export class NotificationsController {
  constructor(
    @Inject(NotificationsStore) private readonly store: NotificationsStore,
  ) {}

  @Get()
  @RequirePermissions('player:read')
  async list(
    @Query('academyId') academyId?: string,
    @Query('unreadOnly') unreadOnly?: string,
  ) {
    const onlyUnread = unreadOnly === 'true' || unreadOnly === '1';
    const [notifications, unreadCount] = await Promise.all([
      this.store.list(academyId, { unreadOnly: onlyUnread }),
      this.store.unreadCount(academyId),
    ]);
    return { notifications, unreadCount };
  }

  @Post('read-all')
  @RequirePermissions('player:read')
  async markAllRead(@Body() body: AcademyBody) {
    return { updated: await this.store.markAllRead(body?.academyId) };
  }

  @Post(':id/read')
  @RequirePermissions('player:read')
  async markRead(@Param('id') id: string, @Body() body: AcademyBody) {
    const notification = await this.store.markRead(id, body?.academyId);
    if (!notification) {
      throw new NotFoundException(`الإشعار غير موجود: ${id}`);
    }
    return { notification };
  }
}
