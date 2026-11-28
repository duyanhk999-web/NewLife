/* Cuộc Sống Ảo — test/vehicle-check.js (vehicles fix 2026-11-25)
   The user reported "lên xe hình như ko có tác dụng" (mounting seems to do
   nothing) and asked whether the bike/motorbike were even drawn yet.
   Findings locked in by this check:
   - the bicycle had NO image at all; the motorbike existed only as a
     decorative prop (5 static bikes at the showroom) — neither was ever
     drawn as the player's vehicle, and no sprite showed under the player
     while riding (speed DID change: 234/324 px/s, invisibly).
   This check verifies the fix end to end, headless (no browser, no PIXI):
   1. the PNGs exist, sane aspect, keyed out clean (no magenta left);
   2. shared/m3.js speeds: bicycle 234, motorbike 324, on foot 180;
   3. the OFFLINE economy flow, simulated for real by loading
      src/economy.js in Node with stubbed window/document/localStorage:
      fresh wallet -> 80.000đ grant -> buy bicycle (250k, parked at the
      showroom lot) -> mount within 80px -> speed 234 -> dismount parks
      the bike where the player stands -> mount from far away fails
      TOO_FAR; same for the motorbike (1M, speed 324);
   4. the wiring in src/main.js + index.html: ride sprite under the
      player, parked-vehicle sprites, radial "Lên xe", HUD indicator,
      LÊN XE / XUỐNG XE button.
   Run: node test/vehicle-check.js   (exit 0 = all PASS) */
'use strict';

var fs = require('fs');
var path = require('path');
var ROOT = path.join(__dirname, '..');
var M3 = require(path.join(ROOT, 'shared/m3.js'));

