import { COUNTRIES } from './countries';
import {
  buildYouTubeChatUrl,
  buildYouTubeVideoDetailsUrl,
  extractYouTubeVideoId,
  isQuotaExceededError,
  parseApiKeys,
} from './rules';
import type { ChatConnectionStatus, ChatMessage, QuotaNotice, TopNationEntry } from './types';

export interface ChatFeedCallbacks {
  onMessages: (messages: ChatMessage[]) => void;
  onQuotaNotice: (notice: QuotaNotice | null) => void;
  onStatus?: (status: ChatConnectionStatus) => void;
}

export interface ChatFeedController {
  start: () => void;
  stop: () => void;
  retry: () => void;
  updateTop5: (top5: TopNationEntry[]) => void;
}

const FILLER_MESSAGES = [
  'lol',
  'go go go!',
  'who wins?',
  'no way',
  'it is so close',
  'incredible flight!',
  'gg',
  'nice plane',
  'boom!',
  'what a race',
  'zoom zoom',
  'lets go!!',
  'in the lead!',
  'rip',
];

function scrambleCase(text: string): string {
  const mode = Math.random();
  if (mode < 0.3) return text.toUpperCase();
  if (mode < 0.6) return text.toLowerCase();
  return text
    .split('')
    .map((ch) => (Math.random() < 0.5 ? ch.toUpperCase() : ch.toLowerCase()))
    .join('');
}

function maybeDotted(text: string): string {
  const r = Math.random();
  if (r < 0.14 && !text.includes(' ')) {
    return text.split('').join('.');
  }
  if (r < 0.24) {
    return `${text}!!!`;
  }
  if (r < 0.32) {
    return `go ${text} go`;
  }
  return text;
}

export class MockChatFeed implements ChatFeedController {
  private timerId: number | null = null;
  private msgSeq = 1;
  private top5Codes: string[] = [];
  private running = false;
  private callbacks: ChatFeedCallbacks;

  constructor(callbacks: ChatFeedCallbacks) {
    this.callbacks = callbacks;
  }

  updateTop5(top5: TopNationEntry[]): void {
    this.top5Codes = top5.map((t) => t.code);
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.callbacks.onQuotaNotice(null);
    this.scheduleNext(180);
  }

  retry(): void {
    this.start();
  }

