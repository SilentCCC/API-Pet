const $ = id => document.getElementById(id);
let appState;
let editingId = null;
let connectingAccounts = 0;
let refreshingAllAccounts = false;
let refreshingAllBalances = false;
let providerTestsActive = 0;
let manualBalanceQueries = 0;
let balanceQueryActive = false;
let balanceAnimationHoldUntil = 0;
let connectionAnimationPlayed = false;
let balanceAnimationPlayed = false;
let animationTimer;
let toastTimer;
let currentPetAnimation = 'pet-normal.webp';
const PET_ANIMATION_DURATION = 5160;
const petImage = document.querySelector('.pet-image');
let chatSiteSelection = localStorage.getItem('api-pet-chat-site') || '';
let chatModelSelection = localStorage.getItem('api-pet-chat-model') || '';
let chatKeySelection = '';
let chatFetchedModels = [];
let chatFetchedProviderId = '';
let chatFetchedKeyIndex = -1;
let chatModelFetchToken = 0;
let chatModelsLoading = false;
let chatImages = [];
let chatImagesLoading = 0;
let chatSending = false;
let chatFormatSaving = false;
let chatImageQueue = Promise.resolve();
const CHAT_IMAGE_LIMIT = 4;
const CHAT_IMAGE_MAX_BYTES = 10 * 1024 * 1024;
let drawingOptions = { resolution: '1K', ratio: '1:1', width: 1024, height: 1024, quality: 'high', count: 1,
  responseFormat: 'b64_json', editEndpoint: 'auto', watermark: true, promptExtend: true, outputFormat: 'png' };
let providersCollapsed = localStorage.getItem('api-pet-providers-collapsed') === 'true';
let collapsedProviderIds = new Set(JSON.parse(localStorage.getItem('api-pet-collapsed-provider-ids') || '[]'));
let expandedProviderIds = new Set(JSON.parse(localStorage.getItem('api-pet-expanded-provider-ids') || '[]'));
let providerTokenRows = [];
let providerDrag = null;
let providerOrderSaving = false;
let providerSort = { key: '', direction: 1 };
const providerNameCollators = {
  latin: new Intl.Collator('en', { numeric: true, sensitivity: 'base' }),
  han: new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' }),
  other: new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' })
};
let draftAccountData = null;
let currencyDetectionToken = 0;
let draftDetectedCurrency = '';
let draftCurrencyDetection = 'pending';
let unifiedRouteSaving = false;
let secondaryRouteSaving = false;
let thirdRouteSaving = false;
let activeRoutingGroup = 1;
const panel = $('panel');
const chatPanel = $('chatPanel');
const dialog = $('providerDialog');
const appRoot = document.querySelector('.app');
let panelHeight = 430;
let panelWidth = 450;
function setupPanelWidthResize() {
  window.apiPet.onPanelWidth(width => {
    panelWidth = width;
    panel.style.width = `${width}px`;
  });
  const handle = document.createElement('div');
  handle.className = 'panel-width-handle';
  handle.title = '调节控制面板宽度（400–500 像素）';
  let drag = null;
  let pendingWidth = null;
  let sending = false;
  async function flushResize() {
    if (sending) return;
    sending = true;
    try {
      while (pendingWidth != null) {
        const width = pendingWidth;
        pendingWidth = null;
        await window.apiPet.resizePanelWidth(width);
      }
    } catch (error) {
      pendingWidth = null;
      toast(`调整宽度失败：${error?.message || error}`);
    } finally { sending = false; }
  }
  handle.onpointerdown = event => {
    if (event.button !== 0) return;
    event.preventDefault();
    drag = { pointerId: event.pointerId, x: event.screenX, width: panelWidth };
    handle.setPointerCapture(event.pointerId);
    handle.classList.add('resizing');
    appRoot.classList.add('resizing-panel-width');
  };
  handle.onpointermove = event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    pendingWidth = Math.min(500, Math.max(400, drag.width + event.screenX - drag.x));
    flushResize();
  };
  const finish = () => {
    drag = null;
    handle.classList.remove('resizing');
    appRoot.classList.remove('resizing-panel-width');
  };
  handle.onpointerup = event => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    handle.releasePointerCapture(event.pointerId);
    finish();
  };
  handle.onpointercancel = finish;
  handle.onlostpointercapture = finish;
  panel.prepend(handle);
}
function setupPanelHeightResize() {
  window.apiPet.onPanelHeight(height => {
    panelHeight = height;
    appRoot.style.setProperty('--panel-height', `${height}px`);
  });
  [panel, chatPanel].forEach(surface => {
    const handle = document.createElement('div');
    handle.className = 'panel-height-handle';
    handle.title = '调节窗口高度';
    let drag = null;
    let pendingHeight = null;
    let sending = false;
    async function flushResize() {
      if (sending) return;
      sending = true;
      try {
        while (pendingHeight != null) {
          const height = pendingHeight;
          pendingHeight = null;
          await window.apiPet.resizePanelHeight(height);
        }
      } catch (error) {
        pendingHeight = null;
        toast(`调整高度失败：${error?.message || error}`);
      } finally { sending = false; }
    }
    handle.onpointerdown = event => {
      if (event.button !== 0) return;
      event.preventDefault();
      drag = { pointerId: event.pointerId, y: event.screenY, height: panelHeight };
      handle.setPointerCapture(event.pointerId);
      handle.classList.add('resizing');
      appRoot.classList.add('resizing-panel');
    };
    handle.onpointermove = event => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      pendingHeight = drag.height + drag.y - event.screenY;
      flushResize();
    };
    const finish = () => {
      drag = null;
      handle.classList.remove('resizing');
      appRoot.classList.remove('resizing-panel');
    };
    handle.onpointerup = event => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      handle.releasePointerCapture(event.pointerId);
      finish();
    };
    handle.onpointercancel = finish;
    handle.onlostpointercapture = finish;
    surface.prepend(handle);
  });
}

function updatePetAnimation() {
  if (!petImage) return;
  if (connectingAccounts > 0 || providerTestsActive > 0) {
    if (!connectionAnimationPlayed) {
      connectionAnimationPlayed = true;
      playPetAnimationOnce('pet-working.webp');
    }
    return;
  }
  if (balanceQueryActive) {
    if (!balanceAnimationPlayed) {
      balanceAnimationPlayed = true;
      playPetAnimationOnce('pet-eating.webp');
    }
    return;
  }
  clearTimeout(animationTimer);
  if (currentPetAnimation !== 'pet-normal.webp') {
    currentPetAnimation = 'pet-normal.webp';
    petImage.dataset.animation = currentPetAnimation;
    petImage.src = `assets/${currentPetAnimation}`;
  }
}
function playPetAnimationOnce(animation) {
  clearTimeout(animationTimer);
  currentPetAnimation = animation;
  petImage.dataset.animation = animation;
  petImage.src = `assets/${animation}`;
  animationTimer = setTimeout(() => {
    if (currentPetAnimation !== animation) return;
    if (connectingAccounts > 0 || providerTestsActive > 0 || balanceQueryActive) return;
    currentPetAnimation = 'pet-normal.webp';
    petImage.dataset.animation = currentPetAnimation;
    petImage.src = `assets/${currentPetAnimation}`;
  }, PET_ANIMATION_DURATION);
}
function setBalanceActivity(active) {
  const next = active === true;
  if (next && !balanceQueryActive) balanceAnimationPlayed = false;
  if (!next && manualBalanceQueries === 0) balanceAnimationPlayed = false;
  balanceQueryActive = next || manualBalanceQueries > 0;
  updatePetAnimation();
}

function beginManualBalanceQuery() {
  if (manualBalanceQueries === 0) {
    balanceAnimationPlayed = false;
    balanceAnimationHoldUntil = Date.now() + PET_ANIMATION_DURATION;
  }
  manualBalanceQueries += 1;
  balanceQueryActive = true;
  updatePetAnimation();
}

function endManualBalanceQuery() {
  manualBalanceQueries = Math.max(0, manualBalanceQueries - 1);
  if (manualBalanceQueries === 0) balanceQueryActive = false;
  if (manualBalanceQueries === 0 && !balanceQueryActive) {
    const remaining = Math.max(0, balanceAnimationHoldUntil - Date.now());
    if (remaining > 0) {
      clearTimeout(animationTimer);
      animationTimer = setTimeout(() => {
        if (manualBalanceQueries === 0 && !balanceQueryActive) updatePetAnimation();
      }, remaining);
      return;
    }
  }
  updatePetAnimation();
}

async function setPanelVisible(visible) {
  appRoot.classList.toggle('panel-open', visible);
  const synced = await window.apiPet.setPanelOpen(visible);
  panel.classList.toggle('hidden', !visible);
  if (visible) updateCompactMoneyColumns();
  chatPanel.classList.add('hidden');
  if (!synced) appRoot.classList.toggle('panel-open', visible);
}

function setSettingsPage(page) {
  providerDrag?.cancel();
  for (const name of ['providers', 'routing']) {
    const selected = name === page;
    $(`${name}Page`).classList.toggle('hidden', !selected);
    $(`${name}Tab`).classList.toggle('active', selected);
    $(`${name}Tab`).setAttribute('aria-selected', String(selected));
    $(`${name}Tab`).tabIndex = selected ? 0 : -1;
  }
  panel.querySelector('.panel-scroll').scrollTop = 0;
  if (page === 'providers') updateCompactMoneyColumns();
}

function setupSettingsTabs() {
  const pages = ['providers', 'routing'];
  pages.forEach((page, index) => {
    const tab = $(`${page}Tab`);
    tab.onclick = () => setSettingsPage(page);
    tab.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const target = event.key === 'Home' ? pages[0] : event.key === 'End' ? pages.at(-1) : pages[1 - index];
      setSettingsPage(target);
      $(`${target}Tab`).focus();
    };
  });
}

function setRoutingGroup(group, resetScroll = true) {
  activeRoutingGroup = group;
  for (const number of [1, 2, 3]) {
    const selected = number === group;
    $(`routingGroup${number}`).classList.toggle('hidden', !selected);
    const tab = $(`routingGroupTab${number}`);
    tab.classList.toggle('active', selected);
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  if (resetScroll) panel.querySelector('.panel-scroll').scrollTop = 0;
}

function setupRoutingGroupTabs() {
  for (const group of [1, 2, 3]) {
    const tab = $(`routingGroupTab${group}`);
    tab.onclick = () => setRoutingGroup(group);
    tab.onkeydown = event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const target = event.key === 'Home' ? 1 : event.key === 'End' ? 3 : (group - 1 + (event.key === 'ArrowRight' ? 1 : 2)) % 3 + 1;
      setRoutingGroup(target);
      $(`routingGroupTab${target}`).focus();
    };
  }
}

async function setChatVisible(visible) {
  appRoot.classList.toggle('panel-open', visible);
  const synced = await window.apiPet.setPanelOpen(visible);
  chatPanel.classList.toggle('hidden', !visible);
  panel.classList.add('hidden');
  if (!synced) appRoot.classList.toggle('panel-open', visible);
  if (visible) {
    updateChatModelLabel();
    setTimeout(() => $('chatInput')?.focus(), 0);
  }
}