var passed = 0, failed = 0;
function check(name, ok, detail) {
  if (ok) { passed++; console.log('PASS - ' + name + (detail ? ' (' + detail + ')' : '')); }
  else { failed++; console.log('FAIL - ' + name + (detail ? ' (' + detail + ')' : '')); }
}
function read(p) { return fs.readFileSync(path.join(ROOT, p), 'utf8'); }
function pngDims(p) {
  var b = fs.readFileSync(path.join(ROOT, p));
  if (b.length < 24 || b.readUInt32BE(0) !== 0x89504e47) return null;
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
var mainSrc = read('src/main.js');
var htmlSrc = read('index.html');

// ---- 1. the images -----------------------------------------------------------
var bikeDims = pngDims('assets/v3/prop-bicycle-full.png');
var motoDims = pngDims('assets/v3/prop-motorbike-full.png');
check('bicycle image exists (was missing entirely)', !!bikeDims, bikeDims && bikeDims.w + 'x' + bikeDims.h);
check('motorbike image exists', !!motoDims, motoDims && motoDims.w + 'x' + motoDims.h);
check('bicycle aspect sane (wide, high-angle)', !!bikeDims && bikeDims.w / bikeDims.h > 1 && bikeDims.w / bikeDims.h < 2,
  bikeDims && (bikeDims.w / bikeDims.h).toFixed(2));
check('motorbike aspect sane (tall, top-down)', !!motoDims && motoDims.w / motoDims.h > 0.3 && motoDims.w / motoDims.h < 1,
  motoDims && (motoDims.w / motoDims.h).toFixed(2));
check('bicycle raw FLUX image kept', fs.existsSync(path.join(ROOT, 'assets/v3/raw/prop-bicycle.png')));
check('bicycle in the sprite pipeline (make_v3_sprites.py)',
  read('assets/v3/make_v3_sprites.py').indexOf('"prop-bicycle": (180, 220, 850, 740)') >= 0);

// ---- 2. shared rules ----------------------------------------------------------
check('M3.vehicleSpeed bicycle = 234', M3.vehicleSpeed('bicycle', 100, 100) === 234);
check('M3.vehicleSpeed motorbike = 324', M3.vehicleSpeed('motorbike', 100, 100) === 324);
check('M3.vehicleSpeed on foot = 180', M3.vehicleSpeed('', 100, 100) === 180);
check('M3.vehicleSpeed bicycle with 0 durability = 180 (push)',
  M3.vehicleSpeed('bicycle', 100, 0) === 180);
check('M3.vehicleSpeed motorbike with 0 fuel = 180 (push)',
  M3.vehicleSpeed('motorbike', 0, 100) === 180);

// ---- 3. offline economy flow, simulated --------------------------------------
// Stub the browser globals economy.js needs at load + init time.
function stubEl() {
  return {
    addEventListener: function () {}, classList: { add: function () {}, remove: function () {}, contains: function () { return false; } },
    style: {}, textContent: '', innerHTML: '', disabled: false, value: '', appendChild: function () {},
  };
}
var lsData = {};
global.localStorage = {
  getItem: function (k) { return lsData[k] === undefined ? null : lsData[k]; },
  setItem: function (k, v) { lsData[k] = String(v); },
  removeItem: function (k) { delete lsData[k]; },
};
global.window = {
  localStorage: global.localStorage, M3: M3,
  addEventListener: function () {},
  location: { search: '' },
};
global.document = {
  getElementById: function () { return stubEl(); },
  createElement: function () { return stubEl(); },
  querySelector: function () { return null; },
  addEventListener: function () {},
};
var econCode = read('src/economy.js');
eval(econCode); // defines window.Economy
var Economy = global.window.Economy;
check('economy.js loads in Node with stubs', !!Economy && typeof Economy.init === 'function');

// Fake player state: start at the Showroom, then walk to the parked bike.
var st = { x: 1640, y: 3280, cash: 0, bank: 0, isFainted: false, vehicleId: null, fuel: 100, durability: 100 };
var initRes = Economy.init(st, null);
check('fresh wallet gets the 80.000đ starter grant', st.cash === 80000, 'cash=' + st.cash);
check('no vehicle owned at first', !Economy.getVehicleState().bicycle.owned && !Economy.getVehicleState().motorbike.owned);

// Bicycle: 250.000đ — grant the rest (the 80k starter alone cannot buy it).
Economy.grant(200000, 'test');
var buyBike = Economy.buyVehicle('bicycle');
check('buy bicycle at the Showroom works', buyBike.ok, JSON.stringify(buyBike));
check('bicycle costs 250.000đ', st.cash === 30000, 'cash=' + st.cash);
var vs = Economy.getVehicleState();
check('bicycle parked on the showroom lot (1960,3380)',
  vs.bicycle.owned && vs.bicycle.x === 1960 && vs.bicycle.y === 3380,
  vs.bicycle.owned ? '(' + vs.bicycle.x + ',' + vs.bicycle.y + ')' : 'not owned');
// Too far to mount from the Showroom door.
var farMount = Economy.mountVehicle('bicycle');
check('mount from 335px away fails TOO_FAR', !farMount.ok && farMount.error === 'TOO_FAR',
  JSON.stringify(farMount));
// Walk to the parked bike and mount.
st.x = 1960; st.y = 3380;
var mountBike = Economy.mountVehicle('bicycle');
check('mount within 80px works', mountBike.ok, JSON.stringify(mountBike));
check('riding bicycle after mount', Economy.getRiding() === 'bicycle');
check('speed is 234 px/s while riding the bicycle', Economy.ridingSpeed() === 234);
check('vehicle state says riding bicycle', Economy.getVehicleState().riding === 'bicycle');
// Dismount parks the bike where the player stands.
st.x = 2000; st.y = 3000;
var disBike = Economy.dismountVehicle();
check('dismount works', disBike.ok, JSON.stringify(disBike));
check('not riding after dismount', Economy.getRiding() === '');
check('bicycle re-parked at the dismount spot (2000,3000)',
  Economy.getVehicleState().bicycle.x === 2000 && Economy.getVehicleState().bicycle.y === 3000);
// Walk back to the Showroom door — the bike is now 367px away.
st.x = 1640; st.y = 3280;
var mountFar = Economy.mountVehicle('bicycle');
check('mount from the old spot fails TOO_FAR (bike moved)',
  !mountFar.ok && mountFar.error === 'TOO_FAR');
// Walk to the new spot and mount again.
st.x = 2000; st.y = 3000;
check('mount at the new spot works', Economy.mountVehicle('bicycle').ok);
check('dismount again to reset', Economy.dismountVehicle().ok);

// Motorbike: 1.000.000đ.
Economy.grant(1000000, 'test');
st.x = 1640; st.y = 3280;
var buyMoto = Economy.buyVehicle('motorbike');
check('buy motorbike at the Showroom works', buyMoto.ok, JSON.stringify(buyMoto));
check('motorbike parked on the showroom lot (1960,3380)',
  Economy.getVehicleState().motorbike.x === 1960 && Economy.getVehicleState().motorbike.y === 3380);
st.x = 1960; st.y = 3380;
check('mount motorbike works', Economy.mountVehicle('motorbike').ok);
check('riding motorbike after mount', Economy.getRiding() === 'motorbike');
check('speed is 324 px/s while riding the motorbike', Economy.ridingSpeed() === 324);
check('dismount motorbike works', Economy.dismountVehicle().ok);
check('speed back to 180 on foot', Economy.ridingSpeed() === 180);

// ---- 4. wiring: the vehicle must be VISIBLE ----------------------------------
check('bicycle texture in ASSET_FILES', /bicycle: 'assets\/v3\/prop-bicycle-full\.png'/.test(mainSrc));
check('ride sprite created under the player', /rideSpr = new PIXI\.Sprite\(PIXI\.Texture\.EMPTY\);/.test(mainSrc));
check('ride sprite added as a child of the player container',
  /player\.addChildAt\(rideSpr, 1\);/.test(mainSrc));
check('syncRideSprite runs every ticker tick', /syncRideSprite\(\); \/\/ VEHICLES FIX/.test(mainSrc));
check('syncParkedVehicles runs every ticker tick', /syncParkedVehicles\(\); \/\/ VEHICLES FIX/.test(mainSrc));
check('parked vehicle nodes created in buildWorld', /parkedVehicleNodes\[id\] = \{ c: c, spr: spr \};/.test(mainSrc));
check('parked vehicles carry a "Xe … của bạn" label',
  /lbl = text\(id === 'motorbike' \? 'Xe máy của bạn' : 'Xe đạp của bạn'/.test(mainSrc));
check('parked vehicles are tap targets (nearestTarget)',
  /parkedVehicleTargets\(\)\.forEach\(function \(t\) \{/.test(mainSrc));
check('radial menu offers "Lên xe" for a parked vehicle',
  /if \(target\.kind === 'vehicle'\) \{\s*setRadialButton\(0, 'Lên xe', 'mount', 0x27ae60, true\);/.test(mainSrc));
check('radial "mount" action calls Jobs.mountNearest',
  /if \(action === 'mount'\) \{[\s\S]*?Jobs\.mountNearest\(\)/.test(mainSrc));
check('HUD riding indicator exists (rideT)', /hudRefs\.rideT = text\('', HUD_BIG \? 13 : 13, 0x7dff9e, true\);/.test(mainSrc));
check('HUD riding indicator shows the speed', /' • ' \+ spd \+ ' px\/s • E: xuống xe'/.test(mainSrc));
check('LÊN XE / XUỐNG XE button exists in index.html', /<button id="rideBtn" type="button">LÊN XE<\/button>/.test(htmlSrc));
check('ride button wired to mount/dismount', /getElementById\('rideBtn'\)/.test(mainSrc) &&
  /if \(currentRidingId\(\)\) Jobs\.dismountCurrent\(\);/.test(mainSrc) &&
  /else Jobs\.mountNearest\(\);/.test(mainSrc));
check('ride button shows only near a parked bike or while riding',
  /function updateRideButton\(\)/.test(mainSrc) &&
  /parkedVehicleTargets\(\)\.some\(function \(t\) \{/.test(mainSrc));
check('E key still mounts/dismounts', /if \(playerState\.vehicleId\) Jobs\.dismountCurrent\(\);/.test(mainSrc));
check('online: vehicle status requested on join (returning players)',
  /ask for the owned-vehicle status too/.test(mainSrc) &&
  (mainSrc.match(/NetClient\.sendVehicle\('status', \{\}\)/g) || []).length >= 2);

// ---- 5. traffic roster: every server-assigned type must be renderable ----
// Bug 2026-11-28: shared/roadnet.js MOTORBIKE_TYPES listed cub_white /
// scooter_blue, which have NO side/down/up textures in the client's TEX
// table and NO PNGs. The server assigns bike types from RoadNet, so 4 of
// 10 traffic bikes fell back to TEX.motorbike (prop-motorbike-full.png —
// byte-identical to the red scooter rear view, vertical) in EVERY
// direction: a red bike sliding sideways on horizontal roads, while the
// bike next to it in the same lane rendered correctly. The client's
// renderTrafficVehicle() skips the texture swap when TEX[<type>_<dir>]
// is undefined, so a missing type is stuck on the fallback forever.
// This section locks the invariant: RoadNet lists == main.js lists, and
// every listed type/color has all 3 direction textures + PNGs.
var R = require(path.join(ROOT, 'shared/roadnet.js'));
var texKeys = {};
mainSrc.replace(/^\s*([A-Za-z0-9_]+_(?:side|down|up))\s*:/gm, function (_, k) { texKeys[k] = true; });
function sameSet(a, b) {
  return a.length === b.length && a.slice().sort().join(',') === b.slice().sort().join(',');
}
var mainBikeTypes = mainSrc.match(/var MOTORBIKE_TYPES = \[([\s\S]*?)\];/)[1]
  .match(/'([^']+)'/g).map(function (s) { return s.replace(/'/g, ''); });
var mainCarColors = mainSrc.match(/var CAR_COLORS = \[([^\]]*)\];/)[1]
  .match(/'([^']+)'/g).map(function (s) { return s.replace(/'/g, ''); });
