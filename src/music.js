/* Đô Thị Ảo — src/music.js (BGM chill loop, 2026-11-28, audio-gen)
   Background music: one 60 s seamless WAV loop (assets/audio/bgm-chill-loop.wav),
   WebAudio fetch + decodeAudioData, loop=true for a sample-exact loop,
   gain 0.35 (low by design, ~30-40% of SFX). Lazy-load AFTER the first user
   gesture (browsers block autoplay); one global player, keeps playing across
   menu and in-game. Toggle persisted in localStorage key 'dta_music'
   ('0' = off, default on). Independent from DTA_SFX — muting SFX never
   mutes music and vice versa (separate AudioContext). A missing file
   (404 / decode error / no WebAudio) only marks the player failed and
   logs a warning — music stays off, the game NEVER crashes.

   Plain JS, UMD-ish: window.DTA_MUSIC in the browser, module.exports in
   Node (test/music-check.js loads it that way with stubs). Loaded AFTER
   src/sfx.js, BEFORE src/main.js. */
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof window !== 'undefined') window.DTA_MUSIC = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var KEY = 'dta_music';
  var URL = 'assets/audio/bgm-chill-loop.wav';
  var VOLUME = 0.35;
  var ac = null, gain = null, buffer = null, source = null;
  var loading = false, failed = false;
  var store = {
    get: function () {
      try { return (typeof localStorage !== 'undefined') ? localStorage.getItem(KEY) : null; } catch (e) { return null; }
    },
    set: function (v) {
      try { if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, v); } catch (e) { /* stay in-memory */ }
    }
  };
  var enabled = store.get() !== '0'; // default ON; '0' = off

  function unlock() {
    if (!enabled) return false;
    try {
      if (!ac) {
        var AC = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
        if (!AC) return false;
        ac = new AC();
        gain = ac.createGain();
        gain.gain.value = VOLUME;
        gain.connect(ac.destination);
      }
      if (ac.state === 'suspended') ac.resume();
      return true;
    } catch (e) { return false; }
  }

  function startSource() {
    if (!enabled || !buffer || source) return false;
    try {
      if (!unlock()) return false;
      var s = ac.createBufferSource();
      s.buffer = buffer;
      s.loop = true;
      s.connect(gain);
      s.start(0);
      source = s;
      return true;
    } catch (e) { return false; }
  }

  function stopSource() {
    if (!source) return;
    try { source.stop(); } catch (e) { /* already stopped */ }
    source = null;
  }

  function load() {
    if (buffer || loading || failed) return;
    if (typeof fetch === 'undefined') { failed = true; return; }
    loading = true;
    try {
      fetch(URL).then(function (res) {
        if (!res.ok) throw new Error('HTTP ' + res.status);
        return res.arrayBuffer();
      }).then(function (ab) {
        if (!ac) { if (!unlock()) throw new Error('no AudioContext'); }
        return ac.decodeAudioData(ab);
      }).then(function (decoded) {
        loading = false;
        buffer = decoded;
        if (enabled) startSource();
      }).catch(function (e) {
        // Missing file / decode error: music stays off, game unaffected.
        loading = false; failed = true;
        try { console.warn('[music] BGM unavailable:', (e && e.message) || e); } catch (e2) {}
      });
    } catch (e) {
      loading = false; failed = true;
    }
  }

  function ensureStarted() {
    if (!enabled) return;
    if (buffer) { startSource(); return; }
    if (failed) return; // load failed once already; retry only via setEnabled(true)
    if (!unlock()) return;
    load();
  }

  function setEnabled(v) {
    v = !!v;
    if (v === enabled && buffer) { if (v) startSource(); return enabled; }
    enabled = v;
    store.set(enabled ? '1' : '0');
    if (!enabled) { stopSource(); return enabled; }
    // Re-enabling after a load failure retries (the file may exist now).
    if (failed && !buffer) failed = false;
    if (buffer) startSource();
    else if (unlock()) load();
    return enabled;
  }

  // Start loading on the first user gesture (browsers block autoplay).
  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('pointerdown', function () { ensureStarted(); }, { once: true });
    document.addEventListener('keydown', function () { ensureStarted(); }, { once: true });
  }

  return {
    URL: URL,
    VOLUME: VOLUME,
    get enabled() { return enabled; },
    get state() {
      if (!enabled) return 'off';
      if (failed) return 'failed';
      if (source) return 'playing';
      if (loading) return 'loading';
      return 'idle';
    },
    unlock: unlock,
    ensureStarted: ensureStarted,
    toggle: function () { return setEnabled(!enabled); },
    setEnabled: setEnabled
  };
});
