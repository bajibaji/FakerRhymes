import './animations';

/* 自定义词库管理页：原 custom.html 内联脚本迁移为模块，行为保持不变。 */
const STORAGE_KEY = 'CUSTOM_RHYME_BANK';
let memoryStore: string[] = [];

const status = (msg: string) => {
  const el = document.getElementById('status');
  if (el) el.textContent = msg;
  console.log('[custom]', msg);
};

const storageAvailable = () => {
  try {
    const t = '__TEST__';
    localStorage.setItem(t, '1');
    localStorage.removeItem(t);
    return true;
  } catch (e) {
    return false;
  }
};

const parseInput = (text: string) => {
  return text
    .replace(/[，,；;、\n\r\t]+/g, ' ')
    .split(' ')
    .map((s) => s.trim())
    .filter(Boolean);
};

const loadList = (): string[] => {
  if (!storageAvailable()) return [...memoryStore];
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return [];
    // 过滤掉无效词条（旧版本可能误存入的代码片段）
    const invalidPatterns = /^(\/\/|const|customBank|data\.js|追加到|中的|\[|\]|\{|\}|=|;|'|"|`)/;
    return arr.filter((w) => {
      if (!w || typeof w !== 'string') return false;
      const trimmed = w.trim();
      if (!trimmed) return false;
      if (invalidPatterns.test(trimmed)) return false;
      return true;
    });
  } catch (e) {
    status('读取 localStorage 失败，改用内存存储。');
    return [...memoryStore];
  }
};

const saveList = (list: string[]) => {
  const uniq = Array.from(new Set(list));
  if (!storageAvailable()) {
    memoryStore = uniq;
    status('当前环境不可写入 localStorage，已暂存于内存（刷新后会丢失）');
    return uniq;
  }
  localStorage.setItem(STORAGE_KEY, JSON.stringify(uniq));
  status('已写入 localStorage');
  return uniq;
};

const renderList = () => {
  console.log('开始渲染列表...');
  const box = document.getElementById('current');
  if (!box) {
    console.error('找不到渲染容器 #current');
    return;
  }
  const list = loadList();
  console.log('从存储加载到的词列表:', list);

  // 无论有没有词，都先清空之前的状态（包括“当前无自定义词”文字）
  box.innerHTML = '';

  if (!list || !list.length) {
    const emptyHint = document.createElement('div');
    emptyHint.className = 'empty-hint';
    emptyHint.textContent = '当前无自定义词';
    emptyHint.style.color = 'var(--muted)';
    emptyHint.style.fontSize = '14px';
    box.appendChild(emptyHint);
    return;
  }
  list.forEach((w) => {
    const span = document.createElement('span');
    span.className = 'pill';
    span.textContent = w;
    span.title = '点击删除此词';
    span.onclick = () => {
      if (confirm(`确定删除 "${w}" 吗？`)) {
        const newList = loadList().filter((item) => item !== w);
        saveList(newList);
        renderList();
      }
    };
    box.appendChild(span);
  });
};

function handleSave() {
  console.log('保存按钮被点击');
  const input = document.getElementById('input') as HTMLTextAreaElement | null;
  const text = input?.value ?? '';
  const parts = parseInput(text);
  if (!parts.length) {
    status('请输入至少一个词/字');
    return;
  }
  saveList(parts.concat(loadList()));
  if (input) input.value = '';
  renderList();
  alert('已保存 ' + parts.length + ' 个词到浏览器');
}

function handleClear() {
  const list = loadList();
  if (!list.length) {
    alert('当前无自定义词');
    return;
  }
  if (!confirm('确认清空自定义词库？')) return;
  if (storageAvailable()) localStorage.removeItem(STORAGE_KEY);
  memoryStore = [];
  renderList();
  status('已清空');
}

function fallbackExport(text: string, box: HTMLElement) {
  box.style.display = 'block';
  box.textContent = '无法自动访问剪切板，请手动复制以下内容：\n\n' + text;
  alert('无法自动写入剪切板，请手动复制下方区域文本。');
}

function handleExport() {
  const list = loadList();
  const box = document.getElementById('exportBox') as HTMLElement | null;
  if (!box) return;
  if (!list.length) {
    box.style.display = 'block';
    box.textContent = '当前无自定义词可导出。';
    alert('当前无自定义词可导出');
    return;
  }
  const exportText = list.join('\n');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(exportText).then(() => {
      box.style.display = 'block';
      box.textContent = '已复制到剪切板：' + list.join('、');
      alert('已导出 ' + list.length + ' 个词到剪切板');
    }).catch(() => {
      fallbackExport(exportText, box);
    });
  } else {
    fallbackExport(exportText, box);
  }
}

