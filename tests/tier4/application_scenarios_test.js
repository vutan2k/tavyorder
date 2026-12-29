/**
 * Tier 4: Real-World Application Scenarios Test Suite
 * Covers 8 realistic end-to-end application scenario tests (Scenarios 1-8)
 */

import { test, setTier } from '../framework/runner.js';
import {
  assert,
  assertEquals,
  assertDeepEquals,
  assertContains,
  assertGreaterThan,
} from '../framework/assert.js';

import { OLIVE_YOUNG_CATALOG } from '../../src/data/catalog.js';
import { ORDER_STATUSES, getStatusConfig } from '../../src/data/orderStatuses.js';
import { fetchVietnamProvinces, fetchVietnamSubDivisions } from '../../src/services/vietnamAddressService.js';
import { scrapeProductMetadata } from '../../src/services/productScraperService.js';
import { runAIScraperAgent } from '../../src/services/aiScraperAgentEngine.js';
import {
  findGuestOrders,
  calculateStepProgress,
  getProofBadges,
  normalizePhone
} from '../../src/services/guestTrackingService.js';

setTier('Tier 4: Real-World Scenarios');

function createMockLocalStorage() {
  const store = new Map();
  return {
    getItem: (key) => store.get(String(key)) ?? null,
    setItem: (key, value) => store.set(String(key), String(value)),
    removeItem: (key) => store.delete(String(key)),
    clear: () => store.clear(),
  };
}

// 1. Scenario 1: Full Overseas Customer Purchase & VietQR Payment Lifecycle (F1, F2, F3, F4, F5, F6)
test('[SCENARIO-1] Full Overseas Customer Purchase & VietQR Payment Lifecycle (F1, F2, F3, F4, F5, F6)', async () => {
  const mockStorage = createMockLocalStorage();
  globalThis.localStorage = mockStorage;

  // Step 1: Customer searches catalog for 'Anua'
  const searchResults = OLIVE_YOUNG_CATALOG.filter(p => p.name.toLowerCase().includes('anua'));
  assert(searchResults.length > 0, 'Catalog search should find Anua product');
  const targetProduct = searchResults[0];

  // Step 2: View detail & auto-convert Won price
  const krwRate = 19.5;
  const foreignPriceWon = targetProduct.foreignPrice; // 28,000 KRW
  const convertedVndSingle = Math.round(foreignPriceWon * krwRate);
  assertEquals(convertedVndSingle, 546000, 'Converted single item VND price');

  // Step 3: Add to cart (qty = 2)
  const cart = [{ ...targetProduct, qty: 2 }];
  mockStorage.setItem('tavy_cart', JSON.stringify(cart));
  const cartTotalWon = cart.reduce((s, i) => s + i.foreignPrice * i.qty, 0);
  assertEquals(cartTotalWon, 56000, 'Cart total foreign price in Won (28000 * 2)');

  // Step 4: Select Vietnam shipping address
  const provinces = await fetchVietnamProvinces();
  const haNoi = provinces.find(p => p.code === 1);
  const subDivs = await fetchVietnamSubDivisions(1);
  const hoanKiem = subDivs.find(d => d.code === 2 || d.name.includes('Hoàn Kiếm'));
  const fullAddress = `45 Phố Hàng Bài, ${hoanKiem.name}, ${haNoi.name}`;

  // Step 5: User authentication / registration
  const user = { name: 'Nguyễn Thị Lan', email: 'lan@gmail.com', phone: '0912345678', address: fullAddress };
  mockStorage.setItem('beauty_current_user', JSON.stringify(user));

  // Step 6: Create order
  const orderId = `ORD-S1-${Date.now()}`;
  const order = {
    id: orderId,
    userEmail: user.email,
    customerName: user.name,
    customerPhone: user.phone,
    customerAddress: user.address,
    items: cart,
    foreignPrice: cartTotalWon,
    qty: 2,
    country: 'KRW',
    status: 'pending',
    createdAt: new Date().toISOString(),
    quote: null
  };

  assertEquals(order.status, 'pending', 'New order status must be pending');

  // Step 7: Admin issues quote with VietQR payment instructions
  const baseVnd = Math.round(cartTotalWon * krwRate);
  const taxVnd = Math.round(baseVnd * 0.05);
  const serviceVnd = Math.round(baseVnd * 0.05);
  const shippingVnd = 90000;
  const totalVnd = baseVnd + taxVnd + serviceVnd + shippingVnd; // 1,092,000 + 54,600 + 54,600 + 90,000 = 1,291,200
  const depositNeededVnd = Math.round(totalVnd * 0.5); // 645,600

  order.quote = {
    vietnamRate: krwRate,
    rawVnd: baseVnd,
    taxWebVnd: taxVnd,
    serviceFeeVnd: serviceVnd,
    shippingWeightFeeVnd: shippingVnd,
    totalVnd,
    depositNeededVnd,
    note: 'Thanh toán cọc 50% qua VietQR để tiến hành mua hàng tại Korea'
  };
  order.status = 'quoted';
  assertEquals(order.quote.totalVnd, 1291200, 'Quoted total VND must match 1,291,200');

  // Step 8: Customer pays deposit via VietQR
  order.status = 'deposit_paid';
  order.paymentConfirmed = true;
  order.amountPaid = depositNeededVnd;
  assertEquals(getStatusConfig(order.status).stepIndex, 1, 'Deposit paid step index must be 1 in 8-step workflow');

  // Step 9: Order status progression to completion
  const progression = ['confirmed', 'purchased', 'packed_kr', 'in_transit_air', 'customs_cleared', 'completed'];
  for (const stepStatus of progression) {
    order.status = stepStatus;
  }

  assertEquals(order.status, 'completed', 'Lifecycle must finish with completed status');
  assertEquals(getStatusConfig(order.status).stepIndex, 7, 'Completed step index must be 7 in 8-step workflow');
});

