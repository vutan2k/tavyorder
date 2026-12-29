// npm install --no-save --ignore-scripts jsdom@31 @testing-library/user-event@14
// node tests/storefront-dialog.mjs
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';
import React, { createElement as h } from 'react';

const dom = new JSDOM('<button id="opener">Xem chi tiết</button><div id="root"></div>', { url: 'https://example.invalid/' });
const { window } = dom;
Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, Node: window.Node });
window.HTMLElement.prototype.scrollTo = function ({ left }) { this.scrollLeft = left; };
const { createRoot } = await import('react-dom/client');
const { default: userEvent } = await import('@testing-library/user-event');
const { waitFor } = await import('@testing-library/dom');
const user = userEvent.setup({ document });
const vite = await createServer({ configFile: false,
  plugins: [{
    name: 'offline-storefront',
    enforce: 'pre',
    load(id) {
      if (id.endsWith('/services/dbService.js')) return `
        export const lookupGuestOrdersInDB = async () => { throw Error('Unexpected DB lookup'); };
      `;
      if (id.endsWith('/services/livePrice.js')) return `
        export const postAlert = () => { throw Error('Unexpected alert'); };
        export const postVerify = () => { throw Error('Unexpected verify'); };
        export const getManifestEntry = () => null;
        export const getLivePrice = async () => ({ok:true, won:28900,
          options:[{o:'1',p:28900},{o:'2',p:27900}]});
      `;
      if (id.endsWith('/services/vietnamAddressService.js')) return `
        export const fetchVietnamProvinces = async () => [];
        export const fetchVietnamSubDivisions = async () => [];
      `;
    }
  }], server: { middlewareMode: true, hmr: false, watch: null } });
