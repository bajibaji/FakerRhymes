//! FakerRhymes v3 查询内核（Rust → WebAssembly）。
//! 数据格式见 build_dict_v3.rs：分片按反查键前缀路由；片内 front-coding 键流 + 字符表编码词条。
//! 只保留纯查询逻辑，内存中的分片由 JS 侧按需加载后通过 load_shard 注入。

use std::cell::RefCell;
use std::collections::HashMap;
use wasm_bindgen::prelude::*;

const MAGIC: &[u8; 4] = b"FRV3";
const FORMAT_VERSION: u32 = 2;
const HEADER_LEN: usize = 32;

#[derive(Default)]
struct State {
    charset: Vec<char>,
    bucket_prefix_len: usize,
    shards: HashMap<String, Vec<u8>>,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State {
        charset: Vec::new(),
        bucket_prefix_len: 3,
        shards: HashMap::new(),
    });
}

#[inline]
fn read_u32(data: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([data[off], data[off + 1], data[off + 2], data[off + 3]])
}

#[inline]
fn read_varint(data: &[u8], mut pos: usize) -> Option<(u32, usize)> {
    let mut result: u32 = 0;
    let mut shift = 0;
    loop {
        let b = *data.get(pos)?;
        pos += 1;
        result |= ((b & 0x7f) as u32) << shift;
        if b & 0x80 == 0 {
            return Some((result, pos));
        }
        shift += 7;
        if shift >= 35 {
            return None;
        }
    }
}

struct Layout {
    entry_count: usize,
    block_size: usize,
    block_count: usize,
    keys_start: usize,
    words_blocks_start: usize,
    words_data_start: usize,
    words_end: usize,
}

fn layout(data: &[u8]) -> Option<Layout> {
    if data.len() < HEADER_LEN || &data[0..4] != MAGIC {
        return None;
    }
    if read_u32(data, 4) != FORMAT_VERSION {
        return None;
    }
    let entry_count = read_u32(data, 8) as usize;
    let block_size = read_u32(data, 12) as usize;
    let block_count = read_u32(data, 16) as usize;
    let keys_len = read_u32(data, 20) as usize;
    let words_len = read_u32(data, 24) as usize;
    if block_size == 0 || block_count == 0 || block_count.saturating_mul(block_size) < entry_count {
        return None;
    }
    let keys_blocks_end = HEADER_LEN.checked_add(block_count.checked_mul(4)?)?;
    let keys_start = keys_blocks_end;
    let words_blocks_start = keys_start.checked_add(keys_len)?;
    let words_data_start = words_blocks_start.checked_add(block_count.checked_mul(4)?)?;
    let words_end = words_data_start.checked_add(words_len)?;
    if words_end > data.len() {
        return None;
    }
    Some(Layout { entry_count, block_size, block_count, keys_start, words_blocks_start, words_data_start, words_end })
}

#[inline]
fn first_key_slice<'a>(data: &'a [u8], l: &Layout, block: usize) -> Option<&'a [u8]> {
    let key_off = read_u32(data, HEADER_LEN + block * 4) as usize;
    let pos = l.keys_start.checked_add(key_off)?;
    if pos + 2 > l.words_blocks_start {
        return None;
    }
    let slen = data[pos + 1] as usize;
    let start = pos + 2;
    let end = start + slen;
    if end > l.words_blocks_start {
        return None;
    }
    Some(&data[start..end])
}

fn read_words_at(data: &[u8], l: &Layout, charset: &[char], entry_idx: usize) -> Option<String> {
    if entry_idx >= l.entry_count {
        return None;
    }
    let block = entry_idx / l.block_size;
    let block_start = block * l.block_size;
    let mut off = read_u32(data, l.words_blocks_start + block * 4) as usize;
    let words = &data[l.words_data_start..l.words_end];
    for _ in block_start..entry_idx {
        let (len, next) = read_varint(words, off)?;
        off = next.checked_add(len as usize)?;
        if off > words.len() {
            return None;
        }
    }
    let (len, next) = read_varint(words, off)?;
    let start = next;
    let end = start.checked_add(len as usize)?;
    if end > words.len() {
        return None;
    }
    decode_words(&words[start..end], charset)
}

fn decode_words(bytes: &[u8], charset: &[char]) -> Option<String> {
    let mut out = String::new();
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if b < 0x80 {
            out.push(b as char);
            i += 1;
        } else {
            if i + 1 >= bytes.len() {
                return None;
            }
            let idx = (((b & 0x3f) as usize) << 8) | bytes[i + 1] as usize;
            out.push(*charset.get(idx)?);
            i += 2;
        }
    }
    Some(out)
}

