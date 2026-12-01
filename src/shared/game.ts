import { TableSet, checkTableIntegrity, setsTiles, validateTurn } from './rules.js';
import { TileId, allTiles, handPenalty, shuffle } from './tiles.js';

export const HAND_SIZE = 14;
export const TIMEOUT_PENALTY = 3;

export interface RoundSettings {
  minMeld: number; // standardowo 30
  turnSeconds: number; // 0 = bez limitu
}

export const DEFAULT_SETTINGS: RoundSettings = { minMeld: 30, turnSeconds: 90 };

export interface RoundResult {
  winner: string;
  reason: 'out' | 'blocked';
  /** Zmiana punktów w tej rundzie dla każdego gracza */
  deltas: Record<string, number>;
  /** Suma kar na ręce każdego gracza */
  handValues: Record<string, number>;
}

export interface Round {
  settings: RoundSettings;
  order: string[]; // id graczy w kolejności tur
  hands: Record<string, TileId[]>;
  melded: Record<string, boolean>;
  pool: TileId[];
  table: TableSet[]; // stan zatwierdzony
  working: TableSet[]; // stan w trakcie tury aktualnego gracza
  current: number; // indeks w order
  turnNumber: number;
  turnStartedAt: number;
  /** Kolejne tury bez wyłożenia przy pustej puli — gdy wszyscy spasują, koniec */
  emptyPoolPasses: number;
  result: RoundResult | null;
}

export type ActionResult = { ok: true; event?: TurnEvent } | { ok: false; reason: string; badSets?: string[] };

export type TurnEvent =
  | { type: 'played'; player: string; count: number; meld: boolean; tiles: TileId[] }
  | { type: 'drew'; player: string; count: number }
  | { type: 'passed'; player: string }
  | { type: 'timeout'; player: string; committed: boolean; drew: number; tiles: TileId[] };

const clone = (sets: readonly TableSet[]): TableSet[] => sets.map((s) => ({ ...s, tiles: s.tiles.slice() }));

export function createRound(
  playerIds: string[],
  random: () => number,
  settings: RoundSettings = DEFAULT_SETTINGS,
  starter = 0,
  now = Date.now(),
): Round {
  if (playerIds.length < 2 || playerIds.length > 4) throw new Error('Gra wymaga 2–4 graczy');
  const pool = shuffle(allTiles(), random);
  const hands: Record<string, TileId[]> = {};
  const melded: Record<string, boolean> = {};
  for (const id of playerIds) {
    hands[id] = pool.splice(0, HAND_SIZE);
    melded[id] = false;
  }
  return {
    settings,
    order: playerIds.slice(),
    hands,
    melded,
    pool,
    table: [],
    working: [],
    current: starter % playerIds.length,
    turnNumber: 1,
    turnStartedAt: now,
    emptyPoolPasses: 0,
    result: null,
  };
}

export function currentPlayer(r: Round): string {
  return r.order[r.current]!;
}

/** Ręka gracza z uwzględnieniem płytek, które aktualnie przeniósł na stół w swojej turze */
export function visibleHand(r: Round, player: string): TileId[] {
  const hand = r.hands[player] ?? [];
  if (player !== currentPlayer(r)) return hand.slice();
  const onTable = new Set(setsTiles(r.working));
  return hand.filter((id) => !onTable.has(id));
}

function guard(r: Round, player: string): string | null {
  if (r.result) return 'Runda się zakończyła';
  if (player !== currentPlayer(r)) return 'To nie twoja tura';
  return null;
}

/** Aktualizacja stołu w trakcie tury (przeciąganie płytek). */
export function updateWorking(r: Round, player: string, table: TableSet[]): ActionResult {
  const g = guard(r, player);
  if (g) return { ok: false, reason: g };
  const err = checkTableIntegrity(r.table, r.hands[player]!, table);
  if (err) return { ok: false, reason: err };
  r.working = clone(table.filter((s) => s.tiles.length > 0));
  return { ok: true };
}

/** Cofnięcie wszystkich zmian w tej turze */
export function resetWorking(r: Round, player: string): ActionResult {
  const g = guard(r, player);
  if (g) return { ok: false, reason: g };
  r.working = clone(r.table);
  return { ok: true };
}

function nextTurn(r: Round, now: number) {
  r.current = (r.current + 1) % r.order.length;
  r.turnNumber++;
  r.turnStartedAt = now;
  r.working = clone(r.table);
}

function finish(r: Round, winner: string, reason: RoundResult['reason']) {
  const handValues: Record<string, number> = {};
  for (const id of r.order) handValues[id] = handPenalty(r.hands[id]!);
  const deltas: Record<string, number> = {};
  let pot = 0;
  for (const id of r.order) {
    if (id === winner) continue;
    // Przy zablokowanej grze przegrany płaci różnicę względem zwycięzcy
    const loss = reason === 'out' ? handValues[id]! : handValues[id]! - handValues[winner]!;
    deltas[id] = -loss;
    pot += loss;
  }
  deltas[winner] = pot;
  r.result = { winner, reason, deltas, handValues };
  r.working = clone(r.table);
}

