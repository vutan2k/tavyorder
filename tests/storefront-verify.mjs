// node tests/storefront-verify.mjs — exercise the real verifier with an offline transport.
import { registerHooks } from 'node:module';
import assert from 'node:assert/strict';
const transport = `
        export const getManifestEntry = async item => ({source:'oy', goodsNo:item.goodsNo});
        export const postVerify = async items => ({results: items.flatMap(item =>
          item.goodsNo === 'missing' ? [] : [{ok: true, salePrice: Number(item.goodsNo), soldOut: item.goodsNo === '99'}]
        )});
`;
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier === './livePrice' && context.parentURL.endsWith('/services/priceVerify.js')) {
      return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(transport) };
    }
    return next(specifier, context);
  }
});
try {
  const { default: verifyCart } = await import('../src/services/priceVerify.js');
  const check = async (...ids) => (await verifyCart(ids.map(goodsNo => ({goodsNo, foreignPrice:100})))).ok;
  assert.equal(await check('100'), true);
  assert.equal(await check('100','missing'), false, 'partial batch');
  assert.equal(await check('missing'), false, 'empty results');
  assert.equal(await check('100','100','100','100','missing'), false, 'missing second batch');
  assert.equal(await check('0'), false, 'invalid price');
  assert.equal(await check('99'), false, 'sold out');
  console.log('PASS complete, partial, empty, multi-batch, zero, sold-out checks');
} finally {
  hooks.deregister();
}
