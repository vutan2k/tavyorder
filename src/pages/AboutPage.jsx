import React from 'react';
import { Link } from 'react-router-dom';
import { Helmet } from 'react-helmet-async';
import { ShieldCheck, Camera, BadgeCheck, ArrowRight, Phone, Mail, PackageSearch } from 'lucide-react';
import Footer from '../components/Footer';
import { ORDER_WORKFLOW_STEPS } from '../components/HowItWorksSection';

const COMMITMENTS = [
  {
    icon: BadgeCheck,
    title: 'Chính hãng 100%',
    desc: 'Mua trực tiếp tại Olive Young, KGC, Nonghyup và hiệu thuốc nội địa Hàn Quốc. Có ảnh hóa đơn/ảnh chứng từ mua hàng cho từng đơn.'
  },
  {
    icon: Camera,
    title: 'Minh bạch từng bước',
    desc: 'Khách theo dõi 8 bước từ lúc chốt đơn đến khi giao tận tay: ảnh hóa đơn/ảnh chứng từ, cân nặng, mã vận đơn bay và vận đơn Việt Nam.'
  },
  {
    icon: ShieldCheck,
    title: 'Giá trọn gói về tay',
    desc: 'Báo giá đã gồm tiền hàng, phí mua hộ, phí bay và giao nội địa. Không phát sinh thêm sau khi chốt.'
  }
];

