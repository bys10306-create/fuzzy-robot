import { describe, expect, it } from 'vitest';
import {
  buildGo2rtcConfig,
  buildGo2rtcStream,
  buildRtspUrl,
  cameraGo2rtcName,
  cameraStreamInfo,
  detectVendorFromUrl,
  isValidRtspUrl,
  PLACEMENT_LABELS,
} from './cameras';
import type { CameraConfig } from './cameras';

function cam(over: Partial<CameraConfig>): CameraConfig {
  return {
    id: 'cam-1',
    academyId: 'ac-1',
    name: 'الميدان الرئيسي',
    vendor: 'hikvision',
    host: '192.168.1.100',
    port: 554,
    credentials: { username: 'admin', password: 'p@ss' },
    stream: 'main',
    placement: 'field_overview',
    ...over,
  };
}

describe('camera RTSP URL builders', () => {
  it('builds Hikvision main stream URL', () => {
    const url = buildRtspUrl(cam({}));
    expect(url).toBe('rtsp://admin:p%40ss@192.168.1.100:554/Streaming/Channels/101');
  });

  it('builds Hikvision sub stream URL', () => {
    const url = buildRtspUrl(cam({ stream: 'sub' }));
    expect(url).toContain('/Streaming/Channels/102');
  });

  it('builds Dahua main stream URL', () => {
    const url = buildRtspUrl(cam({ vendor: 'dahua' }));
    expect(url).toContain('/cam/realmonitor?channel=1&subtype=0');
  });

  it('builds Reolink main stream URL', () => {
    const url = buildRtspUrl(cam({ vendor: 'reolink' }));
    expect(url).toContain('/h264Preview_01_main');
  });

  it('respects rtspOverride', () => {
    const url = buildRtspUrl(cam({ rtspOverride: 'rtsp://192.168.1.5:8554/feed' }));
    expect(url).toBe('rtsp://192.168.1.5:8554/feed');
  });

  it('encodes special characters in password', () => {
    const url = buildRtspUrl(cam({ credentials: { username: 'u', password: 'a/b' } }));
    expect(url).not.toContain('/a/b@');
  });
});

describe('go2rtc integration', () => {
  it('generates stream config with ONVIF + RTSP fallback', () => {
    const cfg = cam({ vendor: 'hikvision' });
    const line = buildGo2rtcStream(cfg);
    expect(line).toContain('faa_cam-1:');
    expect(line).toContain('onvif://');
    expect(line).toContain('#input=rtsp/udp');
  });

  it('builds a full config file for multiple cameras', () => {
    const config = buildGo2rtcConfig([
      cam({ id: 'cam-1', vendor: 'hikvision' }),
      cam({ id: 'cam-2', vendor: 'dahua', host: '10.0.0.7' }),
    ]);
    expect(config).toContain('faa_cam-1:');
    expect(config).toContain('faa_cam-2:');
    expect(config).toContain('listen: ":1984"');
  });

  it('exposes WebRTC/HLS/snapshot URLs via hub', () => {
    const info = cameraStreamInfo(cam({}), 'http://hub:1984');
    expect(info.webrtcUrl).toContain('webrtc?src=faa_cam-1');
    expect(info.hlsUrl).toContain('api/stream.m3u8');
    expect(info.snapshotUrl).toContain('api/frame.jpeg');
    expect(info.go2rtcName).toBe('faa_cam-1');
    expect(cameraGo2rtcName('cam-x')).toBe('faa_cam-x');
  });
});

describe('vendor detection & validation', () => {
  it('detects vendors from raw URLs', () => {
    expect(detectVendorFromUrl('rtsp://x/Streaming/Channels/101')).toBe('hikvision');
    expect(detectVendorFromUrl('rtsp://x/cam/realmonitor?channel=1')).toBe('amcrest');
    expect(detectVendorFromUrl('rtsp://x/h264Preview_01_main')).toBe('reolink');
    expect(detectVendorFromUrl('rtsp://x/stream2')).toBe('tplink');
    expect(detectVendorFromUrl('rtsp://x/live')).toBeNull();
  });

  it('validates RTSP URLs', () => {
    expect(isValidRtspUrl('rtsp://192.168.1.100:554/stream')).toBe(true);
    expect(isValidRtspUrl('http://example.com')).toBe(false);
    expect(isValidRtspUrl('not a url')).toBe(false);
  });

  it('has Arabic placement labels', () => {
    expect(PLACEMENT_LABELS.field_overview).toContain('تكتيكي');
  });
});
