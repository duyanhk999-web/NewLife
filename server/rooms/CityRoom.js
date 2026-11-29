/* Đô Thị Ảo — server/rooms/CityRoom.js
   M1 Colyseus room "city": authoritative movement (§7.4), survival (§3.2),
   chat + Bot AI (§10), NPC/bot wandering. Plain JS, Colyseus 0.15.
   Bots live in state.players (they look like normal players to the client);
   the guide + walkers live in state.npcs. */
const { Room } = require('colyseus');
const { PlayerState, NpcState, VehicleState, CityRoomState } = require('../schema');
const RoadNet = require('../../shared/roadnet');
const Colliders = require('../../shared/colliders');
const Props = require('../../shared/props');
const BotBrain = require('../../shared/botBrain');
const M3 = require('../../shared/m3');
const { randomUUID } = require('crypto');
const stats = require('../stats');
const sb = require('../supabase');

const WALK_SPEED = 180, SPRINT_SPEED = 300;
const HOSPITAL = { x: 4125, y: 1635 }; // SRS §3.1 POI (== M3.HOSPITAL_POS, Map v2)
const HOSPITAL_SPAWN = M3.HOSPITAL_SPAWN || { x: 4125, y: 1890 }; // Open ground south of Hospital (never spawn inside collider)
const MOTEL_SPAWN = M3.MOTEL_SPAWN || { x: 2950, y: 3275 }; // Open ground south of Motel (never spawn inside collider)
const GUIDE_POS = { x: 2430, y: 2545 }; // Map v2 (clear of the fountain)
const SPAWN = { x: 2430, y: 2650 }; // Map v2 plaza south edge
const CHAT_BUBBLE_MS = 4000;
const NEARBY_RADIUS = 600;
const FAINT_SECONDS = 60;
// Solid collision + traffic accidents (2026-11-28): the player can no longer
// walk through traffic, street props, animals, NPCs or other players
// (shared/props.js is the single source of truth for prop positions).
// Traffic seed lives in shared/roadnet.js (RoadNet.TRAFFIC_SEED).
const ACCIDENT_COOLDOWN_MS = 3000; // one car cannot multi-hit the same person
const ACCIDENT_MIN_SPEED = 30; // px/s — a crawling car does not count as a hit
const ACCIDENT_CASH_PCT = 0.30; // hit penalty: lose 30% of CASH (not bank)
const ACCIDENT_HP_LOSS = 10; // hit penalty: lose 10 HP
const NPC_DOWN_MS = 3000; // NPC knocked down by a car stays down 3 s, then walks on
// Phase C (2026-11-28): accident reactions — walkers within this radius
// pause, face the accident spot and show a reaction bubble for REACT_MS.
const REACT_RADIUS = 400;
const REACT_MS = 4000;
// Phase C: bot job choice — a bot within this distance of its job target
// counts as arrived (pickup / delivery / customer / destination).
const BOT_JOB_ARRIVE_PX = 200;
// Phase C: a bot job stage abandoned after this long (bot stuck / target
// gone) so the bot never walks at a stale target forever.
const BOT_JOB_TIMEOUT_MS = 180000;
// Bot 1+2 (2026-11-28): smarter jobs — energy drains while working, the
// bot eats below this threshold; virtual savings buy vehicles at the
// LOCKED player prices (bicycle 250.000đ, motorbike 1.000.000đ); a
// pickup-stage job is abandoned when a new offer scores 30% better.
const BOT_ENERGY_DRAIN = 0.5; // energy / s while a bot is working a job
const BOT_EAT_THRESHOLD = 30;
const BOT_EAT_ARRIVE_PX = 350;
const BOT_EAT_TIMEOUT_MS = 90000;
const BOT_VEHICLE_BICYCLE = 250000, BOT_VEHICLE_MOTORBIKE = 1000000;
const BOT_JOB_SWITCH_MIN_GAIN = 1.3;
const BOT_DODGE_RUSH_SPEED = 200;
// Bot 1+2: relationships — chat +1, job stolen -2, witnessing a doctor
// revive +1 (see BotBrain REL_FRIENDLY 3 / REL_COLD -3).
const REL_CHAT_DELTA = 1, REL_STEAL_DELTA = -2, REL_REVIVE_DELTA = 1;
const BOT_CHAT_COOLDOWN_MS = 20000; // bot-to-bot chatter cooldown per pair
const BOT_CAFE_COOLDOWN_MS = 300000; // cafe invite cooldown per pair
const BOT_CAFE_ARRIVE_PX = 250;
const BOT_CAFE_TIMEOUT_MS = 120000;
const CAFE_POS = { x: 2760, y: 4380 };
// Ambulance (2026-11-28): replaces the instant hospital teleport after
// an accident. The victim lies down and waits; an ambulance drives from
// the hospital gate, picks them up and drives them back to the spawn.
// Penalty numbers are UNCHANGED (30% cash, -10 HP, no fee).
const AMB_SPEED = 240; // px/s
const AMB_DISPATCH_DELAY_MS = 2000;
const AMB_MAX_CONCURRENT = 3;
const AMB_GATE = { x: 4125, y: 2050 }; // staging point south of the hospital (open ground)
const ANIMAL_WANDER_R = 220; // animals wander within 220px of their home spot
// M3: test hook. The local test suite (server/test/test.js) sets
// DTA_ALLOW_TEST=1 and may send '__test_set' to set its OWN player's
// hp/hunger/cash so faint/doctor flows can be tested without waiting 25
// minutes. NEVER enabled in production (env var unset -> ignored).
const ALLOW_TEST = process.env.DTA_ALLOW_TEST === '1';

const WALKER_NAMES = ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Khánh', 'Linh', 'Minh', 'Ngọc', 'Phúc', 'Thu', 'Tuấn'];
const WALKER_AVATARS = ['shipper', 'bread', 'police', 'thug', 'student'];
// M3 skills revision (image-gen audit): avatar and persona lists MUST
// index-align, and 'taxi' (Chú Ba — v3 sprite is standing with a helmet,
// reserved for the Guide + bot Chú Ba) and 'hero' (looks exactly like the
// player) must never be walkers — the old lists cycled 5 avatars against
// 6 personas, so e.g. walker-2 (bread sprite) talked as Chú Ba.
const WALKER_PERSONAS = ['tung', 'lan', 'cong', 'ty', 'mai'];

// M2 economy (§4/§5.7): server price table — the client never sets prices.
// Mirrors game_items seed (supabase/migrations/001_m2.sql). When Supabase is
// connected the RPCs replace these in-memory stubs (same rules, same limits).
const SHOP_ITEMS = {
  banh_mi: { price: 15000, dayPrice: 13500, hunger: 40, stamina: 0 },
  nuoc_tang_luc: { price: 10000, dayPrice: 10000, hunger: 0, stamina: 50 },
};
const STARTER_GRANT = 80000; // v2.2 (supersedes v2.1: 50.000đ)
// TEST MAILBOX giftcode (2026-11-29): the code lives ONLY here on the
// server — the client never validates it while online. Case-insensitive
// (the handler lowercases the input). Every correct entry grants 2M.
const MAILBOX_GIFTCODE = 'giftcode2tr';
const MAILBOX_AMOUNT = 2000000;
const ATM_MIN = 1000, ATM_MAX = 200000, ATM_DAY_MAX = 500000;
const SHOP_POS = { x: 3225, y: 1565 }; // Cửa Hàng Tiện Lợi POI (Map v2)
const BANK_POS = { x: 1625, y: 1565 }; // Ngân Hàng & ATM POI (Map v2)
const SHOWROOM_POS = { x: 1640, y: 3280 }; // Showroom Xe Máy POI (Map v2)
const MOTEL_POS = { x: 3230, y: 3275 }; // Khu Nhà Trọ POI (Map v2)
const ECON_RANGE = 300;
// M4 taxi: NPC customers wait at road intersections (road centres 1230 /
// 2430 / 3630 — bands 1140/2340/3540 + 180 wide).
const TAXI_INTERSECTIONS = [
  { x: 1230, y: 1230 }, { x: 2430, y: 1230 }, { x: 3630, y: 1230 },
  { x: 1230, y: 2430 }, { x: 3630, y: 2430 },
  { x: 1230, y: 3630 }, { x: 2430, y: 3630 }, { x: 3630, y: 3630 },
];
const ECON_RATE_LIMIT = 5; // max 5 economy messages / minute per player (SRS §12.3)
function todayStr() { return new Date().toISOString().slice(0, 10); }

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
function dist(ax, ay, bx, by) { return Math.hypot(ax - bx, ay - by); }
function randRange(a, b) { return a + Math.random() * (b - a); }
// Map v2: one blocked() test for all server movement — buildings + garden
// fences (except the corner gaps) + the plaza fountain circle.
function blocked(x, y, r) {
  return Colliders.hitBuilding(x, y, r) || Colliders.hitFence(x, y, r) || Colliders.inFountain(x, y, r);
}
// Random open point biased toward the spawn plaza so bots stay near players
// (keeps nearby-chat bot replies reachable in tests and in real play).
function randomOpenPointNearSpawn(maxR) {
  for (let i = 0; i < 20; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * maxR;
    const x = SPAWN.x + Math.cos(a) * r, y = SPAWN.y + Math.sin(a) * r;
    if (Colliders.isOpenPoint(x, y)) return { x, y };
  }
  return Colliders.randomOpenPoint();
}

class CityRoom extends Room {
  maxClients = 50; // Raised 2026-11-28 by user decision: 50 players (was 8, SRS §2, §7.1 planned 16 later)
  patchRate = 50; // 20 Hz

  onCreate() {
    this.setState(new CityRoomState());
    this.state.serverNow = Date.now();
    stats.rooms += 1;

    // Server-only bookkeeping (never synced to clients).
    this.clientData = new Map(); // sessionId -> {lastSeq, moveTimes, violations, lastMoveAt, chatTimes, econTimes, isBot}
    this.survival = new Map(); // playerId -> {hungerAcc, hpLossAcc, regenAcc, faintedUntil}
    this.bots = new Map(); // botId -> {personaId, brain, targetX, targetY, pauseUntil, speed, nextProactiveAt}
    this.walkers = new Map(); // npcId -> {targetX, targetY, pauseUntil, speed}
    // Phase C (2026-11-28): PLAYER MEMORY — per-player talk counts per
    // NPC, in-memory, room session only: playerId -> Map(npcId -> count).
    // Tiers: 0-2 talks stranger, 3-7 acquaintance, 8+ friend. NO economy
    // effects (no discounts, no gifts) — tiers only change talk lines.
    this.npcTalkCounts = new Map();
    // Phase C: daily schedule — last applied schedule period (null forces
    // an apply on the first _secondTick).
    this._schedulePeriod = null;
    // Traffic + accidents (2026-11-28): server-authoritative sim (shared
    // roadnet.js, fixed seed) — `traffic` is the sim list; `state.vehicles`
    // mirrors it for clients. `_accidentAt`: last hit ms per person (player,
    // bot, NPC, animal) — one car cannot multi-hit. `_npcDown`: npcId ->
    // ms until which the NPC stays knocked down after a hit. `animals`:
    // animalId -> {homeX, homeY, targetX, targetY, pauseUntil, speed}.
    this.traffic = [];
    this._accidentAt = new Map();
    this._npcDown = new Map();
    this.animals = new Map();
    // Bot 1+2 (2026-11-28): ambulance runs — `ambulances` is ambId ->
    // {id, victimId, phase, waypoints, wp, x, y, heading, dispatchAt,
    // vehicleId}; `_waitingAmbulance` is victimId -> ambId;
    // `_ambulanceQueue` is victimIds waiting for a free ambulance (cap 3).
    // `_botChatCooldown` / `_botCafeCooldown` are pair keys 'a|b' -> ms.
    this.ambulances = new Map();
    this._ambulanceSeq = 0;
    this._ambulanceQueue = [];
    this._waitingAmbulance = new Map();
    this._botChatCooldown = new Map();
    this._botCafeCooldown = new Map();
    this.pendingBotReplies = new Set(); // timeout handles, cleared on dispose
    this.economy = new Map(); // sessionId -> {inventory, txLog, processed, granted, atmDay} (M2, in-memory; Supabase RPC replaces in production)
    // M3 jobs (in-memory mirror of the player_jobs table shape, §5.4):
    // sessionId -> {order, cancelCooldownUntil, completedOrderIds, doctor}
    //   order: {id, slotId, targetX, targetY, poiName, pickupId, pickupName,
    //           pickupX, pickupY, distance, reward,
    //           deadlineAt, idempotencyKey, status, jobType, userId} | null
    //   doctor: {lastRewardedAt, revives: [{victimId, at, rewarded}]}
    this.jobs = new Map();
    // M3 order pool (§6.2 first-come-first-served): 30 fixed delivery slots
    // (raised 2026-11-28 from 12 when maxClients went 8 -> 50).
    // A slot is locked while its order is active; on release the slot gets a
    // NEW random target, so the next player always gets a different order.
    // With maxClients 50 a 30-slot pool CAN run dry while >30 players hold
    // orders — slots free up on completion/cancel, and a full pool just
    // means no new order until one frees (first-come-first-served, §6.2).
    // Multi-shop (user 2026-11-25): every slot ALSO has a pickup source
    // (M3.pickOrderSource: 50% warehouse, 50% a shop) — the player accepts
    // within 300px of THAT slot's pickup, not always at the warehouse.
    this.orderPool = [];
    for (let i = 0; i < 30; i++) {
      const src = M3.pickOrderSource();
      const t = M3.pickDeliveryPoint(null, src.id);
      this.orderPool.push({ id: 'ord-' + i, targetX: t.x, targetY: t.y, poiName: t.poiName, lockedBy: null,
        pickupId: src.id, pickupName: src.name, pickupX: src.x, pickupY: src.y });
    }
    this.orderSeq = 0;
    // M4 vehicles (§8.1, in-memory mirror of the assets table shape §5.3):
    // sessionId -> { bicycle: {fuel, durability, x, y} | null,
    //               motorbike: {fuel, durability, x, y} | null }
    // A vehicle with x/y is PARKED there (null = never parked / at
    // showroom). The ridden vehicle is player.vehicleId / vehicleType.
    // NOTE: keyed by sessionId — a reconnect gets a NEW sessionId, so
    // vehicles/motel do not survive a rejoin yet (Supabase assets wiring
    // is M2/M5 work); the offline client persists them in localStorage.
    this.vehicles = new Map();
    // M4 motel (§8.2): sessionId -> { expiresAt, chest: Map(itemId->qty) }.
    this.motel = new Map();
    // M4 taxi (§3.4.2, §10.2): driver sessionIds with "Nhận khách" on,
    // pending player invites, active rides, and NPC customers.
    this.taxiMode = new Set(); // sessionId
    this.taxiInvites = new Map(); // targetId -> {driverId, at}
    this.taxiRides = new Map(); // driverId -> {passengerId, kind, npcId, destX, destY, poiName, distancePx, startedAt, pickupX, pickupY}
    // Wave 1 item 4 (SRS §9.1/§9.5): server-side report log (in-memory
    // only — no DB table in Wave 1). Entries: {at, senderId, sender,
    // targetId, targetName, text}.
    this.reports = [];
    this.taxiCustomers = new Map(); // npcId -> {destX, destY, poiName, spawnedAt}
    this.taxiCustomerSeq = 0;
    // M3: orders held when a player disconnects mid-order (§6.2: 30 s to
    // reconnect, then EXPIRED). key -> {order, leftAt}.
    this.heldOrders = new Map();
    // M5: debounced Supabase persistence timers per sessionId.
    this._persistTimers = new Map();
    this._saveTickAcc = 0;

    this._spawnBots();
    this._spawnNpcs();
    this._spawnTraffic();
    this._spawnAnimals();

    // 100 ms simulation: bot + walker wandering (smooth enough for 20 Hz patches).
    this.setSimulationInterval((dtMs) => this._simStep(dtMs), 100);
    // 1 s tick: world clock + survival + bot proactive chat + bubble expiry.
    this._tickTimer = setInterval(() => this._secondTick(), 1000);
  }

  onDispose() {
    clearInterval(this._tickTimer);
    for (const t of this.pendingBotReplies) clearTimeout(t);
    this.pendingBotReplies.clear();
    if (this._persistTimers) {
      for (const t of this._persistTimers.values()) clearTimeout(t);
      this._persistTimers.clear();
    }
    stats.rooms -= 1;
  }

  // ---------------------------------------------------------------- spawn
  _spawnBots() {
    let botIdx = 0;
    for (const persona of BotBrain.PERSONAS) {
      const id = 'bot-' + persona.id;
      const near = randomOpenPointNearSpawn(800);
      const speed = randRange(45, 75); // M0 NPC speed range
      const walker = RoadNet.createWalker(RoadNet.nearestPed(near.x, near.y), { speed, home: SPAWN, radius: 900 });
      const p = { x: walker.x, y: walker.y };
      const ps = new PlayerState();
      Object.assign(ps, {
        id, name: persona.name, x: p.x, y: p.y, vx: 0, vy: 0,
        anim: 'idle', job: 'unemployed', hp: 100, hunger: 100, stamina: 100,
        cash: 0, bank: 0, isFainted: false, vehicleId: '',
        chatBubble: '', chatBubbleUntil: 0, avatar: persona.avatar,
      });
      this.state.players.set(id, ps);
      this.bots.set(id, {
        personaId: persona.id,
        brain: BotBrain.createBotState(persona.id),
        walker,
        nextProactiveAt: Date.now() + randRange(5000, 25000),
        // Phase C: bot job choice — job is null when idle; nextJobAt is
        // staggered so all 6 bots do not decide on the same tick.
        job: null,
        nextJobAt: Date.now() + 3000 + (botIdx++) * 2000,
        // Bot 1+2 (2026-11-28): energy (0-100, drains while working),
        // virtual savings (never real money) + purchased vehicle
        // ('' | 'bicycle' | 'motorbike'), relationships (otherId -> -5..5),
        // eating state, cafe-meet state, dodge state. walkSpeed is the
        // normal walker speed (rises with a purchased vehicle).
        energy: 100, virtualSavings: 0, botVehicle: '',
        rels: {}, eating: null, cafeWith: null, cafeUntil: 0,
        baseSpeed: speed, walkSpeed: speed, dodging: false,
        lastStealBubbleAt: 0,
      });
      this.clientData.set(id, { isBot: true });
    }
  }

  _spawnNpcs() {
    const guide = new NpcState();
    Object.assign(guide, {
      id: 'npc-guide', type: 'guide', name: 'NPC Hướng Dẫn',
      x: GUIDE_POS.x, y: GUIDE_POS.y, targetX: GUIDE_POS.x, targetY: GUIDE_POS.y,
      avatar: 'guide',
    });
    this.state.npcs.set(guide.id, guide);

    for (let i = 0; i < 10; i++) {
      const walker = RoadNet.createWalker(Math.floor(Math.random() * RoadNet.PED.length), { speed: 90 });
      const p = { x: walker.x, y: walker.y };
      const npc = new NpcState();
      Object.assign(npc, {
        id: 'npc-walker-' + i, type: 'walker',
        name: WALKER_NAMES[i % WALKER_NAMES.length],
        x: p.x, y: p.y, targetX: p.x, targetY: p.y,
        avatar: WALKER_AVATARS[i % WALKER_AVATARS.length],
      });
      this.state.npcs.set(npc.id, npc);
      // M3 (§10.2): walkers wander at 90 px/s (was 45-75), pause 3-8 s,
      // and each one has a BotBrain persona so "Nói chuyện" (§10.2) gets a
      // persona line in the matching voice (index-aligned with WALKER_AVATARS).
      // Phase C: idx + homePos drive the daily schedule — even-index
      // walkers go HOME at night (bias to their spawn spot).
      this.walkers.set(npc.id, {
        walker,
        personaId: WALKER_PERSONAS[i % WALKER_PERSONAS.length],
        lastTalkLine: null,
        idx: i,
        homePos: { x: p.x, y: p.y },
      });
    }

    // Cô Ba Sài Gòn (2026-11-28): a named walker NPC with animated action
    // frames on the client (assets/characters/coba/). She wanders like the
    // other walkers (90 px/s, pause 3-8 s), is knocked down by traffic like
    // any NPC (_checkTrafficHits iterates state.npcs), and talks with the
    // 'mai' persona fallback (npc_talk: personaId null -> 'mai').
    const cobaWalker = RoadNet.createWalker(Math.floor(Math.random() * RoadNet.PED.length), { speed: 90 });
    const coba = new NpcState();
    Object.assign(coba, {
      id: 'npc-coba', type: 'walker', name: 'Cô Ba',
      x: cobaWalker.x, y: cobaWalker.y, targetX: cobaWalker.x, targetY: cobaWalker.y,
      avatar: 'coba',
    });
    this.state.npcs.set(coba.id, coba);
    this.walkers.set(coba.id, {
      walker: cobaWalker, personaId: null, lastTalkLine: null,
      idx: 10, homePos: { x: cobaWalker.x, y: cobaWalker.y },
    });
  }

