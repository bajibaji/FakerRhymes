#!/usr/bin/env node
/**
 * 常用度数据构建脚本（word_freq.tsv）
 *
 * 目的：让前端在排序时能把“常用词”排在前面，而不是让生僻词/长尾词和常用词随机混排。
 *
 * 数据来源（本地已有，无需联网）：
 *   雾凇拼音词库（rime-ice）：
 *     base.dict.yaml    常用词库（带词频，权重刻度较宽：约 2 ~ 1400 万）
 *     ext.dict.yaml     扩展词库（带权重，约 8 ~ 1800）
 *     tencent.dict.yaml 腾讯词向量新词库（带权重，约 5 ~ 1400）
 *
 * 处理思路：
 *   1. 三个词库的权重刻度不一样，这里把 ext / tencent 的权重按 1/10 折算到 base 的刻度上
 *      （折算后：ext / tencent 的权重 1000 ≈ base 的 100，属于同一量级）。
 *   2. 折算后权重低于 MIN_EFF_WEIGHT 的词不打标记（长尾词保持原有顺序）。
 *   3. 权重取对数压到 0 ~ 255 的“常用度分”：score = round(log2(权重) * 10 - 10)。
 *
 * 输出：
 *   原始数据/word_freq.tsv   每行：词语 \t 常用度分（0-255）
 *   （随后 node js/build_dict.js 会把它编码成词条后缀，如 “梦想~8”，前端解析后用于排序）
 *
 * 用法：
 *   node js/build_freq.js
 *   TYPEFREE_DICT_DIR=<dir> node js/build_freq.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TF_DIR = process.env.TYPEFREE_DICT_DIR || 'C:/Users/dange/AppData/Local/TypeFree/rime/shared/cn_dicts';
const LEXICON_PATH = path.join(ROOT, '原始数据/lexicon_v4.txt');
const OUT_PATH = path.join(ROOT, '原始数据/word_freq.tsv');
const RAP_ENDINGS_PATH = process.env.RAP_LYRIC_ENDINGS_PATH || path.join(ROOT, '原始数据/rap_lyric_endings.tsv');

// 权重折算：实际权重 = 原始权重 × SCALE / 10
const SOURCE_SCALE = { base: 10, ext: 1, tencent: 1 };
// 折算后权重低于该值的词不打常用度标记
const MIN_EFF_WEIGHT = 100;

const PURE_CHINESE = /^[\u4e00-\u9fff]+$/;

function loadRimeWeights(filePath) {
	const weights = new Map(); // word -> weight
	const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
	let started = false;
	for (const line of lines) {
		if (!started) {
			if (line.trim() === '...') started = true;
			continue;
		}
		if (!line || line.startsWith('#') || !line.includes('\t')) continue;
		const parts = line.split('\t');
		const word = parts[0].trim();
		if (!PURE_CHINESE.test(word)) continue;
		let weight = NaN;
		for (let i = parts.length - 1; i >= 1; i--) {
			const v = parts[i].trim();
			if (/^-?\d+$/.test(v)) { weight = parseInt(v, 10); break; }
		}
		if (!isFinite(weight)) continue;
		const prev = weights.get(word);
		if (prev === undefined || weight > prev) weights.set(word, weight);
	}
	return weights;
}

function loadLexiconWords() {
	const words = new Set();
	const text = fs.readFileSync(LEXICON_PATH, 'utf8');
	for (const line of text.split(/\r?\n/)) {
		const colon = line.indexOf(':');
		if (colon === -1) continue;
		for (let w of line.slice(colon + 1).split(',')) {
			w = w.trim();
			if (!w) continue;
			if (w.endsWith('*')) w = w.slice(0, -1);
			if (w) words.add(w);
		}
	}
	return words;
}

function main() {
	console.time('总耗时');
	console.log('加载 lexicon_v4.txt 词条...');
	const lexWords = loadLexiconWords();
	console.log('  词条数:', lexWords.size);

	const sources = [
		{ name: 'base', file: path.join(TF_DIR, 'base.dict.yaml') },
		{ name: 'ext', file: path.join(TF_DIR, 'ext.dict.yaml') },
		{ name: 'tencent', file: path.join(TF_DIR, 'tencent.dict.yaml') }
	];

	const entries = []; // { word, score }
	let belowThreshold = 0;
	let notInLexicon = 0;

	for (const src of sources) {
		console.log(`加载 ${src.name}.dict.yaml...`);
		const weights = loadRimeWeights(src.file);
		let kept = 0;
		for (const [word, weight] of weights) {
			if (!lexWords.has(word)) { notInLexicon++; continue; }
			const effWeight = weight * SOURCE_SCALE[src.name] / 10;
			if (effWeight < MIN_EFF_WEIGHT) { belowThreshold++; continue; }
			const score = Math.max(1, Math.min(255, Math.round(Math.log2(effWeight) * 10 - 10)));
			entries.push({ word, score, src: src.name });
			kept++;
		}
		console.log(`  ${src.name}: 权重词 ${weights.size}，打标 ${kept}`);
	}

	// 说唱句尾语料没有雾凇词频时，用语料出现次数提供一个较低的常用度等级。
	// 只补充现有频次表没有的词，避免覆盖通用词库的权重。
	if (fs.existsSync(RAP_ENDINGS_PATH)) {
		const scoredWords = new Set(entries.map(entry => entry.word));
		let rapAdded = 0;
		for (const line of fs.readFileSync(RAP_ENDINGS_PATH, 'utf8').split(/\r?\n/)) {
			const tab = line.indexOf('\t');
			if (tab === -1) continue;
			const word = line.slice(0, tab).trim();
			const count = Number.parseInt(line.slice(tab + 1).trim(), 10);
			if (!word || !Number.isFinite(count) || !lexWords.has(word) || scoredWords.has(word)) continue;
			const score = Math.max(16, Math.min(127, Math.round(Math.log2(count + 1) * 12 + 16)));
			entries.push({ word, score, src: 'rap-endings' });
			scoredWords.add(word);
			rapAdded++;
		}
		console.log(`说唱句尾常用度补标: ${rapAdded}`);
	}

	// 按常用度分降序（同分按字典序），便于人工查看文件头部
	entries.sort((a, b) => b.score - a.score || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));

	const outLines = entries.map(e => `${e.word}\t${e.score}`);
	fs.writeFileSync(OUT_PATH, outLines.join('\n') + '\n', 'utf8');

	console.log(`输出 ${OUT_PATH}`);
	console.log(`打标词条=${entries.length}，低于阈值未打标=${belowThreshold}，词库外词条=${notInLexicon}`);
	console.log(`词库覆盖率=${(entries.length / lexWords.size * 100).toFixed(1)}%，文件大小=${(fs.statSync(OUT_PATH).size / 1024 / 1024).toFixed(2)}MB`);
	console.log('常用度分示例（最高的 15 个）:');
	console.log('  ' + entries.slice(0, 15).map(e => `${e.word}(${e.src}:${e.score})`).join(' '));
	console.timeEnd('总耗时');
}

main();
