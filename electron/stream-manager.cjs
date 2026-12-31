const { spawn } = require('child_process');
const dns = require('dns');
const fs = require('fs');
const path = require('path');

const QUALITY_SPECS = {
  '480p30': { width: 480, height: 854, fps: 30 },
  '720p30': { width: 720, height: 1280, fps: 30 },
  '720p60': { width: 720, height: 1280, fps: 60 },
  '1080p30': { width: 1080, height: 1920, fps: 30 },
  '1080p60': { width: 1080, height: 1920, fps: 60 },
};

function findSystemFfmpeg() {
  if (process.platform === 'win32') return null;
  const knownPaths = [
    '/usr/bin/ffmpeg',
    '/usr/local/bin/ffmpeg',
    '/snap/bin/ffmpeg',
    '/opt/homebrew/bin/ffmpeg',
  ];
  for (const p of knownPaths) {
    if (fs.existsSync(p)) return p;
  }
  const pathEnv = process.env.PATH || '';
  for (const dir of pathEnv.split(path.delimiter)) {
    if (!dir) continue;
    const full = path.join(dir, 'ffmpeg');
    if (fs.existsSync(full)) return full;
  }
  return null;
}

function getBundledFfmpegCandidates() {
  const candidates = [];
  if (process.resourcesPath) {
    if (process.platform === 'win32') {
      candidates.push(path.join(process.resourcesPath, 'ffmpeg', 'ffmpeg.exe'));
    } else {
      candidates.push(path.join(process.resourcesPath, 'ffmpeg', 'ffmpeg'));
    }
  }
  if (process.platform === 'win32') {
    candidates.push(path.join(__dirname, '..', 'node_modules', 'ffmpeg-static', 'ffmpeg.exe'));
  } else {
    candidates.push(path.join(__dirname, '..', 'node_modules', 'ffmpeg-static', 'ffmpeg'));
  }
  try {
    const pkgPath = require('ffmpeg-static');
    if (pkgPath) candidates.push(pkgPath);
  } catch {
    // Optional in dev if system ffmpeg is available
  }
  return candidates;
}

function resolveFfmpegCandidates() {
  const ordered = [];
  const seen = new Set();
  const pushUnique = (bin) => {
    if (!bin || seen.has(bin)) return;
    seen.add(bin);
    ordered.push(bin);
  };

  // On Linux, prefer native system ffmpeg first (uses real glibc/NSS/DNS and avoids static binary segfaults)
  if (process.platform !== 'win32') {
    const sys = findSystemFfmpeg();
    if (sys) pushUnique(sys);
  }

  for (const candidate of getBundledFfmpegCandidates()) {
    if (candidate && fs.existsSync(candidate)) {
      if (process.platform !== 'win32') {
        try {
          fs.chmodSync(candidate, 0o755);
        } catch {
          // Read-only AppImage mounts already preserve executable permissions
        }
      }
      pushUnique(candidate);
    }
  }

  pushUnique('ffmpeg');
  return ordered;
}

function resolveFfmpegPath() {
  return resolveFfmpegCandidates()[0] || 'ffmpeg';
}

function buildCleanFfmpegEnv() {
  const env = { ...process.env };
  if (process.platform !== 'win32') {
    // Strip AppImage/Electron library overrides so spawned ffmpeg never loads incompatible shared libs
    delete env.LD_LIBRARY_PATH;
    delete env.LD_PRELOAD;
    delete env.GTK_PATH;
    delete env.GIO_MODULE_DIR;
    delete env.PYTHONHOME;
    delete env.PYTHONPATH;
    delete env.APPDIR;
    delete env.APPIMAGE;
    delete env.ARGV0;
  }
  return env;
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
  return { base, key, url: `${base}/${key}` };
}

