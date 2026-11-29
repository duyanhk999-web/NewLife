/* Cuộc Sống Ảo — test/ride-fix-check.js (ride fixes 2026-11-29) 
   (a) Jobs.mountNearest ONLINE must pick the NEAREST owned vehicle by
       parked spot — the old motorbike-first pick made the bicycle
       unmountable while owning both (server TOO_FAR, silent).
   (b) main.js onVehicleResult must surface failed vehicle actions
       (TOO_FAR / ALREADY_RIDING) instead of swallowing them.
   (c) The parked motorbike sprite must be the same blue mbSide0 as the
       ridden one (was red scooter_red_side). */
'use strict';
var fs = require('fs');
var path = require('path');

// Minimal DOM stub so jobs.js init() runs in Node.
global.document = { getElementById: function () { return null; } };
global.window = undefined;

var passed = 0, failed = 0;
function check(name, ok, detail) {
  if (ok) { passed++; console.log('PASS - ' + name + (detail ? ' (' + detail + ')' : '')); }
  else { failed++; console.log('FAIL - ' + name + (detail ? ' (' + detail + ')' : '')); }
}

var Jobs = require(path.join(__dirname, '..', 'src/jobs.js'));
check('mountNearest exported for tests', typeof Jobs.mountNearest === 'function');

function makeCtx(opts) {
  var sent = [];
  var said = [];
  var ctx = {
    state: { x: opts.px, y: opts.py, vehicleId: '' },
    isOnline: function () { return true; },
    getOnlineVehicle: function () {
      return {
        riding: '',
        bicycle: { owned: !!opts.bike, x: opts.bikeX, y: opts.bikeY },
        motorbike: { owned: !!opts.mb, x: opts.mbX, y: opts.mbY },
      };
    },
    sendVehicle: function (action, msg) { sent.push({ action: action, vehicleId: msg && msg.vehicleId }); },
    sys: function (m) { said.push(m); },
  };
  Jobs.init(ctx);
  return { sent: sent, said: said };
}

// Standing next to the bicycle (1960,3380), motorbike parked far away:
// must mount the BICYCLE, not the motorbike.
var c1 = makeCtx({ px: 1960, py: 3380, bike: true, bikeX: 1960, bikeY: 3380, mb: true, mbX: 3000, mbY: 3000 });
Jobs.mountNearest();
check('online mountNearest: nearest bicycle wins over owned motorbike',
  c1.sent.length === 1 && c1.sent[0].action === 'mount' && c1.sent[0].vehicleId === 'bicycle',
  JSON.stringify(c1.sent));

// Standing next to the motorbike: must mount the motorbike.
var c2 = makeCtx({ px: 3000, py: 3000, bike: true, bikeX: 1960, bikeY: 3380, mb: true, mbX: 3000, mbY: 3000 });
Jobs.mountNearest();
check('online mountNearest: nearest motorbike wins when closer',
  c2.sent.length === 1 && c2.sent[0].vehicleId === 'motorbike', JSON.stringify(c2.sent));

// Only the bicycle owned: mounts it.
var c3 = makeCtx({ px: 1960, py: 3380, bike: true, bikeX: 1960, bikeY: 3380, mb: false });
Jobs.mountNearest();
check('online mountNearest: only bicycle owned -> bicycle',
  c3.sent.length === 1 && c3.sent[0].vehicleId === 'bicycle', JSON.stringify(c3.sent));

// No vehicle owned: tells the player, sends nothing.
var c4 = makeCtx({ px: 1960, py: 3380, bike: false, mb: false });
Jobs.mountNearest();
check('online mountNearest: no vehicle -> message, no send',
  c4.sent.length === 0 && c4.said.length === 1, JSON.stringify(c4.said));

// ---- (b) onVehicleResult surfaces errors ---------------------------------
var mainSrc = fs.readFileSync(path.join(__dirname, '..', 'src/main.js'), 'utf8');
check('onVehicleResult handles !msg.ok with a chat message',
  mainSrc.indexOf("if (!msg.ok) {") >= 0 && mainSrc.indexOf('ALREADY_RIDING') >= 0 && mainSrc.indexOf('TOO_FAR') >= 0);

// ---- (c) parked motorbike uses mbSide0 ------------------------------------
check('parked motorbike node uses mbSide0 first',
  mainSrc.indexOf('TEX.mbSide0 || TEX[bikeType') >= 0);
check('syncParkedVehicles uses mbSide0 first',
  mainSrc.indexOf("var tex = TEX.mbSide0 || TEX[bikeType + '_side'] || TEX.motorbike;") >= 0);

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
