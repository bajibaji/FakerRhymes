/**
 * FakerRhymes v3 词库运行时：
 *  - 按反查键前缀（韵母桶）按需 fetch `.bin.gz` 分片（802 桶），浏览器 DecompressionStream 解压；
 *  - Cache Storage 持久化分片（离线可用）；
 *  - 优先调用 Rust/WASM 查询内核，WASM 不可用时自动降级为同格式的纯 JS 解析（结果一致）。
 */

export interface DictManifest {
  format: string;
  version: number;
  encodingVersion: string;
  bucketPrefixLen: number;
  keyBlockSize: number;
  entryCount: number;
  totalWords: number;
  lyricCount: number;
  charset: string;
  buckets: string[];
  rawTotalBytes?: number;
  gzTotalBytes?: number;
  brotliQ11TotalBytes?: number;
  shardCount?: number;
}

interface ShardMeta {
  entryCount: number;
  blockSize: number;
  blockCount: number;
  keysStart: number;
  wordsBlocksStart: number;
  wordsDataStart: number;
  wordsEnd: number;
}

const MAGIC = 'FRV3';
const FORMAT_VERSION = 2;
const HEADER_LEN = 32;
const CACHE_NAME = 'fakerhymes-dict-v3';

export function parseShardHeader(data: Uint8Array): ShardMeta | null {
  if (data.length < HEADER_LEN) return null;
  if (data[0] !== 0x46 || data[1] !== 0x52 || data[2] !== 0x56 || data[3] !== 0x33) return null; // FRV3
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const version = view.getUint32(4, true);
  if (version !== FORMAT_VERSION) return null;
  const entryCount = view.getUint32(8, true);
  const blockSize = view.getUint32(12, true);
  const blockCount = view.getUint32(16, true);
  const keysLen = view.getUint32(20, true);
  const wordsLen = view.getUint32(24, true);
  if (!blockSize || !blockCount || blockCount * blockSize < entryCount) return null;
  const keysStart = HEADER_LEN + blockCount * 4;
  const wordsBlocksStart = keysStart + keysLen;
  const wordsDataStart = wordsBlocksStart + blockCount * 4;
  const wordsEnd = wordsDataStart + wordsLen;
  if (wordsEnd > data.length) return null;
  return { entryCount, blockSize, blockCount, keysStart, wordsBlocksStart, wordsDataStart, wordsEnd };
}

export function decodeWordsBytes(bytes: Uint8Array, charset: string[]): string {
  const parts: string[] = [];
  let i = 0;
  while (i < bytes.length) {
    const b = bytes[i];
    if (b < 0x80) {
      parts.push(String.fromCharCode(b));
      i += 1;
    } else {
      if (i + 1 >= bytes.length) break;
      const idx = ((b & 0x3f) << 8) | bytes[i + 1];
      parts.push(charset[idx] ?? '');
      i += 2;
    }
  }
  return parts.join('');
}

function compareBytes(a: Uint8Array, b: Uint8Array): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return a.length - b.length;
}

function startsWithBytes(a: Uint8Array, prefix: Uint8Array): boolean {
  if (a.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) if (a[i] !== prefix[i]) return false;
  return true;
}

