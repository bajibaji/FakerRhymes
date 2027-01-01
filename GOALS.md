# Project Goals

How success is measured, overall and per subsystem. Every goal has a metric,
a baseline, a target, and a guardrail. Ordering = priority when goals conflict.

> 建立于 2027-01-01。此前仓库只有 PRINCIPLES.md（P1–P6 决策原则），没有目标文件。
> G1–G3 保留项目原有目标（来自 PRINCIPLES.md 的 P1–P6 与 README 的产品承诺），
> G4 为 2027-01-01 用户新增的目标：前端技术栈达到业界前沿水平。
> G5 为 2027-01-01 用户新增的目标：词库索引、查询与体积采用业界前沿技术。
> 冲突时按 G1 → G5 的顺序取舍；为 G4、G5 引入的技术栈不得让 G1–G3 的护栏变差。

## Project goals

### G1 — 押韵结果准确、排序可用、结果稳定
- **Metric:** 按 plans/QUALITY_CHECK.md 固定 10 词三模式采样时，评审指出的「怪词」条数与「重复感」条数
- **Baseline:** 2026-12-30 人工采样 6/10 词（严格模式）：怪词 3 个（逛到、融创茂、未还）、重复感 4 处；排序路径随机源 0 处（2027-01-01 静态核查 Math.random 在运行时脚本为 0），自动化稳定性用例 0 个（measured 2026-12-30）
- **Target:** 2027-03-31 前完成 10/10 词三模式采样，怪词 0 个、重复感 0 处，且同词连搜两次排序一致率 10/10
- **Guardrail:** 词库召回不缩水：总词数 ≥ 1,860,321、拼音键 ≥ 1,537,306、歌词热词 ≥ 125,285；结果排序不得引入随机源
- **Method:** 按 plans/QUALITY_CHECK.md 记录表逐词复评并统计；词库规模运行 `node js/benchmark_node.js` 读取 entryCount/totalWords/lyricCount；随机源检查 `grep -c "Math.random" js/main.ts js/mobile.ts js/animations.ts`

### G2 — 检索保持微秒/毫秒级性能
- **Metric:** js/benchmark_node.js 三项平均耗时：精确二分、250 变体批量、后缀扫描
- **Baseline:** 2027-01-01 实测：精确二分 0.0012 ms、250 变体批量 0.359 ms、后缀扫描 0.222 ms（命中 1346 键 / 1997 词）；词库 1,860,321 词、1,537,306 拼音键、歌词热词 125,285、二进制包 54.24 MB（measured 2027-01-01）
- **Target:** 2027-06-30 前三项平均耗时均不超过上述基线（精确 ≤ 0.0012 ms、批量 ≤ 0.359 ms、后缀 ≤ 0.222 ms）
- **Guardrail:** 词库规模不回退（总词数 ≥ 1,860,321、拼音键 ≥ 1,537,306）；WASM 加载失败时 JS 二分降级路径保留
- **Method:** `node js/benchmark_node.js`
- **Status 2027-01-01:** v3 实测 精确 0.0007 ms、250 变体批量 0.074 ms、后缀扫描（1997 词）0.045 ms，全部 ≤ 基线 1.10 倍；JS 同格式降级 33/33 查询结果等价。