  // Server-authoritative traffic (2026-11-28): the server steps the shared
  // RoadNet traffic sim (fixed seed, same as the client's offline sim) and
  // mirrors it into state.vehicles so every client renders the same cars
  // the server collides with and checks hits against.
  _spawnTraffic() {
    this.traffic = RoadNet.createTraffic(RoadNet.TRAFFIC_COUNT, RoadNet.mulberry32(RoadNet.TRAFFIC_SEED));
    let carIdx = 0, bikeIdx = 0;
    for (const v of this.traffic) {
      const st = new VehicleState();
      const color = v.kind === 'car'
        ? RoadNet.CAR_COLORS[carIdx++ % RoadNet.CAR_COLORS.length]
        : RoadNet.MOTORBIKE_TYPES[bikeIdx++ % RoadNet.MOTORBIKE_TYPES.length];
      Object.assign(st, {
        id: 'vehicle-' + v.id, kind: v.kind, color,
        x: v.x, y: v.y, heading: v.heading, speed: v.speed,
      });
      this.state.vehicles.set(st.id, st);
    }
    console.log(`[city] traffic spawned: ${this.traffic.length} vehicles (seed ${RoadNet.TRAFFIC_SEED})`);
  }

  // Server-authoritative animals (2026-11-28): dogs + cats were client-only
  // wanderers, so the server could not collide with them. They now live in
  // state.npcs (type 'animal') and wander around their home spawns on the
  // server; the client renders them from state online and keeps its local
  // sim only offline. type stays 'animal' (the client maps animal-dog-0 →
  // animals[0], etc.); avatar is the texture key ('dog' | 'cat').
  _spawnAnimals() {
    const spawns = (Colliders.ANIMALS || { dogs: [], cats: [] });
    let di = 0, ci = 0;
    for (const s of spawns.dogs) {
      const npc = new NpcState();
      Object.assign(npc, {
        id: 'animal-dog-' + di, type: 'animal', name: 'Chó',
        x: s.x, y: s.y, targetX: s.x, targetY: s.y, avatar: 'dog',
      });
      this.state.npcs.set(npc.id, npc);
      this.animals.set(npc.id, { homeX: s.x, homeY: s.y, targetX: s.x, targetY: s.y, pauseUntil: 0, speed: 60 });
      di++;
    }
    for (const s of spawns.cats) {
      const npc = new NpcState();
      Object.assign(npc, {
        id: 'animal-cat-' + ci, type: 'animal', name: 'Mèo',
        x: s.x, y: s.y, targetX: s.x, targetY: s.y, avatar: 'cat',
      });
      this.state.npcs.set(npc.id, npc);
      this.animals.set(npc.id, { homeX: s.x, homeY: s.y, targetX: s.x, targetY: s.y, pauseUntil: 0, speed: 40 });
      ci++;
    }
    console.log(`[city] animals spawned: ${di} dogs, ${ci} cats`);
  }

  // ---------------------------------------------------------------- join/leave
  async onAuth(client, options = {}) {
    if (!sb.isConfigured()) {
      return { userId: null, isGuest: true };
    }
    const token = options && typeof options.accessToken === 'string' ? options.accessToken.trim() : '';
    if (!token) {
      return { userId: null, isGuest: true };
    }
    const { user, error } = await sb.verifyToken(token);
    if (error || !user) {
      throw new Error('AUTH_INVALID: ' + (error || 'unauthorized'));
    }
    return { userId: user.id, email: user.email || null, isGuest: false };
  }

  async onJoin(client, options = {}, auth = {}) {
    const userId = (auth && auth.userId) ? auth.userId : null;
    // Kick any stale active session for the same userId before loading state.
    if (userId) {
      for (const c of this.clients) {
        if (c.sessionId === client.sessionId) continue;
        const d = this.clientData.get(c.sessionId);
        if (d && d.userId === userId) {
          await this._persistNow(c.sessionId);
          try { c.leave(4001); } catch (e) { /* ignore */ }
        }
      }
    }

    const p = new PlayerState();
    let spawn = randomOpenPointNearSpawn(200);
    let name = (typeof options.name === 'string' && options.name.trim())
      ? options.name.trim().slice(0, 24) : 'CongDan-' + client.sessionId.slice(0, 4);
    let avatar = (typeof options.avatar === 'string' && options.avatar.trim())
      ? options.avatar.trim().slice(0, 24) : 'hero';

    let cash = 0, bank = 0, job = 'unemployed', hp = 100, hunger = 100, stamina = 100;
    let invMap = new Map();
    let vehObj = { bicycle: null, motorbike: null };
    let motelObj = null;
    let granted = false;
    let atmToday = 0;

    if (userId && sb.isConfigured()) {
      try {
        const loaded = await sb.loadPlayerState(userId, name, avatar);
        if (loaded && loaded.profile) {
          const prof = loaded.profile;
          if (!options.name && prof.display_name) name = String(prof.display_name).slice(0, 24);
          if (!options.avatar && prof.avatar_key) avatar = String(prof.avatar_key).slice(0, 24);
          cash = Math.max(0, Number(prof.cash) || 0);
          bank = Math.max(0, Number(prof.bank) || 0);
          job = M3.JOBS.includes(prof.job) ? prof.job : 'unemployed';
          hp = clamp(Number(prof.hp ?? 100), 0, 100);
          hunger = clamp(Number(prof.hunger ?? 100), 0, 100);
          stamina = clamp(Number(prof.stamina ?? 100), 0, 100);
          invMap = loaded.inventory || new Map();
          vehObj = loaded.vehicles || { bicycle: null, motorbike: null };
          // Map v3: xe đỗ ở chỗ nay đã thành nhà / rào -> về bãi showroom.
          for (const v of Object.values(vehObj)) {
            if (v && typeof v.x === 'number' && blocked(v.x, v.y, 16)) {
              v.x = SHOWROOM_POS.x + 320; v.y = SHOWROOM_POS.y + 100;
            }
          }
          motelObj = loaded.motel || null;
          if (motelObj && M3.motelChestState(motelObj.expiresAt, Date.now()) === 'deleted') {
            motelObj.chest.clear();
          }
          granted = !!loaded.granted;
          atmToday = Number(loaded.atmToday) || 0;

          const hasActiveMotel = !!(motelObj && M3.motelIsActive(motelObj.expiresAt, Date.now()));
          if (hp <= 0) {
            hp = 50; stamina = 50;
            spawn = hasActiveMotel ? { x: MOTEL_SPAWN.x, y: MOTEL_SPAWN.y } : { x: HOSPITAL_SPAWN.x, y: HOSPITAL_SPAWN.y };
          } else if (typeof prof.x === 'number' && typeof prof.y === 'number' && !blocked(prof.x, prof.y, 16)) {
            spawn = { x: clamp(prof.x, 20, 4780), y: clamp(prof.y, 20, 4780) };
          } else if (hasActiveMotel) {
            spawn = { x: MOTEL_SPAWN.x, y: MOTEL_SPAWN.y };
          }
        }
      } catch (err) {
        console.error('[city] supabase loadPlayerState failed:', err && err.message ? err.message : err);
      }
    }

    Object.assign(p, {
      id: client.sessionId, name, x: spawn.x, y: spawn.y, vx: 0, vy: 0,
      anim: 'idle', job, hp, hunger, stamina,
      cash, bank,
      isFainted: false, vehicleId: '', vehicleType: '', fuel: 100,
      durability: 100, passengerId: '', roomExpiresAt: motelObj ? motelObj.expiresAt : 0,
      chatBubble: '', chatBubbleUntil: 0, avatar,
      orderStatus: 'none', orderId: '', orderX: 0, orderY: 0, orderDeadline: 0, orderReward: 0,
      orderPickupX: 0, orderPickupY: 0, orderPickupName: '', orderPickupId: '',
    });
    this.state.players.set(client.sessionId, p);
    this.clientData.set(client.sessionId, {
      isBot: false, userId, lastSeq: 0, moveTimes: [], violations: [],
      lastMoveAt: Date.now(), chatTimes: [], econTimes: [], sprinting: false,
    });
    const econEntry = {
      userId, sessionId: client.sessionId,
      inventory: invMap, txLog: [], processed: new Set(), granted,
      atmDay: { date: todayStr(), total: atmToday },
    };
    this.economy.set(client.sessionId, econEntry);
    this.survival.set(client.sessionId, { hungerAcc: 0, hpLossAcc: 0, regenAcc: 0, faintedUntil: 0, faintedAt: 0 });
    const jobEntry = {
      order: null, cancelCooldownUntil: 0, completedOrderIds: new Set(),
      doctor: { lastRewardedAt: 0, revives: [] },
    };
    // M5: restore held Shipper order if reconnecting within 30 s.
    if (userId && this.heldOrders.has(userId)) {
      const held = this.heldOrders.get(userId);
      this.heldOrders.delete(userId);
      if (held && held.order && Date.now() <= held.order.deadlineAt) {
        held.order.userId = client.sessionId;
        jobEntry.order = held.order;
        this._syncOrderState(p, held.order);
      } else if (held && held.order) {
        this._releaseOrderSlot(held.order);
      }
    }
    this.jobs.set(client.sessionId, jobEntry);
    this.vehicles.set(client.sessionId, vehObj);
    if (motelObj) this.motel.set(client.sessionId, motelObj);
    stats.humanPlayers += 1;
    console.log(`[city] join ${p.name} (${client.sessionId}${userId ? ' uid=' + userId.slice(0, 8) : ' guest'}) players=${stats.humanPlayers}`);

    this.onMessage('move', (c, msg) => this._onMove(c, msg));
    this.onMessage('chat', (c, msg) => this._onChat(c, msg));
    this.onMessage('interact', (c, msg) => this._onInteract(c, msg));
    // M2 economy messages (validated server-side; see _onShopBuy etc.)
    this.onMessage('econ_sync', (c) => this._onEconSync(c));
    this.onMessage('starter_grant', (c, msg) => this._onStarterGrant(c, msg));
    this.onMessage('mailbox_code', (c, msg) => this._onMailboxCode(c, msg));
    this.onMessage('shop_buy', (c, msg) => this._onShopBuy(c, msg));
    this.onMessage('shop_sell', (c, msg) => this._onShopSell(c, msg));
    this.onMessage('atm_transfer', (c, msg) => this._onAtmTransfer(c, msg));
    this.onMessage('use_item', (c, msg) => this._onUseItem(c, msg));
    // Wave 1 item 4 (SRS §9.1/§9.5): player report -> server log only.
    this.onMessage('report', (c, msg) => this._onReport(c, msg));
    // M3: job choice + Shipper orders (§3.4, §6).
    this.onMessage('job', (c, msg) => this._onJob(c, msg));
    this.onMessage('shipper', (c, msg) => this._onShipper(c, msg));
    // M4: vehicles (§8.1), taxi (§3.4.2), motel (§8.2).
    this.onMessage('vehicle', (c, msg) => this._onVehicle(c, msg));
    this.onMessage('taxi', (c, msg) => this._onTaxi(c, msg));
    this.onMessage('motel', (c, msg) => this._onMotel(c, msg));
    if (ALLOW_TEST) this.onMessage('__test_set', (c, msg) => this._onTestSet(c, msg));
    // Phase C test hook: force an accident reaction at (x, y) so the
    // live test can verify npc_react without waiting for a real crash.
    // Ignored entirely unless DTA_ALLOW_TEST=1.
    if (ALLOW_TEST) this.onMessage('__test_react', (c, msg) => {
      if (msg && typeof msg.x === 'number' && typeof msg.y === 'number') {
        this._broadcastAccidentReaction(msg.x, msg.y, Date.now(), null);
      }
    });
    // Bot 1+2 test hook: force a full accident flow for the SENDER
    // (penalty + waiting + ambulance dispatch) without a real crash.
    // Ignored entirely unless DTA_ALLOW_TEST=1.
    if (ALLOW_TEST) this.onMessage('__test_accident', (c, msg) => {
      const p = this.state.players.get(c.sessionId);
      if (!p || p.isFainted || p.anim === 'waiting') return;
      if (p.hp <= ACCIDENT_HP_LOSS) p.hp = ACCIDENT_HP_LOSS + 1; // stay in accident flow
      this._hitPlayer(c.sessionId, p, { kind: 'car' }, Date.now());
    });
  }

  // M3 test hook (see ALLOW_TEST above): set the SENDER's own hp/hunger/
  // cash/bank, or force the faint countdown to end (faintMsLeft). The test
  // suite uses it to reach faint/hospital/doctor states without waiting
  // 25 real minutes. Ignored entirely unless DTA_ALLOW_TEST=1.
  _onTestSet(client, msg) {
    const player = this.state.players.get(client.sessionId);
    const sv = this.survival.get(client.sessionId);
    if (!player || !sv || !msg || typeof msg !== 'object') return;
    if (typeof msg.hp === 'number') player.hp = clamp(msg.hp, 0, 100);
    if (typeof msg.hunger === 'number') player.hunger = clamp(msg.hunger, 0, 100);
    if (typeof msg.cash === 'number') player.cash = Math.max(0, Math.floor(msg.cash));
    if (typeof msg.bank === 'number') player.bank = Math.max(0, Math.floor(msg.bank));
    if (typeof msg.x === 'number') player.x = clamp(msg.x, 20, 4780); // Map v2: 4800-20
    if (typeof msg.y === 'number') player.y = clamp(msg.y, 20, 4780);
    // M4 test hook: set the ridden vehicle's fuel / durability so
    // out-of-fuel and worn-out-bicycle behaviour can be tested directly.
    if (typeof msg.fuel === 'number') {
      player.fuel = clamp(msg.fuel, 0, 100);
      const v = this.vehicles.get(client.sessionId);
      if (v && v.motorbike) v.motorbike.fuel = player.fuel;
    }
    if (typeof msg.durability === 'number') {
      player.durability = clamp(msg.durability, 0, 100);
      const v = this.vehicles.get(client.sessionId);
      if (v && v.bicycle) v.bicycle.durability = player.durability;
    }
    if (typeof msg.faintMsLeft === 'number' && player.isFainted) {
      sv.faintedUntil = Date.now() + msg.faintMsLeft;
    }
    // Wave 1 item 3 test hook: force the duplicate-spam block to expire
    // (or into the future) so the 30 s expiry can be tested without
    // waiting 30 real seconds. NOTE: Colyseus decodes 64-bit ints as
    // BigInt, so a Date.now() timestamp arrives as bigint, not number —
    // accept both and normalise with Number().
    if (typeof msg.chatBlockedUntil === 'number' || typeof msg.chatBlockedUntil === 'bigint') {
      const d = this.clientData.get(client.sessionId);
      if (d) d.chatBlockedUntil = Number(msg.chatBlockedUntil);
    }
    console.log(`[city] __test_set ${player.name}: hp=${player.hp} hunger=${player.hunger} cash=${player.cash}`);
  }

  async onLeave(client, consented) {
    // LAG FIX (Colyseus 0.15): a dropped (not consented) client gets 30 s
    // to resume the SAME session — position, cash, name, vehicles, motel
    // and shipper order all survive a brief network drop instead of the
    // player respawning at the plaza with 0đ. Cleanup below runs only
    // when the client consented to leave or the 30 s window expires.
    if (!consented) {
      try {
        await this.allowReconnection(client, 30);
        console.log(`[city] reconnected ${client.sessionId}`);
        return;
      } catch (e) {
        // Reconnection window expired — fall through to cleanup.
      }
    }
    // M4: end any taxi ride involving the leaver — a passenger who leaves
    // strands the driver (no fare: the trip never finished), a driver who
    // leaves strands the passenger. The vehicle stays parked where the
    // player left it (§8.1: no loss on faint/disconnect).
    const rideAsDriver = this.taxiRides.get(client.sessionId);
    if (rideAsDriver) {
      const pass = this.state.players.get(rideAsDriver.passengerId);
      if (pass) pass.passengerId = '';
      this._endTaxiRide(client.sessionId, 'DRIVER_LEFT', false);
    }
    for (const [driverId, ride] of this.taxiRides) {
      if (ride.passengerId === client.sessionId) {
        this._endTaxiRide(driverId, 'PASSENGER_LEFT', false);
        break;
      }
    }
    this.taxiInvites.delete(client.sessionId);
    for (const [targetId, inv] of this.taxiInvites) {
      if (inv.driverId === client.sessionId) this.taxiInvites.delete(targetId);
    }
    this.taxiMode.delete(client.sessionId);
    const player = this.state.players.get(client.sessionId);
    const veh = this.vehicles.get(client.sessionId);
    if (player && veh && player.vehicleId && veh[player.vehicleId]) {
      veh[player.vehicleId].x = player.x; veh[player.vehicleId].y = player.y;
      veh[player.vehicleId].fuel = player.fuel;
      veh[player.vehicleId].durability = player.durability;
    }
    const data = this.clientData.get(client.sessionId);
    const heldKey = (data && data.userId) ? data.userId : client.sessionId;
    // A held order (if any) survives the disconnect so it can be resumed.
    const job = this.jobs.get(client.sessionId);
    if (job && job.order) {
      this.heldOrders.set(heldKey, { order: job.order, leftAt: Date.now() });
    }
    await this._persistNow(client.sessionId);
    if (this._persistTimers && this._persistTimers.has(client.sessionId)) {
      clearTimeout(this._persistTimers.get(client.sessionId));
      this._persistTimers.delete(client.sessionId);
    }
    // Ambulance (2026-11-28): a waiting victim who leaves cancels the
    // dispatch (the ambulance returns to the gate).
    if (player && player.anim === 'waiting') this._cancelAmbulanceFor(client.sessionId, 'left');
    this.state.players.delete(client.sessionId);
    this.clientData.delete(client.sessionId);
    this.economy.delete(client.sessionId);
    this.survival.delete(client.sessionId);
    this.jobs.delete(client.sessionId);
    this.vehicles.delete(client.sessionId);
    this.motel.delete(client.sessionId);
    stats.humanPlayers = Math.max(0, stats.humanPlayers - 1);
    console.log(`[city] leave ${client.sessionId} players=${stats.humanPlayers}`);
  }

  _schedulePersist(sessionId) {
    const data = this.clientData.get(sessionId);
    if (!data || !data.userId || !sb.isConfigured()) return;
    if (this._persistTimers.has(sessionId)) return;
    const t = setTimeout(() => {
      this._persistTimers.delete(sessionId);
      this._persistNow(sessionId).catch(() => {});
    }, 300);
    this._persistTimers.set(sessionId, t);
  }

  async _persistNow(sessionId) {
    const data = this.clientData.get(sessionId);
    const player = this.state ? this.state.players.get(sessionId) : null;
    if (!data || !data.userId || !player || !sb.isConfigured()) return;
    const econ = this.economy.get(sessionId);
    const veh = this.vehicles.get(sessionId);
    const room = this.motel.get(sessionId);
    try {
      await sb.savePlayerSnapshot(data.userId, {
        profile: {
          display_name: player.name,
          avatar_key: player.avatar,
          cash: player.cash,
          bank: player.bank,
          job: player.job,
          hp: player.hp,
          hunger: player.hunger,
          stamina: player.stamina,
          x: player.x,
          y: player.y,
        },
        inventory: econ ? econ.inventory : null,
        vehicles: veh || null,
        motel: room || null,
      });
    } catch (err) {
      console.warn('[city] persistNow failed:', err && err.message ? err.message : err);
    }
  }

  // Send a message to one session (or nothing if they already left).
  _sendTo(sessionId, type, msg) {
    for (const c of this.clients) {
      if (c.sessionId === sessionId) { try { c.send(type, msg); } catch (e) { /* ignore */ } return; }
    }
  }