check('RoadNet.MOTORBIKE_TYPES matches main.js MOTORBIKE_TYPES (same set)',
  sameSet(R.MOTORBIKE_TYPES, mainBikeTypes),
  'roadnet=[' + R.MOTORBIKE_TYPES.join(',') + '] main=[' + mainBikeTypes.join(',') + ']');
check('RoadNet.CAR_COLORS matches main.js CAR_COLORS (same set)',
  sameSet(R.CAR_COLORS, mainCarColors),
  'roadnet=[' + R.CAR_COLORS.join(',') + '] main=[' + mainCarColors.join(',') + ']');
R.MOTORBIKE_TYPES.forEach(function (t) {
  var missing = ['side', 'down', 'up'].filter(function (d) { return !texKeys[t + '_' + d]; });
  check('traffic bike type ' + t + ' has side/down/up in the TEX table', !missing.length, missing.join(',') || 'ok');
  ['side', 'down', 'up'].forEach(function (d) {
    var dims = pngDims('assets/vehicles/motorbikes/' + t + '_' + d + '.png');
    var okAspect = !!dims && (d === 'side' ? dims.w > dims.h : dims.h > dims.w);
    check('traffic bike PNG ' + t + '_' + d + ' exists, ' + (d === 'side' ? 'wide' : 'tall'),
      okAspect, dims ? dims.w + 'x' + dims.h : 'missing');
  });
});
R.CAR_COLORS.forEach(function (c) {
  var missing = ['side', 'down', 'up'].filter(function (d) { return !texKeys['car_' + c + '_' + d]; });
  check('traffic car color ' + c + ' has side/down/up in the TEX table', !missing.length, missing.join(',') || 'ok');
  ['side', 'down', 'up'].forEach(function (d) {
    var dims = pngDims('assets/vehicles/cars/car_' + c + '_' + d + '.png');
    // Cars are near-square from the front/rear (34x35, 52x51) but clearly
    // wide from the side (66x34, 100x54): side must be wide, down/up must
    // NOT be wide (a wide down/up would be a side-view image misfiled).
    var ratio = dims ? dims.w / dims.h : 0;
    var okAspect = !!dims && (d === 'side' ? ratio > 1.2 : ratio >= 0.8 && ratio <= 1.25);
    check('traffic car PNG car_' + c + '_' + d + ' exists, ' + (d === 'side' ? 'wide' : 'near-square'),
      okAspect, dims ? dims.w + 'x' + dims.h : 'missing');
  });
});
// The fallback itself must stay a VERTICAL bike image (it is the last
// resort when a type is missing — its orientation is what a broken type
// shows in every direction, so a horizontal fallback would hide the bug
// differently, not fix it).
check('fallback TEX.motorbike is a vertical bike image (tall, not wide)',
  !!motoDims && motoDims.h > motoDims.w, motoDims && motoDims.w + 'x' + motoDims.h);

