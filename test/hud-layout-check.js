/* Cuộc Sống Ảo — test/hud-layout-check.js (phone HUD fix 2026-11-25)
   Headless 390x844 layout check: recomputes every HUD element rect from
   the constants in src/main.js + the CSS in index.html and asserts NO
   overlaps among them (the user's phone screenshot showed the minimap
   covering the money line, VFX/SFX buttons over the minimap, the name
   truncated by the netStatus pill, and the hint line over the FPS counter).
   Also checks the same rects at 390x700 (short phone viewport).
   HUD COMPACTION (2026-11-28): smaller panel (no avatar, no "Nghề:" line),
   thinner bars, 36px buttons grouped in the top-right corner, zoom buttons
   tucked under the minimap, run pill above the joystick, job label above
   the head instead of in the panel.
   Run: node test/hud-layout-check.js   (exit 0 = all PASS) */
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
function overlap(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}
function rect(name, x, y, w, h) { return { name: name, x: x, y: y, w: w, h: h }; }

var mainSrc = read('src/main.js');
var htmlSrc = read('index.html');

// ---- source constants (the fix must be in the code, not just in this file) --
check('mobile panel width 236 in code', /var panelW = HUD_BIG \? 236 : 300/.test(mainSrc));
check('compacted panel height 138 mobile / 134 desktop in code',
  /var panelW = HUD_BIG \? 236 : 300, panelH = HUD_BIG \? 138 : 134;/.test(mainSrc));
check('mobile bars width 160, thin 10px, rows 52/70/88 in code',
  /\? \{ x: 74, w: 160, h: 10, ys: \[52, 70, 88\], labelX: 14, labelYs: \[57, 75, 93\], labelSize: 12 \}/.test(mainSrc));
check('desktop bars thin 10px, rows 48/66/84 in code',
  /: \{ x: 52, w: 190, h: 10, ys: \[48, 66, 84\], labelX: 14, labelYs: \[53, 71, 89\], labelSize: 12 \};/.test(mainSrc));
check('panel has no avatar (no avSpr / avatar circle) and no "Nghề:" line',
  mainSrc.indexOf('avSpr') === -1 && mainSrc.indexOf('avMask') === -1 &&
  mainSrc.indexOf("text('Nghề: Chưa có'") === -1 && mainSrc.indexOf('hudRefs.jobT') === -1);
check('mobile money shrink cap 212 in code', /var moneyMaxW = HUD_BIG \? 212 : 272/.test(mainSrc));
check('money line at y112 mobile / y108 desktop', /moneyT\.position\.set\(14, HUD_BIG \? 112 : 108\)/.test(mainSrc));
check('minimapR() 48 mobile / 65 desktop', /function minimapR\(\) \{ return HUD_BIG \? 48 : 65; \}/.test(mainSrc));
check('mobile minimap centre (W-56,56) in layoutHUD', /minimapWrap\.position\.set\(HUD_BIG \? W - 56 : W - 82, HUD_BIG \? 56 : 82\)/.test(mainSrc));
check('mobile clock at (W-56,112)', /clockT\.position\.set\(HUD_BIG \? W - 56 : W - 82, HUD_BIG \? 112 : 152\)/.test(mainSrc));
check('mobile FPS at (W-10,H-30)', /fpsT\.position\.set\(W - 10, HUD_BIG \? H - 30 : H - 8\)/.test(mainSrc));
check('name width cap 208 mobile / 272 desktop in code', /var nameMaxW = HUD_BIG \? 208 : 272/.test(mainSrc));
check('name at panel top-left (14,22)', /nameT\.position\.set\(14, 22\)/.test(mainSrc));
check('order line moves to the bottom-left on mobile (was inside the panel)',
  /orderT\.position\.set\(HUD_BIG \? 14 : W \/ 2, HUD_BIG \? H - 200 : 36\)/.test(mainSrc));
