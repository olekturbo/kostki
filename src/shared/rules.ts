import { TileId, colorOf, isJoker, isValidTileId, valueOf } from './tiles.js';

/**
 * Układ na stole. Kolejność płytek ma znaczenie dla serii:
 * jokery reprezentują liczbę wynikającą z ich pozycji.
 * x, y to pozycja na stole (w kratkach) — tylko dla wyglądu.
 */
export interface TableSet {
  id: string;
  tiles: TileId[];
  x: number;
  y: number;
}

export type SetAnalysis =
  | { valid: true; kind: 'group' | 'run'; points: number; values: number[] }
  | { valid: false; reason: string };

const MIN_SET = 3;

function analyzeGroup(ids: readonly TileId[]): SetAnalysis {
  if (ids.length > 4) return { valid: false, reason: 'Grupa może mieć najwyżej 4 płytki' };
  const real = ids.filter((id) => !isJoker(id));
  const value = valueOf(real[0]!);
  if (real.some((id) => valueOf(id) !== value)) {
    return { valid: false, reason: 'Grupa musi mieć jednakowe liczby' };
  }
  const colors = new Set(real.map(colorOf));
  if (colors.size !== real.length) {
    return { valid: false, reason: 'W grupie kolory nie mogą się powtarzać' };
  }
  return { valid: true, kind: 'group', points: value * ids.length, values: ids.map(() => value) };
}

function analyzeRun(ids: readonly TileId[]): SetAnalysis {
  const real = ids.filter((id) => !isJoker(id));
  const color = colorOf(real[0]!);
  if (real.some((id) => colorOf(id) !== color)) {
    return { valid: false, reason: 'Seria musi być w jednym kolorze' };
  }
  const firstIdx = ids.findIndex((id) => !isJoker(id));
  const start = valueOf(ids[firstIdx]!) - firstIdx;
  const end = start + ids.length - 1;
  if (start < 1 || end > 13) {
    return { valid: false, reason: 'Seria wychodzi poza zakres 1–13' };
  }
  for (let k = 0; k < ids.length; k++) {
    const id = ids[k]!;
    if (!isJoker(id) && valueOf(id) !== start + k) {
      return { valid: false, reason: 'Liczby w serii muszą iść po kolei' };
    }
  }
  const values = ids.map((_, k) => start + k);
  return { valid: true, kind: 'run', points: values.reduce((a, b) => a + b, 0), values };
}

/** Sprawdza pojedynczy układ (grupę albo serię) w podanej kolejności. */
export function analyzeSet(ids: readonly TileId[]): SetAnalysis {
  if (ids.length < MIN_SET) return { valid: false, reason: 'Układ musi mieć co najmniej 3 płytki' };
  if (ids.every(isJoker)) return { valid: false, reason: 'Układ nie może składać się z samych jokerów' };

  const group = analyzeGroup(ids);
  const run = analyzeRun(ids);
  if (group.valid && run.valid) return group.points >= run.points ? group : run;
  if (group.valid) return group;
  if (run.valid) return run;

  // Wybierz komunikat, który bardziej pasuje do tego, co gracz próbował ułożyć.
  const real = ids.filter((id) => !isJoker(id));
  const sameColor = real.every((id) => colorOf(id) === colorOf(real[0]!));
  return sameColor ? run : group;
}

/**
 * Próbuje ułożyć płytki w poprawnej kolejności (pomoc przy upuszczaniu płytki
 * na układ). Zwraca nową kolejność albo null, jeśli się nie da.
 */
export function arrangeSet(ids: readonly TileId[]): TileId[] | null {
  if (analyzeSet(ids).valid) return ids.slice();
  const real = ids.filter((id) => !isJoker(id));
  const jokers = ids.filter(isJoker);
  if (real.length === 0) return null;

  // Grupa: kolejność obojętna — po kolorze, jokery na koniec.
  if (real.every((id) => valueOf(id) === valueOf(real[0]!))) {
    const group = [...real].sort((a, b) => colorOf(a) - colorOf(b)).concat(jokers);
    return analyzeSet(group).valid ? group : null;
  }

  // Seria: rosnąco, luki wypełnione jokerami, nadmiarowe jokery na górę (albo na dół, gdy brak miejsca).
  const sorted = [...real].sort((a, b) => valueOf(a) - valueOf(b));
  const free = jokers.slice();
  const out: TileId[] = [sorted[0]!];
  for (let i = 1; i < sorted.length; i++) {
    const gap = valueOf(sorted[i]!) - valueOf(sorted[i - 1]!) - 1;
    if (gap < 0 || gap > free.length) return null;
    for (let g = 0; g < gap; g++) out.push(free.pop()!);
    out.push(sorted[i]!);
  }
  let low = valueOf(sorted[0]!);
  let high = valueOf(sorted[sorted.length - 1]!);
  while (free.length) {
    if (high < 13) {
      out.push(free.pop()!);
      high++;
    } else if (low > 1) {
      out.unshift(free.pop()!);
      low--;
    } else return null;
  }
  return analyzeSet(out).valid ? out : null;
}