function readVarint(data: Uint8Array, start: number): { value: number; next: number } | null {
  let result = 0;
  let shift = 0;
  let pos = start;
  for (;;) {
    if (pos >= data.length) return null;
    const b = data[pos++];
    result |= (b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { value: result, next: pos };
    shift += 7;
    if (shift >= 35) return null;
  }
}

class LoadedShard {
  data: Uint8Array;
  meta: ShardMeta;
  view: DataView;

  constructor(data: Uint8Array, meta: ShardMeta) {
    this.data = data;
    this.meta = meta;
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  }

  private keyOffsets(): number {
    return this.meta.keysStart;
  }

  private wordOffsets(): number {
    return this.meta.wordsBlocksStart;
  }

  private blockStart(block: number): number {
    return block * this.meta.blockSize;
  }

  private blockEnd(block: number): number {
    return Math.min(this.meta.entryCount, this.blockStart(block) + this.meta.blockSize);
  }

  firstKey(block: number): Uint8Array {
    const keyOff = this.view.getUint32(HEADER_LEN + block * 4, true);
    const pos = this.meta.keysStart + keyOff;
    const suffixLen = this.data[pos + 1];
    return this.data.subarray(pos + 2, pos + 2 + suffixLen);
  }

  decodeBlock(block: number): Uint8Array[] {
    const start = this.blockStart(block);
    const end = this.blockEnd(block);
    let pos = this.meta.keysStart + this.view.getUint32(HEADER_LEN + block * 4, true);
    const keys: Uint8Array[] = [];
    let prev: number[] = [];
    for (let i = start; i < end; i++) {
      const lcp = this.data[pos];
      const suffixLen = this.data[pos + 1];
      pos += 2;
      const next = prev.slice(0, lcp);
      for (let j = 0; j < suffixLen; j++) next.push(this.data[pos + j]);
      pos += suffixLen;
      keys.push(Uint8Array.from(next));
      prev = next;
    }
    return keys;
  }

  findExact(target: Uint8Array): number | null {
    let lo = 0;
    let hi = this.meta.blockCount;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const fk = this.firstKey(mid);
      if (compareBytes(fk, target) <= 0) lo = mid + 1;
      else hi = mid;
    }
    if (lo === 0) return null;
    const block = lo - 1;
    const keys = this.decodeBlock(block);
    const start = this.blockStart(block);
    for (let j = 0; j < keys.length; j++) {
      const cmp = compareBytes(keys[j], target);
      if (cmp === 0) return start + j;
      if (cmp > 0) break;
    }
    return null;
  }

  wordsAt(entryIdx: number): Uint8Array | null {
    const block = Math.floor(entryIdx / this.meta.blockSize);
    const blockStart = this.blockStart(block);
    let off = this.view.getUint32(this.wordOffsets() + block * 4, true);
    const wordsData = this.data.subarray(this.meta.wordsDataStart, this.meta.wordsEnd);
    for (let i = blockStart; i < entryIdx; i++) {
      const len = readVarint(wordsData, off);
      if (!len) return null;
      off = len.next + len.value;
      if (off > wordsData.length) return null;
    }
    const len = readVarint(wordsData, off);
    if (!len) return null;
    return wordsData.subarray(len.next, len.next + len.value);
  }

  scanPrefix(prefix: Uint8Array, emit: (entryIdx: number) => void): void {
    if (this.meta.entryCount === 0) return;
    let lo = 0;
    let hi = this.meta.blockCount;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const fk = this.firstKey(mid);
      if (compareBytes(fk, prefix) <= 0) lo = mid + 1;
      else hi = mid;
    }
    let block = lo === 0 ? 0 : lo - 1;
    for (; block < this.meta.blockCount; block++) {
      const keys = this.decodeBlock(block);
      const start = this.blockStart(block);
      for (let j = 0; j < keys.length; j++) {
        const key = keys[j];
        if (startsWithBytes(key, prefix)) {
          emit(start + j);
        } else if (compareBytes(key, prefix) > 0) {
          return;
        }
      }
    }
  }
}

async function gunzipIfNeeded(bytes: Uint8Array): Promise<Uint8Array> {
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  if (!isGzip) return bytes; // 服务器已按 Content-Encoding 解压
  const DecompressionStreamCtor = (globalThis as any).DecompressionStream;
  if (!DecompressionStreamCtor) throw new Error('当前浏览器不支持 DecompressionStream');
  const stream = new Blob([bytes as unknown as BlobPart]).stream().pipeThrough(new DecompressionStreamCtor('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function fetchWithTimeout(url: string, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function readCached(url: string, timeoutMs: number): Promise<Uint8Array> {
  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(url);
      if (hit) return new Uint8Array(await hit.arrayBuffer());
    }
  } catch (e) {
    // Cache Storage 不可用时退化为网络请求
  }
  const res = await fetchWithTimeout(url, timeoutMs);
  if (!res.ok) throw new Error(`HTTP ${res.status}: ${url}`);
  const buf = new Uint8Array(await res.arrayBuffer());
  try {
    if (typeof caches !== 'undefined') {
      const cache = await caches.open(CACHE_NAME);
      await cache.put(url, new Response(buf.slice(), { headers: { 'Content-Type': 'application/octet-stream' } }));
    }
  } catch (e) {
    // 写入缓存失败忽略
  }
  return buf;
}

export interface DictRequestStats {
  networkBytes: number;
  cacheHits: number;
  shardsLoaded: number;
}

export class DictStore {
  manifest: DictManifest | null = null;
  baseUrl = '';
  charset: string[] = [];
  private loaded = new Map<string, LoadedShard>();
  private loading = new Map<string, Promise<void>>();
  private wasm: any = null;
  private wasmReady = false;
  private bucketSet = new Set<string>();
  stats: DictRequestStats = { networkBytes: 0, cacheHits: 0, shardsLoaded: 0 };
  private timeoutMs = 20000;