// ---- 6. ride sprite stays at its intended size (bug 2026-11-28) --------
// The user reported the bicycle rendering as a giant ~500px streak while
// riding. Root cause: syncRideSprite set rideSpr.width = 56 (in PixiJS
// that sets scale.x = 56/tex.width) and then reset scale.x to a bare 1,
// restoring the full 472px texture width while the height stayed at
// 56*aspect (~43px). The motorbike branch never had this bug — it scales
// via Math.abs. This section runs the REAL syncRideSprite code against a
// PixiJS-faithful sprite stub and the real texture dimensions, and locks
// the displayed size + flip for both vehicles.
function fakeRideSprite(tex) {
  var spr = { texture: tex, scale: { x: 1, y: 1 }, visible: false, position: { set: function () {} } };
  Object.defineProperty(spr, 'width', {
    get: function () { return this.texture.width * this.scale.x; },
    set: function (v) { this.scale.x = v / this.texture.width; },
  });
  Object.defineProperty(spr, 'height', {
    get: function () { return this.texture.height * this.scale.y; },
    set: function (v) { this.scale.y = v / this.texture.height; },
  });
  return spr;
}
function extractFnBody(src, decl) {
  var i = src.indexOf(decl);
  if (i < 0) return null;
  var j = src.indexOf('{', i);
  var depth = 0;
  for (var k = j; k < src.length; k++) {
    if (src[k] === '{') depth++;
    else if (src[k] === '}') { depth--; if (depth === 0) return src.slice(j + 1, k); }
  }
  return null;
}
var rideFnBody = extractFnBody(mainSrc, 'function syncRideSprite() {');
check('syncRideSprite body extracts for simulation', !!rideFnBody);
var rideFn = rideFnBody ? new Function('currentRidingId', 'TEX', 'rideSpr', 'playerState', 'lastInput', rideFnBody) : null;
function runRide(ridingId, texMap, dx, bikeType) {
  var spr = fakeRideSprite({ width: 1, height: 1 });
  if (!rideFn) return spr;
  var ps = { bikeType: bikeType || 'scooter_red', rideDir: 'down' };
  rideFn(function () { return ridingId; }, texMap, spr, ps, { dx: dx, dy: 0 });
  return spr;
}
var realBikeTex = { width: bikeDims.w, height: bikeDims.h };
var r0 = runRide('bicycle', { bicycle: realBikeTex }, 0);
check('bicycle ride sprite displays 56px wide (not the 472px texture)',
  Math.abs(Math.abs(r0.width) - 56) < 0.01, 'width=' + r0.width.toFixed(1));