export function setsTiles(sets: readonly TableSet[]): TileId[] {
  return sets.flatMap((s) => s.tiles);
}

export type TurnCheck =
  | { ok: true; played: TileId[]; meldPoints: number }
  | { ok: false; reason: string; badSets: string[] };

export interface TurnInput {
  startTable: readonly TableSet[];
  startHand: readonly TileId[];
  endTable: readonly TableSet[];
  hasMeld: boolean;
  minMeld: number;
}

/**
 * Sprawdza stan stołu w trakcie tury (czy gracz nie dodał płytek, których nie ma,
 * i nie zabrał nic ze stołu). Nie sprawdza poprawności układów.
 */
export function checkTableIntegrity(
  startTable: readonly TableSet[],
  startHand: readonly TileId[],
  table: readonly TableSet[],
): string | null {
  const allowed = new Set<TileId>([...setsTiles(startTable), ...startHand]);
  const seen = new Set<TileId>();
  for (const s of table) {
    if (typeof s.id !== 'string' || !Array.isArray(s.tiles)) return 'Nieprawidłowe dane stołu';
    for (const id of s.tiles) {
      if (!isValidTileId(id)) return 'Nieprawidłowa płytka';
      if (!allowed.has(id)) return 'Ta płytka nie należy do ciebie';
      if (seen.has(id)) return 'Płytka występuje dwa razy';
      seen.add(id);
    }
  }
  for (const id of setsTiles(startTable)) {
    if (!seen.has(id)) return 'Płytek ze stołu nie można zabierać na rękę';
  }
  return null;
}

/** Pełna kontrola ruchu na koniec tury. */
export function validateTurn(input: TurnInput): TurnCheck {
  const { startTable, startHand, endTable, hasMeld, minMeld } = input;
  const integrity = checkTableIntegrity(startTable, startHand, endTable);
  if (integrity) return { ok: false, reason: integrity, badSets: [] };

  const startIds = new Set(setsTiles(startTable));
  const played = setsTiles(endTable).filter((id) => !startIds.has(id));
  if (played.length === 0) {
    return { ok: false, reason: 'Wyłóż co najmniej jedną płytkę albo dobierz', badSets: [] };
  }

  const nonEmpty = endTable.filter((s) => s.tiles.length > 0);
  const badSets = nonEmpty.filter((s) => !analyzeSet(s.tiles).valid).map((s) => s.id);
  if (badSets.length) {
    return { ok: false, reason: 'Na stole są niepoprawne układy', badSets };
  }

  let meldPoints = 0;
  if (!hasMeld) {
    const key = (ids: readonly TileId[]) => [...ids].sort((a, b) => a - b).join(',');
    const startKeys = new Map<string, number>();
    for (const s of startTable) startKeys.set(key(s.tiles), (startKeys.get(key(s.tiles)) ?? 0) + 1);
    const playedSet = new Set(played);
    const bad: string[] = [];
    for (const s of nonEmpty) {
      const k = key(s.tiles);
      const left = startKeys.get(k) ?? 0;
      if (left > 0) {
        startKeys.set(k, left - 1);
        continue;
      }
      if (s.tiles.every((id) => playedSet.has(id))) {
        meldPoints += (analyzeSet(s.tiles) as { points: number }).points;
      } else {
        bad.push(s.id);
      }
    }
    if (bad.length) {
      return {
        ok: false,
        reason: 'Przed pierwszym wyłożeniem nie wolno ruszać układów na stole',
        badSets: bad,
      };
    }
    if (meldPoints < minMeld) {
      return {
        ok: false,
        reason: `Pierwsze wyłożenie musi mieć co najmniej ${minMeld} pkt (masz ${meldPoints})`,
        badSets: [],
      };
    }
  }
  return { ok: true, played, meldPoints };
}
