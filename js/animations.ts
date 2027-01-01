/**
 * 界面动效：基于 Web Animations API + CSS，不依赖第三方动画库。
 * 行为与原 GSAP 版本保持一致：移动端/减少动态模式降级，仅精细指针启用按钮缩放。
 */

const isMobileOrCoarse = () =>
  window.matchMedia?.('(max-width: 768px), (pointer: coarse)').matches ?? false;
const prefersReducedMotion = () =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
const isFinePointer = () =>
  window.matchMedia?.('(hover: hover) and (pointer: fine)').matches ?? false;

// 与 GSAP 常用缓动近似：power3.out / back.out(1.7) / elastic.out(1, 0.3)
const EASE_POWER3_OUT = 'cubic-bezier(0.215, 0.61, 0.355, 1)';
const EASE_BACK_OUT = 'cubic-bezier(0.34, 1.56, 0.64, 1)';
const EASE_ELASTIC_OUT = 'cubic-bezier(0.22, 1.45, 0.36, 1)';

/** 播放一次性入场动画；结束后取消动画以恢复元素基础样式（对应 GSAP clearProps）。 */
function playOnce(el: Element, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
  const animation = el.animate(keyframes, { ...options, fill: 'backwards' });
  animation.finished.then(() => animation.cancel()).catch(() => {});
  return animation;
}

// =========================================
// 1. 背景漂浮动画 (Blobs Floating)
// =========================================
function initBackgroundBlobs() {
  if (isMobileOrCoarse() || prefersReducedMotion()) return;
  const defs: Array<{ selector: string; keyframes: Keyframe[]; duration: number; delay: number }> = [
    {
      selector: '.blob-1',
      keyframes: [{ transform: 'translate(0%, 0%)' }, { transform: 'translate(20%, 15%)' }],
      duration: 8000,
      delay: 0,
    },
    {
      selector: '.blob-2',
      keyframes: [{ transform: 'translate(0%, 0%)' }, { transform: 'translate(-15%, -20%)' }],
      duration: 10000,
      delay: 500,
    },
    {
      selector: '.blob-3',
      keyframes: [
        { transform: 'translate(0%, 0%) scale(1)' },
        { transform: 'translate(10%, -10%) scale(1.15)' },
      ],
      duration: 12000,
      delay: 1000,
    },
  ];
  for (const def of defs) {
    const el = document.querySelector(def.selector);
    if (!el) continue;
    el.animate(def.keyframes, {
      duration: def.duration,
      delay: def.delay,
      iterations: Infinity,
      direction: 'alternate',
      easing: 'ease-in-out',
    });
  }
}

