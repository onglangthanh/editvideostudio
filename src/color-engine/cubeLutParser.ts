import { CubeLutAsset } from '../types/template';
import { generateId } from '../utils/timecode';

export function parseCubeLutText(
  text: string,
  fileName: string,
  fileSize = text.length
): CubeLutAsset {
  const lines = text.split(/\r?\n/);
  let title = fileName.replace(/\.cube$/i, '').trim() || 'Custom LUT';
  let size = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const values: number[] = [];

  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i].trim();
    if (!raw || raw.startsWith('#')) continue;

    if (raw.startsWith('TITLE')) {
      const match = raw.match(/^TITLE\s+"?(.+?)"?$/i);
      if (match?.[1]) title = match[1].trim();
      continue;
    }

    if (raw.startsWith('LUT_1D_SIZE')) {
      throw new Error(
        `Tệp "${fileName}" là 1D LUT. Hệ thống chỉ hỗ trợ 3D Cube LUT (LUT_3D_SIZE 17, 33, hoặc 65).`
      );
    }

    if (raw.startsWith('LUT_3D_SIZE')) {
      const parts = raw.split(/\s+/);
      const parsedSize = Number(parts[1]);
      if (!Number.isInteger(parsedSize) || parsedSize < 2 || parsedSize > 65) {
        throw new Error(
          `Kích thước LUT_3D_SIZE không hợp lệ (${parts[1] ?? ''}). Hỗ trợ từ 2 đến 65 (khuyên dùng 17, 33, 65).`
        );
      }
      size = parsedSize;
      continue;
    }

    if (raw.startsWith('DOMAIN_MIN')) {
      const parts = raw.split(/\s+/).slice(1).map(Number);
      if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
        throw new Error(`Dòng DOMAIN_MIN không hợp lệ tại dòng ${i + 1}.`);
      }
      domainMin = [parts[0], parts[1], parts[2]];
      continue;
    }

    if (raw.startsWith('DOMAIN_MAX')) {
      const parts = raw.split(/\s+/).slice(1).map(Number);
      if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) {
        throw new Error(`Dòng DOMAIN_MAX không hợp lệ tại dòng ${i + 1}.`);
      }
      domainMax = [parts[0], parts[1], parts[2]];
      continue;
    }

    // Skip non-data metadata lines like LUT_3D_INPUT_RANGE if present
    if (/^[A-Z_]+/i.test(raw)) {
      continue;
    }

    const parts = raw.split(/\s+/);
    if (parts.length < 3) {
      throw new Error(`Dữ liệu RGB thiếu giá trị tại dòng ${i + 1}.`);
    }
    const r = Number(parts[0]);
    const g = Number(parts[1]);
    const b = Number(parts[2]);
    if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b)) {
      throw new Error(`Giá trị RGB không hợp lệ tại dòng ${i + 1}.`);
    }
    values.push(
      Math.max(0, Math.min(1, r)),
      Math.max(0, Math.min(1, g)),
      Math.max(0, Math.min(1, b))
    );
  }

  if (size === 0) {
    throw new Error(`Thiếu khai báo LUT_3D_SIZE trong tệp "${fileName}".`);
  }

  const expectedCount = size * size * size;
  const actualCount = values.length / 3;
  if (actualCount !== expectedCount) {
    throw new Error(
      `Số lượng điểm màu không khớp kích thước ${size}×${size}×${size}: cần ${expectedCount} dòng, tìm thấy ${actualCount} dòng.`
    );
  }

  return {
    id: generateId('lut'),
    name: fileName,
    title,
    size,
    domainMin,
    domainMax,
    data: new Float32Array(values),
    fileSize,
    createdAt: Date.now(),
  };
}

export async function parseCubeLutFile(file: File): Promise<CubeLutAsset> {
  if (!file.name.toLowerCase().endsWith('.cube')) {
    throw new Error('Vui lòng chọn tệp định dạng .cube chuẩn 3D LUT.');
  }
  const text = await file.text();
  return parseCubeLutText(text, file.name, file.size);
}

/**
 * Generates an editorial sample 17x17x17 3D Cube LUT asset (for quick testing or preset use)
 * using real .cube parser output so it passes identical validation & GPU texture packing.
 */
export function createBuiltInWarmWoodLut(): CubeLutAsset {
  const size = 17;
  const data = new Float32Array(size * size * size * 3);
  let idx = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const rf = r / (size - 1);
        const gf = g / (size - 1);
        const bf = b / (size - 1);
        // Subtle warm plywood gold highlights + slightly richer shadows
        const luma = 0.2126 * rf + 0.7152 * gf + 0.0722 * bf;
        const warmth = 0.055 * (1 - Math.abs(luma - 0.55) * 1.4);
        const outR = Math.min(1, Math.max(0, Math.pow(rf, 0.96) + warmth));
        const outG = Math.min(1, Math.max(0, Math.pow(gf, 0.98) + warmth * 0.45));
        const outB = Math.min(1, Math.max(0, Math.pow(bf, 1.03) - warmth * 0.65));
        data[idx++] = outR;
        data[idx++] = outG;
        data[idx++] = outB;
      }
    }
  }
  return {
    id: 'lut_thien_linh_warm_wood',
    name: 'ThienLinh_WarmWood_17.cube',
    title: 'Thiện Linh Warm Wood',
    size,
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
    data,
    fileSize: data.byteLength,
    createdAt: 1740000000000,
  };
}
