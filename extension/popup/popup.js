document.addEventListener('DOMContentLoaded', async () => {
  const toggleSponsored = document.getElementById('toggle-sponsored');
  const toggleDeals = document.getElementById('toggle-deals');
  const toggleBanners = document.getElementById('toggle-banners');
  const blockedCountEl = document.getElementById('blocked-count');
  const statusPill = document.getElementById('status-pill');
  const statusText = document.getElementById('status-text');
  const rulesVersionEl = document.getElementById('rules-version');
  const refreshRulesBtn = document.getElementById('btn-refresh-rules');

  // ۱. بارگذاری تنظیمات و نسخه قوانین از حافظه کروم
  const defaultSettings = {
    hideSponsored: true,
    hideDeals: true,
    hideBanners: true
  };

  const stored = await chrome.storage.local.get({ ...defaultSettings, digiPureRulesMeta: null });
  toggleSponsored.checked = stored.hideSponsored;
  toggleDeals.checked = stored.hideDeals;
  toggleBanners.checked = stored.hideBanners;

  if (stored.digiPureRulesMeta?.version && rulesVersionEl) {
    rulesVersionEl.textContent = `v${stored.digiPureRulesMeta.version}`;
  }

  updateStatusUI();

  // ۲. دریافت آمار لایو از تب فعال دیجی کالا
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (activeTab && activeTab.id && activeTab.url && activeTab.url.includes('digikala.com')) {
      chrome.tabs.sendMessage(activeTab.id, { action: 'getStats' }, (response) => {
        if (!chrome.runtime.lastError && response && typeof response.blockedCount === 'number') {
          blockedCountEl.textContent = response.blockedCount.toLocaleString('fa-IR');
        }
      });
    }
  } catch (e) {
    console.debug('Active tab communication skipped:', e);
  }

  // ۳. هندلر تغییر تنظیمات و ذخیره خودکار
  async function saveAndSync() {
    const newSettings = {
      hideSponsored: toggleSponsored.checked,
      hideDeals: toggleDeals.checked,
      hideBanners: toggleBanners.checked
    };

    await chrome.storage.local.set(newSettings);
    updateStatusUI();

    const tabs = await chrome.tabs.query({ url: '*://*.digikala.com/*' });
    tabs.forEach(tab => {
      chrome.tabs.sendMessage(tab.id, {
        action: 'settingsChanged',
        settings: newSettings
      }).catch(() => {});
    });
  }

  function updateStatusUI() {
    const isAnyActive = toggleSponsored.checked || toggleDeals.checked || toggleBanners.checked;
    if (isAnyActive) {
      statusPill.classList.remove('disabled');
      statusText.textContent = 'فعال';
    } else {
      statusPill.classList.add('disabled');
      statusText.textContent = 'غیرفعال';
    }
  }

  // ۴. هندلر بروزرسانی دستی قوانین از گیت هاب
  if (refreshRulesBtn) {
    refreshRulesBtn.addEventListener('click', () => {
      refreshRulesBtn.disabled = true;
      refreshRulesBtn.textContent = 'در حال بررسی...';
      chrome.runtime.sendMessage({ action: 'refreshRules' }, (res) => {
        if (!chrome.runtime.lastError && res?.ok && res.meta?.version) {
          rulesVersionEl.textContent = `v${res.meta.version}`;
          refreshRulesBtn.textContent = 'بروز شد ✓';
        } else {
          refreshRulesBtn.textContent = 'خطا در اتصال';
        }
        setTimeout(() => {
          refreshRulesBtn.disabled = false;
          refreshRulesBtn.textContent = 'بروزرسانی قوانین';
        }, 2000);
      });
    });
  }

  toggleSponsored.addEventListener('change', saveAndSync);
  toggleDeals.addEventListener('change', saveAndSync);
  toggleBanners.addEventListener('change', saveAndSync);
});
