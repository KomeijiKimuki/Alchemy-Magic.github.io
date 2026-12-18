"use strict";

class FutureSaveVersionError extends Error {}

function createProgressStore(render, showStatus, showOffline, recoveryMode = false) {
  const starterSave = document.getElementById("starter-save");
  const betaCutover = !starterSave && document.getElementById("pages-beta-cutover");
  const enchantResetSave = document.getElementById("beta-enchant-reset-save");
  const legacyKey = "alchemy-magic:offline-v2";
  const key = starterSave ? legacyKey + ":starter" : betaCutover ? legacyKey + ":pages-beta" : legacyKey;
  const closeTimeKey = key + ":closed-at";
  const economy = AlchemyEconomy;
  const { alphaPrecision, compactAlphaDigits } = economy;
  const saveVersion = 34;
  // Only saves carrying the vault need the new format. A v34 tab will treat
  // these as read-only instead of dropping the hidden achievement and stock.
  const vaultSaveVersion = 35;
  const maxCountDigits = 1024 * 1024;
  const backupKey = key + ":verified";
  let visibleFrom = document.hidden ? null : Date.now();
  let recoveryNote = "";
  let paintedLabel, paintedMode, lastPaintAt;
  const clock = () => typeof performance === "undefined" ? Date.now() : performance.now();
  let lastVerified;
  let protectedPrimary = false;
  function fingerprint(save) {
    const canonical = value => value && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(k => [k, canonical(value[k])])) : value;
    const bytes = JSON.stringify(canonical(save));
    let hash = 2166136261;
    for (let i = 0; i < bytes.length; i++) hash = Math.imul(hash ^ bytes.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(16).padStart(8, "0");
  }
  function packAlpha(digits, minimum = compactAlphaDigits) {
    return digits.length < minimum ? digits :
      digits.slice(0, alphaPrecision) + "e" + (digits.length - alphaPrecision);
  }
  function packAlphaCarry(digits) {
    const carry = digits.slice(alphaPrecision).replace(/^0+/, "") || "0";
    return packAlpha(carry, alphaPrecision + 1);
  }
  function readAlpha(digits) {
    const scaled = typeof digits === "string" && /^([1-9]\d{5})e([1-9]\d{0,6})$/.exec(digits);
    if (!scaled) return digits;
    const zeros = Number(scaled[2]);
    if (zeros + scaled[1].length > maxCountDigits) throw new Error("存档资源位数超出范围");
    return scaled[1] + "0".repeat(zeros);
  }
  function encode(save) {
    // Work with the spendable balance before rounding. Separately rounding
    // historical earned and spent would corrupt balances after large purchases.
    const m = save.market;
    let state = save;
    const flowWork = packAlpha(m.flowWork ?? "0");
    const peakOutsideAlpha = packAlpha(m.peakOutsideAlpha ?? "0");
    const largeLedger = [save.manual, m.earned, m.spent].some(amount => amount.length >= compactAlphaDigits);
    if (largeLedger || flowWork !== m.flowWork || peakOutsideAlpha !== m.peakOutsideAlpha) {
      const market = {...m, flowWork, peakOutsideAlpha};
      state = {...save, market};
      if (m.flowWork && flowWork !== m.flowWork) market.flowWorkCarry = packAlphaCarry(m.flowWork);
      if (largeLedger) {
        const balance = save.manual === "0" && m.spent === "0" ? m.earned :
          String(economy.balance(BigInt(save.manual), m, m.at));
        state.manual = "0";
        market.spent = "0";
        market.earned = packAlpha(balance);
        if (market.earned !== balance) market.alphaCarry = packAlphaCarry(balance);
      }
    }
    return JSON.stringify({ ...state, integrity: fingerprint(state) });
  }
  function newTime(at) { return { total: 0, visible: 0, through: at, visibleThrough: at }; }
  function elapsed(time, now) {
    const end = Math.max(now, time.through);
    const visible = visibleFrom === null ? 0 : Math.max(0, now - Math.max(visibleFrom, time.visibleThrough));
    return { total: time.total + end - time.through, visible: Math.min(time.total + end - time.through, time.visible + visible),
      through: end, visibleThrough: visibleFrom === null ? time.visibleThrough : Math.max(time.visibleThrough, now) };
  }
  const previousTreePrices = { "ss-4-1": 39, "ss-4-2": 15, "ss-4-3": 24 };
  const alphaClicksPerSecond = 25;
  const alphaClickIntervalMs = 1000;
  const isCount = value => typeof value === "string" && value.length <= maxCountDigits && /^(0|[1-9]\d*)$/.test(value);
  const isInteger = value => Number.isSafeInteger(value) && value >= 0;
  const isAlchemyCount = value => isInteger(Math.round(value * 100)) && economy.roundAlchemyAlpha(value) === value;
  const initial = () => ({ version: saveVersion, manual: "0", market: economy.empty(), savedAt: Date.now(), time: newTime(Date.now()), alphaClickTimes: [] });
  let disk, state, autoQuote;
  try { disk = window.localStorage; } catch { /* Export still works without storage. */ }

  function decode(raw) {
    const data = JSON.parse(raw);
    if (isInteger(data?.version) && data.version > vaultSaveVersion) throw new FutureSaveVersionError();
    if (data?.version < 29 && Object.prototype.hasOwnProperty.call(data, "integrity")) throw new Error("存档版本与校验记录不符");
    if (data?.version >= 29) {
      const { integrity, ...payload } = data;
      if (fingerprint(payload) !== integrity) throw new Error("存档校验失败，数据可能已被修改");
    }
    if (data.version >= 34 && data.market) {
      const saved = data.market;
      for (const field of ["earned","spent","flowWork","peakOutsideAlpha"]) saved[field] = readAlpha(saved[field]);
      for (const [field, carryField] of [["earned","alphaCarry"], ["flowWork","flowWorkCarry"]]) {
        const carry = readAlpha(saved[carryField] ?? "0");
        if (!isCount(carry) || !isCount(saved[field])) throw new Error("存档格式无效");
        if (carry !== "0") saved[field] = String(BigInt(saved[field]) + BigInt(carry));
        delete saved[carryField];
      }
    }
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
    const late = {};
    const lateSource = data.version >= 29 ? m : economy.empty();
    for (const field of ["inBetaRealm","deltaSeen","delta","deltaUpgrades","charges","alchemyBeta","alchemyBetaMax",
      "alphaFoundation","betaFlow","gammaExpansion","flowWork","alchemyAlphaCleared"]) {
      late[field] = lateSource?.[field];
    }
    const { inBetaRealm, deltaSeen, delta, deltaUpgrades, charges, gammaExpansion } = late;
    // Keep version 29 purchases at their original cost until the next reset.
    late.legacyEm13PaidWithGamma = data.version >= 30 ? m?.legacyEm13PaidWithGamma
      : data.version === 29 && Array.isArray(deltaUpgrades) && deltaUpgrades.includes("outside3");
    late.betaGrantOverflow = data.version >= 31 ? m?.betaGrantOverflow : 0;
    late.alchemyAlphaRestored = data.version >= 32 ? m?.alchemyAlphaRestored : 0;
    // Older version-33 saves predate enchant/purchase fields: default them
    // instead of rejecting the save, so a content update never wipes progress.
    late.enchants = data.version >= 33 && m.enchants && typeof m.enchants === "object" ? m.enchants : {};
    late.betaStartLevel = data.version >= 33 && isInteger(m.betaStartLevel) ? m.betaStartLevel : 13;
    late.betaPaidUnits = data.version >= 33 && isInteger(m.betaPaidUnits) ? m.betaPaidUnits : 0;
    late.betaVaultUnlocked = data.version === vaultSaveVersion;
    late.betaVault = late.betaVaultUnlocked ? m.betaVault : 0;
    late.enchantResets = late.betaVaultUnlocked ? m.enchantResets : 0;
    if (late.betaVaultUnlocked && (m.betaVaultUnlocked !== true || !late.alchemyBetaMax ||
        !isInteger(late.betaVault) || !isInteger(late.enchantResets) || !late.enchantResets ||
        !isInteger(m.peakAlchemyBeta) || !m.peakAlchemyBeta)) throw new Error("炼金 β 仓库账目异常");
    if (!late.enchants || typeof late.enchants !== "object" || Array.isArray(late.enchants) ||
        Object.entries(late.enchants).some(([id,n]) => !/^En-[123]-[1-7]$/.test(id) || !isInteger(n) || n > 3 ||
          !late.alchemyBetaMax || (+id.slice(-1)>1 && !late.enchants[id.slice(0,-1)+(+id.slice(-1)-1)])) ||
        !isInteger(late.betaStartLevel) || late.betaStartLevel > 13 || !isInteger(late.betaPaidUnits) ||
        (!inBetaRealm && late.betaPaidUnits !== 0)) throw new Error("附魔或秘境购买记录异常");
    const time = data.version >= 29 ? data.time : newTime(savedAt);
    if (!time || ![time.total,time.visible,time.through,time.visibleThrough].every(isInteger) ||
        time.visible > time.total || time.visibleThrough > time.through ||
        ![inBetaRealm,deltaSeen,late.alphaFoundation,late.betaFlow].every(v => typeof v === "boolean") ||
        ![delta,late.alchemyBeta,late.alchemyBetaMax,gammaExpansion].every(isInteger) || gammaExpansion > 13 ||
        !isAlchemyCount(late.alchemyAlphaCleared) || !isAlchemyCount(late.alchemyAlphaRestored) ||
        !charges || !["alpha","beta","gamma"].every(id => isInteger(charges[id]) && charges[id] <= 60000) ||
        !Array.isArray(deltaUpgrades) || deltaUpgrades.some(id => {
          if (typeof id !== "string" || !economy.deltaVisible(late,id)) return true;
          const max = id.endsWith("Omega") ? 13 : 4;
          return economy.deltaLevel(late,id) > max;
        }) ||
        deltaUpgrades.some(id => (!Object.prototype.hasOwnProperty.call(economy.deltaCosts,id) || economy.deltaCosts[id] === null)) || !isCount(late.flowWork) ||
        typeof late.legacyEm13PaidWithGamma !== "boolean" ||
        (late.legacyEm13PaidWithGamma && !deltaUpgrades.includes("outside3")) ||
        !isInteger(late.betaGrantOverflow) || (!inBetaRealm && late.betaGrantOverflow !== 0) ||
        (data.version < 31 && deltaUpgrades.some(id => ["alpha4", "beta2", "beta3"].includes(id))) ||
        (data.version < 32 && deltaUpgrades.some(id => ["alpha5", "outsideBetaIncome", "betaAutoAlpha", "betaChargeGrant"].includes(id))) ||
        delta + economy.spentDelta(late) !== (data.version >= 31 ? economy.totalDelta(late) : charges.alpha + charges.beta + charges.gamma) ||
        (inBetaRealm && (m.inRealm || !deltaSeen || stickyAlphaAt !== null)) || (deltaSeen && !m.a7Earned) ||
        (!deltaSeen && (deltaUpgrades.length || delta || late.alphaFoundation || late.betaFlow || gammaExpansion ||
          late.alchemyBeta || late.alchemyBetaMax))) throw new Error("存档中的计时、秘境或注能账目异常");
    if (data.version < 31) late.delta += charges.beta + 2 * charges.gamma;
    const highestGamma = Math.max(m?.gamma, peakGamma);
    const { realmOpensAt = 0, inRealm = false, realmRunPeak = 0, realmActivityAt = null, realmTwelveAt = null,
      alchemyAlphaMax = 0, alchemyAlpha = 0, treeRoot = false, treeUpgrades = [], a7Earned = false } = m ?? {};
    // Owned levels survive leaving the outside region and spending gamma.
    const historical = { ...m, ...late, gamma: highestGamma, inRealm: false, inBetaRealm: false, deltaUpgrades: ["outside"] };
    if (!isInteger(data?.version) || data.version < 2 || data.version > vaultSaveVersion || !isCount(data.manual) || !m ||
        !isInteger(savedAt) ||
        !Array.isArray(alphaClickTimes) || alphaClickTimes.length > alphaClicksPerSecond ||
        alphaClickTimes.some((time, index) => !isInteger(time) || time > savedAt ||
          (index > 0 && time < alphaClickTimes[index - 1])) ||
        ![m.beta, m.gamma, m.revision, m.at, peakGamma, realmOpensAt, realmRunPeak, alchemyAlphaMax].every(isInteger) || !isAlchemyCount(alchemyAlpha) ||
        typeof inRealm !== "boolean" || typeof treeRoot !== "boolean" ||
        (realmOpensAt && (highestGamma < economy.a5GammaGoal || realmOpensAt > savedAt + economy.realmUnlockMs)) ||
        ((inRealm || inBetaRealm) && (!realmOpensAt || m.gamma > realmRunPeak)) ||
        (realmTwelveAt !== null && (!isInteger(realmTwelveAt) || realmTwelveAt > m.at)) ||
        (realmActivityAt !== null && (!inRealm || !isInteger(realmActivityAt) || realmActivityAt > m.at)) ||
        (m.alphaAccrualAt != null && (!inRealm || !isInteger(m.alphaAccrualAt) || m.alphaAccrualAt > m.at)) ||
        (!inRealm && !inBetaRealm && realmRunPeak !== 0) || realmRunPeak > highestGamma || alchemyAlphaMax > highestGamma ||
        (alchemyAlphaMax > 0 && !realmOpensAt) || ((alchemyAlpha || treeRoot) && !alchemyAlphaMax) ||
        typeof a7Earned !== "boolean" || (a7Earned && alchemyAlphaMax < economy.realmGammaCap) ||
        !Array.isArray(treeUpgrades) || treeUpgrades.length > Object.keys(economy.treeNodes).length - 1 ||
        new Set(treeUpgrades).size !== treeUpgrades.length ||
        treeUpgrades.some(id => typeof id !== "string" || id === "ss-0" || !Object.prototype.hasOwnProperty.call(economy.treeNodes, id) ||
          economy.treeNodes[id].cost === null || !economy.meetsTreePrerequisites({ treeRoot, treeUpgrades }, id)) ||
        (stickyAlphaAt !== null && (!isInteger(stickyAlphaAt) || stickyAlphaAt > m.at)) ||
        ![m.spent, m.earned].every(isCount) || m.revision < highestGamma ||
        !isCount(betaCarry) ||
        !isInteger(alphaAutomation) || alphaAutomation > economy.upgradeLevelCap("alphaAutomation", historical) ||
        !isInteger(alphaClickBoost) || alphaClickBoost > economy.upgradeLevelCap("alphaClickBoost", historical) ||
        !isInteger(alphaUpgradeDiscount) || alphaUpgradeDiscount > economy.upgradeLevelCap("alphaUpgradeDiscount", historical) ||
        !isInteger(betaPriceReduction) || betaPriceReduction > 13 + (13 + 2 * economy.enchantLevel(late, "outside6")) * charges.beta ||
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
        economy.balance(BigInt(data.manual), m, m.at) < 0n) {
      throw new Error("存档格式无效");
    }
    const purchasedNodes = treeRoot ? ["ss-0", ...treeUpgrades] : treeUpgrades;
    const minimumSpent = purchasedNodes.reduce((sum, id) => sum + (previousTreePrices[id] ?? economy.treeNodes[id].cost), 0);
    const maximumSpent = purchasedNodes.reduce((sum, id) => sum + economy.treeNodes[id].cost, 0);
    const alchemyAlphaSpent = data.version < 28 ? minimumSpent : m.alchemyAlphaSpent;
    if (!isInteger(alchemyAlphaSpent) || alchemyAlphaSpent < minimumSpent || alchemyAlphaSpent > maximumSpent) {
      throw new Error("存档格式无效");
    }
    if (late.alchemyAlphaRestored > economy.roundAlchemyAlpha(alchemyAlpha + alchemyAlphaSpent + late.alchemyAlphaCleared)) {
      throw new Error("炼金因子账目异常");
    }
    const records = data.version >= 32
      ? { peakOutsideAlpha: m.peakOutsideAlpha, peakOutsideBeta: m.peakOutsideBeta,
          peakOutsideGamma: m.peakOutsideGamma, peakAlchemyAlpha: m.peakAlchemyAlpha }
      : { peakOutsideAlpha: "0", peakOutsideBeta: 0, peakOutsideGamma: highestGamma, peakAlchemyAlpha: alchemyAlpha };
    records.peakAlchemyBeta = m.peakAlchemyBeta ?? late.alchemyBeta;
    // A pre-statistics save proves at least the largest single payment,
    // even if the player already spent the entire wallet.
    if (m.peakAlchemyBeta == null) {
      for (const [id, level] of Object.entries(late.enchants)) {
        if (level > 0) records.peakAlchemyBeta = Math.max(records.peakAlchemyBeta,
          economy.deltaCosts[economy.enchantNodes[id]] * 2 ** (level - 1));
      }
    }
    if (!isInteger(records.peakAlchemyBeta) || records.peakAlchemyBeta < late.alchemyBeta ||
        !isCount(records.peakOutsideAlpha) || !isInteger(records.peakOutsideBeta) ||
        !isInteger(records.peakOutsideGamma) ||
        records.peakOutsideGamma > highestGamma || !isAlchemyCount(records.peakAlchemyAlpha) ||
        records.peakAlchemyAlpha < alchemyAlpha) throw new Error("最高持有量记录异常");
    const peakMarket = { ...m, gamma: highestGamma, inRealm: false, alchemyAlpha, alchemyAlphaSpent, treeUpgrades };
    const peakYield = gammaBatchBoost ? economy.currentBetaYield(peakMarket) :
      (BigInt(highestGamma) + 1n) * economy.outsideBetaMultiplier(peakMarket);
    const betaPerPurchase = (peakYield + economy.scale - 1n) / economy.scale;
    const realmAllowance = inBetaRealm ? BigInt(1 + economy.betaRealmGrant({ ...m, ...late })) : 0n;
    if (BigInt(m.beta) > realmAllowance + BigInt(m.revision - highestGamma) * betaPerPurchase) {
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
      alchemyAlphaSpent, treeRoot, treeUpgrades, a7Earned, ...late, ...records };
    market.alphaAccrualAt = inRealm && economy.emTier(market, "alpha2") === 3 ? m.alphaAccrualAt ?? m.at : null;
    // Older saves could go beyond 13 gamma before the realm limit was enforced.
    if (data.version < 29) market.alchemyAlphaMax = Math.min(alchemyAlphaMax, economy.realmGammaCap);
    if (market.inRealm && data.version < 29) {
      market.gamma = Math.min(market.gamma, economy.realmGammaCap);
      market.realmRunPeak = Math.min(realmRunPeak, economy.realmGammaCap);
    }
    // Existing over-cap holdings belong to the player. Subsequent acquisitions
    // check capacity; changing the release must never remove a saved balance.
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
    economy.recordHoldings(market, economy.balance(BigInt(data.manual), market, market.at));
    return { version: late.betaVaultUnlocked ? vaultSaveVersion : saveVersion, manual: data.manual, market, savedAt, alphaClickTimes, time };
  }

  function betaMilestoneSave(previous) {
    const now = Date.now();
    const template = JSON.parse(betaCutover.textContent);
    const market = { ...template.market, at: now, realmOpensAt: now };
    return decode(encode({
      ...template, version: saveVersion, market, savedAt: now, alphaClickTimes: [],
      time: { ...previous.time, through: now, visibleThrough: now },
    }));
  }

  function load() {
    try {
      const current = disk?.getItem(key);
      // Writing the new namespace is the one-time marker. Older open tabs
      // can keep writing their original key without overwriting the migration.
      const fromLegacy = Boolean(betaCutover && current == null);
      const source = fromLegacy ? legacyKey : key;
      const raw = fromLegacy ? disk?.getItem(source) : current;
      if (raw != null) {
        try {
          const decoded = decode(raw);
          protectedPrimary = false;
          recoveryNote = "";
          if (fromLegacy && decoded.market.alchemyBetaMax >= 1 && !decoded.market.betaVaultUnlocked) {
            const replacement = betaMilestoneSave(decoded);
            lastVerified = encode(replacement);
            recoveryNote = "旧网页版进度已调整至首次获得 1 βmax";
            return replacement;
          }
          lastVerified = raw;
          return decoded;
        } catch (error) {
          protectedPrimary = true;
          recoveryNote = "原存档已保护，请从设置导入有效存档";
          const backup = disk.getItem(source + ":verified");
          if (backup && backup !== raw) {
            const recovered = decode(backup);
            lastVerified = backup;
            recoveryNote = "正在预览备份，原存档已保护。可导出并重新导入以恢复";
            return recovered;
          }
          throw error;
        }
      }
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
    const now = Date.now();
    const balance = economy.balance(BigInt(state.manual), state.market, now);
    render(balance / economy.scale, clicked, state.market, balance, elapsed(state.time, now));
    lastPaintAt = clock();
    const label = recoveryNote || (recoveryMode ? "恢复模式 · 自动购买已暂停" : disk ? "本机自动存档" : "可导出存档");
    const mode = disk ? "saved" : "local";
    if (paintedLabel !== label || paintedMode !== mode) {
      showStatus(label, mode);
      paintedLabel = label;
      paintedMode = mode;
    }
  }

  function persist() {
    if (protectedPrimary) return;
    const raw = encode(state);
    try {
      disk?.setItem(key, raw);
    } catch {
      disk = null;
      recoveryNote = "本机存档空间不足或不可用，请导出当前进度";
      return;
    }
    try {
      if (lastVerified && lastVerified !== raw) disk?.setItem(backupKey, lastVerified);
    } catch { /* The primary save succeeded even if storage cannot fit a second copy. */ }
    lastVerified = raw;
  }

  function settleLegacyClickBoost(s) {
    if (!s.market.legacyClickBoost) return;
    s.market = economy.settleProduction(s.market, Date.now(), BigInt(s.manual));
    delete s.market.legacyClickBoost;
  }

  let replayGeneration = 0;
  let resumeReplay;
  function interruptReplay() {
    replayGeneration++;
    resumeReplay?.();
  }
  async function runAutomation(steps) {
    const generation = replayGeneration;
    let slice = clock();
    let events = 0;
    for (let step = steps.next(); ; step = steps.next()) {
      if (step.done) return step.value;
      if (++events < 48 && clock() - slice < 8) continue;
      await new Promise(resolve => {
        const resume = () => {
          resumeReplay = undefined;
          resolve();
        };
        const timer = setTimeout(resume, 0);
        resumeReplay = () => { clearTimeout(timer); resume(); };
      });
      if (generation !== replayGeneration) return null;
      slice = clock();
      events = 0;
    }
  }

  let pendingEdit;
  let pendingClicks = 0;
  function edit(change, clicked = false, replaceProtected = false, availableOnly = false) {
    const apply = () => {
      const loaded = load();
      if (protectedPrimary && !replaceProtected) {
        state = loaded;
        return false;
      }
      const draft = loaded === state ? { ...loaded, market: { ...loaded.market } } : loaded;
      const commit = result => {
        if (result === false) return false;
        draft.time = elapsed(draft.time, Date.now());
        settleLegacyClickBoost(draft);
        draft.savedAt = Math.max(draft.savedAt, draft.market.at, draft.alphaClickTimes[draft.alphaClickTimes.length-1] ?? 0, Date.now());
        const market = draft.market;
        const outsideAlpha = market.inRealm || market.inBetaRealm ? null : economy.balance(BigInt(draft.manual), market, draft.savedAt);
        economy.recordHoldings(market, outsideAlpha);
        if (replaceProtected) { protectedPrimary = false; recoveryNote = ""; }
        state = draft;
        persist();
        paint(clicked);
        return result;
      };
      const result = change(draft);
      return result instanceof Promise ? result.then(commit) : commit(result);
    };
    const localEdit = () => {
      const result = pendingEdit ? pendingEdit.then(apply) : apply();
      if (result instanceof Promise) {
        const tail = result.then(() => {}, () => {}).then(() => {
          if (pendingEdit === tail) pendingEdit = undefined;
        });
        pendingEdit = tail;
      }
      return result;
    };
    if (!disk || !navigator.locks) return localEdit();
    const lock = availableOnly ? navigator.locks.request(key, { ifAvailable: true }, held => held ? apply() : false)
      : navigator.locks.request(key, apply);
    return lock.catch(error => {
      if (error.name !== "SecurityError" && error.name !== "NotSupportedError") throw error;
      return localEdit();
    });
  }

  const checkpoint = () => edit(() => {});
  const act = (change, clicked) => edit(s => {
    const now = Date.now();
    if (now < s.market.realmOpensAt) return false;
    if (recoveryMode || !economy.hasDeltaAutomation(s.market)) return change(s);
    const manual = BigInt(s.manual);
    return runAutomation(economy.betaAutomationSteps(manual, s.market, s.market.at, now)).then(market => {
      if (market === null) return false;
      s.market = market;
      return change(s);
    });
  }, clicked);

  function readCloseTime() {
    try {
      const legacyClose = betaCutover && disk?.getItem(key) == null ? disk?.getItem(legacyKey + ":closed-at") : null;
      const closedAt = Number(disk?.getItem(closeTimeKey) ?? legacyClose);
      return isInteger(closedAt) ? closedAt : 0;
    } catch { return 0; }
  }

  function restoreOffline(gapStart = readCloseTime()) {
    const until = Date.now();
    let report;
    const restoration = edit(async s => {
      const previous = s.market;
      if (until <= previous.at) return;
      if (document.hidden && !recoveryMode) return false;
      // A checkpoint can be newer than the production and purchases it contains.
      const manual = BigInt(s.manual);
      const replayFrom = Math.max(previous.at, previous.realmOpensAt);
      const from = gapStart < until ? Math.max(replayFrom, gapStart) : replayFrom;
      const beforeGap = !recoveryMode && from > replayFrom ?
        await runAutomation(economy.betaAutomationSteps(manual, previous, replayFrom, from - 1)) : previous;
      if (beforeGap === null) return false;
      const afterPurchases = recoveryMode ? beforeGap : await runAutomation(economy.betaAutomationSteps(manual, beforeGap, from, until));
      if (afterPurchases === null) return false;
      const settled = economy.settleProduction(afterPurchases, until, manual);
      if (settled.earned === previous.earned && afterPurchases === previous) return;
      s.market = settled;
      const alpha = BigInt(settled.earned) - economy.produced(beforeGap, from, undefined, undefined, manual);
      const beta = settled.beta - beforeGap.beta;
      const spent = BigInt(settled.spent) - BigInt(beforeGap.spent);
      if (until - from >= 1000 && (alpha > 0n || beta > 0)) report = { elapsed: until - from, alpha, beta, spent, flow: economy.continuousBeta(settled), autoLevels: economy.expansionUnlocked(settled) && settled.gammaExpansion > 0 };
    }, false, false, recoveryMode);
    return Promise.resolve(restoration).then(() => { if (report) showOffline?.(report); });
  }

  let autoPending = false;
  function scheduleAuto(delay) {
    if (autoPending || recoveryMode || document.hidden) return;
    autoPending = true;
    setTimeout(autoBuyBeta, delay);
  }
  async function autoBuyBeta() {
    let purchased = false;
    try {
      const market = state.market;
      const now = Date.now();
      if (document.hidden || now < market.realmOpensAt) return;
      const quoteGamma = economy.autoGammaActive(market) ? economy.quoteGamma(market, now) : null;
      const gammaReady = quoteGamma !== null && market.beta >= quoteGamma.price;
      const deltaReady = economy.hasDeltaAutomation(market) && now - market.at >= (economy.continuousBeta(market) ? 100 : 1000);
      if (gammaReady || deltaReady) {
        await edit(async s => {
          if (document.hidden) return false;
          const manual = BigInt(s.manual);
          const replayed = await runAutomation(economy.betaAutomationSteps(manual, s.market, Math.max(s.market.at, s.market.realmOpensAt), now));
          if (replayed === null) return false;
          s.market = replayed === s.market ? economy.settleProduction(replayed, now, manual) : replayed;
        });
        return;
      }
      if (document.hidden || !economy.canAutoBuy(market) || now < market.realmOpensAt || now < economy.betaAutoReadyAt(market)) return;
      const balance = economy.balance(BigInt(state.manual), market, now);
      if (economy.betaPriceAbove(market, balance)) return;
      if (autoQuote?.market !== market) {
        const fits = economy.betaBundleForPurchase(market) !== null;
        autoQuote = { market, base: fits ? economy.betaBasePurchasePrice(market) : null };
      }
      if (autoQuote.base === null) return;
      if (balance < economy.betaPurchasePrice(market, balance, autoQuote.base, now)) return;
      purchased = await edit(async s => {
        if (document.hidden) return false;
        const instant = Date.now();
        const from = Math.max(s.market.at, s.market.realmOpensAt);
        const next = await runAutomation(economy.betaAutomationSteps(BigInt(s.manual), s.market, from, instant));
        if (next === null || next === s.market) return false;
        s.market = next;
        return true;
      }, true);
    } finally {
      autoPending = false;
      const waiting = state.market.betaAutoEnabled ? economy.betaAutoReadyAt(state.market) - Date.now() : 0;
      scheduleAuto(waiting > 0 ? Math.min(waiting, 100) : purchased ? 0 : 100);
    }
  }

  state = load();
  paint();
  const ready = restoreOffline();
  window.addEventListener("storage", event => {
    // Hidden tabs re-read the current disk state on visibilitychange.
    if (event.key === key && !document.hidden) { state = load(); paint(); }
  });
  let hiddenAt = document.hidden ? Date.now() : null;
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) {
      interruptReplay();
      hiddenAt = Date.now();
      const closing = hiddenAt;
      const start = visibleFrom;
      visibleFrom = null;
      edit(s => { const active = visibleFrom; visibleFrom = start; s.time = elapsed(s.time, closing); visibleFrom = active; });
    } else {
      visibleFrom = Date.now();
      state = load();
      paint();
      if (hiddenAt !== null) restoreOffline(hiddenAt);
      hiddenAt = null;
      scheduleAuto(100);
      scheduleRefresh();
    }
  });
  window.addEventListener("pagehide", () => {
    interruptReplay();
    try { checkpoint(); disk?.setItem(closeTimeKey, String(Date.now())); } catch { /* The last checkpoint is still usable. */ }
  });
  window.addEventListener("pageshow", event => { if (event.persisted) restoreOffline(); });
  setInterval(checkpoint, 60000);
  scheduleAuto(100);
  // Instant edits already paint. A passive heartbeat needs at most one frame
  // per 100 ms and none in a background tab, even on a high-refresh display.
  const statsView = document.getElementById("achievement-view");
  let refreshPending = false;
  function scheduleRefresh() {
    if (refreshPending || document.hidden) return;
    refreshPending = true;
    setTimeout(() => requestAnimationFrame(refresh), Math.max(0, 100 - (clock() - lastPaintAt)));
  }
  function refresh() {
    refreshPending = false;
    if (document.hidden) return;
    const m = state.market;
    const stickyActive = m.stickyAlphaAt !== null;
    if (clock() - lastPaintAt >= 96) {
      if (m.beta || m.alphaAutomation || m.alphaAccrualAt != null || stickyActive || statsView?.hidden === false) paint(stickyActive);
      else lastPaintAt = clock();
    }
    scheduleRefresh();
  }
  scheduleRefresh();

  return {
    ready,
    refreshStats: () => paint(),
    async increment() {
      if (state.market.inBetaRealm || state.market.stickyAlphaAt !== null || pendingClicks >= alphaClicksPerSecond) return false;
      const arrival = Date.now();
      if (state.alphaClickTimes.filter(time => time > arrival - alphaClickIntervalMs).length >= alphaClicksPerSecond) return false;
      pendingClicks++;
      try { return await act(async s => {
        if (s.market.inBetaRealm || s.market.stickyAlphaAt !== null) return false;
        const now = Math.max(Date.now(), s.alphaClickTimes[s.alphaClickTimes.length-1] ?? 0);
        const recent = s.alphaClickTimes.filter(time => time > now - alphaClickIntervalMs);
        if (recent.length >= alphaClicksPerSecond) return false;
        const manual = BigInt(s.manual);
        if (s.market.inRealm) {
          s.market = economy.settleProduction(s.market, now, manual);
          s.market.realmActivityAt = s.market.at;
        }
        const earned = economy.currentClickYield(s.market, economy.balance(manual, s.market, s.market.at));
        s.manual = String(manual + earned);
        if (!recoveryMode && economy.continuousBeta(s.market)) {
          const market = await runAutomation(economy.deltaAutomationSteps(BigInt(s.manual), s.market, now, earned));
          if (market === null) return false;
          s.market = market;
        }
        s.alphaClickTimes = [...recent, now];
        return earned;
      }, true); } finally { pendingClicks--; }
    },
    setStickyAlpha(active) {
      return act(s => {
        if (s.market.inBetaRealm || active === (s.market.stickyAlphaAt !== null)) return false;
        s.market = economy.settleProduction(s.market, Date.now(), BigInt(s.manual));
        s.market.stickyAlphaAt = active ? s.market.at : null;
      });
    },
    purchase(kind) {
      return act(s => {
        const next = economy.purchase(BigInt(s.manual), s.market, Date.now(), kind);
        if (!next) return false;
        s.market = next;
      }, true);
    },
    upgrade(kind) {
      return act(s => {
        const next = economy.purchaseUpgrade(BigInt(s.manual), s.market, Date.now(), kind);
        if (!next) return false;
        s.market = next;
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
      return act(async s => {
        if (!economy.canUseBetaAutomation(s.market)) return false;
        const now = Date.now();
        const manual = BigInt(s.manual);
        const replayed = recoveryMode ? s.market : await runAutomation(economy.betaAutomationSteps(manual, s.market, s.market.at, now));
        if (replayed === null) return false;
        s.market = economy.settleProduction(replayed, now, manual);
        s.market.betaAutoEnabled = !s.market.betaAutoEnabled;
      });
    },
    realmAction(action, nodeId) {
      const actions = { unlock: economy.unlockRealm, enter: economy.enterRealm, leave: economy.leaveRealm, tree: economy.purchaseTreeNode,
        enterBeta: economy.enterBetaRealm, leaveBeta: economy.leaveBetaRealm, charge: economy.chargeDelta,
        enchant: economy.purchaseEnchant, buyDelta: economy.purchaseDelta, resetDelta: economy.resetDelta };
      return act(s => {
        const next = actions[action]?.call(economy, BigInt(s.manual), s.market, Date.now(), nodeId);
        if (!next) return false;
        const reward = action === "leave" ? economy.alphaRealmReward(s.market, next.at) : 0;
        s.market = next;
        return action === "leave" ? { reward } : true;
      }, true);
    },
    clearAlchemyBeta() {
      return edit(s => {
        const next = economy.clearAlchemyBeta(BigInt(s.manual), s.market, Date.now());
        if (!next) return false;
        s.market = next;
        return true;
      }, true);
    },
    transferBeta(action) {
      return act(s => {
        const next = economy.transferBeta(s.market, action);
        if (!next) return false;
        s.market = next;
        return true;
      }, true);
    },
    resetEnchants(expected) {
      return edit(s => {
        const now = Date.now();
        const m = s.market;
        if (!expected || !enchantResetSave || !m.alchemyBetaMax || now < Math.max(m.at, m.realmOpensAt)) return false;
        // Compare under the same cross-tab lock as the write. Production can
        // tick during confirmation, but a second reset, transfer or purchase
        // must never use amounts shown by a stale dialog.
        if (m.enchantResets !== (expected.enchantResets ?? 0) || m.betaVault !== (expected.betaVault ?? 0) ||
            m.alchemyBeta !== expected.alchemyBeta || m.alchemyBetaMax !== expected.alchemyBetaMax ||
            m.peakAlchemyBeta !== expected.peakAlchemyBeta || m.inRealm !== expected.inRealm ||
            m.inBetaRealm !== expected.inBetaRealm ||
            Object.keys(economy.enchantNodes).some(id => m.enchants[id] !== expected.enchants?.[id])) return false;
        const first = !m.betaVaultUnlocked;
        const refund = economy.enchantRefund(m);
        const stock = m.betaVault + refund;
        if (!isInteger(stock) || !isInteger(m.enchantResets + 1)) return false;
        // Verify the exact embedded save, including its compact large-number
        // ledger. Its timestamps and test player's time never enter this run.
        const restored = decode(enchantResetSave.textContent);
        const next = restored.market;
        next.at = next.realmOpensAt = next.betaAutoAt = now;
        if (!first) next.alchemyBeta = 0;
        next.peakAlchemyBeta = Math.max(m.peakAlchemyBeta, next.peakAlchemyBeta);
        next.betaVaultUnlocked = true;
        next.betaVault = stock;
        next.enchantResets = m.enchantResets + 1;
        Object.assign(s, { version: vaultSaveVersion, savedAt: now, manual: restored.manual, market: next });
        return { first, refund };
      }, true);
    },
    reset() {
      return edit(s => {
        const fresh = initial();
        visibleFrom = document.hidden ? null : fresh.savedAt;
        lastVerified = null;
        try { disk?.removeItem(backupKey); } catch { /* Reset in memory. */ }
        Object.assign(s, fresh);
      }, false, true);
    },
    exportSave() {
      // Export the in-memory state (the same object persist() writes), not a
      // re-read from disk: a purchase made since the last load must be included.
      const snapshot = JSON.parse(JSON.stringify(state));
      settleLegacyClickBoost(snapshot);
      const market = snapshot.market;
      if (!market.inRealm && !market.inBetaRealm) {
        economy.recordHoldings(market, economy.balance(BigInt(snapshot.manual), market, Date.now()));
      }
      return encode(snapshot);
    },
    importSave(raw) {
      const restored = decode(raw);
      if (!window.confirm("用所选存档替换当前进度？")) return;
      return edit(s => {
        visibleFrom = document.hidden ? null : Date.now();
        Object.assign(s, restored);
      }, false, true);
    }
  };
}
