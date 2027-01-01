//! FakerRhymes v3 词库构建器（原生 Rust）。
//! 读取 v2 合并后的 dict_part*.bin（词条、标记、排序保持不变），输出：
//!   dict_v3/manifest.json   分片清单与统计
//!   dict_v3/charset.bin     UTF-8 字符表（非 ASCII 字符按码点排序）
//!   dict_v3/<prefix>.bin    每桶：
//!     32B header:
//!       magic "FRV3" | version u32=2 | entryCount | keyBlockSize | keyBlockCount
//!       | keysLen | wordsLen | reserved
//!     keyBlockOffsets u32 × blockCount   （相对 keysData 起点）
//!     keysData        front-coded keys：[lcp u8][suffixLen u8][suffix ASCII]
//!     wordBlockOffsets u32 × blockCount  （相对 wordsData 起点）
//!     wordsData       [varint encodedLen][2 字节字符表编码的词条串]
//! 用法: cargo run --release --bin build_dict_v3 -- [--prefix 3] [--block 64] [--out ../../dict_v3]

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::env;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

const MAGIC: &[u8; 4] = b"FRV3";
const FORMAT_VERSION: u32 = 2;
const HEADER_LEN: usize = 32;

fn read_u32(buf: &[u8], off: usize) -> u32 {
    u32::from_le_bytes([buf[off], buf[off + 1], buf[off + 2], buf[off + 3]])
}

fn write_u32(out: &mut Vec<u8>, v: u32) {
    out.extend_from_slice(&v.to_le_bytes());
}

fn write_varint(out: &mut Vec<u8>, mut v: u32) {
    loop {
        let mut b = (v & 0x7f) as u8;
        v >>= 7;
        if v != 0 {
            b |= 0x80;
        }
        out.push(b);
        if v == 0 {
            break;
        }
    }
}

fn encode_words(words: &str, charmap: &HashMap<char, u16>) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(words.len());
    for ch in words.chars() {
        let cp = ch as u32;
        if cp < 0x80 {
            out.push(cp as u8);
        } else {
            let idx = *charmap.get(&ch).ok_or_else(|| format!("字符不在字符表: {ch}"))? as usize;
            if idx >= 0x4000 {
                return Err("字符表超过 14 位容量".to_string());
            }
            out.push(0x80 | ((idx >> 8) as u8 & 0x3f));
            out.push((idx & 0xff) as u8);
        }
    }
    Ok(out)
}

fn decode_words(bytes: &[u8], charset: &[char]) -> Result<String, String> {
    let mut out = String::new();
    let mut i = 0;
    while i < bytes.len() {
        let b = bytes[i];
        if b < 0x80 {
            out.push(b as char);
            i += 1;
        } else {
            if i + 1 >= bytes.len() {
                return Err("字符表编码截断".to_string());
            }
            let idx = (((b & 0x3f) as usize) << 8) | bytes[i + 1] as usize;
            out.push(*charset.get(idx).ok_or_else(|| format!("字符表索引越界: {idx}"))?);
            i += 2;
        }
    }
    Ok(out)
}

