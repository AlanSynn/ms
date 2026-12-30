// A QR code encoder for the group cards (ISO/IEC 18004): byte mode, error
// correction level M, versions 1 to 10 (up to 213 bytes). A group card's link
// (`<site>/app/#join=ABCDEFGH`, about 45 bytes) is version 4: 33 modules.
// The layout follows Project Nayuki's reference encoder; tests/class-cards.test.ts
// compares the output with libqrencode.

export type QrCode = {
  version: number;
  size: number;
  /** The mask the penalty rules chose, or the one asked for. */
  mask: number;
  /** Row-major, 1 = dark. */
  modules: Uint8Array;
};

/** Light modules a scanner needs on every side. */
export const QR_QUIET_ZONE = 4;

const EC_PER_BLOCK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5];
const MAX_VERSION = EC_PER_BLOCK.length;

const rawCodewords = (version: number) => {
  let modules = (16 * version + 128) * version + 64;
  if (version >= 2) {
    const align = Math.floor(version / 7) + 2;
    modules -= (25 * align - 10) * align - 55;
    if (version >= 7) modules -= 36;
  }
  return Math.floor(modules / 8);
};
const dataCodewords = (version: number) => rawCodewords(version) - EC_PER_BLOCK[version - 1] * BLOCKS[version - 1];
const countBits = (version: number) => (version < 10 ? 8 : 16);

// GF(256) over x^8 + x^4 + x^3 + x^2 + 1.
const EXP = new Uint8Array(512);
const LOG = new Uint8Array(256);
for (let index = 0, value = 1; index < 255; index++) {
  EXP[index] = value;
  LOG[value] = index;
  value <<= 1;
  if (value & 0x100) value ^= 0x11d;
}
for (let index = 255; index < 512; index++) EXP[index] = EXP[index - 255];
const multiply = (left: number, right: number) => (left && right ? EXP[LOG[left] + LOG[right]] : 0);

/** The Reed-Solomon generator (x - a^0)(x - a^1)…, highest power first. */
const generator = (degree: number) => {
  let poly = [1];
  for (let root = 0; root < degree; root++) {
    const next = new Array<number>(poly.length + 1).fill(0);
    poly.forEach((coefficient, index) => {
      next[index] ^= coefficient;
      next[index + 1] ^= multiply(coefficient, EXP[root]);
    });
    poly = next;
  }
  return poly;
};

const errorCorrection = (data: number[], degree: number) => {
  const divisor = generator(degree);
  const remainder = new Array<number>(degree).fill(0);
  for (const byte of data) {
    const factor = byte ^ remainder.shift()!;
    remainder.push(0);
    for (let index = 0; index < degree; index++) remainder[index] ^= multiply(divisor[index + 1], factor);
  }
  return remainder;
};

