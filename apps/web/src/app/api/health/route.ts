import { NextResponse } from 'next/server';

export function GET(): NextResponse {
  return NextResponse.json({
    status: 'ok',
    service: 'faa-web',
    version: '0.1.0',
    timestamp: new Date().toISOString(),
  });
}
