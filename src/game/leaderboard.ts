import { GameMode, LeaderboardEntry } from '../types';

const STORAGE_KEY = 'nigero_lazarus_leaderboard_v1';

export function formatTimeMs(ms: number): string {
  const safe = Math.max(0, ms);
  const totalSec = safe / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((safe % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

export function formatClockSec(sec: number): string {
  const s = Math.max(0, Math.ceil(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function loadLeaderboard(): LeaderboardEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as LeaderboardEntry[];
    if (!Array.isArray(parsed)) return [];
    return sortLeaderboard(parsed);
  } catch {
    return [];
  }
}

export function sortLeaderboard(entries: LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort((a, b) => {
    if (a.bestLevelTimeMs !== b.bestLevelTimeMs) {
      return a.bestLevelTimeMs - b.bestLevelTimeMs; // Fastest escape first
    }
    return b.levelsCleared - a.levelsCleared;
  });
}

export function recordTeamEscape(
  teamName: string,
  levelTimeMs: number,
  totalRunTimeMs: number,
  levelsCleared: number,
  mode: GameMode
): LeaderboardEntry[] {
  const cleanName = teamName.trim().slice(0, 20) || 'UNNAMED SQUAD';
  const current = loadLeaderboard();
  const entry: LeaderboardEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    teamName: cleanName,
    bestLevelTimeMs: Math.round(levelTimeMs),
    totalRunTimeMs: Math.round(totalRunTimeMs),
    levelsCleared,
    mode,
    timestamp: Date.now(),
  };
  const updated = sortLeaderboard([...current, entry]).slice(0, 25);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

export function clearLeaderboard(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}
