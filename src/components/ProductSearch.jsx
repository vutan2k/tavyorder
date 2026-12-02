import React, { useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Search, X, ArrowRight } from 'lucide-react';
import { AppContext } from '../context/AppContext';
import { buildSearchIndex, searchProductIndex } from '../utils/productSearch';
import { formatVnd } from '../utils/priceCalculator';
import { getProductUrl } from '../utils/slugify';
import { getBrandDisplay } from '../utils/brandDisplay';

const QUICK_CHIPS = ['Kem dưỡng', 'Mặt nạ', 'Chống nắng', 'Serum', 'Sâm nấm'];

function priceVnd(product, rate) {
  const won = Number(product?.foreignPrice ?? product?.priceKrw ?? product?.priceWon ?? product?.price) || 0;
  return won > 0 ? Math.round(won * rate) : 0;
}

function useSearchData() {
  const { products, rates } = useContext(AppContext);
  const navigate = useNavigate();

  const rate = useMemo(() => {
    const base = rates?.KRW?.rate || rates?.krwRate || 19.5;
    const fee = rates?.serviceFeePercent !== undefined ? rates.serviceFeePercent : 5;
    return base * (1 + fee / 100);
  }, [rates]);

  const index = useMemo(() => buildSearchIndex(products || []), [products]);

  const pick = useCallback((product) => {
    navigate(getProductUrl(product));
  }, [navigate]);

  const goToResults = useCallback((value) => {
    const q = String(value || '').trim();
    if (!q) return;
    navigate(`/tim-kiem?q=${encodeURIComponent(q)}`);
  }, [navigate]);

  return { index, rate, pick, goToResults };
}

function ResultRows({ results, activeIndex, rate, onPick, onHover }) {
  return (
    <div className="nav-search-list">
      {results.map(({ product }, i) => {
        const price = priceVnd(product, rate);
        return (
          <button
            key={product.goodsNo || product.id || i}
            type="button"
            className={`nav-search-item${i === activeIndex ? ' is-active' : ''}`}
            onMouseEnter={() => onHover(i)}
            onClick={() => onPick(product)}
          >
            <img
              className="nav-search-thumb"
              src={product.productImage || product.thumbnailUrl || '/placeholder.png'}
              alt=""
              loading="lazy"
              onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
            />
            <span className="nav-search-meta">
              <span className="nav-search-name">{product.name || product.name_vi}</span>
              <span className="nav-search-sub">
                {[getBrandDisplay(product), product.category_vi || product.category].filter(Boolean).join(' · ')}
              </span>
            </span>
            {price > 0 && <span className="nav-search-price">{formatVnd(price)}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Khối tìm kiếm lớn đặt giữa trang chủ. */
export function ProductSearchBlock() {
  const { index, rate, pick, goToResults } = useSearchData();
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const inputRef = useRef(null);
  const wrapRef = useRef(null);

  const results = useMemo(() => searchProductIndex(index, query, 5), [index, query]);

  useEffect(() => { setActiveIndex(-1); }, [query]);

  useEffect(() => {
    const onPointerDown = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) setFocused(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const submit = () => goToResults(query);

  const handleKeyDown = (event) => {
    if (event.key === 'Escape') { setFocused(false); event.currentTarget.blur(); return; }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!results.length) return;
      setFocused(true);
      setActiveIndex((i) => (i + 1) % results.length);
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (!results.length) return;
      setFocused(true);
      setActiveIndex((i) => (i <= 0 ? results.length - 1 : i - 1));
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      if (activeIndex >= 0 && results[activeIndex]) pick(results[activeIndex].product);
      else submit();
    }
  };

  const showPanel = focused && query.trim().length > 0;

  return (
    <section id="search" className="search-block">
      <div className="search-block-inner">
        <div className="search-block-field-wrap" ref={wrapRef}>
          <div className="search-block-field">
            <Search size={20} className="search-block-icon" />
            <input
              ref={inputRef}
              type="search"
              className="search-block-input"
              value={query}
              placeholder="Tìm sản phẩm, thương hiệu…"
              aria-label="Tìm kiếm sản phẩm"
              autoComplete="off"
              onChange={(e) => { setQuery(e.target.value); setFocused(true); }}
              onFocus={() => setFocused(true)}
              onKeyDown={handleKeyDown}
            />
            {query && (
              <button
                type="button"
                className="search-block-clear"
                aria-label="Xoá tìm kiếm"
                onClick={() => { setQuery(''); inputRef.current?.focus(); }}
              >
                <X size={17} />
              </button>
            )}
            <button type="button" className="search-block-submit" onClick={submit} aria-label="Tìm kiếm">
              <ArrowRight size={18} />
            </button>
          </div>

          {showPanel && (
            <div className="nav-search-drop search-block-drop">
              {results.length > 0 ? (
                <ResultRows
                  results={results}
                  activeIndex={activeIndex}
                  rate={rate}
                  onPick={(product) => { setFocused(false); pick(product); }}
                  onHover={setActiveIndex}
                />
              ) : (
                <div className="nav-search-empty">
                  Không tìm thấy sản phẩm khớp với “{query.trim()}”.
                </div>
              )}
              <button type="button" className="nav-search-all" onClick={submit}>
                Xem tất cả kết quả cho “{query.trim()}” <ArrowRight size={14} />
              </button>
            </div>
          )}
        </div>

        <div className="search-block-chips">
          <span className="search-block-chips-label">Gợi ý:</span>
          {QUICK_CHIPS.map((chip) => (
            <button
              key={chip}
              type="button"
              className="search-block-chip"
              onClick={() => { setQuery(chip); setFocused(true); inputRef.current?.focus(); }}
            >
              {chip}
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}

/** Icon kính lúp duy nhất trên header: cuộn tới khối tìm kiếm thay vì mở ô thứ hai. */
export default function ProductSearch() {
  const navigate = useNavigate();
  const location = useLocation();

  const onClick = () => {
    const el = document.getElementById('search');
    if (location.pathname === '/' && el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.setTimeout(() => {
        document.querySelector('.search-block-input')?.focus({ preventScroll: true });
      }, 420);
      return;
    }
    navigate('/#search');
  };

  return (
    <button
      type="button"
      className="icon-btn nav-search-trigger"
      aria-label="Tìm kiếm sản phẩm"
      title="Tìm kiếm sản phẩm"
      onClick={onClick}
    >
      <Search size={22} />
    </button>
  );
}