const codewords = (bytes: Uint8Array, version: number) => {
  const bits: number[] = [];
  const push = (value: number, length: number) => {
    for (let bit = length - 1; bit >= 0; bit--) bits.push((value >>> bit) & 1);
  };
  push(0b0100, 4);
  push(bytes.length, countBits(version));
  bytes.forEach(byte => push(byte, 8));
  const capacity = dataCodewords(version) * 8;
  push(0, Math.min(4, capacity - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  const data: number[] = [];
  for (let index = 0; index < bits.length; index += 8) data.push(bits.slice(index, index + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
  for (let pad = 0xec; data.length < dataCodewords(version); pad ^= 0xec ^ 0x11) data.push(pad);

  // Split into blocks (short ones first), add error correction, then interleave.
  const blocks = BLOCKS[version - 1];
  const degree = EC_PER_BLOCK[version - 1];
  const raw = rawCodewords(version);
  const shortBlocks = blocks - (raw % blocks);
  const shortLength = Math.floor(raw / blocks) - degree;
  const dataBlocks: number[][] = [];
  for (let block = 0, start = 0; block < blocks; block++) {
    const length = shortLength + (block < shortBlocks ? 0 : 1);
    dataBlocks.push(data.slice(start, start + length));
    start += length;
  }
  const ecBlocks = dataBlocks.map(block => errorCorrection(block, degree));
  const result: number[] = [];
  for (let index = 0; index <= shortLength; index++) dataBlocks.forEach(block => { if (index < block.length) result.push(block[index]); });
  for (let index = 0; index < degree; index++) ecBlocks.forEach(block => result.push(block[index]));
  return result;
};

const alignmentPositions = (version: number, size: number) => {
  if (version === 1) return [];
  const count = Math.floor(version / 7) + 2;
  const step = Math.ceil((version * 4 + 4) / (count * 2 - 2)) * 2;
  const positions = [6];
  for (let position = size - 7; positions.length < count; position -= step) positions.splice(1, 0, position);
  return positions;
};

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0,
  (_x, y) => y % 2 === 0,
  (x) => x % 3 === 0,
  (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0,
  (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0,
  (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

const penalty = (modules: Uint8Array, size: number) => {
  let score = 0;
  const lines = (at: (line: number, index: number) => number) => {
    for (let line = 0; line < size; line++) {
      let color = 0;
      let run = 0;
      const history = [0, 0, 0, 0, 0, 0, 0];
      const addHistory = (length: number) => {
        if (history[0] === 0) length += size; // the light border before the line
        history.pop();
        history.unshift(length);
      };
      const finderLike = () => {
        const unit = history[1];
        const core = unit > 0 && history[2] === unit && history[3] === unit * 3 && history[4] === unit && history[5] === unit;
        return (core && history[0] >= unit * 4 && history[6] >= unit ? 1 : 0) + (core && history[6] >= unit * 4 && history[0] >= unit ? 1 : 0);
      };
      for (let index = 0; index < size; index++) {
        if (at(line, index) === color) {
          run++;
          if (run === 5) score += 3;
          else if (run > 5) score++;
        } else {
          addHistory(run);
          if (!color) score += finderLike() * 40;
          color = at(line, index);
          run = 1;
        }
      }
      if (color) { addHistory(run); run = 0; }
      addHistory(run + size); // the light border after the line
      score += finderLike() * 40;
    }
  };
  lines((y, x) => modules[y * size + x]);
  lines((x, y) => modules[y * size + x]);
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const color = modules[y * size + x];
      if (color === modules[y * size + x + 1] && color === modules[(y + 1) * size + x] && color === modules[(y + 1) * size + x + 1]) score += 3;
    }
  }
  const dark = modules.reduce((sum, module) => sum + module, 0);
  const total = size * size;
  score += (Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
  return score;
};

/** Encodes text as the smallest version that holds it; `mask` forces one of the eight masks. */
export const encodeQr = (text: string, mask?: number): QrCode => {
  const bytes = new TextEncoder().encode(text);
  let version = 1;
  while (version <= MAX_VERSION && 4 + countBits(version) + bytes.length * 8 > dataCodewords(version) * 8) version++;
  if (version > MAX_VERSION) throw new Error('This text is too long for a group card code.');
  const size = version * 4 + 17;
  const base = new Uint8Array(size * size);
  const reserved = new Uint8Array(size * size);
  const put = (x: number, y: number, dark: boolean) => {
    base[y * size + x] = dark ? 1 : 0;
    reserved[y * size + x] = 1;
  };

  for (let index = 0; index < size; index++) {
    put(6, index, index % 2 === 0);
    put(index, 6, index % 2 === 0);
  }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) {
      for (let dx = -4; dx <= 4; dx++) {
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= size || y >= size) continue;
        const ring = Math.max(Math.abs(dx), Math.abs(dy));
        put(x, y, ring !== 2 && ring !== 4);
      }
    }
  }
  const align = alignmentPositions(version, size);
  align.forEach((cx, i) => align.forEach((cy, j) => {
    const last = align.length - 1;
    if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) put(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
  }));
  // Format areas are reserved now and drawn per mask.
  const drawFormat = (target: Uint8Array, chosen: number) => {
    const data = (0b00 << 3) | chosen; // level M
    let remainder = data;
    for (let index = 0; index < 10; index++) remainder = (remainder << 1) ^ ((remainder >>> 9) * 0x537);
    const bits = ((data << 10) | remainder) ^ 0x5412;
    const bit = (index: number) => (bits >>> index) & 1;
    const set = (x: number, y: number, value: number) => { target[y * size + x] = value; reserved[y * size + x] = 1; };
    for (let index = 0; index <= 5; index++) set(8, index, bit(index));
    set(8, 7, bit(6));
    set(8, 8, bit(7));
    set(7, 8, bit(8));
    for (let index = 9; index < 15; index++) set(14 - index, 8, bit(index));
    for (let index = 0; index < 8; index++) set(size - 1 - index, 8, bit(index));
    for (let index = 8; index < 15; index++) set(8, size - 15 + index, bit(index));
    set(8, size - 8, 1);
  };
  drawFormat(base, 0);
  if (version >= 7) {
    let remainder = version;
    for (let index = 0; index < 12; index++) remainder = (remainder << 1) ^ ((remainder >>> 11) * 0x1f25);
    const bits = (version << 12) | remainder;
    for (let index = 0; index < 18; index++) {
      const dark = ((bits >>> index) & 1) === 1;
      const a = size - 11 + (index % 3);
      const b = Math.floor(index / 3);
      put(a, b, dark);
      put(b, a, dark);
    }
  }

  const stream = codewords(bytes, version);
  let bitIndex = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vertical = 0; vertical < size; vertical++) {
      for (let column = 0; column < 2; column++) {
        const x = right - column;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? size - 1 - vertical : vertical;
        if (reserved[y * size + x] || bitIndex >= stream.length * 8) continue;
        base[y * size + x] = (stream[bitIndex >>> 3] >>> (7 - (bitIndex & 7))) & 1;
        bitIndex++;
      }
    }
  }

  const masked = (chosen: number) => {
    const modules = base.slice();
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      if (!reserved[y * size + x] && MASKS[chosen](x, y)) modules[y * size + x] ^= 1;
    }
    drawFormat(modules, chosen);
    return modules;
  };
  if (mask !== undefined) {
    if (!Number.isInteger(mask) || mask < 0 || mask > 7) throw new Error('A QR mask is 0 to 7.');
    return { version, size, mask, modules: masked(mask) };
  }
  let best: QrCode | undefined;
  let bestScore = Infinity;
  for (let chosen = 0; chosen < 8; chosen++) {
    const modules = masked(chosen);
    const score = penalty(modules, size);
    if (score < bestScore) { best = { version, size, mask: chosen, modules }; bestScore = score; }
  }
  return best!;
};

/** The dark modules as one filled path in module units, so viewers and printers leave no seams between modules. */
export const qrPath = ({ size, modules }: QrCode) => {
  let path = '';
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (!modules[y * size + x]) continue;
      let end = x;
      while (end + 1 < size && modules[y * size + end + 1]) end++;
      path += `M${x} ${y}h${end - x + 1}v1h${x - end - 1}z`;
      x = end;
    }
  }
  return path;
};

/** The viewBox of an SVG that shows the code with its quiet zone around it. */
export const qrViewBox = ({ size }: QrCode) =>
  `${-QR_QUIET_ZONE} ${-QR_QUIET_ZONE} ${size + QR_QUIET_ZONE * 2} ${size + QR_QUIET_ZONE * 2}`;
