const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const QUALITY_SPECS = {
  '480p30': { width: 480, height: 854, fps: 30 },
  '720p30': { width: 720, height: 1280, fps: 30 },
  '720p60': { width: 720, height: 1280, fps: 60 },
  '1080p30': { width: 1080, height: 1920, fps: 30 },
  '1080p60': { width: 1080, height: 1920, fps: 60 },
};

function resolveFfmpegPath() {
  const candidates = [];
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'ffmpeg', 'ffmpeg.exe'));
    candidates.push(path.join(process.resourcesPath, 'ffmpeg', 'ffmpeg'));
  }
  candidates.push(path.join(__dirname, '..', 'node_modules', 'ffmpeg-static', 'ffmpeg.exe'));
  candidates.push(path.join(__dirname, '..', 'node_modules', 'ffmpeg-static', 'ffmpeg'));
  try {
    const pkgPath = require('ffmpeg-static');
    if (pkgPath) candidates.push(pkgPath);
  } catch {
    // Optional in dev if system ffmpeg is available
  }

  for (const candidate of candidates) {
    if (candidate && fs.existsSync(candidate)) {
      if (process.platform !== 'win32') {
        try {
          fs.chmodSync(candidate, 0o755);
        } catch {
          // Read-only AppImage mounts already ship executable permissions
        }
      }
      return candidate;
    }
  }
  return 'ffmpeg';
}

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function buildTargetUrl(rtmpUrl, streamKey) {
  const base = String(rtmpUrl || 'rtmp://a.rtmp.youtube.com/live2').trim().replace(/\/+$/, '');
  const key = String(streamKey || '').trim();
  if (!/^rtmps?:\/\/.+/i.test(base)) {
    throw new Error('RTMP URL must start with rtmp:// or rtmps://');
  }
  if (!key) {
    throw new Error('YouTube stream key is required.');
  }
  return `${base}/${key}`;
}

function redactSecret(text, secret) {
  if (!text) return '';
  const trimmed = String(secret || '').trim();
  if (!trimmed) return String(text);
  return String(text).split(trimmed).join('***');
}

class FfmpegStreamManager {
  constructor(onStatus) {
    this.onStatus = onStatus;
    this.proc = null;
    this.state = 'idle';
    this.message = '';
    this.activeSecret = '';
    this.ffmpegPath = resolveFfmpegPath();
    this.stopping = false;
  }

  getStatus() {
    return {
      available: this.ffmpegPath === 'ffmpeg' || fs.existsSync(this.ffmpegPath),
      state: this.state,
      message: this.message,
    };
  }

  emitStatus(state, message = '') {
    this.state = state;
    this.message = redactSecret(message, this.activeSecret);
    if (typeof this.onStatus === 'function') {
      this.onStatus({
        available: this.getStatus().available,
        state: this.state,
        message: this.message,
      });
    }
  }

