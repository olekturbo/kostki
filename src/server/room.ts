import type { WebSocket } from 'ws';
import {
  DEFAULT_SETTINGS, Round, RoundSettings, TurnEvent, createRound, currentPlayer, drawTile, endTurn,
  removePlayer, resetWorking, timeout, updateWorking,
} from '../shared/game.js';
import type { TableSet } from '../shared/rules.js';
import type { TileId } from '../shared/tiles.js';
import {
  LogEntry, MAX_PLAYERS, RoomView, ServerMsg, TURN_OPTIONS,
} from '../shared/protocol.js';

const LOG_LIMIT = 30;

interface Player {
  id: string;
  name: string;
  token: string;
  ws: WebSocket | null;
  score: number;
  ackSeq: number;
}

let nextPlayerId = 1;

export class Room {
  readonly code: string;
  host = '';
  phase: RoomView['phase'] = 'lobby';
  settings: RoundSettings = { ...DEFAULT_SETTINGS };
  players: Player[] = [];
  round: Round | null = null;
  roundNumber = 0;
  lastPlayed: TileId[] = [];
  log: LogEntry[] = [];
  lastActivity = Date.now();
  private logId = 0;
  private timer: NodeJS.Timeout | null = null;

  constructor(code: string, private random: () => number) {
    this.code = code;
  }

  // ---------- gracze ----------

  findByToken(token: string): Player | undefined {
    return this.players.find((p) => p.token === token);
  }

  /** Dołącza gracza albo podłącza ponownie istniejącego. Zwraca błąd albo id. */
  join(token: string, name: string, ws: WebSocket): { id: string } | { error: string } {
    const existing = this.findByToken(token);
    if (existing) {
      existing.ws?.close(4000, 'replaced');
      existing.ws = ws;
      if (name && this.phase === 'lobby') existing.name = name;
      this.broadcast();
      return { id: existing.id };
    }
    if (this.phase !== 'lobby') return { error: 'Gra przy tym stole już trwa' };
    if (this.players.length >= MAX_PLAYERS) return { error: 'Przy stole nie ma już miejsca (max 4)' };
    const p: Player = { id: `p${nextPlayerId++}`, name: uniqueName(name, this.players), token, ws, score: 0, ackSeq: 0 };
    this.players.push(p);
    if (!this.host) this.host = p.id;
    this.addLog(`${p.name} siada przy stole`, 'info');
    this.broadcast();
    return { id: p.id };
  }

  disconnect(id: string, ws: WebSocket) {
    const p = this.players.find((x) => x.id === id);
    if (!p || p.ws !== ws) return;
    p.ws = null;
    this.broadcast();
  }

  leave(id: string) {
    const p = this.players.find((x) => x.id === id);
    if (!p) return;
    this.players = this.players.filter((x) => x.id !== id);
    this.addLog(`${p.name} opuszcza stół`, 'info');
    if (this.round && this.round.order.includes(id)) {
      const wasCurrent = currentPlayer(this.round) === id && !this.round.result;
      removePlayer(this.round, id, this.random);
      if (this.round.result) this.onRoundOver();
      else if (wasCurrent) this.armTimer();
    }
    if (this.host === id) this.host = this.players[0]?.id ?? '';
    if (this.phase !== 'lobby' && this.players.length < 2 && !this.round?.result) {
      this.phase = 'lobby';
      this.round = null;
      this.clearTimer();
    }
    this.broadcast();
  }

  isEmpty() {
    return this.players.length === 0 || this.players.every((p) => !p.ws);
  }

  // ---------- akcje ----------

  setSettings(id: string, s: Partial<RoundSettings>): string | null {
    if (id !== this.host) return 'Tylko gospodarz może zmieniać ustawienia';
    if (this.phase !== 'lobby') return 'Ustawienia można zmieniać tylko przed grą';
    if (s.turnSeconds !== undefined) {
      if (!(TURN_OPTIONS as readonly number[]).includes(s.turnSeconds)) return 'Nieprawidłowy czas tury';
      this.settings.turnSeconds = s.turnSeconds;
    }
    if (s.minMeld !== undefined) {
      if (![0, 30].includes(s.minMeld)) return 'Nieprawidłowy próg wyłożenia';
      this.settings.minMeld = s.minMeld;
    }
    this.broadcast();
    return null;
  }