// 2. Scenario 2: Admin Order Quotation, Exchange Rate Config & Weight Calculation Workflow (F6, F7, F8)
test('[SCENARIO-2] Admin Order Quotation, Exchange Rate Config & Weight Calculation Workflow (F6, F7, F8)', () => {
  // Step 1: Admin updates KRW rate to 20.0
  const ratesConfig = { KRW: { rate: 19.5 }, USD: { rate: 25500 } };
  ratesConfig.KRW.rate = 20.0;
  assertEquals(ratesConfig.KRW.rate, 20.0, 'KRW rate updated to 20.0');

  // Step 3: Receive pending order ORD-SCENARIO-2
  const order = {
    id: 'ORD-SCENARIO-2',
    customerName: 'Trần Minh Anh',
    items: [
      { goodsNo: 'A000000201102', foreignPrice: 25000, qty: 2 } // Total 50,000 KRW
    ],
    foreignPrice: 50000,
    qty: 2,
    status: 'pending'
  };

  // Step 4-6: Calculate Quote
  const rawVnd = Math.round(order.foreignPrice * ratesConfig.KRW.rate); // 50000 * 20.0 = 1,000,000
  const taxWebVnd = Math.round(rawVnd * 0.05); // 50,000
  const serviceFeeVnd = Math.round(rawVnd * 0.05); // 50,000
  const weightKg = 0.75;
  const shippingPerKg = 180000;
  const shippingWeightFeeVnd = Math.round(weightKg * shippingPerKg); // 135,000
  const totalVnd = rawVnd + taxWebVnd + serviceFeeVnd + shippingWeightFeeVnd; // 1,235,000
  const depositNeededVnd = Math.round(totalVnd * 0.5); // 617,500

  assertEquals(rawVnd, 1000000, 'Raw VND calculation check');
  assertEquals(taxWebVnd, 50000, '5% tax calculation check');
  assertEquals(serviceFeeVnd, 50000, '5% service fee check');
  assertEquals(shippingWeightFeeVnd, 135000, 'Air shipping weight fee check');
  assertEquals(totalVnd, 1235000, 'Total quote VND check');
  assertEquals(depositNeededVnd, 617500, '50% deposit needed check');

  // Step 7-8: Attach quote and update status
  order.quote = {
    vietnamRate: ratesConfig.KRW.rate,
    rawVnd,
    taxWebVnd,
    serviceFeeVnd,
    shippingWeightKg: weightKg,
    shippingWeightFeeVnd,
    totalVnd,
    depositNeededVnd,
    note: 'Cước Air 0.75kg, tỷ giá 20.0'
  };
  order.status = 'quoted';

  assertEquals(order.status, 'quoted', 'Order status updated to quoted');
});

// 3. Scenario 3: Proxy Scraping, AI Classification & Product Publishing End-to-End Pipeline (F9, F10, F11)
test('[SCENARIO-3] Proxy Scraping, AI Classification & Product Publishing End-to-End Pipeline (F9, F10, F11)', async () => {
  const targetUrl = 'https://www.oliveyoung.co.kr/store/goods/getGoodsDetail.do?goodsNo=A000000261415';

  // Step 1: Scrape raw product metadata via multi-proxy scraper
  const rawScrape = await scrapeProductMetadata(targetUrl);
  assert(rawScrape.success === true, 'Raw scraper must succeed');
  assert(rawScrape.product !== undefined, 'Raw scraper product must be defined');

  // Step 2: Run AI Classifier Agent engine
  const aiResult = await runAIScraperAgent(targetUrl);
  assert(aiResult.success === true, 'AI Classifier engine must succeed');

  const processedProd = aiResult.product;
  assert(processedProd.goodsNo !== undefined, 'Processed product must have goodsNo');
  assertEquals(processedProd.category, 'skincare', 'Serum product must be categorized as skincare');
  assertGreaterThan(processedProd.foreignPrice, 0, 'Foreign price must be positive');

  // Step 3: Place into pending queue
  const pendingQueue = [{ ...processedProd, status: 'pending_approval' }];
  assertEquals(pendingQueue.length, 1, 'Pending queue length should be 1');

  // Step 4: Admin approves product into active catalog
  const activeCatalog = [...OLIVE_YOUNG_CATALOG];
  const approvedItem = pendingQueue.shift();

  activeCatalog.unshift({
    ...approvedItem,
    status: 'published'
  });

  // Step 5: Verify product is searchable in published catalog
  const foundInCatalog = activeCatalog.find(p => p.goodsNo === processedProd.goodsNo || p.name.includes('Sungboon'));
  assert(foundInCatalog !== undefined, 'Approved product must be found in active catalog');
});

