import { useState } from 'preact/hooks';
import type { ClientMsg, RoomView } from '../shared/protocol';
import { MAX_PLAYERS, TURN_OPTIONS } from '../shared/protocol';
import { LetterTile } from './Tile';
import { roomLink } from './identity';

export function Lobby({ view, send }: { view: RoomView; send: (m: ClientMsg) => void }) {
  const isHost = view.me === view.host;
  const [copied, setCopied] = useState(false);
  const link = roomLink(view.code);

  const copy = async () => {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) {
        await navigator.share({ title: 'Kostki', text: `Siadaj do stołu ${view.code}`, url: link });
        return;
      }
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* anulowane */
    }
  };

  return (
    <div class="lobby felt">
      <main class="lobby-card paper">
        <p class="eyebrow">Kod stołu</p>
        <div class="room-code" aria-label={`Kod stołu ${view.code.split('').join(' ')}`}>
          {view.code.split('').map((ch, i) => (
            <LetterTile ch={ch} tone={i} />
          ))}
        </div>
        <div class="share-row">
          <code class="link">{link.replace(/^https?:\/\//, '')}</code>
          <button class="btn" onClick={copy}>
            {copied ? 'Skopiowano ✓' : 'Wyślij link'}
          </button>
        </div>

        <h2>
          Przy stole <span class="muted">({view.players.length}/{MAX_PLAYERS})</span>
        </h2>
        <ul class="seat-list">
          {view.players.map((p) => (
            <li class={p.connected ? '' : 'away'}>
              <span class="seat-name">
                {p.name}
                {p.id === view.me && <span class="tag">ty</span>}
                {p.id === view.host && <span class="tag brass">gospodarz</span>}
              </span>
              {p.score !== 0 && <span class="muted">{p.score} pkt</span>}
              {!p.connected && <span class="muted">rozłączony</span>}
            </li>
          ))}
          {Array.from({ length: MAX_PLAYERS - view.players.length }, () => (
            <li class="empty-seat">wolne miejsce</li>
          ))}
        </ul>

        <h2>Zasady stołu</h2>
        <div class="setting">
          <span>Czas na turę</span>
          <div class="segmented" role="radiogroup" aria-label="Czas na turę">
            {TURN_OPTIONS.map((s) => (
              <button
                role="radio"
                aria-checked={view.settings.turnSeconds === s}
                class={view.settings.turnSeconds === s ? 'on' : ''}
                disabled={!isHost}
                onClick={() => send({ t: 'settings', settings: { turnSeconds: s } })}
              >
                {s === 0 ? 'brak' : s < 120 ? `${s} s` : `${s / 60} min`}
              </button>
            ))}
          </div>
        </div>
        <div class="setting">
          <span>Pierwsze wyłożenie</span>
          <div class="segmented" role="radiogroup" aria-label="Pierwsze wyłożenie">
            {[30, 0].map((m) => (
              <button
                role="radio"
                aria-checked={view.settings.minMeld === m}
                class={view.settings.minMeld === m ? 'on' : ''}
                disabled={!isHost}
                onClick={() => send({ t: 'settings', settings: { minMeld: m } })}
              >
                {m ? `min. ${m} pkt` : 'bez progu'}
              </button>
            ))}
          </div>
        </div>

        <div class="lobby-actions">
          {isHost ? (
            <button class="btn primary big" disabled={view.players.length < 2} onClick={() => send({ t: 'start' })}>
              {view.players.length < 2 ? 'Czekamy na drugiego gracza…' : 'Rozdaj płytki'}
            </button>
          ) : (
            <p class="muted center">Gospodarz rozpocznie grę, gdy wszyscy usiądą.</p>
          )}
          <button class="btn ghost" onClick={() => send({ t: 'leave' })}>
            Wstań od stołu
          </button>
        </div>
      </main>
    </div>
  );
}