check('order line is 12px left-aligned on mobile',
  /hudRefs\.orderT = text\('', HUD_BIG \? 12 : 14, 0xffe082, true\);/.test(mainSrc) &&
  /hudRefs\.orderT\.anchor\.set\(HUD_BIG \? 0 : 0\.5, 0\);/.test(mainSrc));
check('ride indicator at H-148 (above the joystick top edge)',
  /rideT\.position\.set\(W \/ 2, H - 148\)/.test(mainSrc));
// ---- zoom buttons: smaller (r14) and tucked under the minimap ------------
check('zoom buttons are r14 with 16px labels (was r20 / 22px)',
  /g\.circle\(0, 0, 14\)\.fill\(\{ color: 0x000000, alpha: 0\.55 \}\)/.test(mainSrc) &&
  /var t = text\(label, 16, 0xffffff, true\);/.test(mainSrc));
check('zoom buttons sit under the minimap, centred on its centre',
  /zoomOutBtn\.position\.set\(mcx - 24, mcy \+ mR \+ 46\)/.test(mainSrc) &&
  /zoomInBtn\.position\.set\(mcx \+ 24, mcy \+ mR \+ 46\)/.test(mainSrc) &&
  /zoomLabel\.position\.set\(mcx, mcy \+ mR \+ 74\)/.test(mainSrc));
// ---- job label above the head (replaces the panel "Nghề:" line) -----------
check('job label helper exists', /function setJobLabel\(container, jobKey\)/.test(mainSrc));
check('job label is 9px non-bold (thinner/smaller than the 12px bold name)',
  /var t = text\(label, 9, 0xffe082, false\);/.test(mainSrc) &&
  /var label = text\(nameText, 12, 0xffffff, true\);/.test(mainSrc));
check('job label sits above the name label at (0,-48)',
  /t\.position\.set\(0, -48\)/.test(mainSrc) && /label\.position\.set\(0, -32\)/.test(mainSrc));
check('job label hidden when the player has no job',
  /jobKey === 'unemployed'/.test(mainSrc));
check('local job label follows playerState.job in updateHUD',
  /setJobLabel\(player, playerState\.job\)/.test(mainSrc));
check('remote job label set on create + kept in sync from the server patch',
  /if \(p\.job\) setJobLabel\(container, p\.job\);/.test(mainSrc) &&
  /setJobLabel\(entry\.container, p\.job\)/.test(mainSrc));

// ---- DOM buttons: parse tops/sizes from index.html CSS ----------------------
// HUD COMPACTION (2026-11-28): 36px buttons grouped in the top-right
// corner under the minimap — gear 252, NGHỀ 292, CHAT 332 (permanent);
// job-action 376, ATM 416, SHOP 456 (contextual). VFX/SFX buttons are
// GONE; the run toggle is a small pill ABOVE the joystick (left:38,
// bottom:142), not a round button.
var btnTops = {};
['gearBtn', 'jobActionBtn', 'jobBtn', 'atmBtn', 'shopBtn', 'chatBtn'].forEach(function (id) {
  var m = htmlSrc.match(new RegExp('#' + id + ' \\{[^}]*?top: (\\d+)px;[^}]*?width: (\\d+)px; height: (\\d+)px;'));
  if (m) btnTops[id] = { top: +m[1], w: +m[2], h: +m[3] };
});
var btnOrder = ['gearBtn', 'jobActionBtn', 'jobBtn', 'atmBtn', 'shopBtn', 'chatBtn'];
var btnOk = btnOrder.every(function (id) { return btnTops[id] && btnTops[id].w === 36 && btnTops[id].h === 36; });
check('six DOM round buttons are 36x36 top-anchored', btnOk,
  btnOrder.map(function (id) { return id + '@' + (btnTops[id] ? btnTops[id].top : '?'); }).join(', '));
