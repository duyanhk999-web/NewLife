/* Cuộc Sống Ảo — test/player-check.js (player action frames v3, 2026-11-29)
   The main character animates with 10 DIRECTION-AWARE v3 frames from
   assets/characters/player-v3/ (stand 3 angles, walk 3 angles x 2 steps,
   fall_front — ONE lying frame for all directions; side view flipped in
   code), mirroring the cô ba v2 animator. States are '<motion>_<view>':
   stand/walk/run x front/side/back, plus ride (the v3 SEATED poses —
   player-v3/ride_side_clean/front/back, one frame per direction; the
   vehicle stays its side view) and fall_front (faint). Sprint reuses the
   walk frames (the higher speed already steps them faster), so there is
   no run row. Walk steps advance by DISTANCE traveled (~14px/step), not
   wall-clock, so the feet match ground speed and stop when the player
   pauses (same rule as the cô ba v2 animator). Idle = stand in the last
   facing (up -> back, down -> front, horizontal -> side); the flip is
   owned by the animator (side view faces left as drawn). Remote players
   whose base texture is heroFull share the same animator; other avatars
   keep their own full-body sprite. The 10 v3 on-foot PNGs are uploaded
   (assets/characters/player-v3/); the 12 v2 PNGs stay loaded as the
   fallback when a v3 PNG is missing (playerApplyFrame falls back to the
   v2 frame for the same state; ride falls back to the old player_ride_*
   frames). The code must stay safe if a PNG is missing: loadTextures is
   per-file try/catch (a 404 leaves TEX[k] null), makeFullBody falls back
   to the v2 stand frame, then the old heroFull sprite, and the animator
   no-ops when there is no sprite and skips null frame textures. The 8
   old side-only walk/run PNGs under assets/characters/player/ are
   orphaned (the connector cannot delete files) — no code may load them
   anymore. The v3 fall frame is a tightly cropped lying figure
   (354x133), so it is fit by WIDTH (40px long, ~15px thick) instead of
   the 40px height used for every other frame — height-fitting it would
   stretch the body to ~106px long.
   This check unit-tests the CLIENT animator headless (no browser, no
   PIXI): playerFacing / playerAnimState / playerFrameKey /
   playerFrameKeyV2 / updatePlayerAnim / playerApplyFrame are extracted
   from src/main.js by brace matching and run with stubbed textures. It
   also locks the wiring: 10 player3_* on-foot + 12 player2_* + 4
   player_ride_* ASSET_FILES entries, the buildWorld spr+face hookup,
   the updatePlayer + updateRemotePlayers hooks (with the remote lerp
   smoothing), the fainted fall_front restore, and the left-facing flip
   fix.
   Run: node test/player-check.js   (exit 0 = all PASS) */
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
var mainSrc = read('src/main.js');