async function resolveRtmpIpv4Url(target) {
  // Plain rtmp:// can connect via IPv4 directly, avoiding static-glibc getaddrinfo() SIGSEGV on Linux
  if (!/^rtmp:\/\//i.test(target.base)) return null;
  try {
    const parsed = new URL(target.base);
    const host = parsed.hostname;
    if (!host || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return null;
    const { address } = await dns.promises.lookup(host, { family: 4 });
    if (!address) return null;
    const portPart = parsed.port ? `:${parsed.port}` : '';
    const pathPart = parsed.pathname.replace(/\/+$/, '');
    return `rtmp://${address}${portPart}${pathPart}/${target.key}`;
  } catch {
    return null;
  }
}

function redactSecret(text, secret) {
  if (!text) return '';
  const trimmed = String(secret || '').trim();
  if (!trimmed) return String(text);
  return String(text).split(trimmed).join('***');
}

function buildFfmpegArgs(spec, videoBitrateKbps, audioBitrateKbps, hasAudio, targetUrl) {
  const gop = spec.fps * 2;
  // Strictly 9:16 portrait output (scale-to-fit + pad to exact WxH, SAR 1:1)
  const vf = `scale=${spec.width}:${spec.height}:force_original_aspect_ratio=decrease,pad=${spec.width}:${spec.height}:(ow-iw)/2:(oh-ih)/2:black,setsar=1,fps=${spec.fps}`;

  const args = [
    '-hide_banner',
    '-loglevel', 'warning',
    '-fflags', '+genpts',
    '-thread_queue_size', '128',
    '-analyzeduration', '1000000',
    '-probesize', '1000000',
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

  return args;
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
    this.sessionId = 0;
    this.headerChunks = [];
    this.headerBytes = 0;
  }

  getStatus() {
    const bin = resolveFfmpegPath();
    this.ffmpegPath = bin;
    return {
      available: bin === 'ffmpeg' || fs.existsSync(bin),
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

    let target;
    try {
      target = buildTargetUrl(config.rtmpUrl, config.streamKey);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid stream settings';
      this.emitStatus('error', msg);
      return { ok: false, error: msg };
    }

    const spec = QUALITY_SPECS[config.quality] || QUALITY_SPECS['720p30'];
    const videoBitrateKbps = clampInt(config.videoBitrateKbps, 800, 12000, 4500);
    const audioBitrateKbps = clampInt(config.audioBitrateKbps, 64, 320, 128);
    const hasAudio = Boolean(config.hasAudio);

    const candidates = resolveFfmpegCandidates();
    this.ffmpegPath = candidates[0] || 'ffmpeg';
    this.activeSecret = target.key;
    this.stopping = false;
    this.headerChunks = [];
    this.headerBytes = 0;
    const mySessionId = ++this.sessionId;

    this.emitStatus(
      'starting',
      `Connecting (${spec.width}×${spec.height} @ ${spec.fps}fps, ${videoBitrateKbps}k)...`,
    );

    const attempts = [];
    for (const bin of candidates) {
      attempts.push({ bin, useIpv4: false });
    }
    // On Linux, also try resolving rtmp:// hostname via Node DNS if static ffmpeg segfaults in getaddrinfo()
    if (process.platform !== 'win32' && /^rtmp:\/\//i.test(target.base)) {
      const sysBin = findSystemFfmpeg();
      const staticFallback =
        candidates.find((c) => c !== 'ffmpeg' && c !== sysBin) || candidates[0] || 'ffmpeg';
      attempts.push({ bin: staticFallback, useIpv4: true });
    }

    this.launchAttempt(mySessionId, attempts, 0, target, spec, videoBitrateKbps, audioBitrateKbps, hasAudio);
    return { ok: true };
  }

  launchAttempt(sessionId, attempts, attemptIndex, target, spec, videoBitrateKbps, audioBitrateKbps, hasAudio) {
    if (sessionId !== this.sessionId || this.stopping) return;
    const attempt = attempts[attemptIndex];
    if (!attempt) return;

    const runWithUrl = (targetUrl) => {
      if (sessionId !== this.sessionId || this.stopping) return;
      const args = buildFfmpegArgs(spec, videoBitrateKbps, audioBitrateKbps, hasAudio, targetUrl);
      const startedAt = Date.now();
      let lastStderr = '';
      let advanced = false;

      const tryNextAttempt = (reason) => {
        if (advanced || sessionId !== this.sessionId || this.stopping) return;
        const nextIdx = attemptIndex + 1;
        const elapsedMs = Date.now() - startedAt;
        // Only auto-fallback if ffmpeg died early (before streaming stably) and another attempt exists
        if (nextIdx < attempts.length && elapsedMs < 8000) {
          advanced = true;
          console.warn(`[FFmpeg] Attempt ${attemptIndex + 1} (${attempt.bin}) failed early (${reason}); trying fallback...`);
          this.launchAttempt(sessionId, attempts, nextIdx, target, spec, videoBitrateKbps, audioBitrateKbps, hasAudio);
          return;
        }
        this.activeSecret = '';
        this.stopping = false;
        console.error(`[FFmpeg] Stream stopped (${attempt.bin}): ${reason}`);
        this.emitStatus('error', `Stream stopped: ${reason}`);
      };

      try {
        const proc = spawn(attempt.bin, args, {
          stdio: ['pipe', 'ignore', 'pipe'],
          windowsHide: true,
          env: buildCleanFfmpegEnv(),
        });
        this.proc = proc;
        this.ffmpegPath = attempt.bin;

        // Replay cached WebM header chunk(s) when retrying on a fallback ffmpeg binary
        if (attemptIndex > 0 && this.headerChunks.length > 0 && proc.stdin && !proc.stdin.destroyed) {
          for (const hChunk of this.headerChunks) {
            try {
              proc.stdin.write(hChunk);
            } catch {
              // Ignore
            }
          }
        }

        proc.stdin.on('error', () => {
          // Pipe closed while stopping or after FFmpeg exited
        });

        proc.stderr.on('data', (chunk) => {
          const text = redactSecret(chunk.toString('utf8').trim(), this.activeSecret);
          if (text) {
            const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
            if (lines.length > 0) {
              lastStderr = lines.slice(-2).join(' | ');
            }
          }
        });

        proc.on('error', (err) => {
          if (this.proc === proc) this.proc = null;
          if (sessionId !== this.sessionId || this.stopping) return;
          const msg =
            err && err.code === 'ENOENT'
              ? `FFmpeg binary not found (${attempt.bin})`
              : err.message;
          tryNextAttempt(msg);
        });

        proc.on('close', (code, signal) => {
          if (this.proc === proc) this.proc = null;
          if (sessionId !== this.sessionId) return;
          if (this.stopping || code === 0) {
            this.activeSecret = '';
            this.stopping = false;
            this.emitStatus('idle', '');
            return;
          }
          const exitDesc = signal ? `killed by ${signal}` : `code ${code}`;
          const hint = lastStderr ? `${lastStderr.slice(0, 140)} (${exitDesc})` : exitDesc;
          tryNextAttempt(hint);
        });

        this.emitStatus('live', `${spec.width}×${spec.height} · ${spec.fps}fps · ${videoBitrateKbps}k`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Could not start FFmpeg';
        tryNextAttempt(msg);
      }
    };

    if (attempt.useIpv4) {
      resolveRtmpIpv4Url(target)
        .then((ipv4Url) => {
          if (ipv4Url) {
            runWithUrl(ipv4Url);
          } else if (sessionId === this.sessionId && !this.stopping) {
            const nextIdx = attemptIndex + 1;
            if (nextIdx < attempts.length) {
              this.launchAttempt(sessionId, attempts, nextIdx, target, spec, videoBitrateKbps, audioBitrateKbps, hasAudio);
            } else {
              this.emitStatus('error', 'Stream stopped: FFmpeg crashed and DNS lookup failed.');
            }
          }
        })
        .catch(() => {
          this.emitStatus('error', 'Stream stopped: DNS lookup failed.');
        });
    } else {
      runWithUrl(target.url);
    }
  }

  writeChunk(chunk) {
    try {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      if (buf.length === 0) return;
      // Retain initial WebM EBML header chunk(s) so Linux fallback attempts can start cleanly
      if (this.headerBytes < 512 * 1024 && this.headerChunks.length < 2) {
        this.headerChunks.push(buf);
        this.headerBytes += buf.length;
      }
      if (!this.proc || !this.proc.stdin || this.proc.stdin.destroyed || this.proc.stdin.writableEnded) {
        return;
      }
      this.proc.stdin.write(buf);
    } catch {
      // Ignore write races during stop
    }
  }

  stop() {
    this.sessionId += 1;
    this.headerChunks = [];
    this.headerBytes = 0;
    const proc = this.proc;
    if (!proc) {
      this.activeSecret = '';
      this.stopping = false;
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
      if (proc && !proc.killed) {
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
  resolveFfmpegCandidates,
  buildCleanFfmpegEnv,
};
