import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ClientMsg, RoomView } from '../shared/protocol';
import { TableSet, analyzeSet, setsTiles, validateTurn } from '../shared/rules';
import { TileId } from '../shared/tiles';
import {
  COLS, findFree, insertIntoSet, moveSet, newSetAt, removeTiles, rowsNeeded, sortByColor, sortByValue, splitSet,
} from '../shared/tableOps';
import { Tile } from './Tile';
import { savedZoom, saveZoom } from './identity';
import { RoundOver } from './RoundOver';
import { Help } from './Help';

const PAD = 10; // margines planszy
const HANDLE = 14; // miejsce na uchwyt układu nad płytkami

type Source = 'hand' | 'table';
interface Press {
  id: TileId | null; // null = naciśnięcie na pustej planszy
  from: Source | 'board';
  setId?: string;
  whole?: boolean; // przeciąganie całego układu za uchwyt
  x0: number;
  y0: number;
  ox: number;
  oy: number;
}
interface Drag {
  ids: TileId[];
  from: Source;
  setId?: string;
  whole: boolean;
  x: number;
  y: number;
  ox: number;
  oy: number;
}
type Hover =
  | { kind: 'set'; setId: string; index: number }
  | { kind: 'board'; x: number; y: number; n: number }
  | { kind: 'hand'; index: number }
  | null;

const clone = (t: readonly TableSet[]) => t.map((s) => ({ ...s, tiles: s.tiles.slice() }));
const tableKey = (t: readonly TableSet[]) =>
  t
    .map((s) => s.tiles.join(','))
    .sort()
    .join('|');

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

interface Props {
  view: RoomView;
  send: (m: ClientMsg) => void;
  notify: (text: string) => void;
  badSets: string[];
}

