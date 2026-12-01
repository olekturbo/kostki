import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { ClientMsg, RoomView, ServerMsg } from '../shared/protocol';
import { ConnStatus, Net } from './net';
import { savedName, setUrlCode, token, urlCode } from './identity';
import { Home } from './Home';
import { Lobby } from './Lobby';
import { Game } from './Game';
import './style.css';

interface Toast {
  text: string;
  at: number;
}

function App() {
  const [view, setView] = useState<RoomView | null>(null);
  const [conn, setConn] = useState<ConnStatus>('connecting');
  const [busy, setBusy] = useState(false);
  const [homeError, setHomeError] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);
  const [badSets, setBadSets] = useState<string[]>([]);
  const [code, setCode] = useState<string | null>(urlCode());
  const net = useRef<Net | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  const notify = (text: string) => setToast({ text, at: Date.now() });

  useEffect(() => {
    const onMsg = (m: ServerMsg) => {
      if (m.t === 'state') {
        setView(m.room);
        setBusy(false);
        setHomeError(null);
        setUrlCode(m.room.code);
        setCode(m.room.code);
      } else if (m.t === 'error') {
        setBusy(false);
        if (!viewRef.current) {
          setHomeError(m.reason);
          if (/Nie ma stołu/.test(m.reason)) {
            setUrlCode(null);
            setCode(null);
          }
        } else {
          notify(m.reason);
          if (m.badSets?.length) {
            setBadSets(m.badSets);
            setTimeout(() => setBadSets([]), 2500);
          }
        }
      } else if (m.t === 'left') {
        setView(null);
        setUrlCode(null);
        setCode(null);
      }
    };
    const n = new Net(onMsg, setConn, () => {
      // po (ponownym) połączeniu wróć do swojego stołu
      const c = viewRef.current?.code ?? urlCode();
      const name = savedName();
      if (c && name) {
        setBusy(!viewRef.current);
        n.send({ t: 'join', token: token(), name, code: c });
      }
    });
    net.current = n;
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3800);
    return () => clearTimeout(t);
  }, [toast]);

  const send = (m: ClientMsg) => net.current?.send(m);

  let screen;
  if (!view) {
    screen = (
      <Home
        initialCode={code}
        busy={busy}
        error={homeError}
        online={conn === 'open'}
        onCreate={(name) => {
          setBusy(true);
          setHomeError(null);
          send({ t: 'create', token: token(), name });
        }}
        onJoin={(name, c) => {
          setBusy(true);
          setHomeError(null);
          send({ t: 'join', token: token(), name, code: c });
        }}
      />
    );
  } else if (view.phase === 'lobby' || !view.round) {
    screen = <Lobby view={view} send={send} />;
  } else {
    screen = <Game view={view} send={send} notify={notify} badSets={badSets} />;
  }

  return (
    <>
      {screen}
      {view && conn !== 'open' && <div class="conn-banner">Utracono połączenie — łączę ponownie…</div>}
      {toast && (
        <div class="toast" role="status" key={toast.at}>
          {toast.text}
        </div>
      )}
    </>
  );
}

render(<App />, document.getElementById('app')!);