  start(id: string): string | null {
    if (id !== this.host) return 'Tylko gospodarz może rozpocząć grę';
    if (this.phase === 'playing') return 'Gra już trwa';
    if (this.players.length < 2) return 'Potrzeba co najmniej 2 graczy';
    this.roundNumber++;
    const starter = (this.roundNumber - 1) % this.players.length;
    this.round = createRound(this.players.map((p) => p.id), this.random, { ...this.settings }, starter);
    this.lastPlayed = [];
    this.phase = 'playing';
    this.addLog(`Runda ${this.roundNumber}. Zaczyna ${this.nameOf(currentPlayer(this.round))}`, 'info');
    this.armTimer();
    this.broadcast();
    return null;
  }

  move(id: string, seq: number, table: TableSet[]): { reason: string } | null {
    const r = this.round;
    if (!r || this.phase !== 'playing') return { reason: 'Gra nie trwa' };
    const p = this.players.find((x) => x.id === id)!;
    const res = updateWorking(r, id, table);
    p.ackSeq = Math.max(p.ackSeq, seq);
    // Pozycje układów pochodzą od klienta — przytnij do rozsądnego zakresu.
    for (const s of r.working) {
      s.x = clampInt(s.x, 0, 60);
      s.y = clampInt(s.y, 0, 60);
      s.id = String(s.id).slice(0, 24);
    }
    this.broadcast();
    return res.ok ? null : { reason: res.reason };
  }

  reset(id: string, seq: number): string | null {
    const r = this.round;
    if (!r || this.phase !== 'playing') return 'Gra nie trwa';
    const res = resetWorking(r, id);
    const p = this.players.find((x) => x.id === id)!;
    p.ackSeq = Math.max(p.ackSeq, seq);
    this.broadcast();
    return res.ok ? null : res.reason;
  }

  end(id: string): { reason: string; badSets?: string[] } | null {
    const r = this.round;
    if (!r || this.phase !== 'playing') return { reason: 'Gra nie trwa' };
    const res = endTurn(r, id);
    if (!res.ok) return { reason: res.reason, badSets: res.badSets };
    this.afterTurn(res.event);
    return null;
  }

  draw(id: string): string | null {
    const r = this.round;
    if (!r || this.phase !== 'playing') return 'Gra nie trwa';
    const res = drawTile(r, id);
    if (!res.ok) return res.reason;
    this.afterTurn(res.event);
    return null;
  }

  nextRound(id: string): string | null {
    if (this.phase !== 'roundOver') return 'Runda jeszcze trwa';
    return this.start(id);
  }

  // ---------- przebieg ----------

  private afterTurn(event?: TurnEvent) {
    if (event) this.describe(event);
    if (this.round?.result) this.onRoundOver();
    else this.armTimer();
    this.broadcast();
  }

  private describe(e: TurnEvent) {
    const who = this.nameOf(e.player);
    switch (e.type) {
      case 'played':
        this.lastPlayed = e.tiles;
        this.addLog(
          e.meld ? `${who} otwiera grę: ${plural(e.count)}` : `${who} wykłada ${plural(e.count)}`,
          'play',
        );
        break;
      case 'drew':
        this.lastPlayed = [];
        this.addLog(`${who} dobiera płytkę`, 'draw');
        break;
      case 'passed':
        this.lastPlayed = [];
        this.addLog(`${who} pasuje (pula pusta)`, 'draw');
        break;
      case 'timeout':
        if (e.committed) this.addLog(`Czas minął — ruch gracza ${who} zatwierdzony`, 'play');
        else if (e.drew >= 3) this.addLog(`Czas minął — ${who} dobiera ${e.drew} płytki karne`, 'penalty');
        else this.addLog(`Czas minął — ${who} dobiera płytkę`, 'draw');
        this.lastPlayed = e.tiles;
        break;
    }
  }

