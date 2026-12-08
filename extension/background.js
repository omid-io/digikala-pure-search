/**
 * Digikala Pure Search - Background Service Worker
 * Periodically syncs declarative JSON rules from GitHub (MV3-compliant data-only updates).
 */
'use strict';

const REMOTE_RULES_URL = 'https://raw.githubusercontent.com/omid-io/digikala-pure-search/main/extension/rules.json';
const ALARM_NAME = 'sync-pure-search-rules';
const SYNC_INTERVAL_MINUTES = 360; // 6 hours

function isValidRulesPayload(rules) {
    return Boolean(
        rules &&
        typeof rules === 'object' &&
        typeof rules.version === 'string' &&
        rules.api &&
        Array.isArray(rules.api.searchEndpoints) &&
        rules.dom &&
        Array.isArray(rules.dom.adUrlParams)
    );
}

async function loadBundledRules() {
    try {
        const res = await fetch(chrome.runtime.getURL('rules.json'));
        if (!res.ok) return null;
        const data = await res.json();
        return isValidRulesPayload(data) ? data : null;
    } catch (_) {
        return null;
    }
}

async function ensureBaselineRules() {
    const bundled = await loadBundledRules();
    if (!bundled) return null;

    const stored = await chrome.storage.local.get(['digiPureRules', 'digiPureRulesMeta']);
    if (!isValidRulesPayload(stored.digiPureRules)) {
        await chrome.storage.local.set({
            digiPureRules: bundled,
            digiPureRulesMeta: {
                version: bundled.version,
                lastChecked: Date.now(),
                source: 'bundled'
            }
        });
        return bundled;
    }
    return stored.digiPureRules;
}

async function syncRemoteRules() {
    await ensureBaselineRules();

    try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 8000);

        const res = await fetch(`${REMOTE_RULES_URL}?t=${Date.now()}`, {
            cache: 'no-store',
            signal: controller.signal
        });
        clearTimeout(timeoutId);

        if (!res.ok) {
            return { ok: false, error: `HTTP ${res.status}` };
        }

        const remoteRules = await res.json();
        if (!isValidRulesPayload(remoteRules)) {
            return { ok: false, error: 'Invalid rules schema' };
        }

        const meta = {
            version: remoteRules.version,
            lastChecked: Date.now(),
            source: 'remote'
        };

        await chrome.storage.local.set({
            digiPureRules: remoteRules,
            digiPureRulesMeta: meta
        });

        // Notify any open Digikala tabs
        const tabs = await chrome.tabs.query({ url: '*://*.digikala.com/*' });
        for (const tab of tabs) {
            chrome.tabs.sendMessage(tab.id, {
                action: 'rulesUpdated',
                rules: remoteRules
            }).catch(() => {});
        }

        return { ok: true, meta };
    } catch (err) {
        return { ok: false, error: err?.message || 'Network error' };
    }
}

async function ensureAlarm() {
    const existing = await chrome.alarms.get(ALARM_NAME);
    if (!existing) {
        chrome.alarms.create(ALARM_NAME, { periodInMinutes: SYNC_INTERVAL_MINUTES });
    }
}

chrome.runtime.onInstalled.addListener(async () => {
    await ensureAlarm();
    await syncRemoteRules();
});

chrome.runtime.onStartup.addListener(async () => {
    await ensureAlarm();
    await ensureBaselineRules();
});

chrome.alarms.onAlarm.addListener(async (alarm) => {
    if (alarm.name === ALARM_NAME) {
        await syncRemoteRules();
    }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.action === 'refreshRules') {
        (async () => {
            const result = await syncRemoteRules();
            sendResponse(result);
        })();
        return true;
    }
    return false;
});