  stop(): void {
    this.running = false;
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  private scheduleNext(delayMs: number): void {
    if (!this.running) return;
    this.timerId = window.setTimeout(() => {
      if (!this.running) return;
      this.emitBurst();
      this.scheduleNext(260 + Math.random() * 520);
    }, delayMs);
  }

  private pickWeightedCountryText(): string {
    // 38% chance to favor a current Top 5 country if any exist
    if (this.top5Codes.length > 0 && Math.random() < 0.38) {
      const code = this.top5Codes[Math.floor(Math.random() * this.top5Codes.length)];
      const found = COUNTRIES.find((c) => c.code === code);
      if (found) {
        const pool = [found.name, ...found.aliases];
        return maybeDotted(scrambleCase(pool[Math.floor(Math.random() * pool.length)]));
      }
    }
    const country = COUNTRIES[Math.floor(Math.random() * COUNTRIES.length)];
    const pool = [country.name, ...country.aliases];
    return maybeDotted(scrambleCase(pool[Math.floor(Math.random() * pool.length)]));
  }

  private emitBurst(): void {
    const now = Date.now();
    const messages: ChatMessage[] = [];
    const viewerNum = 1 + Math.floor(Math.random() * 140);
    const authorId = `mock_viewer_${viewerNum}`;
    const authorName = `Viewer${viewerNum}`;

    const roll = Math.random();
    if (roll < 0.30) {
      // Filler chat message
      messages.push({
        id: `mock_${this.msgSeq++}`,
        authorId,
        authorName,
        text: FILLER_MESSAGES[Math.floor(Math.random() * FILLER_MESSAGES.length)],
        timestampMs: now,
      });
    } else if (roll < 0.48) {
      // Spam burst from the same viewer (tests 1-vote-per-viewer rule)
      const firstText = this.pickWeightedCountryText();
      messages.push({
        id: `mock_${this.msgSeq++}`,
        authorId,
        authorName,
        text: `${firstText} ${firstText}`,
        timestampMs: now,
      });
      const spamCount = 1 + Math.floor(Math.random() * 2);
      for (let i = 0; i < spamCount; i++) {
        messages.push({
          id: `mock_${this.msgSeq++}`,
          authorId,
          authorName,
          text: Math.random() < 0.5 ? firstText : this.pickWeightedCountryText(),
          timestampMs: now + (i + 1) * 40,
        });
      }
    } else {
      // Single country vote message
      messages.push({
        id: `mock_${this.msgSeq++}`,
        authorId,
        authorName,
        text: this.pickWeightedCountryText(),
        timestampMs: now,
      });
    }

    this.callbacks.onMessages(messages);
  }
}

interface YouTubeApiResponse {
  nextPageToken?: string;
  pollingIntervalMillis?: number;
  items?: Array<{
    id?: string;
    snippet?: {
      displayMessage?: string;
      publishedAt?: string;
      textMessageDetails?: { messageText?: string };
    };
    authorDetails?: {
      channelId?: string;
      displayName?: string;
    };
  }>;
  error?: {
    message?: string;
    errors?: Array<{ reason?: string; message?: string }>;
  };
}

interface YouTubeVideosResponse {
  items?: Array<{
    liveStreamingDetails?: {
      activeLiveChatId?: string;
    };
  }>;
  error?: {
    message?: string;
    errors?: Array<{ reason?: string; message?: string }>;
  };
}

function parseServerClockOffsetMs(response: Response): number {
  const dateHeader = response.headers?.get?.('date');
  if (!dateHeader) return 0;
  const serverMs = Date.parse(dateHeader);
  if (!Number.isFinite(serverMs)) return 0;
  // Offset to subtract from server timestamps to convert into local wall clock ms
  return serverMs - Date.now();
}

export async function probeYouTubeChat(
  rawApiKeys: string,
  rawChatOrVideoId: string,
): Promise<{ ok: boolean; resolvedLiveChatId?: string; messageCount?: number; message: string }> {
  const keys = parseApiKeys(rawApiKeys);
  if (keys.length === 0) {
    return { ok: false, message: 'Enter at least one API key first.' };
  }
  const input = rawChatOrVideoId.trim();
  if (!input) {
    return { ok: false, message: 'Enter a Live chat ID or YouTube live URL.' };
  }
  const apiKey = keys[0];
  let liveChatId = input;
  const videoId = extractYouTubeVideoId(input);

  try {
    if (videoId) {
      const vRes = await fetch(buildYouTubeVideoDetailsUrl(videoId, apiKey), { cache: 'no-store' });
      const vData = (await vRes.json().catch(() => null)) as YouTubeVideosResponse | null;
      if (!vRes.ok) {
        const msg = vData?.error?.message || `HTTP ${vRes.status}`;
        return { ok: false, message: `Video lookup failed: ${msg}` };
      }
      const resolved = vData?.items?.[0]?.liveStreamingDetails?.activeLiveChatId;
      if (!resolved) {
        return { ok: false, message: 'No active live chat found for that video.' };
      }
      liveChatId = resolved;
    }

    const res = await fetch(buildYouTubeChatUrl(liveChatId, apiKey), { cache: 'no-store' });
    const data = (await res.json().catch(() => null)) as YouTubeApiResponse | null;
    if (!res.ok) {
      const reason = data?.error?.errors?.[0]?.reason;
      const msg = data?.error?.message || `HTTP ${res.status}`;
      return { ok: false, message: reason ? `${reason}: ${msg}` : msg };
    }
    const count = data?.items?.length ?? 0;
    return {
      ok: true,
      resolvedLiveChatId: liveChatId,
      messageCount: count,
      message: videoId
        ? `Connected (resolved live chat ID) · ${count} msgs`
        : `Connected · ${count} msgs`,
    };
  } catch (err) {
    return {
      ok: false,
      message: err instanceof Error ? err.message : 'Network error reaching YouTube.',
    };
  }
}

export class YouTubeChatFeed implements ChatFeedController {
  private apiKeys: string[];
  private activeKeyIndex = 0;
  private exhaustedKeys = new Set<number>();
  private rawInputId: string;
  private liveChatId: string;
  private resolvedVideoId = false;
  private callbacks: ChatFeedCallbacks;
  private timerId: number | null = null;
  private abortController: AbortController | null = null;
  private nextPageToken: string | undefined;
  private running = false;
  private paused = false;
  private polling = false;
  private pollGeneration = 0;
  private totalMessagesReceived = 0;
  private clockOffsetMs = 0;

  constructor(apiKeys: string | string[], liveChatId: string, callbacks: ChatFeedCallbacks) {
    const rawList = Array.isArray(apiKeys) ? apiKeys : apiKeys.split(/[\r\n,;]+/);
    const seen = new Set<string>();
    this.apiKeys = [];
    for (const item of rawList) {
      const trimmed = item.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        this.apiKeys.push(trimmed);
      }
    }
    this.rawInputId = liveChatId.trim();
    this.liveChatId = this.rawInputId;
    this.callbacks = callbacks;
  }

  getActiveKeyInfo(): { index: number; total: number } {
    return { index: this.activeKeyIndex, total: this.apiKeys.length };
  }

