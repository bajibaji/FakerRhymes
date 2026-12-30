#!/usr/bin/env node
/**
 * 从本地授权/私人研究语料的“3 字韵脚 + 频次”文件中提取高置信句尾。
 *
 * 用法：
 *   node js/import_rap_endings.js <韵脚_2/3/4字_按频次.txt> ... [输出路径]
 *
 * 输出是构建阶段使用的 word<TAB>count 文件，不包含原句、歌手或歌名。
 * 默认只保留频次 >= 2 的二至四字短语，后续由 build_lexicon.js 再与现有词库去重。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const rawArgs = process.argv.slice(2);
const outputArg = rawArgs.length > 1 && /\.tsv$/i.test(rawArgs[rawArgs.length - 1]) ? rawArgs.pop() : null;
const inputPaths = rawArgs.length > 0
	? rawArgs.map(value => path.resolve(value))
	: String(process.env.RAP_ENDINGS_SOURCE || '').split(';').filter(Boolean).map(value => path.resolve(value));
const outputPath = outputArg
	? path.resolve(outputArg)
	: path.join(ROOT, '原始数据/rap_lyric_endings.tsv');
const minCount = Math.max(1, Number(process.env.RAP_MIN_COUNT || 2));

if (inputPaths.length === 0 || inputPaths.some(inputPath => !fs.existsSync(inputPath))) {
	console.error('未找到输入文件。请传入“2/3/4 字韵脚 + 频次”文件路径。');
	process.exit(1);
}

const PURE_CHINESE = /^\p{Script=Han}+$/u;
const SENTENCE_TAIL = new Set(Array.from('吗呢吧啊呀嘛啦喔咯哇哦呗么'));
const EDGE_PARTICLES = new Set(Array.from('的了着过吗呢吧啊呀嘛啦喔咯哇哦呗么'));
const SPOKEN = [
	'什么', '怎么', '为什么', '一个', '一些', '一下', '一点', '一样', '一直', '一起',
	'没有', '不是', '可以', '就是', '还是', '只是', '如果', '因为', '所以', '然后',
	'但是', '可是', '已经', '曾经', '现在', '时候', '知道', '觉得', '应该', '可能',
	'真的', '非常', '比较', '自己', '我们', '你们', '他们', '她们', '起来', '出来',
	'过来', '下去', '上去', '回来', '回去', '进来', '进去', '这种', '那种', '这样',
	'那样', '这里', '那里', '哪里', '怎样', '如何', '多少', '几个'
];
const BAD_HEADS = ['关于', '对于', '按照', '根据', '通过', '经过', '随着', '沿着', '朝着', '比如', '例如', '譬如', '别再'];
const ALL_SAME = /^(.)\1+$/u;
const ABB = /^(.)(.)\2$/u;
const AABB = /^(.)(.)\1\2$/u;

function isGoodEnding(word) {
	const chars = Array.from(word);
	if (chars.length < 2 || chars.length > 4 || !PURE_CHINESE.test(word)) return false;
	if (ALL_SAME.test(word) || ABB.test(word) || AABB.test(word)) return false;
	if (SENTENCE_TAIL.has(chars[chars.length - 1])) return false;
	if (EDGE_PARTICLES.has(chars[0])) return false;
	if (BAD_HEADS.some(head => word.startsWith(head))) return false;
	if (SPOKEN.some(fragment => word.includes(fragment))) return false;
	return true;
}

const kept = new Map();
let inputRows = 0;
let rejectedShape = 0;
let rejectedQuality = 0;
for (const inputPath of inputPaths) for (const rawLine of fs.readFileSync(inputPath, 'utf8').split(/\r?\n/)) {
	const line = rawLine.replace(/^\uFEFF/, '').trim();
	if (!line) continue;
	const tab = line.indexOf('\t');
	if (tab === -1) continue;
	inputRows++;
	const word = line.slice(0, tab).trim();
	const count = Number.parseInt(line.slice(tab + 1).trim(), 10);
	if (!Number.isFinite(count) || count < minCount) continue;
	if (!/^\p{Script=Han}{2,4}$/u.test(word)) {
		rejectedShape++;
		continue;
	}
	if (!isGoodEnding(word)) {
		rejectedQuality++;
		continue;
	}
	if (count > (kept.get(word) || 0)) kept.set(word, count);
}

const rows = Array.from(kept, ([word, count]) => `${word}\t${count}`)
	.sort((a, b) => {
		const [aw, ac] = a.split('\t');
		const [bw, bc] = b.split('\t');
		return Number(bc) - Number(ac) || (aw < bw ? -1 : aw > bw ? 1 : 0);
	});

fs.mkdirSync(path.dirname(outputPath), { recursive: true });
fs.writeFileSync(outputPath, rows.join('\n') + (rows.length ? '\n' : ''), 'utf8');
console.log(`输入文件: ${inputPaths.length}`);
console.log(`输入行: ${inputRows}`);
console.log(`保留条目: ${rows.length}`);
console.log(`形态过滤: ${rejectedShape}`);
console.log(`质量过滤: ${rejectedQuality}`);
console.log(`最低频次: ${minCount}`);
console.log(`输出: ${outputPath}`);
console.log(`样例: ${rows.slice(0, 20).join(' | ')}`);
