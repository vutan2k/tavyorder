import React, { useContext, useEffect, useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ChevronRight } from 'lucide-react';
import { AppContext } from '../context/AppContext';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import OptimizedImage from '../components/OptimizedImage';
import { CATEGORY_HUBS, getHub, productInHub } from '../data/categoryHubs';
import { getProductUrl } from '../utils/slugify';
import { formatVnd, getVndFromWon } from '../utils/priceCalculator';

export default function CategoryPage() {
  const { slug } = useParams();
  const { oliveYoungCatalog, rates } = useContext(AppContext);
  const hub = getHub(slug) || CATEGORY_HUBS[0];

  const products = useMemo(() => {
    const list = (oliveYoungCatalog || []).filter((p) => {
      if (p.isPublished === false || p.isHidden === true) return false;
      if (p.status === 'archived' || p.status === 'pending' || p.isActive === false || p.archivedAt) return false;
      if (p.isSellable === false) return false;
      return productInHub(p, hub);
    });
    return list.sort((a, b) => {
      const ra = Number(a.rank) || 9999;
      const rb = Number(b.rank) || 9999;
      if (ra !== rb) return ra - rb;
      return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
    });
  }, [oliveYoungCatalog, hub]);

  useEffect(() => {
    document.title = hub.title;
    let meta = document.querySelector('meta[name="description"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'description');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', hub.desc);
  }, [hub]);

  return (
    <div style={{ minHeight: '100vh', background: '#FAF8FC' }}>
      <Navbar />

      <section style={{ maxWidth: 1200, margin: '0 auto', padding: '28px 16px 8px' }}>
        <nav style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, color: '#6B7280', marginBottom: 14 }}>
          <Link to="/" style={{ color: '#7A4B9E', textDecoration: 'none' }}>Trang chủ</Link>
          <ChevronRight size={14} />
          <span>Danh mục</span>
          <ChevronRight size={14} />
          <span style={{ color: '#111827', fontWeight: 600 }}>{hub.name}</span>
        </nav>

        <h1 style={{ fontSize: 'clamp(1.5rem, 3vw, 2rem)', fontWeight: 800, color: '#111827', margin: '0 0 8px' }}>
          {hub.name}
        </h1>
        <p style={{ color: '#4B5563', lineHeight: 1.6, maxWidth: 760, margin: '0 0 18px' }}>{hub.desc}</p>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 22 }}>
          {CATEGORY_HUBS.map((h) => (
            <Link
              key={h.slug}
              to={`/danh-muc/${h.slug}`}
              style={{
                padding: '8px 14px',
                borderRadius: 999,
                fontSize: 13,
                fontWeight: 600,
                textDecoration: 'none',
                background: h.slug === hub.slug ? '#7A4B9E' : '#FFFFFF',
                color: h.slug === hub.slug ? '#FFFFFF' : '#374151',
                border: '1px solid ' + (h.slug === hub.slug ? '#7A4B9E' : '#E5E7EB'),
              }}
            >
              {h.name}
            </Link>
          ))}
        </div>

        <div style={{ fontSize: 13, color: '#6B7280', marginBottom: 12 }}>{products.length} sản phẩm</div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 14, paddingBottom: 40 }}>
          {products.map((p) => {
            const img = p.image || p.imageUrl || p.productImage || '';
            const won = Number(p.foreignPrice ?? p.priceKrw ?? p.priceWon ?? p.price);
            const price = won > 0 ? getVndFromWon(won, rates) : Number(p.priceVnd) || 0;
            return (
              <Link
                key={p.id || p.goodsNo || p.name}
                to={getProductUrl(p)}
                style={{ background: '#FFF', border: '1px solid #EFEAF4', borderRadius: 12, overflow: 'hidden', textDecoration: 'none', color: 'inherit' }}
              >
                <div style={{ aspectRatio: '1 / 1', background: '#F7F4FA' }}>
                  {img ? (
                    <OptimizedImage src={img} alt={p.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : null}
                </div>
                <div style={{ padding: '10px 12px 14px' }}>
                  <div style={{ fontSize: 11, fontWeight: 700, color: '#7A4B9E', textTransform: 'uppercase', marginBottom: 4 }}>
                    {p.brand || p.brandVi || 'Olive Young'}
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: '#111827', lineHeight: 1.4, minHeight: 36, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                    {p.name}
                  </div>
                  <div style={{ marginTop: 8, fontSize: 15, fontWeight: 800, color: '#C5A059' }}>
                    {price ? formatVnd(price) : 'Đang kiểm tra giá'}
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <Footer />
    </div>
  );
}
