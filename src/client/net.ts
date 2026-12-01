import type { ClientMsg, ServerMsg } from '../shared/protocol';

export type ConnStatus = 'connecting' | 'open' | 'closed';

/** Połączenie WebSocket z automatycznym wznawianiem. */
export class Net {
  private ws: WebSocket | null = null;
  private retry = 0;
  private retryTimer: number | undefined;

  constructor(
    private onMsg: (m: ServerMsg) => void,
    private onStatus: (s: ConnStatus) => void,
    private onOpen: () => void,
  ) {
    this.open();
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && (!this.ws || this.ws.readyState > 1)) this.reconnectNow();
    });
    window.addEventListener('online', () => this.reconnectNow());
  }

  private open() {
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const ws = new WebSocket(`${proto}://${location.host}/ws`);
    this.ws = ws;
    this.onStatus('connecting');
    ws.onopen = () => {
      this.retry = 0;
      this.onStatus('open');
      this.onOpen();
    };
    ws.onmessage = (e) => {
      try {
        this.onMsg(JSON.parse(String(e.data)));
      } catch {
        /* ignoruj uszkodzone wiadomości */
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.onStatus('closed');
      const delay = Math.min(8000, 400 * 2 ** this.retry++);
      this.retryTimer = window.setTimeout(() => this.open(), delay);
    };
  }

  private reconnectNow() {
    window.clearTimeout(this.retryTimer);
    const old = this.ws;
    this.ws = null;
    old?.close();
    this.open();
  }

  send(m: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }
}
