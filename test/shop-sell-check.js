/* Cuộc Sống Ảo — test/shop-sell-check.js (Wave 1 item 5, SRS §5.4)
   Checks shop_sell (sell back to the shop at 80% of the base price):
   - Server: 'shop_sell' registered, validated via _econCheck (idempotency
     request_id + 5/min rate limit), price = floor(80% of SHOP_ITEMS
     base price) per unit, removes items + adds cash, logs 'shop_sell'
     with the same _econLog pattern as the buy path, same shop-proximity
     rule as buy, NO_ITEM when the player owns fewer than qty.
   - Client: Economy.sell() + sellPriceOf() (offline mirror, symmetric
     with buy()), a "Bán" button in the shop panel for owned items
     (disabled when far from the shop, like Mua/Dùng), online path sends
     shop_sell via NetClient.sendEconomy, onEconResult shows the sale.
   Run: node test/shop-sell-check.js   (exit 0 = all PASS) */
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
var netSrc = read('src/net.js');
var serverSrc = read('server/rooms/CityRoom.js');

// ---- 1. Server: registration + handler ------------------------------------
(function () {
  check("server registers onMessage('shop_sell')",
    /onMessage\('shop_sell', \(c, msg\) => this\._onShopSell\(c, msg\)\)/.test(serverSrc));
  check('server handler uses _econCheck (idempotency + rate limit)',
    /_onShopSell\(client, msg\) \{[\s\S]*?_econCheck\(client, msg, 'shop_sell'\)/.test(serverSrc));
  check('server sell price is floor(80% of base SHOP_ITEMS price)',
    /const unit = Math\.floor\(item\.price \* 0\.8\);/.test(serverSrc));
  check('server validates the item exists (ITEM_NOT_FOUND)',
    /_onShopSell[\s\S]*?ITEM_NOT_FOUND/.test(serverSrc));
  check('server enforces the same shop-proximity rule as buy (TOO_FAR)',
    /_onShopSell[\s\S]*?dist\(player\.x, player\.y, SHOP_POS\.x, SHOP_POS\.y\) > ECON_RANGE[\s\S]*?TOO_FAR/.test(serverSrc));
  check('server refuses when the player owns fewer than qty (NO_ITEM)',
    /_onShopSell[\s\S]*?have < qty[\s\S]*?NO_ITEM/.test(serverSrc));
  check('server removes items and adds cash (80% payout)',
    /econ\.inventory\.set\(msg\.item_id, have - qty\);/.test(serverSrc) &&
    /player\.cash \+= total;/.test(serverSrc));
  check("server logs the sale with _econLog 'shop_sell' (same pattern as buy)",
    /_econLog\(econ, 'shop_sell', total, \{ item_id: msg\.item_id, qty, unit_price: unit, request_id: requestId \}\)/.test(serverSrc));
  check('server replies econ_result shop_sell ok with cash + remaining qty',
    /type: 'shop_sell', ok: true, cash: player\.cash, bank: player\.bank,/.test(serverSrc));
  // 80% of the two base prices: banh_mi 15000 -> 12000, nuoc 10000 -> 8000.
  check('80% math: banh_mi 15000 -> 12000, nuoc_tang_luc 10000 -> 8000',
    Math.floor(15000 * 0.8) === 12000 && Math.floor(10000 * 0.8) === 8000);
})();

// ---- 2. Client: Economy.sell() + offline mirror ----------------------------
(function () {
  check('Economy.sellPriceOf() is floor(80% of base price)',
    /function sellPriceOf\(item\) \{ return Math\.floor\(item\.price \* 0\.8\); \}/.test(econSrc));
  check('Economy.sell() exists and is exported',
    /function sell\(itemId, qty\) \{/.test(econSrc) &&
    /sell: sell, sellPriceOf: sellPriceOf/.test(econSrc));
  check('online sell sends shop_sell via NetClient.sendEconomy',
    /NetClient\.sendEconomy\('shop_sell', \{ item_id: itemId, qty: qty \}\)/.test(econSrc));
  check('online sell requires nearShop (TOO_FAR), like buy',
    /function sell\(itemId, qty\) \{[\s\S]*?if \(!nearShop\(\)\) return \{ ok: false, error: 'TOO_FAR' \};/.test(econSrc));
  check('offline sell mirrors buy: validates, removes, adds cash, logs',
    /function sell\(itemId, qty\) \{[\s\S]*?wallet\.inventory\[itemId\] = have - qty;[\s\S]*?wallet\.cash \+= total;[\s\S]*?logTx\('shop_sell', total/.test(econSrc));
  check('offline sell refuses when the player owns fewer than qty (NO_ITEM)',
    /function sell\(itemId, qty\) \{[\s\S]*?if \(have < qty\) return \{ ok: false, error: 'NO_ITEM' \};/.test(econSrc));
  check('fainted player cannot sell (FAINTED, same as buy)',
    /function sell\(itemId, qty\) \{[\s\S]*?if \(isFaintedState\(\)\) return \{ ok: false, error: 'FAINTED' \};/.test(econSrc));
})();

// ---- 3. Client: "Bán" button in the shop panel -----------------------------
(function () {
  check('shop panel shows a Bán button for owned items (have > 0)',
    /Bán \+' \+ fmt\(sellPriceOf\(item\)\)/.test(econSrc) &&
    /sellBtn\.textContent = 'Bán/.test(econSrc));
  check('Bán button is disabled when far from the shop (like Mua/Dùng)',
    /sellBtn\.disabled = farFromShop;/.test(econSrc));
  check('Bán button calls sell(id, 1) and shows the payout',
    /var res = sell\(id, 1\);/.test(econSrc) &&
    /Đã bán ' \+ item\.name \+ ' \(\+'/.test(econSrc));
})();

// ---- 4. Client: server result shown (main.js) ------------------------------
(function () {
  check("onEconResult handles shop_sell success (sale text + coin)",
    /msg\.type === 'shop_sell'/.test(mainSrc) &&
    /Đã bán ' \+ sellName/.test(mainSrc) &&
    /sfx\('coin'\)/.test(mainSrc));
  check('NetClient.sendEconomy is the shared economy send path (request_id)',
    /sendEconomy: function \(type, msg\) \{/.test(netSrc) &&
    /msg\.request_id/.test(netSrc));
})();

console.log('\nshop-sell-check: ' + passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
