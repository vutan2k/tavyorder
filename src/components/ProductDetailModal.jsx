import { getOptionDisplayName } from '../utils/koreanOptionTranslator';
import { trapDialogFocus } from '../utils/dialogFocus';
import { discountBadgeFor, storefrontVnd } from '../utils/priceCalculator';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { X, ShoppingBag, ChevronLeft, ChevronRight, Check } from 'lucide-react';
import OptimizedImage from './OptimizedImage';
import { getBrandDisplay } from '../utils/brandDisplay';

// Chuẩn hóa URL ảnh HD sắc nét từ Olive Young và loại bỏ đường dẫn cục bộ chết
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

// Lấy URL gốc bỏ qua query params (để khử trùng các ảnh cùng file nhưng khác download token)
const getBaseImageUrl = (url) => {
  if (!url || typeof url !== 'string') return '';
  try {
    return url.split('?')[0];
  } catch {
    return url;
  }
};

// Khử trùng danh sách ảnh giữ lại thứ tự xuất hiện đầu tiên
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

export default function ProductDetailModal({ product, krwRate, onClose, onOrderNow, hideAddToCart = false }) {
  const options = Array.isArray(product?.options) ? product.options.filter((o) => o && o.isAvailable !== false) : [];
  const hasOptions = options.length > 0;
  const [selectedOptionIndex, setSelectedOptionIndex] = useState(0);

  useEffect(() => {
    const opts = Array.isArray(product?.options) ? product.options.filter((o) => o && o.isAvailable !== false) : [];
    const firstAvailableIdx = opts.findIndex(o => o && !o.is_sold_out && !o.isSoldOut && o.status !== 'out_of_stock' && o.status !== 'sold_out');
    setSelectedOptionIndex(firstAvailableIdx >= 0 ? firstAvailableIdx : 0);
  }, [product]);

  const activeOption = hasOptions ? options[selectedOptionIndex] : null;
  const optionImage = activeOption?.image_url ? getHighResUrl(activeOption.image_url) : null;

  const defaultProductImage = useMemo(() => {
    const raw = product?.productImage || (product?.images && product.images[0]) || '';
    const clean = getHighResUrl(raw);
    if (clean) return clean;
    return product?.goodsNo ? `/products/${product.goodsNo}.jpg` : '';
  }, [product?.productImage, product?.images, product?.goodsNo]);

  const rawImages = product?.images && product.images.length > 0 ? product.images : (defaultProductImage ? [defaultProductImage] : []);
  const images = rawImages.map(getHighResUrl).filter(Boolean);

  const reviewPhotos = [
    ...images,
    ...(product?.photoReviews || []).map(getHighResUrl).filter(Boolean)
  ];

  const allPhotos = useMemo(() => {
    const list = [];
    const isSold = Boolean(product?.is_sold_out || product?.isSoldOut || product?.status === 'out_of_stock' || product?.status === 'sold_out');
    if (isSold && defaultProductImage) {
      list.push(defaultProductImage);
    } else {
      if (optionImage) list.push(optionImage);
      if (defaultProductImage) list.push(defaultProductImage);
    }
    list.push(...reviewPhotos);

    const unique = dedupeImageList(list.filter(Boolean));
    return unique.length > 0 ? unique : (defaultProductImage ? [defaultProductImage] : []);
  }, [reviewPhotos, defaultProductImage, optionImage, product?.is_sold_out, product?.isSoldOut, product?.status]);

  const [activeSlide, setActiveSlide] = useState(0);
  const [zoomIndex, setZoomIndex] = useState(null); // Fullscreen HD Lightbox Index
  const [activeZoomSlide, setActiveZoomSlide] = useState(0);
  const carouselRef = useRef(null);
  const lightboxCarouselRef = useRef(null);

  useEffect(() => {
    setActiveSlide(0);
    if (carouselRef.current) {
      carouselRef.current.scrollTo({ left: 0 });
    }
  }, [product, selectedOptionIndex]);

  // Đồng bộ vị trí cuộn khi mở Lightbox phóng to ảnh HD
  useEffect(() => {
    if (zoomIndex !== null) {
      setActiveZoomSlide(zoomIndex);
      setTimeout(() => {
        if (lightboxCarouselRef.current) {
          const w = lightboxCarouselRef.current.offsetWidth || (typeof window !== 'undefined' ? window.innerWidth : 0);
          if (w > 0) {
            lightboxCarouselRef.current.scrollTo({
              left: zoomIndex * w,
              behavior: 'instant'
            });
          }
        }
      }, 30);
    }
  }, [zoomIndex]);

  // Lắng nghe phím Escape & nút Back trình duyệt/điện thoại (popstate) để đóng Lightbox / Modal tại chỗ (StrictMode-safe)
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const dialogRef = useRef(null);
  const zoomRef = useRef(null);
  const zoomOpen = zoomIndex !== null && allPhotos.length > 0;
  const lastControl = useRef(null);
  const releaseTrap = useRef(null);
  useEffect(() => {
    if (!product) return;
    const opener = document.activeElement;
    return () => {
      // Release before restoring the opener, including StrictMode effect replay.
      releaseTrap.current?.();
      lastControl.current = null;
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [product]);
  useEffect(() => {
    const layer = zoomOpen ? zoomRef.current : dialogRef.current;
    if (!product || !layer) return;
    releaseTrap.current = trapDialogFocus(layer);
    if (!zoomOpen && lastControl.current?.isConnected) lastControl.current.focus();
    return () => {
      if (!zoomOpen && layer.contains(document.activeElement)) lastControl.current = document.activeElement;
      releaseTrap.current?.();
      releaseTrap.current = null;
    };
  }, [product, zoomOpen]);

  const zoomIndexRef = useRef(zoomIndex);
  useEffect(() => {
    zoomIndexRef.current = zoomIndex;
  }, [zoomIndex]);

  useEffect(() => {
    if (!product || typeof window === 'undefined') return;
    try {
      if (!window.history.state?.tavyProductModal) {
        window.history.pushState({ ...(window.history.state || {}), tavyProductModal: true }, '');
      }
    } catch {}

    const handlePopState = () => {
      if (zoomIndexRef.current !== null) {
        setZoomIndex(null);
        try {
          window.history.pushState({ ...(window.history.state || {}), tavyProductModal: true }, '');
        } catch {}
        return;
      }
      if (onCloseRef.current) {
        onCloseRef.current();
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [product]);

  const dismissModal = () => {
    if (typeof window !== 'undefined' && window.history.state?.tavyProductModal) {
      try {
        window.history.back();
        return;
      } catch {}
    }
    if (onClose) onClose();
  };

  useEffect(() => {
    if (!product) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (zoomIndex !== null) {
          e.stopPropagation();
          setZoomIndex(null);
        } else {
          dismissModal();
        }
      }
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('keydown', handleKeyDown);
      return () => window.removeEventListener('keydown', handleKeyDown);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product, zoomIndex, onClose]);

  if (!product) return null;

  const isOptionSoldOut = Boolean(
    activeOption?.is_sold_out ||
    activeOption?.isSoldOut ||
    activeOption?.status === 'out_of_stock' ||
    activeOption?.status === 'sold_out' ||
    product?.is_sold_out ||
    product?.isSoldOut ||
    product?.status === 'out_of_stock' ||
    product?.status === 'sold_out'
  );
  const baseWon = Number(product.foreignPrice ?? product.priceKrw ?? product.priceWon ?? product.price) || 0;
  const optionWon = opt => Number(opt?.price_krw || opt?.price || opt?.sale_price) || baseWon;
  const activeWon = optionWon(activeOption);
  const originalWon = activeOption?.original_price_krw
    ? Number(activeOption.original_price_krw)
    : (Number(product?.originalPrice || product?.origin_price_krw) || 0);
  const discountBadge = discountBadgeFor(originalWon, activeWon);
  const hasDiscount = originalWon > activeWon;
  const calculatedVnd = storefrontVnd(activeWon, krwRate);
  const formatVnd = (n) => (n || n === 0) ? `${new Intl.NumberFormat('vi-VN').format(Math.round(n))} VNĐ` : '0 VNĐ';
  const formatKrw = (n) => `₩${(n || 0).toLocaleString('vi-VN')}`;

  const handleCarouselScroll = (e) => {
    const el = e.currentTarget;
    if (el.offsetWidth > 0) {
      const idx = Math.round(el.scrollLeft / el.offsetWidth);
      if (idx !== activeSlide && idx >= 0 && idx < allPhotos.length) {
        setActiveSlide(idx);
      }
    }
  };

  const handleLightboxScroll = (e) => {
    const el = e.currentTarget;
    const w = el.offsetWidth || (typeof window !== 'undefined' ? window.innerWidth : 0);
    if (w > 0) {
      const idx = Math.round(el.scrollLeft / w);
      if (idx !== activeZoomSlide && idx >= 0 && idx < allPhotos.length) {
        setActiveZoomSlide(idx);
      }
    }
  };

  const scrollToSlide = (idx) => {
    if (carouselRef.current) {
      carouselRef.current.scrollTo({
        left: idx * carouselRef.current.offsetWidth,
        behavior: 'smooth'
      });
      setActiveSlide(idx);
    }
  };

  const prevSlide = (e) => {
    e.stopPropagation();
    const newIdx = (activeSlide - 1 + allPhotos.length) % allPhotos.length;
    scrollToSlide(newIdx);
  };

  const nextSlide = (e) => {
    e.stopPropagation();
    const newIdx = (activeSlide + 1) % allPhotos.length;
    scrollToSlide(newIdx);
  };

  return (
    <div 
      onClick={(e) => { e.stopPropagation(); dismissModal(); }}
      style={{
        position: 'fixed',
        top: 0, left: 0, right: 0, bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.78)',
        backdropFilter: 'blur(8px)',
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '12px'
      }}
    >
      <div 
        className="modal-content product-detail-popup"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={product.name || 'Chi tiết sản phẩm'}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
        style={{
          backgroundColor: 'var(--bg-white, #FFFFFF)',
          color: 'var(--text-dark)',
          borderRadius: '24px',
          width: '100%',
          overflow: 'hidden',
          position: 'relative',
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)'
        }}
      >
        {/* Nút Đóng Modal */}
        <button
          onClick={(e) => { e.stopPropagation(); dismissModal(); }}
          aria-label="Đóng"
          style={{
            position: 'absolute',
            top: '14px',
            right: '14px',
            width: '36px',
            height: '36px',
            borderRadius: '50%',
            backgroundColor: 'var(--bg-subtle-purple, rgba(255, 255, 255, 0.88))',
            backdropFilter: 'blur(8px)',
            border: '1px solid var(--border-color, rgba(0, 0, 0, 0.08))',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            zIndex: 30,
            transition: 'all 0.2s ease',
            boxShadow: '0 2px 8px rgba(0,0,0,0.15)'
          }}
        >
          <X size={18} color="var(--text-dark, #374151)" />
        </button>

        {/* LỚP 1: VÙNG CUỘN NỘI DUNG TỰ DO */}
        <div className="modal-scroll-area">
          {/* CỘT TRÁI: KHU VỰC ẢNH CHÍNH & LƯỚI THUMBNAIL (DESKTOP) */}
          <div className="modal-gallery-col">
          <div className="modal-gallery-carousel" style={{ position: 'relative', width: '100%', backgroundColor: 'var(--bg-subtle-purple, #FAF9F6)', borderRadius: '18px', overflow: 'hidden' }}>
          {/* Tag Thương hiệu nổi trên ảnh */}
          {getBrandDisplay(product) && (
            <span style={{
              position: 'absolute',
              top: '14px',
              left: '14px',
              backgroundColor: 'rgba(0, 0, 0, 0.72)',
              color: '#FFFFFF',
              border: '1px solid rgba(255, 255, 255, 0.2)',
              fontSize: '0.72rem',
              fontWeight: 700,
              padding: '4px 10px',
              borderRadius: '20px',
              textTransform: 'uppercase',
              letterSpacing: '0.5px',
              backdropFilter: 'blur(4px)',
              zIndex: 10
            }}>
              {getBrandDisplay(product)}
            </span>
          )}

          {/* Badge Đếm Số Ảnh (VD: 1/8) */}
          {allPhotos.length > 1 && (
            <span style={{
              position: 'absolute',
              bottom: '12px',
              right: '14px',
              backgroundColor: 'rgba(0, 0, 0, 0.65)',
              color: '#FFFFFF',
              fontSize: '0.72rem',
              fontWeight: 700,
              padding: '3px 9px',
              borderRadius: '14px',
              letterSpacing: '0.5px',
              backdropFilter: 'blur(4px)',
              zIndex: 10
            }}>
              {activeSlide + 1} / {allPhotos.length}
            </span>
          )}

          {/* Container Vuốt Ngang (Horizontal Carousel) */}
          <div 
            ref={carouselRef}
            onScroll={handleCarouselScroll}
            style={{
              display: 'flex',
              overflowX: 'auto',
              scrollSnapType: 'x mandatory',
              scrollBehavior: 'smooth',
              WebkitOverflowScrolling: 'touch',
              scrollbarWidth: 'none',
              msOverflowStyle: 'none',
              width: '100%',
              height: '340px'
            }}
          >
            {allPhotos.map((photoUrl, pIdx) => (
              <button
                type="button"
                aria-label={`Phóng to ảnh ${pIdx + 1}`}
                key={pIdx}
                onClick={() => setZoomIndex(pIdx)}
                style={{
                  border: 0, padding: 0, background: 'transparent',
                  flex: '0 0 100%',
                  width: '100%',
                  height: '100%',
                  scrollSnapAlign: 'start',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  position: 'relative'
                }}
              >
                <OptimizedImage
                  src={photoUrl}
                  alt={`${product.name} ${pIdx + 1}`}
                  aspectRatio="auto"
                  objectFit="contain"
                  priority={pIdx === 0}
                  style={{ width: '100%', height: '100%' }}
                />
              </button>
            ))}
          </div>

          {/* Nút Chuyển Ảnh Trái / Phải (Desktop & Tablet) */}
          {allPhotos.length > 1 && (
            <>
              <button
                onClick={prevSlide}
                aria-label="Ảnh trước"
                style={{
                  position: 'absolute',
                  left: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(255, 255, 255, 0.85)',
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  zIndex: 10,
                  boxShadow: '0 2px 6px rgba(0,0,0,0.15)'
                }}
              >
                <ChevronLeft size={18} color="#374151" />
              </button>
              <button
                onClick={nextSlide}
                aria-label="Ảnh kế tiếp"
                style={{
                  position: 'absolute',
                  right: '10px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  width: '32px',
                  height: '32px',
                  borderRadius: '50%',
                  backgroundColor: 'rgba(255, 255, 255, 0.85)',
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  zIndex: 10,
                  boxShadow: '0 2px 6px rgba(0,0,0,0.15)'
                }}
              >
                <ChevronRight size={18} color="#374151" />
              </button>
            </>
          )}

          {/* Thanh chấm tròn (Dot indicators) nếu số ảnh <= 8 */}
          {allPhotos.length > 1 && allPhotos.length <= 8 && (
            <div style={{
              position: 'absolute',
              bottom: '12px',
              left: '50%',
              transform: 'translateX(-50%)',
              display: 'flex',
              gap: '6px',
              zIndex: 10
            }}>
              {allPhotos.map((_, dotIdx) => (
                <span
                  key={dotIdx}
                  onClick={() => scrollToSlide(dotIdx)}
                  style={{
                    width: activeSlide === dotIdx ? '16px' : '6px',
                    height: '6px',
                    borderRadius: '3px',
                    backgroundColor: activeSlide === dotIdx ? 'var(--gold-primary, #000000)' : 'rgba(0,0,0,0.25)',
                    transition: 'all 0.2s ease',
                    cursor: 'pointer'
                  }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Lưới Thumbnail ảnh nhỏ cho Desktop */}
        {allPhotos.length > 1 && (
          <div style={{
            display: 'flex',
            gap: '8px',
            overflowX: 'auto',
            padding: '8px 2px 2px 2px',
            scrollbarWidth: 'none'
          }}>
            {allPhotos.map((photo, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => scrollToSlide(idx)}
                style={{
                  width: '52px',
                  height: '52px',
                  flexShrink: 0,
                  borderRadius: '10px',
                  overflow: 'hidden',
                  border: activeSlide === idx ? '2px solid #2563EB' : '1px solid #E5E7EB',
                  padding: 0,
                  cursor: 'pointer',
                  backgroundColor: '#FFF',
                  opacity: activeSlide === idx ? 1 : 0.65,
                  transition: 'all 0.15s ease'
                }}
              >
                <img
                  src={photo}
                  alt=""
                  style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* CỘT PHẢI: THÔNG TIN SẢN PHẨM & MUA HÀNG (DESKTOP) */}
      <div className="modal-content-col" style={{ padding: '20px 22px 22px 22px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          <div>
            {getBrandDisplay(product) && (
              <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--text-muted, #6B7280)', textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: '4px' }}>
                {getBrandDisplay(product)}
              </div>
            )}
            <h2 style={{ fontSize: '1.18rem', fontWeight: 800, color: 'var(--text-dark, #111827)', lineHeight: '1.35', margin: 0 }}>
              {product.name}
            </h2>
            {typeof product.options === 'string' && product.options && (
              <div style={{ marginBottom: '10px' }}>
                <span style={{
                  display: 'inline-block',
                  padding: '4px 10px',
                  borderRadius: '6px',
                  backgroundColor: 'var(--bg-subtle-purple, #F8F6FA)',
                  color: 'var(--purple-primary, #7C3AED)',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  border: '1px solid var(--border-color, #E5E7EB)'
                }}>
                  Quy cách: {product.options}
                </span>
              </div>
            )}
          </div>

          {/* 3. CHỌN PHÂN LOẠI HÀNG (NẾU CÓ OPTIONS) */}
          {hasOptions && (
            <div style={{ marginBottom: '14px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <span style={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--text-dark)' }}>
                  Phân loại ({options.length})
                  {activeOption && <span aria-live="polite" style={{ display: 'block' }}>
                    Đang chọn #{selectedOptionIndex + 1} · {getOptionDisplayName(activeOption, selectedOptionIndex)}
                  </span>}
                </span>
                {activeOption && (
                  <span style={{
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    color: isOptionSoldOut ? '#EF4444' : '#10B981',
                    backgroundColor: isOptionSoldOut ? '#FEE2E2' : '#D1FAE5',
                    padding: '2px 8px',
                    borderRadius: '6px'
                  }}>
                    {isOptionSoldOut ? 'Hết hàng' : 'Còn hàng'}
                  </span>
                )}
              </div>
              <div style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '8px',
                paddingRight: '4px',
                paddingBottom: '8px'
              }}>
                {options.map((opt, idx) => {
                  const isSelected = idx === selectedOptionIndex;
                  const isSoldOut = Boolean(opt.is_sold_out || opt.isSoldOut || opt.status === 'out_of_stock' || opt.status === 'sold_out');
                  const optPriceWon = optionWon(opt);
                  const optPriceVnd = storefrontVnd(optPriceWon, krwRate);
                  const optImg = opt.image_url || opt.imageUrl || defaultProductImage;

                  return (
                    <button
                      key={opt.id || idx}
                      type="button"
                      aria-pressed={isSelected}
                      disabled={isSoldOut}
                      onClick={() => setSelectedOptionIndex(idx)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        padding: '9px 12px',
                        borderRadius: '12px',
                        border: isSelected ? '2px solid #2563EB' : '1px solid var(--border-color, #E5E7EB)',
                        backgroundColor: isSelected ? 'rgba(37, 99, 235, 0.05)' : (isSoldOut ? 'var(--bg-subtle-purple, #F9FAFB)' : 'var(--bg-white, #FFFFFF)'),
                        opacity: isSoldOut ? 0.55 : 1,
                        cursor: isSoldOut ? 'not-allowed' : 'pointer',
                        textAlign: 'left',
                        transition: 'all 0.15s ease'
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{
                          fontSize: '0.82rem',
                          fontWeight: isSelected ? 700 : 600,
                          color: isSelected ? '#1D4ED8' : 'var(--text-dark, #1F2937)',
                          whiteSpace: 'normal',
                          lineHeight: 1.3
                        }}>
                          #{idx + 1} · {getOptionDisplayName(opt, idx)}
                        </div>
                        {opt.subtitle_vi ? (
                          <div style={{
                            fontSize: '0.72rem',
                            color: isSelected ? '#2563EB' : '#6B7280',
                            marginTop: '2px',
                            fontWeight: isSelected ? 600 : 400
                          }}>
                            {opt.subtitle_vi}
                          </div>
                        ) : null}
                      </div>
                      <div style={{ textAlign: 'right', flexShrink: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '4px' }}>
                          <strong style={{ fontSize: '0.84rem', color: isSelected ? '#1D4ED8' : 'var(--text-dark)' }}>
                            {formatKrw(optPriceWon)}
                          </strong>
                        </div>
                        <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 600 }}>
                          ~{formatVnd(optPriceVnd)}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Mô tả thông tin sản phẩm (Thành phần & Công dụng) */}
          {product.description && (
            <div style={{
              margin: '0 0 4px 0',
              fontSize: '0.86rem',
              color: 'var(--text-muted, #4B5563)',
              lineHeight: '1.6',
              whiteSpace: 'pre-line',
              wordBreak: 'break-word',
              backgroundColor: 'var(--bg-subtle-purple, #F8F6FA)',
              padding: '10px 14px',
              borderRadius: '12px',
              border: '1px solid var(--border-color, #E5E7EB)'
            }}>
              {product.description}
            </div>
          )}

          {/* Hướng dẫn sử dụng */}
          {product.usage && (
            <div style={{
              margin: '4px 0',
              fontSize: '0.84rem',
              color: 'var(--text-muted, #4B5563)',
              lineHeight: '1.5',
              backgroundColor: '#F0FDF4',
              padding: '10px 14px',
              borderRadius: '12px',
              border: '1px solid #BBF7D0'
            }}>
              <div style={{ fontWeight: 700, color: '#166534', marginBottom: '4px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>💡</span> Hướng dẫn sử dụng:
              </div>
              <div style={{ whiteSpace: 'pre-line' }}>{product.usage}</div>
            </div>
          )}

          {/* Ảnh review thực tế từ người dùng (100% GDAS người mua thật) */}
          {Array.isArray(product.photoReviews) && product.photoReviews.filter(s => s && s.includes('gdasEditor')).length > 0 && (
            <div 
              className="product-photo-reviews-container"
              style={{
                margin: '4px 0 6px 0',
                backgroundColor: '#FFFBEB',
                padding: '10px 14px',
                borderRadius: '12px',
                border: '1px solid #FDE68A'
              }}
            >
              <div style={{ fontSize: '0.84rem', fontWeight: 700, color: '#92400E', marginBottom: '8px', display: 'flex', alignItems: 'center', gap: '6px' }}>
                <span>📸</span> Ảnh review thực tế ({product.photoReviews.filter(s => s && s.includes('gdasEditor')).length}):
              </div>
              <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '4px', scrollbarWidth: 'thin' }}>
                {product.photoReviews.filter(s => s && s.includes('gdasEditor')).map((imgUrl, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => {
                      const idx = allPhotos.indexOf(imgUrl);
                      if (idx !== -1) {
                        setZoomIndex(idx);
                      } else {
                        setZoomIndex(0);
                      }
                    }}
                    style={{
                      flex: '0 0 68px',
                      height: '68px',
                      borderRadius: '8px',
                      overflow: 'hidden',
                      border: '1px solid #FCD34D',
                      cursor: 'pointer',
                      padding: 0,
                      backgroundColor: '#FFFFFF'
                    }}
                  >
                    <img src={imgUrl} alt={`Review ${i + 1}`} style={{ width: '100%', height: '100%', objectFit: 'cover' }} loading="lazy" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 4. KHỐI GIÁ TIỀN */}
          <div style={{
            background: 'var(--bg-subtle-purple, #F8F6FA)',
            padding: '12px 16px',
            borderRadius: '14px',
            border: '1px solid var(--border-color, #E5E7EB)'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
              <span style={{ fontSize: '0.82rem', color: 'var(--text-muted, #6B7280)', fontWeight: 600 }}>
                Giá tại Hàn:
              </span>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                {hasDiscount && (
                  <span style={{ textDecoration: 'line-through', color: '#9CA3AF', fontSize: '0.82rem' }}>
                    {formatKrw(originalWon)}
                  </span>
                )}
                <strong style={{ fontSize: '0.94rem', color: 'var(--text-dark, #374151)', fontWeight: 700 }}>
                  {formatKrw(activeWon)}
                </strong>
                {discountBadge && (
                  <span style={{
                    backgroundColor: '#FEE2E2',
                    color: '#EF4444',
                    fontSize: '0.72rem',
                    fontWeight: 800,
                    padding: '2px 6px',
                    borderRadius: '6px'
                  }}>
                    {discountBadge}
                  </span>
                )}
              </div>
            </div>
            <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', paddingTop: '6px', borderTop: '1px dashed #E5E7EB' }}>
              <span style={{ fontSize: '0.88rem', color: 'var(--text-dark)', fontWeight: 700 }}>
                Giá trọn gói về tay:
              </span>
              <strong style={{ fontSize: '1.25rem', color: 'var(--text-dark)', fontWeight: 800 }}>
                {formatVnd(calculatedVnd)}
              </strong>
            </div>
          </div>

        </div>
        </div>

        {/* LỚP 2: THANH BẤM CỐ ĐỊNH Ở ĐÁY (LUÔN LUÔN HIỆN DIỆN 100% CÔNG THÁI HỌC) */}
        {!hideAddToCart && onOrderNow && (
          <div className="modal-fixed-action-bar">
            <button
              disabled={isOptionSoldOut}
              onClick={(e) => {
                if (isOptionSoldOut) return;
                const payloadItem = hasOptions && activeOption ? {
                  ...product,
                  cartItemId: `${product.goodsNo || product.id}_${activeOption.id || activeOption.name_vi || activeOption.name_kr}`,
                  selectedOption: activeOption,
                  selectedOptionId: activeOption.id || activeOption.name_vi || activeOption.name_kr,
                  options: activeOption.name_vi || activeOption.name_kr || activeOption.name,
                  foreignPrice: activeWon,
                  price: activeWon,
                  priceVnd: calculatedVnd,
                  productImage: activeOption.image_url || activeOption.imageUrl || product.productImage
                } : product;
                if (onOrderNow) onOrderNow(payloadItem, e);
                dismissModal();
              }}
              className={isOptionSoldOut ? '' : 'btn-gold'}
              style={{
                width: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '10px',
                padding: '14px 20px',
                borderRadius: '50px',
                cursor: isOptionSoldOut ? 'not-allowed' : 'pointer',
                border: 'none',
                backgroundColor: isOptionSoldOut ? '#E5E7EB' : '#18181B',
                color: isOptionSoldOut ? '#9CA3AF' : '#FFFFFF',
                boxShadow: isOptionSoldOut ? 'none' : '0 4px 14px rgba(0,0,0,0.18)'
              }}
            >
              <ShoppingBag size={18} />
              <span style={{ fontSize: '0.96rem', fontWeight: 800, letterSpacing: '0.3px' }}>
                {isOptionSoldOut ? 'PHÂN LOẠI NÀY ĐÃ HẾT HÀNG' : 'THÊM VÀO GIỎ HÀNG'}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* LIGHTBOX PHÓNG TO ẢNH HD FULL SCREEN HỖ TRỢ VUỐT CẢM ỨNG MƯỢT MÀ NHƯ NGOÀI TAB */}
      {zoomIndex !== null && allPhotos.length > 0 && (
        <div
          ref={zoomRef}
          role="dialog"
          aria-modal="true"
          aria-label="Ảnh sản phẩm"
          tabIndex={-1}
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'fixed',
            top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.96)',
            backdropFilter: 'blur(12px)',
            zIndex: 100000,
            display: 'flex',
            flexDirection: 'column',
            userSelect: 'none',
            touchAction: 'pan-x'
          }}
        >
          {/* Nút Đóng */}
          <button
            onClick={(e) => {
              e.stopPropagation();
              setZoomIndex(null);
            }}
            aria-label="Đóng ảnh lớn"
            style={{
              position: 'absolute',
              top: '20px',
              right: '20px',
              backgroundColor: 'rgba(255, 255, 255, 0.22)',
              border: 'none',
              borderRadius: '50%',
              width: '44px',
              height: '44px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: '#FFF',
              zIndex: 100005,
              backdropFilter: 'blur(8px)',
              boxShadow: '0 2px 10px rgba(0,0,0,0.3)'
            }}
          >
            <X size={26} />
          </button>

          {/* Counter Badge: 1 / 8 */}
          <div style={{
            position: 'absolute',
            top: '24px',
            left: '50%',
            transform: 'translateX(-50%)',
            backgroundColor: 'rgba(0, 0, 0, 0.65)',
            color: '#FFF',
            padding: '6px 18px',
            borderRadius: '20px',
            fontSize: '0.88rem',
            fontWeight: 700,
            letterSpacing: '1px',
            zIndex: 100005,
            backdropFilter: 'blur(8px)'
          }}>
            {activeZoomSlide + 1} / {allPhotos.length}
          </div>

          {/* Fullscreen Horizontal Swipe Carousel (Vuốt mượt mà tự nhiên như ngoài tab) */}
          <div 
            ref={lightboxCarouselRef}
            onScroll={handleLightboxScroll}
            onClick={() => setZoomIndex(null)}
            style={{
              display: 'flex',
              width: '100vw',
              height: '100vh',
              overflowX: 'auto',
              scrollSnapType: 'x mandatory',
              scrollBehavior: 'smooth',
              WebkitOverflowScrolling: 'touch',
              scrollbarWidth: 'none',
              msOverflowStyle: 'none'
            }}
          >
            {allPhotos.map((photoUrl, pIdx) => (
              <div 
                key={pIdx}
                style={{
                  flex: '0 0 100vw',
                  width: '100vw',
                  height: '100vh',
                  scrollSnapAlign: 'center',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '16px',
                  boxSizing: 'border-box'
                }}
              >
                <img 
                  src={photoUrl} 
                  alt={`HD Zoom ${pIdx + 1}`}
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    maxWidth: '94vw',
                    maxHeight: '86vh',
                    objectFit: 'contain',
                    borderRadius: '16px',
                    boxShadow: '0 25px 50px rgba(0,0,0,0.7)',
                    userSelect: 'none',
                    WebkitUserSelect: 'none'
                  }} 
                />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
