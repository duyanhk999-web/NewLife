/* Cuộc Sống Ảo — test/contextual-check.js (HUD rework 2026-11-28)
   Checks the contextual HUD + run toggle + vehicle tap:
   - Jobs.contextAction() returns the right label/kind at pickup vs
     delivery (shipper "Nhận"/"Giao", taxi "Đón khách"/"Trả khách"), null
     far away / with no job / while fainted.
   - doContextAction() runs the same accept/complete flows as the panel.
   - readInput() wantSprint = Shift keys OR the run toggle (both set the
     same run state; the old hold-to-sprint canvas button is gone).
   - ATM/SHOP proximity: SHOP_RANGE=300 covers the closest a player can
     stand to a POI centre (building half-depth + player radius = 181px).
   - source-presence: vehicle tap mounts directly (no radial), riding tap
     within 30px dismounts, updateContextButtons drives the buttons.
   Run: node test/contextual-check.js   (exit 0 = all PASS) */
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

// ---- 1. Jobs.contextAction — behavioral (Node, stub ctx/document) ----------
global.window = {};
global.document = { getElementById: function () { return null; } };
var Jobs = require('../src/jobs');
var M3 = require('../shared/m3');

function makeCtx(st, econ) {
  return {
    state: st,
    isOnline: function () { return false; },
    sys: function (msg) { (st._sys = st._sys || []).push(msg); },
    economy: econ || {
      getRiding: function () { return ''; },
      getVehicleState: function () { return { bicycle: { owned: false }, motorbike: { owned: false } }; }
    },
    getWorldTime: function () { return 480; } // 08:00, day
  };
}
function baseState() {
  return { x: 0, y: 0, cash: 100000, job: 'unemployed', isFainted: false, stamina: 100, energy: 100 };
}
var WAREHOUSE = { x: 4155, y: 2910 }; // SHIPPER_SOURCES[0]

(function () {
  // Shipper: at the warehouse, no order -> "Nhận" / accept.
  var st = baseState();
  st.job = 'shipper'; st.x = WAREHOUSE.x; st.y = WAREHOUSE.y;
  Jobs.init(makeCtx(st));
  var a = Jobs.contextAction();
  check('shipper at pickup source -> "Nhận"/accept',
    a && a.label === 'Nhận' && a.kind === 'accept', JSON.stringify(a));
  var cashBefore = st.cash;
  Jobs.doContextAction('accept');
  var order = Jobs.getOrder();
  check('doContextAction(accept) creates an order', !!order, order && order.id);
  check('far from the delivery target -> no action',
    (function () { st.x = 0; st.y = 0; return Jobs.contextAction(); })() === null);
  // At the delivery target -> "Giao" / complete, and the reward lands.
  st.x = order.targetX; st.y = order.targetY;
  var g = Jobs.contextAction();
  check('shipper at delivery target -> "Giao"/complete',
    g && g.label === 'Giao' && g.kind === 'complete', JSON.stringify(g));
  Jobs.doContextAction('complete');
  check('doContextAction(complete) pays the reward',
    st.cash === cashBefore + order.reward, 'cash ' + cashBefore + ' -> ' + st.cash + ' (reward ' + order.reward + ')');
  check('after delivery -> no action', Jobs.contextAction() === null);

  // No job / doctor -> null, even standing at a source.
  st.job = 'unemployed'; st.x = WAREHOUSE.x; st.y = WAREHOUSE.y;
  check('no job at a source -> null', Jobs.contextAction() === null);
  st.job = 'doctor';
  check('doctor at a source -> null', Jobs.contextAction() === null);

  // Fainted shipper -> null.
  st.job = 'shipper'; st.isFainted = true;
  check('fainted shipper -> null', Jobs.contextAction() === null);
  st.isFainted = false;

  // Taxi: no motorbike -> null; with motorbike + a customer nearby ->
  // "Đón khách"; at the destination -> "Trả khách".
  var st2 = baseState();
  st2.job = 'taxi_driver'; st2.x = 2400; st2.y = 2650;
  var econBike = {
    getRiding: function () { return 'motorbike'; },
    getVehicleState: function () { return { bicycle: { owned: false }, motorbike: { owned: true } }; }
  };
  Jobs.init(makeCtx(st2, econBike));
  check('taxi driver without a ride and no customer near -> null',
    Jobs.contextAction() === null);
  Jobs.toggleTaxiMode();
  Jobs.tick(1); // spawns the first customer (localTaxiSpawnAt starts at 0)
  var customers = Jobs.getTaxiCustomers();
  check('taxi mode spawns a customer', customers.length === 1, 'n=' + customers.length);
  if (customers.length === 1) {
    var c = customers[0];
    st2.x = c.x + 50; st2.y = c.y; // within PICKUP_RANGE (120)
    var p = Jobs.contextAction();
    check('taxi driver near a customer, riding motorbike -> "Đón khách"',
      p && p.label === 'Đón khách' && p.kind === 'taxiPickup', JSON.stringify(p));
    var cash2 = st2.cash;
    Jobs.doContextAction('taxiPickup');
    var ride = Jobs.getTaxiRide();
    check('doContextAction(taxiPickup) starts the ride', !!ride, ride && ride.customerId);
    check('carrying a ride, away from the destination -> null',
      (function () { st2.x = 0; st2.y = 0; return Jobs.contextAction(); })() === null);
    st2.x = ride.destX; st2.y = ride.destY;
    var d = Jobs.contextAction();
    check('taxi driver at the destination -> "Trả khách"',
      d && d.label === 'Trả khách' && d.kind === 'taxiDropoff', JSON.stringify(d));
    Jobs.doContextAction('taxiDropoff');
    check('doContextAction(taxiDropoff) pays the fare',
      st2.cash > cash2, 'cash ' + cash2 + ' -> ' + st2.cash);
    check('after dropoff -> no action', Jobs.contextAction() === null);
  }
})();

