/**
 * Một số SKU nhập tay có tên sản phẩm tiếng Hàn (name/name_vi) do scrape thiếu bản dịch.
 * Chuẩn hoá tại đầu ra (sanitizeProducts) để mọi nơi hiển thị đều là tiếng Việt.
 */
import { localizeKoText } from './brandDisplay';

const PRODUCT_NAME_VI = {
  A000000166385: '[Hàm lượng fluor cao] Kem đánh răng Curaden Curaprox Enzycal 1450',
  A000000268740: 'Dầu gội Mongzal Bariscalp Rosemary 500ml',
  A000001003004: 'Bút đa năng 2 in 1 Tekira Art Pen kẻ mày & viền tóc (2 màu)',
  B000000258771: 'Set Starbucks Medium Winter Pack (Medium 50 túi + cốc sứ Holiday)',
};

const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;

export const getProductNameDisplay = (product) => {
  if (!product) return '';
  const raw = String(product.name_vi || product.name || '').trim();
  if (!raw) return '';
  if (!HANGUL.test(raw)) return raw;
  const key = String(product.goodsNo || product.id || '');
  return PRODUCT_NAME_VI[key] || raw;
};

export const localizeProductName = (product) => {
  if (!product) return product;
  let changed = false;
  const out = { ...product };

  const name = getProductNameDisplay(product);
  if (name && name !== (product.name_vi || product.name)) {
    out.name = name;
    out.name_vi = name;
    changed = true;
  }

  if (typeof product.description === 'string' && HANGUL.test(product.description)) {
    out.description = localizeKoText(product.description);
    changed = true;
  }
  if (typeof product.usage === 'string' && HANGUL.test(product.usage)) {
    out.usage = localizeKoText(product.usage);
    changed = true;
  }

  return changed ? out : product;
};
