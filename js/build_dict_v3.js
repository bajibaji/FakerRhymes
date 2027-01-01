#!/usr/bin/env node
'use strict';
/**
 * FakerRhymes v3 词库构建编排（CommonJS）：
 *   1) 调用 Rust 构建器 wasm-search/src/bin/build_dict_v3.rs 读取 v2 分片并输出 dict_v3 原始分片；
 *   2) 逐分片 gzip -9（浏览器用 DecompressionStream('gzip') 解压）并删除原始 .bin；
 *   3) 回写 manifest.json 的压缩体积与总计。
 * 用法: node js/build_dict_v3.js [--prefix 3] [--brotli]
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const prefixArg = args.includes('--prefix') ? args[args.indexOf('--prefix') + 1] : '3';
const measureBrotli = args.includes('--brotli');
const outDir = path.join(root, 'public', 'dict_v3');
const manifestPath = path.join(outDir, 'manifest.json');

function runBuilder() {
  const builderArgs = ['run', '--release', '--bin', 'build_dict_v3', '--', '--prefix', String(prefixArg), '--out', outDir];
  const env = { ...process.env };
  let cmd = 'cargo';
  let cmdArgs = builderArgs;
  if (process.platform === 'win32') {
    const shim = path.join(root, 'wasm-search', '.linker-shim');
    const hasGnu = spawnSync('rustup', ['toolchain', 'list'], { encoding: 'utf8' }).stdout?.includes('stable-x86_64-pc-windows-gnu');
    if (hasGnu && fs.existsSync(shim)) {
      cmd = 'cargo';
      cmdArgs = ['+stable-x86_64-pc-windows-gnu', ...builderArgs];
      env.RUSTFLAGS = `${env.RUSTFLAGS || ''} -L native=${shim}`.trim();
    }
  }
  console.log(`[build_dict_v3] ${cmd} ${cmdArgs.join(' ')}`);
  const result = spawnSync(cmd, cmdArgs, { cwd: path.join(root, 'wasm-search'), stdio: 'inherit', env });
  if (result.status !== 0) throw new Error('Rust 构建器失败，退出码 ' + result.status);
}

runBuilder();

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
let rawTotal = 0;
let gzTotal = 0;
let rawChunks = [];
const prefixes = manifest.buckets;
const hexName = (prefix) => Buffer.from(prefix, 'ascii').toString('hex');
for (const prefix of prefixes) {
  const rawPath = path.join(outDir, `${hexName(prefix)}.bin`);
  if (!fs.existsSync(rawPath)) throw new Error('缺少分片: ' + rawPath);
  const raw = fs.readFileSync(rawPath);
  const gz = zlib.gzipSync(raw, { level: 9 });
  fs.writeFileSync(rawPath + '.gz', gz);
  rawTotal += raw.length;
  gzTotal += gz.length;
  if (measureBrotli) rawChunks.push(raw);
}
for (const f of fs.readdirSync(outDir)) {
  if (f.endsWith('.bin') && f !== 'charset.bin') fs.unlinkSync(path.join(outDir, f));
}
// 清理旧格式遗留的 .bin.gz 中已不存在的分片
const expectedGz = new Set(prefixes.map((p) => `${hexName(p)}.bin.gz`));
for (const f of fs.readdirSync(outDir)) {
  if (f.endsWith('.bin.gz') && !expectedGz.has(f)) fs.unlinkSync(path.join(outDir, f));
}

const charset = fs.statSync(path.join(outDir, 'charset.bin')).size;
manifest.rawTotalBytes = rawTotal;
manifest.gzTotalBytes = gzTotal;
manifest.charsetBytes = charset;
manifest.shardCount = prefixes.length;
if (measureBrotli) {
  const t0 = Date.now();
  const combined = Buffer.concat(rawChunks);
  const brotli = zlib.brotliCompressSync(combined, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 11 } });
  manifest.brotliQ11TotalBytes = brotli.length;
  manifest.brotliQ11MeasuredAt = new Date().toISOString();
  console.log(`[build_dict_v3] brotli q11 整包: ${(brotli.length / 1048576).toFixed(2)} MiB（耗时 ${((Date.now() - t0) / 1000).toFixed(1)}s）`);
  rawChunks = null;
}
fs.writeFileSync(manifestPath, JSON.stringify(manifest));

const sizes = prefixes.map((p) => fs.statSync(path.join(outDir, `${hexName(p)}.bin.gz`)).size).sort((a, b) => a - b);
const p = (q) => sizes[Math.min(sizes.length - 1, Math.floor(sizes.length * q))];
console.log(`[build_dict_v3] ${prefixes.length} 个分片，原始 ${(rawTotal / 1048576).toFixed(2)} MiB，gzip -9 合计 ${(gzTotal / 1048576).toFixed(2)} MiB`);
console.log(`[build_dict_v3] 分片 gz 大小 p50=${p(0.5)} B p90=${p(0.9)} B p99=${p(0.99)} B max=${sizes[sizes.length - 1]} B；charset ${charset} B`);
console.log(`[build_dict_v3] manifest: ${manifestPath}`);
