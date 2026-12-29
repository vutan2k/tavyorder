/**
 * Tìm kiếm sản phẩm chạy hoàn toàn trên client.
 * Index được dựng lại mỗi khi danh sách sản phẩm realtime thay đổi (onSnapshot),
 * nên thêm/xoá/đổi tên sản phẩm không cần build hay deploy lại.
 */

// Nhóm đồng nghĩa Việt <-> Anh. Mọi cụm đều được chuẩn hoá trước khi so khớp.
const SYNONYM_GROUPS = [
  ['duong am', 'cap am', 'moisturizing', 'moisturiser', 'moisturizer', 'moisture', 'hydration', 'hydrating'],
  ['kem duong', 'cream', 'lotion'],
  ['tinh chat', 'serum', 'ampoule', 'essence'],
  ['mat na', 'mask', 'sheet mask'],
  ['rua mat', 'sua rua mat', 'cleanser', 'cleansing foam', 'foam cleanser'],
  ['tay trang', 'makeup remover', 'cleansing oil', 'cleansing balm'],
  ['chong nang', 'sunscreen', 'sun cream', 'sunblock', 'spf'],
  ['mun', 'acne', 'tri mun', 'acne prone'],
  ['da kho', 'dry skin', 'kho'],
  ['da dau', 'oily skin', 'nhon'],
  ['da hon hop', 'combination skin'],
  ['da nhay cam', 'sensitive skin'],
  ['chong lao hoa', 'anti aging', 'anti-aging', 'lao hoa'],
  ['duong trang', 'whitening', 'brightening', 'sang da'],
  ['se khit lo chan long', 'pore', 'lo chan long'],
  ['son', 'lip', 'lipstick', 'lip tint'],
  ['mat', 'eye', 'eye cream'],
  ['dau goi', 'shampoo'],
  ['dau xa', 'conditioner'],
  ['duong the', 'body lotion', 'body cream'],
  ['nuoc hoa hong', 'toner'],
  ['xa phong', 'cleansing bar'],
  ['thuc pham chuc nang', 'supplement', 'vien uong'],
  ['vitamin c', 'vit c'],
  ['retinol', 'retinoid'],
  ['niacinamide', 'vitamin b3'],
  ['hyaluronic', 'ha', 'hyaluronic acid'],
  ['ceramide', 'ceramides'],
  ['peptide', 'peptides'],
  ['collagen'],
  ['phuc hoi', 'repair', 'recovery'],
  ['cap am sau', 'deep moisture'],
  ['trang diem', 'makeup', 'cosmetic'],
  ['hon hop', 'combo', 'set'],
];

const norm = (input) => String(input == null ? '' : input)
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[đĐ]/g, 'd')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ')
  .trim();

const GROUP_LOOKUP = new Map();
for (const group of SYNONYM_GROUPS) {
  for (const phrase of group) GROUP_LOOKUP.set(norm(phrase), group.map(norm));
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Levenshtein giới hạn maxDist, thoát sớm để giữ tốc độ khi gõ nhanh.
function withinDistance(a, b, maxDist = 1) {
  if (Math.abs(a.length - b.length) > maxDist) return false;
  let prev = new Array(b.length + 1);
  let cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    cur[0] = i;
    let rowMin = cur[0];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (cur[j] < rowMin) rowMin = cur[j];
    }
    if (rowMin > maxDist) return false;
    const tmp = prev; prev = cur; cur = tmp;
  }
  return prev[b.length] <= maxDist;
}

function buildEntry(product) {
  const name = norm([
    product.name,
    product.name_vi,
    product.nameKr,
    product.name_kr,
  ].filter(Boolean).join(' '));

  const brand = norm([
    product.brand,
    product.brand_vi,
    product.brand_kr,
  ].filter(Boolean).join(' '));

  const category = norm([
    product.category,
    product.category_vi,
    product.subCategory,
  ].filter(Boolean).join(' '));

  const options = norm((Array.isArray(product.options) ? product.options : [])
    .map((o) => [o?.name_vi, o?.name, o?.name_kr].filter(Boolean).join(' '))
    .join(' '));

  const detail = norm([
    String(product.description || '').slice(0, 700),
    String(product.usage || '').slice(0, 200),
  ].join(' '));

  return {
    product,
    name,
    brand,
    category,
    options,
    detail,
    nameWords: name ? name.split(' ') : [],
  };
}