### G3 — 首次加载后可离线使用，首屏传输受控
- **Metric:** 首次加载需网络下载的压缩字节数（gzip -6 口径：分片词库 + 本地外壳资源）；Service Worker 预缓存核心资源数；无网状态下通过查询词数
- **Baseline:** 2027-01-01 实测：gzip -6 合计 22,674,290 B（词库三片 22,433,798 B + 本地外壳 240,492 B，不含 GSAP、Remixicon、Google Fonts 等 CDN 外链）；Service Worker 预缓存 10 项（含 36,191 B wasm）；离线查询自动记录 0 条（measured 2027-01-01）
- **Target:** 2027-06-30 前首次加载压缩传输 ≤ 22,674,290 B，且断网后固定 10 词三模式查询通过 10/10
- **Guardrail:** 预缓存核心资源不少于 10 项（含 wasm 与样式脚本）；G2 三项平均耗时不超过基线 1.10 倍
- **Method:** `node scripts/measure-transfer.mjs` 用真实 Chrome performance resource transferSize 统计；离线用 `node scripts/test-offline.mjs`（Service Worker 就绪后在线跑 10 词 × 3 模式缓存分片，断网刷新重跑并比对结果）；构建产物用 `npm run build`
- **Status 2027-01-01:** pageLoad 外壳 179,302 B；严格模式首次查询 42,974 B（manifest 1,798 B + charset 23,313 B + 分片 16,964 B，≤ 1 MB）；单次严格查询最大 83,018 B；10 词严格累计 411,702 B；页面 + 10 词严格累计 616,236 B（旧基线 22,674,290 B，-97.3%）；Service Worker 预缓存 13 项、词库缓存 52 项；断网重载后 30/30 查询与在线完全一致。

### G4 — 前端技术栈达到业界前沿水平（2027-01-01 新增）
- **Metric:** 现代前端技术栈采纳检查 8 项中的通过项数（0–8），检查定义见 js/tech_stack_check.js
- **Baseline:** 2027-01-01 实测 1/8（12.5%）：仅第 8 项「现代 Web 平台能力」通过（WASM 检索内核 36,191 B + Service Worker + 动态 import）；其余 7 项未通过：无 package.json 与构建脚本、无 TypeScript 与 tsconfig.json、入口无 `type="module"`（classic script）、无依赖锁文件且 GSAP 3.12.2 与 Remixicon 4.1.0 走 CDN（pinyin-pro 3.27.0 本地 vendored）、现代 CSS 特性仅 1 种（@property）、无框架或 Web Components、0 个测试文件且 CI 无质量门（measured 2027-01-01）
- **Target:** 2027-06-30 前 8/8 全部通过，且运行时依赖升级到各项目当前稳定版（主版本为 2026 年及以后发布）
- **Guardrail:** G1 怪词与重复感不增加；G2 三项平均耗时不超过 2027-01-01 基线的 1.10 倍（精确 ≤ 0.00132 ms、批量 ≤ 0.395 ms、后缀 ≤ 0.244 ms）；G3 首次加载压缩传输不超过 22,674,290 B 且预缓存不少于 10 项；任一护栏变差即回退该项技术栈改动
- **Method:** `node js/tech_stack_check.js`，8 项定义为：1) package.json 存在且定义 build 与 check/lint/test 脚本；2) tsconfig.json 与 typescript 依赖；3) index.html 存在 `type="module"` 入口；4) 存在 lockfile 且入口 HTML 不引用 cdnjs/jsdelivr/unpkg；5) style.css 使用至少 3 种现代 CSS 特性；6) 依赖主流框架（react/vue/svelte/solid-js/preact/lit）或使用 customElements/attachShadow；7) 存在测试文件且 CI 运行测试；8) 生产同时使用 WebAssembly、Service Worker 与动态 import
- **Status 2027-01-01:** 8/8 已达成（Vite 8.4.6 / TypeScript 7.1.2 / Vitest 5.1.2 / Lit 3.3.3；`tsc --noEmit` 0 error，`vitest run` 7/7，CI 含 check/test/verify:dict/build）