  start(config = {}) {
    if (this.proc) {
      this.stop();
    }

    const ffmpegBin = resolveFfmpegPath();
    this.ffmpegPath = ffmpegBin;

    let targetUrl;
    const key = String(config.streamKey || '').trim();
    try {
      targetUrl = buildTargetUrl(config.rtmpUrl, key);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid stream settings';
      this.emitStatus('error', msg);
      return { ok: false, error: msg };
    }

    const spec = QUALITY_SPECS[config.quality] || QUALITY_SPECS['720p30'];
    const videoBitrateKbps = clampInt(config.videoBitrateKbps, 800, 12000, 4500);
    const audioBitrateKbps = clampInt(config.audioBitrateKbps, 64, 320, 128);
    const hasAudio = Boolean(config.hasAudio);
    const gop = spec.fps * 2;

    // Strictly 9:16 portrait output (scale-to-fit + pad to exact WxH, SAR 1:1)
    const vf = `scale=${spec.width}:${spec.height}:force_original_aspect_ratio=decrease,pad=${spec.width}:${spec.height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${spec.fps}`;

    const args = [
      '-loglevel', 'warning',
      '-fflags', '+genpts',
      '-thread_queue_size', '512',
      '-i', 'pipe:0',
    ];

    if (!hasAudio) {
      args.push(
        '-f', 'lavfi',
        '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100',
        '-map', '0:v:0',
        '-map', '1:a:0',
        '-shortest',
      );
    }

    args.push(
      '-vf', vf,
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-tune', 'zerolatency',
      '-profile:v', 'high',
      '-pix_fmt', 'yuv420p',
      '-r', String(spec.fps),
      '-g', String(gop),
      '-keyint_min', String(gop),
      '-sc_threshold', '0',
      '-b:v', `${videoBitrateKbps}k`,
      '-maxrate', `${videoBitrateKbps}k`,
      '-bufsize', `${videoBitrateKbps * 2}k`,
      '-c:a', 'aac',
      '-b:a', `${audioBitrateKbps}k`,
      '-ar', '44100',
      '-ac', '2',
      '-f', 'flv',
      '-flvflags', 'no_duration_filesize',
      targetUrl,
    );

    this.activeSecret = key;
    this.stopping = false;
    this.emitStatus('starting', `Connecting (${spec.width}×${spec.height} @ ${spec.fps}fps, ${videoBitrateKbps}k)...`);

    try {
      const proc = spawn(ffmpegBin, args, {
        stdio: ['pipe', 'ignore', 'pipe'],
        windowsHide: true,
      });
      this.proc = proc;
      let lastStderr = '';

      proc.stdin.on('error', () => {
        // Pipe closed while stopping or after FFmpeg exited
      });

      proc.stderr.on('data', (chunk) => {
        const line = redactSecret(chunk.toString('utf8').trim(), this.activeSecret);
        if (line) {
          lastStderr = line.split(/\r?\n/).pop() || line;
        }
      });

      proc.on('error', (err) => {
        if (this.proc !== proc) return;
        this.proc = null;
        this.activeSecret = '';
        const msg =
          err && err.code === 'ENOENT'
            ? 'FFmpeg was not found. Reinstall the app or install FFmpeg.'
            : `FFmpeg failed to start: ${err.message}`;
        this.emitStatus('error', msg);
      });

      proc.on('close', (code) => {
        if (this.proc !== proc) return;
        this.proc = null;
        const wasStopping = this.stopping;
        const errHint = lastStderr;
        this.activeSecret = '';
        this.stopping = false;
        if (wasStopping || code === 0) {
          this.emitStatus('idle', '');
        } else {
          const safeHint = errHint ? errHint.slice(0, 120) : `code ${code}`;
          this.emitStatus('error', `Stream stopped: ${safeHint}`);
        }
      });

      // Mark live once process spawned and stdin is open
      this.emitStatus('live', `${spec.width}×${spec.height} · ${spec.fps}fps · ${videoBitrateKbps}k`);
      return { ok: true };
    } catch (err) {
      this.proc = null;
      this.activeSecret = '';
      const msg = err instanceof Error ? err.message : 'Could not start FFmpeg';
      this.emitStatus('error', msg);
      return { ok: false, error: msg };
    }
  }

  writeChunk(chunk) {
    if (!this.proc || !this.proc.stdin || this.proc.stdin.destroyed || this.proc.stdin.writableEnded) {
      return;
    }
    try {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (buf.length > 0) {
        this.proc.stdin.write(buf);
      }
    } catch {
      // Ignore write races during stop
    }
  }

  stop() {
    const proc = this.proc;
    if (!proc) {
      this.emitStatus('idle', '');
      return { ok: true };
    }
    this.stopping = true;
    this.emitStatus('stopping', 'Stopping stream...');
    try {
      if (proc.stdin && !proc.stdin.destroyed && !proc.stdin.writableEnded) {
        proc.stdin.end();
      }
    } catch {
      // Ignore
    }
    const killTimer = setTimeout(() => {
      if (this.proc === proc && !proc.killed) {
        try {
          proc.kill('SIGTERM');
        } catch {
          // Ignore
        }
      }
    }, 1500);
    proc.once('close', () => clearTimeout(killTimer));
    return { ok: true };
  }
}

module.exports = {
  FfmpegStreamManager,
  QUALITY_SPECS,
  resolveFfmpegPath,
};
