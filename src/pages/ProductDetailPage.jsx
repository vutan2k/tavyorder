import React, { useContext, useState, useMemo, useEffect, useRef } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import SITE_URL from '../utils/siteUrl';
import { Helmet } from 'react-helmet-async';
import { 
  ShoppingBag, 
  ChevronRight, 
  ArrowLeft, 
  Check, 
  Star, 
  Share2, 
  AlertCircle 
} from 'lucide-react';
import { AppContext } from '../context/AppContext';
import { formatVnd, formatKrw, getVndFromWon } from '../utils/priceCalculator';
import { extractGoodsNoFromSlug, generateProductSlug, getProductUrl } from '../utils/slugify';
import { getOptionDisplayName } from '../utils/koreanOptionTranslator';
import OptimizedImage from '../components/OptimizedImage';
import Footer from '../components/Footer';
import { useToast } from '../components/Toast';
import useLivePrice from '../hooks/useLivePrice';
import { getBrandDisplay } from '../utils/brandDisplay';

// Chuẩn hóa URL ảnh HD sắc nét từ Olive Young
const getHighResUrl = (url) => {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (trimmed.startsWith('/oliveyoung_ranking/') || trimmed.startsWith('file://')) {
    return '';
  }
  return trimmed
    .replace(/RS=\d+x\d+&?/gi, '')
    .replace(/QT=\d+&?/gi, 'QT=100&')
    .replace(/\?$/, '')
    .trim();
};

const getBaseImageUrl = (url) => {
  if (!url || typeof url !== 'string') return '';
  try {
    return url.split('?')[0];
  } catch {
    return url;
  }
};

const dedupeImageList = (urls) => {
  const seen = new Set();
  const result = [];
  for (const u of urls) {
    if (!u) continue;
    const base = getBaseImageUrl(u);
    if (!seen.has(base)) {
      seen.add(base);
      result.push(u);
    }
  }
  return result;
};

function PriceSpinner({ size = 20, color = 'currentColor' }) {
  const dots = 8;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      role="status"
      aria-label="Đang tải"
      style={{ animation: 'tavy-spin 1s linear infinite', flexShrink: 0 }}
    >
      {Array.from({ length: dots }).map((_, i) => {
        const a = (i / dots) * Math.PI * 2;
        return (
          <circle
            key={i}
            cx={12 + Math.cos(a) * 8}
            cy={12 + Math.sin(a) * 8}
            r={i === 0 ? 2 : 1.7}
            fill={color}
            opacity={0.18 + (i / dots) * 0.82}
          />
        );
      })}
    </svg>
  );
}

