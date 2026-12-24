/*
 * A small QR encoder (ISO/IEC 18004: byte mode, error correction level M, versions 1 to 20), so the
 * two-factor key is drawn in the browser and is never sent to anyone's "QR service".
 */
const ECC_PER_BLOCK = [10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26];
const BLOCKS = [1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16];

const alignCount = (v: number) => Math.floor(v / 7) + 2;
function rawCodewords(v: number): number {
  let bits = (16 * v + 128) * v + 64;
  if (v >= 2) bits -= (25 * alignCount(v) - 10) * alignCount(v) - 55;
  if (v >= 7) bits -= 36;
  return bits >> 3;
}
const dataCodewords = (v: number) => rawCodewords(v) - ECC_PER_BLOCK[v - 1] * BLOCKS[v - 1];

/** Multiplication in GF(256) with the QR polynomial. */
function mul(x: number, y: number): number {
  let z = 0;
  for (let i = 7; i >= 0; i--) z = ((z << 1) ^ ((z >>> 7) * 0x11d)) ^ (((y >>> i) & 1) * x);
  return z;
}
function divisor(degree: number): number[] {
  const out = [...Array<number>(degree - 1).fill(0), 1];
  let root = 1;
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) out[j] = mul(out[j], root) ^ (out[j + 1] ?? 0);
    root = mul(root, 2);
  }
  return out;
}
function remainder(data: number[], by: number[]): number[] {
  const out = Array<number>(by.length).fill(0);
  for (const byte of data) {
    const factor = byte ^ (out.shift() ?? 0);
    out.push(0);
    by.forEach((c, i) => { out[i] ^= mul(c, factor); });
  }
  return out;
}

function encodeData(bytes: Uint8Array, version: number): number[] {
  const bits: number[] = [];
  const push = (value: number, length: number) => { for (let i = length - 1; i >= 0; i--) bits.push((value >>> i) & 1); };
  push(0b0100, 4);
  push(bytes.length, version < 10 ? 8 : 16);
  bytes.forEach((b) => push(b, 8));
  const capacity = dataCodewords(version) * 8;
  push(0, Math.min(4, capacity - bits.length));
  push(0, (8 - (bits.length % 8)) % 8);
  for (let pad = 0xec; bits.length < capacity; pad ^= 0xec ^ 0x11) push(pad, 8);
  return Array.from({ length: capacity / 8 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((n, b) => (n << 1) | b, 0));
}

/** Splits into blocks, adds error correction to each, and interleaves them. */
function interleave(data: number[], version: number): number[] {
  const blocks = BLOCKS[version - 1], ecc = ECC_PER_BLOCK[version - 1], raw = rawCodewords(version);
  const short = blocks - (raw % blocks), shortLength = Math.floor(raw / blocks) - ecc;
  const by = divisor(ecc);
  let at = 0;
  const parts = Array.from({ length: blocks }, (_, i) => {
    const part = data.slice(at, (at += shortLength + (i < short ? 0 : 1)));
    return { part, check: remainder(part, by) };
  });
  const out: number[] = [];
  for (let i = 0; i <= shortLength; i++) for (const b of parts) if (i < b.part.length) out.push(b.part[i]);
  for (let i = 0; i < ecc; i++) for (const b of parts) out.push(b.check[i]);
  return out;
}

const MASKS: ((x: number, y: number) => boolean)[] = [
  (x, y) => (x + y) % 2 === 0, (_, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
  (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => ((x * y) % 2) + ((x * y) % 3) === 0,
  (x, y) => (((x * y) % 2) + ((x * y) % 3)) % 2 === 0, (x, y) => (((x + y) % 2) + ((x * y) % 3)) % 2 === 0,
];

/** How hard a scanner would find this pattern. Lower is better. */
function penalty(grid: boolean[][]): number {
  const size = grid.length;
  let score = 0, dark = 0;
  const line = (cells: boolean[]) => {
    let run = 1;
    for (let i = 1; i <= cells.length; i++) {
      if (cells[i] === cells[i - 1]) run++;
      else { if (run >= 5) score += run - 2; run = 1; }
    }
    const text = cells.map(Number).join('');
    score += 40 * (text.match(/(?=10111010000|00001011101)/g)?.length ?? 0);
  };
  grid.forEach(line);
  for (let x = 0; x < size; x++) line(grid.map((row) => row[x]));
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const c = grid[y][x];
    if (c) dark++;
    if (x < size - 1 && y < size - 1 && c === grid[y][x + 1] && c === grid[y + 1][x] && c === grid[y + 1][x + 1]) score += 3;
  }
  return score + 10 * Math.floor(Math.abs(dark * 20 - size * size * 10) / (size * size));
}

/** The modules of the symbol, `true` for dark, without the quiet zone. */
export function qrMatrix(text: string): boolean[][] {
  const bytes = new TextEncoder().encode(text);
  const version = BLOCKS.findIndex((_, i) => dataCodewords(i + 1) * 8 >= 4 + (i + 1 < 10 ? 8 : 16) + bytes.length * 8) + 1;
  if (version === 0) throw new Error('Too long to draw as a QR code.');
  const size = version * 4 + 17;
  const grid = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const fixed = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  const set = (x: number, y: number, dark: boolean) => { grid[y][x] = dark; fixed[y][x] = true; };

  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0); }
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx, y = cy + dy, d = Math.max(Math.abs(dx), Math.abs(dy));
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, d !== 2 && d !== 4);
    }
  }
  if (version > 1) {
    const step = Math.floor((version * 8 + alignCount(version) * 3 + 5) / (alignCount(version) * 4 - 4)) * 2;
    const at = [6];
    for (let p = size - 7; at.length < alignCount(version); p -= step) at.splice(1, 0, p);
    at.forEach((cx, i) => at.forEach((cy, j) => {
      const last = at.length - 1;
      if ((i === 0 && j === 0) || (i === 0 && j === last) || (i === last && j === 0)) return;
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(cx + dx, cy + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
    }));
  }
  const format = (mask: number) => {
    let rem = mask; // level M is 00, so the data is just the mask number
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537);
    const bits = ((mask << 10) | rem) ^ 0x5412;
    const bit = (i: number) => ((bits >>> i) & 1) !== 0;
    for (let i = 0; i <= 5; i++) set(8, i, bit(i));
    set(8, 7, bit(6)); set(8, 8, bit(7)); set(7, 8, bit(8));
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(i));
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(i));
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(i));
    set(8, size - 8, true);
  };
  format(0);
  if (version >= 7) {
    let rem = version;
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25);
    const bits = (version << 12) | rem;
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3), b = Math.floor(i / 3), dark = ((bits >>> i) & 1) !== 0;
      set(a, b, dark); set(b, a, dark);
    }
  }

  const words = interleave(encodeData(bytes, version), version);
  let i = 0;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
      const x = right - j, y = ((right + 1) & 2) === 0 ? size - 1 - v : v;
      if (!fixed[y][x] && i < words.length * 8) { grid[y][x] = ((words[i >>> 3] >>> (7 - (i & 7))) & 1) !== 0; i++; }
    }
  }

  const apply = (mask: number) => {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (!fixed[y][x] && MASKS[mask](x, y)) grid[y][x] = !grid[y][x];
    format(mask);
  };
  let best = { mask: 0, score: Infinity };
  for (let mask = 0; mask < 8; mask++) {
    apply(mask);
    const score = penalty(grid);
    if (score < best.score) best = { mask, score };
    apply(mask); // applying twice undoes it
  }
  apply(best.mask);
  return grid;
}