export function Game({ view, send, notify, badSets }: Props) {
  const round = view.round!;
  const me = view.me;
  const meP = view.players.find((p) => p.id === me);
  const playing = view.phase === 'playing';
  const myTurn = playing && round.current === me;
  const melded = !!meP?.melded;
  const turnKey = `${round.number}/${round.turnNumber}`;

  // ---------- stół lokalny (w mojej turze) ----------
  const [local, setLocal] = useState<TableSet[]>(() => clone(round.working));
  const seq = useRef(round.ackSeq);
  const history = useRef<TableSet[][]>([]);
  const lastTurn = useRef(turnKey);

  useEffect(() => {
    if (lastTurn.current !== turnKey) {
      lastTurn.current = turnKey;
      history.current = [];
      setLocal(clone(round.working));
      setSelection([]);
      return;
    }
    if (round.ackSeq >= seq.current) setLocal(clone(round.working));
  }, [round]);

  const table = myTurn ? local : round.working;
  const committed = useMemo(() => new Set(setsTiles(round.table)), [round.table]);
  const onTable = useMemo(() => new Set(setsTiles(table)), [table]);
  const lastPlayed = useMemo(() => new Set(round.lastPlayed), [round.lastPlayed]);

  // ---------- kolejność płytek na stojaku ----------
  const [order, setOrder] = useState<TileId[]>(() => sortByColor(round.rack));
  const [fresh, setFresh] = useState<Set<TileId>>(new Set());
  const roundNo = useRef(round.number);
  useEffect(() => {
    if (roundNo.current !== round.number) {
      roundNo.current = round.number;
      setOrder(sortByColor(round.rack));
      setFresh(new Set());
      return;
    }
    const rack = new Set(round.rack);
    const kept = order.filter((id) => rack.has(id));
    const keptSet = new Set(kept);
    const added = round.rack.filter((id) => !keptSet.has(id));
    if (added.length || kept.length !== order.length) setOrder([...kept, ...added]);
    if (added.length) {
      setFresh(new Set(added));
      const t = setTimeout(() => setFresh(new Set()), 6000);
      return () => clearTimeout(t);
    }
  }, [round.rack]);
  const hand = order.filter((id) => !(myTurn && onTable.has(id)));

  // ---------- zaznaczenie ----------
  const [selection, setSelection] = useState<TileId[]>([]);
  const selected = new Set(selection);
  const toggle = (id: TileId) =>
    setSelection((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  // ---------- kontrola ruchu ----------
  const analyses = useMemo(() => new Map(table.map((s) => [s.id, analyzeSet(s.tiles)])), [table]);
  const changed = myTurn && tableKey(local) !== tableKey(round.table);
  const check = myTurn
    ? validateTurn({
        startTable: round.table,
        startHand: round.rack,
        endTable: local,
        hasMeld: melded,
        minMeld: view.settings.minMeld,
      })
    : null;
  const meldPoints = useMemo(() => {
    if (melded || !myTurn) return 0;
    return local
      .filter((s) => s.tiles.every((id) => !committed.has(id)))
      .reduce((sum, s) => {
        const a = analyses.get(s.id);
        return sum + (a && a.valid ? a.points : 0);
      }, 0);
  }, [local, analyses, melded, myTurn]);

  // ---------- akcje ----------
  const apply = (next: TableSet[]) => {
    history.current.push(S.current.table);
    if (history.current.length > 60) history.current.shift();
    setLocal(next);
    seq.current++;
    send({ t: 'move', seq: seq.current, table: next });
  };
  const stepBack = () => {
    const prev = history.current.pop();
    if (!prev) return;
    setLocal(prev);
    seq.current++;
    send({ t: 'move', seq: seq.current, table: prev });
  };
  const resetAll = () => {
    history.current = [];
    setLocal(clone(round.table));
    setSelection([]);
    seq.current++;
    send({ t: 'reset', seq: seq.current });
  };
  const endTurn = () => send({ t: 'end' });
  const draw = () => {
    setSelection([]);
    send({ t: 'draw' });
  };

  // ---------- rozmiar płytek ----------
  const scrollRef = useRef<HTMLDivElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const [cw, setCw] = useState<number>(savedZoom() ?? 40);
  useLayoutEffect(() => {
    if (savedZoom()) return;
    const w = scrollRef.current?.clientWidth ?? 900;
    setCw(Math.max(34, Math.min(56, Math.floor((w - PAD * 2) / COLS))));
  }, []);
  const zoom = (d: number) => {
    const z = Math.max(24, Math.min(64, cw + d));
    setCw(z);
    saveZoom(z);
  };
  const tw = cw - 4;
  const th = Math.round(tw * 1.36);
  const rh = th + HANDLE + 6;
  const rows = rowsNeeded(table, myTurn ? 3 : 1, 5);

  // ---------- przeciąganie ----------
  const press = useRef<Press | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [hover, setHover] = useState<Hover>(null);
  const S = useRef({ myTurn, melded, table, committed, selection, hand, order, cw, rh, drag, onTable });
  S.current = { myTurn, melded, table, committed, selection, hand, order, cw, rh, drag, onTable };

  const canTakeFromTable = (ids: TileId[]) => {
    const s = S.current;
    if (!s.myTurn) return false;
    if (!s.melded && ids.some((id) => s.committed.has(id))) {
      notify('Przed pierwszym wyłożeniem nie możesz ruszać płytek leżących na stole.');
      return false;
    }
    return true;
  };

  const startPress = (e: PointerEvent, p: Omit<Press, 'x0' | 'y0' | 'ox' | 'oy'>, el?: HTMLElement) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const r = el?.getBoundingClientRect();
    press.current = { ...p, x0: e.clientX, y0: e.clientY, ox: r ? e.clientX - r.left : 0, oy: r ? e.clientY - r.top : 0 };
  };

  const locate = (x: number, y: number, d: Drag): Hover => {
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    if (!el) return null;
    const s = S.current;
    if (el.closest('[data-hand]')) {
      if (d.whole) return null;
      const tiles = [...document.querySelectorAll<HTMLElement>('[data-hand] [data-tile]:not(.dragging)')];
      const index = tiles.filter((t) => {
        const r = t.getBoundingClientRect();
        return r.top + r.height < y || (r.top < y + r.height / 2 && r.left + r.width / 2 < x);
      }).length;
      return { kind: 'hand', index };
    }
    if (!s.myTurn) return null;
    let setEl = el.closest<HTMLElement>('[data-set]');
    if (!setEl) {
      // obok układu (do ~1 płytki od krawędzi) też liczy się jako dołożenie do niego
      let bestDist = Infinity;
      for (const cand of document.querySelectorAll<HTMLElement>('[data-set]')) {
        if (d.whole && cand.dataset.set === d.setId) continue;
        const r = cand.getBoundingClientRect();
        if (y < r.top - 4 || y > r.bottom + 4) continue;
        const dist = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
        if (dist < s.cw * 0.95 && dist < bestDist) {
          bestDist = dist;
          setEl = cand;
        }
      }
    }
    const setId = setEl?.dataset.set;
    if (setEl && setId && !(d.whole && setId === d.setId)) {
      const tiles = [...setEl.querySelectorAll<HTMLElement>('[data-tile]')];
      const index = tiles.filter((t) => {
        const r = t.getBoundingClientRect();
        return r.left + r.width / 2 < x;
      }).length;
      return { kind: 'set', setId, index };
    }
    const board = boardRef.current;
    if (board && el.closest('[data-board]')) {
      const r = board.getBoundingClientRect();
      const n = d.ids.length;
      const cx = Math.round((x - d.ox - r.left - PAD) / s.cw);
      const cy = Math.round((y - d.oy - r.top - HANDLE) / s.rh);
      const without = d.whole ? s.table : removeTiles(s.table, d.ids);
      const spot = findFree(without, cx, Math.max(0, cy), n, d.whole ? d.setId : undefined);
      return { kind: 'board', x: spot.x, y: spot.y, n };
    }
    return null;
  };

  const drop = (d: Drag, h: Hover) => {
    const s = S.current;
    if (!h) return;
    if (h.kind === 'hand') {
      if (d.from === 'table' && d.ids.some((id) => s.committed.has(id))) {
        notify('Płytki, które leżały na stole, muszą na nim zostać.');
        return;
      }
      if (d.from === 'table') apply(removeTiles(s.table, d.ids));
      const visible = s.hand.filter((id) => !d.ids.includes(id));
      visible.splice(h.index, 0, ...d.ids);
      const rest = s.order.filter((id) => !visible.includes(id));
      setOrder([...visible, ...rest]);
      setSelection([]);
      return;
    }
    if (!s.myTurn) return;
    if (h.kind === 'set') {
      const target = s.table.find((t) => t.id === h.setId);
      if (!s.melded && target?.tiles.some((id) => s.committed.has(id))) {
        notify('Przed pierwszym wyłożeniem możesz dokładać tylko do swoich nowych układów.');
        return;
      }
      apply(insertIntoSet(s.table, h.setId, h.index, d.ids));
    } else if (d.whole && d.setId) {
      apply(moveSet(s.table, d.setId, h.x, h.y));
    } else {
      apply(newSetAt(s.table, h.x, h.y, d.ids));
    }
    setSelection([]);
  };

  // nasłuchiwacze okna rejestrujemy raz, więc wołają zawsze najnowsze wersje funkcji
  const F = useRef({ locate, drop, canTakeFromTable, toggle, autoScroll: (_x: number, _y: number) => {} });

  useEffect(() => {
    const f = () => F.current;
    const move = (e: PointerEvent) => {
      const p = press.current;
      if (!p) return;
      const s = S.current;
      if (!s.drag) {
        if (p.from === 'board' || p.id === null) return;
        if (Math.hypot(e.clientX - p.x0, e.clientY - p.y0) < 6) return;
        let ids: TileId[];
        let ox = p.ox;
        if (p.whole) {
          const set = s.table.find((t) => t.id === p.setId);
          if (!set) return;
          ids = set.tiles.slice();
        } else {
          ids = s.selection.includes(p.id) ? s.selection.slice() : [p.id];
          ox += ids.indexOf(p.id) * s.cw;
        }
        if (p.from === 'table' && !f().canTakeFromTable(ids)) {
          press.current = null;
          return;
        }
        if (p.from === 'hand' && !s.myTurn) {
          ids = ids.filter((id) => !s.onTable.has(id));
        }
        // płytki z ręki zaznaczone razem ze stołowymi — przy starcie z ręki bierzemy tylko te, które wolno
        if (ids.some((id) => s.committed.has(id)) && !f().canTakeFromTable(ids)) {
          press.current = null;
          return;
        }
        const d: Drag = { ids, from: p.from as Source, setId: p.setId, whole: !!p.whole, x: e.clientX, y: e.clientY, ox, oy: p.oy };
        setDrag(d);
        setHover(f().locate(e.clientX, e.clientY, d));
        return;
      }
      e.preventDefault();
      const d = { ...s.drag, x: e.clientX, y: e.clientY };
      setDrag(d);
      setHover(f().locate(e.clientX, e.clientY, d));
      f().autoScroll(e.clientX, e.clientY);
    };
    const up = (e: PointerEvent) => {
      const p = press.current;
      press.current = null;
      const s = S.current;
      if (s.drag) {
        const d = { ...s.drag, x: e.clientX, y: e.clientY };
        f().drop(d, f().locate(e.clientX, e.clientY, d));
        setDrag(null);
        setHover(null);
        return;
      }
      if (!p || Math.hypot(e.clientX - p.x0, e.clientY - p.y0) > 8) return;
      if (p.from === 'board') {
        // dotknięcie pustego miejsca z zaznaczonymi płytkami = połóż je tutaj
        if (s.myTurn && s.selection.length) {
          const d: Drag = { ids: s.selection, from: 'hand', whole: false, x: e.clientX, y: e.clientY, ox: s.cw / 2, oy: 10 };
          if (s.selection.some((id) => s.committed.has(id)) && !f().canTakeFromTable(s.selection)) return;
          f().drop(d, f().locate(e.clientX, e.clientY, d));
        }
        return;
      }
      if (p.id === null || p.whole) return;
      if (p.from === 'table') {
        if (!s.myTurn) return;
        if (!s.melded && s.committed.has(p.id)) {
          notify('Przed pierwszym wyłożeniem nie możesz ruszać płytek leżących na stole.');
          return;
        }
      }
      f().toggle(p.id);
    };
    const cancel = () => {
      press.current = null;
      setDrag(null);
      setHover(null);
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
  }, []);

  function autoScroll(x: number, y: number) {
    const el = scrollRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const edge = 40;
    if (y > r.top && y < r.bottom) {
      if (x < r.left + edge) el.scrollLeft -= 12;
      else if (x > r.right - edge) el.scrollLeft += 12;
    }
    if (x > r.left && x < r.right) {
      if (y < r.top + edge && y > r.top) el.scrollTop -= 12;
      else if (y > r.bottom - edge && y < r.bottom) el.scrollTop += 12;
    }
  }
  F.current = { locate, drop, canTakeFromTable, toggle, autoScroll };

  // skróty klawiszowe
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.tagName === 'INPUT') return;
      if ((e.ctrlKey || e.metaKey) && e.key === 'z' && S.current.myTurn) {
        e.preventDefault();
        stepBack();
      }
      if (e.key === 'Escape') setSelection([]);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  // ---------- czas ----------
  const receivedAt = useMemo(() => Date.now(), [round]);
  const now = useNow(playing && round.turnRemainingMs !== null);
  const remaining = round.turnRemainingMs === null ? null : Math.max(0, round.turnRemainingMs - (now - receivedAt));
  const frac = remaining === null || !round.turnTotalMs ? 1 : remaining / round.turnTotalMs;
  const secs = remaining === null ? null : Math.ceil(remaining / 1000);
  const urgent = secs !== null && secs <= 10;

  const current = view.players.find((p) => p.id === round.current);
  const [helpOpen, setHelpOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const dragging = new Set(drag?.ids ?? []);
  const bad = new Set(badSets);

  // ---------- render ----------
  const tileFlags = (id: TileId, where: Source) =>
    [
      selected.has(id) && 'selected',
      dragging.has(id) && 'dragging',
      where === 'table' && myTurn && !committed.has(id) && 'mine',
      where === 'table' && lastPlayed.has(id) && 'last',
      where === 'hand' && fresh.has(id) && 'fresh',
    ]
      .filter(Boolean)
      .join(' ');

  return (
    <div
      class={`game ${myTurn ? 'my-turn' : ''} ${drag ? 'is-dragging' : ''}`}
      style={{ '--cw': `${cw}px`, '--tw': `${tw}px`, '--th': `${th}px`, '--rh': `${rh}px` } as any}
    >
      <header class="topbar">
        <div class="brand" aria-label="Kostki">
          <span class="brand-tile">K</span>
          <span class="brand-name">Kostki</span>
        </div>
        <div class="top-info">
          <span class="chip">stół <b>{view.code}</b></span>
          <span class="chip">runda <b>{round.number}</b></span>
          <span class="chip" title="Płytki w puli">pula <b>{round.poolCount}</b></span>
        </div>
        <div class="top-actions">
          <button class="btn icon" onClick={() => zoom(-4)} aria-label="Pomniejsz płytki">−</button>
          <button class="btn icon" onClick={() => zoom(4)} aria-label="Powiększ płytki">+</button>
          <button class="btn small" onClick={() => setHelpOpen(true)}>Zasady</button>
          <button
            class="btn small ghost"
            onClick={() => {
              if (confirm('Na pewno opuścić grę? Twoje płytki wrócą do puli.')) send({ t: 'leave' });
            }}
          >
            Wyjdź
          </button>
        </div>
      </header>

      <aside class="players" aria-label="Gracze">
        {view.players.map((p) => {
          const isCur = playing && p.id === round.current;
          return (
            <div class={`player ${isCur ? 'current' : ''} ${p.connected ? '' : 'away'} ${p.id === me ? 'me' : ''}`}>
              <div class="player-top">
                <span class="player-name">
                  {p.name}
                  {p.id === me && <span class="tag">ty</span>}
                </span>
                <span class="player-score">{p.score} pkt</span>
              </div>
              <div class="player-meta">
                <span class="stack" aria-label={`${p.tileCount} płytek`}>
                  <span class="stack-tile" />
                  {p.tileCount}
                </span>
                {!p.melded && <span class="muted small">jeszcze nie wyłożył(a)</span>}
                {!p.connected && <span class="muted small">rozłączony</span>}
              </div>
              {isCur && secs !== null && (
                <div class={`timer ${urgent ? 'urgent' : ''}`} aria-label={`Pozostało ${secs} sekund`}>
                  <div class="timer-bar" style={{ width: `${frac * 100}%` }} />
                </div>
              )}
            </div>
          );
        })}
        <section class={`log ${logOpen ? 'open' : ''}`} aria-label="Przebieg gry">
          <button class="log-toggle" onClick={() => setLogOpen((o) => !o)}>
            Przebieg gry
          </button>
          <ol>
            {view.log
              .slice(-12)
              .reverse()
              .map((l) => (
                <li class={`log-${l.kind}`} key={l.id}>
                  {l.text}
                </li>
              ))}
          </ol>
        </section>
      </aside>

      <section class="table-area felt" aria-label="Stół">
        <div
          class="board-scroll"
          ref={scrollRef}
          onPointerDown={(e) => {
            if (!(e.target as HTMLElement).closest('[data-tile],.set-handle,.cut'))
              startPress(e as any, { id: null, from: 'board' });
          }}
        >
          <div
            class="board"
            data-board
            ref={boardRef}
            style={{ width: `${COLS * cw + PAD * 2}px`, height: `${rows * rh + PAD}px` }}
          >
            {table.map((s) => {
              const a = analyses.get(s.id);
              const invalid = a && !a.valid;
              const touchable = myTurn && (melded || s.tiles.every((id) => !committed.has(id)));
              const hot = hover?.kind === 'set' && hover.setId === s.id;
              const hidden = drag?.whole && drag.setId === s.id;
              return (
                <div
                  key={s.id}
                  class={`set ${invalid ? 'invalid' : ''} ${bad.has(s.id) ? 'flagged' : ''} ${hot ? 'hot' : ''} ${hidden ? 'moving' : ''}`}
                  data-set={s.id}
                  style={{ left: `${PAD + s.x * cw}px`, top: `${HANDLE + s.y * rh}px`, width: `${s.tiles.length * cw}px` }}
                >
                  {touchable && (
                    <div
                      class="set-handle"
                      title="Przeciągnij, aby przesunąć cały układ"
                      onPointerDown={(e) =>
                        startPress(e as any, { id: s.tiles[0]!, from: 'table', setId: s.id, whole: true }, e.currentTarget.parentElement!)
                      }
                    />
                  )}
                  {s.tiles.map((id, i) => (
                    <>
                      {touchable && i > 0 && (
                        <button
                          class="cut"
                          style={{ left: `${i * cw - 7}px` }}
                          title="Rozdziel układ w tym miejscu"
                          aria-label="Rozdziel układ"
                          onClick={() => apply(splitSet(local, s.id, i))}
                        />
                      )}
                      {hot && hover.index === i && <span class="insert-mark" style={{ left: `${i * cw - 2}px` }} />}
                      <Tile
                        id={id}
                        flags={tileFlags(id, 'table')}
                        style={{ left: `${i * cw}px` }}
                        onPointerDown={(e) =>
                          startPress(e as any, { id, from: 'table', setId: s.id }, e.currentTarget as HTMLElement)
                        }
                      />
                    </>
                  ))}
                  {hot && hover.index === s.tiles.length && (
                    <span class="insert-mark" style={{ left: `${s.tiles.length * cw - 2}px` }} />
                  )}
                  {invalid && myTurn && <span class="set-note">{(a as { reason: string }).reason}</span>}
                </div>
              );
            })}
            {hover?.kind === 'board' && (
              <div
                class="drop-slot"
                style={{ left: `${PAD + hover.x * cw}px`, top: `${HANDLE + hover.y * rh}px`, width: `${hover.n * cw - 4}px` }}
              />
            )}
          </div>
        </div>
        {table.length === 0 && (
          <p class="board-empty">
            {myTurn
              ? 'Przeciągnij tu płytki albo zaznacz kilka i dotknij stołu.'
              : 'Stół jest jeszcze pusty.'}
          </p>
        )}
      </section>

      <section class="tray" aria-label="Twoje płytki">
        <div class="turn-line">
          {playing ? (
            myTurn ? (
              <span class={`turn-badge mine ${urgent ? 'urgent' : ''}`}>
                Twoja tura{secs !== null && <b class="secs">{secs}s</b>}
              </span>
            ) : (
              <span class="turn-badge">
                Tura: <b>{current?.name}</b>
                {secs !== null && <span class="secs">{secs}s</span>}
              </span>
            )
          ) : (
            <span class="turn-badge">Koniec rundy</span>
          )}
          {myTurn && !melded && view.settings.minMeld > 0 && (
            <span class={`meld-meter ${meldPoints >= view.settings.minMeld ? 'ok' : ''}`}>
              Pierwsze wyłożenie: <b>{meldPoints}</b> / {view.settings.minMeld} pkt
            </span>
          )}
          {myTurn && changed && check && !check.ok && <span class="hint warn">{check.reason}</span>}
          {myTurn && !changed && <span class="hint">Ułóż płytki na stole albo dobierz jedną z puli.</span>}
          {!myTurn && playing && <span class="hint">Możesz w tym czasie układać płytki na swoim stojaku.</span>}
          <span class="sorters">
            <button class="btn small ghost" onClick={() => setOrder(sortByColor(order))}>
              wg kolorów
            </button>
            <button class="btn small ghost" onClick={() => setOrder(sortByValue(order))}>
              wg liczb
            </button>
          </span>
        </div>

        <div class="tray-body">
          <div class={`rack ${hover?.kind === 'hand' ? 'hot' : ''}`} data-hand>
            {hand.length === 0 && <span class="rack-empty">Pusty stojak</span>}
            {hand.map((id, i) => (
              <>
                {hover?.kind === 'hand' && hover.index === i && <span class="rack-insert" />}
                <Tile
                  id={id}
                  flags={tileFlags(id, 'hand')}
                  onPointerDown={(e) => startPress(e as any, { id, from: 'hand' }, e.currentTarget as HTMLElement)}
                />
              </>
            ))}
            {hover?.kind === 'hand' && hover.index >= hand.length && <span class="rack-insert" />}
          </div>

          <div class="actions">
            {myTurn ? (
              <>
                <button class="btn primary big" disabled={!changed || !check?.ok} onClick={endTurn}>
                  Zakończ turę
                </button>
                <button class="btn" onClick={draw}>
                  {round.poolCount === 0 ? 'Pasuję' : changed ? 'Cofnij i dobierz' : 'Dobierz płytkę'}
                </button>
                <div class="undo-row">
                  <button class="btn small ghost" disabled={!history.current.length} onClick={stepBack} title="Ctrl+Z">
                    ↶ krok
                  </button>
                  <button class="btn small ghost" disabled={!changed} onClick={resetAll}>
                    cofnij wszystko
                  </button>
                </div>
              </>
            ) : (
              <p class="waiting">
                {playing ? (
                  <>
                    Czekasz na ruch: <b>{current?.name}</b>
                  </>
                ) : (
                  'Runda zakończona'
                )}
              </p>
            )}
          </div>
        </div>
      </section>

      {drag && (
        <div class="drag-ghost" style={{ left: `${drag.x - drag.ox}px`, top: `${drag.y - drag.oy}px` }} aria-hidden="true">
          {drag.ids.map((id, i) => (
            <Tile id={id} style={{ left: `${i * cw}px` }} />
          ))}
        </div>
      )}

      {view.phase === 'roundOver' && round.result && <RoundOver view={view} send={send} />}
      {helpOpen && <Help onClose={() => setHelpOpen(false)} />}
    </div>
  );
}
