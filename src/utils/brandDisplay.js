/**
 * Hiển thị thương hiệu: dữ liệu OY thường lưu brand_vi/brand bằng tiếng Hàn.
 * Map sang tên Latinh chuẩn để giao diện khách không hiện chữ Hàn.
 */

export const BRAND_KO_TO_LATIN = {
  '에스트라': 'Estra',
  '바이오던스': 'Biodance',
  '라로슈포제': 'La Roche-Posay',
  '토리든': 'Torriden',
  '아누아': 'Anua',
  '제로이드': 'Zeroid',
  '라운드랩': 'Round Lab',
  '식물나라': 'Shikmulnara',
  '일리윤': 'Illiyun',
  '바이오더마': 'Bioderma',
  '아이오페': 'IOPE',
  '바이오가': 'Bioga',
  '포맨트': 'Forment',
  '토니모리': 'Tony Moly',
  '애프터블로우': 'After Blow',
  '메디힐': 'Mediheal',
  '달바': 'Dalba',
  '리쥬란': 'Rejuran',
  '얼터너티브스테레오': 'Alternative Stereo',
  '블랑네이처': 'Blanc Nature',
  '도미나스': 'Dominas',
  '아벤느': 'Avene',
  '닥터포헤어': 'Dr.FORHAIR',
  '박준뷰티랩': 'PARKJUN BEAUTY LAB',
  '레이비': 'Lavy',
  '비욘드': 'BEYOND',
  '트리헛': 'Tree Hut',
  '라네즈': 'Laneige',
  '다슈': 'DASHU',
  '큐라덴': 'Curaden',
  '바솔': 'VASEL',
  '하트퍼센트': 'Heart Percent',
  '헤라': 'Hera',
  '바닐라코': 'Vanilla Co',
  '어노브': 'Anove',
  '도브': 'Dove',
  '비플레인': 'Beplain',
  '끌로에': 'Chloé',
  '브링그린': 'Bring Green',
  '더하르나이': 'THE HARNAY',
  '나르시소 로드리게즈': 'Narciso Rodriguez',
  '힌스': 'Hinse',
  '한율': 'HANYUL',
  '넘버즈인': 'Numbuzin',
  '더랩바이블랑두': 'The Lab by Blanc Doux',
  '프롬리에': 'Fromley',
  '웰라쥬': 'WELLAGE',
  '오프온': 'Off-On',
  '케라스타즈': 'Kérastase',
  '휩드': 'Whipped',
  '디오디너리': 'The Ordinary',
  '코스노리': 'COSNORI',
  '로레알 프로페셔널': "L'Oréal Professionnel",
  '로레알': "L'Oréal Paris",
  '라곰': 'Lagom',
  '셀라딕스': 'CELLADIX',
  '올리오': 'OLIO',
  '리스키': 'Risky',
  '코스알엑스': 'COSRX',
  '라우쉬': 'Lush',
  '어뮤즈': 'Amuse',
  '피지오겔': 'Physiogel',
  '파티온': 'Phation',
  '로지킴': 'Rosy Kim',
  '페리페라': 'Peripera',
  '폴라초이스': "Paula's Choice",
  '퓌': 'Fwee',
  '쥬베룩': 'JUVE LOOK',
  '어반디케이': 'URBAN DECAY',
  '라카': 'Laka',
  '티젠': 'TEAZEN',
  '바세린': 'Vaseline',
  '페이보릿': 'FAVORIPS',
  '유세린': 'Eucerin',
  '동국제약': 'DONGKOOK PHARM',
  '더마비': 'Derma B',
  '마녀공장': 'Manyo Factory',
  '퐁당': 'PONG DANG',
  '몽잘': 'Mongzal',
  '메노킨': 'MENOKIN',
  '투슬래시포': 'TWO SLASH FOUR',
  '시튜에아': 'Situea',
  '티르티르': 'TIRTIR',
  '테키라': 'Tekira',
  '스타벅스': 'Starbucks',
  '세타필': 'Cetaphil',
  '루나': 'Luna',
  '니베아': 'Nivea',
  '콜만': 'Collman',
  '휴족시간': 'Hyujok Sigan',
  '아비브': 'Abib',
  '웨이크메이크': 'Wakemake',
  '홀리카홀리카': 'Holika Holika',
  '에스네이처': 'S.Nature',
  '콜게이트': 'Colgate',
  '헉슬리': 'Huxley',
  '메이크프렘': 'Make P:rem',
  '테라브레스': 'TheraBreath',
  '닥터디퍼런트': 'Dr.Different',
  '아토팜': 'Atopalm',
  '쏘내추럴': 'So Natural',
};

const HANGUL = /[\u3131-\u318E\uAC00-\uD7A3]/;

/**
 * Trả về tên thương hiệu hiển thị đã Việt hoá/Latinh hoá.
 * Không bao giờ trả về chuỗi còn chữ Hàn.
 */
export const getBrandDisplay = (product, fallback = '') => {
  const raw = String(
    product?.brand_vi || product?.brand || product?.brand_kr || ''
  ).trim();
  if (!raw) return fallback;
  if (!HANGUL.test(raw)) return raw;

  const key = raw.replace(/\s+/g, ' ').trim();
  if (BRAND_KO_TO_LATIN[key]) return BRAND_KO_TO_LATIN[key];

  // Thử tách tag/nhãn phụ: "메디힐 Mediheal" hoặc nhiều brand gộp
  const parts = key.split(/[\/,·|]/).map((p) => p.trim()).filter(Boolean);
  const mapped = parts.map((p) => BRAND_KO_TO_LATIN[p]).filter(Boolean);
  if (mapped.length === parts.length && mapped.length) return mapped.join(' · ');

  // Tên thương hiệu Latinh thường có sẵn trong tên sản phẩm (vd: "Mediheal")
  const name = String(product?.name_vi || product?.name || '');
  const latin = name.match(/[A-Za-z][A-Za-z0-9&'.:\-]*(?:\s+[A-Z][A-Za-z0-9&'.:\-]*)*/);
  if (latin && latin[0].length >= 3) return latin[0];

  return fallback;
};

/**
 * Thay tên brand Hàn trong câu/đoạn văn bằng tên Latinh; bỏ mảnh Hàn còn sót.
 * Dùng cho description/usage do scrape sinh ra.
 */
export const localizeKoText = (text) => {
  if (!text) return '';
  let out = String(text);
  for (const [ko, latin] of Object.entries(BRAND_KO_TO_LATIN)) {
    if (out.includes(ko)) out = out.split(ko).join(latin);
  }
  if (HANGUL.test(out)) {
    out = out
      .replace(/[\u3131-\u318E\uAC00-\uD7A3]+/g, ' ')
      .replace(/\s{2,}/g, ' ')
      .replace(/\s+([,.;:!?)\]])/g, '$1')
      .replace(/\[\s*\]\s*/g, '')
      .replace(/\(\s+/g, '(')
      .trim();
  }
  return out;
};
