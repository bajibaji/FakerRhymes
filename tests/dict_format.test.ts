import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { decodeWordsBytes, parseShardHeader } from '../js/dictV3';

function buildSyntheticShard(): Uint8Array {
  // 1 个块、1 个条目：key "abc" -> words "中文,ab"
  const keysData = Uint8Array.from([0, 3, 0x61, 0x62, 0x63]);
  const charset = '中文';
  // 中文 → 字符表索引 0/1（0x80|high, low）；ASCII 原样
  const wordsContent = Uint8Array.from([0x80, 0x00, 0x80, 0x01, 0x2c, 0x61, 0x62]);
  const wordsData = Uint8Array.from([wordsContent.length, ...wordsContent]);
  const header = new Uint8Array(32);
  const dv = new DataView(header.buffer);
  header.set([0x46, 0x52, 0x56, 0x33], 0); // FRV3
  dv.setUint32(4, 2, true); // version
  dv.setUint32(8, 1, true); // entryCount
  dv.setUint32(12, 64, true); // blockSize
  dv.setUint32(16, 1, true); // blockCount
  dv.setUint32(20, keysData.length, true);
  dv.setUint32(24, wordsData.length, true);
  const keyBlockOffsets = new Uint8Array(4);
  const wordBlockOffsets = new Uint8Array(4);
  const out = new Uint8Array(32 + 4 + keysData.length + 4 + wordsData.length);
  out.set(header, 0);
  out.set(keyBlockOffsets, 32);
  out.set(keysData, 36);
  out.set(wordBlockOffsets, 36 + keysData.length);
  out.set(wordsData, 40 + keysData.length);
  expect(charset).toBe('中文');
  return out;
}

describe('v3 词库分片格式', () => {
  it('解析 32 字节头与各分区偏移', () => {
    const data = buildSyntheticShard();
    const meta = parseShardHeader(data);
    expect(meta).not.toBeNull();
    expect(meta!.entryCount).toBe(1);
    expect(meta!.blockSize).toBe(64);
    expect(meta!.blockCount).toBe(1);
    expect(meta!.keysStart).toBe(36);
    expect(meta!.wordsDataStart).toBe(45);
    expect(meta!.wordsEnd).toBe(data.length);
  });

  it('字符表编码可逆：2 字节非 ASCII 码 + ASCII 原样', () => {
    const wordsContent = Uint8Array.from([0x80, 0x00, 0x80, 0x01, 0x2c, 0x61, 0x62]);
    expect(decodeWordsBytes(wordsContent, ['中', '文'])).toBe('中文,ab');
  });

  it('拒绝非法魔数或截断的分片', () => {
    expect(parseShardHeader(new Uint8Array(10))).toBeNull();
    const bad = buildSyntheticShard();
    bad[0] = 0;
    expect(parseShardHeader(bad)).toBeNull();
  });

  it('真实词库 manifest 与最大分片可解析', () => {
    const dir = join(__dirname, '..', 'public', 'dict_v3');
    const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'));
    expect(manifest.format).toBe('fakerhymes-dict-v3');
    expect(manifest.version).toBe(2);
    expect(manifest.entryCount).toBe(1537306);
    expect(manifest.buckets.length).toBe(802);

    let maxPrefix = '';
    let maxSize = 0;
    for (const prefix of manifest.buckets) {
      let hex = '';
      for (let i = 0; i < prefix.length; i++) hex += prefix.charCodeAt(i).toString(16).padStart(2, '0');
      const gzPath = join(dir, `${hex}.bin.gz`);
      const size = readFileSync(gzPath).length;
      if (size > maxSize) { maxSize = size; maxPrefix = prefix; }
    }
    let hex = '';
    for (let i = 0; i < maxPrefix.length; i++) hex += maxPrefix.charCodeAt(i).toString(16).padStart(2, '0');
    const raw = new Uint8Array(gunzipSync(readFileSync(join(dir, `${hex}.bin.gz`))));
    const meta = parseShardHeader(raw);
    expect(meta).not.toBeNull();
    expect(meta!.entryCount).toBeGreaterThan(0);
    // 单分片 gzip 后 ≤ 256KB，保障严格模式首次查询 ≤ 1MB
    expect(maxSize).toBeLessThanOrEqual(256 * 1024);
  });
});
