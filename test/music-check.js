/* Đô Thị Ảo — test/music-check.js (BGM chill loop 2026-11-28, audio-gen)
   Verifies src/music.js WITHOUT a browser: a stub AudioContext + stub
   fetch record every call, so the harness can check lazy start (only
   after a user gesture), loop=true, gain 0.35, toggle persistence,
   failure-safety (missing file never crashes) and music/SFX independence
   by numbers. Also source-presence checks for the audio popup in
   index.html + src/main.js (Nhạc nền + Âm thanh checkboxes, opened by
   #sfxBtn, no extra button in the stack).
   Run: node test/music-check.js   (exit 0 = all PASS)
   No network, no audio output; the real listening test is the user's phone. */
'use strict';

var fs = require('fs');
var path = require('path');
var ROOT = path.join(__dirname, '..');

var passed = 0, failed = 0;
function check(name, ok, detail) {
  if (ok) { passed++; console.log('PASS - ' + name + (detail ? ' (' + detail + ')' : '')); }
  else { failed++; console.log('FAIL - ' + name + (detail ? ' (' + detail + ')' : '')); }
}
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
function tick(ms) { return new Promise(function (res) { setTimeout(res, ms || 10); }); }

// ---- stub AudioContext: records everything, plays nothing ----------------
function FakeGain() {
  this.gain = { value: 0 };
  this.connect = function () {};
}
function FakeSource() {
  this.buffer = null; this.loop = false;
  this.started = false; this.stopped = false;
  this.connect = function () {};
  this.start = function () { this.started = true; };
  this.stop = function () { this.stopped = true; };
}
function FakeAC(calls) {
  this.calls = calls;
  this.state = 'running';
  this.sampleRate = 44100;
  this.destination = {};
  this.resumed = 0;
}
FakeAC.prototype.createGain = function () {
  var g = new FakeGain();
  this.calls.gains.push(g);
  return g;
};
FakeAC.prototype.createBufferSource = function () {
  var s = new FakeSource();
  this.calls.sources.push(s);
  return s;
};
FakeAC.prototype.decodeAudioData = function () {
  this.calls.decoded++;
  return Promise.resolve({ duration: 60 });
};
FakeAC.prototype.resume = function () { this.resumed++; this.state = 'running'; return Promise.resolve(); };
FakeAC.prototype.suspend = function () { this.state = 'suspended'; return Promise.resolve(); };

var store = {};
function freshEnv(calls, fetchFn, acCtor) {
  var listeners = {};
  global.window = {
    AudioContext: acCtor || function () { return new FakeAC(calls); },
    addEventListener: function () {}
  };
  global.document = {
    addEventListener: function (type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    }
  };
  global.localStorage = {
    getItem: function (k) { return (k in store) ? store[k] : null; },
    setItem: function (k, v) { store[k] = String(v); }
  };
  global.fetch = fetchFn;
  delete require.cache[require.resolve('../src/music.js')];
  var mod = require('../src/music.js');
  return { mod: mod, listeners: listeners };
}
function okFetch(calls) {
  return function (url) {
    calls.fetched.push(url);
    return Promise.resolve({ ok: true, status: 200, arrayBuffer: function () { return Promise.resolve(new ArrayBuffer(8)); } });
  };
}
function fireGesture(env) {
  var fns = env.listeners.pointerdown || [];
  fns.forEach(function (fn) { fn(); });
}

