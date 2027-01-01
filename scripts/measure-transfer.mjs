#!/usr/bin/env node
/**
 * 用真实 Chrome 测量 v3 词库首次加载/首次查询的网络传输量。
 * 用法: BASE_URL=http://127.0.0.1:4173/ node scripts/measure-transfer.mjs
 */
import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const WORDS = ['梦想', '孤独', '自由', '天空', '眼泪', '心跳', '夏天', '玫瑰', '行', '人工智能', '创造'];
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].filter(Boolean).find((p) => existsSync(p));
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });

async function resourceSnapshot() {
  return page.evaluate(() => performance.getEntriesByType('resource').map((r) => ({
    url: r.name,
    transfer: r.transferSize || 0,
    encoded: r.encodedBodySize || 0,
    decoded: r.decodedBodySize || 0,
  })));
}

try {
  await page.goto(BASE_URL, { waitUntil: 'load', timeout: 30000 });
  await page.waitForSelector('#source');
  await new Promise((r) => setTimeout(r, 500));
  const pageLoadResources = await resourceSnapshot();
  const pageLoadDictBytes = pageLoadResources.filter((r) => r.url.includes('/dict_v3/')).reduce((s, r) => s + r.transfer, 0);
  const pageLoadTotal = pageLoadResources.reduce((s, r) => s + r.transfer, 0);

  let lastUrls = new Set(pageLoadResources.map((r) => r.url));
  const perQuery = [];
  let cumulativeDict = 0;
  for (const word of WORDS) {
    await page.evaluate(({ word, modeValue }) => {
      const btn = document.querySelector(`#loosenessSelector .segment-btn[data-value="${modeValue}"]`);
      btn?.click();
      const src = document.getElementById('source');
      src.value = word;
      src.dispatchEvent(new Event('input', { bubbles: true }));
    }, { word, modeValue: '0' });
    await new Promise((r) => setTimeout(r, 320));
    await page.evaluate(() => document.getElementById('go').click());
    await page.waitForFunction(() => {
      const go = document.getElementById('go');
      const st = document.getElementById('queryStatus');
      const hidden = !st || !st.textContent.trim() || st.style.display === 'none';
      return go && !go.classList.contains('loading') && hidden && (window.dictLoaded === true || (document.getElementById('dictWarning')?.textContent || '').includes('词库已就绪'));
    }, { timeout: 60000 });
    const res = await resourceSnapshot();
    const fresh = res.filter((r) => !lastUrls.has(r.url) && r.url.includes('/dict_v3/'));
    lastUrls = new Set(res.map((r) => r.url));
    const bytes = fresh.reduce((s, r) => s + r.transfer, 0);
    cumulativeDict += bytes;
    perQuery.push({ word, bytes, files: fresh.map((r) => r.url.split('/').pop()) });
  }
  const total = await resourceSnapshot();
  const totalTransfer = total.reduce((s, r) => s + r.transfer, 0);
  const dictFiles = total.filter((r) => r.url.includes('/dict_v3/'));
  console.log(JSON.stringify({
    pageLoadTotalBytes: pageLoadTotal,
    pageLoadDictBytes,
    firstQueryBytes: perQuery[0].bytes,
    firstQueryFiles: perQuery[0].files,
    strict10QueriesNewDictBytes: cumulativeDict,
    maxSingleQueryDictBytes: Math.max(...perQuery.map((q) => q.bytes)),
    perQuery,
    pageLoadPlusStrictQueriesBytes: totalTransfer,
    dictFilesRequested: dictFiles.length,
    errors,
  }, null, 2));
  if (errors.length) process.exit(1);
} finally {
  await browser.close();
}
