# Kostki

Gra w płytki dla 2–4 osób w przeglądarce — grupy, serie, jokery, pierwsze wyłożenie za 30 pkt.
Bez kont i reklam: zakładasz stół, wysyłasz link, gracie.

## Uruchomienie lokalne

```bash
npm install
npm run build      # buduje klienta do dist/client
npm start          # serwer + gra na http://localhost:8787
```

Tryb deweloperski (klient z automatycznym przeładowaniem na http://localhost:5173):

```bash
npm run dev
```

Testy: `npm test`, sprawdzenie typów: `npm run typecheck`.

## Struktura

- `src/shared/` — zasady gry (wspólne dla serwera i przeglądarki): płytki, walidacja układów, przebieg rundy, operacje na stole
- `src/server/` — serwer HTTP + WebSocket, stoły w pamięci
- `src/client/` — interfejs (Preact)
- `tests/` — testy zasad, rundy i serwera

## Wdrożenie (Render, darmowy plan)

1. Załóż konto na render.com i połącz je z GitHubem.
2. **New → Blueprint** → wybierz to repozytorium. Render odczyta `render.yaml`.
3. Po kilku minutach gra będzie pod adresem `https://kostki-xxxx.onrender.com`.

Darmowy serwer usypia po ~15 min bez ruchu — pierwsze wejście trwa wtedy ok. 30–60 s.
Stoły są trzymane w pamięci, więc restart serwera kończy trwające gry.
