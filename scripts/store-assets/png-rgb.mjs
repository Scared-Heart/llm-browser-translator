/**
 * 纯 Node PNG 工具：读取 8-bit RGB/RGBA PNG，去 alpha（铺白底）后重编码为 24-bit RGB PNG，并提供头信息校验。
 * 不依赖 ImageMagick，仅支持 8-bit、非隔行（Chrome 截图均满足）。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { deflateSync, inflateSync } from 'node:zlib';

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crc]);
}

/** 读取 PNG 头：宽高、位深、颜色类型、是否含 alpha / tRNS */
export function readPngInfo(file) {
  const buf = readFileSync(file);
  if (!buf.subarray(0, 8).equals(SIGNATURE)) throw new Error(`非 PNG 文件: ${file}`);
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  const bitDepth = buf[24];
  const colorType = buf[25];
  const interlace = buf[28];
  const hasTrns = buf.includes(Buffer.from('tRNS', 'ascii'));
  const hasAlpha = colorType === 4 || colorType === 6 || hasTrns;
  const mode = { 0: 'Gray', 2: 'RGB', 3: 'Palette', 4: 'GrayA', 6: 'RGBA' }[colorType] ?? `type${colorType}`;
  return { width, height, bitDepth, colorType, interlace, mode, hasAlpha };
}

function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

/** 解码 8-bit RGB/RGBA PNG → { width, height, channels, pixels } */
function decodePng(file) {
  const buf = readFileSync(file);
  const info = readPngInfo(file);
  if (info.bitDepth !== 8 || info.interlace !== 0 || (info.colorType !== 2 && info.colorType !== 6)) {
    throw new Error(`不支持的 PNG 格式 ${file}: ${JSON.stringify(info)}`);
  }
  const idat = [];
  let off = 8;
  while (off < buf.length) {
    const len = buf.readUInt32BE(off);
    const type = buf.toString('ascii', off + 4, off + 8);
    if (type === 'IDAT') idat.push(buf.subarray(off + 8, off + 8 + len));
    off += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const channels = info.colorType === 6 ? 4 : 3;
  const stride = info.width * channels;
  const pixels = Buffer.alloc(stride * info.height);

  // 逐行反滤波
  for (let y = 0; y < info.height; y++) {
    const filter = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const cur = raw[src + x];
      const left = x >= channels ? pixels[dst + x - channels] : 0;
      const up = y > 0 ? pixels[dst - stride + x] : 0;
      const upLeft = y > 0 && x >= channels ? pixels[dst - stride + x - channels] : 0;
      let val;
      if (filter === 0) val = cur;
      else if (filter === 1) val = cur + left;
      else if (filter === 2) val = cur + up;
      else if (filter === 3) val = cur + ((left + up) >> 1);
      else if (filter === 4) val = cur + paeth(left, up, upLeft);
      else throw new Error(`未知滤波类型 ${filter}`);
      pixels[dst + x] = val & 0xff;
    }
  }
  return { width: info.width, height: info.height, channels, pixels };
}

/** 原地把 PNG 转为 24-bit RGB（alpha 按白底合成） */
export function flattenPngToRgb(file) {
  const { width, height, channels, pixels } = decodePng(file);
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 3 + 1);
    raw[rowStart] = 0;
    for (let x = 0; x < width; x++) {
      const s = (y * width + x) * channels;
      const d = rowStart + 1 + x * 3;
      const a = channels === 4 ? pixels[s + 3] / 255 : 1;
      raw[d] = Math.round(pixels[s] * a + 255 * (1 - a));
      raw[d + 1] = Math.round(pixels[s + 1] * a + 255 * (1 - a));
      raw[d + 2] = Math.round(pixels[s + 2] * a + 255 * (1 - a));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // RGB
  writeFileSync(
    file,
    Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]),
  );
}

// CLI：node png-rgb.mjs check <file...>
if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop()) && process.argv[2] === 'check') {
  let failed = false;
  for (const file of process.argv.slice(3)) {
    const info = readPngInfo(file);
    const ok = !info.hasAlpha && info.bitDepth === 8 && info.colorType === 2;
    if (!ok) failed = true;
    console.log(`${ok ? '✓' : '✗'} ${file}  ${info.width}x${info.height}  ${info.mode} ${info.bitDepth * (info.colorType === 6 ? 4 : 3)}-bit  alpha=${info.hasAlpha}`);
  }
  process.exit(failed ? 1 : 0);
}
