import { useState } from 'preact/hooks';
import { LetterTile, Tile } from './Tile';
import { savedName, saveName } from './identity';
import { tile, JOKER_A } from '../shared/tiles';

interface Props {
  initialCode: string | null;
  busy: boolean;
  error: string | null;
  online: boolean;
  onCreate: (name: string) => void;
  onJoin: (name: string, code: string) => void;
}

export function Home({ initialCode, busy, error, online, onCreate, onJoin }: Props) {
  const [name, setName] = useState(savedName());
  const [code, setCode] = useState(initialCode ?? '');
  const [touched, setTouched] = useState(false);
  const nameOk = name.trim().length > 0;
  const codeOk = /^[A-Za-z]{4}$/.test(code);

  const submitName = () => {
    setTouched(true);
    if (!nameOk) return false;
    saveName(name.trim());
    return true;
  };

  return (
    <div class="home felt">
      <div class="home-deco" aria-hidden="true">
        <Tile id={tile(0, 7)} class="d1" />
        <Tile id={tile(1, 8)} class="d2" />
        <Tile id={JOKER_A} class="d3" />
        <Tile id={tile(2, 3)} class="d4" />
        <Tile id={tile(3, 12)} class="d5" />
      </div>

      <main class="home-card paper">
        <h1 class="logo" aria-label="Kostki">
          {'KOSTKI'.split('').map((ch, i) => (
            <LetterTile ch={ch} tone={i % 4} />
          ))}
        </h1>
        <p class="tagline">Gra w płytki dla 2–4 osób. Bez reklam, bez zakładania konta.</p>

        <label class="field">
          <span>Twoje imię</span>
          <input
            value={name}
            maxLength={16}
            autoComplete="nickname"
            placeholder="np. Ola"
            onInput={(e) => setName(e.currentTarget.value)}
            aria-invalid={touched && !nameOk}
          />
          {touched && !nameOk && <small class="field-err">Wpisz imię — zobaczą je inni gracze.</small>}
        </label>

        {initialCode ? (
          <div class="home-actions">
            <button
              class="btn primary big"
              disabled={busy || !online}
              onClick={() => submitName() && onJoin(name.trim(), initialCode)}
            >
              Siadam do stołu {initialCode}
            </button>
            <button class="btn ghost" disabled={busy || !online} onClick={() => submitName() && onCreate(name.trim())}>
              …albo załóż nowy stół
            </button>
          </div>
        ) : (
          <div class="home-actions">
            <button class="btn primary big" disabled={busy || !online} onClick={() => submitName() && onCreate(name.trim())}>
              Załóż nowy stół
            </button>
            <div class="or"><span>albo dołącz kodem</span></div>
            <form
              class="join-row"
              onSubmit={(e) => {
                e.preventDefault();
                if (codeOk && submitName()) onJoin(name.trim(), code.toUpperCase());
              }}
            >
              <input
                class="code-input"
                value={code}
                maxLength={4}
                placeholder="ABCD"
                aria-label="Kod stołu"
                autoCapitalize="characters"
                onInput={(e) => setCode(e.currentTarget.value.replace(/[^a-zA-Z]/g, '').toUpperCase())}
              />
              <button class="btn" type="submit" disabled={!codeOk || busy || !online}>
                Dołącz
              </button>
            </form>
          </div>
        )}

        {error && <p class="form-error" role="alert">{error}</p>}
        {!online && <p class="muted">Łączenie z serwerem…</p>}
      </main>
    </div>
  );
}