function handleImport() {
  const inputBox = document.getElementById('input') as HTMLTextAreaElement | null;
  if (!inputBox) return;
  if (navigator.clipboard && navigator.clipboard.readText) {
    navigator.clipboard.readText().then((clipText) => {
      if (clipText && clipText.trim()) {
        inputBox.value = clipText;
        inputBox.focus();
        alert('已粘贴到输入框，点击"保存到浏览器"确认');
      } else {
        alert('剪切板为空');
      }
    }).catch(() => {
      alert('读取剪切板失败，请手动将词语复制并粘贴到输入框。');
    });
  } else {
    alert('当前浏览器环境不支持读取剪切板，请手动粘贴词语到输入框。');
  }
}

const init = () => {
  try {
    console.log('开始初始化');
    document.getElementById('back')?.addEventListener('click', () => {
      location.href = 'index.html';
    });
    document.getElementById('save')?.addEventListener('click', handleSave);
    document.getElementById('export')?.addEventListener('click', handleExport);
    document.getElementById('import')?.addEventListener('click', handleImport);
    document.getElementById('clear')?.addEventListener('click', handleClear);
    renderList();
    status(storageAvailable() ? 'localStorage 可用，数据会持久保存于浏览器' : 'localStorage 不可用，将使用内存存储，刷新后会丢失');
    console.log('初始化完成');
  } catch (e) {
    alert('初始化失败，请查看控制台');
    console.error('初始化错误:', e);
  }
};

const safeInit = () => {
  requestAnimationFrame(() => {
    console.log('Safe Init 执行');
    init();
  });
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', safeInit);
} else {
  safeInit();
}

/* 入场动画（Web Animations API，替代原内联 GSAP 时间线；背景漂浮与按钮缩放任由 animations.ts 统一处理） */
const EASE_POWER3_OUT = 'cubic-bezier(0.215, 0.61, 0.355, 1)';

function playOnce(el: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
  const animation = el.animate(keyframes, { ...options, fill: 'backwards' });
  animation.finished.then(() => animation.cancel()).catch(() => {});
  return animation;
}

function startCustomEntrance() {
  const mobileOrReduced = (window.matchMedia?.('(max-width: 768px), (pointer: coarse)').matches ?? false)
    || (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
  if (mobileOrReduced) return;

  const shell = document.querySelector('.shell');
  if (shell) {
    playOnce(shell, [
      { opacity: 0, transform: 'translateY(25px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 1000, easing: EASE_POWER3_OUT });
  }
  const h1 = document.querySelector('h1');
  if (h1) {
    playOnce(h1, [
      { opacity: 0, transform: 'translateY(15px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 600, delay: 300, easing: EASE_POWER3_OUT });
  }
  const subtitle = document.querySelector('.subtitle');
  if (subtitle) {
    playOnce(subtitle, [
      { opacity: 0, transform: 'translateY(10px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 600, delay: 400, easing: EASE_POWER3_OUT });
  }

  // 时间线位置对齐原 GSAP 版本：按钮组 0.5s 起 stagger 0.1s，随后 bottom-actions、list-container 依次叠入
  const buttons = Array.from(document.querySelectorAll('.controls-stack .btn'));
  buttons.forEach((btn, index) => {
    playOnce(btn, [
      { opacity: 0, transform: 'translateY(20px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 500, delay: 500 + index * 100, easing: EASE_POWER3_OUT });
  });
  const buttonsEnd = buttons.length ? 500 + 500 + (buttons.length - 1) * 100 : 500;
  const bottomStart = buttonsEnd - 400;
  const bottomActions = document.querySelector('.bottom-actions');
  if (bottomActions) {
    playOnce(bottomActions, [
      { opacity: 0, transform: 'translateY(15px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 600, delay: bottomStart, easing: EASE_POWER3_OUT });
  }
  const listContainer = document.querySelector('.list-container');
  if (listContainer) {
    playOnce(listContainer, [
      { opacity: 0, transform: 'translateY(15px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 600, delay: bottomStart + 600 - 400, easing: EASE_POWER3_OUT });
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startCustomEntrance);
} else {
  startCustomEntrance();
}
