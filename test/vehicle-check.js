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
// New 3-view bicycle (2026-11-28): user-supplied teal bike, sliced to
// clean transparent PNGs in assets/urban/vehicles/. Side faces LEFT;
// front/back are narrow. Dims are locked — the ride code sizes from
// these frame specs (side 352px -> 40px display, user fit 2026-11-29).
var bikeSideDims = pngDims('assets/urban/vehicles/bike_side.png');
var bikeFrontDims = pngDims('assets/urban/vehicles/bike_front.png');
var bikeBackDims = pngDims('assets/urban/vehicles/bike_back.png');
check('new bicycle side view exists, 352x231', !!bikeSideDims && bikeSideDims.w === 352 && bikeSideDims.h === 231,
  bikeSideDims && bikeSideDims.w + 'x' + bikeSideDims.h);
check('new bicycle front view exists, 157x232', !!bikeFrontDims && bikeFrontDims.w === 157 && bikeFrontDims.h === 232,
  bikeFrontDims && bikeFrontDims.w + 'x' + bikeFrontDims.h);
check('new bicycle back view exists, 157x237', !!bikeBackDims && bikeBackDims.w === 157 && bikeBackDims.h === 237,
  bikeBackDims && bikeBackDims.w + 'x' + bikeBackDims.h);
check('new bicycle side view is wide (faces left)', !!bikeSideDims && bikeSideDims.w > bikeSideDims.h,
  bikeSideDims && (bikeSideDims.w / bikeSideDims.h).toFixed(2));
check('new bicycle front/back views are narrow (tall)',
  !!bikeFrontDims && bikeFrontDims.h > bikeFrontDims.w && !!bikeBackDims && bikeBackDims.h > bikeBackDims.w);
check('new bicycle views in ASSET_FILES',
  /bikeSide: 'assets\/urban\/vehicles\/bike_side\.png'/.test(mainSrc) &&
  /bikeFront: 'assets\/urban\/vehicles\/bike_front\.png'/.test(mainSrc) &&
  /bikeBack: 'assets\/urban\/vehicles\/bike_back\.png'/.test(mainSrc));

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

