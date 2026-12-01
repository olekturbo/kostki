import { describe, expect, it } from 'vitest';
import type { WebSocket } from 'ws';
import { Room } from '../src/server/room';
import type { RoomView, ServerMsg } from '../src/shared/protocol';
import { seededRandom, tile } from '../src/shared/tiles';

function fakeWs() {
  const msgs: ServerMsg[] = [];
  const ws = {
    OPEN: 1,
    readyState: 1,
    send: (m: string) => msgs.push(JSON.parse(m)),
    close: () => {},
  };
  return { ws: ws as unknown as WebSocket, msgs, last: () => (msgs.filter((m) => m.t === 'state').at(-1) as { room: RoomView }).room };
}

describe('Room', () => {
  it('lobby → gra → koniec rundy → kolejna runda', () => {
    const room = new Room('ABCD', seededRandom(1));
    const a = fakeWs();
    const b = fakeWs();
    const ja = room.join('tokenAAAA', 'Ola', a.ws) as { id: string };
    const jb = room.join('tokenBBBB', 'Bartek', b.ws) as { id: string };
    expect(a.last().players.map((p) => p.name)).toEqual(['Ola', 'Bartek']);
    expect(a.last().host).toBe(ja.id);

    expect(room.start(jb.id)).toMatch(/gospodarz/);
    expect(room.start(ja.id)).toBeNull();
    expect(a.last().phase).toBe('playing');
    expect(a.last().round!.rack).toHaveLength(14);
    // ręce innych graczy nie wyciekają
    expect(JSON.stringify(b.last())).not.toContain(JSON.stringify(a.last().round!.rack));

    // podstaw rękę, żeby Ola mogła wyłożyć wszystko
    const r = room.round!;
    r.hands[ja.id] = [tile(0, 10), tile(1, 10), tile(2, 10)];
    r.hands[jb.id] = [tile(3, 5), tile(3, 6)];
    expect(r.order[r.current]).toBe(ja.id);

    expect(room.move(jb.id, 1, [])).toMatchObject({ reason: 'To nie twoja tura' });
    room.move(ja.id, 1, [{ id: 'x', tiles: [tile(0, 10), tile(1, 10), tile(2, 10)], x: 0, y: 0 }]);
    // drugi gracz widzi ruch na żywo
    expect(b.last().round!.working[0]!.tiles).toHaveLength(3);
    expect(room.end(ja.id)).toBeNull();

    const v = a.last();
    expect(v.phase).toBe('roundOver');
    expect(v.round!.result).toMatchObject({ winner: ja.id, reason: 'out' });
    expect(v.players.find((p) => p.id === ja.id)!.score).toBe(11);
    expect(v.players.find((p) => p.id === jb.id)!.score).toBe(-11);
    expect(v.log.at(-1)!.kind).toBe('win');

    expect(room.nextRound(ja.id)).toBeNull();
    expect(a.last().round!.number).toBe(2);
    expect(a.last().round!.current).toBe(jb.id); // zaczyna następny gracz
    room.dispose();
  });

  it('ponowne połączenie tym samym tokenem i blokada dołączenia w trakcie gry', () => {
    const room = new Room('EFGH', seededRandom(2));
    const a = fakeWs();
    const b = fakeWs();
    const ja = room.join('tokenAAAA', 'Ola', a.ws) as { id: string };
    room.join('tokenBBBB', 'Ola', b.ws);
    expect(b.last().players.map((p) => p.name)).toEqual(['Ola', 'Ola 2']);
    room.start(ja.id);
    room.disconnect(ja.id, a.ws);
    expect(b.last().players[0]!.connected).toBe(false);
    const a2 = fakeWs();
    expect(room.join('tokenAAAA', 'Ola', a2.ws)).toEqual({ id: ja.id });
    expect(a2.last().round!.rack).toHaveLength(14);
    expect(room.join('tokenCCCC', 'Ewa', fakeWs().ws)).toEqual({ error: 'Gra przy tym stole już trwa' });
    room.dispose();
  });

  it('wyjście gracza w trakcie gry dwuosobowej kończy rundę', () => {
    const room = new Room('IJKL', seededRandom(3));
    const a = fakeWs();
    const b = fakeWs();
    const ja = room.join('tokenAAAA', 'Ola', a.ws) as { id: string };
    const jb = room.join('tokenBBBB', 'Bartek', b.ws) as { id: string };
    room.start(ja.id);
    room.leave(jb.id);
    expect(a.last().phase).toBe('roundOver');
    expect(a.last().round!.result!.winner).toBe(ja.id);
    room.dispose();
  });
});
