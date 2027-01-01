#!/usr/bin/env node
'use strict';
/**
 * 构建期预编译拼音表：从 pinyin-pro 生成 js/pinyin_table.json。
 * 覆盖 CJK 基本区（U+3400–U+4DBF、U+4E00–U+9FFF）中 pinyin-pro 支持的 20,853 个汉字。
 * 运行时不再加载 pinyin-pro（仅作为 devDependency 用于本脚本与单元测试生成）。
 * 用法: node js/build_pinyin_table.js
 */
const fs = require('fs');
const path = require('path');
const { pinyin } = require('pinyin-pro');

const VALID_READING = /^[a-z]+[0-4]?$/i;
const table = {};

function readingEntry(ch) {
  let primary = '';
  try {
    primary = pinyin(ch, { type: 'array', toneType: 'num', pattern: 'pinyin' })[0] || '';
  } catch (e) {}
  if (!VALID_READING.test(primary)) return null;
  const values = new Set();
  const pushText = (val) => {
    if (typeof val !== 'string') return;
    val.split(/[,\s/|]+/).map((x) => x.trim()).filter(Boolean).forEach((x) => {
      if (VALID_READING.test(x)) values.add(x);
    });
  };
  const collect = (input) => {
    if (!input) return;
    if (Array.isArray(input)) { input.flat(Infinity).forEach(collect); return; }
    pushText(input);
  };
  try { collect(pinyin(ch, { type: 'array', toneType: 'num', pattern: 'pinyin', multiple: true })); } catch (e) {}
  try { collect(pinyin(ch, { toneType: 'num', pattern: 'pinyin', multiple: true })); } catch (e) {}
  // 与页面原逻辑一致：fallback = primary，追加在末尾
  if (!values.has(primary)) values.add(primary);
  return [primary, [...values]];
}

for (let cp = 0x3400; cp <= 0x9fff; cp++) {
  if (cp >= 0x4dc0 && cp <= 0x4dff) continue; // 易经符号区，不是汉字
  const ch = String.fromCodePoint(cp);
  const entry = readingEntry(ch);
  if (entry) table[ch] = entry;
}

const out = path.join(__dirname, 'pinyin_table.json');
fs.writeFileSync(out, JSON.stringify(table));
const raw = fs.statSync(out).size;
console.log(`已生成 js/pinyin_table.json：${Object.keys(table).length} 个汉字，${(raw / 1024).toFixed(1)} KB（gzip 后约可减至 ~120 KB）`);
