import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Eye, EyeOff, Music, Radio, Repeat, Volume2, X } from 'lucide-react';
import { probeYouTubeChat } from '../game/chat';
import { clearCustomSong, saveCustomSong } from '../game/musicStore';
import { parseApiKeys } from '../game/rules';
import {
  AUDIO_BITRATE_OPTIONS,
  DEFAULT_RTMP_URL,
  getStreamQualityOption,
  isElectronStreamingAvailable,
  STREAM_QUALITY_OPTIONS,
  VIDEO_BITRATE_OPTIONS,
} from '../game/stream';
import type { ChatWindowMode, GameSettings, StreamQualityId, StreamSettings } from '../game/types';

interface SettingsScreenProps {
  settings: GameSettings;
  onChange: (next: GameSettings) => void;
  onPlayYouTube: () => void;
  onPlayDemo: () => void;
}

export function SettingsScreen({
  settings,
  onChange,
  onPlayYouTube,
  onPlayDemo,
}: SettingsScreenProps) {
  const [validationError, setValidationError] = useState<string | null>(null);
  const [showStreamKey, setShowStreamKey] = useState(false);
  const [showAdvancedStream, setShowAdvancedStream] = useState(false);
  const [chatTestState, setChatTestState] = useState<{
    loading: boolean;
    ok?: boolean;
    message?: string;
  }>({ loading: false });
  const [musicError, setMusicError] = useState<string | null>(null);
  const songInputRef = useRef<HTMLInputElement | null>(null);
  const parsedKeys = parseApiKeys(settings.apiKey);
  const streamReadyInApp = isElectronStreamingAvailable();

  const handleTestChat = async () => {
    setChatTestState({ loading: true });
    const result = await probeYouTubeChat(settings.apiKey, settings.liveChatId);
    if (result.ok && result.resolvedLiveChatId && result.resolvedLiveChatId !== settings.liveChatId.trim()) {
      onChange({ ...settings, liveChatId: result.resolvedLiveChatId });
    }
    setChatTestState({ loading: false, ok: result.ok, message: result.message });
  };

  const handlePickSong = async (file: File | null) => {
    if (!file) return;
    setMusicError(null);
    try {
      const saved = await saveCustomSong(file);
      onChange({ ...settings, customSongName: saved.name });
    } catch {
      setMusicError('Could not save that audio file. Try an MP3, WAV, or OGG file.');
    }
    if (songInputRef.current) {
      songInputRef.current.value = '';
    }
  };

  const handleRemoveSong = async () => {
    setMusicError(null);
    await clearCustomSong();
    onChange({ ...settings, customSongName: null });
  };

  const updateField = <K extends keyof GameSettings>(key: K, value: GameSettings[K]) => {
    setValidationError(null);
    onChange({ ...settings, [key]: value });
  };

  const updateStream = <K extends keyof StreamSettings>(key: K, value: StreamSettings[K]) => {
    setValidationError(null);
    onChange({
      ...settings,
      stream: { ...settings.stream, [key]: value },
    });
  };

  const handleQualityChange = (quality: StreamQualityId) => {
    const preset = getStreamQualityOption(quality);
    setValidationError(null);
    onChange({
      ...settings,
      stream: {
        ...settings.stream,
        quality,
        videoBitrateKbps: preset.recommendedBitrateKbps,
      },
    });
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (parsedKeys.length === 0) {
      setValidationError('Enter at least one YouTube Data API key, or press Demo.');
      return;
    }
    if (!settings.liveChatId.trim()) {
      setValidationError('Enter a Live chat ID, or press Demo.');
      return;
    }
    if (settings.stream.enabled && !settings.stream.streamKey.trim()) {
      setValidationError('Enter a YouTube stream key, or turn off Go Live.');
      return;
    }
    setValidationError(null);
    onChange({ ...settings, chatSource: 'youtube' });
    onPlayYouTube();
  };

  const handleDemo = () => {
    if (settings.stream.enabled && !settings.stream.streamKey.trim()) {
      setValidationError('Enter a YouTube stream key, or turn off Go Live.');
      return;
    }
    setValidationError(null);
    onChange({ ...settings, chatSource: 'mock' });
    onPlayDemo();
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (parsedKeys.length > 0 && settings.liveChatId.trim()) {
          handleSubmit();
        } else {
          handleDemo();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  return (
    <main className="relative h-full w-full overflow-y-auto overflow-x-hidden bg-[#171228] flex items-center justify-center px-4 py-6 sm:py-10">
      {/* Golden-hour key-art backdrop */}
      <img
        src="./assets/aistudio/890101373_1798361377222820_ae21cc85.jpeg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 h-full w-full object-cover object-center"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-gradient-to-b from-[#1f1636]/75 via-[#1f1636]/45 to-[#171228]/80 lg:bg-gradient-to-r lg:from-[#171228]/88 lg:via-[#1f1636]/55 lg:to-transparent"
      />

      <div className="relative z-10 w-full max-w-[1040px] flex flex-col lg:flex-row items-center lg:items-center justify-between gap-8">
        {/* Left/Top Showcase Title Lockup over open sunset sky */}
        <section className="flex flex-col items-center lg:items-start text-center lg:text-left max-w-[440px] select-none">
          <svg
            viewBox="0 0 380 112"
            className="w-[300px] sm:w-[370px] h-auto drop-shadow-[0_6px_16px_rgba(16,10,28,0.65)]"
            role="img"
            aria-label="Flight of Nations"
          >
            <path
              d="M74 26 L154 26 L168 14 L190 6 L212 14 L226 26 L306 26 L284 36 L218 36 L190 45 L162 36 L96 36 Z"
              fill="#facc15"
              stroke="#231927"
              strokeWidth="2.8"
              strokeLinejoin="round"
            />
            <path
              d="M170 28 L186 24 L190 16 L194 24 L211 28 L195 31 L190 37 L185 31 Z"
              fill="#231927"
            />
            <text
              x="190"
              y="90"
              textAnchor="middle"
              fill="#fffaf0"
              stroke="#231927"
              strokeWidth="7"
              paintOrder="stroke fill"
              fontFamily="'Barlow Condensed', 'DM Sans', sans-serif"
              fontWeight="800"
              fontSize="48"
              letterSpacing="1.6"
            >
              FLIGHT OF NATIONS
            </text>
          </svg>
          <p className="mt-2 text-sm sm:text-base font-medium text-[#fffaf0]/95 hud-text-shadow max-w-[36ch]">
            Viewers type country names in live chat to launch, boost, and overtake in an endless 9:16 air race.
          </p>
          <p className="mt-3 text-xs font-medium text-[#fde6c4] hud-text-shadow">
            Press Demo for instant preview · Esc or bottom-left corner to exit
          </p>
        </section>

        {/* Crisp Aviation Broadcast Settings Card (Multi-API YouTube + Demo) */}
        <form
          onSubmit={handleSubmit}
          className="w-full max-w-[430px] rounded-xl bg-[#fffaf0]/96 border-2 border-[#231927] shadow-[0_22px_50px_rgba(14,9,24,0.55)] p-5 sm:p-6 space-y-4 text-[#231927]"
        >
          <div className="flex items-center justify-between border-b border-[#e4d5c3] pb-2">
            <h2 className="font-display text-lg font-extrabold tracking-wide uppercase text-[#231927]">
              YouTube Live Setup
            </h2>
            {parsedKeys.length > 0 && (
              <span className="text-[11px] font-bold text-[#15803d] tabular-nums">
                {parsedKeys.length} API {parsedKeys.length === 1 ? 'key' : 'keys'} ready
              </span>
            )}
          </div>

          {/* Multi-API Keys textarea */}
          <div className="space-y-1">
            <label
              htmlFor="youtube-api-keys"
              className="block text-xs font-bold tracking-wide text-[#5a4654] uppercase"
            >
              YouTube Data API keys
            </label>
            <textarea
              id="youtube-api-keys"
              rows={3}
              value={settings.apiKey}
              onChange={(e) => updateField('apiKey', e.target.value)}
              placeholder={'AIzaSy... (Key 1)\nAIzaSy... (Key 2 backup)\nAIzaSy... (Key 3 backup)'}
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-lg border border-[#d6c3b2] bg-white px-3 py-2 text-xs font-mono leading-relaxed text-[#231927] placeholder:text-[#9c8890] focus:border-[#d97706] focus:outline-none focus:ring-2 focus:ring-[#f59e0b]/30 resize-y"
            />
            <p className="text-[11px] leading-snug text-[#695663]">
              Paste one key per line or comma-separated. Automatically rotates to the next key when quota runs out.
            </p>
          </div>

          {/* Live chat ID (also accepts a YouTube Live URL or Video ID) */}
          <div className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="live-chat-id"
                className="block text-xs font-bold tracking-wide text-[#5a4654] uppercase"
              >
                Live chat ID or URL
              </label>
              <button
                type="button"
                data-testid="test-chat-btn"
                disabled={chatTestState.loading}
                onClick={() => void handleTestChat()}
                className="text-[11px] font-bold text-[#b45309] hover:text-[#92400e] disabled:opacity-50 cursor-pointer"
              >
                {chatTestState.loading ? 'Testing...' : 'Test chat'}
              </button>
            </div>
            <input
              id="live-chat-id"
              type="text"
              value={settings.liveChatId}
              onChange={(e) => {
                setChatTestState({ loading: false });
                updateField('liveChatId', e.target.value);
              }}
              placeholder="Cg0KC... or https://youtube.com/live/..."
              autoComplete="off"
              spellCheck={false}
              className="w-full min-h-[42px] rounded-lg border border-[#d6c3b2] bg-white px-3 py-2 text-sm text-[#231927] placeholder:text-[#9c8890] focus:border-[#d97706] focus:outline-none focus:ring-2 focus:ring-[#f59e0b]/30"
            />
            {chatTestState.message ? (
              <p
                role="status"
                className={`text-[11px] font-semibold leading-snug ${
                  chatTestState.ok ? 'text-[#15803d]' : 'text-[#b91c1c]'
                }`}
              >
                {chatTestState.ok ? '✓ ' : '✕ '}
                {chatTestState.message}
              </p>
            ) : (
              <p className="text-[11px] leading-snug text-[#695663]">
                Paste a <span className="font-medium text-[#2c2135]">Cg0KC...</span> live chat ID,
                video ID, or YouTube live link.
              </p>
            )}
          </div>

          {/* Local Background Music + Volume Slider (plays on stream too) */}
          <div className="rounded-lg border border-[#dfd0c0] bg-[#faf3e6]/70 px-3 py-2.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-bold tracking-wide text-[#231927] uppercase min-w-0">
                <Music className="h-3.5 w-3.5 text-[#5a4654] shrink-0" />
                <span className="truncate">
                  {settings.customSongName ? settings.customSongName : 'Game BGM (built-in)'}
                </span>
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <input
                  ref={songInputRef}
                  type="file"
                  accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.aac"
                  className="hidden"
                  onChange={(e) => void handlePickSong(e.target.files?.[0] ?? null)}
                />
                <button
                  type="button"
                  data-testid="add-song-btn"
                  onClick={() => songInputRef.current?.click()}
                  className="rounded-md border border-[#d6c3b2] bg-white px-2 py-1 text-[11px] font-bold text-[#231927] hover:bg-[#fff3d6] cursor-pointer"
                >
                  {settings.customSongName ? 'Change' : 'Add song'}
                </button>
                {settings.customSongName && (
                  <button
                    type="button"
                    aria-label="Remove custom song"
                    onClick={() => void handleRemoveSong()}
                    className="rounded-md border border-[#d6c3b2] bg-white p-1 text-[#695663] hover:text-[#b91c1c] cursor-pointer"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <Volume2 className="h-3.5 w-3.5 text-[#5a4654] shrink-0" />
              <input
                type="range"
                aria-label="Music volume"
                data-testid="bgm-volume-slider"
                min={0}
                max={100}
                step={1}
                value={Math.round((settings.bgmVolume ?? 0.35) * 100)}
                onChange={(e) => updateField('bgmVolume', Number(e.target.value) / 100)}
                className="w-full accent-[#dc2626] cursor-pointer"
              />
              <span className="w-9 text-right text-[11px] font-bold text-[#5a4654] tabular-nums">
                {Math.round((settings.bgmVolume ?? 0.35) * 100)}%
              </span>
              {settings.customSongName && (
                <button
                  type="button"
                  data-testid="loop-song-btn"
                  aria-pressed={settings.customSongLoop}
                  title={settings.customSongLoop ? 'Loop: On' : 'Loop: Off'}
                  onClick={() => updateField('customSongLoop', !settings.customSongLoop)}
                  className={`flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-bold cursor-pointer transition-colors ${
                    settings.customSongLoop
                      ? 'border-[#d97706] bg-[#fff3d6] text-[#92400e]'
                      : 'border-[#d6c3b2] bg-white text-[#695663] hover:text-[#231927]'
                  }`}
                >
                  <Repeat className="h-3 w-3" />
                  Loop
                </button>
              )}
            </div>

            {musicError && (
              <p role="alert" className="text-[11px] font-medium text-[#b91c1c]">
                {musicError}
              </p>
            )}
          </div>

          {/* Minimal YouTube Live Stream (FFmpeg 9:16) section */}
          <div className="rounded-lg border border-[#dfd0c0] bg-[#faf3e6]/70 px-3 py-2.5 space-y-2.5">
            <label className="flex items-center justify-between gap-3 cursor-pointer select-none">
              <span className="flex items-center gap-2 text-xs font-bold tracking-wide text-[#231927] uppercase">
                <Radio
                  className={`h-3.5 w-3.5 ${
                    settings.stream.enabled ? 'text-[#dc2626]' : 'text-[#7c6976]'
                  }`}
                />
                Go Live to YouTube (9:16)
              </span>
              <input
                type="checkbox"
                data-testid="stream-enabled-toggle"
                checked={settings.stream.enabled}
                onChange={(e) => updateStream('enabled', e.target.checked)}
                className="h-4 w-4 accent-[#dc2626] cursor-pointer"
              />
            </label>

            {settings.stream.enabled && (
              <div className="space-y-2.5 pt-0.5">
                <div className="space-y-1">
                  <label
                    htmlFor="youtube-stream-key"
                    className="block text-[11px] font-bold tracking-wide text-[#5a4654] uppercase"
                  >
                    Stream key
                  </label>
                  <div className="relative">
                    <input
                      id="youtube-stream-key"
                      type={showStreamKey ? 'text' : 'password'}
                      value={settings.stream.streamKey}
                      onChange={(e) => updateStream('streamKey', e.target.value)}
                      placeholder="xxxx-xxxx-xxxx-xxxx-xxxx"
                      autoComplete="off"
                      spellCheck={false}
                      className="w-full min-h-[38px] rounded-lg border border-[#d6c3b2] bg-white pl-3 pr-9 py-1.5 text-xs font-mono text-[#231927] placeholder:text-[#9c8890] focus:border-[#d97706] focus:outline-none focus:ring-2 focus:ring-[#f59e0b]/30"
                    />
                    <button
                      type="button"
                      aria-label={showStreamKey ? 'Hide stream key' : 'Show stream key'}
                      onClick={() => setShowStreamKey((v) => !v)}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-[#695663] hover:text-[#231927] cursor-pointer"
                    >
                      {showStreamKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                </div>

                {!streamReadyInApp && (
                  <p className="text-[11px] text-[#8a5a19]">
                    Live streaming runs inside the desktop .exe app.
                  </p>
                )}

                <button
                  type="button"
                  onClick={() => setShowAdvancedStream((v) => !v)}
                  className="flex items-center gap-1 text-[11px] font-semibold text-[#5a4654] hover:text-[#231927] cursor-pointer"
                >
                  <ChevronDown
                    className={`h-3.5 w-3.5 transition-transform ${
                      showAdvancedStream ? 'rotate-180' : ''
                    }`}
                  />
                  Advanced quality &amp; bitrate
                </button>

                {showAdvancedStream && (
                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <div className="col-span-2 space-y-1">
                      <label
                        htmlFor="stream-quality"
                        className="block text-[10px] font-bold tracking-wide text-[#5a4654] uppercase"
                      >
                        Output quality (9:16)
                      </label>
                      <select
                        id="stream-quality"
                        value={settings.stream.quality}
                        onChange={(e) => handleQualityChange(e.target.value as StreamQualityId)}
                        className="w-full min-h-[34px] rounded-md border border-[#d6c3b2] bg-white px-2.5 text-xs text-[#231927] focus:border-[#d97706] focus:outline-none"
                      >
                        {STREAM_QUALITY_OPTIONS.map((q) => (
                          <option key={q.id} value={q.id}>
                            {q.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="stream-video-bitrate"
                        className="block text-[10px] font-bold tracking-wide text-[#5a4654] uppercase"
                      >
                        Video bitrate
                      </label>
                      <select
                        id="stream-video-bitrate"
                        value={settings.stream.videoBitrateKbps}
                        onChange={(e) => updateStream('videoBitrateKbps', Number(e.target.value))}
                        className="w-full min-h-[34px] rounded-md border border-[#d6c3b2] bg-white px-2 text-xs text-[#231927] focus:border-[#d97706] focus:outline-none"
                      >
                        {VIDEO_BITRATE_OPTIONS.map((br) => (
                          <option key={br} value={br}>
                            {br} kbps
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="stream-audio-bitrate"
                        className="block text-[10px] font-bold tracking-wide text-[#5a4654] uppercase"
                      >
                        Audio bitrate
                      </label>
                      <select
                        id="stream-audio-bitrate"
                        value={settings.stream.audioBitrateKbps}
                        onChange={(e) => updateStream('audioBitrateKbps', Number(e.target.value))}
                        className="w-full min-h-[34px] rounded-md border border-[#d6c3b2] bg-white px-2 text-xs text-[#231927] focus:border-[#d97706] focus:outline-none"
                      >
                        {AUDIO_BITRATE_OPTIONS.map((br) => (
                          <option key={br} value={br}>
                            {br} kbps
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="col-span-2 space-y-1">
                      <label
                        htmlFor="stream-rtmp-url"
                        className="block text-[10px] font-bold tracking-wide text-[#5a4654] uppercase"
                      >
                        RTMP server
                      </label>
                      <input
                        id="stream-rtmp-url"
                        type="text"
                        value={settings.stream.rtmpUrl}
                        onChange={(e) => updateStream('rtmpUrl', e.target.value)}
                        placeholder={DEFAULT_RTMP_URL}
                        autoComplete="off"
                        spellCheck={false}
                        className="w-full min-h-[34px] rounded-md border border-[#d6c3b2] bg-white px-2.5 text-[11px] font-mono text-[#231927] focus:border-[#d97706] focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Chat window selector */}
          <fieldset className="space-y-1.5">
            <legend className="text-xs font-bold tracking-wide text-[#5a4654] uppercase">
              Chat window
            </legend>
            <div className="space-y-1.5">
              {(
                [
                  {
                    id: 'last30',
                    label: 'Last 30 seconds (uses more quota)',
                  },
                  {
                    id: 'vote10',
                    label: 'Vote window only (10 s, uses less quota)',
                  },
                ] as Array<{ id: ChatWindowMode; label: string }>
              ).map((opt) => {
                const selected = settings.chatWindow === opt.id;
                return (
                  <label
                    key={opt.id}
                    className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-xs font-medium cursor-pointer transition-colors ${
                      selected
                        ? 'border-[#d97706] bg-[#fff3d6] text-[#231927]'
                        : 'border-[#dfd0c0] bg-white text-[#524350] hover:border-[#c8b29f]'
                    }`}
                  >
                    <input
                      type="radio"
                      name="chat-window"
                      value={opt.id}
                      checked={selected}
                      onChange={() => updateField('chatWindow', opt.id)}
                      className="h-4 w-4 accent-[#dc2626]"
                    />
                    <span>{opt.label}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {validationError && (
            <p
              role="alert"
              className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-medium text-red-900"
            >
              {validationError}
            </p>
          )}

          {/* Side-by-side Live YouTube Play + Demo buttons */}
          <div className="grid grid-cols-[1.35fr_1fr] gap-2.5 pt-1">
            <button
              type="submit"
              data-start="true"
              className="min-h-[48px] rounded-lg bg-[#dc2626] hover:bg-[#b91c1c] active:scale-[0.99] border-2 border-[#231927] text-[#fffaf0] font-display text-2xl font-bold tracking-wider uppercase shadow-[0_5px_0_#231927] transition cursor-pointer"
            >
              Play
            </button>
            <button
              type="button"
              data-demo="true"
              onClick={handleDemo}
              className="min-h-[48px] rounded-lg bg-[#2a2042] hover:bg-[#3a2d5c] active:scale-[0.99] border-2 border-[#231927] text-[#facc15] font-display text-2xl font-bold tracking-wider uppercase shadow-[0_5px_0_#231927] transition cursor-pointer"
            >
              Demo
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