check('button cluster GEAR 252, NGHỀ 292, CHAT 332, JOB-ACTION 376, ATM 416, SHOP 456',
  btnTops.gearBtn && btnTops.gearBtn.top === 252 && btnTops.jobBtn.top === 292 &&
  btnTops.chatBtn.top === 332 && btnTops.jobActionBtn.top === 376 &&
  btnTops.atmBtn.top === 416 && btnTops.shopBtn.top === 456);
check('permanent buttons grouped in one corner (gear..chat span <= 100px)',
  btnTops.gearBtn && (btnTops.chatBtn.top - btnTops.gearBtn.top) <= 100,
  'span ' + (btnTops.chatBtn.top - btnTops.gearBtn.top) + 'px');
check('VFX/SFX buttons are gone from the markup',
  htmlSrc.indexOf('id="vfxBtn"') === -1 && htmlSrc.indexOf('id="sfxBtn"') === -1);
check('contextual buttons hidden by default in CSS (ATM/SHOP/job-action/mailbox)',
  /#atmBtn, #shopBtn, #jobActionBtn, #mailboxBtn \{ display: none; \}/.test(htmlSrc));
check('run toggle pill: left 38px, bottom 142px (above the joystick), smaller',
  /#runBtn \{ position: fixed; left: 38px; bottom: 142px;[^}]*?padding: 6px 10px;[^}]*?font-size: 12px;/.test(htmlSrc));
check('settings popup anchored left of the gear cluster',
  /#settingsPopup \{ position: fixed; right: 62px; top: 252px;/.test(htmlSrc));
check('netStatus moves below the panel, left-aligned, on narrow screens',
  /@media \(max-width: 800px\) \{\s*#netStatus \{ top: 174px; left: 10px; transform: none; \}\s*\}/.test(htmlSrc));

// ---- layout at 390x844 (and 390x700) ----------------------------------------
function layoutAt(W, H) {
  var els = [];
  els.push(rect('panel', 10, 10, 236, 138));
  els.push(rect('name', 14, 22 - 8, 208, 16)); // 15px font, capped 208 wide
  els.push(rect('bars', 74, 52, 160, 46)); // 3 thin bars y52-98
  els.push(rect('money', 14, 112, 212, 16));
  els.push(rect('minimap', W - 56 - 48, 56 - 48, 96, 96));
  els.push(rect('clock', W - 56 - 50, 112, 100, 16));
  // zoom: r14 buttons centred (W-80,150) / (W-32,150), label at (W-56,178)
  els.push(rect('zoomOut', W - 80 - 14, 150 - 14, 28, 28));
  els.push(rect('zoomIn', W - 32 - 14, 150 - 14, 28, 28));
  els.push(rect('zoomLabel', W - 56 - 35, 178 - 7, 70, 14));
  els.push(rect('orderT', 14, H - 200 - 8, 270, 16)); // 12px, ~45 chars
  els.push(rect('netStatus', 10, 174, 150, 28));
  els.push(rect('hint', W / 2 - 165, H - 18 - 6, 330, 12));
  els.push(rect('fps', W - 10 - 45, H - 30 - 12, 45, 12));
  // ride indicator: shortened text (~35 chars, 13px) ≈ 235px wide, 13 tall
  els.push(rect('rideT', W / 2 - 118, H - 148 - 7, 236, 14));
  // joystick base r50 at (78,H-84) — real radius from buildJoystick (M2:
  // base 100px dia). The run pill is now ABOVE the joystick: left:38,
  // bottom:142, ~76x28 (12px bold + 6px/10px padding + 2px border).
  els.push(rect('joystick', 78 - 50, H - 84 - 50, 100, 100));
  els.push(rect('runBtn', 38, H - 142 - 28, 76, 28));
  // ride button: bottom-centre pill, bottom 64, ~124x38 (14px bold +
  // 10px/20px padding). It overlaps the run pill geometrically — that is
  // why updateContextButtons() hides the run pill while it shows.
  els.push(rect('rideBtn', (W - 124) / 2, H - 64 - 38, 124, 38));
  btnOrder.forEach(function (id) {
    var b = btnTops[id];
    els.push(rect(id, W - 14 - 36, b.top, 36, 36));
  });
  return els;
}
[[390, 844], [390, 700]].forEach(function (wh) {
  var W = wh[0], H = wh[1];
  var els = layoutAt(W, H);
  var byName = {};
  els.forEach(function (e) { byName[e.name] = e; });
  // panel-contained elements: must be INSIDE the panel, not overlapping it
  // as a collision — the panel is their background by design.
  ['name', 'bars', 'money'].forEach(function (n) {
    var e = byName[n], p = byName.panel;
    check(n + ' inside the panel @' + W + 'x' + H,
      e.x >= p.x && e.y >= p.y && e.x + e.w <= p.x + p.w && e.y + e.h <= p.y + p.h);
  });
  var hits = [];
  for (var i = 0; i < els.length; i++) {
    for (var j = i + 1; j < els.length; j++) {
      // skip panel-vs-contained pairs (containment, checked above)
      if (els[i].name === 'panel' || els[j].name === 'panel') continue;
      // run pill vs ride button: same bottom band by design — the run pill
      // is hidden while the ride button shows (updateContextButtons), so
      // this pair is covered by the source-presence check below instead.
      if ((els[i].name === 'runBtn' && els[j].name === 'rideBtn') ||
          (els[i].name === 'rideBtn' && els[j].name === 'runBtn')) continue;
      // run pill vs ride indicator: never visible together either — the
      // pill hides while riding (showRun needs !currentRidingId()) and the
      // indicator only shows while riding. Same source-presence cover.
      if ((els[i].name === 'runBtn' && els[j].name === 'rideT') ||
          (els[i].name === 'rideT' && els[j].name === 'runBtn')) continue;
      if (overlap(els[i], els[j])) hits.push(els[i].name + ' x ' + els[j].name);
    }
  }
  check('no HUD overlaps at ' + W + 'x' + H, hits.length === 0,
    hits.join('; ') || els.length + ' rects, all clear');
  // the specific overlaps from the user's screenshot, named explicitly
  check('minimap clear of the money line @' + W + 'x' + H, !overlap(byName.minimap, byName.money));
  check('minimap clear of the panel @' + W + 'x' + H, !overlap(byName.minimap, byName.panel));
  check('netStatus pill clear of the player name @' + W + 'x' + H, !overlap(byName.netStatus, byName.name));
  check('hint line clear of the FPS counter @' + W + 'x' + H, !overlap(byName.hint, byName.fps));
  check('gear/jobAction buttons clear of the minimap @' + W + 'x' + H,
    !overlap(byName.gearBtn, byName.minimap) && !overlap(byName.jobActionBtn, byName.minimap));
  check('ride indicator clear of joystick + FPS @' + W + 'x' + H,
    !overlap(byName.rideT, byName.joystick) && !overlap(byName.rideT, byName.fps));
  check('run pill clear of joystick + hint + button column @' + W + 'x' + H,
    !overlap(byName.runBtn, byName.joystick) && !overlap(byName.runBtn, byName.hint) &&
    !overlap(byName.runBtn, byName.chatBtn));
  check('run pill sits ABOVE the joystick @' + W + 'x' + H,
    byName.runBtn.y + byName.runBtn.h <= byName.joystick.y,
    'pill bottom ' + (byName.runBtn.y + byName.runBtn.h) + ' vs joystick top ' + byName.joystick.y);
  check('zoom buttons fit under the minimap width @' + W + 'x' + H,
    byName.zoomOut.x >= byName.minimap.x && byName.zoomIn.x + byName.zoomIn.w <= byName.minimap.x + byName.minimap.w &&
    byName.zoomOut.y >= byName.minimap.y + byName.minimap.h,
    'zoom x' + byName.zoomOut.x + '-' + (byName.zoomIn.x + byName.zoomIn.w) + ' vs minimap x' + byName.minimap.x + '-' + (byName.minimap.x + byName.minimap.w));
  check('zoom buttons clear of the clock @' + W + 'x' + H,
    !overlap(byName.zoomOut, byName.clock) && !overlap(byName.zoomIn, byName.clock));
  check('ride button clear of joystick + hint @' + W + 'x' + H,
    !overlap(byName.rideBtn, byName.joystick) && !overlap(byName.rideBtn, byName.hint));
  check('run pill is hidden while the ride button shows (same bottom band)',
    /var showRun = !blocked && !currentRidingId\(\) && !\(ride && ride\.style\.display === 'block'\)/.test(mainSrc));
  check('run pill and ride indicator never show together (pill hides while riding)',
    /var showRun = !blocked && !currentRidingId\(\)/.test(mainSrc));
  check('order line clear of the panel + zoom buttons @' + W + 'x' + H,
    !overlap(byName.orderT, byName.panel) && !overlap(byName.orderT, byName.zoomOut) && !overlap(byName.orderT, byName.zoomIn));
  check('netStatus pill clear of the zoom buttons @' + W + 'x' + H,
    !overlap(byName.netStatus, byName.zoomOut) && !overlap(byName.netStatus, byName.zoomIn));
  check('button column clear of the run pill @' + W + 'x' + H,
    !overlap(byName.chatBtn, byName.runBtn));
});

// ---- clock day number (fix 2026-11-25: clock showed "08:56 • Ngày" with
// no day number — worldTime wrapped every 1440 min but nothing counted days)
// LAG FIX (2026-11-28): clock text is now assigned via the cached
// setHudText() helper instead of a direct .text assignment every frame —
// the displayed string is unchanged, so match the helper call.
check('clock text shows the day number (Ngày N / Đêm N)',
  /setHudText\(hudRefs\.clockT, 'clock', clockStr \+ \(isNight \? '  •  Đêm ' : '  •  Ngày '\) \+ worldDay\)/.test(mainSrc));
check('worldDay declared, starts at 1', /var worldDay = 1;/.test(mainSrc));
(function () {
  // simulate the exact wrap logic from main.js (offline + online)
  var DAY_MINUTES = 1440, worldTime = 480, worldDay = 1;
  function tickOffline(dt) {
    var nextTime = worldTime + dt;
    if (nextTime >= DAY_MINUTES) worldDay++;
    worldTime = nextTime % DAY_MINUTES;
  }
  function onWorldTime(minutes) {
    if (worldTime > 1200 && minutes < 240) worldDay++;
    worldTime = minutes;
  }
  function clockStr() {
    var hh = Math.floor(worldTime / 60) % 24, mm = Math.floor(worldTime % 60);
    var s = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
    return s + ((hh >= 18 || hh < 6) ? '  •  Đêm ' : '  •  Ngày ') + worldDay;
  }
  check('clock at start is "08:00 • Ngày 1"', clockStr() === '08:00  •  Ngày 1', clockStr());
  worldTime = 1439; tickOffline(1.5); // cross midnight offline
  check('offline midnight wrap -> day 2, "00:00 • Đêm 2"', worldDay === 2 && clockStr() === '00:00  •  Đêm 2', clockStr());
  tickOffline(360); // 06:00 day 2
  check('06:00 day 2 -> "06:00 • Ngày 2"', clockStr() === '06:00  •  Ngày 2', clockStr());
  worldTime = 1300; worldDay = 5; onWorldTime(30); // server wraps past midnight
  check('online server wrap -> day 6', worldDay === 6 && worldTime === 30, 'day=' + worldDay);
  worldTime = 1300; worldDay = 5; onWorldTime(480); // server restart to 08:00, NOT a new day
  check('server restart to 08:00 does not add a day', worldDay === 5, 'day=' + worldDay);
  check('day number is a real number >= 1', typeof worldDay === 'number' && worldDay >= 1);
})();

// ---- summary ----------------------------------------------------------------
console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
