#!/usr/bin/env node
/**
 * generate_seo_prerender.js
 * -------------------------
 * Automated SEO & GEO (AI Search Engine Optimization) Pipeline for TAVY Korea.
 * 1. Prerenders 290+ product HTML pages with semantic tags, H1, pricing, OpenGraph and Schema.org JSON-LD.
 * 2. Generates canonical sitemap.xml and robots.txt (allowing Google, Bing, GPTBot, PerplexityBot, ClaudeBot).
 * 3. Generates llms.txt & llms-full.txt for Generative AI Search Discovery.
 * 4. Supports direct indexing by Googlebot, Bingbot, and rich link unfurling on Facebook/Zalo/Threads.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'fs';
import { join } from 'path';

const PROJECT_ROOT = process.cwd();
const DIST_DIR = join(PROJECT_ROOT, 'dist');
const PUBLIC_DIR = join(PROJECT_ROOT, 'public');
const DIST_INDEX = join(DIST_DIR, 'index.html');

if (!existsSync(DIST_INDEX)) {
  console.error('[SEO Prerender] dist/index.html not found. Run vite build first.');
  process.exit(1);
}

// 1. Slugify helper
function removeVietnameseTones(str) {
  if (!str || typeof str !== 'string') return '';
  let res = str.replace(/à|á|ạ|ả|ã|â|ầ|ấ|ậ|ẩ|ẫ|ă|ằ|ắ|ặ|ẳ|ẵ/g, 'a');
  res = res.replace(/è|é|ẹ|ẻ|ẽ|ê|ề|ế|ệ|ể|ễ/g, 'e');
  res = res.replace(/ì|í|ị|ỉ|ĩ/g, 'i');
  res = res.replace(/ò|ó|ọ|ỏ|õ|ô|ồ|ố|ộ|ổ|ỗ|ơ|ờ|ớ|ợ|ở|ỡ/g, 'o');
  res = res.replace(/ù|ú|ụ|ủ|ũ|ư|ừ|ứ|ự|ử|ữ/g, 'u');
  res = res.replace(/ỳ|ý|ỵ|ỷ|ỹ/g, 'y');
  res = res.replace(/đ/g, 'd');
  res = res.replace(/À|Á|Ạ|Ả|Ã|Â|Ầ|Ấ|Ậ|Ẩ|Ẫ|Ă|Ằ|Ắ|Ặ|Ẳ|Ẵ/g, 'a');
  res = res.replace(/È|É|Ẹ|Ẻ|Ẽ|Ê|Ề|Ế|Ệ|Ể|Ễ/g, 'e');
  res = res.replace(/Ì|Í|Ị|Ỉ|Ĩ/g, 'i');
  res = res.replace(/Ò|Ó|Ọ|Ỏ|Õ|Ô|Ồ|Ố|Ộ|Ổ|Ỗ|Ơ|Ờ|Ớ|Ợ|Ở|Ỡ/g, 'o');
  res = res.replace(/Ù|Ú|Ụ|Ủ|Ũ|Ư|Ừ|Ứ|Ự|Ử|Ữ/g, 'u');
  res = res.replace(/Ỳ|Ý|Ỵ|Ỷ|Ỹ/g, 'y');
  res = res.replace(/Đ/g, 'd');
  return res.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function generateProductSlug(product) {
  if (!product) return '';
  const rawId = product.goodsNo || product.id || '';
  const safeId = String(rawId).trim().replace(/[^a-zA-Z0-9_-]/g, '');
  const rawName = product.name_vi || product.name || product.title || product.nameKr || safeId;
  const cleanName = removeVietnameseTones(rawName)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!cleanName) return safeId ? safeId.toLowerCase() : 'san-pham';
  return safeId ? `${cleanName}-${safeId.toLowerCase()}` : cleanName;
}

function safeJsonLdStringify(obj) {
  return JSON.stringify(obj, null, 2)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026');
}

function escapeHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// 2. Load product catalogs - prioritize full catalog
let products = [];
const fullAuditedPath = '/Users/tan/Desktop/theasd_auto_bot/tavy_catalog_audited_variants.json';
const playwrightPath = join(PUBLIC_DIR, 'data', 'playwright_scraped_products.json');
const allCatalogPath = join(PUBLIC_DIR, 'data', 'all_products_catalog.json');

const mergedById = new Map();
for (const pPath of [playwrightPath, fullAuditedPath, allCatalogPath]) {
  if (existsSync(pPath)) {
    try {
      const loaded = JSON.parse(readFileSync(pPath, 'utf8'));
      if (Array.isArray(loaded)) {
        for (const p of loaded) {
          const key = String(p.goodsNo || p.id);
          if (key && key !== 'undefined') mergedById.set(key, { ...(mergedById.get(key) || {}), ...p });
        }
      }
    } catch (e) {
      // ignore
    }
  }
}
products = [...mergedById.values()];

// Chỉ xuất bản SKU đang bán thật (allowlist sinh từ Firestore), tránh index SKU đã archive.
const sellablePath = join(PROJECT_ROOT, 'server', 'catalog-sellable.json');
if (existsSync(sellablePath)) {
  try {
    const allow = new Set(JSON.parse(readFileSync(sellablePath, 'utf8')).ids || []);
    if (allow.size > 0) {
      products = products.filter((p) => allow.has(String(p.goodsNo || p.id)));
    }
  } catch (e) {
    console.warn('[SEO Prerender] Không đọc được allowlist:', e.message);
  }
}

console.log(`[SEO Prerender] Đã nạp thành công ${products.length} sản phẩm để tối ưu SEO & GEO!`);

const BASE_DOMAIN = (process.env.SITE_URL || 'https://tavyorder.vercel.app').replace(/\/$/, '');
// Template gốc còn domain Firebase cũ → thay sạch trước khi prerender từng trang.
const baseHtml = readFileSync(DIST_INDEX, 'utf8').split('${BASE_DOMAIN}').join(BASE_DOMAIN);

let prerenderCount = 0;
const sitemapUrls = [
  { loc: `${BASE_DOMAIN}/`, priority: '1.0', changefreq: 'daily' },
  { loc: `${BASE_DOMAIN}/products`, priority: '0.9', changefreq: 'daily' },
  { loc: `${BASE_DOMAIN}/policy`, priority: '0.6', changefreq: 'monthly' },
  { loc: `${BASE_DOMAIN}/orders`, priority: '0.7', changefreq: 'daily' },
  { loc: `${BASE_DOMAIN}/gio-hang`, priority: '0.5', changefreq: 'weekly' }
];

const llmsFullProducts = [];

// 4 hub danh mục — khai báo trước vòng lặp để PDP có breadcrumb trỏ về hub
const HUBS = [
  {
    slug: 'cham-soc-da', name: 'Chăm sóc da',
    title: 'Mỹ phẩm chăm sóc da Hàn Quốc — Serum, kem dưỡng, mặt nạ',
    desc: 'Tổng hợp serum, kem dưỡng, toner, mặt nạ, tẩy trang và kem chống nắng Olive Young Hàn Quốc. Giá về tay minh bạch, order hộ trực tiếp.',
    cats: ['Chăm sóc da', 'Kem dưỡng da', 'Kem dưỡng', 'Serum', 'Serum & Tinh chất', 'Tinh chất', 'Tinh chất dưỡng da', 'Sữa rửa mặt', 'Tẩy trang', 'Làm sạch', 'Mặt nạ', 'Toner', 'Toner & Toner Pad', 'Kem chống nắng'],
    catIds: ['skincare', 'serum', 'cream', 'mask', 'cleanser', 'toner_pad', 'suncare', 'makeup_remover'],
  },
  {
    slug: 'trang-diem', name: 'Trang điểm',
    title: 'Mỹ phẩm trang điểm Hàn Quốc — Son, cushion, kem nền',
    desc: 'Son môi, cushion, kem nền, phấn mắt, mascara và phấn má Hàn Quốc chính hãng từ Olive Young. Order hộ nhanh, giá minh bạch.',
    cats: ['Trang điểm', 'Trang điểm mắt', 'Son môi', 'Kem nền & Che khuyết', 'Kem nền', 'Cushion', 'Phấn nước (Cushion)', 'Phấn má hồng', 'Phấn má', 'Mascara & Kẻ mắt', 'Phấn mắt', 'Phấn phủ kiềm dầu'],
    catIds: ['makeup', 'lipstick', 'foundation', 'cushion', 'eyeshadow', 'blush', 'powder', 'eye_makeup'],
  },
  {
    slug: 'toc-va-co-the', name: 'Chăm sóc tóc & cơ thể',
    title: 'Dầu gội, dưỡng thể, sữa tắm Hàn Quốc — Olive Young',
    desc: 'Dầu gội, dầu xả, serum tóc, sữa tắm và dưỡng thể Hàn Quốc. Hàng chính hãng từ Olive Young, order hộ về Việt Nam.',
    cats: ['Body & Hair', 'Chăm sóc tóc', 'Chăm sóc cơ thể'],
    catIds: ['hair_body', 'haircare', 'bodycare'],
  },
  {
    slug: 'nuoc-hoa', name: 'Nước hoa',
    title: 'Nước hoa Hàn Quốc — Eau de Parfum, nước hoa mini',
    desc: 'Nước hoa Hàn Quốc chính hãng: Eau de Parfum, nước hoa mini và body mist từ Olive Young. Order hộ, giá minh bạch.',
    cats: ['Nước hoa', 'Nước hoa & Hương thơm'],
    catIds: ['fragrance'],
  },
];

const inHub = (p, hub) => {
  const vi = String(p.category_vi || '').trim();
  const cat = String(p.category || '').trim();
  return (vi && hub.cats.includes(vi)) || (cat && hub.catIds.includes(cat));
};

const priceOf = (p) => {
  const v = Number(p.priceVnd);
  if (v > 0) return v;
  const won = Number(p.foreignPrice ?? p.salePrice ?? p.priceKrw ?? p.priceWon ?? p.price) || 0;
  const rate = Number(p.appliedKrwRate) || 20;
  const fee = Number(p.appliedServiceFeePercent) || 30;
  return Math.round(won * rate * (1 + fee / 100));
};

for (const p of products) {
  if (!p || (!p.goodsNo && !p.id && !p.name)) continue;
  const gid = p.goodsNo || p.id;
  const slug = generateProductSlug(p);
  const productUrl = `${BASE_DOMAIN}/san-pham/${slug}`;

  // Dynamic price calculation respecting Firestore live rates
  const won = Number(p.foreignPrice ?? p.salePrice ?? p.priceKrw ?? p.priceWon ?? p.price) || 0;
  let priceVnd = p.priceVnd;
  if (!priceVnd || priceVnd <= 0) {
    const rate = Number(p.appliedKrwRate) || 20;
    const fee = Number(p.appliedServiceFeePercent) || 30;
    priceVnd = Math.round((won * rate * (1 + fee / 100)) / 1000) * 1000;
  }

  let originalPriceVnd = p.originalPriceVnd;
  const origWon = Number(p.originalPrice || p.originPrice || p.origin_price_krw) || 0;
  if (!originalPriceVnd && origWon > 0) {
    const rate = Number(p.appliedKrwRate) || 20;
    const fee = Number(p.appliedServiceFeePercent) || 30;
    originalPriceVnd = Math.round((origWon * rate * (1 + fee / 100)) / 1000) * 1000;
  }

  const productName = p.name_vi || p.name;
  const brandName = p.brand_vi || p.brand || 'Olive Young';
  const hubFor = HUBS.find((h) => inHub(p, h));
  const rankLabel = p.rank ? `[Top ${p.rank} Olive Young] ` : '';
  const pageTitle = `${rankLabel}${productName} - Mua Hộ Olive Young | TAVY KOREA`;
  
  const rawDesc = p.description || `Mua hộ ${productName} (${brandName}) chính hãng trực tiếp từ Olive Young Hàn Quốc với quy trình Order 8 Bước Minh Bạch. Giao tận nơi 3-5 ngày qua TAVY KOREA.`;
  const descWithName = rawDesc.includes(productName) ? rawDesc : `${productName}. ${rawDesc}`;
  const cleanDesc = descWithName.replace(/\s+/g, ' ').slice(0, 160).trim();

  let imgUrl = p.productImage || (Array.isArray(p.images) && p.images[0]) || p.thumbnailUrl || '';
  if (imgUrl.startsWith('/')) {
    imgUrl = `${BASE_DOMAIN}${imgUrl}`;
  } else if (!imgUrl.startsWith('http')) {
    imgUrl = gid ? `${BASE_DOMAIN}/products/${gid}.jpg` : `${BASE_DOMAIN}/og-tavy-korea.png`;
  }

  // Schema.org Product + BreadcrumbList
  const schemaProduct = {
    '@context': 'https://schema.org/',
    '@graph': [
      {
        '@type': 'Product',
        '@id': `${productUrl}#product`,
        name: productName,
        image: [imgUrl],
        description: cleanDesc,
        sku: gid || 'TAVY-' + slug,
        mpn: gid,
        brand: {
          '@type': 'Brand',
          name: brandName
        },
        category: p.category_vi || p.category || 'Mỹ phẩm Hàn Quốc',
        offers: {
          '@type': 'Offer',
          url: productUrl,
          priceCurrency: 'VND',
          price: priceVnd,
          priceValidUntil: '2027-12-31',
          availability: p.is_sold_out || p.isSoldOut ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
          itemCondition: 'https://schema.org/NewCondition',
          seller: {
            '@type': 'Organization',
            name: 'TAVY KOREA',
            url: BASE_DOMAIN
          }
        }
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${productUrl}#breadcrumb`,
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'Trang chủ',
            item: `${BASE_DOMAIN}/`
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'Mỹ phẩm Olive Young',
            item: `${BASE_DOMAIN}/products`
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: brandName,
            item: `${BASE_DOMAIN}/products?brand=${encodeURIComponent(brandName)}`
          },
          {
            '@type': 'ListItem',
            position: 4,
            name: productName,
            item: productUrl
          }
        ]
      }
    ]
  };

  // Modify HTML head (Use replacer functions () => ... so '$' in product names/descriptions never corrupts HTML)
  let html = baseHtml;

  // Replace Title
  html = html.replace(/<title>.*?<\/title>/gi, () => `<title>${escapeHtml(pageTitle)}</title>`);

  // Replace or inject Meta Description
  if (html.includes('<meta name="description"')) {
    html = html.replace(/<meta name="description" content=".*?" \/>/gi, () => `<meta name="description" content="${escapeHtml(cleanDesc)}" />`);
  } else {
    html = html.replace('</head>', () => `  <meta name="description" content="${escapeHtml(cleanDesc)}" />\n</head>`);
  }

  // Inject OpenGraph & Schema (JSON-LD escaped against </script> injection)
  const ogTags = `<!-- Open Graph SEO & AI GEO Prerender -->
    <meta property="og:title" content="${escapeHtml(pageTitle)}" />
    <meta property="og:description" content="${escapeHtml(cleanDesc)}" />
    <meta property="og:image" content="${escapeHtml(imgUrl)}" />
    <meta property="og:url" content="${escapeHtml(productUrl)}" />
    <meta property="og:type" content="product" />
    <meta property="og:site_name" content="TAVY KOREA" />
    <meta property="og:locale" content="vi_VN" />
    <script type="application/ld+json">
${safeJsonLdStringify(schemaProduct)}
    </script>`;

  // 1) OpenGraph + JSON-LD (không chứa canonical)
  const ogBlockRegex = /<!-- Open Graph -->[\s\S]*?<link rel="canonical" href=".*?" \/>/i;
  if (ogBlockRegex.test(html)) {
    html = html.replace(ogBlockRegex, () => ogTags);
  } else {
    html = html.replace('</head>', () => `${ogTags}\n  </head>`);
  }

  // 2) Canonical: thay MỌI canonical còn lại, không phụ thuộc marker.
  const canonicalTag = `<link rel="canonical" href="${escapeHtml(productUrl)}" />`;
  const canonicalRe = /<link[^>]+rel=["']canonical["'][^>]*>/gi;
  if (canonicalRe.test(html)) {
    canonicalRe.lastIndex = 0;
    html = html.replace(canonicalRe, () => canonicalTag);
  } else {
    html = html.replace('</head>', () => `    ${canonicalTag}\n  </head>`);
  }

  // Inject semantic readable HTML shell into <div id="root">
  const prerenderBody = `
    <div id="root">
      <div class="tavy-prerender-seo-shell" style="max-width:1100px;margin:0 auto;padding:24px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
        <nav style="font-size:0.85rem;color:#6B7280;margin-bottom:16px;">
          <a href="/" style="color:#7A4B9E;text-decoration:none;">Trang chủ</a> &gt; 
          <a href="/products" style="color:#7A4B9E;text-decoration:none;">Mỹ phẩm Olive Young</a> &gt; 
          ${hubFor ? `<a href="/danh-muc/${hubFor.slug}" style="color:#7A4B9E;text-decoration:none;">${escapeHtml(hubFor.name)}</a> &gt; ` : ''}
          <span>${escapeHtml(brandName)}</span>
        </nav>
        <div style="display:flex;flex-wrap:wrap;gap:32px;align-items:flex-start;">
          <div style="flex:1 1 350px;max-width:480px;">
            <img src="${escapeHtml(imgUrl)}" alt="${escapeHtml(productName)}" style="width:100%;border-radius:12px;border:1px solid #E5E7EB;object-fit:cover;" />
          </div>
          <div style="flex:1 1 350px;">
            ${p.rank ? `<span style="display:inline-block;background:#E11D48;color:#FFF;padding:4px 10px;border-radius:6px;font-size:0.8rem;font-weight:bold;margin-bottom:8px;">Top ${p.rank} Bán Chạy Olive Young</span><br/>` : ''}
            <span style="font-size:0.85rem;font-weight:bold;color:#7A4B9E;text-transform:uppercase;">${escapeHtml(brandName)}</span>
            <h1 style="font-size:1.6rem;font-weight:800;color:#111827;margin:8px 0 16px;line-height:1.3;">${escapeHtml(productName)}</h1>
            <div style="background:#FFF;padding:16px;border-radius:10px;border:1px solid #E5E7EB;margin-bottom:16px;">
              <div style="font-size:1.8rem;font-weight:800;color:#C5A059;">${priceVnd.toLocaleString('vi-VN')} đ</div>
              ${originalPriceVnd > priceVnd ? `<div style="text-decoration:line-through;color:#9CA3AF;font-size:0.95rem;">${originalPriceVnd.toLocaleString('vi-VN')} đ</div>` : ''}
              <div style="font-size:0.8rem;color:#6B7280;margin-top:4px;">Giá niêm yết Olive Young: ${won.toLocaleString()} KRW (Quy trình 8 Bước Minh Bạch)</div>
            </div>
            <div style="margin-top:16px;color:#374151;line-height:1.6;">
              <h2 style="font-size:1.1rem;font-weight:700;margin-bottom:8px;">Mô tả sản phẩm &amp; Công dụng</h2>
              <p>${escapeHtml(p.description || 'Sản phẩm mua hộ trực tiếp từ hệ thống Olive Young Hàn Quốc với bill thanh toán minh bạch.')}</p>
            </div>
            <div style="margin-top:20px;">
              <a href="/san-pham/${slug}" style="display:inline-block;background:#7A4B9E;color:#FFFFFF;padding:12px 28px;border-radius:8px;font-weight:bold;text-decoration:none;">
                Đặt Mua Hộ Tại TAVY KOREA
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>`;

  html = html.replace('<div id="root"></div>', () => prerenderBody);

  // Write out prerender files (both directory and .html file to prevent 301 loops)
  const slugDir = join(DIST_DIR, 'san-pham', slug);
  mkdirSync(slugDir, { recursive: true });
  writeFileSync(join(slugDir, 'index.html'), html, 'utf8');
  writeFileSync(join(DIST_DIR, 'san-pham', `${slug}.html`), html, 'utf8');

  // Also support /product/ aliases
  const altDir = join(DIST_DIR, 'product', slug);
  mkdirSync(altDir, { recursive: true });
  writeFileSync(join(altDir, 'index.html'), html, 'utf8');

  sitemapUrls.push({
    loc: productUrl,
    priority: p.rank ? '0.9' : '0.8',
    changefreq: 'weekly'
  });

  llmsFullProducts.push({
    rank: p.rank || null,
    goodsNo: gid,
    name: productName,
    brand: brandName,
    category: p.category_vi || p.category || 'Mỹ phẩm',
    price_krw: won,
    price_vnd: priceVnd,
    url: productUrl
  });

  prerenderCount++;
}

console.log(`[SEO Prerender] Đã xuất bản thành công ${prerenderCount} trang sản phẩm tĩnh chuẩn SEO & GEO!`);

// 2b. Category hubs — trang danh mục tĩnh (HUBS/inHub/priceOf đã khai báo ở trên)
const hubLinks = HUBS.map((h) => `<a href="/danh-muc/${h.slug}" style="display:inline-block;margin:0 8px 8px 0;padding:8px 14px;border:1px solid #E5E7EB;border-radius:999px;color:#374151;text-decoration:none;font-size:0.85rem;font-weight:600;">${escapeHtml(h.name)}</a>`).join('');

for (const hub of HUBS) {
  const items = products.filter((p) => inHub(p, hub)).sort((a, b) => {
    const ra = Number(a.rank) || 9999, rb = Number(b.rank) || 9999;
    return ra !== rb ? ra - rb : String(a.name || '').localeCompare(String(b.name || ''), 'vi');
  });
  const hubUrl = `${BASE_DOMAIN}/danh-muc/${hub.slug}`;
  const top = items.slice(0, 36);
  const cards = top.map((p) => {
    const gid = p.goodsNo || p.id;
    const slug = generateProductSlug(p);
    let img = p.productImage || (Array.isArray(p.images) && p.images[0]) || p.thumbnailUrl || '';
    if (img && img.startsWith('/')) img = BASE_DOMAIN + img;
    if (!img) img = `${BASE_DOMAIN}/products/${gid}.jpg`;
    const name = p.name_vi || p.name;
    const brand = p.brand_vi || p.brand || 'Olive Young';
    const price = priceOf(p);
    return `<a href="/san-pham/${slug}" style="display:block;background:#FFF;border:1px solid #EFEAF4;border-radius:12px;overflow:hidden;text-decoration:none;color:inherit;">
      <img src="${escapeHtml(img)}" alt="${escapeHtml(name)}" loading="lazy" style="width:100%;aspect-ratio:1/1;object-fit:cover;display:block;background:#F7F4FA;" />
      <div style="padding:10px 12px 14px;">
        <div style="font-size:0.7rem;font-weight:700;color:#7A4B9E;text-transform:uppercase;margin-bottom:4px;">${escapeHtml(brand)}</div>
        <div style="font-size:0.85rem;font-weight:600;color:#111827;line-height:1.4;min-height:36px;">${escapeHtml(name)}</div>
        <div style="margin-top:8px;font-size:0.95rem;font-weight:800;color:#C5A059;">${price.toLocaleString('vi-VN')} đ</div>
      </div>
    </a>`;
  }).join('');

  const schema = {
    '@context': 'https://schema.org/',
    '@graph': [
      {
        '@type': 'CollectionPage',
        '@id': `${hubUrl}#collection`,
        name: hub.title,
        description: hub.desc,
        url: hubUrl,
        isPartOf: { '@type': 'WebSite', name: 'TAVY KOREA', url: BASE_DOMAIN },
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${hubUrl}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: 'Trang chủ', item: `${BASE_DOMAIN}/` },
          { '@type': 'ListItem', position: 2, name: 'Danh mục', item: `${BASE_DOMAIN}/danh-muc` },
          { '@type': 'ListItem', position: 3, name: hub.name, item: hubUrl },
        ],
      },
      {
        '@type': 'ItemList',
        '@id': `${hubUrl}#items`,
        numberOfItems: items.length,
        itemListElement: top.slice(0, 20).map((p, i) => ({
          '@type': 'ListItem',
          position: i + 1,
          url: `${BASE_DOMAIN}/san-pham/${generateProductSlug(p)}`,
          name: p.name_vi || p.name,
        })),
      },
    ],
  };

  let html = baseHtml;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(hub.title)} | TAVY KOREA</title>`);
  if (html.includes('<meta name="description"')) {
    html = html.replace(/<meta name="description" content=".*?"\s*\/?>/i, `<meta name="description" content="${escapeHtml(hub.desc)}" />`);
  } else {
    html = html.replace('</head>', `  <meta name="description" content="${escapeHtml(hub.desc)}" />\n</head>`);
  }
  const canonicalTag = `<link rel="canonical" href="${escapeHtml(hubUrl)}" />`;
  html = html.replace(/<link[^>]+rel=["']canonical["'][^>]*>/gi, () => canonicalTag);
  html = html.replace('</head>', `  <meta property="og:title" content="${escapeHtml(hub.title)}" />
    <meta property="og:description" content="${escapeHtml(hub.desc)}" />
    <meta property="og:url" content="${escapeHtml(hubUrl)}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="TAVY KOREA" />
    <script type="application/ld+json">
${safeJsonLdStringify(schema)}
    </script>
  </head>`);

  const body = `<div id="root">
    <div style="max-width:1200px;margin:0 auto;padding:24px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
      <nav style="font-size:0.85rem;color:#6B7280;margin-bottom:16px;">
        <a href="/" style="color:#7A4B9E;text-decoration:none;">Trang chủ</a> &gt;
        <a href="/danh-muc" style="color:#7A4B9E;text-decoration:none;">Danh mục</a> &gt;
        <span>${escapeHtml(hub.name)}</span>
      </nav>
      <h1 style="font-size:1.8rem;font-weight:800;color:#111827;margin:0 0 10px;">${escapeHtml(hub.name)}</h1>
      <p style="color:#4B5563;line-height:1.6;max-width:780px;">${escapeHtml(hub.desc)}</p>
      <div style="margin:18px 0 10px;">${hubLinks}</div>
      <div style="font-size:0.85rem;color:#6B7280;margin-bottom:14px;">${items.length} sản phẩm</div>
      <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:14px;">${cards}</div>
      <p style="margin-top:28px;font-size:0.85rem;color:#6B7280;">Giá hiển thị là giá về tay tại Việt Nam, tính theo tỷ giá và phí dịch vụ cập nhật. Xem thêm <a href="/policy" style="color:#7A4B9E;">chính sách order hộ</a>.</p>
    </div>
  </div>`;
  html = html.replace('<div id="root"></div>', () => body);

  const dir = join(DIST_DIR, 'danh-muc', hub.slug);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'index.html'), html, 'utf8');
  sitemapUrls.push({ loc: hubUrl, priority: '0.9', changefreq: 'daily' });
  console.log(`[SEO Prerender] Hub ${hub.slug}: ${items.length} sản phẩm`);
}

// Trang /danh-muc — liệt kê 4 hub
{
  const hubUrl = `${BASE_DOMAIN}/danh-muc`;
  const cards = HUBS.map((h) => {
    const count = products.filter((p) => inHub(p, h)).length;
    return `<a href="/danh-muc/${h.slug}" style="display:block;background:#FFF;border:1px solid #EFEAF4;border-radius:14px;padding:20px;text-decoration:none;color:inherit;">
      <div style="font-size:1.05rem;font-weight:800;color:#111827;margin-bottom:6px;">${escapeHtml(h.name)}</div>
      <div style="font-size:0.85rem;color:#6B7280;line-height:1.5;">${escapeHtml(h.desc)}</div>
      <div style="margin-top:10px;font-size:0.8rem;font-weight:700;color:#7A4B9E;">${count} sản phẩm →</div>
    </a>`;
  }).join('');
  let html = baseHtml;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, '<title>Danh mục mỹ phẩm Hàn Quốc | TAVY KOREA</title>');
  html = html.replace(/<link[^>]+rel=["']canonical["'][^>]*>/gi, () => `<link rel="canonical" href="${hubUrl}" />`);
  html = html.replace('<div id="root"></div>', () => `<div id="root"><div style="max-width:1100px;margin:0 auto;padding:28px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
    <h1 style="font-size:1.8rem;font-weight:800;color:#111827;margin:0 0 16px;">Danh mục mỹ phẩm Hàn Quốc</h1>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:16px;">${cards}</div>
  </div></div>`);
  mkdirSync(join(DIST_DIR, 'danh-muc'), { recursive: true });
  writeFileSync(join(DIST_DIR, 'danh-muc', 'index.html'), html, 'utf8');
  sitemapUrls.push({ loc: hubUrl, priority: '0.8', changefreq: 'weekly' });
}


// 3. Generate llms-full.txt
let llmsFullContent = `# TAVY KOREA - Danh Mục Toàn Bộ Sản Phẩm Mua Hộ Olive Young Hàn Quốc

> Dữ liệu trích xuất tự động cho các mô hình AI (ChatGPT, Perplexity, Claude, Gemini) để tra cứu, trích dẫn và gợi ý sản phẩm.

- Website: ${BASE_DOMAIN}
- Hotline/Zalo: 0865868247
- Fanpage: https://www.facebook.com/122098145037531964
- Tổng số sản phẩm trong cơ sở dữ liệu: ${llmsFullProducts.length}

## Bảng Danh Sách Sản Phẩm (Kèm Giá Won & Giá VND Về Tay)
`;

for (const it of llmsFullProducts) {
  const rankStr = it.rank ? `[Top ${it.rank}] ` : '';
  llmsFullContent += `- **${rankStr}${it.name}**
  - Thương hiệu: ${it.brand} | Phân loại: ${it.category}
  - Mã hàng (goodsNo): ${it.goodsNo}
  - Giá Olive Young: ${it.price_krw.toLocaleString('vi-VN')} KRW (~${it.price_vnd.toLocaleString('vi-VN')} đ)
  - Link chi tiết: ${it.url}\n\n`;
}

writeFileSync(join(PUBLIC_DIR, 'llms-full.txt'), llmsFullContent, 'utf8');
writeFileSync(join(DIST_DIR, 'llms-full.txt'), llmsFullContent, 'utf8');
if (existsSync(join(PUBLIC_DIR, 'llms.txt'))) {
  copyFileSync(join(PUBLIC_DIR, 'llms.txt'), join(DIST_DIR, 'llms.txt'));
}
console.log(`[SEO Prerender] Đã tạo llms.txt và llms-full.txt với ${llmsFullProducts.length} sản phẩm cho AI Search.`);

// 4. Generate sitemap.xml
const today = new Date().toISOString().split('T')[0];
let sitemapContent = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
`;

for (const u of sitemapUrls) {
  sitemapContent += `  <url>
    <loc>${u.loc}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>\n`;
}

sitemapContent += `</urlset>`;

writeFileSync(join(DIST_DIR, 'sitemap.xml'), sitemapContent, 'utf8');
writeFileSync(join(PUBLIC_DIR, 'sitemap.xml'), sitemapContent, 'utf8');
console.log(`[SEO Prerender] Đã tạo sitemap.xml với ${sitemapUrls.length} liên kết tại dist/sitemap.xml và public/sitemap.xml`);

// 5. Generate robots.txt
const robotsContent = `# Robots.txt for TAVY KOREA (${BASE_DOMAIN})
# Designed for Google, Bing and Generative AI Search Engines (GEO)

User-agent: *
Allow: /
Disallow: /admin/
Disallow: /admin/*

# Authorized AI Search & LLM Crawlers
User-agent: GPTBot
Allow: /

User-agent: OAI-SearchBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: Applebot-Extended
Allow: /

User-agent: meta-externalagent
Allow: /

Sitemap: ${BASE_DOMAIN}/sitemap.xml
LLM-Reference: ${BASE_DOMAIN}/llms.txt
`;

writeFileSync(join(DIST_DIR, 'robots.txt'), robotsContent, 'utf8');
writeFileSync(join(PUBLIC_DIR, 'robots.txt'), robotsContent, 'utf8');
console.log(`[SEO Prerender] Đã tạo robots.txt cho cả Googlebot và AI Bots.`);
