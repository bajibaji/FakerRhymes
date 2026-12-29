/* 移动端只补充高频操作，不改变原有视觉和文案体系。 */
(function () {
	'use strict';

	const initMobileUi = () => {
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
		const preferenceButtons = [...document.querySelectorAll('#mobileRhymePreferences [data-looseness]')];
		const rhymeHint = document.getElementById('mobileRhymeHint');
		const setMobileMode = (button, group) => {
			const value = String(button.dataset.looseness);
			if (button.dataset.preset) document.body.dataset.rhymePreset = button.dataset.preset;
			const original = originalModes.find((item) => item.dataset.value === value);
			if (original) original.click();
			structureButtons.forEach((item) => item.classList.toggle('is-active', group === 'structure' && item === button));
			preferenceButtons.forEach((item) => item.classList.toggle('is-active', group === 'preference' && item === button));
			if (rhymeHint) {
				const detail = button.querySelector('small')?.textContent || button.textContent.trim();
				rhymeHint.textContent = `${button.querySelector('b')?.textContent || button.textContent.trim()} · ${detail}`;
			}
		};
		structureButtons.forEach((button) => button.addEventListener('click', () => setMobileMode(button, 'structure')));
		preferenceButtons.forEach((button) => button.addEventListener('click', () => setMobileMode(button, 'preference')));
		if (structureButtons.length) setMobileMode(structureButtons.find((item) => item.dataset.looseness === '0') || structureButtons[0], 'structure');

		// 没有更多结果时收起空壳，保留有内容时原来的结果区域。
		const moreResults = document.querySelector('.more-results-section');
		const moreResultsBox = document.getElementById('matchedResults');
		const syncMoreResults = () => {
			if (!moreResults || !moreResultsBox) return;
			const visible = moreResultsBox.style.display !== 'none' && moreResultsBox.querySelector('.match-item');
			moreResults.classList.toggle('has-results', Boolean(visible));
		};
		if (moreResultsBox) {
			new MutationObserver(syncMoreResults).observe(moreResultsBox, { attributes: true, childList: true, subtree: true });
			syncMoreResults();
		}

		const helpTrigger = document.getElementById('helpTriggerBtn');
		const mobileHelp = document.getElementById('mobileHelpBtn');
		if (mobileHelp && helpTrigger) mobileHelp.addEventListener('click', () => helpTrigger.click());

		const tonePanel = document.querySelector('.tone-panel');
		const toneToggle = document.getElementById('mobileToneToggle');
		if (tonePanel && toneToggle) {
			toneToggle.addEventListener('click', () => {
				tonePanel.classList.toggle('mobile-tone-open');
				if (tonePanel.classList.contains('mobile-tone-open')) {
					tonePanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
				}
			});
		}

		document.querySelectorAll('[data-mobile-nav]').forEach((tab) => {
			tab.addEventListener('click', () => {
				document.querySelectorAll('.mobile-zone-tab').forEach((item) => item.classList.toggle('is-active', item === tab));
				const target = tab.dataset.mobileNav;
				if (target === 'mine') {
					if (helpTrigger) helpTrigger.click();
					return;
				}
				const section = target === 'search' ? document.querySelector('.search-panel') : document.getElementById('resultsPanel');
				if (section) section.scrollIntoView({ behavior: 'smooth', block: 'start' });
				if (target === 'write') source.focus({ preventScroll: true });
			});
		});
	};

	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initMobileUi);
	else initMobileUi();
})();
