#!/usr/bin/env node
/**
 * 采集固定 10 词的查询结果基线（11 个词：QUALITY_CHECK 10 词 + 额外多音字）。
 * 用法: BASE_URL=http://127.0.0.1:4173/ OUT=tests/fixtures/baseline-v2.8.3.json node scripts/capture-baseline.mjs
 */
import puppeteer from 'puppeteer-core';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const OUT = process.env.OUT || 'tests/fixtures/baseline-v2.8.3.json';
const WORDS = ['梦想', '孤独', '自由', '天空', '眼泪', '心跳', '夏天', '玫瑰', '行', '人工智能', '创造'];
const MODES = [
  { value: '0', label: 'strict' },
  { value: '0.5', label: 'medium' },
  { value: '1', label: 'tail' },
];

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const executablePath = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!executablePath) throw new Error('找不到 Chrome/Edge');

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
if (process.env.BLOCK_WASM === '1') {
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    if (req.url().includes('wasm_search_bg')) req.abort();
    else req.continue();
  });
}
const errors = [];
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
page.on('console', (msg) => { if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`); });

async function waitIdle(timeout = 90000) {
  await page.waitForFunction(() => {
    const go = document.getElementById('go');
    if (!go) return false;
    if (go.classList.contains('loading')) return false;
    if (window.isDictLoading) return false;
    return document.getElementById('dictWarning')?.textContent?.includes('词库已就绪') || window.dictLoaded === true;
  }, { timeout });
}

try {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#source', { timeout: 15000 });

  const fixture = { version: 'v2.8.3', capturedAt: new Date().toISOString(), words: {}, errors: [] };

  for (const mode of MODES) {
    for (const word of WORDS) {
      await page.evaluate(({ word, modeValue }) => {
        const modeBtn = document.querySelector(`#loosenessSelector .segment-btn[data-value="${modeValue}"]`);
        modeBtn?.click();
        const src = document.getElementById('source');
        src.value = word;
        src.dispatchEvent(new Event('input', { bubbles: true }));
      }, { word, modeValue: mode.value });
      await new Promise((r) => setTimeout(r, 350));
      await page.evaluate(() => document.getElementById('go').click());
      await page.waitForFunction(() => {
        const go = document.getElementById('go');
        const status = document.getElementById('queryStatus');
        const statusHidden = !status || !status.textContent.trim() || status.style.display === 'none';
        return go && !go.classList.contains('loading') && statusHidden && (window.dictLoaded === true || (document.getElementById('dictWarning')?.textContent || '').includes('词库已就绪'));
      }, { timeout: 120000 });
      await waitIdle();
      await new Promise((r) => setTimeout(r, 120));
      const result = await page.evaluate(() => ({
        main: [...document.querySelectorAll('#output span')].map((el) => el.textContent.trim()).filter(Boolean),
        more: [...document.querySelectorAll('#matchedResultsList .match-item')].map((el) => el.textContent.trim()).filter(Boolean),
        summary: document.getElementById('resultSummaryText')?.textContent || '',
        status: document.getElementById('queryStatus')?.textContent || '',
        outputText: document.getElementById('output')?.textContent || '',
      }));
      fixture.words[`${word}|${mode.label}`] = result;
      console.log(`${word} | ${mode.label}: main=${result.main.length} more=${result.more.length}`);
    }
  }
  fixture.errors = errors;
  mkdirSync(dirname(OUT), { recursive: true });
  writeFileSync(OUT, JSON.stringify(fixture, null, 2), 'utf8');
  console.log('saved', OUT, 'errors', errors.length);
  if (errors.length) console.log(errors.slice(0, 5));
} finally {
  await browser.close();
}