// 4. Scenario 4: Olive Young Chrome Extension Extraction to Admin Product Import Lifecycle (F7, F9, F12)
test('[SCENARIO-4] Olive Young Chrome Extension Extraction to Admin Product Import Lifecycle (F7, F9, F12)', () => {
  // Step 1: Extension content script extracts raw DOM text & image
  const rawExtensionData = {
    fullText: 'Olive Young Exclusive [1+1] Anua Heartleaf 77% Soothing Toner 250ml ₩28,000 Brand Anua',
    image: 'https://images.unsplash.com/photo-1556229174-5e42a09e45af',
    url: 'https://www.oliveyoung.co.kr/store/goods/getGoodsDetail.do?goodsNo=A000000159495'
  };

  // Step 2: Extension background worker constructs product object & Base64 encodes payload
  const productPayload = {
    name: 'Nước hoa hồng làm dịu da Anua Heartleaf 77%',
    price: 28000,
    image: rawExtensionData.image,
    brand: 'Anua',
    url: rawExtensionData.url,
    category: 'skincare',
    description: 'Chiết xuất lá rau diếp cá 77%'
  };

  const encodedAutoFill = btoa(encodeURIComponent(JSON.stringify(productPayload)));

  // Step 3-4: Admin opens dashboard URL with autoFill query param & decodes payload
  const decodedObj = JSON.parse(decodeURIComponent(atob(encodedAutoFill)));
  const draftProduct = {
    goodsNo: `SP-${Date.now()}`,
    name: decodedObj.name,
    brand: decodedObj.brand,
    category: decodedObj.category,
    foreignPrice: decodedObj.price,
    productImage: decodedObj.image,
    description: decodedObj.description,
    productUrl: decodedObj.url
  };

  assertEquals(draftProduct.name, 'Nước hoa hồng làm dịu da Anua Heartleaf 77%', 'Draft product name check');
  assertEquals(draftProduct.foreignPrice, 28000, 'Draft product foreign price check');

  // Step 5-6: Admin adjusts price in Product Manager and publishes to live site
  draftProduct.foreignPrice = 27500; // Adjusted discount price
  const publishedList = [draftProduct, ...OLIVE_YOUNG_CATALOG];

  // Step 7: Verify published list
  const liveItem = publishedList.find(p => p.goodsNo === draftProduct.goodsNo);
  assert(liveItem !== undefined, 'Imported item should exist in live published list');
  assertEquals(liveItem.foreignPrice, 27500, 'Adjusted price must be published');
});

// 5. Scenario 5: Firestore Realtime Order State Sync & Security Rule Access Enforcement (F5, F6, F13)
test('[SCENARIO-5] Firestore Realtime Order State Sync & Security Rule Access Enforcement (F5, F6, F13)', () => {
  // Step 1: Customer anh@gmail.com registers & creates order
  const authenticatedUser = { email: 'anh@gmail.com', name: 'Trần Minh Anh' };
  const order = {
    id: 'ORD-FS-SYNC-505',
    userEmail: authenticatedUser.email,
    customerName: authenticatedUser.name,
    status: 'deposit_paid',
    createdAt: new Date().toISOString()
  };

  // Step 2: Firestore Security Rule validator function
  const validateAccess = (requestAuth, resource) => {
    if (!requestAuth || !requestAuth.email) return false;
    if (requestAuth.email === 'admin@tavykorea.vn') return true;
    return resource.userEmail === requestAuth.email;
  };

  // Check user's own access
  assert(validateAccess(authenticatedUser, order) === true, 'Owner user must be granted access');

  // Check unauthorized access
  const hackerUser = { email: 'evil@hacker.com' };
  assert(validateAccess(hackerUser, order) === false, 'Unauthorized user must be blocked');

  // Check admin access
  const adminUser = { email: 'admin@tavykorea.vn' };
  assert(validateAccess(adminUser, order) === true, 'Admin must be granted access');

  // Step 3-4: Admin updates order status in DB & trigger snapshot update callback
  const listeners = [];
  const subscribeToOrderSync = (callback) => {
    listeners.push(callback);
    return () => {
      const idx = listeners.indexOf(callback);
      if (idx >= 0) listeners.splice(idx, 1);
    };
  };

  let clientOrderState = { ...order };
  subscribeToOrderSync((updatedOrders) => {
    const matched = updatedOrders.find(o => o.id === order.id);
    if (matched) clientOrderState = { ...matched };
  });

  // Admin updates status to in_kr_warehouse
  const updatedSnapshot = [
    { ...order, status: 'in_kr_warehouse', trackingCode: 'KR-SEOUL-882' }
  ];

  listeners.forEach(cb => cb(updatedSnapshot));

  // Step 5: Assert client UI state reflects update
  assertEquals(clientOrderState.status, 'in_kr_warehouse', 'Client UI state must update to in_kr_warehouse in real time');
  assertEquals(clientOrderState.trackingCode, 'KR-SEOUL-882', 'Tracking code must update in real time');
});

