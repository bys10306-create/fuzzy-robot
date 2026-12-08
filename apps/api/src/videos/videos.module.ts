import { Module } from '@nestjs/common';
import { VideosController } from './videos.controller';
import { VideosStorage } from './videos.storage';

@Module({
  controllers: [VideosController],
  providers: [VideosStorage],
})
export class VideosModule {}
