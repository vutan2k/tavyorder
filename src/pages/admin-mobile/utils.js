import { ORDER_STATUSES, ORDER_STEPS, getStatusConfig } from '../../data/orderStatuses';

export const fmtVnd = (n) => `${Math.round(Number(n) || 0).toLocaleString('vi-VN')}đ`;

export const fmtShort = (n) => {
  const v = Number(n) || 0;
  if (v >= 1000000) return `${(v / 1000000).toFixed(1).replace('.0', '')}tr`;
  if (v >= 1000) return `${Math.round(v / 1000)}k`;
  return String(v);
};

export const fmtDate = (v) => {
  if (!v) return '';
  const d = v?.toDate ? v.toDate() : new Date(v);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
};

export const startOfDay = (d = new Date()) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};

export const maskPhone = (p) => {
  const s = String(p || '');
  return s.length >= 7 ? `${s.slice(0, 4)} ${s.slice(4, 7)} ${s.slice(7)}` : s;
};

export const orderStatus = (o) => String(o?.status || 'pending');

export const statusLabel = (o) => {
  const cfg = getStatusConfig(orderStatus(o));
  return cfg?.shortLabel || cfg?.label || orderStatus(o);
};

export { ORDER_STATUSES, ORDER_STEPS, getStatusConfig };

export const statusTone = (status) => {
  if (['cancelled', 'refunded'].includes(status)) return 'danger';
  if (['pending', 'deposit_reported'].includes(status)) return 'warn';
  if (['completed', 'delivered'].includes(status)) return 'ok';
  if (['deposit_paid', 'purchased'].includes(status)) return 'ok';
  return 'muted';
};

export const depositEntry = (o) => {
  const tl = Array.isArray(o?.timeline) ? o.timeline : [];
  return tl.find((t) => ['deposit_paid', 'deposit_confirmed'].includes(String(t?.status))) || null;
};

export const depositTime = (o) => {
  const e = depositEntry(o);
  const raw = e?.at || o?.depositProofUploadedAt || o?.updatedAt || o?.createdAt;
  if (!raw) return null;
  const d = raw?.toDate ? raw.toDate() : new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
};

export const orderTotal = (o) => Number(o?.totalVnd ?? o?.totalAmount ?? 0) || 0;

export const customerName = (o) => o?.customerName || 'Khách';

export const itemCount = (o) => (Array.isArray(o?.items) ? o.items.reduce((s, i) => s + (Number(i?.qty ?? i?.quantity) || 1), 0) : 0);

export const productImage = (p) => p?.productImage || p?.imageUrl || p?.image || p?.thumbnail || '';

export const productName = (p) => p?.name || p?.goodsName || p?.title || 'Sản phẩm';

export const productSku = (p) => String(p?.goodsNo || p?.id || '');

export const productPriceVnd = (p) => Number(p?.priceVnd ?? p?.webPriceVnd ?? p?.price ?? 0) || 0;

export const productPriceKrw = (p) => Number(p?.foreignPrice ?? p?.priceKrw ?? p?.priceWon ?? p?.price ?? 0) || 0;

export const isSelling = (p) => p?.isPublished !== false && p?.isActive !== false && p?.status !== 'hidden' && p?.status !== 'archived';
