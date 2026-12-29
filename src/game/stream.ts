import type { StreamQualityId, StreamSettings, StreamStatusPayload } from './types';

export interface StreamQualityOption {
  id: StreamQualityId;
  label: string;
  width: number;
  height: number;
  fps: number;
  recommendedBitrateKbps: number;
}

export const DEFAULT_RTMP_URL = 'rtmp://a.rtmp.youtube.com/live2';

export const STREAM_QUALITY_OPTIONS: StreamQualityOption[] = [
  { id: '480p30', label: '480p · 30 fps (9:16)', width: 480, height: 854, fps: 30, recommendedBitrateKbps: 2500 },
  { id: '720p30', label: '720p · 30 fps (9:16)', width: 720, height: 1280, fps: 30, recommendedBitrateKbps: 4500 },
  { id: '720p60', label: '720p · 60 fps (9:16)', width: 720, height: 1280, fps: 60, recommendedBitrateKbps: 6000 },
  { id: '1080p30', label: '1080p · 30 fps (9:16)', width: 1080, height: 1920, fps: 30, recommendedBitrateKbps: 6000 },
  { id: '1080p60', label: '1080p · 60 fps (9:16)', width: 1080, height: 1920, fps: 60, recommendedBitrateKbps: 8000 },
];

export const VIDEO_BITRATE_OPTIONS = [2500, 3500, 4500, 6000, 8000] as const;
export const AUDIO_BITRATE_OPTIONS = [96, 128, 192] as const;

export const DEFAULT_STREAM_SETTINGS: StreamSettings = {
  enabled: false,
  streamKey: '',
  rtmpUrl: DEFAULT_RTMP_URL,
  quality: '720p30',
  videoBitrateKbps: 4500,
  audioBitrateKbps: 128,
};

export function getStreamQualityOption(id: StreamQualityId): StreamQualityOption {
  return STREAM_QUALITY_OPTIONS.find((q) => q.id === id) ?? STREAM_QUALITY_OPTIONS[1];
}

export function normalizeStreamSettings(raw?: Partial<StreamSettings> | null): StreamSettings {
  const validQuality = STREAM_QUALITY_OPTIONS.some((q) => q.id === raw?.quality)
    ? (raw!.quality as StreamQualityId)
    : DEFAULT_STREAM_SETTINGS.quality;
  const rawVideoBr = Number(raw?.videoBitrateKbps);
  const rawAudioBr = Number(raw?.audioBitrateKbps);
  return {
    enabled: Boolean(raw?.enabled),
    streamKey: typeof raw?.streamKey === 'string' ? raw.streamKey : '',
    rtmpUrl:
      typeof raw?.rtmpUrl === 'string' && raw.rtmpUrl.trim()
        ? raw.rtmpUrl.trim()
        : DEFAULT_RTMP_URL,
    quality: validQuality,
    videoBitrateKbps:
      Number.isFinite(rawVideoBr) && rawVideoBr >= 800 && rawVideoBr <= 12000
        ? Math.round(rawVideoBr)
        : DEFAULT_STREAM_SETTINGS.videoBitrateKbps,
    audioBitrateKbps:
      Number.isFinite(rawAudioBr) && rawAudioBr >= 64 && rawAudioBr <= 320
        ? Math.round(rawAudioBr)
        : DEFAULT_STREAM_SETTINGS.audioBitrateKbps,
  };
}

export interface FlightStreamBridge {
  getStatus: () => Promise<StreamStatusPayload>;
  start: (config: {
    streamKey: string;
    rtmpUrl: string;
    quality: StreamQualityId;
    videoBitrateKbps: number;
    audioBitrateKbps: number;
    hasAudio: boolean;
  }) => Promise<{ ok: boolean; error?: string }>;
  sendChunk: (chunk: ArrayBuffer) => void;
  stop: () => Promise<{ ok: boolean }>;
  onStatus: (cb: (status: StreamStatusPayload) => void) => () => void;
}

declare global {
  interface Window {
    flightStream?: FlightStreamBridge;
  }
}

export function isElectronStreamingAvailable(): boolean {
  return typeof window !== 'undefined' && Boolean(window.flightStream);
}

function pickSupportedMimeType(hasAudio: boolean): string {
  const candidates = hasAudio
    ? [
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=h264,opus',
        'video/webm',
      ]
    : [
        'video/webm;codecs=vp8',
        'video/webm;codecs=vp9',
        'video/webm;codecs=h264',
        'video/webm',
      ];
  for (const mime of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
      return mime;
    }
  }
  return '';
}

