import { describe, expect, it } from 'vitest';
import {
  buildClipPlan,
  estimateBandwidth,
  generateHubConfig,
  toSafeCamera,
} from './camera-gateway';
import type { CameraConfig } from './cameras';
import type { MatchEvent } from '@faa/contracts';

function cam(over: Partial<CameraConfig>): CameraConfig {
  return {
    id: 'cam-1',
    academyId: 'ac-1',
    name: 'الميدان',
    vendor: 'hikvision',
    host: '192.168.1.100',
    port: 554,
    credentials: { username: 'admin', password: 'pw' },
    stream: 'main',
    placement: 'field_overview',
    isActive: true,
    ...over,
  };
}

function ev(over: Partial<MatchEvent>): MatchEvent {
  return {
    time: '00:00:00',
    id: 'e',
    matchId: 'm1',
    playerId: 'p1',
    minute: 0,
    second: 0,
    period: 1,
    eventType: 'pass',
    outcome: 'complete',
    ...over,
  };
}

describe('camera gateway - hub config', () => {
  it('generates go2rtc config with ONVIF + RTSP for active cameras', () => {
    const config = generateHubConfig([cam({}), cam({ id: 'cam-2', isActive: false })]);
    expect(config).toContain('faa_cam-1:');
    expect(config).not.toContain('faa_cam-2:');
    expect(config).toContain('listen: ":1984"');
  });

  it('adds segment recorder streams when recording enabled', () => {
    const config = generateHubConfig([cam({})], { recording: true });
    expect(config).toContain('segment=1m');
    expect(config).toContain('record:');
  });
});

describe('camera gateway - clip plan alignment', () => {
  it('creates one clip per relevant event with lead context', () => {
    const events = [
      ev({ eventType: 'goal', minute: 23, second: 40 }),
      ev({ eventType: 'pass', minute: 24, second: 5 }),
    ];
    const plans = buildClipPlan('cam-1', events, { leadSec: 3, durationSec: 10 });
    expect(plans).toHaveLength(2);
    expect(plans[0].eventType).toBe('goal');
    expect(plans[0].startSec).toBe(23 * 60 + 40 - 3);
    expect(plans[0].durationSec).toBe(10);
  });

  it('filters to requested event types', () => {
    const events = [
      ev({ eventType: 'goal', minute: 10 }),
      ev({ eventType: 'tackle', minute: 11 }),
    ];
    const plans = buildClipPlan('cam-1', events, { onlyTypes: ['goal'] });
    expect(plans).toHaveLength(1);
    expect(plans[0].eventType).toBe('goal');
  });

  it('clamps startSec to zero and orders by time', () => {
    const events = [
      ev({ eventType: 'shot', minute: 0, second: 2 }),
      ev({ eventType: 'shot', minute: 1, second: 0 }),
    ];
    const plans = buildClipPlan('cam-1', events, { leadSec: 5 });
    expect(plans[0].startSec).toBe(0);
    expect(plans[1].startSec).toBe(60 - 5);
  });

  it('produces Arabic clip titles', () => {
    const plans = buildClipPlan('cam-1', [ev({ eventType: 'goal', minute: 45 })]);
    expect(plans[0].title).toContain('مقطع');
    expect(plans[0].title).toContain('دقيقة 45');
  });
});

describe('camera gateway - bandwidth estimate', () => {
  it('estimates main-stream bandwidth and storage', () => {
    const est = estimateBandwidth([cam({}), cam({}), cam({ id: 'c3', isActive: false })]);
    expect(est.cameras).toBe(2);
    expect(est.totalMbps).toBe(8); // 2 x 4 Mbps main
    expect(est.storageGbWeek).toBeGreaterThan(0);
    expect(est.recommendation).toContain('مناسب');
  });

  it('advises sub-stream when many cameras', () => {
    const many = Array.from({ length: 20 }, (_, i) =>
      cam({ id: `cam-${i}`, stream: 'main' }),
    );
    const est = estimateBandwidth(many);
    expect(est.totalMbps).toBe(80);
    expect(est.recommendation).toContain('عالٍ');
  });
});

describe('camera gateway - safe serialization', () => {
  it('drops credentials and adds hub URLs', () => {
    const safe = toSafeCamera(cam({}), 'http://hub:1984');
    expect(safe.passwordEnc).toBeUndefined();
    expect(safe.webrtcUrl).toContain('webrtc?src=faa_cam-1');
    expect(safe.hlsUrl).toContain('api/stream.m3u8');
    expect(safe.snapshotUrl).toContain('api/frame.jpeg');
    expect(safe.go2rtcName).toBe('faa_cam-1');
  });
});
