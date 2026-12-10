/**
 * Chrome Web Store 发布包：审计 dist/ → 打包 release/lumina-translate-v<version>-cws.zip（zip 根目录即 manifest.json）
 * 用法：npm run package:cws（会先执行 build）
 */
import { execFileSync } from 'node:child_process';
import { mkdir, readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const RELEASE = path.join(ROOT, 'release');

/** 发布包允许出现的文件（与 manifest 引用一一对应） */
const ALLOWED_FILES = new Set([
  'manifest.json',
  'background.js',
  'content.js',
  'content.css',
  'youtube-main.js',
  'popup.html',
  'popup.js',
  'popup.css',
  'options.html',
  'options.js',
  'options.css',
  'icons/icon16.png',
  'icons/icon32.png',
  'icons/icon48.png',
  'icons/icon128.png',
]);

async function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await listFiles(full, base)));
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out.sort();
}

async function audit() {
  const files = await listFiles(DIST);

  // 1. 文件白名单：禁止 sourcemap、预览页、测试文件等混入
  const unexpected = files.filter((f) => !ALLOWED_FILES.has(f));
  if (unexpected.length) throw new Error(`[package-cws] dist/ 存在非发布文件: ${unexpected.join(', ')}`);
  const missing = [...ALLOWED_FILES].filter((f) => !files.includes(f));
  if (missing.length) throw new Error(`[package-cws] dist/ 缺少文件: ${missing.join(', ')}`);

  // 2. 禁止动态代码执行与远程脚本
  for (const f of files.filter((name) => /\.(js|html)$/.test(name))) {
    const text = await readFile(path.join(DIST, f), 'utf8');
    if (/\beval\s*\(|new\s+Function\s*\(|importScripts\s*\(|sourceMappingURL/.test(text)) {
      throw new Error(`[package-cws] ${f} 含 eval / new Function / importScripts / sourcemap 引用`);
    }
    if (f.endsWith('.html') && /<script[^>]+src=["']https?:/i.test(text)) {
      throw new Error(`[package-cws] ${f} 引用了远程脚本`);
    }
  }

  // 3. manifest 字段长度
  const manifest = JSON.parse(await readFile(path.join(DIST, 'manifest.json'), 'utf8'));
  if ([...manifest.name].length > 75) throw new Error('[package-cws] manifest.name 超过 75 字符');
  if ([...manifest.description].length > 132) throw new Error('[package-cws] manifest.description 超过 132 字符');
  return manifest;
}

async function main() {
  const manifest = await audit();
  await mkdir(RELEASE, { recursive: true });
  const zipPath = path.join(RELEASE, `lumina-translate-v${manifest.version}-cws.zip`);
  await rm(zipPath, { force: true });

  // 在 dist/ 内打包，保证 zip 根目录直接是 manifest.json；-X 去掉 macOS 扩展属性
  execFileSync('zip', ['-r', '-X', '-q', zipPath, '.', '-x', '.DS_Store', '-x', '*/.DS_Store'], { cwd: DIST });
  console.log(`✓ [package-cws] ${path.relative(ROOT, zipPath)}`);
  console.log(execFileSync('unzip', ['-l', zipPath]).toString());
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