  updateTop5(_top5: TopNationEntry[]): void {
    // Live YouTube feed is driven strictly by real chat.
  }

  private emitStatus(state: ChatConnectionStatus['state'], detail?: string): void {
    this.callbacks.onStatus?.({
      state,
      messagesReceived: this.totalMessagesReceived,
      detail,
    });
  }

  private clearPollTimer(): void {
    if (this.timerId !== null) {
      window.clearTimeout(this.timerId);
      this.timerId = null;
    }
  }

  start(): void {
    // Cancel any existing loop/timer so pressing Connect multiple times runs only one loop
    this.stop();
    // Always clear any stored page token before the first request on Connect
    this.nextPageToken = undefined;
    this.totalMessagesReceived = 0;
    this.running = true;
    this.paused = false;
    this.callbacks.onQuotaNotice(null);
    this.emitStatus('connecting', 'Connecting to YouTube chat...');
    void this.poll();
  }

  retry(): void {
    this.stop();
    this.exhaustedKeys.clear();
    this.activeKeyIndex = 0;
    this.nextPageToken = undefined;
    this.resolvedVideoId = false;
    this.liveChatId = this.rawInputId;
    this.running = true;
    this.paused = false;
    this.callbacks.onQuotaNotice(null);
    this.emitStatus('connecting', 'Reconnecting to YouTube chat...');
    void this.poll();
  }