// =========================================
// 2. 页面与面板入场动画 (Entrance Transitions)
// =========================================
let entranceRun = false;
function startMainAnimations() {
  if (entranceRun || isMobileOrCoarse() || prefersReducedMotion()) return;
  entranceRun = true;

  const shell = document.querySelector('.shell');
  if (shell) {
    playOnce(shell, [
      { opacity: 0, transform: 'translateY(25px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 1000, easing: EASE_POWER3_OUT });
  }
  const h1 = document.querySelector('header h1');
  if (h1) {
    playOnce(h1, [
      { opacity: 0, transform: 'translateY(15px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 600, delay: 300, easing: EASE_POWER3_OUT });
  }
  const subtitle = document.querySelector('header .subtitle');
  if (subtitle) {
    playOnce(subtitle, [
      { opacity: 0, transform: 'translateY(10px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 600, delay: 400, easing: EASE_POWER3_OUT });
  }
  document.querySelectorAll('.panel').forEach((panel, index) => {
    playOnce(panel, [
      { opacity: 0, transform: 'translateY(20px)' },
      { opacity: 1, transform: 'translateY(0)' },
    ], { duration: 600, delay: 500 + index * 100, easing: EASE_POWER3_OUT });
  });
}

// =========================================
// 3. 按钮与选项卡交互微动 (Micro-interactions)
// =========================================
const scaleAnimations = new WeakMap<Element, Animation>();

function animateScale(el: Element, scale: number, duration: number, easing: string) {
  const computed = getComputedStyle(el).transform;
  scaleAnimations.get(el)?.cancel();
  const from = computed && computed !== 'none' ? computed : 'scale(1)';
  const animation = el.animate(
    [{ transform: from }, { transform: `scale(${scale})` }],
    { duration, easing, fill: 'forwards' },
  );
  scaleAnimations.set(el, animation);
}

function initInteractiveAnimations() {
  // React Bits SpotlightCard：仅精细指针设备启用，避免触屏 pointermove 频繁重绘
  if (isFinePointer() && !prefersReducedMotion()) {
    document.querySelectorAll('.spotlight-surface').forEach((surface) => {
      surface.addEventListener('pointermove', (event) => {
        const pointer = event as PointerEvent;
        const rect = surface.getBoundingClientRect();
        surface.style.setProperty('--spotlight-x', `${pointer.clientX - rect.left}px`);
        surface.style.setProperty('--spotlight-y', `${pointer.clientY - rect.top}px`);
      }, { passive: true });
      surface.addEventListener('pointerleave', () => {
        surface.style.removeProperty('--spotlight-x');
        surface.style.removeProperty('--spotlight-y');
      }, { passive: true });
    });
  }

  // 按钮弹性缩放只给鼠标设备，触屏不做缩放
  if (!isFinePointer() || prefersReducedMotion()) return;

  const INTERACTIVE_SELECTOR = '.btn, .segment-btn, .help-btn, .clear-btn';
  const findInteractive = (target: EventTarget | null): Element | null => {
    if (!(target instanceof Element)) return null;
    return target.closest(INTERACTIVE_SELECTOR);
  };

  document.addEventListener('mouseenter', (e) => {
    const btn = findInteractive(e.target);
    if (!btn) return;
    animateScale(btn, 1.05, 300, EASE_BACK_OUT);
  }, true);

  document.addEventListener('mouseleave', (e) => {
    const btn = findInteractive(e.target);
    if (!btn) return;
    animateScale(btn, 1, 300, EASE_POWER3_OUT);
  }, true);

  document.addEventListener('mousedown', (e) => {
    const btn = findInteractive(e.target);
    if (!btn) return;
    animateScale(btn, 0.94, 100, EASE_POWER3_OUT);
  }, true);

  document.addEventListener('mouseup', (e) => {
    const btn = findInteractive(e.target);
    if (!btn) return;
    animateScale(btn, 1.05, 400, EASE_ELASTIC_OUT);
  }, true);
}

// =========================================
// 4. 结果展示弹性气泡动画 (Elastic Stagger)
// =========================================
function triggerResultAnimation(isIncremental = false) {
  const output = document.getElementById('output');
  const panel = document.getElementById('resultsPanel');
  if (!output || !panel) return;
  const lightweight = isMobileOrCoarse() || prefersReducedMotion();

  // 1. 视角平滑滚动（首次生成结果时触发，不锁定增量视角）
  if (!isIncremental) {
    setTimeout(() => {
      const rect = panel.getBoundingClientRect();
      window.scrollTo({
        top: rect.top + window.pageYOffset - 30,
        behavior: lightweight ? 'auto' : 'smooth',
      });
    }, 150);
  }

  const matchedList = document.getElementById('matchedResultsList');

  // 手机端 / 减少动态：不做逐词模糊和位移动画，直接显示结果，只有整体淡入
  if (lightweight) {
    if (output.firstChild) {
      const anim = output.animate([{ opacity: 0.35 }, { opacity: 1 }], {
        duration: 200,
        easing: EASE_POWER3_OUT,
      });
      anim.finished.then(() => anim.cancel()).catch(() => {});
    }
    return;
  }

  // 2. 气泡词汇卡片弹性 Stagger 渐现
  const spans = Array.from(output.querySelectorAll('span')).filter((el) => el.dataset.shown !== 'true');
  if (spans.length === 0) return;

  spans.forEach((el) => {
    el.style.display = 'inline-block';
    el.dataset.shown = 'true';
  });

  const each = Math.max(0.005, Math.min(0.03, 0.4 / spans.length)) * 1000;
  spans.forEach((el, index) => {
    const anim = el.animate([
      { opacity: 0, transform: 'translateY(15px) scale(0.8)', filter: 'blur(3px)' },
      { opacity: 1, transform: 'translateY(0) scale(1)', filter: 'blur(0px)' },
    ], {
      duration: 400,
      delay: index * each,
      easing: EASE_BACK_OUT,
      fill: 'backwards',
    });
    anim.finished.then(() => anim.cancel()).catch(() => {});
  });

  // 3. 气泡“更多匹配结果”动画
  if (matchedList) {
    const items = Array.from(matchedList.querySelectorAll('.match-item')).filter((el) => el.dataset.shown !== 'true');
    if (items.length > 0) {
      items.forEach((el) => {
        el.style.display = 'inline-block';
        el.dataset.shown = 'true';
      });
      items.forEach((el, index) => {
        const anim = el.animate([
          { opacity: 0, transform: 'translateY(12px) scale(0.85)' },
          { opacity: 1, transform: 'translateY(0) scale(1)' },
        ], {
          duration: 350,
          delay: index * 3,
          easing: EASE_BACK_OUT,
          fill: 'backwards',
        });
        anim.finished.then(() => anim.cancel()).catch(() => {});
      });
    }
  }
}

// 停止并清理正在运行的动画
function stopAllRhymeAnimations() {
  const output = document.getElementById('output');
  output?.getAnimations({ subtree: true }).forEach((animation) => animation.cancel());
  const matchedList = document.getElementById('matchedResultsList');
  matchedList?.getAnimations({ subtree: true }).forEach((animation) => animation.cancel());
}

// 暴露全局 API
window.triggerResultAnimation = triggerResultAnimation;
window.stopAllRhymeAnimations = stopAllRhymeAnimations;
window.startMainAnimations = startMainAnimations;

// 初始化
document.addEventListener('DOMContentLoaded', () => {
  initBackgroundBlobs();
  initInteractiveAnimations();
});