fn json_escape(s: &str) -> String {
    s.replace('\\', "\\\\").replace('"', "\\\"")
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let args: Vec<String> = env::args().collect();
    let mut prefix_len: usize = 3;
    let mut block_size: usize = 64;
    let root = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().to_path_buf();
    let mut out_dir = root.join("public").join("dict_v3");
    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--prefix" => {
                prefix_len = args[i + 1].parse()?;
                i += 2;
            }
            "--block" => {
                block_size = args[i + 1].parse()?;
                i += 2;
            }
            "--out" => {
                out_dir = PathBuf::from(&args[i + 1]);
                i += 2;
            }
            other => return Err(format!("未知参数: {other}").into()),
        }
    }
    if !(2..=4).contains(&prefix_len) {
        return Err("--prefix 仅支持 2~4".into());
    }
    if block_size == 0 || block_size > 65535 {
        return Err("--block 非法".into());
    }

    println!("--- FakerRhymes v3 词库构建器（front-coding 键流 + 字符表 + 分片）---");
    let mut buf = Vec::new();
    for n in 1..=3 {
        let path = root.join(format!("dict_part{n}.bin"));
        println!("读取 {}", path.display());
        buf.extend(fs::read(&path)?);
    }
    if buf.len() < 24 {
        return Err("旧词库文件过短".into());
    }
    let entry_count = read_u32(&buf, 0) as usize;
    let keys_start = read_u32(&buf, 4) as usize;
    let words_start = read_u32(&buf, 8) as usize;
    let total_words = read_u32(&buf, 12);
    let lyric_count = read_u32(&buf, 16);
    if entry_count == 0 || keys_start < 24 || words_start < keys_start || words_start > buf.len() {
        return Err("旧词库头信息非法".into());
    }
    println!("旧库: {entry_count} 键 / {total_words} 词 / {lyric_count} 歌词热词 / {} 字节", buf.len());

    // 1) 收集非 ASCII 字符并校验旧库顺序
    let mut charset_set: BTreeSet<char> = BTreeSet::new();
    let mut min_key_len = usize::MAX;
    let mut max_key_len = 0usize;
    let mut prev_key: Option<Vec<u8>> = None;
    for idx in 0..entry_count {
        let rec = 24 + idx * 12;
        if rec + 12 > keys_start {
            return Err("索引区越界".into());
        }
        let key_off = read_u32(&buf, rec) as usize;
        let words_off = read_u32(&buf, rec + 4) as usize;
        let words_len = read_u32(&buf, rec + 8) as usize;
        let kpos = keys_start + key_off;
        if kpos >= words_start {
            return Err("key 偏移越界".into());
        }
        let klen = buf[kpos] as usize;
        let key = &buf[kpos + 1..kpos + 1 + klen];
        if let Some(prev) = &prev_key {
            if prev.as_slice() >= key {
                return Err(format!("旧库键未严格升序: entry {idx}").into());
            }
        }
        prev_key = Some(key.to_vec());
        min_key_len = min_key_len.min(klen);
        max_key_len = max_key_len.max(klen);
        let wstart = words_start + words_off;
        let wend = wstart + words_len;
        if wend > buf.len() {
            return Err("词条区越界".into());
        }
        let wstr = std::str::from_utf8(&buf[wstart..wend])?;
        for ch in wstr.chars() {
            if !ch.is_ascii() {
                charset_set.insert(ch);
            }
        }
    }
    let charset: Vec<char> = charset_set.into_iter().collect();
    if charset.len() >= 0x4000 {
        return Err(format!("字符表 {} 个超出 14 位容量", charset.len()).into());
    }
    let mut charmap: HashMap<char, u16> = HashMap::with_capacity(charset.len());
    for (i, ch) in charset.iter().enumerate() {
        charmap.insert(*ch, i as u16);
    }
    println!("字符表: {} 个非 ASCII 字符；键长 {}~{}", charset.len(), min_key_len, max_key_len);
    if min_key_len < prefix_len {
        return Err(format!("存在短于分片前缀长度的键: {min_key_len} < {prefix_len}").into());
    }

    fs::create_dir_all(&out_dir)?;
    let charset_bytes: Vec<u8> = charset.iter().collect::<String>().into_bytes();
    fs::write(out_dir.join("charset.bin"), &charset_bytes)?;

    // 2) 按反查键前缀分桶（保持全局键升序）
    let mut buckets: BTreeMap<Vec<u8>, Vec<u32>> = BTreeMap::new();
    for idx in 0..entry_count {
        let rec = 24 + idx * 12;
        let key_off = read_u32(&buf, rec) as usize;
        let kpos = keys_start + key_off;
        let klen = buf[kpos] as usize;
        let prefix = buf[kpos + 1..kpos + 1 + prefix_len].to_vec();
        buckets.entry(prefix).or_default().push(idx as u32);
    }
    let block_size_u32 = block_size as u32;
    println!("分片: {} 个（前缀长度 {}），块大小 {}", buckets.len(), prefix_len, block_size);

    // 3) 逐桶构建
    let mut manifest_buckets: Vec<String> = Vec::new();
    let mut total_raw: u64 = 0;
    let mut total_keys: u64 = 0;
    let mut total_words_blob: u64 = 0;
    let mut total_entries: u64 = 0;
    let mut total_blocks: u64 = 0;
    let mut max_bucket: u64 = 0;
    let mut max_prefix = String::new();
    let mut verify_failures = 0usize;
    for (prefix, list) in &buckets {
        let block_count = (list.len() + block_size - 1) / block_size;
        let mut keys_data: Vec<u8> = Vec::new();
        let mut key_block_offsets: Vec<u32> = Vec::with_capacity(block_count);
        let mut words_data: Vec<u8> = Vec::new();
        let mut word_block_offsets: Vec<u32> = Vec::with_capacity(block_count);
        let mut prev_key: Vec<u8> = Vec::new();
        for (pos, idx) in list.iter().enumerate() {
            let rec = 24 + *idx as usize * 12;
            let key_off = read_u32(&buf, rec) as usize;
            let words_off = read_u32(&buf, rec + 4) as usize;
            let words_len = read_u32(&buf, rec + 8) as usize;
            let kpos = keys_start + key_off;
            let klen = buf[kpos] as usize;
            let key = &buf[kpos + 1..kpos + 1 + klen];

            if pos % block_size == 0 {
                key_block_offsets.push(keys_data.len() as u32);
                word_block_offsets.push(words_data.len() as u32);
                prev_key.clear();
            }
            let mut lcp = 0usize;
            while lcp < prev_key.len() && lcp < key.len() && prev_key[lcp] == key[lcp] {
                lcp += 1;
            }
            let suffix = &key[lcp..];
            if lcp > 255 || suffix.len() > 255 {
                return Err("键前缀/后缀长度超过 u8 上限".into());
            }
            keys_data.push(lcp as u8);
            keys_data.push(suffix.len() as u8);
            keys_data.extend_from_slice(suffix);
            prev_key = key.to_vec();

            let wstart = words_start + words_off;
            let words = std::str::from_utf8(&buf[wstart..wstart + words_len])?;
            let encoded = encode_words(words, &charmap)?;
            match decode_words(&encoded, &charset) {
                Ok(decoded) if decoded == words => {}
                _ => verify_failures += 1,
            }
            write_varint(&mut words_data, encoded.len() as u32);
            words_data.extend_from_slice(&encoded);
        }

        let mut shard: Vec<u8> = Vec::with_capacity(HEADER_LEN + block_count * 8 + keys_data.len() + words_data.len());
        shard.extend_from_slice(MAGIC);
        write_u32(&mut shard, FORMAT_VERSION);
        write_u32(&mut shard, list.len() as u32);
        write_u32(&mut shard, block_size_u32);
        write_u32(&mut shard, block_count as u32);
        write_u32(&mut shard, keys_data.len() as u32);
        write_u32(&mut shard, words_data.len() as u32);
        write_u32(&mut shard, 0);
        for off in &key_block_offsets {
            write_u32(&mut shard, *off);
        }
        shard.extend_from_slice(&keys_data);
        for off in &word_block_offsets {
            write_u32(&mut shard, *off);
        }
        shard.extend_from_slice(&words_data);

        let prefix_str = String::from_utf8_lossy(prefix).to_string();
        let hex_name: String = prefix.iter().map(|b| format!("{:02x}", b)).collect();
        let file_name = format!("{hex_name}.bin");
        let mut f = fs::File::create(out_dir.join(&file_name))?;
        f.write_all(&shard)?;
        total_raw += shard.len() as u64;
        total_keys += keys_data.len() as u64;
        total_words_blob += words_data.len() as u64;
        total_entries += list.len() as u64;
        total_blocks += block_count as u64;
        if (shard.len() as u64) > max_bucket {
            max_bucket = shard.len() as u64;
            max_prefix = prefix_str.clone();
        }
        let _ = &file_name;
        manifest_buckets.push(format!("\"{}\"", json_escape(&prefix_str)));
        let _ = list.len();
    }
    if verify_failures > 0 {
        return Err(format!("字符表编码回环校验失败 {verify_failures} 条").into());
    }

    let manifest = format!(
        "{{\n  \"format\": \"fakerhymes-dict-v3\",\n  \"version\": 2,\n  \"encodingVersion\": \"4\",\n  \"bucketPrefixLen\": {},\n  \"keyBlockSize\": {},\n  \"entryCount\": {},\n  \"totalWords\": {},\n  \"lyricCount\": {},\n  \"charset\": \"charset.bin\",\n  \"buckets\": [\n{}\n  ]\n}}\n",
        prefix_len,
        block_size,
        entry_count,
        total_words,
        lyric_count,
        manifest_buckets.join(",\n")
    );
    fs::write(out_dir.join("manifest.json"), manifest.as_bytes())?;

    println!(
        "原始体积: {:.2} MiB（键流 {:.2} MiB + 词条含长度前缀 {:.2} MiB + 分块偏移 {:.2} MiB）",
        total_raw as f64 / 1048576.0,
        total_keys as f64 / 1048576.0,
        total_words_blob as f64 / 1048576.0,
        (total_raw - total_keys - total_words_blob) as f64 / 1048576.0
    );
    println!("最大分片: {} ({:.2} MiB)", max_prefix, max_bucket as f64 / 1048576.0);
    println!("输出条目数: {total_entries}（应等于 {entry_count}），总块数 {total_blocks}");
    println!("字符表回环校验：全部通过");
    Ok(())
}
