// Camera integration module - connecting ordinary CCTV/IP cameras (RTSP/ONVIF)
// to the academy analysis platform. The camera feed becomes a source of video
// for match/training analysis without requiring proprietary hardware (Veo, etc).

export type CameraVendor =
  | 'hikvision'
  | 'dahua'
  | 'reolink'
  | 'tplink'
  | 'amcrest'
  | 'sv3c'
  | 'generic_rtsp';

export type CameraStatus = 'offline' | 'connecting' | 'online' | 'error';

export type CameraPlacement =
  | 'field_overview'   // whole field (main tactical camera)
  | 'field_side'       // side view (tracking / line decisions)
  | 'goal_left'
  | 'goal_right'
  | 'training_area'
  | 'gym';

export interface CameraCredentials {
  username: string;
  password: string;
}

export interface CameraConfig {
  id: string;
  academyId: string;
  name: string;
  vendor: CameraVendor;
  host: string;              // IP or hostname
  port: number;              // default 554
  credentials: CameraCredentials;
  /** sub-stream or main stream path; default per vendor */
  stream?: 'main' | 'sub';
  placement?: CameraPlacement;
  /** optional override for RTSP url */
  rtspOverride?: string;
  status?: CameraStatus;
  lastSeenAt?: string;
  isActive?: boolean;
}

export interface CameraStreamInfo {
  cameraId: string;
  name: string;
  rtspUrl: string;
  /** go2rtc stream name (used by the media hub) */
  go2rtcName: string;
  /** low-latency browser URLs exposed by go2rtc */
  webrtcUrl: string;
  hlsUrl: string;
  snapshotUrl: string;
}

/** Standard RTSP port for CCTV. */
export const DEFAULT_RTSP_PORT = 554;

/**
 * Builds the vendor-specific RTSP URL. Most CCTV cameras expose a main stream
 * (high quality, for analysis) and a sub stream (low bandwidth, for live grid).
 */
export function buildRtspUrl(cfg: CameraConfig): string {
  if (cfg.rtspOverride) return cfg.rtspOverride;
  const { username, password } = cfg.credentials;
  const base = `rtsp://${username}:${encodeURIComponent(password)}@${cfg.host}:${cfg.port || DEFAULT_RTSP_PORT}`;

  switch (cfg.vendor) {
    case 'hikvision': {
      // Hikvision: /Streaming/Channels/101 (main) or 102 (sub)
      const ch = cfg.stream === 'sub' ? '102' : '101';
      return `${base}/Streaming/Channels/${ch}`;
    }
    case 'dahua': {
      // Dahua: /cam/realmonitor?channel=1&subtype=0 (main) or 1 (sub)
      const sub = cfg.stream === 'sub' ? 1 : 0;
      return `${base}/cam/realmonitor?channel=1&subtype=${sub}&unicast=true&proto=Onvif`;
    }
    case 'reolink': {
      // Reolink: /h264Preview_01_main or _sub
      const s = cfg.stream === 'sub' ? '_sub' : '_main';
      return `${base}/h264Preview_01${s}`;
    }
    case 'tplink': {
      // TP-Link: /stream1 (main) or /stream2 (sub)
      const s = cfg.stream === 'sub' ? 'stream2' : 'stream1';
      return `${base}/${s}`;
    }
    case 'amcrest': {
      // Amcrest: /cam/realmonitor?channel=1&subtype=0 (main)
      const sub = cfg.stream === 'sub' ? 1 : 0;
      return `${base}/cam/realmonitor?channel=1&subtype=${sub}`;
    }
    case 'sv3c':
      return `${base}/stream1`;
    case 'generic_rtsp':
    default:
      return `${base}/live`;
  }
}

/**
 * ONVIF stream URI for cameras that support the standard (auto-discovery
 * path). go2rtc can resolve the actual RTSP path via GetProfiles/GetStreamUri.
 */
