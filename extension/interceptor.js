/**
 * Digikala Pure Search - Engine Interceptor
 * Injected into MAIN world at document_start.
 * Intercepts Digikala Search API responses (XHR and Fetch) before React receives them.
 * Rule-driven and resilient against API/DOM mutations.
 *
 * Author: Omid Zaferi (https://github.com/omid-io)
 */
(function () {
    'use strict';

    if (window.__digiPureInterceptorInstalled) return;
    window.__digiPureInterceptorInstalled = true;

    let remainderBuffer = [];
    let lastQueryKey = '';
    let totalFilteredCount = 0;

    const DEFAULT_RULES = {
        api: {
            searchEndpoints: ['/discovery/api/v2/search', '/v1/search/'],
            dealBadgeKeywords: ['شگفت', 'فروش ویژه', 'incredible', 'special-offer'],
            dealDimension7Values: ['incredible', 'special-offer']
        },
        dom: {
            adUrlParams: ['ad_variant_id', 'ad_type', 'adclick']
        }
    };

    function getSettings() {
        try {
            const raw = document.documentElement.dataset.digiPureSettings;
            if (raw) return JSON.parse(raw);
        } catch (_) {}
        return {
            hideSponsored: true,
            hideDeals: true,
            hideBanners: true
        };
    }

    function getRules() {
        try {
            const raw = document.documentElement.dataset.digiPureRules;
            if (raw) {
                const parsed = JSON.parse(raw);
                if (parsed && parsed.api) return parsed;
            }
        } catch (_) {}
        return DEFAULT_RULES;
    }

    function isSearchApiUrl(url) {
        if (!url) return false;
        const endpoints = getRules().api?.searchEndpoints || DEFAULT_RULES.api.searchEndpoints;
        return endpoints.some(ep => url.includes(ep));
    }

    function checkQueryReset(url) {
        try {
            const parsedUrl = new URL(url, location.origin);
            const q = parsedUrl.searchParams.get('q') || '';
            const sort = parsedUrl.searchParams.get('sort') || '';
            const key = `${q}__${sort}`;
            if (lastQueryKey && lastQueryKey !== key) {
                remainderBuffer = [];
            }
            lastQueryKey = key;
        } catch (_) {}
    }

    function getColumnsCount(url) {
        try {
            const parsedUrl = new URL(url, location.origin);
            const param = parsedUrl.searchParams.get('columns_per_page');
            if (param) {
                const parsed = parseInt(param, 10);
                if (parsed > 0) return parsed;
            }
        } catch (_) {}
        return 4;
    }

    function isSponsored(item) {
        if (!item) return false;
        if (item.is_ad || item.ad) return true;
        if (item.properties?.is_ad || item.properties?.ad || item.properties?.ad_url) return true;

        const uri = item.url?.uri || '';
        if (uri) {
            const adParams = getRules().dom?.adUrlParams || DEFAULT_RULES.dom.adUrlParams;
            if (adParams.some(p => uri.includes(p))) return true;
        }
        return false;
    }

    function isDeal(item) {
        if (!item) return false;
        const rules = getRules();
        const badgeKeywords = rules.api?.dealBadgeKeywords || DEFAULT_RULES.api.dealBadgeKeywords;
        const dim7Values = rules.api?.dealDimension7Values || DEFAULT_RULES.api.dealDimension7Values;

        const dim7 = item.data_layer?.dimension7;
        if (dim7 && dim7Values.includes(dim7)) return true;

        // Primary live Digikala API structure: default_variant.price
        const price = item.default_variant?.price;
        if (price) {
            if (price.is_incredible || price.is_promotion || price.is_selling_and_sales) {
                return true;
            }
            const priceBadgeTitle = (price.badge?.title || '').toLowerCase();
            if (priceBadgeTitle && badgeKeywords.some(kw => priceBadgeTitle.includes(kw.toLowerCase()))) {
                return true;
            }
        }

        // Legacy / fallback badges array
        if (Array.isArray(item.badges)) {
            for (const b of item.badges) {
                const combined = `${b.title || ''} ${b.icon || ''} ${b.type || ''} ${b.theme || ''}`.toLowerCase();
                if (badgeKeywords.some(kw => combined.includes(kw.toLowerCase()))) {
                    return true;
                }
            }
        }
        return false;
    }

    function processSearchData(data, url) {
        const settings = getSettings();
        let changed = false;
        checkQueryReset(url);
        const cols = getColumnsCount(url);

        // 1. Discovery v2 API format
        const rootWidget = data?.data?.widgets?.[0]?.data;
        if (rootWidget) {
            // Strip top sponsored brand carousel block
            if ((settings.hideBanners || settings.hideSponsored) && rootWidget.advertisement?.sponsored_brands) {
                delete rootWidget.advertisement.sponsored_brands;
                totalFilteredCount++;
                changed = true;
            }

            if (Array.isArray(rootWidget.widgets)) {
                const subWidgets = rootWidget.widgets;
                const cleanWidgets = subWidgets.filter(w => {
                    if (w.type !== 'product') {
                        if (settings.hideBanners) {
                            totalFilteredCount++;
                            return false;
                        }
                        return true;
                    }

                    const d = w.data;
                    if (!d) return false;

                    if (settings.hideSponsored && isSponsored(d)) {
                        totalFilteredCount++;
                        return false;
                    }

                    if (settings.hideDeals && isDeal(d)) {
                        totalFilteredCount++;
                        return false;
                    }

                    return true;
                });

                const combined = remainderBuffer.concat(cleanWidgets);
                const take = Math.floor(combined.length / cols) * cols;
                const ready = combined.slice(0, take);
                remainderBuffer = combined.slice(take);

                rootWidget.widgets = ready;
                changed = true;
                dispatchStats();
            }
        }

        // 2. Legacy v1 Search API format
        if (data?.data?.products && Array.isArray(data.data.products)) {
            const products = data.data.products;
            const clean = products.filter(p => {
                if (settings.hideSponsored && isSponsored(p)) {
                    totalFilteredCount++;
                    return false;
                }
                if (settings.hideDeals && isDeal(p)) {
                    totalFilteredCount++;
                    return false;
                }
                return true;
            });

            const combined = remainderBuffer.concat(clean);
            const take = Math.floor(combined.length / cols) * cols;
            const ready = combined.slice(0, take);
            remainderBuffer = combined.slice(take);

            data.data.products = ready;
            changed = true;
            dispatchStats();
        }

        return changed ? data : null;
    }

    function dispatchStats() {
        window.dispatchEvent(new CustomEvent('digi-pure-stats-sync', {
            detail: { count: totalFilteredCount }
        }));
    }

    // ----------------------------------------------------
    // Intercept XMLHttpRequest (supports text & json responseType)
    // ----------------------------------------------------
    const origOpen = XMLHttpRequest.prototype.open;
    const origSend = XMLHttpRequest.prototype.send;

    XMLHttpRequest.prototype.open = function (method, url, ...rest) {
        this._pureSearchUrl = typeof url === 'string' ? url : (url?.toString() || '');
        return origOpen.call(this, method, url, ...rest);
    };

    XMLHttpRequest.prototype.send = function (...args) {
        const url = this._pureSearchUrl || '';
        if (isSearchApiUrl(url)) {
            this.addEventListener('readystatechange', function () {
                if (this.readyState === 4 && this.status === 200) {
                    try {
                        if (this.responseType === 'json') {
                            if (this.response && typeof this.response === 'object') {
                                const cloned = JSON.parse(JSON.stringify(this.response));
                                const modified = processSearchData(cloned, url);
                                if (modified) {
                                    Object.defineProperty(this, 'response', {
                                        value: modified,
                                        writable: true,
                                        configurable: true
                                    });
                                }
                            }
                        } else if (this.responseType === '' || this.responseType === 'text') {
                            const parsed = JSON.parse(this.responseText);
                            const modified = processSearchData(parsed, url);
                            if (modified) {
                                const newText = JSON.stringify(modified);
                                Object.defineProperty(this, 'responseText', {
                                    value: newText,
                                    writable: true,
                                    configurable: true
                                });
                                Object.defineProperty(this, 'response', {
                                    value: newText,
                                    writable: true,
                                    configurable: true
                                });
                            }
                        }
                    } catch (_) {}
                }
            }, true);
        }
        return origSend.apply(this, args);
    };

    // ----------------------------------------------------
    // Intercept window.fetch
    // ----------------------------------------------------
    const origFetch = window.fetch;
    window.fetch = async function (...args) {
        const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
        const response = await origFetch.apply(this, args);

        if (isSearchApiUrl(url)) {
            try {
                const clone = response.clone();
                const json = await clone.json();
                const modified = processSearchData(json, url);
                if (modified) {
                    const modifiedText = JSON.stringify(modified);
                    return new Response(modifiedText, {
                        status: response.status,
                        statusText: response.statusText,
                        headers: response.headers
                    });
                }
            } catch (_) {}
        }

        return response;
    };

    console.log('%c🚀 Digikala Pure Search Native Interceptor Active (Rule-Driven Engine v2.3)', 'color: #00e5ff; font-weight: bold;');
})();