  private onRoundOver() {
    const r = this.round!;
    const res = r.result!;
    this.clearTimer();
    for (const p of this.players) p.score += res.deltas[p.id] ?? 0;
    this.phase = 'roundOver';
    this.addLog(
      res.reason === 'out'
        ? `${this.nameOf(res.winner)} wykłada ostatnią płytkę i wygrywa rundę!`
        : `Pula pusta — wygrywa ${this.nameOf(res.winner)} (najmniej punktów na ręce)`,
      'win',
    );
  }

  private armTimer() {
    this.clearTimer();
    const r = this.round;
    if (!r || r.result || !r.settings.turnSeconds) return;
    const turn = r.turnNumber;
    const ms = r.settings.turnSeconds * 1000 - (Date.now() - r.turnStartedAt);
    this.timer = setTimeout(() => {
      if (!this.round || this.round.turnNumber !== turn || this.round.result) return;
      const res = timeout(this.round);
      if (res.ok && res.event) this.describe(res.event);
      if (this.round.result) this.onRoundOver();
      else this.armTimer();
      this.broadcast();
    }, Math.max(0, ms));
  }

  private clearTimer() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  dispose() {
    this.clearTimer();
  }

  // ---------- widok ----------

  private nameOf(id: string) {
    return this.players.find((p) => p.id === id)?.name ?? 'Gracz';
  }

  private addLog(text: string, kind: LogEntry['kind']) {
    this.log.push({ id: ++this.logId, text, kind });
    if (this.log.length > LOG_LIMIT) this.log.shift();
    this.lastActivity = Date.now();
  }

  viewFor(p: Player): RoomView {
    const r = this.round;
    const now = Date.now();
    return {
      code: this.code,
      me: p.id,
      host: this.host,
      phase: this.phase,
      settings: this.settings,
      players: this.players.map((x) => ({
        id: x.id,
        name: x.name,
        connected: !!x.ws,
        tileCount: r?.hands[x.id]?.length ?? 0,
        score: x.score,
        melded: r?.melded[x.id] ?? false,
      })),
      round: r
        ? {
            number: this.roundNumber,
            current: currentPlayer(r),
            turnNumber: r.turnNumber,
            turnRemainingMs: r.settings.turnSeconds
              ? Math.max(0, r.settings.turnSeconds * 1000 - (now - r.turnStartedAt))
              : null,
            turnTotalMs: r.settings.turnSeconds ? r.settings.turnSeconds * 1000 : null,
            poolCount: r.pool.length,
            table: r.table,
            working: r.working,
            rack: r.hands[p.id] ?? [],
            lastPlayed: this.lastPlayed,
            ackSeq: p.ackSeq,
            result: r.result,
          }
        : null,
      log: this.log,
    };
  }

  broadcast() {
    this.lastActivity = Date.now();
    for (const p of this.players) {
      if (p.ws && p.ws.readyState === p.ws.OPEN) send(p.ws, { t: 'state', room: this.viewFor(p) });
    }
  }
}

export function send(ws: WebSocket, msg: ServerMsg) {
  ws.send(JSON.stringify(msg));
}

function plural(n: number) {
  if (n === 1) return '1 płytkę';
  const last = n % 10;
  const lastTwo = n % 100;
  if (last >= 2 && last <= 4 && !(lastTwo >= 12 && lastTwo <= 14)) return `${n} płytki`;
  return `${n} płytek`;
}

function clampInt(v: unknown, min: number, max: number) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
}

function uniqueName(name: string, players: Player[]) {
  let candidate = name;
  let i = 2;
  while (players.some((p) => p.name === candidate)) candidate = `${name} ${i++}`;
  return candidate;
}
