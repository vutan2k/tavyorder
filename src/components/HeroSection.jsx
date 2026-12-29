import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ArrowRight } from 'lucide-react';

const BANNER_IMAGES = [
  {
    url: '/banner/banner-1.webp',
    alt: 'Store Olive Young Hàn Quốc chính hãng'
  },
  {
    url: '/banner/banner-2.webp',
    alt: 'Kệ sản phẩm mỹ phẩm nội địa Hàn Quốc tại Store'
  },
  {
    url: '/banner/banner-3.webp',
    alt: 'Kiện hàng đóng gói thực tế gửi từ Seoul về Việt Nam'
  }
];

export default function HeroSection() {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [requestedIndex, setRequestedIndex] = useState(0);
  const [loadedIndexes, setLoadedIndexes] = useState(() => new Set());
  const [touchStartX, setTouchStartX] = useState(null);
  const [isHovered, setIsHovered] = useState(false);
  const loadedIndexesRef = useRef(new Set());
  const imagePromisesRef = useRef(new Map());
  const currentIndexRef = useRef(0);
  const requestedIndexRef = useRef(0);
  const requestIdRef = useRef(0);

  const preloadImage = useCallback((index) => {
    if (imagePromisesRef.current.has(index)) {
      return imagePromisesRef.current.get(index);
    }

    if (typeof window === 'undefined' || typeof window.Image === 'undefined') {
      return Promise.resolve(false);
    }

    const promise = new Promise((resolve) => {
      const image = new window.Image();
      image.onload = () => {
        if (!loadedIndexesRef.current.has(index)) {
          loadedIndexesRef.current.add(index);
          setLoadedIndexes(new Set(loadedIndexesRef.current));
        }
        resolve(true);
      };
      image.onerror = () => {
        imagePromisesRef.current.delete(index);
        resolve(false);
      };
      image.src = BANNER_IMAGES[index].url;
    });

    imagePromisesRef.current.set(index, promise);
    return promise;
  }, []);

  const goToIndex = useCallback((index) => {
    const targetIndex = (index + BANNER_IMAGES.length) % BANNER_IMAGES.length;
    const requestId = ++requestIdRef.current;
    requestedIndexRef.current = targetIndex;
    setRequestedIndex(targetIndex);

    // Selecting the visible image cancels any older pending transition.
    if (targetIndex === currentIndexRef.current) return;

    preloadImage(targetIndex).then((loaded) => {
      if (requestId !== requestIdRef.current) return;

      if (!loaded) {
        requestedIndexRef.current = currentIndexRef.current;
        setRequestedIndex(currentIndexRef.current);
        return;
      }

      currentIndexRef.current = targetIndex;
      setCurrentIndex(targetIndex);
    });
  }, [preloadImage]);

  // The first image is the only image requested by the initial render.
  useEffect(() => {
    preloadImage(0);
  }, [preloadImage]);

  // Once the visible image is ready, warm the next image during idle time.
  useEffect(() => {
    if (!loadedIndexes.has(currentIndex)) return undefined;
    const nextIndex = (currentIndex + 1) % BANNER_IMAGES.length;
    if (loadedIndexesRef.current.has(nextIndex)) return undefined;

    let idleId;
    let timeoutId;
    const prefetch = () => preloadImage(nextIndex);

    if (typeof window.requestIdleCallback === 'function') {
      idleId = window.requestIdleCallback(prefetch, { timeout: 1500 });
    } else {
      timeoutId = window.setTimeout(prefetch, 300);
    }

    return () => {
      if (idleId !== undefined && typeof window.cancelIdleCallback === 'function') {
        window.cancelIdleCallback(idleId);
      }
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, [currentIndex, loadedIndexes, preloadImage]);

  // Tự động chuyển ảnh sau mỗi 3.5 giây (tạm dừng khi rê chuột)
  useEffect(() => {
    if (isHovered) return undefined;
    const timer = setInterval(() => {
      goToIndex(requestedIndexRef.current + 1);
    }, 3500);
    return () => clearInterval(timer);
  }, [goToIndex, isHovered]);

  const handlePrev = () => {
    goToIndex(currentIndexRef.current - 1);
  };

  const handleNext = () => {
    goToIndex(currentIndexRef.current + 1);
  };

  const handleTouchStart = (e) => {
    setTouchStartX(e.touches[0].clientX);
  };

  const handleTouchEnd = (e) => {
    if (touchStartX === null) return;
    const touchEndX = e.changedTouches[0].clientX;
    const diff = touchEndX - touchStartX;
    if (diff > 35) {
      handlePrev();
    } else if (diff < -35) {
      handleNext();
    }
    setTouchStartX(null);
  };

  return (
    <section className="hero-banner-section">
      <div className="container">
        <div className="hero-banner-wrap">
          {/* Headline & CTA */}
          <div className="hero-banner-content">
            <span className="hero-banner-tag">
              MUA HÀNG HÀN QUỐC TRỰC TIẾP TỪ STORE
            </span>

            <h1 className="hero-banner-title">
              Mỹ Phẩm & Sâm Nấm <br />
              <span className="font-serif-italic" style={{ color: 'var(--purple-primary)', fontWeight: 600 }}>Nội Địa Hàn Chính Hãng</span>
            </h1>

            <p className="hero-banner-desc">
              Phân phối và mua hộ trực tiếp từ Olive Young, hiệu thuốc và các cửa hàng uy tín tại Seoul. Giao tận tay tại Việt Nam.
            </p>

            <a
              href="#products"
              className="btn-gold hero-banner-btn"
            >
              <span>Xem tất cả sản phẩm</span>
              <ArrowRight size={15} />
            </a>
          </div>

          {/* Interactive Visual Banner Slider */}
          <div 
            className="hero-banner-slider-col"
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
          >
            <div 
              onTouchStart={handleTouchStart}
              onTouchEnd={handleTouchEnd}
              className="hero-slider-wrap"
            >
              {BANNER_IMAGES.map((img, idx) => (
                <div
                  key={idx}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: '100%',
                    backgroundImage: (idx === 0 || loadedIndexes.has(idx)) ? `url("${img.url}")` : undefined,
                    backgroundSize: 'cover',
                    backgroundPosition: 'center',
                    opacity: idx === currentIndex ? 1 : 0,
                    transform: idx === currentIndex ? 'scale(1)' : 'scale(1.04)',
                    transition: 'opacity 0.6s ease, transform 0.6s ease',
                    pointerEvents: idx === currentIndex ? 'auto' : 'none'
                  }}
                  title={img.alt}
                />
              ))}

              {/* Dãy chấm nhỏ hiển thị tổng số ảnh & ảnh đang chọn */}
              <div style={{
                position: 'absolute',
                bottom: '10px',
                left: '50%',
                transform: 'translateX(-50%)',
                display: 'flex',
                alignItems: 'center',
                gap: '5px',
                padding: '4px 10px',
                borderRadius: '20px',
                backgroundColor: 'rgba(0, 0, 0, 0.38)',
                backdropFilter: 'blur(4px)',
                zIndex: 2
              }}>
                {BANNER_IMAGES.map((_, idx) => (
                  <button
                    key={idx}
                    onClick={() => goToIndex(idx)}
                    aria-label={`Chuyển đến ảnh ${idx + 1}`}
                    style={{
                      width: idx === requestedIndex ? '16px' : '5px',
                      height: '5px',
                      borderRadius: '3px',
                      backgroundColor: idx === requestedIndex ? '#FFFFFF' : 'rgba(255, 255, 255, 0.5)',
                      border: 'none',
                      padding: 0,
                      cursor: 'pointer',
                      transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)'
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
