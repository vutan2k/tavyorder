import { test } from '../framework/runner.js';
import { strict as assert } from 'node:assert';
import { storefrontVnd, getVndFromWon, discountBadgeFor, formatVnd } from '../../src/utils/priceCalculator.js';
import { getHub, productInHub } from '../../src/data/categoryHubs.js';

test('[SHOP-1] Badge follows displayed KRW pair', () => {
  for (const [original, sale, percent] of [
    [30000,24900,17], [74000,62900,15], [30000,21900,27], [18000,15300,15],
    [51000,33900,34], [39000,26900,31], [33000,23900,28], [34900,22400,36],
    [23000,20700,10], [25000,24500,2]
  ]) assert.equal(discountBadgeFor(original, sale), `-${percent}%`);
});

test('[SHOP-2] No fabricated discounts for invalid or equal prices', () => {
  for (const sale of [0, -1, NaN, Infinity, 30000, 31000])
    assert.equal(discountBadgeFor(30000, sale), null);
});

test('[SHOP-3] Storefront preserves half-thousands and charges fee once', () => {
  for (const [won, expected] of [[27900,697500], [28900,722500], [10000,250000]]) {
    assert.equal(storefrontVnd(won, 25), expected);
    assert.equal(getVndFromWon(won, 20, 25), expected);
  }
  assert.equal(formatVnd(storefrontVnd(27900,25)), '697.500 VNĐ');
});

test('[SHOP-4] Rose water toner belongs in skincare, perfume remains fragrance', () => {
  const toner = { name: 'Nước hoa hồng dạng kem dưỡng ẩm hàng ngày Favorite Daily Cream Toner 160ml', category: 'fragrance' };
  assert.equal(productInHub(toner, getHub('nuoc-hoa')), false);
  assert.equal(productInHub(toner, getHub('cham-soc-da')), true);
  assert.equal(productInHub({name: 'Nước Hoa After Blow Eau de Parfum', category: 'fragrance'}, getHub('nuoc-hoa')), true);
});

test('[SHOP-5] Face wash is a phrase, not eye cream or a mask', async () => {
  const { buildSearchIndex, searchProductIndex } = await import('../../src/utils/productSearch.js');
  const names = ['Sữa rửa mặt', 'Foam Cleanser', 'Kem mắt', 'Mặt nạ Mediheal', 'Sữa tắm'];
  const index = buildSearchIndex(names.map(name => ({ name })));
  for (const q of ['sua rua mat', 'Sữa rửa mặt', 'rua mat']) {
    assert.deepEqual(searchProductIndex(index, q).map(hit => hit.product.name).sort(), names.slice(0,2).sort());
  }
  assert.equal(searchProductIndex(index, 'mediheall').length, 1);
  assert.equal(searchProductIndex(index, 'xzzqnoexistzzq').length, 0);
});

test('[SHOP-6] Same SKU retains distinct live variant prices and stock', async () => {
  const { cartLivePrice } = await import('../../src/utils/cartLivePrice.js');
  const snapshot = { ok: true, won: 28900, options: [
    { o: '1', n: 'A', p: 28900 }, { o: '2', n: 'A', p: 27900 }, { o: '3', n: 'C', s: true }
  ] };
  const item = no => ({ goodsNo: 'same', selectedOption: { live_option_no: no, name_kr: 'A' } });
  assert.equal(cartLivePrice(item('1'), snapshot).won, 28900);
  assert.equal(cartLivePrice(item('2'), snapshot).won, 27900);
  assert.equal(cartLivePrice(item('3'), snapshot).soldOut, true);
  assert.equal(cartLivePrice(item(''), snapshot), null);
  assert.equal(cartLivePrice(item('2'), { ok: true, won: 28900 }), null);
  assert.equal(cartLivePrice({}, snapshot).won, 28900);
});
