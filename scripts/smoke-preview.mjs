#!/usr/bin/env node
/**
 * 构建产物冒烟验证（本地预览服务器 + 系统 Chrome）。
 * 用法: BASE_URL=http://127.0.0.1:4173/ node scripts/smoke-preview.mjs
 */
import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:4173/';
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean);
const executablePath = CHROME_CANDIDATES.find((p) => existsSync(p));
if (!executablePath) throw new Error('找不到 Chrome/Edge 可执行文件，请设置 CHROME_PATH');

const browser = await puppeteer.launch({
  executablePath,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});
const page = await browser.newPage();
const errors = [];
page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(`console.error: ${msg.text()}`);
});
page.on('requestfailed', (req) => errors.push(`requestfailed: ${req.url()} ${req.failure()?.errorText}`));

try {
  await page.goto(BASE_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
  await page.waitForSelector('#source', { timeout: 15000 });

  const iconInfo = await page.evaluate(() => {
    const icons = [...document.querySelectorAll('fr-icon')];
    return {
      count: icons.length,
      withSvg: icons.filter((el) => el.shadowRoot?.querySelector('svg path')).length,
    };
  });
  console.log('icons:', JSON.stringify(iconInfo));

  await page.type('#source', '梦想');
  await page.click('#go');
  await page.waitForFunction(() => {
    const out = document.querySelectorAll('#output span');
    const notice = document.querySelector('#output .notice, #output .empty-state, #output .error');
    return out.length > 0 || Boolean(notice) || (document.getElementById('dictLoadStatus')?.textContent || '').includes('失败');
  }, { timeout: 90000 });

  const result = await page.evaluate(() => ({
    dictLoaded: window.dictLoaded === true,
    dictStatus: document.getElementById('dictLoadStatus')?.textContent || '',
    resultCount: document.querySelectorAll('#output span').length,
    firstResults: [...document.querySelectorAll('#output span')].slice(0, 8).map((el) => el.textContent.trim()),
    outputText: (document.getElementById('output')?.textContent || '').slice(0, 200),
    mobileFilters: document.querySelectorAll('#mobileResultFilters button').length,
  }));
  console.log('query result:', JSON.stringify(result));
  if (!result.dictLoaded) throw new Error('词库未加载');
  if (result.resultCount === 0) throw new Error('查询没有返回结果: ' + result.outputText);

  // 点击链：打开帮助 -> 关闭
  await page.click('#helpTriggerBtn');
  await page.waitForFunction(() => document.getElementById('helpModalOverlay')?.classList.contains('active'));
  await page.click('#helpCloseBtn');
  await page.waitForFunction(() => !document.getElementById('helpModalOverlay')?.classList.contains('active'));
  // AI 设置打开 -> 关闭
  await page.click('#openAiSettings');
  await page.waitForFunction(() => document.getElementById('aiSettingsModal')?.classList.contains('active'));
  await page.click('#closeAiSettings');
  await page.waitForFunction(() => !document.getElementById('aiSettingsModal')?.classList.contains('active'));
  console.log('modal click chain: ok');

  // 模式切换：中等 / 押尾字
  const modes = await page.evaluate(async () => {
    const res = {};
    for (const value of ['0.5', '1']) {
      const btn = document.querySelector(`#loosenessSelector .segment-btn[data-value="${value}"]`);
      btn.click();
      await new Promise((r) => setTimeout(r, 400));
      res[value] = document.querySelectorAll('#output span').length;
    }
    return res;
  });
  console.log('mode switch result counts:', JSON.stringify(modes));

  // 自定义词库页
  await page.goto(new URL('custom.html', BASE_URL).href, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#save');
  const customInfo = await page.evaluate(() => ({
    title: document.title,
    hasList: Boolean(document.getElementById('current')),
    emptyHint: document.getElementById('current')?.textContent?.trim() || '',
    status: document.getElementById('status')?.textContent || '',
  }));
  console.log('custom page:', JSON.stringify(customInfo));

  console.log('errors:', JSON.stringify(errors));
  if (errors.length) throw new Error('浏览器存在错误，见上');
  console.log('SMOKE OK');
} finally {
  await browser.close();
}
