// Bot intelligence 1+2 + keyword chat library + ambulance — headless checks.
// Usage: node test/bot12-check.js   (from the repo root; no server needed)
// Pure-logic checks (M3 scoring, BotBrain library/relationships, RoadNet
// dodge/path) + source-presence checks for the server wiring (job
// switching, savings->vehicles, energy/eat, social tick, ambulance).
// The live flows (real room, real accident, real revive) are in
// server/test/test.js (needs DTA_ALLOW_TEST=1 + a running server).
const fs = require('fs');
const path = require('path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const BotBrain = require('../shared/botBrain');
const M3 = require('../shared/m3');
const RoadNet = require('../shared/roadnet');

const CITY = fs.readFileSync(path.join(__dirname, '../server/rooms/CityRoom.js'), 'utf8');
const BRAIN = fs.readFileSync(path.join(__dirname, '../shared/botBrain.js'), 'utf8');
let pass = 0, fail = 0;
function ok(name, fn) {
  test(name, () => { fn(); pass++; });
}
function has(src, re, what) {
  assert.ok(re.test(src), 'missing in source: ' + what);
}

// ---- Task A: job scoring (pay AND distance) -------------------------
ok('scoring: near 20k@500px beats far 22k@4000px', () => {
  assert.ok(M3.botJobScore(20000, 500, '') > M3.botJobScore(22000, 4000, ''));
  assert.equal(M3.botJobScore(20000, 500, ''), 20000 / 1.5);
});
ok('scoring: vehicle multipliers on pay (bicycle x1.30, motorbike x2.00)', () => {
  assert.equal(M3.botJobScore(15000, 0, 'bicycle'), 15000 * 1.3);
  assert.equal(M3.botJobScore(15000, 0, 'motorbike'), 15000 * 2);
  assert.equal(M3.botJobScore(15000, 0, ''), 15000);
});
ok('scoring: chooseBotJobScored prefers nearer better-pay over far higher-pay', () => {
  const shipper = { pay: 20000, pickupX: 500, pickupY: 0, targetX: 600, targetY: 0, poiName: 'A' };
  const taxi = { pay: 22000, x: 4000, y: 0, destX: 4100, destY: 0, poiName: 'B' };
  assert.equal(M3.chooseBotJobScored(shipper, taxi, 0, 0, ''), 'shipper');
  assert.equal(M3.chooseBotJobScored(null, taxi, 0, 0, ''), 'taxi');
  assert.equal(M3.chooseBotJobScored(null, null, 0, 0, ''), null);
});
ok('scoring: tie goes to shipper; no coords degrades to raw-pay choice', () => {
  const s = { pay: 20000, pickupX: 0, pickupY: 0, targetX: 1, targetY: 1, poiName: 'A' };
  const t = { pay: 20000, x: 0, y: 0, destX: 1, destY: 1, poiName: 'B' };
  assert.equal(M3.chooseBotJobScored(s, t, 0, 0, ''), 'shipper');
  assert.equal(M3.chooseBotJobScored(s, t, undefined, undefined, ''), 'shipper');
  const t2 = { pay: 21000, x: 0, y: 0, destX: 1, destY: 1, poiName: 'B' };
  assert.equal(M3.chooseBotJobScored(s, t2, undefined, undefined, ''), 'taxi');
});
ok('scoring: bestShipperPayFor applies the bot vehicle multiplier', () => {
  const pool = [{ id: 'o1', status: 'open', pickupX: 0, pickupY: 0, targetX: 1, targetY: 1, poiName: 'A', reward: 15000, deadlineAt: Date.now() + 60000 }];
  assert.equal(M3.bestShipperPayFor(pool, false, '').pay, 15000);
  assert.equal(M3.bestShipperPayFor(pool, false, 'bicycle').pay, 19500);
  assert.equal(M3.bestShipperPayFor(pool, false, 'motorbike').pay, 30000);
});
ok('vehicles: thresholds 250k bicycle / 1M motorbike wired in CityRoom', () => {
  has(CITY, /BOT_VEHICLE_BICYCLE = 250000/, 'bicycle threshold 250000');
  has(CITY, /BOT_VEHICLE_MOTORBIKE = 1000000/, 'motorbike threshold 1000000');
  has(CITY, /virtualSavings \+= bot\.job\.expectedPay/, 'savings grow on completion');
  has(CITY, /_maybeBotBuyVehicle\(bot, p, now/, 'vehicle purchase call');
  has(CITY, /bot\.walkSpeed = Math\.round\(bot\.baseSpeed \* 1\.3\)/, 'bicycle speed x1.3');
  has(CITY, /bot\.walkSpeed = Math\.round\(bot\.baseSpeed \* 1\.8\)/, 'motorbike speed x1.8');
  has(CITY, /BOT_JOB_SWITCH_MIN_GAIN = 1\.3/, 'job switch needs 30% better');
  has(CITY, /_maybeSwitchBotJob\(botId, bot, p, now\)/, 'job switch tick');
});
ok('needs: energy drain 0.5/s, eat below 30, nearest food spot', () => {
  has(CITY, /BOT_ENERGY_DRAIN = 0\.5/, 'energy drain constant');
  has(CITY, /BOT_EAT_THRESHOLD = 30/, 'eat threshold');
  has(CITY, /_startBotEating\(botId, bot, p, now\)/, 'eat start');
  has(CITY, /bot\.energy = 100;/, 'energy restored to 100');
  const spot = M3.nearestFoodSpot(2430, 2650);
  assert.ok(spot && typeof spot.x === 'number' && spot.name, 'nearest food spot found');
  assert.equal(M3.nearestFoodSpot(2760, 4380).name, 'Quán Cà Phê');
});
ok('dodge: rush when a fast car approaches on-road, wait on sidewalk, null otherwise', () => {
  // On the vertical road x=3630, car heading east toward the bot.
  assert.equal(RoadNet.dodgeAction(3630, 2000, [{ x: 3500, y: 2000, heading: 0, speed: 100 }]), 'rush');
  // Same car moving away -> no dodge.
  assert.equal(RoadNet.dodgeAction(3630, 2000, [{ x: 3500, y: 2000, heading: Math.PI, speed: 100 }]), null);
  // Slow car -> no dodge.
  assert.equal(RoadNet.dodgeAction(3630, 2000, [{ x: 3550, y: 2000, heading: 0, speed: 20 }]), null);
  // On the sidewalk (3770,2000 is in the road's sidewalk band) -> wait.
  assert.equal(RoadNet.dodgeAction(3770, 2000, [{ x: 3700, y: 2000, heading: 0, speed: 100 }]), 'wait');
  // Off-road entirely -> null.
  assert.equal(RoadNet.dodgeAction(4200, 2600, [{ x: 4100, y: 2600, heading: 0, speed: 100 }]), null);
  has(CITY, /_botDodge\(bot, p, now\)/, 'dodge called in sim step');
});

// ---- Task B: relationships -------------------------------------------
ok('rels: adjust/clamp/tier thresholds', () => {
  const rels = {};
  assert.equal(BotBrain.relGet(rels, 'x'), 0);
  BotBrain.relAdjust(rels, 'x', 1); assert.equal(BotBrain.relGet(rels, 'x'), 1);
  BotBrain.relAdjust(rels, 'x', 10); assert.equal(BotBrain.relGet(rels, 'x'), 5); // clamp +5
  BotBrain.relAdjust(rels, 'x', -20); assert.equal(BotBrain.relGet(rels, 'x'), -5); // clamp -5
  assert.equal(BotBrain.relTier(3), 'friendly');
  assert.equal(BotBrain.relTier(5), 'friendly');
  assert.equal(BotBrain.relTier(-3), 'cold');
  assert.equal(BotBrain.relTier(-5), 'cold');
  assert.equal(BotBrain.relTier(0), 'neutral');
  assert.equal(BotBrain.relTier(2), 'neutral');
});
ok('rels: steal -2, chat +1, revive +1 wired in CityRoom', () => {
  has(CITY, /REL_STEAL_DELTA = -2/, 'steal delta');
  has(CITY, /REL_CHAT_DELTA = 1/, 'chat delta');
  has(CITY, /REL_REVIVE_DELTA = 1/, 'revive delta');
  has(CITY, /_noteBotJobSteal\(botId, 'shipper'/, 'steal detection (shipper)');
  has(CITY, /_noteBotJobSteal\(botId, 'taxi'/, 'steal detection (taxi)');
  has(CITY, /relAdjust\(bot\.rels, senderId, REL_CHAT_DELTA\)/, 'chat warms bot');
  has(CITY, /relAdjust\(bot\.rels, client\.sessionId, REL_REVIVE_DELTA\)/, 'revive observation');
  has(CITY, /_botSocialTick\(now\)/, 'social tick called');
  has(CITY, /BOT_CAFE_COOLDOWN_MS = 300000/, 'cafe pair cooldown 5 min');
  has(CITY, /BOT_CHAT_COOLDOWN_MS = 20000/, 'chatter pair cooldown 20 s');
});
ok('rels: friendly bots get warm lines, cold bots get curt lines', () => {
  const warm = BotBrain.respond('tung', 'chào bạn', 'An', BotBrain.createBotState('tung'), 'friendly');
  assert.ok(warm, 'friendly reply exists');
  const cold = BotBrain.respond('tung', 'chào bạn', 'An', BotBrain.createBotState('tung'), 'cold');
  assert.ok(cold, 'cold reply exists');
  assert.notEqual(warm, cold, 'friendly and cold lines differ');
});

// ---- Task C: keyword chat library ------------------------------------
ok('keyword: 42 groups, sample replies match their groups', () => {
  assert.equal(BotBrain.KEYWORD_GROUPS.length, 42);
  const persona = BotBrain.PERSONAS.find(p => p.id === 'tung');
  assert.ok(persona, 'persona tung exists');
  // [text, expected pool] — 'greet'/'price' are the pre-keyword branches
  // in respond(); everything else is a KEYWORD_GROUPS id (persona
  // keywordLines overrides count as that group).
  const samples = [
    ['chào bạn', 'greet'], ['cảm ơn bạn nhiều', 'thanks'], ['tạm biệt nhé', 'goodbye'],
    ['tôi đói quá', 'hungry'], ['ăn phở không', 'pho'], ['uống cà phê đi', 'coffee'],
    ['cho tôi hỏi giá', 'money'], ['đắt quá', 'expensive'], ['rẻ thế', 'bargain'],
    ['xe đạp của ai', 'vehicle'], ['đường này đi đâu', 'directions'], ['giúp tôi với', 'help'],
    ['có việc gì không', 'jobs'], ['trời mưa rồi', 'rain'], ['nóng quá', 'hot'],
    ['tôi bị bệnh', 'health'], ['cảnh sát đâu', 'police'], ['vừa có tai nạn', 'accident'],
    ['tôi buồn quá', 'sad'], ['mệt quá', 'tired'], ['bệnh viện ở đâu', 'hospital'],
    ['có trộm kìa', 'thief'], ['cứu tôi', 'help'], ['chở khách không', 'taxi'],
    ['giao hàng ở đâu', 'shipper'], ['tôi đau quá', 'health'], ['chán quá', 'sad'],
    ['trời nắng đẹp', 'hot'], ['ăn bánh mì không', 'price'], ['mặc cả được không', 'bargain'],
    ['xe máy đẹp thế', 'vehicle'], ['bạn vui không', 'happy'], ['tôi bị đâm', 'accident'],
    ['ở đâu vậy', 'directions'],
  ];
  for (const [text, expected] of samples) {
    // Blank playerName: the greet branch randomly inserts the remembered
    // name into the line, which would break the verbatim pool check.
    const reply = BotBrain.respond('tung', text, '', BotBrain.createBotState('tung'));
    assert.ok(reply, 'no reply for: ' + text);
    let pool = null;
    if (expected === 'greet') pool = persona.greet;
    else if (expected === 'price') pool = persona.price;
    else {
      const g = BotBrain.KEYWORD_GROUPS.find(x => x.id === expected);
      assert.ok(g, 'unknown group: ' + expected);
      pool = (persona.keywordLines && persona.keywordLines[expected]) || g.replies;
    }
    assert.ok(pool.includes(reply), 'reply not from the ' + expected + ' pool for: ' + text + ' (got: ' + reply + ')');
  }
});
ok('keyword: persona override (Lan + hungry) and insult guard (buồn ngủ)', () => {
  const lan = BotBrain.respond('lan', 'tôi đói quá', 'An', BotBrain.createBotState('lan'));
  assert.ok(lan && /bánh|phở|ăn/i.test(lan), 'Lan hungry override: ' + lan);
  const sleep = BotBrain.respond('tung', 'tôi buồn ngủ quá', 'An', BotBrain.createBotState('tung'));
  assert.ok(sleep && /ngủ|nghỉ/i.test(sleep), 'buồn ngủ is a sleep line, not an insult: ' + sleep);
});
ok('keyword: no match falls back to persona/time/friend lines (or silence), never crashes', () => {
  const brain = BotBrain.createBotState('tung');
  for (let i = 0; i < 20; i++) {
    const r = BotBrain.respond('tung', 'zxqv jklm 12345', 'An', brain);
    assert.ok(r === null || typeof r === 'string', 'fallback must be string or null');
  }
  assert.equal(BotBrain.findKeywordReply('zxqv jklm 12345'), null);
});
ok('keyword: 5s per-bot cooldown — respond() stamps lastSpokeAt; both reply paths guard on it', () => {
  const brain = BotBrain.createBotState('tung');
  assert.equal(brain.lastSpokeAt, 0, 'fresh brain never spoke');
  const first = BotBrain.respond('tung', 'chào bạn', 'An', brain);
  assert.ok(first, 'first reply ok');
  assert.ok(typeof brain.lastSpokeAt === 'number' && brain.lastSpokeAt > 0, 'lastSpokeAt stamped');
  // The guard lives in the callers (server _scheduleBotReply + offline
  // main.js), not in respond() itself — respond() stays pure.
  has(CITY, /bot\.brain\.lastSpokeAt && now - bot\.brain\.lastSpokeAt < 5000/, 'server 5s cooldown guard');
  const MAIN = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  has(MAIN, /chosen\.brain\.lastSpokeAt && Date\.now\(\) - chosen\.brain\.lastSpokeAt < 5000/, 'offline 5s cooldown guard');
});
ok('keyword: ambiguous bare words never trigger (an/cho/cuoi/met/doi/buon/chan, mua as rain)', () => {
  const persona = BotBrain.PERSONAS.find(p => p.id === 'tung');
  const norm = (t) => ' ' + BotBrain.stripDiacritics(t).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim() + ' ';
  const bare = ['an', 'cho', 'cuoi', 'met', 'doi', 'buon', 'chan', 'mua', 'dau'];
  for (const w of bare) {
    assert.equal(BotBrain.findKeywordReply(norm(w), persona, null), null, 'bare word triggered: ' + w);
  }
  // Rain only via the two-word keys (never bare 'mua' = buy).
  assert.ok(BotBrain.findKeywordReply(norm('trời mưa'), persona, null), 'troi mua matches rain');
  assert.ok(BotBrain.findKeywordReply(norm('mưa rơi'), persona, null), 'mua roi matches rain');
  // And rain no longer falls into the price branch (' mua ' = buy).
  const rainReply = BotBrain.respond('tung', 'trời mưa rồi', 'An', BotBrain.createBotState('tung'));
  assert.ok(rainReply, 'rain reply exists');
  const rainGroup = BotBrain.KEYWORD_GROUPS.find(g => g.id === 'rain');
  assert.ok(rainGroup.replies.includes(rainReply), 'rain text must answer from the rain group, got: ' + rainReply);
});

// ---- Task D: ambulance -------------------------------------------------
ok('ambulance: road path gate -> victim -> hospital is exact', () => {
  const to = RoadNet.findRoadPath(4125, 2050, 3630, 2000);
  assert.deepEqual(to, [{ x: 4125, y: 2050 }, { x: 3630, y: 2430 }, { x: 3630, y: 2000 }]);
  const back = RoadNet.findRoadPath(3630, 2000, 4125, 2050);
  assert.deepEqual(back, [{ x: 3630, y: 2000 }, { x: 3630, y: 2430 }, { x: 4125, y: 2050 }]);
  const near = RoadNet.nearestNode(3630, 2000);
  assert.equal(near, '3630,2430'); // no node at y=2000; nearest is the junction
});
ok('ambulance: constants + full flow wired in CityRoom', () => {
  has(CITY, /AMB_SPEED = 240/, 'ambulance speed 240');
  has(CITY, /AMB_DISPATCH_DELAY_MS = 2000/, 'dispatch delay 2 s');
  has(CITY, /AMB_MAX_CONCURRENT = 3/, 'cap 3 concurrent');
  has(CITY, /AMB_GATE = \{ x: 4125, y: 2050 \}/, 'staging gate');
  has(CITY, /player\.anim = 'waiting'/, 'victim enters waiting state');
  has(CITY, /_dispatchAmbulanceFor\(sessionId\)/, 'dispatch on hit');
  has(CITY, /_ambulanceTick\(dt, now\)/, 'ambulance tick in sim step');
  has(CITY, /amb\.phase = 'toHospital'/, 'pickup -> return leg');
  has(CITY, /victim\.x = HOSPITAL_SPAWN\.x; victim\.y = HOSPITAL_SPAWN\.y;/, 'drop at hospital spawn');
  has(CITY, /_cancelAmbulanceFor\(msg\.targetId, 'revived'\)/, 'doctor revive cancels');
  has(CITY, /_cancelAmbulanceFor\(id, 'fainted'\)/, 'faint mid-wait cancels');
  has(CITY, /_cancelAmbulanceFor\(client\.sessionId, 'left'\)/, 'disconnect cancels');
  has(CITY, /__test_accident/, 'live test hook');
  has(CITY, /_ambulanceQueue/, 'overflow queue');
  has(CITY, /_maybeDispatchQueued\(/, 'queued dispatch');
});
ok('ambulance: penalty numbers unchanged (30% cash, -10 HP, no fee)', () => {
  has(CITY, /ACCIDENT_CASH_PCT = 0\.30/, '30% cash');
  has(CITY, /ACCIDENT_HP_LOSS = 10/, '10 HP');
  has(CITY, /player\.cash -= lost;/, 'cash deducted at hit');
  has(CITY, /player\.hp -= ACCIDENT_HP_LOSS;/, 'HP deducted at hit');
  has(CITY, /if \(p\.anim === 'waiting'\) continue; \/\/ already down, ambulance on the way/, 'no double hit while waiting');
  has(CITY, /if \(player\.anim === 'waiting'\) return; \/\/ ambulance victim: lying, cannot move/, 'move blocked while waiting');
  has(CITY, /target\.hp = Math\.max\(target\.hp, M3\.REVIVE_BASE_HP \+ bonusHp\)/, 'revive keeps higher HP');
});
ok('ambulance: bots ride too but with NO penalty', () => {
  has(CITY, /const isBot = this\.bots\.has\(sessionId\);/, 'bot detection in hit');
  has(CITY, /const lost = isBot \? 0 : Math\.floor\(player\.cash \* ACCIDENT_CASH_PCT\);/, 'bots lose no cash');
  has(CITY, /if \(!isBot\) \{\s*\n\s*player\.cash -= lost;/, 'penalty skipped for bots');
  has(CITY, /_resetBotWalker\(amb\.victimId, bot, victim\)/, 'bot resets at hospital');
});
ok('ambulance: arrival/cancel restores the faint dim (unfaint fix 2026-11-28)', () => {
  // onAccident dims the local victim with vfx('faint') for EVERY accident,
  // but the faint-panel restore needs faintInfo, which the accident path
  // never sets (isFainted stays false) — so the ambulance delivery itself
  // must unfaint, or the sprite stays grey/dim (alpha 0.7) after arrival
  // until the player toggles VFX off (clearAll -> restoreDim).
  const MAIN = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  const handlerAt = MAIN.indexOf('onAmbulance: function (msg)');
  assert.ok(handlerAt >= 0, 'onAmbulance handler exists');
  const handler = MAIN.slice(handlerAt, handlerAt + 2500);
  const arrivedAt = handler.indexOf("msg.phase === 'arrived'");
  const cancelledAt = handler.indexOf("msg.phase === 'cancelled'");
  assert.ok(arrivedAt >= 0 && cancelledAt > arrivedAt, 'arrived/cancelled branches exist');
  assert.ok(handler.slice(arrivedAt, cancelledAt).includes("vfx('unfaint', player)"), 'arrived must unfaint the local victim');
  assert.ok(handler.slice(cancelledAt).includes("vfx('unfaint', player)"), 'cancelled must unfaint the local victim');
});

ok('ambulance: 4-view sprite by heading + victim hidden while riding (2026-11-28)', () => {
  const MAIN = fs.readFileSync(path.join(__dirname, '../src/main.js'), 'utf8');
  // TEX entries for the 4 views (white cab + red stripe, 64x48 each).
  has(MAIN, /ambFront: 'assets\/urban\/vehicles\/amb_front\.png'/, 'ambFront TEX entry');
  has(MAIN, /ambBack: 'assets\/urban\/vehicles\/amb_back\.png'/, 'ambBack TEX entry');
  has(MAIN, /ambLeft: 'assets\/urban\/vehicles\/amb_left\.png'/, 'ambLeft TEX entry');
  has(MAIN, /ambRight: 'assets\/urban\/vehicles\/amb_right\.png'/, 'ambRight TEX entry');
  // Heading -> view mapping, run for real (same quadrants as traffic cars).
  const fnSrc = MAIN.match(/function ambViewForHeading\(heading\) \{([\s\S]*?)\n  \}/);
  assert.ok(fnSrc, 'ambViewForHeading exists');
  const viewFor = new Function('heading', fnSrc[1]);
  assert.equal(viewFor(0), 'right');
  assert.equal(viewFor(Math.PI / 2), 'front');
  assert.equal(viewFor(-Math.PI / 2), 'back');
  assert.equal(viewFor(Math.PI), 'left');
  assert.equal(viewFor(-Math.PI), 'left');
  assert.equal(viewFor(3 * Math.PI / 4), 'left');
  assert.equal(viewFor(-3 * Math.PI / 4), 'back');
  assert.equal(viewFor(Math.PI / 4), 'front');
  assert.equal(viewFor(-Math.PI / 4), 'right');
  assert.equal(viewFor(2 * Math.PI), 'right'); // heading wraps
  // updateAmbulances swaps the texture by view and never flips: left/right
  // are distinct frames now (the old westbound scale.x flip is gone).
  const updAt = MAIN.indexOf('function updateAmbulances');
  assert.ok(updAt >= 0, 'updateAmbulances exists');
  const upd = MAIN.slice(updAt, updAt + 2500);
  assert.ok(upd.includes('ambViewForHeading(amb.heading)'), 'view picked from heading each tick');
  assert.ok(upd.includes('amb.spr.texture = vtex'), 'texture swaps when the view changes');
  assert.ok(!upd.includes('Math.cos(amb.heading) < 0'), 'no westbound scale.x flip');
  assert.ok(upd.includes('amb.beacon.position.set(0, -amb.spr.height / 2 - 4)'), 'beacon re-seated on the new frame');
  // Victim hidden on pickup, visible again on arrival/cancel.
  const ambAt = MAIN.indexOf('onAmbulance: function (msg)');
  assert.ok(ambAt >= 0, 'onAmbulance handler exists');
  const ambH = MAIN.slice(ambAt, ambAt + 3000);
  const pickedAt = ambH.indexOf("msg.phase === 'picked_up'");
  const arrivedAt = ambH.indexOf("msg.phase === 'arrived'");
  const cancelledAt = ambH.indexOf("msg.phase === 'cancelled'");
  assert.ok(pickedAt >= 0 && arrivedAt > pickedAt && cancelledAt > arrivedAt, 'picked_up/arrived/cancelled branches exist');
  assert.ok(ambH.slice(pickedAt, arrivedAt).includes('setVictimHidden(msg.victimId, true)'), 'picked_up hides the victim');
  assert.ok(ambH.slice(arrivedAt, cancelledAt).includes('setVictimHidden(msg.victimId, false)'), 'arrived restores the victim');
  assert.ok(ambH.slice(cancelledAt).includes('setVictimHidden(msg.victimId, false)'), 'cancelled restores the victim');
  assert.ok(ambH.includes("vfx('unfaint', player)"), '5386b259 unfaint fix survives');
  // A plain visible=false would be undone next frame by updateCulling
  // (it forces player.visible = true and re-culls remotes), so the
  // hidden flag must own it in the culling pass.
  assert.ok(MAIN.includes('player.visible = !playerHiddenInAmb'), 'culling respects the local hidden flag');
  assert.ok(MAIN.includes('userData.entry.hiddenInAmb) c.obj.visible = false'), 'culling hides riding remotes');
});

process.on('exit', () => {
  console.log(`\nbot12-check: ${pass} passed, ${fail} failed`);
});