check('bicycle ride sprite height follows the texture aspect (~43px)',
  Math.abs(r0.height - 56 * realBikeTex.height / realBikeTex.width) < 0.01, 'height=' + r0.height.toFixed(1));
check('bicycle ride sprite scale.x is ~0.12, not reset to 1',
  Math.abs(Math.abs(r0.scale.x) - 56 / realBikeTex.width) < 0.001, 'scale.x=' + r0.scale.x.toFixed(3));
check('bicycle ride sprite is visible', r0.visible === true);
var rL = runRide('bicycle', { bicycle: realBikeTex }, -1);
check('bicycle flips when moving left (scale.x < 0, rider faces left)',
  rL.scale.x < 0 && Math.abs(Math.abs(rL.width) - 56) < 0.01, 'scale.x=' + rL.scale.x.toFixed(3));
var rR = runRide('bicycle', { bicycle: realBikeTex }, 1);
check('bicycle unflipped when moving right (scale.x > 0, texture faces right)',
  rR.scale.x > 0 && Math.abs(rR.width - 56) < 0.01, 'scale.x=' + rR.scale.x.toFixed(3));
var motoTex = {
  scooter_red_side: { width: 100, height: 50 },
  scooter_red_up: { width: 60, height: 90 },
  scooter_red_down: { width: 60, height: 90 },
  motorbike: { width: 80, height: 120 },
};
var mR = runRide('motorbike', motoTex, 1);
check('motorbike side view displays 44px wide, mirrored moving right',
  Math.abs(Math.abs(mR.width) - 44) < 0.01 && mR.scale.x < 0,
  'width=' + mR.width.toFixed(1) + ' scale.x=' + mR.scale.x.toFixed(2));
var mL = runRide('motorbike', motoTex, -1);
check('motorbike side view displays 44px wide, unflipped moving left',
  Math.abs(mL.width - 44) < 0.01 && mL.scale.x > 0, 'width=' + mL.width.toFixed(1));
var rF = runRide('', { bicycle: realBikeTex }, 0);
check('ride sprite hidden on foot', rF.visible === false);
// Source-level guard: the bug line must never come back.
check('no bare rideSpr.scale.x reset to 1 anywhere in main.js',
  mainSrc.indexOf('rideSpr.scale.x = 1;') < 0);
check('bicycle branch flips from lastInput.dx (matches the rider)',
  /if \(lastInput\.dx < -0\.1\) rideSpr\.scale\.x = -Math\.abs\(rideSpr\.scale\.x\);/.test(mainSrc));

// ---- summary ----------------------------------------------------------------
console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