// ---- extract the animator from src/main.js (IIFE, not exported) --------
function extractFn(src, sig) {
  var start = src.indexOf(sig);
  if (start < 0) return null;
  var brace = src.indexOf('{', start);
  var depth = 0;
  for (var i = brace; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  return null;
}
var facingSrc = extractFn(mainSrc, 'function playerFacing(dx, dy)');
var stateSrc = extractFn(mainSrc, 'function playerAnimState(riding, fainted, sprinting, moving, dx, dy, lastFacing)');
var keySrc = extractFn(mainSrc, 'function playerFrameKey(state, frame, view)');
var keyV2Src = extractFn(mainSrc, 'function playerFrameKeyV2(state, frame)');
var animSrc = extractFn(mainSrc, 'function updatePlayerAnim(t, dt, state, dist, dx, dy)');
var applySrc = extractFn(mainSrc, 'function playerApplyFrame(t)');
check('playerFacing exists in src/main.js', !!facingSrc);
check('playerAnimState exists in src/main.js', !!stateSrc);
check('playerFrameKey exists in src/main.js', !!keySrc);
check('playerFrameKeyV2 exists in src/main.js (v2 fallback resolver)', !!keyV2Src);
check('updatePlayerAnim exists in src/main.js', !!animSrc);
check('playerApplyFrame exists in src/main.js', !!applySrc);

// ---- wiring: asset table -------------------------------------------------
var v2keys = [
  'player2_stand_front', 'player2_stand_side', 'player2_stand_back',
  'player2_walk_front_0', 'player2_walk_front_1',
  'player2_walk_side_0', 'player2_walk_side_1',
  'player2_walk_back_0', 'player2_walk_back_1',
  'player2_fall_front', 'player2_fall_side', 'player2_fall_back'
];
var found = 0, badPath = [];
v2keys.forEach(function (key) {
  var m = mainSrc.match(new RegExp(key + ":\\s*'([^']+)'"));
  if (m) {
    found++;
    var want = 'assets/characters/player-v2/' + key.slice('player2_'.length) + '.png';
    if (m[1] !== want) badPath.push(m[1] + ' != ' + want);
  }
});
check('12 player2 ASSET_FILES entries (stand/walk/fall x 3 views)', found === 12, 'found=' + found);
check('all player2 entries point at assets/characters/player-v2/', badPath.length === 0, badPath.join(', '));
check('PLAYER2_FRAMES lists the same 12 keys',
  v2keys.every(function (k) { return mainSrc.indexOf("'" + k + "'") >= 0; }));
// v3 on-foot frames (2026-11-29): 9 stand/walk + 1 fall, all in
// assets/characters/player-v3/; the v2 table above stays as fallback.
var v3keys = [
  'player3_stand_front', 'player3_stand_side', 'player3_stand_back',
  'player3_walk_front_0', 'player3_walk_front_1',
  'player3_walk_side_0', 'player3_walk_side_1',
  'player3_walk_back_0', 'player3_walk_back_1',
  'player3_fall_front'
];
var v3found2 = 0, v3bad2 = [];
v3keys.forEach(function (key) {
  var m = mainSrc.match(new RegExp(key + ":\\s*'([^']+)'"));
  if (m) {
    v3found2++;
    var want = 'assets/characters/player-v3/' + key.slice('player3_'.length) + '.png';
    if (m[1] !== want) v3bad2.push(m[1] + ' != ' + want);
  }
});
check('10 player3 on-foot ASSET_FILES entries (stand/walk x 3 views + fall_front)', v3found2 === 10, 'found=' + v3found2);
check('all player3 on-foot entries point at assets/characters/player-v3/', v3bad2.length === 0, v3bad2.join(', '));
check('PLAYER3_FRAMES lists the same 10 keys (fall is front-only)',
  v3keys.every(function (k) { return mainSrc.indexOf("'" + k + "'") >= 0; }) &&
  /fall: \{ front: 'player3_fall_front' \}/.test(mainSrc));
check('playerFrameKey resolves on-foot states from PLAYER3_FRAMES',
  keySrc && keySrc.indexOf('PLAYER3_FRAMES.fall.front') >= 0 &&
  keySrc.indexOf('PLAYER3_FRAMES.stand[parts[1]]') >= 0 &&
  keySrc.indexOf('PLAYER3_FRAMES.walk[parts[1]][frame % 2]') >= 0);
check('playerApplyFrame falls back to the v2 frame when a v3 on-foot PNG is missing',
  applySrc && applySrc.indexOf('playerFrameKeyV2(t.animState, t.animFrame)') >= 0);
check('playerApplyFrame fits the v3 fall texture by width (354x133 would stretch to ~106px by height)',
  applySrc && applySrc.indexOf('tex === TEX[PLAYER3_FRAMES.fall.front]') >= 0 &&
  applySrc.indexOf('t.spr.width = CHAR_H;') >= 0);
var rideFound = 0;
for (var ri = 0; ri < 4; ri++) {
  if (new RegExp("player_ride_" + ri + ":\\s*'assets/characters/player/ride_" + ri + "\\.png'").test(mainSrc)) rideFound++;
}
check('4 player_ride_* ASSET_FILES entries kept (old side-view ride frames)', rideFound === 4, 'found=' + rideFound);
var v3ride = {
  player3_ride_side_clean: 'assets/characters/player-v3/ride_side_clean.png',
  player3_ride_front: 'assets/characters/player-v3/ride_front.png',
  player3_ride_back: 'assets/characters/player-v3/ride_back.png'
};
var v3found = 0, v3bad = [];
Object.keys(v3ride).forEach(function (key) {
  var m = mainSrc.match(new RegExp(key + ":\\s*'([^']+)'"));
  if (m) { v3found++; if (m[1] !== v3ride[key]) v3bad.push(m[1] + ' != ' + v3ride[key]); }
});
check('3 player3_ride_* ASSET_FILES entries (v3 seated poses)', v3found === 3, 'found=' + v3found);
check('all player3_ride entries point at assets/characters/player-v3/', v3bad.length === 0, v3bad.join(', '));
check('PLAYER2_FRAMES.ride is per-direction (side/front/back) with a rideOld fallback list',
  /ride: \{ side: 'player3_ride_side_clean', front: 'player3_ride_front', back: 'player3_ride_back' \}/.test(mainSrc) &&
  /rideOld: \['player_ride_0', 'player_ride_1', 'player_ride_2', 'player_ride_3'\]/.test(mainSrc));
check('no old player_walk_/player_run_ ASSET_FILES entries remain',
  !/player_(walk|run)_\d:\s*'assets\/characters\/player\//.test(mainSrc));
check('PLAYER_STEP_PX is 14 (one frame per ~14px traveled, distance-based)',
  /var PLAYER_STEP_PX = 14;/.test(mainSrc) && !/PLAYER_FRAME_MS/.test(mainSrc));
check('PLAYER_RUN_SPEED is 240 (walk 180, sprint 300)',
  /var PLAYER_RUN_SPEED = 240;/.test(mainSrc));

// ---- wiring: local player ------------------------------------------------
check('buildWorld hooks playerAnim.spr + .face from the player face sprite',
  /playerAnim\.spr = \(pFace\.children/.test(mainSrc) &&
  /playerAnim\.face = pFace;/.test(mainSrc));
check('local player base texture is the v3 stand frame (v2, then heroFull fallback)',
  /player = makeFullBody\(TEX\.player3_stand_front \|\| TEX\.player2_stand_front \|\| TEX\.heroFull, playerState\.name\);/.test(mainSrc));
check('updatePlayer drives the animator (riding/fainted/sprint/moving/dx/dy/facing) + distance',
  /playerAnimState\(!!currentRidingId\(\), playerState\.isFainted, sprinting, len > 0\.1, input\.dx, input\.dy, playerAnim\.facing\)/.test(mainSrc) &&
  /var pMoved = Math\.hypot\(playerState\.x - ox, playerState\.y - oy\);/.test(mainSrc) &&
  mainSrc.indexOf('updatePlayerAnim(playerAnim, dt, pState, pMoved, input.dx, input.dy)') >= 0);
check('fainted branch restores the fall_front frame (not heroFull)',
  /Fainted: the v3 fall frame \(fall_front\)/.test(mainSrc) &&
  mainSrc.indexOf("playerAnim.animState = 'fall_front'; playerAnim.animFrame = 0; playerAnim.animDist = 0;") >= 0);

// ---- wiring: flip (left-facing art, owned by the animator) --------------
check('player flip is owned by updatePlayerAnim (no pSide/rSide flip blocks in callers)',
  !/var pSide = playerAnim/.test(mainSrc) &&
  !/var rSide = r\.playerAnim/.test(mainSrc) &&
  animSrc && animSrc.indexOf('t.face.scale.x') >= 0);
check('animator never flips the sprite itself (face flip only)',
  animSrc && animSrc.indexOf('spr.scale') < 0 && applySrc && applySrc.indexOf('scale') < 0);

// ---- wiring: remote players ----------------------------------------------
check('createRemotePlayer gives hero/citizen avatars a playerAnim copy with face + facing',
  /entry\.playerAnim = \(entry\.avatar === 'hero' \|\| entry\.avatar === 'citizen'\)/.test(mainSrc) &&
  /animState: 'stand_front', animFrame: 0, animDist: 0, facing: 'front'/.test(mainSrc));
check('fullTexFor gives hero/citizen remotes the v3 stand frame (v2, then heroFull fallback)',
  /TEX\.player3_stand_front \|\| TEX\.player2_stand_front \|\| TEX\.heroFull/.test(mainSrc));
check('updateRemotePlayers smooths the lerp displacement for the facing (FACE_SMOOTH_TAU)',
  /r\.faceSm\.x \+= \(mdx - r\.faceSm\.x\) \* ra;/.test(mainSrc) &&
  /Math\.exp\(-dt \/ FACE_SMOOTH_TAU\)/.test(mainSrc) &&
  /playerAnimState\(!!r\.vehicleId, !!r\.isFainted \|\| !!r\.waitingAmbulance, rSpeed > PLAYER_RUN_SPEED,/.test(mainSrc) &&
  mainSrc.indexOf('updatePlayerAnim(r.playerAnim, dt, rState, Math.hypot(mdx, mdy), r.faceSm.x, r.faceSm.y)') >= 0);

// ---- run the animator headless -------------------------------------------
var PLAYER2_FRAMES = {
  stand: { front: 'player2_stand_front', side: 'player2_stand_side', back: 'player2_stand_back' },
  walk: {
    front: ['player2_walk_front_0', 'player2_walk_front_1'],
    side: ['player2_walk_side_0', 'player2_walk_side_1'],
    back: ['player2_walk_back_0', 'player2_walk_back_1']
  },
  fall: { front: 'player2_fall_front', side: 'player2_fall_side', back: 'player2_fall_back' },
  ride: { side: 'player3_ride_side_clean', front: 'player3_ride_front', back: 'player3_ride_back' },
  rideOld: ['player_ride_0', 'player_ride_1', 'player_ride_2', 'player_ride_3']
};
var PLAYER3_FRAMES = {
  stand: { front: 'player3_stand_front', side: 'player3_stand_side', back: 'player3_stand_back' },
  walk: {
    front: ['player3_walk_front_0', 'player3_walk_front_1'],
    side: ['player3_walk_side_0', 'player3_walk_side_1'],
    back: ['player3_walk_back_0', 'player3_walk_back_1']
  },
  fall: { front: 'player3_fall_front' }
};
var PLAYER_STEP_PX = 14;
var CHAR_H = 40;
function makeAnim(TEX) {
  var factory = new Function('TEX', 'CHAR_H', 'PLAYER2_FRAMES', 'PLAYER3_FRAMES', 'PLAYER_STEP_PX',
    facingSrc + '\n' + stateSrc + '\n' + keySrc + '\n' + keyV2Src + '\n' + animSrc + '\n' + applySrc +
    '\nreturn { playerFacing: playerFacing, playerAnimState: playerAnimState, playerFrameKey: playerFrameKey, playerFrameKeyV2: playerFrameKeyV2, updatePlayerAnim: updatePlayerAnim };');
  return factory(TEX, CHAR_H, PLAYER2_FRAMES, PLAYER3_FRAMES, PLAYER_STEP_PX);
}
function fakeTex(name, w, h) { return { name: name, width: w, height: h }; }
function makeT() {
  return {
    spr: { texture: null, width: 0, height: 0 },
    face: { scale: { x: 1, y: 1 } },
    animState: 'stand_front', animFrame: 0, animDist: 0, facing: 'front'
  };
}
var anim = makeAnim({});

// facing: dominant direction (same rule as cô ba)
check('facing: up -> back', anim.playerFacing(0, -10) === 'back');
check('facing: down -> front', anim.playerFacing(0, 10) === 'front');
check('facing: left -> side', anim.playerFacing(-10, 0) === 'side');
check('facing: right -> side', anim.playerFacing(10, 0) === 'side');
check('facing: up-dominant diagonal -> back', anim.playerFacing(5, -10) === 'back');
check('facing: down-dominant diagonal -> front', anim.playerFacing(5, 10) === 'front');
check('facing: exact tie counts as horizontal -> side', anim.playerFacing(10, 10) === 'side' && anim.playerFacing(10, -10) === 'side');

// state selection
check('state: fainted beats riding/moving -> fall_front',
  anim.playerAnimState(true, true, true, true, 0, 10, 'side') === 'fall_front');
check('state: riding -> ride',
  anim.playerAnimState(true, false, false, true, 0, 10, 'front') === 'ride');
check('state: riding while idle still -> ride',
  anim.playerAnimState(true, false, false, false, 0, 0, 'front') === 'ride');
check('state: moving up -> walk_back',
  anim.playerAnimState(false, false, false, true, 0, -10, 'front') === 'walk_back');
check('state: sprinting up -> run_back',
  anim.playerAnimState(false, false, true, true, 0, -10, 'front') === 'run_back');
check('state: moving down -> walk_front',
  anim.playerAnimState(false, false, false, true, 0, 10, 'side') === 'walk_front');
check('state: moving left -> walk_side',
  anim.playerAnimState(false, false, false, true, -10, 0, 'front') === 'walk_side');
check('state: moving right, sprinting -> run_side',
  anim.playerAnimState(false, false, true, true, 10, 0, 'front') === 'run_side');
check('state: idle keeps last facing -> stand_<facing>',
  anim.playerAnimState(false, false, false, false, 0, 0, 'back') === 'stand_back' &&
  anim.playerAnimState(false, false, false, false, 0, 0, 'side') === 'stand_side' &&
  anim.playerAnimState(false, false, false, false, 0, 0, 'front') === 'stand_front');
check('state: sprinting but not moving -> stand (no run while idle)',
  anim.playerAnimState(false, false, true, false, 0, 0, 'side') === 'stand_side');

// frame-key resolution (v3 on-foot)
check('key: stand_front/side/back resolve to the v3 stand frames',
  anim.playerFrameKey('stand_front', 0) === 'player3_stand_front' &&
  anim.playerFrameKey('stand_side', 0) === 'player3_stand_side' &&
  anim.playerFrameKey('stand_back', 0) === 'player3_stand_back');
check('key: walk_side 0/1 resolve to the v3 walk side frames',
  anim.playerFrameKey('walk_side', 0) === 'player3_walk_side_0' &&
  anim.playerFrameKey('walk_side', 1) === 'player3_walk_side_1');
check('key: run_back shares the v3 walk back frames (no run row)',
  anim.playerFrameKey('run_back', 0) === 'player3_walk_back_0' &&
  anim.playerFrameKey('run_back', 1) === 'player3_walk_back_1');
check('key: ride resolves per view (default side, front, back)',
  anim.playerFrameKey('ride', 0) === 'player3_ride_side_clean' &&
  anim.playerFrameKey('ride', 0, 'front') === 'player3_ride_front' &&
  anim.playerFrameKey('ride', 0, 'back') === 'player3_ride_back');
check('key: fall_front resolves to the v3 fall front frame',
  anim.playerFrameKey('fall_front', 0) === 'player3_fall_front');
check('keyV2: stand/walk/fall resolve to the v2 frames (fallback)',
  anim.playerFrameKeyV2('stand_side', 0) === 'player2_stand_side' &&
  anim.playerFrameKeyV2('walk_back', 1) === 'player2_walk_back_1' &&
  anim.playerFrameKeyV2('fall_front', 0) === 'player2_fall_front');

// no sprite (M0 fallback, PNGs not uploaded yet): no-op, no throw
var tNoSpr = makeT(); tNoSpr.spr = null;
var threw = false;
try { anim.updatePlayerAnim(tNoSpr, 0.2, 'walk_side', 14, 10, 0); } catch (e) { threw = true; }
check('animator with no sprite (PNGs missing) is a no-op, no throw', !threw);

// all textures null (PNGs missing): no throw, texture stays null
var animNull = makeAnim({});
var tNull = makeT();
threw = false;
try {
  animNull.updatePlayerAnim(tNull, 0.2, 'walk_side', 14, 10, 0);
  animNull.updatePlayerAnim(tNull, 0.2, 'walk_side', 14, 10, 0);
} catch (e) { threw = true; }
check('animator with all textures null is a no-op, no throw', !threw && tNull.spr.texture === null);

// textures present: distance-based walk, flip, height
var TEX = { heroFull: fakeTex('heroFull', 100, 200) };
v2keys.forEach(function (k) { TEX[k] = fakeTex(k, 880, 870); });
v3keys.forEach(function (k) { TEX[k] = fakeTex(k, k === 'player3_fall_front' ? 354 : 142, k === 'player3_fall_front' ? 133 : 262); });
for (var ri2 = 0; ri2 < 4; ri2++) TEX['player_ride_' + ri2] = fakeTex('player_ride_' + ri2, 280, 280);
['player3_ride_side_clean', 'player3_ride_front', 'player3_ride_back'].forEach(function (k) {
  TEX[k] = fakeTex(k, 228, 431);
});
var animFull = makeAnim(TEX);
var t = makeT();
t.spr.texture = TEX.player3_stand_front; t.spr.height = 40; t.spr.width = 40;
animFull.updatePlayerAnim(t, 0.16, 'walk_side', 7, 7, 0); // 7px < step 14px: no advance yet
check('walk: 7px traveled stays on frame 0', t.animState === 'walk_side' && t.animFrame === 0,
  t.animState + '/' + t.animFrame);
check('walk: moving right mirrors the side view (face.scale.x = -1)',
  t.face.scale.x === -1, 'scale.x=' + t.face.scale.x);
animFull.updatePlayerAnim(t, 0.16, 'walk_side', 7, 7, 0); // +7px = 14px total -> step
check('walk: 14px total advances one frame', t.animFrame === 1,
  'frame=' + t.animFrame);
check('walk: texture swaps to v3 walk_side_1, height stays 40px',
  t.spr.texture === TEX.player3_walk_side_1 && t.spr.height === 40,
  (t.spr.texture && t.spr.texture.name) + ' h=' + t.spr.height);
animFull.updatePlayerAnim(t, 0.16, 'walk_side', 14, 14, 0); // +14px -> back to frame 0 (2-frame cycle)
check('walk: next 14px advances back to frame 0', t.animFrame === 0, 'frame=' + t.animFrame);
animFull.updatePlayerAnim(t, 0.16, 'stand_side', 0, 0, 0); // stop: legs stop, stand keeps side facing
check('stop: state returns to stand_side, frame resets, texture is v3 stand_side',
  t.animState === 'stand_side' && t.animFrame === 0 && t.spr.texture === TEX.player3_stand_side,
  t.animState + ' ' + (t.spr.texture && t.spr.texture.name));
// walk up: back view, unmirrored
animFull.updatePlayerAnim(t, 0.16, 'walk_back', 14, 0, -14);
check('walk up: back view, face unmirrored (+1), texture v3 walk_back_1 after 14px',
  t.animState === 'walk_back' && t.face.scale.x === 1 && t.spr.texture === TEX.player3_walk_back_1,
  t.animState + ' scale.x=' + t.face.scale.x + ' ' + (t.spr.texture && t.spr.texture.name));
animFull.updatePlayerAnim(t, 0.16, 'stand_back', 0, 0, 0); // stop facing up
check('idle after walking up keeps back view (stand_back)',
  t.animState === 'stand_back', t.animState);
// walk left: side view as drawn (+1)
animFull.updatePlayerAnim(t, 0.16, 'walk_side', 14, -14, 0);
check('walk left: side view as drawn (face.scale.x = +1)',
  t.animState === 'walk_side' && t.face.scale.x === 1,
  t.animState + ' scale.x=' + t.face.scale.x);
// walk down: front view
animFull.updatePlayerAnim(t, 0.16, 'walk_front', 14, 0, 14);
check('walk down: front view, face unmirrored (+1)',
  t.animState === 'walk_front' && t.face.scale.x === 1,
  t.animState + ' scale.x=' + t.face.scale.x);
// sprint reuses the walk frames (run_back -> v3 walk_back_1 after 14px)
animFull.updatePlayerAnim(t, 0.16, 'run_back', 14, 0, -14);
check('sprint: run_back reuses the v3 walk back frames (walk_back_1 after 14px)',
  t.animState === 'run_back' && t.spr.texture === TEX.player3_walk_back_1,
  t.animState + ' ' + (t.spr.texture && t.spr.texture.name));
// ride: v3 seated poses, one frame per direction (cycle length 1),
// view follows the dominant movement axis, persists while stopped
animFull.updatePlayerAnim(t, 0.16, 'ride', 14, 14, 0);
check('ride: moving right -> side pose, frame stays 0 (cycle 1), mirrored',
  t.animState === 'ride' && t.animFrame === 0 && t.spr.texture === TEX.player3_ride_side_clean && t.face.scale.x === -1,
  t.animState + '/' + t.animFrame + ' ' + (t.spr.texture && t.spr.texture.name) + ' scale.x=' + t.face.scale.x);
animFull.updatePlayerAnim(t, 0.16, 'ride', 14, 0, 14);
check('ride: moving down -> front pose, face unmirrored (+1)',
  t.animState === 'ride' && t.spr.texture === TEX.player3_ride_front && t.face.scale.x === 1,
  t.animState + ' ' + (t.spr.texture && t.spr.texture.name) + ' scale.x=' + t.face.scale.x);
animFull.updatePlayerAnim(t, 0.16, 'ride', 14, 0, -14);
check('ride: moving up -> back pose, face unmirrored (+1)',
  t.animState === 'ride' && t.spr.texture === TEX.player3_ride_back && t.face.scale.x === 1,
  t.animState + ' ' + (t.spr.texture && t.spr.texture.name) + ' scale.x=' + t.face.scale.x);
animFull.updatePlayerAnim(t, 0.16, 'ride', 0, 0, 0); // idle while riding: view persists
check('ride: idle keeps the last view (back after moving up)',
  t.animState === 'ride' && t.spr.texture === TEX.player3_ride_back,
  t.animState + ' ' + (t.spr.texture && t.spr.texture.name));
animFull.updatePlayerAnim(t, 0.16, 'ride', 14, 0, -14);
animFull.updatePlayerAnim(t, 0.16, 'ride', 14, 0, -14);
animFull.updatePlayerAnim(t, 0.16, 'ride', 14, 0, -14);
check('ride: frame stays 0 after repeated 14px steps (single-frame cycle, no vehicle cycle)',
  t.animFrame === 0 && t.spr.texture === TEX.player3_ride_back,
  'frame=' + t.animFrame + ' ' + (t.spr.texture && t.spr.texture.name));
// ride fallback: v3 pose PNGs missing -> old side-view ride frames
var TEXnoV3 = { heroFull: fakeTex('heroFull', 100, 200) };
v2keys.forEach(function (k) { TEXnoV3[k] = fakeTex(k, 880, 870); });
for (var ri3 = 0; ri3 < 4; ri3++) TEXnoV3['player_ride_' + ri3] = fakeTex('player_ride_' + ri3, 280, 280);
var animNoV3 = makeAnim(TEXnoV3);
var tNoV3 = makeT();
tNoV3.spr.texture = TEXnoV3.player2_stand_front; tNoV3.spr.height = 40; tNoV3.spr.width = 40;
animNoV3.updatePlayerAnim(tNoV3, 0.16, 'ride', 14, 14, 0);
check('ride fallback: v3 pose missing -> old player_ride_0 texture, no throw',
  tNoV3.animState === 'ride' && tNoV3.spr.texture === TEXnoV3.player_ride_0,
  tNoV3.animState + ' ' + (tNoV3.spr.texture && tNoV3.spr.texture.name));
// on-foot fallback: v3 on-foot PNGs missing -> v2 frames for the same state
var tNoV3b = makeT();
tNoV3b.spr.texture = TEXnoV3.player2_stand_front; tNoV3b.spr.height = 40; tNoV3b.spr.width = 40;
animNoV3.updatePlayerAnim(tNoV3b, 0.16, 'walk_side', 14, 14, 0);
check('on-foot fallback: v3 walk missing -> v2 walk_side_1 texture, height stays 40px, no throw',
  tNoV3b.animState === 'walk_side' && tNoV3b.spr.texture === TEXnoV3.player2_walk_side_1 && tNoV3b.spr.height === 40,
  tNoV3b.animState + ' ' + (tNoV3b.spr.texture && tNoV3b.spr.texture.name) + ' h=' + tNoV3b.spr.height);
animNoV3.updatePlayerAnim(tNoV3b, 0.16, 'stand_side', 0, 0, 0);
check('on-foot fallback: v3 stand missing -> v2 stand_side texture',
  tNoV3b.animState === 'stand_side' && tNoV3b.spr.texture === TEXnoV3.player2_stand_side,
  tNoV3b.animState + ' ' + (tNoV3b.spr.texture && tNoV3b.spr.texture.name));
animNoV3.updatePlayerAnim(tNoV3b, 0.16, 'fall_front', 0, 0, 0);
check('on-foot fallback: v3 fall missing -> v2 fall_front texture, height-fit (near-square canvas)',
  tNoV3b.animState === 'fall_front' && tNoV3b.spr.texture === TEXnoV3.player2_fall_front && tNoV3b.spr.height === 40,
  tNoV3b.animState + ' ' + (tNoV3b.spr.texture && tNoV3b.spr.texture.name) + ' h=' + tNoV3b.spr.height);
// faint: fall_front, flip frozen
t.face.scale.x = -1;
animFull.updatePlayerAnim(t, 0.16, 'fall_front', 0, 0, 0);
check('faint: state fall_front with the v3 lying frame, flip frozen (stays -1)',
  t.animState === 'fall_front' && t.spr.texture === TEX.player3_fall_front && t.face.scale.x === -1,
  t.animState + ' ' + (t.spr.texture && t.spr.texture.name) + ' scale.x=' + t.face.scale.x);
check('faint: v3 fall is fit by width (40px long, ~15px thick — not 106px wide)',
  t.spr.width === 40 && t.spr.height > 14 && t.spr.height < 16,
  'w=' + t.spr.width + ' h=' + t.spr.height);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