  stop(): void {
    this.running = false;
    this.polling = false;
    this.pollGeneration += 1;
    this.clearPollTimer();
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  private scheduleNext(intervalMs: number): void {
    if (!this.running || this.paused) return;
    this.clearPollTimer();
    const safeMs = Math.max(1500, Math.min(intervalMs, 60_000));
    this.timerId = window.setTimeout(() => {
      this.timerId = null;
      void this.poll();
    }, safeMs);
  }

  private tryFailoverKey(): boolean {
    if (this.apiKeys.length <= 1) return false;
    this.exhaustedKeys.add(this.activeKeyIndex);
    for (let step = 1; step < this.apiKeys.length; step++) {
      const nextIdx = (this.activeKeyIndex + step) % this.apiKeys.length;
      if (!this.exhaustedKeys.has(nextIdx)) {
        this.activeKeyIndex = nextIdx;
        return true;
      }
    }
    return false;
  }

  private async resolveIfVideoUrl(currentKey: string, signal: AbortSignal): Promise<{ ok: boolean; rotated?: boolean; error?: string; quota?: boolean }> {
    if (this.resolvedVideoId) return { ok: true };
    const videoId = extractYouTubeVideoId(this.rawInputId);
    if (!videoId) {
      this.resolvedVideoId = true;
      return { ok: true };
    }
    const res = await fetch(buildYouTubeVideoDetailsUrl(videoId, currentKey), {
      signal,
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => null)) as YouTubeVideosResponse | null;
    if (!res.ok) {
      if ((isQuotaExceededError(res.status, data) || res.status === 403) && this.tryFailoverKey()) {
        return { ok: false, rotated: true };
      }
      return {
        ok: false,
        quota: isQuotaExceededError(res.status, data),
        error: data?.error?.message?.slice(0, 90) || `HTTP ${res.status}`,
      };
    }
    const chatId = data?.items?.[0]?.liveStreamingDetails?.activeLiveChatId;
    if (!chatId) {
      return { ok: false, error: 'No active live chat on that video ID/URL.' };
    }
    this.liveChatId = chatId;
    this.resolvedVideoId = true;
    return { ok: true };
  }

  private async poll(): Promise<void> {
    if (!this.running || this.paused || this.polling) return;
    const currentKey = this.apiKeys[this.activeKeyIndex];
    if (!currentKey) {
      this.paused = true;
      this.emitStatus('error', 'No YouTube API key entered');
      this.callbacks.onQuotaNotice({
        reason: 'error',
        message: 'Chat paused: No YouTube API key entered',
      });
      return;
    }

    const gen = this.pollGeneration;
    this.polling = true;
    const controller = new AbortController();
    this.abortController = controller;

    try {
      // If the user pasted a YouTube video URL or 11-char ID, auto-resolve activeLiveChatId first
      const resolved = await this.resolveIfVideoUrl(currentKey, controller.signal);
      if (!this.running || this.paused || gen !== this.pollGeneration) return;
      if (!resolved.ok) {
        if (resolved.rotated) {
          this.clearPollTimer();
          this.timerId = window.setTimeout(() => {
            this.timerId = null;
            void this.poll();
          }, 250);
          return;
        }
        this.paused = true;
        const msg = resolved.quota
          ? 'Chat paused: YouTube quota reached'
          : `Chat paused: ${resolved.error || 'Invalid video/chat ID'}`;
        this.emitStatus('error', resolved.error);
        this.callbacks.onQuotaNotice({
          reason: resolved.quota ? 'quota' : 'error',
          message: msg,
        });
        return;
      }

      const url = buildYouTubeChatUrl(this.liveChatId, currentKey, this.nextPageToken);
      const response = await fetch(url, {
        signal: controller.signal,
        cache: 'no-store',
      });
      const offset = parseServerClockOffsetMs(response);
      if (offset !== 0) {
        this.clockOffsetMs = offset;
      }
      const data = (await response.json().catch(() => null)) as YouTubeApiResponse | null;

      if (!this.running || this.paused || gen !== this.pollGeneration) return;

      if (!response.ok) {
        const errReasons = data?.error?.errors?.map((e) => e.reason ?? '') ?? [];
        const errMessages = [
          data?.error?.message ?? '',
          ...(data?.error?.errors?.map((e) => e.message ?? '') ?? []),
        ]
          .join(' ')
          .toLowerCase();
        const isInvalidPageToken =
          errReasons.includes('invalidPageToken') || errMessages.includes('page token');

        if (isInvalidPageToken) {
          this.nextPageToken = undefined;
          this.clearPollTimer();
          this.callbacks.onQuotaNotice(null);
          this.emitStatus('retrying', 'Refreshing chat token...');
          this.timerId = window.setTimeout(() => {
            this.timerId = null;
            void this.poll();
          }, 1000);
          return;
        }

        const isQuotaOrKeyFailure =
          isQuotaExceededError(response.status, data) ||
          response.status === 403 ||
          (response.status === 400 && !isInvalidPageToken);

        if (isQuotaOrKeyFailure && this.tryFailoverKey()) {
          // Drop the old key's pageToken when rotating so the next key starts cleanly
          this.nextPageToken = undefined;
          this.clearPollTimer();
          this.emitStatus('retrying', 'Switching to backup API key...');
          this.timerId = window.setTimeout(() => {
            this.timerId = null;
            void this.poll();
          }, 250);
          return;
        }

        if (isQuotaExceededError(response.status, data)) {
          this.paused = true;
          const message =
            this.apiKeys.length > 1
              ? `Chat paused: All ${this.apiKeys.length} YouTube API keys hit quota`
              : 'Chat paused: YouTube quota reached';
          this.emitStatus('error', 'Quota reached');
          this.callbacks.onQuotaNotice({
            reason: 'quota',
            message,
          });
          return;
        }
        const detail = data?.error?.message?.slice(0, 90) || `HTTP ${response.status}`;
        this.paused = true;
        this.emitStatus('error', detail);
        this.callbacks.onQuotaNotice({
          reason: 'error',
          message: `Chat paused: ${detail}`,
        });
        return;
      }

      if (typeof data?.nextPageToken === 'string' && data.nextPageToken.trim()) {
        this.nextPageToken = data.nextPageToken.trim();
      }

      const messages: ChatMessage[] = [];
      const nowLocal = Date.now();
      for (const item of data?.items ?? []) {
        const id = item.id;
        const authorId = item.authorDetails?.channelId;
        const text =
          item.snippet?.displayMessage ??
          item.snippet?.textMessageDetails?.messageText ??
          '';
        if (!id || !authorId || !text) continue;
        const rawPublishedMs = item.snippet?.publishedAt
          ? Date.parse(item.snippet.publishedAt)
          : Number.NaN;
        // Adjust server timestamp by measured HTTP Date offset so PC clock drift never drops live messages
        const adjustedMs = Number.isFinite(rawPublishedMs)
          ? rawPublishedMs - this.clockOffsetMs
          : nowLocal;
        messages.push({
          id,
          authorId,
          authorName: item.authorDetails?.displayName ?? 'Viewer',
          text,
          timestampMs: adjustedMs,
        });
      }

      this.totalMessagesReceived += messages.length;
      this.emitStatus(
        'connected',
        `${this.totalMessagesReceived} ${this.totalMessagesReceived === 1 ? 'msg' : 'msgs'} received`,
      );

      if (messages.length > 0) {
        this.callbacks.onMessages(messages);
      }

      const nextInterval = data?.pollingIntervalMillis ?? 4000;
      this.scheduleNext(nextInterval);
    } catch (err) {
      if (!this.running || gen !== this.pollGeneration) return;
      if (err instanceof DOMException && err.name === 'AbortError') return;
      this.paused = true;
      this.emitStatus('error', 'Could not reach YouTube chat');
      this.callbacks.onQuotaNotice({
        reason: 'error',
        message: 'Chat paused: Could not reach YouTube chat',
      });
    } finally {
      if (gen === this.pollGeneration) {
        this.polling = false;
      }
    }
  }
}
