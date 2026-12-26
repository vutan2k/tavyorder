import React from 'react';
import { Link } from 'react-router-dom';
import Navbar from '../components/Navbar';
import Footer from '../components/Footer';
import { CATEGORY_HUBS } from '../data/categoryHubs';

export default function CategoryIndexPage() {
  return (
    <div style={{ minHeight: '100vh', background: '#FAF8FC' }}>
      <Navbar />
      <section style={{ maxWidth: 1100, margin: '0 auto', padding: '28px 16px 60px' }}>
        <h1 style={{ fontSize: 'clamp(1.6rem, 3vw, 2rem)', fontWeight: 800, color: '#111827', margin: '0 0 8px' }}>
          Danh mục mỹ phẩm Hàn Quốc
        </h1>
        <p style={{ color: '#4B5563', margin: '0 0 22px' }}>
          Chọn nhóm sản phẩm để xem toàn bộ hàng Olive Young đang bán tại TAVY Korea.
        </p>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 16 }}>
          {CATEGORY_HUBS.map((h) => (
            <Link key={h.slug} to={`/danh-muc/${h.slug}`} style={{ background: '#FFF', border: '1px solid #EFEAF4', borderRadius: 14, padding: 20, textDecoration: 'none', color: 'inherit' }}>
              <div style={{ fontSize: 17, fontWeight: 800, color: '#111827', marginBottom: 6 }}>{h.name}</div>
              <div style={{ fontSize: 13, color: '#6B7280', lineHeight: 1.5 }}>{h.desc}</div>
            </Link>
          ))}
        </div>
      </section>
      <Footer />
    </div>
  );
}