  // ---------------------------------------------------------------- economy (M2, §4/§5.7)
  // In-memory stubs with the SAME rules as the Supabase RPCs: server-side
  // price table, balance check, amount limits, idempotency (request_id),
  // 5/min rate-limit (SRS §12.3), in-memory tx log. A Supabase-connected
  // deployment replaces these with rpc_* calls — the client protocol
  // (request/response shape) is identical.
  _econCheck(client, msg, type) {
    const data = this.clientData.get(client.sessionId);
    const player = this.state.players.get(client.sessionId);
    if (!data || !player || data.isBot) return null;
    const now = Date.now();
    const econ = this.economy.get(client.sessionId);
    if (!econ) return null;
    const requestId = msg && typeof msg.request_id === 'string' ? msg.request_id : null;
    // Idempotency FIRST: a retried request is free (no state change) and
    // must answer ALREADY_PROCESSED even if the client is rate-limited —
    // otherwise a legit retry is misreported as RATE_LIMITED.
    if (requestId && econ.processed.has(requestId)) {
      client.send('econ_result', { type: type || 'econ', ok: false, error: 'ALREADY_PROCESSED' });
      return null;
    }
    // Rate-limit: 5 economy messages / minute (SRS §12.3).
    data.econTimes = (data.econTimes || []).filter((t) => now - t < 60000);
    if (data.econTimes.length >= ECON_RATE_LIMIT) {
      client.send('econ_result', { type: 'rate_limited', ok: false, error: 'RATE_LIMITED' });
      return null;
    }
    data.econTimes.push(now);
    if (requestId) econ.processed.add(requestId);
    return { player, econ, requestId };
  }
  _econLog(econ, type, amount, meta) {
    econ.txLog.unshift({ type, amount, at: Date.now(), meta: meta || {} });
    if (econ.txLog.length > 50) econ.txLog.length = 50;
    if (econ.userId && sb.isConfigured()) {
      const p = this.state && econ.sessionId ? this.state.players.get(econ.sessionId) : null;
      const bal = p ? p.cash : 0;
      const key = (meta && (meta.request_id || meta.idempotency_key)) || null;
      sb.logTransaction(econ.userId, type, amount, bal, key, meta);
      if (econ.sessionId) this._schedulePersist(econ.sessionId);
    }
  }
  _econInventoryObj(econ) {
    const out = {};
    if (econ && econ.inventory) {
      for (const [k, v] of econ.inventory) out[k] = v;
    }
    return out;
  }
  _isDay() {
    const h = Math.floor((this.state.worldTime || 480) / 60) % 24;
    return h >= 6 && h < 18;
  }
  _onEconSync(client) {
    const player = this.state.players.get(client.sessionId);
    const econ = this.economy.get(client.sessionId);
    const data = this.clientData.get(client.sessionId);
    if (!player || !econ) return;
    if (econ.atmDay.date !== todayStr()) econ.atmDay = { date: todayStr(), total: 0 };
    client.send('econ_result', {
      type: 'sync', ok: true, cash: player.cash, bank: player.bank,
      inventory: this._econInventoryObj(econ), dayUsed: econ.atmDay.total,
      authenticated: !!(data && data.userId),
    });
  }
  _onStarterGrant(client, msg) {
    const ctx = this._econCheck(client, msg, 'starter_grant');
    if (!ctx) return;
    const { player, econ } = ctx;
    if (econ.granted) {
      client.send('econ_result', { type: 'starter_grant', ok: false, error: 'ALREADY_GRANTED' });
      return;
    }
    econ.granted = true;
    player.cash += STARTER_GRANT;
    this._econLog(econ, 'starter_grant', STARTER_GRANT, { once: true });
    client.send('econ_result', {
      type: 'starter_grant', ok: true, cash: player.cash, bank: player.bank,
      inventory: this._econInventoryObj(econ),
    });
  }
  // TEST MAILBOX giftcode (2026-11-29): the player types a code at the
  // postbox in front of the bank/ATM. The code is validated HERE on the
  // server only (case-insensitive) — the client never checks it while
  // online. A correct code grants +2.000.000đ to cash; a wrong/empty code
  // grants nothing (WRONG_CODE). Repeatable by design (no once-only
  // limit); the shared _econCheck still applies idempotency (request_id)
  // + the 5/min rate limit, so a retried request never double-grants.
  _onMailboxCode(client, msg) {
    const ctx = this._econCheck(client, msg, 'mailbox_code');
    if (!ctx) return;
    const { player, econ, requestId } = ctx;
    const code = msg && typeof msg.code === 'string' ? msg.code.trim().toLowerCase() : '';
    if (code !== MAILBOX_GIFTCODE) {
      client.send('econ_result', { type: 'mailbox_code', ok: false, error: 'WRONG_CODE' });
      return;
    }
    player.cash += MAILBOX_AMOUNT;
    this._econLog(econ, 'mailbox_code', MAILBOX_AMOUNT, { request_id: requestId });
    client.send('econ_result', {
      type: 'mailbox_code', ok: true, cash: player.cash, bank: player.bank,
      inventory: this._econInventoryObj(econ),
    });
  }
  _onShopBuy(client, msg) {
    const ctx = this._econCheck(client, msg, 'shop_buy');
    if (!ctx) return;
    const { player, econ, requestId } = ctx;
    const item = SHOP_ITEMS[msg && msg.item_id];
    if (!item) {
      client.send('econ_result', { type: 'shop_buy', ok: false, error: 'ITEM_NOT_FOUND' });
      return;
    }
    const qty = Math.max(1, Math.min(99, (msg.qty | 0) || 1));
    if (dist(player.x, player.y, SHOP_POS.x, SHOP_POS.y) > ECON_RANGE) {
      client.send('econ_result', { type: 'shop_buy', ok: false, error: 'TOO_FAR' });
      return;
    }
    const unit = (this._isDay() && item.dayPrice) ? item.dayPrice : item.price;
    const total = unit * qty;
    if (player.cash < total) {
      client.send('econ_result', { type: 'shop_buy', ok: false, error: 'INSUFFICIENT_FUNDS', need: total, cash: player.cash });
      return;
    }
    player.cash -= total;
    econ.inventory.set(msg.item_id, (econ.inventory.get(msg.item_id) || 0) + qty);
    this._econLog(econ, 'shop_buy', -total, { item_id: msg.item_id, qty, unit_price: unit, request_id: requestId });
    client.send('econ_result', {
      type: 'shop_buy', ok: true, cash: player.cash, bank: player.bank,
      item_id: msg.item_id, qty: econ.inventory.get(msg.item_id), total,
      inventory: this._econInventoryObj(econ),
    });
  }
  // Wave 1 item 5 (SRS §5.4): sell back to the shop at 80% of the base
  // SHOP_ITEMS price per unit (floor). Same _econCheck idempotency
  // (request_id) + 5/min rate limit and the same _econLog tx pattern as
  // the buy path ('shop_sell', +total). Same shop-proximity rule as buy.
  _onShopSell(client, msg) {
    const ctx = this._econCheck(client, msg, 'shop_sell');
    if (!ctx) return;
    const { player, econ, requestId } = ctx;
    const item = SHOP_ITEMS[msg && msg.item_id];
    if (!item) {
      client.send('econ_result', { type: 'shop_sell', ok: false, error: 'ITEM_NOT_FOUND' });
      return;
    }
    const qty = Math.max(1, Math.min(99, (msg.qty | 0) || 1));
    if (dist(player.x, player.y, SHOP_POS.x, SHOP_POS.y) > ECON_RANGE) {
      client.send('econ_result', { type: 'shop_sell', ok: false, error: 'TOO_FAR' });
      return;
    }
    const have = econ.inventory.get(msg.item_id) || 0;
    if (have < qty) {
      client.send('econ_result', { type: 'shop_sell', ok: false, error: 'NO_ITEM', have });
      return;
    }
    const unit = Math.floor(item.price * 0.8);
    const total = unit * qty;
    econ.inventory.set(msg.item_id, have - qty);
    player.cash += total;
    this._econLog(econ, 'shop_sell', total, { item_id: msg.item_id, qty, unit_price: unit, request_id: requestId });
    client.send('econ_result', {
      type: 'shop_sell', ok: true, cash: player.cash, bank: player.bank,
      item_id: msg.item_id, qty: econ.inventory.get(msg.item_id), total,
      inventory: this._econInventoryObj(econ),
    });
  }
  _onAtmTransfer(client, msg) {
    const ctx = this._econCheck(client, msg, 'atm_transfer');
    if (!ctx) return;
    const { player, econ, requestId } = ctx;
    const amount = Math.floor(msg && msg.amount);
    if (!isFinite(amount) || amount < ATM_MIN || amount > ATM_MAX) {
      client.send('econ_result', { type: 'atm_transfer', ok: false, error: 'AMOUNT_RANGE', min: ATM_MIN, max: ATM_MAX });
      return;
    }
    if (dist(player.x, player.y, BANK_POS.x, BANK_POS.y) > ECON_RANGE) {
      client.send('econ_result', { type: 'atm_transfer', ok: false, error: 'TOO_FAR' });
      return;
    }
    if (econ.atmDay.date !== todayStr()) econ.atmDay = { date: todayStr(), total: 0 };
    if (econ.atmDay.total + amount > ATM_DAY_MAX) {
      client.send('econ_result', { type: 'atm_transfer', ok: false, error: 'DAILY_LIMIT', dayMax: ATM_DAY_MAX, used: econ.atmDay.total });
      return;
    }
    const action = msg.action;
    if (action === 'deposit') {
      if (player.cash < amount) {
        client.send('econ_result', { type: 'atm_transfer', ok: false, error: 'INSUFFICIENT_FUNDS' });
        return;
      }
      player.cash -= amount; player.bank += amount;
    } else if (action === 'withdraw') {
      if (player.bank < amount) {
        client.send('econ_result', { type: 'atm_transfer', ok: false, error: 'INSUFFICIENT_FUNDS' });
        return;
      }
      player.bank -= amount; player.cash += amount;
    } else {
      client.send('econ_result', { type: 'atm_transfer', ok: false, error: 'BAD_ACTION' });
      return;
    }
    econ.atmDay.total += amount;
    this._econLog(econ, 'atm', action === 'deposit' ? -amount : amount, { action, request_id: requestId });
    client.send('econ_result', {
      type: 'atm_transfer', ok: true, action, amount,
      cash: player.cash, bank: player.bank, dayUsed: econ.atmDay.total,
    });
  }
  _onUseItem(client, msg) {
    const ctx = this._econCheck(client, msg, 'use_item');
    if (!ctx) return;
    const { player, econ } = ctx;
    const item = SHOP_ITEMS[msg && msg.item_id];
    if (!item) {
      client.send('econ_result', { type: 'use_item', ok: false, error: 'ITEM_NOT_FOUND' });
      return;
    }
    const have = econ.inventory.get(msg.item_id) || 0;
    if (have < 1) {
      client.send('econ_result', { type: 'use_item', ok: false, error: 'NO_ITEM' });
      return;
    }
    econ.inventory.set(msg.item_id, have - 1);
    if (item.hunger) player.hunger = Math.min(100, player.hunger + item.hunger);
    if (item.stamina) player.stamina = Math.min(100, player.stamina + item.stamina);
    this._econLog(econ, 'use_item', 0, { item_id: msg.item_id });
    client.send('econ_result', {
      type: 'use_item', ok: true, item_id: msg.item_id, hunger: player.hunger, stamina: player.stamina,
      left: econ.inventory.get(msg.item_id), cash: player.cash, bank: player.bank,
      inventory: this._econInventoryObj(econ),
    });
  }

  // ---------------------------------------------------------------- movement (§7.4, 6 steps)
  _onMove(client, msg) {
    const data = this.clientData.get(client.sessionId);
    const player = this.state.players.get(client.sessionId);
    if (!data || !player) return;
    const now = Date.now();

    // 1. Validate input format.
    if (!msg || typeof msg !== 'object') return;
    const dx = msg.dx, dy = msg.dy, sprint = msg.sprint, seq = msg.seq;
    if (typeof dx !== 'number' || typeof dy !== 'number' || !isFinite(dx) || !isFinite(dy)
      || dx < -1 || dx > 1 || dy < -1 || dy > 1 || typeof sprint !== 'boolean'
      || typeof seq !== 'number' || !Number.isInteger(seq)) {
      console.log(`[city] bad move from ${client.sessionId}: ${JSON.stringify(msg)}`);
      return;
    }
    const len = Math.hypot(dx, dy);
    // Move-vector tolerance 1.05 (was 1 + 1e-6): the client rounds the
    // normalized move vector to 3 decimals (Math.round(v*1000)/1000), so a
    // legit full-tilt vector can arrive with len up to ~1.0006. A real cheat
    // sends a much larger vector, so 1.05 has wide margin — do NOT count
    // rounding noise as cheating (it kicked players on >half of all angles).
    if (len > 1.05) { this._violation(client, 'move-vector'); return; }
    if (seq <= data.lastSeq) return; // stale / duplicate
    data.lastSeq = seq;
    if (player.isFainted) return; // fainted players cannot move
    if (player.anim === 'waiting') return; // ambulance victim: lying, cannot move

    // Rate-limit: 20 move/s (matches the client's 50 ms / 20 Hz send gate —
    // the client never legitimately exceeds 20/s, so this only drops spam).
    data.moveTimes = data.moveTimes.filter((t) => now - t < 1000);
    if (data.moveTimes.length >= 20) {
      console.log(`[city] move rate-limit ${client.sessionId}`);
      return;
    }
    data.moveTimes.push(now);

    // 2. Speed check: displacement the server itself integrates can never
    // exceed maxSpeed * dt; if the client was idle (no move for >250 ms),
    // treat the first step as one 50 ms frame instead of jumping 0.5 s.
    const rawDt = (now - data.lastMoveAt) / 1000;
    // LAG FIX: floor dt at 1 frame (rate limit is 20 move/s, matching the
    // client's 20 Hz send rate). Without the floor, moves arriving in a
    // burst after a lag spike have rawDt ≈ 0 so the player barely moves
    // server-side while the client keeps predicting forward — then
    // syncSelf snaps them back (rubber-band). A client spamming 20 move/s
    // still cannot exceed nominal speed (20 × speed × 1/20 = speed), so
    // the anti-speed-hack check is intact.
    const dt = rawDt > 0.25 ? 0.05 : clamp(rawDt, 1 / 20, 0.25);
    data.lastMoveAt = now;

    // 3. Stamina: sprint blocked below 10 (fall back to walk). Sprint is
    // on foot only — a ridden vehicle never sprints (§7.2 speeds).
    let sprinting = sprint && len > 0;
    if (sprinting && player.stamina < 10) sprinting = false;
    if (player.vehicleId) sprinting = false;
    data.sprinting = sprinting; // M3: the 1 s tick regens stamina while idle
    // M4 (§7.2, §8.1): speed comes from the ridden vehicle — bicycle 234,
    // motorbike 324, pushed (0 fuel / 0 durability) 180 — then the Hunger
    // 20–1 x0.7 factor (§3.2.2) applies to every speed.
    let speed = sprinting ? SPRINT_SPEED
      : M3.vehicleSpeed(player.vehicleId, player.fuel, player.durability);
    speed = M3.speedWithHunger(speed, player.hunger);
    if (sprinting) player.stamina = clamp(player.stamina - 5 * dt, 0, 100);
    else player.stamina = clamp(player.stamina + 3 * dt, 0, 100);

    const displacement = speed * dt * len;
    if (displacement > speed * dt * 1.1 + 1) { this._violation(client, 'speed-hack'); return; }

    // 4. Solid collision (slide along obstacles) + 5. update position.
    // Full collision (2026-11-28): map (buildings/fences/fountain) +
    // street props (trees, lamps, benches, parked cars, crates...) +
    // traffic vehicles (server sim) + NPCs/animals + other players. The
    // client predicts the same _blockedFor logic in tryMove, so a legal
    // move is never snapped back.
    const r = 16; // 32x32 hitbox, SRS §7.3
    let nx = player.x + dx * speed * dt;
    let ny = player.y + dy * speed * dt;
    if (this._blockedFor(nx, ny, r, client.sessionId, player.x, player.y)) {
      if (!this._blockedFor(nx, player.y, r, client.sessionId, player.x, player.y)) ny = player.y; // slide on X
      else if (!this._blockedFor(player.x, ny, r, client.sessionId, player.x, player.y)) nx = player.x; // slide on Y
      else { nx = player.x; ny = player.y; }
    }
    nx = clamp(nx, 20, 4780); ny = clamp(ny, 20, 4780);
    const movedPx = Math.hypot(nx - player.x, ny - player.y);
    player.x = nx; player.y = ny;
    player.vx = dx * speed; player.vy = dy * speed;
    player.anim = len === 0 ? 'idle' : (sprinting ? 'sprint' : 'walk');
    // M4 (§8.1): drain fuel / durability by distance actually travelled.
    // Motorbike: 100% fuel = 8000 px. Bicycle: 100% durability = 50.000 px.
    // Hitting 0 drops the rider to push speed (180) on the next move.
    if (movedPx > 0 && player.vehicleId) {
      if (player.vehicleId === 'motorbike' && player.fuel > 0) {
        player.fuel = Math.round(M3.fuelAfterDistance(player.fuel, movedPx) * 10) / 10;
        if (player.fuel <= 0) {
          player.fuel = 0;
          this._sendTo(client.sessionId, 'vehicle_result', {
            type: 'vehicle', ok: true, action: 'out_of_fuel',
            message: 'Hết xăng — tốc độ về 180 px/s (đẩy xe). Đổ xăng 5.000đ/bình ở Cửa Hàng.',
          });
        }
      } else if (player.vehicleId === 'bicycle' && player.durability > 0) {
        player.durability = Math.round(M3.durabilityAfterDistance(player.durability, movedPx) * 10) / 10;
        if (player.durability <= 0) {
          player.durability = 0;
          this._sendTo(client.sessionId, 'vehicle_result', {
            type: 'vehicle', ok: true, action: 'worn_out',
            message: 'Xe đạp hỏng (độ bền 0%) — tốc độ về 180 px/s. Sửa 10.000đ ở Cửa Hàng.',
          });
        }
      }
      // M4 taxi: the ride fare is charged on distance actually travelled.
      const ride = this.taxiRides.get(client.sessionId);
      if (ride) ride.distancePx += movedPx;
    }
  }

  // Full solid collision for a circle (x, y, r) — the server twin of the
  // client's tryMove/blockedFull (same helpers, same data, so prediction
  // and authority agree). Map + street props + traffic vehicles (oriented
  // boxes from the server sim) + NPCs/animals + other players (circles
  // r 16). `selfId` is excluded from the player check (a player never
  // blocks themself). Fainted players still block — they are lying on the
  // ground, walk around them.
  // Overlap escape (2026-11-28): `cx, cy` is the mover's CURRENT position.
  // A circle the mover ALREADY overlaps (current distance < r + 16) does
  // not block — otherwise two players teleported onto the same spot (e.g.
  // an accident victim landing on someone standing at the hospital spawn)
  // could never move again: every step stays inside the 32px circle.
  // Walking INTO a circle from outside is still blocked as before.
  _blockedFor(x, y, r, selfId, cx, cy) {
    if (blocked(x, y, r)) return true; // buildings + fences + fountain
    if (Props.hitProp(x, y, r)) return true; // trees, lamps, props
    if (this.traffic) {
      for (const v of this.traffic) {
        if (RoadNet.hitVehicle(x, y, r, v)) return true;
      }
    }
    const overlaps = (ox, oy) => cx !== undefined && cy !== undefined
      && (cx - ox) * (cx - ox) + (cy - oy) * (cy - oy) < (r + 16) * (r + 16);
    for (const n of this.state.npcs.values()) {
      if (overlaps(n.x, n.y)) continue;
      const dx = x - n.x, dy = y - n.y;
      if (dx * dx + dy * dy < (r + 16) * (r + 16)) return true;
    }
    for (const [id, p] of this.state.players) {
      if (id === selfId) continue;
      if (overlaps(p.x, p.y)) continue;
      const dx = x - p.x, dy = y - p.y;
      if (dx * dx + dy * dy < (r + 16) * (r + 16)) return true;
    }
    return false;
  }

  _violation(client, kind) {
    const data = this.clientData.get(client.sessionId);
    if (!data) return;
    const now = Date.now();
    data.violations = data.violations.filter((t) => now - t < 60000);
    data.violations.push(now);
    console.log(`[city] violation ${kind} from ${client.sessionId} (${data.violations.length}/5 per min)`);
    if (data.violations.length >= 5) {
      console.log(`[city] kicking ${client.sessionId} for repeated violations`);
      try { client.leave(); } catch (e) { console.log('[city] kick failed:', e.message); }
    }
  }

  // ---------------------------------------------------------------- chat (§10)
  _onChat(client, msg) {
    const data = this.clientData.get(client.sessionId);
    const player = this.state.players.get(client.sessionId);
    if (!data || !player) return;
    const now = Date.now();

    if (!msg || typeof msg !== 'object' || typeof msg.text !== 'string') return;
    const text = msg.text.trim();
    const channel = msg.channel;
    if (!['world', 'nearby', 'private'].includes(channel)) return;
    if (text.length === 0 || text.length > 200) {
      console.log(`[city] chat rejected (length ${text.length}) from ${client.sessionId}`);
      return;
    }
    // Wave 1 item 3 (SRS §9.1): duplicate-spam block — a sender already
    // blocked for repeating themselves is dropped until blockedUntil.
    if (data.chatBlockedUntil && now < data.chatBlockedUntil) {
      client.send('chat_error', { error: 'CHAT_BLOCKED', blockedUntil: data.chatBlockedUntil });
      return;
    }
    // Spam: max 5 msgs / 10 s (6th dropped + logged, SRS §10.1).
    data.chatTimes = data.chatTimes.filter((t) => now - t < 10000);
    if (data.chatTimes.length >= 5) {
      console.log(`[city] chat spam dropped from ${player.name}: "${text.slice(0, 60)}"`);
      return;
    }
    data.chatTimes.push(now);
    // Absolute filter (no toggle): links + phone numbers (SRS §10.3).
    if (/https?:\/\/|www\.|(\d[\s\-]?){9,}/i.test(text)) {
      console.log(`[city] chat blocked (link/phone) from ${player.name}: "${text.slice(0, 60)}"`);
      return;
    }
    // Wave 1 item 3 (SRS §9.1): 3 identical messages in a row from the
    // same player -> block that sender for 30 s (drop + chat_error + log).
    // Only the last 2 texts are kept per player (data.lastChatTexts).
    data.lastChatTexts = data.lastChatTexts || [];
    if (data.lastChatTexts.length >= 2
      && data.lastChatTexts[data.lastChatTexts.length - 1] === text
      && data.lastChatTexts[data.lastChatTexts.length - 2] === text) {
      data.chatBlockedUntil = now + 30000;
      data.lastChatTexts = [];
      console.log(`[city] chat duplicate spam: ${player.name} blocked 30s for 3x "${text.slice(0, 60)}"`);
      client.send('chat_error', { error: 'DUPLICATE_SPAM', blockedUntil: data.chatBlockedUntil });
      return;
    }
    data.lastChatTexts.push(text);
    if (data.lastChatTexts.length > 2) data.lastChatTexts.shift();

    // Chat bubble on the sender for every channel (4 s).
    player.chatBubble = text.slice(0, 120);
    player.chatBubbleUntil = now + CHAT_BUBBLE_MS;

    const out = {
      fromId: client.sessionId, fromName: player.name,
      channel, text, targetId: msg.targetId || null, at: now,
    };
    if (channel === 'world') {
      this.broadcast('chat', out);
      this._maybeBotReply(null, text, player.name, player.x, player.y, client.sessionId);
    } else if (channel === 'nearby') {
      for (const c of this.clients) {
        const p = this.state.players.get(c.sessionId);
        if (p && dist(p.x, p.y, player.x, player.y) <= NEARBY_RADIUS) c.send('chat', out);
      }
      this._maybeBotReply(NEARBY_RADIUS, text, player.name, player.x, player.y, client.sessionId);
    } else { // private
      const target = msg.targetId ? this.state.players.get(msg.targetId) : null;
      if (!target) { client.send('chat_error', { error: 'TARGET_NOT_FOUND' }); return; }
      client.send('chat', out);
      if (this.bots.has(msg.targetId)) {
        // Private chat with a bot: the bot answers directly.
        this._scheduleBotReply(msg.targetId, text, player.name, client.sessionId);
      } else {
        for (const c of this.clients) {
          if (c.sessionId === msg.targetId) c.send('chat', out);
        }
      }
    }
  }