  private resolveDictBase(baseUrl: string): string {
    if (!baseUrl) return new URL('dict_v3/', window.location.href).href;
    return new URL('dict_v3/', baseUrl).href;
  }

  async init(baseUrls: string[], timeoutMs = 20000): Promise<DictManifest> {
    this.timeoutMs = timeoutMs;
    let lastError: unknown = null;
    for (const candidate of baseUrls) {
      const base = this.resolveDictBase(candidate);
      try {
        const manifestBytes = await readCached(new URL('manifest.json', base).href, timeoutMs);
        const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as DictManifest;
        if (manifest.format !== 'fakerhymes-dict-v3' || manifest.version !== 2 || !Array.isArray(manifest.buckets)) {
          throw new Error('manifest 格式不匹配');
        }
        if (manifest.buckets.length === 0) throw new Error('manifest 没有分片');
        const charsetBytes = await readCached(new URL(manifest.charset || 'charset.bin', base).href, timeoutMs);
        this.charset = Array.from(new TextDecoder().decode(charsetBytes));
        this.manifest = manifest;
        this.baseUrl = base;
        this.bucketSet = new Set(manifest.buckets);
        this.loaded.clear();
        this.loading.clear();
        return manifest;
      } catch (e) {
        lastError = e;
        console.warn('[dictV3] 词库源不可用，尝试下一个', candidate || '本站', e);
      }
    }
    throw lastError instanceof Error ? lastError : new Error('没有可用的词库地址');
  }

  async initWasm(): Promise<boolean> {
    if (this.wasmReady) return true;
    try {
      const module = await import('./pkg/wasm_search.js');
      await module.default();
      if (!this.manifest) return false;
      const ok = module.init_v3(new TextEncoder().encode(this.charset.join('')), this.manifest.bucketPrefixLen);
      if (!ok) throw new Error('init_v3 返回失败');
      this.wasm = module;
      this.wasmReady = true;
      // 已加载的分片（如果有）补注到 WASM
      for (const [prefix, shard] of this.loaded.entries()) {
        module.load_shard(prefix, shard.data);
      }
      return true;
    } catch (e) {
      console.warn('[dictV3] WASM 查询内核不可用，降级为 JS 引擎:', e);
      this.wasm = null;
      this.wasmReady = false;
      return false;
    }
  }

  get usingWasm(): boolean {
    return this.wasmReady;
  }

  private reversedKey(key: string): Uint8Array {
    const bytes = new Uint8Array(key.length);
    for (let i = 0; i < key.length; i++) bytes[i] = key.charCodeAt(key.length - 1 - i) & 0xff;
    return bytes;
  }

  private static bytesToAscii(bytes: Uint8Array): string {
    let s = '';
    for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
    return s;
  }

  private bucketsForExact(keys: string[]): string[] {
    if (!this.manifest) return [];
    const prefixLen = this.manifest.bucketPrefixLen;
    const need = new Set<string>();
    for (const key of keys) {
      const rev = this.reversedKey(key);
      if (rev.length < prefixLen) continue;
      const bucket = DictStore.bytesToAscii(rev.subarray(0, prefixLen));
      if (this.bucketSet.has(bucket)) need.add(bucket);
    }
    return [...need];
  }

  private bucketsForSuffix(keys: string[]): string[] {
    if (!this.manifest) return [];
    const prefixLen = this.manifest.bucketPrefixLen;
    const need = new Set<string>();
    for (const key of keys) {
      if (key.length < 2) continue;
      const rev = this.reversedKey(key);
      if (rev.length >= prefixLen) {
        const bucket = DictStore.bytesToAscii(rev.subarray(0, prefixLen));
        if (this.bucketSet.has(bucket)) need.add(bucket);
      } else {
        const prefixStr = DictStore.bytesToAscii(rev);
        for (const b of this.manifest.buckets) {
          if (b.startsWith(prefixStr)) need.add(b);
        }
      }
    }
    return [...need];
  }

  async ensureForExact(keys: string[]): Promise<void> {
    await this.loadBuckets(this.bucketsForExact(keys));
  }

  async ensureForSuffix(keys: string[]): Promise<void> {
    await this.loadBuckets(this.bucketsForSuffix(keys));
  }

  private async loadBuckets(buckets: string[]): Promise<void> {
    const pending: Promise<void>[] = [];
    for (const prefix of buckets) {
      if (this.loaded.has(prefix)) continue;
      let task = this.loading.get(prefix);
      if (!task) {
        task = this.loadBucket(prefix).finally(() => this.loading.delete(prefix));
        this.loading.set(prefix, task);
      }
      pending.push(task);
    }
    await Promise.all(pending);
  }

