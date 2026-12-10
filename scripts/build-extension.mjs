import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import * as esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PUBLIC_ICONS = path.join(ROOT, 'public', 'icons');

/* ---------------- Pure Node Anti-Aliased PNG Icon Generator ---------------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBytes, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBytes, data, crcBuf]);
}

function encodeRGBAtoPNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0; // filter: None
    rgba.copy(raw, rowStart + 1, y * stride, (y + 1) * stride);
  }

  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(v) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function smoothstep(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

/** Signed distance to a rounded box centered at (0, 0) */
function sdRoundedBox(px, py, bx, by, r) {
  const qx = Math.abs(px) - bx + r;
  const qy = Math.abs(py) - by + r;
  const out = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const inside = Math.min(Math.max(qx, qy), 0);
  return out + inside - r;
}

/** Distance from point p to line segment ab */
function distToSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = clamp01((pax * bax + pay * bay) / (bax * bax + bay * bay));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

/** Point-in-triangle check */
function isInTriangle(px, py, ax, ay, bx, by, cx, cy) {
  const d1 = (px - bx) * (ay - by) - (ax - bx) * (py - by);
  const d2 = (px - cx) * (by - cy) - (bx - cx) * (py - cy);
  const d3 = (px - ax) * (cy - ay) - (cx - ax) * (py - ay);
  const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
  const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
  return !(hasNeg && hasPos);
}

/** Blend src RGBA (0..255, alpha 0..1) over dst RGBA */
function blendOver(dst, sr, sg, sb, sa) {
  const a = clamp01(sa);
  dst[0] = sr * a + dst[0] * (1 - a);
  dst[1] = sg * a + dst[1] * (1 - a);
  dst[2] = sb * a + dst[2] * (1 - a);
  dst[3] = a + dst[3] * (1 - a);
}

function sampleIconPixel(u, v) {
  // Normalized coordinates [-1, 1]
  const x = u * 2 - 1;
  const y = v * 2 - 1;

  // Rounded squircle icon badge
  const dBox = sdRoundedBox(x, y, 0.9, 0.9, 0.38);
  const mask = 1 - smoothstep(-0.025, 0.025, dBox);
  if (mask <= 0.001) return [0, 0, 0, 0];

  // Rich luminous background gradient: deep indigo -> electric violet -> cyan glow
  const diag = clamp01((u * 0.72 + v * 0.65) * 0.92);
  let r = lerp(24, 67, diag);
  let g = lerp(24, 56, diag);
  let b = lerp(74, 202, diag);

  // Top-right cyan prism aura
  const aura1 = Math.exp(-((x - 0.45) ** 2 + (y + 0.45) ** 2) * 2.4);
  r = lerp(r, 6, aura1 * 0.62);
  g = lerp(g, 182, aura1 * 0.62);
  b = lerp(b, 212, aura1 * 0.62);

  // Bottom-left violet aura
  const aura2 = Math.exp(-((x + 0.5) ** 2 + (y - 0.52) ** 2) * 2.6);
  r = lerp(r, 139, aura2 * 0.48);
  g = lerp(g, 92, aura2 * 0.48);
  b = lerp(b, 246, aura2 * 0.48);

  const px = [r, g, b, 1];

  // Subtle glossy inner rim
  const rim = smoothstep(-0.09, -0.02, dBox) * (1 - smoothstep(-0.02, 0.02, dBox));
  blendOver(px, 255, 255, 255, rim * 0.24);

  // Incoming light beam from left into prism
  const dInBeam = distToSegment(x, y, -0.78, 0.06, -0.18, -0.03);
  const inBeam = 1 - smoothstep(0.02, 0.055, dInBeam);
  blendOver(px, 224, 242, 254, inBeam * 0.78);

  // Outgoing refracted dual beams (cyan + soft violet) representing bilingual translation
  const dOut1 = distToSegment(x, y, 0.16, -0.06, 0.76, -0.26);
  const out1 = 1 - smoothstep(0.02, 0.06, dOut1);
  blendOver(px, 103, 232, 249, out1 * 0.85);

  const dOut2 = distToSegment(x, y, 0.18, 0.04, 0.76, 0.24);
  const out2 = 1 - smoothstep(0.02, 0.06, dOut2);
  blendOver(px, 196, 181, 253, out2 * 0.82);

  // Glowing glass prism triangle vertices
  const ax = 0.0;
  const ay = -0.56;
  const bx = 0.52;
  const by = 0.42;
  const cx = -0.52;
  const cy = 0.42;

  const insidePrism = isInTriangle(x, y, ax, ay, bx, by, cx, cy);
  if (insidePrism) {
    // Left facet lighter translucent white, right facet soft cyan-tinted glass
    const facetAlpha = x < 0 ? 0.24 : 0.14;
    blendOver(px, x < 0 ? 255 : 165, x < 0 ? 255 : 243, 255, facetAlpha);
  }

  // Crisp glowing prism edges + central vertical facet line
  const e1 = distToSegment(x, y, ax, ay, bx, by);
  const e2 = distToSegment(x, y, bx, by, cx, cy);
  const e3 = distToSegment(x, y, cx, cy, ax, ay);
  const edgeDist = Math.min(e1, e2, e3);
  const edgeAlpha = 1 - smoothstep(0.032, 0.068, edgeDist);
  blendOver(px, 255, 255, 255, edgeAlpha * 0.96);

  // Inner prism ridge line
  const ridgeDist = distToSegment(x, y, 0.0, -0.52, 0.0, 0.40);
  const ridgeAlpha = 1 - smoothstep(0.016, 0.042, ridgeDist);
  blendOver(px, 224, 242, 254, ridgeAlpha * 0.55);

  // Star sparkle at apex
  const dApex = Math.hypot(x - ax, y - ay);
  const apexGlow = Math.exp(-dApex * dApex * 36);
  blendOver(px, 255, 255, 255, apexGlow * 0.7);

  return [px[0], px[1], px[2], mask];
}