  // Wave 1 item 4 (SRS §9.1/§9.5): player report -> server-side log only
  // (in-memory this.reports array + a console log line in the same style
  // as other server logs). Wave 1 scope is a log, NOT a DB table, and no
  // moderation action is taken here. The sender gets a report_result ack.
  _onReport(client, msg) {
    const player = this.state.players.get(client.sessionId);
    if (!player || !msg || typeof msg !== 'object') return;
    const entry = {
      at: Date.now(),
      senderId: client.sessionId,
      sender: player.name,
      targetId: typeof msg.targetId === 'string' ? msg.targetId : null,
      targetName: typeof msg.targetName === 'string' ? msg.targetName : null,
      text: typeof msg.text === 'string' ? msg.text.slice(0, 200) : '',
    };
    this.reports.push(entry);
    if (this.reports.length > 200) this.reports.length = 200;
    console.log(`[city] report from ${player.name} about ${entry.targetName || entry.targetId || '?'}: "${entry.text}"`);
    client.send('report_result', { ok: true, at: entry.at });
  }

  _maybeBotReply(maxDist, text, playerName, px, py, senderId) {
    // Prefer a bot explicitly called by name; else one random bot in range.
    const called = this._findCalledBot(text);
    const candidates = [];
    for (const [botId, bot] of this.bots) {
      const p = this.state.players.get(botId);
      if (!p || p.anim === 'waiting') continue; // ambulance victim: silent while down
      if (maxDist !== null && dist(p.x, p.y, px, py) > maxDist) continue;
      candidates.push(botId);
    }
    if (!candidates.length) return;
    let chosen = called && candidates.includes(called) ? called
      : candidates[Math.floor(Math.random() * candidates.length)];
    // World chat: at most one bot answers per message (avoid a chorus).
    this._scheduleBotReply(chosen, text, playerName, senderId);
  }

  _findCalledBot(text) {
    const norm = BotBrain.stripDiacritics(text);
    for (const persona of BotBrain.PERSONAS) {
      for (const call of persona.callNames) {
        if (norm.includes(call)) return 'bot-' + persona.id;
      }
    }
    return null;
  }

  // Bot 1+2: senderId is the id the reply is directed at (a player
  // sessionId, or another bot id for bot-to-bot chatter). Chatting with
  // a bot warms it toward a PLAYER (+1); the reply's tone follows the
  // relationship tier (friendly -> warm lines, cold -> curt lines).
  // `channel` is the broadcast channel ('world' default, 'nearby' for
  // bot-to-bot chatter).
  _scheduleBotReply(botId, text, playerName, senderId, channel) {
    const bot = this.bots.get(botId);
    const botPlayer = this.state.players.get(botId);
    if (!bot || !botPlayer) return;
    const delay = randRange(1000, 3000); // human-like 1-3 s delay, SRS §10.3
    const timer = setTimeout(() => {
      this.pendingBotReplies.delete(timer);
      if (!this.state || !this.state.players.has(botId)) return;
      const bp = this.state.players.get(botId);
      if (!bp || bp.anim === 'waiting') return; // ambulance victim: silent while down
      // Task C: 5 s per-bot cooldown — a bot never answers two messages
      // back-to-back (respond() stamps brain.lastSpokeAt on every
      // spoken line). Checked before the relationship warm-up, so a
      // skipped reply warms nothing either.
      const now = Date.now();
      if (bot.brain.lastSpokeAt && now - bot.brain.lastSpokeAt < 5000) return;
      // Chatting warms the bot toward a human player (bot-to-bot rels
      // are warmed by the social tick, not here).
      let tier = null;
      if (senderId) {
        if (!senderId.startsWith('bot-')) BotBrain.relAdjust(bot.rels, senderId, REL_CHAT_DELTA);
        tier = BotBrain.relTier(BotBrain.relGet(bot.rels, senderId));
      }
      const reply = BotBrain.respond(bot.personaId, text, playerName, bot.brain, tier);
      if (!reply) return; // bot stays silent sometimes
      botPlayer.chatBubble = reply.slice(0, 120);
      botPlayer.chatBubbleUntil = now + CHAT_BUBBLE_MS;
      this.broadcast('chat', {
        fromId: botId, fromName: botPlayer.name,
        channel: channel || 'world', text: reply, targetId: null, at: now,
      });
    }, delay);
    this.pendingBotReplies.add(timer);
  }

  _speakProactively(botId) {
    const bot = this.bots.get(botId);
    const botPlayer = this.state.players.get(botId);
    if (!bot || !botPlayer) return;
    const persona = BotBrain.PERSONAS.find((p) => p.id === bot.personaId);
    const line = persona.lines.filter((l) => l !== bot.brain.lastLine);
    const chosen = line[Math.floor(Math.random() * line.length)];
    bot.brain.lastLine = chosen;
    bot.brain.lastSpokeAt = Date.now();
    botPlayer.chatBubble = chosen.slice(0, 120);
    botPlayer.chatBubbleUntil = Date.now() + CHAT_BUBBLE_MS;
    this.broadcast('chat', {
      fromId: botId, fromName: botPlayer.name,
      channel: 'nearby', text: chosen, targetId: null, at: Date.now(),
    });
  }

  // ---------------------------------------------------------------- interact (M1 revive + M3 doctor/hospital/talk)
  _onInteract(client, msg) {
    const player = this.state.players.get(client.sessionId);
    if (!msg || typeof msg !== 'object' || !player) return;
    if (msg.action === 'revive') {
      const target = msg.targetId ? this.state.players.get(msg.targetId) : null;
      // Bot 1+2: a doctor can also revive an ambulance-waiting victim
      // (lying, not fainted) — but only before the ambulance picks them
      // up; mid-ride the victim is out of reach.
      if (!target || !(target.isFainted || target.anim === 'waiting')) {
        client.send('interact_error', { error: 'INVALID_TARGET' });
        return;
      }
      if (dist(player.x, player.y, target.x, target.y) > M3.REVIVE_RANGE) {
        client.send('interact_error', { error: 'TOO_FAR' });
        return;
      }
      if (target.anim === 'waiting') {
        if (this._ambulancePhaseFor(msg.targetId) === 'toHospital') {
          client.send('interact_error', { error: 'INVALID_TARGET' });
          return;
        }
        this._cancelAmbulanceFor(msg.targetId, 'revived');
      }
      // M4 (§18.5, PROPOSAL impl.): the client may attach the rhythm-tap
      // mini-game accuracy (0–100). >= 90% -> +20 HP on top of the locked
      // 30 HP floor. The bonus is bounded server-side (never above +20),
      // and the reward / cooldown / pair cap are unchanged.
      const bonusHp = M3.doctorMinigameBonus(
        (msg && typeof msg.minigamePct === 'number') ? msg.minigamePct : 0);
      // A waiting victim keeps their (higher) HP; a fainted one comes
      // back at the 30 HP floor + minigame bonus (same as before: hp 0).
      target.hp = Math.max(target.hp, M3.REVIVE_BASE_HP + bonusHp);
      target.stamina = 50; target.isFainted = false; target.anim = 'idle';
      const sv = this.survival.get(msg.targetId);
      if (sv) { sv.faintedUntil = 0; sv.faintedAt = 0; }
      // Bot 1+2: bots nearby respect a doctor who revives someone (+1).
      for (const [botId, bot] of this.bots) {
        const bp = this.state.players.get(botId);
        if (!bp || bp.anim === 'waiting') continue;
        if (dist(bp.x, bp.y, target.x, target.y) <= NEARBY_RADIUS) {
          BotBrain.relAdjust(bot.rels, client.sessionId, REL_REVIVE_DELTA);
        }
      }
      // M3 (§3.4.3): only a doctor gets the 25.000đ SYSTEM reward, with
      // anti-farm caps. Anyone can revive, but a non-doctor earns 0đ.
      const reward = this._doctorReviveReward(client.sessionId, msg.targetId);
      console.log(`[city] ${player.name} revived ${target.name} (reward ${reward.reward}đ, ${reward.reason}, bonusHp +${bonusHp})`);
      this.broadcast('revived', {
        byId: client.sessionId, byName: player.name, targetId: msg.targetId,
        reward: reward.reward, reason: reward.reason, job: player.job,
        bonusHp: bonusHp, hp: target.hp,
      });
    } else if (msg.action === 'hospital') {
      // M3 (§3.2.4): "Về Bệnh viện" — only for the fainted sender, only
      // after 10 s of fainting. Same hospital revive as the 60 s auto-revive.
      if (!player.isFainted) {
        client.send('interact_error', { error: 'INVALID_TARGET' });
        return;
      }
      const sv = this.survival.get(client.sessionId);
      if (!sv || Date.now() - (sv.faintedAt || 0) < M3.HOSPITAL_BUTTON_DELAY_S * 1000) {
        client.send('interact_error', { error: 'TOO_EARLY' });
        return;
      }
      this._hospitalRevive(player, sv);
      client.send('job_result', { type: 'hospital', ok: true, cash: player.cash, bank: player.bank });
    } else if (msg.action === 'talk') {
      // M3 (§10.2): talk to an NPC within 120 px. Guide -> tutorial quest;
      // walker -> one random line from its persona (BotBrain).
      const npc = msg.targetId ? this.state.npcs.get(msg.targetId) : null;
      if (!npc) {
        client.send('interact_error', { error: 'INVALID_TARGET' });
        return;
      }
      if (dist(player.x, player.y, npc.x, npc.y) > M3.TALK_RANGE) {
        client.send('interact_error', { error: 'TOO_FAR' });
        return;
      }
      if (npc.type === 'guide') {
        client.send('npc_talk', {
          npcId: npc.id, name: npc.name, isGuide: true, x: npc.x, y: npc.y,
          text: 'Chào Công Dân mới! Nhiệm vụ tân thủ của bạn:',
          quest: [
            '1. Nói chuyện với NPC Hướng Dẫn — nhận 80.000đ vốn khởi nghiệp',
            '2. Mua 1 Bánh mì ở Cửa Hàng Tiện Lợi và ăn (+40 Độ no)',
            '3. Làm Shipper: nhận 1 đơn ở Kho Hàng và giao thành công',
            '4. Gửi 20.000đ vào Bank tại ATM',
            '5. Hoàn thành cả 4 bước — thưởng 30.000đ + danh hiệu "Công dân chính thức"',
          ],
        });
        return;
      }
      const w = this.walkers.get(npc.id);
      const personaId = (w && w.personaId) || 'mai';
      const persona = BotBrain.PERSONAS.find((pp) => pp.id === personaId) || BotBrain.PERSONAS[0];
      // Phase C: PLAYER MEMORY — count this player's talks with this NPC
      // (room session, in-memory). Tier 0 = stranger (0-2), 1 =
      // acquaintance (3-7), 2 = friend (8+). The line comes from the
      // tier pool, ~30% a time-of-day greeting instead. NO economy
      // effects — the tier only changes what the NPC says.
      let counts = this.npcTalkCounts.get(client.sessionId);
      if (!counts) { counts = new Map(); this.npcTalkCounts.set(client.sessionId, counts); }
      const talks = (counts.get(npc.id) || 0) + 1;
      counts.set(npc.id, talks);
      const tier = BotBrain.talkTier(talks);
      const line = BotBrain.pickTalkLine(
        persona, tier, BotBrain.timePeriod(this.state.worldTime),
        w ? w.lastTalkLine : null);
      if (w) w.lastTalkLine = line;
      client.send('npc_talk', {
        npcId: npc.id, name: npc.name, isGuide: false, x: npc.x, y: npc.y,
        personaId: persona.id, text: line,
        tier, tierName: BotBrain.talkTierName(tier), talks,
      });
    } else {
      client.send('interact_error', { error: 'NOT_IMPLEMENTED_M1', action: msg.action || null });
    }
  }

  // M3 (§3.4.3): doctor revive reward + anti-farm. Returns {reward, reason}.
  // The revive itself always succeeds; only the REWARD is capped.
  _doctorReviveReward(doctorId, victimId) {
    const now = Date.now();
    const doctor = this.state.players.get(doctorId);
    const jobEntry = this.jobs.get(doctorId);
    const econ = this.economy.get(doctorId);
    if (!doctor || !jobEntry || !econ) return { reward: 0, reason: 'NO_STATE' };
    const d = jobEntry.doctor;
    const oneHourAgo = now - 3600 * 1000;
    const revivesLastHour = d.revives.filter(
      (r) => r.victimId === victimId && r.rewarded && r.at > oneHourAgo).length;
    const check = M3.doctorRewardCheck(doctor.job, now, d.lastRewardedAt, revivesLastHour);
    // Count this pair's revives today for the collusion flag (§3.4.3).
    const today = todayStr();
    const pairToday = d.revives.filter(
      (r) => r.victimId === victimId && new Date(r.at).toISOString().slice(0, 10) === today).length + 1;
    const flagged = M3.collusionFlagged(pairToday);
    d.revives.push({ victimId, at: now, rewarded: check.reward > 0 });
    if (d.revives.length > 200) d.revives.splice(0, d.revives.length - 200);
    if (check.reward > 0) {
      d.lastRewardedAt = now;
      doctor.cash += check.reward;
      this._econLog(econ, 'job_reward', check.reward, {
        job: 'revive', doctor_id: doctorId, victim_id: victimId,
        flag: flagged ? 'suspected_collusion' : undefined,
      });
    } else if (flagged) {
      // Even a 0đ revive is logged when the pair looks collusive.
      this._econLog(econ, 'job_reward', 0, {
        job: 'revive', doctor_id: doctorId, victim_id: victimId,
        flag: 'suspected_collusion',
      });
    }
    return { reward: check.reward, reason: check.reason, flagged };
  }

  // M3 (§3.2.4/§3.2.5): hospital revive — 50 HP, 50 stamina, teleport to
  // the hospital, fee = 10.000 + 50% of Cash remaining after the faint loss.
  // Cash first, then Bank; never negative, never debt. Fee is a sink.
  _hospitalRevive(player, sv) {
    const fee = M3.hospitalFee(player.cash);
    const after = M3.deductFee(player.cash, player.bank, fee);
    player.cash = after.cash; player.bank = after.bank;
    const econ = this.economy.get(player.id);
    if (econ) this._econLog(econ, 'hospital_fee', -after.paid, { fee, cash_after: after.cash });
    player.x = HOSPITAL_SPAWN.x; player.y = HOSPITAL_SPAWN.y;
    player.hp = 50; player.stamina = 50; player.isFainted = false; player.anim = 'idle';
    if (sv) { sv.faintedUntil = 0; sv.faintedAt = 0; }
    console.log(`[city] ${player.name} hospital revive (fee ${after.paid}đ, cash now ${player.cash}, bank ${player.bank})`);
  }

  // ---------------------------------------------------------------- M4 vehicles (§8.1)
  // Deduct an amount from Cash first, then Bank (same rule as the hospital
  // fee, §3.2.5). Returns {ok, paid} — ok is false when cash+bank < amount
  // (nothing is deducted then: check first, deduct second).
  _deductCashBank(player, amount) {
    if (player.cash + player.bank < amount) return { ok: false, paid: 0 };
    const after = M3.deductFee(player.cash, player.bank, amount);
    player.cash = after.cash; player.bank = after.bank;
    return { ok: true, paid: after.paid };
  }
  // Mirror the owned vehicles into the Colyseus state fields the client
  // renders (vehicleType / fuel / durability / vehicleId).
  _syncVehicle(player) {
    const veh = this.vehicles.get(player.id);
    if (!veh) return;
    if (player.vehicleId && veh[player.vehicleId]) {
      const v = veh[player.vehicleId];
      player.vehicleType = player.vehicleId;
      player.fuel = v.fuel; player.durability = v.durability;
    } else {
      player.vehicleId = ''; player.vehicleType = '';
      player.fuel = 100; player.durability = 100;
    }
  }

  _onVehicle(client, msg) {
    const player = this.state.players.get(client.sessionId);
    const veh = this.vehicles.get(client.sessionId);
    const econ = this.economy.get(client.sessionId);
    if (!player || !veh || !econ || !msg || typeof msg !== 'object') return;
    const action = msg.action;
    const send = (m) => client.send('vehicle_result', Object.assign({ type: 'vehicle' }, m));
    const type = msg.vehicleId === 'bicycle' || msg.vehicleId === 'motorbike' ? msg.vehicleId : null;

    if (action === 'buy') {
      if (!type) { send({ ok: false, error: 'BAD_VEHICLE' }); return; }
      if (veh[type]) { send({ ok: false, error: 'ALREADY_OWNED', vehicleId: type }); return; }
      if (dist(player.x, player.y, SHOWROOM_POS.x, SHOWROOM_POS.y) > ECON_RANGE) {
        send({ ok: false, error: 'TOO_FAR' }); return;
      }
      const price = M3.vehiclePrice(type);
      const paid = this._deductCashBank(player, price);
      if (!paid.ok) { send({ ok: false, error: 'INSUFFICIENT_FUNDS', need: price }); return; }
      // Parked on the open lot SOUTH of the Showroom — the showroom
      // building itself (x1425-1905, y2670-3030) is blocked, so parking at
      // SHOWROOM_POS would strand the vehicle where nobody can mount it.
      veh[type] = { fuel: 100, durability: 100, x: SHOWROOM_POS.x + 320, y: SHOWROOM_POS.y + 100 };
      this._econLog(econ, 'asset_buy', -price, { asset_type: 'vehicle', asset_code: type });
      send({ ok: true, action: 'buy', vehicleId: type, cash: player.cash, bank: player.bank, price });
      console.log(`[city] ${player.name} bought ${type} for ${price}đ`);
      return;
    }

    if (action === 'mount') {
      if (!type || !veh[type]) { send({ ok: false, error: 'NO_VEHICLE', vehicleId: type }); return; }
      if (player.isFainted) { send({ ok: false, error: 'FAINTED' }); return; }
      if (player.vehicleId) { send({ ok: false, error: 'ALREADY_RIDING', vehicleId: player.vehicleId }); return; }
      const v = veh[type];
      if (dist(player.x, player.y, v.x, v.y) > M3.MOUNT_RANGE) {
        send({ ok: false, error: 'TOO_FAR', x: v.x, y: v.y }); return;
      }
      player.vehicleId = type;
      this._syncVehicle(player);
      this._schedulePersist(client.sessionId);
      send({ ok: true, action: 'mount', vehicleId: type, fuel: player.fuel, durability: player.durability });
      return;
    }

    if (action === 'dismount') {
      if (!player.vehicleId) { send({ ok: false, error: 'NOT_RIDING' }); return; }
      const cur = player.vehicleId;
      const v = veh[cur];
      if (v) { v.x = player.x; v.y = player.y; v.fuel = player.fuel; v.durability = player.durability; }
      // A passenger rides along: dropping the driver off ends the ride
      // with the fare for the distance travelled so far.
      if (this.taxiRides.has(client.sessionId)) this._completeTaxiRide(client.sessionId, 'DROPOFF');
      player.vehicleId = '';
      this._syncVehicle(player);
      this._schedulePersist(client.sessionId);
      send({ ok: true, action: 'dismount', vehicleId: cur, x: player.x, y: player.y });
      return;
    }

    if (action === 'refuel') {
      if (!veh.motorbike) { send({ ok: false, error: 'NO_VEHICLE', vehicleId: 'motorbike' }); return; }
      if (dist(player.x, player.y, SHOP_POS.x, SHOP_POS.y) > ECON_RANGE) {
        send({ ok: false, error: 'TOO_FAR' }); return;
      }
      const curFuel = player.vehicleId === 'motorbike' ? player.fuel : veh.motorbike.fuel;
      if (curFuel >= 100) {
        send({ ok: false, error: 'ALREADY_FULL' }); return;
      }
      const paid = this._deductCashBank(player, M3.FUEL_PRICE);
      if (!paid.ok) { send({ ok: false, error: 'INSUFFICIENT_FUNDS', need: M3.FUEL_PRICE }); return; }
      veh.motorbike.fuel = 100;
      if (player.vehicleId === 'motorbike') player.fuel = 100;
      this._econLog(econ, 'shop_buy', -M3.FUEL_PRICE, { item_id: 'fuel', qty: 1 });
      send({ ok: true, action: 'refuel', cash: player.cash, bank: player.bank, fuel: 100 });
      return;
    }

    if (action === 'repair') {
      // Bicycle durability repair — ĐỀ XUẤT price (§8.1): 10.000đ.
      if (!veh.bicycle) { send({ ok: false, error: 'NO_VEHICLE', vehicleId: 'bicycle' }); return; }
      if (dist(player.x, player.y, SHOP_POS.x, SHOP_POS.y) > ECON_RANGE) {
        send({ ok: false, error: 'TOO_FAR' }); return;
      }
      const curDur = player.vehicleId === 'bicycle' ? player.durability : veh.bicycle.durability;
      if (curDur >= 100) {
        send({ ok: false, error: 'ALREADY_FULL' }); return;
      }
      const paid = this._deductCashBank(player, M3.BIKE_REPAIR_PRICE);
      if (!paid.ok) { send({ ok: false, error: 'INSUFFICIENT_FUNDS', need: M3.BIKE_REPAIR_PRICE }); return; }
      veh.bicycle.durability = 100;
      if (player.vehicleId === 'bicycle') player.durability = 100;
      this._econLog(econ, 'shop_buy', -M3.BIKE_REPAIR_PRICE, { item_id: 'bike_repair', qty: 1 });
      send({ ok: true, action: 'repair', cash: player.cash, bank: player.bank, durability: 100 });
      return;
    }

    if (action === 'status') {
      send({
        ok: true, action: 'status',
        vehicles: {
          bicycle: veh.bicycle ? { owned: true, fuel: veh.bicycle.fuel, durability: veh.bicycle.durability, x: veh.bicycle.x, y: veh.bicycle.y } : { owned: false },
          motorbike: veh.motorbike ? { owned: true, fuel: veh.motorbike.fuel, durability: veh.motorbike.durability, x: veh.motorbike.x, y: veh.motorbike.y } : { owned: false },
        },
        riding: player.vehicleId || '',
        cash: player.cash, bank: player.bank,
      });
      return;
    }

    send({ ok: false, error: 'BAD_ACTION', action: action || null });
  }

