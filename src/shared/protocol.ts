import type { RoundResult, RoundSettings } from './game.js';
import type { TableSet } from './rules.js';
import type { TileId } from './tiles.js';

export const ROOM_CODE_RE = /^[A-Z]{4}$/;
export const MAX_PLAYERS = 4;
export const NAME_MAX = 16;
export const TURN_OPTIONS = [60, 90, 120, 180, 0] as const;

// ---------- klient → serwer ----------
export type ClientMsg =
  | { t: 'create'; token: string; name: string }
  | { t: 'join'; token: string; name: string; code: string }
  | { t: 'settings'; settings: Partial<RoundSettings> }
  | { t: 'start' }
  | { t: 'move'; seq: number; table: TableSet[] }
  | { t: 'reset'; seq: number }
  | { t: 'end' }
  | { t: 'draw' }
  | { t: 'nextRound' }
  | { t: 'leave' };

// ---------- serwer → klient ----------
export interface PlayerView {
  id: string;
  name: string;
  connected: boolean;
  tileCount: number;
  score: number;
  melded: boolean;
}

export interface LogEntry {
  id: number;
  text: string;
  kind: 'play' | 'draw' | 'info' | 'penalty' | 'win';
}

export interface RoundView {
  number: number;
  current: string;
  turnNumber: number;
  /** ms do końca tury liczone przez serwer w chwili wysłania; null = bez limitu */
  turnRemainingMs: number | null;
  turnTotalMs: number | null;
  poolCount: number;
  /** Stół zatwierdzony na początku tury */
  table: TableSet[];
  /** Stół w trakcie tury aktualnego gracza (widoczny dla wszystkich na żywo) */
  working: TableSet[];
  /** Pełna ręka odbiorcy na początku tury (bez odejmowania płytek przeniesionych na stół) */
  rack: TileId[];
  /** Płytki wyłożone w poprzednim ruchu — do podświetlenia */
  lastPlayed: TileId[];
  /** Ostatni seq ruchu odbiorcy przetworzony przez serwer */
  ackSeq: number;
  result: RoundResult | null;
}

export interface RoomView {
  code: string;
  me: string;
  host: string;
  phase: 'lobby' | 'playing' | 'roundOver';
  settings: RoundSettings;
  players: PlayerView[];
  round: RoundView | null;
  log: LogEntry[];
}

export type ServerMsg =
  | { t: 'state'; room: RoomView }
  | { t: 'error'; reason: string; badSets?: string[] }
  | { t: 'left' };