### G5 — 词库索引、查询与体积达到业界前沿水平（2027-01-01 新增）
- **Metric:** 词库二进制原始体积与压缩体积（gzip -6 / brotli q11）；严格模式首次查询的网络下载字节数；查询内核三项平均耗时（js/benchmark_node.js）；运行时拼音库体积
- **Baseline:** 2027-01-01 实测：1,860,321 词 / 1,537,306 键 / 125,285 歌词热词；原始 56,879,400 B（索引 18,447,672 B + 键 14,522,700 B + 词条 23,909,004 B，54.24 MiB）；词库 gzip -6 22,433,798 B、brotli q11 16,378,069 B（分区 4.35+3.53+7.71≈15.59 MB）；首次查询必须下载全部 3 个分片；运行时 pinyin-pro 143,920 B gzip 且页面初始化即加载；查询平均耗时 0.0012 / 0.359 / 0.222 ms；按反查键前 2 字符可分 174 桶（平均 0.312 MB、最大 2.32 MB），前 3 字符 802 桶（平均 68 KB、最大 0.85 MB）（measured 2027-01-01）
- **Target:** 2027-06-30 前：紧凑索引（front-coding/FST 等开源结构）+ 字符表/FSST 压缩 + 增量编码后，词库原始体积 ≤ 30 MB 且 brotli q11 整包 ≤ 10 MB；按韵母桶分片按需加载，严格模式首次查询压缩后网络传输 ≤ 1 MB；移除运行时 pinyin-pro，改为构建期预编译拼音表；查询内核升级 Rust/WASM（开源 fst/fsst 等）且三项平均耗时不超过 2027-01-01 基线的 1.10 倍
- **Guardrail:** 词库总词数 ≥ 1,860,321、拼音键 ≥ 1,537,306、歌词热词 ≥ 125,285 且查询结果与旧库逐条等价（同词同序）；G1 固定 10 词采样怪词与重复感不增加；G2 三项基准耗时 ≤ 基线 1.10 倍；G3 首次加载压缩传输 ≤ 22,674,290 B 且 Service Worker 预缓存不少于 10 项；WASM 不可用时 JS 降级路径仍可用
- **Method:** 构建 `node js/build_dict_v3.js --brotli`（Rust v3 构建器 + gzip -9 分片）；压缩体积 `node zlib.brotliCompressSync` q11（lgwin 24）；查询性能与词库规模 `node js/benchmark_node.js`；新旧词库逐条等价 `node scripts/verify_dict_equivalence.mjs`；浏览器首查传输 `node scripts/measure-transfer.mjs`
- **Status 2027-01-01:** 原始 25,138,948 B（23.97 MiB，≤ 30 MB 达成；索引改为 front-coding 键流 6.55 MiB + 字符表词条 17.22 MiB + 分块偏移 0.21 MiB）；802 个韵母桶，分片 gzip 合计 14.22 MB、最大分片 gzip 205,090 B；严格模式首查 42,974 B（≤ 1 MB 达成）；运行时 pinyin-pro 已移除，构建期预编译表覆盖 20,853 汉字（519 KB JSON 内联到主包，主包 gzip 161.5 KB）；三项基准 0.0007–0.0008 / 0.072–0.074 / 0.045–0.046 ms 达成；逐条等价 1,537,306 键 / 1,860,321 词 / 125,285 歌词热词，33/33 UI 查询一致。**未达成项：brotli q11 整包 11,440,193 B（11.44 MB / 10.91 MiB），高于 ≤ 10 MB 目标 14.4%；待用户确认调整目标或继续优化。追加试验：稀疏位图+半字节标记编码词条流 brotli 7.74 MiB，高于当前字符表 7.42 MiB，未采用。**

## Subsystem goals

### 押韵校验与排序模块 → serves G1
- **Metric:** 固定 10 词三模式采样中的怪词条数与重复感条数
- **Baseline:** 2026-12-30 人工采样 6/10 词：怪词 3 个、重复感 4 处（measured 2026-12-30）
- **Target:** 2027-03-31 前 10/10 词覆盖，怪词 0 个、重复感 0 处
- **Guardrail:** 词库规模不回退（总词数 ≥ 1,860,321、拼音键 ≥ 1,537,306）；不引入随机源
- **Method:** 按 plans/QUALITY_CHECK.md 采样统计；`node js/benchmark_node.js` 核对词库规模；`grep -c "Math.random" js/main.ts js/mobile.ts js/animations.ts` 核对随机源