export default function AboutPage() {
  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-ivory, #FAF9F6)', color: 'var(--text-dark)' }}>
      <Helmet>
        <title>Giới thiệu TAVY KOREA - Mua hộ Hàn Quốc minh bạch</title>
        <meta name="description" content="TAVY KOREA - dịch vụ mua hộ mỹ phẩm Olive Young, thực phẩm chức năng và thuốc nội địa Hàn Quốc, quy trình 8 bước minh bạch, giao tận tay toàn Việt Nam." />
      </Helmet>

      {/* Banner */}
      <div style={{
        background: 'var(--bg-subtle-purple, #1E1B4B)',
        borderBottom: '1px solid var(--border-color)',
        padding: '48px 20px',
        textAlign: 'center'
      }}>
        <div style={{ maxWidth: '760px', margin: '0 auto' }}>
          <span style={{ fontSize: '0.78rem', fontWeight: 700, letterSpacing: '1.5px', color: 'var(--purple-dark, #E0E7FF)', textTransform: 'uppercase', display: 'block', marginBottom: '10px' }}>
            TAVY KOREA • HÀN QUỐC → VIỆT NAM
          </span>
          <h1 style={{ fontSize: '2rem', fontFamily: 'var(--font-serif)', fontWeight: 700, marginBottom: '12px', color: 'var(--text-dark, #FFFFFF)' }}>
            Giới thiệu về TAVY
          </h1>
          <p style={{ fontSize: '0.95rem', lineHeight: 1.7, color: 'var(--text-muted, #CBD5E1)', margin: 0 }}>
            Hệ thống mua hộ & phân phối mỹ phẩm Olive Young, thực phẩm chức năng và thuốc nội địa Hàn Quốc chính hãng cho người Việt.
          </p>
        </div>
      </div>

      <main style={{ flex: 1, padding: '40px 0 64px' }}>
        <div className="container" style={{ maxWidth: '960px' }}>

          {/* Câu chuyện */}
          <section style={{ marginBottom: '40px' }}>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, marginBottom: '12px' }}>TAVY làm gì?</h2>
            <p style={{ fontSize: '0.94rem', lineHeight: 1.8, color: 'var(--text-muted)', marginBottom: '12px' }}>
              TAVY là dịch vụ mua hộ trực tiếp tại Hàn Quốc. Khách chọn sản phẩm trên web hoặc gửi link từ Olive Young, KGC, Nonghyup, hiệu thuốc; TAVY mua đúng sản phẩm, đúng phân loại, đóng kiện và gửi về Việt Nam.
            </p>
            <p style={{ fontSize: '0.94rem', lineHeight: 1.8, color: 'var(--text-muted)', margin: 0 }}>
              Mỗi đơn đều có bằng chứng thực tế: ảnh hóa đơn/ảnh chứng từ mua hàng, ảnh cân nặng và kiện hàng, mã vận đơn bay. Khách tra cứu được tiến độ bằng số điện thoại đặt hàng, không cần đăng nhập.
            </p>
          </section>

          {/* Cam kết */}
          <section style={{ marginBottom: '40px' }}>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, marginBottom: '14px' }}>Cam kết của TAVY</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
              {COMMITMENTS.map(({ icon: Icon, title, desc }) => (
                <div key={title} style={{
                  background: 'var(--bg-white, #FFFFFF)',
                  border: '1px solid var(--border-color, #E8E5DF)',
                  borderRadius: '14px',
                  padding: '20px'
                }}>
                  <Icon size={22} style={{ color: 'var(--purple-primary)', marginBottom: '10px' }} />
                  <h3 style={{ fontSize: '0.95rem', fontWeight: 700, marginBottom: '6px' }}>{title}</h3>
                  <p style={{ fontSize: '0.85rem', lineHeight: 1.6, color: 'var(--text-muted)', margin: 0 }}>{desc}</p>
                </div>
              ))}
            </div>
          </section>

          {/* Quy trình */}
          <section style={{ marginBottom: '40px' }}>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, marginBottom: '14px' }}>Quy trình 8 bước</h2>
            <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {ORDER_WORKFLOW_STEPS.map((step) => {
                const Icon = step.icon;
                return (
                  <li key={step.step} style={{
                    display: 'flex',
                    gap: '14px',
                    alignItems: 'flex-start',
                    background: 'var(--bg-white, #FFFFFF)',
                    border: '1px solid var(--border-color, #E8E5DF)',
                    borderRadius: '12px',
                    padding: '14px 16px'
                  }}>
                    <span style={{
                      flexShrink: 0,
                      width: '30px', height: '30px', borderRadius: '50%',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      background: 'var(--bg-subtle-purple, #F5EFF8)', color: 'var(--purple-primary)',
                      fontWeight: 800, fontSize: '0.85rem'
                    }}>
                      {step.step}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.92rem', fontWeight: 700 }}>
                        <Icon size={15} style={{ color: 'var(--purple-primary)' }} /> {step.title}
                      </div>
                      <p style={{ fontSize: '0.84rem', lineHeight: 1.6, color: 'var(--text-muted)', margin: '4px 0 0' }}>{step.desc}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
          </section>

          {/* Liên hệ */}
          <section style={{ marginBottom: '32px' }}>
            <h2 style={{ fontSize: '1.25rem', fontWeight: 800, marginBottom: '14px' }}>Liên hệ TAVY</h2>
            <div style={{
              background: 'var(--bg-white, #FFFFFF)',
              border: '1px solid var(--border-color, #E8E5DF)',
              borderRadius: '14px',
              padding: '20px',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              fontSize: '0.9rem'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Phone size={16} style={{ color: 'var(--purple-primary)' }} />
                <span>Hotline / Zalo VN: <strong>0935 861 690</strong></span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Phone size={16} style={{ color: 'var(--purple-primary)' }} />
                <span>Hotline Korea: <strong>010 6671 3978</strong></span>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Mail size={16} style={{ color: 'var(--purple-primary)' }} />
                <span>Email: <strong>lehavy30042000@gmail.com</strong></span>
              </div>
            </div>
          </section>

          {/* CTA */}
          <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap' }}>
            <Link to="/" style={{
              display: 'inline-flex', alignItems: 'center', gap: '8px',
              backgroundColor: 'var(--purple-primary)', color: '#FFFFFF',
              borderRadius: '10px', padding: '12px 20px', fontWeight: 700, fontSize: '0.9rem', textDecoration: 'none'
            }}>
              Mua sắm ngay <ArrowRight size={16} />
            </Link>
            <Link to="/tra-cuu" style={{
              display: 'inline-flex', alignItems: 'center', gap: '8px',
              backgroundColor: 'var(--bg-white, #FFFFFF)', color: 'var(--text-dark)',
              border: '1px solid var(--border-color, #E8E5DF)',
              borderRadius: '10px', padding: '12px 20px', fontWeight: 700, fontSize: '0.9rem', textDecoration: 'none'
            }}>
              <PackageSearch size={16} /> Tra cứu đơn hàng
            </Link>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
