(function () {
    'use strict';

    let currentSettings = {
        hideSponsored: true,
        hideDeals: true,
        hideBanners: true
    };

    let currentRules = {
        version: '2.3.0',
        api: {
            searchEndpoints: ['/discovery/api/v2/search', '/v1/search/'],
            dealBadgeKeywords: ['شگفت', 'فروش ویژه', 'incredible', 'special-offer'],
            dealDimension7Values: ['incredible', 'special-offer']
        },
        dom: {
            cardContainers: ['[class*="ProductList__item"]', '[data-product-box="true"]'],
            adUrlParams: ['ad_variant_id', 'ad_type', 'adclick'],
            sponsoredSelectors: [
                'dds-icon[name="badge-ad"]',
                '[data-cro-id*="ad_"]',
                '[data-cro-id*="sponsored"]',
                '[data-ad]',
                '[data-sponsored]'
            ],
            sponsoredKeywords: ['سفارشی', 'آگهی', 'اسپانسری', 'Sponsored', 'Ad'],
            dealSelectors: [
                'img[src*="IncredibleOffer"]',
                'img[src*="SpecialOffer"]',
                'img[src*="topBadge"]',
                'img[src*="incredible"]',
                'dds-icon[name="badge-amazing"]',
                'dds-icon[name="badge-special-sale"]',
                '[class*="DealOfTheDay"]',
                '[class*="ProductPromotionTimeline"]',
                '[class*="serverBadgeText"]',
                '[data-cro-id*="incredible"]'
            ],
            dealKeywords: ['شگفت انگیز', 'شگفت انگیزها', 'پیشنهاد شگفت انگیز', 'فروش ویژه'],
            bannerSelectors: [
                'div[data-cro-id*="banner"]',
                'div[data-cro-id*="promotion"]',
                'div[data-cro-id*="ad_"]'
            ]
        }
    };

    let filteredCount = 0;
    let badgeEl = null;

    function syncToPage() {
        if (!document.documentElement) return;
        document.documentElement.dataset.digiPureSettings = JSON.stringify(currentSettings);
        document.documentElement.dataset.digiPureRules = JSON.stringify(currentRules);
    }

    function applyRootClasses() {
        const root = document.documentElement;
        if (!root) return;

        root.classList.toggle('dk-allow-sponsored', !currentSettings.hideSponsored);
        root.classList.toggle('dk-allow-deals', !currentSettings.hideDeals);
        root.classList.toggle('dk-allow-banners', !currentSettings.hideBanners);
    }

    function injectDynamicStyles() {
        const target = document.head || document.documentElement;
        if (!target) return;

        let styleEl = document.getElementById('digi-pure-dynamic-styles');
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.id = 'digi-pure-dynamic-styles';
            target.appendChild(styleEl);
        }

        const dom = currentRules.dom || {};
        const cardSelectors = dom.cardContainers || ['[class*="ProductList__item"]'];
        const adParams = dom.adUrlParams || ['ad_variant_id', 'ad_type', 'adclick'];
        const sponsoredSels = dom.sponsoredSelectors || [];
        const dealSels = dom.dealSelectors || [];
        const bannerSels = dom.bannerSelectors || [];

        const sponsoredRules = ['html:not(.dk-allow-sponsored) .digi-pure-ad-filtered'];
        for (const card of cardSelectors) {
            for (const param of adParams) {
                sponsoredRules.push(`html:not(.dk-allow-sponsored) ${card}:has(a[href*="${param}"])`);
            }
            for (const sel of sponsoredSels) {
                sponsoredRules.push(`html:not(.dk-allow-sponsored) ${card}:has(${sel})`);
            }
        }

        const dealRules = ['html:not(.dk-allow-deals) .digi-pure-deal-filtered'];
        for (const card of cardSelectors) {
            for (const sel of dealSels) {
                dealRules.push(`html:not(.dk-allow-deals) ${card}:has(${sel})`);
            }
        }

        const bannerRules = [
            'html:not(.dk-allow-banners) .digi-pure-banner-filtered',
            ...bannerSels.map(sel => `html:not(.dk-allow-banners) ${sel}`)
        ];

        const cssBlocks = [];
        if (sponsoredRules.length) cssBlocks.push(`${sponsoredRules.join(',\n')} { display: none !important; }`);
        if (dealRules.length) cssBlocks.push(`${dealRules.join(',\n')} { display: none !important; }`);
        if (bannerRules.length) cssBlocks.push(`${bannerRules.join(',\n')} { display: none !important; }`);

        styleEl.textContent = cssBlocks.join('\n');
    }

    // Load settings & rules from chrome.storage.local
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.get({ ...currentSettings, digiPureRules: null }, (items) => {
            if (items) {
                currentSettings = {
                    hideSponsored: items.hideSponsored,
                    hideDeals: items.hideDeals,
                    hideBanners: items.hideBanners
                };
                if (items.digiPureRules && items.digiPureRules.dom) {
                    currentRules = items.digiPureRules;
                }
                syncToPage();
                applyRootClasses();
                injectDynamicStyles();
                cleanDOM();
            }
        });
    } else {
        syncToPage();
    }

    applyRootClasses();
    syncToPage();

    // Listen for live stats from MAIN world interceptor
    window.addEventListener('digi-pure-stats-sync', (e) => {
        if (e.detail && typeof e.detail.count === 'number') {
            filteredCount = e.detail.count;
            updateBadge();
        }
    });

    // Listen for messages from popup and background service worker
    if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
        chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
            if (message.action === 'settingsChanged' && message.settings) {
                currentSettings = message.settings;
                syncToPage();
                applyRootClasses();
                cleanDOM();
                sendResponse({ status: 'ok' });
            } else if (message.action === 'rulesUpdated' && message.rules) {
                currentRules = message.rules;
                syncToPage();
                injectDynamicStyles();
                cleanDOM();
                sendResponse({ status: 'ok' });
            } else if (message.action === 'getStats') {
                sendResponse({ blockedCount: filteredCount });
            }
            return true;
        });
    }

    function updateBadge() {
        if (!document.body) return;
        if (!badgeEl) {
            badgeEl = document.createElement('div');
            badgeEl.id = 'digi-pure-badge';
            badgeEl.title = 'افزونه سرچ خالص دیجی کالا • توسعه دهنده: امید ظفری (Omid Zaferi)';
            badgeEl.innerHTML = `
                <span class="dot"></span>
                <span>سرچ خالص: <strong id="digi-pure-count" style="color: #00e5ff;">۰</strong> تبلیغ حذف شد</span>
            `;
            document.body.appendChild(badgeEl);
        }
        const countSpan = document.getElementById('digi-pure-count');
        if (countSpan) {
            countSpan.textContent = filteredCount.toLocaleString('fa-IR');
        }
    }

    function getDirectText(node) {
        let text = '';
        for (const child of node.childNodes) {
            if (child.nodeType === Node.TEXT_NODE) {
                text += child.textContent;
            }
        }
        return text.replace(/[\u200c\u200b]/g, ' ').trim();
    }

    function isSponsoredNode(el) {
        if (!el) return false;
        const dom = currentRules.dom || {};
        const adParams = dom.adUrlParams || ['ad_variant_id', 'ad_type', 'adclick'];
        const selectors = dom.sponsoredSelectors || [];
        const keywords = dom.sponsoredKeywords || [];

        for (const sel of selectors) {
            try {
                if (el.matches(sel) || el.querySelector(sel)) return true;
            } catch (_) {}
        }

        if (el.tagName === 'A') {
            const selfHref = el.getAttribute('href') || '';
            if (adParams.some(p => selfHref.includes(p))) return true;
        }
        const links = el.querySelectorAll('a[href]');
        for (const a of links) {
            const href = a.getAttribute('href') || '';
            if (adParams.some(p => href.includes(p))) return true;
        }

        const textNodes = el.querySelectorAll('span, div, p, small');
        for (const node of textNodes) {
            const directText = getDirectText(node);
            if (directText && keywords.includes(directText)) {
                return true;
            }
        }
        return false;
    }

    function isDealNode(el) {
        if (!el) return false;
        const dom = currentRules.dom || {};
        const selectors = dom.dealSelectors || [];
        const keywords = dom.dealKeywords || [];

        for (const sel of selectors) {
            try {
                if (el.matches(sel) || el.querySelector(sel)) return true;
            } catch (_) {}
        }

        const fullText = (el.innerText || el.textContent || '').replace(/[\u200c\u200b]/g, ' ');
        if (keywords.some(kw => fullText.includes(kw))) {
            const textNodes = el.querySelectorAll('span, div, p, small, h3, h4');
            for (const node of textNodes) {
                const directText = getDirectText(node);
                if (directText && keywords.some(kw => directText === kw || directText.includes(kw))) {
                    return true;
                }
            }
        }
        return false;
    }

    function findBannerContainer(el) {
        let cur = el.parentElement;
        let candidate = null;
        while (
            cur &&
            cur !== document.body &&
            !cur.classList.contains('product-list-virtual-feed') &&
            !(cur.className && typeof cur.className === 'string' && cur.className.includes('ProductList__wrapper'))
        ) {
            const cls = typeof cur.className === 'string' ? cur.className : '';
            if (
                cls.includes('border-complete') ||
                cls.includes('rounded-large') ||
                cls.includes('min-h-') ||
                cur.tagName === 'SECTION'
            ) {
                candidate = cur;
            }
            cur = cur.parentElement;
        }
        return candidate || el.closest('div[class*="items-center"]') || el.closest('div[class*="rounded"]') || el.parentElement;
    }

    function cleanDOM() {
        let changed = false;
        const dom = currentRules.dom || {};

        // 1. Sponsored brand blocks, carousels, and promo banners
        if (currentSettings.hideBanners || currentSettings.hideSponsored) {
            const badgeAds = document.querySelectorAll('dds-icon[name="badge-ad"]');
            badgeAds.forEach(icon => {
                // Skip if inside a normal product grid cell (handled in step 2)
                if (icon.closest('[class*="ProductList__item"]')) return;

                const container = findBannerContainer(icon);
                if (container && !container.classList.contains('digi-pure-banner-filtered')) {
                    container.classList.add('digi-pure-banner-filtered');
                    filteredCount++;
                    changed = true;
                }
            });
        }

        if (currentSettings.hideBanners) {
            const bannerSels = dom.bannerSelectors || ['div[data-cro-id*="banner"]', 'div[data-cro-id*="promotion"]', 'div[data-cro-id*="ad_"]'];
            for (const sel of bannerSels) {
                try {
                    document.querySelectorAll(sel).forEach(b => {
                        if (!b.classList.contains('digi-pure-banner-filtered')) {
                            b.classList.add('digi-pure-banner-filtered');
                            filteredCount++;
                            changed = true;
                        }
                    });
                } catch (_) {}
            }
        }

        // 2. Product cards in grid (re-evaluate on every pass to survive Virtualizer DOM recycling)
        const cardQuery = (dom.cardContainers || ['[class*="ProductList__item"]', '[data-product-box="true"]']).join(', ');
        const candidates = document.querySelectorAll(`${cardQuery}, article`);
        const seenCells = new Set();

        candidates.forEach(item => {
            const gridCell = item.closest('[class*="ProductList__item"]') || item.closest('[data-product-box="true"]') || item.closest('article') || item;
            if (!gridCell || seenCells.has(gridCell)) return;
            seenCells.add(gridCell);

            const sponsored = currentSettings.hideSponsored && isSponsoredNode(gridCell);
            if (sponsored) {
                if (!gridCell.classList.contains('digi-pure-ad-filtered')) {
                    gridCell.classList.add('digi-pure-ad-filtered');
                    filteredCount++;
                    changed = true;
                }
            } else if (gridCell.classList.contains('digi-pure-ad-filtered')) {
                gridCell.classList.remove('digi-pure-ad-filtered');
            }

            const deal = !sponsored && currentSettings.hideDeals && isDealNode(gridCell);
            if (deal) {
                if (!gridCell.classList.contains('digi-pure-deal-filtered')) {
                    gridCell.classList.add('digi-pure-deal-filtered');
                    filteredCount++;
                    changed = true;
                }
            } else if (gridCell.classList.contains('digi-pure-deal-filtered')) {
                gridCell.classList.remove('digi-pure-deal-filtered');
            }
        });

        if (changed) {
            updateBadge();
        }
    }

    let isScheduled = false;
    function scheduleClean() {
        if (!isScheduled) {
            isScheduled = true;
            requestAnimationFrame(() => {
                cleanDOM();
                isScheduled = false;
            });
        }
    }

    function hookHistory() {
        const pushState = history.pushState;
        history.pushState = function () {
            pushState.apply(this, arguments);
            scheduleClean();
        };

        const replaceState = history.replaceState;
        history.replaceState = function () {
            replaceState.apply(this, arguments);
            scheduleClean();
        };

        window.addEventListener('popstate', scheduleClean);
    }

    const observer = new MutationObserver(scheduleClean);

    function init() {
        syncToPage();
        injectDynamicStyles();
        cleanDOM();
        updateBadge();
        hookHistory();

        if (document.body) {
            observer.observe(document.body, { childList: true, subtree: true });
        } else {
            document.addEventListener('DOMContentLoaded', () => {
                updateBadge();
                observer.observe(document.body, { childList: true, subtree: true });
            });
        }
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
