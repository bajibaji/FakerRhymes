#!/usr/bin/env node
/**
 * 从 remixicon 包按需提取图标 SVG，生成 js/icons.ts。
 * 运行: node scripts/generate-icons.mjs
 * 新增图标时把名称加到 ICON_NAMES 后重新生成。
 */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ICON_NAMES = [
  'sparkling-line',
  'robot-2-line',
  'loader-4-line',
  'lightbulb-flash-line',
  'time-line',
  'settings-4-line',
  'settings-3-line',
  'restart-line',
  'question-mark',
  'mic-line',
  'information-line',
  'file-list-3-line',
  'error-warning-fill',
  'delete-bin-line',
  'computer-line',
  'close-line',
  'checkbox-circle-fill',
  'check-line',
  'book-open-line',
];

const ICON_ROOT = 'node_modules/remixicon/icons';

function findSvg(dir, name) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      const hit = findSvg(full, name);
      if (hit) return hit;
    } else if (entry.name === `${name}.svg`) {
      return full;
    }
  }
  return null;
}

const entries = ICON_NAMES.map((name) => {
  const file = findSvg(ICON_ROOT, name);
  if (!file) throw new Error(`remixicon 中找不到图标: ${name}`);
  const svg = readFileSync(file, 'utf8');
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>[\s\S]*$/, '').trim();
  if (!inner) throw new Error(`图标 ${name} 内容为空`);
  return [name, inner];
});

const body = entries
  .map(([name, inner]) => `  '${name}': ${JSON.stringify(inner)},`)
  .join('\n');

const output = `// 由 scripts/generate-icons.mjs 自动生成，请勿手改。\n// 图标来源: remixicon (MIT)，仅内联本项目用到的图标，不再加载整套图标字体。\nexport const ICONS = {\n${body}\n} as const;\n\nexport type IconName = keyof typeof ICONS;\n`;

writeFileSync('js/icons.ts', output, 'utf8');
console.log(`已生成 js/icons.ts，共 ${entries.length} 个图标`);