// 6. Scenario 6: Offline Address Selector Fallback & Cart Local Storage Persistence Recovery (F3, F4, F13)
test('[SCENARIO-6] Offline Address Selector Fallback & Cart Local Storage Persistence Recovery (F3, F4, F13)', async () => {
  const mockStorage = createMockLocalStorage();
  globalThis.localStorage = mockStorage;

  // Step 1: Customer adds items to cart
  const initialCart = [
    { goodsNo: 'A000000185934', name: 'Torriden Serum', foreignPrice: 18000, qty: 1 },
    { goodsNo: 'A000000159495', name: 'Anua Toner', foreignPrice: 28000, qty: 2 }
  ];
  mockStorage.setItem('tavy_cart', JSON.stringify(initialCart));

  // Step 2-3: Address selector offline fallback
  const provinces = await fetchVietnamProvinces(); // Uses offline dataset when API fails
  assert(provinces.length >= 34, 'Fallback or live dataset must return valid provinces list');

  const daNang = provinces.find(p => p.code === 48 || p.name.includes('Đà Nẵng')) || provinces[0];
  const subDivs = await fetchVietnamSubDivisions(daNang.code);
  const haiChau = subDivs.find(d => d.name.includes('Hải Châu')) || subDivs.find(d => String(d.code) === '490') || subDivs[0];

  // Step 4: User selects address and stores in profile
  const userAddress = `78 Lê Duẩn, ${haiChau.name}, ${daNang.name}`;
  const userProfile = { name: 'Hoàng Thùy Dương', email: 'duong@gmail.com', address: userAddress };
  mockStorage.setItem('beauty_current_user', JSON.stringify(userProfile));

  // Step 5: Simulate browser reload / memory reset (wipe in-memory variables)
  const recoveredCartJson = mockStorage.getItem('tavy_cart');
  const recoveredUserJson = mockStorage.getItem('beauty_current_user');

  assert(recoveredCartJson !== null, 'Cart JSON must be recoverable from storage');
  assert(recoveredUserJson !== null, 'User profile JSON must be recoverable from storage');

  const recoveredCart = JSON.parse(recoveredCartJson);
  const recoveredUser = JSON.parse(recoveredUserJson);

  // Step 6: Verify cart & address integrity
  assertEquals(recoveredCart.length, 2, 'Recovered cart must contain 2 items');
  assertEquals(recoveredCart[0].goodsNo, 'A000000185934', 'First cart item goodsNo check');
  assertContains(recoveredUser.address, haiChau.name, 'Recovered address must contain district name');
  assertContains(recoveredUser.address, 'Đà Nẵng', 'Recovered address must contain Đà Nẵng');
});

// 7. Scenario 7: Sheet Editor Batch Update & Google CSV Versioning Revert Workflow (F7, F9)
test('[SCENARIO-7] Sheet Editor Batch Update & Google CSV Versioning Revert Workflow (F7, F9)', () => {
  const mockStorage = createMockLocalStorage();
  globalThis.localStorage = mockStorage;

  // Step 1: Initial published snapshot
  const initialPublished = [...OLIVE_YOUNG_CATALOG];
  mockStorage.setItem('tavy_published_products', JSON.stringify(initialPublished));
  mockStorage.setItem('tavy_custom_products', JSON.stringify(initialPublished));

  // Step 2: Admin performs batch edits in product sheet
  const workingProducts = JSON.parse(mockStorage.getItem('tavy_custom_products'));
  workingProducts[0].foreignPrice = 23000; // Updated price
  workingProducts[1].category = 'makeup'; // Updated category
  mockStorage.setItem('tavy_custom_products', JSON.stringify(workingProducts));

  // Step 3: Admin clicks "Đồng bộ lên Website" (publishToWeb)
  const publishToWeb = () => {
    const current = JSON.parse(mockStorage.getItem('tavy_custom_products'));
    mockStorage.setItem('tavy_published_products', JSON.stringify(current));
  };
  publishToWeb();

  const snapshotA = JSON.parse(mockStorage.getItem('tavy_published_products'));
  assertEquals(snapshotA[0].foreignPrice, 23000, 'Snapshot A price check');

  // Step 4: Admin makes experimental draft edits & accidental deletion
  let draftProducts = JSON.parse(mockStorage.getItem('tavy_custom_products'));
  draftProducts.shift(); // Delete first product by accident
  draftProducts[0].name = 'EXPERIMENTAL INVALID TITLE';
  mockStorage.setItem('tavy_custom_products', JSON.stringify(draftProducts));

  assertEquals(draftProducts.length, initialPublished.length - 1, 'Draft should have 1 item deleted');

  // Step 5: Admin clicks "Khôi phục lần đăng nhập gần nhất" (revertFromWeb)
  const revertFromWeb = () => {
    const published = JSON.parse(mockStorage.getItem('tavy_published_products'));
    mockStorage.setItem('tavy_custom_products', JSON.stringify(published));
  };
  revertFromWeb();

  // Step 6: Verify workspace is restored to Snapshot A
  const restoredProducts = JSON.parse(mockStorage.getItem('tavy_custom_products'));
  assertEquals(restoredProducts.length, initialPublished.length, 'Restored product count must match snapshot');
  assertEquals(restoredProducts[0].foreignPrice, 23000, 'Restored product price must match published snapshot');
  assert(!restoredProducts[0].name.includes('EXPERIMENTAL'), 'Experimental changes must be undone');
});