const root = createRoot(document.querySelector('#root'));
try {
  const { default: Modal } = await vite.ssrLoadModule('/src/components/ProductDetailModal.jsx');
  const { default: Grid } = await vite.ssrLoadModule('/src/components/ProductGrid.jsx');
  const { MemoryRouter } = await import('react-router-dom');
  const product = { name: 'Rejuran', goodsNo: 'A', foreignPrice: 28900, originalPrice: 30000,
    discountRate: '-0%', options: [
      { id: '1', name_vi: 'A', price_krw: 28900, price_vnd: 723000 },
      { id: '2', name_vi: 'B', price_krw: 27900, price_vnd: 698000 },
      { id: '3', name_vi: 'C', price_krw: 27900, is_sold_out: true }
    ] };
  root.render(h(MemoryRouter, null, h(Grid, { products: [product], krwRate: 25 })));
  await waitFor(() => assert.match(document.body.textContent, /722\.500 VNĐ/));
  assert.match(document.body.textContent, /-4%/);
  const opener = document.querySelector('#opener');
  opener.focus();
  root.render(h(React.StrictMode, null, h(Modal, { product, krwRate: 25, onOrderNow: () => assert.fail('unexpected add'), onClose: () => root.render(null) })));
  const activeLabel = () => document.activeElement.getAttribute('aria-label');
  await waitFor(() => assert.equal(activeLabel(), 'Đóng'));
  const dialog = document.querySelector('[role="dialog"][aria-modal="true"]');
  assert.match(dialog.textContent, /722\.500 VNĐ/);
  assert.doesNotMatch(dialog.textContent, /723\.000|698\.000/);
  await user.tab({ shift: true });
  assert.match(document.activeElement.textContent, /giỏ hàng/i);
  await user.tab();
  assert.equal(activeLabel(), 'Đóng');
  await user.tab();
  assert.equal(activeLabel(), 'Phóng to ảnh 1');
  await user.keyboard('{Enter}');
  await waitFor(() => assert.equal(activeLabel(), 'Đóng ảnh lớn'));
  await user.tab();
  assert.equal(activeLabel(), 'Đóng ảnh lớn');
  await user.keyboard('{Escape}');
  await waitFor(() => assert.equal(activeLabel(), 'Phóng to ảnh 1'));
  const options = dialog.querySelectorAll('[aria-pressed]');
  assert.ok(options[2].disabled);
  await user.click(options[1]);
  await waitFor(() => assert.match(dialog.textContent, /Đang chọn #2 · B/));
  assert.match(dialog.textContent, /Giá trọn gói về tay:\s*697\.500 VNĐ/);
  await user.keyboard('{Escape}');
  await waitFor(() => assert.ok(document.activeElement === opener));
  assert.equal(document.querySelector('[role="dialog"]'), null);
  const { AppContext } = await vite.ssrLoadModule('/src/context/AppContext.js');
  const { default: Home } = await vite.ssrLoadModule('/src/pages/KROrderHomePage.jsx');
  const { default: Cart } = await vite.ssrLoadModule('/src/pages/CartPage.jsx');
  const { HelmetProvider } = await import('react-helmet-async');
  const catalog = [product, {name:'Kem Ủ Tóc Protein', goodsNo:'B', foreignPrice:10000},
    {name:'Tinh chất kiềm dầu', goodsNo:'C', foreignPrice:10000}];
  const context = { products:catalog, oliveYoungCatalog:catalog, rates:{KRW:{rate:20}, serviceFeePercent:25},
    cart:[], orders:[], createOrder: () => assert.fail('Unexpected order') };
  const renderPage = (Page, value) => root.render(h(MemoryRouter, null, h(HelmetProvider, null,
    h(AppContext.Provider, { value }, h(Page)))));
  renderPage(Home, context);
  await waitFor(() => assert.ok(document.querySelector('header a[href="/tra-cuu"]')));
  for (const name of ['Sâm nấm Hàn Quốc','Thực phẩm chức năng','Phấn phủ kiềm dầu']) {
    await user.click([...document.querySelectorAll('#products button')].find(el => el.textContent === name));
    await waitFor(() => assert.match(document.body.textContent, /Chưa có sản phẩm/));
    await user.click(document.querySelector('[role="status"] button'));
    await waitFor(() => assert.ok(document.querySelector('.product-card')));
  }
  const trigger = document.querySelector('button[title="Xem chi tiết"]');
  await user.click(trigger);
  await waitFor(() => assert.equal(activeLabel(), 'Đóng'));
  await user.keyboard('{Escape}');
  await waitFor(() => assert.ok(document.activeElement === trigger));
  const cart = product.options.slice(0,2).map(o => ({
    ...product, cartItemId: 'A_' + o.id, qty:1, options:o.name_vi, selectedOptionId:o.id,
    selectedOption:{...o,live_option_no:o.id}, productImage:'/example.jpg', foreignPrice:29000, priceSource:'live'
  }));
  renderPage(Cart, { ...context, cart });
  await waitFor(() => assert.match(document.body.textContent, /1.420.000 VNĐ/));
  assert.match(document.body.textContent, /Phí dịch vụ 25%/);
  for (const label of ['Tăng số lượng', 'Giảm số lượng', 'Xóa'])
    assert.equal(document.querySelectorAll(`button[aria-label^="${label} Rejuran"]`).length, 2);
  await user.type(document.querySelector('input[placeholder^="Nhập họ"]'), 'QA Test');
  await user.type(document.querySelector('textarea'), 'Không đặt hàng');
  assert.equal(document.querySelector('textarea').value, 'Không đặt hàng');
  const { default: Category } = await vite.ssrLoadModule('/src/pages/CategoryPage.jsx');
  const { Routes, Route } = await import('react-router-dom');
  const fragrance = [
    {name:'Nước hoa hồng Favorite Daily Cream Toner',category:'fragrance',goodsNo:'T',foreignPrice:10000},
    {name:'Nước Hoa After Blow',category:'fragrance',goodsNo:'F',foreignPrice:27900,priceVnd:698000}
  ];
  root.render(h(MemoryRouter, { key:'category', initialEntries:['/danh-muc/nuoc-hoa'] },
    h(AppContext.Provider, {value:{...context, oliveYoungCatalog:fragrance}},
      h(Routes, null, h(Route,{path:'/danh-muc/:slug', element:h(Category)})))));
  await waitFor(() => assert.match(document.body.textContent, /Nước Hoa After Blow/));
  assert.doesNotMatch(document.body.textContent, /Favorite Daily Cream|VNĐ đ/);
  assert.match(document.body.textContent, /697\.500 VNĐ/);
  const { default: Orders } = await vite.ssrLoadModule('/src/pages/OrdersPage.jsx');
  const { getProofBadges } = await vite.ssrLoadModule('/src/services/guestTrackingService.js');
  const proofOrder = {
    id: 'ORD-TEST-IMAGE', userEmail: 'test@example.invalid', status: 'purchased',
    createdAt: '2026-01-10', items: [], receiptImageUrl: 'invalid',
    billImageUrl: 'https://example.invalid/bill.jpg',
    proofImages: ['http://', 'https://example.invalid/full.jpg', 'data:image/', 'https://example.invalid/box.jpg'],
    proofThumbs: ['https://example.invalid/wrong.jpg', 'https://example.invalid/thumb.jpg', '', 'invalid'],
    povVideoUrl: 'https://example.invalid/old.mp4'
  };
  const valid = getProofBadges(proofOrder);
  assert.deepEqual(valid.proofImages, [proofOrder.proofImages[1], proofOrder.proofImages[3]]);
  assert.deepEqual(valid.proofThumbs, [proofOrder.proofThumbs[1], proofOrder.proofImages[3]]);
  assert.equal(valid.receiptImageUrl, proofOrder.billImageUrl);
  assert.equal(getProofBadges({proofImages:['http://', 'data:image/']}).hasProof, false);
  assert.deepEqual(getProofBadges({...proofOrder, proofThumbs:['https://example.invalid/stale.jpg']}).proofThumbs, valid.proofImages);
  const renderOrders = (route, currentUser) => root.render(h(MemoryRouter, {key:route, initialEntries:[route]},
    h(AppContext.Provider, {value:{...context, orders:[proofOrder], currentUser}},
      h(Routes, null, h(Route, {path:route, element:h(Orders)})))));
  const buttonWith = text => [...document.querySelectorAll('button')].find(b => b.textContent.includes(text));
  renderOrders('/tra-cuu', null);
  await waitFor(() => assert.ok(buttonWith('Tra bằng mã đơn')));
  await user.click(buttonWith('Tra bằng mã đơn'));
  await user.type(document.querySelector('#search-input-main'), 'ord-test-image');
  await user.click(document.querySelector('form button[type="submit"]'));
  const thumb = () => document.querySelector('img[alt="Bằng chứng 1"]');
  await waitFor(() => assert.ok(thumb()));
  assert.equal(thumb().src, proofOrder.proofThumbs[1]);
  assert.equal(document.querySelectorAll('img[alt^="Bằng chứng "]').length, 2);
  assert.equal(document.querySelector('video, iframe'), null);
  await user.click(thumb());
  const modalImage = () => document.querySelector('[role="dialog"] img');
  await waitFor(() => assert.equal(modalImage()?.src, proofOrder.proofImages[1]));
  await user.keyboard('{Escape}');
  await waitFor(() => assert.ok(document.activeElement === thumb().closest('button')));
  await user.click(document.querySelector('img[alt^="Bill mua hàng"]'));
  await waitFor(() => assert.equal(modalImage()?.src, proofOrder.billImageUrl));
  await user.keyboard('{Escape}');
  renderOrders('/orders', {email:proofOrder.userEmail});
  await waitFor(() => assert.ok(buttonWith('Xem ảnh bằng chứng 2')));
  await user.click(buttonWith('Xem ảnh bằng chứng 2'));
  await waitFor(() => assert.equal(modalImage()?.src, proofOrder.proofImages[3]));
  await user.keyboard('{Escape}');
  await waitFor(() => assert.equal(modalImage(), null));
  console.log('PASS offline guest lookup and account orders, image pairs, bill fallback, Escape and focus');
  console.log('PASS category route, toner exclusion, unit and rate');
  console.log('PASS home, empty filters, actual trigger, 2 variants, live cart total, fee, labels, form input');
  console.log('PASS grid, modal, variant, sold out, Tab, Shift+Tab, zoom, Escape, focus restore');
} finally {
  root.unmount();
  await vite.close();
  window.close();
}
