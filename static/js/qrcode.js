/**
 * Pure-JS QR Code SVG Generator (ISO/IEC 18004, Byte Mode, Error Correction Level M, Versions 1-10)
 * Works 100% offline with zero external dependencies; scannable by all iOS/Android cameras.
 */
(function (global) {
  "use strict";

  // GF(256) tables with primitive polynomial 0x11d
  const EXP = new Uint8Array(512);
  const LOG = new Uint8Array(256);
  (function initGF() {
    let x = 1;
    for (let i = 0; i < 255; i++) {
      EXP[i] = x;
      LOG[x] = i;
      x <<= 1;
      if (x & 0x100) x ^= 0x11d;
    }
    for (let i = 255; i < 512; i++) EXP[i] = EXP[i - 255];
  })();

  function gfMul(a, b) {
    if (a === 0 || b === 0) return 0;
    return EXP[LOG[a] + LOG[b]];
  }

  function rsGeneratorPoly(ecLen) {
    let poly = [1];
    for (let i = 0; i < ecLen; i++) {
      const next = new Array(poly.length + 1).fill(0);
      const factor = EXP[i];
      for (let j = 0; j < poly.length; j++) {
        next[j] ^= poly[j];
        next[j + 1] ^= gfMul(poly[j], factor);
      }
      poly = next;
    }
    return poly;
  }

  function rsCompute(data, ecLen) {
    const gen = rsGeneratorPoly(ecLen);
    const res = new Uint8Array(ecLen);
    for (let i = 0; i < data.length; i++) {
      const factor = data[i] ^ res[0];
      for (let j = 0; j < ecLen - 1; j++) res[j] = res[j + 1];
      res[ecLen - 1] = 0;
      if (factor !== 0) {
        for (let j = 0; j < ecLen; j++) {
          res[j] ^= gfMul(gen[j + 1], factor);
        }
      }
    }
    return res;
  }

  // Version specs for EC Level M: [version, totalCodewords, ecPerBlock, [[blockCount, dataCodewords], ...], alignmentPositions]
  const VERSIONS_M = [
    null,
    { v: 1, total: 26, ec: 10, blocks: [[1, 16]], align: [] },
    { v: 2, total: 44, ec: 16, blocks: [[1, 28]], align: [6, 18] },
    { v: 3, total: 70, ec: 26, blocks: [[1, 44]], align: [6, 22] },
    { v: 4, total: 100, ec: 18, blocks: [[2, 32]], align: [6, 26] },
    { v: 5, total: 134, ec: 24, blocks: [[2, 43]], align: [6, 30] },
    { v: 6, total: 172, ec: 16, blocks: [[4, 27]], align: [6, 34] },
    { v: 7, total: 196, ec: 18, blocks: [[4, 31]], align: [6, 22, 38] },
    { v: 8, total: 242, ec: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42] },
    { v: 9, total: 292, ec: 22, blocks: [[3, 36], [2, 37]], align: [6, 26, 46] },
    { v: 10, total: 346, ec: 26, blocks: [[4, 43], [1, 44]], align: [6, 28, 50] },
  ];

  // Version info bits (for versions 7-10)
  const VERSION_INFO = {
    7: 0x07c94,
    8: 0x085bc,
    9: 0x09a99,
    10: 0x0a4d3,
  };

  function utf8Bytes(str) {
    return new TextEncoder().encode(str);
  }

  function selectVersion(byteLen) {
    for (let v = 1; v <= 10; v++) {
      const spec = VERSIONS_M[v];
      const dataCap = spec.blocks.reduce((sum, [cnt, dc]) => sum + cnt * dc, 0);
      const countBits = v <= 9 ? 8 : 16;
      const neededBits = 4 + countBits + byteLen * 8;
      if (neededBits <= dataCap * 8) return spec;
    }
    throw new Error("URL too long for QR Code");
  }

  function encodeData(bytes, spec) {
    const dataCap = spec.blocks.reduce((sum, [cnt, dc]) => sum + cnt * dc, 0);
    const bits = [];
    const pushBits = (val, len) => {
      for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
    };

    // Mode 0100 (Byte)
    pushBits(0b0100, 4);
    pushBits(bytes.length, spec.v <= 9 ? 8 : 16);
    for (const b of bytes) pushBits(b, 8);

    // Terminator
    const maxBits = dataCap * 8;
    const termLen = Math.min(4, maxBits - bits.length);
    for (let i = 0; i < termLen; i++) bits.push(0);
    while (bits.length % 8 !== 0) bits.push(0);

    const dataBytes = [];
    for (let i = 0; i < bits.length; i += 8) {
      let byte = 0;
      for (let j = 0; j < 8; j++) byte = (byte << 1) | bits[i + j];
      dataBytes.push(byte);
    }

    const pad = [0xec, 0x11];
    let pIdx = 0;
    while (dataBytes.length < dataCap) {
      dataBytes.push(pad[pIdx % 2]);
      pIdx++;
    }

    // Split into blocks & compute RS EC
    const dataBlocks = [];
    const ecBlocks = [];
    let offset = 0;
    for (const [cnt, dc] of spec.blocks) {
      for (let i = 0; i < cnt; i++) {
        const blk = dataBytes.slice(offset, offset + dc);
        offset += dc;
        dataBlocks.push(blk);
        ecBlocks.push(rsCompute(blk, spec.ec));
      }
    }

    // Interleave data codewords, then EC codewords
    const finalBytes = [];
    const maxDataLen = Math.max(...dataBlocks.map((b) => b.length));
    for (let i = 0; i < maxDataLen; i++) {
      for (const blk of dataBlocks) {
        if (i < blk.length) finalBytes.push(blk[i]);
      }
    }
    for (let i = 0; i < spec.ec; i++) {
      for (const blk of ecBlocks) finalBytes.push(blk[i]);
    }
    return finalBytes;
  }

  function createMatrix(spec) {
    const size = spec.v * 4 + 17;
    const mat = Array.from({ length: size }, () => new Int8Array(size)); // 0=empty, 1=dark, -1=light
    const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

    const setFunc = (r, c, dark) => {
      if (r < 0 || c < 0 || r >= size || c >= size) return;
      mat[r][c] = dark ? 1 : -1;
      isFunc[r][c] = 1;
    };

    const drawFinder = (top, left) => {
      for (let r = -1; r <= 7; r++) {
        for (let c = -1; c <= 7; c++) {
          const rr = top + r;
          const cc = left + c;
          if (rr < 0 || cc < 0 || rr >= size || cc >= size) continue;
          const inOuter = r >= 0 && r <= 6 && c >= 0 && c <= 6;
          const onBorder = r === 0 || r === 6 || c === 0 || c === 6;
          const inCenter = r >= 2 && r <= 4 && c >= 2 && c <= 4;
          setFunc(rr, cc, inOuter && (onBorder || inCenter));
        }
      }
    };

    drawFinder(0, 0);
    drawFinder(0, size - 7);
    drawFinder(size - 7, 0);

    // Alignment patterns
    const pos = spec.align;
    for (let i = 0; i < pos.length; i++) {
      for (let j = 0; j < pos.length; j++) {
        const cr = pos[i];
        const cc = pos[j];
        if ((cr <= 8 && cc <= 8) || (cr <= 8 && cc >= size - 8) || (cr >= size - 8 && cc <= 8)) continue;
        for (let dr = -2; dr <= 2; dr++) {
          for (let dc = -2; dc <= 2; dc++) {
            const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
            setFunc(cr + dr, cc + dc, dark);
          }
        }
      }
    }

    // Timing patterns
    for (let i = 8; i < size - 8; i++) {
      setFunc(6, i, i % 2 === 0);
      setFunc(i, 6, i % 2 === 0);
    }

    // Dark module & reserve format info areas
    setFunc(size - 8, 8, true);
    for (let i = 0; i < 9; i++) {
      if (i !== 6) {
        isFunc[8][i] = 1;
        isFunc[i][8] = 1;
      }
    }
    for (let i = 0; i < 8; i++) {
      isFunc[8][size - 1 - i] = 1;
      isFunc[size - 1 - i][8] = 1;
    }

    // Reserve & write version info for v >= 7
    if (spec.v >= 7) {
      const vbits = VERSION_INFO[spec.v];
      for (let i = 0; i < 18; i++) {
        const bit = ((vbits >> i) & 1) === 1;
        const a = Math.floor(i / 3);
        const b = size - 11 + (i % 3);
        setFunc(a, b, bit);
        setFunc(b, a, bit);
      }
    }

    return { size, mat, isFunc };
  }

  function placeData(mat, isFunc, size, codewords) {
    let bitIdx = 0;
    const totalBits = codewords.length * 8;
    let upward = true;

    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vert = 0; vert < size; vert++) {
        const r = upward ? size - 1 - vert : vert;
        for (let j = 0; j < 2; j++) {
          const c = right - j;
          if (!isFunc[r][c]) {
            let dark = false;
            if (bitIdx < totalBits) {
              dark = ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1;
              bitIdx++;
            }
            mat[r][c] = dark ? 1 : -1;
          }
        }
      }
      upward = !upward;
    }
  }

  function formatBits(maskId) {
    // EC Level M = 00
    const data = (0b00 << 3) | maskId;
    let rem = data << 10;
    const gen = 0b10100110111;
    for (let i = 14; i >= 10; i--) {
      if ((rem >> i) & 1) rem ^= gen << (i - 10);
    }
    return ((data << 10) | rem) ^ 0b101010000010010;
  }

  function writeFormat(mat, size, maskId) {
    const bits = formatBits(maskId);
    const coords1 = [
      [8, 0], [8, 1], [8, 2], [8, 3], [8, 4], [8, 5], [8, 7], [8, 8],
      [7, 8], [5, 8], [4, 8], [3, 8], [2, 8], [1, 8], [0, 8],
    ];
    for (let i = 0; i < 15; i++) {
      const dark = ((bits >> (14 - i)) & 1) === 1 ? 1 : -1;
      const [r, c] = coords1[i];
      mat[r][c] = dark;
      if (i < 7) {
        mat[size - 1 - i][8] = dark;
      } else {
        mat[8][size - 15 + i] = dark;
      }
    }
  }

  const MASK_FNS = [
    (r, c) => (r + c) % 2 === 0,
    (r, c) => r % 2 === 0,
    (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ];

  function penaltyScore(mat, size) {
    let score = 0;
    // Rule 1: runs of 5+
    for (let r = 0; r < size; r++) {
      let run = 1;
      for (let c = 1; c < size; c++) {
        if (mat[r][c] === mat[r][c - 1]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else run = 1;
      }
    }
    for (let c = 0; c < size; c++) {
      let run = 1;
      for (let r = 1; r < size; r++) {
        if (mat[r][c] === mat[r - 1][c]) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score += 1;
        } else run = 1;
      }
    }
    // Rule 2: 2x2 blocks
    for (let r = 0; r < size - 1; r++) {
      for (let c = 0; c < size - 1; c++) {
        const v = mat[r][c];
        if (v === mat[r][c + 1] && v === mat[r + 1][c] && v === mat[r + 1][c + 1]) score += 3;
      }
    }
    return score;
  }

  function generateMatrix(text) {
    const bytes = utf8Bytes(text);
    const spec = selectVersion(bytes.length);
    const codewords = encodeData(bytes, spec);
    const { size, mat, isFunc } = createMatrix(spec);
    placeData(mat, isFunc, size, codewords);

    let bestMask = 0;
    let bestScore = Infinity;
    let bestMat = null;

    for (let m = 0; m < 8; m++) {
      const clone = mat.map((row) => Int8Array.from(row));
      const fn = MASK_FNS[m];
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!isFunc[r][c] && fn(r, c)) {
            clone[r][c] = -clone[r][c];
          }
        }
      }
      writeFormat(clone, size, m);
      const sc = penaltyScore(clone, size);
      if (sc < bestScore) {
        bestScore = sc;
        bestMask = m;
        bestMat = clone;
      }
    }
    return { size, matrix: bestMat };
  }

  function renderQRCodeSVG(text, pixelSize = 220) {
    try {
      const { size, matrix } = generateMatrix(text);
      const quiet = 3;
      const total = size + quiet * 2;
      let paths = "";
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (matrix[r][c] === 1) {
            paths += `M${c + quiet},${r + quiet}h1v1h-1z`;
          }
        }
      }
      return `<svg xmlns="http://www.w3.org/2000/svg" width="${pixelSize}" height="${pixelSize}" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="QR Code for Live Session">
        <rect width="${total}" height="${total}" fill="#ffffff" rx="1"/>
        <path d="${paths}" fill="#1a103d"/>
      </svg>`;
    } catch (e) {
      return `<div style="padding:16px;color:#ef4444;font-size:13px;">ไม่สามารถสร้าง QR Code ได้: ${e.message}</div>`;
    }
  }

  global.QuizQR = { renderSVG: renderQRCodeSVG };
})(window);
