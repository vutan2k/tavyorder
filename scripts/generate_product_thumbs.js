import { mkdir, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const PRODUCTS_DIR = path.resolve('dist/products');
const THUMBS_DIR = path.join(PRODUCTS_DIR, 'thumbs');
const PRODUCT_IMAGE_RE = /^A[0-9]+\.(?:jpe?g|png|webp)$/i;
const CONCURRENCY = 4;
const MAX_DIMENSION = 480;
const WEBP_QUALITY = 82;

async function runWithConcurrency(items, concurrency, worker) {
  let nextIndex = 0;

  async function runWorker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      await worker(items[index]);
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, runWorker));
}

async function generateThumbnails() {
  let entries;
  try {
    entries = await readdir(PRODUCTS_DIR, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') {
      console.warn('[product-thumbs] dist/products does not exist; skipping thumbnail generation.');
      return;
    }
    throw error;
  }

  const sourceFiles = entries
    .filter((entry) => entry.isFile() && PRODUCT_IMAGE_RE.test(entry.name))
    .map((entry) => entry.name)
    .sort();

  if (sourceFiles.length === 0) {
    console.log('[product-thumbs] Generated 0 thumbnails (0 bytes); skipped 0 source images.');
    return;
  }

  await mkdir(THUMBS_DIR, { recursive: true });

  let skippedCount = 0;
  let sourceBytes = 0;
  const outputs = new Map();

  await runWithConcurrency(sourceFiles, CONCURRENCY, async (fileName) => {
    const sourcePath = path.join(PRODUCTS_DIR, fileName);
    const goodsNo = path.parse(fileName).name;
    const outputName = `${goodsNo}.webp`;
    const outputPath = path.join(THUMBS_DIR, outputName);

    try {
      const sourceStats = await stat(sourcePath);
      const result = await sharp(sourcePath)
        .resize({
          width: MAX_DIMENSION,
          height: MAX_DIMENSION,
          fit: 'inside',
          withoutEnlargement: true
        })
        .webp({ quality: WEBP_QUALITY })
        .toFile(outputPath);

      sourceBytes += sourceStats.size;
      outputs.set(outputName, result.size);
    } catch (error) {
      skippedCount += 1;
      console.warn(`[product-thumbs] Skipping ${fileName}: ${error.message}`);
    }
  });

  const totalOutputBytes = [...outputs.values()].reduce((total, size) => total + size, 0);
  console.log(
    `[product-thumbs] Generated ${outputs.size} WebP thumbnails (${totalOutputBytes} bytes) `
    + `from ${sourceFiles.length} sources (${sourceBytes} bytes); skipped ${skippedCount}.`
  );
}

generateThumbnails().catch((error) => {
  console.error(`[product-thumbs] Thumbnail generation failed: ${error.message}`);
  process.exitCode = 1;
});
