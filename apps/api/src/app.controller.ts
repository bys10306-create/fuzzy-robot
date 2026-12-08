import { Controller, Get } from '@nestjs/common';
import { Public } from './auth/public.decorator';

@Public()
@Controller()
export class AppController {
  @Get()
  root(): Record<string, unknown> {
    return {
      name: 'Football Academy Analyzer API',
      version: '0.1.0',
      status: 'ok',
      health: '/health',
    };
  }

  @Get('health')
  health(): Record<string, unknown> {
    return {
      status: 'ok',
      service: 'faa-api',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
    };
  }
}
