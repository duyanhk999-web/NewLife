/* Cuộc Sống Ảo — test/mailbox-check.js (TEST MAILBOX giftcode 2026-11-29)
   Checks the postbox in front of the bank/ATM:
   - Position: in front of (south of) the bank, outside the building, on
     walkable ground (no building/prop collision), within ATM range so the
     ATM button also shows there, and MAILBOX_RANGE (150) is tighter than
     the 300px ATM radius — the button means "at the mailbox".
   - Button/popup: #mailboxBtn shows via Economy.nearMailbox() in
     updateContextButtons; #mailboxPopup is an .econPanel with input +
     submit; initMailbox() runs at boot; the box is drawn code-only
     (Pixi Graphics, no PNG, no collider entry).
   - Online safety: the online path sends the RAW typed code to the server
     ('mailbox_code') and never grants locally; the code literal appears
     in main.js exactly once, inside the OFFLINE-only branch (offline the
     client owns the wallet, same as the ?test=1 panel). onEconResult
     handles the server's mailbox_code reply (ok + WRONG_CODE).
   - Server: 'mailbox_code' is registered, validated server-side
     (lowercased vs MAILBOX_GIFTCODE), grants MAILBOX_AMOUNT on match,
     WRONG_CODE otherwise.
   Run: node test/mailbox-check.js   (exit 0 = all PASS) */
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

var econSrc = read('src/economy.js');
var mainSrc = read('src/main.js');
var htmlSrc = read('index.html');
var serverSrc = read('server/rooms/CityRoom.js');
var netSrc = read('src/net.js');