function generateIconPNG(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const ss = size <= 32 ? 4 : 3; // Supersampling for crisp anti-aliased edges
  // CWS 规范：128 图标主体 96×96，四周各留 16px 透明边；小尺寸工具栏图标铺满
  const inset = size === 128 ? 16 : 0;
  const artSize = size - inset * 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;

      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const u = (x - inset + (sx + 0.5) / ss) / artSize;
          const v = (y - inset + (sy + 0.5) / ss) / artSize;
          const [sr, sg, sb, sa] = sampleIconPixel(u, v);
          r += sr * sa;
          g += sg * sa;
          b += sb * sa;
          a += sa;
        }
      }

      const samples = ss * ss;
      const outA = a / samples;
      const idx = (y * size + x) * 4;
      if (outA > 0.001) {
        rgba[idx] = Math.round(Math.min(255, r / a));
        rgba[idx + 1] = Math.round(Math.min(255, g / a));
        rgba[idx + 2] = Math.round(Math.min(255, b / a));
        rgba[idx + 3] = Math.round(Math.min(255, outA * 255));
      } else {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
      }
    }
  }

  return encodeRGBAtoPNG(size, size, rgba);
}

/* ---------------- Extension Build Pipeline ---------------- */

async function verifyNoInlineScripts(htmlPath) {
  const html = await readFile(htmlPath, 'utf8');
  const scriptTagRegex = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptTagRegex.exec(html)) !== null) {
    const attrs = match[1] ?? '';
    const body = (match[2] ?? '').trim();
    if (!/\bsrc\s*=/.test(attrs) || body.length > 0) {
      throw new Error(`MV3 CSP violation: inline <script> detected in ${htmlPath}`);
    }
  }
}

