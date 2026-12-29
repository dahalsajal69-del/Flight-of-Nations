/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { GameScreen } from './components/GameScreen';
import { SettingsScreen } from './components/SettingsScreen';
import { DEFAULT_STREAM_SETTINGS, normalizeStreamSettings } from './game/stream';
import type { GameSettings } from './game/types';

function shouldAutostart(): boolean {
  if (typeof window === 'undefined') return false;
  return new URLSearchParams(window.location.search).get('autostart') === '1';
}

const SETTINGS_STORAGE_KEY = 'flight-of-nations-settings-v1';

const DEFAULT_SETTINGS: GameSettings = {
  apiKey: '',
  liveChatId: '',
  chatSource: 'mock',
  chatWindow: 'last30',
  bgmVolume: 0.35,
  customSongName: null,
  customSongLoop: true,
  stream: DEFAULT_STREAM_SETTINGS,
};

function loadSavedSettings(): GameSettings {
  if (typeof window === 'undefined') return DEFAULT_SETTINGS;
  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    const rawVol = Number(parsed.bgmVolume);
    return {
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      liveChatId: typeof parsed.liveChatId === 'string' ? parsed.liveChatId : '',
      chatSource: parsed.chatSource === 'youtube' ? 'youtube' : 'mock',
      chatWindow: parsed.chatWindow === 'vote10' ? 'vote10' : 'last30',
      bgmVolume: Number.isFinite(rawVol) ? Math.max(0, Math.min(1, rawVol)) : 0.35,
      customSongName: typeof parsed.customSongName === 'string' && parsed.customSongName ? parsed.customSongName : null,
      customSongLoop: typeof parsed.customSongLoop === 'boolean' ? parsed.customSongLoop : true,
      stream: normalizeStreamSettings(parsed.stream),
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export default function App() {
  // Persist API keys and chat settings in localStorage so pasted keys are remembered across restarts.
  const [settings, setSettings] = useState<GameSettings>(loadSavedSettings);
  const [screen, setScreen] = useState<'settings' | 'game'>(() =>
    shouldAutostart() ? 'game' : 'settings',
  );

  useEffect(() => {
    try {
      window.localStorage.setItem(
        SETTINGS_STORAGE_KEY,
        JSON.stringify({
          apiKey: settings.apiKey,
          liveChatId: settings.liveChatId,
          chatSource: settings.chatSource,
          chatWindow: settings.chatWindow,
          bgmVolume: settings.bgmVolume,
          customSongName: settings.customSongName,
          customSongLoop: settings.customSongLoop,
          stream: settings.stream,
        }),
      );
    } catch {
      // Ignore storage quota or privacy-mode errors
    }
  }, [settings]);

  useEffect(() => {
    document.body.dataset.state = screen === 'game' ? 'playing' : 'title';
  }, [screen]);

  if (screen === 'game') {
    return (
      <GameScreen
        settings={settings}
        onBack={() => setScreen('settings')}
      />
    );
  }

  return (
    <SettingsScreen
      settings={settings}
      onChange={setSettings}
      onPlayYouTube={() => {
        setSettings((prev) => ({ ...prev, chatSource: 'youtube' }));
        setScreen('game');
      }}
      onPlayDemo={() => {
        setSettings((prev) => ({ ...prev, chatSource: 'mock' }));
        setScreen('game');
      }}
    />
  );
}