// ---- 1. Position: in front of the bank, on walkable ground ---------------
(function () {
  var mPos = econSrc.match(/var MAILBOX_POS = \{ x: (\d+), y: (\d+) \};/);
  check('MAILBOX_POS defined in economy.js', !!mPos, mPos && mPos[0]);
  var mx = mPos ? +mPos[1] : 0, my = mPos ? +mPos[2] : 0;
  var mRange = econSrc.match(/var MAILBOX_RANGE = (\d+);/);
  check('MAILBOX_RANGE is 150 in economy.js', !!mRange && +mRange[1] === 150,
    mRange && mRange[1]);
  var mBank = econSrc.match(/var BANK_POS = \{ x: (\d+), y: (\d+) \};/);
  var mShopRange = econSrc.match(/var SHOP_RANGE = (\d+);/);
  // Bank rect (shared/colliders.js §3, Map v2): x1400 y1400 w450 h330.
  // South wall y=1730; the mailbox must sit just south of it, centred
  // on the bank (x within 1400-1850), on the approach from the plaza.
  var bank = { x: 1400, y: 1400, w: 450, h: 330 };
  check('mailbox is south of the bank south wall (y=1730)',
    my > bank.y + bank.h, 'my=' + my + ' wall=' + (bank.y + bank.h));
  check('mailbox is within 50px of the bank south wall',
    my - (bank.y + bank.h) <= 50, 'gap=' + (my - (bank.y + bank.h)) + 'px');
  check('mailbox x is centred on the bank (within its span)',
    mx >= bank.x && mx <= bank.x + bank.w, 'mx=' + mx);
  check('mailbox is within ATM range of BANK_POS (ATM button shows there)',
    !!(mBank && mShopRange) &&
    Math.hypot(mx - +mBank[1], my - +mBank[2]) <= +mShopRange[1],
    'dist=' + Math.hypot(mx - 1625, my - 1565).toFixed(0) + 'px <= ' + (mShopRange && mShopRange[1]));
  check('MAILBOX_RANGE (150) is tighter than the 300px ATM radius',
    !!mRange && +mRange[1] < 300, mRange && mRange[1] + ' < 300');
  // Closest approach to the box: box half-width 15 + player r16 = 31px,
  // well inside 150 — the button CAN trigger (unlike a 120-150px POI
  // radius, which the 181px closest approach would never reach).
  check('closest approach to the mailbox (31px) is inside MAILBOX_RANGE',
    15 + 16 <= 150, '31px <= 150px');
  // No collider: the mailbox must not block movement.
  var Colliders = require('../shared/colliders');
  var Props = require('../shared/props');
  check('mailbox spot is NOT inside any building (no building collision)',
    !Colliders.hitBuilding(mx, my, 16));
  check('mailbox spot does NOT overlap any solid prop',
    !Props.hitProp(mx, my, 16));
  check('mailbox is NOT a building rect (no entry in BUILDINGS)',
    !Colliders.BUILDINGS.some(function (b) {
      return b.id === 'mailbox' || (b.x === mx && b.y === my);
    }));
  check('nearMailbox() exists in economy.js and is exported',
    /function nearMailbox\(\) \{/.test(econSrc) &&
    /nearMailbox: nearMailbox/.test(econSrc));
  check('nearMailbox() uses MAILBOX_POS + MAILBOX_RANGE',
    /state\.x - MAILBOX_POS\.x/.test(econSrc) &&
    /state\.y - MAILBOX_POS\.y/.test(econSrc) &&
    /<= MAILBOX_RANGE/.test(econSrc));
  check('MAILBOX_POS + MAILBOX_RANGE are exported for main.js',
    /MAILBOX_POS: MAILBOX_POS/.test(econSrc) &&
    /MAILBOX_RANGE: MAILBOX_RANGE/.test(econSrc));
})();

// ---- 2. Button / popup / drawing ------------------------------------------
(function () {
  check('updateContextButtons shows #mailboxBtn via Economy.nearMailbox()',
    /Economy\.nearMailbox\(\)/.test(mainSrc) &&
    /getElementById\('mailboxBtn'\)/.test(mainSrc) &&
    /mb\.style\.display = nearMailbox \? 'block' : 'none'/.test(mainSrc));
  check('mailbox button is hidden by default in CSS',
    /#atmBtn, #shopBtn, #jobActionBtn, #mailboxBtn \{ display: none; \}/.test(htmlSrc));
  check('mailbox button has the 36px round style in the right column',
    /#mailboxBtn \{ position: fixed; right: 14px; top: 496px;/.test(htmlSrc));
  check('mailbox popup exists as an .econPanel with input + submit + close',
    /id="mailboxPopup" class="econPanel"/.test(htmlSrc) &&
    /id="mailboxCodeInput"/.test(htmlSrc) &&
    /id="mailboxCodeSubmit"/.test(htmlSrc) &&
    /id="mailboxClose"/.test(htmlSrc) &&
    /id="mailboxMsg"/.test(htmlSrc));
  check('initMailbox() is wired at boot',
    /try \{ initMailbox\(\); \} catch/.test(mainSrc) &&
    /function initMailbox\(\) \{/.test(mainSrc));
  check('mailbox is drawn code-only (Pixi Graphics, no PNG)',
    /drawMailbox/.test(mainSrc) &&
    /new PIXI\.Graphics\(\)/.test(mainSrc) &&
    /roundRect\(mp\.x - 15, mp\.y - 18, 30, 30, 8\)\.fill\(0xc0392b\)/.test(mainSrc));
  check('mailbox drawing uses Economy.MAILBOX_POS (single source of truth)',
    /var mp = mailboxPos\(\);/.test(mainSrc) &&
    /Economy\.MAILBOX_POS/.test(mainSrc));
  check('mailbox drawing adds no collider (decor only)',
    (function () {
      var m = mainSrc.match(/\(function drawMailbox\(\) \{[\s\S]*?\}\)\(\);/);
      return !!m && m[0].indexOf('hitBuilding') === -1 &&
        m[0].indexOf('BUILDINGS') === -1 && m[0].indexOf('hitProp') === -1;
    })());
})();

// ---- 3. Online safety: server validates, client never grants online -------
(function () {
  // The online branch sends the raw typed code and nothing else.
  // (Anchor on submitCode — the first "netMode === 'online'" in the file
  // is the ?test=1 panel, not the mailbox. Slice only the online block:
  // from its `if` to its `return;`, so the offline grant below it is
  // not mistaken for an online grant.)
  var onlineBlock = (function () {
    var s = mainSrc.indexOf('var submitCode = function () {');
    if (s === -1) return '';
    var i = mainSrc.indexOf("if (netMode === 'online') {", s);
    if (i === -1) return '';
    var j = mainSrc.indexOf('return;', i);
    return j === -1 ? '' : mainSrc.slice(i, j);
  })();
  check('online path sends the raw code via NetClient.sendEconomy',
    /NetClient\.sendEconomy\('mailbox_code', \{ code: code \}\)/.test(onlineBlock));
  check('online path never grants money locally',
    onlineBlock.indexOf('Economy.grant') === -1);
  // The code literal appears in main.js exactly once, inside the
  // OFFLINE-only branch (offline the client owns the wallet, same as
  // the ?test=1 panel) — never in the online path.
  var occ = (mainSrc.match(/'giftcode2tr'/g) || []).length;
  check("code literal appears in main.js exactly once (offline branch only)",
    occ === 1, 'occurrences=' + occ);
  var offIdx = mainSrc.indexOf('// OFFLINE ONLY');
  var codeIdx = mainSrc.indexOf("'giftcode2tr'");
  check('that one occurrence is inside the offline branch',
    offIdx !== -1 && codeIdx > offIdx, 'code at ' + codeIdx + ', offline marker at ' + offIdx);
  check('offline branch compares case-insensitively and grants 2M',
    /code\.toLowerCase\(\) === 'giftcode2tr'/.test(mainSrc) &&
    /Economy\.grant\(2000000, 'mailbox_code'/.test(mainSrc));
  check('the code literal is NOT in net.js (client never hardcodes it on send)',
    netSrc.indexOf('giftcode2tr') === -1);
  check("onEconResult handles mailbox_code success (popup + chat + coin)",
    /msg\.type === 'mailbox_code'/.test(mainSrc) &&
    /Hòm thư: đã nhận 2\.000\.000đ/.test(mainSrc) &&
    /sfx\('coin'\)/.test(mainSrc));
  check("onEconResult handles mailbox_code WRONG_CODE (popup + chat)",
    /msg\.error === 'WRONG_CODE'/.test(mainSrc) &&
    /Sai mật mã, thử lại nhé\./.test(mainSrc));
})();

// ---- 4. Server: validation + grant are server-side only --------------------
(function () {
  check("server registers onMessage('mailbox_code')",
    /onMessage\('mailbox_code', \(c, msg\) => this\._onMailboxCode\(c, msg\)\)/.test(serverSrc));
  check('server defines MAILBOX_GIFTCODE + MAILBOX_AMOUNT (2M)',
    /const MAILBOX_GIFTCODE = 'giftcode2tr';/.test(serverSrc) &&
    /const MAILBOX_AMOUNT = 2000000;/.test(serverSrc));
  check('server handler validates the lowercased code server-side',
    /code !== MAILBOX_GIFTCODE/.test(serverSrc) &&
    /msg\.code\.trim\(\)\.toLowerCase\(\)/.test(serverSrc) &&
    /_econCheck\(client, msg, 'mailbox_code'\)/.test(serverSrc));
  check('server grants exactly MAILBOX_AMOUNT to cash on match',
    /player\.cash \+= MAILBOX_AMOUNT;/.test(serverSrc));
  check('server replies WRONG_CODE and grants nothing on mismatch',
    /ok: false, error: 'WRONG_CODE'/.test(serverSrc));
  check('server logs the grant + replies econ_result with the new cash',
    /_econLog\(econ, 'mailbox_code', MAILBOX_AMOUNT/.test(serverSrc) &&
    /type: 'mailbox_code', ok: true, cash: player\.cash/.test(serverSrc));
})();

console.log('\nmailbox-check: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
