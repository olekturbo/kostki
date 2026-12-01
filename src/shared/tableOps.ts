/**
 * Operacje na układzie stołu używane przez interfejs (czyste funkcje).
 * Stół to siatka COLS kolumn; układ zajmuje tyle kratek, ile ma płytek,
 * a między układami w jednym rzędzie musi być co najmniej 1 wolna kratka.
 */
import { TableSet, arrangeSet } from './rules.js';
import { TileId, colorOf, isJoker, valueOf } from './tiles.js';

export const COLS = 24;
const MAX_ROWS = 60;

let counter = 0;
export function newSetId(): string {
  counter = (counter + 1) % 1e6;
  return `s${Date.now().toString(36)}${counter.toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
}

const cloneTable = (t: readonly TableSet[]): TableSet[] => t.map((s) => ({ ...s, tiles: s.tiles.slice() }));

function collides(a: { x: number; y: number; n: number }, b: TableSet): boolean {
  if (a.y !== b.y) return false;
  // wymagamy 1 kratki odstępu
  return a.x < b.x + b.tiles.length + 1 && b.x < a.x + a.n + 1;
}

export function isFree(table: readonly TableSet[], x: number, y: number, n: number, ignore?: string): boolean {
  if (x < 0 || y < 0 || x + n > COLS) return false;
  return !table.some((s) => s.id !== ignore && s.tiles.length > 0 && collides({ x, y, n }, s));
}

/** Najbliższe wolne miejsce dla układu długości n: najpierw ten sam rząd, potem sąsiednie. */
export function findFree(
  table: readonly TableSet[], x: number, y: number, n: number, ignore?: string,
): { x: number; y: number } {
  const startX = Math.max(0, Math.min(COLS - n, Math.round(x)));
  const startY = Math.max(0, Math.round(y));
  for (let dy = 0; dy < MAX_ROWS; dy++) {
    for (const yy of dy === 0 ? [startY] : [startY + dy, startY - dy]) {
      if (yy < 0) continue;
      let best = -1;
      for (let xx = 0; xx + n <= COLS; xx++) {
        if (isFree(table, xx, yy, n, ignore) && (best < 0 || Math.abs(xx - startX) < Math.abs(best - startX))) best = xx;
      }
      if (best >= 0) return { x: best, y: yy };
    }
  }
  return { x: 0, y: startY };
}

/** Usuwa płytki ze stołu; puste układy znikają. */
export function removeTiles(table: readonly TableSet[], ids: readonly TileId[]): TableSet[] {
  const drop = new Set(ids);
  return cloneTable(table)
    .map((s) => ({ ...s, tiles: s.tiles.filter((id) => !drop.has(id)) }))
    .filter((s) => s.tiles.length > 0);
}

/** Po zmianie rozmiaru układu: wciśnij go w planszę i odsuń kolidujących sąsiadów. */
function settle(table: TableSet[], setId: string): TableSet[] {
  const s = table.find((x) => x.id === setId);
  if (!s) return table;
  const n = s.tiles.length;
  if (s.x + n > COLS) s.x = Math.max(0, COLS - n);
  if (n > COLS) s.x = 0;
  const others = table.filter((o) => o.id !== setId && collides({ x: s.x, y: s.y, n }, o));
  for (const o of others) {
    const spot = findFree(table, o.x, o.y, o.tiles.length, o.id);
    o.x = spot.x;
    o.y = spot.y;
  }
  return table;
}

/** Porządkuje płytki, jeśli w podanej kolejności nie tworzą układu, a da się je ułożyć. */
function tidy(tiles: TileId[]): TileId[] {
  return arrangeSet(tiles) ?? tiles;
}

/** Wstawia płytki do istniejącego układu w miejscu index. */
export function insertIntoSet(
  table: readonly TableSet[], setId: string, index: number, ids: readonly TileId[],
): TableSet[] {
  const target = table.find((s) => s.id === setId);
  if (!target) return cloneTable(table);
  // indeks liczony bez przenoszonych płytek
  const before = target.tiles.slice(0, index).filter((id) => !ids.includes(id)).length;
  let next = removeTiles(table, ids);
  let t = next.find((s) => s.id === setId);
  if (!t) {
    // cały układ był przenoszony sam w sobie — odtwórz go
    t = { id: setId, tiles: [], x: target.x, y: target.y };
    next.push(t);
  }
  t.tiles.splice(before, 0, ...ids);
  t.tiles = tidy(t.tiles);
  next = settle(next, setId);
  return next;
}

/** Tworzy nowy układ z płytek w kratce (x, y), szukając wolnego miejsca w pobliżu. */
export function newSetAt(
  table: readonly TableSet[], x: number, y: number, ids: readonly TileId[],
): TableSet[] {
  const next = removeTiles(table, ids);
  const tiles = ids.length > 1 ? (arrangeSet(ids) ?? sortByColor(ids)) : ids.slice();
  const spot = findFree(next, x, y, tiles.length);
  next.push({ id: newSetId(), tiles, x: spot.x, y: spot.y });
  return next;
}

/** Przenosi cały układ w nowe miejsce. */
export function moveSet(table: readonly TableSet[], setId: string, x: number, y: number): TableSet[] {
  const next = cloneTable(table);
  const s = next.find((t) => t.id === setId);
  if (!s) return next;
  const spot = findFree(next, x, y, s.tiles.length, setId);
  s.x = spot.x;
  s.y = spot.y;
  return next;
}

/** Rozcina układ przed płytką o indeksie index; druga część ląduje obok. */
export function splitSet(table: readonly TableSet[], setId: string, index: number): TableSet[] {
  const next = cloneTable(table);
  const s = next.find((t) => t.id === setId);
  if (!s || index <= 0 || index >= s.tiles.length) return next;
  const right = s.tiles.splice(index);
  const others = next.filter((t) => t.id !== setId);
  const spot = isFree(others.concat(s), s.x + index + 1, s.y, right.length)
    ? { x: s.x + index + 1, y: s.y }
    : findFree(next, s.x + index + 1, s.y, right.length);
  next.push({ id: newSetId(), tiles: right, x: spot.x, y: spot.y });
  return next;
}

/** Kolejność na stojaku */
export function sortByColor(ids: readonly TileId[]): TileId[] {
  return ids.slice().sort((a, b) => key(a, 'color') - key(b, 'color'));
}
export function sortByValue(ids: readonly TileId[]): TileId[] {
  return ids.slice().sort((a, b) => key(a, 'value') - key(b, 'value'));
}
function key(id: TileId, by: 'color' | 'value') {
  if (isJoker(id)) return 10_000 + id;
  return by === 'color' ? colorOf(id) * 100 + valueOf(id) + id / 1000 : valueOf(id) * 100 + colorOf(id) + id / 1000;
}

/** Wysokość planszy w rzędach */
export function rowsNeeded(table: readonly TableSet[], extra = 2, min = 7): number {
  const maxY = table.reduce((m, s) => Math.max(m, s.y), -1);
  return Math.max(min, maxY + 1 + extra);
}