fn decode_words_into(bytes: &[u8], charset: &[char], out: &mut String) {
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if b < 0x80 {
            out.push(b as char);
            i += 1;
        } else {
            if i + 1 >= bytes.len() {
                return;
            }
            let idx = (((b & 0x3f) as usize) << 8) | bytes[i + 1] as usize;
            if let Some(ch) = charset.get(idx) {
                out.push(*ch);
            }
            i += 2;
        }
    }
}

fn find_exact(data: &[u8], target: &[u8]) -> Option<usize> {
    let l = layout(data)?;
    if l.entry_count == 0 {
        return None;
    }
    let mut lo = 0usize;
    let mut hi = l.block_count;
    while lo < hi {
        let mid = (lo + hi) / 2;
        let fk = first_key_slice(data, &l, mid)?;
        if fk <= target {
            lo = mid + 1;
        } else {
            hi = mid;
        }
    }
    if lo == 0 {
        return None;
    }
    let block = lo - 1;
    let start = block * l.block_size;
    let end = (start + l.block_size).min(l.entry_count);
    let mut pos = l.keys_start + read_u32(data, HEADER_LEN + block * 4) as usize;
    let mut cur = [0u8; 64];
    let mut clen = 0usize;
    for i in start..end {
        if pos + 2 > l.words_blocks_start {
            return None;
        }
        let lcp = data[pos] as usize;
        let slen = data[pos + 1] as usize;
        pos += 2;
        if pos + slen > l.words_blocks_start || lcp > clen || clen - lcp + slen > cur.len() {
            return None;
        }
        clen = lcp;
        cur[clen..clen + slen].copy_from_slice(&data[pos..pos + slen]);
        clen += slen;
        pos += slen;
        let key = &cur[..clen];
        if key == target {
            return Some(i);
        }
        if key > target {
            break;
        }
    }
    None
}

/// 对分片内以 prefix 开头的全部 key 按序回调词条字节。
fn scan_prefix<F: FnMut(&[u8])>(data: &[u8], l: &Layout, prefix: &[u8], mut emit: F) {
    if l.entry_count == 0 {
        return;
    }
    let mut lo = 0usize;
    let mut hi = l.block_count;
    while lo < hi {
        let mid = (lo + hi) / 2;
        match first_key_slice(data, l, mid) {
            Some(fk) => {
                if fk <= prefix {
                    lo = mid + 1;
                } else {
                    hi = mid;
                }
            }
            None => return,
        }
    }
    let mut block = if lo == 0 { 0 } else { lo - 1 };
    let words = &data[l.words_data_start..l.words_end];
    let mut cur = [0u8; 64];
    while block < l.block_count {
        let block_start = block * l.block_size;
        let block_end = (block_start + l.block_size).min(l.entry_count);
        let mut pos = l.keys_start + read_u32(data, HEADER_LEN + block * 4) as usize;
        let mut off = read_u32(data, l.words_blocks_start + block * 4) as usize;
        let mut clen = 0usize;
        for _ in block_start..block_end {
            if pos + 2 > l.words_blocks_start {
                return;
            }
            let lcp = data[pos] as usize;
            let slen = data[pos + 1] as usize;
            pos += 2;
            if pos + slen > l.words_blocks_start || lcp > clen || clen - lcp + slen > cur.len() {
                return;
            }
            clen = lcp;
            cur[clen..clen + slen].copy_from_slice(&data[pos..pos + slen]);
            clen += slen;
            pos += slen;
            let key = &cur[..clen];
            let (wlen, next) = match read_varint(words, off) {
                Some(x) => x,
                None => return,
            };
            let wstart = next;
            let wend = wstart + wlen as usize;
            if wend > words.len() {
                return;
            }
            if key.starts_with(prefix) {
                emit(&words[wstart..wend]);
            } else if key > prefix {
                return;
            }
            off = wend;
        }
        block += 1;
    }
}

#[wasm_bindgen]
pub fn init_v3(charset_bytes: Vec<u8>, bucket_prefix_len: u32) -> bool {
    let Ok(text) = std::str::from_utf8(&charset_bytes) else { return false };
    let chars: Vec<char> = text.chars().collect();
    if chars.len() >= 0x4000 {
        return false;
    }
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        st.charset = chars;
        st.bucket_prefix_len = bucket_prefix_len as usize;
        st.shards.clear();
        true
    });
    true
}