// ---- 2. readInput(): Shift OR run toggle = sprint --------------------------
(function () {
  var mainSrc = read('src/main.js');
  check('old hold-to-sprint canvas button is gone',
    mainSrc.indexOf('sprintTouch') === -1 && mainSrc.indexOf('sprintBtn') === -1);
  var m = mainSrc.match(/function readInput\(\) \{[\s\S]*?\n  \}/);
  check('readInput() extracted for eval', !!m);
  if (m) {
    var fnSrc = m[0];
    var run = function (keys, joy, runToggleOn) {
      var fn = new Function('keys', 'joy', 'runToggleOn',
        fnSrc + '\nreturn readInput();');
      return fn(keys, joy, runToggleOn);
    };
    var idle = { active: false, id: null, dx: 0, dy: 0 };
    check('no keys, toggle off -> wantSprint false',
      run({}, idle, false).wantSprint === false);
    check('ShiftLeft -> wantSprint true',
      run({ ShiftLeft: true }, idle, false).wantSprint === true);
    check('ShiftRight -> wantSprint true',
      run({ ShiftRight: true }, idle, false).wantSprint === true);
    check('run toggle on, no keys -> wantSprint true',
      run({}, idle, true).wantSprint === true);
    check('run toggle on + Shift -> wantSprint true (no conflict)',
      run({ ShiftLeft: true }, idle, true).wantSprint === true);
    check('speeds unchanged: walk 180, sprint 300',
      /var WALK_SPEED = 180, SPRINT_SPEED = 300;/.test(mainSrc));
    check('run toggle is session-only (no localStorage key for it)',
      mainSrc.indexOf('dta_run') === -1 && mainSrc.indexOf('localStorage') !== -1);
  }
  check('run toggle controller flips runToggleOn + label',
    /runToggleOn = !runToggleOn;/.test(mainSrc) &&
    /b\.textContent = runToggleOn \? '🏃 Chạy' : '🚶 Đi bộ'/.test(mainSrc) &&
    /b\.classList\.toggle\('running', runToggleOn\)/.test(mainSrc));
})();

