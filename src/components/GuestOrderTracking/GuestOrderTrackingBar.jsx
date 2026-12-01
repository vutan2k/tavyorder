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
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            enterKeyHint="search"
            maxLength={16}
            className="guest-tracking-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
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
