const fs = require('fs');
const path = require('path');

function main() {
    console.log('--- FakerRhymes 二进制字典编译器 ---');

    // 优先使用新词库 lexicon_v4.txt（由 js/build_lexicon.js 生成）；不存在时回退旧版 dict_part1/2.txt
    const cleanPath = process.argv[2]
        ? path.resolve(process.argv[2])
        : path.join(__dirname, '../原始数据/lexicon_v4.txt');
    const part1Path = path.join(__dirname, '../原始数据/dict_part1.txt');
    const part2Path = path.join(__dirname, '../原始数据/dict_part2.txt');

    let text;
    if (fs.existsSync(cleanPath)) {
        console.log('使用词库源:', cleanPath);
        text = fs.readFileSync(cleanPath, 'utf8');
    } else if (fs.existsSync(part1Path) && fs.existsSync(part2Path)) {
        console.log('未找到 lexicon_v4.txt，回退到旧版原始数据...');
        text = fs.readFileSync(part1Path, 'utf8') + '\n' + fs.readFileSync(part2Path, 'utf8');
    } else {
        console.error('错误: 未找到词库源文件！请先运行 node js/build_lexicon.js 生成 原始数据/lexicon_v4.txt');
        process.exit(1);
    }

    // 常用度等级表（由 js/build_freq.js 生成）：word -> 等级 0-15，数值越大越常用
    // 编译时把等级写成词条后缀（如 "梦想~8"），前端解析后用于“常用词优先排序”，不改变二进制结构
    const freqPath = path.join(__dirname, '../原始数据/word_freq.tsv');
    const wordFreqLevels = new Map();
    if (fs.existsSync(freqPath)) {
        const freqText = fs.readFileSync(freqPath, 'utf8');
        for (const line of freqText.split(/\r?\n/)) {
            if (!line) continue;
            const tab = line.indexOf('\t');
            if (tab === -1) continue;
            const word = line.slice(0, tab).trim();
            const score = parseInt(line.slice(tab + 1), 10);
            if (!word || !isFinite(score)) continue;
            wordFreqLevels.set(word, Math.min(15, Math.max(0, score >> 4)));
        }
        console.log(`常用度表: ${wordFreqLevels.size} 个词（来自 原始数据/word_freq.tsv）`);
    } else {
        console.warn('未找到 原始数据/word_freq.tsv，本次编译不写入常用度标记（可先运行 node js/build_freq.js 生成）');
    }
    const FREQ_CHARS = '0123456789abcdef';
    const hasFreq = wordFreqLevels.size > 0;

    console.log('解析并转换数据中...');
    const db = new Map(); // reversed_key -> words_str

    const lines = text.split(/\r?\n/);
    let parsedCount = 0;
    const isFirstSource = !fs.existsSync(cleanPath);

    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;

        const colonIdx = trimmed.indexOf(':');
        if (colonIdx === -1) continue;

        const key = trimmed.slice(0, colonIdx).trim();
        const words = trimmed.slice(colonIdx + 1).trim();

        // 反转拼音 key（例如：a1_b2 -> 2b1a）以利用前缀搜索实现高效的后缀押韵匹配
        const reversed = key.split('').reverse().join('');

        if (db.has(reversed)) {
            db.set(reversed, db.get(reversed) + ',' + words);
        } else {
            db.set(reversed, words);
        }
        parsedCount++;
    }

    console.log(`解析完毕。共处理了 ${parsedCount} 行文本。`);
    
    // 对所有的 Key 进行严格升序排序
    const sortedKeys = Array.from(db.keys()).sort();
    const entryCount = sortedKeys.length;
    console.log(`合并去重后，共得到 ${entryCount} 个排好序的拼音键。`);

    console.log('打包二进制数据包中...');
    
    const keysBufferList = [];
    let keysOffset = 0;
    const wordsBufferList = [];
    let wordsOffset = 0;
    
    const indexEntries = []; // 保存每个 entry 的元数据
    let totalWordsCount = 0;
    let lyricWordsCount = 0;
    let markedWordsCount = 0;

    for (const reversedKey of sortedKeys) {
        let wordsStr = db.get(reversedKey);
        
        // 对词汇列表去重，保证词典紧凑
        let wordList = wordsStr.split(',').map(w => w.trim()).filter(Boolean);
        wordList = Array.from(new Set(wordList));
        
        totalWordsCount += wordList.length;
        for (const w of wordList) {
            if (w.endsWith('*')) {
                lyricWordsCount++;
            }
        }

        // 给常用词追加常用度后缀：如 "梦想~8"、歌词词 "胸怀梦想*~7"（后缀固定为 ~ + 一位十六进制）
        if (hasFreq) {
            wordList = wordList.map((w) => {
                const base = w.endsWith('*') ? w.slice(0, -1) : w;
                const level = wordFreqLevels.get(base);
                if (level === undefined) return w;
                markedWordsCount++;
                return w + '~' + FREQ_CHARS[level];
            });
        }

        const cleanWordsStr = wordList.join(',');

        // 1. 打包 Key：格式为 [key_len: u8][ASCII chars]
        const keyBytes = Buffer.from(reversedKey, 'ascii');
        const keyLen = keyBytes.length;
        const keyRecord = Buffer.alloc(1 + keyLen);
        keyRecord[0] = keyLen;
        keyBytes.copy(keyRecord, 1);

        const curKeyOffset = keysOffset;
        keysBufferList.push(keyRecord);
        keysOffset += keyRecord.length;

        // 2. 打包 Words (UTF-8 编码)
        const wordsBytes = Buffer.from(cleanWordsStr, 'utf8');
        const curWordsOffset = wordsOffset;
        const wordsLen = wordsBytes.length;

        wordsBufferList.push(wordsBytes);
        wordsOffset += wordsLen;

        indexEntries.push({
            keyOffset: curKeyOffset,
            wordsOffset: curWordsOffset,
            wordsLen: wordsLen
        });
    }

    // Header 占用 24 字节
    // Index Block 占用 entryCount * 12 字节
    const indexSize = entryCount * 12;
    const keysStart = 24 + indexSize;
    const wordsStart = keysStart + keysOffset;

    // 写入 Header
    const header = Buffer.alloc(24);
    header.writeUInt32LE(entryCount, 0);
    header.writeUInt32LE(keysStart, 4);
    header.writeUInt32LE(wordsStart, 8);
    header.writeUInt32LE(totalWordsCount, 12);
    header.writeUInt32LE(lyricWordsCount, 16);
    // 20..24 字节填 0 保留

    // 写入 Index Block
    const indexBuf = Buffer.alloc(indexSize);
    for (let i = 0; i < entryCount; i++) {
        const entry = indexEntries[i];
        const offset = i * 12;
        indexBuf.writeUInt32LE(entry.keyOffset, offset + 0);
        indexBuf.writeUInt32LE(entry.wordsOffset, offset + 4);
        indexBuf.writeUInt32LE(entry.wordsLen, offset + 8);
    }

    const keysBuf = Buffer.concat(keysBufferList);
    const wordsBuf = Buffer.concat(wordsBufferList);

    // 拼装完整的二进制文件
    const dictBin = Buffer.concat([header, indexBuf, keysBuf, wordsBuf]);
    const totalLength = dictBin.length;
    
    // 均匀切分为 3 片（保证每片都小于 Cloudflare Pages 的 25MiB 单文件限制）
    const PART_COUNT = 3;
    const partSize = Math.ceil(totalLength / PART_COUNT);
    for (let i = 0; i < PART_COUNT; i++) {
        const start = i * partSize;
        const end = Math.min(totalLength, start + partSize);
        const outPath = path.join(__dirname, `../dict_part${i + 1}.bin`);
        fs.writeFileSync(outPath, dictBin.subarray(start, end));
        console.log(`生成分片 ${i + 1}: ${outPath} (${((end - start) / 1024 / 1024).toFixed(2)} MB)`);
    }
    // 清理分片数减少时遗留的旧分片
    for (let i = PART_COUNT + 1; i <= 5; i++) {
        const stalePath = path.join(__dirname, `../dict_part${i}.bin`);
        if (fs.existsSync(stalePath)) fs.unlinkSync(stalePath);
    }
    console.log(`分片数: ${PART_COUNT}`);
    console.log(`总合并大小: ${(totalLength / 1024 / 1024).toFixed(2)} MB`);
    console.log(`索引大小: ${(indexSize / 1024 / 1024).toFixed(2)} MB`);
    console.log(`Keys 大小: ${(keysOffset / 1024 / 1024).toFixed(2)} MB`);
    console.log(`Words 大小: ${(wordsOffset / 1024 / 1024).toFixed(2)} MB`);
    console.log(`总词语数: ${totalWordsCount}`);
    console.log(`歌词词语数: ${lyricWordsCount}`);
    console.log(`带常用度标记词数: ${markedWordsCount}`);
}

main();