export function buildOnvifUrl(cfg: CameraConfig): string {
  const { username, password } = cfg.credentials;
  const port = cfg.port === DEFAULT_RTSP_PORT ? 8000 : cfg.port; // ONVIF default 8000
  const sub = cfg.stream === 'sub' ? 'MediaProfile00001' : 'MediaProfile00000';
  return `onvif://${username}:${encodeURIComponent(password)}@${cfg.host}:${port}?subtype=${sub}`;
}

/**
 * Creates the go2rtc stream configuration line for a camera. go2rtc consumes
 * RTSP/ONVIF and exposes WebRTC + HLS + snapshots to the browser with
 * sub-second latency - this is how ordinary CCTV becomes viewable in our app.
 */
export function buildGo2rtcStream(cfg: CameraConfig): string {
  const name = cameraGo2rtcName(cfg.id);
  const rtsp = buildRtspUrl(cfg);
  const onvif = buildOnvifUrl(cfg);
  // Primary source = ONVIF (auto codec detect), fallback = RTSP (TCP preferred)
  return `${name}:\n  - ${onvif}\n  - ${rtsp}#input=rtsp/udp`;
}

export function cameraGo2rtcName(cameraId: string): string {
  return `faa_${cameraId}`;
}

/**
 * Builds the full set of viewable stream URLs exposed by the go2rtc hub.
 * `hubBaseUrl` is e.g. http://camera-hub:1984 (or via reverse proxy).
 */
export function cameraStreamInfo(cfg: CameraConfig, hubBaseUrl: string): CameraStreamInfo {
  const name = cameraGo2rtcName(cfg.id);
  const enc = encodeURIComponent(name);
  return {
    cameraId: cfg.id,
    name: cfg.name,
    rtspUrl: buildRtspUrl(cfg),
    go2rtcName: name,
    webrtcUrl: `${hubBaseUrl}/webrtc?src=${enc}`,
    hlsUrl: `${hubBaseUrl}/api/stream.m3u8?src=${enc}`,
    snapshotUrl: `${hubBaseUrl}/api/frame.jpeg?src=${enc}`,
  };
}

/**
 * Heuristic detection of likely vendor from a raw RTSP URL path, so that
 * generic "just give me the URL" onboarding still tags the vendor.
 */
export function detectVendorFromUrl(url: string): CameraVendor | null {
  if (/Streaming\/Channels/i.test(url)) return 'hikvision';
  if (/realmonitor/i.test(url)) return 'amcrest';
  if (/h264Preview/i.test(url)) return 'reolink';
  if (/\/stream[12]$/i.test(url)) return 'tplink';
  return null;
}

/**
 * Validates that the RTSP URL is well-formed (scheme, host) - quick sanity
 * check before attempting a connection. Regex-based to stay runtime-agnostic
 * (no DOM/URL dependency).
 */
const RTSP_RE = /^rtsp:\/\/[^\/\s@]+@?[^\/\s]+(:[0-9]{1,5})?\/?[^\s]*$/;

export function isValidRtspUrl(url: string): boolean {
  return RTSP_RE.test(url);
}

/** Human-readable Arabic label per placement. */
export const PLACEMENT_LABELS: Record<CameraPlacement, string> = {
  field_overview: 'الميدان كاملاً (تكتيكي)',
  field_side: 'جانب الملعب (تتبع/خطوط)',
  goal_left: 'مرمى أيسر',
  goal_right: 'مرمى أيمن',
  training_area: 'منطقة التدريب',
  gym: 'قاعة الإعداد البدني',
};

/** go2rtc YAML snippet used to write a multi-camera hub config. */
export function buildGo2rtcConfig(cameras: CameraConfig[]): string {
  const lines: string[] = [
    '# Football Academy Analyzer - camera hub config',
    '# Generated from the academy camera registry',
    '# Serve: go2rtc --config camerashub.yaml',
    '',
    'log:',
    '  level: info',
    'api:',
    '  listen: ":1984"',
    'webrtc:',
    '  listen: ":8555"',
    '',
    'streams:',
  ];
  for (const cam of cameras) {
    lines.push(buildGo2rtcStream(cam));
  }
  return lines.join('\n') + '\n';
}