  // ---------------------------------------------------------------- M4 taxi (§3.4.2, §10.2)
  _spawnTaxiCustomer(now) {
    const id = 'npc-taxi-' + (++this.taxiCustomerSeq);
    // Stand on a SIDEWALK CORNER of a road intersection — the road centre
    // itself is not an open point (Colliders.isOpenPoint rejects roads),
    // so the customer waits at (intersection +/- 140 px), just off the
    // asphalt, where the driver can reach them.
    const corners = [[140, 140], [140, -140], [-140, 140], [-140, -140]];
    for (let i = 0; i < 10; i++) {
      const base = TAXI_INTERSECTIONS[Math.floor(Math.random() * TAXI_INTERSECTIONS.length)];
      const c = corners[i % corners.length];
      const x = base.x + c[0] + randRange(-30, 30), y = base.y + c[1] + randRange(-30, 30);
      if (!Colliders.isOpenPoint(x, y)) continue;
      const dest = M3.pickDeliveryPoint();
      const persona = M3.pickTaxiCitizenPersona ? M3.pickTaxiCitizenPersona() : { name: 'Khách vãng lai', avatar: 'student', lines: ['Bác tài chở tôi đi với!'] };
      const line = (persona.lines && persona.lines.length) ? persona.lines[Math.floor(Math.random() * persona.lines.length)] : 'Bác tài chở tôi đi với!';
      const npc = new NpcState();
      Object.assign(npc, {
        id, type: 'taxi_customer', name: persona.name || 'Khách vãng lai',
        x, y, targetX: x, targetY: y, avatar: persona.avatar || 'student',
      });
      this.state.npcs.set(id, npc);
      this.taxiCustomers.set(id, {
        destX: dest.x, destY: dest.y, poiName: dest.poiName,
        spawnedAt: now, personaName: persona.name, line: line,
      });
      return id;
    }
    return null;
  }

  // 1 s tick: spawn/despawn NPC customers + auto-complete NPC rides.
  _taxiTick(now) {
    let humans = 0;
    for (const [id] of this.state.players) if (!this.bots.has(id)) humans += 1;
    const want = Math.max(0, Math.min(4 - humans, M3.TAXI_CUSTOMER_MAX));
    // Despawn unpicked customers after 5 min (§10.2).
    for (const [npcId, c] of this.taxiCustomers) {
      if (now - c.spawnedAt > M3.TAXI_CUSTOMER_DESPAWN_S * 1000) {
        this.taxiCustomers.delete(npcId);
        this.state.npcs.delete(npcId);
      }
    }
    if (this.taxiMode.size > 0 || [...this.bots.values()].some((b) => b.job && b.job.kind === 'taxi')) {
      // Phase C: bot taxi drivers also attract NPC customers (otherwise
      // bots could never take a taxi job in a room with no human driver).
      let guard = 0;
      while (this.taxiCustomers.size < want && guard++ < 4) {
        if (!this._spawnTaxiCustomer(now)) break;
      }
    }
    // NPC ride auto-complete: driver within 80 px of the destination.
    for (const [driverId, ride] of this.taxiRides) {
      if (ride.kind !== 'npc') continue;
      const driver = this.state.players.get(driverId);
      if (!driver) { this.taxiRides.delete(driverId); continue; }
      if (dist(driver.x, driver.y, ride.destX, ride.destY) <= M3.DROPOFF_RANGE) {
        this._completeTaxiRide(driverId, 'DROPOFF');
      }
    }
  }

  // End a ride WITHOUT paying (passenger/driver left mid-trip).
  _endTaxiRide(driverId, reason, paid) {
    const ride = this.taxiRides.get(driverId);
    if (!ride) return;
    this.taxiRides.delete(driverId);
    const driver = this.state.players.get(driverId);
    if (driver) driver.passengerId = '';
    if (ride.kind === 'player') {
      const pass = this.state.players.get(ride.passengerId);
      if (pass) pass.passengerId = '';
    }
    this._sendTo(driverId, 'taxi_result', { type: 'taxi', ok: false, error: reason, action: 'ride_ended' });
    if (ride.kind === 'player') {
      this._sendTo(ride.passengerId, 'taxi_result', { type: 'taxi', ok: false, error: reason, action: 'ride_ended' });
    }
  }

  // Finish a ride WITH fare: fare = 1.000đ/100 px travelled (clamped
  // 5.000–20.000đ), 5% tax paid by the passenger on top (LOCKED), driver
  // gets fare + night bonus (SYSTEM, max 6.000đ). An NPC passenger's fare
  // is paid by SYSTEM (the NPC has no wallet).
  _completeTaxiRide(driverId, how) {
    const ride = this.taxiRides.get(driverId);
    if (!ride) return null;
    this.taxiRides.delete(driverId);
    const driver = this.state.players.get(driverId);
    const econ = this.economy.get(driverId);
    if (!driver || !econ) return null;
    driver.passengerId = '';
    const fare = M3.taxiFare(ride.distancePx, M3.isNightWorld(this.state.worldTime));
    // Wave 1 item 2 (SRS §6.3, §5.7): min-trip + impossible-speed guard.
    // Straight-line pickup -> dropoff distance: trips shorter than
    // TAXI_MIN_TRIP_PX (600 px) pay 0. And a trip completed faster than
    // 360 px/s straight-line is impossible (max legit speed is 324 px/s)
    // — e.g. a teleport — so it also pays 0. The ride still completes
    // normally (no crash, no stranded passenger); the taxi_result notes
    // the rule via reason/minTrip/tooFast.
    const pickupX = typeof ride.pickupX === 'number' ? ride.pickupX : driver.x;
    const pickupY = typeof ride.pickupY === 'number' ? ride.pickupY : driver.y;
    const straightPx = dist(pickupX, pickupY, driver.x, driver.y);
    const elapsedSec = Math.max(0, (Date.now() - (ride.startedAt || Date.now())) / 1000);
    const minTrip = straightPx < M3.TAXI_MIN_TRIP_PX;
    const tooFast = !minTrip && straightPx > 0 && elapsedSec < straightPx / 360;
    if (minTrip || tooFast) {
      const reason = minTrip ? 'MIN_TRIP' : 'TOO_FAST';
      if (ride.kind === 'player') {
        const pass = this.state.players.get(ride.passengerId);
        if (pass) pass.passengerId = '';
        this._sendTo(ride.passengerId, 'taxi_result', {
          type: 'taxi', ok: true, action: 'dropoff', fare: 0, tax: 0,
          paid: 0, driverName: driver.name, reason, minTrip, tooFast,
          distancePx: Math.round(straightPx),
        });
      }
      this._sendTo(driverId, 'taxi_result', {
        type: 'taxi', ok: true, action: 'dropoff', how: how || 'DROPOFF',
        fare: 0, tax: 0, nightBonus: 0, received: 0,
        distancePx: Math.round(straightPx), reason, minTrip, tooFast,
        cash: driver.cash, bank: driver.bank,
      });
      console.log(`[city] taxi ${driver.name} ride ${Math.round(straightPx)}px fare 0 (${reason}, ${elapsedSec.toFixed(1)}s)`);
      return { fare: 0, tax: 0, passengerPays: 0, driverReceives: 0, nightBonus: 0, minTrip, tooFast, reason };
    }
    if (ride.kind === 'player') {
      const pass = this.state.players.get(ride.passengerId);
      const passEcon = this.economy.get(ride.passengerId);
      if (pass && passEcon) {
        pass.passengerId = '';
        // Passenger pays fare + 5% tax; not enough money -> the driver
        // gets only what was actually paid (fare part) + the SYSTEM night
        // bonus — never negative, never debt, never a SYSTEM subsidy of
        // the missing fare (same rule as the hospital fee).
        const charged = this._deductCashBank(pass, fare.passengerPays);
        const farePaid = Math.min(fare.fare, charged.paid);
        const taxPaid = Math.max(0, charged.paid - fare.fare);
        const driverGets = farePaid + fare.nightBonus;
        driver.cash += driverGets;
        this._econLog(passEcon, 'taxi_fare', -charged.paid, { driver_id: driverId, distance_px: Math.round(ride.distancePx) });
        if (taxPaid > 0) this._econLog(passEcon, 'tax', -taxPaid, { taxi: true });
        this._econLog(econ, 'taxi_fare', driverGets, { passenger_id: ride.passengerId, distance_px: Math.round(ride.distancePx) });
        this._sendTo(ride.passengerId, 'taxi_result', {
          type: 'taxi', ok: true, action: 'dropoff', fare: fare.fare, tax: fare.tax,
          paid: charged.paid, driverName: driver.name,
        });
        this._sendTo(driverId, 'taxi_result', {
          type: 'taxi', ok: true, action: 'dropoff', how: how || 'DROPOFF',
          fare: fare.fare, tax: fare.tax, nightBonus: fare.nightBonus,
          received: driverGets, distancePx: Math.round(ride.distancePx),
          cash: driver.cash, bank: driver.bank,
        });
        console.log(`[city] taxi ${driver.name} completed player ride ${Math.round(ride.distancePx)}px fare ${fare.fare}đ (paid ${charged.paid}đ, +${fare.nightBonus}đ night)`);
        return fare;
      }
    } else {
      // NPC passenger: SYSTEM pays the fare; driver still gets the fare +
      // night bonus (the city subsidises NPC rides so drivers earn even
      // when the room is empty).
      driver.cash += fare.driverReceives;
      this._econLog(econ, 'taxi_fare', fare.driverReceives, {
        passenger: 'npc', npc_id: ride.npcId, distance_px: Math.round(ride.distancePx),
      });
    }
    this._sendTo(driverId, 'taxi_result', {
      type: 'taxi', ok: true, action: 'dropoff', how: how || 'DROPOFF',
      fare: fare.fare, tax: fare.tax, nightBonus: fare.nightBonus,
      received: fare.driverReceives, distancePx: Math.round(ride.distancePx),
      cash: driver.cash, bank: driver.bank,
    });
    console.log(`[city] taxi ${driver.name} completed ride ${Math.round(ride.distancePx)}px fare ${fare.fare}đ (+${fare.nightBonus}đ night)`);
    return fare;
  }

  _onTaxi(client, msg) {
    const player = this.state.players.get(client.sessionId);
    const econ = this.economy.get(client.sessionId);
    if (!player || !econ || !msg || typeof msg !== 'object') return;
    const action = msg.action;
    const now = Date.now();
    const send = (m) => client.send('taxi_result', Object.assign({ type: 'taxi' }, m));

    if (action === 'toggle') {
      // "Nhận khách" mode: only for the taxi_driver job with a motorbike.
      // Bicycle cannot carry a passenger (§8.1).
      if (player.job !== 'taxi_driver') { send({ ok: false, error: 'NOT_TAXI_DRIVER' }); return; }
      const veh = this.vehicles.get(client.sessionId);
      if (!veh || !veh.motorbike) { send({ ok: false, error: 'NO_MOTORBIKE' }); return; }
      const on = !this.taxiMode.has(client.sessionId);
      if (on) this.taxiMode.add(client.sessionId);
      else this.taxiMode.delete(client.sessionId);
      send({ ok: true, action: 'toggle', taxiMode: on });
      return;
    }

    if (action === 'invite') {
      // Driver invites a real player to ride along.
      if (player.job !== 'taxi_driver') { send({ ok: false, error: 'NOT_TAXI_DRIVER' }); return; }
      if (player.vehicleId !== 'motorbike') { send({ ok: false, error: 'NOT_RIDING_MOTORBIKE' }); return; }
      if (this.taxiRides.has(client.sessionId)) { send({ ok: false, error: 'ALREADY_RIDING' }); return; }
      const target = msg.targetId ? this.state.players.get(msg.targetId) : null;
      if (!target || this.bots.has(msg.targetId)) { send({ ok: false, error: 'INVALID_TARGET' }); return; }
      if (target.isFainted) { send({ ok: false, error: 'TARGET_FAINTED' }); return; }
      if (target.vehicleId) { send({ ok: false, error: 'TARGET_RIDING' }); return; }
      if (dist(player.x, player.y, target.x, target.y) > M3.PICKUP_RANGE) {
        send({ ok: false, error: 'TOO_FAR' }); return;
      }
      this.taxiInvites.set(msg.targetId, { driverId: client.sessionId, at: now });
      this._sendTo(msg.targetId, 'taxi_result', {
        type: 'taxi', ok: true, action: 'invited',
        driverId: client.sessionId, driverName: player.name,
      });
      send({ ok: true, action: 'invite', targetId: msg.targetId });
      return;
    }

    if (action === 'accept') {
      const inv = this.taxiInvites.get(client.sessionId);
      if (!inv || inv.driverId !== msg.driverId) { send({ ok: false, error: 'NO_INVITE' }); return; }
      if (now - inv.at > 30000) {
        this.taxiInvites.delete(client.sessionId);
        send({ ok: false, error: 'INVITE_EXPIRED' }); return;
      }
      const driver = this.state.players.get(inv.driverId);
      if (!driver || driver.vehicleId !== 'motorbike' || this.taxiRides.has(inv.driverId)) {
        this.taxiInvites.delete(client.sessionId);
        send({ ok: false, error: 'DRIVER_GONE' }); return;
      }
      if (dist(player.x, player.y, driver.x, driver.y) > M3.PICKUP_RANGE) {
        send({ ok: false, error: 'TOO_FAR' }); return;
      }
      this.taxiInvites.delete(client.sessionId);
      driver.passengerId = client.sessionId;
      player.passengerId = inv.driverId;
      this.taxiRides.set(inv.driverId, {
        passengerId: client.sessionId, kind: 'player', npcId: null,
        destX: 0, destY: 0, poiName: null, distancePx: 0, startedAt: now,
        pickupX: driver.x, pickupY: driver.y,
      });
      this._sendTo(inv.driverId, 'taxi_result', { type: 'taxi', ok: true, action: 'pickup', passengerId: client.sessionId, passengerName: player.name });
      send({ ok: true, action: 'accept', driverId: inv.driverId, driverName: driver.name });
      return;
    }

    if (action === 'decline') {
      const inv = this.taxiInvites.get(client.sessionId);
      if (inv) {
        this.taxiInvites.delete(client.sessionId);
        this._sendTo(inv.driverId, 'taxi_result', { type: 'taxi', ok: false, error: 'DECLINED', action: 'invite' });
      }
      send({ ok: true, action: 'decline' });
      return;
    }

    if (action === 'pickup') {
      // Driver picks up an NPC wandering customer.
      if (player.job !== 'taxi_driver') { send({ ok: false, error: 'NOT_TAXI_DRIVER' }); return; }
      if (player.vehicleId !== 'motorbike') { send({ ok: false, error: 'NOT_RIDING_MOTORBIKE' }); return; }
      if (this.taxiRides.has(client.sessionId)) { send({ ok: false, error: 'ALREADY_RIDING' }); return; }
      const cust = msg.npcId ? this.taxiCustomers.get(msg.npcId) : null;
      const npc = msg.npcId ? this.state.npcs.get(msg.npcId) : null;
      if (!cust || !npc) { send({ ok: false, error: 'INVALID_TARGET' }); return; }
      if (dist(player.x, player.y, npc.x, npc.y) > M3.PICKUP_RANGE) {
        send({ ok: false, error: 'TOO_FAR' }); return;
      }
      this.taxiCustomers.delete(msg.npcId);
      this.state.npcs.delete(msg.npcId);
      player.passengerId = msg.npcId;
      this.taxiRides.set(client.sessionId, {
        passengerId: msg.npcId, kind: 'npc', npcId: msg.npcId,
        destX: cust.destX, destY: cust.destY, poiName: cust.poiName,
        distancePx: 0, startedAt: now,
        pickupX: player.x, pickupY: player.y,
        passengerName: cust.personaName || 'Khách vãng lai',
      });
      // Phát câu thoại của khách chào tài xế qua chat bubble / chat log
      const speech = cust.line || `Chở tôi tới ${cust.poiName || 'điểm đến'} nhé!`;
      this.broadcast('chat_message', {
        fromId: msg.npcId, fromName: cust.personaName || 'Khách vãng lai',
        channel: 'nearby', text: speech, targetId: client.sessionId, at: now,
      });
      send({
        ok: true, action: 'pickup', npcId: msg.npcId,
        destX: cust.destX, destY: cust.destY, poiName: cust.poiName,
        passengerName: cust.personaName || 'Khách vãng lai',
        speech: speech,
      });
      console.log(`[city] taxi ${player.name} picked up ${cust.personaName || 'NPC'} -> ${cust.poiName} (${cust.destX},${cust.destY})`);
      return;
    }

    if (action === 'dropoff') {
      if (!this.taxiRides.has(client.sessionId)) { send({ ok: false, error: 'NO_RIDE' }); return; }
      const fare = this._completeTaxiRide(client.sessionId, 'DROPOFF');
      if (!fare) send({ ok: false, error: 'NO_RIDE' });
      return;
    }

    if (action === 'leave') {
      // Passenger gets off: the ride ends with the fare for the distance
      // travelled so far (same as a driver dropoff).
      for (const [driverId, ride] of this.taxiRides) {
        if (ride.passengerId === client.sessionId) {
          this._completeTaxiRide(driverId, 'PASSENGER_LEFT');
          send({ ok: true, action: 'leave' });
          return;
        }
      }
      send({ ok: false, error: 'NO_RIDE' });
      return;
    }

    if (action === 'status') {
      const ride = this.taxiRides.get(client.sessionId);
      const customers = [];
      for (const [npcId] of this.taxiCustomers) {
        const npc = this.state.npcs.get(npcId);
        if (npc) customers.push({ npcId, x: npc.x, y: npc.y });
      }
      send({
        ok: true, action: 'status',
        taxiMode: this.taxiMode.has(client.sessionId),
        ride: ride ? {
          kind: ride.kind, passengerId: ride.passengerId,
          destX: ride.destX, destY: ride.destY, poiName: ride.poiName,
          distancePx: Math.round(ride.distancePx),
        } : null,
        customers,
        invitedBy: (this.taxiInvites.get(client.sessionId) || {}).driverId || null,
      });
      return;
    }

    send({ ok: false, error: 'BAD_ACTION', action: action || null });
  }