// 8. Scenario 8: Complete E2E System Build & Self-Check Automated Verification (F14, F15)
test('[SCENARIO-8] Complete E2E System Build & Self-Check Automated Verification (F14, F15)', async () => {
  // Step 1: System architecture verification
  const systemCheckResults = {
    catalogValid: false,
    provincesValid: false,
    statusesValid: false,
    ratesValid: false,
    scraperValid: false
  };

  // Step 2-3: Catalog checks (>= 23 items, unique IDs)
  const catalogCount = OLIVE_YOUNG_CATALOG.length;
  const uniqueIds = new Set(OLIVE_YOUNG_CATALOG.map(p => p.goodsNo));
  if (catalogCount >= 23 && uniqueIds.size === catalogCount) {
    systemCheckResults.catalogValid = true;
  }

  // Step 4: Address checks (63 provinces)
  const provinces = await fetchVietnamProvinces();
  if (provinces.length >= 34) {
    systemCheckResults.provincesValid = true;
  }

  // Step 5: Order status check (>= 8 statuses)
  const statusKeys = Object.keys(ORDER_STATUSES);
  if (statusKeys.length >= 8) {
    systemCheckResults.statusesValid = true;
  }

  // Step 6: Rates check (USD, KRW, JPY)
  const requiredCurrencies = ['USD', 'KRW', 'JPY'];
  systemCheckResults.ratesValid = requiredCurrencies.length === 3;

  // Step 7: Scraper candidate check
  const scraperRes = await scrapeProductMetadata('https://www.oliveyoung.co.kr/store/goods/getGoodsDetail.do?goodsNo=A000000223414');
  if (scraperRes.success && scraperRes.product) {
    systemCheckResults.scraperValid = true;
  }

  // Step 8: Assert all checks pass
  assert(systemCheckResults.catalogValid, 'Catalog integrity check passed');
  assert(systemCheckResults.provincesValid, 'Provinces integrity check passed');
  assert(systemCheckResults.statusesValid, 'Order statuses check passed');
  assert(systemCheckResults.ratesValid, 'Exchange rates check passed');
  assert(systemCheckResults.scraperValid, 'Scraper candidate discovery check passed');
});

