#!/usr/bin/env node
/**
 * 校验 v3 分片词库与 v2 旧词库逐条等价（键、词条串、顺序、总数、歌词数）。
 * 运行: node scripts/verify_dict_equivalence.mjs
 */
import { readFileSync, existsSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';

const ROOT = process.cwd();
const DIR = join(ROOT, 'public', 'dict_v3');
const manifest = JSON.parse(readFileSync(join(DIR, 'manifest.json'), 'utf8'));
const charset = Array.from(new TextDecoder().decode(readFileSync(join(DIR, manifest.charset || 'charset.bin'))));

function decodeWords(bytes) {
  const parts = [];
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b < 0x80) { parts.push(String.fromCharCode(b)); i++; }
    else { const idx = ((b & 0x3f) << 8) | bytes[i + 1]; parts.push(charset[idx] ?? ''); i += 2; }
  }
  return parts.join('');
}
function readVarint(data, pos) {
  let result = 0, shift = 0;
  for (;;) {
    const b = data[pos++];
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { value: result, next: pos };
    shift += 7;
  }
}
function hexName(prefix) {
  let hex = '';
  for (let i = 0; i < prefix.length; i++) hex += prefix.charCodeAt(i).toString(16).padStart(2, '0');
  return hex;
}

// 读取 v2 旧词库（合并三片），按 reversed key 升序
const oldBuf = Buffer.concat([1, 2, 3].map((n) => readFileSync(join(ROOT, `dict_part${n}.bin`))));
const dv = new DataView(oldBuf.buffer, oldBuf.byteOffset, oldBuf.byteLength);
const entryCount = dv.getUint32(0, true);
const keysStart = dv.getUint32(4, true);
const wordsStart = dv.getUint32(8, true);
const totalWords = dv.getUint32(12, true);
const lyricCount = dv.getUint32(16, true);
const idx = new Uint32Array(oldBuf.buffer, oldBuf.byteOffset + 24, entryCount * 3);

function oldEntry(i) {
  const keyOff = idx[i * 3];
  const keyLen = oldBuf[keysStart + keyOff];
  const key = oldBuf.toString('latin1', keysStart + keyOff + 1, keysStart + keyOff + 1 + keyLen);
  const wordsOff = idx[i * 3 + 1];
  const wordsLen = idx[i * 3 + 2];
  const words = oldBuf.toString('utf8', wordsStart + wordsOff, wordsStart + wordsOff + wordsLen);
  return { key, words };
}

let oldIndex = 0;
let checkedEntries = 0;
let checkedWords = 0;
let lyricWords = 0;
let firstMismatch = null;
const prefixLen = manifest.bucketPrefixLen;

if (manifest.entryCount !== entryCount) throw new Error(`entryCount 不一致: ${manifest.entryCount} vs ${entryCount}`);
if (manifest.totalWords !== totalWords) throw new Error('totalWords 不一致');
if (manifest.lyricCount !== lyricCount) throw new Error('lyricCount 不一致');

for (const prefix of manifest.buckets) {
  const file = join(DIR, `${hexName(prefix)}.bin.gz`);
  if (!existsSync(file)) throw new Error('缺少分片: ' + file);
  const data = new Uint8Array(gunzipSync(readFileSync(file)));
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const entryN = view.getUint32(8, true);
  const blockSize = view.getUint32(12, true);
  const blockCount = view.getUint32(16, true);
  const keysLen = view.getUint32(20, true);
  const wordsLen = view.getUint32(24, true);
  const keysStartV3 = 32 + blockCount * 4;
  const wordsBlocksStart = keysStartV3 + keysLen;
  const wordsDataStart = wordsBlocksStart + blockCount * 4;
  if (wordsDataStart + wordsLen !== data.length) throw new Error('分片长度不自洽: ' + prefix);
  const wordsData = data.subarray(wordsDataStart, wordsDataStart + wordsLen);
  let prevKey = '';
  for (let block = 0; block < blockCount; block++) {
    const blockStart = block * blockSize;
    const blockEnd = Math.min(entryN, blockStart + blockSize);
    let kpos = keysStartV3 + view.getUint32(32 + block * 4, true);
    let wpos = view.getUint32(wordsBlocksStart + block * 4, true);
    prevKey = '';
    for (let j = blockStart; j < blockEnd; j++) {
      const lcp = data[kpos];
      const slen = data[kpos + 1];
      kpos += 2;
      const key = prevKey.slice(0, lcp) + String.fromCharCode(...data.subarray(kpos, kpos + slen));
      kpos += slen;
      prevKey = key;
      const len = readVarint(wordsData, wpos);
      const wa = len.next;
      const words = decodeWords(wordsData.subarray(wa, wa + len.value));
      wpos = wa + len.value;
      const old = oldEntry(oldIndex);
      if (old.key !== key || old.words !== words) {
        firstMismatch = { index: oldIndex, prefix, oldKey: old.key, newKey: key, oldWords: old.words, newWords: words };
        break;
      }
      checkedEntries++;
      checkedWords += words.split(',').length;
      lyricWords += words.split(',').filter((w) => w.includes('*')).length;
      oldIndex++;
    }
    if (firstMismatch) break;
  }
  if (firstMismatch) break;
}
if (firstMismatch) {
  console.error('首个不一致条目:', JSON.stringify(firstMismatch).slice(0, 500));
  process.exit(1);
}
if (oldIndex !== entryCount) throw new Error(`检查条目不完整: ${oldIndex}/${entryCount}`);
if (checkedWords !== totalWords) throw new Error(`词数不一致: ${checkedWords}/${totalWords}`);
if (lyricWords !== lyricCount) throw new Error(`歌词热词数不一致: ${lyricWords}/${lyricCount}`);
console.log(`OK：${checkedEntries} 个键、${checkedWords} 个词、${lyricWords} 个歌词热词逐条与 v2 旧库一致（键序、词条串完全相等）`);
