#!/usr/bin/env node
/**
 * Service Worker 离线闭环测试：
 *  在线首访 → 等 SW 就绪 → 10 词 × 三模式在线查询（缓存分片）→ 断网刷新 →
 *  重跑 10 词 × 三模式并比对结果；同时统计 Cache Storage 条目。
 * 用法: BASE_URL=http://faker.local:4173/ node scripts/test-offline.mjs
 * 需 Chrome 参数：--host-resolver-rules=MAP faker.local 127.0.0.1 + insecure-origin-as-secure。
 */
import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';

const BASE_URL = process.env.BASE_URL || 'http://faker.local:4173/';
const WORDS = ['梦想', '孤独', '自由', '天空', '眼泪', '心跳', '夏天', '玫瑰', '行', '人工智能'];
const MODES = [
  { value: '0', label: 'strict' },
  { value: '0.5', label: 'medium' },
  { value: '1', label: 'tail' },
];
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find((p) => existsSync(p));
const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: true,
  args: [
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--host-resolver-rules=MAP faker.local 127.0.0.1',
    '--unsafely-treat-insecure-origin-as-secure=http://faker.local:4173',
  ],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });

async function ensureDictReady() {
  await page.waitForFunction(() => window.dictLoaded === true || (document.getElementById('dictWarning')?.textContent || '').includes('词库已就绪'), { timeout: 60000 });
}
async function runQuery(word, modeValue) {
  await page.evaluate(({ word, modeValue }) => {
    const btn = document.querySelector(`#loosenessSelector .segment-btn[data-value="${modeValue}"]`);
    btn?.click();
    const src = document.getElementById('source');
    src.value = word;
    src.dispatchEvent(new Event('input', { bubbles: true }));
  }, { word, modeValue });
  await new Promise((r) => setTimeout(r, 330));
  await page.evaluate(() => document.getElementById('go').click());
  await page.waitForFunction(() => {
    const go = document.getElementById('go');
    const st = document.getElementById('queryStatus');
    const hidden = !st || !st.textContent.trim() || st.style.display === 'none';
    return go && !go.classList.contains('loading') && hidden && (window.dictLoaded === true || (document.getElementById('dictWarning')?.textContent || '').includes('词库已就绪'));
  }, { timeout: 90000 });
  await new Promise((r) => setTimeout(r, 120));
  return page.evaluate(() => ({
    main: [...document.querySelectorAll('#output span')].map((e) => e.textContent.trim()).filter(Boolean),
    more: [...document.querySelectorAll('#matchedResultsList .match-item')].map((e) => e.textContent.trim()).filter(Boolean),
  }));
}
async function runAll() {
  const out = {};
  for (const mode of MODES) {
    for (const word of WORDS) {
      out[`${word}|${mode.label}`] = await runQuery(word, mode.value);
    }
  }
  return out;
}

try {
  await page.goto(BASE_URL, { waitUntil: 'load', timeout: 30000 });
  await page.waitForSelector('#source');
  const swInfo = await page.evaluate(async () => {
    if (!('serviceWorker' in navigator)) return { supported: false };
    const reg = await navigator.serviceWorker.ready;
    const keys = await caches.keys();
    return { supported: true, active: Boolean(reg.active), controller: Boolean(navigator.serviceWorker.controller), cacheNames: keys };
  });
  console.log('SW ready:', JSON.stringify(swInfo));
  if (!swInfo.active) throw new Error('Service Worker 未激活');

  const online = await runAll();
  const cacheInfoOnline = await page.evaluate(async () => {
    const names = await caches.keys();
    const counts = {};
    for (const n of names) counts[n] = (await (await caches.open(n)).keys()).length;
    return counts;
  });
  console.log('caches online:', JSON.stringify(cacheInfoOnline));

  await page.setOfflineMode(true);
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#source', { timeout: 15000 });
  const offline = await runAll();
  let same = 0;
  const diffs = [];
  for (const k of Object.keys(online)) {
    if (JSON.stringify(online[k]) === JSON.stringify(offline[k])) same++;
    else diffs.push(k);
  }
  console.log(`offline queries same ${same}/${Object.keys(online).length}, diffs ${JSON.stringify(diffs.slice(0, 5))}`);
  console.log('errors:', JSON.stringify(errors.slice(0, 5)));
  if (same !== Object.keys(online).length) throw new Error('离线查询结果与在线不一致');
  if (errors.length) throw new Error('离线阶段存在浏览器错误');
  console.log('OFFLINE OK');
} finally {
  await browser.close();
}