  // ---------------------------------------------------------------- M4 motel (§8.2)
  _onMotel(client, msg) {
    const player = this.state.players.get(client.sessionId);
    const econ = this.economy.get(client.sessionId);
    if (!player || !econ || !msg || typeof msg !== 'object') return;
    const action = msg.action;
    const now = Date.now();
    const send = (m) => client.send('motel_result', Object.assign({ type: 'motel' }, m));
    let room = this.motel.get(client.sessionId);

    if (action === 'rent' || action === 'renew') {
      if (dist(player.x, player.y, MOTEL_POS.x, MOTEL_POS.y) > ECON_RANGE) {
        send({ ok: false, error: 'TOO_FAR' }); return;
      }
      if (action === 'renew' && !room) { send({ ok: false, error: 'NO_ROOM' }); return; }
      if (action === 'rent' && room && M3.motelIsActive(room.expiresAt, now)) {
        send({ ok: false, error: 'ALREADY_RENTED', expiresAt: room.expiresAt }); return;
      }
      // Renewal extends from the OLD expiresAt, max 7 days ahead (§8.2).
      const newExpiry = action === 'renew'
        ? M3.motelRenewExpiry(room.expiresAt, now)
        : now + M3.MOTEL_RENT_HOURS * 3600 * 1000;
      if (newExpiry - now > M3.MOTEL_RENEW_MAX_DAYS * 24 * 3600 * 1000) {
        send({ ok: false, error: 'RENEW_LIMIT' }); return;
      }
      const paid = this._deductCashBank(player, M3.MOTEL_RENT);
      if (!paid.ok) { send({ ok: false, error: 'INSUFFICIENT_FUNDS', need: M3.MOTEL_RENT }); return; }
      if (!room) { room = { expiresAt: 0, chest: new Map() }; this.motel.set(client.sessionId, room); }
      room.expiresAt = newExpiry;
      player.roomExpiresAt = newExpiry;
      this._econLog(econ, 'asset_rent', -M3.MOTEL_RENT, { asset_type: 'room', asset_code: 'motel_01', expires_at: newExpiry });
      send({ ok: true, action, expiresAt: newExpiry, cash: player.cash, bank: player.bank });
      console.log(`[city] ${player.name} ${action} motel room until ${new Date(newExpiry).toISOString()}`);
      return;
    }

    if (action === 'chest_put' || action === 'chest_take') {
      if (!room || M3.motelChestState(room.expiresAt, now) !== 'active') {
        send({ ok: false, error: 'CHEST_LOCKED', state: room ? M3.motelChestState(room.expiresAt, now) : 'none' });
        return;
      }
      const itemId = msg.itemId;
      const qty = Math.max(1, Math.min(99, (msg.qty | 0) || 1));
      const item = SHOP_ITEMS[itemId];
      if (!item) { send({ ok: false, error: 'ITEM_NOT_FOUND' }); return; }
      if (action === 'chest_put') {
        const have = econ.inventory.get(itemId) || 0;
        if (have < qty) { send({ ok: false, error: 'NO_ITEM' }); return; }
        if (!room.chest.has(itemId) && room.chest.size >= M3.MOTEL_CHEST_SLOTS) {
          send({ ok: false, error: 'CHEST_FULL' }); return;
        }
        econ.inventory.set(itemId, have - qty);
        room.chest.set(itemId, (room.chest.get(itemId) || 0) + qty);
      } else {
        const stored = room.chest.get(itemId) || 0;
        if (stored < qty) { send({ ok: false, error: 'NO_ITEM' }); return; }
        room.chest.set(itemId, stored - qty);
        if (room.chest.get(itemId) <= 0) room.chest.delete(itemId);
        econ.inventory.set(itemId, (econ.inventory.get(itemId) || 0) + qty);
      }
      const chest = {};
      for (const [k, v] of room.chest) chest[k] = v;
      this._schedulePersist(client.sessionId);
      send({ ok: true, action, itemId, qty, chest, inventory: this._econInventoryObj(econ) });
      return;
    }

    if (action === 'status') {
      const chest = {};
      if (room) for (const [k, v] of room.chest) chest[k] = v;
      send({
        ok: true, action: 'status',
        expiresAt: room ? room.expiresAt : 0,
        chestState: room ? M3.motelChestState(room.expiresAt, now) : 'none',
        chest,
        inventory: this._econInventoryObj(econ),
        cash: player.cash, bank: player.bank,
      });
      return;
    }

    send({ ok: false, error: 'BAD_ACTION', action: action || null });
  }

  // ---------------------------------------------------------------- jobs (M3: §3.4 job choice, §6 Shipper)
  _syncOrderState(player, order) {
    if (!player) return;
    if (!order) {
      player.orderStatus = 'none'; player.orderId = '';
      player.orderX = 0; player.orderY = 0; player.orderDeadline = 0; player.orderReward = 0;
      player.orderPickupX = 0; player.orderPickupY = 0; player.orderPickupName = ''; player.orderPickupId = '';
    } else {
      player.orderStatus = 'accepted'; player.orderId = order.id;
      player.orderX = order.targetX; player.orderY = order.targetY;
      player.orderDeadline = order.deadlineAt; player.orderReward = order.reward;
      player.orderPickupX = order.pickupX; player.orderPickupY = order.pickupY;
      player.orderPickupName = order.pickupName; player.orderPickupId = order.pickupId;
    }
  }

  // Release an order slot back to the pool with a FRESH random target, so
  // the next player always gets a different order (§6.2 ORDER_TAKEN rule).
  // The pickup source is re-rolled too (50% warehouse / 50% shop), so the
  // pool's mix stays random instead of freezing on the first 12 sources.
  _releaseOrderSlot(order) {
    if (!order) return;
    const slot = this.orderPool.find((s) => s.id === order.slotId);
    if (!slot) return;
    slot.lockedBy = null;
    const src = M3.pickOrderSource();
    slot.pickupId = src.id; slot.pickupName = src.name; slot.pickupX = src.x; slot.pickupY = src.y;
    const t = M3.pickDeliveryPoint(null, src.id);
    slot.targetX = t.x; slot.targetY = t.y; slot.poiName = t.poiName;
  }

  // Fail the player's active order (faint mid-order, §6.2): no reward, no
  // extra penalty beyond the faint itself. Notifies the client.
  _failActiveOrder(sessionId, reason) {
    const jobEntry = this.jobs.get(sessionId);
    if (!jobEntry || !jobEntry.order) return;
    const order = jobEntry.order;
    order.status = 'failed';
    this._releaseOrderSlot(order);
    jobEntry.order = null;
    const player = this.state.players.get(sessionId);
    this._syncOrderState(player, null);
    this._sendTo(sessionId, 'job_result', { type: 'shipper', ok: false, error: 'FAILED', orderId: order.id, reason: reason || 'fainted' });
  }

  _onJob(client, msg) {
    const player = this.state.players.get(client.sessionId);
    if (!player || !msg || typeof msg !== 'object') return;
    const job = msg.job;
    if (!M3.JOBS.includes(job)) {
      client.send('job_result', { type: 'job', ok: false, error: 'BAD_JOB', job: job || null });
      return;
    }
    const jobEntry = this.jobs.get(client.sessionId);
    // Cannot abandon Shipper mid-order or Taxi mid-ride.
    if (jobEntry && jobEntry.order && job !== 'shipper') {
      client.send('job_result', { type: 'job', ok: false, error: 'ACTIVE_ORDER' });
      return;
    }
    if (job !== 'taxi_driver' && this.taxiRides.has(client.sessionId)) {
      client.send('job_result', { type: 'job', ok: false, error: 'ACTIVE_RIDE' });
      return;
    }
    // M4: leaving the taxi_driver job turns "Nhận khách" off.
    if (job !== 'taxi_driver') this.taxiMode.delete(client.sessionId);
    player.job = job;
    this._schedulePersist(client.sessionId);
    client.send('job_result', { type: 'job', ok: true, job });
    console.log(`[city] ${player.name} job -> ${job}`);
  }

  _onShipper(client, msg) {
    const player = this.state.players.get(client.sessionId);
    const jobEntry = this.jobs.get(client.sessionId);
    const econ = this.economy.get(client.sessionId);
    if (!player || !jobEntry || !econ || !msg || typeof msg !== 'object') return;
    const action = msg.action;
    const now = Date.now();

    if (action === 'accept') {
      if (player.job !== 'shipper') {
        client.send('job_result', { type: 'shipper', ok: false, error: 'NOT_SHIPPER' });
        return;
      }
      if (player.isFainted) {
        client.send('job_result', { type: 'shipper', ok: false, error: 'FAINTED' });
        return;
      }
      if (jobEntry.order) {
        client.send('job_result', { type: 'shipper', ok: false, error: 'ALREADY_HAVE_ORDER', orderId: jobEntry.order.id });
        return;
      }
      if (now < jobEntry.cancelCooldownUntil) {
        client.send('job_result', {
          type: 'shipper', ok: false, error: 'COOLDOWN',
          retryAfterSec: Math.ceil((jobEntry.cancelCooldownUntil - now) / 1000),
        });
        return;
      }
      // Multi-shop (user 2026-11-25): accept at ANY pickup source — the
      // nearest source to the player — and take a free slot FOR that source.
      // Standing nowhere near a source -> TOO_FAR (as before); near a source
      // whose slots are all taken -> ORDER_TAKEN ("thử cửa hàng khác").
      const nearSrc = M3.nearestShipperSource(player.x, player.y);
      if (!nearSrc || nearSrc.distance > M3.SHIPPER_RANGE) {
        client.send('job_result', { type: 'shipper', ok: false, error: 'TOO_FAR' });
        return;
      }
      const slot = this.orderPool.find((s) => !s.lockedBy && s.pickupId === nearSrc.id);
      if (!slot) {
        client.send('job_result', { type: 'shipper', ok: false, error: 'ORDER_TAKEN' });
        return;
      }
      slot.lockedBy = client.sessionId;
      const distance = Math.round(dist(player.x, player.y, slot.targetX, slot.targetY));
      // M4 (§6.3, §6.4): the deadline uses the speed of the vehicle the
      // player is RIDING at accept time (walk 180 / bicycle 234 /
      // motorbike 324) and is LOCKED — changing vehicle mid-order does not
      // change it. The reward uses the LOCKED pay multiplier for that
      // vehicle (walk x1.00 / bicycle x1.30 / motorbike x2.00).
      const acceptSpeed = M3.vehicleSpeed(player.vehicleId, player.fuel, player.durability);
      const seconds = M3.deliverySeconds(distance, acceptSpeed);
      const order = {
        id: slot.id + '-' + (++this.orderSeq),
        slotId: slot.id, targetX: slot.targetX, targetY: slot.targetY, poiName: slot.poiName,
        pickupId: slot.pickupId, pickupName: slot.pickupName, pickupX: slot.pickupX, pickupY: slot.pickupY,
        distance, reward: M3.deliveryRewardFor(distance, M3.isNightWorld(this.state.worldTime), player.vehicleId),
        vehicleId: player.vehicleId || '',
        deadlineAt: now + seconds * 1000, idempotencyKey: randomUUID(),
        status: 'accepted', jobType: 'delivery', userId: client.sessionId,
      };
      jobEntry.order = order;
      this._syncOrderState(player, order);
      client.send('job_result', {
        type: 'shipper', ok: true, action: 'accept',
        order: {
          id: order.id, targetX: order.targetX, targetY: order.targetY, poiName: order.poiName,
          pickupId: order.pickupId, pickupName: order.pickupName, pickupX: order.pickupX, pickupY: order.pickupY,
          distance: order.distance, reward: order.reward, deadlineAt: order.deadlineAt,
          secondsLeft: seconds, vehicleId: order.vehicleId,
        },
      });
      console.log(`[city] ${player.name} accepted ${order.id} @${order.pickupName} -> (${order.targetX},${order.targetY}) ${distance}px ${seconds}s reward ${order.reward}đ`);
      return;
    }

    if (action === 'complete') {
      // Idempotency FIRST (§4.3): a retried complete of an already-paid
      // order answers ALREADY_PROCESSED and pays nothing twice.
      if (msg.orderId && jobEntry.completedOrderIds.has(msg.orderId)) {
        client.send('job_result', { type: 'shipper', ok: false, error: 'ALREADY_PROCESSED', orderId: msg.orderId });
        return;
      }
      const order = jobEntry.order;
      if (!order || (msg.orderId && msg.orderId !== order.id)) {
        client.send('job_result', { type: 'shipper', ok: false, error: 'NO_ORDER' });
        return;
      }
      if (player.isFainted) {
        client.send('job_result', { type: 'shipper', ok: false, error: 'FAINTED' });
        return;
      }
      if (now > order.deadlineAt) {
        order.status = 'expired';
        this._releaseOrderSlot(order);
        jobEntry.order = null;
        this._syncOrderState(player, null);
        client.send('job_result', { type: 'shipper', ok: false, error: 'EXPIRED', orderId: order.id });
        return;
      }
      if (dist(player.x, player.y, order.targetX, order.targetY) > M3.DELIVER_RANGE) {
        client.send('job_result', { type: 'shipper', ok: false, error: 'TOO_FAR', needPx: M3.DELIVER_RANGE });
        return;
      }
      order.status = 'delivered';
      jobEntry.completedOrderIds.add(order.id);
      this._releaseOrderSlot(order);
      jobEntry.order = null;
      this._syncOrderState(player, null);
      player.cash += order.reward;
      this._econLog(econ, 'job_reward', order.reward, {
        job: 'delivery', delivery_id: order.id, distance_px: order.distance,
        vehicle_id: order.vehicleId || 'foot',
        idempotency_key: order.idempotencyKey,
      });
      client.send('job_result', {
        type: 'shipper', ok: true, action: 'complete',
        orderId: order.id, reward: order.reward, cash: player.cash, bank: player.bank,
      });
      console.log(`[city] ${player.name} delivered ${order.id} +${order.reward}đ (cash ${player.cash})`);
      return;
    }

    if (action === 'cancel') {
      const order = jobEntry.order;
      if (!order) {
        client.send('job_result', { type: 'shipper', ok: false, error: 'NO_ORDER' });
        return;
      }
      order.status = 'cancelled';
      this._releaseOrderSlot(order);
      jobEntry.order = null;
      this._syncOrderState(player, null);
      jobEntry.cancelCooldownUntil = now + M3.ORDER_CANCEL_COOLDOWN_S * 1000;
      client.send('job_result', { type: 'shipper', ok: true, action: 'cancel', orderId: order.id });
      console.log(`[city] ${player.name} cancelled ${order.id} (10 s cooldown)`);
      return;
    }

    if (action === 'status') {
      const order = jobEntry.order;
      client.send('job_result', {
        type: 'shipper', ok: true, action: 'status',
        order: order ? {
          id: order.id, targetX: order.targetX, targetY: order.targetY, poiName: order.poiName,
          distance: order.distance, reward: order.reward, deadlineAt: order.deadlineAt,
          secondsLeft: Math.max(0, Math.ceil((order.deadlineAt - now) / 1000)),
        } : null,
        cancelCooldownSec: Math.max(0, Math.ceil((jobEntry.cancelCooldownUntil - now) / 1000)),
      });
      return;
    }

    client.send('job_result', { type: 'shipper', ok: false, error: 'BAD_ACTION', action: action || null });
  }

  // ---------------------------------------------------------------- simulation
  _simStep(dtMs) {
    const dt = dtMs / 1000;
    const now = Date.now();
    // Bots: walk to target, pause 3-8 s, pick a new open target.
    // (A bot knocked down by a car stays down 3 s — see _knockDownNpc.)
    for (const [botId, bot] of this.bots) {
      const p = this.state.players.get(botId);
      if (!p) continue;
      if (now < (this._npcDown.get(botId) || 0)) continue;
      if (p.anim === 'waiting') continue; // ambulance victim: lying, not walking
      this._botDodge(bot, p, now);
      this._wander(p, bot, dt);
    }
    for (const [npcId, w] of this.walkers) {
      const n = this.state.npcs.get(npcId);
      if (!n) continue;
      if (now < (this._npcDown.get(npcId) || 0)) continue;
      this._wanderNpc(n, w, dt);
    }
    // Animals: free wander around their home spot (server-authoritative).
    for (const [animalId, a] of this.animals) {
      const n = this.state.npcs.get(animalId);
      if (!n) continue;
      if (now < (this._npcDown.get(animalId) || 0)) continue;
      this._stepAnimal(n, a, dt, now);
    }
    // Traffic: the server steps the shared sim (same seed as the client's
    // offline sim) with the authoritative obstacles, then mirrors the cars
    // into state.vehicles and checks for accidents.
    if (this.traffic && this.traffic.length) {
      const obstacles = [];
      for (const p of this.state.players.values()) {
        if (!p.isFainted) obstacles.push({ x: p.x, y: p.y });
      }
      for (const n of this.state.npcs.values()) obstacles.push({ x: n.x, y: n.y });
      RoadNet.stepTraffic(this.traffic, dt, now, obstacles);
      for (const v of this.traffic) {
        const st = this.state.vehicles.get('vehicle-' + v.id);
        if (st) { st.x = v.x; st.y = v.y; st.heading = v.heading; st.speed = v.speed; }
      }
      this._checkTrafficHits(now);
    }
    // Ambulance (2026-11-28): drive dispatched ambulances toward their
    // victims, carry them back to the hospital.
    this._ambulanceTick(dt, now);
  }

  // Bot 1+2: DODGE — a traffic car approaching within 150px while the
  // bot is on the road makes it hurry across (walker speed boost until
  // it is off the road); on the sidewalk it waits before stepping out.
  // Best-effort only; the knockdown logic is unchanged.
  _botDodge(bot, p, now) {
    const action = RoadNet.dodgeAction(p.x, p.y, this.traffic);
    if (action === 'rush') {
      if (!bot.dodging) { bot.dodging = true; bot.walker.speed = BOT_DODGE_RUSH_SPEED; }
    } else if (action === 'wait') {
      bot.walker.pauseUntil = Math.max(bot.walker.pauseUntil || 0, now + 1200);
    } else if (bot.dodging && !RoadNet.inRoad(p.x, p.y)) {
      bot.dodging = false;
      bot.walker.speed = bot.walkSpeed;
    }
  }

  _wander(p, bot, dt) {
    const w = RoadNet.stepWalker(bot.walker, dt, Date.now());
    const moved = Math.hypot(w.x - p.x, w.y - p.y);
    p.vx = (w.x - p.x) / dt; p.vy = (w.y - p.y) / dt;
    p.x = w.x; p.y = w.y;
    const anim = moved > 0.01 ? 'walk' : 'idle';
    if (p.anim !== anim) p.anim = anim;
  }

  _wanderNpc(n, entry, dt) {
    const w = RoadNet.stepWalker(entry.walker, dt, Date.now());
    n.x = w.x; n.y = w.y; n.targetX = w.x; n.targetY = w.y;
  }

  // Phase C: BOT JOB CHOICE — every ~10 s an idle bot compares the best
  // FREE shipper slot vs the best WAITING taxi customer (M3 pure
  // helpers) and takes the higher expected pay. Bots NEVER lock a real
  // order slot and NEVER touch the real economy: the "work" is visual
  // only (walk to the pickup/destination + a bubble with the earned
  // amount). There is NO shipper bidding/auction (accept is
  // first-come-first-served, §6.2), so there is no auction to compare
  // against — best-pay selection among the existing mechanics only.
  // Bot 1+2 (2026-11-28): the choice is SCORED by pay AND distance
  // (M3.chooseBotJobScored); energy drains while working and the bot
  // eats below the threshold; completed jobs grow virtual savings that
  // buy vehicles (pay x1.30 / x2.00); a pickup-stage job is abandoned
  // when a new offer scores 30% better.
  _botJobTick(now) {
    for (const [botId, bot] of this.bots) {
      const p = this.state.players.get(botId);
      if (!p) continue;
      if (now < (this._npcDown.get(botId) || 0)) continue; // knocked down: wait
      if (p.anim === 'waiting') continue; // ambulance victim: no decisions while down
      if (bot.cafeWith) continue; // walking to / at the cafe with a friend
      // Eating: head to food, restore energy on arrival.
      if (bot.eating) { this._advanceBotEating(botId, bot, p, now); continue; }
      if (!bot.job) {
        if (bot.energy < BOT_EAT_THRESHOLD) { this._startBotEating(botId, bot, p, now); continue; }
        if (now < (bot.nextJobAt || 0)) continue;
        this._decideBotJob(botId, bot, p, now);
      } else {
        // Energy drains while working.
        bot.energy = Math.max(0, bot.energy - BOT_ENERGY_DRAIN);
        this._advanceBotJob(botId, bot, p, now);
        // Re-score while still heading to pickup: switch if a much
        // better offer appeared (never mid-delivery).
        if (bot.job && bot.job.stage === 'pickup' && now >= (bot.job.nextRescoreAt || 0)) {
          bot.job.nextRescoreAt = now + 10000;
          this._maybeSwitchBotJob(botId, bot, p, now);
        }
      }
    }
  }

