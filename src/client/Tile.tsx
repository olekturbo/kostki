import type { HTMLAttributes } from 'preact';
import { TileId, colorOf, isJoker, valueOf } from '../shared/tiles';

export const COLOR_NAMES = ['czerwony', 'niebieski', 'bursztynowy', 'czarny'];

/** Znak koloru pod liczbą — żeby kolory dało się odróżnić także bez widzenia barw. */
export function Mark({ color }: { color: number }) {
  const shape = [
    <circle cx="6" cy="6" r="4.2" />,
    <path d="M6 1.4 10.8 10H1.2z" />,
    <rect x="2" y="2" width="8" height="8" rx="0.8" />,
    <path d="M6 .8 11.2 6 6 11.2.8 6z" />,
  ][color];
  return (
    <svg class="mark" viewBox="0 0 12 12" aria-hidden="true">
      {shape}
    </svg>
  );
}

export function JokerFace() {
  return (
    <svg class="joker-face" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="13" fill="none" stroke="currentColor" stroke-width="2.6" />
      <circle cx="11.5" cy="13.5" r="1.9" fill="currentColor" />
      <circle cx="20.5" cy="13.5" r="1.9" fill="currentColor" />
      <path d="M10 19q6 5.5 12 0" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" />
    </svg>
  );
}

export function tileLabel(id: TileId) {
  return isJoker(id) ? 'joker' : `${valueOf(id)} ${COLOR_NAMES[colorOf(id)]}`;
}

interface Props extends Omit<HTMLAttributes<HTMLDivElement>, 'id'> {
  id: TileId;
  flags?: string;
}

export function Tile({ id, flags = '', class: cls, ...rest }: Props) {
  const joker = isJoker(id);
  return (
    <div
      class={`tile ${joker ? 'joker' : `c${colorOf(id)}`} ${flags} ${cls ?? ''}`}
      data-tile={id}
      role="img"
      aria-label={tileLabel(id)}
      {...rest}
    >
      {joker ? (
        <JokerFace />
      ) : (
        <>
          <span class="num">{valueOf(id)}</span>
          <Mark color={colorOf(id)} />
        </>
      )}
    </div>
  );
}

/** Płytka z literą — do kodu stołu i logo */
export function LetterTile({ ch, tone = 0 }: { ch: string; tone?: number }) {
  return (
    <span class={`tile letter c${tone}`} aria-hidden="true">
      <span class="num">{ch}</span>
    </span>
  );
}