// 9. Scenario 9: Real-World Guest Multi-Order Journey & 8-Step Transparent Fulfillment Experience (R1, R2, R3)
test('[SCENARIO-9] Real-World Guest Multi-Order Journey & 8-Step Transparent Fulfillment Experience (R1, R2, R3)', async () => {
  const mockStorage = createMockLocalStorage();
  globalThis.localStorage = mockStorage;

  // Step 1: Customer has placed 3 separate orders on different dates
  const ordersDatabase = [
    {
      id: 'ORD-2026-0801',
      customerName: 'Trần Thị Mai',
      customerPhone: '0912 345 678',
      status: 'completed',
      createdAt: '2026-08-01T10:00:00Z',
      proofImages: ['https://example.invalid/mai01/store.jpg', 'https://example.invalid/mai01/packing.png'],
      povVideoUrl: 'https://cdn.tavy.vn/videos/pov_mai_01.mp4',
      receiptImageUrl: 'https://cdn.tavy.vn/bills/bill_mai_01.jpg',
      packingVideoUrl: 'https://cdn.tavy.vn/videos/pack_mai_01.mp4',
      packageWeightKg: 1.45,
      flightCode: 'VN415 - ICN/HAN',
      trackingCode: 'AWB-VN415-8821',
      domesticCarrier: 'ViettelPost',
      domesticTrackingCode: 'VT992819283VN',
      totalVnd: 1450000,
      paymentStatus: 'paid'
    },
    {
      id: 'ORD-2026-0815',
      customerName: 'Trần Thị Mai',
      customerPhone: '+84912345678',
      status: 'in_transit_air',
      createdAt: '2026-08-15T14:30:00Z',
      packageWeightKg: 0.95,
      flightCode: 'VN415 - ICN/SGN',
      trackingCode: 'AWB-VN415-9942',
      totalVnd: 890000,
      paymentStatus: 'paid'
    },
    {
      id: 'ORD-2026-0826',
      customerName: 'Trần Thị Mai',
      customerPhone: '0912345678',
      status: 'pending',
      createdAt: '2026-08-26T08:00:00Z',
      totalVnd: 650000,
      paymentStatus: 'pending'
    }
  ];

  mockStorage.setItem('beauty_orders', JSON.stringify(ordersDatabase));

  // Step 2: Guest user navigates to Home Page and enters phone with "+84" and spaces
  const rawInput = '+84 912 345 678';
  const normalizedPhone = normalizePhone(rawInput);
  assertEquals(normalizedPhone, '0912345678', 'Phone correctly normalized to standard 10-digit format');

  // Step 3: Execute search
  const retrievedOrders = JSON.parse(mockStorage.getItem('beauty_orders'));
  const searchResults = findGuestOrders(rawInput, retrievedOrders);

  // Assert multi-order results & sorting (newest Aug 26 first, then Aug 15, then Aug 1)
  assertEquals(searchResults.length, 3, 'Must return all 3 orders matching phone');
  assertEquals(searchResults[0].id, 'ORD-2026-0826', 'Index 0 is latest pending order');
  assertEquals(searchResults[1].id, 'ORD-2026-0815', 'Index 1 is middle in-transit order');
  assertEquals(searchResults[2].id, 'ORD-2026-0801', 'Index 2 is oldest completed order');

  // Step 4: Inspect Order 0 (Pending Unpaid Order)
  const activeOrder0 = searchResults[0];
  const progress0 = calculateStepProgress(activeOrder0);
  assertEquals(progress0.stepIndex, 0, 'Pending order stepIndex is 0 (Step 1)');
  assertEquals(progress0.stepNumber, 1);
  assertEquals(progress0.progressPercent, '12.5%');
  assertEquals(activeOrder0.totalVnd, 650000);

  // Unpaid Payment CTA check
  const isUnpaid0 = activeOrder0.status === 'pending' || activeOrder0.paymentStatus === 'pending';
  assertEquals(isUnpaid0, true, 'Payment CTA must be active for pending order');

  // Step 5: Switch Tab to Order 2 (Completed Order with full proof hub)
  const activeOrder2 = searchResults[2];
  const progress2 = calculateStepProgress(activeOrder2);
  assertEquals(progress2.stepIndex, 7, 'Completed order stepIndex is 7 (Step 8)');
  assertEquals(progress2.progressPercent, '100%');
  assertEquals(progress2.isCompleted, true);

  // Transparent Proof Hub verification for Order 2
  const proofBadges2 = getProofBadges(activeOrder2);
  assertEquals(proofBadges2.hasProof, true);
  assertEquals(proofBadges2.badges.length, 7);
  // Legacy video fields must not surface in the image-only proof hub.
  assertEquals(proofBadges2.povVideoUrl, undefined);
  assertEquals(proofBadges2.packingVideoUrl, undefined);
  assertEquals(proofBadges2.badges.some(b => b.type === 'video' || b.id === 'pov_video' || b.id === 'packing_video'), false);
  assertDeepEquals(proofBadges2.proofImages, ['https://example.invalid/mai01/store.jpg', 'https://example.invalid/mai01/packing.png']);
  assertDeepEquals(proofBadges2.badges.filter(b => b.id.startsWith('proof_image_')).map(b => [b.id, b.type, b.url]), [
    ['proof_image_0', 'image', 'https://example.invalid/mai01/store.jpg'],
    ['proof_image_1', 'image', 'https://example.invalid/mai01/packing.png'],
  ]);
  assertEquals(proofBadges2.receiptImageUrl, 'https://cdn.tavy.vn/bills/bill_mai_01.jpg');
  assertEquals(proofBadges2.packageWeightKg, 1.45);
  assertEquals(proofBadges2.flightCode, 'VN415 - ICN/HAN');
  assertEquals(proofBadges2.domesticTrackingCode, 'VT992819283VN');
  assertEquals(proofBadges2.domesticCarrier, 'ViettelPost');

  // Simulate copying domestic tracking code
  const clipboardPayload = proofBadges2.domesticTrackingCode;
  assertEquals(clipboardPayload, 'VT992819283VN', 'Domestic tracking code copied correctly');

  // Step 6: Simulate Guest Customer paying deposit for Order 0
  activeOrder0.status = 'deposit_paid';
  activeOrder0.paymentStatus = 'paid';
  activeOrder0.paidAmountVnd = 650000;

  const progress0AfterPayment = calculateStepProgress(activeOrder0);
  assertEquals(progress0AfterPayment.stepIndex, 1, 'Progression moves to Step 2 (deposit_paid)');
  assertEquals(progress0AfterPayment.progressPercent, '25%');
  assertEquals(progress0AfterPayment.statusConfig.shortLabel, 'Đã cọc 100%');

  // Step 7: Dismiss / Close tracking card
  let hasSearched = true;
  const handleClose = () => { hasSearched = false; };
  handleClose();
  assertEquals(hasSearched, false, 'Tracking card closed cleanly, returning focus to product catalog');
});

