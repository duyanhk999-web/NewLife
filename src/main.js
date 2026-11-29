/* Cuộc Sống Ảo — M0 Prototype (PixiJS v8, local single-player, no server)
   PlayerState shape is kept ready for future Colyseus (see playerState below).
   All gameplay HUD is drawn on Canvas/WebGL (Pixi). No DOM overlay in M0. */
(function () {
  'use strict';

  // Map v2 (2026-11-25, assets/v3/MAP_V3_DESIGN.md): 4800x4800, roads
  // 180px at 1140/2340/3540 + 40px sidewalks. Collision data lives in
  // shared/colliders.js — the local copies below are ONLY the fallback
  // when Colliders failed to load; they must match it exactly.
  var MAP_W = 4800, MAP_H = 4800;
  var WALK_SPEED = 180, SPRINT_SPEED = 300;
  // TEST MODE (?test=1, 2026-11-25): free money + speed multiplier + full
  // heal, OFF by default. testSpeedMult multiplies walk/sprint OFFLINE
  // only — online the server is authoritative (see initTestMode).
  var testMode = false, testSpeedMult = 1;
  var DAY_MINUTES = 1440; // 24 real minutes = 24 game hours -> 1 game min / 1 real sec

  // ---------- seeded random (stable map every load) ----------
  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var rand = mulberry32(20261124);
  var signalLayer = null;
  function randRange(a, b) { return a + rand() * (b - a); }
  function pick(arr) { return arr[Math.floor(rand() * arr.length)]; }

  // ---------- map data (Map v2 — see shared/colliders.js, the source of truth) ----------
  function inRoad(x, y) { return RoadNet.inRoad(x, y); }

  var BUILDINGS = (typeof Colliders !== 'undefined' && Colliders.BUILDINGS) ? Colliders.BUILDINGS : [
    { id: 'bank',      name: 'Ngân Hàng & ATM',        x: 1400, y: 1400, w: 450, h: 330, color: 0x2e6db4, roof: 0x1d4e89 },
    { id: 'shop',      name: 'Cửa Hàng Tiện Lợi 24/7', x: 3000, y: 1400, w: 450, h: 330, color: 0xe67e22, roof: 0xb95c0e },
    { id: 'hospital',  name: 'Bệnh Viện',              x: 3840, y: 1425, w: 570, h: 420, color: 0xecf0f1, roof: 0xc0392b },
    { id: 'showroom',  name: 'Showroom Xe Máy',        x: 1400, y: 3100, w: 480, h: 360, color: 0x8e44ad, roof: 0x6c3483 },
    { id: 'motel',     name: 'Khu Nhà Trọ',            x: 2990, y: 3080, w: 480, h: 390, color: 0x16a085, roof: 0x0e6b5c },
    { id: 'warehouse', name: 'Kho Hàng Trung Tâm',     x: 3840, y: 2670, w: 630, h: 480, color: 0x7f8c8d, roof: 0x5d6d7e },
    { id: 'house1',    name: 'Nhà Dân',                x: 180,  y: 180,  w: 390, h: 300, color: 0xf1c40f, roof: 0xd4ac0d },
    { id: 'house2',    name: 'Chung Cư',               x: 1425, y: 180,  w: 480, h: 330, color: 0xecf0f1, roof: 0x95a5a6 },
    { id: 'house3',    name: 'Nhà Dân',                x: 2670, y: 180,  w: 390, h: 300, color: 0xf39c12, roof: 0xca6f1e },
    { id: 'house4',    name: 'Chung Cư',               x: 3840, y: 180,  w: 480, h: 330, color: 0xaed6f1, roof: 0x5dade2 },
    { id: 'house5',    name: 'Nhà Dân',                x: 180,  y: 1425, w: 390, h: 330, color: 0x82e0aa, roof: 0x229954 },
    { id: 'house6',    name: 'Nhà Dân',                x: 180,  y: 2670, w: 390, h: 360, color: 0xf5cba7, roof: 0xca6f1e },
    { id: 'house7',    name: 'Nhà Dân',                x: 180,  y: 3840, w: 420, h: 390, color: 0xd2b4de, roof: 0x7d3c98 },
    { id: 'house8',    name: 'Chung Cư',               x: 1425, y: 3840, w: 510, h: 390, color: 0xfadbd8, roof: 0xcd6159 },
    { id: 'house9',    name: 'Nhà Dân',                x: 2670, y: 3840, w: 420, h: 390, color: 0xa9cce3, roof: 0x2e86c1 },
    { id: 'market',    name: 'Chợ',                    x: 3840, y: 3840, w: 630, h: 450, color: 0xf9e79f, roof: 0xb7950b },
    { id: 'police',    name: 'Đồn Công An',            x: 3790, y: 600,  w: 480, h: 360, color: 0x2c3e50, roof: 0x1a252f },
    { id: 'school',    name: 'Trường Học',             x: 180,  y: 4240, w: 600, h: 420, color: 0xf5b7b1, roof: 0xec7063 },
    { id: 'cafe',      name: 'Quán Cà Phê',            x: 2580, y: 4230, w: 360, h: 300, color: 0xa67c52, roof: 0x6e4b2a },
    { id: 'pavilion',  name: 'Nhà Vọng Cảnh',          x: 4390, y: 600,  w: 300, h: 300, color: 0x7dcea0, roof: 0x2e86c1 },
    { id: 'house10',   name: 'Nhà Dân',                x: 3840, y: 4320, w: 390, h: 300, color: 0xf1c40f, roof: 0xd4ac0d },
    { id: 'house11',   name: 'Nhà Dân',                x: 4290, y: 4320, w: 390, h: 300, color: 0x82e0aa, roof: 0x229954 },
    { id: 'house12',   name: 'Chung Cư',               x: 1500, y: 4230, w: 480, h: 360, color: 0xaed6f1, roof: 0x5dade2 }
  ];
  // NOTE: BUILDINGS above is the shared/colliders.js copy when available
  // (verified identical — 22 rects). Collision rects must NEVER change here;
  // the server is authoritative and uses the same data.

  // POI marker points (Map v2 building centres; spawn = plaza south edge).
  var POIS = [
    { id: 'spawn',     name: 'Điểm Hồi Sinh / NPC Hướng Dẫn', x: 2430, y: 2650, color: 0x2ecc71 },
    { id: 'bank',      name: 'Ngân Hàng & ATM',        x: 1625, y: 1565, color: 0x3498db },
    { id: 'shop',      name: 'Cửa Hàng Tiện Lợi 24/7', x: 3225, y: 1565, color: 0xe67e22 },
    { id: 'hospital',  name: 'Bệnh Viện',              x: 4125, y: 1635, color: 0xe74c3c },
    { id: 'showroom',  name: 'Showroom Xe Máy',        x: 1640, y: 3280, color: 0x9b59b6 },
    { id: 'motel',     name: 'Khu Nhà Trọ',            x: 3230, y: 3275, color: 0x1abc9c },
    { id: 'warehouse', name: 'Kho Hàng Trung Tâm',     x: 4155, y: 2910, color: 0x95a5a6 },
    { id: 'police',    name: 'Đồn Công An',            x: 4030, y: 780,  color: 0x2c3e50 },
    { id: 'school',    name: 'Trường Học',             x: 480,  y: 4450, color: 0xec7063 },
    { id: 'cafe',      name: 'Quán Cà Phê',            x: 2760, y: 4380, color: 0xa67c52 },
    { id: 'market',    name: 'Chợ',                    x: 4155, y: 4065, color: 0xf1c40f },
    { id: 'pavilion',  name: 'Nhà Vọng Cảnh',          x: 4530, y: 750,  color: 0x7dcea0 }
  ];

  // TEST MAILBOX giftcode (2026-11-29): position/range live in Economy
  // (single source of truth, next to BANK_POS). Fallbacks here keep the
  // world drawable even if Economy failed to load.
  function mailboxPos() {
    return (typeof Economy !== 'undefined' && Economy.MAILBOX_POS)
      ? Economy.MAILBOX_POS : { x: 1625, y: 1762 };
  }

  function hitBuilding(x, y, r) {
    if (typeof Colliders !== 'undefined' && Colliders.hitBuilding) return Colliders.hitBuilding(x, y, r);
    for (var i = 0; i < BUILDINGS.length; i++) {
      var b = BUILDINGS[i];
      if (x + r > b.x && x - r < b.x + b.w && y + r > b.y && y - r < b.y + b.h) return true;
    }
    return false;
  }
  // Map v2: fences block except at the corner gaps; the fountain is a circle.
  function hitFence(x, y, r) {
    if (typeof Colliders !== 'undefined' && Colliders.hitFence) return Colliders.hitFence(x, y, r);
    return false;
  }
  function inFountain(x, y, r) {
    if (typeof Colliders !== 'undefined' && Colliders.inFountain) return Colliders.inFountain(x, y, r);
    var dx = x - 2400, dy = y - 2400;
    return dx * dx + dy * dy < (90 + (r || 0)) * (90 + (r || 0));
  }
  // One blocked() test for all movement code (player, NPCs, offline bots):
  // buildings + fences + fountain. Roads do NOT block walking.
  function blocked(x, y, r) {
    return hitBuilding(x, y, r) || hitFence(x, y, r) || inFountain(x, y, r);
  }
  // Full solid collision (2026-11-28): the server twin of CityRoom
  // _blockedFor — same helpers, same data, so client prediction and server
  // authority agree. Map + street props (shared/props.js) + traffic
  // vehicles (server sim online / local sim offline) + NPCs/animals +
  // other players (circles r 16). `self` is the object being moved (never
  // blocks itself); pass null to check against everyone.
  // Overlap escape (2026-11-28): `cx, cy` is the mover's CURRENT position
  // — same rule as the server's _blockedFor. A circle the mover ALREADY
  // overlaps (current distance < r + 16) does not block, so two players
  // stacked on the same spot can walk out of each other; walking INTO a
  // circle from outside is still blocked as before.
  function blockedFull(x, y, r, self, cx, cy) {
    if (blocked(x, y, r)) return true;
    if (typeof Props !== 'undefined' && Props.hitProp && Props.hitProp(x, y, r)) return true;
    var i, v, dx, dy;
    var overlaps = function (ox, oy) {
      return cx !== undefined && cy !== undefined
        && (cx - ox) * (cx - ox) + (cy - oy) * (cy - oy) < (r + 16) * (r + 16);
    };
    for (i = 0; i < traffic.length; i++) {
      v = traffic[i];
      if (RoadNet.hitVehicle(x, y, r, v)) return true;
    }
    for (i = 0; i < npcs.length; i++) {
      var n = npcs[i];
      if (self && n === self) continue;
      if (overlaps(n.x, n.y)) continue;
      dx = x - n.x; dy = y - n.y;
      if (dx * dx + dy * dy < (r + 16) * (r + 16)) return true;
    }
    if (tutorialNpc && self !== tutorialNpc) {
      if (!overlaps(tutorialNpc.x, tutorialNpc.y)) {
        dx = x - tutorialNpc.x; dy = y - tutorialNpc.y;
        if (dx * dx + dy * dy < (r + 16) * (r + 16)) return true;
      }
    }
    for (i = 0; i < animals.length; i++) {
      var a = animals[i];
      if (self && a === self) continue;
      if (overlaps(a.x, a.y)) continue;
      dx = x - a.x; dy = y - a.y;
      if (dx * dx + dy * dy < (r + 16) * (r + 16)) return true;
    }
    var ids = Object.keys(remotePlayers);
    for (i = 0; i < ids.length; i++) {
      var rp = remotePlayers[ids[i]];
      if (self && rp && rp.playerState === self) continue;
      if (!rp || !rp.playerState) continue;
      if (overlaps(rp.playerState.x, rp.playerState.y)) continue;
      dx = x - rp.playerState.x; dy = y - rp.playerState.y;
      if (dx * dx + dy * dy < (r + 16) * (r + 16)) return true;
    }
    return false;
  }
  function isOpenPoint(x, y) { return Colliders.isOpenPoint(x, y); }
  function randomOpenPoint() { return Colliders.randomOpenPoint(); }

  // ---------- player state (Colyseus-ready shape) ----------
  var playerState = {
    id: 'local-1', name: 'CongDan', x: 2430, y: 2650, vx: 0, vy: 0,
    anim: 'idle', job: 'unemployed', hp: 100, hunger: 100, stamina: 100,
    // M2 (SRS §4.5/§5.1): profile is created with Cash = 0. The 80.000đ
    // starter grant comes from Economy.starterGrant() — ONE transaction,
    // logged as starter_grant, never a hardcoded default.
    cash: 0, bank: 0, isFainted: false, vehicleId: null,
    // M4 (§8): fuel % (motorbike) / durability % (bicycle) of the ridden
    // vehicle, the passenger aboard (taxi), and the motel room expiry.
    fuel: 100, durability: 100, passengerId: null, roomExpiresAt: 0,
    // M3 (§6): active order mirrored from the server (online) or the local
    // engine in jobs.js (offline). {status, id, x, y, deadline, reward} | null.
    order: null
  };
  var worldTime = 480; // 08:00, minutes 0..1440
  var worldDay = 1; // game-day counter, starts at 1 (clock fix 2026-11-25:
  // the clock showed "08:56 • Ngày" with no day number — worldTime wraps
  // every 1440 min but nothing counted the days)

  // ---------- M2: zoom / camera ----------
  // M0 used clamp(W/1100, 0.35, 1) — at 390px wide that is 0.35x and the
  // character rendered ~15px tall. M1 used mobile 2.0x / desktop 1.3x — user
  // said zoom was NOT good (too close on portrait, disorienting) and text
  // overflowed its frames. M2: mobile portrait 1.6x, desktop 1.2x,
  // adjustable 1.0x–2.2x (step 0.2). Full-body sprite is 42 world px tall,
  // so on 390x844 portrait it renders ~67px tall on screen: readable, not
  // giant, map still visible around the player.
  var HUD_BIG = (typeof window !== 'undefined' && window.innerWidth < 600);
  var zoom = HUD_BIG ? 1.6 : 1.2;
  var ZOOM_MIN = 1.0, ZOOM_MAX = 2.2, ZOOM_STEP = 0.2;
  var zoomInBtn = null, zoomOutBtn = null, zoomLabel = null;
  var pinchPointers = {}, pinchActive = false, pinchStartDist = 0, pinchStartZoom = 0;

  // ---------- M1: assets (PIXI.Assets, per-file fallback to M0 Graphics) ----------
  var TEX = {}; // key -> PIXI.Texture | null
  var ASSET_FILES = {
    // Map v2 texture: ONLY the start backdrop.
    // NEVER stretched over the whole 4800 map (1024px would blur badly) —
    // roads / grass are drawn from the layout data in buildWorld().
    plaza: 'assets/v3/map-city-v3.png',
    // Map v2 buildings: flat-roof crops for the 3/4-front ones (FLUX cannot
    // draw a pure flat roof — bank/shop/showroom/house-b/house-c are crops),
    // TIGHT crops (2026-11-25) for the full-scene ones: FLUX drew each
    // building surrounded by neighbour buildings + streets + brown asphalt,
    // and stretching the whole 1024 scene into the collider rect painted
    // fake streets inside every block (the "brown streak" live bug).
    // *-tight.png = building + lot only; drawn contain-fit, never stretched.
    bank: 'assets/v3/building-bank-roof.png', hospital: 'assets/v3/building-hospital-tight.png',
    warehouse: 'assets/v3/building-warehouse-tight.png', shop: 'assets/v3/building-shop-roof.png',
    showroom: 'assets/v3/building-showroom-roof.png', motel: 'assets/v3/building-motel-tight.png',
    policeStation: 'assets/v3/building-police-tight.png', market: 'assets/v3/building-market-tight.png',
    school: 'assets/v3/building-school-tight.png', cafe: 'assets/v3/building-cafe-tight.png',
    pavilion: 'assets/v3/building-pavilion-tight.png',
    houseA: 'assets/v3/house-a-tight.png', houseB: 'assets/v3/house-b-roof.png', houseC: 'assets/v3/house-c-roof.png',
    // Map v2 props (transparent *-full.png, re-keyed in assets/v3/).
    treeA: 'assets/v3/prop-tree-a-full.png', treeB: 'assets/v3/prop-tree-b-full.png',
    bushFlower: 'assets/v3/prop-bush-flower-full.png', lamp: 'assets/v3/prop-lamp-full.png',
    bench: 'assets/v3/prop-bench-full.png', bin: 'assets/v3/prop-bin-full.png',
    box: 'assets/v3/prop-box-full.png', dog: 'assets/v3/prop-dog-full.png',
    cat: 'assets/v3/prop-cat-full.png', car: 'assets/v3/prop-car-full.png',
    motorbike: 'assets/v3/prop-motorbike-full.png',
    // 2.5D Pixel Art Motorbikes (2 models: Scooter & Cub, 3 colors, 3 directions: side, down, up)
    scooter_white_side: 'assets/vehicles/motorbikes/scooter_white_side.png',
    scooter_white_down: 'assets/vehicles/motorbikes/scooter_white_down.png',
    scooter_white_up:   'assets/vehicles/motorbikes/scooter_white_up.png',
    scooter_brown_side: 'assets/vehicles/motorbikes/scooter_brown_side.png',
    scooter_brown_down: 'assets/vehicles/motorbikes/scooter_brown_down.png',
    scooter_brown_up:   'assets/vehicles/motorbikes/scooter_brown_up.png',
    scooter_red_side:   'assets/vehicles/motorbikes/scooter_red_side.png',
    scooter_red_down:   'assets/vehicles/motorbikes/scooter_red_down.png',
    scooter_red_up:     'assets/vehicles/motorbikes/scooter_red_up.png',
    cub_green_side:     'assets/vehicles/motorbikes/cub_green_side.png',
    cub_green_down:     'assets/vehicles/motorbikes/cub_green_down.png',
    cub_green_up:       'assets/vehicles/motorbikes/cub_green_up.png',
    cub_red_side:       'assets/vehicles/motorbikes/cub_red_side.png',
    cub_red_down:       'assets/vehicles/motorbikes/cub_red_down.png',
    cub_red_up:         'assets/vehicles/motorbikes/cub_red_up.png',
    cub_blue_side:      'assets/vehicles/motorbikes/cub_blue_side.png',
    cub_blue_down:      'assets/vehicles/motorbikes/cub_blue_down.png',
    cub_blue_up:        'assets/vehicles/motorbikes/cub_blue_up.png',
    // Pixel-art sedan (3 colors x 3 directions) — traffic cars, 2026-11-28
    car_red_side: 'assets/vehicles/cars/car_red_side.png',
    car_red_down: 'assets/vehicles/cars/car_red_down.png',
    car_red_up: 'assets/vehicles/cars/car_red_up.png',
    car_black_side: 'assets/vehicles/cars/car_black_side.png',
    car_black_down: 'assets/vehicles/cars/car_black_down.png',
    car_black_up: 'assets/vehicles/cars/car_black_up.png',
    car_navy_side: 'assets/vehicles/cars/car_navy_side.png',
    car_navy_down: 'assets/vehicles/cars/car_navy_down.png',
    car_navy_up: 'assets/vehicles/cars/car_navy_up.png',
    // Taxi VinFast VF5 "Xanh SM" (teal) — traffic car, same 3-direction scheme
    car_taxi2_side: 'assets/vehicles/cars/car_taxi2_side.png',
    car_taxi2_down: 'assets/vehicles/cars/car_taxi2_down.png',
    car_taxi2_up: 'assets/vehicles/cars/car_taxi2_up.png',
    // Blue HANOIBUS route 60 — traffic bus, same 3-direction scheme
    car_bus_side: 'assets/vehicles/cars/car_bus_side.png',
    car_bus_down: 'assets/vehicles/cars/car_bus_down.png',
    car_bus_up: 'assets/vehicles/cars/car_bus_up.png',
    // VEHICLES FIX (2026-11-25): the bicycle had NO image at all (only the
    // motorbike prop existed). FLUX v2, high-angle, keyed out by
    // make_v3_sprites.py — used for the parked owned bike + the ridden bike
    // under the player. The motorbike prop is reused for the same.
    bicycle: 'assets/v3/prop-bicycle-full.png',
    fenceSeg: 'assets/v3/prop-fence-segment-full.png', fenceCorner: 'assets/v3/prop-fence-corner-full.png',
    // 2.5D Pixel Art Urban Sidewalk Sample Props
    sidewalkTile: 'assets/sidewalk-tile-vietnam.png',
    curbStraightH: 'assets/curb-straight-h.png',
    curbCornerTL: 'assets/curb-corner-tl.png',
    sampleSidewalk: 'assets/prop-sidewalk-sample.png',
    samplePowerBox: 'assets/prop-powerbox-sample.png',
    sampleStools: 'assets/prop-stools-sample.png',
    sampleTreeBox: 'assets/prop-treebox-sample.png',
    // Vietnamese Urban & Street Life Props
    stoolRed: 'assets/urban/props/stool_red.png',
    stoolBlue: 'assets/urban/props/stool_blue.png',
    teaTable: 'assets/urban/props/tea_table.png',
    trashBin: 'assets/urban/sanitation/trash_bin_green.png',
    trashBag: 'assets/urban/sanitation/trash_bag_black.png',
    banhMiCart: 'assets/urban/street_food/banh_mi_cart.png',
    powerPole: 'assets/urban/infrastructure/power_pole_vietnam.png',
    marketStall: 'assets/urban/market/market_stall_produce.png',
    // Pixel Vehicles
    carTaxi: 'assets/urban/vehicles/car_taxi.png',
    carPolice: 'assets/urban/vehicles/car_police.png',
    carAmbulance: 'assets/urban/vehicles/car_ambulance.png',
    // Ambulance 4-view (2026-11-28): distinct front/back/left/right
    // frames, all 64x48, white cab + red stripe (matches car_ambulance).
    ambFront: 'assets/urban/vehicles/amb_front.png',
    ambBack: 'assets/urban/vehicles/amb_back.png',
    ambLeft: 'assets/urban/vehicles/amb_left.png',
    ambRight: 'assets/urban/vehicles/amb_right.png',
    // New 3-view bicycle (2026-11-28): user-supplied teal pixel-art bike
    // (wicker basket, brown saddle, rear rack), sliced to 3 clean PNGs.
    // Side faces LEFT as drawn (same as the rider); front/back are narrow.
    bikeSide: 'assets/urban/vehicles/bike_side.png',
    bikeFront: 'assets/urban/vehicles/bike_front.png',
    bikeBack: 'assets/urban/vehicles/bike_back.png',
    // New motorbike vehicle (2026-11-29): pixel-art blue scooter with
    // rear delivery box, side view only, faces LEFT, 1098x1079. Only
    // frame 0 is wired: frame 1 is misaligned (silhouette IoU 0.765,
    // wheels ~27px off, rear extends ~127px further), so cycling the
    // pair would make the bike jump; spoke rotation is invisible at
    // 44px display width anyway. Front/back views (2026-11-29,
    // mb_front_0 / mb_back_0) let the bike turn with the rider —
    // before, the vehicle stayed a side view in every direction.
    // Front/back fit by HEIGHT (43px, the side view's displayed
    // height) in syncRideSprite, not width: a head-on scooter is
    // narrow, and width-fitting made it 66px tall and hid the rider
    // behind the shield (composite-tested 2026-11-29, y=-4).
    mbSide0: 'assets/urban/vehicles/mb_side_0.png',
    mbFront0: 'assets/urban/vehicles/mb_front_0.png',
    mbBack0: 'assets/urban/vehicles/mb_back_0.png',
    carBus: 'assets/urban/vehicles/car_bus.png',
    carTruck: 'assets/urban/vehicles/car_truck.png',
    carVendor: 'assets/urban/vehicles/car_vendor.png',
    carSedan: 'assets/urban/vehicles/car_sedan.png',
    carSuv: 'assets/urban/vehicles/car_suv.png',
    // M2: *-full.png = transparent full-body sprites for IN-WORLD characters.
    // *-crop.png (portrait crops) are ONLY for the small HUD avatar — never
    // as a moving character (user complaint M1: "sao lại là avatar hình tròn?").
    // v3 characters are high-angle overhead figures (MAP_V3_DESIGN.md §6).
    hero: 'assets/hero-citizen-crop.png', shipper: 'assets/npc-shipper-crop.png',
    bread: 'assets/npc-bread-crop.png', taxi: 'assets/npc-taxi-crop.png',
    police: 'assets/npc-police-crop.png', thug: 'assets/npc-thug-crop.png',
    student: 'assets/npc-student-crop.png',
    heroFull: 'assets/v3/hero-citizen-full.png', shipperFull: 'assets/v3/npc-shipper-full.png',
    breadFull: 'assets/v3/npc-bread-full.png', taxiFull: 'assets/v3/npc-taxi-standing-full.png',
    policeFull: 'assets/v3/npc-police-full.png', thugFull: 'assets/v3/npc-thug-full.png',
    studentFull: 'assets/v3/npc-student-full.png',
    // Cô Ba Sài Gòn (2026-11-28): 5 action rows x 4 frames, side view facing
    // left, from the sprite-sheet-gen pipeline. The 20 PNGs are uploaded
    // separately (binary); until they land, each missing file loads as null
    // and cô ba renders as the M0 code-drawn person — the game never breaks.
    // Cô Ba Sài Gòn v2 (2026-11-28): 12 direction-aware frames in
    // assets/characters/coba-v2/ (CHARACTER ASSET SPEC v2: stand 3 angles,
    // walk 3 angles x 2 steps, fall 3 angles). The 20 v1 side-only frames
    // under assets/characters/coba/ are orphaned (the connector cannot
    // delete files) — they are no longer loaded.
    coba2_stand_front: 'assets/characters/coba-v2/stand_front.png',
    coba2_stand_side: 'assets/characters/coba-v2/stand_side.png',
    coba2_stand_back: 'assets/characters/coba-v2/stand_back.png',
    coba2_walk_front_0: 'assets/characters/coba-v2/walk_front_0.png',
    coba2_walk_front_1: 'assets/characters/coba-v2/walk_front_1.png',
    coba2_walk_side_0: 'assets/characters/coba-v2/walk_side_0.png',
    coba2_walk_side_1: 'assets/characters/coba-v2/walk_side_1.png',
    coba2_walk_back_0: 'assets/characters/coba-v2/walk_back_0.png',
    coba2_walk_back_1: 'assets/characters/coba-v2/walk_back_1.png',
    coba2_fall_front: 'assets/characters/coba-v2/fall_front.png',
    coba2_fall_side: 'assets/characters/coba-v2/fall_side.png',
    coba2_fall_back: 'assets/characters/coba-v2/fall_back.png',
    // Player action frames v2 (2026-11-28): 12 direction-aware frames in
    // assets/characters/player-v2/ (CHARACTER ASSET SPEC v2: stand 3 angles,
    // walk 3 angles x 2 steps, fall 3 angles; side view flipped in code),
    // mirroring the cô ba v2 animator. The old side-only walk/run rows
    // (player_walk_*/player_run_*) are no longer loaded — those 8 PNGs
    // under assets/characters/player/ are orphaned (the connector cannot
    // delete files). Riding uses the v3 seated poses below (user-supplied
    // 2026-11-29: white t-shirt, blue jeans; one frame per direction);
    // sprint reuses the walk frames. The old player_ride_0..3 entries
    // are KEPT as the ride fallback when a v3 pose PNG is missing.
    player2_stand_front: 'assets/characters/player-v2/stand_front.png',
    player2_stand_side: 'assets/characters/player-v2/stand_side.png',
    player2_stand_back: 'assets/characters/player-v2/stand_back.png',
    player2_walk_front_0: 'assets/characters/player-v2/walk_front_0.png',
    player2_walk_front_1: 'assets/characters/player-v2/walk_front_1.png',
    player2_walk_side_0: 'assets/characters/player-v2/walk_side_0.png',
    player2_walk_side_1: 'assets/characters/player-v2/walk_side_1.png',
    player2_walk_back_0: 'assets/characters/player-v2/walk_back_0.png',
    player2_walk_back_1: 'assets/characters/player-v2/walk_back_1.png',
    player2_fall_front: 'assets/characters/player-v2/fall_front.png',
    player2_fall_side: 'assets/characters/player-v2/fall_side.png',
    player2_fall_back: 'assets/characters/player-v2/fall_back.png',
    // Player action frames v3 (2026-11-29, user-supplied — SUPERSEDES
    // player-v2): young man, black hair, WHITE t-shirt, BLUE jeans,
    // black sneakers. 9 on-foot frames (stand 3 angles, walk 3 angles
    // x 2 steps; common canvas 142x262, feet on one baseline) + 1 fall
    // frame (fall_front, 354x133, lying face-down — the single frame
    // for ALL directions; no 3-angle fall set was supplied). The v2
    // frames above stay loaded as the fallback when a v3 PNG is missing
    // (playerApplyFrame). Ride poses are player3_ride_* below.
    player3_stand_front: 'assets/characters/player-v3/stand_front.png',
    player3_stand_side: 'assets/characters/player-v3/stand_side.png',
    player3_stand_back: 'assets/characters/player-v3/stand_back.png',
    player3_walk_front_0: 'assets/characters/player-v3/walk_front_0.png',
    player3_walk_front_1: 'assets/characters/player-v3/walk_front_1.png',
    player3_walk_side_0: 'assets/characters/player-v3/walk_side_0.png',
    player3_walk_side_1: 'assets/characters/player-v3/walk_side_1.png',
    player3_walk_back_0: 'assets/characters/player-v3/walk_back_0.png',
    player3_walk_back_1: 'assets/characters/player-v3/walk_back_1.png',
    player3_fall_front: 'assets/characters/player-v3/fall_front.png',
    player_ride_0: 'assets/characters/player/ride_0.png',
    player_ride_1: 'assets/characters/player/ride_1.png',
    player_ride_2: 'assets/characters/player/ride_2.png',
    player_ride_3: 'assets/characters/player/ride_3.png',
    // v3 seated rider poses (2026-11-29, user-supplied): rider alone, no
    // vehicle. ride_side_clean is ride_side with the 2 detached floating
    // fragments of the broken rear leg erased (source-art defect: thigh
    // cut by a diagonal slash; the erased composite was verified clean —
    // the thigh stub ends behind the bike frame). Side faces LEFT.
    player3_ride_side_clean: 'assets/characters/player-v3/ride_side_clean.png',
    player3_ride_front: 'assets/characters/player-v3/ride_front.png',
    player3_ride_back: 'assets/characters/player-v3/ride_back.png'
  };
  var FULL_TEX = { hero: 'heroFull', citizen: 'heroFull', guide: 'taxiFull', shipper: 'shipperFull', bread: 'breadFull', taxi: 'taxiFull', police: 'policeFull', thug: 'thugFull', student: 'studentFull' };
  // Building sprite per id (Map v2 §6): roof crops where FLUX drew a 3/4
  // facade, full images where the building is already flat. Houses share
  // the 3 variants (a = full, b/c = roof crops).
  var POI_TEX = { bank: 'bank', hospital: 'hospital', warehouse: 'warehouse', shop: 'shop', showroom: 'showroom', motel: 'motel', police: 'policeStation', market: 'market', school: 'school', cafe: 'cafe', pavilion: 'pavilion' };
  var HOUSE_TEX = { house1: 'houseA', house2: 'houseC', house3: 'houseA', house4: 'houseC', house5: 'houseB', house6: 'houseB', house7: 'houseA', house8: 'houseC', house9: 'houseB', house10: 'houseA', house11: 'houseB', house12: 'houseC' };
  var AVATAR_TEX = { hero: 'hero', citizen: 'hero', guide: 'hero', shipper: 'shipper', bread: 'bread', taxi: 'taxi', police: 'police', thug: 'thug', student: 'student' };
  var AVATAR_COLOR = { hero: 0x2980b9, citizen: 0x2980b9, guide: 0x27ae60, shipper: 0xf39c12, bread: 0xe67e22, taxi: 0x3498db, police: 0x2c3e50, thug: 0xc0392b, student: 0x9b59b6 };

  // ---------- M1: multiplayer / chat ----------
  var netMode = 'offline'; // 'offline' | 'online' | 'reconnecting'
  var myName = 'CongDan';
  var mySessionId = null;
  var authSb = null; // M5 Supabase Auth client (when server /config provides URL + publishable key)
  var authSession = null; // current Supabase session
  var firstSelfSync = true;
  var lastSelfBubbleText = '';
  // Wave 1 item 4: last chat text per player id, so a report can include
  // the reported player's last chat line when one is available.
  var lastChatByPlayer = {};
  var lastHumanCount = -1;
  var remotePlayers = {}; // id -> remote entry (humans + bots, online & offline)
  var offlineBotsSpawned = false;
  var moveSeq = 0, moveAccumMs = 0, lastMoveSentAt = 0;
  var lastInput = { dx: 0, dy: 0, sprint: false, len: 0 };
  var lastSentMove = { dx: 0, dy: 0, sprint: false, len: 0 };
  var chatChannel = 'nearby'; // default: Gần
  var chatOpen = false;
  var chatInputFocused = false;
  var chatTargetId = null; // radial-selected player id (for private chat)
  var chatEls = {};

  // ---------- app ----------
  var app, world, hud, nightOverlay, startOverlay;
  var player, playerGfx;
  var npcs = [], tutorialNpc = null, cobaNpc = null; // cobaNpc: Cô Ba Sài Gòn walker (see COBA2_FRAMES)
  var animals = []; // Map v2 §7: dogs + cats, visual-only wanderers (no gameplay)
  var traffic = []; // 2026-11-25: ambient moving cars/motorbikes on the roads (visual only)
  // Server-authoritative traffic (2026-11-28): online, cars come from
  // state.vehicles (the server steps the shared RoadNet sim) — the local
  // sim below is used ONLY offline. `traffic` is the single render list:
  // online it holds the server vehicles, offline the local sim vehicles.
  var trafficAccidentAt = 0; // last local (offline) accident ms — 3 s cooldown
  // Bot 1+2: ambulances (online only) — victimId -> {spr, beacon, x, y,
  // heading, phase, waypoints, wp, dispatchAt, baseScale}. The server
  // drives the victim; the client animates the ambulance sprite along
  // the same road path (RoadNet.findRoadPath) at the same 240 px/s.
  var ambulances = {};
  var AMB_CLIENT_SPEED = 240, AMB_GATE_X = 4125, AMB_GATE_Y = 2050;
  // Ambulance 4-view (2026-11-28): the victim rides INSIDE the ambulance —
  // their container is hidden from pickup until delivery/cancel. A plain
  // visible=false would be undone next frame by updateCulling (it forces
  // player.visible = true and re-culls remotes), so the flag owns it.
  var playerHiddenInAmb = false;
  function setVictimHidden(victimId, hidden) {
    if (victimId === mySessionId) {
      playerHiddenInAmb = hidden;
      if (player) player.visible = !hidden;
      // The local speech bubble is world-space, not a child of the player
      // container — hide it too so it does not float at the pickup spot.
      if (hidden && bubble) bubble.visible = false;
    } else {
      var rp = remotePlayers[victimId];
      if (rp) {
        rp.hiddenInAmb = hidden;
        if (rp.container) rp.container.visible = !hidden;
      }
    }
  }
  function clearLocalTraffic() {
    // Remove the local sim sprites + their cullables so the server traffic
    // can take over (online) without double cars or stale cull entries.
    // Server vehicles (server: true) are never removed here.
    for (var i = traffic.length - 1; i >= 0; i--) {
      var v = traffic[i];
      if (v.server) continue;
      if (v.spr) { try { world.removeChild(v.spr); } catch (e) {} }
      for (var j = cullables.length - 1; j >= 0; j--) {
        if (cullables[j].obj === v.spr) cullables.splice(j, 1);
      }
      traffic.splice(i, 1);
    }
  }
  function switchTrafficToServer() {
    // Join / rejoin: stop the local sim, the server drives traffic now.
    if (traffic.length) clearLocalTraffic();
  }
  function switchTrafficToLocal() {
    // Back to offline: drop the server vehicles and restart the local sim
    // (same seed, so the cars keep their layout).
    for (var i = traffic.length - 1; i >= 0; i--) {
      var v = traffic[i];
      if (!v.server) continue;
      if (v.spr) { try { world.removeChild(v.spr); } catch (e) {} }
      for (var j = cullables.length - 1; j >= 0; j--) {
        if (cullables[j].obj === v.spr) cullables.splice(j, 1);
      }
      traffic.splice(i, 1);
    }
    if (!traffic.length) spawnTraffic();
  }
  var cullables = []; // {obj, x, y, w, h}
  var lampGlows = [];
  var keys = {};
  var joy = { active: false, id: null, dx: 0, dy: 0 };
  // HUD rework (2026-11-28): run/walk TOGGLE (DOM #runBtn pill next to the
  // joystick) replaces the old hold-to-sprint canvas button. Session-only
  // (in-memory): a returning player starts walking, never sprinting into
  // a stamina drain they did not ask for. Keyboard Shift still sprints
  // alongside it — both feed the same wantSprint in readInput().
  var runToggleOn = false;
  var started = false;
  var scale = 1;
  var longPressTimer = null, longPressPos = null;
  // TAP-TO-TALK (2026-11-25, phone play-test): long-press was the only
  // touch path and NPCs walk away in 500ms, so the menu opened on empty
  // air. A quick tap (<350ms, <14px move) on a nearby NPC/player now
  // opens the radial menu instantly; long-press stays as a fallback.
  var tapDown = null; // {sx, sy, t, wx, wy} — screen + world coords of pointerdown
  var talkHint = null; // world-space floating "💬" above the nearest in-range NPC/player
  // VEHICLES FIX (2026-11-25): the ridden vehicle was invisible (speed
  // changed but no sprite, no indicator) and owned parked vehicles were
  // never drawn — the player could not find or see their bike. rideSpr is
  // the vehicle sprite under the player; parkedVehicleNodes holds one
  // labelled container per vehicle type for the parked owned vehicles.
  var rideSpr = null;
  // Player action frames v2 (2026-11-28): { spr, face, animState,
  // animFrame, animDist, facing } for the local player; spr/face are set
  // in buildWorld (null when the M0 fallback drew instead). Remote
  // hero-avatar players get their own copy on the entry (see
  // createRemotePlayer). States are '<motion>_<view>' (stand/walk/run x
  // front/side/back, ride, fall_front) — see playerAnimState.
  var playerAnim = { spr: null, face: null, animState: 'stand_front', animFrame: 0, animDist: 0, facing: 'front' };
  var parkedVehicleNodes = {}; // id -> {c, spr}
  var radialTarget = null; // {kind, name, x, y, npc}
  var bubbleTimer = null;
  var minimapTimer = 0, fpsTimer = 0, fpsCount = 0, fpsValue = 60;

  var hudRefs = {}; // graphics/text refs created in buildHUD
  var radialMenu, radialButtons = [];
  var bubble, bubbleText;
  var minimapG, minimapMask;

  // ---------- M3: survival / faint / shipper (offline mirror of the server) ----------
  var faintInfo = null; // {at, until} — set when isFainted flips true
  var faintAlerts = []; // {x, y, until} — fainted players doctors must see (§3.4.3)
  var localSurv = { hungerAcc: 0, hpLossAcc: 0, regenAcc: 0 }; // offline 1s accumulators
  var orderArrow = null; // world-space arrow pointing at the delivery target
  var faintPanelEl = null, faintTextEl = null, hospitalBtnEl = null;
  // M4: online vehicle/motel state mirrored from the server (vehicleResult
  // / motelResult messages + state patches), and taxi-customer sprites.
  var onlineVehicles = { riding: '', bicycle: { owned: false }, motorbike: { owned: false } };
  var onlineTaxiCustomers = []; // {npcId, x, y} from server NpcState taxi_customer
  var onlineTaxi = { taxiMode: false, ride: null, customers: [], invitedBy: null };
  var taxiSprites = {}; // npcId -> Pixi container (taxi customers, both modes)
  var lastFaintSfxAt = 0; // M4: the 'fainted' broadcast + the state patch
  // both fire for one faint — play the sound at most once per 3 s.
  var JOB_LABELS = { unemployed: 'Chưa có', shipper: 'Shipper', doctor: 'Bác sĩ', taxi_driver: 'Tài xế' };

  // SFX (M3 skills revision, audio-gen tier a): safe wrapper — audio must
  // never crash the game, and sounds only play for events involving me.
  function sfx(name) {
    try { if (typeof DTA_SFX !== 'undefined' && DTA_SFX[name]) DTA_SFX[name](); } catch (e) { /* ignore */ }
  }

  // M4: faint sound, throttled — the server 'fainted' broadcast and the
  // state patch both fire for one faint; play at most once per 3 s.
  function playFaintSfx() {
    var now = Date.now();
    if (now - lastFaintSfxAt < 3000) return;
    lastFaintSfxAt = now;
    sfx('faint');
  }

  // VFX (rename+VFX, Godot-VFX principles adapted to Pixi): safe wrapper —
  // visuals must never crash the game. Same call sites as sfx() above, so
  // sight + sound fire together for the same event.
  function vfx(name, a, b, c) {
    try { if (typeof DTA_VFX !== 'undefined' && DTA_VFX[name]) DTA_VFX[name](a, b, c); } catch (e) { /* ignore */ }
  }

  // M2: random walkers use full-body persona sprites (cycling the 6 NPC
  // looks) instead of the M0 code-drawn person — no more SVG-looking NPCs.
  // Map v2: v3 taxiFull is Chú Ba STANDING with a helmet (verified by
  // viewing the sprite), so it is no longer a "man on a motorbike" — but
  // it stays reserved for the parked Guide and bot Chú Ba, and the walker
  // list must stay index-aligned with the persona list or a walker talks
  // in the wrong voice (e.g. bread sprite speaking as Chú Ba). Walkers
  // therefore cycle only the 5 on-foot personas.
  var WALKER_FULL = ['shipperFull', 'breadFull', 'policeFull', 'thugFull', 'studentFull'];
  var WALKER_PERSONAS = ['tung', 'lan', 'cong', 'ty', 'mai'];
  var NPC_NAMES = ['An', 'Bình', 'Chi', 'Dũng', 'Hà', 'Khánh', 'Linh', 'Minh', 'Ngọc', 'Phúc', 'Thu', 'Tuấn'];
  var NPC_COLORS = [0xe74c3c, 0x3498db, 0x2ecc71, 0xf39c12, 0x9b59b6, 0x1abc9c, 0xfd79a8, 0x00b894, 0x6c5ce7, 0xd63031, 0x0984e3, 0xe17055];
  // Cô Ba Sài Gòn v2 (2026-11-28): a DIRECTION-AWARE animated walker NPC —
  // 12 frames in assets/characters/coba-v2/ (CHARACTER ASSET SPEC v2:
  // stand 3 angles, walk 3 angles x 2 steps, fall 3 angles; side view
  // flipped in code for the other direction). Replaces the v1 5-row
  // side-only animator (stand/walk/run/ride/fall x4): run/ride are dropped
  // (she walks at 90 px/s so run never triggers; no NPC rides a bike).
  // Walk steps advance by DISTANCE traveled (~14px/step), not wall-clock,
  // so her feet match ground speed and stop when she pauses. The frames
  // load like every other texture (per-file try/catch in loadTextures):
  // a 404 leaves TEX[k] null and the animator keeps the current texture,
  // so this code is safe even if a PNG is missing — until they land, cô ba
  // renders as the M0 code-drawn person (makeFullBody fallback) and
  // animates nothing.
  var COBA2_FRAMES = {
    stand: { front: 'coba2_stand_front', side: 'coba2_stand_side', back: 'coba2_stand_back' },
    walk: {
      front: ['coba2_walk_front_0', 'coba2_walk_front_1'],
      side: ['coba2_walk_side_0', 'coba2_walk_side_1'],
      back: ['coba2_walk_back_0', 'coba2_walk_back_1']
    },
    fall: { front: 'coba2_fall_front', side: 'coba2_fall_side', back: 'coba2_fall_back' }
  };
  var COBA_STEP_PX = 14; // distance-based stepping: one walk step per ~14px traveled
  // Facing smoothing (video bug 2026-11-28): the facing of a lerp-driven
  // character (cô ba online, remote players) follows the SMOOTHED per-tick
  // displacement — the net travel over ~0.5s (exponential, tau 0.25s) —
  // not the single per-tick step. A lerp step is ~1px/frame and patch
  // bursts / turn lag make it X-dominant for seconds while the character
  // travels north/south, so she showed the side view on a north-south
  // sidewalk. The smoothed vector averages the recent steps, so the facing
  // follows the real direction of travel. The LOCAL player does NOT use
  // this (her facing follows the clean joystick input instantly).
  var FACE_SMOOTH_TAU = 0.25; // seconds; effective window ~2x tau (~0.5s)
  // Pure facing selection (extracted by test/coba-check.js): dominant
  // movement direction — up -> back view, down -> front view, horizontal
  // -> side view. An exact tie (|dx| == |dy|) counts as horizontal.
  function cobaFacing(dx, dy) {
    if (Math.abs(dy) > Math.abs(dx)) return dy < 0 ? 'back' : 'front';
    return 'side';
  }
  // Pure state selection (extracted by test/coba-check.js). States are
  // '<motion>_<view>': stand/walk/fall x front/side/back. While down, the
  // view freezes at the facing she had when knocked down (lastFacing);
  // idle keeps the last facing too.
  function cobaAnimState(down, moving, dx, dy, lastFacing) {
    if (down) return 'fall_' + lastFacing;
    if (!moving) return 'stand_' + lastFacing;
    return 'walk_' + cobaFacing(dx, dy);
  }
  // Advance cô ba's animation one tick: swap the inner sprite texture and
  // own her flip (the generic walker flip in updateNPCs is skipped for
  // her). `dx, dy` is this tick's actual displacement in px. n.cobaSpr is
  // null while the M0 fallback drew instead — then this is a no-op. A null
  // frame texture is skipped, never applied. Walk is a 2-step cycle
  // (walk_*_0 <-> walk_*_1) advanced by distance; stand/fall are single
  // frames per view and hold. The FACING follows the smoothed displacement
  // (n.faceSm, net travel over ~0.5s — see FACE_SMOOTH_TAU), not the raw
  // per-tick step, so patch jitter / turn lag on the online lerp cannot
  // flip her to the side view mid-sidewalk; the walk steps still use the
  // RAW distance so her feet match ground speed.
  function updateCobaAnim(n, dt, dx, dy) {
    if (!n.cobaSpr) return;
    var down = !!(n.downUntil && Date.now() < n.downUntil);
    var moved = Math.hypot(dx, dy);
    var moving = moved > 0.5;
    if (!n.faceSm) n.faceSm = { x: 0, y: 0 };
    var sa = 1 - Math.exp(-dt / FACE_SMOOTH_TAU);
    n.faceSm.x += (dx - n.faceSm.x) * sa;
    n.faceSm.y += (dy - n.faceSm.y) * sa;
    if (!down && moving) {
      var sm = Math.hypot(n.faceSm.x, n.faceSm.y);
      if (sm > 0.2) n.facing = cobaFacing(n.faceSm.x, n.faceSm.y);
    }
    var state = cobaAnimState(down, moving, n.faceSm.x, n.faceSm.y, n.facing);
    if (state !== n.animState) {
      n.animState = state; n.animFrame = 0; n.animDist = 0;
      cobaApplyFrame(n);
    }
    if (state.indexOf('walk_') === 0) {
      n.animDist += moved;
      while (n.animDist >= COBA_STEP_PX) {
        n.animDist -= COBA_STEP_PX;
        n.animFrame = (n.animFrame + 1) % 2;
        cobaApplyFrame(n);
      }
    }
    // Flip the inner face container (dog-streak rule: never the sprite
    // itself). The side view faces LEFT as drawn: moving left shows it as
    // drawn (+1), moving right mirrors it (-1). Front/back views are
    // symmetric and always show as drawn (+1); while idle the last flip
    // is kept for the side view. While down the flip is frozen with the
    // rest of her pose.
    if (!down) {
      var face = n.face || n.container;
      if (n.facing === 'side') {
        // Flip from the SMOOTHED x too, so a jittery lerp step cannot
        // flicker her between facing left and right mid-stride.
        if (n.faceSm.x < -0.1) face.scale.x = 1;
        else if (n.faceSm.x > 0.1) face.scale.x = -1;
      } else {
        face.scale.x = 1;
      }
    }
  }
  function cobaApplyFrame(n) {
    var parts = n.animState.split('_'); // e.g. ['walk', 'side']
    var entry = COBA2_FRAMES[parts[0]][parts[1]];
    var key = Array.isArray(entry) ? entry[n.animFrame] : entry;
    var tex = TEX[key];
    if (!tex) return;
    if (n.cobaSpr.texture !== tex) n.cobaSpr.texture = tex;
    // Frames are near-square canvases (stand ~880x870, walk ~633x634,
    // fall ~893x908 with the lying figure horizontal inside): re-apply
    // the 40px world height so the swap never changes her rendered size.
    n.cobaSpr.height = CHAR_H;
    n.cobaSpr.width = CHAR_H * tex.width / tex.height;
  }
  // Player action frames v2 (2026-11-28): 12 direction-aware frames in
  // assets/characters/player-v2/ (CHARACTER ASSET SPEC v2: stand 3 angles,
  // walk 3 angles x 2 steps, fall 3 angles), mirroring the cô ba v2
  // animator above. States are '<motion>_<view>': stand/walk/run x
  // front/side/back, plus ride (the OLD side-view frames — no v2 ride
  // pose exists yet) and fall_front (faint). Sprint reuses the walk
  // frames: the higher speed (300 vs 180 px/s) already steps them faster,
  // so no run row is needed. Walk steps advance by DISTANCE traveled
  // (~14px/step), not wall-clock, so the feet match ground speed and stop
  // when the player pauses. The frames load like every other texture
  // (per-file try/catch in loadTextures): a 404 leaves TEX[k] null and
  // the animator keeps the current texture, so this code is safe even if
  // a PNG is missing. On-foot states (stand/walk/fall) resolve through
  // PLAYER3_FRAMES below (v3, 2026-11-29); this v2 table is the
  // fallback when a v3 PNG is missing (playerApplyFrame) and still
  // owns the ride poses' fallback list (rideOld).
  var PLAYER2_FRAMES = {
    stand: { front: 'player2_stand_front', side: 'player2_stand_side', back: 'player2_stand_back' },
    walk: {
      front: ['player2_walk_front_0', 'player2_walk_front_1'],
      side: ['player2_walk_side_0', 'player2_walk_side_1'],
      back: ['player2_walk_back_0', 'player2_walk_back_1']
    },
    fall: { front: 'player2_fall_front', side: 'player2_fall_side', back: 'player2_fall_back' },
    // Ride uses the v3 seated poses (2026-11-29): one frame per
    // direction (side/front/back) — the rider changes view with the
    // ride direction while the vehicle stays its side view. The old
    // 4-frame side-view list is kept as rideOld, the fallback when a
    // v3 pose PNG is missing (playerApplyFrame). The motorbike vehicle
    // pair does NOT cycle (frame 1 is misaligned), so the ride cycle
    // length is 1 — see updatePlayerAnim.
    ride: { side: 'player3_ride_side_clean', front: 'player3_ride_front', back: 'player3_ride_back' },
    rideOld: ['player_ride_0', 'player_ride_1', 'player_ride_2', 'player_ride_3']
  };
  // Player action frames v3 (2026-11-29): the on-foot identity —
  // white t-shirt, blue jeans, black sneakers. Same shape as the v2
  // table (stand/walk per view, 2-step walk lists); fall is a single
  // front frame used for ALL directions (no 3-angle fall set was
  // supplied — the user sent one lying face-down frame). The v2 table
  // above stays as the fallback when a v3 PNG is missing.
  var PLAYER3_FRAMES = {
    stand: { front: 'player3_stand_front', side: 'player3_stand_side', back: 'player3_stand_back' },
    walk: {
      front: ['player3_walk_front_0', 'player3_walk_front_1'],
      side: ['player3_walk_side_0', 'player3_walk_side_1'],
      back: ['player3_walk_back_0', 'player3_walk_back_1']
    },
    fall: { front: 'player3_fall_front' }
  };
  var PLAYER_STEP_PX = 14; // distance-based stepping: one frame per ~14px traveled
  var PLAYER_RUN_SPEED = 240; // px/s: remotes faster than this are sprinting (walk 180, sprint 300)
  // Pure facing selection (same dominant-axis rule as cobaFacing): up ->
  // back view, down -> front view, horizontal -> side view. An exact tie
  // (|dx| == |dy|) counts as horizontal.
  function playerFacing(dx, dy) {
    if (Math.abs(dy) > Math.abs(dx)) return dy < 0 ? 'back' : 'front';
    return 'side';
  }
  // Pure state selection (extracted by test/player-check.js). Priority:
  // fainted > riding > moving (walk/run by sprinting) > idle (stand in
  // last facing). `dx, dy` is the movement direction this tick (the input
  // for the local player, the smoothed lerp displacement for remotes).
  function playerAnimState(riding, fainted, sprinting, moving, dx, dy, lastFacing) {
    if (fainted) return 'fall_front';
    if (riding) return 'ride';
    if (!moving) return 'stand_' + lastFacing;
    return (sprinting ? 'run_' : 'walk_') + playerFacing(dx, dy);
  }
  // Resolve a state to its texture key (extracted by test/player-check.js).
  // walk/run share the walk frame lists (sprint reuses them); ride uses
  // the v3 seated pose for the ride view (side/front/back, one frame per
  // direction — `view` comes from t.rideView, default side); fall is
  // always the front frame. On-foot states resolve from PLAYER3_FRAMES
  // (v3); the v2 equivalent comes from playerFrameKeyV2 (fallback).
  function playerFrameKey(state, frame, view) {
    if (state === 'ride') return PLAYER2_FRAMES.ride[view || 'side'];
    if (state === 'fall_front') return PLAYER3_FRAMES.fall.front;
    var parts = state.split('_'); // e.g. ['walk', 'side'] or ['stand', 'front']
    if (parts[0] === 'stand') return PLAYER3_FRAMES.stand[parts[1]];
    return PLAYER3_FRAMES.walk[parts[1]][frame % 2];
  }
  // Resolve a state to its v2 texture key — the fallback when a v3
  // on-foot PNG is missing (playerApplyFrame). Same shape as
  // playerFrameKey, but against the v2 table (extracted by
  // test/player-check.js alongside playerFrameKey).
  function playerFrameKeyV2(state, frame) {
    if (state === 'fall_front') return PLAYER2_FRAMES.fall.front;
    var parts = state.split('_');
    if (parts[0] === 'stand') return PLAYER2_FRAMES.stand[parts[1]];
    return PLAYER2_FRAMES.walk[parts[1]][frame % 2];
  }
  // Advance one tick and swap the inner sprite texture. `t` is
  // { spr, face, animState, animFrame, animDist, facing } — the local
  // player's playerAnim, or a remote hero-avatar entry's copy. `dist` is
  // this tick's actual displacement in px; `dx, dy` is the direction this
  // tick (the input for the local player, the smoothed lerp displacement
  // for remotes). `t.spr` is null while the M0 fallback drew instead —
  // then this is a no-op. A null frame texture is skipped, never applied.
  // 'stand_*' holds the stand frame of the last facing; 'fall_front'
  // holds the lying frame. Frames advance by DISTANCE traveled
  // (~14px/frame), not wall-clock, so the feet match ground speed and
  // stop when the player pauses (same rule as the cô ba v2 animator).
  // The flip is owned here (same rule as cô ba): the side view faces LEFT
  // as drawn, so moving left shows it as drawn (+1) and moving right
  // mirrors it (-1); front/back views are symmetric (+1); while fainted
  // the flip is frozen with the pose.
  function updatePlayerAnim(t, dt, state, dist, dx, dy) {
    if (!t.spr) return;
    if (state === 'ride') {
      // Ride is direction-aware (v3 poses, 2026-11-29): the view follows
      // the dominant movement axis (same rule as playerFacing); while
      // stopped the last view persists (same rule as the vehicle
      // branch's rideDir), so the pose never snaps to side at a stop.
      if (Math.abs(dy) > Math.abs(dx)) t.rideView = dy < 0 ? 'back' : 'front';
      else if (Math.abs(dx) > 0.1 || Math.abs(dy) > 0.1) t.rideView = 'side';
      if (!t.rideView) t.rideView = 'side';
    }
    if (state.indexOf('walk_') === 0 || state.indexOf('run_') === 0) {
      t.facing = playerFacing(dx, dy);
    }
    if (state !== t.animState) {
      t.animState = state; t.animFrame = 0; t.animDist = 0;
      playerApplyFrame(t);
    }
    if (state === 'ride' || state.indexOf('walk_') === 0 || state.indexOf('run_') === 0) {
      t.animDist += dist;
      while (t.animDist >= PLAYER_STEP_PX) {
        t.animDist -= PLAYER_STEP_PX;
        // Ride has one rider frame per direction and a static vehicle
        // (the motorbike frame pair is misaligned, so it does not
        // cycle): the cycle length is 1, the frame index stays 0 and
        // only the view (t.rideView) changes the texture. Walk/run
        // keep their 2-frame lists.
        var cycleLen = state === 'ride' ? 1 : PLAYER2_FRAMES.walk[t.facing].length;
        t.animFrame = (t.animFrame + 1) % cycleLen;
        playerApplyFrame(t);
      }
    }
    if (t.face && state !== 'fall_front') {
      // Ride uses t.rideView (not t.facing, which keeps the last walk
      // facing); the flip rule is the same — side faces left as drawn.
      var view = state === 'ride' ? (t.rideView || 'side') : t.facing;
      if (view === 'side') {
        if (dx < -0.1) t.face.scale.x = 1;
        else if (dx > 0.1) t.face.scale.x = -1;
      } else {
        t.face.scale.x = 1;
      }
    }
  }
  function playerApplyFrame(t) {
    var key = t.animState === 'ride'
      ? playerFrameKey(t.animState, t.animFrame, t.rideView || 'side')
      : playerFrameKey(t.animState, t.animFrame);
    // Ride fit (2026-11-29, user decision — bike 40px): while riding the
    // rider sits 2px lower (sprite y -1 instead of the makeFullBody -3)
    // so the seat sits deeper on the saddle and the hands sit closer to
    // the grips. Restored on foot. The guard keeps the headless test
    // stub (spr without position) working; the real sprite always has it.
    if (t.spr.position) t.spr.position.y = t.animState === 'ride' ? -1 : -3;
    var tex = TEX[key];
    // Ride fallback: a missing v3 pose PNG (not uploaded yet) falls back
    // to the old side-view ride frames instead of freezing the rider on
    // a stand/walk texture. Other states keep the existing null-skip.
    if (!tex && t.animState === 'ride' && PLAYER2_FRAMES.rideOld) {
      tex = TEX[PLAYER2_FRAMES.rideOld[t.animFrame % PLAYER2_FRAMES.rideOld.length]];
    }
    // On-foot fallback: a missing v3 stand/walk/fall PNG falls back to
    // the v2 frame for the same state instead of freezing the player on
    // the previous texture.
    if (!tex && t.animState !== 'ride') {
      tex = TEX[playerFrameKeyV2(t.animState, t.animFrame)];
    }
    if (!tex) return;
    if (t.spr.texture !== tex) t.spr.texture = tex;
    // Frames are near-square canvases (same pipeline as cô ba v2):
    // re-apply the 40px world height so the swap never changes the
    // rendered size (same rule as cobaApplyFrame). EXCEPT the v3 fall
    // texture itself: it is a tightly cropped lying figure (354x133),
    // so height-fitting would stretch it to ~106px long — 2.7x the
    // body. A lying body is as long as it is tall, so fit the v3 fall
    // by WIDTH (40px long, ~15px thick) instead. (The branch tests the
    // applied texture, not the requested key: a missing v3 fall falls
    // back to the near-square v2 canvas, which height-fits normally.)
    if (tex === TEX[PLAYER3_FRAMES.fall.front]) {
      t.spr.width = CHAR_H;
      t.spr.height = CHAR_H * tex.height / tex.width;
    } else {
      t.spr.height = CHAR_H;
      t.spr.width = CHAR_H * tex.width / tex.height;
    }
  }
  var TALK_LINES = [
    'Chào bạn! Thành phố hôm nay đông vui lắm.',
    'Đi làm Shipper kiếm tiền nhanh lắm, thử đi.',
    'Đói thì ghé Cửa Hàng Tiện Lợi mua bánh mì nhé.',
    'Ban đêm đi xe ôm được thêm phụ cấp 30% đó.',
    'Muốn mua xe máy thì qua Showroom ở phía Tây Nam.',
    'Ngân hàng ở phía Tây Bắc, nhớ gửi tiền cho an toàn.'
  ];

  function text(str, size, fill, bold) {
    return new PIXI.Text({
      text: str,
      style: {
        fontFamily: 'Arial, sans-serif', fontSize: size || 14,
        fill: fill !== undefined ? fill : 0xffffff,
        fontWeight: bold ? 'bold' : 'normal', align: 'center'
      }
    });
  }
  function barLabel(str, x, y, parent, size) {
    var t = text(str, size || 12, 0xffffff, true);
    t.anchor.set(0, 0.5); t.position.set(x, y); parent.addChild(t); return t;
  }

  function makePerson(color, withDir) {
    var c = new PIXI.Container();
    var g = new PIXI.Graphics();
    // shadow
    g.ellipse(0, 14, 14, 6).fill({ color: 0x000000, alpha: 0.25 });
    // body
    g.roundRect(-11, -6, 22, 24, 8).fill(color);
    g.roundRect(-11, -6, 22, 24, 8).stroke({ width: 2, color: 0x000000, alpha: 0.25 });
    // head
    g.circle(0, -16, 10).fill(0xffd9b3);
    g.circle(0, -16, 10).stroke({ width: 2, color: 0x000000, alpha: 0.2 });
    // eyes
    g.circle(-3.5, -17, 1.4).fill(0x222222);
    g.circle(3.5, -17, 1.4).fill(0x222222);
    if (withDir) {
      g.moveTo(0, -30); g.lineTo(-5, -38); g.lineTo(5, -38); g.closePath().fill(0xffffff);
    }
    c.addChild(g);
    return c;
  }

  // M2 full-body character (REPLACES the M1 circular badge — user complaint:
  // "người chơi sao lại là avatar hình tròn?"). A transparent full-body
  // sprite (head + body + legs) standing on the map with a soft shadow
  // ellipse under the feet + name label above. The inner `face` container
  // holds the sprite only (flips for direction, bobs while walking) — the
  // shadow and the name label never mirror. Falls back to the M0 code-drawn
  // person when no texture is available. Map v2: v3 figures are high-angle
  // overhead (MAP_V3_DESIGN.md §6) — 40 world px tall, so at mobile zoom
  // 1.6x they render ~64px on a 390px portrait screen.
  var CHAR_H = 40;
  function makeFullBody(tex, nameText) {
    var c = new PIXI.Container();
    var face = new PIXI.Container();
    var shadow = new PIXI.Graphics();
    shadow.ellipse(0, 18, 13, 5).fill({ color: 0x000000, alpha: 0.25 });
    c.addChild(shadow);
    if (tex) {
      var spr = new PIXI.Sprite(tex);
      spr.anchor.set(0.5, 0.5);
      spr.height = CHAR_H;
      spr.width = CHAR_H * tex.width / tex.height;
      spr.position.set(0, -3);
      face.addChild(spr);
    } else {
      // fallback: M0 code-drawn person (same shapes as makePerson)
      var g = new PIXI.Graphics();
      g.roundRect(-11, -6, 22, 24, 8).fill(0x2980b9);
      g.roundRect(-11, -6, 22, 24, 8).stroke({ width: 2, color: 0x000000, alpha: 0.25 });
      g.circle(0, -16, 10).fill(0xffd9b3);
      g.circle(0, -16, 10).stroke({ width: 2, color: 0x000000, alpha: 0.2 });
      g.circle(-3.5, -17, 1.4).fill(0x222222);
      g.circle(3.5, -17, 1.4).fill(0x222222);
      face.addChild(g);
    }
    c.addChild(face);
    c.userData = c.userData || {};
    c.userData.face = face;
    if (nameText) {
      var label = text(nameText, 12, 0xffffff, true);
      label.anchor.set(0.5, 0.5);
      label.position.set(0, -32);
      label.style.stroke = { color: 0x000000, width: 3 };
      c.addChild(label);
      c.userData.label = label;
    }
    return c;
  }

  // HUD COMPACTION (2026-11-28): job label above the head — the panel
  // "Nghề:" line is gone, so the chosen job shows in the world instead.
  // 9px non-bold, thinner/smaller than the 12px bold name label at (0,-32);
  // sits above it at (0,-48). The speech bubble sits at (0,-66) with its
  // box ending at -76, so the two never overlap. Hidden (not destroyed)
  // when the character has no job, so picking a job later just re-shows it.
  // The label is a child of the container (like the name label), never of
  // `face` — so direction flips and the ambulance hide never affect it
  // beyond the container itself.
  function setJobLabel(container, jobKey) {
    if (!container) return;
    var ud = container.userData || (container.userData = {});
    var label = JOB_LABELS[jobKey];
    if (!label || !jobKey || jobKey === 'unemployed') {
      if (ud.jobLabel) ud.jobLabel.visible = false;
      return;
    }
    if (!ud.jobLabel) {
      var t = text(label, 9, 0xffe082, false);
      t.anchor.set(0.5, 0.5);
      t.position.set(0, -48);
      t.style.stroke = { color: 0x000000, width: 3 };
      container.addChild(t);
      ud.jobLabel = t;
    }
    ud.jobLabel.text = label;
    ud.jobLabel.visible = true;
  }

  function avatarTexFor(avatarKey) {
    var k = AVATAR_TEX[avatarKey] || 'hero';
    return TEX[k] || null;
  }
  // Map v2 prop helper: a transparent v3 *-full.png at a world size.
  // `w` = width in world px; height follows the texture aspect. Returns
  // null (caller draws nothing) when the texture failed to load.
  function propSprite(texKey, x, y, w) {
    var tex = TEX[texKey];
    if (!tex) return null;
    var spr = new PIXI.Sprite(tex);
    spr.anchor.set(0.5, 0.5);
    spr.width = w;
    spr.height = w * tex.height / tex.width;
    spr.position.set(x, y);
    if (world) world.addChild(spr);
    cullables.push({ obj: spr, x: x - w / 2, y: y - spr.height / 2, w: w, h: spr.height });
    return spr;
  }
  // Bush spots inside the two flower gardens (Map v2 §4: A x3, B x2).
  function gdBushSpots() {
    return [{ x: 590, y: 3200 }, { x: 890, y: 3350 }, { x: 740, y: 3300 },
            { x: 3010, y: 750 }, { x: 3310, y: 900 }];
  }
  // Map v2 §7: one wandering animal (dog/cat). Visual only — no NPC id, no
  // radial menu, no chat. Sprite drawn by width (dog 30px, cat 22px).
  function spawnAnimal(kind, x, y, speed, w) {
    var tex = TEX[kind];
    if (!tex) return;
    var spr = new PIXI.Sprite(tex);
    spr.anchor.set(0.5, 0.5);
    spr.width = w;
    spr.height = w * tex.height / tex.width;
    spr.position.set(x, y);
    world.addChild(spr);
    var tgt = animalTarget({ x: x, y: y });
    // DOG-STREAK FIX (2026-11-25): PixiJS derives a Sprite's rendered
    // width from scale.x (width = |scale.x| * texture.width) — and setting
    // .width only sets scale.x = w / texture.width ONCE. The old flip code
    // below did `container.scale.x = -1`, which reset the dog's rendered
    // width to the full texture width (301px) while the height stayed ~36px:
    // a flat tan smear with the magenta shadow fringe along its bottom edge
    // (exactly the user's 05:52 + 08:22 screenshots, ~80% of a 390px screen
    // at zoom 1.0x). Keep the base scale and flip by SIGN only, so the
    // rendered size never changes. Same rule for every width-sized sprite.
    var a = { kind: kind, container: spr, baseScaleX: spr.scale.x, x: x, y: y, targetX: tgt.x, targetY: tgt.y, speed: speed, pauseUntil: 0 };
    spr.userData = a; // lets updateCulling follow the animal (same as NPCs)
    animals.push(a);
    cullables.push({ obj: spr, x: x - 20, y: y - 20, w: 40, h: 40 });
  }
  // Animals wander locally (client-side only — the server never sees them).
  // Same pattern as the offline NPC walk: pick a new open target on arrival
  // or when blocked, pause 3-8 s, flip by horizontal movement.
  // Điểm đích gần đó mà đường thẳng tới nó không cắt lòng đường / vật cản.
  function animalTarget(a) {
    for (var i = 0; i < 30; i++) {
      var x = a.x + (Math.random() - 0.5) * 440, y = a.y + (Math.random() - 0.5) * 440;
      if (!isOpenPoint(x, y)) continue;
      var clear = true;
      for (var t = 1; t <= 20; t++) {
        var px = a.x + (x - a.x) * t / 20, py = a.y + (y - a.y) * t / 20;
        if (inRoad(px, py) || blocked(px, py, 10)) { clear = false; break; }
      }
      if (clear) return { x: x, y: y };
    }
    return { x: a.x, y: a.y };
  }
  function updateAnimals(dt) {
    var now = Date.now();
    animals.forEach(function (a) {
      if (netMode === 'online') {
        // Server-driven: lerp toward the server position (a.tx/a.ty, set
        // from state.npcs patches via syncNpc); the server wanders the
        // animals. A knocked-down animal stays put (the server holds it
        // 3 s after a hit, so its state position does not move).
        if (a.tx === undefined) return;
        var tdx = a.tx - a.x, tdy = a.ty - a.y;
        var td = Math.hypot(tdx, tdy);
        if (td > 1) {
          var k = Math.min(1, dt * 10);
          a.x += tdx * k; a.y += tdy * k;
          a.container.position.set(a.x, a.y);
          a.container.zIndex = a.y;
          // Flip by sign of the BASE scale (same dog-streak rule as below).
          if (tdx < -0.5) a.container.scale.x = -Math.abs(a.baseScaleX);
          else if (tdx > 0.5) a.container.scale.x = Math.abs(a.baseScaleX);
        }
        return;
      }
      // Knocked down by a car (offline accident): stay down 3 s, then walk on.
      if (a.downUntil && now < a.downUntil) return;
      if (now < a.pauseUntil) return;
      var dx = a.targetX - a.x, dy = a.targetY - a.y;
      var d = Math.hypot(dx, dy);
      if (d < 10) {
        a.pauseUntil = now + 3000 + Math.random() * 5000;
        var p = animalTarget(a);
        a.targetX = p.x; a.targetY = p.y;
        return;
      }
      var nx = a.x + dx / d * a.speed * dt, ny = a.y + dy / d * a.speed * dt;
      if (blocked(nx, a.y, 10) || blocked(a.x, ny, 10)) {
        var p2 = animalTarget(a);
        a.targetX = p2.x; a.targetY = p2.y;
        return;
      }
      a.x = nx; a.y = ny;
      a.container.position.set(a.x, a.y);
      a.container.zIndex = a.y; // y-sorted with the player (traffic)
      // Flip by sign of the BASE scale (see spawnAnimal): scale.x = -1
      // would blow the sprite up to its full texture width (dog streak).
      if (dx < -0.1) a.container.scale.x = -Math.abs(a.baseScaleX);
      else if (dx > 0.1) a.container.scale.x = Math.abs(a.baseScaleX);
    });
  }
  // ---------- Traffic: mô phỏng nằm ở shared/roadnet.js, đây chỉ vẽ sprite.
  // Ảnh ô tô có đầu xe quay sang TRÁI, ảnh xe máy có đầu xe quay LÊN.
  var TRAFFIC_COUNT = 20;
  var HEADING_FIX = { car: Math.PI, motorbike: Math.PI / 2 };
  var MOTORBIKE_TYPES = [
    'scooter_red', 'cub_green', 'scooter_white', 'cub_red', 'scooter_brown', 'cub_blue'
  ];
  var BIKE_NAMES = {
    scooter_white: 'Xe ga Vision (Trắng)',
    scooter_brown: 'Xe ga Nouvo (Nâu đồng)',
    scooter_red:   'Xe ga Lead (Đỏ đô)',
    cub_green:     'Xe Cub 50 (Xanh rêu)',
    cub_red:       'Xe Super Cub (Đỏ cờ)',
    cub_blue:      'Xe Honda Dream (Xanh tím)'
  };
  // Traffic cars: new pixel-art sedan (assets/vehicles/cars/), random color.
  // Old Kenney types (carTaxi/carSedan/...) stay in the TEX table because
  // the parked props at the police station/hospital/warehouse/cafe still
  // use carPolice/carAmbulance/carTruck/carTaxi (main.js ~939-942).
  var CAR_COLORS = ['red', 'black', 'navy', 'taxi2', 'bus'];
  // Sprite for one traffic vehicle (car or motorbike), or null when its
  // texture is missing. Shared by the local sim (spawnTraffic, offline)
  // and the server-driven traffic (syncTraffic, online).
  function makeTrafficSprite(v) {
    var tex, spr;
    if (v.kind === 'motorbike') {
      var texKey = v.bikeType || 'cub_red';
      tex = TEX[texKey + '_down'] || TEX[texKey + '_side'] || TEX.motorbike;
      if (!tex) return null;
      spr = new PIXI.Sprite(tex);
      spr.anchor.set(0.5, 0.5);
      spr.width = 28; spr.height = 28 * tex.height / tex.width;
    } else {
      tex = TEX['car_' + v.carColor + '_down'] || TEX.car;
      if (!tex) return null;
      spr = new PIXI.Sprite(tex);
      spr.anchor.set(0.5, 0.5);
      // chiều dài xe = v.len; giữ nguyên tỉ lệ ảnh
      var k = v.len / tex.width;
      spr.width = tex.width * k; spr.height = tex.height * k;
    }
    spr.userData = v; // lets updateCulling follow the vehicle (same as NPCs)
    world.addChild(spr);
    cullables.push({ obj: spr, x: v.x - 55, y: v.y - 55, w: 110, h: 110 });
    return spr;
  }
  function spawnTraffic() {
    if (!world) return;
    var bikeIdx = 0, carIdx = 0;
    // Seeded (RoadNet.TRAFFIC_SEED): the offline layout matches the
    // server's layout, so going online/offline never reshuffles the cars.
    RoadNet.createTraffic(TRAFFIC_COUNT, RoadNet.mulberry32(RoadNet.TRAFFIC_SEED)).forEach(function (v) {
      if (v.kind === 'motorbike') v.bikeType = MOTORBIKE_TYPES[bikeIdx++ % MOTORBIKE_TYPES.length];
      else v.carColor = CAR_COLORS[carIdx++ % CAR_COLORS.length];
      var spr = makeTrafficSprite(v);
      if (!spr) return;
      v.spr = spr;
      traffic.push(v);
    });
    updateTraffic(0);
  }
  function trafficObstacles() {
    var list = [];
    if (!playerState.isFainted) list.push(playerState);
    npcs.forEach(function (n) { list.push(n); });
    Object.keys(remotePlayers).forEach(function (id) {
      list.push({ x: remotePlayers[id].rx, y: remotePlayers[id].ry });
    });
    return list;
  }
  // Position + heading texture swap for one traffic vehicle. Shared by the
  // offline sim and the online state-driven render (same 2.5D scheme:
  // swap texture by heading quadrant, never rotate the sprite).
  function renderTrafficVehicle(v) {
    if (!v.spr) return;
    v.spr.position.set(v.x, v.y);
    v.spr.zIndex = v.y; // y-sorted with the player
      if (v.kind === 'motorbike') {
        var h = v.heading;
        while (h > Math.PI) h -= 2 * Math.PI;
        while (h < -Math.PI) h += 2 * Math.PI;

        var texKey = v.bikeType || 'cub_red';
        var sprTex, scaleX = 1, baseW = 32;

        if (h >= -Math.PI / 4 && h < Math.PI / 4) {
          // Đi sang ĐÔNG (phải) -> nhìn nghiêng lật ngang
          sprTex = TEX[texKey + '_side'];
          scaleX = -1;
          baseW = 44;
        } else if (h >= Math.PI / 4 && h < 3 * Math.PI / 4) {
          // Đi sang NAM (xuống) -> nhìn thẳng phía trước
          sprTex = TEX[texKey + '_down'];
          scaleX = 1;
          baseW = 28;
        } else if (h >= -3 * Math.PI / 4 && h < -Math.PI / 4) {
          // Đi sang BẮC (lên) -> nhìn từ phía sau
          sprTex = TEX[texKey + '_up'];
          scaleX = 1;
          baseW = 28;
        } else {
          // Đi sang TÂY (trái) -> nhìn nghiêng
          sprTex = TEX[texKey + '_side'];
          scaleX = 1;
          baseW = 44;
        }

        if (sprTex) {
          if (v.spr.texture !== sprTex) v.spr.texture = sprTex;
          v.spr.width = baseW;
          v.spr.height = baseW * sprTex.height / sprTex.width;
          v.spr.scale.x = scaleX * Math.abs(v.spr.scale.x);
        }
        v.spr.rotation = 0; // 2.5D Pixel Art giữ thẳng góc nhìn
      } else {
        // Cars: 3-direction 2.5D sprites, same scheme as motorbikes —
        // swap texture by heading quadrant, never rotate the sprite.
        var h = v.heading;
        while (h > Math.PI) h -= 2 * Math.PI;
        while (h < -Math.PI) h += 2 * Math.PI;
        var ck = 'car_' + (v.carColor || 'red');
        var isBus = v.carColor === 'bus';
        var sideW = isBus ? 100 : 66, frontW = isBus ? 52 : 40;
        var sprTex, scaleX = 1, baseW = 40;
        if (h >= -Math.PI / 4 && h < Math.PI / 4) {
          sprTex = TEX[ck + '_side']; scaleX = -1; baseW = sideW;
        } else if (h >= Math.PI / 4 && h < 3 * Math.PI / 4) {
          sprTex = TEX[ck + '_down']; scaleX = 1; baseW = frontW;
        } else if (h >= -3 * Math.PI / 4 && h < -Math.PI / 4) {
          sprTex = TEX[ck + '_up']; scaleX = 1; baseW = frontW;
        } else {
          sprTex = TEX[ck + '_side']; scaleX = 1; baseW = sideW;
        }
        if (sprTex) {
          if (v.spr.texture !== sprTex) v.spr.texture = sprTex;
          v.spr.width = baseW;
          v.spr.height = baseW * sprTex.height / sprTex.width;
          v.spr.scale.x = scaleX * Math.abs(v.spr.scale.x);
        }
        v.spr.rotation = 0;
      }
  }
  function updateTraffic(dt) {
    if (netMode === 'online') {
      // Server-authoritative: the server steps the sim (shared RoadNet,
      // fixed seed); the client only lerps each sprite toward its state
      // position (20 Hz patches) — no local sim, no local braking.
      for (var i = 0; i < traffic.length; i++) {
        var v = traffic[i];
        if (v.tx === undefined) { v.tx = v.x; v.ty = v.y; }
        var k = Math.min(1, dt * 12);
        v.x += (v.tx - v.x) * k;
        v.y += (v.ty - v.y) * k;
        renderTrafficVehicle(v);
      }
      return;
    }
    // Offline: step the LOCAL sim only (server vehicles, if any are
    // already in traffic[] from a just-finished session, are not stepped
    // — they have no from/to/curve fields and stepTraffic would crash).
    var localTraffic = [];
    for (var li = 0; li < traffic.length; li++) {
      if (!traffic[li].server) localTraffic.push(traffic[li]);
    }
    RoadNet.stepTraffic(localTraffic, dt, signalNow(), trafficObstacles());
    for (var i = 0; i < traffic.length; i++) renderTrafficVehicle(traffic[i]);
    checkOfflineAccident();
  }
  // Bot 1+2: AMBULANCE render — 4-view frames (2026-11-28): front/back/
  // left/right, all 64x48 on one canvas, so one display width (66) fits
  // every view. Heading quadrants, same scheme as the traffic cars —
  // never rotate the sprite. Left/right are distinct frames, so there is
  // NO horizontal flip any more (the old single side view flipped west).
  // A red beacon child pulses on a run. Falls back to car_ambulance.png
  // when a 4-view frame failed to load.
  function ambViewForHeading(heading) {
    var h = heading;
    while (h > Math.PI) h -= 2 * Math.PI;
    while (h < -Math.PI) h += 2 * Math.PI;
    if (h >= -Math.PI / 4 && h < Math.PI / 4) return 'right';
    if (h >= Math.PI / 4 && h < 3 * Math.PI / 4) return 'front';
    if (h >= -3 * Math.PI / 4 && h < -Math.PI / 4) return 'back';
    return 'left';
  }
  function ambTexForView(view) {
    if (view === 'front') return TEX.ambFront || TEX.carAmbulance;
    if (view === 'back') return TEX.ambBack || TEX.carAmbulance;
    if (view === 'left') return TEX.ambLeft || TEX.carAmbulance;
    return TEX.ambRight || TEX.carAmbulance;
  }
  function makeAmbulanceSprite(victimId, vx, vy) {
    // Staged at the gate facing north (heading -PI/2) -> back view.
    var tex = ambTexForView('back');
    if (!tex) return null;
    var amb = {
      victimId: victimId, phase: 'toVictim', x: AMB_GATE_X, y: AMB_GATE_Y,
      heading: -Math.PI / 2, view: 'back', waypoints: null, wp: 0,
      dispatchAt: Date.now() + 2000, // server waits ~2 s before driving
    };
    var spr = new PIXI.Sprite(tex);
    spr.anchor.set(0.5, 0.5);
    var base = 66 / tex.width;
    spr.scale.set(base);
    amb.baseScale = base;
    var beacon = new PIXI.Graphics();
    beacon.circle(0, 0, 5).fill(0xff0000);
    beacon.position.set(0, -spr.height / 2 - 4);
    spr.addChild(beacon);
    spr.userData = amb; // updateCulling follows userData.x/y
    world.addChild(spr);
    cullables.push({ obj: spr, x: amb.x - 60, y: amb.y - 60, w: 120, h: 120 });
    amb.spr = spr; amb.beacon = beacon;
    // Same road path the server drives (gate -> victim).
    amb.waypoints = (typeof RoadNet !== 'undefined' && RoadNet.findRoadPath)
      ? RoadNet.findRoadPath(AMB_GATE_X, AMB_GATE_Y, vx, vy) : [{ x: vx, y: vy }];
    ambulances[victimId] = amb;
    return amb;
  }
  function removeAmbulanceSprite(victimId) {
    var amb = ambulances[victimId];
    if (!amb) return;
    try { world.removeChild(amb.spr); } catch (e) {}
    for (var i = cullables.length - 1; i >= 0; i--) {
      if (cullables[i].obj === amb.spr) cullables.splice(i, 1);
    }
    delete ambulances[victimId];
  }
  function updateAmbulances(dt) {
    if (netMode !== 'online') return;
    var now = Date.now();
    Object.keys(ambulances).forEach(function (victimId) {
      var amb = ambulances[victimId];
      // Beacon pulse.
      var pulse = 0.5 + 0.5 * Math.sin(now / 120);
      amb.beacon.alpha = pulse;
      amb.beacon.scale.set(0.8 + pulse * 0.5);
      if (amb.phase === 'toVictim' || amb.phase === 'toHospital') {
        if (amb.phase === 'toVictim' && now < amb.dispatchAt) {
          // Still staging at the gate (server dispatch delay ~2 s).
        } else if (amb.waypoints && amb.wp < amb.waypoints.length) {
          var target = amb.waypoints[amb.wp];
          var d = Math.hypot(target.x - amb.x, target.y - amb.y);
          var step = AMB_CLIENT_SPEED * dt;
          if (d <= step) {
            amb.x = target.x; amb.y = target.y; amb.wp++;
            if (amb.wp >= amb.waypoints.length) amb.phase = amb.phase === 'toVictim' ? 'atVictim' : 'atHospital';
          } else {
            amb.heading = Math.atan2(target.y - amb.y, target.x - amb.x);
            amb.x += Math.cos(amb.heading) * step;
            amb.y += Math.sin(amb.heading) * step;
          }
        }
      }
      amb.spr.position.set(amb.x, amb.y);
      amb.spr.zIndex = amb.y;
      // 4-view: swap texture by heading quadrant (same scheme as the
      // traffic cars); left/right are distinct frames, so no flip.
      var view = ambViewForHeading(amb.heading);
      if (view !== amb.view) {
        amb.view = view;
        var vtex = ambTexForView(view);
        if (vtex) {
          amb.spr.texture = vtex;
          amb.baseScale = 66 / vtex.width;
          amb.spr.scale.set(amb.baseScale);
          amb.beacon.position.set(0, -amb.spr.height / 2 - 4);
        }
      }
      amb.spr.scale.set(amb.baseScale);
    });
  }
  // Offline accident (2026-11-28): same rules as the server — a car that
  // cannot brake in time hits the player (and NPCs) on the road. The
  // server is not there to apply the penalty, so the client applies it
  // locally (offlineAccident below). 3 s cooldown per person.
  function checkOfflineAccident() {
    var now = Date.now();
    for (var i = 0; i < traffic.length; i++) {
      var v = traffic[i];
      if (v.speed <= 30) continue;
      if (!playerState.isFainted && now - trafficAccidentAt >= 3000
        && RoadNet.inRoad(playerState.x, playerState.y)
        && RoadNet.hitVehicle(playerState.x, playerState.y, 16, v)) {
        offlineAccident(v);
        return;
      }
      var j, n;
      for (j = 0; j < npcs.length; j++) {
        n = npcs[j];
        if (!RoadNet.inRoad(n.x, n.y)) continue;
        if (now - (n.accidentAt || 0) < 3000) continue;
        if (RoadNet.hitVehicle(n.x, n.y, 16, v)) {
          n.accidentAt = now; n.downUntil = now + 3000;
          appendChatLog('', '', '🚑 ' + (n.name || 'NPC') + ' bị xe đâm, ngã xuống đường!', true);
          showBubble(n.x, n.y, '💫', 2500);
          vfx('faint', n.x, n.y, n.container);
          offlineNpcReact(n.x, n.y, n.id);
        }
      }
      for (j = 0; j < animals.length; j++) {
        n = animals[j];
        if (!RoadNet.inRoad(n.x, n.y)) continue;
        if (now - (n.accidentAt || 0) < 3000) continue;
        if (RoadNet.hitVehicle(n.x, n.y, 16, v)) {
          n.accidentAt = now; n.downUntil = now + 3000;
          appendChatLog('', '', '🚑 ' + (n.kind === 'cat' ? 'Mèo' : 'Chó') + ' bị xe đâm, ngã xuống đường!', true);
          showBubble(n.x, n.y, '💫', 2500);
          vfx('faint', n.x, n.y, n.container);
          offlineNpcReact(n.x, n.y, null);
        }
      }
    }
  }
  // Phase C: offline accident reactions — same rules as the server:
  // walkers within 400px pause 4 s, face the spot (updateNPCs reads
  // reactUntil) and show a reaction line. Cô Ba gets bubble + pause
  // only (her animator owns her flip). The victim never reacts; NPCs
  // already knocked down stay down.
  function offlineNpcReact(x, y, excludeId) {
    if (typeof BotBrain === 'undefined') return;
    var now = Date.now();
    for (var j = 0; j < npcs.length; j++) {
      var w = npcs[j];
      if (!w || w.id === excludeId || w.isTutorial) continue;
      if (w.downUntil && now < w.downUntil) continue;
      if (Math.hypot(w.x - x, w.y - y) > 400) continue;
      if (w.walker) w.walker.pauseUntil = now + 4000;
      var persona = null;
      BotBrain.PERSONAS.forEach(function (p) { if (p.id === (w.personaId || 'mai')) persona = p; });
      var line = persona ? BotBrain.pickReactLine(persona, w.lastTalkLine) : 'Trời ơi, tai nạn kìa!';
      w.lastTalkLine = line;
      w.reactUntil = now + 4000; w.reactX = x; w.reactY = y;
      showBubble(w.x, w.y, line, 4000);
    }
  }
  // Offline hit penalty — the exact user numbers, applied locally:
  // teleport to the hospital, lose 30% of CASH (not bank), lose 10 HP.
  // No hospital fee on top. A hit at HP <= 10 is a normal faint instead
  // (hp = 0, offlineSurvival faints the player: 50% cash, 60 s).
  function offlineAccident(v) {
    trafficAccidentAt = Date.now();
    if (playerState.hp <= 10) {
      appendChatLog('', '', '🚑 Bạn bị xe đâm khi máu đã thấp — ngất xỉu!', true);
      playerState.hp = 0;
      return; // offlineSurvival faints the player at hp <= 0
    }
    var lost = Math.floor(playerState.cash * 0.3);
    playerState.cash -= lost;
    playerState.hp -= 10;
    // Phase C: nearby walkers react to the accident (before the teleport).
    offlineNpcReact(playerState.x, playerState.y, null);
    var hSpawn = (typeof M3 !== 'undefined' && M3.HOSPITAL_SPAWN) ? M3.HOSPITAL_SPAWN : { x: 4125, y: 1890 };
    playerState.x = hSpawn.x; playerState.y = hSpawn.y;
    playerState.vx = 0; playerState.vy = 0; playerState.anim = 'idle';
    if (player) player.position.set(playerState.x, playerState.y);
    sfx('faint');
    vfx('faint', playerState.x, playerState.y, player);
    appendChatLog('', '', '🚑 Bạn bị xe đâm! Đưa về Bệnh viện, mất ' +
      lost.toLocaleString('vi-VN') + 'đ (30% tiền mặt) và 10 HP.', true);
    showBubble(playerState.x, playerState.y, 'Đau quá! Bị xe đâm rồi…', 4000);
  }
  // Server traffic (2026-11-28): create / update the client-side vehicle
  // objects from state.vehicles patches (or the onSnapshot sweep). The
  // server position is the target (tx/ty); updateTraffic lerps the sprite
  // toward it. len comes from the shared SIZE table (the state has no len
  // field); carColor / bikeType are the texture keys. `server: true` marks
  // these so clearLocalTraffic (local sim cleanup) never removes them.
  function syncTraffic(v) {
    var local = null;
    for (var i = 0; i < traffic.length; i++) {
      if (traffic[i].id === v.id) { local = traffic[i]; break; }
    }
    if (!local) {
      local = {
        id: v.id, kind: v.kind, len: (RoadNet.SIZE[v.kind] || 100),
        x: v.x, y: v.y, heading: v.heading, speed: v.speed,
        tx: v.x, ty: v.y, server: true
      };
      if (v.kind === 'motorbike') local.bikeType = v.color;
      else local.carColor = v.color;
      var spr = makeTrafficSprite(local);
      if (!spr) return;
      local.spr = spr;
      traffic.push(local);
      return;
    }
    local.heading = v.heading; local.speed = v.speed;
    local.tx = v.x; local.ty = v.y;
  }
  function removeTraffic(id) {
    for (var i = traffic.length - 1; i >= 0; i--) {
      if (traffic[i].id === id) {
        var v = traffic[i];
        if (v.spr) { try { world.removeChild(v.spr); } catch (e) {} }
        for (var j = cullables.length - 1; j >= 0; j--) {
          if (cullables[j].obj === v.spr) cullables.splice(j, 1);
        }
        traffic.splice(i, 1);
        return;
      }
    }
  }
  var serverClockOffset = 0;
  function signalNow() { return Date.now() + (netMode === 'online' ? serverClockOffset : 0); }
  // Full-body texture for the in-world character (transparent *-full.png).
  function fullTexFor(avatarKey) {
    // Hero/citizen remotes animate with the v3 frames (playerAnim starts
    // at stand_front), so their base texture is the v3 stand frame —
    // with the v2 frame, then the old heroFull, as fallback while the
    // PNGs are missing.
    if (avatarKey === 'hero' || avatarKey === 'citizen') {
      return TEX.player3_stand_front || TEX.player2_stand_front || TEX.heroFull || null;
    }
    var k = FULL_TEX[avatarKey] || 'heroFull';
    return TEX[k] || null;
  }
  function avatarColorFor(avatarKey) {
    return AVATAR_COLOR[avatarKey] !== undefined ? AVATAR_COLOR[avatarKey] : 0x2980b9;
  }

  // Aspect-preserving contain-fit (render fix 2026-11-25): fit a texture
  // of (tw x th) inside rect (x,y,w,h), centred. NEVER stretch a sprite
  // into a collider rect — a 1024x1024 FLUX scene stretched into a
  // 480x360 rect painted fake streets / brown asphalt inside the block.
  function fitRect(tw, th, x, y, w, h) {
    var s = Math.min(w / tw, h / th);
    var fw = tw * s, fh = th * s;
    return { x: x + (w - fw) / 2, y: y + (h - fh) / 2, w: fw, h: fh };
  }

  function buildWorld() {
    world = new PIXI.Container();
    // TRAFFIC (2026-11-25): y-sort the moving things (player, NPCs,
    // animals, traffic, remote players) by their y so a car south of the
    // player draws above them and one north draws below. Static props keep
    // zIndex 0 (below all movers, as today — the player was already drawn
    // above buildings). UI world children (arrow, radial, bubble, hint,
    // guide label) and the VFX layer are pinned to 99999/100000.
    world.sortableChildren = true;
    app.stage.addChild(world);

    // ground: grass
    var ground = new PIXI.Graphics();
    ground.rect(0, 0, MAP_W, MAP_H).fill(0x5da24a);
    // grass patches (deterministic)
    for (var i = 0; i < 500; i++) {
      var gx = randRange(0, MAP_W), gy = randRange(0, MAP_H);
      if (RoadNet.inRoad(gx, gy) || RoadNet.inSidewalk(gx, gy)) continue;
      ground.circle(gx, gy, randRange(6, 18)).fill({ color: 0x4c8a3d, alpha: 0.5 });
    }
    ground.eventMode = 'static';
    ground.on('pointerdown', onWorldPointerDown);
    world.addChild(ground);

    // Map v2 §4: flower-garden beds — drawn BEFORE the roads (2026-11-25
    // render fix): Garden A overlaps the vertical road band [1140,1320]
    // by 60px and the horizontal band [2340,2520] by 120px, Garden B the
    // vertical band [3540,3720] by 60px. Beds were drawn AFTER the roads,
    // so they covered road segments and broke the road continuity.
    var gardens = (typeof Colliders !== 'undefined' && Colliders.GARDENS) ? Colliders.GARDENS : [];
    gardens.forEach(function (gd) {
      var bed = new PIXI.Graphics();
      bed.rect(gd.x, gd.y, gd.w, gd.h).fill(0x7fbf5a);
      world.addChild(bed);
      cullables.push({ obj: bed, x: gd.x, y: gd.y, w: gd.w, h: gd.h });
    });

    // Đường, vỉa hè, vạch kẻ, quảng trường, đèn tín hiệu: src/roadrender.js
    RoadRender.drawRoads(world, TEX);
    RoadRender.drawPlaza(world, TEX);

    var plazaLabel = text('Quảng Trường Trung Tâm', 22, 0x5d4037, true);
    plazaLabel.style.stroke = { color: 0xffffff, width: 4 };
    plazaLabel.anchor.set(0.5, 0.5); plazaLabel.position.set(2430, 2145);
    world.addChild(plazaLabel);
    cullables.push({ obj: plazaLabel, x: 2100, y: 2100, w: 660, h: 60 });
    signalLayer = RoadRender.createSignals(world);

    // Map v2 §4: flower gardens — beds are drawn BEFORE the roads above
    // (render fix 2026-11-25); only bushes + benches are drawn here
    // (decorative only, no collision).
    // bushes: Garden A x3, Garden B x2 (design §4)
    var bushSpots = gdBushSpots();
    bushSpots.forEach(function (s) {
      propSprite('bushFlower', s.x, s.y, 56);
    });
    // benches: plaza x4 + gardens (A x2, B x1)
    var benchSpots = [[2160, 2330], [2700, 2330], [2160, 2540], [2700, 2540], [540, 3400], [940, 3130], [3060, 950]];
    benchSpots.forEach(function (s) {
      propSprite('bench', s[0], s[1], 56);
    });
    // TEST MAILBOX giftcode (2026-11-29): code-drawn postbox in front of
    // the bank/ATM (Economy.MAILBOX_POS). NO collider — decor only, the
    // player walks past it; see test/mailbox-check.js.
    (function drawMailbox() {
      var mp = mailboxPos();
      var box = new PIXI.Graphics();
      box.rect(mp.x - 3, mp.y + 8, 6, 22).fill(0x7f8c8d); // post
      box.roundRect(mp.x - 15, mp.y - 18, 30, 30, 8).fill(0xc0392b); // red body
      box.roundRect(mp.x - 15, mp.y - 18, 30, 10, 8).fill(0xe74c3c); // lid
      box.rect(mp.x - 9, mp.y - 10, 18, 4).fill(0x2c3e50); // mail slot
      box.rect(mp.x - 6, mp.y + 1, 12, 8).fill(0xffffff); // envelope mark
      box.moveTo(mp.x - 6, mp.y + 1).lineTo(mp.x, mp.y + 5).lineTo(mp.x + 6, mp.y + 1).stroke({ width: 1, color: 0x95a5a6 });
      world.addChild(box);
      cullables.push({ obj: box, x: mp.x - 15, y: mp.y - 18, w: 30, h: 52 });
    })();

    // buildings (Map v2): the M0 coloured rect stays as flat backing; the
    // v3 sprite is drawn over it, CONTAIN-FIT centred inside the collider
    // rect (fitRect — render fix 2026-11-25). The old code stretched every
    // sprite to exactly (b.w x b.h): roof crops are e.g. 705x210 stretched
    // to 480x360 (1.71x vertical) and full 1024x1024 scenes painted fake
    // streets + brown asphalt inside their blocks. Roof strip / door /
    // windows are fallback detail ONLY when there is no texture — with a
    // texture they would poke out around the contain-fit sprite.
    BUILDINGS.forEach(function (b) {
      var c = new PIXI.Container();
      var g = new PIXI.Graphics();
      g.rect(b.x, b.y, b.w, b.h).fill(b.color);
      g.rect(b.x, b.y, b.w, b.h).stroke({ width: 3, color: 0x000000, alpha: 0.3 });
      var bTexKey = POI_TEX[b.id] || HOUSE_TEX[b.id];
      var bTex = (bTexKey && TEX[bTexKey]) || null;
      if (!bTex) {
        // fallback detail when no texture
        g.rect(b.x, b.y, b.w, 26).fill(b.roof);
        g.rect(b.x + b.w / 2 - 16, b.y + b.h - 34, 32, 34).fill(0x5d4037);
        for (var wx = b.x + 22; wx < b.x + b.w - 30; wx += 52) {
          g.rect(wx, b.y + 44, 28, 26).fill(0xbfe3ff);
        }
      }
      c.addChild(g);
      if (bTex) {
        var fit = fitRect(bTex.width, bTex.height, b.x, b.y, b.w, b.h);
        var bspr = new PIXI.Sprite(bTex);
        bspr.width = fit.w; bspr.height = fit.h;
        bspr.position.set(fit.x, fit.y);
        c.addChild(bspr);
      }
      var label = text(b.name, 20, 0xffffff, true);
      label.anchor.set(0.5, 0.5);
      label.position.set(b.x + b.w / 2, b.y + b.h / 2 + 12);
      // dark backing behind label so it stays readable
      var back = new PIXI.Graphics();
      back.roundRect(b.x + 8, b.y + b.h / 2 - 2, b.w - 16, 30, 6).fill({ color: 0x000000, alpha: 0.45 });
      c.addChild(back, label);
      c.eventMode = 'static';
      c.on('pointerdown', onWorldPointerDown);
      world.addChild(c);
      cullables.push({ obj: c, x: b.x, y: b.y, w: b.w, h: b.h });
    });

    // Map v2 §4: fences — segment sprites tiled along each blocking rect
    // (horizontal runs as-is, vertical runs rotated 90°), corner sprites
    // where two runs meet. The corner GAPS have no fence rects, so nothing
    // is drawn over them: the shortcuts stay open.
    var fences = (typeof Colliders !== 'undefined' && Colliders.FENCES) ? Colliders.FENCES : [];
    fences.forEach(function (f) {
      if (f.w >= f.h) {
        var nH = Math.max(1, Math.ceil(f.w / 55));
        for (var i = 0; i < nH; i++) {
          var s = propSprite('fenceSeg', f.x + i * 55 + 27, f.y + f.h / 2, 55);
          if (s) s.height = 20;
        }
      } else {
        var nV = Math.max(1, Math.ceil(f.h / 55));
        for (var j = 0; j < nV; j++) {
          var tex = TEX.fenceSeg;
          if (!tex) break;
          var sv = new PIXI.Sprite(tex);
          sv.anchor.set(0.5, 0.5);
          sv.width = 55; sv.height = 20;
          sv.rotation = Math.PI / 2;
          sv.position.set(f.x + f.w / 2, f.y + j * 55 + 27);
          world.addChild(sv);
          cullables.push({ obj: sv, x: f.x - 10, y: f.y + j * 55, w: 32, h: 55 });
        }
      }
    });
    // fence corners where two runs meet (the other two corners of each
    // garden are the open gaps — no corner sprite there).
    [[1040, 3050], [440, 3470], [2860, 600], [3460, 1020]].forEach(function (pt) {
      propSprite('fenceCorner', pt[0], pt[1], 56);
    });

    // POI markers (coloured dot + pin at building front / spawn)
    POIS.forEach(function (p) {
      var m = new PIXI.Graphics();
      m.circle(p.x, p.y, 12).fill(p.color);
      m.circle(p.x, p.y, 12).stroke({ width: 3, color: 0xffffff });
      m.circle(p.x, p.y, 4).fill(0xffffff);
      world.addChild(m);
      cullables.push({ obj: m, x: p.x - 14, y: p.y - 14, w: 28, h: 28 });
    });

    // trees (Map v2 §5): v3 tree sprites scattered on grass blocks,
    // never on roads/sidewalks/plaza. Decorative only (no collision),
    // same as the M0 code-drawn trees — the design leaves that choice to
    // code, and blocking trees would need a shared tree list.
    var treeSpots = RoadRender.treeSpots(60, rand);
    for (var t = 0; t < treeSpots.length; t++) {
      var tp = treeSpots[t];
      var tree = propSprite(t % 2 === 0 ? 'treeA' : 'treeB', tp.x, tp.y, randRange(56, 90));
      if (!tree) {
        var tf = new PIXI.Graphics();
        tf.rect(-3, 0, 6, 14).fill(0x6e4b2a);
        tf.circle(0, -10, 16).fill(0x2e7d32);
        tf.circle(-8, -4, 10).fill(0x388e3c);
        tf.circle(8, -4, 10).fill(0x388e3c);
        tf.position.set(tp.x, tp.y);
        world.addChild(tf);
        cullables.push({ obj: tf, x: tp.x - 18, y: tp.y - 28, w: 36, h: 46 });
      }
    }

    // lamps along roads (glow at night) — v3 lamp sprite at road
    // intersections; the glow Graphics feed DTA_VFX.init() in boot().
    RoadRender.lampSpots().forEach(function (s) {
      var lampX = s.x, lampY = s.y;
      var lamp = propSprite('lamp', lampX, lampY - 18, 18);
      if (!lamp) {
        lamp = new PIXI.Graphics();
        lamp.rect(-2, -22, 4, 22).fill(0x333333);
        lamp.circle(0, -24, 6).fill(0xffe082);
        world.addChild(lamp);
        lamp.position.set(lampX, lampY);
        cullables.push({ obj: lamp, x: lampX - 20, y: lampY - 50, w: 40, h: 50 });
      }
      var glow = new PIXI.Graphics();
      glow.circle(0, 0, 34).fill({ color: 0xffe082, alpha: 0.18 });
      glow.position.set(lampX, lampY - 30);
      glow.visible = false;
      world.addChild(glow);
      lampGlows.push(glow);
      cullables.push({ obj: glow, x: lampX - 40, y: lampY - 70, w: 80, h: 80 });
    });

    // parked vehicles (Map v2 §5, decorative): 3 motorbikes of different models at the showroom
    var showroomBikes = ['scooter_red_side', 'cub_green_side', 'scooter_white_side'];
    [3140, 3200, 3260].forEach(function (by, i) {
      propSprite(showroomBikes[i], 1960, by, 44);
    });
    // VEHICLES FIX (2026-11-25): the OWNED parked vehicles — one labelled
    // container per type (sprite + green ring + "Xe … của bạn" label), shown
    // by syncParkedVehicles() at the parked spot from the vehicle state.
    // Before this fix nothing was drawn there: the player was told "xe đang
    // đỗ ở Showroom" but saw only the 5 decorative bikes, none of them
    // theirs, and mounting (80px range) felt like it did nothing.
    ['bicycle', 'motorbike'].forEach(function (id) {
      var c = new PIXI.Container();
      var bikeType = playerState.bikeType || 'scooter_red';
      // Parked bicycle shows the new 3-view side frame (same 40px
      // sizing below, aspect from the texture); falls back to the old
      // texture when the new PNG has not loaded.
      var tex = id === 'motorbike' ? (TEX.mbSide0 || TEX[bikeType + '_side'] || TEX.motorbike) : (TEX.bikeSide || TEX.bicycle || null);
      var spr = null;
      if (tex) {
        spr = new PIXI.Sprite(tex);
        spr.anchor.set(0.5, 0.5);
        if (id === 'bicycle') { spr.width = 40; spr.height = 40 * tex.height / tex.width; }
        else { spr.width = 44; spr.height = 44 * tex.height / tex.width; }
        c.addChild(spr);
      }
      var ring = new PIXI.Graphics();
      ring.ellipse(0, 10, 32, 15).stroke({ width: 3, color: 0x2ecc71 });
      c.addChild(ring);
      var lbl = text(id === 'motorbike' ? 'Xe máy của bạn' : 'Xe đạp của bạn', 12, 0xffffff, true);
      lbl.anchor.set(0.5, 0.5);
      lbl.position.set(0, -42);
      lbl.style.stroke = { color: 0x000000, width: 4 };
      c.addChild(lbl);
      c.visible = false;
      world.addChild(c);
      parkedVehicleNodes[id] = { c: c, spr: spr };
    });
    propSprite('car', 4000, 1920, 90);
    propSprite('car', 3900, 1010, 90);
    propSprite('car', 2750, 3300, 90);
    // Parked specialty vehicles at POIs
    propSprite('carPolice', 4000, 840, 60);     // Xe cảnh sát đỗ trước Đồn Công An
    propSprite('carAmbulance', 4125, 1710, 65); // Xe cứu thương đỗ trước Bệnh Viện
    propSprite('carTruck', 4100, 2980, 70);     // Xe tải hàng đỗ trước Kho Hàng
    propSprite('carTaxi', 2750, 4320, 55);      // Xe taxi đỗ trước Quán Cà Phê

    // 1. Quán cóc vỉa hè: bàn trà đá + ghế nhựa đỏ/xanh
    propSprite('teaTable', 2700, 4420, 32);     // Vỉa hè quán cà phê
    propSprite('stoolRed', 2685, 4420, 16);
    propSprite('stoolRed', 2715, 4420, 16);
    propSprite('stoolBlue', 2700, 4405, 16);
    propSprite('stoolBlue', 2700, 4435, 16);

    propSprite('teaTable', 2760, 2760, 32);     // Góc Đông Nam quảng trường
    propSprite('stoolRed', 2745, 2760, 16);
    propSprite('stoolRed', 2775, 2760, 16);
    propSprite('stoolBlue', 2760, 2745, 16);

    // 2. Xe bánh mì hàng rong vỉa hè
    propSprite('banhMiCart', 2160, 2760, 44);   // Góc Tây Nam quảng trường
    propSprite('banhMiCart', 4080, 4120, 44);   // Cổng chợ dân sinh

    // 3. Sạp chợ truyền thống (rau củ quả) tại Chợ Dân Sinh
    propSprite('marketStall', 4160, 4120, 52);
    propSprite('marketStall', 4220, 4120, 52);

    // 4. Thùng rác công cộng xanh lá & Túi rác đen vỉa hè
    propSprite('trashBin', 2110, 2760, 22);
    propSprite('trashBag', 2125, 2765, 18);
    propSprite('trashBin', 3200, 1600, 22);     // Cửa hàng tiện lợi
    propSprite('trashBag', 3215, 1605, 18);

    // 5. Cột điện đô thị Việt Nam (bó dây điện chằng chịt, đèn đường)
    propSprite('powerPole', 1830, 1830, 32);    // Ngã tư Tây Bắc (vỉa hè ngoài)
    propSprite('powerPole', 3030, 1830, 32);    // Ngã tư Đông Bắc (vỉa hè ngoài)
    propSprite('powerPole', 1830, 3030, 32);    // Ngã tư Tây Nam (vỉa hè ngoài)
    propSprite('powerPole', 3030, 3030, 32);    // Ngã tư Đông Nam (vỉa hè ngoài)

    // delivery boxes + bins (decorative): boxes at the warehouse dock,
    // bins near the shop, market, plaza and gardens.
    propSprite('box', 3900, 3200, 40);
    propSprite('box', 3980, 3200, 40);
    [[3250, 1770], [4100, 3815], [2700, 2260], [900, 3000], [3250, 560]].forEach(function (bp) {
      propSprite('bin', bp[0], bp[1], 30);
    });

    // NPCs (M2: full-body persona sprites, not code-drawn persons)
    for (var n = 0; n < 10; n++) {
      var walker = RoadNet.createWalker(Math.floor(Math.random() * RoadNet.PED.length), { speed: 90 });
      var sp = { x: walker.x, y: walker.y };
      var npc = makeFullBody(TEX[WALKER_FULL[n % WALKER_FULL.length]], null);
      npc.position.set(sp.x, sp.y);
      npc.eventMode = 'static';
      npc.cursor = 'pointer';
      npc.on('pointerdown', onWorldPointerDown);
      // M3 (§10.2): server id 'npc-walker-i' + a BotBrain persona (cycles
      // the 5 on-foot personas, index-aligned with WALKER_FULL) so
      // "Nói chuyện" gets a persona line in the matching voice, online & offline.
      var personaId = WALKER_PERSONAS[n % WALKER_PERSONAS.length];
      // Keep the inner face container: npc.userData is replaced by obj
      // below, so makeFullBody's userData.face would be lost — and the
      // flip code needs the face (never the width-sized sprite itself).
      var npcFace = (npc.userData && npc.userData.face) || npc;
      var obj = {
        id: 'npc-walker-' + n, personaId: personaId, lastTalkLine: null,
        container: npc, face: npcFace, x: sp.x, y: sp.y, walker: walker,
        speed: 90, homePos: { x: sp.x, y: sp.y }, schedIdx: n,
        name: NPC_NAMES[n % NPC_NAMES.length],
        color: NPC_COLORS[n % NPC_COLORS.length], isTutorial: false
      };
      npc.userData = obj;
      world.addChild(npc);
      npcs.push(obj);
      cullables.push({ obj: npc, x: sp.x - 20, y: sp.y - 30, w: 40, h: 60 });
    }

    // Map v2 §7: dogs + cats — visual-only wanderers (no gameplay yet, no
    // talk/radial: they are NOT in npcs[]). Sidewalks/grass only, never on
    // roads; dogs ~60 px/s, cats ~40 px/s, pause 3-8 s like walkers.
    var animalSpawns = (typeof Colliders !== 'undefined' && Colliders.ANIMALS) ? Colliders.ANIMALS : { dogs: [], cats: [] };
    animalSpawns.dogs.forEach(function (s) { spawnAnimal('dog', s.x, s.y, 60, 30); });
    animalSpawns.cats.forEach(function (s) { spawnAnimal('cat', s.x, s.y, 40, 22); });
    // Traffic (2026-11-25): ambient cars + motorbikes on the road bands.
    spawnTraffic();

    // tutorial NPC (fixed at spawn) — Map v2: v3 taxiFull is Chú Ba STANDING
    // holding a helmet (verified by viewing the sprite), so the Guide reads
    // as a friendly driver, not a man sitting on a motorbike (the v2 look).
    tutorialNpc = makeFullBody(TEX.taxiFull, null);
    tutorialNpc.position.set(2430, 2545);
    tutorialNpc.eventMode = 'static';
    tutorialNpc.cursor = 'pointer';
    tutorialNpc.on('pointerdown', onWorldPointerDown);
    var tutObj = {
      id: 'npc-guide', personaId: null, lastTalkLine: null,
      container: tutorialNpc, x: 2430, y: 2545, targetX: 2430, targetY: 2545,
      speed: 0, name: 'NPC Hướng Dẫn', color: 0x27ae60, isTutorial: true
    };
    tutorialNpc.userData = tutObj;
    tutorialNpc.zIndex = 2545; // static guide: y-sorted like the movers
    world.addChild(tutorialNpc);
    npcs.push(tutObj);
    cullables.push({ obj: tutorialNpc, x: 2410, y: 2515, w: 40, h: 60 });
    var tutLabel = text('NPC Hướng Dẫn', 18, 0xffff00, true);
    tutLabel.anchor.set(0.5, 0.5); tutLabel.position.set(2430, 2503);
    tutLabel.zIndex = 99999; // UI label: always above movers
    world.addChild(tutLabel);
    cullables.push({ obj: tutLabel, x: 2330, y: 2485, w: 200, h: 36 });

    // Cô Ba Sài Gòn v2 (2026-11-28): a named walker NPC with 12
    // direction-aware frames (stand/walk/fall x front/side/back) from
    // assets/characters/coba-v2/. She walks like the other walkers
    // (server id 'npc-coba', speed 90) and her sprite animates in
    // updateNPCs. personaId null: talk falls back to the generic
    // TALK_LINES offline and the 'mai' persona online (server npc_talk).
    // Created AFTER the guide so npcs[0..9] stay the walkers (syncNpc
    // maps them by index). Until the 12 PNGs are uploaded,
    // TEX.coba2_stand_front is null and she renders as the M0 code-drawn
    // person.
    var cobaWalker = RoadNet.createWalker(Math.floor(Math.random() * RoadNet.PED.length), { speed: 90 });
    var cobaSp = { x: cobaWalker.x, y: cobaWalker.y };
    var cobaCont = makeFullBody(TEX.coba2_stand_front || null, 'Cô Ba');
    cobaCont.position.set(cobaSp.x, cobaSp.y);
    cobaCont.eventMode = 'static';
    cobaCont.cursor = 'pointer';
    cobaCont.on('pointerdown', onWorldPointerDown);
    var cobaFace = (cobaCont.userData && cobaCont.userData.face) || cobaCont;
    var cobaSpr = null;
    if (cobaFace.children && cobaFace.children.length && cobaFace.children[0] instanceof PIXI.Sprite) cobaSpr = cobaFace.children[0];
    var cobaObj = {
      id: 'npc-coba', personaId: null, lastTalkLine: null,
      container: cobaCont, face: cobaFace, cobaSpr: cobaSpr,
      x: cobaSp.x, y: cobaSp.y, walker: cobaWalker,
      speed: 90, homePos: { x: cobaSp.x, y: cobaSp.y }, schedIdx: 10,
      name: 'Cô Ba', color: 0xfd79a8, isTutorial: false, isCoba: true,
      animState: 'stand_front', animFrame: 0, animDist: 0, facing: 'front'
    };
    cobaCont.userData = cobaObj;
    cobaNpc = cobaObj;
    world.addChild(cobaCont);
    npcs.push(cobaObj);
    cullables.push({ obj: cobaCont, x: cobaSp.x - 20, y: cobaSp.y - 30, w: 40, h: 60 });

    // player (M2: full-body hero sprite + shadow; M0 code-drawn person as fallback)
    // Base texture is the v2 stand frame (playerAnim starts at stand_front);
    // heroFull is the fallback while the PNGs are missing.
    player = makeFullBody(TEX.player3_stand_front || TEX.player2_stand_front || TEX.heroFull, playerState.name);
    // Player action frames (2026-11-28): the inner sprite (null when the
    // M0 fallback drew instead — then the animator is a no-op).
    var pFace = (player.userData && player.userData.face) || player;
    playerAnim.spr = (pFace.children && pFace.children.length && pFace.children[0] instanceof PIXI.Sprite) ? pFace.children[0] : null;
    playerAnim.face = pFace; // the animator owns the flip (updatePlayerAnim)
    player.position.set(playerState.x, playerState.y);
    player.zIndex = playerState.y; // y-sorted with traffic / NPCs / animals
    world.addChild(player);
    playerGfx = player;
    // VEHICLES FIX (2026-11-25): the ridden vehicle sprite, a child of the
    // player container at index 1 (behind the face, above the shadow) so it
    // follows the player + camera. syncRideSprite() sets its texture/size.
    rideSpr = new PIXI.Sprite(PIXI.Texture.EMPTY);
    rideSpr.anchor.set(0.5, 0.5);
    rideSpr.position.set(0, 8);
    rideSpr.visible = false;
    player.addChildAt(rideSpr, 1);

    // M3 (§6.2): delivery arrow — a world-space line + triangle from the
    // player toward the active order's target, redrawn every frame.
    orderArrow = new PIXI.Graphics();
    orderArrow.zIndex = 99999; // UI: always above movers
    orderArrow.visible = false;
    world.addChild(orderArrow);

    // radial menu + speech bubble (world-space, hidden by default)
    buildRadialMenu();
    buildBubble();
  }

  function buildRadialMenu() {
    radialMenu = new PIXI.Container();
    radialMenu.visible = false;
    radialMenu.zIndex = 99999; // UI: always above movers
    world.addChild(radialMenu);
    var defs = [
      { label: 'Nói chuyện', action: 'talk' },
      { label: 'Thông tin', action: 'info' },
      { label: 'Cấp cứu', action: 'revive' },
      { label: 'Đóng', action: 'close' }
    ];
    var angles = [-90, 0, 90, 180];
    defs.forEach(function (d, i) {
      var a = angles[i] * Math.PI / 180;
      var btn = new PIXI.Container();
      btn.position.set(Math.cos(a) * 78, Math.sin(a) * 78);
      var g = new PIXI.Graphics();
      var col = d.action === 'close' ? 0x7f8c8d : (d.action === 'revive' ? 0xe74c3c : 0x2980b9);
      g.circle(0, 0, 32).fill(col);
      g.circle(0, 0, 32).stroke({ width: 3, color: 0xffffff });
      btn.addChild(g);
      var t = text(d.label, 10, 0xffffff, true);
      t.anchor.set(0.5, 0.5);
      btn.addChild(t);
      btn.eventMode = 'static';
      btn.cursor = 'pointer';
      btn._radialAction = d.action; // changed by openRadial (revive <-> report)
      btn.on('pointerdown', function (e) { e.stopPropagation(); onRadialAction(btn._radialAction); });
      radialMenu.addChild(btn);
      radialButtons.push({ btn: btn, gfx: g, label: t, action: d.action, baseColor: col });
    });
    var hub = new PIXI.Graphics();
    hub.circle(0, 0, 20).fill({ color: 0x000000, alpha: 0.55 });
    hub.circle(0, 0, 20).stroke({ width: 2, color: 0xffffff });
    radialMenu.addChild(hub);
    // TAP-TO-TALK (2026-11-25): floating "💬" above the nearest in-range
    // NPC/player — world-space so it follows the camera. eventMode 'none'
    // so it never eats the tap it advertises.
    talkHint = text('💬', 26, 0xffffff, true);
    talkHint.anchor.set(0.5, 0.5);
    talkHint.style.stroke = { color: 0x000000, width: 5 };
    talkHint.eventMode = 'none';
    talkHint.visible = false;
    talkHint.zIndex = 99999; // UI: always above movers
    world.addChild(talkHint);
  }

  function buildBubble() {
    bubble = new PIXI.Container();
    bubble.visible = false;
    bubble.zIndex = 99999; // UI: always above movers
    var bg = new PIXI.Graphics();
    // M2: smaller bubble (200x48, was 260x56) — at zoom 1.6x the old bubble
    // was 416px wide on a 390px screen and overflowed the frame.
    bg.roundRect(-100, -66, 200, 48, 12).fill(0xffffff);
    bg.roundRect(-100, -66, 200, 48, 12).stroke({ width: 2, color: 0x333333 });
    bg.moveTo(-10, -18); bg.lineTo(10, -18); bg.lineTo(0, -6); bg.closePath().fill(0xffffff);
    bubble.addChild(bg);
    bubbleText = text('', 15, 0x222222, false);
    bubbleText.anchor.set(0.5, 0.5);
    bubbleText.position.set(0, -42);
    bubble.addChild(bubbleText);
    world.addChild(bubble);
  }

  function showBubble(x, y, str, ms) {
    bubbleText.text = str;
    // wrap: split long lines manually (Pixi Text wordWrap)
    bubbleText.style.wordWrap = true;
    bubbleText.style.wordWrapWidth = 180;
    bubble.position.set(x, y);
    bubble.visible = true;
    if (bubbleTimer) clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(function () { bubble.visible = false; }, ms || 3000);
  }

  // M1: relabel/recolour one radial button (index 2 swaps Cấp cứu <-> Báo cáo)
  function setRadialButton(idx, label, action, color, enabled) {
    var b = radialButtons[idx];
    if (!b) return;
    b.action = action;
    b.label.text = label;
    b.btn._radialAction = action;
    b.btn.alpha = enabled ? 1 : 0.45;
    b.gfx.clear();
    b.gfx.circle(0, 0, 32).fill(color);
    b.gfx.circle(0, 0, 32).stroke({ width: 3, color: 0xffffff });
  }

  // VEHICLES FIX (2026-11-25): which vehicle (if any) the player is
  // riding right now. Online it is the server-synced playerState.vehicleId;
  // offline applyToState() never syncs it, so read Economy.getRiding().
  function currentRidingId() {
    if (playerState.vehicleId) return playerState.vehicleId;
    if (netMode !== 'online' && typeof Economy !== 'undefined' && Economy.getRiding) {
      return Economy.getRiding() || '';
    }
    return '';
  }
  // Owned-vehicle state for the world (parked positions included — the
  // server status message carries x/y, and so does Economy.getVehicleState).
  function vehicleStateForWorld() {
    if (netMode === 'online') return onlineVehicles;
    if (typeof Economy !== 'undefined' && Economy.getVehicleState) return Economy.getVehicleState();
    return { riding: '', bicycle: { owned: false }, motorbike: { owned: false } };
  }
  // Tap targets for the owned parked vehicles (nearestTarget includes them,
  // so tapping your parked bike opens the radial with "Lên xe").
  function parkedVehicleTargets() {
    var vs = vehicleStateForWorld();
    var out = [];
    ['bicycle', 'motorbike'].forEach(function (id) {
      var v = vs[id];
      if (v && v.owned && vs.riding !== id && typeof v.x === 'number' && typeof v.y === 'number') {
        out.push({ kind: 'vehicle', vehicleId: id, name: id === 'motorbike' ? 'Xe máy của bạn' : 'Xe đạp của bạn', x: v.x, y: v.y, npc: null });
      }
    });
    return out;
  }
  // Parked owned vehicles: show the sprite + green ring + label at the
  // parked spot, hide while riding (the bike is under the player then) or
  // when not owned. Called once per ticker tick — 2 sprites, cheap.
  function syncParkedVehicles() {
    var vs = vehicleStateForWorld();
    ['bicycle', 'motorbike'].forEach(function (id) {
      var node = parkedVehicleNodes[id];
      if (!node) return;
      var v = vs[id];
      var show = !!(v && v.owned && vs.riding !== id && typeof v.x === 'number' && typeof v.y === 'number');
      node.c.visible = show;
      if (show) {
        node.c.position.set(v.x, v.y);
        if (id === 'motorbike' && node.spr) {
          // Parked bike must be the SAME blue scooter as the ridden one
          // (mbSide0); the old red model made the parked bike red while
          // the ridden bike was blue. (Bug 2026-11-29.)
          var bikeType = playerState.bikeType || 'scooter_red';
          var tex = TEX.mbSide0 || TEX[bikeType + '_side'] || TEX.motorbike;
          if (tex && node.spr.texture !== tex) {
            node.spr.texture = tex;
            node.spr.width = 44;
            node.spr.height = 44 * tex.height / tex.width;
          }
        }
      }
    });
  }
  // Ride layer order (user rule, 2026-11-29): riding DOWN (front view)
  // the vehicle draws ON TOP of the rider (basket/handlebars occlude
  // the rider's lap); riding UP (back) and sideways the rider draws on
  // top. rideSpr starts at index 1 (behind face, above the shadow);
  // move it just above face when the vehicle goes on top. The index
  // math is relative to the face container, so the name/job labels
  // above it are untouched. Called by both vehicle branches below.
  function setRideLayerOnTop(onTop) {
    if (!rideSpr || !player || !playerAnim.face) return;
    var faceIdx = player.getChildIndex(playerAnim.face);
    var rideIdx = player.getChildIndex(rideSpr);
    if (onTop && rideIdx < faceIdx) player.setChildIndex(rideSpr, faceIdx);
    else if (!onTop && rideIdx > faceIdx) player.setChildIndex(rideSpr, faceIdx);
  }
  // Ridden vehicle under the player: the bike sprite is a child of the
  // player container (index 1, behind the face, above the shadow), so it
  // follows the player and the camera for free. Texture + size follow the
  // ridden type; hidden on foot.
  function syncRideSprite() {
    if (!rideSpr) return;
    var ridingId = currentRidingId();
    if (!ridingId) { rideSpr.visible = false; return; }
    if (ridingId === 'bicycle') {
      // New 3-view bicycle (2026-11-28): user-supplied teal pixel-art
      // bike (wicker basket, brown saddle, rear rack) in
      // assets/urban/vehicles/. View follows the ride direction — same
      // dominant-axis rule as the motorbike branch below (and the
      // ambulance 4-view code): horizontal -> side, down -> front,
      // up -> back. The direction persists in playerState.rideDir, so
      // the view + flip hold while standing still. Side faces LEFT as
      // drawn (same as the rider's side view: +1 moving left, -1 moving
      // right); front/back are symmetric (+1). One shared display scale
      // (side 352px -> 40px, the user fit decision 2026-11-29 — it
      // supersedes the 56px from fix 5e5a2bc and the 44px proposal) sizes
      // all three views from their frame specs, so a fallback texture
      // still renders at the right size. Anchor y is the ground line
      // (ground/height per frame), so the wheels sit on the player's
      // feet line (shadow at +18) in every view; at that anchor, with
      // the rider 2px lower while riding (playerApplyFrame), the rider's
      // hands land on the handlebars and feet on the pedals.
      // Missing view PNGs fall back to the old TEX.bicycle texture —
      // the game never breaks before the PNGs land.
      var inp = lastInput;
      var dir = playerState.rideDir || 'down';
      if (Math.abs(inp.dx) > 0.1 && Math.abs(inp.dx) >= Math.abs(inp.dy)) {
        dir = inp.dx > 0 ? 'right' : 'left';
      } else if (inp.dy > 0.1) {
        dir = 'down';
      } else if (inp.dy < -0.1) {
        dir = 'up';
      }
      playerState.rideDir = dir;
      var view = dir === 'up' ? 'back' : (dir === 'down' ? 'front' : 'side');
      var spec = {
        side:  { key: 'bikeSide',  w: 352, h: 231, ground: 228 },
        front: { key: 'bikeFront', w: 157, h: 232, ground: 229 },
        back:  { key: 'bikeBack',  w: 157, h: 237, ground: 234 }
      }[view];
      var tex = TEX[spec.key] || TEX.bicycle;
      if (!tex) { rideSpr.visible = false; return; }
      if (rideSpr.texture !== tex) rideSpr.texture = tex;
      var bikeScale = 40 / 352;
      rideSpr.width = spec.w * bikeScale;
      rideSpr.height = spec.h * bikeScale;
      rideSpr.anchor.set(0.5, spec.ground / spec.h);
      rideSpr.position.set(0, 17);
      // Flip via Math.abs, never a bare 1 (bug 2026-11-28: sprite.width
      // IS scale.x, so a bare scale.x = 1 reset the width to the full
      // texture width and rendered the bike as a ~500px streak).
      var scaleX = 1;
      if (view === 'side') scaleX = (dir === 'right') ? -1 : 1;
      rideSpr.scale.x = scaleX * Math.abs(rideSpr.scale.x);
      setRideLayerOnTop(view === 'front');
      rideSpr.visible = true;
      return;
    }
    // Motorbike: new pixel-art blue scooter (2026-11-29,
    // assets/urban/vehicles/mb_side_0.png, side view, faces LEFT)
    // + v3 seated rider poses + front/back frames (2026-11-29,
    // mb_front_0 / mb_back_0) so the bike turns with the rider:
    // before, the vehicle stayed a side view in every direction and
    // the composite read as "does not rotate" (user report). Per-view
    // fit: side fits by WIDTH (44px, the long view); front/back fit
    // by HEIGHT (43px, the side view's displayed height) — a head-on
    // scooter is narrow (~29px wide), and width-fitting made it 66px
    // tall and hid the rider behind the shield. Positions are
    // composite-verified (rider 40px tall, spr y=-1, wheels on the
    // shadow line +18): side (3, 0), front/back (0, -4). Layer order
    // (user rule): down (front view) -> vehicle ON TOP of the rider;
    // up/side -> rider on top. Missing new PNG falls back to the side
    // view, then the old model sprites (44px side / 28px up-down),
    // then the old motorbike prop — the game never breaks before it
    // lands. The second vehicle frame (mb_side_1) is NOT cycled: it is
    // misaligned vs frame 0 (silhouette IoU 0.765, wheels ~27px off),
    // so cycling would make the bike jump; spoke rotation is invisible
    // at 44px anyway.
    var bikeType = playerState.bikeType || 'scooter_red';
    var inp = lastInput;
    var dir = playerState.rideDir || 'down';
    if (Math.abs(inp.dx) > 0.1 && Math.abs(inp.dx) >= Math.abs(inp.dy)) {
      dir = inp.dx > 0 ? 'right' : 'left';
    } else if (inp.dy > 0.1) {
      dir = 'down';
    } else if (inp.dy < -0.1) {
      dir = 'up';
    }
    playerState.rideDir = dir;
    var view = dir === 'up' ? 'back' : (dir === 'down' ? 'front' : 'side');
    // Per-view texture + fit (w = fit by width, h = fit by height).
    var mbView = {
      side:  { tex: TEX.mbSide0,  w: 44, h: 0,  pos: [3, 0] },
      front: { tex: TEX.mbFront0, w: 0,  h: 43, pos: [0, -4] },
      back:  { tex: TEX.mbBack0,  w: 0,  h: 43, pos: [0, -4] }
    }[view];
    var sprTex = (mbView && mbView.tex) || TEX.mbSide0;
    var mbW = 44, mbH = 0, mbPos = [3, 0];
    if (mbView && mbView.tex) { mbW = mbView.w; mbH = mbView.h; mbPos = mbView.pos; }
    if (!sprTex) {
      // Fallback (new PNGs missing): old 3-direction model sprites.
      sprTex = (dir === 'right' || dir === 'left') ? TEX[bikeType + '_side']
        : (dir === 'up' ? TEX[bikeType + '_up'] : TEX[bikeType + '_down']);
      sprTex = sprTex || TEX.motorbike;
      mbW = (dir === 'up' || dir === 'down') ? 28 : 44; mbH = 0; mbPos = [0, dir === 'up' ? 2 : 8];
    }
    if (sprTex) {
      if (rideSpr.texture !== sprTex) rideSpr.texture = sprTex;
      rideSpr.anchor.set(0.5, 0.5);
      if (mbH) {
        rideSpr.height = mbH;
        rideSpr.width = mbH * sprTex.width / sprTex.height;
      } else {
        rideSpr.width = mbW;
        rideSpr.height = mbW * sprTex.height / sprTex.width;
      }
      var scaleX = (view === 'side' && dir === 'right') ? -1 : 1;
      rideSpr.scale.x = scaleX * Math.abs(rideSpr.scale.x);
      rideSpr.position.set(mbPos[0], mbPos[1]);
      setRideLayerOnTop(view === 'front');
      rideSpr.visible = true;
    }
  }
  // Contextual LÊN XE / XUỐNG XE DOM button (#rideBtn, bottom centre).
  // Riding -> "XUỐNG XE". On foot near a parked owned vehicle (within the
  // 80px mount range) -> "LÊN XE". Otherwise hidden — and hidden while the
  // chat or any econ panel is open, so it never covers them.
  function updateRideButton() {
    var b = document.getElementById('rideBtn');
    if (!b) return;
    if (!started || chatOpen || playerState.isFainted) { b.style.display = 'none'; return; }
    if (document.querySelector('.econPanel.open')) { b.style.display = 'none'; return; }
    if (currentRidingId()) {
      b.textContent = 'XUỐNG XE';
      b.style.display = 'block';
      return;
    }
    var near = parkedVehicleTargets().some(function (t) {
      return Math.hypot(t.x - playerState.x, t.y - playerState.y) <= 80;
    });
    if (near) {
      b.textContent = 'LÊN XE';
      b.style.display = 'block';
    } else {
      b.style.display = 'none';
    }
  }

  // HUD rework (2026-11-28): contextual ATM / SHOP / job-action buttons
  // + run toggle visibility. ATM/SHOP reuse the game's existing proximity
  // gate (Economy.nearBank / nearShop: within SHOP_RANGE = 300px of the
  // POI centre — the same rule that enables Gửi/Rút and Mua/Dùng). The job
  // action comes from Jobs.contextAction(). All hidden while the chat or
  // any econ panel is open, while fainted, or before start — same guards
  // as updateRideButton. The run toggle is on-foot only, and hidden while
  // the ride button shows (same bottom band on a phone) — mounting takes
  // precedence there.
  function updateContextButtons() {
    var atm = document.getElementById('atmBtn');
    var shop = document.getElementById('shopBtn');
    var act = document.getElementById('jobActionBtn');
    var mb = document.getElementById('mailboxBtn');
    var run = document.getElementById('runBtn');
    var blocked = !started || chatOpen || playerState.isFainted || !!document.querySelector('.econPanel.open');
    var nearBank = !blocked && typeof Economy !== 'undefined' && Economy.nearBank ? Economy.nearBank() : false;
    var nearShop = !blocked && typeof Economy !== 'undefined' && Economy.nearShop ? Economy.nearShop() : false;
    if (atm) atm.style.display = nearBank ? 'block' : 'none';
    if (shop) shop.style.display = nearShop ? 'block' : 'none';
    // TEST MAILBOX giftcode (2026-11-29): the postbox button shows only
    // within MAILBOX_RANGE (150px) of the box — tighter than the 300px ATM
    // radius, so it means "at the mailbox", not "at the ATM".
    var nearMailbox = !blocked && typeof Economy !== 'undefined' && Economy.nearMailbox ? Economy.nearMailbox() : false;
    if (mb) mb.style.display = nearMailbox ? 'block' : 'none';
    var ja = (!blocked && typeof Jobs !== 'undefined' && Jobs.contextAction) ? Jobs.contextAction() : null;
    if (act) {
      if (ja) { act.textContent = ja.label; act.style.display = 'block'; }
      else act.style.display = 'none';
    }
    if (run) {
      var ride = document.getElementById('rideBtn');
      var showRun = !blocked && !currentRidingId() && !(ride && ride.style.display === 'block');
      run.style.display = showRun ? 'block' : 'none';
    }
  }

  function nearestTarget(wx, wy) {
    // TAP-TO-TALK (2026-11-25): range is 120px (NPC-talk range, §10.2) for
    // every path — tap, long-press and right-click alike.
    var best = null, bestD = 120;
    npcs.forEach(function (n) {
      var d = Math.hypot(n.x - wx, n.y - wy);
      if (d < bestD) { bestD = d; best = { kind: 'npc', name: n.name, x: n.x, y: n.y, npc: n }; }
    });
    POIS.forEach(function (p) {
      var d = Math.hypot(p.x - wx, p.y - wy);
      if (d < bestD) { bestD = d; best = { kind: 'poi', id: p.id, name: p.name, x: p.x, y: p.y, npc: null }; }
    });
    // M1: remote players (humans + bots, online & offline) are targets too
    Object.keys(remotePlayers).forEach(function (id) {
      var r = remotePlayers[id];
      var d = Math.hypot(r.rx - wx, r.ry - wy);
      if (d < bestD) {
        bestD = d;
        best = { kind: 'player', name: r.name, x: r.rx, y: r.ry, npc: null, id: id, remote: r, isBot: r.isBot, isFainted: r.isFainted, personaId: r.personaId };
      }
    });
    // VEHICLES FIX (2026-11-25): owned parked vehicles are tap targets —
    // tapping your parked bike opens the radial with "Lên xe".
    parkedVehicleTargets().forEach(function (t) {
      var d = Math.hypot(t.x - wx, t.y - wy);
      if (d < bestD) { bestD = d; best = t; }
    });
    return best;
  }

  function openRadial(target) {
    radialTarget = target;
    radialMenu.position.set(target.x, target.y - 10);
    radialMenu.visible = true;
    // M2: button 0 becomes context action for POIs — Cửa hàng at the shop,
    // ATM at the bank (SRS §11 Radial Menu, max 4 buttons).
    // VEHICLES FIX (2026-11-25): tapping your parked vehicle offers "Lên xe".
    if (target.kind === 'vehicle') {
      setRadialButton(0, 'Lên xe', 'mount', 0x27ae60, true);
    } else if (target.kind === 'poi') {
      if (target.id === 'shop' || target.name.indexOf('Cửa Hàng') === 0) {
        setRadialButton(0, 'Cửa hàng', 'shop', 0xe67e22, true);
      } else if (target.id === 'bank' || target.name.indexOf('Ngân Hàng') === 0) {
        setRadialButton(0, 'ATM', 'atm', 0x2980b9, true);
      } else if (target.id === 'showroom' || target.name.indexOf('Showroom') === 0) {
        // M4: Showroom — buy a bicycle / motorbike (shop panel, §8.1).
        setRadialButton(0, 'Showroom', 'showroom', 0x9b59b6, true);
      } else if (target.id === 'motel' || target.name.indexOf('Nhà Trọ') === 0) {
        // M4: Motel — rent a room + chest (§8.2).
        setRadialButton(0, 'Nhà trọ', 'motel', 0x16a085, true);
      } else {
        setRadialButton(0, 'Nói chuyện', 'talk', 0x2980b9, true);
      }
    } else {
      setRadialButton(0, 'Nói chuyện', 'talk', 0x2980b9, true);
    }
    // M1: 4th button is Báo cáo for a (non-fainted) player, Cấp cứu for a
    // fainted player; for NPC/POI it stays Cấp cứu, disabled as in M0.
    // Bot 1+2: a waiting ambulance victim also gets Cấp cứu (a doctor
    // can revive them before pickup — server cancels the dispatch).
    if (target.kind === 'player') {
      if (target.isFainted || target.waitingAmbulance) setRadialButton(2, 'Cấp cứu', 'revive', 0xe74c3c, true);
      else setRadialButton(2, 'Báo cáo', 'report', 0xe67e22, true);
      chatTargetId = target.id; // private chat goes to this player
    } else {
      setRadialButton(2, 'Cấp cứu', 'revive', 0xe74c3c, false);
      chatTargetId = null; // private chat needs a player target
    }
  }
  function closeRadial() { radialMenu.visible = false; radialTarget = null; }

  function onRadialAction(action) {
    if (!radialTarget) { closeRadial(); return; }
    var t = radialTarget;
    if (action === 'close') { closeRadial(); return; }
    // VEHICLES FIX (2026-11-25): mount from the radial — same path as the
    // E key / job panel button (Jobs.mountNearest handles online + offline
    // and the 80px range check; TOO_FAR tells the player where the bike is).
    if (action === 'mount') {
      closeRadial();
      if (typeof Jobs !== 'undefined' && Jobs.mountNearest) Jobs.mountNearest();
      else if (typeof Economy !== 'undefined' && Economy.mountVehicle && t.vehicleId) {
        var res = Economy.mountVehicle(t.vehicleId);
        if (!res.ok) appendChatLog('', '', 'Không lên xe được: ' + (res.error || ''), true);
      }
      sfx('click');
      return;
    }
    // M2: shop / ATM open the DOM panels (Hybrid UI: money input is DOM).
    if (action === 'shop') {
      closeRadial();
      if (typeof window.openShopPanel === 'function') window.openShopPanel();
      return;
    }
    if (action === 'atm') {
      closeRadial();
      if (typeof window.openAtmPanel === 'function') window.openAtmPanel();
      return;
    }
    // M4: Showroom (buy vehicles — the shop panel's vehicle section) and
    // Motel (rent a room + chest). Online the motel panel asks the server
    // for its status first so it shows server state, not the local wallet.
    if (action === 'showroom') {
      closeRadial();
      if (typeof window.openShopPanel === 'function') window.openShopPanel();
      return;
    }
    if (action === 'motel') {
      closeRadial();
      if (netMode === 'online' && typeof NetClient !== 'undefined' && NetClient.sendMotel) {
        NetClient.sendMotel('status', {});
      }
      if (typeof window.openMotelPanel === 'function') window.openMotelPanel();
      return;
    }
    if (action === 'report') {
      // Wave 1 item 4 (SRS §9.1/§9.5): send the report to the server log
      // (target + the reported player's last chat text when available).
      // Offline there is no server, so it stays a local log only.
      closeRadial();
      var lastText = lastChatByPlayer[t.id] || '';
      if (netMode === 'online' && typeof NetClient !== 'undefined' && NetClient.sendReport) {
        NetClient.sendReport({ targetId: t.id, targetName: t.name, text: lastText });
        showBubble(t.x, t.y, 'Đã gửi báo cáo ' + t.name + '.', 3000);
      } else {
        console.log('[report] player reported', t.id || t.name, 'by', playerState.name, '(offline: chỉ ghi log)');
        showBubble(t.x, t.y, 'Đã gửi báo cáo\n(offline: chỉ ghi log)', 3000);
      }
      sfx('click');
      return;
    }
    if (action === 'revive') {
      if (t.kind === 'player' && t.isFainted && netMode === 'online' && typeof NetClient !== 'undefined' && NetClient.connected) {
        // M4 (§18.5, PROPOSAL): the doctor plays the rhythm-tap mini-game
        // first; the result (accuracy %) rides along with the revive, and
        // the server adds +20 HP when accuracy >= 90%.
        closeRadial();
        if (typeof Jobs !== 'undefined' && Jobs.startReviveGame) Jobs.startReviveGame(t.id);
        else NetClient.sendInteract(t.id, 'revive');
        sfx('click');
        showBubble(t.x, t.y, 'Đang cấp cứu ' + t.name + '…', 3000);
      } else if (t.kind === 'player' && t.isFainted) {
        showBubble(t.x, t.y, 'Không cấp cứu được khi\noffline (cần máy chủ).', 3000);
      } else if (t.kind === 'player') {
        showBubble(t.x, t.y, t.name + ' không cần cấp cứu.', 3000);
      } else {
        showBubble(t.x, t.y, 'M0: chưa có ai ngất xỉu\nnên chưa cấp cứu được.', 3000);
      }
      return;
    }
    if (action === 'talk') {
      var line;
      if (t.kind === 'player' && t.isBot) {
        // bot persona line from shared/botBrain.js (same lines server uses)
        line = botPersonaLine(t.personaId);
        showRemoteBubble(t.id, line, 4000);
        sfx('talk');
        vfx('talk', t.x, t.y);
      } else if (t.kind === 'player') {
        // human player: show a line, send nothing extra (per M1 brief)
        showRemoteBubble(t.id, 'Đây là ' + t.name + '.', 3000);
      } else if (t.npc && t.npc.isTutorial) {
        // M3 (§10.2): guide shows the 5-step tutorial quest. Online the
        // server answers (npc_talk); offline the same text is local.
        if (netMode === 'online' && typeof NetClient !== 'undefined' && NetClient.connected) {
          NetClient.sendInteract(t.npc.id, 'talk');
          showBubble(t.x, t.y, 'NPC Hướng Dẫn đang nói…', 2000);
        } else {
          showTutorialQuest(t);
          sfx('talk');
          vfx('talk', t.x, t.y);
        }
      } else if (t.npc) {
        // M3 (§10.2): walking NPC — one random persona line. Online the
        // server answers (npc_talk, same BotBrain personas); offline local.
        if (netMode === 'online' && typeof NetClient !== 'undefined' && NetClient.connected) {
          NetClient.sendInteract(t.npc.id, 'talk');
          showBubble(t.x, t.y, t.name + ' đang nói…', 2000);
        } else {
          line = npcPersonaLine(t.npc);
          // Phase C: offline memory tier, same display as online.
          var tierSuffix = t.npc.talkTierName ? '\nThân thiết: ' + t.npc.talkTierName : '';
          showBubble(t.x, t.y, line + tierSuffix, 4000);
          sfx('talk');
          vfx('talk', t.x, t.y);
        }
      } else {
        line = 'Đây là ' + t.name + '.\n(M0 chỉ xem thông tin, chưa mua bán)';
        showBubble(t.x, t.y, line, 3000);
      }
      return;
    }
    if (action === 'info') {
      var info;
      if (t.kind === 'player') {
        info = t.name + (t.isBot ? ' — Bot dân cư' : ' — Người chơi') +
          (t.isFainted ? '\nĐang ngất xỉu.' : '\nĐang ở trong thành phố.');
        showRemoteBubble(t.id, info, 3000);
      } else {
        info = t.kind === 'npc'
          ? t.name + ' — Dân cư thành phố\nĐang đi dạo quanh thành phố.'
          : t.name + '\nĐịa điểm quan trọng (M0: chỉ xem).';
        showBubble(t.x, t.y, info, 3000);
      }
      return;
    }
  }

  function screenToWorld(e) {
    var gx = (typeof e.globalX === 'number') ? e.globalX : e.global.x;
    var gy = (typeof e.globalY === 'number') ? e.globalY : e.global.y;
    return { x: (gx - world.x) / scale, y: (gy - world.y) / scale };
  }

  function onWorldPointerDown(e) {
    if (!started) return;
    var w = screenToWorld(e);
    // right-click -> radial immediately
    if (e.button === 2) {
      var target = nearestTarget(w.x, w.y);
      if (target) openRadial(target); else closeRadial();
      return;
    }
    // TAP-TO-TALK (2026-11-25): record the tap start — the window
    // pointerup handler opens the radial instantly on a quick tap.
    // (e.global is canvas coords; the canvas fills the window, so it
    // matches clientX/Y used at pointerup.)
    tapDown = { sx: e.global.x, sy: e.global.y, t: Date.now(), wx: w.x, wy: w.y };
    // left click / touch: close menu if clicked elsewhere, else arm long-press
    if (radialMenu.visible) {
      var rt = radialTarget;
      if (!rt || Math.hypot(w.x - rt.x, w.y - rt.y) > 130) closeRadial();
    }
    // long-press for touch (500ms, hold still) — fallback, tap is primary
    if (e.pointerType === 'touch' || e.data.pointerType === 'touch') {
      clearLongPress();
      longPressPos = { x: w.x, y: w.y, sx: e.global.x, sy: e.global.y };
      longPressTimer = setTimeout(function () {
        var t2 = nearestTarget(longPressPos.x, longPressPos.y);
        // Same vehicle rule as a tap: long-press on your parked vehicle
        // mounts it directly instead of opening the radial.
        if (t2 && t2.kind === 'vehicle') {
          if (typeof Jobs !== 'undefined' && Jobs.mountNearest) Jobs.mountNearest();
          sfx('click');
        } else if (t2) openRadial(t2);
        longPressTimer = null;
      }, 500);
    }
  }
  function clearLongPress() {
    if (longPressTimer) { clearTimeout(longPressTimer); longPressTimer = null; }
    longPressPos = null;
  }
  // TAP-TO-TALK: a quick tap (<350ms, <14 screen px) on the world opens the
  // radial menu for the nearest target within 120px (searched at the DOWN
  // position — the NPC may have walked a few px by pointerup). Called from
  // the window pointerup handler in boot().
  function handleTap(e) {
    if (!tapDown) return false;
    var d = tapDown; tapDown = null;
    if (!started || chatOpen) return false;
    if (e.target !== app.view) return false; // tap ended on a DOM panel/button
    if (pinchActive) return false; // two-finger pinch, not a tap
    if (Date.now() - d.t >= 350) return false; // too slow — long-press path owns it
    if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) >= 14) return false; // dragged
    var t = nearestTarget(d.wx, d.wy);
    // HUD rework (2026-11-28): tap the vehicle to mount/dismount — no
    // radial. On foot, tapping your parked vehicle mounts it directly
    // (the radial only ever offered "Lên xe" for vehicles). While riding,
    // a tap within 30px of yourself is a tap on the vehicle under you ->
    // get off. 30px is inside the collision gap: nothing else can sit
    // closer than 32px (two r16 circles), so this never steals an
    // NPC-talk tap.
    if (currentRidingId()) {
      var rdx = d.wx - playerState.x, rdy = d.wy - playerState.y;
      if (rdx * rdx + rdy * rdy <= 30 * 30) {
        if (typeof Jobs !== 'undefined' && Jobs.dismountCurrent) Jobs.dismountCurrent();
        sfx('click');
        return true;
      }
    }
    if (t && t.kind === 'vehicle') {
      if (typeof Jobs !== 'undefined' && Jobs.mountNearest) Jobs.mountNearest();
      sfx('click');
      return true;
    }
    if (t) { openRadial(t); sfx('click'); }
    else if (radialMenu.visible) { closeRadial(); }
    return !!t;
  }
  // Floating "💬" above the nearest NPC/player within 120px of the player,
  // so the player knows who is tappable. Updated once per ticker tick.
  function updateTalkHint() {
    if (!talkHint) return;
    if (!started || radialMenu.visible || chatOpen || playerState.isFainted) {
      talkHint.visible = false;
      return;
    }
    var t = nearestTarget(playerState.x, playerState.y);
    if (t && (t.kind === 'npc' || t.kind === 'player')) {
      talkHint.position.set(t.x, t.y - 58);
      talkHint.visible = true;
    } else {
      talkHint.visible = false;
    }
  }

  // ---------- HUD (Canvas only) ----------
  function buildHUD() {
    hud = new PIXI.Container();
    app.stage.addChild(hud);

    // top-left panel — M2 (user: "chữ không đúng trong khung, thu nhỏ chữ và
    // các nút vòng tròn 1 chút"): name 15px, bar labels 13px, money/clock
    // 14px, panel 300px wide so "Tiền mặt: 50.000đ • Ngân hàng: 0đ" fits on
    // ONE line (with a fit-shrink fallback in updateHUD).
    // HUD COMPACTION (2026-11-28): the panel is smaller — no avatar and no
    // "Nghề:" line (the job now shows above the character's head in the
    // world). Panel height covers the money line bottom + padding: mobile
    // money at y112 (+~14px = 126) -> height 138 (bottom 148); desktop
    // money at y108 (+~14px = 122) -> height 134 (bottom 144). Mobile
    // panel stays 236px wide (ends x246) — the minimap at (W-56,56) r48
    // (x286-382) keeps its 40px clear gap.
    var panelW = HUD_BIG ? 236 : 300, panelH = HUD_BIG ? 138 : 134;
    var panel = new PIXI.Graphics();
    panel.roundRect(10, 10, panelW, panelH, 12).fill({ color: 0x000000, alpha: 0.55 });
    hud.addChild(panel);
    var nameT = text(playerState.name, HUD_BIG ? 15 : 15, 0xffffff, true);
    nameT.anchor.set(0, 0.5); nameT.position.set(14, 22); hud.addChild(nameT);
    // PHONE FIX (2026-11-25): a long name ran under the centred netStatus
    // pill ("Offline — chơi đơn") and looked truncated. Cap the name width
    // to the panel (mobile 208px, desktop 272px): shrink, then ellipsis.
    var nameMaxW = HUD_BIG ? 208 : 272;
    while (nameT.width > nameMaxW && nameT.style.fontSize > 12) {
      nameT.style.fontSize = nameT.style.fontSize - 1;
    }
    while (nameT.width > nameMaxW && nameT.text.length > 2) {
      nameT.text = nameT.text.slice(0, -2) + '…';
    }
    hudRefs.hpG = new PIXI.Graphics(); hud.addChild(hudRefs.hpG);
    hudRefs.hungerG = new PIXI.Graphics(); hud.addChild(hudRefs.hungerG);
    hudRefs.staminaG = new PIXI.Graphics(); hud.addChild(hudRefs.staminaG);
    // bar geometry (shared with updateHUD): HUD COMPACTION (2026-11-28)
    // bars are thinner (10px, was 16 mobile / 14 desktop) and start higher
    // now that the avatar + job line are gone.
    hudRefs.barGeom = HUD_BIG
      ? { x: 74, w: 160, h: 10, ys: [52, 70, 88], labelX: 14, labelYs: [57, 75, 93], labelSize: 12 }
      : { x: 52, w: 190, h: 10, ys: [48, 66, 84], labelX: 14, labelYs: [53, 71, 89], labelSize: 12 };
    var bg = hudRefs.barGeom;
    barLabel('HP', bg.labelX, bg.labelYs[0], hud, bg.labelSize);
    barLabel('Đói', bg.labelX, bg.labelYs[1], hud, bg.labelSize);
    barLabel('Thể lực', bg.labelX, bg.labelYs[2], hud, bg.labelSize);
    hudRefs.moneyT = text('', HUD_BIG ? 14 : 14, 0xffe082, true);
    hudRefs.moneyT.anchor.set(0, 0); hudRefs.moneyT.position.set(14, HUD_BIG ? 112 : 108); hud.addChild(hudRefs.moneyT);
    // VEHICLES FIX (2026-11-25): riding indicator — the old build showed
    // nothing while riding, so mounting "seemed to do nothing". Centred at
    // the bottom (position set in layoutHUD, text set in updateHUD); hidden
    // on foot. NOT under the panel: the mobile netStatus pill sits at y174.
    hudRefs.rideT = text('', HUD_BIG ? 13 : 13, 0x7dff9e, true);
    hudRefs.rideT.anchor.set(0.5, 0.5);
    hudRefs.rideT.style.stroke = { color: 0x000000, width: 4 };
    hud.addChild(hudRefs.rideT);

    // top-right: minimap + clock. PHONE FIX (2026-11-25): mobile minimap
    // r65 -> r48 via minimapR(), centred (W-56,56) in layoutHUD — it no
    // longer covers the money line; the clock moves under it.
    hudRefs.minimapWrap = new PIXI.Container(); hud.addChild(hudRefs.minimapWrap);
    minimapMask = new PIXI.Graphics();
    minimapMask.circle(0, 0, minimapR()).fill(0xffffff);
    hudRefs.minimapWrap.addChild(minimapMask);
    minimapG = new PIXI.Graphics();
    minimapG.mask = minimapMask;
    hudRefs.minimapWrap.addChild(minimapG);
    var ring = new PIXI.Graphics();
    ring.circle(0, 0, minimapR()).stroke({ width: 4, color: 0xffffff });
    hudRefs.minimapWrap.addChild(ring);
    hudRefs.clockT = text('08:00', HUD_BIG ? 14 : 16, 0xffffff, true);
    hudRefs.clockT.anchor.set(0.5, 0);
    hud.addChild(hudRefs.clockT);

    // bottom hint bar — M2: shortened on mobile + smaller font so it fits
    // 390px wide (the M1 hint overflowed the screen width).
    hudRefs.hintT = text(HUD_BIG
      ? 'Joystick: di chuyển  •  🏃 Chạy: chạy nhanh  •  Chạm NPC: nói chuyện'
      : 'WASD / Mũi tên: di chuyển  •  Shift: chạy nhanh  •  Chạm NPC: nói chuyện (chuột phải cũng được)', HUD_BIG ? 12 : 14, 0xffffff, false);
    hudRefs.hintT.anchor.set(0.5, 0.5);
    hudRefs.hintT.style.stroke = { color: 0x000000, width: 4 };
    hud.addChild(hudRefs.hintT);

    hudRefs.fpsT = text('60 FPS', 12, 0xdddddd);
    hudRefs.fpsT.anchor.set(1, 1);
    hud.addChild(hudRefs.fpsT);

    // M3 (§6.2): order status line — countdown + distance + reward, shown
    // top-centre under the netStatus pill while an order is active.
    // PHONE FIX (2026-11-25): on mobile it is 12px, LEFT-aligned at x14 —
    // centred at 14px it was ~315px wide and ran into the right button
    // column (x328+) on a 700px-tall screen.
    hudRefs.orderT = text('', HUD_BIG ? 12 : 14, 0xffe082, true);
    hudRefs.orderT.anchor.set(HUD_BIG ? 0 : 0.5, 0);
    hudRefs.orderT.style.stroke = { color: 0x000000, width: 4 };
    hud.addChild(hudRefs.orderT);
    // HUD COMPACTION (2026-11-28): the panel "Nghề:" line is gone — the job
    // now shows above the character's head (setJobLabel, updated in
    // updateHUD), so there is no panel job text to keep in sync.
    buildJoystick();
    buildZoomControls();
    layoutHUD();
  }

  // ---------- zoom controls (Canvas +/- buttons under the minimap) ----------
  function buildZoomControls() {
    function mkZoomBtn(label) {
      var b = new PIXI.Container();
      var g = new PIXI.Graphics();
      // HUD COMPACTION (2026-11-28): smaller buttons (r14, was r20) so the
      // pair fits snugly under the minimap, inside its width.
      g.circle(0, 0, 14).fill({ color: 0x000000, alpha: 0.55 });
      g.circle(0, 0, 14).stroke({ width: 2, color: 0xffffff });
      b.addChild(g);
      var t = text(label, 16, 0xffffff, true);
      t.anchor.set(0.5, 0.5);
      b.addChild(t);
      b.eventMode = 'static';
      b.cursor = 'pointer';
      hud.addChild(b);
      return b;
    }
    zoomOutBtn = mkZoomBtn('-');
    zoomOutBtn.on('pointerdown', function (e) { e.stopPropagation(); setZoom(zoom - ZOOM_STEP); });
    zoomInBtn = mkZoomBtn('+');
    zoomInBtn.on('pointerdown', function (e) { e.stopPropagation(); setZoom(zoom + ZOOM_STEP); });
    zoomLabel = text('Zoom ' + zoom.toFixed(2) + 'x', 12, 0xffffff, true);
    zoomLabel.anchor.set(0.5, 0.5);
    zoomLabel.style.stroke = { color: 0x000000, width: 4 };
    hud.addChild(zoomLabel);
  }

  function setZoom(z) {
    zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, Math.round(z * 100) / 100));
    if (zoomLabel) zoomLabel.text = 'Zoom ' + zoom.toFixed(2) + 'x';
    updateCamera();
  }

  function drawBar(g, x, y, w, h, value, color) {
    g.clear();
    g.roundRect(x, y, w, h, h / 2).fill({ color: 0x000000, alpha: 0.6 });
    if (value > 0) {
      g.roundRect(x, y, Math.max(h, w * Math.max(0, Math.min(1, value / 100))), h, h / 2).fill(color);
    }
    g.roundRect(x, y, w, h, h / 2).stroke({ width: 1, color: 0xffffff, alpha: 0.6 });
  }

  // HUD TEXT CACHE (lag fix): assigning Pixi Text .text every frame
  // forces a canvas re-render + texture upload each frame — on phones
  // this alone can cost several FPS. Only assign when the string
  // actually changed.
  var hudTextCache = {};
  function setHudText(t, key, value) {
    if (!t) return;
    if (hudTextCache[key] !== value) {
      hudTextCache[key] = value;
      t.text = value;
    }
  }

  function updateHUD() {
    var bg = hudRefs.barGeom || { x: 52, w: 190, h: 10, ys: [48, 66, 84] };
    drawBar(hudRefs.hpG, bg.x, bg.ys[0], bg.w, bg.h, playerState.hp, 0xe74c3c);
    drawBar(hudRefs.hungerG, bg.x, bg.ys[1], bg.w, bg.h, playerState.hunger, 0xe67e22);
    drawBar(hudRefs.staminaG, bg.x, bg.ys[2], bg.w, bg.h, playerState.stamina, 0x2ecc71);
    // HUD COMPACTION (2026-11-28): the job shows above the character's head
    // in the world now (setJobLabel) — the panel "Nghề:" line is gone.
    // Cached like the other HUD texts: only touch the label when the job
    // actually changed. Covers online (syncSelf) and offline (Jobs.setJob
    // writes playerState.job directly) alike.
    if (hudTextCache.jobLabel !== playerState.job) {
      hudTextCache.jobLabel = playerState.job;
      if (player) setJobLabel(player, playerState.job);
    }
    // M3 (§6.2): active order — countdown + distance + reward.
    if (hudRefs.orderT) {
      var order = currentOrder();
      if (order) {
        var secLeft = Math.max(0, Math.ceil((order.deadlineAt - Date.now()) / 1000));
        var d = Math.round(Math.hypot(order.targetX - playerState.x, order.targetY - playerState.y));
        setHudText(hudRefs.orderT, 'order', 'Giao hàng: còn ' + secLeft + 's • cách ' + d + 'm • thưởng ' +
          Math.floor(order.reward).toLocaleString('vi-VN') + 'đ');
      } else setHudText(hudRefs.orderT, 'order', '');
    }
    var cashStr = 'Tiền mặt: ' + Math.floor(playerState.cash).toLocaleString('vi-VN') + 'đ';
    var bankStr = 'Ngân hàng: ' + Math.floor(playerState.bank).toLocaleString('vi-VN') + 'đ';
    // M2: ONE line, panel is 300px wide (236px mobile); shrink the font
    // if a big balance would overflow the panel (user: "chữ không đúng trong khung").
    // LAG FIX: only re-run the shrink-to-fit loop when the money string
    // (or panel size class) actually changed — it used to run every frame.
    var moneyKey = cashStr + '  •  ' + bankStr + '|' + (HUD_BIG ? 'big' : 'small');
    if (hudTextCache.moneyKey !== moneyKey) {
      hudTextCache.moneyKey = moneyKey;
      var moneySize = 14;
      hudRefs.moneyT.style.fontSize = moneySize;
      hudRefs.moneyT.text = cashStr + '  •  ' + bankStr;
      var moneyMaxW = HUD_BIG ? 212 : 272;
      while (hudRefs.moneyT.width > moneyMaxW && moneySize > 11) {
        moneySize -= 1;
        hudRefs.moneyT.style.fontSize = moneySize;
      }
    }
    var hh = Math.floor(worldTime / 60) % 24, mm = Math.floor(worldTime % 60);
    var clockStr = (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm;
    var isNight = hh >= 18 || hh < 6;
    setHudText(hudRefs.clockT, 'clock', clockStr + (isNight ? '  •  Đêm ' : '  •  Ngày ') + worldDay);
    // VEHICLES FIX (2026-11-25): riding indicator — speed + how to
    // dismount. Hidden on foot (empty text). Kept SHORT on purpose: the
    // full text with fuel % is ~310px and would overlap the FPS counter
    // at 390px; fuel/durability stay visible in the job + shop panels.
    if (hudRefs.rideT) {
      var ridingId = currentRidingId();
      if (ridingId) {
        var spd = ridingId === 'motorbike' ? 324 : 234;
        setHudText(hudRefs.rideT, 'ride', (ridingId === 'motorbike' ? '🏍 Xe máy' : '🚲 Xe đạp') +
          ' • ' + spd + ' px/s • E: xuống xe');
      } else {
        setHudText(hudRefs.rideT, 'ride', '');
      }
    }
  }

  // M3: the active Shipper order, from the server state (online, synced
  // into playerState.order by syncSelf) or the local engine (offline).
  function currentOrder() {
    if (netMode === 'online') {
      var o = playerState.order;
      return (o && o.status === 'accepted') ? o : null;
    }
    if (typeof Jobs !== 'undefined' && Jobs.getOrder) return Jobs.getOrder();
    return null;
  }

  // M3 (§6.2): redraw the delivery arrow — a yellow line from the player
  // toward the target with a triangle head 90 px out, so the player always
  // knows which way to run. Hidden when there is no active order.
  function updateOrderArrow() {
    if (!orderArrow) return;
    var order = currentOrder();
    if (!order) { orderArrow.visible = false; return; }
    var dx = order.targetX - playerState.x, dy = order.targetY - playerState.y;
    var d = Math.hypot(dx, dy);
    if (d < 30) { orderArrow.visible = false; return; }
    var ux = dx / d, uy = dy / d;
    var hx = playerState.x + ux * 90, hy = playerState.y + uy * 90;
    orderArrow.clear();
    orderArrow.moveTo(playerState.x, playerState.y);
    orderArrow.lineTo(hx, hy);
    orderArrow.stroke({ width: 4, color: 0xf1c40f, alpha: 0.9 });
    // triangle head at (hx, hy), pointing along (ux, uy)
    var px = -uy, py = ux; // perpendicular
    orderArrow.moveTo(hx + ux * 18, hy + uy * 18);
    orderArrow.lineTo(hx - ux * 6 + px * 12, hy - uy * 6 + py * 12);
    orderArrow.lineTo(hx - ux * 6 - px * 12, hy - uy * 6 - py * 12);
    orderArrow.closePath().fill(0xf1c40f);
    orderArrow.visible = true;
  }

  // M3 (§3.2.4): faint panel — countdown + "Về Bệnh viện" button, which
  // only enables 10 s after fainting (so a doctor has time to arrive).
  function updateFaintPanel() {
    if (!faintPanelEl) return;
    if (!playerState.isFainted) { faintPanelEl.classList.remove('open'); return; }
    faintPanelEl.classList.add('open');
    var now = Date.now();
    var until = faintInfo ? faintInfo.until : now + 60000;
    var at = faintInfo ? faintInfo.at : now;
    var left = Math.max(0, Math.ceil((until - now) / 1000));
    var elapsed = Math.floor((now - at) / 1000);
    if (faintTextEl) {
      faintTextEl.textContent = 'Tự về Bệnh viện sau ' + left + 's — hoặc gọi bác sĩ trong chat (kênh Gần / Thế giới).';
    }
    if (hospitalBtnEl) hospitalBtnEl.disabled = elapsed < 10;
  }

  function drawMinimap() {
    var R = minimapR(), s = 2 * R / MAP_W;
    minimapG.clear();
    minimapG.circle(0, 0, R).fill(0x5da24a);
    RoadNet.ROAD_RECTS.forEach(function (q) {
      minimapG.rect(q.x * s - R, q.y * s - R, q.w * s, q.h * s).fill(0x3d3d3d);
    });
    BUILDINGS.forEach(function (b) {
      minimapG.rect(b.x * s - R, b.y * s - R, b.w * s, b.h * s).fill(0x888888);
    });
    POIS.forEach(function (p) {
      minimapG.circle(p.x * s - R, p.y * s - R, 3.5).fill(p.color);
    });
    npcs.forEach(function (n) {
      minimapG.circle(n.x * s - R, n.y * s - R, 3).fill(0xdddddd);
    });
    // Map v2 §7: animals as small brown dots on the minimap.
    animals.forEach(function (a) {
      minimapG.circle(a.x * s - R, a.y * s - R, 2).fill(0x8d6e63);
    });
    // M1: remote players (humans white, bots yellow) — dots big enough to tell apart
    Object.keys(remotePlayers).forEach(function (id) {
      var r = remotePlayers[id];
      minimapG.circle(r.rx * s - R, r.ry * s - R, r.isBot ? 3.5 : 4).fill(r.isBot ? 0xf1c40f : 0xffffff);
      // M3 (§3.2.3): a fainted remote player shows a red ring so a doctor
      // can spot them on the minimap.
      if (r.isFainted) minimapG.circle(r.rx * s - R, r.ry * s - R, 6).stroke({ width: 2, color: 0xe74c3c });
    });
    // M3 (§3.4.3): faint alerts from the server — red X where someone fainted.
    var now = Date.now();
    faintAlerts = faintAlerts.filter(function (a) { return now < a.until; });
    faintAlerts.forEach(function (a) {
      var ax = a.x * s - R, ay = a.y * s - R;
      minimapG.moveTo(ax - 5, ay - 5); minimapG.lineTo(ax + 5, ay + 5);
      minimapG.moveTo(ax + 5, ay - 5); minimapG.lineTo(ax - 5, ay + 5);
      minimapG.stroke({ width: 2.5, color: 0xe74c3c });
    });
    // M3 (§6.2): delivery target — green diamond on the minimap.
    var order = currentOrder();
    if (order) {
      var ox = order.targetX * s - R, oy = order.targetY * s - R;
      minimapG.moveTo(ox, oy - 6); minimapG.lineTo(ox + 6, oy);
      minimapG.lineTo(ox, oy + 6); minimapG.lineTo(ox - 6, oy);
      minimapG.closePath().fill(0x2ecc71);
    }
    minimapG.circle(playerState.x * s - R, playerState.y * s - R, 5.5).fill(0xffffff);
    minimapG.circle(playerState.x * s - R, playerState.y * s - R, 5.5).stroke({ width: 1.5, color: 0x2980b9 });
  }

  // ---------- virtual joystick (Canvas) ----------
  // HUD rework (2026-11-28): the old hold-to-sprint canvas button (CHẠY,
  // bottom-right) is gone — sprint is now the #runBtn DOM toggle next to
  // the joystick (see runToggleOn / readInput).
  var joyBase, joyKnob;
  function buildJoystick() {
    joyBase = new PIXI.Container();
    var baseG = new PIXI.Graphics();
    // M2: joystick base 100px diameter (r=50, was 104), knob r=20 (was 22).
    baseG.circle(0, 0, 50).fill({ color: 0xffffff, alpha: 0.18 });
    baseG.circle(0, 0, 50).stroke({ width: 2, color: 0xffffff, alpha: 0.6 });
    joyBase.addChild(baseG);
    joyKnob = new PIXI.Graphics();
    joyKnob.circle(0, 0, 20).fill({ color: 0xffffff, alpha: 0.55 });
    joyBase.addChild(joyKnob);
    joyBase.eventMode = 'static';
    joyBase.on('pointerdown', function (e) { if (pinchActive) return; joy.active = true; joy.id = e.pointerId; updateJoy(e); });
    joyBase.on('pointermove', function (e) { if (joy.active && e.pointerId === joy.id) updateJoy(e); });
    joyBase.on('pointerup', endJoy);
    joyBase.on('pointerupoutside', endJoy);
    hud.addChild(joyBase);
  }
  function updateJoy(e) {
    var cx = joyBase.x, cy = joyBase.y;
    var gx = e.global ? e.global.x : e.clientX;
    var gy = e.global ? e.global.y : e.clientY;
    var dx = gx - cx, dy = gy - cy;
    var len = Math.hypot(dx, dy), max = 46;
    if (len > max) { dx = dx / len * max; dy = dy / len * max; }
    joyKnob.position.set(dx, dy);
    joy.dx = dx / max; joy.dy = dy / max;
  }
  function endJoy() {
    joy.active = false; joy.id = null; joy.dx = 0; joy.dy = 0;
    joyKnob.position.set(0, 0);
  }

  // PHONE FIX (2026-11-25): minimap radius — 65 desktop, 48 on a phone
  // (HUD_BIG). The 65px circle at (W-82,82) overlapped the 300px HUD panel
  // and the money line on a 390px screen.
  function minimapR() { return HUD_BIG ? 48 : 65; }

  function layoutHUD() {
    var W = app.renderer.width, H = app.renderer.height;
    if (hudRefs.minimapWrap) {
      // mobile: centre (W-56,56) -> x286-382, y8-104: clear of the 236px
      // panel (ends x246) and of the clock below it.
      hudRefs.minimapWrap.position.set(HUD_BIG ? W - 56 : W - 82, HUD_BIG ? 56 : 82);
      minimapMask.position.set(0, 0);
    }
    if (hudRefs.clockT) hudRefs.clockT.position.set(HUD_BIG ? W - 56 : W - 82, HUD_BIG ? 112 : 152);
    // PHONE FIX (2026-11-25): the order line was at (W/2,36) — on a 390px
    // phone that lands INSIDE the HUD panel, on top of the name line
    // (x14-222, y14-30). Mobile order line now sits at the bottom-left
    // (14, H-200), above the riding indicator (H-148); centred it ran
    // into the right button column on a 700px-tall screen. Desktop keeps
    // (W/2,36) where the panel is far left of the centre.
    if (hudRefs.orderT) hudRefs.orderT.position.set(HUD_BIG ? 14 : W / 2, HUD_BIG ? H - 200 : 36);
    if (hudRefs.hintT) hudRefs.hintT.position.set(W / 2, H - 18);
    // VEHICLES FIX (2026-11-25): riding indicator centred just above the
    // joystick (base r50 at (78,H-84) spans y H-134..H-34). At H-148 it
    // clears it (7px above the joystick top) and the DOM ride button
    // (bottom 64px, y H-108..H-64).
    if (hudRefs.rideT) hudRefs.rideT.position.set(W / 2, H - 148);
    // PHONE FIX (2026-11-25): FPS was at (W-10,H-8) — same band as the
    // hint line (H-24..H-12), so "60 FPS" was half-covered by it. Mobile
    // FPS now sits at H-30 (occupies H-42..H-30), clear of the hint line
    // and of the run toggle (ends H-62).
    if (hudRefs.fpsT) hudRefs.fpsT.position.set(W - 10, HUD_BIG ? H - 30 : H - 8);
    if (joyBase) joyBase.position.set(78, H - 84);
    // HUD COMPACTION (2026-11-28): zoom buttons sit snugly under the
    // minimap, inside its width — centred on the minimap centre, below the
    // clock (minimap bottom +46 clears the clock at +56..+72). Label sits
    // one row below the buttons.
    var mcx = HUD_BIG ? W - 56 : W - 82, mcy = HUD_BIG ? 56 : 82, mR = minimapR();
    if (zoomOutBtn) zoomOutBtn.position.set(mcx - 24, mcy + mR + 46);
    if (zoomInBtn) zoomInBtn.position.set(mcx + 24, mcy + mR + 46);
    if (zoomLabel) zoomLabel.position.set(mcx, mcy + mR + 74);
    if (nightOverlay) {
      nightOverlay.clear();
      nightOverlay.rect(0, 0, W, H).fill(0x0a1a3a);
    }
    if (startOverlay) layoutStart();
  }

  // ---------- night overlay ----------
  function buildNightOverlay() {
    nightOverlay = new PIXI.Graphics();
    nightOverlay.eventMode = 'none';
    nightOverlay.alpha = 0;
    app.stage.addChild(nightOverlay);
    // keep HUD above it: re-add hud on top if it already exists
    if (hud) app.stage.addChild(hud);
    if (startOverlay) app.stage.addChild(startOverlay);
  }
  function darknessFor(hour) {
    if (hour >= 18 || hour < 6) return 0.38;
    if (hour >= 17 && hour < 18) return 0.38 * (hour - 17);
    if (hour >= 6 && hour < 7) return 0.38 * (7 - hour);
    return 0;
  }

  // ---------- start screen (Canvas) ----------
  function buildStart() {
    startOverlay = new PIXI.Container();
    // start-screen backdrop: the aerial city image, dimmed behind the title
    var backdrop = null;
    if (TEX.plaza) {
      backdrop = new PIXI.Sprite(TEX.plaza);
      backdrop.alpha = 0.5;
      startOverlay.addChild(backdrop);
    }
    var bg = new PIXI.Graphics();
    bg.rect(0, 0, 10, 10).fill({ color: 0x0d1b2a, alpha: 0.88 });
    startOverlay.addChild(bg);
    startOverlay.userData = { bg: bg, backdrop: backdrop };
    var title = text('CUỘC SỐNG ẢO', 44, 0xffe082, true);
    title.anchor.set(0.5, 0.5);
    var sub = text('M4  •  PixiJS v8  •  Colyseus  •  Xe cộ + Taxi + Bác sĩ + Nhà trọ', 16, 0xffffff);
    sub.anchor.set(0.5, 0.5);
    var statusT = text('Đang kiểm tra máy chủ…', 14, 0xffe082, true);
    statusT.anchor.set(0.5, 0.5);
    // M2: guide is word-wrapped to the screen width — the M1 guide lines
    // overflowed a 390px phone screen ("chữ không đúng trong khung").
    var guide = text(
      'Joystick: di chuyển  •  Nút 🏃/🚶 cạnh joystick: chạy / đi bộ\n' +
      'Chạm vào NPC / người chơi gần bạn: mở menu tròn ngay\n' +
      'Chạm vào xe của bạn: lên / xuống xe\n' +
      'Bấm NGHỀ để chọn Shipper / Bác sĩ, nhận đơn ở Kho Hàng.\n' +
      'Tới Cửa Hàng mua bánh mì, tới Ngân Hàng gửi tiền.', 14, 0xdddddd);
    guide.anchor.set(0.5, 0.5);
    guide.style.wordWrap = true;
    guide.style.wordWrapWidth = 340;
    var btn = new PIXI.Container();
    var btnG = new PIXI.Graphics();
    btnG.roundRect(-110, -28, 220, 56, 14).fill(0x27ae60);
    btnG.roundRect(-110, -28, 220, 56, 14).stroke({ width: 3, color: 0xffffff });
    btn.addChild(btnG);
    var btnT = text('BẮT ĐẦU', 22, 0xffffff, true);
    btnT.anchor.set(0.5, 0.5);
    btn.addChild(btnT);
    btn.eventMode = 'static';
    btn.cursor = 'pointer';
    btn.on('pointerdown', function () {
      started = true;
      startOverlay.visible = false;
      var chip = document.getElementById('authChip');
      if (chip) chip.style.display = 'none';
    });
    startOverlay.addChild(title, sub, guide, btn, statusT);
    startOverlay.userData.title = title;
    startOverlay.userData.sub = sub;
    startOverlay.userData.guide = guide;
    startOverlay.userData.btn = btn;
    startOverlay.userData.statusT = statusT;
    app.stage.addChild(startOverlay);
    layoutStart();
  }
  function layoutStart() {
    if (!startOverlay) return;
    var W = app.renderer.width, H = app.renderer.height;
    var bg = startOverlay.userData.bg;
    bg.clear();
    // dimmer is lighter when the aerial backdrop is showing through
    bg.rect(0, 0, W, H).fill({ color: 0x0d1b2a, alpha: startOverlay.userData.backdrop ? 0.55 : 0.88 });
    var bd = startOverlay.userData.backdrop;
    if (bd) {
      var s = Math.max(W / 1024, H / 1024);
      bd.width = 1024 * s; bd.height = 1024 * s;
      bd.position.set((W - bd.width) / 2, (H - bd.height) / 2);
    }
    startOverlay.userData.title.position.set(W / 2, H / 2 - 90);
    startOverlay.userData.sub.position.set(W / 2, H / 2 - 46);
    startOverlay.userData.guide.style.wordWrapWidth = Math.min(560, W - 40);
    startOverlay.userData.guide.position.set(W / 2, H / 2 + 6);
    startOverlay.userData.btn.position.set(W / 2, H / 2 + 78);
    if (startOverlay.userData.statusT) startOverlay.userData.statusT.position.set(W / 2, H / 2 + 136);
  }

  // ---------- movement / collision ----------
  function tryMove(x, y, r, cx, cy) {
    // axis-separated: caller moves one axis at a time. Full solid
    // collision (2026-11-28): map + street props + traffic + NPCs/animals
    // + other players — the same _blockedFor the server enforces, so the
    // client never predicts through an object and gets snapped back.
    // `cx, cy` is the mover's current position (overlap escape rule).
    return !blockedFull(x, y, r, null, cx, cy);
  }

  // Current movement input, shared by updatePlayer (local prediction) and
  // moveTick (20 Hz network send). Same shape the server expects.
  function readInput() {
    var ix = 0, iy = 0;
    if (keys['KeyW'] || keys['ArrowUp']) iy -= 1;
    if (keys['KeyS'] || keys['ArrowDown']) iy += 1;
    if (keys['KeyA'] || keys['ArrowLeft']) ix -= 1;
    if (keys['KeyD'] || keys['ArrowRight']) ix += 1;
    if (joy.active) { ix += joy.dx; iy += joy.dy; }
    var len = Math.hypot(ix, iy);
    if (len > 1) { ix /= len; iy /= len; }
    return { dx: ix, dy: iy, len: len, wantSprint: !!(keys['ShiftLeft'] || keys['ShiftRight'] || runToggleOn) };
  }

  // M4 (§8.1): speed of the ridden vehicle from the server-synced state
  // (fuel/durability). 0 fuel (motorbike) / 0 durability (bicycle) = push
  // speed 180. Shared M3.vehicleSpeed is the source of truth when loaded.
  function currentRideSpeed() {
    var ridingId = playerState.vehicleId || '';
    if (!ridingId) return WALK_SPEED;
    if (typeof M3 !== 'undefined' && M3.vehicleSpeed) {
      return M3.vehicleSpeed(ridingId, playerState.fuel, playerState.durability);
    }
    if (ridingId === 'motorbike') return (playerState.fuel > 0) ? 324 : 180;
    if (ridingId === 'bicycle') return (playerState.durability > 0) ? 234 : 180;
    return WALK_SPEED;
  }

  function updatePlayer(dt) {
    var inp = readInput();
    var ix = inp.dx, iy = inp.dy, len = inp.len;

    // M3 (§3.2.3): a fainted player cannot move, work or buy — but CAN
    // still chat (sendChatFromInput does not check isFainted).
    if (playerState.isFainted) {
      playerState.vx = 0; playerState.vy = 0; playerState.anim = 'fainted';
      lastInput = { dx: 0, dy: 0, sprint: false, len: 0 };
      if (netMode !== 'online') offlineSurvival(dt);
      var face = (player.userData && player.userData.face) || player;
      face.scale.y = 1;
      // Fainted: the v3 fall frame (fall_front) — the player now HAS fall
      // frames, so a side walk frame never freezes mid-stride. The flip
      // stays frozen with the pose (updatePlayerAnim skips it while fainted).
      if (playerAnim.animState !== 'fall_front') {
        playerAnim.animState = 'fall_front'; playerAnim.animFrame = 0; playerAnim.animDist = 0;
        playerApplyFrame(playerAnim);
      }
      return;
    }

    // Bot 1+2 (ambulance): a waiting victim lies down (fall_front) and
    // cannot move until the ambulance drops them at the hospital. The
    // server drives the position (syncSelf lerp/snap follows the ride),
    // so the sprite position is updated here from playerState; local
    // input is ignored. Same frozen pose as fainted.
    if (playerState.waitingAmbulance) {
      playerState.vx = 0; playerState.vy = 0; playerState.anim = 'waiting';
      lastInput = { dx: 0, dy: 0, sprint: false, len: 0 };
      player.position.set(playerState.x, playerState.y);
      player.zIndex = playerState.y;
      var faceW = (player.userData && player.userData.face) || player;
      faceW.scale.y = 1;
      if (playerAnim.animState !== 'fall_front') {
        playerAnim.animState = 'fall_front'; playerAnim.animFrame = 0; playerAnim.animDist = 0;
        playerApplyFrame(playerAnim);
      }
      return;
    }

    // input shape (Colyseus-ready): {dx, dy, sprint}
    // M3 (§7.4 step 3, same as server): sprint is blocked below 10 stamina.
    // M4: sprint is on foot only — a ridden vehicle never sprints; the
    // speed comes from the vehicle (bicycle 234 / motorbike 324, pushed
    // 180 at 0 fuel/durability), then the Hunger x0.7 factor (§3.2.2).
    var ridingId = playerState.vehicleId || '';
    var sprinting = inp.wantSprint && len > 0.1 && playerState.stamina >= 10 && !ridingId;
    var speed;
    if (sprinting) speed = SPRINT_SPEED;
    else if (ridingId) speed = currentRideSpeed();
    else if (netMode !== 'online' && typeof Economy !== 'undefined' && Economy.ridingSpeed) speed = Economy.ridingSpeed();
    else speed = WALK_SPEED;
    if (typeof M3 !== 'undefined' && M3.speedWithHunger) speed = M3.speedWithHunger(speed, playerState.hunger);
    else if (playerState.hunger < 20) speed *= 0.7;
    // TEST MODE (?test=1): speed multiplier, OFFLINE only. Online the
    // server enforces its own speed and would snap the player back, so
    // the multiplier is never applied there (the panel says so).
    if (testMode && netMode !== 'online' && testSpeedMult !== 1) speed = Math.round(speed * testSpeedMult);
    var input = { dx: ix, dy: iy, sprint: sprinting };
    lastInput = { dx: ix, dy: iy, sprint: sprinting, len: len };

    var ox = playerState.x, oy = playerState.y;
    var nx = playerState.x + input.dx * speed * dt;
    var ny = playerState.y + input.dy * speed * dt;
    if (tryMove(nx, playerState.y, 16, playerState.x, playerState.y)) playerState.x = nx;
    if (tryMove(playerState.x, ny, 16, playerState.x, playerState.y)) playerState.y = ny;
    playerState.x = Math.max(20, Math.min(MAP_W - 20, playerState.x));
    playerState.y = Math.max(20, Math.min(MAP_H - 20, playerState.y));
    // M4 (§8.1, offline): drain fuel/durability by distance travelled.
    if (netMode !== 'online' && ridingId && typeof Economy !== 'undefined' && Economy.rideDistance) {
      var moved = Math.hypot(playerState.x - ox, playerState.y - oy);
      var drain = Economy.rideDistance(moved);
      if (drain.outOfFuel) {
        appendChatLog('', '', 'Hết xăng — tốc độ về 180 px/s (đẩy xe). Đổ xăng 5.000đ/bình ở Cửa Hàng.', true);
        sfx('expire');
      }
      if (drain.wornOut) {
        appendChatLog('', '', 'Xe đạp hỏng (độ bền 0%) — tốc độ về 180 px/s. Sửa 10.000đ ở Cửa Hàng.', true);
        sfx('expire');
      }
    }
    playerState.vx = input.dx * speed;
    playerState.vy = input.dy * speed;
    playerState.anim = len > 0.1 ? (sprinting ? 'run' : 'walk') : 'idle';

    // stamina / hunger are server-authoritative when online — never apply
    // them locally there, or the client and server will fight each other.
    if (netMode !== 'online') {
      if (sprinting) playerState.stamina = Math.max(0, playerState.stamina - 5 * dt);
      else playerState.stamina = Math.min(100, playerState.stamina + 3 * dt);
      offlineSurvival(dt);
    }

    player.position.set(playerState.x, playerState.y);
    player.zIndex = playerState.y; // y-sorted with traffic / NPCs / animals
    // Player action frames v2 (2026-11-28): direction-aware stand/walk/run
    // by facing (up -> back, down -> front, horizontal -> side), ride on
    // the old side-view frames, fall_front when fainted. The direction is
    // the INPUT (clean joystick/keyboard) — no smoothing needed here, so
    // the facing flips the instant the player reverses. Frames advance by
    // the distance actually traveled this tick (tryMove may block an axis).
    var pState = playerAnimState(!!currentRidingId(), playerState.isFainted, sprinting, len > 0.1, input.dx, input.dy, playerAnim.facing);
    var pMoved = Math.hypot(playerState.x - ox, playerState.y - oy);
    updatePlayerAnim(playerAnim, dt, pState, pMoved, input.dx, input.dy);
    // Bob the badge face (not the whole container — the name label must
    // not mirror); for the M0 fallback person the face IS the container.
    // The flip is owned by the animator (updatePlayerAnim) now.
    var face2 = (player.userData && player.userData.face) || player;
    face2.scale.y = playerState.anim === 'idle' ? 1 : 1 + Math.sin(performance.now() / 90) * 0.03;
  }

  // M3 (§3.2, offline mirror of the server _secondTick): Hunger -1/15s,
  // Hunger=0 -> -2 HP/10s, Hunger>50 -> +1 HP/10s, HP=0 -> faint (lose 50%
  // Cash immediately), fainted 60s -> hospital auto-revive with fee.
  // Called every frame while offline; accumulators make it frame-rate
  // independent. Online the server does all of this — never call it there.
  function offlineSurvival(dt) {
    if (playerState.isFainted) {
      if (faintInfo && Date.now() >= faintInfo.until) offlineHospitalRevive('auto');
      return;
    }
    localSurv.hungerAcc += dt;
    if (localSurv.hungerAcc >= 15) {
      localSurv.hungerAcc -= 15;
      playerState.hunger = Math.max(0, playerState.hunger - 1);
    }
    if (playerState.hunger === 0) {
      localSurv.hpLossAcc += dt;
      if (localSurv.hpLossAcc >= 10) {
        localSurv.hpLossAcc -= 10;
        playerState.hp = Math.max(0, playerState.hp - 2);
        localSurv.regenAcc = 0;
      }
    } else {
      localSurv.hpLossAcc = 0;
      if (playerState.hunger > 50) {
        localSurv.regenAcc += dt;
        if (localSurv.regenAcc >= 10) {
          localSurv.regenAcc -= 10;
          playerState.hp = Math.min(100, playerState.hp + 1);
        }
      } else localSurv.regenAcc = 0;
    }
    if (playerState.hp <= 0) offlineFaint();
  }

  function offlineFaint() {
    playerState.hp = 0;
    playerState.isFainted = true;
    playerState.anim = 'fainted';
    playerState.vx = 0; playerState.vy = 0;
    var now = Date.now();
    faintInfo = { at: now, until: now + 60000 };
    var lost = 0;
    if (typeof Economy !== 'undefined' && Economy.faintLoss) {
      lost = Economy.faintLoss().lost || 0;
    } else {
      lost = Math.floor(playerState.cash / 2);
      playerState.cash -= lost;
    }
    if (typeof Jobs !== 'undefined' && Jobs.onLocalFaint) Jobs.onLocalFaint();
    sfx('faint');
    vfx('faint', playerState.x, playerState.y, player);
    appendChatLog('', '', 'Bạn đã ngất xỉu! Mất ' + Math.floor(lost).toLocaleString('vi-VN') +
      'đ tiền mặt. Gọi bác sĩ trong chat, hoặc bấm "Về Bệnh viện" sau 10s.', true);
    showBubble(playerState.x, playerState.y, 'Cứu tôi với! Tôi ngất rồi…', 4000);
  }

  // M3 (§3.2.4/§3.2.5): hospital revive — 50 HP, 50 stamina, teleport to
  // the hospital, fee = 10.000 + 50% of remaining Cash (Cash first, then Bank).
  function offlineHospitalRevive(how) {
    var res = { fee: 0, paid: 0 };
    if (typeof Economy !== 'undefined' && Economy.hospitalFee) {
      res = Economy.hospitalFee();
    } else {
      var fee = 10000 + Math.floor(playerState.cash / 2);
      var fromCash = Math.min(playerState.cash, fee);
      playerState.cash -= fromCash;
      var fromBank = Math.min(playerState.bank, fee - fromCash);
      playerState.bank -= fromBank;
      res = { fee: fee, paid: fromCash + fromBank };
    }
    var hSpawn = (typeof M3 !== 'undefined' && M3.HOSPITAL_SPAWN) ? M3.HOSPITAL_SPAWN : { x: 4125, y: 1890 };
    playerState.x = hSpawn.x; playerState.y = hSpawn.y; // Open ground south of Bệnh Viện (Map v2)
    playerState.hp = 50; playerState.stamina = 50;
    playerState.isFainted = false; playerState.anim = 'idle';
    faintInfo = null;
    localSurv.hungerAcc = 0; localSurv.hpLossAcc = 0; localSurv.regenAcc = 0;
    if (player) player.position.set(playerState.x, playerState.y);
    sfx('hospital');
    vfx('revive', playerState.x, playerState.y);
    vfx('unfaint', player);
    appendChatLog('', '', 'Bạn đã hồi sinh tại Bệnh viện (50 HP). Phí ' +
      Math.floor(res.paid).toLocaleString('vi-VN') + 'đ' +
      (how === 'auto' ? ' (hết 60s ngất).' : ' (tự về bệnh viện).'), true);
  }

  // M1: send local input to the server at 20 Hz (every 50 ms) with an
  // incrementing seq — when input changes, or at least every 100 ms while moving.
  function moveTick(dt) {
    if (netMode !== 'online' || !started) return;
    if (typeof NetClient === 'undefined' || !NetClient.connected) return;
    moveAccumMs += dt * 1000;
    if (moveAccumMs < 50) return;
    moveAccumMs = 0;
    var inp = lastInput;
    var now = performance.now();
    var changed = Math.abs(inp.dx - lastSentMove.dx) > 0.01 ||
      Math.abs(inp.dy - lastSentMove.dy) > 0.01 ||
      inp.sprint !== lastSentMove.sprint;
    var moving = inp.len > 0.1;
    if (changed || (moving && now - lastMoveSentAt >= 100) || (!moving && lastSentMove.len > 0.1)) {
      moveSeq += 1;
      if (NetClient.sendMove(moveSeq, Math.round(inp.dx * 1000) / 1000, Math.round(inp.dy * 1000) / 1000, inp.sprint)) {
        lastSentMove = { dx: inp.dx, dy: inp.dy, sprint: inp.sprint, len: inp.len };
        lastMoveSentAt = now;
      }
    }
  }

  function updateNPCs(dt) {
    npcs.forEach(function (n) {
      if (n.speed === 0 && netMode !== 'online') return; // tutorial NPC stays put (offline)
      if (netMode === 'online') {
        // Cô Ba knocked down (onAccident sets downUntil): hold the fall
        // frame for the same 3 s the server holds her down, then walk on.
        if (n.isCoba && n.downUntil && Date.now() < n.downUntil) {
          updateCobaAnim(n, dt, 0, 0);
          return;
        }
        // server-driven: interpolate toward the server target (n.tx/n.ty,
        // set from state.npcs patches; guide target never moves)
        var tdx = (n.tx !== undefined ? n.tx : n.x) - n.x;
        var tdy = (n.ty !== undefined ? n.ty : n.y) - n.y;
        var td = Math.hypot(tdx, tdy);
        if (td > 1) {
          var k = Math.min(1, dt * 10);
          var movedX = tdx * k, movedY = tdy * k;
          n.x += movedX; n.y += movedY;
          n.container.position.set(n.x, n.y);
          n.container.zIndex = n.y; // y-sorted with the player / traffic
          // FLIP AUDIT (2026-11-25, dog streak): flip the inner FACE
          // container (a plain Container — mirroring it cannot change any
          // size), never the sprite itself and never with scale.x = +/-1 on
          // a width-sized sprite. Same rule as the player (updatePlayer)
          // and remote players (updateRemotePlayers, r.face).
          var faceO = n.face || n.container;
          // The cô ba v2 animator owns her flip (direction-aware); other
          // walkers keep the old mapping (front-view sprites are symmetric).
          if (!n.isCoba) {
            if (tdx < -0.5) faceO.scale.x = -1;
            else if (tdx > 0.5) faceO.scale.x = 1;
          }
          if (n.isCoba) updateCobaAnim(n, dt, movedX, movedY);
        } else if (n.isCoba) {
          updateCobaAnim(n, dt, 0, 0);
        }
        // Phase C: reacting to a nearby accident — face the spot for ~4 s
        // (the server already paused the walker; cô ba's flip stays owned
        // by her own animator).
        if (!n.isCoba && n.reactUntil && Date.now() < n.reactUntil) {
          var faceR = n.face || n.container;
          var rdx = (n.reactX !== undefined ? n.reactX : n.x) - n.x;
          if (rdx < -0.5) faceR.scale.x = -1;
          else if (rdx > 0.5) faceR.scale.x = 1;
        }
        return;
      }
      // Knocked down by a car (offline accident): stay down 3 s, then walk on.
      if (n.downUntil && Date.now() < n.downUntil) {
        if (n.isCoba) updateCobaAnim(n, dt, 0, 0);
        return;
      }
      var w = RoadNet.stepWalker(n.walker, dt, signalNow());
      var stepX = w.x - n.x;
      var stepY = w.y - n.y;
      n.x = w.x; n.y = w.y;
      n.container.position.set(n.x, n.y);
      n.container.zIndex = n.y; // y-sorted with the player / traffic
      // Flip the inner face container, not the outer container (see the
      // online branch above — same dog-streak audit).
      var faceW = n.face || n.container;
      // Same rule as the online branch above (cô ba's flip is owned by
      // her own animator).
      if (!n.isCoba) {
        if (stepX < -0.1) faceW.scale.x = -1;
        else if (stepX > 0.1) faceW.scale.x = 1;
      }
      // Phase C: reacting to a nearby accident (offline) — face the spot.
      if (!n.isCoba && n.reactUntil && Date.now() < n.reactUntil) {
        var rdxW = (n.reactX !== undefined ? n.reactX : n.x) - n.x;
        if (rdxW < -0.1) faceW.scale.x = -1;
        else if (rdxW > 0.1) faceW.scale.x = 1;
      }
      if (n.isCoba) updateCobaAnim(n, dt, stepX, stepY);
    });
  }

  // Phase C: offline daily schedule — same destination bias as the
  // server (_applySchedule). Re-applied when the game-clock period
  // changes (ticker hook below). Walkers only; the guide has no walker.
  var lastSchedulePeriod = null;
  function applyOfflineSchedule(period) {
    if (typeof M3 === 'undefined' || !M3.scheduleSpots) return;
    var spots = M3.scheduleSpots(period);
    npcs.forEach(function (n, idx) {
      if (!n.walker || n.isTutorial) return;
      var si = (typeof n.schedIdx === 'number') ? n.schedIdx : idx;
      if (period === 'night' && si % 2 === 0) {
        n.walker.bias = n.homePos || { x: n.x, y: n.y };
        n.walker.biasWeight = 0.85;
        n.walker.speed = 45; n.walker.pauseMult = 2;
      } else if (spots.length) {
        var s = spots[Math.floor(Math.random() * spots.length)];
        n.walker.bias = { x: s.x, y: s.y };
        n.walker.biasWeight = 0.7;
        n.walker.speed = 90; n.walker.pauseMult = 1;
      } else {
        n.walker.bias = null;
        n.walker.speed = 90; n.walker.pauseMult = 1;
      }
    });
  }

  function updateCamera() {
    var W = app.renderer.width, H = app.renderer.height;
    // M2 zoom: mobile portrait 1.6x, desktop 1.2x, user-adjustable 1.0x–2.2x.
    // screenToWorld / culling divide by this same `scale`, so hit-testing
    // and culling stay correct at any zoom.
    scale = zoom;
    world.scale.set(scale);
    var vw = MAP_W * scale, vh = MAP_H * scale;
    var cx = playerState.x * scale, cy = playerState.y * scale;
    var wx = W / 2 - cx, wy = H / 2 - cy;
    if (vw <= W) wx = (W - vw) / 2; else wx = Math.max(W - vw, Math.min(0, wx));
    if (vh <= H) wy = (H - vh) / 2; else wy = Math.max(H - vh, Math.min(0, wy));
    world.x = wx; world.y = wy;
  }

  function updateCulling() {
    var left = -world.x / scale, top = -world.y / scale;
    var right = left + app.renderer.width / scale, bottom = top + app.renderer.height / scale;
    var pad = 80;
    for (var i = 0; i < cullables.length; i++) {
      var c = cullables[i];
      c.obj.visible = !(c.x + c.w < left - pad || c.x > right + pad || c.y + c.h < top - pad || c.y > bottom + pad);
      // Ambulance: a victim riding inside stays hidden even in view.
      if (c.obj.userData && c.obj.userData.entry && c.obj.userData.entry.hiddenInAmb) c.obj.visible = false;
      // keep cull rect in sync for NPCs (they move)
      if (c.obj === player) continue;
    }
    // NPC cull rects follow their containers
    for (var j = 0; j < cullables.length; j++) {
      var cc = cullables[j];
      if (cc.obj && cc.obj.userData) {
        cc.x = cc.obj.userData.x - 20; cc.y = cc.obj.userData.y - 30;
      }
    }
    player.visible = !playerHiddenInAmb; // ambulance: a victim riding inside stays hidden
    radialMenu.visible = radialMenu.visible; // menu is world-space, stays with target
    bubble.visible = bubble.visible;
  }

  // ---------- M1: asset loading (async, per-file fallback) ----------
  async function loadTextures() {
    var keys = Object.keys(ASSET_FILES);
    for (var i = 0; i < keys.length; i++) {
      var k = keys[i];
      try { TEX[k] = await PIXI.Assets.load(ASSET_FILES[k]); }
      catch (e) { console.warn('[assets] failed to load ' + ASSET_FILES[k] + ', using M0 drawing:', e); TEX[k] = null; }
    }
  }

  // ---------- M1: remote players (humans + bots, online & offline) ----------
  function makeEntityBubble() {
    var b = new PIXI.Container();
    b.visible = false;
    b.position.set(0, -66);
    var bg = new PIXI.Graphics();
    bg.roundRect(-95, -58, 190, 48, 12).fill(0xffffff);
    bg.roundRect(-95, -58, 190, 48, 12).stroke({ width: 2, color: 0x333333 });
    bg.moveTo(-10, -10); bg.lineTo(10, -10); bg.lineTo(0, 2); bg.closePath().fill(0xffffff);
    b.addChild(bg);
    var t = text('', 15, 0x222222, false);
    t.anchor.set(0.5, 0.5);
    t.position.set(0, -34);
    t.style.wordWrap = true;
    t.style.wordWrapWidth = 170;
    b.addChild(t);
    return { container: b, text: t, timer: null };
  }

  function createRemotePlayer(p, opts) {
    opts = opts || {};
    // M2: remote players/bots are full-body characters, never circular badges.
    var container = makeFullBody(fullTexFor(p.avatar), p.name);
    container.position.set(p.x, p.y);
    var bub = makeEntityBubble();
    container.addChild(bub.container);
    world.addChild(container);
    var entry = {
      id: p.id, name: p.name, avatar: p.avatar || 'hero',
      container: container, face: (container.userData && container.userData.face) || container,
      label: (container.userData && container.userData.label) || null,
      bubble: bub.container, bubbleText: bub.text, bubbleTimer: null,
      rx: p.x, ry: p.y, tx: p.x, ty: p.y, x: p.x, y: p.y,
      isBot: !!opts.isBot, personaId: opts.personaId || null,
      isFainted: !!p.isFainted, lastBubbleText: '',
      wander: opts.wander || null, brain: opts.brain || null,
      nextProactiveAt: opts.nextProactiveAt || 0,
      vehicleId: p.vehicleId || '',
      job: p.job || 'unemployed'
    };
    // HUD COMPACTION: job label above the head for remote players whose job
    // the sync carries (online — the server Player schema has `job`).
    // Offline bots spawn without a job, so no label shows for them.
    if (p.job) setJobLabel(container, p.job);
    // Player action frames (2026-11-28): remotes whose base texture is the
    // hero sprite share the local player's walk/run/ride animation; other
    // avatars keep their own full-body sprite (playerAnim stays null).
    var rFace = entry.face;
    var rSpr = (rFace && rFace.children && rFace.children.length && rFace.children[0] instanceof PIXI.Sprite) ? rFace.children[0] : null;
    entry.playerAnim = (entry.avatar === 'hero' || entry.avatar === 'citizen')
      ? { spr: rSpr, face: rFace, animState: 'stand_front', animFrame: 0, animDist: 0, facing: 'front' } : null;
    container.userData = container.userData || {};
    container.userData.x = p.x; container.userData.y = p.y;
    // keep the entry itself reachable from the container for culling
    container.userData.entry = entry;
    remotePlayers[p.id] = entry;
    cullables.push({ obj: container, x: p.x - 20, y: p.y - 30, w: 40, h: 60 });
    return entry;
  }

  function removeRemotePlayer(id) {
    var entry = remotePlayers[id];
    if (!entry) return;
    if (entry.bubbleTimer) clearTimeout(entry.bubbleTimer);
    if (entry.container.parent) entry.container.parent.removeChild(entry.container);
    for (var i = cullables.length - 1; i >= 0; i--) {
      if (cullables[i].obj === entry.container) cullables.splice(i, 1);
    }
    delete remotePlayers[id];
  }

  function clearRemotePlayers() {
    Object.keys(remotePlayers).forEach(function (id) { removeRemotePlayer(id); });
    offlineBotsSpawned = false;
  }

  function showRemoteBubble(id, str, ms) {
    var entry = remotePlayers[id];
    if (!entry) return;
    entry.bubbleText.text = str;
    entry.bubble.visible = true;
    entry.lastBubbleText = str;
    if (entry.bubbleTimer) clearTimeout(entry.bubbleTimer);
    entry.bubbleTimer = setTimeout(function () { entry.bubble.visible = false; }, ms || 4000);
  }

  // Interpolate remote players between patches; offline bots wander locally.
  function updateRemotePlayers(dt) {
    var now = Date.now();
    Object.keys(remotePlayers).forEach(function (id) {
      var r = remotePlayers[id];
      var mdx = 0, mdy = 0; // displacement this tick (drives anim + flip)
      if (netMode === 'offline' && r.wander) {
        // local wander (same rules as M0 NPCs / server bots)
        var w = RoadNet.stepWalker(r.wander, dt, signalNow());
        mdx = w.x - r.rx; mdy = w.y - r.ry;
        r.rx = w.x; r.ry = w.y;
        // proactive chat: every 20-40 s, only when the player is within 600px
        if (now >= r.nextProactiveAt) {
          r.nextProactiveAt = now + 20000 + Math.random() * 20000;
          if (Math.hypot(r.rx - playerState.x, r.ry - playerState.y) <= 600) {
            var line = botPersonaLine(r.personaId);
            if (line) deliverChat({ fromId: r.id, fromName: r.name, channel: 'nearby', text: line, targetId: null, at: now });
          }
        }
      } else if (netMode === 'online') {
        var k = Math.min(1, dt * 10);
        var odx = r.tx - r.rx, ody = r.ty - r.ry;
        mdx = odx * k; mdy = ody * k;
        r.rx += mdx; r.ry += mdy;
      }
      // Player action frames v2 (2026-11-28): hero-avatar remotes share
      // the local player's direction-aware animation, driven by their
      // interpolated movement (speed separates walk 180 from sprint 300);
      // other avatars keep their own full-body sprite (r.playerAnim is
      // null). The remote's per-tick lerp step is jittery (same video bug
      // as cô ba) — smooth it for the FACING only (FACE_SMOOTH_TAU); the
      // distance that drives the feet still uses the raw displacement.
      if (r.playerAnim) {
        var rSpeed = dt > 0 ? Math.hypot(mdx, mdy) / dt : 0;
        if (!r.faceSm) r.faceSm = { x: 0, y: 0 };
        var ra = 1 - Math.exp(-dt / FACE_SMOOTH_TAU);
        r.faceSm.x += (mdx - r.faceSm.x) * ra;
        r.faceSm.y += (mdy - r.faceSm.y) * ra;
        var rState = playerAnimState(!!r.vehicleId, !!r.isFainted || !!r.waitingAmbulance, rSpeed > PLAYER_RUN_SPEED,
          Math.hypot(mdx, mdy) > 0.5, r.faceSm.x, r.faceSm.y, r.playerAnim.facing);
        updatePlayerAnim(r.playerAnim, dt, rState, Math.hypot(mdx, mdy), r.faceSm.x, r.faceSm.y);
      }
      // Flip is owned by the animator (updatePlayerAnim) now.
      r.x = r.rx; r.y = r.ry;
      if (r.container.userData) { r.container.userData.x = r.rx; r.container.userData.y = r.ry; }
      r.container.position.set(r.rx, r.ry);
      r.container.zIndex = r.ry; // y-sorted with the player / traffic
    });
  }

  // ---------- M1: offline bots (shared/botBrain.js, same rules as server) ----------
  function spawnOfflineBots() {
    if (offlineBotsSpawned) return;
    if (typeof BotBrain === 'undefined') { console.warn('[bots] BotBrain not loaded, offline bots disabled'); return; }
    BotBrain.PERSONAS.forEach(function (persona) {
      var near = randomOpenPoint();
      var home = { x: 2430, y: 2650 };
      var walker = RoadNet.createWalker(RoadNet.nearestPed(home.x + (near.x % 600) - 300, home.y + (near.y % 600) - 300),
        { speed: 45 + Math.random() * 30, home: home, radius: 900 });
      createRemotePlayer(
        { id: 'bot-' + persona.id, name: persona.name, x: walker.x, y: walker.y, avatar: persona.avatar, isFainted: false },
        {
          isBot: true, personaId: persona.id,
          wander: walker,
          brain: BotBrain.createBotState(persona.id),
          nextProactiveAt: Date.now() + 20000 + Math.random() * 20000
        }
      );
    });
    offlineBotsSpawned = true;
  }

  function botPersonaLine(personaId) {
    if (typeof BotBrain === 'undefined') return pick(TALK_LINES);
    var persona = null;
    BotBrain.PERSONAS.forEach(function (p) { if (p.id === personaId) persona = p; });
    if (!persona) return pick(TALK_LINES);
    var pool = persona.lines.filter(function (l) { return l !== (persona._lastLine || null); });
    var line = pool.length ? pick(pool) : pick(persona.lines);
    persona._lastLine = line;
    return line;
  }

  // M3 (§10.2): one random line from a walking NPC's persona (same
  // BotBrain personas the server uses — never the generic TALK_LINES).
  // Phase C (offline mirror of the server memory): the client keeps its
  // own per-NPC talk counts; the line comes from the tier pool, ~30% a
  // time-of-day greeting. The tier is shown in the talk bubble by the
  // caller (npc.talkTierName).
  function npcPersonaLine(npc) {
    if (typeof BotBrain === 'undefined' || !npc || !npc.personaId) return pick(TALK_LINES);
    var persona = null;
    BotBrain.PERSONAS.forEach(function (p) { if (p.id === npc.personaId) persona = p; });
    if (!persona) return pick(TALK_LINES);
    npc.talkCount = (npc.talkCount || 0) + 1;
    var tier = BotBrain.talkTier(npc.talkCount);
    var line = BotBrain.pickTalkLine(persona, tier, BotBrain.timePeriod(worldTime), npc.lastTalkLine);
    npc.lastTalkLine = line;
    npc.talkTier = tier;
    npc.talkTierName = BotBrain.talkTierName(tier);
    return line;
  }

  // M3 (§3.5): the 5-step tutorial quest from the guide NPC.
  var TUTORIAL_QUEST = [
    '1. Nói chuyện với NPC Hướng Dẫn — nhận 80.000đ vốn khởi nghiệp',
    '2. Mua 1 Bánh mì ở Cửa Hàng Tiện Lợi và ăn (+40 Độ no)',
    '3. Làm Shipper: nhận 1 đơn ở Kho Hàng và giao thành công',
    '4. Gửi 20.000đ vào Bank tại ATM',
    '5. Hoàn thành cả 4 bước — thưởng 30.000đ + danh hiệu "Công dân chính thức"'
  ];
  function showTutorialQuest(t) {
    showBubble(t.x, t.y, 'Chào Công Dân mới! Xem nhiệm vụ tân thủ trong khung chat nhé.', 4000);
    appendChatLog('', '', '— Nhiệm vụ tân thủ —', true);
    TUTORIAL_QUEST.forEach(function (step) { appendChatLog('', '', step, true); });
  }

  function findCalledBotId(text) {
    if (typeof BotBrain === 'undefined') return null;
    var norm = BotBrain.stripDiacritics(text);
    for (var i = 0; i < BotBrain.PERSONAS.length; i++) {
      var persona = BotBrain.PERSONAS[i];
      for (var j = 0; j < persona.callNames.length; j++) {
        if (norm.indexOf(persona.callNames[j]) !== -1) return 'bot-' + persona.id;
      }
    }
    return null;
  }

  // Offline bot replies to a local chat message (mirrors the server:
  // 1-3 s delay, at most one bot answers, prefers the bot called by name).
  function offlineBotReplies(channel, text, targetId) {
    if (typeof BotBrain === 'undefined') return;
    var candidates = [];
    Object.keys(remotePlayers).forEach(function (id) {
      var r = remotePlayers[id];
      if (!r.isBot) return;
      if (channel === 'nearby' && Math.hypot(r.rx - playerState.x, r.ry - playerState.y) > 600) return;
      candidates.push(r);
    });
    if (!candidates.length) return;
    var chosen = null;
    if (targetId && remotePlayers[targetId] && remotePlayers[targetId].isBot) {
      chosen = remotePlayers[targetId];
    } else {
      var called = findCalledBotId(text);
      if (called && remotePlayers[called]) chosen = remotePlayers[called];
      else chosen = candidates[Math.floor(Math.random() * candidates.length)];
    }
    if (!chosen) return;
    var delay = 1000 + Math.random() * 2000;
    setTimeout(function () {
      if (netMode !== 'offline' || !remotePlayers[chosen.id]) return;
      // Task C: 5 s per-bot cooldown (same as the server path).
      if (chosen.brain.lastSpokeAt && Date.now() - chosen.brain.lastSpokeAt < 5000) return;
      var reply = BotBrain.respond(chosen.personaId, text, playerState.name, chosen.brain);
      if (!reply) return; // bot stays silent sometimes, same as server
      deliverChat({ fromId: chosen.id, fromName: chosen.name, channel: channel, text: reply, targetId: targetId || null, at: Date.now() });
    }, delay);
  }

  // ---------- M1: chat DOM ----------
  function channelLabel(ch) {
    return ch === 'world' ? 'Thế giới' : ch === 'private' ? 'Riêng' : 'Gần';
  }

  function buildChat() {
    chatEls.panel = document.getElementById('chatPanel');
    chatEls.log = document.getElementById('chatLog');
    chatEls.input = document.getElementById('chatInput');
    chatEls.btn = document.getElementById('chatBtn');
    chatEls.status = document.getElementById('netStatus');
    if (!chatEls.panel || !chatEls.log || !chatEls.input) return;
    var tabs = chatEls.panel.querySelectorAll('#chatTabs button[data-channel]');
    tabs.forEach(function (tab) {
      tab.addEventListener('click', function () { setChatChannel(tab.getAttribute('data-channel')); });
    });
    var closeBtn = document.getElementById('chatClose');
    if (closeBtn) closeBtn.addEventListener('click', closeChat);
    if (chatEls.btn) chatEls.btn.addEventListener('click', function () { if (chatOpen) closeChat(); else openChat(); });
    var sendBtn = document.getElementById('chatSend');
    if (sendBtn) sendBtn.addEventListener('click', sendChatFromInput);
    chatEls.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); sendChatFromInput(); }
      else if (e.key === 'Escape') { e.preventDefault(); closeChat(); }
      e.stopPropagation();
    });
    chatEls.input.addEventListener('focus', function () { chatInputFocused = true; });
    chatEls.input.addEventListener('blur', function () { chatInputFocused = false; });
  }

  function openChat() {
    if (!chatEls.panel) return;
    chatOpen = true;
    chatEls.panel.classList.add('open');
    if (chatEls.input) chatEls.input.focus();
  }
  function closeChat() {
    chatOpen = false;
    if (chatEls.panel) chatEls.panel.classList.remove('open');
    if (chatEls.input) chatEls.input.blur();
  }

  function setChatChannel(ch) {
    chatChannel = ch;
    if (!chatEls.panel) return;
    var tabs = chatEls.panel.querySelectorAll('#chatTabs button[data-channel]');
    tabs.forEach(function (tab) {
      if (tab.getAttribute('data-channel') === ch) tab.classList.add('active');
      else tab.classList.remove('active');
    });
    if (chatEls.input) {
      chatEls.input.placeholder = ch === 'private' ? 'Nhắn riêng… (chọn người qua menu tròn)' : ch === 'world' ? 'Nhắn thế giới…' : 'Nhắn gần…';
    }
  }

  function appendChatLog(fromName, channel, text, isSys) {
    if (!chatEls.log) return;
    var div = document.createElement('div');
    div.className = 'line' + (isSys ? ' sys' : '');
    if (isSys) {
      div.textContent = text;
    } else {
      var color = channel === 'world' ? '#82cfff' : channel === 'private' ? '#f0a6ff' : '#a5e08a';
      var tag = document.createElement('span');
      tag.style.color = color;
      tag.textContent = '[' + channelLabel(channel) + '] ' + fromName + ': ';
      div.appendChild(tag);
      div.appendChild(document.createTextNode(text));
    }
    chatEls.log.appendChild(div);
    while (chatEls.log.children.length > 20) chatEls.log.removeChild(chatEls.log.firstChild);
    chatEls.log.scrollTop = chatEls.log.scrollHeight;
  }

  // Single delivery path for every chat message (online via server, offline
  // local): append to the log + show a bubble above the sender for 4 s.
  function deliverChat(msg) {
    if (!msg || !msg.text) return;
    appendChatLog(msg.fromName, msg.channel, msg.text, false);
    // Wave 1 item 4: remember the sender's last chat text for reports.
    if (msg.fromId) lastChatByPlayer[msg.fromId] = msg.text;
    var fromId = msg.fromId;
    if (fromId === 'local-1' || (mySessionId && fromId === mySessionId)) {
      if (msg.text !== lastSelfBubbleText) {
        lastSelfBubbleText = msg.text;
        showBubble(playerState.x, playerState.y, msg.text, 4000);
      }
    } else if (remotePlayers[fromId]) {
      showRemoteBubble(fromId, msg.text, 4000);
    }
  }

  function nearestRemotePlayerId() {
    var best = null, bestD = 600;
    Object.keys(remotePlayers).forEach(function (id) {
      var r = remotePlayers[id];
      var d = Math.hypot(r.rx - playerState.x, r.ry - playerState.y);
      if (d < bestD) { bestD = d; best = id; }
    });
    return best;
  }

  function sendChatFromInput() {
    if (!chatEls.input) return;
    var textVal = chatEls.input.value.trim();
    if (!textVal) return;
    if (textVal.length > 200) {
      appendChatLog('', '', 'Tin nhắn quá dài (tối đa 200 ký tự).', true);
      return;
    }
    // Lệnh đổi loại xe máy (/xe hoặc /xe <tên>)
    if (textVal.indexOf('/xe') === 0) {
      chatEls.input.value = '';
      var curIdx = MOTORBIKE_TYPES.indexOf(playerState.bikeType || 'scooter_red');
      var nextType = MOTORBIKE_TYPES[(curIdx + 1) % MOTORBIKE_TYPES.length];
      var arg = textVal.slice(3).trim();
      if (arg && MOTORBIKE_TYPES.indexOf(arg) >= 0) nextType = arg;
      playerState.bikeType = nextType;
      try { localStorage.setItem('dta_bike_type', nextType); } catch (e) {}
      var name = BIKE_NAMES[nextType] || nextType;
      appendChatLog('', '', '🏍 Đã đổi xe máy sang: ' + name + ' (Gõ /xe để đổi sang loại xe tiếp theo).', true);
      syncRideSprite();
      syncParkedVehicles();
      return;
    }
    var channel = chatChannel;
    var targetId = null;
    if (channel === 'private') {
      targetId = chatTargetId || nearestRemotePlayerId();
      if (!targetId) {
        appendChatLog('', '', 'Chưa chọn người để nhắn riêng — chạm vào một người chơi để mở menu.', true);
        return;
      }
    }
    chatEls.input.value = '';
    if (netMode === 'online' && typeof NetClient !== 'undefined' && NetClient.connected) {
      NetClient.sendChat(channel, textVal, targetId);
      // own message comes back via the server broadcast — no local echo
    } else {
      deliverChat({ fromId: 'local-1', fromName: playerState.name, channel: channel, text: textVal, targetId: targetId, at: Date.now() });
      offlineBotReplies(channel, textVal, targetId);
    }
    if (chatEls.input) chatEls.input.focus();
  }

  // ---------- M1: net integration ----------
  // ---------- TEST MODE (?test=1, 2026-11-25) ----------
  // Dev-only panel (#testPanel in index.html): free money, speed x2/x3,
  // full heal. OFF unless the URL has ?test=1 — no test UI otherwise.
  // Money + heal are OFFLINE-ONLY by design: online the server owns the
  // wallet and the stats, and there is no test endpoint on the server
  // (adding one would be a cheat vector). Speed is offline-only for the
  // same reason (the server enforces its own speed). The panel states
  // these limits in its note line; syncTestPanel re-checks netMode twice
  // a second (called from the FPS block) so the buttons follow a
  // connect/disconnect without a reload.
  function syncTestPanel() {
    var panel = document.getElementById('testPanel');
    if (!panel || !testMode) return;
    var online = netMode === 'online';
    var moneyBtn = document.getElementById('testMoney');
    var healBtn = document.getElementById('testHeal');
    var note = document.getElementById('testNote');
    if (moneyBtn) moneyBtn.disabled = online;
    if (healBtn) healBtn.disabled = online;
    var btns = panel.querySelectorAll('[data-speed]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].disabled = online;
      btns[i].classList.toggle('active', parseInt(btns[i].getAttribute('data-speed'), 10) === testSpeedMult);
    }
    if (note) note.textContent = online
      ? 'Đang ONLINE: tiền + hồi máu bị khóa (do server quản lý), tốc độ do server quyết định — các nút test không có tác dụng.'
      : 'Chỉ hoạt động offline. Tiền cộng vào ví local (localStorage). Tốc độ x2/x3 nhân tốc độ đi/chạy.';
  }
  function initTestMode() {
    try {
      var q = new URLSearchParams(window.location.search || '');
      testMode = q.get('test') === '1';
    } catch (e) { testMode = false; }
    var panel = document.getElementById('testPanel');
    if (!panel) return;
    if (!testMode) { panel.style.display = 'none'; return; }
    panel.style.display = 'block';
    var toggle = document.getElementById('testToggle');
    var body = document.getElementById('testBody');
    if (toggle && body) toggle.addEventListener('click', function () {
      var open = body.classList.toggle('open');
      toggle.textContent = open ? '🧪 TEST ▾' : '🧪 TEST ▸';
    });
    var moneyBtn = document.getElementById('testMoney');
    if (moneyBtn) moneyBtn.addEventListener('click', function () {
      if (netMode === 'online') return; // server owns the wallet online
      if (typeof Economy !== 'undefined' && Economy.grant) {
        Economy.grant(1000000, 'test_grant', { source: 'test_mode' });
        appendChatLog('', '', 'TEST: +1.000.000đ vào ví (test_grant).', true);
        sfx('coin');
      }
    });
    var healBtn = document.getElementById('testHeal');
    if (healBtn) healBtn.addEventListener('click', function () {
      if (netMode === 'online') return; // server owns the stats online
      playerState.hp = 100; playerState.hunger = 100; playerState.stamina = 100;
      if (playerState.isFainted) {
        playerState.isFainted = false; playerState.anim = 'idle'; faintInfo = null;
        vfx('unfaint', player);
      }
      appendChatLog('', '', 'TEST: HP/Đói/Thể lực đã hồi đầy 100.', true);
      sfx('heal');
    });
    var btns = panel.querySelectorAll('[data-speed]');
    for (var i = 0; i < btns.length; i++) {
      btns[i].addEventListener('click', function () {
        if (netMode === 'online') return;
        testSpeedMult = parseInt(this.getAttribute('data-speed'), 10) || 1;
        appendChatLog('', '', 'TEST: tốc độ di chuyển x' + testSpeedMult + ' (offline).', true);
        syncTestPanel();
      });
    }
    syncTestPanel();
  }

  // ---------- TEST MAILBOX giftcode (2026-11-29) ----------
  // A postbox in front of the bank/ATM (Economy.MAILBOX_POS). Near it, the
  // #mailboxBtn appears (updateContextButtons); tapping opens #mailboxPopup
  // to enter a giftcode. ONLINE the typed code is sent to the server
  // ('mailbox_code') and the server alone validates + grants — the client
  // never checks the code and never grants money while online. OFFLINE the
  // client owns the wallet (same as the ?test=1 panel), so the check +
  // grant happen locally in the offline branch below. The server's reply
  // arrives via onEconResult ('mailbox_code') and is shown in the popup.
  function initMailbox() {
    var btn = document.getElementById('mailboxBtn');
    var popup = document.getElementById('mailboxPopup');
    if (!btn || !popup) return;
    var input = document.getElementById('mailboxCodeInput');
    var submit = document.getElementById('mailboxCodeSubmit');
    var closeBtn = document.getElementById('mailboxClose');
    var msg = document.getElementById('mailboxMsg');
    var isOpen = function () { return popup.classList.contains('open'); };
    var setMsg = function (t, isErr) {
      if (!msg) return;
      msg.textContent = t || '';
      msg.style.color = isErr ? '#ff9a9a' : '#a5e08a';
    };
    var openPopup = function () {
      setMsg('', false);
      popup.classList.add('open');
      if (input) input.focus();
    };
    var closePopup = function () { popup.classList.remove('open'); };
    btn.addEventListener('click', function () {
      if (isOpen()) closePopup();
      else { openPopup(); sfx('click'); }
    });
    if (closeBtn) closeBtn.addEventListener('click', function () { closePopup(); sfx('click'); });
    var submitCode = function () {
      var code = input ? input.value.trim() : '';
      if (!code) { setMsg('Nhập mật mã trước đã.', true); return; }
      if (netMode === 'online') {
        // ONLINE: send the RAW typed code; the server validates + grants.
        // No client-side check, no local grant on this path.
        if (typeof NetClient !== 'undefined' && NetClient.sendEconomy) {
          NetClient.sendEconomy('mailbox_code', { code: code });
          setMsg('Đang kiểm tra mật mã…', false);
        } else { setMsg('Chưa kết nối máy chủ.', true); }
        return;
      }
      // OFFLINE ONLY: the client owns the wallet, so the check is local
      // (same design as the ?test=1 panel). Case-insensitive.
      if (code.toLowerCase() === 'giftcode2tr') {
        if (typeof Economy !== 'undefined' && Economy.grant) {
          Economy.grant(2000000, 'mailbox_code', { source: 'mailbox' });
          setMsg('Đã nhận 2.000.000đ từ hòm thư!', false);
          appendChatLog('', '', 'Hòm thư: đã nhận 2.000.000đ (giftcode).', true);
          sfx('coin');
          if (input) input.value = '';
        }
      } else {
        setMsg('Sai mật mã, thử lại nhé.', true);
        sfx('error');
      }
    };
    if (submit) submit.addEventListener('click', function () { sfx('click'); submitCode(); });
    if (input) input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); submitCode(); }
    });
    // Tap outside the popup (or the mailbox button) closes it; the tap
    // still reaches the game — no preventDefault here.
    document.addEventListener('pointerdown', function (e) {
      if (!isOpen()) return;
      var t = e.target;
      if (popup.contains(t) || t === btn) return;
      closePopup();
    });
    window.addEventListener('keydown', function (e) {
      if (e.code === 'Escape' && isOpen()) { e.preventDefault(); closePopup(); }
    });
  }

  function setNetStatus(t) {
    if (chatEls.status) chatEls.status.textContent = t;
  }
  function setStartStatus(t) {
    if (startOverlay && startOverlay.userData && startOverlay.userData.statusT) {
      startOverlay.userData.statusT.text = t;
    }
  }

  function serverUrlFromPage() {
    try {
      var q = new URLSearchParams(window.location.search);
      if (q.get('offline') === '1') return null;
      var s = q.get('server');
      if (s) return s;
    } catch (e) { /* URLSearchParams unsupported — fall through */ }
    var host = window.location.hostname || '';
    if (host === 'localhost' || host === '127.0.0.1' || host === '') return 'ws://localhost:2567';
    return 'wss://newlife.up.railway.app';
  }

  function goOffline(reason) {
    console.log('[net] offline mode:', reason);
    netMode = 'offline';
    setNetStatus('Offline — chơi đơn');
    setStartStatus('Offline — chơi đơn (không có máy chủ)');
    clearRemotePlayers();
    spawnOfflineBots();
    // Traffic: the server is gone — drop its vehicles, restart the local sim.
    switchTrafficToLocal();
  }

  function syncSelf(p) {
    // authoritative stats from the server
    playerState.hp = p.hp; playerState.hunger = p.hunger; playerState.stamina = p.stamina;
    playerState.cash = p.cash; playerState.bank = p.bank; playerState.isFainted = p.isFainted;
    // Bot 1+2: ambulance victim — lying, cannot move until dropped at
    // the hospital (updatePlayer freezes on this flag).
    playerState.waitingAmbulance = p.anim === 'waiting';
    // M4: vehicle / taxi / motel state from the server.
    if (p.vehicleId !== undefined) playerState.vehicleId = p.vehicleId || null;
    if (p.fuel !== undefined) playerState.fuel = p.fuel;
    if (p.durability !== undefined) playerState.durability = p.durability;
    if (p.passengerId !== undefined) playerState.passengerId = p.passengerId || null;
    if (p.roomExpiresAt !== undefined) playerState.roomExpiresAt = p.roomExpiresAt;
    // M3: job + active order (server-authoritative, §6 state lives in state).
    if (p.job) playerState.job = p.job;
    if (p.orderStatus === 'accepted') {
      playerState.order = {
        status: 'accepted', id: p.orderId, targetX: p.orderX, targetY: p.orderY,
        deadlineAt: p.orderDeadline, reward: p.orderReward,
        pickupName: p.orderPickupName || '', pickupX: p.orderPickupX || 0, pickupY: p.orderPickupY || 0,
      };
    } else playerState.order = null;
    // M3 (§3.2.3): track when fainting started — the faint panel counts
    // down from it and the hospital button enables after 10 s.
    // M4: the false->true edge is ALSO the online self-faint event. The
    // sound now comes from the server 'fainted' broadcast (onFainted,
    // the M3-gap fix); this edge plays it too as a fallback, throttled
    // to once per 3 s so a faint never plays twice.
    if (p.isFainted && !faintInfo) {
      faintInfo = { at: Date.now(), until: Date.now() + 60000 };
      playFaintSfx();
      vfx('faint', p.x, p.y, player);
    }
    if (!p.isFainted && faintInfo) { vfx('unfaint', player); faintInfo = null; }
    // reconcile predicted position: <300px lerp, >=300px snap. LAG FIX:
    // the old 24px snap turned every lag-induced server lag into a hard
    // rubber-band back to spawn; real teleports (hospital respawn, motel)
    // are all >300px so they still snap, small jitter just lerps.
    if (firstSelfSync) {
      playerState.x = p.x; playerState.y = p.y;
      if (player) player.position.set(p.x, p.y);
      firstSelfSync = false;
    } else {
      var d = Math.hypot(p.x - playerState.x, p.y - playerState.y);
      if (d >= 300) {
        playerState.x = p.x; playerState.y = p.y;
        if (player) player.position.set(p.x, p.y);
      } else if (d > 0.5) {
        playerState.x += (p.x - playerState.x) * 0.35;
        playerState.y += (p.y - playerState.y) * 0.35;
      }
    }
    if (p.chatBubble && p.chatBubbleUntil > Date.now() && p.chatBubble !== lastSelfBubbleText) {
      lastSelfBubbleText = p.chatBubble;
      showBubble(playerState.x, playerState.y, p.chatBubble, 4000);
    }
  }

  function syncRemotePlayer(p) {
    var entry = remotePlayers[p.id];
    if (!entry) {
      entry = createRemotePlayer(p, { isBot: p.id.indexOf('bot-') === 0, personaId: p.id.indexOf('bot-') === 0 ? p.id.slice(4) : null });
    } else {
      entry.tx = p.x; entry.ty = p.y;
      entry.isFainted = !!p.isFainted;
      if (p.vehicleId !== undefined) entry.vehicleId = p.vehicleId || '';
      // HUD COMPACTION: keep the remote job label in sync (online — the
      // server Player schema carries `job`; a job change re-shows the label,
      // 'unemployed' hides it).
      if (p.job !== undefined && p.job !== entry.job) {
        entry.job = p.job;
        setJobLabel(entry.container, p.job);
      }
      if (p.name && p.name !== entry.name) {
        entry.name = p.name;
        if (entry.label) entry.label.text = p.name;
      }
      if (p.chatBubble && p.chatBubbleUntil > Date.now() && p.chatBubble !== entry.lastBubbleText) {
        showRemoteBubble(p.id, p.chatBubble, 4000);
      }
    }
    // Bot 1+2: remote ambulance victim — lying pose (fall_front) while
    // waiting / riding (see the remote render below).
    entry.waitingAmbulance = p.anim === 'waiting';
    return entry;
  }

  function syncNpc(n) {
    // M4: NPC taxi customers (server-spawned while the room has < 4 real
    // players and a driver has "Nhận khách" on) get their own sprite so
    // the driver can see and drive to them. They are NOT in npcs[].
    if (n.type === 'taxi_customer') {
      syncTaxiCustomerSprite(n.id, n.x, n.y);
      var found = false;
      for (var i = 0; i < onlineTaxiCustomers.length; i++) {
        if (onlineTaxiCustomers[i].npcId === n.id) {
          onlineTaxiCustomers[i].x = n.x; onlineTaxiCustomers[i].y = n.y; found = true;
        }
      }
      if (!found) onlineTaxiCustomers.push({ npcId: n.id, x: n.x, y: n.y });
      onlineTaxi.customers = onlineTaxiCustomers;
      return;
    }
    // map server NPC ids onto the local M0 NPC objects
    var local = null;
    if (n.id === 'npc-guide') local = tutorialNpc ? tutorialNpc.userData : null;
    else if (n.id.indexOf('npc-walker-') === 0) {
      var idx = parseInt(n.id.slice('npc-walker-'.length), 10);
      if (!isNaN(idx) && npcs[idx]) local = npcs[idx];
    } else if (n.id === 'npc-coba') {
      // Cô Ba Sài Gòn (2026-11-28): mapped by id, never by npcs[] index —
      // she is npcs[11], after the 10 walkers and the guide.
      if (cobaNpc) local = cobaNpc;
    } else if (n.id.indexOf('animal-') === 0) {
      // Server-authoritative animals (2026-11-28): 'animal-dog-0' →
      // animals[0], 'animal-cat-0' → animals[dogs.length] (dogs are
      // spawned before cats on both sides).
      var parts = n.id.split('-');
      var aIdx = parseInt(parts[2], 10);
      if (parts[1] === 'cat') aIdx += (Colliders.ANIMALS && Colliders.ANIMALS.dogs ? Colliders.ANIMALS.dogs.length : 0);
      if (!isNaN(aIdx) && animals[aIdx]) local = animals[aIdx];
    }
    if (!local) return;
    if (local.tx === undefined || Math.hypot(n.x - local.x, n.y - local.y) > 200) {
      local.x = n.x; local.y = n.y; // first sync (or teleport): snap
      if (local.container) local.container.position.set(n.x, n.y);
    }
    local.tx = n.x; local.ty = n.y;
  }

  // M4: one sprite per taxi customer (NPC or offline local). Created on
  // demand, removed when the customer is picked up / despawns. Offline
  // customers come from Jobs.getTaxiCustomers(); online ones from syncNpc.
  function syncTaxiCustomerSprite(id, x, y) {
    if (!world) return;
    var spr = taxiSprites[id];
    if (!spr) {
      spr = makeFullBody(TEX.studentFull, 'Khách vãng lai');
      spr.position.set(x, y);
      world.addChild(spr);
      taxiSprites[id] = spr;
    }
    spr.position.set(x, y);
    spr.zIndex = y; // y-sorted with the player / traffic
  }
  function removeTaxiCustomerSprite(id) {
    var spr = taxiSprites[id];
    if (!spr) return;
    if (world) world.removeChild(spr);
    delete taxiSprites[id];
  }
  function updateTaxiCustomerSprites() {
    if (netMode === 'online') return; // online: syncNpc drives the sprites
    if (typeof Jobs === 'undefined' || !Jobs.getTaxiCustomers) return;
    var seen = {};
    Jobs.getTaxiCustomers().forEach(function (c) {
      seen[c.id] = true;
      syncTaxiCustomerSprite(c.id, c.x, c.y);
    });
    Object.keys(taxiSprites).forEach(function (id) {
      if (!seen[id]) removeTaxiCustomerSprite(id);
    });
  }

  function initNet() {
    setNetStatus('Đang kết nối…');
    setStartStatus('Đang kiểm tra máy chủ…');
    var url = serverUrlFromPage();
    if (!url) { goOffline('no-server-configured'); return; }
    if (typeof NetClient === 'undefined' || !NetClient.available) { goOffline('no-colyseus-lib'); return; }
    var selfId = function () { return NetClient.sessionId; };
    NetClient.hooks = {
      onPlayerAdded: function (p) {
        if (p.id === selfId()) return;
        syncRemotePlayer(p);
      },
      onPlayerChanged: function (p) {
        if (p.id === selfId()) { syncSelf(p); return; }
        syncRemotePlayer(p);
      },
      onPlayerRemoved: function (id) {
        if (id === selfId()) return;
        removeRemotePlayer(id);
      },
      onNpcAdded: function (n) { syncNpc(n); },
      onNpcChanged: function (n) { syncNpc(n); },
      onVehicleAdded: function (v) { syncTraffic(v); },
      onVehicleChanged: function (v) { syncTraffic(v); },
      onVehicleRemoved: function (id) { removeTraffic(id); },
      // Traffic accident (2026-11-28): the server already applied the
      // penalty (teleport + 30% cash + 10 HP for the player; 3 s down for
      // NPCs) — the client only makes it visible: VFX + SFX + chat + bubble.
      onAccident: function (msg) {
        if (!msg) return;
        if (msg.lethal) {
          // Hit at HP <= 10: a normal faint, not the accident penalty —
          // the faint flow (50% cash, 60 s) takes over; the message says so.
          appendChatLog('', '', '🚑 ' + msg.name + ' bị xe đâm khi máu đã thấp — ngất xỉu!', true);
          if (msg.playerId === mySessionId) { playFaintSfx(); vfx('faint', msg.x, msg.y, player); }
          return;
        }
        if (msg.playerId) {
          if (msg.playerId === mySessionId) {
            playFaintSfx();
            vfx('faint', msg.x, msg.y, player);
            // Bot 1+2: no instant teleport any more — the ambulance drives
            // from the hospital gate and brings the victim back. Same
            // penalty as before (30% cash, 10 HP, no fee).
            appendChatLog('', '', '🚑 Bạn bị xe đâm! Xe cứu thương đang đến đưa bạn về Bệnh viện — mất ' +
              (msg.lost || 0).toLocaleString('vi-VN') + 'đ (30% tiền mặt) và 10 HP' +
              (msg.vehicleLeft ? ' — xe của bạn để lại chỗ tai nạn.' : '.'), true);
            showBubble(playerState.x, playerState.y, 'Đau quá! Bị xe đâm rồi…', 4000);
          } else {
            appendChatLog('', '', '🚑 ' + msg.name + ' bị xe đâm, xe cứu thương đang đến!', true);
            if (remotePlayers[msg.playerId]) showRemoteBubble(msg.playerId, 'Đau quá! Bị xe đâm rồi…', 4000);
            var rp = remotePlayers[msg.playerId];
            if (rp) vfx('faint', rp.rx, rp.ry);
          }
          // Bot 1+2: spawn the ambulance sprite (drives gate -> victim).
          if (msg.waiting) makeAmbulanceSprite(msg.playerId, msg.x, msg.y);
          return;
        }
        if (msg.npcId) {
          appendChatLog('', '', '🚑 ' + msg.name + ' bị xe đâm, ngã xuống đường!', true);
          vfx('faint', msg.x, msg.y);
          showBubble(msg.x, msg.y, '💫', 2500);
          // Cô Ba falls visually for the same 3 s the server holds her down
          // (see updateNPCs online branch); other walkers have no fall
          // frames, so only she gets the local down state.
          if (msg.npcId === 'npc-coba' && cobaNpc) cobaNpc.downUntil = Date.now() + 3000;
        }
      },
      // Bot 1+2: ambulance run phases — the sprite drives gate -> victim
      // (spawned by onAccident), then rides back with the victim.
      onAmbulance: function (msg) {
        if (!msg || !msg.victimId) return;
        var amb = ambulances[msg.victimId];
        if (msg.phase === 'picked_up') {
          // Victim rides INSIDE from here — hide their container (the
          // lying victim used to render next to / dragged by the van).
          setVictimHidden(msg.victimId, true);
          if (amb) {
            amb.phase = 'toHospital';
            amb.waypoints = (typeof RoadNet !== 'undefined' && RoadNet.findRoadPath)
              ? RoadNet.findRoadPath(amb.x, amb.y, AMB_GATE_X, AMB_GATE_Y) : [{ x: AMB_GATE_X, y: AMB_GATE_Y }];
            amb.wp = 0;
          }
        } else if (msg.phase === 'arrived') {
          removeAmbulanceSprite(msg.victimId);
          setVictimHidden(msg.victimId, false);
          if (msg.victimId === mySessionId) {
            // Unfaint fix (2026-11-28): onAccident dims the victim with
            // vfx('faint') but the ambulance path never restored it — the
            // faint-panel restore needs faintInfo, which the accident path
            // never sets (isFainted stays false). Without this the sprite
            // stayed grey/dim (alpha 0.7) after delivery until the player
            // toggled VFX off (clearAll -> restoreDim).
            vfx('unfaint', player);
            appendChatLog('', '', '🚑 Xe cứu thương đã đưa bạn về Bệnh viện. Bạn có thể đi lại rồi!', true);
            showBubble(playerState.x, playerState.y, 'Cảm ơn bác tài!', 3000);
          }
        } else if (msg.phase === 'cancelled') {
          removeAmbulanceSprite(msg.victimId);
          setVictimHidden(msg.victimId, false);
          // Same restore when the run is cancelled (doctor revive already
          // unfaints via onRevived; this covers the other cancel paths).
          // Skip while actually fainted — the faint flow owns the dim then.
          if (msg.victimId === mySessionId && !playerState.isFainted) vfx('unfaint', player);
        }
      },
      // Phase C: accident reactions — nearby walkers pause (server-side),
      // face the accident spot for ~4 s (updateNPCs reads reactUntil)
      // and show their reaction line. Cô Ba gets bubble + pause only:
      // her flip stays owned by her own animator.
      onNpcReact: function (msg) {
        if (!msg || !msg.npcs || !msg.npcs.length) return;
        msg.npcs.forEach(function (r) {
          var n = null;
          for (var i = 0; i < npcs.length; i++) {
            if (npcs[i].id === r.npcId) { n = npcs[i]; break; }
          }
          if (!n) return;
          showBubble(n.x, n.y, r.line, 4000);
          n.reactUntil = Date.now() + 4000;
          n.reactX = msg.x; n.reactY = msg.y;
        });
      },
      onNpcRemoved: function (id) {
        // M4: a picked-up / despawned taxi customer loses its sprite.
        if (taxiSprites[id]) {
          removeTaxiCustomerSprite(id);
          onlineTaxiCustomers = onlineTaxiCustomers.filter(function (c) { return c.npcId !== id; });
          onlineTaxi.customers = onlineTaxiCustomers;
        }
      },
      onChatMessage: function (msg) { deliverChat(msg); },
      onChatError: function (err) {
        appendChatLog('', '', 'Không gửi được tin nhắn: ' + (err && err.error ? err.error : 'lỗi không rõ'), true);
      },
      // Wave 1 item 4: server ack for a report — confirm in the chat log.
      onReportResult: function (msg) {
        if (msg && msg.ok) appendChatLog('', '', 'Đã gửi báo cáo lên máy chủ.', true);
      },
      onInteractError: function (err) {
        var msg = (err && err.error === 'TOO_FAR') ? 'Quá xa để cấp cứu (cần ≤ 120px).'
          : (err && err.error === 'INVALID_TARGET') ? 'Không cấp cứu được người này.'
          : (err && err.error === 'TOO_EARLY') ? 'Nút "Về Bệnh viện" chỉ mở sau 10s ngất — chờ bác sĩ tới cứu đã.'
          : 'Hành động chưa có trong M1.';
        appendChatLog('', '', msg, true);
        showBubble(playerState.x, playerState.y, msg, 3000);
      },
      onRevived: function (msg) {
        var text = msg.byName + ' đã hồi sinh một công dân.';
        if (msg.bonusHp > 0) text += ' (cấp cứu theo nhịp xuất sắc: +' + msg.bonusHp + ' HP, tổng ' + msg.hp + ' HP)';
        if (msg.reward > 0) text += ' (thưởng ' + Math.floor(msg.reward).toLocaleString('vi-VN') + 'đ)';
        else if (msg.reason && msg.reason !== 'OK') text += ' (không thưởng: ' + msg.reason + ')';
        appendChatLog('', '', text, true);
        // Sound only when I am the reviver or the revived (local feedback).
        if (msg.targetId === mySessionId || msg.byId === mySessionId) sfx('revive');
        // VFX twin: green sparkles + ring at the revived player.
        if (msg.targetId === mySessionId) { vfx('revive', playerState.x, playerState.y); vfx('unfaint', player); }
        else if (msg.targetId && remotePlayers[msg.targetId]) {
          var rp = remotePlayers[msg.targetId];
          vfx('revive', rp.rx, rp.ry);
        }
        if (msg.targetId && remotePlayers[msg.targetId]) {
          showRemoteBubble(msg.targetId, 'Cảm ơn ' + msg.byName + '!', 4000);
        }
      },
      // M3: job/shipper results from the server.
      onJobResult: function (msg) {
        if (!msg) return;
        if (msg.type === 'job') {
          if (msg.ok) {
            playerState.job = msg.job;
            appendChatLog('', '', 'Đã chọn nghề: ' + (JOB_LABELS[msg.job] || msg.job) + '.', true);
            sfx('jobPick');
          } else {
            var why = msg.error === 'ACTIVE_ORDER' ? 'Đang có đơn Shipper — giao xong / hủy rồi mới đổi nghề.'
              : msg.error === 'ACTIVE_RIDE' ? 'Đang chở khách Taxi — trả khách xong rồi mới đổi nghề.'
              : 'Không đổi được nghề: ' + (msg.error || 'lỗi không rõ');
            appendChatLog('', '', why, true);
          }
          if (typeof Jobs !== 'undefined' && Jobs.render) Jobs.render();
          return;
        }
        if (msg.type === 'shipper') {
          if (msg.ok && msg.action === 'complete') {
            appendChatLog('', '', 'Giao hàng thành công! +' +
              Math.floor(msg.reward).toLocaleString('vi-VN') + 'đ.', true);
            sfx('deliver');
            vfx('deliver', playerState.x, playerState.y, '+' + Math.floor(msg.reward).toLocaleString('vi-VN') + 'đ');
            vfx('clearPath');
            if (typeof msg.cash === 'number') playerState.cash = msg.cash;
            if (typeof msg.bank === 'number') playerState.bank = msg.bank;
          } else if (msg.ok && msg.action === 'accept' && msg.order) {
            appendChatLog('', '', 'Đã nhận đơn: lấy hàng ở ' + (msg.order.pickupName || 'Kho Hàng Trung Tâm') +
              ', giao tới ' + (msg.order.poiName || 'điểm giao') +
              ' — hạn ' + msg.order.secondsLeft + 's, thưởng ' +
              Math.floor(msg.order.reward).toLocaleString('vi-VN') + 'đ. Mũi tên vàng chỉ đường!', true);
            sfx('accept');
            vfx('acceptPath', msg.order.targetX, msg.order.targetY);
          } else if (msg.ok && msg.action === 'cancel') {
            appendChatLog('', '', 'Đã hủy đơn — chờ 10s mới nhận đơn mới.', true);
            sfx('click');
            vfx('clearPath');
          } else if (!msg.ok) {
            var errMsg = msg.error === 'ALREADY_PROCESSED' ? 'Đơn này đã giao xong rồi (chống trùng).'
              : msg.error === 'TOO_FAR' ? 'Chưa tới nơi — tới Kho Hàng Trung Tâm hoặc cửa hàng (Cửa Hàng Tiện Lợi, Nhà Trọ, Chợ, Quán Cà Phê) để nhận đơn, tới đúng điểm giao (trong 80px) để giao hàng.'
              : msg.error === 'NOT_SHIPPER' ? 'Bạn chưa chọn nghề Shipper — bấm nút NGHỀ trước.'
              : msg.error === 'ALREADY_HAVE_ORDER' ? 'Bạn đang có 1 đơn rồi.'
              : msg.error === 'COOLDOWN' ? 'Vừa hủy đơn, chờ ' + (msg.retryAfterSec || 10) + 's nữa.'
              : msg.error === 'EXPIRED' ? 'Đơn đã hết hạn — không thưởng, nhận đơn mới được rồi.'
              : msg.error === 'FAILED' ? 'Đơn FAILED (bạn ngất giữa đường) — không thưởng.'
              : msg.error === 'FAINTED' ? 'Bạn đang ngất, không làm đơn được.'
              : msg.error === 'ORDER_TAKEN' ? 'Đơn này vừa có người nhận — thử nhận đơn khác.'
              : 'Shipper lỗi: ' + (msg.error || 'không rõ');
            appendChatLog('', '', errMsg, true);
            if (msg.error === 'EXPIRED' || msg.error === 'FAILED') sfx('expire');
            else sfx('error');
            vfx('clearPath');
          }
          if (typeof Jobs !== 'undefined' && Jobs.render) Jobs.render();
          return;
        }
        if (msg.type === 'hospital' && msg.ok) {
          if (typeof msg.cash === 'number') playerState.cash = msg.cash;
          if (typeof msg.bank === 'number') playerState.bank = msg.bank;
          appendChatLog('', '', 'Bạn đã về Bệnh viện (50 HP).', true);
          sfx('hospital');
          vfx('revive', playerState.x, playerState.y);
          vfx('unfaint', player);
        }
      },
      // M3 (§10.2): NPC talk reply — bubble at the NPC + quest in chat log.
      onNpcTalk: function (msg) {
        if (!msg) return;
        sfx('talk');
        vfx('talk', msg.x, msg.y);
        if (msg.isGuide && msg.quest) {
          showBubble(msg.x, msg.y, 'Chào Công Dân mới! Xem nhiệm vụ tân thủ trong khung chat nhé.', 4000);
          appendChatLog('', '', '— Nhiệm vụ tân thủ —', true);
          msg.quest.forEach(function (step) { appendChatLog('', '', step, true); });
        } else {
          // Phase C: player memory — show the relationship tier in the
          // talk bubble (e.g. "Thân thiết: Bạn bè").
          var tierText = msg.tierName ? '\nThân thiết: ' + msg.tierName : '';
          showBubble(msg.x, msg.y, msg.text + tierText, 4000);
        }
      },
      // M3 (§3.4.3): someone fainted — doctors get the alert (minimap + log).
      onFaintAlert: function (msg) {
        if (!msg) return;
        sfx('alert');
        faintAlerts.push({ x: msg.x, y: msg.y, until: Date.now() + 60000 });
        appendChatLog('', '', 'Có người ngất xỉu: ' + msg.name + ' tại (' +
          Math.round(msg.x) + ', ' + Math.round(msg.y) + ') — Bác sĩ tới cứu ngay!', true);
      },
      // M4: explicit 'fainted' broadcast — THE fix for the known M3 gap
      // (online self-faint played no sound). Self-faint -> faint SFX +
      // chat line; other players' faints are silent for me (doctors
      // already get faint_alert). Throttled in playFaintSfx (once / 3 s)
      // because the state patch also fires the same edge.
      onFainted: function (msg) {
        if (!msg) return;
        if (msg.playerId === mySessionId) {
          playFaintSfx();
          appendChatLog('', '', 'Bạn đã ngất xỉu! Mất 50% tiền mặt. Gọi bác sĩ trong chat, hoặc bấm "Về Bệnh viện" sau 10s.', true);
        }
      },
      // M4: vehicle results (buy / mount / dismount / refuel / repair /
      // status / out_of_fuel / worn_out).
      onVehicleResult: function (msg) {
        if (!msg) return;
        if (typeof msg.cash === 'number') playerState.cash = msg.cash;
        if (typeof msg.bank === 'number') playerState.bank = msg.bank;
        if (!msg.ok) {
          // Failed vehicle actions used to vanish silently (mount TOO_FAR
          // / ALREADY_RIDING showed nothing) — the player could not tell
          // why mounting did nothing. (Bug 2026-11-29.)
          var em = {
            TOO_FAR: 'Xe đang đỗ ở chỗ khác — tới gần chỗ đỗ (vòng xanh) rồi bấm lại.',
            ALREADY_RIDING: 'M đang ngồi trên xe khác rồi — xuống xe trước đã.',
            NO_VEHICLE: 'M chưa có xe này — mua ở Showroom trước.',
            ALREADY_OWNED: 'M đã có xe này rồi.',
            FAINTED: 'M đang ngất — không lên xe được.',
            INSUFFICIENT_FUNDS: 'Không đủ tiền mua xe.',
            BAD_VEHICLE: 'Xe không hợp lệ.'
          }[msg.error] || ('Không lên xe được' + (msg.error ? ' (' + msg.error + ')' : '') + '.');
          appendChatLog('', '', em, true);
          return;
        }
        if (msg.ok && msg.action === 'status' && msg.vehicles) {
          onlineVehicles = {
            riding: msg.riding || '',
            bicycle: msg.vehicles.bicycle || { owned: false },
            motorbike: msg.vehicles.motorbike || { owned: false },
          };
          if (typeof Economy !== 'undefined' && Economy.setOnlineVehicles) Economy.setOnlineVehicles(onlineVehicles);
        } else if (msg.ok && msg.action === 'buy') {
          var bought = msg.vehicleId === 'motorbike' ? 'xe máy' : 'xe đạp';
          var buyMsg = 'Đã mua ' + bought + ' (' + Math.floor(msg.price).toLocaleString('vi-VN') + 'đ). Xe đang đỗ ở Showroom — tới gần rồi bấm Lên xe (phím E).';
          appendChatLog('', '', buyMsg, true);
          if (typeof Economy !== 'undefined' && Economy.showOnlineFeedback) Economy.showOnlineFeedback('shop', buyMsg, false);
          sfx('deliver');
          if (typeof NetClient !== 'undefined' && NetClient.sendVehicle) NetClient.sendVehicle('status', {});
        } else if (msg.ok && msg.action === 'mount') {
          onlineVehicles.riding = msg.vehicleId || '';
          if (typeof Economy !== 'undefined' && Economy.setOnlineVehicles) Economy.setOnlineVehicles(onlineVehicles);
          appendChatLog('', '', 'Đã lên ' + (msg.vehicleId === 'motorbike' ? 'xe máy (324 px/s)' : 'xe đạp (234 px/s)') + '.', true);
          sfx('accept');
          if (typeof NetClient !== 'undefined' && NetClient.sendVehicle) NetClient.sendVehicle('status', {});
        } else if (msg.ok && msg.action === 'dismount') {
          onlineVehicles.riding = '';
          if (typeof Economy !== 'undefined' && Economy.setOnlineVehicles) Economy.setOnlineVehicles(onlineVehicles);
          appendChatLog('', '', 'Đã xuống xe — xe đỗ tại chỗ này.', true);
          sfx('click');
          if (typeof NetClient !== 'undefined' && NetClient.sendVehicle) NetClient.sendVehicle('status', {});
        } else if (msg.ok && msg.action === 'refuel') {
          var fuelMsg = 'Đã đổ đầy bình xăng (đi được 8.000 px).';
          appendChatLog('', '', fuelMsg, true);
          if (typeof Economy !== 'undefined' && Economy.showOnlineFeedback) Economy.showOnlineFeedback('shop', fuelMsg, false);
          sfx('deliver');
          if (typeof NetClient !== 'undefined' && NetClient.sendVehicle) NetClient.sendVehicle('status', {});
        } else if (msg.ok && msg.action === 'repair') {
          var repMsg = 'Đã sửa xe đạp — độ bền 100%.';
          appendChatLog('', '', repMsg, true);
          if (typeof Economy !== 'undefined' && Economy.showOnlineFeedback) Economy.showOnlineFeedback('shop', repMsg, false);
          sfx('deliver');
          if (typeof NetClient !== 'undefined' && NetClient.sendVehicle) NetClient.sendVehicle('status', {});
        } else if (msg.ok && (msg.action === 'out_of_fuel' || msg.action === 'worn_out')) {
          appendChatLog('', '', msg.message || 'Xe không chạy được nữa.', true);
          sfx('expire');
          if (typeof NetClient !== 'undefined' && NetClient.sendVehicle) NetClient.sendVehicle('status', {});
        } else if (!msg.ok) {
          var why = msg.error === 'TOO_FAR' && msg.x !== undefined
            ? 'Xe đang đỗ ở (' + Math.round(msg.x) + ', ' + Math.round(msg.y) + ') — tới gần trong 80 px rồi lên xe.'
            : (typeof Jobs !== 'undefined' && Jobs.jobErrText ? Jobs.jobErrText(msg) : 'Xe lỗi: ' + (msg.error || 'không rõ'));
          appendChatLog('', '', why, true);
          if (typeof Economy !== 'undefined' && Economy.showOnlineFeedback) Economy.showOnlineFeedback('shop', why, true);
          sfx('error');
        }
        if (typeof Economy !== 'undefined' && Economy.renderShop) Economy.renderShop();
        if (typeof Jobs !== 'undefined' && Jobs.render) Jobs.render();
      },
      // M4: taxi results (toggle / invite / accept / pickup / dropoff /
      // status / ride_ended).
      onTaxiResult: function (msg) {
        if (!msg) return;
        if (msg.action === 'toggle' && msg.ok) {
          onlineTaxi.taxiMode = !!msg.taxiMode;
          appendChatLog('', '', msg.taxiMode ? 'Đã bật "Nhận khách" — khách vãng lai sẽ xuất hiện ở các ngã tư.' : 'Đã tắt "Nhận khách".', true);
        } else if (msg.action === 'invited' && msg.ok) {
          onlineTaxi.invitedBy = msg.driverId;
          appendChatLog('', '', msg.driverName + ' mời bạn lên xe ôm — mở bảng NGHỀ rồi bấm "Lên xe" để đồng ý (30s).', true);
          sfx('alert');
        } else if (msg.action === 'accept' && msg.ok) {
          onlineTaxi.invitedBy = null;
          appendChatLog('', '', 'Bạn đang ngồi sau xe ' + msg.driverName + ' — bấm "Trả khách" trong bảng NGHỀ để xuống (tính cước theo quãng đường).', true);
          sfx('accept');
        } else if (msg.action === 'pickup' && msg.ok) {
          onlineTaxi.ride = { kind: 'npc', passengerId: msg.npcId, poiName: msg.poiName, destX: msg.destX, destY: msg.destY, distancePx: 0 };
          appendChatLog('', '', 'Đã đón khách — chở tới ' + (msg.poiName || 'điểm đến') + '. Cước 1.000đ/100 px, tối thiểu 5.000đ.', true);
          sfx('accept');
        } else if (msg.action === 'dropoff' && msg.ok) {
          onlineTaxi.ride = null;
          if (typeof msg.cash === 'number') playerState.cash = msg.cash;
          appendChatLog('', '', 'Trả khách xong! Cước ' + Math.floor(msg.fare).toLocaleString('vi-VN') + 'đ' +
            (msg.nightBonus ? ' + phụ cấp đêm ' + Math.floor(msg.nightBonus).toLocaleString('vi-VN') + 'đ' : '') +
            ' = +' + Math.floor(msg.received).toLocaleString('vi-VN') + 'đ.', true);
          sfx('deliver');
          vfx('deliver', playerState.x, playerState.y, '+' + Math.floor(msg.received).toLocaleString('vi-VN') + 'đ');
        } else if (msg.action === 'status' && msg.ok) {
          onlineTaxi.taxiMode = !!msg.taxiMode;
          onlineTaxi.ride = msg.ride || null;
          onlineTaxiCustomers = (msg.customers || []).map(function (c) { return { npcId: c.npcId, x: c.x, y: c.y }; });
          onlineTaxi.customers = onlineTaxiCustomers;
          if (msg.invitedBy) onlineTaxi.invitedBy = msg.invitedBy;
        } else if (!msg.ok) {
          if (msg.error === 'PASSENGER_LEFT' || msg.error === 'DRIVER_LEFT') {
            onlineTaxi.ride = null;
            appendChatLog('', '', msg.error === 'PASSENGER_LEFT' ? 'Khách đã xuống xe giữa đường — chuyến xe kết thúc (không tính cước).' : 'Tài xế đã rời đi — chuyến xe kết thúc.', true);
          } else if (msg.error !== 'DECLINED') {
            appendChatLog('', '', typeof Jobs !== 'undefined' && Jobs.jobErrText ? Jobs.jobErrText(msg) : 'Taxi lỗi: ' + (msg.error || 'không rõ'), true);
            sfx('error');
          }
        }
        if (typeof Jobs !== 'undefined') {
          if (Jobs.setOnlineTaxi) Jobs.setOnlineTaxi(onlineTaxi);
          else if (Jobs.render) Jobs.render();
        }
      },
      // M4: motel results (rent / renew / chest_put / chest_take / status).
      onMotelResult: function (msg) {
        if (!msg) return;
        if (typeof msg.cash === 'number') playerState.cash = msg.cash;
        if (typeof msg.bank === 'number') playerState.bank = msg.bank;
        if (msg.inventory && typeof Economy !== 'undefined' && Economy.setOnlineInventory) {
          Economy.setOnlineInventory(msg.inventory);
        }
        if (msg.ok && (msg.action === 'rent' || msg.action === 'renew')) {
          appendChatLog('', '', (msg.action === 'rent' ? 'Đã thuê phòng trọ 50.000đ / 24h' : 'Đã gia hạn phòng trọ') +
            ' — hết hạn ' + new Date(msg.expiresAt).toLocaleString('vi-VN') + '. Điểm hồi sinh của bạn là phòng trọ.', true);
          sfx('deliver');
          if (typeof Economy !== 'undefined' && Economy.setOnlineMotelStatus) {
            Economy.setOnlineMotelStatus({ expiresAt: msg.expiresAt, chestState: 'active' });
          }
        } else if (msg.ok && msg.action === 'status') {
          if (typeof Economy !== 'undefined' && Economy.setOnlineMotelStatus) {
            Economy.setOnlineMotelStatus({ expiresAt: msg.expiresAt, chestState: msg.chestState, chest: msg.chest || {} });
          }
        } else if (msg.ok && (msg.action === 'chest_put' || msg.action === 'chest_take')) {
          if (typeof Economy !== 'undefined' && Economy.setOnlineMotelStatus) {
            Economy.setOnlineMotelStatus({ chest: msg.chest || {} });
          }
          sfx('click');
        } else if (!msg.ok) {
          appendChatLog('', '', typeof Jobs !== 'undefined' && Jobs.jobErrText ? Jobs.jobErrText(msg) : 'Nhà trọ lỗi: ' + (msg.error || 'không rõ'), true);
          sfx('error');
        }
        if (typeof Economy !== 'undefined' && Economy.renderMotel) Economy.renderMotel();
        if (typeof Economy !== 'undefined' && Economy.renderShop) Economy.renderShop();
      },
      onServerNow: function (ms) {
        if (ms) serverClockOffset = ms - Date.now();
      },
      onWorldTime: function (minutes) {
        if (netMode !== 'online') return;
        // midnight wrap on the server also starts a new game day; the
        // 1200/240 guard keeps a server restart (back to 08:00 = 480)
        // from counting as a new day.
        if (worldTime > 1200 && minutes < 240) worldDay++;
        worldTime = minutes;
      },
      // M2/M5: server economy results (sync / starter_grant / shop_buy / atm_transfer /
      // use_item). Server is authoritative for cash/bank when online.
      onEconResult: function (msg) {
        if (!msg) return;
        if (typeof msg.cash === 'number') playerState.cash = msg.cash;
        if (typeof msg.bank === 'number') playerState.bank = msg.bank;
        if (msg.inventory && typeof Economy !== 'undefined' && Economy.setOnlineInventory) {
          Economy.setOnlineInventory(msg.inventory);
        }
        if (typeof msg.dayUsed === 'number' && typeof Economy !== 'undefined' && Economy.setOnlineAtmDayUsed) {
          Economy.setOnlineAtmDayUsed(msg.dayUsed);
        }
        if (msg.type === 'sync') {
          if (typeof Economy !== 'undefined') {
            if (Economy.renderShop) Economy.renderShop();
            if (Economy.renderAtm) Economy.renderAtm();
          }
          return;
        }
        if (msg.ok) {
          if (msg.type === 'shop_buy') {
            var itemName = (typeof Economy !== 'undefined' && Economy.ITEMS && Economy.ITEMS[msg.item_id])
              ? Economy.ITEMS[msg.item_id].name : msg.item_id;
            var buyTxt = 'Đã mua ' + itemName + ' (' + Math.floor(msg.total || 0).toLocaleString('vi-VN') + 'đ). Còn ' + Math.floor(playerState.cash).toLocaleString('vi-VN') + 'đ.';
            if (typeof Economy !== 'undefined' && Economy.showOnlineFeedback) Economy.showOnlineFeedback('shop', buyTxt, false);
            sfx('click');
          } else if (msg.type === 'use_item') {
            if (typeof msg.hunger === 'number') playerState.hunger = msg.hunger;
            if (typeof msg.stamina === 'number') playerState.stamina = msg.stamina;
            var useName = (typeof Economy !== 'undefined' && Economy.ITEMS && Economy.ITEMS[msg.item_id])
              ? Economy.ITEMS[msg.item_id].name : 'vật phẩm';
            var useTxt = 'Đã dùng ' + useName + '! Độ no ' + Math.floor(playerState.hunger) + ', Thể lực ' + Math.floor(playerState.stamina) + '.';
            if (typeof Economy !== 'undefined' && Economy.showOnlineFeedback) Economy.showOnlineFeedback('shop', useTxt, false);
            sfx('click');
          } else if (msg.type === 'shop_sell') {
            // Wave 1 item 5 (SRS §5.4): server sold at 80% of base price.
            var sellName = (typeof Economy !== 'undefined' && Economy.ITEMS && Economy.ITEMS[msg.item_id])
              ? Economy.ITEMS[msg.item_id].name : msg.item_id;
            var sellTxt = 'Đã bán ' + sellName + ' (+' + Math.floor(msg.total || 0).toLocaleString('vi-VN') + 'đ). Còn ' + Math.floor(playerState.cash).toLocaleString('vi-VN') + 'đ.';
            if (typeof Economy !== 'undefined' && Economy.showOnlineFeedback) Economy.showOnlineFeedback('shop', sellTxt, false);
            sfx('coin');
          } else if (msg.type === 'atm_transfer') {
            var atmTxt = (msg.action === 'deposit' ? 'Đã gửi ' : 'Đã rút ') + Math.floor(msg.amount || 0).toLocaleString('vi-VN') + 'đ.';
            if (typeof Economy !== 'undefined' && Economy.showOnlineFeedback) Economy.showOnlineFeedback('atm', atmTxt, false);
            sfx('click');
          } else if (msg.type === 'mailbox_code') {
            // TEST MAILBOX giftcode: server validated the code + granted 2M.
            var mbTxt = 'Hòm thư: đã nhận 2.000.000đ (giftcode)!';
            var mbMsgEl = document.getElementById('mailboxMsg');
            if (mbMsgEl) { mbMsgEl.textContent = mbTxt; mbMsgEl.style.color = '#a5e08a'; }
            var mbInput = document.getElementById('mailboxCodeInput');
            if (mbInput) mbInput.value = '';
            appendChatLog('', '', mbTxt, true);
            sfx('coin');
          }
        } else {
          if (msg.type === 'mailbox_code') {
            // TEST MAILBOX giftcode: server rejected the code (or the send
            // was rate-limited / a retry). Shown in the popup + chat, never
            // in the shop/ATM panel.
            var mbErr = msg.error === 'WRONG_CODE' ? 'Sai mật mã, thử lại nhé.'
              : msg.error === 'RATE_LIMITED' ? 'Gửi quá nhanh, chờ một chút rồi thử lại.'
              : msg.error === 'ALREADY_PROCESSED' ? 'Mật mã này vừa được xử lý rồi.'
              : 'Lỗi: ' + (msg.error || 'không rõ');
            var mbErrEl = document.getElementById('mailboxMsg');
            if (mbErrEl) { mbErrEl.textContent = mbErr; mbErrEl.style.color = '#ff9a9a'; }
            appendChatLog('', '', 'Hòm thư: ' + mbErr, true);
            sfx('error');
          } else if (msg.error !== 'ALREADY_GRANTED') {
            var errMsg = (typeof Economy !== 'undefined' && Economy.errText) ? Economy.errText(msg) : ('Lỗi: ' + (msg.error || 'không rõ'));
            if (typeof Economy !== 'undefined' && Economy.showOnlineFeedback) {
              Economy.showOnlineFeedback(msg.type === 'atm_transfer' ? 'atm' : 'shop', errMsg, true);
            }
            appendChatLog('', '', errMsg, true);
            sfx('error');
          }
        }
        if (typeof Economy !== 'undefined') {
          if (Economy.renderShop) Economy.renderShop();
          if (Economy.renderAtm) Economy.renderAtm();
        }
      },
      onSnapshot: function (snap) {
        if (netMode !== 'online') return;
        var seen = {};
        snap.players.forEach(function (p) {
          seen[p.id] = true;
          if (p.id === selfId()) syncSelf(p);
          else syncRemotePlayer(p);
        });
        Object.keys(remotePlayers).forEach(function (id) {
          if (!seen[id]) removeRemotePlayer(id);
        });
        snap.npcs.forEach(function (n) { syncNpc(n); });
        // Traffic (2026-11-28): the snapshot sweep is the safety net for
        // state.vehicles patches (syncTraffic is idempotent).
        if (snap.vehicles) snap.vehicles.forEach(function (v) { syncTraffic(v); });
        var humans = 0;
        snap.players.forEach(function (p) { if (p.id.indexOf('bot-') !== 0) humans += 1; });
        if (humans !== lastHumanCount) {
          lastHumanCount = humans;
          setNetStatus('Online: ' + humans + ' người');
          setStartStatus('Online — ' + humans + ' người trong thành phố');
        }
      },
      onDisconnected: function () {
        netMode = 'reconnecting';
        setNetStatus('Đang kết nối lại…');
        setStartStatus('Mất kết nối — đang kết nối lại…');
      },
      onReconnected: function () {
        netMode = 'online';
        mySessionId = NetClient.sessionId;
        firstSelfSync = true;
        setNetStatus('Online…');
        setStartStatus('Online — đã kết nối lại');
        // Traffic: the server drives the cars now — stop the local sim.
        switchTrafficToServer();
        // VEHICLES FIX (2026-11-25): re-ask the owned-vehicle status so a
        // returning player's parked bike renders after a reconnect.
        if (typeof NetClient.sendEconomy === 'function') NetClient.sendEconomy('econ_sync', {});
        // LAG FIX: if the session was NOT resumed (fresh-join fallback),
        // the guest's new session starts at 0đ — re-ask the starter
        // grant. Idempotent: the server answers ALREADY_GRANTED when the
        // session already received it, so a truly resumed session never
        // double-pays.
        if (typeof NetClient.sendEconomy === 'function') NetClient.sendEconomy('starter_grant', {});
        if (typeof NetClient.sendVehicle === 'function') NetClient.sendVehicle('status', {});
        if (typeof NetClient.sendMotel === 'function') NetClient.sendMotel('status', {});
      },
      onReconnectFailed: function () {
        goOffline('reconnect-timeout-30s');
      }
    };
    function httpUrlFromWs(wsUrl) {
      return String(wsUrl || '').replace(/^wss:\/\//i, 'https://').replace(/^ws:\/\//i, 'http://').replace(/\/+$/, '');
    }
    function fetchServerConfig(wsUrl) {
      var ctrl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
      var timer = ctrl ? setTimeout(function () { try { ctrl.abort(); } catch (e) {} }, 8000) : null;
      return fetch(httpUrlFromWs(wsUrl) + '/config', ctrl ? { signal: ctrl.signal } : {})
        .then(function (r) { return r.ok ? r.json() : null; })
        .catch(function () { return null; })
        .finally(function () { if (timer) clearTimeout(timer); });
    }
    function displayNameFromUser(user, fallback) {
      var meta = (user && user.user_metadata) || {};
      var raw = meta.display_name || meta.full_name || meta.name || (user && user.email ? user.email.split('@')[0] : '');
      return String(raw || '').trim().slice(0, 24) || fallback;
    }
    function updateAuthChip() {
      var chip = document.getElementById('authChip');
      var txt = document.getElementById('authChipText');
      var btn = document.getElementById('authChipBtn');
      if (!chip || !txt || !btn) return;
      if (started || !authSb) { chip.style.display = 'none'; return; }
      chip.style.display = 'flex';
      if (authSession && authSession.user) {
        var label = authSession.user.email || displayNameFromUser(authSession.user, 'Đã đăng nhập');
        txt.textContent = 'TK: ' + label;
        btn.textContent = 'Đăng xuất';
      } else {
        txt.textContent = 'Chế độ Khách (chưa lưu)';
        btn.textContent = 'Đăng nhập';
      }
    }
    function connectAndJoin(joinOpts) {
      NetClient.connect(url).then(function (res) {
        if (!res.ok) { goOffline(res.reason); return null; }
        return NetClient.joinRoom('city', joinOpts);
      }).then(function (res) {
        if (!res) return; // already offline
        if (!res.ok) { goOffline(res.reason); return; }
        mySessionId = res.sessionId;
        netMode = 'online';
        firstSelfSync = true;
        setNetStatus('Online…');
        setStartStatus(authSession ? 'Online — đã đăng nhập & lưu tiến trình' : 'Online — chế độ Khách');
        updateAuthChip();
        // Traffic: the server drives the cars now — stop the local sim.
        switchTrafficToServer();
        if (typeof NetClient.sendEconomy === 'function') {
          NetClient.sendEconomy('econ_sync', {});
          NetClient.sendEconomy('starter_grant', {});
        }
        // VEHICLES FIX (2026-11-25): ask for the owned-vehicle status too —
        // otherwise a returning player never sees their parked bike online.
        if (typeof NetClient.sendEconomy === 'function') NetClient.sendEconomy('econ_sync', {});
        if (typeof NetClient.sendVehicle === 'function') NetClient.sendVehicle('status', {});
        if (typeof NetClient.sendMotel === 'function') NetClient.sendMotel('status', {});
      }).catch(function (err) {
        console.warn('[net] init failed:', err);
        goOffline('error');
      });
    }
    function openAuthModal() {
      var modal = document.getElementById('authModal');
      if (modal) modal.classList.add('open');
    }
    function closeAuthModal() {
      var modal = document.getElementById('authModal');
      if (modal) modal.classList.remove('open');
    }
    function setAuthMsg(msg, isOk) {
      var el = document.getElementById('authMsg');
      if (!el) return;
      el.textContent = msg || '';
      el.style.color = isOk ? '#a5e08a' : '#ff9a9a';
    }
    function joinWithSession(session) {
      authSession = session;
      myName = displayNameFromUser(session.user, myName);
      playerState.name = myName;
      closeAuthModal();
      updateAuthChip();
      connectAndJoin({ accessToken: session.access_token, name: myName, avatar: 'hero' });
    }
    function parseOAuthCallbackError() {
      try {
        var q = new URLSearchParams(window.location.search || '');
        var h = new URLSearchParams(String(window.location.hash || '').replace(/^#/, ''));
        return h.get('error_description') || q.get('error_description') || h.get('error') || q.get('error') || '';
      } catch (e) { return ''; }
    }
    function cleanOAuthUrl() {
      try {
        var hasAuthHash = /access_token=|refresh_token=|error_description=|error=/.test(window.location.hash || '');
        var q = new URLSearchParams(window.location.search || '');
        var hadCode = q.has('code') || q.has('error') || q.has('error_description');
        if (!hasAuthHash && !hadCode) return;
        q.delete('code'); q.delete('error'); q.delete('error_description');
        var qs = q.toString();
        window.history.replaceState(null, '', window.location.pathname + (qs ? '?' + qs : ''));
      } catch (e) { /* ignore */ }
    }
    function wireAuthUi() {
      var googleBtn = document.getElementById('authGoogle');
      var loginBtn = document.getElementById('authLogin');
      var signupBtn = document.getElementById('authSignup');
      var guestBtn = document.getElementById('authGuest');
      var chipBtn = document.getElementById('authChipBtn');
      var nameEl = document.getElementById('authName');
      var emailEl = document.getElementById('authEmail');
      var passEl = document.getElementById('authPass');
      if (chipBtn) chipBtn.addEventListener('click', function () {
        if (!authSb) return;
        if (authSession) {
          authSb.auth.signOut().then(function () {
            authSession = null;
            if (typeof NetClient !== 'undefined' && NetClient.leave) NetClient.leave();
            updateAuthChip();
            setAuthMsg('');
            openAuthModal();
          });
        } else {
          setAuthMsg('');
          openAuthModal();
        }
      });
      if (googleBtn) googleBtn.addEventListener('click', function () {
        if (!authSb) return;
        googleBtn.disabled = true;
        setAuthMsg('Đang chuyển sang Google…', true);
        var redirectTo = window.location.origin + window.location.pathname + window.location.search;
        authSb.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: redirectTo }
        }).then(function (r) {
          if (r && r.error) {
            googleBtn.disabled = false;
            var msg = r.error.message || 'Không mở được đăng nhập Google.';
            if (/not enabled|unsupported provider/i.test(msg)) {
              msg = 'Chưa bật đăng nhập Google trên Supabase (Authentication → Providers → Google).';
            }
            setAuthMsg(msg);
          }
        }).catch(function (err) {
          googleBtn.disabled = false;
          setAuthMsg((err && err.message) || 'Lỗi đăng nhập Google.');
        });
      });
      if (guestBtn) guestBtn.addEventListener('click', function () {
        closeAuthModal();
        authSession = null;
        updateAuthChip();
        connectAndJoin({ name: myName, avatar: 'hero' });
      });
      if (loginBtn) loginBtn.addEventListener('click', function () {
        if (!authSb) return;
        var email = emailEl ? emailEl.value.trim() : '';
        var password = passEl ? passEl.value : '';
        if (!email || !password) { setAuthMsg('Nhập đầy đủ Email và Mật khẩu.'); return; }
        loginBtn.disabled = true; setAuthMsg('Đang đăng nhập…', true);
        authSb.auth.signInWithPassword({ email: email, password: password }).then(function (r) {
          loginBtn.disabled = false;
          if (r.error || !r.data || !r.data.session) {
            setAuthMsg((r.error && r.error.message) || 'Đăng nhập thất bại.');
            return;
          }
          joinWithSession(r.data.session);
        }).catch(function (err) {
          loginBtn.disabled = false;
          setAuthMsg((err && err.message) || 'Lỗi đăng nhập.');
        });
      });
      if (signupBtn) signupBtn.addEventListener('click', function () {
        if (!authSb) return;
        var email = emailEl ? emailEl.value.trim() : '';
        var password = passEl ? passEl.value : '';
        var nick = (nameEl ? nameEl.value.trim() : '') || (email.split('@')[0] || 'CongDan');
        if (!email || password.length < 6) { setAuthMsg('Nhập Email hợp lệ và mật khẩu từ 6 ký tự.'); return; }
        signupBtn.disabled = true; setAuthMsg('Đang đăng ký…', true);
        var redirectTo = window.location.origin + window.location.pathname + window.location.search;
        authSb.auth.signUp({
          email: email, password: password,
          options: {
            data: { display_name: nick.slice(0, 24) },
            emailRedirectTo: redirectTo
          }
        }).then(function (r) {
          signupBtn.disabled = false;
          if (r.error) { setAuthMsg(r.error.message || 'Đăng ký thất bại.'); return; }
          if (r.data && r.data.session) {
            joinWithSession(r.data.session);
          } else {
            setAuthMsg('Đăng ký thành công! Hãy kiểm tra email xác nhận (hoặc tắt Confirm Email trên Supabase) rồi bấm Đăng nhập.', true);
          }
        }).catch(function (err) {
          signupBtn.disabled = false;
          setAuthMsg((err && err.message) || 'Lỗi đăng ký.');
        });
      });
    }

    wireAuthUi();
    var oauthErr = parseOAuthCallbackError();
    fetchServerConfig(url).then(function (cfg) {
      var sbUrl = (cfg && cfg.supabaseUrl) || window.SUPABASE_URL || null;
      var sbKey = (cfg && cfg.supabasePublishableKey) || window.SUPABASE_ANON_KEY || null;
      if (sbUrl && sbKey && typeof window.supabase !== 'undefined' && window.supabase.createClient) {
        try {
          authSb = window.supabase.createClient(sbUrl, sbKey);
        } catch (e) { authSb = null; }
      }
      if (!authSb) {
        connectAndJoin({ name: myName, avatar: 'hero' });
        return null;
      }
      return authSb.auth.getSession().then(function (res) {
        cleanOAuthUrl();
        authSession = (res && res.data && res.data.session) ? res.data.session : null;
        updateAuthChip();
        if (authSession && authSession.access_token) {
          joinWithSession(authSession);
        } else {
          setNetStatus('Chờ đăng nhập…');
          setStartStatus('Đăng nhập để lưu tiến trình, hoặc chơi Khách');
          if (oauthErr) setAuthMsg(oauthErr);
          openAuthModal();
        }
      });
    }).catch(function () {
      connectAndJoin({ name: myName, avatar: 'hero' });
    });
  }

  // ---------- boot ----------
  async function boot() {
    if (typeof PIXI === 'undefined') return;
    app = new PIXI.Application();
    await app.init({
      resizeTo: window,
      backgroundColor: 0x1a2b1a,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2)
    });
    document.body.appendChild(app.canvas);
    app.canvas.addEventListener('contextmenu', function (e) { e.preventDefault(); });

    // M1: identity + textures before building the world (badges need textures)
    myName = 'CongDan-' + Math.random().toString(36).slice(2, 6);
    playerState.name = myName;
    await loadTextures();
    window.TEX = TEX;

    // M2: economy first — starter grant (once) + local wallet load, before
    // the HUD reads playerState.cash. Falls back to the old 80.000đ only if
    // the economy module fails to load at all.
    try {
      if (typeof Economy !== 'undefined') Economy.init(playerState, function () { return worldTime; });
      else playerState.cash = 80000;
    } catch (e) { console.warn('[economy] init failed, fallback cash 80000:', e); playerState.cash = 80000; }

    buildWorld();
    buildNightOverlay();
    buildHUD();
    buildStart();
    buildChat();
    // Rename+VFX: init the Pixi VFX layer on the world built above (lamp
    // glow pools need lampGlows from buildWorld; the fxLayer must exist
    // before the ticker starts). Safe wrapper — VFX never crashes boot.
    try {
      if (typeof DTA_VFX !== 'undefined' && DTA_VFX.init) DTA_VFX.init({ world: world, lamps: lampGlows });
    } catch (e) { console.warn('[vfx] init failed:', e); }
    // M3: job panel + offline Shipper engine (jobs.js) and the faint panel.
    try {
      if (typeof Jobs !== 'undefined') {
        Jobs.init({
          state: playerState,
          isOnline: function () { return netMode === 'online'; },
          sendShipper: function (action, extra) {
            if (typeof NetClient !== 'undefined' && NetClient.sendShipper) NetClient.sendShipper(action, extra);
          },
          sendJob: function (job) {
            if (typeof NetClient !== 'undefined' && NetClient.sendJob) NetClient.sendJob(job);
          },
          // M4: vehicles / taxi / doctor revive mini-game (online).
          sendVehicle: function (action, extra) {
            if (typeof NetClient !== 'undefined' && NetClient.sendVehicle) NetClient.sendVehicle(action, extra);
          },
          sendTaxi: function (action, extra) {
            if (typeof NetClient !== 'undefined' && NetClient.sendTaxi) NetClient.sendTaxi(action, extra);
          },
          sendRevive: function (targetId, pct) {
            if (typeof NetClient !== 'undefined' && NetClient.sendInteract) NetClient.sendInteract(targetId, 'revive', { minigamePct: pct });
          },
          getOnlineVehicle: function () { return onlineVehicles; },
          getTaxiCustomers: function () { return onlineTaxiCustomers; },
          getWorldTime: function () { return worldTime; },
          sys: function (msg) { appendChatLog('', '', msg, true); },
          economy: (typeof Economy !== 'undefined') ? Economy : null
        });
      }
    } catch (e) { console.warn('[jobs] init failed:', e); }
    // TEST MODE (?test=1): dev panel for free money / speed / heal.
    // Hidden entirely unless the URL has ?test=1.
    try { initTestMode(); } catch (e) { console.warn('[test] init failed:', e); }
    try { initMailbox(); } catch (e) { console.warn('[mailbox] init failed:', e); }
    faintPanelEl = document.getElementById('faintPanel');
    faintTextEl = document.getElementById('faintText');
    hospitalBtnEl = document.getElementById('hospitalBtn');
    if (hospitalBtnEl) hospitalBtnEl.addEventListener('click', function () {
      if (!playerState.isFainted) return;
      sfx('click');
      if (netMode === 'online' && typeof NetClient !== 'undefined' && NetClient.connected) {
        NetClient.sendInteract(null, 'hospital');
      } else {
        offlineHospitalRevive('button');
      }
    });
    // HUD rework (2026-11-28): the settings gear (⚙️) is the single entry
    // point for the 3 toggles — Hiệu ứng (VFX, 'dta_vfx'), Nhạc nền (music,
    // 'dta_music'), Âm thanh (SFX, 'dta_sfx'). Each checkbox toggles its
    // setting immediately and persists it; the ticks reflect the saved
    // settings whenever the window opens. VFX off runs the existing
    // DTA_VFX.toggle() path (clearAll -> restoreDim); music on starts
    // playback (the tap is a user gesture); music off stops it. A missing
    // module disables its checkbox instead of breaking the window.
    (function () {
      var b = document.getElementById('gearBtn');
      var popup = document.getElementById('settingsPopup');
      if (!b || !popup) return;
      var vfxChk = document.getElementById('vfxChk');
      var musicChk = document.getElementById('musicChk');
      var sfxChk = document.getElementById('sfxChk');
      var closeBtn = document.getElementById('settingsClose');
      var syncPopup = function () {
        if (vfxChk) {
          vfxChk.disabled = (typeof DTA_VFX === 'undefined');
          vfxChk.checked = (typeof DTA_VFX !== 'undefined') && DTA_VFX.enabled;
        }
        if (musicChk) {
          musicChk.disabled = (typeof DTA_MUSIC === 'undefined');
          musicChk.checked = (typeof DTA_MUSIC !== 'undefined') && DTA_MUSIC.enabled;
        }
        if (sfxChk) {
          sfxChk.disabled = (typeof DTA_SFX === 'undefined');
          sfxChk.checked = (typeof DTA_SFX !== 'undefined') && DTA_SFX.enabled;
        }
      };
      var isOpen = function () { return popup.classList.contains('open'); };
      var openPopup = function () { syncPopup(); popup.classList.add('open'); };
      var closePopup = function () { popup.classList.remove('open'); };
      b.addEventListener('click', function () {
        if (isOpen()) closePopup();
        else { openPopup(); if (typeof DTA_SFX !== 'undefined' && DTA_SFX.enabled) sfx('click'); }
      });
      if (closeBtn) closeBtn.addEventListener('click', function () { closePopup(); sfx('click'); });
      if (vfxChk) vfxChk.addEventListener('change', function () {
        if (typeof DTA_VFX === 'undefined') return;
        if (vfxChk.checked !== DTA_VFX.enabled) DTA_VFX.toggle();
        if (vfxChk.checked) sfx('click');
      });
      if (musicChk) musicChk.addEventListener('change', function () {
        if (typeof DTA_MUSIC === 'undefined') return;
        DTA_MUSIC.setEnabled(musicChk.checked);
        if (musicChk.checked) sfx('click');
      });
      if (sfxChk) sfxChk.addEventListener('change', function () {
        if (typeof DTA_SFX === 'undefined') return;
        if (sfxChk.checked !== DTA_SFX.enabled) DTA_SFX.toggle();
        if (sfxChk.checked) sfx('click');
      });
      // Tap outside the popup (or the gear button) closes it; the tap
      // still reaches the game — no preventDefault here.
      document.addEventListener('pointerdown', function (e) {
        if (!isOpen()) return;
        var t = e.target;
        if (popup.contains(t) || t === b) return;
        closePopup();
      });
      // Esc closes the settings window first (the chat Esc handler runs separately).
      window.addEventListener('keydown', function (e) {
        if (e.code === 'Escape' && isOpen()) { e.preventDefault(); closePopup(); }
      });
    })();
    // HUD rework (2026-11-28): run/walk toggle — the #runBtn pill next to
    // the joystick. Tap once = run mode, tap again = walk mode. Same run
    // state as Shift (readInput: wantSprint = Shift || runToggleOn), so
    // speed (300 vs 180), stamina drain and the run animation are exactly
    // the current sprint's. Session-only, see runToggleOn.
    (function () {
      var b = document.getElementById('runBtn');
      if (!b) return;
      var sync = function () {
        b.textContent = runToggleOn ? '🏃 Chạy' : '🚶 Đi bộ';
        b.classList.toggle('running', runToggleOn);
      };
      b.addEventListener('click', function () {
        runToggleOn = !runToggleOn;
        sync();
        sfx('click');
      });
      sync();
    })();
    // HUD rework (2026-11-28): contextual job action button — runs the
    // action Jobs.contextAction() describes (Nhận / Giao / Đón khách /
    // Trả khách). The panel buttons remain as the in-panel fallback; both
    // call the same Jobs actions, so there is one flow, two entry points.
    (function () {
      var b = document.getElementById('jobActionBtn');
      if (!b) return;
      b.addEventListener('click', function () {
        if (typeof Jobs === 'undefined' || !Jobs.contextAction || !Jobs.doContextAction) return;
        var ja = Jobs.contextAction();
        if (!ja) return;
        sfx('click');
        Jobs.doContextAction(ja.kind);
      });
    })();
    // VEHICLES FIX (2026-11-25): contextual LÊN XE / XUỐNG XE button —
    // same mount/dismount path as the E key (Jobs handles online + offline).
    (function () {
      var b = document.getElementById('rideBtn');
      if (!b) return;
      b.addEventListener('click', function () {
        if (typeof Jobs === 'undefined') return;
        if (currentRidingId()) Jobs.dismountCurrent();
        else Jobs.mountNearest();
        sfx('click');
      });
    })();
    initNet(); // async, non-blocking: online if a server answers, else offline

    window.addEventListener('keydown', function (e) {
      // typing in any DOM input (chat, auth, ATM) must not move the character
      var activeTag = document.activeElement && document.activeElement.tagName;
      if (chatInputFocused || activeTag === 'INPUT' || activeTag === 'TEXTAREA') return;
      // Esc closes the chat panel from anywhere
      if (e.code === 'Escape' && chatOpen) { e.preventDefault(); closeChat(); return; }
      // Enter opens the chat (or focuses it when already open)
      if (e.code === 'Enter' && started) {
        e.preventDefault();
        if (chatOpen) { if (chatEls.input) chatEls.input.focus(); }
        else openChat();
        return;
      }
      // M4 (§8.1): E mounts / dismounts the nearest owned vehicle.
      if (e.code === 'KeyE' && started && !e.repeat) {
        if (typeof Jobs !== 'undefined') {
          if (playerState.vehicleId) Jobs.dismountCurrent();
          else Jobs.mountNearest();
        }
        return;
      }
      keys[e.code] = true;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].indexOf(e.code) >= 0) e.preventDefault();
    });
    window.addEventListener('keyup', function (e) { keys[e.code] = false; });
    window.addEventListener('pointerup', function (e) { clearLongPress(); if (joy.active) endJoy(); handleTap(e); });
    window.addEventListener('pointermove', function (e) {
      if (joy.active) updateJoy(e);
      if (longPressPos && Math.hypot(e.clientX - longPressPos.sx, e.clientY - longPressPos.sy) > 14) clearLongPress();
      if (tapDown && Math.hypot(e.clientX - tapDown.sx, e.clientY - tapDown.sy) > 14) tapDown = null;
    });
    window.addEventListener('resize', function () { updateCamera(); layoutHUD(); });

    // pinch-to-zoom (touch): two fingers on the world, camera stays on player
    window.addEventListener('pointerdown', function (e) {
      if (e.pointerType !== 'touch' || chatOpen) return;
      pinchPointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      var ids = Object.keys(pinchPointers);
      if (ids.length === 2 && !joy.active) {
        pinchActive = true;
        var a = pinchPointers[ids[0]], b = pinchPointers[ids[1]];
        pinchStartDist = Math.hypot(a.x - b.x, a.y - b.y);
        pinchStartZoom = zoom;
        clearLongPress();
      }
    });
    window.addEventListener('pointermove', function (e) {
      if (!pinchPointers[e.pointerId]) return;
      pinchPointers[e.pointerId] = { x: e.clientX, y: e.clientY };
      if (pinchActive) {
        var ids = Object.keys(pinchPointers);
        if (ids.length >= 2) {
          var a = pinchPointers[ids[0]], b = pinchPointers[ids[1]];
          var d = Math.hypot(a.x - b.x, a.y - b.y);
          if (d > 0 && pinchStartDist > 0) setZoom(pinchStartZoom * d / pinchStartDist);
        }
      }
    });
    var pinchEnd = function (e) {
      delete pinchPointers[e.pointerId];
      if (Object.keys(pinchPointers).length < 2) pinchActive = false;
    };
    window.addEventListener('pointerup', pinchEnd);
    window.addEventListener('pointercancel', pinchEnd);

    updateCamera();
    layoutHUD();
    updateHUD();
    drawMinimap();

    app.ticker.add(function (ticker) {
      var dt = Math.min(0.05, ticker.deltaMS / 1000);
      fpsCount++;
      fpsTimer += ticker.deltaMS;
      if (fpsTimer >= 500) {
        fpsValue = Math.round(fpsCount / (fpsTimer / 1000));
        fpsCount = 0; fpsTimer = 0;
        if (hudRefs.fpsT) hudRefs.fpsT.text = fpsValue + ' FPS';
        if (testMode) syncTestPanel(); // TEST MODE: buttons follow online/offline
      }
      // clock: 1 game minute per real second (offline only — online the
      // server worldTime is authoritative, via onWorldTime). A wrap past
      // midnight starts a new game day (worldDay, shown in the clock).
      if (netMode !== 'online') {
        var nextTime = worldTime + dt;
        if (nextTime >= DAY_MINUTES) worldDay++;
        worldTime = nextTime % DAY_MINUTES;
        // Phase C: offline daily schedule — same bias as the server.
        if (typeof M3 !== 'undefined' && M3.schedulePeriod) {
          var schedPeriod = M3.schedulePeriod(worldTime);
          if (schedPeriod !== lastSchedulePeriod) {
            lastSchedulePeriod = schedPeriod;
            applyOfflineSchedule(schedPeriod);
          }
        }
      }
      var hour = Math.floor(worldTime / 60) % 24;
      var dark = darknessFor(hour);
      nightOverlay.alpha = dark;
      lampGlows.forEach(function (g) { g.visible = dark > 0.05; g.alpha = dark > 0.05 ? 1 : 0; });

      if (started) {
        updatePlayer(dt);
        updateNPCs(dt);
        updateAnimals(dt);
        updateTraffic(dt); // ambient cars/motorbikes on the roads
        updateAmbulances(dt); // Bot 1+2: ambulance sprites on a run
        RoadRender.updateSignals(signalLayer, signalNow());
        updateRemotePlayers(dt);
        updateTaxiCustomerSprites();
        updateTalkHint(); // TAP-TO-TALK: floating 💬 above the nearest in-range NPC/player
        syncParkedVehicles(); // VEHICLES FIX: draw owned parked bikes at their spots
        syncRideSprite(); // VEHICLES FIX: bike sprite under the player while riding
        updateRideButton(); // VEHICLES FIX: contextual LÊN XE / XUỐNG XE button
        updateContextButtons(); // HUD rework: contextual ATM/SHOP/job-action + run toggle
        moveTick(dt);
        // M3: offline Shipper countdown/expiry, delivery arrow, faint panel.
        if (typeof Jobs !== 'undefined' && Jobs.tick) Jobs.tick(dt);
        updateOrderArrow();
        updateFaintPanel();
      }
      updateCamera();
      // Rename+VFX: night glow pools follow the clock; particles, rain,
      // the dashed path and the shake update AFTER updateCamera() so the
      // shake offset is transient (updateCamera resets world.x/y each
      // frame). The delivery arrow pulses while an order is active
      // (Godot-VFX juice: a static arrow reads as dead UI).
      if (typeof DTA_VFX !== 'undefined') {
        try {
          DTA_VFX.setNight(dark);
          DTA_VFX.tick(dt, {
            hour: hour,
            view: {
              left: -world.x / scale, top: -world.y / scale,
              right: (-world.x + app.renderer.width) / scale,
              bottom: (-world.y + app.renderer.height) / scale
            },
            playerX: playerState.x, playerY: playerState.y,
            order: currentOrder(),
            faint: playerState.isFainted ? { x: playerState.x, y: playerState.y } : null
          });
          if (orderArrow && currentOrder()) orderArrow.alpha = 0.7 + 0.3 * Math.sin(performance.now() / 150);
          else if (orderArrow) orderArrow.alpha = 1;
        } catch (e) { /* VFX must never crash the game */ }
      }
      updateCulling();
      updateHUD();
      minimapTimer += ticker.deltaMS;
      if (minimapTimer > 250) { minimapTimer = 0; drawMinimap(); }
    });
  }

  boot().catch(function (err) {
    console.error('[M0] boot failed:', err);
    var d = document.createElement('div');
    d.style.cssText = 'position:fixed;inset:0;background:#222;color:#fff;font-family:sans-serif;padding:40px;text-align:center;z-index:20';
    d.textContent = 'Không khởi động được game: ' + (err && err.message ? err.message : err);
    document.body.appendChild(d);
  });
})();
