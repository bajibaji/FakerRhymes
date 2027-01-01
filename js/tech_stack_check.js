#!/usr/bin/env node
'use strict';
/*
 * FakerRhymes 前端技术栈前沿度检查 —— GOALS.md G4 的测量方法。
 * 用法: node js/tech_stack_check.js
 * 输出 8 项检查的通过情况与总分 N/8；退出码 0 表示仅完成测量（不代表已达目标）。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const p = (rel) => path.join(ROOT, rel);
const exists = (rel) => fs.existsSync(p(rel));
const read = (rel) => fs.readFileSync(p(rel), 'utf8');
const readPkg = () => { try { return JSON.parse(read('package.json')); } catch { return null; } };

function listFiles(dir, out = []) {
  for (const entry of fs.readdirSync(p(dir), { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const rel = path.join(dir, entry.name).replace(/\\/g, '/');
    if (entry.isDirectory()) listFiles(rel, out);
    else out.push(rel);
  }
  return out;
}

const html = () => ['index.html', 'custom.html'].filter(exists).map(read).join('\n');
const allFiles = listFiles('.');

const checks = [
  ['依赖与构建清单：package.json 存在且定义 build 与 check/lint/test 脚本', () => {
    const pkg = readPkg();
    if (!pkg) return false;
    const s = pkg.scripts || {};
    return Boolean(s.build && (s.check || s.lint || s.test));
  }],
  ['类型系统：tsconfig.json 存在且声明 typescript 依赖', () => {
    const pkg = readPkg();
    if (!exists('tsconfig.json') || !pkg) return false;
    const deps = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) };
    return 'typescript' in deps;
  }],
  ['模块入口：index.html 存在 type="module" 的脚本', () => /<script[^>]*\btype=["']module["']/.test(html())],
  ['依赖锁定与去 CDN：存在 lockfile，且入口 HTML 不引用 cdnjs/jsdelivr/unpkg', () => {
    const lock = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'bun.lock', 'bun.lockb'].some(exists);
    const cdn = /(?:cdnjs\.cloudflare\.com|cdn\.jsdelivr\.net|unpkg\.com)/i.test(html());
    return lock && !cdn;
  }],
  ['现代 CSS：style.css 至少使用 3 种现代特性（@layer/@container/:has/oklch/color-mix/light-dark/text-wrap/subgrid/view-transition/@property/container-type）', () => {
    const css = read('css/style.css');
    const features = ['@layer', '@container', ':has(', 'oklch', 'color-mix', 'light-dark', 'text-wrap', 'subgrid', 'view-transition', '@property', 'container-type'];
    const present = features.filter((f) => css.includes(f));
    return present.length >= 3;
  }],
  ['组件化运行时：依赖主流框架（react/vue/svelte/solid-js/preact/lit）或使用 Web Components', () => {
    const pkg = readPkg();
    const deps = pkg ? { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) } : {};
    const frameworks = ['react', 'vue', 'svelte', 'solid-js', 'preact', 'lit'];
    if (frameworks.some((f) => f in deps)) return true;
    return /customElements\.define|attachShadow/.test(allFiles
      .filter((f) => /\.(js|mjs|ts|tsx|jsx)$/.test(f) && !f.startsWith('js/pkg/') && f !== 'js/tech_stack_check.js')
      .map((f) => read(f)).join('\n'));
  }],
  ['自动化质量门：存在 *.test.* / *.spec.* 测试文件，且 CI workflow 运行测试', () => {
    const tests = allFiles.filter((f) => /\.(test|spec)\.(js|mjs|cjs|ts|tsx|jsx)$/.test(f));
    let ciRunsTests = false;
    if (exists('.github/workflows')) {
      for (const f of fs.readdirSync(p('.github/workflows'))) {
        const y = read(path.join('.github/workflows', f));
        if (/npm (run )?test|pnpm (run )?test|node --test|vitest|playwright test|jest\b/.test(y)) ciRunsTests = true;
      }
    }
    return tests.length > 0 && ciRunsTests;
  }],
  ['现代 Web 平台能力：生产使用 WebAssembly、Service Worker 与动态 import', () => {
    const sources = ['js/main.ts', 'js/dictV3.ts'].filter(exists).map(read).join('\n');
    const sw = /serviceWorker\.register/.test(sources) && exists('service-worker.js');
    const wasm = exists('js/pkg/wasm_search_bg.wasm');
    const dynImport = /import\(/.test(sources);
    return sw && wasm && dynImport;
  }],
];

let passed = 0;
console.log('FakerRhymes 前端技术栈前沿度检查（GOALS.md G4）');
checks.forEach(([name, fn], i) => {
  let ok = false;
  let err = '';
  try { ok = Boolean(fn()); } catch (e) { err = ' — 检查出错: ' + e.message; }
  if (ok) passed++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${i + 1}. ${name}${err}`);
});
const pct = ((passed / checks.length) * 100).toFixed(1);
console.log(`\n采纳项数: ${passed}/${checks.length} (${pct}%)`);