  private static shardFileName(prefix: string): string {
    let hex = '';
    for (let i = 0; i < prefix.length; i++) hex += prefix.charCodeAt(i).toString(16).padStart(2, '0');
    return `${hex}.bin.gz`;
  }

  private async loadBucket(prefix: string): Promise<void> {
    if (!this.manifest) throw new Error('词库尚未初始化');
    const url = new URL(DictStore.shardFileName(prefix), this.baseUrl).href;
    let cached = false;
    try {
      if (typeof caches !== 'undefined') {
        const cache = await caches.open(CACHE_NAME);
        cached = Boolean(await cache.match(url));
      }
    } catch (e) {}
    const rawFetched = await readCached(url, this.timeoutMs);
    const wasCached = cached;
    if (wasCached) this.stats.cacheHits += 1;
    else this.stats.networkBytes += rawFetched.byteLength;
    const data = await gunzipIfNeeded(rawFetched);
    const meta = parseShardHeader(data);
    if (!meta) throw new Error(`分片格式错误: ${prefix}`);
    this.loaded.set(prefix, new LoadedShard(data, meta));
    this.stats.shardsLoaded = this.loaded.size;
    if (this.wasmReady && this.wasm) {
      try {
        this.wasm.load_shard(prefix, data);
      } catch (e) {
        console.warn('[dictV3] load_shard 失败，本查询将用 JS 引擎:', prefix, e);
        this.wasmReady = false;
      }
    }
  }

  queryExactBatch(keys: string[]): string {
    if (this.wasmReady && this.wasm) {
      try {
        return this.wasm.query_exact_batch(keys);
      } catch (e) {
        console.warn('[dictV3] WASM 查询失败，降级 JS:', e);
      }
    }
    return this.jsQueryExactBatch(keys);
  }

  querySuffixBatch(keys: string[]): string {
    if (this.wasmReady && this.wasm) {
      try {
        return this.wasm.query_suffix_batch(keys);
      } catch (e) {
        console.warn('[dictV3] WASM 查询失败，降级 JS:', e);
      }
    }
    return this.jsQuerySuffixBatch(keys);
  }

  private jsExactLookup(key: string, seen: Set<string>, results: string[]): void {
    if (!this.manifest) return;
    const prefixLen = this.manifest.bucketPrefixLen;
    const rev = this.reversedKey(key);
    if (rev.length < prefixLen) return;
    const bucket = DictStore.bytesToAscii(rev.subarray(0, prefixLen));
    const shard = this.loaded.get(bucket);
    if (!shard) return;
    const idx = shard.findExact(rev);
    if (idx === null) return;
    this.appendWords(shard, idx, seen, results);
  }

  private appendWords(shard: LoadedShard, idx: number, seen: Set<string>, results: string[]) {
    const encoded = shard.wordsAt(idx);
    if (!encoded) return;
    const wordsStr = decodeWordsBytes(encoded, this.charset);
    for (const part of wordsStr.split(',')) {
      const trimmed = part.trim();
      if (trimmed && !seen.has(trimmed)) {
        seen.add(trimmed);
        results.push(trimmed);
      }
    }
  }

  private jsQueryExactBatch(keys: string[]): string {
    const seen = new Set<string>();
    const results: string[] = [];
    for (const key of keys) this.jsExactLookup(key, seen, results);
    return results.join(',');
  }

  private scanLoadedPrefix(prefix: Uint8Array, seen: Set<string>, results: string[]): void {
    if (!this.manifest) return;
    const prefixLen = this.manifest.bucketPrefixLen;
    const scanShard = (prefixName: string) => {
      const shard = this.loaded.get(prefixName);
      if (!shard) return;
      shard.scanPrefix(prefix, (idx) => this.appendWords(shard, idx, seen, results));
    };
    if (prefix.length >= prefixLen) {
      scanShard(DictStore.bytesToAscii(prefix.subarray(0, prefixLen)));
    } else {
      const prefixStr = DictStore.bytesToAscii(prefix);
      const names = [...this.loaded.keys()].filter((b) => b.startsWith(prefixStr)).sort();
      for (const name of names) scanShard(name);
    }
  }

  private jsQuerySuffixBatch(keys: string[]): string {
    const seen = new Set<string>();
    const results: string[] = [];
    for (const key of keys) {
      if (key.length < 2) continue;
      const prefix = this.reversedKey(key);
      this.scanLoadedPrefix(prefix, seen, results);
    }
    return results.join(',');
  }
}

export const dictStore = new DictStore();