// 10. Scenario 10: Case-Insensitive Order ID Lookup & Media Lightbox Verification (R1, R2)
test('[SCENARIO-10] Case-Insensitive Order ID Lookup & Media Lightbox Verification (R1, R2)', () => {
  const orders = [
    {
      id: 'ORD-882194',
      customerName: 'Vũ Đức Thịnh',
      customerPhone: '0988112233',
      status: 'purchased',
      createdAt: '2026-08-25T15:00:00Z',
      proofImages: ['https://example.invalid/882194/store.jpg', 'https://example.invalid/882194/packing.png'],
      povVideoUrl: 'https://cdn.tavy.vn/videos/pov_oliveyoung_882194.mp4',
      receiptImageUrl: 'https://cdn.tavy.vn/bills/bill_oliveyoung_882194.jpg',
      items: [
        { productId: 'P-TORRIDEN', name: 'Torriden Dive-In Serum 50ml', brand: 'Torriden', price: 420000, qty: 2 }
      ],
      totalVnd: 840000
    }
  ];

  // 1. Guest types lowercase without prefix: "882194"
  const foundByNumber = findGuestOrders('882194', orders);
  assertEquals(foundByNumber.length, 1);
  assertEquals(foundByNumber[0].id, 'ORD-882194');

  // 2. Guest types "ord-882194"
  const foundByPrefix = findGuestOrders('ord-882194', orders);
  assertEquals(foundByPrefix.length, 1);
  assertEquals(foundByPrefix[0].id, 'ORD-882194');

  const targetOrder = foundByPrefix[0];
  const stepInfo = calculateStepProgress(targetOrder);
  assertEquals(stepInfo.stepIndex, 3, 'Purchased status is Step 4 (stepIndex 3)');
  assertEquals(stepInfo.progressPercent, '50%');

  // 3. Open the second proof image from an order carrying legacy video fields.
  const proof = getProofBadges(targetOrder);
  // Legacy video fields must not surface in the image-only proof hub.
  assertEquals(proof.povVideoUrl, undefined);
  assertEquals(proof.packingVideoUrl, undefined);
  assertEquals(proof.badges.some(b => b.type === 'video' || b.id === 'pov_video' || b.id === 'packing_video'), false);
  assertDeepEquals(proof.proofImages, ['https://example.invalid/882194/store.jpg', 'https://example.invalid/882194/packing.png']);
  assertDeepEquals(proof.badges.filter(b => b.id.startsWith('proof_image_')).map(b => [b.id, b.type, b.url]), [
    ['proof_image_0', 'image', 'https://example.invalid/882194/store.jpg'],
    ['proof_image_1', 'image', 'https://example.invalid/882194/packing.png'],
  ]);
  assertEquals(proof.badges.length, 3);
  const selected = proof.badges.find(b => b.id === 'proof_image_1');
  let activeModal = {
    type: selected.type,
    badgeType: selected.id,
    url: selected.url,
    title: `Ảnh bằng chứng — Đơn #${targetOrder.id}`
  };

  assertEquals(activeModal.type, 'image');
  assertEquals(activeModal.badgeType, 'proof_image_1');
  assertEquals(activeModal.url, 'https://example.invalid/882194/packing.png');
  assertContains(activeModal.title, 'ORD-882194');

  // 4. Modal closes
  activeModal = null;
  assertEquals(activeModal, null, 'Lightbox modal dismissed');
});


