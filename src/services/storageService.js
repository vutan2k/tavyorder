import { ref, uploadBytes, getDownloadURL, deleteObject } from 'firebase/storage';
import { storage, auth } from '../firebase';

const MAX_INPUT_BYTES = 20 * 1024 * 1024; // 20MB trước khi nén

/**
 * Nén ảnh phía client: giữ tỷ lệ, cạnh dài tối đa maxDimension, JPEG quality giảm dần
 * cho tới khi <= maxBytes (mặc định 600KB — đủ nét để đọc bill).
 */
export const compressImageToBlob = (file, { maxDimension = 1600, maxBytes = 600 * 1024 } = {}) => {
  return new Promise((resolve, reject) => {
    if (!file) return reject(new Error('Không có file ảnh'));
    if (!/^image\//.test(file.type || '')) return reject(new Error('File không phải ảnh'));
    if (file.size > MAX_INPUT_BYTES) return reject(new Error('Ảnh quá lớn (tối đa 20MB)'));

    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được file ảnh'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Ảnh không hợp lệ'));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDimension || height > maxDimension) {
          if (width >= height) {
            height = Math.round((height * maxDimension) / width);
            width = maxDimension;
          } else {
            width = Math.round((width * maxDimension) / height);
            height = maxDimension;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        const toBlob = (quality) => new Promise((res) => canvas.toBlob((b) => res(b), 'image/jpeg', quality));

        (async () => {
          let quality = 0.85;
          let blob = await toBlob(quality);
          while (blob && blob.size > maxBytes && quality > 0.45) {
            quality -= 0.1;
            blob = await toBlob(quality);
          }
          if (!blob) return reject(new Error('Không nén được ảnh'));
          resolve(blob);
        })();
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
};

const requireAdminSession = () => {
  if (!storage || !storage.app) throw new Error('Firebase Storage chưa được khởi tạo');
  if (!auth?.currentUser) throw new Error('Phiên đăng nhập admin đã hết. Vui lòng đăng nhập lại.');
};

/**
 * Upload 1 ảnh bằng chứng của đơn lên Firebase Storage.
 * Trả về { url, path } — url là download URL công khai (đọc được bởi khách).
 */
export const uploadOrderImage = async (file, orderId, kind = 'proof') => {
  requireAdminSession();
  if (!orderId) throw new Error('Thiếu mã đơn hàng');

  const blob = await compressImageToBlob(file);
  const safeKind = String(kind).replace(/[^a-z0-9_-]/gi, '');
  const path = `orders/${orderId}/${safeKind}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.jpg`;
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, blob, {
    contentType: 'image/jpeg',
    cacheControl: 'public, max-age=31536000, immutable'
  });
  const url = await getDownloadURL(storageRef);

  // Thumb 320px để list/timeline không phải tải ảnh full.
  let thumbUrl = '';
  try {
    const thumbBlob = await compressImageToBlob(file, { maxDimension: 320, maxBytes: 30 * 1024 });
    const thumbPath = path.replace(/\.jpg$/, '-thumb.jpg');
    const thumbRef = ref(storage, thumbPath);
    await uploadBytes(thumbRef, thumbBlob, {
      contentType: 'image/jpeg',
      cacheControl: 'public, max-age=31536000, immutable'
    });
    thumbUrl = await getDownloadURL(thumbRef);
  } catch {
    thumbUrl = '';
  }

  return { url, thumbUrl, path, size: blob.size };
};

/**
 * Ảnh cọc khách gửi: upload thẳng Storage, KHÔNG cần đăng nhập (rules chỉ cho create).
 * Trả về { url, thumbUrl, path } — doc đơn chỉ lưu URL.
 */
export const uploadGuestOrderImage = async (file, orderId) => {
  if (!storage) throw new Error('Firebase Storage chưa được khởi tạo');
  if (!orderId) throw new Error('Thiếu mã đơn hàng');

  const blob = await compressImageToBlob(file, { maxDimension: 1000, maxBytes: 250 * 1024 });
  const thumbBlob = await compressImageToBlob(file, { maxDimension: 320, maxBytes: 30 * 1024 });
  const basePath = `orders/${orderId}/deposit-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

  const mainRef = ref(storage, `${basePath}.jpg`);
  await uploadBytes(mainRef, blob, {
    contentType: 'image/jpeg',
    cacheControl: 'public, max-age=31536000, immutable'
  });
  const thumbRef = ref(storage, `${basePath}-thumb.jpg`);
  await uploadBytes(thumbRef, thumbBlob, {
    contentType: 'image/jpeg',
    cacheControl: 'public, max-age=31536000, immutable'
  });

  const [url, thumbUrl] = await Promise.all([getDownloadURL(mainRef), getDownloadURL(thumbRef)]);
  return { url, thumbUrl, path: `${basePath}.jpg` };
};

export const deleteOrderImageByUrl = async (url) => {
  if (!url || !storage) return;
  try {
    await deleteObject(ref(storage, url));
  } catch {
    // ảnh cũ ngoài Storage (Drive/Zalo) hoặc đã bị xoá — bỏ qua
  }
};

/**
 * Dự phòng khi Storage bị chặn (CORS/CSP/mất phiên): nén mạnh rồi nhúng base64
 * thẳng vào document đơn hàng để khách vẫn xem được bằng chứng.
 */
export const compressImageToDataUrl = async (file, { maxDimension = 1100, maxBytes = 110 * 1024 } = {}) => {
  const blob = await compressImageToBlob(file, { maxDimension, maxBytes });
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Không đọc được ảnh nén'));
    reader.onload = () => resolve(String(reader.result));
    reader.readAsDataURL(blob);
  });
};
