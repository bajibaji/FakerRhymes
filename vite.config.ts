import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

/**
 * 构建结束后把带哈希的产物清单注入 service-worker 模板，
 * 让 PWA 预缓存始终与本次构建的真实文件名一致。
 */
function serviceWorkerPlugin(): Plugin {
  return {
    name: 'fakerrhymes-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = Object.keys(bundle).filter((file) => file !== 'service-worker.js').sort();
      const digest = createHash('sha256');
      for (const file of files) {
        const item = bundle[file];
        digest.update(file);
        digest.update(item.type === 'chunk' ? item.code : Buffer.from(item.source as string | Uint8Array));
      }
      const precache = Array.from(new Set([
        './',
        './index.html',
        './custom.html',
        './manifest.json',
        './icon.svg',
        './dict_v3/manifest.json',
        './dict_v3/charset.bin',
        ...files.map((file) => `./${file}`),
      ]));
      const template = readFileSync(`${rootDir}/service-worker.js`, 'utf8');
      const source = template
        .replace('/* __PRECACHE_ASSETS__ */ null', () => JSON.stringify(precache, null, 2))
        .replace('/* __CACHE_VERSION__ */ "dev"', () => JSON.stringify(digest.digest('hex').slice(0, 12)));
      if (source === template) {
        throw new Error('service-worker.js 模板占位符缺失，无法注入预缓存清单');
      }
      this.emitFile({ type: 'asset', fileName: 'service-worker.js', source });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [serviceWorkerPlugin()],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    target: 'es2022',
    rollupOptions: {
      input: {
        main: `${rootDir}index.html`,
        custom: `${rootDir}custom.html`,
      },
    },
  },
  server: {
    port: 5173,
  },
  preview: {
    port: 4173,
    allowedHosts: ['faker.local'],
  },
});