function draw(r: Round, player: string, count: number): number {
  const drawn = r.pool.splice(0, count);
  r.hands[player]!.push(...drawn);
  return drawn.length;
}

/** Gracz kończy turę wyłożeniem. */
export function endTurn(r: Round, player: string, now = Date.now()): ActionResult {
  const g = guard(r, player);
  if (g) return { ok: false, reason: g };
  const check = validateTurn({
    startTable: r.table,
    startHand: r.hands[player]!,
    endTable: r.working,
    hasMeld: r.melded[player]!,
    minMeld: r.settings.minMeld,
  });
  if (!check.ok) return { ok: false, reason: check.reason, badSets: check.badSets };
  return commit(r, player, check.played, now);
}

function commit(r: Round, player: string, played: TileId[], now: number): ActionResult {
  const playedSet = new Set(played);
  const meld = !r.melded[player];
  r.hands[player] = r.hands[player]!.filter((id) => !playedSet.has(id));
  r.table = clone(r.working);
  r.melded[player] = true;
  r.emptyPoolPasses = 0;
  const event: TurnEvent = { type: 'played', player, count: played.length, meld, tiles: played.slice() };
  if (r.hands[player]!.length === 0) finish(r, player, 'out');
  else nextTurn(r, now);
  return { ok: true, event };
}

function passOrDraw(r: Round, player: string, count: number, now: number): TurnEvent {
  r.working = clone(r.table);
  if (r.pool.length === 0) {
    r.emptyPoolPasses++;
    if (r.emptyPoolPasses >= r.order.length) {
      const winner = r.order.reduce((best, id) =>
        handPenalty(r.hands[id]!) < handPenalty(r.hands[best]!) ? id : best,
      );
      finish(r, winner, 'blocked');
    } else nextTurn(r, now);
    return { type: 'passed', player };
  }
  const n = draw(r, player, count);
  nextTurn(r, now);
  return { type: 'drew', player, count: n };
}

/** Gracz dobiera płytkę (zmiany na stole są cofane). */
export function drawTile(r: Round, player: string, now = Date.now()): ActionResult {
  const g = guard(r, player);
  if (g) return { ok: false, reason: g };
  return { ok: true, event: passOrDraw(r, player, 1, now) };
}

function tableChanged(r: Round): boolean {
  const key = (sets: readonly TableSet[]) =>
    sets
      .filter((s) => s.tiles.length)
      .map((s) => s.tiles.join(','))
      .sort()
      .join('|');
  return key(r.table) !== key(r.working);
}

/**
 * Koniec czasu. Poprawny ruch jest zatwierdzany automatycznie.
 * Niepoprawny: cofnięcie i 3 płytki karne. Brak zmian: 1 płytka.
 */
export function timeout(r: Round, now = Date.now()): ActionResult {
  if (r.result) return { ok: false, reason: 'Runda się zakończyła' };
  const player = currentPlayer(r);
  if (tableChanged(r)) {
    const res = endTurn(r, player, now);
    if (res.ok) {
      const tiles = res.event?.type === 'played' ? res.event.tiles : [];
      return { ok: true, event: { type: 'timeout', player, committed: true, drew: 0, tiles } };
    }
    const before = r.pool.length;
    passOrDraw(r, player, TIMEOUT_PENALTY, now);
    return { ok: true, event: { type: 'timeout', player, committed: false, drew: before - r.pool.length, tiles: [] } };
  }
  const before = r.pool.length;
  passOrDraw(r, player, 1, now);
  return { ok: true, event: { type: 'timeout', player, committed: false, drew: before - r.pool.length, tiles: [] } };
}

/** Gracz opuszcza grę na stałe — jego płytki wracają do puli. */
export function removePlayer(r: Round, player: string, random: () => number, now = Date.now()) {
  const idx = r.order.indexOf(player);
  if (idx < 0 || r.result) return;
  const wasCurrent = idx === r.current;
  if (wasCurrent) r.working = clone(r.table);
  r.pool = shuffle(r.pool.concat(r.hands[player]!), random);
  delete r.hands[player];
  delete r.melded[player];
  r.order.splice(idx, 1);
  if (r.order.length === 1) {
    r.hands[r.order[0]!] ??= [];
    finish(r, r.order[0]!, 'out');
    return;
  }
  if (idx < r.current) r.current--;
  if (r.current >= r.order.length) r.current = 0;
  if (wasCurrent) {
    r.turnStartedAt = now;
    r.turnNumber++;
  }
}