async function buildExtension() {
  await rm(DIST, { recursive: true, force: true });
  await mkdir(path.join(DIST, 'icons'), { recursive: true });
  await mkdir(PUBLIC_ICONS, { recursive: true });

  const sharedBuildOptions = {
    bundle: true,
    format: 'iife',
    target: ['es2022'],
    platform: 'browser',
    sourcemap: false,
    minify: true,
    logLevel: 'info',
  };

  await Promise.all([
    esbuild.build({
      ...sharedBuildOptions,
      entryPoints: [path.join(ROOT, 'src/background/index.ts')],
      outfile: path.join(DIST, 'background.js'),
    }),
    esbuild.build({
      ...sharedBuildOptions,
      entryPoints: [path.join(ROOT, 'src/content/index.ts')],
      outfile: path.join(DIST, 'content.js'),
    }),
    esbuild.build({
      ...sharedBuildOptions,
      entryPoints: [path.join(ROOT, 'src/content/youtube/main-world.ts')],
      outfile: path.join(DIST, 'youtube-main.js'),
    }),
    esbuild.build({
      bundle: true,
      minify: true,
      logLevel: 'info',
      entryPoints: [path.join(ROOT, 'src/content/content.css')],
      outfile: path.join(DIST, 'content.css'),
    }),
    esbuild.build({
      ...sharedBuildOptions,
      entryPoints: [path.join(ROOT, 'src/popup/popup.ts')],
      outfile: path.join(DIST, 'popup.js'),
    }),
    esbuild.build({
      ...sharedBuildOptions,
      entryPoints: [path.join(ROOT, 'src/options/options.ts')],
      outfile: path.join(DIST, 'options.js'),
    }),
  ]);

  await Promise.all([
    copyFile(path.join(ROOT, 'manifest.json'), path.join(DIST, 'manifest.json')),
    copyFile(path.join(ROOT, 'src/popup/popup.html'), path.join(DIST, 'popup.html')),
    copyFile(
      path.join(ROOT, 'src/options/options.html'),
      path.join(DIST, 'options.html'),
    ),
  ]);

  // Validate dist/content.css exists and is registered in dist/manifest.json
  const contentCssText = await readFile(path.join(DIST, 'content.css'), 'utf8');
  if (!contentCssText.trim()) {
    throw new Error('Build validation failed: dist/content.css is empty');
  }
  const distManifest = JSON.parse(
    await readFile(path.join(DIST, 'manifest.json'), 'utf8'),
  );
  const contentScriptCss = distManifest?.content_scripts?.[0]?.css ?? [];
  if (!contentScriptCss.includes('content.css')) {
    throw new Error(
      'Build validation failed: content.css missing from dist/manifest.json content_scripts[0].css',
    );
  }

  // 校验 YouTube MAIN world 脚本已打包并以 MAIN world 注册
  const ytMainText = await readFile(path.join(DIST, 'youtube-main.js'), 'utf8');
  if (!ytMainText.includes('/api/timedtext')) {
    throw new Error('Build validation failed: dist/youtube-main.js missing timedtext interceptor');
  }
  const ytEntry = (distManifest?.content_scripts ?? []).find((cs) =>
    (cs.js ?? []).includes('youtube-main.js'),
  );
  if (!ytEntry || ytEntry.world !== 'MAIN' || ytEntry.run_at !== 'document_start') {
    throw new Error(
      'Build validation failed: youtube-main.js must be registered as MAIN world document_start content script',
    );
  }
  if (ytEntry.matches.some((m) => !m.includes('youtube.com'))) {
    throw new Error('Build validation failed: youtube-main.js must only match youtube.com');
  }

  await verifyNoInlineScripts(path.join(DIST, 'popup.html'));
  await verifyNoInlineScripts(path.join(DIST, 'options.html'));

  for (const size of [16, 32, 48, 128]) {
    const png = generateIconPNG(size);
    await writeFile(path.join(DIST, 'icons', `icon${size}.png`), png);
    await writeFile(path.join(PUBLIC_ICONS, `icon${size}.png`), png);
  }

  console.log('✓ Lumina Translate MV3 extension built cleanly into dist/');
}

buildExtension().catch((err) => {
  console.error(err);
  process.exit(1);
});