  // Bot 1+2: NEEDS — a hungry bot (energy < 30) walks to the nearest
  // food spot instead of taking a job, eats ~8 s there, energy back to
  // 100. Gives up after 90 s stuck (partial restore) so it never hangs.
  _startBotEating(botId, bot, p, now) {
    const spot = M3.nearestFoodSpot(p.x, p.y);
    bot.eating = { x: spot.x, y: spot.y, name: spot.name, startedAt: now };
    bot.walker.bias = { x: spot.x, y: spot.y };
    bot.walker.biasWeight = 0.9;
    bot.walker.ignoreHome = true;
    p.chatBubble = 'Đói quá, đi ăn đã!';
    p.chatBubbleUntil = now + CHAT_BUBBLE_MS;
  }
  _advanceBotEating(botId, bot, p, now) {
    const e = bot.eating;
    if (now - e.startedAt > BOT_EAT_TIMEOUT_MS) {
      bot.energy = Math.max(bot.energy, 60);
      bot.eating = null;
      bot.walker.bias = null;
      bot.walker.ignoreHome = false;
      return;
    }
    if (dist(p.x, p.y, e.x, e.y) <= BOT_EAT_ARRIVE_PX) {
      bot.energy = 100;
      bot.eating = null;
      bot.walker.bias = null;
      bot.walker.ignoreHome = false;
      bot.walker.pauseUntil = now + 8000; // sit and eat ~8 s
      p.chatBubble = 'No rồi, làm tiếp thôi!';
      p.chatBubbleUntil = now + CHAT_BUBBLE_MS;
    }
  }

  // Bot 1+2: a bot that takes a job another bot was already heading to
  // "steals" it — the loser loses 2 relationship toward the taker and
  // complains once (throttled 10 s).
  _noteBotJobSteal(botId, kind, pickupX, pickupY, npcId, now) {
    for (const [otherId, other] of this.bots) {
      if (otherId === botId || !other.job) continue;
      const same = kind === 'shipper'
        ? (other.job.kind === 'shipper' && other.job.pickupX === pickupX && other.job.pickupY === pickupY)
        : (other.job.kind === 'taxi' && other.job.npcId === npcId);
      if (!same) continue;
      BotBrain.relAdjust(other.rels, botId, REL_STEAL_DELTA);
      if (now - (other.lastStealBubbleAt || 0) > 10000) {
        other.lastStealBubbleAt = now;
        const op = this.state.players.get(otherId);
        if (op) {
          op.chatBubble = 'Ê, đơn này tui thấy trước mà!';
          op.chatBubbleUntil = now + CHAT_BUBBLE_MS;
        }
      }
    }
  }

  _decideBotJob(botId, bot, p, now) {
    const isNight = M3.isNightWorld(this.state.worldTime);
    const shipper = M3.bestShipperPayFor(this.orderPool, isNight, bot.botVehicle);
    const customers = [];
    for (const [npcId, c] of this.taxiCustomers) {
      const n = this.state.npcs.get(npcId);
      if (!n) continue;
      customers.push({ npcId, x: n.x, y: n.y, destX: c.destX, destY: c.destY, poiName: c.poiName });
    }
    const taxi = M3.bestTaxiPayFor(customers, isNight);
    const kind = M3.chooseBotJobScored(shipper, taxi, p.x, p.y, bot.botVehicle);
    bot.nextJobAt = now + 10000;
    if (!kind) return; // nothing available — stay idle, retry in 10 s
    const walker = bot.walker;
    walker.ignoreHome = true; // jobs can take the bot far from the plaza
    if (kind === 'shipper') {
      const score = M3.botJobScore(shipper.pay, dist(p.x, p.y, shipper.pickupX, shipper.pickupY), bot.botVehicle);
      bot.job = {
        kind: 'shipper', stage: 'pickup',
        pickupX: shipper.pickupX, pickupY: shipper.pickupY,
        targetX: shipper.targetX, targetY: shipper.targetY,
        poiName: shipper.poiName, expectedPay: shipper.pay,
        decidedAt: now, score, nextRescoreAt: now + 10000,
      };
      walker.bias = { x: shipper.pickupX, y: shipper.pickupY };
      walker.biasWeight = 0.9;
      p.chatBubble = 'Đi giao hàng đây! (thưởng ~' + shipper.pay.toLocaleString('vi-VN') + 'đ)';
      p.chatBubbleUntil = now + CHAT_BUBBLE_MS;
      this._noteBotJobSteal(botId, 'shipper', shipper.pickupX, shipper.pickupY, null, now);
    } else {
      const score = M3.botJobScore(taxi.pay, dist(p.x, p.y, taxi.x, taxi.y), '');
      bot.job = {
        kind: 'taxi', stage: 'pickup',
        npcId: taxi.npcId,
        pickupX: taxi.x, pickupY: taxi.y,
        targetX: taxi.destX, targetY: taxi.destY,
        poiName: taxi.poiName, expectedPay: taxi.pay,
        decidedAt: now, score, nextRescoreAt: now + 10000,
      };
      walker.bias = { x: taxi.x, y: taxi.y };
      walker.biasWeight = 0.9;
      p.chatBubble = 'Đi chở khách đây! (thưởng ~' + taxi.pay.toLocaleString('vi-VN') + 'đ)';
      p.chatBubbleUntil = now + CHAT_BUBBLE_MS;
      this._noteBotJobSteal(botId, 'taxi', 0, 0, taxi.npcId, now);
    }
  }

  // Bot 1+2: re-score the best offer while heading to pickup; switch
  // when a new offer scores 30% better than the current job. Never
  // switches to the same target (same pickup / same customer).
  _maybeSwitchBotJob(botId, bot, p, now) {
    const isNight = M3.isNightWorld(this.state.worldTime);
    const shipper = M3.bestShipperPayFor(this.orderPool, isNight, bot.botVehicle);
    const customers = [];
    for (const [npcId, c] of this.taxiCustomers) {
      const n = this.state.npcs.get(npcId);
      if (!n) continue;
      customers.push({ npcId, x: n.x, y: n.y, destX: c.destX, destY: c.destY, poiName: c.poiName });
    }
    const taxi = M3.bestTaxiPayFor(customers, isNight);
    const kind = M3.chooseBotJobScored(shipper, taxi, p.x, p.y, bot.botVehicle);
    if (!kind) return;
    const offer = kind === 'shipper' ? shipper : taxi;
    const sameTarget = kind === 'shipper'
      ? (bot.job.kind === 'shipper' && bot.job.pickupX === offer.pickupX && bot.job.pickupY === offer.pickupY)
      : (bot.job.kind === 'taxi' && bot.job.npcId === offer.npcId);
    if (sameTarget) return;
    const newScore = M3.botJobScore(offer.pay,
      kind === 'shipper' ? dist(p.x, p.y, offer.pickupX, offer.pickupY) : dist(p.x, p.y, offer.x, offer.y),
      kind === 'shipper' ? bot.botVehicle : '');
    if (newScore > (bot.job.score || 0) * BOT_JOB_SWITCH_MIN_GAIN) {
      this._endBotJob(bot, p, now, false);
      this._decideBotJob(botId, bot, p, now);
    }
  }

  _advanceBotJob(botId, bot, p, now) {
    const job = bot.job;
    const walker = bot.walker;
    // Abandon a stale job (bot stuck / target gone) after 3 min.
    if (now - job.decidedAt > BOT_JOB_TIMEOUT_MS) {
      this._endBotJob(bot, p, null);
      return;
    }
    if (job.kind === 'shipper') {
      if (job.stage === 'pickup') {
        if (dist(p.x, p.y, job.pickupX, job.pickupY) <= BOT_JOB_ARRIVE_PX) {
          job.stage = 'deliver';
          walker.bias = { x: job.targetX, y: job.targetY };
          p.chatBubble = 'Đã lấy hàng, đang giao tới ' + (job.poiName || 'điểm giao') + '…';
          p.chatBubbleUntil = now + CHAT_BUBBLE_MS;
        }
      } else if (dist(p.x, p.y, job.targetX, job.targetY) <= BOT_JOB_ARRIVE_PX) {
        p.chatBubble = 'Giao hàng xong! +' + job.expectedPay.toLocaleString('vi-VN') + 'đ';
        p.chatBubbleUntil = now + CHAT_BUBBLE_MS;
        this._endBotJob(bot, p, now, true);
      }
    } else if (job.kind === 'taxi') {
      if (job.stage === 'pickup') {
        // The customer may have despawned (5 min) or been taken — then
        // the job is over; the bot goes back to idle.
        const n = job.npcId ? this.state.npcs.get(job.npcId) : null;
        if (!n) { this._endBotJob(bot, p, now); return; }
        if (dist(p.x, p.y, n.x, n.y) <= BOT_JOB_ARRIVE_PX) {
          // Pick the customer up: remove the waiting NPC (like a real
          // pickup — the client drops the sprite via onNpcRemoved).
          this.taxiCustomers.delete(job.npcId);
          this.state.npcs.delete(job.npcId);
          job.stage = 'dropoff';
          walker.bias = { x: job.targetX, y: job.targetY };
          p.chatBubble = 'Đã đón khách, đang chở tới ' + (job.poiName || 'điểm đến') + '…';
          p.chatBubbleUntil = now + CHAT_BUBBLE_MS;
        }
      } else if (dist(p.x, p.y, job.targetX, job.targetY) <= BOT_JOB_ARRIVE_PX) {
        p.chatBubble = 'Chở khách xong! +' + job.expectedPay.toLocaleString('vi-VN') + 'đ';
        p.chatBubbleUntil = now + CHAT_BUBBLE_MS;
        this._endBotJob(bot, p, now, true);
      }
    }
  }

  // Bot 1+2: a completed job grows the bot's VIRTUAL savings (never
  // real money). At 250.000đ the bot "buys" a bicycle (faster, shipper
  // pay x1.30); at 1.000.000đ a motorbike (pay x2.00) — the LOCKED
  // player prices and multipliers (§6.4). Announced in a bubble.
  _endBotJob(bot, p, now, completed) {
    if (completed && bot.job) {
      bot.virtualSavings += bot.job.expectedPay || 0;
      this._maybeBotBuyVehicle(bot, p, now || Date.now());
    }
    bot.job = null;
    bot.nextJobAt = (now || Date.now()) + 8000 + Math.random() * 8000;
    bot.walker.bias = null;
    bot.walker.ignoreHome = false;
  }
  _maybeBotBuyVehicle(bot, p, now) {
    if (!bot.botVehicle && bot.virtualSavings >= BOT_VEHICLE_BICYCLE) {
      bot.botVehicle = 'bicycle';
      bot.walkSpeed = Math.round(bot.baseSpeed * 1.3);
      bot.walker.speed = bot.walkSpeed;
      p.chatBubble = 'Tiết kiệm đủ tiền, tui mua xe đạp rồi nè!';
      p.chatBubbleUntil = now + CHAT_BUBBLE_MS;
    } else if (bot.botVehicle === 'bicycle' && bot.virtualSavings >= BOT_VEHICLE_MOTORBIKE) {
      bot.botVehicle = 'motorbike';
      bot.walkSpeed = Math.round(bot.baseSpeed * 1.8);
      bot.walker.speed = bot.walkSpeed;
      p.chatBubble = 'Lên đời xe máy rồi, chạy ship nhanh hơn nhiều!';
      p.chatBubbleUntil = now + CHAT_BUBBLE_MS;
    }
  }

  // Bot 1+2: SOCIAL — friendly bots (rel >= +3 both ways) invite each
  // other to the cafe (walk there together, exchange lines on arrival);
  // nearby non-cold bots sometimes chat (library lines, +1 rel each
  // way, 20 s cooldown per pair). Cold pairs (rel <= -3) never chat.
  // Called once per second from _secondTick.
  _botSocialTick(now) {
    const bots = [];
    for (const [id, bot] of this.bots) {
      const p = this.state.players.get(id);
      if (!p || p.anim === 'waiting' || p.isFainted) continue;
      if (now < (this._npcDown.get(id) || 0)) continue;
      bots.push({ id, bot, p });
    }
    const pairKey = (a, b) => (a < b ? a + '|' + b : b + '|' + a);
    // Cafe invites: two idle, friendly bots within 800px walk to the
    // cafe together (5 min cooldown per pair).
    for (let i = 0; i < bots.length; i++) {
      for (let j = i + 1; j < bots.length; j++) {
        const a = bots[i], b = bots[j];
        if (a.bot.job || b.bot.job || a.bot.eating || b.bot.eating) continue;
        if (a.bot.cafeWith || b.bot.cafeWith) continue;
        if (BotBrain.relGet(a.bot.rels, b.id) < BotBrain.REL_FRIENDLY) continue;
        if (BotBrain.relGet(b.bot.rels, a.id) < BotBrain.REL_FRIENDLY) continue;
        const key = pairKey(a.id, b.id);
        if (now < (this._botCafeCooldown.get(key) || 0)) continue;
        if (dist(a.p.x, a.p.y, b.p.x, b.p.y) > 800) continue;
        this._botCafeCooldown.set(key, now + BOT_CAFE_COOLDOWN_MS);
        a.bot.cafeWith = b.id; b.bot.cafeWith = a.id;
        a.bot.cafeUntil = now + BOT_CAFE_TIMEOUT_MS;
        b.bot.cafeUntil = now + BOT_CAFE_TIMEOUT_MS;
        a.bot.walker.bias = { x: CAFE_POS.x, y: CAFE_POS.y };
        a.bot.walker.biasWeight = 0.9; a.bot.walker.ignoreHome = true;
        b.bot.walker.bias = { x: CAFE_POS.x, y: CAFE_POS.y };
        b.bot.walker.biasWeight = 0.9; b.bot.walker.ignoreHome = true;
        a.p.chatBubble = 'Đi cà phê không?';
        a.p.chatBubbleUntil = now + CHAT_BUBBLE_MS;
      }
    }
    // Cafe arrival: both there -> exchange a line each (once, by the
    // lower id), warm the relationship a little, then part ways.
    for (const e of bots) {
      if (!e.bot.cafeWith) continue;
      const other = this.bots.get(e.bot.cafeWith);
      const op = other ? this.state.players.get(e.bot.cafeWith) : null;
      if (!other || !op) { e.bot.cafeWith = null; e.bot.walker.bias = null; continue; }
      if (now > e.bot.cafeUntil) { e.bot.cafeWith = null; e.bot.walker.bias = null; continue; }
      if (dist(e.p.x, e.p.y, CAFE_POS.x, CAFE_POS.y) <= BOT_CAFE_ARRIVE_PX &&
          dist(op.x, op.y, CAFE_POS.x, CAFE_POS.y) <= BOT_CAFE_ARRIVE_PX) {
        if (e.id < e.bot.cafeWith) {
          const lineA = BotBrain.pickChatterLine(e.bot.personaId, other.personaId);
          const lineB = BotBrain.pickChatterLine(other.personaId, e.bot.personaId);
          e.p.chatBubble = lineA; e.p.chatBubbleUntil = now + CHAT_BUBBLE_MS;
          this.broadcast('chat', { fromId: e.id, fromName: e.p.name, channel: 'nearby', text: lineA, targetId: null, at: now });
          op.chatBubble = lineB; op.chatBubbleUntil = now + CHAT_BUBBLE_MS;
          this.broadcast('chat', { fromId: e.bot.cafeWith, fromName: op.name, channel: 'nearby', text: lineB, targetId: null, at: now });
          BotBrain.relAdjust(e.bot.rels, e.bot.cafeWith, 0.5);
          BotBrain.relAdjust(other.rels, e.id, 0.5);
        }
        e.bot.cafeWith = null; e.bot.walker.bias = null;
      }
    }
    // Bot-to-bot chatter: nearby pairs exchange a line sometimes.
    for (let i = 0; i < bots.length; i++) {
      for (let j = i + 1; j < bots.length; j++) {
        const a = bots[i], b = bots[j];
        if (a.bot.cafeWith || b.bot.cafeWith) continue;
        if (dist(a.p.x, a.p.y, b.p.x, b.p.y) > 300) continue;
        if (BotBrain.relGet(a.bot.rels, b.id) <= BotBrain.REL_COLD) continue;
        if (BotBrain.relGet(b.bot.rels, a.id) <= BotBrain.REL_COLD) continue;
        const key = pairKey(a.id, b.id);
        if (now < (this._botChatCooldown.get(key) || 0)) continue;
        this._botChatCooldown.set(key, now + BOT_CHAT_COOLDOWN_MS);
        if (Math.random() < 0.5) continue; // only sometimes
        const line = BotBrain.pickChatterLine(a.bot.personaId, b.bot.personaId);
        a.p.chatBubble = line; a.p.chatBubbleUntil = now + CHAT_BUBBLE_MS;
        this.broadcast('chat', { fromId: a.id, fromName: a.p.name, channel: 'nearby', text: line, targetId: null, at: now });
        BotBrain.relAdjust(a.bot.rels, b.id, 1);
        BotBrain.relAdjust(b.bot.rels, a.id, 1);
        // 50% the other answers back after 1-3 s (normal reply path).
        if (Math.random() < 0.5) {
          this._scheduleBotReply(b.id, line, a.p.name, a.id, 'nearby');
        }
      }
    }
  }

  // Animals wander freely around their home spot (mirror of the client's
  // spawnAnimal/updateAnimals): pick a target within ANIMAL_WANDER_R that
  // is an open point and whose straight path never crosses a road or a
  // blocked point, walk to it at the animal's speed, pause 3-8 s, repeat.
  // Knocked-down animals (hit by a car) are held still by _simStep.
  _stepAnimal(n, a, dt, now) {
    if (now < a.pauseUntil) return;
    const dx = a.targetX - n.x, dy = a.targetY - n.y;
    const d = Math.hypot(dx, dy);
    if (d < 4) {
      a.pauseUntil = now + 3000 + Math.random() * 5000;
      for (let t = 0; t < 30; t++) {
        const tx = n.x + (Math.random() * 2 - 1) * ANIMAL_WANDER_R;
        const ty = n.y + (Math.random() * 2 - 1) * ANIMAL_WANDER_R;
        if (!Colliders.isOpenPoint(tx, ty)) continue;
        let ok = true;
        for (let s = 0; s <= 20; s++) {
          const px = n.x + (tx - n.x) * s / 20, py = n.y + (ty - n.y) * s / 20;
          if (RoadNet.inRoad(px, py) || blocked(px, py, 14)) { ok = false; break; }
        }
        if (ok) { a.targetX = tx; a.targetY = ty; break; }
      }
      n.targetX = a.targetX; n.targetY = a.targetY;
      return;
    }
    const step = a.speed * dt;
    const ratio = Math.min(1, step / d);
    n.x += dx * ratio; n.y += dy * ratio;
    n.targetX = a.targetX; n.targetY = a.targetY;
  }

  // Traffic accidents (2026-11-28): a car that is braking for a pedestrian
  // still hits them when the pedestrian is closer than the car's braking
  // distance (v²/(2·DEC)) — too close to stop in time. Applies to players,
  // bots and NPCs (incl. animals) standing ON the road (sidewalk
  // pedestrians are never hit — cars cannot reach them). Fainted players
  // are skipped (already down). One car cannot multi-hit the same person:
  // 3 s cooldown per person.
  _checkTrafficHits(now) {
    for (const v of this.traffic) {
      if (v.speed <= ACCIDENT_MIN_SPEED) continue;
      for (const [id, p] of this.state.players) {
        if (p.isFainted) continue;
        if (p.anim === 'waiting') continue; // already down, ambulance on the way
        if (!RoadNet.inRoad(p.x, p.y)) continue;
        if (!RoadNet.hitVehicle(p.x, p.y, 16, v)) continue;
        this._hitPlayer(id, p, v, now);
      }
      for (const [id, n] of this.state.npcs) {
        if (!RoadNet.inRoad(n.x, n.y)) continue;
        if (!RoadNet.hitVehicle(n.x, n.y, 16, v)) continue;
        this._knockDownNpc(id, n.name, n.x, n.y, now);
      }
    }
  }

