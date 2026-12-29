// 轻量二维码生成器（纯本地、零依赖）：字节模式 + 纠错等级 M，版本 1-10 自动选择
// 用于分享图里的帖子链接；上限 213 字节（分享链接约 75 字节，富余充足）
// 参考的 QR 规范实现思路（Nayuki），表数据来自 ISO/IEC 18004

/* ---- GF(256) 域，生成多项式 0x11D ---- */
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(function initGF() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) GF_EXP[i] = GF_EXP[i - 255];
})();
function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

/* ---- Reed-Solomon ---- */
function rsDivisor(degree) {
  const r = new Uint8Array(degree);
  r[degree - 1] = 1;
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      r[j] = gfMul(r[j], root);
      if (j + 1 < degree) r[j] ^= r[j + 1];
    }
    root = gfMul(root, 2);
  }
  return r;
}
function rsRemainder(data, divisor) {
  const out = new Uint8Array(divisor.length);
  for (const b of data) {
    const factor = b ^ out[0];
    out.copyWithin(0, 1);
    out[out.length - 1] = 0;
    for (let i = 0; i < out.length; i++) out[i] ^= gfMul(divisor[i], factor);
  }
  return out;
}

/* ---- 纠错等级 M 的分块表：版本 -> [ [块数, 每块总码字, 每块数据码字], ... ] ---- */
const EC_BLOCKS_M = {
  1: [[1, 26, 16]],
  2: [[1, 44, 28]],
  3: [[1, 70, 44]],
  4: [[2, 50, 32]],
  5: [[2, 67, 43]],
  6: [[4, 43, 27]],
  7: [[4, 49, 31]],
  8: [[2, 60, 38], [2, 61, 39]],
  9: [[3, 58, 36], [2, 59, 37]],
  10: [[4, 69, 43], [1, 70, 44]],
};
/* 各版本对位图形中心坐标（版本 1 无对位图形） */
const ALIGN_CENTERS = {
  2: [6, 18], 3: [6, 22], 4: [6, 26], 5: [6, 30], 6: [6, 34],
  7: [6, 22, 38], 8: [6, 24, 42], 9: [6, 26, 46], 10: [6, 28, 50],
};
const dataCodewordsOf = (v) => EC_BLOCKS_M[v].reduce((a, [n, , d]) => a + n * d, 0);

/* ---- 比特流：字节模式 ---- */
function encodeBytes(text) {
  const bytes = new TextEncoder().encode(text);
  let version = 0;
  for (let v = 1; v <= 10; v++) {
    const cap = dataCodewordsOf(v) - (v >= 10 ? 3 : 2);
    if (bytes.length <= cap) { version = v; break; }
  }
  if (!version) throw new Error('二维码内容过长（最多 213 字节）');
  const dataCW = dataCodewordsOf(version);
  const bits = [];
  const push = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
  push(4, 4); // 字节模式
  push(bytes.length, version >= 10 ? 16 : 8);
  for (const b of bytes) push(b, 8);
  push(0, Math.min(4, dataCW * 8 - bits.length)); // 终止符
  while (bits.length % 8) bits.push(0);
  const out = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    out.push(b);
  }
  for (let pad = 0xec; out.length < dataCW; pad ^= 0xec ^ 0x11) out.push(pad);
  return { version, codewords: Uint8Array.from(out) };
}

/* ---- 分块纠错 + 交织 ---- */
function interleave(codewords, version) {
  const dataParts = [];
  const eccParts = [];
  let pos = 0;
  for (const [count, total, dataLen] of EC_BLOCKS_M[version]) {
    for (let b = 0; b < count; b++) {
      const chunk = codewords.slice(pos, pos + dataLen);
      pos += dataLen;
      dataParts.push(chunk);
      eccParts.push(rsRemainder(chunk, rsDivisor(total - dataLen)));
    }
  }
  const out = [];
  const maxData = Math.max(...dataParts.map((p) => p.length));
  for (let k = 0; k < maxData; k++) for (const p of dataParts) if (k < p.length) out.push(p[k]);
  const eccLen = eccParts[0].length;
  for (let k = 0; k < eccLen; k++) for (const p of eccParts) out.push(p[k]);
  return Uint8Array.from(out);
}