function toast(message) {
  const el = dialog?.open ? $('dialogToast') : $('toast');
  if (!el) return;
  clearTimeout(toastTimer);
  el.textContent = message;
  el.classList.add('show');
  const text = String(message || '');
  const isError = /失败|错误|异常|unauthorized|not found|invalid|timeout|超时/i.test(text);
  toastTimer = setTimeout(() => el.classList.remove('show'), isError ? 12000 : 5000);
}
function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function statusLabel(provider) {
  return provider.status === 'online' ? '🟢 连接正常' : provider.status === 'error' ? '🔴 连接失败' : '🟡 未测试';
}
function formatCompactMoney(value, currency) {
  const amount = value != null && String(value).trim() !== '' && Number.isFinite(Number(value))
    ? Number(value).toFixed(4)
    : '-.----';
  return `${currency || '$'}${amount}`;
}
function balanceLabel(provider) {
  const status = provider.balance?.status;
  return status === 'online' ? '余额正常' : status === 'low' ? '余额较低' : status === 'empty' ? '无余额' : status === 'error' ? '查询失败' : status === 'unconfigured' ? '未配置余额接口' : '未查询';
}
function updatePetBalanceStatus() {
  const el = $('petStatus');
  if (!el) return;
  const balances = appState.providers.map(provider => provider.balance || {});
  const hasError = balances.some(balance => balance.status === 'error');
  const hasEmpty = balances.some(balance => balance.status === 'empty');
  const hasLow = balances.some(balance => balance.status === 'low');
  if (hasError) el.textContent = '💦 API 联系不上了';
  else if (hasEmpty) el.textContent = '🔴 没钱啦';
  else if (hasLow) el.textContent = '🟡 API 快没钱啦';
  else if (!el.textContent.startsWith('⚡') && !el.textContent.startsWith('✨')) el.textContent = '🟢 网关运行中';
}
function ensureProviderToggle() {
  if ($('toggleProviders')) return;
  const title = $('providers')?.previousElementSibling;
  const addButton = $('addProvider');
  if (!title || !addButton) return;
  const actions = document.createElement('div');
  actions.className = 'provider-heading-actions';
  const toggle = document.createElement('button');
  toggle.id = 'toggleProviders';
  toggle.type = 'button';
  toggle.className = 'ghost small';
  toggle.onclick = () => {
    const allCollapsed = providersCollapsed || (appState.providers.length > 0 && appState.providers.every(provider => collapsedProviderIds.has(provider.id)));
    providersCollapsed = !allCollapsed;
    if (!providersCollapsed) {
      collapsedProviderIds.clear();
      expandedProviderIds.clear();
    } else {
      expandedProviderIds.clear();
    }
    localStorage.setItem('api-pet-providers-collapsed', String(providersCollapsed));
    localStorage.setItem('api-pet-collapsed-provider-ids', JSON.stringify([...collapsedProviderIds]));
    localStorage.setItem('api-pet-expanded-provider-ids', JSON.stringify([...expandedProviderIds]));
    render();
  };
  const refreshAccounts = document.createElement('button');
  refreshAccounts.id = 'refreshAllAccounts';
  refreshAccounts.type = 'button';
  refreshAccounts.className = 'ghost small';
  refreshAccounts.textContent = '一键刷新账户';
  refreshAccounts.onclick = refreshAllProviderAccounts;
  const refreshBalances = document.createElement('button');
  refreshBalances.id = 'refreshAllProviderBalances';
  refreshBalances.type = 'button';
  refreshBalances.className = 'ghost small';
  refreshBalances.textContent = '一键刷新余额';
  refreshBalances.onclick = refreshAllProviderBalances;
  const sortByName = document.createElement('button');
  sortByName.id = 'sortProvidersByName';
  sortByName.type = 'button';
  sortByName.className = 'ghost small';
  sortByName.onclick = () => sortProviders('name');
  const sortByConsumption = document.createElement('button');
  sortByConsumption.id = 'sortProvidersByConsumption';
  sortByConsumption.type = 'button';
  sortByConsumption.className = 'ghost small';
  sortByConsumption.onclick = () => sortProviders('consumption');
  const sortByBalance = document.createElement('button');
  sortByBalance.id = 'sortProvidersByBalance';
  sortByBalance.type = 'button';
  sortByBalance.className = 'ghost small';
  sortByBalance.onclick = () => sortProviders('balance');
  const sortActions = document.createElement('div');
  sortActions.className = 'provider-sort-actions';
  const providerCount = document.createElement('span');
  providerCount.id = 'providerCount';
  providerCount.className = 'provider-count';
  const sortButtonGroup = document.createElement('div');
  sortButtonGroup.className = 'provider-sort-button-group';
  sortButtonGroup.append(sortByConsumption, sortByName, sortByBalance);
  sortActions.append(providerCount, sortButtonGroup);
  actions.append(refreshAccounts, refreshBalances, toggle, addButton, sortActions);
  title.classList.add('provider-heading');
  title.appendChild(actions);
}
function updateProviderSortButtons() {
  const direction = providerSort.direction > 0 ? '↑' : '↓';
  const providerCount = $('providerCount');
  const consumption = $('sortProvidersByConsumption');
  const name = $('sortProvidersByName');
  const balance = $('sortProvidersByBalance');
  if (providerCount) providerCount.textContent = `已收录站点:${appState?.providers?.length || 0}个`;
  if (consumption) consumption.textContent = `今日消耗排序 ${providerSort.key === 'consumption' ? direction : '↕'}`;
  if (name) name.textContent = `名称排序 ${providerSort.key === 'name' ? direction : '↕'}`;
  if (balance) balance.textContent = `余额排序 ${providerSort.key === 'balance' ? direction : '↕'}`;
  if (consumption) consumption.setAttribute('aria-label', `按今日消耗${providerSort.key === 'consumption' && providerSort.direction < 0 ? '降序' : '升序'}排序`);
  if (name) name.setAttribute('aria-label', `按名称${providerSort.key === 'name' && providerSort.direction < 0 ? '降序' : '升序'}排序`);
  if (balance) balance.setAttribute('aria-label', `按余额${providerSort.key === 'balance' && providerSort.direction < 0 ? '降序' : '升序'}排序`);
}
function compareProviderNames(leftName, rightName) {
  const left = String(leftName || '').trim();
  const right = String(rightName || '').trim();
  const leftFirst = Array.from(left)[0] || '';
  const rightFirst = Array.from(right)[0] || '';
  const category = value => {
    if (/^[0-9]$/.test(value)) return 0;
    if (/^[A-Za-z]$/.test(value)) return 1;
    if (/^[\u3400-\u9fff]$/.test(value)) return 2;
    return 3;
  };
  const leftCategory = category(leftFirst);
  const rightCategory = category(rightFirst);
  if (leftCategory !== rightCategory) return leftCategory - rightCategory;
  const collator = leftCategory === 1 ? providerNameCollators.latin
    : leftCategory === 2 ? providerNameCollators.han : providerNameCollators.other;
  return collator.compare(left, right);
}
async function sortProviders(key) {
  if (providerOrderSaving || !appState.providers.length) return;
  if (providerSort.key === key) providerSort.direction *= -1;
  else { providerSort.key = key; providerSort.direction = 1; }
  const direction = providerSort.direction;
  const value = provider => {
    if (key === 'name') return String(provider.name || '').trim();
    if (key === 'consumption') {
      if (provider.balanceAdapter === 'none') return null;
      const accountCost = provider.accountStats?.todayCost == null ? NaN : Number(provider.accountStats.todayCost);
      if (['new-api', 'sub2api'].includes(provider.balanceAdapter)) return Number.isFinite(accountCost) ? accountCost : null;
      const localCost = Number(provider.dailyStats?.cost);
      const amount = Number.isFinite(accountCost) ? accountCost : localCost;
      return Number.isFinite(amount) ? amount : null;
    }
    const amount = Number(provider.balance?.balance);
    return Number.isFinite(amount) ? amount : direction > 0 ? Infinity : -Infinity;
  };
  const ordered = appState.providers
    .map((provider, index) => ({ provider, index }))
    .sort((a, b) => {
      const left = value(a.provider);
      const right = value(b.provider);
      if (key === 'consumption') {
        const leftMissing = left == null;
        const rightMissing = right == null;
        if (leftMissing !== rightMissing) return leftMissing ? 1 : -1;
      }
      const comparison = (key === 'name' ? compareProviderNames(left, right) : left - right) * direction;
      return comparison || a.index - b.index;
    })
    .map(item => item.provider);
  providerOrderSaving = true;
  try {
    appState = await window.apiPet.setProviderOrder(ordered.map(provider => provider.id));
    render();
  } catch (error) {
    toast(`排序失败：${error?.message || error}`);
  } finally {
    providerOrderSaving = false;
    updateProviderSortButtons();
  }
}
function updateBalanceRefreshButtons() {
  const disabled = refreshingAllBalances || appState.providers.every(provider => provider.balanceAdapter === 'none');
  $('refreshAllProviderBalances').disabled = disabled;
  $('refreshAllBalances').disabled = disabled;
  $('refreshAllProviderBalances').textContent = refreshingAllBalances ? '刷新中…' : '一键刷新余额';
}
async function copyGatewayValue(id, label) {
  try {
    await navigator.clipboard.writeText($(id).textContent);
    toast(`${label} 已复制`);
  } catch (error) {
    toast(`复制失败：${error?.message || error}`);
  }
}
function render() {
  if (providerDrag?.dragging) return;
  providerDrag?.cancel();
  $('unifiedKey').textContent = appState.unifiedKey;
  $('appVersion').textContent = appState.appVersion ? `v${appState.appVersion}` : '';
  $('lowThreshold').value = appState.balanceSettings?.lowThreshold ?? 5;
  $('refreshMinutes').value = appState.balanceSettings?.refreshMinutes ?? 10;
  const allProvidersCollapsed = providersCollapsed || (appState.providers.length > 0 && appState.providers.every(provider => collapsedProviderIds.has(provider.id)));
  $('refreshAllAccounts').disabled = refreshingAllAccounts || appState.providers.every(provider => !['sub2api', 'new-api', 'aihub'].includes(provider.balanceAdapter));
  updateBalanceRefreshButtons();
  updateProviderSortButtons();
  $('toggleProviders').textContent = allProvidersCollapsed ? '展开全部' : '折叠全部';
  $('toggleProviders').setAttribute('aria-expanded', String(!allProvidersCollapsed));
  const list = $('providers');
  list.innerHTML = '';
  appState.providers.forEach(provider => {
    const card = document.createElement('div');
    card.className = 'provider-card';
    card.dataset.providerId = provider.id;
    const balance = provider.balance || {};
    const skipBalance = provider.balanceAdapter === 'none';
    const amount = skipBalance ? '不查询' : balance.balance == null ? '--' : `${escapeHtml(provider.currency || balance.currency || '$')}${Number(balance.balance).toFixed(4)}`;
    const checked = balance.updatedAt ? new Date(balance.updatedAt).toLocaleString() : '尚未查询';
    const stats = provider.dailyStats || {};
    const accountStats = skipBalance ? {} : provider.accountStats || {};
    const uses24HourStats = ['new-api', 'sub2api'].includes(provider.balanceAdapter);
    const usagePeriod = uses24HourStats ? '24小时' : '今日';
    const hasAccountStats = Number.isFinite(Number(accountStats.todayCost)) && Number.isFinite(Number(accountStats.todayRequests));
    const localRequests = Number(stats.requestCount) || 0;
    const requests = uses24HourStats ? accountStats.todayRequests == null ? '--' : Number(accountStats.todayRequests) : hasAccountStats ? Number(accountStats.todayRequests) : localRequests;
    const successRate = localRequests ? `${((Number(stats.successCount) || 0) / localRequests * 100).toFixed(1)}%` : '--';
    const todayTokens = accountStats.todayTokens != null && Number.isFinite(Number(accountStats.todayTokens)) ? Number(accountStats.todayTokens).toLocaleString() : '--';
    const formatCacheRate = value => value != null && Number.isFinite(Number(value)) ? `${(Number(value) * 100).toFixed(2)}%` : '--';
    const cacheHitRate24h = formatCacheRate(accountStats.cacheHitRate24h);
    const cacheHitRateRecent20 = formatCacheRate(accountStats.cacheHitRateRecent20 ?? accountStats.cacheHitRate);
    const averageResponseMs = accountStats.averageDurationMs != null ? Number(accountStats.averageDurationMs) : NaN;
    const averageResponse = Number.isFinite(averageResponseMs) ? `${(averageResponseMs / 1000).toFixed(2)} 秒` : '--';
    const consumption = (uses24HourStats ? accountStats.todayCost != null : hasAccountStats) ? `${escapeHtml(provider.currency || balance.currency || '$')}${Number(accountStats.todayCost).toFixed(4)}` : uses24HourStats ? '--' : Number.isFinite(Number(stats.cost)) ? `${escapeHtml(stats.costCurrency || provider.currency || '$')}${Number(stats.cost).toFixed(4)}` : Number(stats.usageTokens) > 0 ? `${Number(stats.usageTokens).toLocaleString()} tokens` : '--';
    const connectButton = ['sub2api', 'new-api', 'aihub'].includes(provider.balanceAdapter) ? '<button class="connect-account">连接账户</button>' : '';
    const displayUrl = provider.requestUrl || provider.loginUrl || provider.baseUrl || '';
  const balanceConnection = balance.apiStatus === 'online' ? '🟢 连接正常' : balance.apiStatus === 'error' ? '🔴 连接失败' : '🟡 未测试';
  const connectionIcon = provider.status === 'online' ? '🟢' : provider.status === 'error' ? '🔴' : '🟡';
  const compact = providersCollapsed
    ? !expandedProviderIds.has(provider.id)
    : collapsedProviderIds.has(provider.id);
  if (compact) {
    card.classList.add('provider-card-compact');
    if (providersCollapsed) setupProviderDragSort(card);
    const compactConsumption = formatCompactMoney(skipBalance ? null : uses24HourStats || hasAccountStats ? accountStats.todayCost : stats.cost, uses24HourStats || hasAccountStats ? provider.currency || balance.currency : stats.costCurrency || provider.currency);
    const compactBalance = formatCompactMoney(skipBalance ? null : balance.balance, provider.currency || balance.currency);
    card.innerHTML = `<div class="provider-compact-name" title="${escapeHtml(provider.name)}">${escapeHtml(provider.name)}</div><b class="provider-compact-consumption" title="${usagePeriod}消耗：${escapeHtml(compactConsumption)}">${escapeHtml(compactConsumption)}</b><span class="provider-compact-models" title="${provider.models?.length || 0}个模型">${provider.models?.length || 0}个模型</span><b class="provider-compact-balance" title="余额：${escapeHtml(compactBalance)}">${escapeHtml(compactBalance)}</b><span class="provider-compact-status" title="${statusLabel(provider)}" aria-label="${statusLabel(provider)}">${connectionIcon}</span><div class="provider-compact-actions"><button class="provider-toggle compact-toggle" type="button" aria-label="展开 ${escapeHtml(provider.name)}">⌄</button></div>`;
  } else {
    card.innerHTML = `<div class="provider-top"><div><div class="provider-name">${escapeHtml(provider.name)}</div><div class="provider-url">请求：${escapeHtml(displayUrl)}${provider.loginUrl && provider.loginUrl !== displayUrl ? `<br>登录：${escapeHtml(provider.loginUrl)}` : ''}</div></div><div class="provider-top-actions"><span class="badge ${provider.status}">${statusLabel(provider)} · ${provider.models?.length || 0} 个模型</span><button class="provider-toggle" type="button" aria-label="折叠 ${escapeHtml(provider.name)}">⌃</button></div></div>${skipBalance ? '' : `<div class="balance-line"><b>${amount}</b><span>${balanceLabel(provider)}</span></div><div class="balance-meta"><span>余额接口：${balanceConnection}</span><span>查询：${escapeHtml(checked)}</span></div>`}<div class="provider-stats"><span>近20条缓存命中率：${cacheHitRateRecent20}</span><span>24小时缓存命中率：${cacheHitRate24h}</span><span>${usagePeriod} Token：${todayTokens}</span><span>${usagePeriod}请求：${requests} 次</span><span>平均响应：${averageResponse}</span><span>${usagePeriod}消耗：${consumption}</span></div>${!skipBalance && balance.error ? `<div class="balance-error">${escapeHtml(balance.error)}</div>` : ''}${provider.error ? `<div class="balance-error">${escapeHtml(provider.error)}</div>` : ''}<div class="provider-actions">${connectButton}<button class="test">测试连接</button>${skipBalance ? '' : '<button class="refresh-balance">刷新余额</button>'}<button class="edit">编辑</button><button class="delete">删除</button><button class="open-login">登录站点</button></div>`;
  }
  card.querySelector('.provider-toggle')?.addEventListener('click', () => {
    if (providersCollapsed) {
      if (expandedProviderIds.has(provider.id)) expandedProviderIds.delete(provider.id);
      else expandedProviderIds.add(provider.id);
      localStorage.setItem('api-pet-expanded-provider-ids', JSON.stringify([...expandedProviderIds]));
    } else if (collapsedProviderIds.has(provider.id)) {
      collapsedProviderIds.delete(provider.id);
      localStorage.setItem('api-pet-collapsed-provider-ids', JSON.stringify([...collapsedProviderIds]));
    } else {
      collapsedProviderIds.add(provider.id);
      localStorage.setItem('api-pet-collapsed-provider-ids', JSON.stringify([...collapsedProviderIds]));
    }
    render();
  });
  card.querySelector('.test')?.addEventListener('click', () => testProvider(provider.id));
    card.querySelector('.connect-account')?.addEventListener('click', () => connectProviderAccount(provider.id));
    card.querySelector('.refresh-balance')?.addEventListener('click', () => refreshBalance(provider.id));
    card.querySelector('.edit')?.addEventListener('click', () => openEdit(provider));
    card.querySelector('.delete')?.addEventListener('click', async () => { if (confirm('删除这个 Provider？')) { appState = await window.apiPet.deleteProvider(provider.id); render(); } });
    card.querySelector('.open-login')?.addEventListener('click', () => connectProviderAccount(provider.id, provider.loginUrl || provider.baseUrl || provider.requestUrl || '', { keepWindowOpen: true }));
    list.appendChild(card);
  });
  updateCompactMoneyColumns();
  renderMode();
  renderChatTargetMenu();
  updateChatModelLabel();
  updatePetBalanceStatus();
}
function setupProviderDragSort(card) {
  card.classList.add('provider-sortable');
  card.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || event.target.closest('button') || providerOrderSaving || providerDrag) return;
    const list = $('providers');
    const scroller = list.closest('.panel-scroll');
    const startX = event.clientX;
    const startY = event.clientY;
    let pointerY = startY;
    let offsetY = 0;
    let ghost;
    let frame;
    const session = { dragging: false, cancel: () => finish(false) };
    providerDrag = session;
    const cleanup = () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', release);
      document.removeEventListener('pointercancel', cancel);
      document.removeEventListener('keydown', keydown);
      window.removeEventListener('blur', cancel);
      list.removeEventListener('lostpointercapture', cancel);
      providerDrag = null;
      if (list.hasPointerCapture(event.pointerId)) list.releasePointerCapture(event.pointerId);
      ghost?.remove();
      card.classList.remove('provider-sort-placeholder');
      appRoot.classList.remove('sorting-providers');
    };
    const finish = async save => {
      if (providerDrag !== session) return;
      const dragging = session.dragging;
      const targetIndex = [...list.children].indexOf(card);
      cleanup();
      if (!dragging) return;
      if (save && appState.providers.findIndex(provider => provider.id === card.dataset.providerId) !== targetIndex) {
        providerOrderSaving = true;
        list.querySelectorAll('button').forEach(button => { button.disabled = true; });
        try {
          appState = await window.apiPet.moveProvider({ id: card.dataset.providerId, targetIndex });
        } catch (error) { toast(`调整顺序失败：${error?.message || error}`); }
        finally { providerOrderSaving = false; }
      }
      render();
    };
    const position = () => {
      ghost.style.top = `${pointerY - offsetY}px`;
      const before = [...list.children].find(row => row !== card && pointerY < row.getBoundingClientRect().top + row.getBoundingClientRect().height / 2);
      if (before) list.insertBefore(card, before);
      else list.appendChild(card);
    };
    const scroll = () => {
      const bounds = scroller.getBoundingClientRect();
      const speed = pointerY < bounds.top + 32 ? -8 : pointerY > bounds.bottom - 32 ? 8 : 0;
      if (speed) { scroller.scrollTop += speed; position(); }
      frame = requestAnimationFrame(scroll);
    };
    const move = pointer => {
      if (pointer.pointerId !== event.pointerId) return;
      pointerY = pointer.clientY;
      if (!session.dragging) {
        if (Math.hypot(pointer.clientX - startX, pointer.clientY - startY) > 8) finish(false);
        return;
      }
      pointer.preventDefault();
      position();
    };
    const release = pointer => { if (pointer.pointerId === event.pointerId) finish(true); };
    const cancel = () => finish(false);
    const keydown = key => { if (key.key === 'Escape') { key.preventDefault(); finish(false); } };
    const timer = setTimeout(() => {
      const rect = card.getBoundingClientRect();
      offsetY = startY - rect.top;
      ghost = card.cloneNode(true);
      ghost.classList.add('provider-sort-ghost');
      ghost.classList.remove('provider-sortable');
      ghost.setAttribute('aria-hidden', 'true');
      ghost.style.left = `${rect.left}px`;
      ghost.style.top = `${rect.top}px`;
      ghost.style.width = `${rect.width}px`;
      ghost.style.height = `${rect.height}px`;
      ghost.style.gridTemplateColumns = getComputedStyle(card).gridTemplateColumns;
      document.body.appendChild(ghost);
      session.dragging = true;
      card.classList.add('provider-sort-placeholder');
      appRoot.classList.add('sorting-providers');
      window.getSelection()?.removeAllRanges();
      list.setPointerCapture(event.pointerId);
      frame = requestAnimationFrame(scroll);
    }, 400);
    document.addEventListener('pointermove', move, { passive: false });
    document.addEventListener('pointerup', release);
    document.addEventListener('pointercancel', cancel);
    document.addEventListener('keydown', keydown);
    window.addEventListener('blur', cancel);
    list.addEventListener('lostpointercapture', cancel);
    list.setPointerCapture(event.pointerId);
  });
}
function updateCompactMoneyColumns() {
  if (panel.classList.contains('hidden')) return;
  const list = $('providers');
  const compactCards = [...list.querySelectorAll('.provider-card-compact')];
  const moneyColumnWidth = (selector, minimum) => Math.max(minimum, ...compactCards.map(card => {
    const range = document.createRange();
    range.selectNodeContents(card.querySelector(selector));
    return Math.ceil(range.getBoundingClientRect().width) + 2;
  }));
  list.style.setProperty('--compact-consumption-width', `${moneyColumnWidth('.provider-compact-consumption', 48)}px`);
  list.style.setProperty('--compact-balance-width', `${moneyColumnWidth('.provider-compact-balance', 64)}px`);
}
function routeElement(id, group = 1) { return document.getElementById(id + (group > 1 ? String(group) : '')); }
function routingState(group = 1) {
  return group > 1 ? (group === 3 ? appState.thirdRouting : appState.secondaryRouting) || { routingEnabled: false, routingMode: 'model', routes: {}, unifiedRoute: {}, keyRoute: {} } : appState;
}
function routeMarkup(html, group) { return group > 1 ? html.replace(/\bid="([^"]+)"/g, (_match, id) => `id="${id}${group}"`) : html; }
function renderMode() { [1, 2, 3].forEach(renderRoutingGroup); setRoutingGroup(activeRoutingGroup, false); }
function renderRoutingGroup(group) {
  const $ = id => routeElement(id, group);
  const routing = routingState(group);
  $('unifiedKey').textContent = routing.unifiedKey || '';
  const enabled = routing.routingEnabled === true;
  const unified = routing.routingMode === 'unified';
  const keyMode = routing.routingMode === 'key';
  const modeDescriptions = {
    unified: '客户端使用 `Pet model`，固定转发到控制面板选定的站点、Key 和模型。',
    model: '客户端使用真实模型名，API Pet 根据模型路由到对应站点。',
    key: '客户端使用 API Pet Key，API Pet 将请求转换为控制面板选定的站点 Key。'
  };
  $('routingEnabled').checked = enabled;
  $('routingRequestFormatEnabled').checked = routing.requestFormatEnabled === true;
  $('routingRequestFormat').value = ['chat/completions', 'gemini'].includes(routing.requestFormat) ? routing.requestFormat : 'responses';
  $('routingRequestFormat').disabled = routing.requestFormatEnabled !== true;
  $('routingLanAccess').checked = routing.lanAccess === true;
  $('lanAddresses').classList.toggle('hidden', routing.lanAccess !== true);
  $('lanAddresses').innerHTML = (appState.lanUrls || []).length
    ? appState.lanUrls.map(url => `<div class="gateway-field"><span>局域网:</span><code>${escapeHtml(url)}</code><button type="button" class="ghost small">复制Url</button></div>`).join('')
    : '<p class="lan-address-note">未检测到局域网 IPv4 地址，请检查网络连接。</p>';
  $('lanAddresses').querySelectorAll('button').forEach(button => { button.onclick = async () => {
    try { await navigator.clipboard.writeText(button.previousElementSibling.textContent); toast('局域网地址已复制'); }
    catch { toast('复制失败，请手动复制'); }
  }; });
  $('routingMode').value = unified ? 'unified' : keyMode ? 'key' : 'model';
  if ($('routingModeDescription')) $('routingModeDescription').textContent = modeDescriptions[routing.routingMode] || modeDescriptions.model;
  $('unifiedRoute').classList.toggle('hidden', !enabled || (!unified && !keyMode));
  $('routes').classList.toggle('hidden', !enabled || unified || keyMode);
  $('routingGateway')?.classList.toggle('hidden', !enabled);
  $('gatewayKeyField')?.classList.remove('hidden');
  $('gatewayModelField')?.classList.toggle('hidden', keyMode);
  if (!enabled) return;
  unified ? renderUnifiedRoute(group) : keyMode ? renderKeyRoute(group) : renderRoutes(group);
}
function renderKeyRoute(group = 1) {
  const $ = id => routeElement(id, group);
  const routing = routingState(group);
  const saving = group === 3 ? thirdRouteSaving : group === 2 ? secondaryRouteSaving : unifiedRouteSaving;
  const route = routing.keyRoute || {};
  const provider = appState.providers.find(item => item.id === route.providerId);
  const keys = provider?.apiKeys || [];
  const keyIndex = keys.findIndex(item => item.key === route.apiKey);
  const models = keyIndex >= 0 ? [...new Set(route.models || [])].sort() : [];
  $('unifiedRoute').innerHTML = routeMarkup(`<div class="unified-card"><div class="unified-field"><label>站点<select id="keyRouteProvider"><option value="">选择站点</option>${appState.providers.map(item => `<option value="${escapeHtml(item.id)}" ${item.id === route.providerId ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}</select></label></div><div class="unified-field"><label>Key<select id="keyRouteKey"><option value="">${provider ? '选择 Key' : '先选择站点'}</option>${keys.map((item, index) => `<option value="${index}" ${index === keyIndex ? 'selected' : ''}>${escapeHtml(item.remark || `Key ${index + 1}`)}</option>`).join('')}</select></label></div><div class="unified-caption">客户端仍使用 API Pet 本地 Key，API Pet 会转换为所选站点 Key</div><div class="unified-caption">可用模型：${models.length ? models.map(escapeHtml).join('、') : '暂无可用模型'}</div></div>`, group);
  $('keyRouteProvider').disabled = saving;
  $('keyRouteKey').disabled = saving || !provider || !keys.length;
  $('keyRouteProvider').onchange = () => saveKeyRoute({ providerId: $('keyRouteProvider').value }, '站点已选择，请选择 Key', group);
  $('keyRouteKey').onchange = () => saveKeyRoute({ providerId: route.providerId, keyIndex: $('keyRouteKey').value }, '站点 Key 已保存，模型列表已更新', group);
}
async function saveKeyRoute(input, message, group = 1) {
  if (group === 3 ? thirdRouteSaving : group === 2 ? secondaryRouteSaving : unifiedRouteSaving) return;
  if (group === 3) thirdRouteSaving = true; else if (group === 2) secondaryRouteSaving = true; else unifiedRouteSaving = true;
  renderKeyRoute(group);
  try {
    appState = await window.apiPet.setKeyRoute(input, group);
    toast(message);
  } catch (error) {
    try { appState = await window.apiPet.getState(); } catch {}
    toast(`更新指定 Key 路由失败：${error.message}`);
  } finally {
    if (group === 3) thirdRouteSaving = false; else if (group === 2) secondaryRouteSaving = false; else unifiedRouteSaving = false;
    renderMode();
  }
}
function renderUnifiedRoute(group = 1) {
  const $ = id => routeElement(id, group);
  const routing = routingState(group);
  const saving = group === 3 ? thirdRouteSaving : group === 2 ? secondaryRouteSaving : unifiedRouteSaving;
  const route = routing.unifiedRoute || {};
  const provider = appState.providers.find(item => item.id === route.providerId);
  const keys = provider?.apiKeys || [];
  const keyIndex = Object.prototype.hasOwnProperty.call(route, 'apiKey')
    ? keys.findIndex(item => item.key === route.apiKey) : keys.findIndex(item => item.enabled !== false);
  const models = keyIndex >= 0 ? [...new Set(route.models || provider?.models || [])].sort() : [];
  $('unifiedRoute').innerHTML = routeMarkup(`<div class="unified-card"><div class="unified-field"><label>站点<select id="unifiedProvider"><option value="">选择站点</option>${appState.providers.map(item => `<option value="${escapeHtml(item.id)}" ${item.id === route.providerId ? 'selected' : ''}>${escapeHtml(item.name)}</option>`).join('')}</select></label></div><div class="unified-field"><label>Key<select id="unifiedKeySelect"><option value="">${provider ? '选择 Key' : '先选择站点'}</option>${keys.map((item, index) => `<option value="${index}" ${index === keyIndex ? 'selected' : ''}>${escapeHtml(item.remark || `Key ${index + 1}`)}</option>`).join('')}</select></label></div><div class="unified-field"><label>模型<select id="unifiedTargetModel"><option value="">${saving ? '正在更新…' : keyIndex < 0 ? '先选择 Key' : models.length ? '选择模型' : '暂无可用模型'}</option>${models.map(model => `<option value="${escapeHtml(model)}" ${model === route.model ? 'selected' : ''}>${escapeHtml(model)}</option>`).join('')}</select></label></div><div class="unified-caption">客户端模型为 <b>Pet model</b></div></div>`, group);
  $('unifiedProvider').disabled = saving;
  $('unifiedKeySelect').disabled = saving || !provider || !keys.length;
  $('unifiedTargetModel').disabled = saving || !models.length;
  $('unifiedProvider').onchange = () => saveUnifiedRoute({ providerId: $('unifiedProvider').value }, '站点已选择，请选择 Key', group);
  $('unifiedKeySelect').onchange = () => saveUnifiedRoute({ providerId: route.providerId, keyIndex: $('unifiedKeySelect').value }, 'Key 已选择，模型列表已更新', group);
  $('unifiedTargetModel').onchange = () => saveUnifiedRoute({ providerId: route.providerId, model: $('unifiedTargetModel').value }, '固定模型已保存', group);
}
async function saveUnifiedRoute(input, message, group = 1) {
  if (group === 3 ? thirdRouteSaving : group === 2 ? secondaryRouteSaving : unifiedRouteSaving) return;
  if (group === 3) thirdRouteSaving = true; else if (group === 2) secondaryRouteSaving = true; else unifiedRouteSaving = true;
  renderUnifiedRoute(group);
  try {
    appState = await window.apiPet.setUnifiedRoute(input, group);
    toast(message);
  } catch (error) {
    try { appState = await window.apiPet.getState(); } catch {}
    toast(`更新固定模型路由失败：${error.message}`);
  } finally {
    if (group === 3) thirdRouteSaving = false; else if (group === 2) secondaryRouteSaving = false; else unifiedRouteSaving = false;
    renderMode();
  }
}
function renderRoutes(group = 1) {
  const $ = id => routeElement(id, group);
  const routing = routingState(group);
  const models = [...new Set(appState.providers.flatMap(provider => provider.models || []))].sort();
  $('routes').innerHTML = models.length ? models.map(model => { const selected = routing.routes[model] || ''; const options = appState.providers.filter(provider => (provider.models || []).includes(model)).map(provider => `<option value="${provider.id}" ${selected === provider.id ? 'selected' : ''}>${escapeHtml(provider.name)}</option>`).join(''); return `<div class="route-row"><b>${escapeHtml(model)}</b><select data-model="${escapeHtml(model)}"><option value="">自动选择</option>${options}</select></div>`; }).join('') : '<div style="font-size:11px;color:#a88b98;padding:8px 0">测试 Provider 后会在这里显示模型路由</div>';
  $('routes').querySelectorAll('select').forEach(select => { select.onchange = async () => { appState = await window.apiPet.setRoute({ model: select.dataset.model, providerId: select.value }, group); toast('路由已保存'); }; });
}
function fillProviderDialog(provider = {}) {
  ensureTokenRemarkField();
  // A Provider can be saved before its first API key is available.
  const legacyKeyInput = $('providerKey');
  if (legacyKeyInput) legacyKeyInput.required = false;
  $('quickEntryField').classList.toggle('hidden', Boolean(provider.id));
  $('quickEntry').value = '';
  $('providerId').value = provider.id || '';
  $('providerName').value = provider.name || '';
  $('loginUrl').value = provider.loginUrl || provider.baseUrl || '';
  $('requestUrl').value = provider.requestUrl || '';
  providerTokenRows = Array.isArray(provider.apiKeys) && provider.apiKeys.length
    ? provider.apiKeys.map(item => ({ key: item.key || '', remark: item.remark || '', enabled: item.enabled !== false }))
    : [{ key: provider.apiKey || '', remark: provider.tokenRemark || '', enabled: true }];
  renderTokenRows();
  $('accountToken').value = provider.accountToken || '';
  $('accountUserId').value = provider.accountUserId || '';
  const visibleProviderTypes = ['none', 'sub2api', 'new-api', 'aihub'];
  $('balanceAdapter').value = visibleProviderTypes.includes(provider.balanceAdapter) ? provider.balanceAdapter : 'none';
  $('balanceUrl').value = provider.balanceUrl || '';
  $('balanceMethod').value = provider.balanceMethod || 'GET';
  $('balancePath').value = provider.balancePath || 'data.balance';
  currencyDetectionToken += 1;
  const currency = window.ProviderCurrency.currencySettings(provider);
  $('currencyMode').value = currency.currencyMode;
  $('currency').value = currency.currency;
  draftDetectedCurrency = currency.detectedCurrency;
  draftCurrencyDetection = currency.currencyDetection;
  updateProviderTypeFields();
  if (currency.currencyMode === 'auto' && $('balanceAdapter').value !== 'none') detectProviderCurrency();
}
function updateProviderTypeFields() {
  const type = $('balanceAdapter').value;
  const skipBalance = type === 'none';
  const supportsAccountLogin = ['sub2api', 'new-api', 'aihub'].includes(type);
  $('accountTokenField').classList.toggle('hidden', !supportsAccountLogin);
  $('accountUserIdField').classList.toggle('hidden', type !== 'new-api');
  ['balanceUrlField', 'balanceMethodField', 'balancePathField'].forEach(id => $(id)?.classList.toggle('hidden', supportsAccountLogin || skipBalance));
  $('currency').closest('label').classList.toggle('hidden', skipBalance);
  ['connectAccountInDialog', 'importProviderTokens'].forEach(id => $(id)?.classList.toggle('hidden', skipBalance));
  updateCurrencyFields();
}
function updateCurrencyFields() {
  const manual = $('currencyMode').value === 'manual';
  $('currency').classList.toggle('hidden', !manual);
  $('currency').required = manual && $('balanceAdapter').value !== 'none';
  $('currencyStatus').textContent = manual ? '' : draftCurrencyDetection === 'detecting' ? '正在检测…'
    : draftCurrencyDetection === 'detected' ? `已检测：${draftDetectedCurrency}`
    : draftCurrencyDetection === 'failed' ? `未检测到币种，${draftDetectedCurrency ? `保留 ${draftDetectedCurrency}` : '暂用 $'}；可选择手动输入`
    : '连接账户或刷新余额时检测';
}
async function detectProviderCurrency() {
  if ($('currencyMode').value !== 'auto' || $('balanceAdapter').value === 'none') return;
  const token = ++currencyDetectionToken;
  const input = { ...collectProviderDraft(), id: editingId };
  const signature = [editingId, input.loginUrl, input.balanceAdapter, input.accountToken, input.accountUserId].join('\n');
  draftCurrencyDetection = 'detecting'; updateCurrencyFields();
  try {
    const result = await window.apiPet.detectProviderCurrency(input);
    if (!dialog.open || [editingId, $('loginUrl').value.trim(), $('balanceAdapter').value, $('accountToken').value.trim(), $('accountUserId').value.trim()].join('\n') !== signature) return;
    if (result.credentials) {
      draftAccountData = { ...draftAccountData, ...result.credentials };
      $('accountToken').value = result.credentials.accountToken || '';
    }
    if (token !== currencyDetectionToken || $('currencyMode').value !== 'auto') return;
    draftCurrencyDetection = result.ok ? result.currencyDetection : 'failed';
    if (result.detectedCurrency) { draftDetectedCurrency = result.detectedCurrency; $('currency').value = result.detectedCurrency; }
  } catch { if (token === currencyDetectionToken) draftCurrencyDetection = 'failed'; }
  finally {
    if (token === currencyDetectionToken) {
      if (draftCurrencyDetection === 'detecting') draftCurrencyDetection = 'pending';
      updateCurrencyFields();
    }
  }
}
function ensureTokenRemarkField() {
  if ($('tokenFields')) return;
  const keyInput = $('providerKey');
  const keyLabel = keyInput?.closest('label');
  if (!keyLabel) return;
  const fields = document.createElement('div');
  fields.id = 'tokenFields';
  fields.className = 'token-fields';
  keyLabel.parentNode.insertBefore(fields, keyLabel);
  keyLabel.remove();
}
function renderTokenRows() {
  const fields = $('tokenFields');
  if (!fields) return;
  fields.innerHTML = `<div class="token-row token-header"><span></span><div class="token-column-head"><span class="token-field-title">API Key</span></div><div class="token-column-head"><span class="token-field-title">令牌备注</span></div><div class="token-row-actions token-header-actions"><button type="button" id="importProviderTokens" class="ghost small token-import">导入令牌</button></div></div>${providerTokenRows.map((row, index) => `<div class="token-row" data-token-index="${index}"><input class="token-enabled" type="checkbox" title="使用此 API Key" ${row.enabled !== false ? 'checked' : ''}><div class="token-column"><div class="secret-input"><input id="token-key-${index}" class="token-key" type="password" value="${escapeHtml(row.key)}" placeholder="sk-xxxxxxxx"><button type="button" class="toggle-token-key toggle-secret" aria-label="显示 API Key" title="显示 API Key"><span class="eye-icon" aria-hidden="true"></span></button></div></div><div class="token-column"><input id="token-remark-${index}" class="token-remark" value="${escapeHtml(row.remark)}" placeholder="例如 主账号 / GPT 专用"></div><div class="token-row-actions"><div class="token-row-action-buttons"><button type="button" class="test-token" title="立即测试此 API Key" aria-label="立即测试此 API Key">ϟ</button><button type="button" class="add-token" title="增加 API Key">＋</button><button type="button" class="remove-token" title="删除 API Key" ${providerTokenRows.length <= 1 ? 'disabled' : ''}>−</button></div></div></div>`).join('')}`;
  $('importProviderTokens')?.addEventListener('click', importProviderTokens);
  fields.querySelectorAll('.token-row[data-token-index]').forEach(row => {
    const index = Number(row.dataset.tokenIndex);
    row.querySelector('.token-key').oninput = event => { providerTokenRows[index].key = event.target.value; };
    row.querySelector('.token-remark').oninput = event => { providerTokenRows[index].remark = event.target.value; };
    row.querySelector('.token-enabled').onchange = event => {
      if (event.target.checked) providerTokenRows.forEach((item, itemIndex) => { item.enabled = itemIndex === index; });
      else providerTokenRows[index].enabled = true;
      renderTokenRows();
    };
    row.querySelector('.add-token').onclick = () => { providerTokenRows.splice(index + 1, 0, { key: '', remark: '', enabled: false }); renderTokenRows(); };
    row.querySelector('.remove-token').onclick = () => {
      if (providerTokenRows.length <= 1) return;
      const removedSelected = providerTokenRows[index].enabled;
      providerTokenRows.splice(index, 1);
      if (removedSelected) providerTokenRows[Math.min(index, providerTokenRows.length - 1)].enabled = true;
      renderTokenRows();
    };
    row.querySelector('.toggle-token-key').onclick = () => { const input = row.querySelector('.token-key'); input.type = input.type === 'password' ? 'text' : 'password'; };
    row.querySelector('.test-token').onclick = () => testProviderToken(index, row.querySelector('.test-token'));
  });
  updateProviderTypeFields();
}
async function testProviderToken(index, button) {
  const key = String($(`token-key-${index}`)?.value || providerTokenRows[index]?.key || '').trim();
  if (!key) { toast('请先填写 API Key'); return; }
  button.disabled = true;
  button.textContent = '…';
  button.title = '正在测试此 API Key';
  try {
    const result = await window.apiPet.testProviderKey({ provider: collectProviderDraft(), apiKey: key });
    if (result.ok) {
      button.textContent = '✓';
      button.title = `测试成功，获取 ${result.models.length} 个模型`;
      toast(`API Key 可用，获取 ${result.models.length} 个模型`);
    } else {
      button.textContent = '×';
      button.title = `测试失败：${result.error}`;
      toast(`API Key 测试失败：${result.error}`);
    }
  } catch (error) {
    button.textContent = '×';
    button.title = `测试失败：${error?.message || error}`;
    toast(`API Key 测试失败：${error?.message || error}`);
  } finally {
    button.disabled = false;
  }
}
function recognizeProviderQuickEntry() {
  const text = $('quickEntry').value.trim();
  if (!text) { toast('请先粘贴站点信息'); return; }
  const result = window.ProviderQuickEntry.parse(text);
  if (result.name) $('providerName').value = result.name;
  if (result.loginUrl) $('loginUrl').value = result.loginUrl;
  if (result.apiKey) {
    const index = Math.max(0, providerTokenRows.findIndex(row => row.enabled));
    providerTokenRows[index].key = result.apiKey;
    renderTokenRows();
  }
  const missing = [[result.loginUrl, '登录地址'], [result.apiKey, 'API Key']].filter(([value]) => !value).map(([, label]) => label);
  if (missing.length === 2 && !result.name) toast('未识别到站点信息，请粘贴网址和 API Key');
  else toast(missing.length ? `已填写识别到的信息；未识别到${missing.join('、')}，请手动补充` : '已识别并填写名称、登录地址和 API Key，请核对后保存');
}
async function importProviderTokens() {
  const button = $('importProviderTokens');
  button.disabled = true;
  button.textContent = '正在导入…';
  try {
    const result = await window.apiPet.importProviderTokens({ provider: collectProviderDraft() });
    if (!result.ok) { toast(result.error || '导入令牌失败'); return; }
    if (result.credentials) {
      draftAccountData = { ...draftAccountData, ...result.credentials };
      $('accountToken').value = result.credentials.accountToken || '';
      $('accountUserId').value = result.credentials.accountUserId || '';
    }
    const selectedKey = providerTokenRows.find(row => row.enabled)?.key || '';
    const selectedIndex = result.tokens.findIndex(token => token.key === selectedKey);
    providerTokenRows = result.tokens.map((token, index) => ({ key: token.key, remark: token.name, enabled: index === (selectedIndex >= 0 ? selectedIndex : 0) }));
    renderTokenRows();
    toast(`已导入 ${providerTokenRows.length} 个令牌；点击“保存并测试”后生效`);
  } catch (error) {
    toast(String(error?.message || error));
  } finally {
    const currentButton = $('importProviderTokens');
    if (currentButton) { currentButton.disabled = false; currentButton.textContent = '导入令牌'; }
  }
}
function collectProviderDraft() {
  return {
    name: $('providerName').value.trim(),
    loginUrl: $('loginUrl').value.trim(),
    requestUrl: $('requestUrl').value.trim(),
    balanceAdapter: $('balanceAdapter').value || 'none',
    accountToken: $('accountToken').value.trim(),
    accountRefreshToken: draftAccountData?.accountRefreshToken || appState.providers.find(provider => provider.id === editingId)?.accountRefreshToken || '',
    accountBrowserId: draftAccountData?.accountBrowserId || appState.providers.find(provider => provider.id === editingId)?.accountBrowserId || '',
    accountUserId: $('accountUserId').value.trim(),
    accountCookie: draftAccountData?.accountCookie || appState.providers.find(provider => provider.id === editingId)?.accountCookie || '',
    accountSession: draftAccountData?.accountSession || appState.providers.find(provider => provider.id === editingId)?.accountSession || '',
    currency: $('currency').value.trim(),
    currencyMode: $('currencyMode').value,
    detectedCurrency: draftDetectedCurrency,
    currencyDetection: draftCurrencyDetection === 'detecting' ? 'pending' : draftCurrencyDetection
  };
}
function openEdit(provider) { editingId = provider.id; draftAccountData = null; $('dialogTitle').textContent = '编辑 Provider'; fillProviderDialog(provider); appRoot.classList.add('provider-dialog-open'); dialog.showModal(); }
function openAdd() { editingId = null; draftAccountData = null; $('dialogTitle').textContent = '添加 Provider'; fillProviderDialog(); appRoot.classList.add('provider-dialog-open'); dialog.showModal(); }
async function saveProviderAndTest() {
  const form = $('providerForm');
  if (!form.reportValidity()) return;
  const apiKeys = providerTokenRows.map(row => ({ key: String(row.key || '').trim(), remark: String(row.remark || '').trim(), enabled: row.enabled !== false })).filter(row => row.key);
  appState = await window.apiPet.saveProvider({ id: editingId, name: $('providerName').value, loginUrl: $('loginUrl').value, requestUrl: $('requestUrl').value, apiKeys, apiKey: apiKeys.find(row => row.enabled)?.key || apiKeys[0]?.key || '', tokenRemark: apiKeys.find(row => row.enabled)?.remark || '', accountToken: $('accountToken').value, accountRefreshToken: draftAccountData?.accountRefreshToken || '', accountCookie: draftAccountData?.accountCookie || '', accountSession: draftAccountData?.accountSession || '', accountUserId: $('accountUserId').value, accountBrowserId: draftAccountData?.accountBrowserId || appState.providers.find(provider => provider.id === editingId)?.accountBrowserId || '', accountStats: draftAccountData?.accountStats || null, balance: draftAccountData?.balance || null, balanceAdapter: $('balanceAdapter').value, balanceUrl: $('balanceUrl').value, balanceMethod: $('balanceMethod').value, balancePath: $('balancePath').value, currency: $('currency').value.trim(), currencyMode: $('currencyMode').value, detectedCurrency: draftDetectedCurrency, currencyDetection: draftCurrencyDetection === 'detecting' ? 'pending' : draftCurrencyDetection });
  dialog.close();
  render();
  const provider = appState.providers.find(item => item.id === editingId) || appState.providers.at(-1);
  if (provider && provider.apiKey) await testProvider(provider.id);
  else toast('Provider 已保存；添加 API Key 后再测试连接');
}
async function testProvider(id) {
  if (providerTestsActive === 0) connectionAnimationPlayed = false;
  providerTestsActive += 1;
  updatePetAnimation();
  toast('正在测试连接…');
  try {
    const result = await window.apiPet.testProvider(id);
    appState = result.state;
    render();
    toast(result.ok ? `连接成功，获取 ${result.models.length} 个模型` : `连接失败：${result.error}`);
    return result;
  } finally {
    providerTestsActive = Math.max(0, providerTestsActive - 1);
    if (providerTestsActive === 0) connectionAnimationPlayed = false;
    updatePetAnimation();
  }
}
async function refreshBalance(id) {
  beginManualBalanceQuery();
  toast('正在查询余额…');
  try {
    appState = await window.apiPet.refreshProviderBalance(id);
    render();
    toast('余额信息已更新');
  } finally {
    endManualBalanceQuery();
  }
}
async function connectProviderAccount(id, loginUrl = '', { silent = false, useDraft = false, keepWindowOpen = false } = {}) {
  if (connectingAccounts === 0) connectionAnimationPlayed = false;
  connectingAccounts += 1;
  updatePetAnimation();
  if (!silent) toast('请在打开的窗口中登录站点账户…');
  try {
    const input = useDraft || !id
      ? { id: id || '', loginUrl, provider: collectProviderDraft() } : { id, loginUrl };
    const result = keepWindowOpen
      ? await window.apiPet.openProviderLogin(input)
      : await window.apiPet.connectProviderAccount(input);
    appState = result.state;
    if (result.ok && dialog.open && editingId === id && result.provider) {
      draftAccountData = result.provider;
      $('accountToken').value = result.provider.accountToken || '';
      $('accountUserId').value = result.provider.accountUserId || '';
      if (result.provider.balanceAdapter) {
        $('balanceAdapter').value = result.provider.balanceAdapter;
        updateProviderTypeFields();
      }
    } else if (result.ok && editingId === id) {
      $('accountToken').value = appState.providers.find(provider => provider.id === id)?.accountToken || '';
      $('accountUserId').value = appState.providers.find(provider => provider.id === id)?.accountUserId || '';
    }
    if (result.ok && dialog.open && (!id || editingId === id)) {
      currencyDetectionToken += 1;
      const currency = window.ProviderCurrency.currencySettings(result.provider || appState.providers.find(provider => provider.id === id));
      draftDetectedCurrency = currency.detectedCurrency;
      draftCurrencyDetection = currency.currencyDetection;
      if ($('currencyMode').value === 'auto') $('currency').value = currency.currency;
      updateCurrencyFields();
    }
    render();
    if (!silent) toast(result.ok ? result.openedOnly ? '已在内置浏览器打开站点' : `账户已连接，余额和${['new-api', 'sub2api'].includes(result.provider?.balanceAdapter || appState.providers.find(provider => provider.id === id)?.balanceAdapter) ? '24小时' : '今日'}统计已更新` : `连接失败：${result.error}`);
    return result;
  } finally {
    connectingAccounts = Math.max(0, connectingAccounts - 1);
    if (connectingAccounts === 0) connectionAnimationPlayed = false;
    updatePetAnimation();
  }
}
async function refreshAllProviderAccounts() {
  const button = $('refreshAllAccounts');
  const providers = appState.providers.filter(provider => ['sub2api', 'new-api', 'aihub'].includes(provider.balanceAdapter));
  if (!providers.length || refreshingAllAccounts) return;
  refreshingAllAccounts = true;
  button.disabled = true;
  let succeeded = 0;
  let failed = 0;
  try {
    for (let index = 0; index < providers.length; index += 1) {
      const provider = providers[index];
      button.textContent = `连接中 ${index + 1}/${providers.length}`;
      toast(`正在连接 ${provider.name}（${index + 1}/${providers.length}）…`);
      try {
        const result = await connectProviderAccount(provider.id, '', { silent: true });
        if (result?.ok) succeeded += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    }
    toast(`账户刷新完成：成功 ${succeeded} 个，失败 ${failed} 个，跳过 ${appState.providers.length - providers.length} 个`);
  } finally {
    refreshingAllAccounts = false;
    button.textContent = '一键刷新账户';
    button.disabled = appState.providers.every(provider => !['sub2api', 'new-api', 'aihub'].includes(provider.balanceAdapter));
  }
}
async function refreshAllProviderBalances() {
  const providers = appState.providers.filter(provider => provider.balanceAdapter !== 'none');
  if (!providers.length || refreshingAllBalances) return;
  refreshingAllBalances = true;
  updateBalanceRefreshButtons();
  beginManualBalanceQuery();
  toast('正在刷新所有站点余额…');
  try {
    appState = await window.apiPet.refreshAllBalances();
    render();
    const succeeded = providers.filter(provider => appState.providers.find(item => item.id === provider.id)?.balance?.apiStatus === 'online').length;
    const failed = providers.length - succeeded;
    toast(`余额刷新完成：成功 ${succeeded} 个，失败 ${failed} 个，跳过 ${appState.providers.filter(provider => provider.balanceAdapter === 'none').length} 个`);
  } catch (error) {
    try { appState = await window.apiPet.getState(); render(); } catch {}
    toast(`余额刷新失败：${error?.message || error}`);
  } finally {
    refreshingAllBalances = false;
    updateBalanceRefreshButtons();
    endManualBalanceQuery();
  }
}
let chatHistory = [];
const chatReplyObjectUrls = new Set();
function releaseChatReplyImages() {
  for (const url of chatReplyObjectUrls) URL.revokeObjectURL(url);
  chatReplyObjectUrls.clear();
}
window.addEventListener('unload', releaseChatReplyImages);
function clearChatContext() {
  if (chatSending) return;
  chatHistory = [];
  const empty = document.createElement('div');
  empty.className = 'chat-empty';
  empty.textContent = '输入消息，开始对话';
  $('chatMessages').replaceChildren(empty);
  document.querySelectorAll('.image-viewer').forEach(viewer => { viewer.close(); viewer.remove(); });
  releaseChatReplyImages();
  toast('对话记录和上下文已清空');
  $('chatInput').focus();
}
function currentChatFormat() {
  const format = appState?.chatFormat;
  return ['chat/completions', 'gemini'].includes(format) ? format : 'responses';
}
function currentChatModel() {
  const site = getChatSite();
  if (!site || currentChatKeyIndex() == null || chatModelsLoading
      || chatFetchedProviderId !== site.id || chatFetchedKeyIndex !== currentChatKeyIndex()) return '';
  return chatModelSelection;
}
function getChatSite() {
  const provider = appState?.providers?.find(item => item.id === chatSiteSelection);
  return provider || null;
}
function currentChatProviderId() {
  return getChatSite()?.id || '';
}
function currentChatKeyIndex() {
  return chatKeySelection === '' ? null : Number(chatKeySelection);
}
function ensureChatTargetMenu() {
  if ($('chatSite') && $('chatModel')) return;
  const messages = $('chatMessages');
  if (!messages) return;
  const wrapper = document.createElement('div');
  wrapper.className = 'chat-targets';
  wrapper.innerHTML = '<label class="chat-target-label">站点<select id="chatSite"><option value="" disabled hidden>选择站点</option></select></label><label class="chat-target-label">Key<select id="chatKey"><option value="">先选择站点</option></select></label><label class="chat-target-label">模型<select id="chatModel"><option value="">先选择站点</option></select></label>';
  messages.before(wrapper);
  $('chatSite').onchange = async () => {
    chatSiteSelection = $('chatSite').value;
    localStorage.setItem('api-pet-chat-site', chatSiteSelection);
    chatKeySelection = '';
    chatFetchedModels = [];
    chatFetchedProviderId = '';
    chatFetchedKeyIndex = -1;
    chatModelSelection = '';
    localStorage.setItem('api-pet-chat-model', '');
    chatModelsLoading = false;
    chatModelFetchToken += 1;
    renderChatTargetMenu();
    updateChatModelLabel();
  };
  $('chatKey').onchange = async () => {
    chatKeySelection = $('chatKey').value;
    chatFetchedModels = [];
    chatFetchedProviderId = '';
    chatFetchedKeyIndex = -1;
    chatModelSelection = '';
    localStorage.setItem('api-pet-chat-model', '');
    const providerId = chatSiteSelection;
    const keyIndex = currentChatKeyIndex();
    const fetchToken = ++chatModelFetchToken;
    if (!providerId || keyIndex == null) {
      renderChatTargetMenu();
      updateChatModelLabel();
      return;
    }
    chatModelsLoading = true;
    renderChatTargetMenu();
    updateChatModelLabel();
    if (providerTestsActive === 0) connectionAnimationPlayed = false;
    providerTestsActive += 1;
    updatePetAnimation();
    toast('正在使用所选 Key 获取模型…');
    try {
      const result = await window.apiPet.getChatModels({ providerId, keyIndex });
      if (fetchToken !== chatModelFetchToken) return;
      if (!result.ok) throw new Error(result.error || '无法获取模型列表');
      const models = result.models || [];
      chatFetchedModels = models;
      chatFetchedProviderId = providerId;
      chatFetchedKeyIndex = keyIndex;
      chatModelSelection = models[0] || '';
      localStorage.setItem('api-pet-chat-model', chatModelSelection);
      toast(`已获取 ${models.length} 个模型`);
    } catch (error) {
      if (fetchToken === chatModelFetchToken) {
        chatKeySelection = '';
        chatModelSelection = '';
        localStorage.setItem('api-pet-chat-model', '');
        toast(`获取模型失败：${error.message}`);
      }
    } finally {
      if (fetchToken === chatModelFetchToken) {
        chatModelsLoading = false;
        renderChatTargetMenu();
        updateChatModelLabel();
      }
      providerTestsActive = Math.max(0, providerTestsActive - 1);
      if (providerTestsActive === 0) connectionAnimationPlayed = false;
      updatePetAnimation();
    }
  };
  $('chatModel').onchange = () => {
    chatModelSelection = $('chatModel').value;
    localStorage.setItem('api-pet-chat-model', chatModelSelection);
    updateChatModelLabel();
  };
}
function renderChatTargetMenu() {
  const siteSelect = $('chatSite');
  const keySelect = $('chatKey');
  const modelSelect = $('chatModel');
  if (!siteSelect || !keySelect || !modelSelect || !appState) return;
  siteSelect.disabled = chatSending;
  const sites = appState.providers || [];
  const selectedSite = sites.find(provider => provider.id === chatSiteSelection);
  const keys = selectedSite?.apiKeys || (selectedSite?.apiKey ? [{ key: selectedSite.apiKey, remark: selectedSite.tokenRemark || '' }] : []);
  const keyIndex = currentChatKeyIndex();
  const hasFetchedSelection = chatFetchedProviderId === selectedSite?.id && chatFetchedKeyIndex === keyIndex;
  const models = selectedSite && keyIndex != null && hasFetchedSelection
    ? [...new Set(chatFetchedModels)].sort() : [];
  siteSelect.innerHTML = `<option value="" disabled hidden>${sites.length ? '选择站点' : '请先添加站点'}</option>${sites.map(provider => `<option value="${escapeHtml(provider.id)}">${escapeHtml(provider.name)}</option>`).join('')}`;
  keySelect.innerHTML = selectedSite
    ? `<option value="">选择 Key</option>${keys.map((key, index) => `<option value="${index}">${escapeHtml(key.remark || `Key ${index + 1}`)}</option>`).join('')}`
    : '<option value="">先选择站点</option>';
  keySelect.disabled = !selectedSite;
  if (!selectedSite) {
    modelSelect.innerHTML = '<option value="">先选择站点</option>';
    modelSelect.disabled = true;
  } else if (chatModelsLoading) {
    modelSelect.innerHTML = '<option value="">正在获取模型…</option>';
    modelSelect.disabled = true;
  } else if (selectedSite && keyIndex == null) {
    modelSelect.innerHTML = '<option value="">先选择 Key</option>';
    modelSelect.disabled = true;
  } else if (selectedSite && !hasFetchedSelection) {
    modelSelect.innerHTML = '<option value="">选择 Key 获取模型</option>';
    modelSelect.disabled = true;
  } else {
    modelSelect.disabled = !models.length;
    modelSelect.innerHTML = models.length
      ? models.map(model => `<option value="${escapeHtml(model)}">${escapeHtml(model)}</option>`).join('')
      : '<option value="">暂无可用模型</option>';
  }
  chatSiteSelection = sites.some(provider => provider.id === chatSiteSelection) ? chatSiteSelection : '';
  chatModelSelection = models.includes(chatModelSelection) ? chatModelSelection : (models[0] || '');
  siteSelect.value = chatSiteSelection;
  keySelect.value = selectedSite && keys[keyIndex] ? String(keyIndex) : '';
  if (!chatModelsLoading) modelSelect.value = chatModelSelection;
  if (chatSending) [siteSelect, keySelect, modelSelect].forEach(select => { select.disabled = true; });
}
function currentDrawingModel() {
  return currentChatModel();
}
function drawingRequestLabel(model) {
  const labels = {
    generic: 'Openai兼容格式',
    gemini: 'Gemini格式',
    seedream: 'Seedream格式',
    grok: 'Grok格式',
    'grok-json': 'Grok JSON格式',
    'sense-lite': 'SenseNova格式',
    'sense-fast': 'SenseNova格式'
  };
  return labels[imageConfig.modelKind(model)] || 'Openai兼容格式';
}
function renderDrawingParameters() {
  let parameters = $('drawingParameters');
  if (!parameters) {
    parameters = document.createElement('div');
    parameters.id = 'drawingParameters';
    parameters.className = 'drawing-parameters hidden';
    $('chatForm').before(parameters);
    parameters.addEventListener('change', event => {
      const field = event.target.dataset.drawing;
      if (!field) return;
      drawingOptions[field] = ['width', 'height', 'count'].includes(field) ? Number(event.target.value)
        : ['watermark', 'promptExtend'].includes(field) ? event.target.value === 'on' : event.target.value;
      renderDrawingParameters();
    });
  }
  const drawing = $('chatMode').value === 'image';
  parameters.classList.toggle('hidden', !drawing);
  if (!drawing) return;
  const model = currentDrawingModel(), kind = imageConfig.modelKind(model);
  if (['gemini', 'sense-fast'].includes(kind) && drawingOptions.resolution === 'custom') drawingOptions.resolution = '1K';
  const selection = imageConfig.getImageSizeSelection({ ...drawingOptions, model });
  Object.assign(drawingOptions, selection);
  if (kind === 'sense-lite') drawingOptions.count = 1;
  const sizes = imageConfig.getImageSizeOptions(model, selection.resolution);
  const field = (label, key, options) => `<label>${label}<select data-drawing="${key}" ${chatSending ? 'disabled' : ''}>${options.map(([value, text]) => `<option value="${value}" ${String(drawingOptions[key]) === String(value) ? 'selected' : ''}>${text}</option>`).join('')}</select></label>`;
  const resolutions = sizes.resolutions.map(value => [value, value === 'auto' ? '自动' : value]);
  if (!['gemini', 'grok', 'grok-json', 'sense-fast'].includes(kind)) resolutions.push(['custom', '自定义']);
  let html = field('分辨率', 'resolution', resolutions);
  if (selection.resolution === 'custom') {
    for (const key of ['width', 'height']) html += `<label>${key === 'width' ? '宽度' : '高度'}<input type="number" data-drawing="${key}" min="${kind === 'sense-lite' ? 512 : 1}" max="${kind === 'sense-lite' ? 4096 : 16384}" step="${kind === 'sense-lite' ? 32 : 1}" value="${selection[key]}" ${chatSending ? 'disabled' : ''}></label>`;
  } else if (selection.resolution !== 'auto' || kind === 'gemini') html += field('比例', 'ratio', sizes.ratios.map(value => [value, value]));
  if (kind.startsWith('sense')) {
    html += field('水印', 'watermark', [['on', '开'], ['off', '关']]);
    if (kind === 'sense-lite') {
      html += field('自动润色', 'promptExtend', [['on', '开'], ['off', '关']]);
      html += field('输出格式', 'outputFormat', [['png', 'PNG'], ['jpeg', 'JPEG'], ['webp', 'WebP']]);
    }
  } else if (kind !== 'gemini') {
    const qualities = kind === 'grok-json' ? [['medium', '中'], ['low', '低'], ['auto', '自动']] : [['high', '高'], ['medium', '中'], ['low', '低'], ['auto', '自动']];
    if (!qualities.some(([value]) => value === drawingOptions.quality)) drawingOptions.quality = 'auto';
    html += field('质量', 'quality', qualities);
  }
  html += field('数量', 'count', (kind === 'sense-lite' ? [1] : [1, 2, 3, 4, 5]).map(value => [value, `${value} 张`]));
  if (kind !== 'gemini' && kind !== 'seedream') html += field('返回方式', 'responseFormat', [['url', 'URL'], ['b64_json', 'Base64']]);
  if (chatImages.length && ['generic', 'grok', 'grok-json'].includes(kind)) html += field('图生图接口', 'editEndpoint', [['auto', '自动'], ['edits', 'edits'], ['generations', 'generations']]);
  parameters.innerHTML = html;
  // Boolean controls use on/off values, while request options retain actual booleans.
  ['watermark', 'promptExtend'].forEach(key => {
    const select = parameters.querySelector(`[data-drawing="${key}"]`);
    if (select) select.value = drawingOptions[key] ? 'on' : 'off';
  });
}
function updateChatModelLabel() {
  const model = currentChatModel();
  const drawing = $('chatMode').value === 'image';
  const enabled = Boolean(model);
  const site = getChatSite();
  const targetLabel = site ? `${site.name} · ${model}` : model;
  $('chatModelLabel').textContent = enabled && model
    ? `${targetLabel}${drawing ? ` · ${chatImages.length ? '图生图' : '文生图'} · ${drawingRequestLabel(model)}` : ''}` : '请先选择可用模型';
  $('chatModelLabel').title = $('chatModelLabel').textContent;
  $('chatFormat').value = currentChatFormat();
  $('chatFormat').classList.toggle('hidden', drawing);
  $('chatFormat').disabled = chatSending || chatFormatSaving;
  $('sendChat').disabled = chatSending || chatImagesLoading > 0 || !enabled || (!drawing && chatFormatSaving);
  renderDrawingParameters();
}
async function changeChatFormat() {
  if (chatSending || chatFormatSaving) { updateChatModelLabel(); return; }
  const previous = currentChatFormat();
  const format = $('chatFormat').value;
  chatFormatSaving = true;
  appState.chatFormat = format;
  updateChatMode();
  try { appState.chatFormat = await window.apiPet.setChatFormat(format); }
  catch (error) { appState.chatFormat = previous; toast(`保存对话格式失败：${error.message}`); }
  finally { chatFormatSaving = false; updateChatMode(); }
}
function appendChatMessage(role, text, images = []) {
  const list = $('chatMessages');
  list.querySelector('.chat-empty')?.remove();
  const entry = document.createElement('div');
  entry.className = `chat-entry ${role.split(' ')[0]}`;
  const message = document.createElement('div');
  message.className = `chat-message ${role}`;
  message.textContent = text;
  if (images.length) {
    const gallery = document.createElement('div');
    gallery.className = 'chat-message-images';
    images.forEach(image => {
      const preview = document.createElement('img');
      preview.src = image.url;
      preview.alt = image.name;
      gallery.appendChild(preview);
    });
    message.appendChild(gallery);
  }
  entry.appendChild(message);
  list.appendChild(entry);
  if (role === 'user') addChatTextCopy(message, text);
  list.scrollTop = list.scrollHeight;
  return message;
}
function extractChatText(payload) {
  return ChatMessageParser.extractText(payload);
}
function chatMessageActions(message) {
  const entry = message.parentElement;
  let actions = entry.querySelector('.chat-message-actions');
  if (!actions) {
    actions = document.createElement('div');
    actions.className = 'chat-message-actions';
    entry.appendChild(actions);
  }
  return actions;
}
function addChatTextCopy(message, text) {
  if (!text?.trim()) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'chat-copy-text';
  button.title = '复制文本';
  button.setAttribute('aria-label', '复制文本');
  button.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></svg>';
  button.onclick = async () => {
    button.disabled = true;
    try { await navigator.clipboard.writeText(text); toast('已复制'); }
    catch (error) { toast(`复制失败：${error.message || error}`); }
    finally { button.disabled = false; }
  };
  chatMessageActions(message).appendChild(button);
}
function showChatElapsed(message, milliseconds) {
  const elapsed = document.createElement('div');
  elapsed.className = 'chat-elapsed';
  elapsed.textContent = `耗时 ${(Math.max(0, milliseconds) / 1000).toFixed(2)} 秒`;
  chatMessageActions(message).prepend(elapsed);
  $('chatMessages').scrollTop = $('chatMessages').scrollHeight;
}
function renderChatReply(message, parsed) {
  message.replaceChildren();
  for (const segment of parsed.segments) {
    if (segment.type === 'text') { message.appendChild(document.createTextNode(segment.text)); continue; }
    const error = () => {
      const label = document.createElement('span');
      label.className = 'chat-inline-image-error';
      label.textContent = '[图片无法显示]';
      return label;
    };
    if (segment.type === 'image-error') { message.appendChild(error()); continue; }
    const url = URL.createObjectURL(segment.blob);
    chatReplyObjectUrls.add(url);
    const preview = document.createElement('img');
    preview.className = 'chat-inline-image';
    preview.alt = segment.alt || '模型返回的图片';
    preview.src = url;
    preview.onerror = () => { preview.replaceWith(error()); URL.revokeObjectURL(url); chatReplyObjectUrls.delete(url); };
    preview.onload = () => { $('chatMessages').scrollTop = $('chatMessages').scrollHeight; };
    preview.oncontextmenu = async event => {
      event.preventDefault();
      try {
        const bytes = await segment.blob.arrayBuffer();
        const result = await window.apiPet.showInlineImageMenu({ bytes, mimeType: segment.mime });
        if (!result.ok) throw new Error(result.error || '图片操作失败');
        if (result.saved) toast('图片已保存');
        else if (result.copied) toast('图片已复制');
      } catch (error) { toast(`图片操作失败：${error.message}`); }
    };
    preview.onclick = () => {
      const viewer = document.createElement('dialog');
      viewer.className = 'image-viewer';
      const full = document.createElement('img');
      full.src = url; full.alt = preview.alt;
      full.oncontextmenu = preview.oncontextmenu;
      const close = document.createElement('button');
      close.type = 'button'; close.className = 'icon'; close.textContent = '×'; close.setAttribute('aria-label', '关闭图片预览');
      close.onclick = () => viewer.close();
      viewer.append(close, full); document.body.appendChild(viewer);
      viewer.onclose = () => viewer.remove(); viewer.showModal();
    };
    message.appendChild(preview);
  }
  addChatTextCopy(message, parsed.segments.filter(segment => segment.type === 'text').map(segment => segment.text).join(''));
  $('chatMessages').scrollTop = $('chatMessages').scrollHeight;
}
async function sendChatMessage(text) {
  const model = currentChatModel();
  if (!model) throw new Error('没有可用模型，请先测试 Provider');
  const format = currentChatFormat();
  const providerId = currentChatProviderId();
  const request = {
    model,
    format,
    providerId,
    apiKeyIndex: currentChatKeyIndex(),
    messages: chatHistory.map(item => ({ role: item.role, content: item.content })),
    input: chatHistory.some(item => Array.isArray(item.content))
      ? chatHistory.map(item => ({ role: item.role, content: Array.isArray(item.content)
        ? item.content.map(part => part.type === 'image_url'
          ? { type: 'input_image', image_url: part.image_url.url }
          : { type: 'input_text', text: part.text })
        : [{ type: 'input_text', text: item.content }] }))
      : chatHistory.map(item => `${item.role === 'user' ? '用户' : '助手'}：${item.content}`).join('\n')
  };
  const result = await window.apiPet.chatRequest(request);
  if (!result?.ok) throw new Error(result?.error || '直连请求失败');
  const payload = result.payload || {};
  const parsed = ChatMessageParser.parseResponse(payload);
  if (!parsed.historyText) throw new Error('模型返回了空内容');
  return parsed;
}
function updateChatMode() {
  const imageMode = $('chatMode').value === 'image';
  chatPanel.classList.toggle('image-mode', imageMode);
  $('chatInput').placeholder = imageMode ? '描述你想生成的图片…' : '输入你的消息…';
  $('clearChat').disabled = chatSending;
  $('chatMode').disabled = chatSending;
  $('addChatImage').disabled = chatSending;
  $('chatInput').required = imageMode || chatImages.length === 0;
  $('sendChat').removeAttribute('title');
  $('sendChat').textContent = chatSending ? (imageMode ? '生成中…' : '请求中…') : imageMode ? '生成' : '发送';
  updateChatModelLabel();
}
function enableGeneratedImageCopy(element, url) {
  element.addEventListener('contextmenu', async event => {
    event.preventDefault();
    try {
      const result = await window.apiPet.showGeneratedImageMenu(url);
      if (!result.ok) throw new Error(result.error || '复制失败');
      if (result.copied) toast('图片已复制');
    } catch (error) { toast(`复制失败：${error.message}`); }
  });
}
function showGeneratedImages(message, images) {
  message.className = 'chat-message assistant generated-message';
  message.replaceChildren();
  images.forEach((image, index) => {
    const card = document.createElement('div');
    card.className = 'generated-image';
    const preview = document.createElement('img');
    preview.src = image.url;
    preview.alt = `生成图片 ${index + 1}`;
    preview.title = '点击放大，右键复制';
    enableGeneratedImageCopy(preview, image.url);
    preview.onerror = () => { preview.alt = '图片预览失败，请点击保存重试'; };
    preview.onclick = () => {
      const viewer = document.createElement('dialog');
      viewer.className = 'image-viewer';
      const full = document.createElement('img');
      full.src = image.url; full.alt = preview.alt;
      enableGeneratedImageCopy(full, image.url);
      const close = document.createElement('button');
      close.type = 'button'; close.className = 'icon'; close.textContent = '×'; close.setAttribute('aria-label', '关闭图片预览');
      close.onclick = () => viewer.close();
      viewer.append(close, full); document.body.appendChild(viewer);
      viewer.onclose = () => viewer.remove(); viewer.showModal();
    };
    const save = document.createElement('button');
    save.type = 'button'; save.className = 'ghost small'; save.textContent = '保存图片';
    save.onclick = async () => {
      save.disabled = true;
      try {
        const result = await window.apiPet.saveGeneratedImage(image.url);
        if (!result.ok) throw new Error(result.error);
        if (!result.canceled) toast('图片已保存');
      } catch (error) { toast(`保存失败：${error.message}`); }
      finally { save.disabled = false; }
    };
    card.append(preview, save);
    if (image.warning) { const warning = document.createElement('div'); warning.className = 'generation-warning'; warning.textContent = image.warning; card.appendChild(warning); }
    message.appendChild(card);
  });
  $('chatMessages').scrollTop = $('chatMessages').scrollHeight;
}
async function handleDrawingSubmit(text) {
  if (!text) return;
  const images = chatImages;
  const request = { ...drawingOptions, prompt: text, model: currentChatModel(), providerId: currentChatProviderId(),
    apiKeyIndex: currentChatKeyIndex(), targetModel: currentDrawingModel(), referenceImages: images.map(image => image.url) };
  chatImages = []; chatSending = true;
  $('chatInput').value = '';
  renderChatAttachments(); renderChatTargetMenu();
  appendChatMessage('user', text, images);
  const pending = appendChatMessage('assistant pending', images.length ? '正在根据参考图生成…' : '正在生成图片…');
  providerTestsActive += 1; updatePetAnimation();
  const startedAt = performance.now();
  let elapsed;
  try {
    const result = await window.apiPet.generateImages(request);
    elapsed = performance.now() - startedAt;
    if (!result.ok) throw new Error(result.error || '绘图失败');
    showGeneratedImages(pending, result.images);
    if (result.errors?.length) {
      const warning = document.createElement('div'); warning.className = 'generation-warning';
      warning.textContent = `部分生成失败：${result.errors.join('；')}。已保留成功图片。`;
      pending.appendChild(warning);
    }
  } catch (error) {
    pending.className = 'chat-message error'; pending.textContent = error.message || '绘图失败';
    $('chatInput').value = [text, $('chatInput').value].filter(Boolean).join('\n');
    chatImages = images;
  } finally {
    showChatElapsed(pending, elapsed ?? performance.now() - startedAt);
    chatSending = false;
    providerTestsActive = Math.max(0, providerTestsActive - 1); updatePetAnimation();
    renderChatAttachments(); renderChatTargetMenu(); $('chatInput').focus();
  }
}
function renderChatAttachments() {
  const tray = $('chatAttachments');
  tray.replaceChildren();
  tray.classList.toggle('hidden', !chatImages.length);
  chatImages.forEach(image => {
    const item = document.createElement('div');
    item.className = 'chat-attachment';
    const preview = document.createElement('img');
    preview.src = image.url;
    preview.alt = image.name;
    preview.title = image.name;
    const remove = document.createElement('button');
    remove.className = 'chat-image-remove';
    remove.type = 'button';
    remove.textContent = '×';
    remove.title = `移除 ${image.name}`;
    remove.setAttribute('aria-label', remove.title);
    remove.disabled = chatSending;
    remove.onclick = () => {
      chatImages = chatImages.filter(item => item !== image);
      renderChatAttachments();
    };
    item.append(preview, remove);
    tray.appendChild(item);
  });
  updateChatMode();
}
function readChatImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('读取失败'));
    reader.onload = () => {
      const image = new Image();
      image.onload = () => resolve({ name: file.name, url: reader.result });
      image.onerror = () => reject(new Error('图片无法解码'));
      image.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}
function addChatImages(files) {
  if (chatSending || !files.length) return;
  const selected = Array.from(files);
  chatImagesLoading += 1;
  updateChatMode();
  chatImageQueue = chatImageQueue.then(async () => {
    const errors = [];
    for (const file of selected) {
      if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
        errors.push(`${file.name}：请选择 PNG、JPEG、WebP 或 GIF 图片`);
        continue;
      }
      if (file.size > CHAT_IMAGE_MAX_BYTES) {
        errors.push(`${file.name}：单张图片不能超过 10 MB`);
        continue;
      }
      if (chatImages.length >= CHAT_IMAGE_LIMIT) {
        errors.push('每条消息最多上传 4 张图片');
        break;
      }
      try { chatImages.push(await readChatImage(file)); }
      catch (error) { errors.push(`${file.name}：${error.message}`); }
    }
    if (errors.length) toast(errors.join('\n'));
  }).finally(() => {
    chatImagesLoading -= 1;
    renderChatAttachments();
  });
  return chatImageQueue;
}
function setupChatImageUpload() {
  $('chatInput').addEventListener('paste', event => {
    const data = event.clipboardData;
    if (!data) return;
    let images = Array.from(data.items || []).filter(item => item.kind === 'file' && item.type.startsWith('image/')).map(item => item.getAsFile()).filter(Boolean);
    if (!images.length) images = Array.from(data.files || []).filter(file => file.type.startsWith('image/'));
    if (!images.length) return;
    event.preventDefault();
    const text = data.getData('text/plain');
    if (text) {
      const input = $('chatInput');
      input.setRangeText(text, input.selectionStart, input.selectionEnd, 'end');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    if (chatSending) { toast('请等待当前请求完成后再粘贴图片'); return; }
    addChatImages(images);
  });
  $('addChatImage').onclick = () => $('chatImageFiles').click();
  $('chatImageFiles').onchange = event => {
    addChatImages(event.target.files);
    event.target.value = '';
  };
  chatPanel.addEventListener('dragover', event => {
    if (!Array.from(event.dataTransfer?.types || []).includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = chatSending ? 'none' : 'copy';
    if (!chatSending) chatPanel.classList.add('drag-over');
  });
  chatPanel.addEventListener('dragleave', event => {
    if (!chatPanel.contains(event.relatedTarget)) chatPanel.classList.remove('drag-over');
  });
  chatPanel.addEventListener('drop', event => {
    event.preventDefault();
    chatPanel.classList.remove('drag-over');
    addChatImages(event.dataTransfer?.files || []);
  });
}
async function handleChatSubmit(event) {
  event.preventDefault();
  const input = $('chatInput');
  const sendButton = $('sendChat');
  const text = input.value.trim();
  if ((!text && !chatImages.length) || sendButton.disabled) return;
  if ($('chatMode').value === 'image') { await handleDrawingSubmit(text); return; }
  const images = chatImages;
  chatImages = [];
  chatSending = true;
  renderChatTargetMenu();
  renderChatAttachments();
  input.value = '';
  appendChatMessage('user', text, images);
  chatHistory.push({ role: 'user', content: images.length
    ? [...(text ? [{ type: 'text', text }] : []), ...images.map(image => ({ type: 'image_url', image_url: { url: image.url } }))]
    : text });
  sendButton.disabled = true;
  $('chatMode').disabled = true;
  sendButton.textContent = '请求中…';
  const pending = appendChatMessage('assistant pending', '正在思考…');
  const startedAt = performance.now();
  let elapsed;
  try {
    const answer = await sendChatMessage(text);
    elapsed = performance.now() - startedAt;
    pending.className = 'chat-message assistant';
    renderChatReply(pending, answer);
    chatHistory.push({ role: 'assistant', content: answer.historyText });
  } catch (error) {
    pending.className = 'chat-message error';
    pending.textContent = error.message || '请求失败';
    chatHistory.pop();
    input.value = [text, input.value].filter(Boolean).join('\n');
    chatImages = images;
  } finally {
    showChatElapsed(pending, elapsed ?? performance.now() - startedAt);
    chatSending = false;
    renderChatAttachments();
    renderChatTargetMenu();
    input.focus();
  }
}
function setStatus(data) {
  const label = data.target && data.target !== data.model ? `${data.model} → ${data.target}` : data.model;
  if (data.status !== 'requesting') {
    window.apiPet.getState().then(state => { appState = state; render(); }).catch(() => {});
  }
}
window.addEventListener('DOMContentLoaded', async () => {
  const dialogToast = document.createElement('div');
  dialogToast.id = 'dialogToast';
  dialogToast.className = 'dialog-toast';
  dialog.appendChild(dialogToast);
  ensureChatTargetMenu();
  setupPanelHeightResize();
  setupPanelWidthResize();
  setupSettingsTabs();
  setupRoutingGroupTabs();
  window.apiPet.onBalanceActivity(setBalanceActivity);
  appState = await window.apiPet.getState();
  setBalanceActivity(await window.apiPet.getBalanceActivity());
  updatePetAnimation();
  ensureProviderToggle();
  render();
  $('openChat').onclick = () => setChatVisible(chatPanel.classList.contains('hidden'));
  $('openSettings').onclick = () => setPanelVisible(panel.classList.contains('hidden'));
  $('chatForm').onsubmit = handleChatSubmit;
  $('chatInput').onkeydown = event => {
    if (event.key !== 'Enter' || !event.ctrlKey || event.altKey || event.metaKey || event.shiftKey
        || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (event.repeat || document.activeElement !== event.currentTarget || chatPanel.classList.contains('hidden')
        || $('sendChat').disabled) return;
    $('chatForm').requestSubmit($('sendChat'));
  };
  $('clearChat').onclick = clearChatContext;
  $('chatMode').onchange = updateChatMode;
  $('chatFormat').onchange = changeChatFormat;
  setupChatImageUpload();
  updateChatMode();
  $('closeChat').onclick = () => setChatVisible(false);
  $('closePanel').onclick = () => setPanelVisible(false);
  $('addProvider').onclick = openAdd;
  $('recognizeProvider').onclick = recognizeProviderQuickEntry;
  $('quickEntry').onpaste = event => {
    const text = event.clipboardData?.getData('text/plain') || '';
    if (/[\r\n]/.test(text)) {
      event.preventDefault();
      $('quickEntry').setRangeText(text.replace(/[\r\n]+/g, ' '), $('quickEntry').selectionStart, $('quickEntry').selectionEnd, 'end');
    }
  };
  $('quickEntry').onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); recognizeProviderQuickEntry(); }
  };
  $('quit').onclick = () => window.apiPet.quit();
  $('copyUrl').onclick = () => copyGatewayValue('unifiedUrl', 'URL');
  $('refreshAllBalances').onclick = refreshAllProviderBalances;
  $('saveBalanceSettings').onclick = async () => { appState = await window.apiPet.setBalanceSettings({ lowThreshold: $('lowThreshold').value, refreshMinutes: $('refreshMinutes').value }); render(); toast('余额设置已保存'); };
  for (const group of [1, 2, 3]) {
    const saveRequestFormat = async () => {
      const toggle = routeElement('routingRequestFormatEnabled', group);
      const select = routeElement('routingRequestFormat', group);
      const settings = { enabled: toggle.checked, format: select.value };
      toggle.disabled = true; select.disabled = true;
      try {
        appState = await window.apiPet.setRoutingRequestFormat(settings, group);
        const formatLabel = select.selectedOptions[0].textContent;
        toast(`路由设置${group}${settings.enabled ? `已指定请求格式：${formatLabel}` : '已跟随客户端请求格式'}`);
      } catch (error) { toast(String(error.message || error)); }
      finally { toggle.disabled = false; renderMode(); }
    };
    routeElement('routingRequestFormatEnabled', group).onchange = saveRequestFormat;
    routeElement('routingRequestFormat', group).onchange = saveRequestFormat;
    routeElement('routingLanAccess', group).onchange = async () => {
      const toggle = routeElement('routingLanAccess', group);
      toggle.disabled = true;
      try {
        appState = await window.apiPet.setRoutingLanAccess(toggle.checked, group);
        toast(`路由设置${group}${routingState(group).lanAccess ? '已允许局域网访问；连接不通时请检查防火墙 TCP 8787' : '已限制为本机访问'}`);
      } catch (error) { toast(String(error.message || error)); }
      finally { renderMode(); toggle.disabled = false; }
    };
    routeElement('copyKey', group).onclick = () => copyGatewayValue('unifiedKey' + (group > 1 ? String(group) : ''), `路由设置${group} Key`);
    routeElement('copyModel', group).onclick = () => copyGatewayValue('unifiedModel' + (group > 1 ? String(group) : ''), 'Pet 模型');
    routeElement('routingEnabled', group).onchange = async () => {
      appState = await window.apiPet.setRoutingEnabled(routeElement('routingEnabled', group).checked, group);
      renderMode();
      toast(`路由设置${group}${routingState(group).routingEnabled ? '已启用' : '已关闭'}`);
    };
    routeElement('routingMode', group).onchange = async () => {
      appState = await window.apiPet.setRoutingMode(routeElement('routingMode', group).value, group);
      renderMode();
      toast(`路由设置${group}已切换到${routeElement('routingMode', group).selectedOptions[0].textContent}`);
    };
  }
  $('balanceAdapter').onchange = () => { currencyDetectionToken += 1; draftCurrencyDetection = 'pending'; updateProviderTypeFields(); detectProviderCurrency(); };
  $('currencyMode').onchange = () => { currencyDetectionToken += 1; updateCurrencyFields(); detectProviderCurrency(); };
  ['loginUrl', 'accountToken', 'accountUserId'].forEach(id => {
    $(id).addEventListener('change', () => {
      currencyDetectionToken += 1;
      draftDetectedCurrency = '';
      draftCurrencyDetection = 'pending';
      updateCurrencyFields();
      detectProviderCurrency();
    });
  });
  $('connectAccountInDialog').onclick = () => connectProviderAccount(editingId, $('loginUrl').value.trim(), { useDraft: true });
  ensureTokenRemarkField();
  $('providerForm').onsubmit = event => event.preventDefault();
  $('saveProvider').type = 'button';
  $('saveProvider').onclick = saveProviderAndTest;
  [dialog.querySelector('.dialog-head button'), dialog.querySelector('.dialog-actions .ghost')].forEach(button => {
    button.type = 'button';
    button.onclick = () => dialog.close('cancel');
  });
  dialog.addEventListener('close', () => {
    currencyDetectionToken += 1;
    appRoot.classList.remove('provider-dialog-open');
    $('dialogToast')?.classList.remove('show');
  });
  window.apiPet.onGatewayStatus(setStatus);
  window.apiPet.onShowPanel(() => setPanelVisible(true));
});
