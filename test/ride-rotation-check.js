/* Cuộc Sống Ảo — test/ride-rotation-check.js (rider rotation 2026-11-29):
   riding DOWN/UP/LEFT/RIGHT must swap the rider pose
   (ride_front / ride_back / ride_side_clean). Extracts the real animator
   from src/main.js and drives it with stubbed textures. */
'use strict';
var fs = require('fs');
var path = require('path');
var mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src/main.js'), 'utf8');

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
var passed = 0, failed = 0;
function check(name, ok, detail) {
  if (ok) { passed++; console.log('PASS - ' + name + (detail ? ' (' + detail + ')' : '')); }
  else { failed++; console.log('FAIL - ' + name + (detail ? ' (' + detail + ')' : '')); }
}

// ---- stub the globals the extracted functions need ----------------------
var TEX = {};
['player3_ride_side_clean', 'player3_ride_front', 'player3_ride_back',
 'player_ride_0', 'player_ride_1', 'player_ride_2', 'player_ride_3',
 'player3_stand_front', 'player3_walk_front_0', 'player3_walk_front_1'
].forEach(function (k) { TEX[k] = { key: k, width: 200, height: 300 }; });
var PLAYER2_FRAMES = {
  ride: { side: 'player3_ride_side_clean', front: 'player3_ride_front', back: 'player3_ride_back' },
  rideOld: ['player_ride_0', 'player_ride_1', 'player_ride_2', 'player_ride_3'],
  walk: { front: ['player3_walk_front_0', 'player3_walk_front_1'] },
  stand: { front: 'player3_stand_front' },
  fall: { front: 'player3_fall_front' }
};
var PLAYER3_FRAMES = {
  stand: { front: 'player3_stand_front', side: 'player3_stand_front', back: 'player3_stand_front' },
  walk: { front: ['player3_walk_front_0', 'player3_walk_front_1'], side: ['player3_walk_front_0', 'player3_walk_front_1'], back: ['player3_walk_front_0', 'player3_walk_front_1'] },
  fall: { front: 'player3_fall_front' }
};
var PLAYER_STEP_PX = 14;
var CHAR_H = 40;

var facingSrc = extractFn(mainSrc, 'function playerFacing(dx, dy)');
var stateSrc = extractFn(mainSrc, 'function playerAnimState(riding, fainted, sprinting, moving, dx, dy, lastFacing)');
var keySrc = extractFn(mainSrc, 'function playerFrameKey(state, frame, view)');
var keyV2Src = extractFn(mainSrc, 'function playerFrameKeyV2(state, frame)');
var animSrc = extractFn(mainSrc, 'function updatePlayerAnim(t, dt, state, dist, dx, dy)');
var applySrc = extractFn(mainSrc, 'function playerApplyFrame(t)');
check('animator functions extract', !!(facingSrc && stateSrc && keySrc && keyV2Src && animSrc && applySrc));
var factory = new Function('TEX', 'CHAR_H', 'PLAYER2_FRAMES', 'PLAYER3_FRAMES', 'PLAYER_STEP_PX',
  facingSrc + '\n' + stateSrc + '\n' + keySrc + '\n' + keyV2Src + '\n' + animSrc + '\n' + applySrc +
  '\nreturn { updatePlayerAnim: updatePlayerAnim };');
var anim = factory(TEX, CHAR_H, PLAYER2_FRAMES, PLAYER3_FRAMES, PLAYER_STEP_PX);
var updatePlayerAnim = anim.updatePlayerAnim;

// ---- drive the animator as updatePlayer does while riding -----------------
function makeAnim() {
  return {
    spr: { texture: null, position: { y: 0 }, width: 0, height: 0 },
    face: { scale: { x: 1, y: 1 } },
    animState: 'stand_front', animFrame: 0, animDist: 0, facing: 'front', rideView: undefined
  };
}
// Simulate one tick of riding in direction (dx,dy): state='ride', move 20px.
function rideTick(t, dx, dy) {
  updatePlayerAnim(t, 1 / 60, 'ride', 20, dx, dy);
  return t.spr.texture ? t.spr.texture.key : null;
}

var t = makeAnim();
var k1 = rideTick(t, 0, 1);   // drive DOWN
check('ride DOWN -> ride_front pose', k1 === 'player3_ride_front', 'got ' + k1 + ', rideView=' + t.rideView);
var k2 = rideTick(t, 0, -1);  // drive UP
check('ride UP -> ride_back pose', k2 === 'player3_ride_back', 'got ' + k2 + ', rideView=' + t.rideView);
var k3 = rideTick(t, -1, 0);  // drive LEFT
check('ride LEFT -> ride_side_clean pose', k3 === 'player3_ride_side_clean', 'got ' + k3 + ', rideView=' + t.rideView);
var k4 = rideTick(t, 1, 0);   // drive RIGHT
check('ride RIGHT -> ride_side_clean pose (flipped)', k4 === 'player3_ride_side_clean' && t.face.scale.x === -1, 'got ' + k4 + ', flip=' + t.face.scale.x);

// STOPPED: view must persist (no snap to side) when input is zero.
var k5 = rideTick(t, 0, 0);
check('ride STOPPED keeps last view (side)', k5 === 'player3_ride_side_clean', 'got ' + k5 + ', rideView=' + t.rideView);

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
