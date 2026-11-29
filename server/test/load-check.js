/* Đô Thị Ảo — server/test/load-check.js (Wave 1 item 8, SRS §14.1)
   Load SMOKE test only — not a benchmark, no latency percentiles.
   Starts the real server in-process (same as server/test/test.js:
   colyseus.js Client + start() from ../index), connects N simulated
   clients (LOAD_CLIENTS env, default 50 — the live maxClients cap set
   by the user's 2026-11-28 decision; 16 is the SRS §14.1 level and the
   minimum this script accepts), each moving at 20 Hz for LOAD_SECONDS
   (default 10 s), then reports plainly: how many connected, how many
   moves were sent, whether the server stayed up (GET /health + rooms
   still open), and any errors. Exit 0 only if every target client
   connected and the server stayed up; exit 1 otherwise.
   Run: node server/test/load-check.js   (from the repo/scratch root)
   Env: LOAD_CLIENTS (default 50), LOAD_SECONDS (default 10),
        TEST_PORT (default 2569). */
process.env.DTA_ALLOW_TEST = '1';
const http = require('http');
const { Client } = require('colyseus.js');
const { start } = require('../index');

const PORT = parseInt(process.env.TEST_PORT || '2569', 10);
const TARGET = Math.max(16, parseInt(process.env.LOAD_CLIENTS || '50', 10));
const SECONDS = Math.max(1, parseInt(process.env.LOAD_SECONDS || '10', 10));

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
function getHealth(port) {
  return new Promise((resolve) => {
    http.get({ host: '127.0.0.1', port, path: '/health', timeout: 5000 }, (res) => {
      let body = '';
      res.on('data', (c) => { body += c; });
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(body) }); }
        catch (e) { resolve({ status: res.statusCode, body: null }); }
      });
    }).on('error', (e) => resolve({ error: e.message }));
  });
}

async function main() {
  console.log(`[load] target=${TARGET} clients, ${SECONDS}s at 20 Hz, port=${PORT}`);
  const { httpServer } = start(PORT);
  await sleep(500);
  const client = new Client(`ws://127.0.0.1:${PORT}`);
  const rooms = [];
  const errors = [];
  let movesSent = 0;
  let seq = 0;

  // Connect clients sequentially (a burst join of 50 at once is a
  // harsher test than the game ever sees; sequential joins isolate
  // "can N clients be in the room at once" from join-burst effects).
  for (let i = 0; i < TARGET; i++) {
    try {
      const room = await client.joinOrCreate('city', { name: 'Load' + i, avatar: 'hero' });
      room.onMessage('chat', () => {});
      rooms.push(room);
      if ((i + 1) % 10 === 0) console.log(`[load] connected ${i + 1}/${TARGET}`);
    } catch (e) {
      errors.push(`join #${i}: ${e && e.message ? e.message : e}`);
      console.log(`[load] join #${i} FAILED: ${e && e.message ? e.message : e}`);
      break;
    }
  }
  console.log(`[load] connected ${rooms.length}/${TARGET}`);

  // 20 Hz movement for the window (each client walks in a small circle
  // so it keeps moving instead of piling into one wall).
  const t0 = Date.now();
  const timer = setInterval(() => {
    const t = (Date.now() - t0) / 1000;
    for (let i = 0; i < rooms.length; i++) {
      const a = t * 0.9 + (i * Math.PI * 2) / Math.max(1, rooms.length);
      try {
        rooms[i].send('move', { seq: ++seq, dx: Math.cos(a), dy: Math.sin(a), sprint: false });
        movesSent += 1;
      } catch (e) {
        errors.push(`move #${i}: ${e && e.message ? e.message : e}`);
      }
    }
  }, 50);
  await sleep(SECONDS * 1000);
  clearInterval(timer);

  // Server still up? Health endpoint + rooms still open + state visible.
  const health = await getHealth(PORT);
  let statesVisible = 0;
  for (const r of rooms) {
    try { if (r.state && r.state.players && r.state.players.size > 0) statesVisible += 1; } catch (e) { /* ignore */ }
  }
  // One chat from client 0 still goes through (send path alive).
  let chatOk = false;
  if (rooms.length > 0) {
    try { rooms[0].send('chat', { channel: 'world', text: 'load-check ping' }); chatOk = true; } catch (e) {
      errors.push(`chat: ${e && e.message ? e.message : e}`);
    }
  }
  await sleep(300);

  console.log(`[load] moves sent: ${movesSent} (${(movesSent / SECONDS).toFixed(0)}/s)`);
  console.log(`[load] health: ${JSON.stringify(health)}`);
  console.log(`[load] rooms with visible state: ${statesVisible}/${rooms.length}`);
  console.log(`[load] chat send after window: ${chatOk ? 'ok' : 'FAILED'}`);
  console.log(`[load] errors: ${errors.length ? errors.slice(0, 10).join(' | ') : 'none'}`);

  const allConnected = rooms.length === TARGET;
  const serverUp = health && health.status === 200 && health.body && health.body.ok === true;
  const ok = allConnected && serverUp && statesVisible === rooms.length && rooms.length > 0;
  console.log(`[load] RESULT: ${ok ? 'PASS' : 'FAIL'} — ${rooms.length}/${TARGET} clients connected, server ${serverUp ? 'up' : 'DOWN'}, ${movesSent} moves in ${SECONDS}s`);

  for (const r of rooms) { try { await r.leave(); } catch (e) {} }
  httpServer.close(() => process.exit(ok ? 0 : 1));
  setTimeout(() => process.exit(ok ? 0 : 1), 2000);
}

main().catch((e) => {
  console.log('[load] crashed:', e && e.message ? e.message : e);
  process.exit(1);
});
