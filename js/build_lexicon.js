#!/usr/bin/env node
/**
 * 新词库构建脚本（v4）
 *
 * 数据来源（本地已有，无需联网）：
 *   1. 雾凇拼音词库（TypeFree 自带，rime-ice 2026.06.30）：
 *        base.dict.yaml    常用词库（带词频）
 *        ext.dict.yaml     扩展词库（带权重）
 *        tencent.dict.yaml 腾讯词向量新词库（带权重）
 *        8105.dict.yaml    《通用规范汉字表》字表
 *   2. 旧词库 原始数据/dict_part1.txt + dict_part2.txt：
 *        - 带 * 的歌词整句：按规则去噪后保留优质部分
 *        - 非歌词独有词（雾凇词库未收录）：按规则去噪后保留特色词
 *
 * 输出：
 *   原始数据/lexicon_v4.txt   格式：key:word,word*...
 *   （随后用 node js/build_dict.js 编译成 dict_part1.bin / dict_part2.bin）
 *
 * 用法：
 *   node js/build_lexicon.js
 *   TYPEFREE_DICT_DIR=<dir> PINYIN_PRO_PATH=<pinyin-pro dist/index.js> node js/build_lexicon.js
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const TF_DIR = process.env.TYPEFREE_DICT_DIR || 'C:/Users/dange/AppData/Local/TypeFree/rime/shared/cn_dicts';
const PINYIN_PRO_PATH = process.env.PINYIN_PRO_PATH || path.join(ROOT, 'node_modules/pinyin-pro');
const OUT_PATH = path.join(ROOT, '原始数据/lexicon_v4.txt');
const RAP_ENDINGS_PATH = process.env.RAP_LYRIC_ENDINGS_PATH || path.join(ROOT, '原始数据/rap_lyric_endings.tsv');

const { pinyin } = require(PINYIN_PRO_PATH);

// ======================== 拼音编码（必须与 js/main.js 保持一致） ========================
const finalToCode = {
	'iong': '0', 'uang': '1', 'iang': '2', 'ueng': '3', 'uan': '4', 'ian': '5', 'uen': '6', 'iao': '7', 'uai': '8',
	'ang': '9', 'eng': 'a', 'ing': 'b', 'ong': 'c', 'ai': 'd', 'ei': 'e', 'ao': 'f', 'ou': 'g', 'an': 'h', 'en': 'i',
	'in': 'j', 'un': 'k', 'vn': 'l', 'ia': 'm', 'ua': 'n', 'uo': 'o', 'ie': 'p', 'ue': 'q', 've': 'q', 'ui': 'r', 'er': 's',
	'a': 't', 'o': 'u', 'e': 'v', 'i': 'w', 'u': 'x', 'v': 'y', 'van': 'B', 'i-flat': 'z', 'i-retro': 'A', 'ü': 'y',
	'iu': 'g', 'iou': 'g'
};
const INITIALS = ['zh', 'ch', 'sh', 'z', 'c', 's', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'r', 'w', 'y'];

function normalizePinyin(p) {
	return p.replace(/\d/g, '').replace(/ü/g, 'v').replace(/u:/g, 'v');
}

function detectFinal(p) {
	const normalizedP = p.replace(/ü/g, 'v').replace(/u:/g, 'v');
	let initial = '';
	for (const init of INITIALS) {
		if (normalizedP.startsWith(init)) { initial = init; break; }
	}
	let rest = normalizedP.slice(initial.length);
	if (['j', 'q', 'x', 'y'].includes(initial) && rest.startsWith('u')) rest = 'v' + rest.slice(1);
	if (['j', 'q', 'x', 'y'].includes(initial) && rest === 'e') rest = 'ie';
	if (initial === 'y' && rest === 'an') rest = 'ian';
	if (rest === 'i') {
		if (['z', 'c', 's'].includes(initial)) return 'i-flat';
		if (['zh', 'ch', 'sh', 'r'].includes(initial)) return 'i-retro';
	}
	if (!rest) return normalizedP;
	return rest;
}

function makeKey(word) {
	let pys;
	try {
		pys = pinyin(word, { type: 'array', toneType: 'num', pattern: 'pinyin' });
	} catch (e) {
		return null;
	}
	if (!Array.isArray(pys) || pys.length !== Array.from(word).length) return null;
	const parts = [];
	for (const raw of pys) {
		const clean = normalizePinyin(String(raw));
		const toneMatch = String(raw).match(/(\d)/);
		const tone = toneMatch ? toneMatch[1] : '0';
		const fin = detectFinal(clean);
		const code = finalToCode[fin];
		if (!code) return null;
		parts.push(code + tone);
	}
	return parts.join('');
}

// ======================== 去噪规则（旧词库专用） ========================
const BAD_SUBSTR = /字幕|翻译|校对|制作|来源|仅供|版权|下载|网址|官网|微信|公众号|贴吧|论坛|浏览次数|楼主|发布时间|更新时间|电话|网站|行业|装饰/;
const CANTON = /[佢哋嘅咁嗰咗唔冇嚟睇係乜嘢啱喺噉啲冚揾俾㗎咩]/;
const EDGE3 = new Set(Array.from('的了着过吗呢吧啊呀嘛啦喔咯哇哦呗么们我你他她它咱这那就也都很太在把被让给和与是会有到来去得地而但却可个谁啥'));
const EDGE2 = new Set(Array.from('的了着过吗呢吧啊呀嘛啦喔咯哇哦呗么们'));
const HEAD_BAD = ['什么', '怎么', '为什么', '这个', '那个', '哪个', '这些', '那些', '一个', '一些', '一下', '一点', '一样', '一直', '一起', '没有', '不是', '可以', '就是', '还是', '只是', '如果', '因为', '所以', '然后', '但是', '可是', '已经', '曾经', '现在', '今天', '明天', '昨天', '时候', '我们', '你们', '他们', '她们', '自己', '大家', '知道', '觉得', '应该', '可能', '或者', '而且', '不过', '其实', '真的', '非常', '特别', '比较', '正在', '马上', '立刻', '刚刚', '突然', '忽然', '每一个', '所有', '无论', '即使', '要是', '假如', '虽然', '除非', '只要', '只有', '不管', '不论', '另外', '此外', '同时', '还有', '接着', '于是', '由于', '为了', '关于', '对于', '按照', '根据', '通过', '经过', '随着', '沿着', '朝着', '比如', '例如', '譬如', '快点', '别再'];
const TAIL_BAD = ['什么', '怎么', '为什么', '这个', '那个', '时候', '东西', '样子', '问题', '事情', '地方', '等等', '不是', '没有', '可以', '一样', '一点', '一下', '一起', '一直', '了吧', '了吗', '的话', '而已'];
const FUNC = new Set(Array.from('的了着过吗呢吧啊呀嘛啦喔咯哇哦呗我你他她它们就也都很太在把被让给和与而但却这那哪谁啥'));
const SPOKEN = ['什么', '怎么', '为什么', '一个', '一些', '一下', '一点', '一样', '一直', '一起', '没有', '不是', '可以', '就是', '还是', '只是', '如果', '因为', '所以', '然后', '但是', '可是', '已经', '曾经', '现在', '时候', '知道', '觉得', '应该', '可能', '真的', '非常', '比较', '自己', '我们', '你们', '他们', '她们', '起来', '出来', '过来', '下去', '上去', '回来', '回去', '进来', '进去', '这种', '那种', '这样', '那样', '这里', '那里', '哪里', '怎样', '如何', '多少', '几个'];
const NUMERIC_CHARS = new Set(Array.from('一二三四五六七八九十百千万零〇'));
const PURE_CHINESE = /^[\u4e00-\u9fff]+$/;
const ALL_SAME = /^([\u4e00-\u9fff])\1+$/;
const ABB = /^[\u4e00-\u9fff]([\u4e00-\u9fff])\1$/;
const AABB = /^([\u4e00-\u9fff])\1([\u4e00-\u9fff])\2$/;
// 雾凇扩展词库中的网页元数据噪声。正常创作词（说明、指导、歌词等）继续保留，
// 只拦截明显来自网页标题、下载页、论坛和抓取字段的词条。
const RIME_NOISE_SUBSTR = /官网|网站|下载|网址|微信|公众号|贴吧|论坛|浏览次数|楼主|发布时间|更新时间|电话|字幕|翻译|校对/;
// 雾凇基础词库里也会出现完整口语句和网页式短语。旧歌词词条已有更严格的
// lyricOk / legacyOk 清洗，这里对基础词库只拦截最明确的句式碎片，保留正常词语
// 和有创作价值的歌词短语。
const RIME_SENTENCE_TAIL = new Set(Array.from('吗呢吧啊呀嘛啦喔咯哇哦呗么'));
const RIME_HEAD_BAD = ['什么', '怎么', '为什么', '这个', '那个', '哪个', '这些', '那些', '一个', '一些', '一下', '一点', '一样', '一直', '一起', '没有', '不是', '可以', '就是', '还是', '只是', '如果', '因为', '所以', '然后', '但是', '可是', '已经', '曾经', '现在', '今天', '明天', '昨天', '时候', '我们', '你们', '他们', '她们', '自己', '大家', '知道', '觉得', '应该', '可能', '或者', '而且', '不过', '其实', '真的', '非常', '特别', '比较', '正在', '马上', '立刻', '刚刚', '突然', '忽然', '每一个', '所有', '无论', '即使', '要是', '假如', '虽然', '除非', '只要', '只有', '不管', '不论', '另外', '此外', '同时', '还有', '接着', '于是', '由于', '为了', '关于', '对于', '按照', '根据', '通过', '经过', '随着', '沿着', '朝着', '比如', '例如', '譬如', '快点', '别再'];
const RIME_TAIL_BAD = ['什么', '怎么', '为什么', '这个', '那个', '时候', '东西', '样子', '问题', '事情', '地方', '等等', '不是', '没有', '可以', '一样', '一点', '一下', '一起', '一直', '了吧', '了吗', '的话', '而已'];

function rimePhraseOk(word) {
	const chars = Array.from(word);
	if (chars.length < 3) return true;
	if (RIME_SENTENCE_TAIL.has(chars[chars.length - 1])) return false;
	for (const head of RIME_HEAD_BAD) if (word.startsWith(head)) return false;
	for (const tail of RIME_TAIL_BAD) if (word.endsWith(tail)) return false;
	return true;
}

function loadHanziSet(filePath) {
	const set = new Set();
	const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
	let started = false;
	for (const line of lines) {
		if (!started) { if (line.trim() === '...') started = true; continue; }
		if (!line || line.startsWith('#') || !line.includes('\t')) continue;
		const ch = line.split('\t')[0].trim();
		if (ch) set.add(ch);
	}
	return set;
}

function makeOldWordFilter(hanziSet) {
	const baseOk = (w) => {
		if (!PURE_CHINESE.test(w)) return false;
		if (w.length > 8) return false;
		if (BAD_SUBSTR.test(w)) return false;
		if (CANTON.test(w)) return false;
		if (ALL_SAME.test(w) || AABB.test(w) || ABB.test(w)) return false;
		if (Array.from(w).every(c => NUMERIC_CHARS.has(c))) return false;
		for (const c of w) if (!hanziSet.has(c)) return false;
		return true;
	};
	const edgeOk = (w) => {
		if (w.length >= 3) return !EDGE3.has(w[0]) && !EDGE3.has(w[w.length - 1]);
		if (w.length === 2) return !EDGE2.has(w[0]) && !EDGE2.has(w[w.length - 1]);
		return true;
	};
	const phraseOk = (w) => {
		if (w.length >= 3) {
			for (const h of HEAD_BAD) if (w.startsWith(h)) return false;
			for (const t of TAIL_BAD) if (w.endsWith(t)) return false;
			for (const s of SPOKEN) if (w.includes(s)) return false;
		}
		return true;
	};
	const hasFunc = (w) => {
		for (const c of w) if (FUNC.has(c)) return true;
		return false;
	};
	// 旧歌词：4~6 字、无虚词、无碎片
	const lyricOk = (w) => baseOk(w) && w.length >= 4 && w.length <= 6 && !hasFunc(w) && edgeOk(w) && phraseOk(w);
	// 旧库独有非歌词：3~8 字、无虚词、无碎片
	const legacyOk = (w) => baseOk(w) && w.length >= 3 && !hasFunc(w) && edgeOk(w) && phraseOk(w);
	return { lyricOk, legacyOk };
}

// ======================== 读取雾凇词库 ========================
function loadRimeDict(filePath) {
	const words = new Map(); // word -> weight
	let filteredCount = 0;
	const text = fs.readFileSync(filePath, 'utf8');
	const lines = text.split(/\r?\n/);
	let started = false;
	for (const line of lines) {
		if (!started) {
			if (line.trim() === '...') started = true;
			continue;
		}
		if (!line || line.startsWith('#') || !line.includes('\t')) continue;
		const parts = line.split('\t');
		const w = parts[0].trim();
		if (!PURE_CHINESE.test(w)) continue;
		if (w.includes('〇')) continue; // 去掉「〇一二」这类编号词
		if (RIME_NOISE_SUBSTR.test(w)) continue;
		if (!rimePhraseOk(w)) { filteredCount++; continue; }
		let weight = 0;
		for (let i = parts.length - 1; i >= 1; i--) {
			const v = parts[i].trim();
			if (/^-?\d+$/.test(v)) { weight = parseInt(v, 10); break; }
		}
		if (ALL_SAME.test(w)) continue;
		if (Array.from(w).every(c => NUMERIC_CHARS.has(c))) continue;
		const prev = words.get(w);
		if (prev === undefined || weight > prev) words.set(w, weight);
	}
	words.filteredCount = filteredCount;
	return words;
}

// ======================== 读取旧词库 ========================
function loadOldDict() {
	const lyric = new Set();
	const other = new Set();
	for (const fn of ['dict_part1.txt', 'dict_part2.txt']) {
		const p = path.join(ROOT, '原始数据', fn);
		const text = fs.readFileSync(p, 'utf8');
		for (const line of text.split(/\r?\n/)) {
			const trimmed = line.trim();
			if (!trimmed) continue;
			const colon = trimmed.indexOf(':');
			if (colon === -1) continue;
			const words = trimmed.slice(colon + 1).split(',');
			for (let w of words) {
				w = w.trim();
				if (!w) continue;
				if (w.endsWith('*')) {
					const clean = w.slice(0, -1);
					if (clean) lyric.add(clean);
				} else {
					other.add(w);
				}
			}
		}
	}
	return { lyric, other };
}

function loadRapEndings(filePath) {
	const endings = new Map();
	if (!filePath || !fs.existsSync(filePath)) return endings;
	for (const rawLine of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
		const line = rawLine.trim();
		if (!line || line.startsWith('#')) continue;
		const tab = line.indexOf('\t');
		if (tab === -1) continue;
		const word = line.slice(0, tab).trim();
		const count = Number.parseInt(line.slice(tab + 1).trim(), 10);
		if (!/^\p{Script=Han}{2,4}$/u.test(word) || !Number.isFinite(count)) continue;
		const prev = endings.get(word) || 0;
		if (count > prev) endings.set(word, count);
	}
	return endings;
}

// ======================== 主流程 ========================
function main() {
	console.time('总耗时');
	console.log('加载 8105 字表...');
	const hanziSet = loadHanziSet(path.join(TF_DIR, '8105.dict.yaml'));
	console.log('  字数:', hanziSet.size);

	if (!fs.existsSync(OUT_PATH)) { /* 首次运行 */ }

	console.log('加载雾凇词库...');
	const tfBase = loadRimeDict(path.join(TF_DIR, 'base.dict.yaml'));
	const tfExt = loadRimeDict(path.join(TF_DIR, 'ext.dict.yaml'));
	const tfTencent = loadRimeDict(path.join(TF_DIR, 'tencent.dict.yaml'));
	console.log(`  base=${tfBase.size}（句式过滤 ${tfBase.filteredCount || 0}） ext=${tfExt.size}（句式过滤 ${tfExt.filteredCount || 0}） tencent=${tfTencent.size}（句式过滤 ${tfTencent.filteredCount || 0}）`);

	console.log('加载旧词库...');
	const { lyric: oldLyric, other: oldOther } = loadOldDict();
	console.log(`  旧歌词=${oldLyric.size} 旧非歌词=${oldOther.size}`);
	const rapEndings = loadRapEndings(RAP_ENDINGS_PATH);
	if (rapEndings.size > 0) console.log(`  说唱句尾候选=${rapEndings.size}（${RAP_ENDINGS_PATH}）`);

	const { lyricOk, legacyOk } = makeOldWordFilter(hanziSet);

	// 雾凇词集合（用于判断旧库词是否为“独有”）
	const tfAll = new Set();
	for (const w of tfBase.keys()) tfAll.add(w);
	for (const w of tfExt.keys()) tfAll.add(w);
	for (const w of tfTencent.keys()) tfAll.add(w);

	// 旧库去噪
	let oldLyricKept = 0;
	let oldLegacyKept = 0;
	const keptLyric = [];
	for (const w of oldLyric) {
		if (lyricOk(w)) { keptLyric.push(w); oldLyricKept++; }
	}
	const keptLegacy = [];
	for (const w of oldOther) {
		if (tfAll.has(w)) continue; // 雾凇已收录，由雾凇提供
		if (legacyOk(w)) { keptLegacy.push(w); oldLegacyKept++; }
	}
	console.log(`旧库去噪：歌词保留 ${oldLyricKept}/${oldLyric.size}，独有非歌词保留 ${oldLegacyKept}/${oldOther.size}`);

	// 合并词条：word -> { lyric, priority, weight }
	// priority: 0=base, 1=ext/tencent, 2=旧歌词独有, 3=旧库独有特色
	const merged = new Map();
	const put = (w, info) => {
		const prev = merged.get(w);
		if (!prev) { merged.set(w, { ...info }); return; }
		if (info.lyric) prev.lyric = true;
		if (info.priority < prev.priority || (info.priority === prev.priority && info.weight > prev.weight)) {
			prev.priority = info.priority;
			prev.weight = info.weight;
		}
	};

	for (const [w, weight] of tfBase) put(w, { lyric: false, priority: 0, weight });
	for (const [w, weight] of tfExt) put(w, { lyric: false, priority: 1, weight });
	for (const [w, weight] of tfTencent) put(w, { lyric: false, priority: 1, weight });
	for (const w of keptLyric) put(w, { lyric: true, priority: 2, weight: 0 });
	for (const w of keptLegacy) put(w, { lyric: false, priority: 3, weight: 0 });
	let rapAdded = 0;
	for (const [w, count] of rapEndings) {
		// 现有词库已有的词保持原有来源和排序，新增项才作为歌词语料进入。
		if (tfAll.has(w) || merged.has(w)) continue;
		put(w, { lyric: true, priority: 2, weight: count });
		rapAdded++;
	}
	if (rapEndings.size > 0) console.log(`说唱句尾新增词条: ${rapAdded}`);
	console.log('合并去重后词条数:', merged.size);

	// 生成 key + 分组
	console.log('生成拼音 key...');
	console.time('key 生成');
	const groups = new Map(); // key -> [{word, lyric, priority, weight}]
	let failed = 0;
	const words = Array.from(merged.keys());
	for (let i = 0; i < words.length; i++) {
		const w = words[i];
		const key = makeKey(w);
		if (!key) { failed++; continue; }
		const info = merged.get(w);
		let arr = groups.get(key);
		if (!arr) { arr = []; groups.set(key, arr); }
		arr.push({ word: w, lyric: info.lyric, priority: info.priority, weight: info.weight });
		if ((i + 1) % 500000 === 0) console.log(`  已处理 ${i + 1}/${words.length}`);
	}
	console.timeEnd('key 生成');
	console.log(`  key 数: ${groups.size}，无法生成 key 的词: ${failed}`);

	// 组内排序：priority 升序 → weight 降序 → 词长升序 → 字典序
	let totalWords = 0;
	let totalLyric = 0;
	const sortedKeys = Array.from(groups.keys()).sort();
	const outLines = [];
	for (const key of sortedKeys) {
		const arr = groups.get(key);
		arr.sort((a, b) => a.priority - b.priority || b.weight - a.weight || a.word.length - b.word.length || (a.word < b.word ? -1 : a.word > b.word ? 1 : 0));
		for (const item of arr) {
			totalWords++;
			if (item.lyric) totalLyric++;
		}
		outLines.push(key + ':' + arr.map(it => it.lyric ? it.word + '*' : it.word).join(','));
	}
	fs.writeFileSync(OUT_PATH, outLines.join('\n') + '\n', 'utf8');
	console.log(`输出 ${OUT_PATH}`);
	console.log(`总词条=${totalWords}，歌词标记=${totalLyric}，key=${sortedKeys.length}，文件大小=${(fs.statSync(OUT_PATH).size / 1024 / 1024).toFixed(2)}MB`);
	console.timeEnd('总耗时');
}

main();
