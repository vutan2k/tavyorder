import React, { useContext, useMemo, useState } from 'react';
import { AppContext } from '../../context/AppContext';
import { productImage, productName, productPriceKrw, productPriceVnd, productSku, isSelling, fmtVnd } from './utils';

const emptyForm = { name: '', sku: '', priceVnd: '', priceKrw: '', image: '', description: '' };
const IMG_FALLBACK = 'data:image/svg+xml;utf8,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56"><rect width="56" height="56" fill="#F1F3F7"/><path d="M18 38l7-8 5 5 4-4 6 7z" fill="#C3C9D6"/><circle cx="21" cy="20" r="3" fill="#C3C9D6"/></svg>');

const ProductsTab = () => {
  const { products = [], addProduct, updateProduct, deleteProduct } = useContext(AppContext);
  const [q, setQ] = useState('');
  const [onlySelling, setOnlySelling] = useState(true);
  const [editing, setEditing] = useState(null); // { sku, form, isNew }
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const sellingCount = useMemo(() => products.filter(isSelling).length, [products]);

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return products
      .filter((p) => (onlySelling ? isSelling(p) : true))
      .filter((p) => !term || [productName(p), productSku(p)].some((v) => String(v).toLowerCase().includes(term)));
  }, [products, q, onlySelling]);

  const openEdit = (p) => {
    setMsg('');
    setEditing({
      sku: productSku(p),
      isNew: false,
      form: {
        name: productName(p),
        sku: productSku(p),
        priceVnd: String(productPriceVnd(p) || ''),
        priceKrw: String(productPriceKrw(p) || ''),
        image: productImage(p),
        description: p.description || p.desc || ''
      }
    });
  };

  const save = async () => {
    const f = editing?.form;
    if (!f) return;
    if (!f.name.trim()) { setMsg('Tên sản phẩm không được trống.'); return; }
    setSaving(true);
    setMsg('');
    try {
      const payload = {
        name: f.name.trim(),
        priceVnd: Math.max(0, Math.round(Number(String(f.priceVnd).replace(/[^\d]/g, '')) || 0)),
        foreignPrice: Math.max(0, Math.round(Number(String(f.priceKrw).replace(/[^\d]/g, '')) || 0)),
        productImage: f.image.trim(),
        description: f.description.trim()
      };
      if (editing.isNew) {
        await addProduct({ ...payload, goodsNo: f.sku.trim() || `SP-${Date.now()}`, isPublished: true, status: 'published', category: 'cosmetics' });
      } else {
        await updateProduct(editing.sku, payload);
      }
      setEditing(null);
      setMsg('Đã lưu sản phẩm.');
    } catch (e) {
      setMsg(e?.message || 'Không lưu được sản phẩm.');
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!editing || editing.isNew) return;
    if (!window.confirm('Xoá sản phẩm này khỏi web?')) return;
    try {
      await deleteProduct(editing.sku);
      setEditing(null);
      setMsg('Đã xoá sản phẩm.');
    } catch (e) {
      setMsg(e?.message || 'Không xoá được sản phẩm.');
    }
  };

  const toggleSell = async (p) => {
    const sku = productSku(p);
    const next = !isSelling(p);
    setMsg('');
    setErrMsg('');
    try {
      await updateProduct(sku, { isPublished: next, isActive: next, status: next ? 'published' : 'hidden' });
    } catch (e) {
      setErrMsg(e?.message || 'Không đổi được trạng thái bán.');
    }
  };

  return (
    <>
      <div className="am-search">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#94A3B8" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm theo tên hoặc mã SP" inputMode="search" />
      </div>

      <div className="am-chips">
        <button type="button" className={`am-chip ${onlySelling ? 'on' : ''}`} onClick={() => setOnlySelling(true)}>Đang bán ({sellingCount})</button>
        <button type="button" className={`am-chip ${!onlySelling ? 'on' : ''}`} onClick={() => setOnlySelling(false)}>Tất cả ({products.length})</button>
      </div>

      {msg && <div style={{ fontSize: 12.5, color: 'var(--am-ok)' }}>{msg}</div>}
      {errMsg && <div style={{ fontSize: 12.5, color: 'var(--am-danger)' }}>{errMsg}</div>}
      {list.length === 0 && <div className="am-empty">Không có sản phẩm phù hợp.</div>}

      <div className="am-card" style={{ overflow: 'hidden' }}>
        {list.map((p) => {
          const img = productImage(p);
          return (
            <div key={productSku(p)} className="am-prod" onClick={() => openEdit(p)} role="button" tabIndex={0}>
              {img ? <img src={img} alt="" loading="lazy" onError={(e) => { e.currentTarget.onerror = null; e.currentTarget.src = IMG_FALLBACK; }} /> : <div className="ph">📦</div>}
              <div className="am-col">
                <div className="am-pname">{productName(p)}</div>
                <div className="am-psub">{fmtVnd(productPriceVnd(p))} · {productSku(p)}</div>
              </div>
              <span aria-hidden="true" style={{ color: 'var(--am-muted)', fontSize: 20, lineHeight: 1, marginLeft: 2 }}>›</span>
              <button
                type="button"
                className={`am-switch ${isSelling(p) ? '' : 'off'}`}
                aria-label={isSelling(p) ? 'Đang bán' : 'Đã ẩn'}
                onClick={(e) => { e.stopPropagation(); toggleSell(p); }}
              />
            </div>
          );
        })}
      </div>

      <button type="button" className="am-fab" aria-label="Thêm sản phẩm" onClick={() => { setMsg(''); setEditing({ isNew: true, sku: '', form: { ...emptyForm } }); }}>+</button>

      {editing && (
        <div className="am-sheet" onClick={(e) => { if (e.target === e.currentTarget) setEditing(null); }}>
          <div className="am-sheet-box">
            <div className="am-grab" />
            <div className="am-sheet-title">{editing.isNew ? 'Thêm sản phẩm' : 'Sửa sản phẩm'}</div>

            <div className="am-field" style={{ marginTop: 0 }}>
              <label>Tên sản phẩm</label>
              <input className="am-input" value={editing.form.name} onChange={(e) => setEditing((prev) => ({ ...prev, form: { ...prev.form, name: e.target.value } }))} />
            </div>
            <div className="am-field">
              <label>Mã SKU</label>
              <input className="am-input" value={editing.form.sku} disabled={!editing.isNew} onChange={(e) => setEditing((prev) => ({ ...prev, form: { ...prev.form, sku: e.target.value } }))} placeholder="Để trống sẽ tự tạo" />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <div className="am-field">
                <label>Giá bán (VND)</label>
                <input className="am-input" inputMode="numeric" value={editing.form.priceVnd} onChange={(e) => setEditing((prev) => ({ ...prev, form: { ...prev.form, priceVnd: e.target.value } }))} />
              </div>
              <div className="am-field">
                <label>Giá gốc (KRW)</label>
                <input className="am-input" inputMode="numeric" value={editing.form.priceKrw} onChange={(e) => setEditing((prev) => ({ ...prev, form: { ...prev.form, priceKrw: e.target.value } }))} />
              </div>
            </div>
            <div className="am-field">
              <label>Link ảnh</label>
              <input className="am-input" value={editing.form.image} onChange={(e) => setEditing((prev) => ({ ...prev, form: { ...prev.form, image: e.target.value } }))} placeholder="https://..." />
            </div>
            <div className="am-field">
              <label>Mô tả</label>
              <textarea className="am-input" value={editing.form.description} onChange={(e) => setEditing((prev) => ({ ...prev, form: { ...prev.form, description: e.target.value } }))} />
            </div>

            {msg && <div style={{ marginTop: 10, fontSize: 12.5, color: 'var(--am-danger)' }}>{msg}</div>}

            <div style={{ display: 'flex', gap: 9, marginTop: 16 }}>
              {!editing.isNew && <button type="button" className="am-btn ghost" onClick={remove}>Xoá</button>}
              <button type="button" className="am-btn primary" onClick={save} disabled={saving}>{saving ? 'Đang lưu...' : 'Lưu'}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default ProductsTab;
