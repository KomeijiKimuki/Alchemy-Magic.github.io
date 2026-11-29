"use strict";

class FutureSaveVersionError extends Error {}

function createProgressStore(render, showStatus, showOffline) {
  const starterSave = document.getElementById("starter-save");
  const key = starterSave ? "alchemy-magic:offline-v2:starter" : "alchemy-magic:offline-v2";
  const closeTimeKey = key + ":closed-at";
  const economy = AlchemyEconomy;
  const saveVersion = 28;
  const previousTreePrices = { "ss-4-1": 39, "ss-4-2": 15, "ss-4-3": 24 };
  const alphaClicksPerSecond = 25;
  const alphaClickIntervalMs = 1000;
  const isCount = value => typeof value === "string" && /^(0|[1-9]\d{0,1023})$/.test(value);
  const isInteger = value => Number.isSafeInteger(value) && value >= 0;
  const initial = () => ({ version: saveVersion, manual: "0", market: economy.empty(), savedAt: Date.now(), alphaClickTimes: [] });
  let disk, state, autoQuote;
  try { disk = window.localStorage; } catch { /* Export still works without storage. */ }

  function decode(raw) {
    const data = JSON.parse(raw);
    if (isInteger(data?.version) && data.version > saveVersion) throw new FutureSaveVersionError();
    const m = data?.market;
    const savedAt = data?.version >= 7 ? data.savedAt : Date.now();
    const alphaClickTimes = data?.alphaClickTimes ?? [];
    const betaCarry = m?.betaCarry ?? "0";
    const stickyAlphaAt = m?.stickyAlphaAt ?? null;
    const { alphaAutomation = 0, alphaClickBoost = 0, alphaUpgradeDiscount = 0, betaRetention = false,
      betaAutomation = false, betaAutoEnabled = false, betaPriceReduction = 0, betaAutoAt = null,
      a4Earned = false, peakGamma = 0, gammaAlphaBoost = false,
      gammaFreeBeta = false, freeBetaOrders = 0, freeBetaUnits = 0, gammaBatchBoost = false,
      alphaClickLevelUnlock = false, alphaDiscountLevelUnlock = false, betaClickProduction = false,
      betaAutomationSpeed = 0, gammaBulkPurchase = false, gammaKeepsResources = false, freeBetaOrderCredit = 0 } = m ?? {};
    const highestGamma = Math.max(m?.gamma, peakGamma);
    const { realmOpensAt = 0, inRealm = false, realmRunPeak = 0, realmActivityAt = null, realmTwelveAt = null,
      alchemyAlphaMax = 0, alchemyAlpha = 0, treeRoot = false, treeUpgrades = [], a7Earned = false } = m ?? {};
    if (!isInteger(data?.version) || data.version < 2 || data.version > saveVersion || !isCount(data.manual) || !m ||
        !isInteger(savedAt) ||
        !Array.isArray(alphaClickTimes) || alphaClickTimes.length > alphaClicksPerSecond ||
        alphaClickTimes.some((time, index) => !isInteger(time) || time > savedAt ||
          (index > 0 && time < alphaClickTimes[index - 1])) ||
        ![m.beta, m.gamma, m.revision, m.at, peakGamma, realmOpensAt, realmRunPeak, alchemyAlphaMax, alchemyAlpha].every(isInteger) ||
        m.beta > economy.betaCapacity(m) || typeof inRealm !== "boolean" || typeof treeRoot !== "boolean" ||
        (realmOpensAt && (highestGamma < economy.a5GammaGoal || realmOpensAt > savedAt + economy.realmUnlockMs)) ||
        (inRealm && (!realmOpensAt || m.gamma > realmRunPeak)) ||
        (realmTwelveAt !== null && (!isInteger(realmTwelveAt) || realmTwelveAt > m.at)) ||
        (realmActivityAt !== null && (!inRealm || !isInteger(realmActivityAt) || realmActivityAt > m.at)) ||
        (!inRealm && realmRunPeak !== 0) || realmRunPeak > highestGamma || alchemyAlphaMax > highestGamma ||
        (alchemyAlphaMax > 0 && !realmOpensAt) || ((alchemyAlpha || treeRoot) && !alchemyAlphaMax) ||
        typeof a7Earned !== "boolean" || (a7Earned && alchemyAlphaMax < economy.realmGammaCap) ||
        !Array.isArray(treeUpgrades) || treeUpgrades.length > Object.keys(economy.treeNodes).length - 1 ||
        new Set(treeUpgrades).size !== treeUpgrades.length ||
        treeUpgrades.some(id => typeof id !== "string" || id === "ss-0" || !Object.hasOwn(economy.treeNodes, id) ||
          economy.treeNodes[id].cost === null || !economy.meetsTreePrerequisites({ treeRoot, treeUpgrades }, id)) ||
        (stickyAlphaAt !== null && (!isInteger(stickyAlphaAt) || stickyAlphaAt > m.at)) ||
        ![m.spent, m.earned].every(isCount) || m.revision < highestGamma ||
        !isCount(betaCarry) ||
        !isInteger(alphaAutomation) || alphaAutomation > economy.upgradeLevelCap("alphaAutomation", { alphaClickLevelUnlock }) ||
        !isInteger(alphaClickBoost) || alphaClickBoost > economy.upgradeLevelCap("alphaClickBoost", { alphaClickLevelUnlock }) ||
        !isInteger(alphaUpgradeDiscount) || alphaUpgradeDiscount > economy.upgradeLevelCap("alphaUpgradeDiscount", { alphaDiscountLevelUnlock }) ||
        !isInteger(betaPriceReduction) || betaPriceReduction > economy.betaPriceReductionMax ||
        !isInteger(betaAutomationSpeed) || betaAutomationSpeed > economy.betaAutomationSpeedMax ||
        ![betaRetention, betaAutomation, betaAutoEnabled, a4Earned, gammaAlphaBoost, gammaFreeBeta,
          gammaBatchBoost, alphaClickLevelUnlock, alphaDiscountLevelUnlock, betaClickProduction,
          gammaBulkPurchase, gammaKeepsResources].every(flag => typeof flag === "boolean") ||
        (betaAutoEnabled && !betaAutomation) ||
        (betaAutoAt !== null && (!betaAutomation || !isInteger(betaAutoAt) || betaAutoAt > m.at)) ||
        (highestGamma < economy.alchemyUnlockGamma && (alphaAutomation || alphaClickBoost || alphaUpgradeDiscount ||
          betaRetention || betaAutomation || betaPriceReduction || gammaAlphaBoost)) ||
        (gammaAlphaBoost && highestGamma < 20) ||
        (gammaFreeBeta && (!gammaAlphaBoost || highestGamma < 21)) ||
        (gammaBatchBoost && (!gammaFreeBeta || highestGamma < 29)) ||
        (gammaBulkPurchase && highestGamma < 40) || (gammaKeepsResources && highestGamma < 100) ||
        !isInteger(freeBetaOrderCredit) || (freeBetaOrderCredit !== 0 && (!gammaKeepsResources || !gammaFreeBeta)) ||
        !isInteger(freeBetaOrders) || freeBetaOrders > Math.min(highestGamma + freeBetaOrderCredit, m.revision) ||
        !isInteger(freeBetaUnits) || freeBetaUnits < freeBetaOrders ||
        (freeBetaOrders === 0 && freeBetaUnits !== 0) || (!gammaFreeBeta && freeBetaOrders !== 0) ||
        BigInt(data.manual) + BigInt(m.earned) < BigInt(m.spent)) {
      throw new Error("存档格式无效");
    }
    const purchasedNodes = treeRoot ? ["ss-0", ...treeUpgrades] : treeUpgrades;
    const minimumSpent = purchasedNodes.reduce((sum, id) => sum + (previousTreePrices[id] ?? economy.treeNodes[id].cost), 0);
    const maximumSpent = purchasedNodes.reduce((sum, id) => sum + economy.treeNodes[id].cost, 0);
    const alchemyAlphaSpent = data.version < 28 ? minimumSpent : m.alchemyAlphaSpent;
    if (!isInteger(alchemyAlphaSpent) || alchemyAlphaSpent < minimumSpent || alchemyAlphaSpent > maximumSpent) {
      throw new Error("存档格式无效");
    }
    const peakMarket = { ...m, gamma: highestGamma, inRealm: false, alchemyAlpha, alchemyAlphaSpent, treeUpgrades };
    const peakYield = gammaBatchBoost ? economy.currentBetaYield(peakMarket) :
      (BigInt(highestGamma) + 1n) * economy.outsideBetaMultiplier(peakMarket);
    const betaPerPurchase = (peakYield + economy.scale - 1n) / economy.scale;
    if (BigInt(m.beta) > BigInt(m.revision - highestGamma) * betaPerPurchase) {
      throw new Error("存档格式无效");
    }
    const carryScale = data.version >= 4 ? economy.scale : BigInt(m.gamma) + 3n;
    if (BigInt(betaCarry) >= carryScale) throw new Error("存档格式无效");
    const migratedCarry = String(BigInt(betaCarry) * economy.scale / carryScale);
    const previousGammaCost = data.version >= 6 && highestGamma > 0 ? economy.gammaPrice(highestGamma - 1) : 0n;
    const earnedA4 = a4Earned || m.beta >= economy.a4BetaGoal || previousGammaCost >= BigInt(economy.a4BetaGoal);
    if ((alphaClickLevelUnlock || alphaDiscountLevelUnlock || betaClickProduction || betaAutomationSpeed ||
        gammaBulkPurchase || gammaKeepsResources) &&
        (!earnedA4 || highestGamma < economy.alchemyUnlockGamma)) throw new Error("存档格式无效");
    const market = { beta: m.beta, betaCarry: migratedCarry, gamma: m.gamma, revision: m.revision,
      at: m.at, stickyAlphaAt, spent: m.spent, earned: m.earned, alphaAutomation, alphaClickBoost, alphaUpgradeDiscount,
      betaRetention, betaAutomation, betaAutoEnabled,
      betaPriceReduction, betaAutoAt,
      a4Earned: earnedA4, peakGamma: highestGamma, gammaAlphaBoost, gammaFreeBeta, freeBetaOrders, freeBetaUnits,
      gammaBatchBoost, alphaClickLevelUnlock, alphaDiscountLevelUnlock, betaClickProduction, betaAutomationSpeed,
      gammaBulkPurchase, gammaKeepsResources, freeBetaOrderCredit, realmOpensAt, inRealm,
      realmRunPeak, realmTwelveAt: inRealm && m.gamma === 12 ? realmTwelveAt ?? m.at : null,
      realmActivityAt: inRealm ? realmActivityAt ?? m.at : null, alchemyAlphaMax, alchemyAlpha,
      alchemyAlphaSpent, treeRoot, treeUpgrades, a7Earned };
    // Older saves could go beyond 13 gamma before the realm limit was enforced.
    market.alchemyAlphaMax = Math.min(alchemyAlphaMax, economy.realmGammaCap);
    if (market.inRealm) {
      market.gamma = Math.min(market.gamma, economy.realmGammaCap);
      market.realmRunPeak = Math.min(realmRunPeak, economy.realmGammaCap);
    }
    if (data.version < 6) {
      const now = Math.max(Date.now(), market.at);
      const previousMultiplierPercent = data.version === 2 ? 100n : 300n;
      market.earned = String(economy.produced(market, now, previousMultiplierPercent));
      market.at = now;
    }
    if (data.version === 9 && alphaAutomation && alphaClickBoost) market.legacyClickBoost = true;
    if (data.version < 20) economy.creditFreeBeta(market);
    if (data.version === 21 && market.stickyAlphaAt !== null) {
      const switchAt = Math.max(savedAt, market.at);
      market.earned = String(economy.produced(market, switchAt, undefined, 8));
      market.stickyAlphaAt = market.at = switchAt;
    }
    return { version: saveVersion, manual: data.manual, market, savedAt, alphaClickTimes };
  }

  function load() {
    try {
      const raw = disk?.getItem(key);
      if (raw) return decode(raw);
      if (!starterSave && disk) {
        const old = JSON.parse(disk.getItem("alchemy-magic:network-saves-v1") || "null");
        const part = old?.parts?.[old.last] || old?.parts?.local;
        if (part) {
          const count = field => isCount(part[field]) ? BigInt(part[field]) : 0n;
          const manual = (count("own") + count("others") + count("floor")) * economy.scale +
            count("bonus") + count("otherBonus");
          return decode(JSON.stringify({ version: 2, manual: String(manual), market: part.market || economy.empty() }));
        }
        const alpha = disk.getItem("alchemy-magic:alpha");
        if (isCount(alpha)) return { ...initial(), manual: String(BigInt(alpha) * economy.scale) };
      }
    } catch { /* Continue from the last readable state. */ }
    if (!state && starterSave) {
      const starter = decode(starterSave.textContent);
      starter.market.at = starter.savedAt = Date.now();
      return starter;
    }
    return state || initial();
  }

  function paint(clicked = false) {
    const balance = economy.balance(BigInt(state.manual), state.market, Date.now());
    render(balance / economy.scale, clicked, state.market, balance);
    showStatus(disk ? "本机自动存档" : "可导出存档", disk ? "saved" : "local");
  }

  function persist() {
    try { disk?.setItem(key, JSON.stringify(state)); } catch { disk = null; }
  }

  function settleLegacyClickBoost(s) {
    if (!s.market.legacyClickBoost) return;
    s.market = economy.settleProduction(s.market, Date.now(), BigInt(s.manual));
    delete s.market.legacyClickBoost;
  }

  function edit(change, clicked = false) {
    const apply = () => {
      state = load();
      const result = change(state);
      if (result === false) return false;
      settleLegacyClickBoost(state);
      state.savedAt = Math.max(state.savedAt, state.market.at, state.alphaClickTimes.at(-1) ?? 0, Date.now());
      persist();
      paint(clicked);
      return result;
    };
    if (!disk || !navigator.locks) return apply();
    return navigator.locks.request(key, apply).catch(error => {
      if (error.name !== "SecurityError" && error.name !== "NotSupportedError") throw error;
      return apply();
    });
  }

  const checkpoint = () => edit(() => {});
  const act = (change, clicked) => edit(s => Date.now() < s.market.realmOpensAt ? false : change(s), clicked);

  function readCloseTime() {
    try {
      const closedAt = Number(disk?.getItem(closeTimeKey));
      return isInteger(closedAt) ? closedAt : 0;
    } catch { return 0; }
  }

  function restoreOffline(gapStart = readCloseTime()) {
    const until = Date.now();
    let report;
    const restoration = edit(s => {
      const previous = s.market;
      if (until <= previous.at) return;
      // A checkpoint can be newer than the production and purchases it contains.
      const manual = BigInt(s.manual);
      const replayFrom = Math.max(previous.at, previous.realmOpensAt);
      const from = gapStart < until ? Math.max(replayFrom, gapStart) : replayFrom;
      const beforeGap = from > replayFrom ? economy.replayBetaAutomation(manual, previous, replayFrom, from - 1) : previous;
      const afterPurchases = economy.replayBetaAutomation(manual, beforeGap, from, until);
      const settled = economy.settleProduction(afterPurchases, until, manual);
      if (settled.earned === previous.earned && afterPurchases === previous) return;
      s.market = settled;
      const alpha = BigInt(settled.earned) - economy.produced(beforeGap, from, undefined, undefined, manual);
      const beta = settled.beta - beforeGap.beta;
      const spent = BigInt(settled.spent) - BigInt(beforeGap.spent);
      if (until - from >= 1000 && (alpha > 0n || beta > 0)) report = { elapsed: until - from, alpha, beta, spent };
    });
    return Promise.resolve(restoration).then(() => { if (report) showOffline?.(report); });
  }

  async function autoBuyBeta() {
    let purchased = false;
    try {
      const market = state.market;
      const now = Date.now();
      if (document.hidden || !economy.canAutoBuy(market) || now < market.realmOpensAt || now < economy.betaAutoReadyAt(market)) return;
      if (autoQuote?.market !== market) {
        const fits = economy.betaBundle(market).count <= economy.betaCapacity(market) - market.beta;
        autoQuote = { market, base: fits ? economy.betaBasePurchasePrice(market) : null };
      }
      if (autoQuote.base === null) return;
      const balance = economy.balance(BigInt(state.manual), market, now);
      if (balance < economy.betaPurchasePrice(market, balance, autoQuote.base, now)) return;
      purchased = await act(s => {
        if (document.hidden) return false;
        const instant = Date.now();
        const from = Math.max(s.market.at, s.market.realmOpensAt);
        const next = economy.replayBetaAutomation(BigInt(s.manual), s.market, from, instant);
        if (next === s.market) return false;
        s.market = next;
        return true;
      }, true);
    } finally {
      const waiting = state.market.betaAutoEnabled ? economy.betaAutoReadyAt(state.market) - Date.now() : 0;
      setTimeout(autoBuyBeta, waiting > 0 ? Math.min(waiting, 100) : purchased ? 0 : 100);
    }
  }

  state = load();
  paint();
  const ready = restoreOffline();
  window.addEventListener("storage", event => {
    if (event.key === key) { state = load(); paint(); }
  });
  let hiddenAt = document.hidden ? Date.now() : null;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      hiddenAt = Date.now();
      checkpoint();
    } else {
      state = load();
      paint();
      if (hiddenAt !== null) restoreOffline(hiddenAt);
      hiddenAt = null;
    }
  });
  window.addEventListener("pagehide", () => {
    try { disk?.setItem(closeTimeKey, String(Date.now())); } catch { /* The last checkpoint is still usable. */ }
  });
  window.addEventListener("pageshow", event => { if (event.persisted) restoreOffline(); });
  setInterval(checkpoint, 60000);
  setTimeout(autoBuyBeta, 100);
  function refresh() {
    const stickyActive = state.market.stickyAlphaAt !== null;
    if (!document.hidden && (state.market.beta || state.market.alphaAutomation || stickyActive)) paint(stickyActive);
    requestAnimationFrame(refresh);
  }
  requestAnimationFrame(refresh);

  return {
    ready,
    increment() {
      return act(s => {
        if (s.market.stickyAlphaAt !== null) return false;
        const now = Math.max(Date.now(), s.alphaClickTimes.at(-1) ?? 0);
        const recent = s.alphaClickTimes.filter(time => time > now - alphaClickIntervalMs);
        if (recent.length >= alphaClicksPerSecond) return false;
        const manual = BigInt(s.manual);
        if (s.market.inRealm) {
          s.market = economy.settleProduction(s.market, now, manual);
          s.market.realmActivityAt = s.market.at;
        }
        const earned = economy.currentClickYield(s.market, manual + BigInt(s.market.earned) - BigInt(s.market.spent));
        s.manual = String(manual + earned);
        s.alphaClickTimes = [...recent, now];
        return earned;
      }, true);
    },
    setStickyAlpha(active) {
      return act(s => {
        if (active === (s.market.stickyAlphaAt !== null)) return false;
        s.market = economy.settleProduction(s.market, Date.now(), BigInt(s.manual));
        s.market.stickyAlphaAt = active ? s.market.at : null;
      });
    },
    purchase(kind) {
      return act(s => {
        const next = economy.purchase(BigInt(s.manual), s.market, Date.now(), kind);
        if (next) s.market = next;
      }, true);
    },
    upgrade(kind) {
      return act(s => {
        const next = economy.purchaseUpgrade(BigInt(s.manual), s.market, Date.now(), kind);
        if (next) s.market = next;
      }, true);
    },
    resetGammaRun() {
      return act(s => {
        const next = economy.resetGammaRun(BigInt(s.manual), s.market, Date.now());
        if (!next) return false;
        s.market = next;
      });
    },
    toggleBetaAutomation() {
      return act(s => {
        if (!economy.canUseBetaAutomation(s.market)) return false;
        const now = Date.now();
        const manual = BigInt(s.manual);
        const replayed = economy.replayBetaAutomation(manual, s.market, s.market.at, now);
        s.market = economy.settleProduction(replayed, now, manual);
        s.market.betaAutoEnabled = !s.market.betaAutoEnabled;
      });
    },
    realmAction(action, nodeId) {
      const actions = { unlock: economy.unlockRealm, enter: economy.enterRealm, leave: economy.leaveRealm, tree: economy.purchaseTreeNode };
      return act(s => {
        const next = actions[action]?.call(economy, BigInt(s.manual), s.market, Date.now(), nodeId);
        if (!next) return false;
        s.market = next;
        return true;
      }, true);
    },
    reset() { return act(s => Object.assign(s, initial(), { alphaClickTimes: s.alphaClickTimes })); },
    exportSave() {
      const snapshot = load();
      settleLegacyClickBoost(snapshot);
      return JSON.stringify(snapshot);
    },
    importSave(raw) {
      const restored = decode(raw);
      if (!window.confirm("用所选存档替换当前进度？")) return;
      return act(s => Object.assign(s, restored, { alphaClickTimes: s.alphaClickTimes }));
    }
  };
}