#[wasm_bindgen]
pub fn load_shard(bucket: String, data: Vec<u8>) -> bool {
    if layout(&data).is_none() {
        return false;
    }
    STATE.with(|s| {
        let mut st = s.borrow_mut();
        st.shards.insert(bucket.clone(), data);
    });
    true
}

#[wasm_bindgen]
pub fn clear_shards() {
    STATE.with(|s| s.borrow_mut().shards.clear());
}

#[wasm_bindgen]
pub fn query_exact_batch(keys: Vec<String>) -> String {
    STATE.with(|s| {
        let st = s.borrow();
        let prefix_len = st.bucket_prefix_len;
        let charset = &st.charset;

        // 单键快路径：词条在构建期已去重且已 trim，直接返回解码后的词条串
        if keys.len() == 1 {
            let key = &keys[0];
            let mut reversed = [0u8; 64];
            let len = key.len();
            if len > reversed.len() || len < prefix_len {
                return String::new();
            }
            for (i, &b) in key.as_bytes().iter().enumerate() {
                reversed[len - 1 - i] = b;
            }
            let reversed = &reversed[..len];
            let Ok(bucket) = std::str::from_utf8(&reversed[..prefix_len]) else { return String::new() };
            let Some(shard) = st.shards.get(bucket) else { return String::new() };
            let Some(l) = layout(shard) else { return String::new() };
            if let Some(idx) = find_exact(shard, reversed) {
                if let Some(words) = read_words_at(shard, &l, charset, idx) {
                    return words;
                }
            }
            return String::new();
        }

        // 词库内词条全局唯一（构建期按完整词条去重），无需额外 HashSet；按请求键顺序拼接。
        let mut out = String::new();
        let mut reversed = [0u8; 64];
        for key in &keys {
            let len = key.len();
            if len > reversed.len() || len < prefix_len {
                continue;
            }
            for (i, &b) in key.as_bytes().iter().enumerate() {
                reversed[len - 1 - i] = b;
            }
            let rev = &reversed[..len];
            let Ok(bucket) = std::str::from_utf8(&rev[..prefix_len]) else { continue };
            let Some(shard) = st.shards.get(bucket) else { continue };
            let Some(l) = layout(shard) else { continue };
            if let Some(idx) = find_exact(shard, rev) {
                if let Some(words) = read_words_at(shard, &l, charset, idx) {
                    if !words.is_empty() {
                        if !out.is_empty() {
                            out.push(',');
                        }
                        out.push_str(&words);
                    }
                }
            }
        }
        out
    })
}

#[wasm_bindgen]
pub fn query_suffix_batch(keys: Vec<String>) -> String {
    STATE.with(|s| {
        let st = s.borrow();
        let prefix_len = st.bucket_prefix_len;
        let charset = &st.charset;
        let mut out = String::new();
        let mut reversed = [0u8; 64];

        for key in &keys {
            let len = key.len();
            if len < 2 || len > reversed.len() {
                continue;
            }
            for (i, &b) in key.as_bytes().iter().enumerate() {
                reversed[len - 1 - i] = b;
            }
            let prefix = &reversed[..len];
            if prefix.len() >= prefix_len {
                let Ok(bucket) = std::str::from_utf8(&prefix[..prefix_len]) else { continue };
                let Some(shard) = st.shards.get(bucket) else { continue };
                let Some(l) = layout(shard) else { continue };
                scan_prefix(shard, &l, prefix, |encoded| {
                    if !out.is_empty() {
                        out.push(',');
                    }
                    decode_words_into(encoded, charset, &mut out);
                });
            } else {
                let mut buckets: Vec<&String> = st
                    .shards
                    .keys()
                    .filter(|b| b.as_bytes().starts_with(prefix))
                    .collect();
                buckets.sort();
                for bucket in buckets {
                    let shard = &st.shards[bucket];
                    let Some(l) = layout(shard) else { continue };
                    scan_prefix(shard, &l, prefix, |encoded| {
                        if !out.is_empty() {
                            out.push(',');
                        }
                        decode_words_into(encoded, charset, &mut out);
                    });
                }
            }
        }
        out
    })
}

#[wasm_bindgen]
pub fn shard_count() -> usize {
    STATE.with(|s| s.borrow().shards.len())
}
