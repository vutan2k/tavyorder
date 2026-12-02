import React, { useContext, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, ArrowLeft } from 'lucide-react';
import { AppContext } from '../context/AppContext';
import { buildSearchIndex, searchProductIndex } from '../utils/productSearch';
import { formatVnd } from '../utils/priceCalculator';
import { getProductUrl } from '../utils/slugify';
import { getBrandDisplay } from '../utils/brandDisplay';

export default function SearchResultsPage() {
  const { products, rates } = useContext(AppContext);
  const [params] = useSearchParams();
  const query = (params.get('q') || '').trim();

  const rate = useMemo(() => {
    const base = rates?.KRW?.rate || rates?.krwRate || 19.5;
    const fee = rates?.serviceFeePercent !== undefined ? rates.serviceFeePercent : 5;
    return base * (1 + fee / 100);
  }, [rates]);

  const index = useMemo(() => buildSearchIndex(products || []), [products]);
  const results = useMemo(
    () => (query ? searchProductIndex(index, query, 60) : []),
    [index, query],
  );

  return (
    <main className="search-page container">
      <div className="search-page-head">
        <Link to="/" className="search-page-back">
          <ArrowLeft size={16} /> Trang chủ
        </Link>
        <h1 className="search-page-title">
          <Search size={18} /> Kết quả cho “{query || '…'}”
        </h1>
        <p className="search-page-count">
          {query ? `${results.length} sản phẩm phù hợp` : 'Nhập từ khoá để tìm sản phẩm.'}
        </p>
      </div>

      {query && results.length === 0 && (
        <div className="search-page-empty">
          <p>Không tìm thấy sản phẩm nào khớp với “{query}”.</p>
          <p>Thử tên ngắn hơn, tên thương hiệu, hoặc công dụng (ví dụ: “kem dưỡng”, “mặt nạ”, “chống nắng”).</p>
        </div>
      )}

      {results.length > 0 && (
        <div className="search-grid">
          {results.map(({ product }) => {
            const won = Number(product.foreignPrice ?? product.priceKrw ?? product.priceWon ?? product.price) || 0;
            const price = won > 0 ? Math.round(won * rate) : 0;
            const name = product.name || product.name_vi || '';
            return (
              <Link key={product.goodsNo || product.id} to={getProductUrl(product)} className="search-card">
                <div className="search-card-media">
                  <img
                    src={product.productImage || product.thumbnailUrl || '/placeholder.png'}
                    alt={name}
                    loading="lazy"
                    onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
                  />
                </div>
                <div className="search-card-body">
                  <span className="search-card-brand">{getBrandDisplay(product, 'TAVY KOREA')}</span>
                  <span className="search-card-name">{name}</span>
                  {price > 0 && <span className="search-card-price">{formatVnd(price)}</span>}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}