// ---- 3. ATM/SHOP proximity: 300px covers the closest approach -------------
(function () {
  var econSrc = read('src/economy.js');
  var mainSrc = read('src/main.js');
  var mRange = econSrc.match(/var SHOP_RANGE = (\d+);/);
  check('SHOP_RANGE is 300 in economy.js', !!mRange && +mRange[1] === 300,
    mRange && mRange[1]);
  var mBank = econSrc.match(/var BANK_POS = \{ x: (\d+), y: (\d+) \};/);
  var mShop = econSrc.match(/var SHOP_POS = \{ x: (\d+), y: (\d+) \};/);
  check('BANK_POS/SHOP_POS are the POI centres', !!(mBank && mShop),
    (mBank && mBank[0]) + ' / ' + (mShop && mShop[0]));
  // Building rects (shared/colliders.js §3, Map v2): bank x1400 y1400
  // w450 h330, shop x3000 y1400 w450 h330. Closest a player (r16) can
  // stand to the POI centre = min(halfW, halfH) + 16 = 165 + 16 = 181px.
  // 300 >= 181, so the contextual button shows at the door; ~120-150
  // would never trigger (the player can never get that close).
  var closest = Math.min(450 / 2, 330 / 2) + 16;
  check('closest approach to a POI centre is 181px (building + radius)',
    closest === 181, 'closest=' + closest);
  check('SHOP_RANGE (300) covers the 181px closest approach',
    mRange && +mRange[1] >= closest);
  check('updateContextButtons uses Economy.nearBank/nearShop',
    /Economy\.nearBank\(\)/.test(mainSrc) && /Economy\.nearShop\(\)/.test(mainSrc));
  check('updateContextButtons drives the job action from Jobs.contextAction',
    /Jobs\.contextAction\(\)/.test(mainSrc) && /act\.textContent = ja\.label/.test(mainSrc));
  check('updateContextButtons runs every tick after updateRideButton',
    /updateRideButton\(\);[^\n]*\n\s*updateContextButtons\(\);/.test(mainSrc));
})();

// ---- 4. vehicle tap: mount/dismount without the radial ---------------------
(function () {
  var mainSrc = read('src/main.js');
  check('tap on a vehicle mounts directly (no radial)',
    /if \(t && t\.kind === 'vehicle'\) \{\s*if \(typeof Jobs !== 'undefined' && Jobs\.mountNearest\) Jobs\.mountNearest\(\);/.test(mainSrc));
  check('tap within 30px of yourself while riding dismounts',
    /rdx \* rdx \+ rdy \* rdy <= 30 \* 30/.test(mainSrc) &&
    /Jobs\.dismountCurrent\(\)/.test(mainSrc));
  check('long-press on a vehicle mounts directly too',
    /if \(t2 && t2\.kind === 'vehicle'\) \{\s*if \(typeof Jobs !== 'undefined' && Jobs\.mountNearest\) Jobs\.mountNearest\(\);/.test(mainSrc));
  check('E key + ride button kept as alternate mount controls',
    /Jobs\.mountNearest\(\)/.test(mainSrc) && mainSrc.indexOf("getElementById('rideBtn')") !== -1);
  check('jobActionBtn click dispatches Jobs.doContextAction',
    /Jobs\.doContextAction\(ja\.kind\)/.test(mainSrc));
  check('panel accept/complete still call the shared flows',
    /acceptBtn\.addEventListener\('click', function \(\) \{\s*sfx\('click'\);\s*acceptOrder\(\);/.test(read('src/jobs.js')) &&
    /completeBtn\.addEventListener\('click', function \(\) \{\s*sfx\('click'\);\s*completeOrder\(\);/.test(read('src/jobs.js')));
})();

console.log('\ncontextual-check: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
