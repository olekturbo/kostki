import { describe, expect, it } from 'vitest';
import { analyzeSet, arrangeSet, validateTurn, TableSet } from '../src/shared/rules';
import { JOKER_A as J, JOKER_B as J2, tile, valueOf, colorOf, allTiles, isJoker } from '../src/shared/tiles';

const R = 0, B = 1, O = 2, K = 3; // cztery kolory
const set = (id: string, tiles: number[]): TableSet => ({ id, tiles, x: 0, y: 0 });

describe('płytki', () => {
  it('jest 106 płytek: każda kombinacja kolor×liczba dwa razy i 2 jokery', () => {
    const tiles = allTiles();
    expect(tiles).toHaveLength(106);
    expect(tiles.filter(isJoker)).toHaveLength(2);
    const counts = new Map<string, number>();
    for (const id of tiles.filter((t) => !isJoker(t))) {
      const k = `${colorOf(id)}-${valueOf(id)}`;
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    expect(counts.size).toBe(52);
    expect([...counts.values()].every((c) => c === 2)).toBe(true);
  });
});

describe('analyzeSet — grupy', () => {
  it('3 i 4 płytki z różnymi kolorami', () => {
    expect(analyzeSet([tile(R, 7), tile(B, 7), tile(O, 7)])).toMatchObject({ valid: true, kind: 'group', points: 21 });
    expect(analyzeSet([tile(R, 7), tile(B, 7), tile(O, 7), tile(K, 7)])).toMatchObject({ valid: true, points: 28 });
  });
  it('powtórzony kolor jest błędem (także dwie identyczne płytki z różnych kompletów)', () => {
    expect(analyzeSet([tile(R, 7), tile(R, 7, 1), tile(O, 7)]).valid).toBe(false);
  });
  it('5 płytek to za dużo', () => {
    expect(analyzeSet([tile(R, 7), tile(B, 7), tile(O, 7), tile(K, 7), J]).valid).toBe(false);
  });
  it('joker w grupie liczy się jak brakująca płytka', () => {
    expect(analyzeSet([tile(R, 10), J, tile(K, 10)])).toMatchObject({ valid: true, points: 30 });
  });
  it('mniej niż 3 płytki to nie układ', () => {
    expect(analyzeSet([tile(R, 1), tile(B, 1)]).valid).toBe(false);
  });
});

describe('analyzeSet — serie', () => {
  it('kolejne liczby w jednym kolorze', () => {
    expect(analyzeSet([tile(B, 3), tile(B, 4), tile(B, 5)])).toMatchObject({ valid: true, kind: 'run', points: 12 });
  });
  it('cała seria 1–13', () => {
    const run = Array.from({ length: 13 }, (_, i) => tile(O, i + 1));
    expect(analyzeSet(run)).toMatchObject({ valid: true, points: 91 });
  });
  it('mieszane kolory i złe kolejności są błędem', () => {
    expect(analyzeSet([tile(B, 3), tile(R, 4), tile(B, 5)]).valid).toBe(false);
    expect(analyzeSet([tile(B, 5), tile(B, 4), tile(B, 3)]).valid).toBe(false);
    expect(analyzeSet([tile(B, 3), tile(B, 5), tile(B, 6)]).valid).toBe(false);
  });
  it('nie ma zawijania 12-13-1', () => {
    expect(analyzeSet([tile(K, 12), tile(K, 13), tile(K, 1)]).valid).toBe(false);
  });
  it('joker w środku i na końcu', () => {
    expect(analyzeSet([tile(B, 3), J, tile(B, 5)])).toMatchObject({ valid: true, values: [3, 4, 5] });
    expect(analyzeSet([tile(B, 12), tile(B, 13), J]).valid).toBe(false); // 14 nie istnieje
    expect(analyzeSet([J, tile(B, 1), tile(B, 2)]).valid).toBe(false); // 0 nie istnieje
    expect(analyzeSet([J, tile(B, 12), tile(B, 13)])).toMatchObject({ valid: true, points: 36 });
  });
  it('dwa jokery', () => {
    expect(analyzeSet([tile(R, 5), J, J2])).toMatchObject({ valid: true, points: 18 }); // seria 5-6-7 > grupa 15
    expect(analyzeSet([J, J2]).valid).toBe(false);
  });
});

describe('arrangeSet', () => {
  it('układa serię i wstawia joker w lukę', () => {
    expect(arrangeSet([tile(B, 5), tile(B, 3), J])).toEqual([tile(B, 3), J, tile(B, 5)]);
  });
  it('nadmiarowy joker idzie na górę, a przy 13 na dół', () => {
    expect(arrangeSet([tile(B, 4), J, tile(B, 5)])).toEqual([tile(B, 4), tile(B, 5), J]);
    expect(arrangeSet([tile(B, 13), J, tile(B, 12)])).toEqual([J, tile(B, 12), tile(B, 13)]);
  });
  it('zwraca null dla niemożliwych płytek', () => {
    expect(arrangeSet([tile(B, 1), tile(R, 5), tile(O, 9)])).toBeNull();
  });
});

describe('validateTurn', () => {
  const run789 = set('a', [tile(R, 7), tile(R, 8), tile(R, 9)]);

  it('wymaga co najmniej jednej płytki z ręki', () => {
    const res = validateTurn({ startTable: [run789], startHand: [tile(R, 10)], endTable: [run789], hasMeld: true, minMeld: 30 });
    expect(res.ok).toBe(false);
  });

  it('pierwsze wyłożenie: min. 30 pkt tylko z własnych płytek', () => {
    const hand = [tile(B, 10), tile(R, 10), tile(O, 10), tile(K, 1), tile(K, 2), tile(K, 3)];
    const ok = validateTurn({
      startTable: [run789], startHand: hand, hasMeld: false, minMeld: 30,
      endTable: [run789, set('n', [tile(B, 10), tile(R, 10), tile(O, 10)])],
    });
    expect(ok).toMatchObject({ ok: true, meldPoints: 30 });

    const tooLow = validateTurn({
      startTable: [], startHand: hand, hasMeld: false, minMeld: 30,
      endTable: [set('n', [tile(K, 1), tile(K, 2), tile(K, 3)])],
    });
    expect(tooLow.ok).toBe(false);
  });

  it('pierwsze wyłożenie: dokładanie do cudzych układów jest zabronione', () => {
    const hand = [tile(R, 10), tile(B, 11), tile(R, 11), tile(O, 11)];
    const res = validateTurn({
      startTable: [run789], startHand: hand, hasMeld: false, minMeld: 30,
      endTable: [set('a', [...run789.tiles, tile(R, 10)]), set('n', [tile(B, 11), tile(R, 11), tile(O, 11)])],
    });
    expect(res).toMatchObject({ ok: false, badSets: ['a'] });
  });

  it('joker w pierwszym wyłożeniu liczy się za liczbę, którą zastępuje', () => {
    const res = validateTurn({
      startTable: [], startHand: [tile(K, 9), J, tile(K, 11)], hasMeld: false, minMeld: 30,
      endTable: [set('n', [tile(K, 9), J, tile(K, 11)])],
    });
    expect(res).toMatchObject({ ok: true, meldPoints: 30 });
  });

  it('przebudowa stołu: rozbicie serii i dołożenie płytki', () => {
    const table = [set('a', [tile(R, 3), tile(R, 4), tile(R, 5), tile(R, 6)]), set('b', [tile(B, 6), tile(O, 6), tile(K, 6)])];
    // Gracz dokłada R2 na początek serii i przenosi R6 z serii do grupy szóstek jako czwartą płytkę.
    const res = validateTurn({
      startTable: table, startHand: [tile(R, 7), tile(R, 2)], hasMeld: true, minMeld: 30,
      endTable: [set('a', [tile(R, 2), tile(R, 3), tile(R, 4), tile(R, 5)]), set('b', [tile(B, 6), tile(O, 6), tile(K, 6), tile(R, 6)])],
    });
    expect(res).toMatchObject({ ok: true, played: [tile(R, 2)] });
  });

  it('odebranie jokera: musi zostać wyłożony w tej samej turze', () => {
    const table = [set('a', [tile(B, 4), J, tile(B, 6)])];
    // podmieniam joker na B5 i wykładam joker w nowej grupie
    const res = validateTurn({
      startTable: table, startHand: [tile(B, 5), tile(R, 9), tile(O, 9)], hasMeld: true, minMeld: 30,
      endTable: [set('a', [tile(B, 4), tile(B, 5), tile(B, 6)]), set('n', [tile(R, 9), tile(O, 9), J])],
    });
    expect(res.ok).toBe(true);

    // próba zabrania jokera na rękę
    const steal = validateTurn({
      startTable: table, startHand: [tile(B, 5)], hasMeld: true, minMeld: 30,
      endTable: [set('a', [tile(B, 4), tile(B, 5), tile(B, 6)])],
    });
    expect(steal).toMatchObject({ ok: false, reason: 'Płytek ze stołu nie można zabierać na rękę' });
  });

  it('niepoprawny układ zostaje wskazany', () => {
    const res = validateTurn({
      startTable: [], startHand: [tile(R, 1), tile(R, 2)], hasMeld: true, minMeld: 30,
      endTable: [set('x', [tile(R, 1), tile(R, 2)])],
    });
    expect(res).toMatchObject({ ok: false, badSets: ['x'] });
  });

  it('nie można wyłożyć cudzej płytki ani tej samej dwa razy', () => {
    const res = validateTurn({
      startTable: [], startHand: [tile(R, 1)], hasMeld: true, minMeld: 30,
      endTable: [set('x', [tile(R, 1), tile(R, 2), tile(R, 3)])],
    });
    expect(res.ok).toBe(false);
    const dup = validateTurn({
      startTable: [], startHand: [tile(R, 1), tile(R, 2)], hasMeld: true, minMeld: 30,
      endTable: [set('x', [tile(R, 1), tile(R, 2), tile(R, 1)])],
    });
    expect(dup.ok).toBe(false);
  });
});
