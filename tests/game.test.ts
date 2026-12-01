import { describe, expect, it } from 'vitest';
import {
  createRound, currentPlayer, drawTile, endTurn, resetWorking, timeout, updateWorking, visibleHand, removePlayer, Round,
} from '../src/shared/game';
import { seededRandom, tile, JOKER_A as J } from '../src/shared/tiles';

const R = 0, B = 1, O = 2;
const rnd = () => seededRandom(42);

function rigged(hands: Record<string, number[]>, pool: number[] = []): Round {
  const r = createRound(Object.keys(hands), rnd());
  r.hands = Object.fromEntries(Object.entries(hands).map(([k, v]) => [k, v.slice()]));
  r.pool = pool.slice();
  return r;
}

describe('runda', () => {
  it('rozdaje po 14 płytek i resztę zostawia w puli', () => {
    const r = createRound(['a', 'b', 'c'], rnd());
    expect(Object.values(r.hands).every((h) => h.length === 14)).toBe(true);
    expect(r.pool).toHaveLength(106 - 42);
    const all = new Set([...r.pool, ...Object.values(r.hands).flat()]);
    expect(all.size).toBe(106);
  });

  it('tylko aktualny gracz może ruszać stół', () => {
    const r = createRound(['a', 'b'], rnd());
    expect(updateWorking(r, 'b', []).ok).toBe(false);
  });

  it('dobranie przekazuje turę i cofa zmiany', () => {
    const r = rigged({ a: [tile(R, 1), tile(R, 2), tile(R, 3)], b: [] }, [tile(O, 5)]);
    updateWorking(r, 'a', [{ id: 's', tiles: [tile(R, 1)], x: 0, y: 0 }]);
    expect(visibleHand(r, 'a')).toHaveLength(2);
    drawTile(r, 'a');
    expect(r.hands.a).toHaveLength(4);
    expect(r.working).toEqual([]);
    expect(currentPlayer(r)).toBe('b');
  });

  it('pierwsze wyłożenie, potem tura bez zmian nie może być zatwierdzona', () => {
    const r = rigged(
      { a: [tile(R, 10), tile(B, 10), tile(O, 10), tile(R, 11), tile(R, 5)], b: [tile(O, 1)] },
      [tile(O, 2), tile(O, 3)],
    );
    updateWorking(r, 'a', [{ id: 'g', tiles: [tile(R, 10), tile(B, 10), tile(O, 10)], x: 0, y: 0 }]);
    expect(endTurn(r, 'a')).toMatchObject({ ok: true, event: { meld: true, count: 3 } });
    expect(r.melded.a).toBe(true);
    drawTile(r, 'b');
    // Bez zmian na stole nie da się zakończyć tury wyłożeniem.
    expect(currentPlayer(r)).toBe('a');
    expect(endTurn(r, 'a').ok).toBe(false); // nic nie wyłożył
  });

  it('wyłożenie ostatniej płytki kończy rundę i liczy punkty (joker = 30)', () => {
    const r = rigged({ a: [tile(R, 1), tile(R, 2), tile(R, 3)], b: [tile(B, 5), J] });
    r.melded.a = true;
    updateWorking(r, 'a', [{ id: 's', tiles: [tile(R, 1), tile(R, 2), tile(R, 3)], x: 0, y: 0 }]);
    endTurn(r, 'a');
    expect(r.result).toMatchObject({ winner: 'a', reason: 'out', deltas: { a: 35, b: -35 } });
  });

  it('koniec czasu: niepoprawny ruch = cofnięcie i 3 płytki kary', () => {
    const r = rigged({ a: [tile(R, 1), tile(R, 2)], b: [] }, [1, 2, 3, 4, 5].map((v) => tile(O, v)));
    updateWorking(r, 'a', [{ id: 's', tiles: [tile(R, 1), tile(R, 2)], x: 0, y: 0 }]);
    const res = timeout(r);
    expect(res).toMatchObject({ ok: true, event: { type: 'timeout', committed: false, drew: 3 } });
    expect(r.hands.a).toHaveLength(5);
    expect(r.table).toEqual([]);
  });

  it('koniec czasu: poprawny ruch jest zatwierdzany', () => {
    const r = rigged({ a: [tile(R, 1), tile(R, 2), tile(R, 3), tile(B, 9)], b: [] }, [tile(O, 1)]);
    r.melded.a = true;
    updateWorking(r, 'a', [{ id: 's', tiles: [tile(R, 1), tile(R, 2), tile(R, 3)], x: 0, y: 0 }]);
    expect(timeout(r)).toMatchObject({ event: { committed: true } });
    expect(r.hands.a).toEqual([tile(B, 9)]);
  });

  it('koniec czasu bez zmian: 1 płytka', () => {
    const r = rigged({ a: [], b: [] }, [tile(O, 1), tile(O, 2)]);
    expect(timeout(r)).toMatchObject({ event: { drew: 1 } });
  });

  it('pusta pula: gdy wszyscy spasują, wygrywa najmniejsza suma na ręce', () => {
    const r = rigged({ a: [tile(R, 13)], b: [tile(B, 2)], c: [tile(O, 5)] });
    drawTile(r, 'a');
    drawTile(r, 'b');
    expect(r.result).toBeNull();
    drawTile(r, 'c');
    expect(r.result).toMatchObject({ winner: 'b', reason: 'blocked', deltas: { a: -11, c: -3, b: 14 } });
  });

  it('cofnięcie zmian w turze', () => {
    const r = rigged({ a: [tile(R, 1)], b: [] });
    updateWorking(r, 'a', [{ id: 's', tiles: [tile(R, 1)], x: 0, y: 0 }]);
    resetWorking(r, 'a');
    expect(visibleHand(r, 'a')).toEqual([tile(R, 1)]);
  });

  it('odejście gracza w jego turze przekazuje turę dalej', () => {
    const r = rigged({ a: [tile(R, 1)], b: [tile(R, 2)], c: [tile(R, 3)] });
    removePlayer(r, 'a', rnd());
    expect(r.order).toEqual(['b', 'c']);
    expect(currentPlayer(r)).toBe('b');
    expect(r.pool).toContain(tile(R, 1));
    removePlayer(r, 'c', rnd());
    expect(r.result?.winner).toBe('b');
  });
});
