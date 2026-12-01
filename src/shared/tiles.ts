/**
 * Płytki: 106 sztuk.
 *  - id 0..103: 4 kolory × liczby 1..13 × 2 komplety
 *    kolor = floor(id / 26), liczba = id % 13 + 1
 *  - id 104, 105: jokery
 */
export type TileId = number;

export const TILE_COUNT = 106;
export const COLOR_COUNT = 4;
export const JOKER_PENALTY = 30;

export function isJoker(id: TileId): boolean {
  return id >= 104;
}

/** 0..3 dla zwykłych płytek, -1 dla jokera */
export function colorOf(id: TileId): number {
  return isJoker(id) ? -1 : Math.floor(id / 26);
}

/** 1..13 dla zwykłych płytek, 0 dla jokera */
export function valueOf(id: TileId): number {
  return isJoker(id) ? 0 : (id % 13) + 1;
}

/** Wartość karna płytki pozostałej na ręce na koniec rundy */
export function penaltyOf(id: TileId): number {
  return isJoker(id) ? JOKER_PENALTY : valueOf(id);
}

export function handPenalty(hand: readonly TileId[]): number {
  return hand.reduce((sum, id) => sum + penaltyOf(id), 0);
}

export function isValidTileId(id: unknown): id is TileId {
  return typeof id === 'number' && Number.isInteger(id) && id >= 0 && id < TILE_COUNT;
}

export function allTiles(): TileId[] {
  return Array.from({ length: TILE_COUNT }, (_, i) => i);
}

/** Deterministyczny generator (mulberry32) — do testów i powtarzalnych rozdań */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(items: T[], random: () => number): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [a[i], a[j]] = [a[j]!, a[i]!];
  }
  return a;
}

/** Pomocnik: znajdź id płytki o danym kolorze i liczbie (kopia 0 lub 1) */
export function tile(color: number, value: number, copy: 0 | 1 = 0): TileId {
  return color * 26 + copy * 13 + (value - 1);
}

export const JOKER_A: TileId = 104;
export const JOKER_B: TileId = 105;