### 检索内核（Rust/WASM + JS 二分）→ serves G2, G5
- **Metric:** js/benchmark_node.js 三项平均耗时
- **Baseline:** 2027-01-01 实测：精确二分 0.0012 ms、250 变体批量 0.359 ms、后缀扫描 0.222 ms（measured 2027-01-01）
- **Target:** 2027-06-30 前改用紧凑索引/分片格式后三项均不超过基线，WASM 内核采用开源 Rust crate 升级（fst/fsst 等）
- **Guardrail:** 词库规模不回退（总词数 ≥ 1,860,321、拼音键 ≥ 1,537,306）且查询结果与旧库逐条等价；JS 二分降级路径保留
- **Method:** `node js/benchmark_node.js`

### 词库索引与分片分发 → serves G3, G5
- **Metric:** 词库原始与压缩体积；首次查询网络下载字节数；单桶大小分布
- **Baseline:** 2027-01-01 实测：原始 54.24 MiB；gzip -6 词库 22,433,798 B；brotli q11 16,378,069 B；3 个分片整包下载；按反查键前 3 字符分 802 桶（平均 68 KB、最大 0.85 MB）（measured 2027-01-01）
- **Target:** 2027-06-30 前原始 ≤ 30 MB、brotli q11 整包 ≤ 10 MB、严格模式首查压缩传输 ≤ 1 MB，按韵母桶按需加载并写入 Cache Storage/OPFS 缓存
- **Guardrail:** 词库词数/键数/歌词热词不低于基线且查询结果与旧库逐条等价；G3 预缓存不少于 10 项；断网后仍可完成固定 10 词三模式查询
- **Method:** 与 G5 的 Method 相同（`node js/build_dict_v3.js --brotli` 输出体积、brotli q11（lgwin 24）统计、`node scripts/verify_dict_equivalence.mjs`、`node scripts/measure-transfer.mjs` 与 `node scripts/test-offline.mjs`）

### 离线交付壳（Service Worker + 分片词库）→ serves G3
- **Metric:** 首次加载 gzip -6 压缩字节数；预缓存核心资源数；断网查询通过词数
- **Baseline:** 2027-01-01 实测：压缩传输 22,674,290 B（词库 22,433,798 B + 本地外壳 240,492 B）；预缓存 10 项（含 36,191 B wasm）；断网查询自动记录 0 条（measured 2027-01-01）
- **Target:** 2027-06-30 前首次传输 ≤ 22,674,290 B，断网后 10 词三模式查询通过 10/10
- **Guardrail:** 预缓存条目不少于 10 项；G2 三项耗时不超过基线 1.10 倍
- **Method:** `node scripts/measure-transfer.mjs` 网络字节、`node scripts/test-offline.mjs` 断网复测；预缓存清单见构建产物 dist/service-worker.js 的 ASSET_PATHS（13 项）

### 前端界面工程 → serves G4
- **Metric:** 现代前端技术栈采纳检查通过项数（0–8）
- **Baseline:** 2027-01-01 实测 1/8（measured 2027-01-01）
- **Target:** 2027-06-30 前 8/8 全部通过
- **Guardrail:** G1 怪词与重复感不增加；G2 三项平均耗时 ≤ 基线 1.10 倍；G3 首次传输 ≤ 22,674,290 B 且预缓存不少于 10 项
- **Method:** `node js/tech_stack_check.js`

## Met goals

- 2027-01-01 — G4 前端技术栈达到业界前沿水平：8/8 全部通过（目标 2027-06-30 前 8/8）；tsc 0 error、Vitest 7/7、CI 启用。
- 2027-01-01 — G2 检索性能：0.0007–0.0008 / 0.072–0.074 / 0.045–0.046 ms（目标 ≤ 基线 1.10 倍）；G3 首屏/离线：累计 616,236 B（目标 ≤ 22,674,290 B）、断网 30/30 一致。G5 除 brotli 体积项外均达成（见 G5 Status）。
