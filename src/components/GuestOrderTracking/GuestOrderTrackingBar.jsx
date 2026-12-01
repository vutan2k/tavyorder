import React, { useState } from 'react';
import { Search, X, Loader2, AlertCircle } from 'lucide-react';

/**
 * GuestOrderTrackingBar
 * Thanh tra cứu đơn cho khách vãng lai (SĐT hoặc mã đơn).
 * Props khớp OrdersPage: onSearch, onClear, initialQuery, isSearching, error.
 */
export default function GuestOrderTrackingBar({
  onSearch,
  onClear,
  initialQuery = '',
  isSearching = false,
  placeholder = 'Số điện thoại đặt hàng (VD: 0912345678)',
  error = ''
}) {
  const [query, setQuery] = useState(initialQuery || '');
  const [prevInitial, setPrevInitial] = useState(initialQuery);
  const [mode, setMode] = useState('phone'); // 'phone' | 'code'

  // Đồng bộ khi parent truyền giá trị mới (không setState trong useEffect)
  if (initialQuery !== prevInitial) {
    setPrevInitial(initialQuery);
    setQuery(initialQuery || '');
  }

  const handleSubmit = (e) => {
    if (e) e.preventDefault();
    const cleanQuery = query.trim();
    if (cleanQuery && !isSearching && onSearch) {
      onSearch(cleanQuery);
    }
  };

  const handleClear = () => {
    setQuery('');
    if (onClear) {
      onClear();
    }
  };

  return (
    <div className="guest-order-tracking-bar-container">
      <form onSubmit={handleSubmit} style={{ position: 'relative', width: '100%' }} noValidate>
        <div className="guest-tracking-wrapper">
          <Search
            className="guest-tracking-search-icon"
            size={20}
          />

          <input
            id="search-input-main"
            type={mode === 'phone' ? 'tel' : 'text'}
            inputMode={mode === 'phone' ? 'tel' : 'text'}
            autoComplete={mode === 'phone' ? 'tel' : 'off'}
            autoCapitalize={mode === 'code' ? 'characters' : 'off'}
            enterKeyHint="search"
            maxLength={26}
            className="guest-tracking-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={mode === 'phone' ? placeholder : 'Mã đơn hàng (VD: ORD-1795939647788-9717)'}
            aria-label="Tra cứu tiến độ đơn hàng"
            aria-invalid={Boolean(error)}
          />

          {query && !isSearching && (
            <button
              type="button"
              onClick={handleClear}
              className="guest-tracking-clear-btn"
              aria-label="Xóa tìm kiếm"
              title="Xóa nội dung"
            >
              <X size={16} />
            </button>
          )}

          <button
            type="submit"
            disabled={!query.trim() || isSearching}
            className="guest-tracking-submit-btn"
          >
            {isSearching ? (
              <>
                <Loader2 size={14} className="animate-spin" /> Đang tra...
              </>
            ) : (
              'Tra cứu'
            )}
          </button>
        </div>

        <div style={{ marginTop: '8px', textAlign: 'center' }}>
          <button
            type="button"
            onClick={() => {
              setMode(mode === 'phone' ? 'code' : 'phone');
              setQuery('');
              if (onClear) onClear();
            }}
            style={{
              background: 'none',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
              fontSize: '0.8rem',
              fontWeight: 600,
              color: 'var(--purple-primary, #6D28D9)',
              textDecoration: 'underline'
            }}
          >
            {mode === 'phone' ? 'Có mã đơn? Tra bằng mã đơn' : 'Tra bằng số điện thoại'}
          </button>
        </div>

        {error && (
          <div
            role="alert"
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              marginTop: '8px',
              fontSize: '0.84rem',
              color: '#B91C1C'
            }}
          >
            <AlertCircle size={15} /> {error}
          </div>
        )}
      </form>
    </div>
  );
}
