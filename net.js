// Online rooms for two browsers, peer to peer with PeerJS. The library is only downloaded when a room is opened.
const PREFIX = 'giantlob-v1-';
const JOIN_TIMEOUT_MS = 20000;

let loading = null;
const library = () => (window.Peer ? Promise.resolve() : (loading ??= new Promise((ok, fail) => {
  const s = document.createElement('script'); s.src = 'vendor/peerjs.min.js'; s.onload = ok;
  s.onerror = () => { loading = null; fail({ type: 'network' }); }; document.head.append(s);
})));

const TEXT = {
  'peer-unavailable': 'No room with that code. Check it, or ask for a new one.',
  'unavailable-id': 'That code is already taken. Try again.',
  full: 'That room already has two giants in it.',
  timeout: "Couldn't connect. Some networks block direct connections: try another one.",
  'browser-incompatible': "This browser can't do online rooms.",
};
const errorText = e => TEXT[e?.type] || "Can't reach the matchmaking server. Check your connection.";

// host: true makes the room, false joins it. Handlers: onReady (host's room is up), onJoin (both connected),
// onMessage(msg), onClose (the other giant left), onError(text). Returns { send, close }.
export function openRoom(code, host, h) {
  let peer = null, conn = null, closed = false, joined = false, timer = null;
  const fail = e => { if (closed) return; close(); h.onError(errorText(e)); };
  function close() { closed = true; clearTimeout(timer); try { peer?.destroy(); } catch { /* already gone */ } }
  function use(c) {
    conn = c;
    const ready = () => { joined = true; clearTimeout(timer); if (!closed) h.onJoin(); };
    if (c.open) ready(); else c.on('open', ready);
    c.on('data', m => { if (closed || !m || typeof m !== 'object') return; if (m.t === 'full') fail({ type: 'full' }); else h.onMessage(m); });
    c.on('close', () => { if (closed || conn !== c) return; conn = null; if (joined) { joined = false; h.onClose(); } });
    c.on('error', () => { /* a close event follows */ });
  }
  library().then(() => {
    if (closed) return;
    peer = host ? new window.Peer(PREFIX + code) : new window.Peer();
    // Losing the matchmaking server does not matter once the two browsers are connected.
    peer.on('error', e => { if (!joined) fail(e); });
    peer.on('disconnected', () => { if (!closed) try { peer.reconnect(); } catch { /* the direct link still works */ } });
    peer.on('open', () => { if (host) { h.onReady?.(); return; } if (!conn) use(peer.connect(PREFIX + code, { reliable: true })); });
    if (host) peer.on('connection', c => {
      if (conn) { c.on('open', () => { c.send({ t: 'full' }); setTimeout(() => c.close(), 1000); }); return; }
      use(c);
    });
  }).catch(fail);
  if (!host) timer = setTimeout(() => fail({ type: 'timeout' }), JOIN_TIMEOUT_MS);
  return { send(m) { if (conn?.open) conn.send(m); }, close };
}
