import React, { useState, useContext, useMemo, useEffect, lazy, Suspense } from 'react';
import { Link, useLocation } from 'react-router-dom';
import {
  Search, Menu, X, ShoppingCart, User, LogOut, Package, AlertCircle, Sun, Moon,
  PackageSearch, HelpCircle, Info
} from 'lucide-react';
import ProductSearch, { ProductSearchBlock } from '../components/ProductSearch';
import { AppContext } from '../context/AppContext';
import HeroSection from '../components/HeroSection';
import ProductGrid from '../components/ProductGrid';
import Footer from '../components/Footer';
import { triggerFlyToCart } from '../utils/flyToCart';

const ProductDetailModal = lazy(() => import('../components/ProductDetailModal'));


export default function KROrderHomePage() {
  const { oliveYoungCatalog, rates, currentUser, logoutUser, cart, addToCart, orders, userTheme, toggleUserTheme } = useContext(AppContext);
  const [detailProduct, setDetailProduct] = useState(null);
  const [activeCategory, setActiveCategory] = useState(() => {
    try {
      const stored = sessionStorage.getItem('tavy_catalog_category');
      if (!stored || stored === 'highend') return 'all';
      return stored;
    } catch {
      return 'all';
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();

  // Điều hướng từ trang khác về /#search: cuộn tới khối tìm kiếm và focus ô nhập.
  useEffect(() => {
    if (location.hash !== '#search') return undefined;
    const timer = setTimeout(() => {
      document.getElementById('search')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.querySelector('.search-block-input')?.focus({ preventScroll: true });
    }, 280);
    return () => clearTimeout(timer);
  }, [location]);

  const selectCategory = (catId) => {
    setActiveCategory(catId);
    try {
      sessionStorage.setItem('tavy_catalog_category', catId);
      sessionStorage.setItem('tavy_catalog_page', '1');
      sessionStorage.removeItem('tavy_catalog_restore_pending');
    } catch {}
  };


  const krwRate = Number(rates?.KRW?.rate || rates?.krwRate) || 19.5;
  const serviceFeeMultiplier = 1 + (rates?.serviceFeePercent ?? 5) / 100;

  const categories = [
    { id: 'all', name: 'Tất cả sản phẩm' },
    { id: 'lipstick', name: 'Son môi' },
    { id: 'foundation', name: 'Kem nền & Che khuyết điểm' },
    { id: 'cushion', name: 'Phấn nước (Cushion)' },
    { id: 'eyeshadow', name: 'Phấn mắt' },
    { id: 'blush', name: 'Phấn má hồng' },
    { id: 'powder', name: 'Phấn phủ kiềm dầu' },
    { id: 'eye_makeup', name: 'Mascara & Kẻ mắt' },
    { id: 'serum', name: 'Serum & Tinh chất' },
    { id: 'cream', name: 'Kem dưỡng da' },
    { id: 'mask', name: 'Mặt nạ' },
    { id: 'suncare', name: 'Kem chống nắng' },
    { id: 'cleanser', name: 'Sữa rửa mặt' },
    { id: 'makeup_remover', name: 'Tẩy trang' },
    { id: 'toner_pad', name: 'Toner & Toner Pad' },
    { id: 'haircare', name: 'Chăm sóc tóc' },
    { id: 'bodycare', name: 'Chăm sóc cơ thể' },
    { id: 'ginseng', name: 'Sâm nấm Hàn Quốc' },
    { id: 'supplements', name: 'Thực phẩm chức năng' }
  ];


  const filteredProducts = useMemo(() => {
    if (!oliveYoungCatalog) return [];
    return oliveYoungCatalog.filter((product) => {
      if (product.isPublished === false || product.status === 'pending' || product.isHidden === true) return false;
      if (product.status === 'archived' || product.isActive === false || product.archivedAt) return false;
      if (product.isSellable === false) return false;

      if (activeCategory === 'all') return true;
      const cat = (product.category || '').toLowerCase();
      const subCat = (product.subCategory || '').toLowerCase();
      const name = (product.name || '').toLowerCase();
      const nameKr = (product.nameKr || product.koreanTitle || '').toLowerCase();

      // High-End Department Store exclusive tab: strictly isolate to HE* Department Store SKUs
      const isDeptStoreHighEnd = Boolean(product.isHighEnd && String(product.goodsNo || '').startsWith('HE'));
      if (activeCategory === 'highend') {
        return isDeptStoreHighEnd;
      }
      if (isDeptStoreHighEnd) {
        return false;
      }

      // Ingredients and oil-control claims alone do not identify a product type.
      if (activeCategory === 'supplements' && /kem ủ tóc|dầu gội|dầu xả|mặt nạ tóc/i.test(name)) return false;
      if (activeCategory === 'powder' && /^(tinh chất|serum|ampoule)/i.test(name)) return false;

      // Top navbar link fallback
      if (activeCategory === 'cosmetics') {
        return cat !== 'ginseng' && cat !== 'supplements' && !/sâm|hồng sâm|nấm|protein|thực phẩm chức năng|viên uống/i.test(name);
      }

      // If high-end perfume, do not match any cosmetic categories
      if (subCat === 'perfume' && activeCategory !== 'perfume') return false;

      // Direct category or subCategory match
      if (subCat === activeCategory) return true;
      if (cat === activeCategory && !['skincare', 'makeup', 'highend'].includes(cat)) return true;

      // Smart Vietnamese & Korean Name & Semantic matching per category (High Precision, Zero Noise)
      switch (activeCategory) {
        case 'lipstick':
          if (/kem đánh răng|rucipello|kẹp tóc|nước súc miệng|sáp trang điểm|bắt sáng|phấn nền|kem nền|nước hoa|đồ sơn|\bdo son\b/i.test(name)) return false;
          if (/(?:치약|클립|향수|파운데이션)/i.test(nameKr)) return false;
          return /(?:\bson\b|\btint\b|\blipstick\b|\blip balm\b|\blip gloss\b|dưỡng môi|thoa môi)/i.test(name) || /(?:립스틱|틴트|립밤|립글로스|립 오일|립플럼퍼)/i.test(nameKr);

        case 'foundation':
          if (/cushion|phấn nước/i.test(name)) return false;
          return /(?:kem nền|phấn nền|\bfoundation\b|\bbb cream\b|\bcc cream\b|che khuyết|kem lót|lotion che)/i.test(name) || /(?:파운데이션|비비|컨실러|프라이머)/i.test(nameKr);

        case 'cushion':
          if (/bảng mắt|phấn mắt|palette/i.test(name) || /(?:아이섀도|팔레트)/i.test(nameKr)) return false;
          return /(?:\bcushion\b|phấn nước|phấn tươi)/i.test(name) || /쿠션/i.test(nameKr);

        case 'eyeshadow':
          return /(?:phấn mắt|bảng mắt|bảng phấn mắt|\beyeshadow\b|eye shadow|\bpalette\b)/i.test(name) || /(?:아이섀도|섀도우|아이 팔레트)/i.test(nameKr);

        case 'blush':
          return /(?:má hồng|phấn má|\bblush\b|\bblusher\b|\bcheek\b)/i.test(name) || /(?:블러셔|치크)/i.test(nameKr);

        case 'powder':
          if (/kem nền|phấn nền|cushion|bảng mắt/i.test(name)) return false;
          return /(?:phấn phủ|bột phủ|kiềm dầu|\bpowder\b|no-sebum)/i.test(name) || /파우더/i.test(nameKr);

        case 'eye_makeup':
          return cat === 'eye_makeup' || cat === 'mascara' || cat === 'eyeliner' || cat === 'eyebrow' ||
            /(?:mascara|kẻ mắt|kẻ mày|chì mày|chuốt mi|\beyeliner\b|\beyebrow\b)/i.test(name) ||
            /(?:마스카라|아이라이너|아이브로우)/i.test(nameKr);

        case 'serum':
          if (/kem dưỡng|sữa dưỡng|dầu gội|sữa tắm|kem đánh răng|sữa rửa mặt|nước tẩy trang/i.test(name)) return false;
          return /(?:\bserum\b|tinh chất|\bampoule\b|\bessence\b)/i.test(name) || /(?:세럼|앰플|에센스)/i.test(nameKr);

        case 'cream':
          if (/chống nắng|body|toàn thân|rửa mặt|kem nền|phấn nền|che khuyết|kem lót|tóc|răng|ngâm rửa|tay|chân/i.test(name)) return false;
          return (/(?:kem dưỡng|dưỡng ẩm|cấp ẩm|\bcream\b|\blotion\b|emulsion|moisturizer)/i.test(name) || /(?:크림|보습)/i.test(nameKr));

        case 'mask':
          if (/tóc|\bhair\b|ủ tóc|dầu gội|dầu xả/i.test(name) || /헤어|샴푸|트리트먼트/i.test(nameKr)) return false;
          if (/son|\btint\b|\blip\b|dưỡng môi|thoa môi/i.test(name) || /립스틱|틴트|립밤|립마스크/i.test(nameKr)) return false;
          if (/bọt rửa mặt|pack to foam|sữa rửa mặt|gel rửa mặt/i.test(name)) return false;
          if (/orthomol|vital|ginger|shot|protein|sữa lắc|thực phẩm|viên uống|album/i.test(name)) return false;
          if (/^(?:serum|tinh chất|ampoule|kem dưỡng|kem lót|dung dịch làm mềm)/i.test(name)) return false;
          return /(?:mặt nạ|\bmask\b|sheet mask|sleeping mask|đắp mặt)/i.test(name) || /(?:마스크팩)/i.test(nameKr);

        case 'suncare':
          if (/xịt khoáng|\bmist\b/i.test(name)) return false;
          return /(?:chống nắng|kem chống nắng|sunscreen|sun cream|suncream|sun stick|sun cushion|\bkcn\b)/i.test(name) || /(?:선크림|선케어|선스틱|선쿠션)/i.test(nameKr);

        case 'cleanser':
          if (/kính áp tròng|\blens\b|mụn đầu đen|sebum softener|body|tắm|nước súc miệng|dầu tẩy trang|sáp tẩy trang|nước tẩy trang/i.test(name)) return false;
          return /(?:sữa rửa mặt|gel rửa mặt|bọt rửa mặt|cleanser|cleansing foam|pack to foam|\bsrm\b)/i.test(name) || /(?:클렌징폼|폼클렌징)/i.test(nameKr);

        case 'makeup_remover':
          return /(?:tẩy trang|nước tẩy trang|dầu tẩy trang|sáp tẩy trang|sữa tẩy trang|cleansing oil|cleansing water|cleansing balm)/i.test(name) || /(?:클렌징오일|클렌징워터|클렌징밤)/i.test(nameKr);

        case 'toner_pad':
          if (/bông tẩy trang/i.test(name)) return false;
          return /(?:\btoner\b|toner pad|\bpad\b|bông toner|nước hoa hồng|nước cân bằng|xịt khoáng|\bmist\b)/i.test(name) || /(?:토너|토너패드|스킨|미스트)/i.test(nameKr);

        case 'haircare':
          return /(?:tóc|dầu gội|dầu xả|ủ tóc|dưỡng tóc|tạo kiểu tóc|\bhair\b|\bshampoo\b)/i.test(name) || /(?:헤어|샴푸|트리트먼트)/i.test(nameKr);

        case 'bodycare':
          if (/rửa mặt/i.test(name)) return false;
          return cat === 'exfoliator' || /(?:sữa tắm|dưỡng thể|\bbody\b|toàn thân|vệ sinh phụ nữ|đánh răng|kem đánh răng|bàn chải|tẩy tế bào chết body)/i.test(name) || /(?:바디|치약)/i.test(nameKr);

        case 'ginseng':
          return /(?:sâm|hồng sâm|cao hồng sâm|nước hồng sâm|nấm|linh chi|ginseng)/i.test(name) || /(?:홍삼|인삼)/i.test(nameKr);

        case 'supplements':
          return /(?:protein|viên uống|bột uống|thực phẩm chức năng|men vi sinh|vitamin|supplement|thạch uống|nước uống đẹp da)/i.test(name) || /(?:단백질|유산균|비타민)/i.test(nameKr);

        default:
          return false;
      }
    });
  }, [oliveYoungCatalog, activeCategory]);

  const handleNavCategoryClick = (e, catId) => {
    e.preventDefault();
    selectCategory(catId);
    if (catId === 'all') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      const elem = document.getElementById('products');
      if (elem) {
        elem.scrollIntoView({ behavior: 'smooth' });
      }
    }
    setMobileMenuOpen(false);
  };

  const handleAddToCart = (product, e) => {
    if (Array.isArray(product?.options) && product.options.length > 0 && !product.selectedOption) {
      setDetailProduct(product);
      return;
    }
    addToCart(product, 1);
    if (e && product.productImage) {
      triggerFlyToCart(e, product.productImage);
    }
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>

      {/* 1. Thanh thông báo hàng đầu */}
      <div className="top-announcement-bar">
        MUA HÀNG HÀN QUỐC CHÍNH HÃNG 100% | <span>GIAO TẠI VIỆT NAM SAU 10–20 NGÀY LÀM VIỆC TỪ KHI XUẤT KHO SEOUL</span>
      </div>

      {/* 2. Header & Navigation */}
      <header className="site-header">
        <div className="container">
          <div className="site-nav-wrap">
            <a href="#" onClick={(e) => handleNavCategoryClick(e, 'all')} className="brand-logo" style={{ display: 'flex', alignItems: 'center', gap: '8px', textDecoration: 'none' }}>
              <img
                src="/tavy-logo.png"
                alt="TAVY Logo"
                style={{ height: '54px', width: 'auto', display: 'block', objectFit: 'contain' }}
              />
            </a>

            <nav>
              <ul className="nav-links">
                <li><a href="#" onClick={(e) => handleNavCategoryClick(e, 'all')} className={activeCategory === 'all' ? 'active' : ''}>TRANG CHỦ</a></li>
                <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'cosmetics')} className={activeCategory === 'cosmetics' ? 'active' : ''}>MỸ PHẨM</a></li>
                <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'ginseng')} className={activeCategory === 'ginseng' ? 'active' : ''}>SÂM NẤM</a></li>
                <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'supplements')} className={activeCategory === 'supplements' ? 'active' : ''}>THỰC PHẨM CHỨC NĂNG</a></li>
                <li><Link to="/policy">QUY ĐỊNH & CHÍNH SÁCH</Link></li>
              </ul>
            </nav>

            <div className="nav-icons" style={{ display: 'flex', alignItems: 'center', gap: '18px' }}>
              {/* Nút chuyển đổi Dark/Light mode */}
              <button
                onClick={toggleUserTheme}
                className="icon-btn"
                aria-label={userTheme === 'dark' ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối'}
                title={userTheme === 'dark' ? 'Chuyển sang chế độ sáng' : 'Chuyển sang chế độ tối'}
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: 'pointer',
                  color: 'var(--text-dark)',
                  padding: '4px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center'
                }}
              >
                {userTheme === 'dark' ? <Sun size={24} color="#FBBF24" /> : <Moon size={24} />}
              </button>

              {/* Điểm tìm kiếm duy nhất trên header */}
              <ProductSearch />

              {/* Giỏ hàng (Hiển thị trên cả Desktop & Mobile) */}
              <Link id="cart-icon-header" to="/cart" className="icon-btn" style={{ position: 'relative', transition: 'transform 0.2s ease', color: 'var(--text-dark)' }} aria-label="Giỏ hàng" title="Giỏ hàng">
                <ShoppingCart size={26} />
                {cart && cart.length > 0 && (
                  <span style={{
                    position: 'absolute', top: '-8px', right: '-12px',
                    backgroundColor: 'var(--purple-primary)',
                    color: userTheme === 'dark' ? '#111827' : '#FFFFFF',
                    fontSize: '0.75rem',
                    fontWeight: 800, width: '22px', height: '22px',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    borderRadius: '50%',
                    border: '2px solid var(--nav-bg, #FFFFFF)',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.15)'
                  }}>
                    {cart.length > 99 ? '99+' : cart.length}
                  </span>
                )}
              </Link>

              <Link to="/tra-cuu" className="icon-btn desktop-only-icon" aria-label="Tra cứu đơn hàng" title="Tra cứu đơn hàng" style={{ color: 'var(--text-dark)' }}>
                <PackageSearch size={26} />
              </Link>

              {/* Đơn của tôi & Tài khoản & Đăng nhập/Đăng xuất (Desktop only - Trên Mobile được gom gọn vào Menu 3 gạch) */}
              {currentUser ? (
                <>
                  <Link to="/orders" className="icon-btn desktop-only-icon" aria-label="Đơn của tôi" title="Đơn của tôi" style={{ color: 'var(--text-dark)' }}>
                    <Package size={26} />
                  </Link>
                  <Link to="/profile" className="icon-btn desktop-only-icon" aria-label="Tài khoản" title="Tài khoản" style={{ color: 'var(--text-dark)' }}>
                    <User size={26} />
                  </Link>
                  <button onClick={() => logoutUser()} className="icon-btn desktop-only-icon" aria-label="Đăng xuất" title="Đăng xuất" style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-dark)', padding: 0 }}>
                    <LogOut size={26} />
                  </button>
                </>
              ) : (
                <Link to="/login" className="icon-btn desktop-only-icon" aria-label="Đăng nhập" title="Đăng nhập" style={{ color: 'var(--text-dark)' }}>
                  <User size={26} />
                </Link>
              )}

              {/* Nút 3 gạch Menu trên Mobile */}
              <button
                className="icon-btn mobile-menu-toggle"
                onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
                aria-label="Toggle Navigation Menu"
                style={{ color: 'var(--text-dark)' }}
              >
                {mobileMenuOpen ? <X size={26} /> : <Menu size={26} />}
              </button>
            </div>
          </div>
        </div>

        {/* Mobile Navigation Drawer (Gom gọn toàn bộ chức năng tài khoản, tra cứu & danh mục) */}
        {mobileMenuOpen && (
          <div className="mobile-nav-drawer" style={{
            position: 'absolute', top: '80px', left: 0, width: '100%',
            backgroundColor: 'var(--bg-white, #FFFFFF)', borderBottom: '1px solid var(--border-color)',
            boxShadow: '0 10px 30px rgba(0,0,0,0.1)', padding: '20px 24px', zIndex: 99
          }}>
            {/* 1. Nhóm chức năng chính */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginBottom: '18px', paddingBottom: '16px', borderBottom: '1px solid var(--border-color)' }}>
              {currentUser ? (
                <Link
                  to="/profile"
                  onClick={() => setMobileMenuOpen(false)}
                  style={{ color: 'var(--purple-primary)', fontWeight: 700, fontSize: '0.94rem', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '10px' }}
                >
                  <User size={18} />
                  <span>Tài khoản ({currentUser.name || 'Cá nhân'})</span>
                </Link>
              ) : (
                <Link
                  to="/login"
                  onClick={() => setMobileMenuOpen(false)}
                  style={{ color: 'var(--purple-primary)', fontWeight: 700, fontSize: '0.94rem', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '10px' }}
                >
                  <User size={18} />
                  <span>Đăng nhập / Đăng ký</span>
                </Link>
              )}

              <Link
                to="/tra-cuu"
                onClick={() => setMobileMenuOpen(false)}
                style={{ color: 'var(--text-dark)', fontWeight: 600, fontSize: '0.92rem', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <PackageSearch size={18} />
                <span>Tra cứu đơn hàng</span>
              </Link>

              <a
                href="#search"
                onClick={(e) => {
                  e.preventDefault();
                  setMobileMenuOpen(false);
                  setTimeout(() => {
                    const elem = document.getElementById('search');
                    if (elem) {
                      elem.scrollIntoView({ behavior: 'smooth', block: 'center' });
                      setTimeout(() => document.querySelector('.search-block-input')?.focus({ preventScroll: true }), 420);
                    }
                  }, 60);
                }}
                style={{ color: 'var(--text-dark)', fontWeight: 600, fontSize: '0.92rem', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <Search size={18} />
                <span>Tìm kiếm sản phẩm</span>
              </a>

              <Link
                to="/policy"
                onClick={() => setMobileMenuOpen(false)}
                style={{ color: 'var(--text-dark)', fontWeight: 600, fontSize: '0.92rem', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <HelpCircle size={18} />
                <span>Quy định & Chính sách</span>
              </Link>

              <Link
                to="/gioi-thieu"
                onClick={() => setMobileMenuOpen(false)}
                style={{ color: 'var(--text-dark)', fontWeight: 600, fontSize: '0.92rem', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '10px' }}
              >
                <Info size={18} />
                <span>Giới thiệu</span>
              </Link>

              {currentUser && (
                <>
                  <Link
                    to="/orders"
                    onClick={() => setMobileMenuOpen(false)}
                    style={{ color: 'var(--text-dark)', fontWeight: 600, fontSize: '0.92rem', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '10px' }}
                  >
                    <Package size={18} />
                    <span>Đơn hàng của tôi</span>
                  </Link>

                  <button
                    onClick={() => { logoutUser(); setMobileMenuOpen(false); }}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#EF4444', fontSize: '0.92rem', fontWeight: 600, display: 'flex', alignItems: 'center', gap: '10px', padding: 0, textAlign: 'left' }}
                  >
                    <LogOut size={18} />
                    <span>Đăng xuất</span>
                  </button>
                </>
              )}
            </div>

            {/* 2. Nhóm Danh mục sản phẩm */}
            <div style={{ fontSize: '0.72rem', fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: '10px' }}>
              Danh mục mua sắm
            </div>
            <ul style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: '14px', margin: 0, padding: 0 }}>
              <li><a href="#" onClick={(e) => handleNavCategoryClick(e, 'all')} style={{ color: activeCategory === 'all' ? 'var(--purple-primary)' : 'var(--text-dark)', fontWeight: activeCategory === 'all' ? 700 : 600, textDecoration: 'none', fontSize: '0.9rem' }}>Tất cả sản phẩm</a></li>
              <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'lipstick')} style={{ color: activeCategory === 'lipstick' ? 'var(--purple-primary)' : 'var(--text-dark)', fontWeight: activeCategory === 'lipstick' ? 700 : 600, textDecoration: 'none', fontSize: '0.9rem' }}>Son môi</a></li>
              <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'foundation')} style={{ color: activeCategory === 'foundation' ? 'var(--purple-primary)' : 'var(--text-dark)', fontWeight: activeCategory === 'foundation' ? 700 : 600, textDecoration: 'none', fontSize: '0.9rem' }}>Kem nền & Cushion</a></li>
              <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'eyeshadow')} style={{ color: activeCategory === 'eyeshadow' ? 'var(--purple-primary)' : 'var(--text-dark)', fontWeight: activeCategory === 'eyeshadow' ? 700 : 600, textDecoration: 'none', fontSize: '0.9rem' }}>Phấn mắt & Phấn má</a></li>
              <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'serum')} style={{ color: activeCategory === 'serum' ? 'var(--purple-primary)' : 'var(--text-dark)', fontWeight: activeCategory === 'serum' ? 700 : 600, textDecoration: 'none', fontSize: '0.9rem' }}>Serum & Tinh chất</a></li>
              <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'cream')} style={{ color: activeCategory === 'cream' ? 'var(--purple-primary)' : 'var(--text-dark)', fontWeight: activeCategory === 'cream' ? 700 : 600, textDecoration: 'none', fontSize: '0.9rem' }}>Kem dưỡng da</a></li>
              <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'mask')} style={{ color: activeCategory === 'mask' ? 'var(--purple-primary)' : 'var(--text-dark)', fontWeight: activeCategory === 'mask' ? 700 : 600, textDecoration: 'none', fontSize: '0.9rem' }}>Mặt nạ dưỡng da</a></li>
              <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'suncare')} style={{ color: activeCategory === 'suncare' ? 'var(--purple-primary)' : 'var(--text-dark)', fontWeight: activeCategory === 'suncare' ? 700 : 600, textDecoration: 'none', fontSize: '0.9rem' }}>Kem chống nắng</a></li>
              <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'cleanser')} style={{ color: activeCategory === 'cleanser' ? 'var(--purple-primary)' : 'var(--text-dark)', fontWeight: activeCategory === 'cleanser' ? 700 : 600, textDecoration: 'none', fontSize: '0.9rem' }}>Sữa rửa mặt & Tẩy trang</a></li>
              <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'haircare')} style={{ color: activeCategory === 'haircare' ? 'var(--purple-primary)' : 'var(--text-dark)', fontWeight: activeCategory === 'haircare' ? 700 : 600, textDecoration: 'none', fontSize: '0.9rem' }}>Chăm sóc tóc</a></li>
              <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'bodycare')} style={{ color: activeCategory === 'bodycare' ? 'var(--purple-primary)' : 'var(--text-dark)', fontWeight: activeCategory === 'bodycare' ? 700 : 600, textDecoration: 'none', fontSize: '0.9rem' }}>Chăm sóc cơ thể</a></li>
              <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'ginseng')} style={{ color: activeCategory === 'ginseng' ? 'var(--purple-primary)' : 'var(--text-dark)', fontWeight: activeCategory === 'ginseng' ? 700 : 600, textDecoration: 'none', fontSize: '0.9rem' }}>Sâm nấm Hàn Quốc</a></li>
              <li><a href="#products" onClick={(e) => handleNavCategoryClick(e, 'supplements')} style={{ color: activeCategory === 'supplements' ? 'var(--purple-primary)' : 'var(--text-dark)', fontWeight: activeCategory === 'supplements' ? 700 : 600, textDecoration: 'none', fontSize: '0.9rem' }}>Thực phẩm chức năng</a></li>
            </ul>
          </div>
        )}
      </header>

      <main style={{ flex: 1 }}>
        {/* Banner Tối Giản */}
        <HeroSection />

        {/* Khu vực Tra Cứu Đơn Hàng & Danh mục & Danh sách sản phẩm */}
        <section style={{ padding: '28px 0 60px 0', background: 'var(--bg-ivory)' }}>
          <div className="container">

            <ProductSearchBlock />

            {/* Filter Tabs (Tự động dàn hàng và xuống dòng co dãn đa thiết bị) */}
            <div id="products" className="category-filter-ribbon">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => selectCategory(cat.id)}
                  className={`category-filter-btn ${activeCategory === cat.id ? 'active' : ''}`}
                >
                  {cat.name}
                </button>
              ))}
            </div>

            {/* Lưới sản phẩm */}
            {oliveYoungCatalog?.length > 0 && !filteredProducts.length && (
              <div role="status" style={{ textAlign: 'center', padding: '24px' }}>
                <p>Chưa có sản phẩm trong danh mục này.</p>
                <button type="button" onClick={() => selectCategory('all')}>Xem tất cả sản phẩm</button>
              </div>
            )}
            <ProductGrid
              products={filteredProducts}
              activeCategory={activeCategory}
              krwRate={krwRate * serviceFeeMultiplier}
              onSelectProduct={handleAddToCart}
              onViewDetail={setDetailProduct}
            />

            {/* Banner Tối Giản Mua Hộ Ngoài Web */}
            <div className="consult-banner-wrap">
              <div className="consult-banner-text">
                Cần tìm mua sản phẩm khác từ Hàn Quốc?
              </div>

              <a
                href="https://m.me/122098145037531964"
                target="_blank"
                rel="noopener noreferrer"
                className="consult-banner-btn"
              >
                Nhận tư vấn
              </a>
            </div>
          </div>
        </section>

      </main>

      <Footer />

      {/* Modal Xem Chi Tiết Sản Phẩm */}
      {detailProduct && (
        <Suspense
          fallback={(
            <div
              role="status"
              aria-live="polite"
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 1000,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                background: 'rgba(0, 0, 0, 0.35)'
              }}
            >
              <span style={{ padding: '16px 24px', borderRadius: '8px', background: '#FFFFFF' }}>
                Đang tải chi tiết sản phẩm…
              </span>
            </div>
          )}
        >
          <ProductDetailModal
            product={detailProduct}
            krwRate={krwRate * serviceFeeMultiplier}
            onClose={() => setDetailProduct(null)}
            onOrderNow={handleAddToCart}
          />
        </Suspense>
      )}
    </div>
  );
}
