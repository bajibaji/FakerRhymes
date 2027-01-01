#!/usr/bin/env node
'use strict';
/**
 * FakerRhymes v3 词库检索性能跑分（Node 环境，加载与浏览器一致的 .bin.gz 分片 + WASM 查询内核）。
 * 用法: node js/benchmark_node.js
 * 输出词库统计与三项平均耗时：精确检索、250 变体批量精确检索、后缀范围扫描。
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { performance } = require('perf_hooks');
const { pathToFileURL } = require('url');

const DICT_DIR = path.join(__dirname, '..', 'public', 'dict_v3');
const manifest = JSON.parse(fs.readFileSync(path.join(DICT_DIR, 'manifest.json'), 'utf8'));
const charsetBytes = fs.readFileSync(path.join(DICT_DIR, manifest.charset || 'charset.bin'));

function shardFile(prefix) {
  let hex = '';
  for (let i = 0; i < prefix.length; i++) hex += prefix.charCodeAt(i).toString(16).padStart(2, '0');
  return path.join(DICT_DIR, `${hex}.bin.gz`);
}
function loadShardRaw(prefix) {
  return new Uint8Array(zlib.gunzipSync(fs.readFileSync(shardFile(prefix))));
}
function parseHeader(data) {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const entryCount = view.getUint32(8, true);
  const blockSize = view.getUint32(12, true);
  const blockCount = view.getUint32(16, true);
  const keysLen = view.getUint32(20, true);
  const keysStart = 32 + blockCount * 4;
  const wordsBlocksStart = keysStart + keysLen;
  return { view, entryCount, blockSize, blockCount, keysStart, wordsBlocksStart };
}
function shardKeys(data, meta, limit = 2000) {
  const keys = [];
  let prev = [];
  for (let block = 0; block < meta.blockCount && keys.length < limit; block++) {
    let pos = meta.keysStart + meta.view.getUint32(32 + block * 4, true);
    const end = Math.min(meta.entryCount, (block + 1) * meta.blockSize);
    for (let i = block * meta.blockSize; i < end; i++) {
      const lcp = data[pos];
      const slen = data[pos + 1];
      pos += 2;
      const next = prev.slice(0, lcp);
      for (let j = 0; j < slen; j++) next.push(data[pos + j]);
      pos += slen;
      prev = next;
      keys.push(String.fromCharCode(...next));
    }
  }
  return keys;
}

async function main() {
  console.log('=== FakerRhymes v3 词库检索性能跑分基准测试 ===');
  const totalRaw = manifest.rawTotalBytes || 0;
  console.log(`载入 manifest：${manifest.entryCount} 键 / ${manifest.totalWords} 词 / ${manifest.lyricCount} 歌词热词 / ${manifest.buckets.length} 分片 / 原始 ${(totalRaw / 1024 / 1024).toFixed(2)} MB`);
  if (!manifest || manifest.format !== 'fakerhymes-dict-v3') throw new Error('manifest 格式不匹配');

  const wasmMod = await import(pathToFileURL(path.join(__dirname, 'pkg', 'wasm_search.js')).href);
  const wasmBytes = fs.readFileSync(path.join(__dirname, 'pkg', 'wasm_search_bg.wasm'));
  await wasmMod.default({ module_or_path: wasmBytes });
  if (!wasmMod.init_v3(new Uint8Array(charsetBytes), manifest.bucketPrefixLen)) throw new Error('WASM init_v3 失败');
  console.log('WASM 查询内核已初始化');

  const loaded = new Map();
  function ensureBucket(prefix) {
    if (loaded.has(prefix)) return loaded.get(prefix);
    const data = loadShardRaw(prefix);
    if (!wasmMod.load_shard(prefix, data)) throw new Error('load_shard 失败: ' + prefix);
    loaded.set(prefix, data);
    return data;
  }
  const prefixes = manifest.buckets;
  const prefixLen = manifest.bucketPrefixLen;

  // 读取少量真实键：用于测试 1/2/3
  const sampleKeys = [];
  const step = Math.max(1, Math.floor(prefixes.length / 260));
  for (let bi = 0; bi < prefixes.length && sampleKeys.length < 260; bi += step) {
    const prefix = prefixes[bi];
    const data = ensureBucket(prefix);
    const meta = parseHeader(data);
    const keys = shardKeys(data, meta, 1);
    if (keys.length) sampleKeys.push(keys[0]);
  }

  console.log('\n--- 开始跑分测试 ---');
  // 测试 1：精确检索（选中间附近的真实 reversed_key）
  const targetReversed = sampleKeys[Math.floor(sampleKeys.length / 2)];
  const targetKeyOriginal = targetReversed.split('').reverse().join('');
  {
    const data = ensureBucket(targetReversed.slice(0, prefixLen));
    if (!data) throw new Error('目标分片缺失');
  }
  const warm1 = wasmMod.query_exact_batch([targetKeyOriginal]);
  console.log(`测试 1: 精确检索 (reversed_key: "${targetReversed}")`);
  const runs1 = 10000;
  const start1 = performance.now();
  let exactResult = '';
  for (let i = 0; i < runs1; i++) exactResult = wasmMod.query_exact_batch([targetKeyOriginal]);
  const avg1 = (performance.now() - start1) / runs1;
  console.log(`  -> 匹配结果词汇数: ${exactResult ? exactResult.split(',').length : 0}（预热命中 ${warm1 ? '是' : '否'}）`);
  console.log(`  -> 重复次数: ${runs1}`);
  console.log(`  -> 平均每次检索耗时: ${avg1.toFixed(4)} ms (${(avg1 * 1000).toFixed(1)} 微秒)`);

  // 测试 2：批量变体精确检索（250 个真实存在的键）
  const variants = [];
  for (let i = 0; i < 250; i++) {
    const reversed = sampleKeys[(i * 7) % sampleKeys.length];
    ensureBucket(reversed.slice(0, prefixLen));
    variants.push(reversed.split('').reverse().join(''));
  }
  wasmMod.query_exact_batch(variants);
  const runs2 = 100;
  const start2 = performance.now();
  let found2 = 0;
  for (let r = 0; r < runs2; r++) {
    const res = wasmMod.query_exact_batch(variants);
    found2 = res ? res.split(',').length : 0;
  }
  const avg2 = (performance.now() - start2) / runs2;
  console.log(`\n测试 2: 批量变体精确匹配（${variants.length} 个真实存在的键）`);
  console.log(`  -> 单次去重命中词汇数: ${found2}`);
  console.log(`  -> 重复次数: ${runs2}`);
  console.log(`  -> 平均单次批量查询耗时: ${avg2.toFixed(3)} ms`);

  // 测试 3：后缀范围检索（与旧基线同一取键规则：全局第 10000 个键的前 2 字符）
  let sampleReversed = '';
  {
    let remaining = 10000;
    for (const prefix of prefixes) {
      const data = ensureBucket(prefix);
      const meta = parseHeader(data);
      if (remaining >= meta.entryCount) { remaining -= meta.entryCount; continue; }
      const keys = shardKeys(data, meta, meta.entryCount);
      sampleReversed = keys[remaining];
      break;
    }
    if (!sampleReversed) sampleReversed = sampleKeys[0];
  }
  const targetSuffix = sampleReversed.slice(0, 2);
  for (const p of prefixes) if (p.startsWith(targetSuffix)) ensureBucket(p);
  const suffixOriginal = targetSuffix.split('').reverse().join('');
  wasmMod.query_suffix_batch([suffixOriginal]);
  const runs3 = 500;
  const start3 = performance.now();
  let result3 = '';
  for (let i = 0; i < runs3; i++) result3 = wasmMod.query_suffix_batch([suffixOriginal]);
  const avg3 = (performance.now() - start3) / runs3;
  const wordsFound3 = result3 ? result3.split(',').length : 0;
  console.log(`\n测试 3: 后缀范围检索 (reversed_suffix: "${targetSuffix}")`);
  console.log(`  -> 匹配命中去重词汇数: ${wordsFound3}`);
  console.log(`  -> 重复次数: ${runs3}`);
  console.log(`  -> 平均后缀扫描耗时: ${avg3.toFixed(3)} ms`);

  console.log('\n======================================');
  console.log(`v3 查询内核（WASM）平均耗时：精确 ${avg1.toFixed(4)} ms / 批量 ${avg2.toFixed(3)} ms / 后缀 ${avg3.toFixed(3)} ms`);
}

main().catch((e) => { console.error(e); process.exit(1); });