export class LiveStreamClient {
  private recorder: MediaRecorder | null = null;
  private videoStream: MediaStream | null = null;
  private unsubscribeStatus: (() => void) | null = null;
  private stopped = false;

  async start(
    settings: StreamSettings,
    audioStream: MediaStream | null,
    onStatus: (status: StreamStatusPayload) => void,
  ): Promise<void> {
    this.stopped = false;
    const bridge = window.flightStream;
    if (!bridge) {
      onStatus({
        available: false,
        state: 'error',
        message: 'Native FFmpeg streaming runs inside the desktop .exe app.',
      });
      return;
    }

    const key = settings.streamKey.trim();
    if (!key) {
      onStatus({
        available: true,
        state: 'error',
        message: 'Enter a YouTube stream key first.',
      });
      return;
    }

    this.unsubscribeStatus = bridge.onStatus((status) => {
      if (!this.stopped) onStatus(status);
    });

    onStatus({ available: true, state: 'starting', message: 'Starting 9:16 FFmpeg stream...' });

    const spec = getStreamQualityOption(settings.quality);

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: spec.fps, max: spec.fps },
          width: { ideal: spec.width },
          height: { ideal: spec.height },
        },
        audio: false,
      });

      if (this.stopped) {
        displayStream.getTracks().forEach((t) => t.stop());
        return;
      }

      this.videoStream = displayStream;
      const videoTrack = displayStream.getVideoTracks()[0];
      if (!videoTrack) {
        throw new Error('Could not capture the game window.');
      }

      const audioTracks = audioStream ? audioStream.getAudioTracks().filter((t) => t.readyState === 'live') : [];
      const hasAudio = audioTracks.length > 0;
      const combinedStream = new MediaStream([videoTrack, ...audioTracks]);

      const startRes = await bridge.start({
        streamKey: key,
        rtmpUrl: settings.rtmpUrl || DEFAULT_RTMP_URL,
        quality: settings.quality,
        videoBitrateKbps: settings.videoBitrateKbps,
        audioBitrateKbps: settings.audioBitrateKbps,
        hasAudio,
      });

      if (!startRes.ok || this.stopped) {
        this.cleanupTracks();
        if (!this.stopped) {
          onStatus({
            available: true,
            state: 'error',
            message: startRes.error || 'Failed to start FFmpeg.',
          });
        }
        return;
      }

      const mimeType = pickSupportedMimeType(hasAudio);
      const recorderOptions: MediaRecorderOptions = {
        videoBitsPerSecond: Math.max(1_000_000, settings.videoBitrateKbps * 1000),
        audioBitsPerSecond: Math.max(64_000, settings.audioBitrateKbps * 1000),
      };
      if (mimeType) recorderOptions.mimeType = mimeType;

      const recorder = new MediaRecorder(combinedStream, recorderOptions);
      this.recorder = recorder;

      recorder.ondataavailable = (event) => {
        if (this.stopped || !event.data || event.data.size === 0) return;
        event.data
          .arrayBuffer()
          .then((buf) => {
            if (!this.stopped && window.flightStream) {
              window.flightStream.sendChunk(buf);
            }
          })
          .catch(() => undefined);
      };

      recorder.onerror = () => {
        if (!this.stopped) {
          onStatus({
            available: true,
            state: 'error',
            message: 'Screen capture stopped unexpectedly.',
          });
        }
      };

      videoTrack.addEventListener('ended', () => {
        if (!this.stopped) {
          void this.stop();
        }
      });

      recorder.start(500);
    } catch (err) {
      this.cleanupTracks();
      const msg = err instanceof Error ? err.message : 'Could not start live stream.';
      onStatus({ available: true, state: 'error', message: msg });
    }
  }

  private cleanupTracks(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // Ignore
      }
    }
    this.recorder = null;
    if (this.videoStream) {
      this.videoStream.getTracks().forEach((t) => t.stop());
      this.videoStream = null;
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.cleanupTracks();
    if (this.unsubscribeStatus) {
      this.unsubscribeStatus();
      this.unsubscribeStatus = null;
    }
    if (window.flightStream) {
      await window.flightStream.stop().catch(() => undefined);
    }
  }
}
