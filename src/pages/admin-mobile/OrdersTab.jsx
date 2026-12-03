import React, { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { AppContext } from '../../context/AppContext';
import { uploadOrderImage, compressImageToDataUrl } from '../../services/storageService';
import { getOrderMedia } from '../../services/dbService';
import { getOrderStepIndex } from '../../data/orderStatuses';
import {
  ORDER_STEPS, ORDER_STATUSES, statusLabel, statusTone, fmtVnd, fmtDate,
  orderTotal, customerName, maskPhone, itemCount, depositTime
} from './utils';

const FILTERS = [{ key: 'all', label: 'Tất cả' }, ...ORDER_STEPS.map((s) => ({ key: s.key, label: s.shortLabel })), { key: 'cancelled', label: 'Đã huỷ' }];

const OrdersTab = ({ initialFilter = 'all', openOrderId = null, onConsumeOpen }) => {
  const { orders = [], updateOrderStatus, updateOrderTracking } = useContext(AppContext);
  const [q, setQ] = useState('');
  const [media, setMedia] = useState(null);
  const [filter, setFilter] = useState(initialFilter);
  const [selectedId, setSelectedId] = useState(openOrderId);
  const [savingStatus, setSavingStatus] = useState('');
  const [statusSheet, setStatusSheet] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState('');
  const fileRef = useRef(null);

  React.useEffect(() => {
    setFilter(initialFilter || 'all');
  }, [initialFilter]);

  React.useEffect(() => {
    if (openOrderId) {
      setSelectedId(openOrderId);
      onConsumeOpen?.();
    }
  }, [openOrderId, onConsumeOpen]);

  const selected = orders.find((o) => o.id === selectedId) || null;

  const list = useMemo(() => {
    const term = q.trim().toLowerCase();
    return orders
      .filter((o) => (filter === 'all' ? true : String(o.status) === filter))
      .filter((o) => {
        if (!term) return true;
        return [o.id, o.customerName, o.customerPhone, o.trackingCode, o.domesticTrackingCode]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(term));
      })
      .sort((a, b) => {
        const ta = a.createdAt?.toDate ? a.createdAt.toDate() : new Date(a.createdAt || 0);
        const tb = b.createdAt?.toDate ? b.createdAt.toDate() : new Date(b.createdAt || 0);
        return tb - ta;
      });
  }, [orders, q, filter]);

  const changeStatus = async (status) => {
    if (!selected) return;
    setSavingStatus(status);
    setMsg('');
    try {
      await updateOrderStatus(selected.id, status);
      setStatusSheet(false);
      setMsg('Đã cập nhật trạng thái.');
    } catch (e) {
      setMsg(e?.message || 'Không cập nhật được trạng thái.');
    } finally {
      setSavingStatus('');
    }
  };

  useEffect(() => {
    let alive = true;
    if (!selected?.id) { setMedia(null); return () => { alive = false; }; }
    if (!selected.hasDepositProof && !selected.depositProofImage) { setMedia(null); return () => { alive = false; }; }
    getOrderMedia(selected.id).then((m) => { if (alive) setMedia(m); });
    return () => { alive = false; };
  }, [selected?.id, selected?.hasDepositProof, selected?.depositProofImage]);

  const uploadProof = async (files) => {
    if (!selected || !files?.length) return;
    setUploading(true);
    setMsg('');
    try {
      const MAX_IMAGES = 12;
      const current = selected.proofImages || [];
      const currentThumbs = Array.isArray(selected.proofThumbs) ? selected.proofThumbs : [];
      const room = Math.max(0, MAX_IMAGES - current.length);
      if (room === 0) {
        setMsg(`Đơn đã có tối đa ${MAX_IMAGES} ảnh.`);
        return;
      }

      const urls = [];
      const thumbs = [];
      let existing = current.filter((u) => String(u).startsWith('data:image')).length;
      let firstErr = '';
      for (const file of Array.from(files).slice(0, Math.min(6, room))) {
        if (!/^image\//.test(file.type || '')) continue;
        try {
          const res = await uploadOrderImage(file, selected.id, 'proof');
          urls.push(res.url);
          thumbs.push(res.thumbUrl || '');
        } catch (e) {
          if (existing < 2) {
            urls.push(await compressImageToDataUrl(file));
            thumbs.push('');
            existing += 1;
          } else {
            firstErr = e?.message || 'Tải ảnh thất bại';
          }
        }
      }
      if (urls.length) {
        await updateOrderTracking(selected.id, {
          proofImages: [...current, ...urls],
          proofThumbs: [...currentThumbs, ...thumbs]
        });
        setMsg(`Đã thêm ${urls.length} ảnh.`);
      } else {
        setMsg(firstErr || 'Không tải được ảnh.');
      }
    } catch (e) {
      setMsg(e?.message || 'Không lưu được ảnh.');
    } finally {
      setUploading(false);
    }
  };

  const removeProof = async (idx) => {
    if (!selected) return;
    const next = (selected.proofImages || []).filter((_, i) => i !== idx);
    const nextThumbs = (Array.isArray(selected.proofThumbs) ? selected.proofThumbs : []).filter((_, i) => i !== idx);
    try {
      await updateOrderTracking(selected.id, { proofImages: next, proofThumbs: nextThumbs });
      setMsg('Đã xoá ảnh.');
    } catch (e) {
      setMsg(e?.message || 'Không xoá được ảnh.');
    }
  };

  if (selected) {
    const stepIdx = getOrderStepIndex(selected);
    const tone = statusTone(String(selected.status));
    const tl = [...(Array.isArray(selected.timeline) ? selected.timeline : [])].reverse();
    const proof = Array.isArray(selected.proofImages) ? selected.proofImages : [];
    const proofThumbList = Array.isArray(selected.proofThumbs) ? selected.proofThumbs : [];
    return (
      <>
        <div className="am-ov-head">
          <button type="button" className="am-back" onClick={() => setSelectedId(null)}>‹ Đơn hàng</button>
        </div>
        <div className="am-detail">
          <div className="am-card">
            <div className="am-dhead">
              <div className="am-code">{selected.id}</div>
              <div className="am-dname">{customerName(selected)}</div>
              <div className="am-dphone">{maskPhone(selected.customerPhone)}</div>
              <div className="am-dmoney">{fmtVnd(orderTotal(selected))} <span style={{ fontSize: 12, color: 'var(--am-muted)', fontWeight: 600 }}>đ</span></div>
              <div style={{ marginTop: 8 }}><span className={`am-pill ${tone}`}><span className="dot" />{statusLabel(selected)}</span></div>
            </div>
            <div className="am-steps">
              {ORDER_STEPS.map((s, i) => (
                <div key={s.key} className={`am-step ${i < stepIdx ? 'done' : ''} ${i === stepIdx ? 'cur' : ''}`}>
                  <div className="d">✓</div>
                  <div className="lbl">{s.shortLabel}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="am-sec">Sản phẩm ({itemCount(selected)})</div>
          <div className="am-card" style={{ padding: '4px 14px' }}>
            {(selected.items || []).map((it, i) => (
              <div key={i} className="am-row" style={{ cursor: 'default' }}>
                <div className="am-col">
                  <div className="am-t1">{it.name || it.goodsName || 'Sản phẩm'}</div>
                  <div className="am-t2">{it.option || it.variant || `SL: ${it.qty || it.quantity || 1}`}</div>
                </div>
                <div className="am-right"><div className="am-money">{fmtVnd(it.priceVnd || it.totalVnd || 0)}</div></div>
              </div>
            ))}
          </div>

          {(selected.hasDepositProof || selected.depositProofImage || media?.depositProofImage) && (
            <>
              <div className="am-sec">Ảnh cọc khách gửi</div>
              <div className="am-card" style={{ padding: 14 }}>
                <a href={media?.depositProofImage || selected.depositProofImage} target="_blank" rel="noreferrer" style={{ display: 'block' }}>
                  <img
                    src={media?.depositProofThumb || media?.depositProofImage || selected.depositProofImage}
                    alt="Ảnh cọc khách gửi"
                    loading="lazy"
                    decoding="async"
                    style={{ width: '100%', maxHeight: 260, objectFit: 'contain', borderRadius: 10, background: '#fff', border: '1px solid var(--am-line)' }}
                  />
                </a>
                <div style={{ fontSize: 12, color: 'var(--am-muted)', marginTop: 6 }}>
                  Bấm ảnh để xem lớn{selected.depositProofUploadedAt ? ` · Gửi ${fmtDate(selected.depositProofUploadedAt)}` : ''}
                </div>
              </div>
            </>
          )}

          <div className="am-sec">Ảnh bằng chứng gửi khách</div>
          <div className="am-card" style={{ padding: 14 }}>
            {proof.length === 0 && <div style={{ fontSize: 13, color: 'var(--am-muted)', marginBottom: 10 }}>Chưa có ảnh. Khách sẽ thấy ảnh ngay khi lưu.</div>}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {proof.map((url, idx) => (
                <div key={`${url}-${idx}`} style={{ position: 'relative', width: 68, height: 68, borderRadius: 10, overflow: 'hidden', border: '1px solid var(--am-line)' }}>
                  <img
                    src={proofThumbList[idx] || url}
                    alt=""
                    loading="lazy"
                    decoding="async"
                    style={{ width: '100%', height: '100%', objectFit: 'cover', cursor: 'zoom-in' }}
                    onClick={() => window.open(url, '_blank')}
                  />
                  <button type="button" onClick={() => removeProof(idx)} style={{ position: 'absolute', top: 2, right: 2, width: 18, height: 18, borderRadius: '50%', border: 0, background: 'rgba(0,0,0,.65)', color: '#fff', fontSize: 11, lineHeight: '18px', padding: 0 }}>×</button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={uploading}
                style={{ width: 68, height: 68, borderRadius: 10, border: '1.5px dashed #C4B5FD', background: '#FCFBFF', color: 'var(--am-accent)', fontSize: 11, fontWeight: 600, cursor: 'pointer' }}
              >
                {uploading ? '...' : '+ Ảnh'}
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => { const files = Array.from(e.target.files || []); e.target.value = ''; uploadProof(files); }}
              />
            </div>
            {msg && <div style={{ marginTop: 10, fontSize: 12.5, color: msg.includes('Đã') ? 'var(--am-ok)' : 'var(--am-danger)' }}>{msg}</div>}
          </div>

          <div className="am-sec">Lịch sử cập nhật</div>
          <div className="am-card am-tl">
            {tl.length === 0 && <div className="am-empty">Chưa có cập nhật.</div>}
            {tl.map((t, i) => (
              <div key={i} className={`am-tl-item ${i ? 'old' : ''}`}>
                <div className="am-tl-dot" />
                <div>
                  <div className="am-tl-t">{ORDER_STATUSES[t.status]?.shortLabel || t.note || String(t.status || '')}</div>
                  <div className="am-tl-s">{fmtDate(t.at)} · {t.by === 'admin' ? 'admin' : t.by === 'system' ? 'hệ thống' : (t.by || 'admin')}{t.note ? ` · ${t.note}` : ''}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="am-actions">
          <button type="button" className="am-btn ghost" onClick={() => setStatusSheet(true)}>Đổi trạng thái</button>
          <button type="button" className="am-btn primary" onClick={() => fileRef.current?.click()} disabled={uploading}>
            {uploading ? 'Đang tải...' : 'Thêm ảnh bằng chứng'}
          </button>
        </div>

        {statusSheet && (
          <div className="am-sheet" onClick={(e) => { if (e.target === e.currentTarget) setStatusSheet(false); }}>
            <div className="am-sheet-box">
              <div className="am-grab" />
              <div className="am-sheet-title">Đổi trạng thái đơn</div>
              {ORDER_STEPS.map((s) => {
                const st = ORDER_STATUSES[s.key];
                return (
                  <button key={s.key} type="button" className={`am-opt ${String(selected.status) === s.key ? 'on' : ''}`} disabled={Boolean(savingStatus)} onClick={() => changeStatus(s.key)}>
                    <span>{st?.shortLabel || s.shortLabel}</span>
                    <span style={{ fontSize: 12, color: 'var(--am-muted)' }}>{savingStatus === s.key ? 'Đang lưu...' : String(selected.status) === s.key ? 'Hiện tại' : ''}</span>
                  </button>
                );
              })}
              {msg && <div style={{ marginTop: 10, fontSize: 12.5, color: 'var(--am-danger)' }}>{msg}</div>}
            </div>
          </div>
        )}
      </>
    );
  }

  return (
    <>
      <div className="am-search">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="#94A3B8" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tìm SĐT, tên hoặc mã đơn" inputMode="search" />
      </div>

      <div className="am-chips">
        {FILTERS.map((f) => (
          <button key={f.key} type="button" className={`am-chip ${filter === f.key ? 'on' : ''}`} onClick={() => setFilter(f.key)}>{f.label}</button>
        ))}
      </div>

      {list.length === 0 && <div className="am-empty">Không có đơn phù hợp.</div>}

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {list.map((o) => (
          <button key={o.id} type="button" className="am-order" onClick={() => { setMsg(''); setSelectedId(o.id); }}>
            <div className="am-o-top">
              <div>
                <div className="am-code">{o.id}</div>
                <div className="am-name">{customerName(o)}</div>
                <div className="am-meta">{maskPhone(o.customerPhone)} · {itemCount(o)} SP</div>
              </div>
              <span className={`am-pill ${statusTone(String(o.status))}`}><span className="dot" />{statusLabel(o)}</span>
            </div>
            <div className="am-o-foot">
              <div style={{ fontSize: 11.5, color: 'var(--am-muted)' }}>
                {depositTime(o) ? `Cọc ${fmtDate(depositTime(o))}` : 'Chưa cọc'}
                {Array.isArray(o.proofImages) && o.proofImages.length > 0 ? ` · ${o.proofImages.length} ảnh` : ''}
              </div>
              <div className="am-money">{fmtVnd(orderTotal(o))}</div>
            </div>
          </button>
        ))}
      </div>
    </>
  );
};

export default OrdersTab;
