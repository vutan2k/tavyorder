// 4 hub danh mục chuẩn SEO — dùng chung cho React và prerender
export const CATEGORY_HUBS = [
  {
    slug: 'cham-soc-da',
    name: 'Chăm sóc da',
    title: 'Mỹ phẩm chăm sóc da Hàn Quốc — Serum, kem dưỡng, mặt nạ',
    desc: 'Tổng hợp serum, kem dưỡng, toner, mặt nạ, tẩy trang và kem chống nắng Olive Young Hàn Quốc. Giá về tay minh bạch, order hộ trực tiếp.',
    cats: ['Chăm sóc da', 'Kem dưỡng da', 'Kem dưỡng', 'Serum', 'Serum & Tinh chất', 'Tinh chất', 'Tinh chất dưỡng da',
           'Sữa rửa mặt', 'Tẩy trang', 'Làm sạch', 'Mặt nạ', 'Toner', 'Toner & Toner Pad', 'Kem chống nắng'],
    catIds: ['skincare', 'serum', 'cream', 'mask', 'cleanser', 'toner_pad', 'suncare', 'makeup_remover'],
  },
  {
    slug: 'trang-diem',
    name: 'Trang điểm',
    title: 'Mỹ phẩm trang điểm Hàn Quốc — Son, cushion, kem nền',
    desc: 'Son môi, cushion, kem nền, phấn mắt, mascara và phấn má Hàn Quốc chính hãng từ Olive Young. Order hộ nhanh, giá minh bạch.',
    cats: ['Trang điểm', 'Trang điểm mắt', 'Son môi', 'Kem nền & Che khuyết', 'Kem nền', 'Cushion', 'Phấn nước (Cushion)',
           'Phấn má hồng', 'Phấn má', 'Mascara & Kẻ mắt', 'Phấn mắt', 'Phấn phủ kiềm dầu'],
    catIds: ['makeup', 'lipstick', 'foundation', 'cushion', 'eyeshadow', 'blush', 'powder', 'eye_makeup'],
  },
  {
    slug: 'toc-va-co-the',
    name: 'Chăm sóc tóc & cơ thể',
    title: 'Dầu gội, dưỡng thể, sữa tắm Hàn Quốc — Olive Young',
    desc: 'Dầu gội, dầu xả, serum tóc, sữa tắm và dưỡng thể Hàn Quốc. Hàng chính hãng từ Olive Young, order hộ về Việt Nam.',
    cats: ['Body & Hair', 'Chăm sóc tóc', 'Chăm sóc cơ thể'],
    catIds: ['hair_body', 'haircare', 'bodycare'],
  },
  {
    slug: 'nuoc-hoa',
    name: 'Nước hoa',
    title: 'Nước hoa Hàn Quốc — Eau de Parfum, nước hoa mini',
    desc: 'Nước hoa Hàn Quốc chính hãng: Eau de Parfum, nước hoa mini và body mist từ Olive Young. Order hộ, giá minh bạch.',
    cats: ['Nước hoa', 'Nước hoa & Hương thơm'],
    catIds: ['fragrance'],
  },
];

export function productInHub(product, hub) {
  if (!product) return false;
  if (/^nước hoa hồng/i.test(String(product.name || '').trim())) {
    if (hub.slug === 'nuoc-hoa') return false;
    if (hub.slug === 'cham-soc-da') return true;
  }
  const vi = String(product.category_vi || '').trim();
  const cat = String(product.category || '').trim();
  if (vi && hub.cats.includes(vi)) return true;
  if (cat && hub.catIds.includes(cat)) return true;
  return false;
}

export function getHub(slug) {
  return CATEGORY_HUBS.find((h) => h.slug === slug) || null;
}