  // Player hit by traffic (exact user numbers, 2026-11-28): lose 30% of
  // CASH (not bank), lose 10 HP. NO hospital revive fee on top — the
  // user specified only 30% money + 10 HP + hospital. A ridden vehicle
  // is parked at the accident spot (like dismount) and any taxi ride
  // ends with the fare so far. The active shipper order is KEPT (the
  // player can walk back from the hospital). A hit that would drop HP
  // to 0 or below is a normal faint instead: no 30% loss — the faint
  // flow (50% cash, 60 s, hospital fee) takes over via _secondTick.
  // Ambulance (2026-11-28): NO instant teleport any more — the victim
  // lies down (anim 'waiting', cannot move) until the ambulance drives
  // from the hospital gate, picks them up and drives them back to the
  // hospital spawn (see _ambulanceTick). Bots go through the same
  // waiting + ambulance flow but with NO penalty (they carry no cash
  // and have no survival/faint flow — an HP loss could strand them
  // fainted forever).
  _hitPlayer(sessionId, player, vehicle, now) {
    const last = this._accidentAt.get(sessionId) || 0;
    if (now - last < ACCIDENT_COOLDOWN_MS) return;
    this._accidentAt.set(sessionId, now);
    const isBot = this.bots.has(sessionId);
    if (!isBot && player.hp <= ACCIDENT_HP_LOSS) {
      player.hp = 0;
      console.log(`[city] ${player.name} hit by ${vehicle.kind} at lethal HP — fainting instead`);
      this.broadcast('accident', { playerId: sessionId, name: player.name, x: player.x, y: player.y, lethal: true, at: now });
      this._broadcastAccidentReaction(player.x, player.y, now, null);
      return;
    }
    const lost = isBot ? 0 : Math.floor(player.cash * ACCIDENT_CASH_PCT);
    if (!isBot) {
      player.cash -= lost;
      player.hp -= ACCIDENT_HP_LOSS;
    }
    const fromX = player.x, fromY = player.y;
    // Park the ridden vehicle where the accident happened (like dismount).
    const veh = this.vehicles.get(sessionId);
    let vehicleLeft = false;
    if (player.vehicleId && veh && veh[player.vehicleId]) {
      const v = veh[player.vehicleId];
      v.x = fromX; v.y = fromY; v.fuel = player.fuel; v.durability = player.durability;
      vehicleLeft = true;
    }
    // End any taxi ride (driver or passenger) with the fare so far.
    if (this.taxiRides.has(sessionId)) this._completeTaxiRide(sessionId, 'DROPOFF');
    else {
      for (const [driverId, ride] of this.taxiRides) {
        if (ride.passengerId === sessionId) { this._completeTaxiRide(driverId, 'DROPOFF'); break; }
      }
    }
    if (isBot) {
      // A bot's visual job ends here (it wakes at the hospital); its
      // purchased vehicle is kept (only the ride visual is dropped).
      const bot = this.bots.get(sessionId);
      if (bot) this._endBotJob(bot, player, now, false);
    } else {
      player.vehicleId = '';
      this._syncVehicle(player);
    }
    // Lie down and wait for the ambulance (no teleport any more).
    player.vx = 0; player.vy = 0; player.anim = 'waiting';
    const econ = this.economy.get(sessionId);
    if (econ) this._econLog(econ, 'accident_loss', -lost, { cash_after: player.cash, hp: player.hp });
    this._schedulePersist(sessionId);
    console.log(`[city] ${player.name} hit by ${vehicle.kind} — waiting for ambulance, -${lost}đ (30%), -10 HP`);
    this.broadcast('accident', { playerId: sessionId, name: player.name, x: fromX, y: fromY, lost, hp: player.hp, vehicleLeft, waiting: true, at: now });
    this._broadcastAccidentReaction(fromX, fromY, now, null);
    this._dispatchAmbulanceFor(sessionId);
  }

  // NPC / bot / animal hit by traffic: falls down for 3 s, then recovers
  // and keeps walking — no money or HP involved.
  _knockDownNpc(id, name, x, y, now) {
    const last = this._accidentAt.get(id) || 0;
    if (now - last < ACCIDENT_COOLDOWN_MS) return;
    this._accidentAt.set(id, now);
    this._npcDown.set(id, now + NPC_DOWN_MS);
    console.log(`[city] ${name} (${id}) knocked down by traffic — down 3 s`);
    this.broadcast('accident', { npcId: id, name, x, y, at: now });
    this._broadcastAccidentReaction(x, y, now, id);
  }

  // ---- AMBULANCE (2026-11-28) -------------------------------------
  // One ambulance per victim, max 3 concurrent, extras queue. The
  // ambulance never causes accidents (it is not in this.traffic) and
  // drives at 240 px/s on the road network, so the wait scales with
  // distance. If the victim is off-road it stops at the nearest road
  // point and "carries" them the short gap (the victim rides lying
  // down). A doctor reviving the victim before pickup cancels the
  // dispatch; a faint mid-wait cancels it too.
  _createAmbulance(victimId, now) {
    const id = 'amb-' + (++this._ambulanceSeq);
    const amb = {
      id, victimId, phase: 'dispatching',
      x: AMB_GATE.x, y: AMB_GATE.y, heading: -Math.PI / 2,
      dispatchAt: now, waypoints: null, wp: 0,
    };
    this.ambulances.set(id, amb);
    this._waitingAmbulance.set(victimId, id);
    return amb;
  }
  _dispatchAmbulanceFor(victimId) {
    const now = Date.now();
    const active = [...this.ambulances.values()].filter(a => a.phase !== 'returning').length;
    if (active < AMB_MAX_CONCURRENT) {
      this._createAmbulance(victimId, now);
      const v = this.state.players.get(victimId);
      if (v) {
        v.chatBubble = 'Xe cứu thương đang đến...';
        v.chatBubbleUntil = now + CHAT_BUBBLE_MS;
      }
    } else if (!this._ambulanceQueue.includes(victimId)) {
      this._ambulanceQueue.push(victimId);
      const v = this.state.players.get(victimId);
      if (v) {
        v.chatBubble = 'Xe cứu thương đang bận, chờ chút...';
        v.chatBubbleUntil = now + CHAT_BUBBLE_MS;
      }
    }
  }
  _maybeDispatchQueued(now) {
    while (this._ambulanceQueue.length) {
      const active = [...this.ambulances.values()].filter(a => a.phase !== 'returning').length;
      if (active >= AMB_MAX_CONCURRENT) break;
      const victimId = this._ambulanceQueue.shift();
      const v = this.state.players.get(victimId);
      if (!v || v.anim !== 'waiting') continue;
      this._createAmbulance(victimId, now);
    }
  }
  _ambulancePhaseFor(victimId) {
    const ambId = this._waitingAmbulance.get(victimId);
    if (!ambId) return null;
    const amb = this.ambulances.get(ambId);
    return amb ? amb.phase : null;
  }
  // Cancel a dispatch (doctor revived the victim, or the victim
  // fainted / left): the ambulance returns to the gate and frees up.
  // `reason` is 'revived' | 'fainted' | 'left' | 'done'.
  _cancelAmbulanceFor(victimId, reason) {
    const ambId = this._waitingAmbulance.get(victimId);
    if (!ambId) return;
    this._waitingAmbulance.delete(victimId);
    this._ambulanceQueue = this._ambulanceQueue.filter(id => id !== victimId);
    const amb = this.ambulances.get(ambId);
    if (!amb) return;
    if (amb.phase === 'returning' || reason === 'done') {
      this._removeAmbulance(amb, 'cancelled');
      return;
    }
    amb.phase = 'returning';
    amb.waypoints = RoadNet.findRoadPath(amb.x, amb.y, AMB_GATE.x, AMB_GATE.y);
    amb.wp = 0;
    amb.victimId = null;
    this.broadcast('ambulance', { ambId: amb.id, phase: 'cancelled', victimId, at: Date.now() });
    this._maybeDispatchQueued(Date.now());
  }
  _removeAmbulance(amb, phase) {
    this.ambulances.delete(amb.id);
    this.broadcast('ambulance', { ambId: amb.id, phase, at: Date.now() });
    this._maybeDispatchQueued(Date.now());
  }
  // A bot that rode the ambulance resets to its normal walker routine
  // at the hospital (no job, full energy, ready to work).
  _resetBotWalker(botId, bot, p) {
    p.anim = 'idle';
    bot.job = null;
    bot.eating = null;
    bot.cafeWith = null;
    bot.energy = 100;
    bot.walker.bias = null;
    bot.walker.ignoreHome = false;
    bot.walker.speed = bot.walkSpeed;
    bot.nextJobAt = Date.now() + 5000;
  }
  _advanceAmbulance(amb, dt, now) {
    if (!amb.waypoints || amb.wp >= amb.waypoints.length) return true;
    const target = amb.waypoints[amb.wp];
    const d = dist(amb.x, amb.y, target.x, target.y);
    const step = AMB_SPEED * dt;
    if (d <= step) {
      amb.x = target.x; amb.y = target.y;
      amb.wp++;
      return amb.wp >= amb.waypoints.length;
    }
    amb.heading = Math.atan2(target.y - amb.y, target.x - amb.x);
    amb.x += Math.cos(amb.heading) * step;
    amb.y += Math.sin(amb.heading) * step;
    return false;
  }
  _ambulanceTick(dt, now) {
    for (const amb of [...this.ambulances.values()]) {
      const victim = amb.victimId ? this.state.players.get(amb.victimId) : null;
      if (amb.phase === 'dispatching') {
        if (now - amb.dispatchAt < AMB_DISPATCH_DELAY_MS) continue;
        if (!victim || victim.anim !== 'waiting') {
          if (amb.victimId) this._cancelAmbulanceFor(amb.victimId, 'fainted');
          continue;
        }
        // Drive the gate -> victim leg once; then wait at the road edge
        // while the victim is carried the short gap.
        if (!amb.waypoints) amb.waypoints = RoadNet.findRoadPath(AMB_GATE.x, AMB_GATE.y, victim.x, victim.y);
        if (this._advanceAmbulance(amb, dt, now)) {
          amb.phase = 'toHospital';
          const back = RoadNet.findRoadPath(victim.x, victim.y, AMB_GATE.x, AMB_GATE.y);
          // The victim rides lying down, glued to the ambulance.
          amb.waypoints = back; amb.wp = 0;
          victim.x = amb.x; victim.y = amb.y;
          this.broadcast('ambulance', { ambId: amb.id, phase: 'picked_up', victimId: amb.victimId, at: now });
          console.log(`[city] ambulance ${amb.id} picked up ${victim.name}`);
        }
      } else if (amb.phase === 'toHospital') {
        if (!victim) { this._removeAmbulance(amb, 'cancelled'); continue; }
        if (victim.anim !== 'waiting') { this._cancelAmbulanceFor(amb.victimId, 'revived'); continue; }
        if (this._advanceAmbulance(amb, dt, now)) {
          // Arrived at the hospital gate: drop the victim at the spawn.
          victim.x = HOSPITAL_SPAWN.x; victim.y = HOSPITAL_SPAWN.y;
          victim.vx = 0; victim.vy = 0; victim.anim = 'idle';
          const bot = this.bots.get(amb.victimId);
          if (bot) this._resetBotWalker(amb.victimId, bot, victim);
          this.broadcast('ambulance', { ambId: amb.id, phase: 'arrived', victimId: amb.victimId, at: now });
          console.log(`[city] ambulance ${amb.id} delivered ${victim.name} to hospital`);
          const vid = amb.victimId;
          this._waitingAmbulance.delete(vid);
          amb.victimId = null;
          amb.phase = 'returning';
          amb.waypoints = [{ x: AMB_GATE.x, y: AMB_GATE.y }];
          amb.wp = 0;
        } else {
          // Victim rides lying down, glued to the ambulance.
          victim.x = amb.x; victim.y = amb.y;
        }
      } else if (amb.phase === 'returning') {
        if (this._advanceAmbulance(amb, dt, now)) {
          this._removeAmbulance(amb, 'done');
        }
      }
    }
  }

  // Phase C: EVENT REACTIONS — walkers within REACT_RADIUS of an
  // accident pause for REACT_MS, face the spot (client-side, via the
  // npc_react message) and show a short reaction bubble for ~4 s.
  // The victim itself never reacts; NPCs already knocked down stay down.
  // Cô Ba gets the bubble + pause like any walker — her flip stays owned
  // by her own animator, so the client skips facing for her.
  _broadcastAccidentReaction(x, y, now, excludeId) {
    const reacted = [];
    for (const [npcId, w] of this.walkers) {
      if (npcId === excludeId) continue;
      const n = this.state.npcs.get(npcId);
      if (!n) continue;
      if (now < (this._npcDown.get(npcId) || 0)) continue;
      if (dist(n.x, n.y, x, y) > REACT_RADIUS) continue;
      // Pause 4 s — RoadNet.stepWalker respects walker.pauseUntil.
      w.walker.pauseUntil = now + REACT_MS;
      const persona = BotBrain.PERSONAS.find((pp) => pp.id === ((w && w.personaId) || 'mai')) || BotBrain.PERSONAS[0];
      const line = BotBrain.pickReactLine(persona, w.lastTalkLine);
      if (w) w.lastTalkLine = line;
      reacted.push({ npcId, line });
    }
    if (reacted.length) {
      this.broadcast('npc_react', { npcs: reacted, x, y, at: now });
    }
  }

  // Phase C: DAILY SCHEDULE — bias walker destinations by the game clock.
  // Morning -> market/shop, noon -> shop/market (food), evening ->
  // cafe/plaza; 13:00-17:00 (roam) has no bias. At night HALF the
  // walkers (even idx) go HOME: bias to their spawn spot, slower
  // (45 px/s), longer pauses (pauseMult 2); odd walkers keep roaming.
  // Only the destination choice is biased; pause behaviour is otherwise
  // unchanged. Called from _secondTick when the period changes.
  _applySchedule(period) {
    const spots = M3.scheduleSpots(period);
    for (const [npcId, w] of this.walkers) {
      const walker = w.walker;
      if (period === 'night' && (w.idx % 2 === 0)) {
        walker.bias = w.homePos || null;
        walker.biasWeight = 0.85;
        walker.speed = 45;
        walker.pauseMult = 2;
      } else if (spots.length) {
        const s = spots[Math.floor(Math.random() * spots.length)];
        walker.bias = { x: s.x, y: s.y };
        walker.biasWeight = 0.7;
        walker.speed = 90;
        walker.pauseMult = 1;
      } else {
        walker.bias = null;
        walker.speed = 90;
        walker.pauseMult = 1;
      }
    }
  }

  // 1 s tick: world clock, survival, faint auto-revive, bot proactive chat.
  _secondTick() {
    if (!this.state) return;
    const now = Date.now();
    this.state.worldTime = (this.state.worldTime + 1) % 1440; // 1 game-min / real sec
    this.state.serverNow = now; // client chỉnh lệch giờ để đèn tín hiệu khớp server

    // Phase C: daily schedule — re-apply walker destination bias when
    // the game-clock period changes (06:00/11:00/13:00/17:00/21:00).
    const period = M3.schedulePeriod(this.state.worldTime);
    if (period !== this._schedulePeriod) {
      this._schedulePeriod = period;
      this._applySchedule(period);
    }
    // Phase C: bot job choice — idle bots decide, working bots advance.
    this._botJobTick(now);
    // Bot 1+2: bot social life — cafe invites + bot-to-bot chatter.
    this._botSocialTick(now);

    for (const [id, p] of this.state.players) {
      // Expire chat bubbles.
      if (p.chatBubble && now > p.chatBubbleUntil) p.chatBubble = '';
      if (this.bots.has(id)) continue; // bots don't hunger/faint
      const sv = this.survival.get(id);
      if (!sv) continue;
      if (p.isFainted) {
        if (sv.faintedUntil && now >= sv.faintedUntil) {
          // Auto-revive at hospital after 60 s (§3.2.4/§3.2.5): fee, not
          // a second 50% loss — the faint loss was already taken at faint
          // time (see below).
          this._hospitalRevive(p, sv);
        }
        continue;
      }
      // M3: stamina regens +3/s while idle too. _onMove only regens on
      // move messages, and an idle client sends none — without this, a
      // standing player's stamina would never recover server-side.
      const data = this.clientData.get(id);
      if (data && !data.sprinting && now - (data.lastMoveAt || 0) > 1000) {
        p.stamina = clamp(p.stamina + 3, 0, 100);
      }
      // Hunger -1 / 15 s.
      if (++sv.hungerAcc >= 15) { sv.hungerAcc = 0; p.hunger = Math.max(0, p.hunger - 1); }
      if (p.hunger === 0) {
        // -2 HP / 10 s.
        if (++sv.hpLossAcc >= 10) {
          sv.hpLossAcc = 0; p.hp = Math.max(0, p.hp - 2);
          sv.regenAcc = 0;
        }
      } else {
        sv.hpLossAcc = 0;
        if (p.hunger > 50) {
          // Regen +1 HP / 10 s, only when Hunger > 50 and not fainted.
          if (++sv.regenAcc >= 10) { sv.regenAcc = 0; p.hp = Math.min(100, p.hp + 1); }
        } else sv.regenAcc = 0;
      }
      if (p.hp <= 0) {
        // Ambulance (2026-11-28): fainting mid-wait cancels the dispatch
        // — the faint flow (50% cash, 60 s, hospital fee) takes over.
        if (p.anim === 'waiting') this._cancelAmbulanceFor(id, 'fainted');
        p.hp = 0; p.isFainted = true; p.anim = 'fainted'; p.vx = 0; p.vy = 0;
        sv.faintedUntil = now + FAINT_SECONDS * 1000;
        sv.faintedAt = now;
        // M3 (§3.2.3): lose 50% Cash IMMEDIATELY on fainting (sink, Bank
        // untouched), logged as faint_loss. The hospital fee later is
        // charged on the REMAINING cash (§3.2.5).
        const lost = M3.faintLoss(p.cash);
        p.cash -= lost;
        const econ = this.economy.get(id);
        if (econ) this._econLog(econ, 'faint_loss', -lost, { cash_after: p.cash });
        console.log(`[city] ${p.name} fainted (60 s countdown, lost ${lost}đ, cash now ${p.cash})`);
        // M4: broadcast an explicit 'fainted' message to the whole room.
        // This is the fix for the known M3 gap (online self-faint played no
        // sound): the client's onFainted hook plays DTA_SFX.faint for self,
        // and doctors get the faint_alert below as before.
        this.broadcast('fainted', { playerId: id, name: p.name, x: p.x, y: p.y, at: now });
        // M3 (§6.2): fainting mid-order fails the order, no reward.
        this._failActiveOrder(id, 'fainted');
        // M3 (§3.4.3): alert doctors (job='doctor') with coordinates —
        // shown on their minimap + system chat.
        for (const c of this.clients) {
          const dp = this.state.players.get(c.sessionId);
          if (dp && dp.job === 'doctor' && c.sessionId !== id) {
            try { c.send('faint_alert', { playerId: id, name: p.name, x: p.x, y: p.y, at: now }); } catch (e) { /* ignore */ }
          }
        }
      }
    }

    // M3 (§6.2): expire overdue orders (no reward, no penalty) and release
    // their slots; held orders from disconnected players expire after 30 s.
    for (const [sid, jobEntry] of this.jobs) {
      const order = jobEntry.order;
      if (order && now > order.deadlineAt) {
        order.status = 'expired';
        this._releaseOrderSlot(order);
        jobEntry.order = null;
        const player = this.state.players.get(sid);
        this._syncOrderState(player, null);
        this._sendTo(sid, 'job_result', { type: 'shipper', ok: false, error: 'EXPIRED', orderId: order.id });
        console.log(`[city] order ${order.id} EXPIRED`);
      }
    }
    for (const [sid, held] of this.heldOrders) {
      if (now - held.leftAt > 30000) {
        held.order.status = 'expired';
        this._releaseOrderSlot(held.order);
        this.heldOrders.delete(sid);
        console.log(`[city] held order ${held.order.id} EXPIRED (no reconnect in 30 s)`);
      }
    }

    // M4 taxi (§10.2): NPC customers spawn at intersections while the room
    // has < 4 real players and at least one driver has "Nhận khách" on;
    // unpicked customers despawn after 5 min. NPC rides auto-complete
    // when the driver reaches the destination (checked below).
    this._taxiTick(now);
    // M4 motel (§8.2): a chest whose room expired >= 24h ago is deleted
    // for good (held chests are kept until then; renewing re-opens them).
    for (const [sid, room] of this.motel) {
      if (room.expiresAt && now >= room.expiresAt + M3.MOTEL_CHEST_HOLD_HOURS * 3600 * 1000 && room.chest.size > 0) {
        room.chest.clear();
        console.log(`[city] motel chest deleted for ${sid} (expired 24h+ ago)`);
      }
    }

    // Bot proactive chat: max 1 line per 20-40 s per bot, only with a human nearby.
    for (const [botId, bot] of this.bots) {
      if (now < bot.nextProactiveAt) continue;
      bot.nextProactiveAt = now + randRange(20000, 40000);
      const bp = this.state.players.get(botId);
      if (!bp || bp.anim === 'waiting') continue; // ambulance victim: silent while down
      let humanNear = false;
      for (const [id, p] of this.state.players) {
        if (this.bots.has(id)) continue;
        if (dist(p.x, p.y, bp.x, bp.y) <= NEARBY_RADIUS) { humanNear = true; break; }
      }
      if (humanNear) this._speakProactively(botId);
    }

    // M5: periodic autosave (every 15 s) for active authenticated players.
    if (sb.isConfigured() && ++this._saveTickAcc >= 15) {
      this._saveTickAcc = 0;
      for (const [sid, d] of this.clientData) {
        if (!d.isBot && d.userId) {
          const pl = this.state.players.get(sid);
          const vh = this.vehicles.get(sid);
          if (pl && vh && pl.vehicleId && vh[pl.vehicleId]) {
            vh[pl.vehicleId].x = pl.x; vh[pl.vehicleId].y = pl.y;
            vh[pl.vehicleId].fuel = pl.fuel; vh[pl.vehicleId].durability = pl.durability;
          }
          this._persistNow(sid).catch(() => {});
        }
      }
    }
  }
}

module.exports = { CityRoom };
