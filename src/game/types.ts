export type ChatSource = 'youtube' | 'mock';
export type ChatWindowMode = 'last30' | 'vote10';
export type GamePhase = 'vote' | 'join' | 'points' | 'race' | 'end';
export type StreamQualityId = '480p30' | '720p30' | '720p60' | '1080p30' | '1080p60';

export interface StreamSettings {
  enabled: boolean;
  streamKey: string;
  rtmpUrl: string;
  quality: StreamQualityId;
  videoBitrateKbps: number;
  audioBitrateKbps: number;
}

export interface StreamStatusPayload {
  available: boolean;
  state: 'idle' | 'starting' | 'live' | 'stopping' | 'error';
  message?: string;
}

export interface ChatConnectionStatus {
  state: 'idle' | 'connecting' | 'connected' | 'retrying' | 'error';
  messagesReceived: number;
  detail?: string;
}

export interface GameSettings {
  apiKey: string;
  liveChatId: string;
  chatSource: ChatSource;
  chatWindow: ChatWindowMode;
  bgmVolume: number; // 0..1
  customSongName: string | null;
  customSongLoop: boolean;
  stream: StreamSettings;
}

export interface ChatMessage {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  timestampMs: number;
}

export interface TopNationEntry {
  code: string;
  name: string;
  flag: string;
  score: number;
  wins: number;
  votesThisRound: number;
  color: string;
}

export interface LastWinnerInfo {
  code: string;
  name: string;
  flag: string;
  distance: number;
  color: string;
  gameNumber: number;
}

export interface Announcement {
  id: number;
  text: string;
  kind: 'join' | 'overtake' | 'winner' | 'vote';
  expiresAtMs: number;
  color?: string;
}

export interface QuotaNotice {
  message: string;
  reason: 'quota' | 'error';
}

export interface PlaneSnapshot {
  code: string;
  x: number;
  y: number;
  lane: number;
  pitch: number;
  speed: number;
  crashed: boolean;
  crashTime: number;
  propPhase: number;
  color: string;
  stripeColor: string;
  flag: string;
  name: string;
}

export interface RaceFrameSnapshot {
  raceTime: number;
  planes: Map<string, PlaneSnapshot>;
}

export interface OvertakeClip {
  id: number;
  pairKey: string;
  overtakerCode: string;
  overtakenCode: string;
  overtakerName: string;
  overtakenName: string;
  overtakerFlag: string;
  overtakenFlag: string;
  passRaceTime: number;
  startRaceTime: number;
  endRaceTime: number;
  playheadRaceTime: number;
  startedAtRealMs: number;
  opacity: number; // 0..1 smooth fade in/out
}

export interface RosterOverlayInfo {
  kind: 'add' | 'remove';
  title: string;
  flags: string[];
  countDelta: number;
}

export interface RaceRankingEntry {
  rank: number;
  code: string;
  name: string;
  flag: string;
  color: string;
  distance: number;
  crashed: boolean;
  isWinner: boolean;
}

export interface AddedCountryInfo {
  code: string;
  name: string;
}

export interface PointAwardEntry {
  code: string;
  name: string;
  addedPoints: number;
  newScore: number;
}

export interface HudSnapshot {
  phase: GamePhase;
  phaseLabel: string;
  timerSeconds: number;
  votesThisRound: number;
  planeCount: number;
  activePlaneCount: number;
  gameNumber: number;
  mapThemeName: string;
  addedCountries: AddedCountryInfo[];
  pointsAwards: PointAwardEntry[];
  top5: TopNationEntry[];
  lastWinner: LastWinnerInfo | null;
  winnerShowcase: LastWinnerInfo | null;
  rankings: RaceRankingEntry[];
  rosterOverlay: RosterOverlayInfo | null;
  announcement: Announcement | null;
  quotaNotice: QuotaNotice | null;
  chatStatus?: ChatConnectionStatus;
  activeClipCount: number;
  chatSource: ChatSource;
  muted: boolean;
}
