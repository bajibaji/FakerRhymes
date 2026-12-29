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
	};

	if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initMobileUi);
	else initMobileUi();
})();
