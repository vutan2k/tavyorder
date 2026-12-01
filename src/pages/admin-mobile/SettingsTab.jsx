import React, { useContext, useState } from 'react';
import { AppContext } from '../../context/AppContext';
import { DEFAULT_BANK_ACCOUNTS } from '../../services/paymentService';

const SettingsTab = () => {
  const { rates, updateRates, logoutAdmin } = useContext(AppContext);
  const [fee, setFee] = useState(String(rates?.serviceFeePercent ?? 5));
  const [krw, setKrw] = useState(String(rates?.KRW?.rate ?? 19.5));
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const feeNum = Number(fee);
    const krwNum = Number(krw);
    if (!Number.isFinite(feeNum) || feeNum < 0 || feeNum > 100) { setMsg('Phí dịch vụ phải trong khoảng 0–100.'); return; }
    if (!Number.isFinite(krwNum) || krwNum <= 0) { setMsg('Tỷ giá phải lớn hơn 0.'); return; }
    setSaving(true);
    setMsg('');
    try {
      await updateRates({ ...rates, serviceFeePercent: feeNum, KRW: { ...(rates?.KRW || {}), rate: krwNum } });
      setMsg('Đã lưu cài đặt.');
    } catch (e) {
      setMsg(e?.message || 'Không lưu được cài đặt.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="am-sec">Vận hành</div>
      <div className="am-card" style={{ padding: 14 }}>
        <div className="am-field" style={{ marginTop: 0 }}>
          <label>Phí dịch vụ (%)</label>
          <input className="am-input" inputMode="decimal" value={fee} onChange={(e) => setFee(e.target.value)} />
        </div>
        <div className="am-field">
          <label>Tỷ giá KRW → VND</label>
          <input className="am-input" inputMode="decimal" value={krw} onChange={(e) => setKrw(e.target.value)} />
        </div>
        {msg && <div style={{ marginTop: 10, fontSize: 12.5, color: msg.includes('Đã') ? 'var(--am-ok)' : 'var(--am-danger)' }}>{msg}</div>}
        <button type="button" className="am-btn primary" onClick={save} disabled={saving} style={{ marginTop: 14, width: '100%' }}>
          {saving ? 'Đang lưu...' : 'Lưu cài đặt'}
        </button>
      </div>

      <div className="am-sec">Tài khoản nhận cọc</div>
      <div className="am-card">
        <div className="am-set">
          <div className="am-set-ic">🏦</div>
          <div className="am-col">
            <div className="am-set-t">{DEFAULT_BANK_ACCOUNTS.VN.bankName}</div>
            <div className="am-set-s">STK: {DEFAULT_BANK_ACCOUNTS.VN.accountNumber}</div>
          </div>
          <div className="am-set-v">{DEFAULT_BANK_ACCOUNTS.VN.accountHolder}</div>
        </div>
        <div className="am-set">
          <div className="am-set-ic">🇰🇷</div>
          <div className="am-col">
            <div className="am-set-t">{DEFAULT_BANK_ACCOUNTS.KR.bankName}</div>
            <div className="am-set-s">STK: {DEFAULT_BANK_ACCOUNTS.KR.accountNumber}</div>
          </div>
          <div className="am-set-v">{DEFAULT_BANK_ACCOUNTS.KR.accountHolder}</div>
        </div>
      </div>
      <div style={{ fontSize: 11.5, color: 'var(--am-muted)', padding: '0 4px' }}>
        Thông tin ngân hàng đang dùng cho trang thanh toán. Muốn đổi, sửa trong cấu hình thanh toán.
      </div>

      <div className="am-sec">Phiên đăng nhập</div>
      <div className="am-card">
        <button type="button" className="am-set" style={{ width: '100%', border: 0, background: 'none', fontFamily: 'inherit', cursor: 'pointer', textAlign: 'left' }} onClick={() => logoutAdmin?.()}>
          <div className="am-set-ic" style={{ background: 'var(--am-danger-soft)', color: 'var(--am-danger)' }}>↪</div>
          <div className="am-col">
            <div className="am-set-t" style={{ color: 'var(--am-danger)' }}>Đăng xuất</div>
            <div className="am-set-s">Kết thúc phiên trên thiết bị này</div>
          </div>
        </button>
      </div>

      <div style={{ fontSize: 11.5, color: 'var(--am-muted)', textAlign: 'center', padding: '6px 0' }}>TAVY Admin · bản mobile</div>
    </>
  );
};

export default SettingsTab;