export function buildSearchIndex(products) {
  if (!Array.isArray(products)) return [];
  return products
    .filter((p) => p && p.isActive !== false && p.status !== 'archived' && !p.archivedAt)
    .map(buildEntry);
}

function expandQuery(queryNorm) {
  const variants = new Set([queryNorm]);
  for (const [phrase, group] of GROUP_LOOKUP.entries()) {
    if (queryNorm === phrase || queryNorm.includes(` ${phrase} `) || queryNorm.startsWith(`${phrase} `) || queryNorm.endsWith(` ${phrase}`)) {
      group.forEach((g) => variants.add(g));
    }
  }
  for (const token of queryNorm.split(' ')) {
    const group = GROUP_LOOKUP.get(token);
    if (group) group.forEach((g) => variants.add(g));
  }
  return Array.from(variants);
}

function fieldHit(haystack, hayWords, token) {
  if (!haystack) return 0;
  if (haystack === token) return 1;
  if (haystack.startsWith(token)) return 0.92;
  if (new RegExp(`(^| )${escapeRe(token)}`).test(haystack)) return 0.82;
  if (haystack.includes(token)) return 0.62;
  if (token.length >= 4 && hayWords) {
    for (const word of hayWords) {
      if (Math.abs(word.length - token.length) <= 1 && withinDistance(word, token, 1)) return 0.42;
    }
  }
  return 0;
}

/**
 * @param {Array} index  kết quả buildSearchIndex()
 * @param {string} rawQuery
 * @param {number} limit
 */
export function searchProductIndex(index, rawQuery, limit = 24) {
  const q = norm(rawQuery);
  if (!q || q.length < 1) return [];

  // Treat an explicit face-wash query as a phrase. In Vietnamese "mặt"
  // and "mắt" both normalize to "mat", so partial matches include eye cream.
  const faceWash = q === 'sua rua mat' || q === 'rua mat';
  const variants = faceWash ? GROUP_LOOKUP.get(q) : expandQuery(q);
  const tokens = q.split(' ').filter((t) => t.length >= 2);
  const scored = [];

  for (const entry of index) {
    if (faceWash && !variants.some(term =>
      (` ${entry.name || entry.category} `).includes(` ${term} `)
    )) continue;
    let score = 0;
    let matchedTokens = 0;

    for (const token of tokens) {
      let best = 0;
      for (const variant of variants) {
        const parts = variant.split(' ');
        const probe = faceWash || parts.length > 1 ? variant : token;
        const nameScore = fieldHit(entry.name, entry.nameWords, probe);
        const brandScore = fieldHit(entry.brand, null, probe);
        const catScore = fieldHit(entry.category, null, probe);
        const optScore = fieldHit(entry.options, null, probe);
        const detailScore = fieldHit(entry.detail, null, probe);
        const total = nameScore * 10 + brandScore * 6 + catScore * 4 + optScore * 3 + detailScore * 1;
        if (total > best) best = total;
      }
      if (best > 0) matchedTokens += 1;
      score += best;
    }

    if (!score) continue;

    const coverage = tokens.length ? matchedTokens / tokens.length : 0;
    score *= 0.35 + 0.65 * coverage;

    if (entry.name === q) score += 40;
    else if (entry.name.startsWith(q)) score += 22;
    else if (entry.name.includes(q)) score += 12;

    scored.push({ product: entry.product, score });
  }

  scored.sort((a, b) => b.score - a.score || String(a.product.name || '').localeCompare(String(b.product.name || '')));
  return scored.slice(0, limit);
}