/* ---- 矩阵 ---- */
function buildMatrix(version, finalData) {
  const size = version * 4 + 17;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));
  const set = (row, col, dark) => { modules[row][col] = dark ? 1 : 0; isFunc[row][col] = 1; };

  // 三个定位图形 + 分隔带
  const drawFinder = (r0, c0) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        const rr = r0 + r, cc = c0 + c;
        if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
        const dark = r >= 0 && r <= 6 && c >= 0 && c <= 6
          && (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        set(rr, cc, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // 校正图形
  const centers = ALIGN_CENTERS[version] || [];
  for (const r of centers) {
    for (const c of centers) {
      if ((r <= 8 && c <= 8) || (r <= 8 && c >= size - 9) || (r >= size - 9 && c <= 8)) continue;
      for (let dr = -2; dr <= 2; dr++) {
        for (let dc = -2; dc <= 2; dc++) set(r + dr, c + dc, Math.max(Math.abs(dr), Math.abs(dc)) !== 1);
      }
    }
  }

  // 时序图形
  for (let i = 8; i < size - 8; i++) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }

  // 格式信息（先占位，选完掩码后重写）；版本 ≥7 时还有版本信息
  const drawFormat = (mask) => {
    const data = mask; // 纠错等级 M 的格式位是 0b00，左移 3 后即 mask
    let rem = data;
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((data << 10) | rem) ^ 0x5412;
    const get = (i) => (bits >>> i) & 1;
    for (let i = 0; i <= 5; i++) set(i, 8, get(i));
    set(7, 8, get(6));
    set(8, 8, get(7));
    set(8, 7, get(8));
    for (let i = 9; i < 15; i++) set(8, 14 - i, get(i));
    for (let i = 0; i < 8; i++) set(8, size - 1 - i, get(i));
    for (let i = 8; i < 15; i++) set(size - 15 + i, 8, get(i));
    set(size - 8, 8, 1); // 永远为暗的固定模块
  };
  drawFormat(0);
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const bit = (bits >>> i) & 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      set(b, a, bit);
      set(a, b, bit);
    }
  }

  // 数据按蛇形摆入（跳过功能图形）
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const col = right - j;
        const upward = ((right + 1) & 2) === 0;
        const row = upward ? size - 1 - vert : vert;
        if (!isFunc[row][col] && i < finalData.length * 8) {
          modules[row][col] = (finalData[i >>> 3] >>> (7 - (i & 7))) & 1;
          i++;
        }
      }
    }
  }

  // 掩码：8 种全部试一遍，罚分最低的胜出
  const MASKS = [
    (r, c) => (r + c) % 2 === 0,
    (r, c) => r % 2 === 0,
    (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(c / 3) + Math.floor(r / 2)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];
  const penalty = () => {
    let score = 0;
    for (let axis = 0; axis < 2; axis++) { // N1：行/列同色连续段
      for (let k = 0; k < size; k++) {
        let run = 1, prev = -1;
        for (let j = 0; j <= size; j++) {
          const v = j < size ? (axis ? modules[j][k] : modules[k][j]) : -1;
          if (v === prev) run++;
          else {
            if (prev >= 0 && run >= 5) score += 3 + (run - 5);
            run = 1; prev = v;
          }
        }
      }
    }
    for (let r = 0; r < size - 1; r++) { // N2：2×2 同色块
      for (let c = 0; c < size - 1; c++) {
        const v = modules[r][c];
        if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) score += 3;
      }
    }
    for (let axis = 0; axis < 2; axis++) { // N3：类定位图形 1011101 带四格浅色
      for (let k = 0; k < size; k++) {
        for (let s = -4; s + 10 < size + 4; s++) {
          let ok = true;
          for (let t = -4; t <= 7; t++) {
            const pos = s + t;
            const v = pos >= 0 && pos < size ? (axis ? modules[pos][k] : modules[k][pos]) : 0;
            const want = t >= 0 && t <= 6 ? (t === 0 || t === 2 || t === 3 || t === 4 || t === 6) : 0;
            if (v !== want) { ok = false; break; }
          }
          if (ok) score += 40;
        }
      }
    }
    let dark = 0; // N4：暗模块占比
    for (const row of modules) for (const v of row) dark += v;
    score += Math.floor(Math.abs((dark * 100) / (size * size) - 50) / 5) * 10;
    return score;
  };

  let bestMask = 0;
  let bestScore = Infinity;
  for (let m = 0; m < 8; m++) {
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && MASKS[m](r, c)) modules[r][c] ^= 1;
      }
    }
    const s = penalty();
    if (s < bestScore) { bestScore = s; bestMask = m; }
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        if (!isFunc[r][c] && MASKS[m](r, c)) modules[r][c] ^= 1;
      }
    }
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!isFunc[r][c] && MASKS[bestMask](r, c)) modules[r][c] ^= 1;
    }
  }
  drawFormat(bestMask);
  return { size, modules };
}

/* ---- 入口 ---- */
export function makeQR(text) {
  const { version, codewords } = encodeBytes(String(text || ''));
  const finalData = interleave(codewords, version);
  const { size, modules } = buildMatrix(version, finalData);
  return {
    size,
    version,
    dark(row, col) { return modules[row][col] === 1; },
  };
}