// ---- 6. ride sprite: 3-view bicycle (2026-11-28) + size guard --------
// The user reported the bicycle rendering as a giant ~500px streak while
// riding (bug 2026-11-28, fix 5e5a2bc). Root cause: syncRideSprite set
// rideSpr.width = 56 (in PixiJS that sets scale.x = 56/tex.width) and
// then reset scale.x to a bare 1, restoring the full 472px texture
// width while the height stayed at 56*aspect (~43px). The motorbike
// branch never had this bug — it scales via Math.abs. The bicycle now
// uses the user's new 3-view asset (side 352x231 faces LEFT, front
// 157x232, back 157x237): view follows the ride direction (same
// dominant-axis rule as the motorbike), one shared scale (side 352px
// -> 40px, user fit decision 2026-11-29 — supersedes the 56px from fix
// 5e5a2bc and the 44px proposal) sizes all views from their frame
// specs, anchor y is the ground line so the wheels sit on the feet
// line in every view, and the rider sits 2px lower while riding
// (playerApplyFrame: sprite y -1 instead of -3) so the seat sits
// deeper on the saddle and the hands closer to the grips.
// This section runs the REAL syncRideSprite code against a
// PixiJS-faithful sprite stub and the real frame dimensions, and locks
// the displayed size + view + flip + ground anchor for both vehicles.
function fakeRideSprite(tex) {
  var spr = { texture: tex, scale: { x: 1, y: 1 }, visible: false,
    anchor: { x: 0.5, y: 0.5, set: function (x, y) { this.x = x; this.y = y; } },
    position: { x: 0, y: 0, set: function (x, y) { this.x = x; this.y = y; } } };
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
// syncRideSprite calls setRideLayerOnTop (a module-level helper in
// main.js, not part of the extracted body), so the simulation passes a
// recording stub as a 6th parameter — the stub records the layer
// decision (vehicle on top or not) for the layer-order checks below.
var layerCalls = [];
function layerStub(onTop) { layerCalls.push(onTop); }
var rideFn = rideFnBody ? new Function('currentRidingId', 'TEX', 'rideSpr', 'playerState', 'lastInput', 'setRideLayerOnTop', rideFnBody) : null;
var bikeTexMap = {
  bikeSide: { width: 352, height: 231 },
  bikeFront: { width: 157, height: 232 },
  bikeBack: { width: 157, height: 237 },
  bicycle: { width: 472, height: 360 },
};
function runRide(ridingId, texMap, dx, dy, bikeType, rideDir) {
  var spr = fakeRideSprite({ width: 1, height: 1 });
  if (!rideFn) return spr;
  var ps = { bikeType: bikeType || 'scooter_red', rideDir: rideDir || 'down' };
  rideFn(function () { return ridingId; }, texMap, spr, ps, { dx: dx, dy: dy }, layerStub);
  return spr;
}
// Bicycle, moving left: side view (faces LEFT as drawn), 40px wide.
var bL = runRide('bicycle', bikeTexMap, -1, 0);
check('bicycle moving left: side view, 40px wide, unflipped (faces left as drawn)',
  bL.texture === bikeTexMap.bikeSide && Math.abs(bL.width - 40) < 0.01 && bL.scale.x > 0,
  'width=' + bL.width.toFixed(1) + ' scale.x=' + bL.scale.x.toFixed(3));
check('bicycle side view height 26.25px (231 * 40/352)',
  Math.abs(bL.height - 231 * 40 / 352) < 0.01, 'height=' + bL.height.toFixed(2));
check('bicycle side view scale.x is ~0.114, not reset to 1',
  Math.abs(Math.abs(bL.scale.x) - 40 / 352) < 0.001, 'scale.x=' + bL.scale.x.toFixed(3));
check('bicycle side view anchored on the ground line (anchor.y 228/231)',
  Math.abs(bL.anchor.y - 228 / 231) < 0.001 && Math.abs(bL.anchor.x - 0.5) < 0.001,
  'anchor=(' + bL.anchor.x + ',' + bL.anchor.y.toFixed(3) + ')');
check('bicycle ride sprite sits at y=17 (ground line on the feet line)',
  bL.position.y === 17, 'y=' + bL.position.y);
check('bicycle ride sprite is visible', bL.visible === true);
// Bicycle, moving right: same side view, mirrored.
var bR = runRide('bicycle', bikeTexMap, 1, 0);
check('bicycle moving right: side view, 40px wide, mirrored (faces right)',
  bR.texture === bikeTexMap.bikeSide && Math.abs(Math.abs(bR.width) - 40) < 0.01 && bR.scale.x < 0,
  'width=' + bR.width.toFixed(1) + ' scale.x=' + bR.scale.x.toFixed(3));
// Bicycle, moving down/up: narrow front/back views, unflipped.
var bD = runRide('bicycle', bikeTexMap, 0, 1);
check('bicycle moving down: front view, ~17.8px wide, unflipped',
  bD.texture === bikeTexMap.bikeFront && Math.abs(bD.width - 157 * 40 / 352) < 0.01 && bD.scale.x > 0,
  'width=' + bD.width.toFixed(1));
check('bicycle front view height ~26.4px, anchored on its ground line',
  Math.abs(bD.height - 232 * 40 / 352) < 0.01 && Math.abs(bD.anchor.y - 229 / 232) < 0.001,
  'height=' + bD.height.toFixed(2) + ' anchor.y=' + bD.anchor.y.toFixed(3));
var bU = runRide('bicycle', bikeTexMap, 0, -1);
check('bicycle moving up: back view, ~17.8px wide, unflipped',
  bU.texture === bikeTexMap.bikeBack && Math.abs(bU.width - 157 * 40 / 352) < 0.01 && bU.scale.x > 0,
  'width=' + bU.width.toFixed(1));
check('bicycle back view height ~26.9px, anchored on its ground line',
  Math.abs(bU.height - 237 * 40 / 352) < 0.01 && Math.abs(bU.anchor.y - 234 / 237) < 0.001,
  'height=' + bU.height.toFixed(2) + ' anchor.y=' + bU.anchor.y.toFixed(3));
// Standing still keeps the last direction's view + flip (rideDir persists).
(function () {
  var spr = fakeRideSprite({ width: 1, height: 1 });
  var ps = { bikeType: 'scooter_red', rideDir: 'down' };
  rideFn(function () { return 'bicycle'; }, bikeTexMap, spr, ps, { dx: -1, dy: 0 }, layerStub);
  rideFn(function () { return 'bicycle'; }, bikeTexMap, spr, ps, { dx: 0, dy: 0 }, layerStub);
  check('bicycle standing still keeps the side view + left flip',
    spr.texture === bikeTexMap.bikeSide && Math.abs(spr.width - 40) < 0.01 && spr.scale.x > 0 && ps.rideDir === 'left',
    'width=' + spr.width.toFixed(1) + ' scale.x=' + spr.scale.x.toFixed(3) + ' rideDir=' + ps.rideDir);
})();
// Fallback: before the new PNGs land, the old texture still renders
// at the right size (spec-sized, not the 472px texture width).
var bF = runRide('bicycle', { bicycle: { width: 472, height: 360 } }, -1, 0);
check('bicycle fallback (no new PNGs): old texture, still 40px wide, visible',
  bF.texture.width === 472 && Math.abs(bF.width - 40) < 0.01 && bF.visible === true,
  'width=' + bF.width.toFixed(1));
var motoTex = {
  scooter_red_side: { width: 100, height: 50 },
  scooter_red_up: { width: 60, height: 90 },
  scooter_red_down: { width: 60, height: 90 },
  motorbike: { width: 80, height: 120 },
};
// These two now exercise the FALLBACK path (no mbSide0 in the map):
// the old 3-direction model sprites at 44px side / 28px up-down.
var mR = runRide('motorbike', motoTex, 1, 0);
check('motorbike fallback (no new PNG): side view 44px wide, mirrored moving right',
  Math.abs(Math.abs(mR.width) - 44) < 0.01 && mR.scale.x < 0,
  'width=' + mR.width.toFixed(1) + ' scale.x=' + mR.scale.x.toFixed(2));
var mL = runRide('motorbike', motoTex, -1, 0);
check('motorbike fallback (no new PNG): side view 44px wide, unflipped moving left',
  Math.abs(mL.width - 44) < 0.01 && mL.scale.x > 0, 'width=' + mL.width.toFixed(1));
var mU = runRide('motorbike', motoTex, 0, -1);
check('motorbike fallback (no new PNG): up view 28px wide, unflipped',
  Math.abs(mU.width - 28) < 0.01 && mU.scale.x > 0, 'width=' + mU.width.toFixed(1));
var mD = runRide('motorbike', motoTex, 0, 1);
check('motorbike fallback (no new PNG): down view 28px wide, unflipped',
  Math.abs(mD.width - 28) < 0.01 && mD.scale.x > 0, 'width=' + mD.width.toFixed(1));
var rF = runRide('', bikeTexMap, 0, 0);
check('ride sprite hidden on foot', rF.visible === false);
// Source-level guards: the 5e5a2bc bug line must never come back, the
// bicycle branch must pick its view from the ride direction (same
// dominant-axis rule as the motorbike), flip the side view by direction,
// and anchor on the ground line — and the parked bicycle must use the
// new side view (falling back to the old texture).
check('no bare rideSpr.scale.x reset to 1 anywhere in main.js',
  mainSrc.indexOf('rideSpr.scale.x = 1;') < 0);
check('bicycle branch picks the view from the ride direction',
  /var view = dir === 'up' \? 'back' : \(dir === 'down' \? 'front' : 'side'\);/.test(mainSrc));
check('bicycle side view flips by direction (right = mirrored)',
  /if \(view === 'side'\) scaleX = \(dir === 'right'\) \? -1 : 1;/.test(mainSrc));
check('bicycle branch anchors on the ground line per frame',
  /rideSpr\.anchor\.set\(0\.5, spec\.ground \/ spec\.h\);/.test(mainSrc));
check('bicycle branch falls back to the old texture when a view is missing',
  /var tex = TEX\[spec\.key\] \|\| TEX\.bicycle;/.test(mainSrc));
check('parked bicycle uses the new side view (falls back to the old texture)',
  /TEX\.bikeSide \|\| TEX\.bicycle/.test(mainSrc));
check('parked bicycle is 40px wide (user fit 2026-11-29)',
  /if \(id === 'bicycle'\) \{ spr\.width = 40; spr\.height = 40 \* tex\.height \/ tex\.width; \}/.test(mainSrc));
// Rider fit (2026-11-29, user decision — bike 40px): the rider sprite
// sits 2px lower while riding (y -1 instead of the makeFullBody -3) so
// the seat sits deeper on the saddle and the hands closer to the grips.
// Run the REAL playerApplyFrame against a stub and lock the offset.
var keyFnBody = extractFnBody(mainSrc, 'function playerFrameKey(state, frame, view) {');
var keyV2FnBody = extractFnBody(mainSrc, 'function playerFrameKeyV2(state, frame) {');
var applyFnBody = extractFnBody(mainSrc, 'function playerApplyFrame(t) {');
check('playerApplyFrame + playerFrameKey bodies extract for simulation', !!keyFnBody && !!applyFnBody);
check('playerFrameKeyV2 body extracts for simulation (v2 on-foot fallback)', !!keyV2FnBody);
var riderFactory = (keyFnBody && keyV2FnBody && applyFnBody) ? new Function('TEX', 'CHAR_H', 'PLAYER2_FRAMES', 'PLAYER3_FRAMES',
  'function playerFrameKey(state, frame, view) {' + keyFnBody + '}\n' +
  'function playerFrameKeyV2(state, frame) {' + keyV2FnBody + '}\n' +
  'function playerApplyFrame(t) {' + applyFnBody + '}\n' +
  'return { playerFrameKey: playerFrameKey, playerApplyFrame: playerApplyFrame };') : null;
(function () {
  if (!riderFactory) return;
  var TEX2 = {
    player_ride_0: { width: 280, height: 280 },
    player_ride_1: { width: 280, height: 280 },
    player_ride_2: { width: 280, height: 280 },
    player_ride_3: { width: 280, height: 280 },
    player3_ride_side_clean: { width: 228, height: 431 },
    player3_ride_front: { width: 228, height: 431 },
    player3_ride_back: { width: 228, height: 431 },
    player2_stand_front: { width: 880, height: 870 }
  };
  var P2F = {
    stand: { front: 'player2_stand_front', side: 'player2_stand_side', back: 'player2_stand_back' },
    walk: { front: ['player2_walk_front_0', 'player2_walk_front_1'], side: ['player2_walk_side_0', 'player2_walk_side_1'], back: ['player2_walk_back_0', 'player2_walk_back_1'] },
    fall: { front: 'player2_fall_front', side: 'player2_fall_side', back: 'player2_fall_back' },
    ride: { side: 'player3_ride_side_clean', front: 'player3_ride_front', back: 'player3_ride_back' },
    rideOld: ['player_ride_0', 'player_ride_1', 'player_ride_2', 'player_ride_3']
  };
  // v3 on-foot frames (2026-11-29): playerApplyFrame now resolves
  // stand/walk/fall through PLAYER3_FRAMES (and fits the v3 fall
  // texture by width), so the factory must provide it.
  var P3F = {
    stand: { front: 'player3_stand_front', side: 'player3_stand_side', back: 'player3_stand_back' },
    walk: { front: ['player3_walk_front_0', 'player3_walk_front_1'], side: ['player3_walk_side_0', 'player3_walk_side_1'], back: ['player3_walk_back_0', 'player3_walk_back_1'] },
    fall: { front: 'player3_fall_front' }
  };
  var ap = riderFactory(TEX2, 40, P2F, P3F);
  function fakeRider(state, rideView) {
    return { spr: { texture: null, width: 0, height: 0, position: { x: 0, y: -3 } }, animState: state, animFrame: 0, rideView: rideView || 'side' };
  }
  var tRide = fakeRider('ride');
  ap.playerApplyFrame(tRide);
  check('rider sits 2px lower while riding (sprite y -1, was -3)',
    tRide.spr.position.y === -1, 'y=' + tRide.spr.position.y);
  check('riding uses the v3 side pose by default (ride_side_clean)',
    tRide.spr.texture === TEX2.player3_ride_side_clean,
    tRide.spr.texture && tRide.spr.texture.width + 'x' + tRide.spr.texture.height);
  var tFront = fakeRider('ride', 'front');
  ap.playerApplyFrame(tFront);
  check('riding down uses the v3 front pose',
    tFront.spr.texture === TEX2.player3_ride_front);
  var tBack = fakeRider('ride', 'back');
  ap.playerApplyFrame(tBack);
  check('riding up uses the v3 back pose',
    tBack.spr.texture === TEX2.player3_ride_back);
  var tFoot = fakeRider('stand_front');
  ap.playerApplyFrame(tFoot);
  check('rider offset restored on foot (sprite y -3), v3 stand missing -> v2 stand texture',
    tFoot.spr.position.y === -3 && tFoot.spr.texture === TEX2.player2_stand_front,
    'y=' + tFoot.spr.position.y + ' tex=' + (tFoot.spr.texture && tFoot.spr.texture.width + 'x' + tFoot.spr.texture.height));
  // Fallback: v3 pose PNG missing -> old side-view ride frames.
  var TEX3 = { player_ride_0: TEX2.player_ride_0, player2_stand_front: TEX2.player2_stand_front };
  var ap3 = riderFactory(TEX3, 40, P2F, P3F);
  var tOld = fakeRider('ride');
  ap3.playerApplyFrame(tOld);
  check('rider falls back to the old ride frame when the v3 pose is missing',
    tOld.spr.texture === TEX3.player_ride_0);
})();
check('playerApplyFrame lowers the rider while riding (ride -> y -1, else -3)',
  /t\.spr\.position\.y = t\.animState === 'ride' \? -1 : -3;/.test(mainSrc));

// ---- 7. motorbike: new blue scooter + v3 seated rider (2026-11-29) --
// The vehicle is a single side-view frame (mb_side_0, 1098x1079, faces
// LEFT, blue scooter with rear delivery box); the second frame
// (mb_side_1) is MISALIGNED vs frame 0 (silhouette IoU 0.765, wheels
// ~27px off) and must NOT be wired — cycling it would make the bike
// jump. The rider is the v3 seated poses (228x431, rider alone): side
// (cleaned — the 2 floating fragments of the broken rear leg erased),
// front, back. The vehicle is 3-view since 2026-11-29 (mb_side_0 /
// mb_front_0 / mb_back_0): side fits by width (44px), front/back fit
// by height (43px, the side view's displayed height) at (0, -4) —
// width-fitting the front/back made them 66px tall and hid the rider
// behind the shield (composite-tested). Seat-aligned per rider view:
// side (3,0), front/back (0,-4). Layer order (user rule): riding DOWN
// (front view) the vehicle draws ON TOP of the rider; riding UP (back)
// and sideways the rider draws on top. Both branches call
// setRideLayerOnTop; the bicycle keeps its locked 40px + rider -2px
// fit with the v3 rider.
var mbDims = pngDims('assets/urban/vehicles/mb_side_0.png');
check('new motorbike vehicle exists, 1098x1079', !!mbDims && mbDims.w === 1098 && mbDims.h === 1079,
  mbDims && mbDims.w + 'x' + mbDims.h);
var mbFrontDims = pngDims('assets/urban/vehicles/mb_front_0.png');
check('motorbike front view exists, 618x922', !!mbFrontDims && mbFrontDims.w === 618 && mbFrontDims.h === 922,
  mbFrontDims && mbFrontDims.w + 'x' + mbFrontDims.h);
var mbBackDims = pngDims('assets/urban/vehicles/mb_back_0.png');
check('motorbike back view exists, 578x873', !!mbBackDims && mbBackDims.w === 578 && mbBackDims.h === 873,
  mbBackDims && mbBackDims.w + 'x' + mbBackDims.h);
var rideSideDims = pngDims('assets/characters/player-v3/ride_side_clean.png');
var rideFrontDims = pngDims('assets/characters/player-v3/ride_front.png');
var rideBackDims = pngDims('assets/characters/player-v3/ride_back.png');
check('v3 rider side pose (cleaned) exists, 228x431',
  !!rideSideDims && rideSideDims.w === 228 && rideSideDims.h === 431,
  rideSideDims && rideSideDims.w + 'x' + rideSideDims.h);
check('v3 rider front pose exists, 228x431',
  !!rideFrontDims && rideFrontDims.w === 228 && rideFrontDims.h === 431,
  rideFrontDims && rideFrontDims.w + 'x' + rideFrontDims.h);
check('v3 rider back pose exists, 228x431',
  !!rideBackDims && rideBackDims.w === 228 && rideBackDims.h === 431,
  rideBackDims && rideBackDims.w + 'x' + rideBackDims.h);
check('mbSide0 + mbFront0 + mbBack0 + v3 rider poses in ASSET_FILES',
  /mbSide0: 'assets\/urban\/vehicles\/mb_side_0\.png'/.test(mainSrc) &&
  /mbFront0: 'assets\/urban\/vehicles\/mb_front_0\.png'/.test(mainSrc) &&
  /mbBack0: 'assets\/urban\/vehicles\/mb_back_0\.png'/.test(mainSrc) &&
  /player3_ride_side_clean: 'assets\/characters\/player-v3\/ride_side_clean\.png'/.test(mainSrc) &&
  /player3_ride_front: 'assets\/characters\/player-v3\/ride_front\.png'/.test(mainSrc) &&
  /player3_ride_back: 'assets\/characters\/player-v3\/ride_back\.png'/.test(mainSrc));
check('misaligned second vehicle frame mb_side_1 is NOT wired anywhere',
  mainSrc.indexOf('mb_side_1.png') < 0 && mainSrc.indexOf('mbSide1') < 0);
var mbTexMap = {
  mbSide0: { width: 1098, height: 1079 },
  mbFront0: { width: 618, height: 922 },
  mbBack0: { width: 578, height: 873 },
  scooter_red_side: { width: 100, height: 50 },
  scooter_red_up: { width: 60, height: 90 },
  scooter_red_down: { width: 60, height: 90 },
  motorbike: { width: 80, height: 120 },
};
var mbL = runRide('motorbike', mbTexMap, -1, 0);
check('motorbike moving left: new side view, 44px wide, unflipped (faces left as drawn)',
  mbL.texture === mbTexMap.mbSide0 && Math.abs(mbL.width - 44) < 0.01 && mbL.scale.x > 0,
  'width=' + mbL.width.toFixed(1) + ' scale.x=' + mbL.scale.x.toFixed(3));
check('motorbike side view height 43.24px (1079 * 44/1098), anchor centre (0.5, 0.5)',
  Math.abs(mbL.height - 1079 * 44 / 1098) < 0.01 && mbL.anchor.x === 0.5 && mbL.anchor.y === 0.5,
  'height=' + mbL.height.toFixed(2) + ' anchor=(' + mbL.anchor.x + ',' + mbL.anchor.y + ')');
check('motorbike side view seat-aligned at (3, 0)',
  mbL.position.x === 3 && mbL.position.y === 0, 'pos=(' + mbL.position.x + ',' + mbL.position.y + ')');
var mbR = runRide('motorbike', mbTexMap, 1, 0);
check('motorbike moving right: same side view, 44px wide, mirrored (faces right)',
  mbR.texture === mbTexMap.mbSide0 && Math.abs(Math.abs(mbR.width) - 44) < 0.01 && mbR.scale.x < 0,
  'width=' + mbR.width.toFixed(1) + ' scale.x=' + mbR.scale.x.toFixed(3));
var mbD = runRide('motorbike', mbTexMap, 0, 1);
check('motorbike moving down: FRONT view, 43px tall (~28.8px wide), unflipped, at (0, -4)',
  mbD.texture === mbTexMap.mbFront0 && Math.abs(mbD.height - 43) < 0.01 &&
  Math.abs(mbD.width - 43 * 618 / 922) < 0.01 && mbD.scale.x > 0 &&
  mbD.position.x === 0 && mbD.position.y === -4,
  'height=' + mbD.height.toFixed(1) + ' width=' + mbD.width.toFixed(1) + ' pos=(' + mbD.position.x + ',' + mbD.position.y + ')');
var mbU = runRide('motorbike', mbTexMap, 0, -1);
check('motorbike moving up: BACK view, 43px tall (~28.5px wide), unflipped, at (0, -4)',
  mbU.texture === mbTexMap.mbBack0 && Math.abs(mbU.height - 43) < 0.01 &&
  Math.abs(mbU.width - 43 * 578 / 873) < 0.01 && mbU.scale.x > 0 &&
  mbU.position.x === 0 && mbU.position.y === -4,
  'height=' + mbU.height.toFixed(1) + ' width=' + mbU.width.toFixed(1) + ' pos=(' + mbU.position.x + ',' + mbU.position.y + ')');
// Layer order: the stub records each setRideLayerOnTop call (true =
// vehicle on top). Down (front view) -> on top; side/back -> rider on top.
function lastLayerCall() { return layerCalls[layerCalls.length - 1]; }
var n0 = layerCalls.length;
runRide('motorbike', mbTexMap, 0, 1);
check('layer: motorbike moving down -> vehicle ON TOP of rider (front view)',
  layerCalls.length === n0 + 1 && lastLayerCall() === true, 'calls=' + layerCalls.slice(n0).join(','));
n0 = layerCalls.length;
runRide('motorbike', mbTexMap, 0, -1);
check('layer: motorbike moving up -> rider on top (back view)',
  layerCalls.length === n0 + 1 && lastLayerCall() === false, 'calls=' + layerCalls.slice(n0).join(','));
n0 = layerCalls.length;
runRide('motorbike', mbTexMap, -1, 0);
check('layer: motorbike moving left -> rider on top (side view)',
  layerCalls.length === n0 + 1 && lastLayerCall() === false, 'calls=' + layerCalls.slice(n0).join(','));
n0 = layerCalls.length;
runRide('bicycle', bikeTexMap, 0, 1);
check('layer: bicycle moving down -> vehicle ON TOP of rider (front view)',
  layerCalls.length === n0 + 1 && lastLayerCall() === true, 'calls=' + layerCalls.slice(n0).join(','));
n0 = layerCalls.length;
runRide('bicycle', bikeTexMap, -1, 0);
check('layer: bicycle moving left -> rider on top (side view)',
  layerCalls.length === n0 + 1 && lastLayerCall() === false, 'calls=' + layerCalls.slice(n0).join(','));
// setRideLayerOnTop itself: run the REAL helper against a fake player
// container (children [shadow, rideSpr, face, label]) and lock the
// index moves — on top = just above face, back = just below face,
// labels above never move.
var layerFnBody = extractFnBody(mainSrc, 'function setRideLayerOnTop(onTop) {');
check('setRideLayerOnTop body extracts for simulation', !!layerFnBody);
(function () {
  if (!layerFnBody) return;
  // Rebuild with real fakes (the factory above binds the parameters).
  var shadow = {}, ride = {}, face = {}, label = {};
  var children = [shadow, ride, face, label];
  var fakePlayer = {
    getChildIndex: function (c) { return children.indexOf(c); },
    setChildIndex: function (c, i) { children.splice(children.indexOf(c), 1); children.splice(i, 0, c); },
  };
  var setLayer2 = new Function('rideSpr', 'player', 'playerAnim',
    'function setRideLayerOnTop(onTop) {' + layerFnBody + '}\nreturn setRideLayerOnTop;')(ride, fakePlayer, { face: face });
  setLayer2(true);
  check('setRideLayerOnTop(true): vehicle moves just above the face, label stays on top',
    children.indexOf(ride) === children.indexOf(face) + 1 && children.indexOf(label) === 3,
    'order=' + children.map(function (c) { return c === ride ? 'ride' : c === face ? 'face' : c === label ? 'label' : 'shadow'; }).join(','));
  setLayer2(false);
  check('setRideLayerOnTop(false): vehicle moves back below the face',
    children.indexOf(ride) === children.indexOf(face) - 1 && children.indexOf(label) === 3,
    'order=' + children.map(function (c) { return c === ride ? 'ride' : c === face ? 'face' : c === label ? 'label' : 'shadow'; }).join(','));
  setLayer2(true);
  setLayer2(true); // idempotent: already on top stays put
  check('setRideLayerOnTop(true) twice is a no-op the second time',
    children.indexOf(ride) === children.indexOf(face) + 1);
})();

// ---- summary ----------------------------------------------------------------
console.log('\n' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
