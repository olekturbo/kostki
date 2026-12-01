import { useEffect } from 'preact/hooks';
import { Tile } from './Tile';
import { tile, JOKER_A } from '../shared/tiles';

export function Help({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, []);

  return (
    <div class="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="help-title" onClick={onClose}>
      <div class="modal paper help" onClick={(e) => e.stopPropagation()}>
        <button class="close" onClick={onClose} aria-label="Zamknij">
          ×
        </button>
        <h2 id="help-title">Jak grać</h2>
        <p>Wygrywa ten, kto pierwszy pozbędzie się wszystkich płytek ze stojaka.</p>

        <h3>Układy</h3>
        <div class="help-example">
          <div class="mini-set">
            <Tile id={tile(1, 4)} />
            <Tile id={tile(1, 5)} />
            <Tile id={tile(1, 6)} />
          </div>
          <p>
            <b>Seria</b> — co najmniej 3 kolejne liczby w jednym kolorze. Po 13 nie ma 1.
          </p>
        </div>
        <div class="help-example">
          <div class="mini-set">
            <Tile id={tile(0, 9)} />
            <Tile id={tile(2, 9)} />
            <Tile id={tile(3, 9)} />
          </div>
          <p>
            <b>Grupa</b> — 3 lub 4 takie same liczby, każda w innym kolorze.
          </p>
        </div>
        <div class="help-example">
          <div class="mini-set">
            <Tile id={JOKER_A} />
          </div>
          <p>
            <b>Joker</b> zastępuje dowolną płytkę. Można go zabrać ze stołu, podmieniając właściwą płytką — ale trzeba
            go wyłożyć jeszcze w tej samej turze. Na ręce na koniec rundy kosztuje 30 pkt.
          </p>
        </div>

        <h3>Tura</h3>
        <ul>
          <li>
            <b>Pierwsze wyłożenie</b>: nowe układy wyłącznie z własnych płytek, razem co najmniej 30 pkt. Do tego czasu
            nie ruszasz płytek na stole.
          </li>
          <li>Potem możesz dowolnie przebudowywać stół — dokładać, rozdzielać, przekładać płytki między układami.</li>
          <li>Na koniec tury wszystkie układy muszą być poprawne i musisz dołożyć co najmniej 1 swoją płytkę.</li>
          <li>Jeśli nie możesz lub nie chcesz — dobierasz 1 płytkę.</li>
          <li>
            Gdy minie czas: poprawny ruch zatwierdza się sam; niepoprawny zostaje cofnięty i dostajesz 3 płytki kary.
          </li>
        </ul>

        <h3>Sterowanie</h3>
        <ul>
          <li>Przeciągnij płytkę na stół, na układ (w wybrane miejsce) albo z powrotem na stojak.</li>
          <li>
            Kliknij kilka płytek, aby je zaznaczyć — potem przeciągnij je razem albo dotknij pustego miejsca na stole.
          </li>
          <li>Pasek nad układem przesuwa cały układ. Kreska między płytkami rozdziela układ.</li>
          <li>Czerwona ramka oznacza niepoprawny układ — opis błędu jest pod nim.</li>
          <li>
            <kbd>Ctrl</kbd>+<kbd>Z</kbd> cofa ostatni krok, <kbd>Esc</kbd> czyści zaznaczenie.
          </li>
        </ul>
      </div>
    </div>
  );
}
