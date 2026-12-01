const TOKEN_KEY = 'kostki.token';
const NAME_KEY = 'kostki.name';
const ZOOM_KEY = 'kostki.zoom';

function get(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function set(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* tryb prywatny — trudno */
  }
}

let memoryToken: string | null = null;

/** Losowy identyfikator przeglądarki — pozwala wrócić do gry po odświeżeniu. */
export function token(): string {
  let t = get(TOKEN_KEY) ?? memoryToken;
  if (!t) {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    t = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
    set(TOKEN_KEY, t);
    memoryToken = t;
  }
  return t;
}

export const savedName = () => get(NAME_KEY) ?? '';
export const saveName = (n: string) => set(NAME_KEY, n);

export function savedZoom(): number | null {
  const z = Number(get(ZOOM_KEY));
  return Number.isFinite(z) && z > 0 ? z : null;
}
export const saveZoom = (z: number) => set(ZOOM_KEY, String(z));

export function urlCode(): string | null {
  const c = new URLSearchParams(location.search).get('stol');
  return c && /^[A-Za-z]{4}$/.test(c) ? c.toUpperCase() : null;
}

export function setUrlCode(code: string | null) {
  const url = new URL(location.href);
  if (code) url.searchParams.set('stol', code);
  else url.searchParams.delete('stol');
  if (url.href !== location.href) history.replaceState(null, '', url);
}

export function roomLink(code: string) {
  return `${location.origin}/?stol=${code}`;
}
