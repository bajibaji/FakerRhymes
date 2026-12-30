/* 移动端只补充高频操作，不改变原有视觉和文案体系。 */
(function () {
	'use strict';

	const initMobileUi = () => {
		const version = document.querySelector('meta[name="application-version"]')?.content;
		if (version) {
			document.title = `废壳韵脚生成器 v${version}`;
			document.querySelectorAll('[data-version-label]').forEach((label) => {
				label.textContent = `v${version} · 网页版`;
			});
		}
		const source = document.getElementById('source');
		const go = document.getElementById('go');
		if (!source || !go) return;

		document.querySelectorAll('[data-quick-word]').forEach((chip) => {
			chip.addEventListener('click', () => {
				source.value = chip.dataset.quickWord || '';
				source.dispatchEvent(new Event('input', { bubbles: true }));
				source.focus({ preventScroll: true });
				go.click();
			});
		});

		const originalModes = [...document.querySelectorAll('#loosenessSelector .segment-btn')];
		const structureButtons = [...document.querySelectorAll('#mobileStructureSelector [data-looseness]')];
		const resultFilterButtons = [...document.querySelectorAll('[data-result-filter]')];
		const rhymeHint = document.getElementById('mobileRhymeHint');
		const activeResultFilters = new Set();
		const setResultFilter = (button) => {
			const filter = button.dataset.resultFilter;
			if (!filter) return;
			const wasActive = activeResultFilters.has(filter);
			activeResultFilters.clear();
			resultFilterButtons.forEach((item) => {
				item.classList.remove('is-active');
				item.setAttribute('aria-pressed', 'false');
			});
			if (!wasActive) {
				activeResultFilters.add(filter);
				button.classList.add('is-active');
				button.setAttribute('aria-pressed', 'true');
			}
			integrateMoreResults();
		};
		const setMobileMode = (button) => {
			const value = String(button.dataset.looseness);
			if (button.dataset.preset) document.body.dataset.rhymePreset = button.dataset.preset;
			const original = originalModes.find((item) => item.dataset.value === value);
			if (original) original.click();
			structureButtons.forEach((item) => {
				const isActive = item === button;
				item.classList.toggle('is-active', isActive);
				item.setAttribute('aria-pressed', String(isActive));
			});
			if (rhymeHint) {
				const detail = button.querySelector('small')?.textContent || button.textContent.trim();
				rhymeHint.textContent = `${button.querySelector('b')?.textContent || button.textContent.trim()} · ${detail}`;
			}
		};
		structureButtons.forEach((button) => button.addEventListener('click', () => setMobileMode(button)));
		resultFilterButtons.forEach((button) => button.addEventListener('click', () => setResultFilter(button)));
		const isCompactViewport = window.matchMedia?.('(max-width: 768px), (pointer: coarse)').matches ?? false;
		if (structureButtons.length && isCompactViewport) {
			setMobileMode(structureButtons.find((item) => item.dataset.preset === 'strict') || structureButtons[0]);
		}

		// 移动端默认只显示同字数结果，筛选按钮按结果词长追加补充词条。
		const moreResults = document.querySelector('.more-results-section');
		const moreResultsBox = document.getElementById('matchedResults');
		const matchedResultsList = document.getElementById('matchedResultsList');
		const output = document.getElementById('output');
		const mobileResultFilters = document.getElementById('mobileResultFilters');
		const resultSummaryText = document.getElementById('resultSummaryText');
		const maxResultsPerTail = 2;
		let integratingResults = false;
		let normalizingOutput = false;
		const syncResultSummary = () => {
			if (!resultSummaryText) return;
			if (!activeResultFilters.size) {
				resultSummaryText.textContent = resultSummaryText.textContent.replace(/\s· 当前查看.+$/, '');
				return;
			}
			const label = activeResultFilters.has('two') ? '二字结果'
				: activeResultFilters.has('three') ? '三字结果' : '四字以上结果';
			const base = resultSummaryText.textContent.replace(/\s· 当前查看.+$/, '');
			resultSummaryText.textContent = `${base} · 当前查看${label}`;
		};
		const syncResultFilterVisibility = () => {
			if (!mobileResultFilters || !output) return;
			const hasResults = Boolean(output.querySelector('span'));
			mobileResultFilters.classList.toggle('has-results', hasResults);
			mobileResultFilters.setAttribute('aria-hidden', String(!hasResults));
		};
		const getTailKey = (text) => {
			const chars = Array.from(String(text || '').trim());
			return chars.length >= 2 ? chars.slice(-2).join('') : '';
		};
		const trimDuplicateTailResults = () => {
			if (!output || normalizingOutput) return;
			normalizingOutput = true;
			try {
				const tailCounts = new Map();
				[...output.querySelectorAll('span')].forEach((item) => {
					if (item.classList.contains('mobile-integrated-result')) return;
					const tail = getTailKey(item.textContent);
					if (!tail) {
						item.classList.remove('mobile-tail-hidden');
						return;
					}
					const count = tailCounts.get(tail) || 0;
					if (count >= maxResultsPerTail) {
						item.classList.add('mobile-tail-hidden');
						return;
					}
					tailCounts.set(tail, count + 1);
					item.classList.remove('mobile-tail-hidden');
				});
			} finally {
				normalizingOutput = false;
			}
		};
		const integrateMoreResults = () => {
			if (!output || !matchedResultsList) return;
			if (integratingResults) return;
			integratingResults = true;
			try {
				output.querySelectorAll('.mobile-integrated-result').forEach((item) => item.remove());
				trimDuplicateTailResults();
				const mainItems = [...output.querySelectorAll('span:not(.mobile-integrated-result)')];
				const matchesFilter = (length) => activeResultFilters.size === 0
					|| (activeResultFilters.has('two') && length === 2)
					|| (activeResultFilters.has('three') && length === 3)
					|| (activeResultFilters.has('more') && length >= 4);
				mainItems.forEach((item) => {
					const length = Array.from(item.textContent.trim()).length;
					item.classList.toggle('mobile-filter-hidden', !matchesFilter(length));
				});
				if (activeResultFilters.size === 0) return;
				const sourceItems = [...matchedResultsList.querySelectorAll('.match-item')];
				const items = sourceItems.filter((item) => {
					const length = Number(item.dataset.length || 0);
					return matchesFilter(length);
				});
				const seenText = new Set();
				const tailCounts = new Map();
				mainItems.filter((item) => !item.classList.contains('mobile-filter-hidden') && !item.classList.contains('mobile-tail-hidden')).forEach((item) => {
					const text = item.textContent.trim();
					if (!text) return;
					seenText.add(text);
					const tail = getTailKey(text);
					if (tail) tailCounts.set(tail, (tailCounts.get(tail) || 0) + 1);
				});
				items.forEach((item) => {
					const result = document.createElement('button');
					result.type = 'button';
					result.className = 'mobile-integrated-result';
					result.textContent = item.textContent.trim();
					if (!result.textContent || seenText.has(result.textContent)) return;
					const tail = getTailKey(result.textContent);
					if (tail && (tailCounts.get(tail) || 0) >= maxResultsPerTail) return;
					seenText.add(result.textContent);
					if (tail) tailCounts.set(tail, (tailCounts.get(tail) || 0) + 1);
					result.dataset.length = item.dataset.length || '';
					result.title = item.title || '更多匹配结果';
					output.appendChild(result);
				});
			} finally {
				integratingResults = false;
				syncResultSummary();
				syncResultFilterVisibility();
			}
		};
		const syncMoreResults = () => {
			if (!moreResults || !moreResultsBox) return;
			moreResults.classList.remove('has-results');
			integrateMoreResults();
		};
		if (moreResultsBox) {
			new MutationObserver(syncMoreResults).observe(moreResultsBox, { attributes: true, childList: true, subtree: true });
			syncMoreResults();
		}
		if (output) {
			new MutationObserver(() => {
				if (!integratingResults) {
					trimDuplicateTailResults();
					syncResultFilterVisibility();
				}
			}).observe(output, { childList: true });
			syncResultFilterVisibility();
		}
		if (output) {
			output.addEventListener('click', (event) => {
				const item = event.target.closest('.mobile-integrated-result');
				if (!item) return;
				navigator.clipboard?.writeText(item.textContent.trim()).catch(() => {});
			});
		}

		const helpTrigger = document.getElementById('helpTriggerBtn');
		const mobileHelp = document.getElementById('mobileHelpBtn');
		if (mobileHelp && helpTrigger) mobileHelp.addEventListener('click', () => helpTrigger.click());

		const tonePanel = document.querySelector('.tone-panel');
		const toneToggle = document.getElementById('mobileToneToggle');
		if (tonePanel && toneToggle) {
			toneToggle.addEventListener('click', () => {
				const isOpen = tonePanel.classList.toggle('mobile-tone-open');
				toneToggle.setAttribute('aria-expanded', String(isOpen));
				if (isOpen) {
					tonePanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
				}
			});
		}

	};

	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initMobileUi);
	else initMobileUi();
})();
