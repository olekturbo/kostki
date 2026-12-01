import type { ClientMsg, RoomView } from '../shared/protocol';

export function RoundOver({ view, send }: { view: RoomView; send: (m: ClientMsg) => void }) {
  const res = view.round!.result!;
  const winner = view.players.find((p) => p.id === res.winner);
  const isHost = view.me === view.host;
  const iWon = res.winner === view.me;
  const rows = [...view.players].sort((a, b) => b.score - a.score);

  return (
    <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="ro-title">
      <div class="modal paper">
        <p class="eyebrow">Runda {view.round!.number} zakończona</p>
        <h2 id="ro-title" class="ro-title">{iWon ? 'Wygrywasz rundę!' : `Wygrywa ${winner?.name ?? '—'}`}</h2>
        <p class="muted">
          {res.reason === 'out'
            ? 'Wyłożył(a) ostatnią płytkę ze stojaka.'
            : 'Pula się skończyła — wygrywa najmniej punktów na ręce.'}
        </p>
        <table class="scores">
          <thead>
            <tr>
              <th>Gracz</th>
              <th>Na ręce</th>
              <th>Runda</th>
              <th>Razem</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((p) => {
              const d = res.deltas[p.id] ?? 0;
              return (
                <tr class={p.id === res.winner ? 'win' : ''}>
                  <td>
                    {p.name}
                    {p.id === view.me && <span class="tag">ty</span>}
                  </td>
                  <td>{res.handValues[p.id] ?? '—'}</td>
                  <td class={d > 0 ? 'pos' : d < 0 ? 'neg' : ''}>{d > 0 ? `+${d}` : d}</td>
                  <td>
                    <b>{p.score}</b>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p class="muted small">Płytki na ręce liczą się jako minusowe punkty, joker za 30.</p>
        <div class="modal-actions">
          {isHost ? (
            view.players.length >= 2 ? (
              <button class="btn primary big" onClick={() => send({ t: 'nextRound' })}>
                Rozdaj następną rundę
              </button>
            ) : (
              <p class="muted">Do kolejnej rundy potrzeba co najmniej 2 graczy.</p>
            )
          ) : (
            <p class="muted">Gospodarz rozda kolejną rundę.</p>
          )}
          <button class="btn ghost" onClick={() => send({ t: 'leave' })}>
            Wyjdź z gry
          </button>
        </div>
      </div>
    </div>
  );
}