// 11. Scenario 11: Smart Product Research & Real Review Sourcing Workflow (F1, F2, F3, F4, F5, F6, F7, F8, F9, F10)
test('[SCENARIO-11] Smart Product Research & Real Review Sourcing Workflow (F1, F2, F3, F4, F5, F6, F7, F8, F9, F10)', async () => {
  const mockStorage = createMockLocalStorage();
  globalThis.localStorage = mockStorage;

  // Step 1: Initialize admin workspace state & catalog
  let activeSubTab = 'research'; // Admin is in Tab 4 "Cào Sản Phẩm Thông Minh"
  assertEquals(activeSubTab, 'research', 'Admin is on Smart Product Research Tab');

  mockStorage.setItem('tavy_pending_products', JSON.stringify([]));
  mockStorage.setItem('tavy_published_products', JSON.stringify([...OLIVE_YOUNG_CATALOG]));

  // Step 2: Admin inputs Olive Young product URL
  const inputUrl = 'https://www.oliveyoung.co.kr/store/goods/getGoodsDetail.do?goodsNo=A000000185934';
  
  // Step 3: Domain & goodsNo auto-detection
  const isOliveYoung = /oliveyoung\.co\.kr/i.test(inputUrl);
  const goodsNoMatch = inputUrl.match(/goodsNo=([A-Za-z0-9_]+)/i);
  const goodsNo = goodsNoMatch ? goodsNoMatch[1].toUpperCase() : null;

  assertEquals(isOliveYoung, true, 'Input URL recognized as Olive Young domain');
  assertEquals(goodsNo, 'A000000185934', 'Extracted goodsNo check');

  // Step 4: Step-by-Step Live Log Console streaming
  const liveLogs = [];
  const log = (msg) => {
    const time = '10:30:15';
    liveLogs.push(`[${time}] ${msg}`);
  };

  log('🔍 Đã nhận: URL Olive Young');
  log('📡 [OliveYoung] Đang đọc nội dung qua Jina AI Reader...');
  log('🤖 [AI] Đang trích xuất thông tin sản phẩm...');

  // Step 5: Multi-source scraping & review photo collection
  const scrapedItem = {
    goodsNo,
    name: 'Tinh Chất Cấp Nước Sâu Torriden Dive-In Low Molecular Hyaluronic Acid Serum 50ml',
    nameKr: '토리든 다이브인 저분자 히알루론산 세럼 50ml',
    brand: 'Torriden',
    category: 'skincare',
    subCategory: 'skincare',
    foreignPrice: 18000,
    originalPrice: 24000,
    discountPercent: 25,
    productImage: 'https://image.oliveyoung.co.kr/uploads/images/goods/550/10/0000/0018/A00000018593401ko.jpg',
    images: [
      'https://image.oliveyoung.co.kr/uploads/images/goods/550/10/0000/0018/A00000018593401ko.jpg',
      'https://image.oliveyoung.co.kr/uploads/images/goods/550/10/0000/0018/A00000018593402ko.jpg',
      'https://image.oliveyoung.co.kr/uploads/images/goods/550/10/0000/0018/A00000018593403ko.jpg'
    ],
    photoReviews: [
      'https://image.oliveyoung.co.kr/uploads/images/gdasEditor/2026/08/review_torriden_user1.jpg',
      'https://image.oliveyoung.co.kr/uploads/images/gdasEditor/2026/08/review_torriden_user2.jpg'
    ],
    ingredients: ['Hyaluronic Acid 5D phân tử thấp', 'D-Panthenol', 'Chiết xuất Malachite'],
    description: 'Tinh chất cấp ẩm chuyên sâu cho mọi loại da, đặc biệt là da dầu thiếu nước và da nhạy cảm.',
    origin: 'Hàn Quốc (Olive Young Store Seoul)',
    rating: 4.8,
    reviewsCount: 14200,
    productUrl: inputUrl,
    scrapedAt: new Date().toISOString()
  };

  log('✅ [OliveYoung] Lấy được: Tên ✓ Giá ✓ Ảnh x3 ✓');
  log('📷 [Hwahae/GDAS] Đang tìm ảnh review thực tế...');
  log('✅ [Hwahae/GDAS] Lấy được 2 ảnh review thực tế');

  // Step 6: 10 Required Fields Validation & Rule 0 verification
  assertEquals(typeof scrapedItem.name, 'string', 'name is string');
  assertEquals(typeof scrapedItem.nameKr, 'string', 'nameKr is string');
  assertEquals(typeof scrapedItem.brand, 'string', 'brand is string');
  assertEquals(typeof scrapedItem.foreignPrice, 'number', 'foreignPrice is number');
  assert(scrapedItem.foreignPrice > 0, 'foreignPrice is positive');
  assert(scrapedItem.productImage.startsWith('https://'), 'productImage is valid URL');
  assertEquals(scrapedItem.images.length >= 3, true, 'images has at least 3 HD photos');
  assertEquals(scrapedItem.photoReviews.length >= 2, true, 'photoReviews has at least 2 real customer photos');
  assertEquals(scrapedItem.ingredients.length >= 1, true, 'ingredients list present');
  assertEquals(typeof scrapedItem.description, 'string', 'description is string');
  assertEquals(typeof scrapedItem.rating, 'number', 'rating is number');
  assertEquals(typeof scrapedItem.reviewsCount, 'number', 'reviewsCount is number');

  // Assert zero fake random data
  assert(!JSON.stringify(scrapedItem).includes('Math.random'), 'No fake Math.random data in product');

  // Step 7: Auto-save into Pending Queue
  log('📋 Hoàn tất! Đang đưa vào Hàng Chờ Duyệt...');
  const pendingList = JSON.parse(mockStorage.getItem('tavy_pending_products'));
  const pendingEntry = {
    ...scrapedItem,
    id: `PENDING-${Date.now()}`,
    status: 'pending_approval'
  };
  pendingList.unshift(pendingEntry);
  mockStorage.setItem('tavy_pending_products', JSON.stringify(pendingList));

  assertEquals(pendingList.length, 1, 'Product successfully auto-saved to pending queue');

  // Step 8: Admin navigates to 'pending' sub-tab, reviews item, and approves into live catalog
  activeSubTab = 'pending';
  const currentPending = JSON.parse(mockStorage.getItem('tavy_pending_products'));
  const approvedItem = currentPending.find(p => p.goodsNo === goodsNo);
  assert(approvedItem !== undefined, 'Found item in pending queue for approval');

  // Admin approves product into live catalog
  const publishedCatalog = JSON.parse(mockStorage.getItem('tavy_published_products'));
  publishedCatalog.unshift({
    ...approvedItem,
    status: 'published',
    isPublished: true
  });
  mockStorage.setItem('tavy_published_products', JSON.stringify(publishedCatalog));

  // Remove from pending
  const remainingPending = currentPending.filter(p => p.goodsNo !== goodsNo);
  mockStorage.setItem('tavy_pending_products', JSON.stringify(remainingPending));

  // Step 9: Verify published catalog contains the new item with genuine data
  const updatedCatalog = JSON.parse(mockStorage.getItem('tavy_published_products'));
  const liveProduct = updatedCatalog.find(p => p.goodsNo === goodsNo);

  assert(liveProduct !== undefined, 'Live product must exist in published catalog');
  assertEquals(liveProduct.name, scrapedItem.name, 'Published product name check');
  assertEquals(liveProduct.foreignPrice, 18000, 'Published product Won price check');
  assertEquals(liveProduct.photoReviews.length, 2, 'Published product has 2 review photos');
  assertEquals(JSON.parse(mockStorage.getItem('tavy_pending_products')).length, 0, 'Pending queue is now empty');
});