export default function ProductDetailPage() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const showToast = useToast();
  const { 
    products, 
    publishedProducts, 
    rates, 
    addToCart, 
    oliveYoungCatalog 
  } = useContext(AppContext);

  const [product, setProduct] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedOptionIndex, setSelectedOptionIndex] = useState(0);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [copiedLink, setCopiedLink] = useState(false);
  const [sourceUrl, setSourceUrl] = useState('');
  const lastAddRef = useRef(0);

  // Link nguồn để khách tự đối chiếu giá (OY hoặc mall).
  useEffect(() => {
    let alive = true;
    setSourceUrl('');
    const id = product?.goodsNo || product?.id;
    if (!id) return undefined;
    if (product?.productUrl) {
      setSourceUrl(product.productUrl);
      return undefined;
    }
    if (String(id).startsWith('A')) {
      setSourceUrl(`https://www.oliveyoung.co.kr/store/goods/getGoodsDetail.do?goodsNo=${encodeURIComponent(id)}`);
      return undefined;
    }
    import('../services/livePrice').then(({ getManifestEntry }) => {
      getManifestEntry(product).then((e) => { if (alive && e?.url) setSourceUrl(e.url); }).catch(() => {});
    }).catch(() => {});
    return () => { alive = false; };
  }, [product]);

  // Tìm sản phẩm dựa trên slug hoặc goodsNo
  useEffect(() => {
    setLoading(true);
    const goodsNo = extractGoodsNoFromSlug(slug);

    // 1. Tìm trong AppContext (publishedProducts hoặc products)
    const allProducts = Array.isArray(publishedProducts) && publishedProducts.length > 0 
      ? publishedProducts 
      : (Array.isArray(products) ? products : []);

    let found = allProducts.find(p => {
      if (!p) return false;
      const pGoodsNo = String(p.goodsNo || p.id || '').toUpperCase();
      // id là khoá cũ trong URL; goodsNo có thể đã đổi sang listing OY mới (offers)
      const pId = String(p.id || '').toUpperCase();
      if (pId && goodsNo && pId === goodsNo) return true;
      if (pGoodsNo && goodsNo && pGoodsNo === goodsNo) return true;
      if (generateProductSlug(p) === slug) return true;
      return false;
    });

    if (found) {
      setProduct(found);
      setLoading(false);
      return;
    }

    // 2. Fallback: Đọc từ file public JSON nếu chưa đồng bộ xong
    fetch('/data/playwright_scraped_products.json')
      .then(res => res.ok ? res.json() : [])
      .then(fallbackList => {
        if (Array.isArray(fallbackList)) {
          const fallbackFound = fallbackList.find(p => {
            if (!p) return false;
            const pGoodsNo = String(p.goodsNo || p.id || '').toUpperCase();
            if (pGoodsNo && goodsNo && pGoodsNo === goodsNo) return true;
            if (generateProductSlug(p) === slug) return true;
            return false;
          });
          if (fallbackFound) {
            setProduct(fallbackFound);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        setLoading(false);
      });
  }, [slug, products, publishedProducts]);

  // Reset option khi sản phẩm thay đổi (Ưu tiên chọn sẵn phân loại đầu tiên còn hàng)
  useEffect(() => {
    const opts = Array.isArray(product?.options) ? product.options.filter((o) => o && o.isAvailable !== false) : [];
    const firstAvailableIdx = opts.findIndex(o => o && !o.is_sold_out && !o.isSoldOut && o.status !== 'out_of_stock' && o.status !== 'sold_out');
    setSelectedOptionIndex(firstAvailableIdx >= 0 ? firstAvailableIdx : 0);
    setActiveImageIndex(0);
  }, [product]);

  // Tỷ giá & Phí dịch vụ
  const krwRate = rates?.KRW?.rate || rates?.krwRate || 19.5;
  const serviceFeePercent = rates?.serviceFeePercent !== undefined ? rates.serviceFeePercent : 5;
  const effectiveKrwRate = krwRate * (1 + serviceFeePercent / 100);

  // Phân loại hàng (Options)
  const options = Array.isArray(product?.options) ? product.options.filter((o) => o && o.isAvailable !== false) : [];
  const hasOptions = options.length > 0;
  const isOptSoldOut = (o) => Boolean(o?.is_sold_out || o?.isSoldOut || o?.status === 'out_of_stock' || o?.status === 'sold_out');

  // Mặc định chọn phân loại còn hàng đầu tiên — trước đây luôn chọn index 0 nên
  // phân loại đầu hết hàng làm cả trang hiện "Hết hàng" dù còn phân loại khác.
  useEffect(() => {
    if (!options.length) return;
    if (selectedOptionIndex >= options.length || isOptSoldOut(options[selectedOptionIndex])) {
      const firstOk = options.findIndex((o) => !isOptSoldOut(o));
      if (firstOk >= 0 && firstOk !== selectedOptionIndex) setSelectedOptionIndex(firstOk);
    }
  }, [options, selectedOptionIndex]);

  const activeOption = hasOptions ? options[selectedOptionIndex] : null;
  const isCurrentOptionSoldOut = Boolean(
    activeOption?.is_sold_out ||
    activeOption?.isSoldOut ||
    activeOption?.status === 'out_of_stock' ||
    activeOption?.status === 'sold_out' ||
    (!hasOptions && (product?.is_sold_out || product?.isSoldOut || product?.status === 'out_of_stock' || product?.status === 'sold_out'))
  );
  // Cả sản phẩm hết hàng chỉ khi mọi phân loại đều hết
  const allOptionsSoldOut = hasOptions && options.every(isOptSoldOut);

  // Tính giá sản phẩm
  const activeWonPrice = useMemo(() => {
    if (activeOption && (activeOption.price_krw || activeOption.price || activeOption.sale_price)) {
      return Number(activeOption.price_krw || activeOption.price || activeOption.sale_price) || 0;
    }
    return Number(product?.foreignPrice ?? product?.priceKrw ?? product?.priceWon ?? product?.price) || 0;
  }, [product, activeOption]);

  const activeOriginalWonPrice = useMemo(() => {
    if (activeOption && (activeOption.original_price_krw || activeOption.origin_price)) {
      return Number(activeOption.original_price_krw || activeOption.origin_price) || 0;
    }
    return Number(product?.originalPrice || product?.origin_price_krw) || 0;
  }, [product, activeOption]);

  // Gate 1: giá live từ price-api (không fallback giá DB khi cào fail)
  const live = useLivePrice(product);
  // Demo (chỉ dev): ?demo=loading | failed để xem trạng thái, không ảnh hưởng production.
  const demoParam = import.meta.env.DEV ? new URLSearchParams(window.location.search).get('demo') : null;
  const liveStatus = demoParam === 'loading' || demoParam === 'failed' ? demoParam : live.status;
  const priceLoading = liveStatus === 'loading';
  const liveOk = liveStatus === 'ok' && Number(live.won) > 0;
  // Sản phẩm có phân loại: khớp giá live vào phân loại gần nhất (sai lệch ≤10%)
  const liveMatchedOptionIdx = useMemo(() => {
    if (!liveOk) return -1;
    let best = -1;
    let bestDiff = Infinity;
    options.forEach((o, i) => {
      const v = Number(o?.price_krw || o?.price || o?.sale_price) || 0;
      if (v <= 0) return;
      const diff = Math.abs(v - Number(live.won));
      if (diff < bestDiff) { bestDiff = diff; best = i; }
    });
    if (best < 0) return -1;
    const base = Number(options[best]?.price_krw || options[best]?.price || options[best]?.sale_price) || 0;
    if (!base) return -1;
    const ratio = Number(live.won) / base;
    return ratio >= 0.9 && ratio <= 1.1 ? best : -1;
  }, [liveOk, live.won, options]);

  const liveAppliesToActive = liveOk && (!hasOptions || liveMatchedOptionIdx === selectedOptionIndex);

  // Giá theo từng phân loại: khớp tên option live (name_kr) với option trong DB
  const normOptName = (s) => String(s || '').toLowerCase()
    .replace(/\|\s*올리브영\s*$/, '')
    .replace(/^(?:\[[^\]]{1,24}\]\s*)+/, '')
    .replace(/[\s[\](){}·,_\-/＋+]/g, '');
  const activeLiveOption = useMemo(() => {
    if (!liveOk || !hasOptions || !activeOption) return null;
    const list = Array.isArray(live.options) ? live.options : [];
    if (!list.length) return null;
    // OY option number ổn định hơn tên (tên Hàn đổi theo đợt 기획); ưu tiên số phân loại.
    const no = String(activeOption.live_option_no || '').trim();
    if (no) {
      const byNo = list.find((o) => o && String(o.o || '').trim() === no);
      if (byNo) return byNo;
    }
    const key = normOptName(activeOption.name_kr || activeOption.name || activeOption.name_vi);
    if (!key) return list.length === options.length ? list[selectedOptionIndex] || null : null;
    return list.find((o) => o && normOptName(o.n) === key) || null;
  }, [liveOk, hasOptions, activeOption, live.options, options.length, selectedOptionIndex]);
  const liveOptionSoldOut = Boolean(activeLiveOption?.s);
  const liveOptionsByName = useMemo(() => {
    const map = new Map();
    for (const o of (Array.isArray(live.options) ? live.options : [])) {
      if (o?.n) map.set(normOptName(o.n), o);
    }
    return map;
  }, [live.options]);

  const effectiveWonPrice = activeLiveOption && Number(activeLiveOption.p) > 0
    ? Number(activeLiveOption.p)
    : (liveAppliesToActive ? Number(live.won) : activeWonPrice);
  const effectiveOriginalWon = activeLiveOption && Number(activeLiveOption.op) > 0
    ? Number(activeLiveOption.op)
    : (liveAppliesToActive && Number(live.originWon) > 0 ? Number(live.originWon) : activeOriginalWonPrice);
  const priceUnavailable = liveStatus === 'failed';
  const priceMismatch = liveStatus === 'mismatch';
  const priceSoldOut = activeLiveOption ? liveOptionSoldOut : (liveOk && !hasOptions && Boolean(live.soldOut));
  // Live là nguồn chuẩn khi khớp được phân loại: OY có thể đổi goodsNo/listing (offers)
  // trong khi trạng thái trong DB còn của listing cũ.
  const liveAuthoritative = liveOk && (hasOptions ? Boolean(activeLiveOption) : true);
  const isArchivedProduct = product?.status === 'archived' || product?.isActive === false || Boolean(product?.archivedAt);
  const isUnsellableProduct = product?.isSellable === false;
  const priceBlocked = priceUnavailable || priceMismatch;
  const soldOutForBuy = liveAuthoritative ? priceSoldOut : isCurrentOptionSoldOut;
  const canBuy = !isArchivedProduct && !isUnsellableProduct && liveStatus === 'ok' && !soldOutForBuy && !priceBlocked;
  const productSoldOut = Boolean(
    product?.is_sold_out || product?.isSoldOut ||
    product?.status === 'out_of_stock' || product?.status === 'sold_out'
  );
  const soldOutNow = liveAuthoritative ? priceSoldOut : (isCurrentOptionSoldOut || productSoldOut);
  const actionLabel = isArchivedProduct ? 'Ngừng bán'
    : priceLoading ? 'Đang kiểm tra giá'
    : soldOutNow ? 'Hết hàng'
    : priceBlocked ? 'Tạm khóa giá'
    : isUnsellableProduct ? 'Tạm ngừng bán'
    : liveOk ? 'Thêm vào giỏ hàng' : 'Tạm ngừng bán';

  const calculatedVnd = Math.round(effectiveWonPrice * effectiveKrwRate);
  const calculatedOriginalVnd = effectiveOriginalWon > 0 ? Math.round(effectiveOriginalWon * effectiveKrwRate) : 0;
  const hasDiscount = calculatedOriginalVnd > calculatedVnd;
  const liveAgeText = liveOk
    ? (live.ageSec && live.ageSec > 60
        ? `Cập nhật ${Math.floor(live.ageSec / 60)} phút trước`
        : 'Vừa cập nhật')
    : '';

  // Xử lý danh sách ảnh
  const defaultProductImage = useMemo(() => {
    const raw = product?.productImage || (product?.images && product.images[0]) || '';
    const clean = getHighResUrl(raw);
    if (clean) return clean;
    return product?.goodsNo ? `/products/${product.goodsNo}.jpg` : 'https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=600&auto=format&fit=crop&q=80';
  }, [product]);

  const allImages = useMemo(() => {
    const list = [];
    const isSold = Boolean(product?.is_sold_out || product?.status === 'out_of_stock');
    if (isSold && defaultProductImage) {
      list.push(defaultProductImage);
    } else {
      if (activeOption?.image_url) {
        list.push(getHighResUrl(activeOption.image_url));
      }
      if (defaultProductImage) {
        list.push(defaultProductImage);
      }
    }
    if (Array.isArray(product?.images)) {
      list.push(...product.images.map(getHighResUrl));
    }
    if (Array.isArray(product?.photoReviews)) {
      list.push(...product.photoReviews.map(getHighResUrl));
    }
    const unique = dedupeImageList(list.filter(Boolean));
    return unique.length > 0 ? unique : [defaultProductImage];
  }, [product, activeOption, defaultProductImage]);

  // Thêm vào giỏ hàng
  const handleAddToCart = (shouldRedirect = false) => {
    // Chống double-tap: 1 lần thêm trong 700ms
    if (Date.now() - lastAddRef.current < 700) return;
    lastAddRef.current = Date.now();
    if (!product || !canBuy) {
      if (showToast && product) {
        showToast(priceMismatch ? 'Giá nguồn đang lệch, tạm khóa để kiểm tra.' : priceUnavailable ? 'Không lấy được giá hiện tại, tạm khóa đặt hàng.' : 'Sản phẩm tạm hết hàng.', 'error');
      }
      return;
    }
    const optDisplayName = activeOption ? getOptionDisplayName(activeOption, selectedOptionIndex) : (typeof product.options === 'string' ? product.options : '');
    const selectedOptId = activeOption ? (activeOption.id || activeOption.name_vi || activeOption.name_kr || optDisplayName) : undefined;
    const cartItem = {
      ...product,
      selectedOption: activeOption,
      selectedOptionId: selectedOptId,
      selectedOptionName: optDisplayName,
      optionText: optDisplayName,
      priceVnd: calculatedVnd,
      // Nếu đang hiển thị giá live thì chốt luôn giá live vào giỏ, không quay lại giá DB.
      foreignPrice: liveAppliesToActive ? Number(live.won) : activeWonPrice,
      price: liveAppliesToActive ? Number(live.won) : activeWonPrice,
      priceSource: liveAppliesToActive ? 'live' : 'catalog',
      productImage: (activeOption?.image_url ? getHighResUrl(activeOption.image_url) : '') || defaultProductImage,
      qty: 1
    };
    if (addToCart) {
      addToCart(cartItem, 1);
    }
    if (shouldRedirect) {
      navigate('/cart');
    } else if (showToast) {
      showToast('Đã thêm sản phẩm vào giỏ hàng!', 'success');
    }
  };

  const handleShare = () => {
    if (navigator.share) {
      navigator.share({
        title: product?.name,
        url: window.location.href
      }).catch(() => {});
    } else {
      navigator.clipboard.writeText(window.location.href).then(() => {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 2000);
      });
    }
  };

  if (loading) {
    return (
      <div style={{ minHeight: '80vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ textAlign: 'center' }}>
          <div className="animate-spin" style={{ width: 40, height: 40, border: '3px solid #E5E7EB', borderTopColor: 'var(--text-dark, #000000)', borderRadius: '50%', margin: '0 auto 16px' }} />
          <p style={{ color: '#6B7280', fontSize: '0.9rem' }}>Đang tải thông tin sản phẩm...</p>
        </div>
      </div>
    );
  }

  if (!product) {
    return (
      <div style={{ minHeight: '80vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px' }}>
        <div style={{ textAlign: 'center', maxWidth: '480px' }}>
          <AlertCircle size={48} color="#EF4444" style={{ margin: '0 auto 16px' }} />
          <h2 style={{ fontSize: '1.4rem', fontWeight: 700, marginBottom: '8px' }}>Không tìm thấy sản phẩm</h2>
          <p style={{ color: '#6B7280', marginBottom: '24px', fontSize: '0.92rem' }}>
            Sản phẩm bạn đang tìm kiếm có thể đã ngừng cung cấp hoặc liên kết không chính xác.
          </p>
          <Link 
            to="/" 
            className="btn-primary" 
            style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', padding: '10px 24px', borderRadius: '8px', textDecoration: 'none' }}
          >
            <ArrowLeft size={18} /> Quay lại Trang Chủ
          </Link>
        </div>
      </div>
    );
  }

  // Schema JSON-LD Product
  const schemaProduct = {
    '@context': 'https://schema.org/',
    '@type': 'Product',
    name: product.name,
    image: allImages,
    description: product.description || `Mua hộ ${product.name} chính hãng từ Olive Young Hàn Quốc với quy trình Order 8 Bước Minh Bạch.`,
    sku: product.goodsNo || 'TAVY-' + product.id,
    mpn: product.goodsNo,
    brand: {
      '@type': 'Brand',
      name: getBrandDisplay(product, 'Olive Young')
    },
    offers: {
      '@type': 'Offer',
      url: `${SITE_URL}/san-pham/${slug}`,
      priceCurrency: 'VND',
      price: calculatedVnd,
      priceValidUntil: '2027-12-31',
      availability: product.is_sold_out || product.isSoldOut ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock',
      itemCondition: 'https://schema.org/NewCondition'
    }
  };

  const pageTitle = `${product.name} - Mua Hộ Olive Young Hàn Quốc | TAVY KOREA`;
  const pageDescription = product.description 
    ? `${product.description.slice(0, 155)}...` 
    : `Đặt mua hộ ${product.name} chính hãng tại Olive Young Hàn Quốc. Tỷ giá minh bạch, giao tận nơi 3-5 ngày qua TAVY Korea.`;

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', backgroundColor: 'var(--bg-ivory, #FAF9F6)' }}>
      <Helmet>
        <title>{pageTitle}</title>
        <meta name="description" content={pageDescription} />
        <link rel="canonical" href={`${SITE_URL}/san-pham/${slug}`} />
        
        {/* OpenGraph */}
        <meta property="og:title" content={pageTitle} />
        <meta property="og:description" content={pageDescription} />
        <meta property="og:image" content={allImages[0]} />
        <meta property="og:url" content={`${SITE_URL}/san-pham/${slug}`} />
        <meta property="og:type" content="product" />
        <meta property="og:site_name" content="TAVY KOREA" />

        {/* Structured Data */}
        <script type="application/ld+json">
          {JSON.stringify(schemaProduct)}
        </script>
      </Helmet>

      {/* Breadcrumb */}
      <div style={{ backgroundColor: 'var(--bg-white, #FFFFFF)', borderBottom: '1px solid var(--border-color, #E5E7EB)', padding: '12px 16px' }}>
        <div style={{ maxWidth: '1200px', margin: '0 auto', display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.82rem', color: 'var(--text-muted, #6B7280)', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => {
              try {
                if (sessionStorage.getItem('tavy_catalog_scroll_y') || sessionStorage.getItem('tavy_catalog_page')) {
                  sessionStorage.setItem('tavy_catalog_restore_pending', '1');
                }
              } catch {}
              if (window.history.length > 1) {
                navigate(-1);
              } else {
                navigate('/');
              }
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              background: 'none',
              border: 'none',
              padding: 0,
              color: 'var(--text-dark, #111827)',
              fontWeight: 700,
              fontSize: '0.82rem',
              cursor: 'pointer'
            }}
          >
            <ArrowLeft size={14} /> Quay lại
          </button>
          <ChevronRight size={14} />
          <Link
            to="/"
            onClick={() => {
              try {
                if (sessionStorage.getItem('tavy_catalog_scroll_y') || sessionStorage.getItem('tavy_catalog_page')) {
                  sessionStorage.setItem('tavy_catalog_restore_pending', '1');
                }
              } catch {}
            }}
            style={{ color: 'var(--text-muted, #4B5563)', textDecoration: 'none' }}
          >
            Trang chủ
          </Link>
          <ChevronRight size={14} />
          <Link
            to="/"
            onClick={() => {
              try {
                if (sessionStorage.getItem('tavy_catalog_scroll_y') || sessionStorage.getItem('tavy_catalog_page')) {
                  sessionStorage.setItem('tavy_catalog_restore_pending', '1');
                }
              } catch {}
            }}
            style={{ color: 'var(--text-muted, #4B5563)', textDecoration: 'none' }}
          >
            Mỹ phẩm Olive Young
          </Link>
          {product.brand && (
            <>
              <ChevronRight size={14} />
              <span style={{ color: 'var(--text-muted, #4B5563)' }}>{getBrandDisplay(product, 'Hàn Quốc')}</span>
            </>
          )}
          <ChevronRight size={14} />
          <span style={{ color: 'var(--text-dark, #111827)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '300px' }}>
            {product.name}
          </span>
        </div>
      </div>

      {/* Main Container */}
      <main style={{ flex: 1, maxWidth: '1200px', margin: '0 auto', width: '100%', padding: '24px 16px 48px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '32px', alignItems: 'start' }}>
          
          {/* CỘT TRÁI: GALLERY ẢNH */}
          <div>
            <div style={{ 
              borderRadius: '16px', 
              overflow: 'hidden', 
              backgroundColor: 'var(--card-bg, #FFFFFF)', 
              border: '1px solid var(--border-color, #E5E7EB)', 
              boxShadow: '0 4px 12px rgba(0,0,0,0.05)',
              position: 'relative'
            }}>
              <OptimizedImage
                src={allImages[activeImageIndex]}
                alt={product.name}
                aspectRatio="1 / 1"
                objectFit="contain"
                priority={true}
                fallbackSrc="https://images.unsplash.com/photo-1620916566398-39f1143ab7be?w=600&auto=format&fit=crop&q=80"
              />

              {product.rank && (
                <div style={{
                  position: 'absolute',
                  top: '12px',
                  left: '12px',
                  backgroundColor: 'var(--text-dark, #000000)',
                  color: 'var(--bg-white, #FFFFFF)',
                  padding: '4px 10px',
                  borderRadius: '20px',
                  fontSize: '0.74rem',
                  fontWeight: 700,
                  boxShadow: '0 2px 8px rgba(0, 0, 0, 0.2)'
                }}>
                  TOP #{product.rank} OLIVE YOUNG
                </div>
              )}
            </div>

            {/* Thumbnail list */}
            {allImages.length > 1 && (
              <div style={{ display: 'flex', gap: '8px', marginTop: '12px', overflowX: 'auto', paddingBottom: '4px' }}>
                {allImages.slice(0, 8).map((img, idx) => (
                  <button
                    key={`thumb-${idx}`}
                    onClick={() => setActiveImageIndex(idx)}
                    style={{
                      width: '64px',
                      height: '64px',
                      flexShrink: 0,
                      borderRadius: '8px',
                      overflow: 'hidden',
                      border: activeImageIndex === idx ? '2px solid var(--text-dark, #000000)' : '1px solid var(--border-color, #E5E7EB)',
                      padding: 0,
                      backgroundColor: 'var(--card-bg, #FFFFFF)',
                      cursor: 'pointer'
                    }}
                  >
                    <img src={img} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  </button>
                ))}
              </div>
            )}

          </div>

          {/* CỘT PHẢI: THÔNG TIN VÀ NÚT MUA HÀNG */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '8px' }}>
              <span style={{ 
                fontSize: '0.76rem', 
                fontWeight: 700, 
                color: 'var(--text-muted, #71717A)', 
                textTransform: 'uppercase', 
                letterSpacing: '0.5px' 
              }}>
                {getBrandDisplay(product, 'Olive Young Hàn Quốc')}
              </span>

              <button
                onClick={handleShare}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '4px',
                  background: 'none',
                  border: '1px solid var(--border-color, #E4E4E7)',
                  padding: '4px 10px',
                  borderRadius: '20px',
                  fontSize: '0.74rem',
                  color: 'var(--text-muted, #71717A)',
                  cursor: 'pointer'
                }}
              >
                <Share2 size={13} /> {copiedLink ? 'Đã sao chép link!' : 'Chia sẻ'}
              </button>
            </div>

            <h1 style={{ fontSize: '1.45rem', fontWeight: 800, color: 'var(--text-dark, #000000)', lineHeight: '1.35', marginBottom: '12px' }}>
              {product.name}
            </h1>

            {product.nameKr && (
              <p style={{ fontSize: '0.82rem', color: 'var(--text-muted, #71717A)', marginBottom: '16px' }}>
                Tên gốc: {product.nameKr}
              </p>
            )}

            {/* Khối Giá */}
            <div style={{ 
              backgroundColor: 'var(--card-bg, #FFFFFF)', 
              padding: '16px', 
              borderRadius: 'var(--radius-md, 12px)', 
              border: '1px solid var(--border-color, #E4E4E7)', 
              marginBottom: '20px',
              boxShadow: 'var(--shadow-sm, 0 2px 8px rgba(0,0,0,0.04))'
            }}
            aria-live="polite">
              {priceLoading ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minHeight: '44px' }}>
                  <PriceSpinner size={22} color="var(--text-light, #71717A)" />
                  <span style={{ fontSize: '1rem', fontWeight: 600, color: 'var(--text-muted, #52525B)' }}>
                    Đang kiểm tra giá…
                  </span>
                </div>
              ) : (
                <>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', flexWrap: 'wrap', minHeight: '44px' }}>
                    <span style={{ fontSize: '1.75rem', fontWeight: 800, color: 'var(--text-dark, #000000)', fontVariantNumeric: 'tabular-nums', transition: 'opacity 0.15s ease' }}>
                      {formatVnd(calculatedVnd)}
                    </span>
                    {hasDiscount && (
                      <span style={{ fontSize: '1rem', textDecoration: 'line-through', color: 'var(--text-muted, #71717A)', fontVariantNumeric: 'tabular-nums' }}>
                        {formatVnd(calculatedOriginalVnd)}
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-muted, #71717A)', marginTop: '4px' }}>
                    Giá gốc tại Hàn: <strong>{formatKrw(effectiveWonPrice)}</strong>
                    {sourceUrl && (
                      <>
                        {' · '}
                        <a
                          href={sourceUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          style={{ color: 'var(--text-dark, #111827)', textDecoration: 'underline', textUnderlineOffset: '2px' }}
                        >
                          Xem trên {String(product?.goodsNo || product?.id || '').startsWith('A') ? 'Olive Young' : 'Lotte'} ↗
                        </a>
                      </>
                    )}
                  </div>
                </>
              )}

              {liveOk && !soldOutNow && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: liveAppliesToActive ? '#059669' : 'var(--text-light, #71717A)', marginTop: '8px' }}>
                  <span style={{ width: '6px', height: '6px', borderRadius: '50%', backgroundColor: liveAppliesToActive ? '#10B981' : 'var(--text-light, #A1A1AA)', display: 'inline-block' }} />
                  {liveAppliesToActive
                    ? `Giá trực tiếp · ${liveAgeText}`
                    : `Giá theo phân loại đã chọn · ${liveAgeText || 'vừa cập nhật'}`}
                </div>
              )}

              {liveOk && priceSoldOut && (
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.78rem', fontWeight: 700, color: '#EF4444', marginTop: '8px' }}>
                  <AlertCircle size={14} /> Hết hàng tại Hàn Quốc
                </div>
              )}

              {priceUnavailable && (
                <div style={{
                  display: 'flex', alignItems: 'flex-start', gap: '8px', marginTop: '10px',
                  padding: '10px 12px', borderRadius: '8px',
                  backgroundColor: '#FEF2F2', border: '1px solid #FECACA',
                  fontSize: '0.78rem', color: '#B91C1C', lineHeight: 1.45
                }}>
                  <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
                  <span>
                    Chưa lấy được giá hiện tại nên tạm khóa đặt hàng. Giá phía trên là lần kiểm tra gần nhất.
                    {sourceUrl ? (
                      <>
                        {' '}
                        <a href={sourceUrl} target="_blank" rel="noopener noreferrer" style={{ color: '#B91C1C', fontWeight: 700, textDecoration: 'underline' }}>
                          Xem giá hiện tại ↗
                        </a>
                      </>
                    ) : ' Vui lòng thử lại sau ít phút.'}
                  </span>
                </div>
              )}

              {priceMismatch && (
                <div style={{
                  display: 'flex', alignItems: 'flex-start', gap: '8px', marginTop: '10px',
                  padding: '10px 12px', borderRadius: '8px',
                  backgroundColor: '#FFFBEB', border: '1px solid #FDE68A',
                  fontSize: '0.78rem', color: '#92400E', lineHeight: 1.45
                }}>
                  <AlertCircle size={15} style={{ flexShrink: 0, marginTop: '1px' }} />
                  <span>Giá nguồn đang lệch với giá niêm yết. Tạm khóa để kiểm tra lại.</span>
                </div>
              )}
            </div>

            {/* Chọn Phân Loại (Chuẩn Olive Young Hàn Quốc phiên dịch Tiếng Việt) */}
            {hasOptions && (
              <div style={{ marginBottom: '24px' }}>
                <div style={{ marginBottom: '10px' }}>
                  <label style={{ display: 'block', fontSize: '0.86rem', fontWeight: 700, color: 'var(--text-dark, #374151)' }}>
                    Chọn phân loại ({options.length} lựa chọn):
                  </label>
                </div>

                <div style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '8px',
                  maxHeight: options.length > 5 ? '320px' : 'none',
                  overflowY: options.length > 5 ? 'auto' : 'visible',
                  paddingRight: options.length > 5 ? '4px' : '0'
                }}>
                  {options.map((opt, oIdx) => {
                    const isSelected = selectedOptionIndex === oIdx;
                    const lvOpt = (() => {
                      if (!liveOk) return null;
                      const list = Array.isArray(live.options) ? live.options : [];
                      if (!list.length) return null;
                      const no = String(opt.live_option_no || '').trim();
                      if (no) {
                        const byNo = list.find((x) => x && String(x.o || '').trim() === no);
                        if (byNo) return byNo;
                      }
                      const key = normOptName(opt.name_kr || opt.name || opt.name_vi);
                      if (!key) return list.length === options.length ? list[oIdx] || null : null;
                      return list.find((x) => x && normOptName(x.n) === key) || null;
                    })();
                    // Live là nguồn chuẩn khi khớp được phân loại (DB có thể còn trạng thái listing cũ)
                    const isSoldOut = lvOpt ? Boolean(lvOpt.s) : Boolean(opt.is_sold_out || opt.status === 'out_of_stock');
                    const displayName = getOptionDisplayName(opt, oIdx);
                    const optWon = (lvOpt && Number(lvOpt.p) > 0 ? Number(lvOpt.p) : (liveOk && liveMatchedOptionIdx === oIdx ? Number(live.won) : 0)) || Number(opt.price_krw || opt.price || opt.sale_price || activeWonPrice) || 0;
                    const optVnd = Math.round(optWon * effectiveKrwRate);
                    const optDiscount = opt.discount_rate || (opt.discount_percent ? `${opt.discount_percent}%` : null);
                    const optImg = opt.image_url ? getHighResUrl(opt.image_url) : null;

                    return (
                      <button
                        key={opt.id || `opt-${oIdx}`}
                        type="button"
                        disabled={isSoldOut}
                        onClick={() => {
                          setSelectedOptionIndex(oIdx);
                          if (optImg) {
                            setActiveImageIndex(0);
                          }
                        }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '12px',
                          padding: '10px 14px',
                          borderRadius: '12px',
                          border: isSelected 
                            ? '2px solid var(--text-dark, #000000)' 
                            : '1px solid var(--border-color, #E4E4E7)',
                          backgroundColor: isSelected 
                            ? 'var(--bg-subtle-purple, #F4F4F5)' 
                            : (isSoldOut ? 'var(--bg-subtle-purple, #F9FAFB)' : 'var(--card-bg, #FFFFFF)'),
                          opacity: isSoldOut ? 0.5 : 1,
                          cursor: isSoldOut ? 'not-allowed' : 'pointer',
                          textAlign: 'left',
                          transition: 'all 0.15s ease',
                          width: '100%'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                          {optImg ? (
                            <img
                              src={optImg}
                              alt=""
                              style={{
                                width: '42px',
                                height: '42px',
                                borderRadius: '8px',
                                objectFit: 'cover',
                                flexShrink: 0,
                                border: '1px solid var(--border-color, #E4E4E7)',
                                backgroundColor: '#FFFFFF'
                              }}
                            />
                          ) : (
                            <div style={{
                              width: '18px',
                              height: '18px',
                              borderRadius: '50%',
                              border: isSelected ? '5px solid var(--text-dark, #000000)' : '2px solid #D1D5DB',
                              backgroundColor: '#FFFFFF',
                              flexShrink: 0
                            }} />
                          )}

                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{
                              fontSize: '0.84rem',
                              fontWeight: isSelected ? 700 : 600,
                              color: 'var(--text-dark, #000000)',
                              lineHeight: 1.35,
                              whiteSpace: 'normal',
                              wordBreak: 'break-word'
                            }}>
                              {displayName}
                            </div>
                            {opt.subtitle_vi && (
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted, #71717A)', marginTop: '2px' }}>
                                {opt.subtitle_vi}
                              </div>
                            )}
                            {/* Đã dịch toàn bộ nhãn phân loại sang tiếng Việt — ẩn dòng tiếng Hàn gốc cho sạch giao diện */}
                          </div>
                        </div>

                        <div style={{ textAlign: 'right', flexShrink: 0 }}>
                          {isSoldOut ? (
                            <span style={{ fontSize: '0.76rem', fontWeight: 700, color: '#EF4444' }}>
                              Hết hàng
                            </span>
                          ) : priceLoading ? (
                            <span style={{ fontSize: '0.8rem', color: 'var(--text-light, #71717A)', letterSpacing: '2px' }}>···</span>
                          ) : (
                            <>
                              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '4px' }}>
                                <strong style={{ fontSize: '0.86rem', color: 'var(--text-dark, #000000)' }}>
                                  {formatVnd(optVnd)}
                                </strong>
                              </div>
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted, #71717A)' }}>
                                {formatKrw(optWon)}
                              </div>
                            </>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>
                {liveOk && (
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted, #71717A)', marginTop: '8px' }}>
                    Giá từng phân loại sẽ được xác nhận lại khi thanh toán.
                  </div>
                )}
              </div>
            )}

            {/* Nút Hành Động — 1 nút duy nhất, nhãn theo trạng thái giá */}
            <div style={{ marginBottom: '28px' }}>
              <button
                type="button"
                disabled={!canBuy}
                onClick={() => handleAddToCart(false)}
                className="tavy-buy-btn"
              >
                {priceLoading ? (
                  <>
                    <PriceSpinner size={18} /> Đang kiểm tra giá…
                  </>
                ) : (
                  <>
                    <ShoppingBag size={18} /> {actionLabel}
                  </>
                )}
              </button>
            </div>

            {/* Chi tiết sản phẩm & Công dụng */}
            <div style={{ borderTop: '1px solid var(--border-color, #E5E7EB)', paddingTop: '20px' }}>
              <h3 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-dark, #111827)', marginBottom: '12px' }}>
                Thông tin sản phẩm & Công dụng
              </h3>
              <div style={{ fontSize: '0.86rem', color: 'var(--text-muted, #4B5563)', lineHeight: '1.6', whiteSpace: 'pre-line' }}>
                {product.description || 'Sản phẩm chính hãng nội địa Hàn Quốc được cào và cập nhật trực tiếp từ hệ thống Olive Young.'}
              </div>

              {product.usage && (
                <div style={{ marginTop: '16px' }}>
                  <h4 style={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--text-dark, #111827)', marginBottom: '6px' }}>
                    Hướng dẫn sử dụng
                  </h4>
                  <p style={{ fontSize: '0.84rem', color: 'var(--text-muted, #4B5563)', lineHeight: '1.5' }}>
                    {product.usage}
                  </p>
                </div>
              )}
            </div>

            {Array.isArray(product.photoReviews) && product.photoReviews.length > 0 && (
              <div style={{ borderTop: '1px solid var(--border-color, #E5E7EB)', paddingTop: '20px' }}>
                <h3 style={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--text-dark, #111827)', marginBottom: '4px' }}>
                  Ảnh thật từ khách hàng
                </h3>
                <p style={{ fontSize: '0.76rem', color: 'var(--text-muted, #71717A)', marginBottom: '12px' }}>
                  Ảnh chụp thực tế khi nhận hàng.
                </p>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: '8px' }}>
                  {product.photoReviews.slice(0, 5).map((src, i) => (
                    <a
                      key={`${src}-${i}`}
                      href={src}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ display: 'block', aspectRatio: '1 / 1', borderRadius: '10px', overflow: 'hidden', background: '#F4F4F5', border: '1px solid var(--border-color, #E5E7EB)' }}
                    >
                      <img
                        src={src}
                        alt={`Ảnh khách hàng ${i + 1}`}
                        loading="lazy"
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                      />
                    </a>
                  ))}
                </div>
              </div>
            )}

          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