async function run() {
  // ---- 1. load + defaults ------------------------------------------------
  var calls = { gains: [], sources: [], decoded: 0, fetched: [] };
  store = {};
  var env = freshEnv(calls, okFetch(calls));
  var m = env.mod;
  check('module loads, api object', m && typeof m.setEnabled === 'function' && typeof m.toggle === 'function');
  check('enabled by default (no stored key)', m.enabled === true);
  check('volume 0.35 (low by design, 0.3-0.4)', m.VOLUME === 0.35, String(m.VOLUME));
  check('track URL is assets/audio/bgm-chill-loop.wav', m.URL === 'assets/audio/bgm-chill-loop.wav', m.URL);
  check('state idle before any gesture', m.state === 'idle', m.state);

  // ---- 2. lazy start: nothing before a gesture, loop after ---------------
  check('no fetch before any user gesture', calls.fetched.length === 0, String(calls.fetched.length));
  check('pointerdown gesture listener registered once', (env.listeners.pointerdown || []).length === 1);
  check('keydown gesture listener registered once', (env.listeners.keydown || []).length === 1);
  fireGesture(env);
  await tick();
  check('first gesture fetches the track once', calls.fetched.length === 1 && calls.fetched[0] === m.URL, calls.fetched.join(','));
  await tick();
  check('decoded once, one source created', calls.decoded === 1 && calls.sources.length === 1,
    'decoded=' + calls.decoded + ' sources=' + calls.sources.length);
  var src = calls.sources[0];
  check('source loops forever (loop=true)', src.loop === true);
  check('source started', src.started === true);
  check('gain is 0.35', calls.gains.length === 1 && calls.gains[0].gain.value === 0.35,
    'gains=' + calls.gains.length + ' value=' + (calls.gains[0] && calls.gains[0].gain.value));
  check('state playing after start', m.state === 'playing', m.state);

  // ---- 3. toggle persists + stops/starts ---------------------------------
  check('toggle off returns false + stores 0', m.toggle() === false && store.dta_music === '0');
  check('toggle off stops the source', src.stopped === true);
  check('state off after toggle off', m.state === 'off', m.state);
  check('toggle on returns true + stores 1', m.toggle() === true && store.dta_music === '1');
  await tick();
  check('toggle on restarts a NEW looping source', calls.sources.length === 2 && calls.sources[1].loop === true && calls.sources[1].started === true,
    'sources=' + calls.sources.length);
  check('state playing again', m.state === 'playing', m.state);

  // ---- 4. setEnabled is explicit + idempotent -----------------------------
  m.setEnabled(false);
  check('setEnabled(false) persists 0 + stops', store.dta_music === '0' && m.state === 'off');
  m.setEnabled(false);
  check('setEnabled(false) twice: no extra source', calls.sources.length === 2, 'sources=' + calls.sources.length);
  m.setEnabled(true);
  await tick();
  check('setEnabled(true) restarts playback', calls.sources.length === 3 && calls.sources[2].started === true, 'sources=' + calls.sources.length);

  // ---- 5. music toggle never touches the SFX key --------------------------
  store = {};
  calls = { gains: [], sources: [], decoded: 0, fetched: [] };
  env = freshEnv(calls, okFetch(calls));
  m = env.mod;
  m.toggle();
  check('music toggle writes only dta_music, never dta_sfx',
    store.dta_music === '0' && !('dta_sfx' in store), JSON.stringify(store));
  m.toggle();
  check('music toggle back writes 1, still no dta_sfx',
    store.dta_music === '1' && !('dta_sfx' in store), JSON.stringify(store));

  // ---- 6. stored '0' starts disabled --------------------------------------
  store = { dta_music: '0' };
  calls = { gains: [], sources: [], decoded: 0, fetched: [] };
  env = freshEnv(calls, okFetch(calls));
  m = env.mod;
  check('stored 0: starts disabled', m.enabled === false && m.state === 'off');
  fireGesture(env);
  await tick();
  check('disabled: gesture fetches nothing', calls.fetched.length === 0, String(calls.fetched.length));

  // ---- 7. missing file (404) never crashes; retry on re-enable ------------
  store = {};
  calls = { gains: [], sources: [], decoded: 0, fetched: [] };
  var fetch404 = function (url) {
    calls.fetched.push(url);
    return Promise.resolve({ ok: false, status: 404, arrayBuffer: function () { return Promise.resolve(new ArrayBuffer(0)); } });
  };
  env = freshEnv(calls, fetch404);
  m = env.mod;
  var threw = false;
  try { fireGesture(env); await tick(); await tick(); } catch (e) { threw = true; }
  check('404: no throw, state failed, no source, stays enabled',
    !threw && m.state === 'failed' && calls.sources.length === 0 && m.enabled === true,
    'threw=' + threw + ' state=' + m.state);
  // File appears later (parent uploads it): re-enabling retries the load.
  global.fetch = okFetch(calls);
  m.setEnabled(true);
  await tick(); await tick();
  check('retry after 404: fetch again + plays once file exists',
    calls.fetched.length === 2 && calls.sources.length === 1 && calls.sources[0].started === true,
    'fetched=' + calls.fetched.length + ' sources=' + calls.sources.length);

  // ---- 8. fetch rejects + no AudioContext + localStorage denied -----------
  store = {};
  calls = { gains: [], sources: [], decoded: 0, fetched: [] };
  env = freshEnv(calls, function () { calls.fetched.push('x'); return Promise.reject(new Error('net down')); });
  m = env.mod;
  threw = false;
  try { fireGesture(env); await tick(); await tick(); } catch (e) { threw = true; }
  check('fetch rejects: no throw, state failed', !threw && m.state === 'failed', 'state=' + m.state);

  store = {};
  calls = { gains: [], sources: [], decoded: 0, fetched: [] };
  env = freshEnv(calls, okFetch(calls), undefined);
  global.window.AudioContext = undefined;
  global.window.webkitAudioContext = undefined;
  m = env.mod;
  threw = false;
  try { fireGesture(env); m.toggle(); m.toggle(); await tick(); } catch (e) { threw = true; }
  check('no AudioContext: no throw, nothing fetched', !threw && calls.fetched.length === 0, 'threw=' + threw);

  global.window = { AudioContext: function () { return new FakeAC(calls); } };
  global.localStorage = { getItem: function () { throw new Error('denied'); }, setItem: function () { throw new Error('denied'); } };
  delete require.cache[require.resolve('../src/music.js')];
  threw = false;
  try { var mLS = require('../src/music.js'); mLS.toggle(); mLS.ensureStarted(); } catch (e) { threw = true; }
  check('localStorage denied: load + toggle + start no throw', !threw);

  // ---- 9. off during load: in-flight decode must NOT start playback -------
  store = {};
  calls = { gains: [], sources: [], decoded: 0, fetched: [] };
  var resolveFetch;
  var slowFetch = function (url) {
    calls.fetched.push(url);
    return new Promise(function (res) { resolveFetch = res; });
  };
  env = freshEnv(calls, slowFetch);
  m = env.mod;
  fireGesture(env);
  await tick();
  m.setEnabled(false); // user turns music off while the file is still loading
  resolveFetch({ ok: true, status: 200, arrayBuffer: function () { return Promise.resolve(new ArrayBuffer(8)); } });
  await tick(); await tick();
  check('turned off mid-load: decode finishes but nothing plays',
    calls.sources.length === 0 && m.state === 'off', 'sources=' + calls.sources.length + ' state=' + m.state);
  m.setEnabled(true);
  await tick();
  check('re-enable after mid-load off: plays from cached buffer, no refetch',
    calls.sources.length === 1 && calls.fetched.length === 1, 'sources=' + calls.sources.length + ' fetched=' + calls.fetched.length);

  // ---- 10. source-presence: settings gear + popup in index.html + main.js
  // (HUD rework 2026-11-28: the speaker popup is GONE — the gear opens a
  // 3-tick window: Hiệu ứng / Nhạc nền / Âm thanh.)
  var htmlSrc = read('index.html');
  var mainSrc = read('src/main.js');
  check('index.html loads src/music.js after src/sfx.js',
    /<script src="src\/sfx\.js"><\/script>\s*<script src="src\/music\.js"><\/script>/.test(htmlSrc));
  check('settings markup: #settingsPopup with close button',
    /id="settingsPopup"/.test(htmlSrc) && /id="settingsClose"/.test(htmlSrc));
  check('settings markup: #gearBtn ⚙️ exists',
    /id="gearBtn"[^>]*>⚙️</.test(htmlSrc));
  check('settings markup: #vfxChk labelled "Hiệu ứng"',
    /id="vfxChk"[^>]*>\s*Hiệu ứng/.test(htmlSrc));
  check('settings markup: #musicChk labelled "Nhạc nền"',
    /id="musicChk"[^>]*>\s*Nhạc nền/.test(htmlSrc));
  check('settings markup: #sfxChk labelled "Âm thanh"',
    /id="sfxChk"[^>]*>\s*Âm thanh/.test(htmlSrc));
  check('no speaker popup or VFX/SFX buttons left',
    htmlSrc.indexOf('id="audioPopup"') === -1 &&
    htmlSrc.indexOf('id="sfxBtn"') === -1 &&
    htmlSrc.indexOf('id="vfxBtn"') === -1 &&
    mainSrc.indexOf('sfxBtn') === -1 && mainSrc.indexOf('vfxBtn') === -1 &&
    mainSrc.indexOf('audioPopup') === -1);
  check('main.js: gear click toggles the settings popup',
    /b\.addEventListener\('click', function \(\) \{\s*if \(isOpen\(\)\) closePopup\(\);\s*else \{ openPopup\(\);/.test(mainSrc));
  check('main.js: popup checkboxes sync from saved settings on open',
    /vfxChk\.checked = \(typeof DTA_VFX !== 'undefined'\) && DTA_VFX\.enabled/.test(mainSrc) &&
    /musicChk\.checked = \(typeof DTA_MUSIC !== 'undefined'\) && DTA_MUSIC\.enabled/.test(mainSrc) &&
    /sfxChk\.checked = \(typeof DTA_SFX !== 'undefined'\) && DTA_SFX\.enabled/.test(mainSrc));
  check('main.js: VFX checkbox drives DTA_VFX.toggle (keeps clearAll/restoreDim)',
    /vfxChk.*addEventListener\('change'[\s\S]{0,200}?DTA_VFX\.toggle\(\)/.test(mainSrc));
  check('main.js: music checkbox drives DTA_MUSIC.setEnabled',
    /musicChk.*addEventListener\('change'[\s\S]{0,200}?DTA_MUSIC\.setEnabled\(musicChk\.checked\)/.test(mainSrc));
  check('main.js: SFX checkbox drives DTA_SFX.toggle',
    /sfxChk.*addEventListener\('change'[\s\S]{0,200}?DTA_SFX\.toggle\(\)/.test(mainSrc));
  check('main.js: tap outside popup closes it (no preventDefault)',
    /document\.addEventListener\('pointerdown'[\s\S]{0,400}?popup\.contains\(t\)/.test(mainSrc));
  check('main.js: Esc closes the popup',
    /e\.code === 'Escape' && isOpen\(\)/.test(mainSrc));
  check('main.js: missing module disables its checkbox instead of crashing',
    /vfxChk\.disabled = \(typeof DTA_VFX === 'undefined'\)/.test(mainSrc) &&
    /musicChk\.disabled = \(typeof DTA_MUSIC === 'undefined'\)/.test(mainSrc));
  check('assets/audio/.gitkeep exists (folder for the binary upload)',
    fs.existsSync(path.join(ROOT, 'assets/audio/.gitkeep')) &&
    /bgm-chill-loop\.wav/.test(read('assets/audio/.gitkeep')));

  // ---- 11. settings popup placement: clear of the gear column + minimap @390x844
  (function () {
    var mTop = htmlSrc.match(/#settingsPopup \{[^}]*?top: (\d+)px;[^}]*?width: (\d+)px;/);
    var mRight = htmlSrc.match(/#settingsPopup \{[^}]*?right: (\d+)px;/);
    check('settings popup CSS has top/right/width', !!(mTop && mRight), JSON.stringify(mTop) + ' ' + JSON.stringify(mRight));
    if (!mTop || !mRight) return;
    var W = 390, H = 844;
    var w = +mTop[2], top = +mTop[1], right = +mRight[1];
    var h = 170; // title + 3 rows (generous upper bound)
    var rect = { x: W - right - w, y: top, w: w, h: h };
    var col = { x: W - 14 - 36, y: 252, w: 36, h: 492 - 252 + 36 }; // button column (HUD COMPACTION: 36px buttons, gear 252 .. shop 456)
    var minimap = { x: W - 56 - 48, y: 56 - 48, w: 96, h: 96 };
    var overlap = function (a, b) {
      return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
    };
    check('settings popup clear of the button column @390x844', !overlap(rect, col),
      'popup x' + rect.x + '-' + (rect.x + rect.w) + ' vs column x' + col.x);
    check('settings popup clear of the minimap @390x844', !overlap(rect, minimap), 'popup y' + rect.y + '-' + (rect.y + rect.h));
    check('settings popup clear of the joystick @390x844', !overlap(rect, { x: 78 - 50, y: H - 84 - 50, w: 100, h: 100 }));
  })();

  console.log('\nmusic-check: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
}

run().catch(function (e) {
  console.error('music-check crashed:', e && e.stack || e);
  process.exit(1);
});
