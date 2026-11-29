"use strict";

// Extra precision keeps compounded growth accurate before rounding the quote.
const pricePrecision = 10n ** 36n;
function alphaUpgradeCost(level, discountLevel, scale, enhancedDiscount) {
  const discount = BigInt(discountLevel ?? 0);
  let rawNumerator = 200000n;
  let rawDenominator = 1n;
  const previousLevel = BigInt(level ?? 0);
  for (let step = 0n; step < previousLevel && step < 12n; step++) {
    // The raw price multiplier rises from 2 to 5 as the current level goes from 1 to 12.
    rawNumerator *= 264n + step * (47n - step);
    rawDenominator *= 132n;
  }
  const ordinarySteps = (previousLevel < 39n ? previousLevel : 38n) - 12n;
  if (ordinarySteps > 0n) rawNumerator *= 13n ** ordinarySteps;
  // Level 39 to 40 is 169x, increasing linearly to 2197x for 168 to 169.
  const span = 168n - 39n;
  for (let current = 39n; current <= previousLevel; current++) {
    rawNumerator *= 169n * span + (2197n - 169n) * (current - 39n);
    rawDenominator *= span;
  }
  const factor = enhancedDiscount ? 10n ** discount : 5n ** discount;
  const numerator = enhancedDiscount ? rawNumerator : rawNumerator * 4n ** discount;
  const price = numerator * scale / (rawDenominator * factor);
  return price > 0n ? price : 1n;
}
function alphaDiscountUpgradeCost(level, scale) {
  const previousLevel = BigInt(level ?? 0);
  if (previousLevel >= 13n) {
    const basePrice = 10n ** 45n * scale * 2197n ** (previousLevel - 13n);
    if (previousLevel < 100n) return basePrice;
    const steps = previousLevel - 99n;
    const exponent = steps * (steps + 1n) / 2n;
    return basePrice * 27n ** exponent / 25n ** exponent;
  }
  let numerator = 100000n * scale;
  let denominator = 1n;
  for (let step = 0n; step < previousLevel && step < 6n; step++) {
    numerator *= 8n * step + 12n;
    denominator *= step + 6n;
  }
  if (previousLevel > 6n) numerator *= 16n ** (previousLevel - 6n);
  return numerator / denominator;
}
const upgradePrices = new Map([
  ["alphaAutomation", (market, scale) => alphaUpgradeCost(market.alphaAutomation, market.alphaUpgradeDiscount, scale, market.alphaDiscountLevelUnlock)],
  ["alphaClickBoost", (market, scale) => alphaUpgradeCost(market.alphaClickBoost, market.alphaUpgradeDiscount, scale, market.alphaDiscountLevelUnlock)],
  ["alphaUpgradeDiscount", (market, scale) => alphaDiscountUpgradeCost(market.alphaUpgradeDiscount, scale)],
  ["alphaClickLevelUnlock", (_, scale) => 10n ** 15n * scale],
  ["alphaDiscountLevelUnlock", (_, scale) => 10n ** 45n * scale],
  ["betaRetention", 800n],
  ["betaAutomation", 800n],
  ["betaPriceReduction", market => 800n * 2n ** BigInt(market.betaPriceReduction ?? 0)],
  ["betaClickProduction", 2197n],
  ["betaAutomationSpeed", market => {
    const level = BigInt(market.betaAutomationSpeed ?? 0);
    if (level >= 7n) {
      const steps = level - 6n;
      const finalPrice = AlchemyEconomy.gammaPrice(168) + 500n;
      return 46800n + (finalPrice - 46800n) * steps * (steps + 7n) / 78n;
    }
    const early = level < 5n ? level : 5n;
    const late = level - early;
    return 6500n + 1500n * early + 1100n * early * (early - 1n) +
      10800n * late + 100n * late * (late - 1n);
  }],
  ["gammaAlphaBoost", 20n],
  ["gammaFreeBeta", 21n],
  ["gammaBatchBoost", 29n],
  ["gammaBulkPurchase", 40n],
  ["gammaKeepsResources", 100n],
]);

function fixedPower(base, exponent) {
  let power = pricePrecision;
  while (exponent > 0n) {
    if (exponent % 2n === 1n) power = power * base / pricePrecision;
    exponent /= 2n;
    if (exponent > 0n) base = base * base / pricePrecision;
  }
  return power;
}

function betaExponentialSum(base, count) {
  return (fixedPower(base, count) - pricePrecision) * pricePrecision / (base - pricePrecision) - count * pricePrecision;
}

function floorSquareRoot(value) {
  let root = 1n << BigInt(Math.ceil(value.toString(2).length / 2));
  while (true) {
    const next = (root + value / root) / 2n;
    if (next >= root) return root;
    root = next;
  }
}

// Apply a fractional exponent to whole alpha units, retaining significant digits
// even when the fixed-point amount is larger than a JavaScript Number.
function powerAlpha(units, exponent) {
  const scale = AlchemyEconomy.scale;
  if (units <= scale || exponent === 1) return units;
  const digits = units.toString();
  const head = digits.slice(0, 15);
  const log = (Math.log10(Number(head)) + digits.length - head.length - 9) * exponent + 9;
  const shift = Math.floor(log) - 14;
  const significand = BigInt(Math.round(10 ** (log - shift)));
  return shift >= 0 ? significand * 10n ** BigInt(shift) : significand / 10n ** BigInt(-shift);
}

// Money and production use billionths of an alpha.
const AlchemyEconomy = {
  treeNodes: {
    "ss-0": { cost: 1, requires: [], text: "秘境内启用 Al11，效果为等级 ÷ 13。" },
    "ss-1": { cost: 1, requires: ["ss-0"], text: "削弱秘境内 β 价格软上限。" },
    "ss-2": { cost: 1, requires: ["ss-0"], text: "小幅削弱秘境内 α 获取量软上限。" },
    "ss-3": { cost: 1, requires: ["ss-0"], text: "略微加强 Al12 在秘境内的效果。" },
    "ss-1-2": { cost: 2, requires: ["ss-1", "ss-2"], text: "Al11 在秘境内的效果改为等级 ÷ 5。" },
    "ss-1-3": { cost: 3, requires: ["ss-1", "ss-3"], text: "进一步削弱秘境内 β 价格软上限。" },
    "ss-2-3": { cost: 3, requires: ["ss-2", "ss-3"], text: "略微增强炼金因子 αmax 在秘境内的效果。" },
    "ss-1-23": { cost: 7, requires: ["ss-1-2", "ss-1-3"], text: "大幅削弱秘境内 α 获取量软上限，并延缓挂机收益衰减。" },
    "ss-2-13": { cost: 8, requires: ["ss-1-2", "ss-2-3"], text: "秘境内完全解禁 Al11。" },
    "ss-3-12": { cost: 9, requires: ["ss-1-3", "ss-2-3"], text: "秘境内解禁 Al22，同时禁用 Al25。" },
    "ss-4-1": { cost: 91, requires: ["ss-1-23", "ss-2-13"], text: "根据累计获得的炼金因子 α，提升秘境外的 β 获取量及其对 α 的增益。" },
    "ss-4-2": { cost: 26, requires: ["ss-1-23", "ss-3-12"], text: "秘境内解禁 Al25 的前 12 级。" },
    "ss-4-3": { cost: 39, requires: ["ss-2-13", "ss-3-12"], text: "大幅削弱秘境内 β 价格软上限。" }
  },
  scale: 1000000000n,
  productionMultiplierPercent: 306n,
  stickyAlphaClicksPerSecond: 12,
  gammaResetAlpha: 100n,
  betaAutoInterval: 1000,
  alchemyUnlockGamma: 13,
  a4BetaGoal: 2197,
  a5GammaGoal: 169,
  realmGammaCap: 13,
  realmUnlockCost: 10n ** 75n * 1000000000n,
  realmUnlockMs: 3000,
  alphaAutomationMax: 13,
  alphaClickBoostMax: 13,
  alphaUpgradeDiscountMax: 13,
  extendedAlphaMax: 169,
  betaPriceReductionMax: 13,
  betaAutomationSpeedMax: 13,
  // Keep beta holdings and fixed-point exponential quotes within the supported range.
  maxBeta: 120 * (1024 + 16),
  betaCapacity(market) {
    return this.maxBeta * 2 ** Math.max(0, (market.betaPriceReduction ?? 0) - 7);
  },
  empty() {
    return { beta: 0, betaCarry: "0", gamma: 0, revision: 0, spent: "0", earned: "0", at: 0, stickyAlphaAt: null,
      alphaAutomation: 0, alphaClickBoost: 0, alphaUpgradeDiscount: 0, betaRetention: false, betaAutomation: false,
      betaAutoEnabled: false, betaPriceReduction: 0,
      betaAutoAt: null, a4Earned: false, peakGamma: 0, gammaAlphaBoost: false,
      gammaFreeBeta: false, freeBetaOrders: 0, freeBetaUnits: 0, gammaBatchBoost: false,
      alphaClickLevelUnlock: false, alphaDiscountLevelUnlock: false, betaClickProduction: false, betaAutomationSpeed: 0,
      gammaBulkPurchase: false, gammaKeepsResources: false, freeBetaOrderCredit: 0,
      realmOpensAt: 0, inRealm: false, realmRunPeak: 0, realmActivityAt: null, realmTwelveAt: null, alchemyAlphaMax: 0, alchemyAlpha: 0,
      alchemyAlphaSpent: 0, treeRoot: false, treeUpgrades: [], a7Earned: false };
  },
  highestGamma(market) {
    return Math.max(market.gamma, market.peakGamma ?? 0);
  },
  betaBase(gamma, discountLevel = 0) {
    const g = BigInt(gamma);
    const level = BigInt(discountLevel);
    let remaining = 1n;
    for (let step = 0n; step < level; step++) {
      remaining *= 75n - 2n * step;
    }
    return pricePrecision + pricePrecision * (g + 2n) * remaining / (50n * (g + 1n) * 100n ** level);
  },
  betaStartingPrice(level = 0) {
    return BigInt(Math.max(1, 169 - 13 * level)) * this.scale;
  },
  price(beta, gamma, discountLevel = 0) {
    const n = BigInt(beta);
    const g = BigInt(gamma);
    const steadyRise = 18n * n * pricePrecision + n * (n - 1n) * (pricePrecision / 1000n);
    const reducedGrowth = betaExponentialSum(this.betaBase(gamma, discountLevel), n);
    // Reserve 8% of the exponential term for growth determined by Gamma alone.
    const growth = discountLevel === 0 ? 100n * reducedGrowth :
      92n * reducedGrowth + 8n * betaExponentialSum(this.tailBase(gamma, discountLevel), n);
    const exponentialRise = 3n * growth / 1000000n;
    const discountedRise = steadyRise * (g + 3n) / (3n * (g + 1n))
      + exponentialRise * (g + 2n) / (2n * (g + 1n));
    return this.betaStartingPrice(discountLevel) + discountedRise / (pricePrecision / this.scale);
  },
  tailBase(gamma, level) {
    const extra = BigInt(Math.max(0, level - 7));
    if (!extra) return this.betaBase(gamma);
    const late = extra - 1n;
    return pricePrecision + (this.betaBase(gamma) - pricePrecision) * 4n * 13n ** late / (5n * 20n ** late);
  },
  keepsLowerFactors(market) { return market.gammaKeepsResources && !market.inRealm; },
  canUseBetaAutomation(market) {
    return market.betaAutomation && (!market.inRealm || this.hasTreeNode(market, "ss-3-12"));
  },
  canAutoBuy(market) { return market.betaAutoEnabled && this.canUseBetaAutomation(market); },
  unlockRealm(manual, market, now) {
    if (market.realmOpensAt || this.highestGamma(market) < this.a5GammaGoal ||
        this.balance(manual, market, now) < this.realmUnlockCost) return null;
    return { ...this.settlePurchase(market, now, manual), realmOpensAt: now + this.realmUnlockMs };
  },
  enterRealm(manual, market, now) {
    if (!market.realmOpensAt || now < market.realmOpensAt || market.inRealm) return null;
    const next = this.settlePurchase(market, now, manual);
    next.gamma = 0;
    next.realmRunPeak = 0;
    next.inRealm = true;
    return this.resetLowerFactors(manual, next);
  },
  leaveRealm(manual, market, now) {
    if (!market.inRealm) return null;
    const next = this.settlePurchase(market, now, manual);
    next.alchemyAlphaMax = Math.max(next.alchemyAlphaMax, next.realmRunPeak);
    next.alchemyAlpha += next.gamma;
    next.a7Earned = next.a7Earned || next.gamma === this.realmGammaCap;
    next.inRealm = false;
    next.realmRunPeak = 0;
    return this.resetLowerFactors(manual, next);
  },
  hasTreeNode(market, id) {
    return id === "ss-0" ? market.treeRoot : market.treeUpgrades?.includes(id) ?? false;
  },
  meetsTreePrerequisites(market, id) {
    return this.treeNodes[id].requires.every(parent => this.hasTreeNode(market, parent));
  },
  purchaseTreeNode(manual, market, now, id) {
    if (!Object.hasOwn(this.treeNodes, id) || !market.alchemyAlphaMax ||
        this.hasTreeNode(market, id) || !this.meetsTreePrerequisites(market, id)) return null;
    const { cost } = this.treeNodes[id];
    if (cost === null || market.alchemyAlpha < cost) return null;
    const next = this.settlePurchase(market, now, manual);
    next.alchemyAlpha -= cost;
    next.alchemyAlphaSpent += cost;
    if (id === "ss-0") next.treeRoot = true;
    else next.treeUpgrades = [...(market.treeUpgrades ?? []), id];
    if (id === "ss-4-1") this.creditFreeBeta(next);
    return next;
  },
  gammaPrice(gamma, inRealm = false) {
    const g = BigInt(gamma);
    const growth = g * (g + 1n);
    let price = 169n + 4n * g + 2n * growth - growth / 10n - g / 5n;
    if (g >= 100n) price += 5869n * (g - 99n) ** 3n / 69n ** 3n;
    if (g > 165n) {
      const milestoneSteps = (g < 168n ? g : 168n) - 165n;
      price += 1586n * milestoneSteps ** 6n / 729n;
    }
    if (g > 168n) {
      const excess = g - 168n;
      price += 12000n * excess + 1800n * excess ** 2n;
    }
    if (inRealm && gamma >= this.realmGammaCap) {
      price += 10n ** 13n * (g - BigInt(this.realmGammaCap) + 1n) ** 13n;
    }
    return price;
  },
  quoteGamma(market) {
    const price = this.gammaPrice(market.gamma, market.inRealm);
    if (!market.gammaBulkPurchase || market.beta < price) return { price, count: 1 };
    let low = market.gamma;
    let high = market.gamma + market.beta;
    if (market.inRealm && market.beta < this.gammaPrice(this.realmGammaCap, true)) {
      high = this.realmGammaCap - 1;
    }
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (this.gammaPrice(middle, market.inRealm) <= market.beta) low = middle;
      else high = middle - 1;
    }
    return { price: this.gammaPrice(low, market.inRealm), count: low - market.gamma + 1 };
  },
  betaYield(gamma, boosted = false) {
    const g = BigInt(gamma);
    const base = floorSquareRoot((1024n + 65n * g) * this.scale ** 2n) - 31n * this.scale;
    if (!boosted) return base;
    const softCap = 169n;
    const curveScale = 90000n;
    const capped = g <= softCap ? g : softCap;
    const multiplier = curveScale + capped * (capped + 1470n);
    if (g <= softCap) return base * multiplier / curveScale;
    const excess = g - softCap;
    const taper = 200n + 10n * excess;
    return base * (multiplier * taper + curveScale * excess) / (curveScale * taper);
  },
  outsideBetaMultiplier(market) {
    if (market.inRealm || !this.hasTreeNode(market, "ss-4-1")) return this.scale;
    const total = market.alchemyAlpha + market.alchemyAlphaSpent;
    const softCap = 169;
    const softened = total <= softCap ? total : softCap + softCap * Math.log1p((total - softCap) / softCap);
    return BigInt(Math.round((1 + 2.25 * (Math.sqrt(1 + softened / 13) - 1)) * Number(this.scale)));
  },
  currentBetaYield(market) {
    return this.betaYield(market.gamma, market.gammaBatchBoost) * this.outsideBetaMultiplier(market) / this.scale;
  },
  betaBundle(market) {
    const units = this.currentBetaYield(market);
    const average = Number(units) / Number(this.scale);
    if (this.keepsLowerFactors(market) && this.freeBetaRemaining(market) > 0) {
      // Free orders share their own fractional total at the current batch size.
      const previous = BigInt(market.freeBetaOrders) * units;
      return { count: Number((previous + units) / this.scale - previous / this.scale),
        carry: market.betaCarry ?? "0", average };
    }
    const credited = units + BigInt(market.betaCarry ?? "0");
    return { count: Number(credited / this.scale), carry: String(credited % this.scale), average };
  },
  gammaClickMultiplier(gamma) {
    const g = BigInt(gamma);
    if (g === 0n) return { numerator: 13n, denominator: 10n };
    if (g >= 28n) {
      const gained = g - 28n;
      const milestone = 169n - 28n;
      // Start near the previous slope, then taper to reach 13 at the milestone.
      const taper = 100n;
      const denominator = milestone * (gained + taper);
      return { numerator: 2n * denominator + 11n * gained * (milestone + taper), denominator };
    }
    const numerator = 53n * g + 9100n;
    const denominator = 10n * (g + 700n);
    if (g <= 25n) return { numerator, denominator };
    const boostSteps = g - 25n;
    return { numerator: numerator * 390n + denominator * 71n * boostSteps, denominator: denominator * 390n };
  },
  clickYield(beta, boostLevel = 0, legacyBoost = false, gammaBoost = 0) {
    const n = BigInt(beta);
    const growthScale = 800n;
    const weight = n * (n + growthScale);
    const level = BigInt(boostLevel);
    const base = this.gammaClickMultiplier(gammaBoost);
    const multiplier = legacyBoost ? 10n + level : base.numerator ** level;
    const divisor = legacyBoost ? 10n : base.denominator ** level;
    // Apply the independent multiplier to the bonus from all currently held beta, then round.
    return this.scale + 320n * this.scale * weight * multiplier / ((growthScale * growthScale + weight) * divisor);
  },
  rawClickYield(market) {
    if (market.inRealm) {
      const base = this.gammaClickMultiplier(market.gammaAlphaBoost ? market.gamma : 0);
      const level = market.alphaClickBoost ?? 0;
      const strength = this.hasTreeNode(market, "ss-3") ? 1.18 : 1;
      const effect = (Number(base.numerator) / Number(base.denominator)) ** (strength * Math.sqrt(level) / 3);
      return this.scale + (this.clickYield(market.beta) - this.scale) * BigInt(Math.round(effect * 1e6)) / 1000000n;
    }
    const click = this.clickYield(market.beta, market.alphaClickBoost, market.legacyClickBoost,
      market.gammaAlphaBoost ? market.gamma : 0);
    return this.scale + (click - this.scale) * this.outsideBetaMultiplier(market) / this.scale;
  },
  amplifyAlpha(market, units) {
    const best = Math.min(market.alchemyAlphaMax ?? 0, this.realmGammaCap);
    const strength = market.inRealm && this.hasTreeNode(market, "ss-2-3") ? 0.162 : 0.15;
    return best ? powerAlpha(units, 1 + strength * best ** 0.82) : units;
  },
  applyRealmIncome(market, raw, balance = 0n) {
    if (!market.inRealm || !raw) return raw;
    // Marginal yield is k/(k + alpha). Integrate across the changing balance
    // so an offline grant follows the same curve as many active ticks.
    const stockScale = this.hasTreeNode(market, "ss-2") ? 845000n : 650000n;
    const stockBoost = this.hasTreeNode(market, "ss-1-23") ? 8n : 1n;
    const k = stockScale * stockBoost * this.scale;
    const start = k + balance;
    return floorSquareRoot(start * start + 2n * k * raw) - start;
  },
  realmAutomaticTime(market, from, until, unitsPerMs = 1n) {
    const activity = BigInt(market.realmActivityAt ?? market.at) * unitsPerMs;
    const improved = this.hasTreeNode(market, "ss-1-23");
    const grace = (improved ? 1200000n : 180000n) * unitsPerMs;
    const taper = (improved ? 5400000n : 240000n) * unitsPerMs;
    const elapsed = until - from;
    if (until - activity <= grace) return elapsed * this.scale;
    // Integrate the rate (taper / (taper + idle))² past the grace period.
    const pastGrace = until - activity - grace;
    const earlier = from - activity - grace;
    const tailFrom = earlier > 0n ? earlier : 0n;
    const fullRateTime = earlier < 0n ? -earlier : 0n;
    const tailTime = this.scale * taper ** 2n * (pastGrace - tailFrom) /
      ((taper + tailFrom) * (taper + pastGrace));
    return fullRateTime * this.scale + tailTime;
  },
  currentClickYield(market, balance = 0n, stickyAt = null) {
    let raw = this.amplifyAlpha(market, this.rawClickYield(market));
    if (market.inRealm && stickyAt !== null) {
      const rate = BigInt(this.stickyAlphaClicksPerSecond);
      const end = BigInt(stickyAt) * rate;
      raw = raw * this.realmAutomaticTime(market, end - 1000n, end, rate) / (1000n * this.scale);
    }
    return this.applyRealmIncome(market, raw, balance);
  },
  rate(beta) { return Number(this.productionMultiplierPercent) / 100 * beta * (0.95 + 4 / (99 + beta)); },
  rawBetaProduction(market, elapsed, multiplierPercent, timeScale = 1n) {
    const n = BigInt(market.beta), divisor = 99n + n;
    const passive = elapsed * multiplierPercent * this.scale * n * (95n * divisor + 400n) / (timeScale * 10000000n * divisor);
    const extra = market.betaClickProduction && n > 0n ? elapsed * this.rawClickYield(market) / (1000n * timeScale) : 0n;
    return passive * this.outsideBetaMultiplier(market) / this.scale + extra;
  },
  amplifiedBetaProduction(market, elapsed, multiplierPercent, timeScale = 1n) {
    return market.alchemyAlphaMax
      ? this.amplifyAlpha(market, this.rawBetaProduction(market, 1000n, multiplierPercent)) * elapsed / (1000n * timeScale)
      : this.rawBetaProduction(market, elapsed, multiplierPercent, timeScale);
  },
  betaProduction(market, elapsed, multiplierPercent = this.productionMultiplierPercent, now = market.at, balance = 0n) {
    const active = market.inRealm
      ? this.realmAutomaticTime(market, BigInt(now), BigInt(now) + elapsed)
      : elapsed;
    const timeScale = market.inRealm ? this.scale : 1n;
    return this.applyRealmIncome(market, this.amplifiedBetaProduction(market, active, multiplierPercent, timeScale), balance);
  },
  produced(market, now, multiplierPercent = this.productionMultiplierPercent,
    stickyRate = this.stickyAlphaClicksPerSecond, manual = 0n) {
    const until = Math.max(now, market.at);
    const elapsed = market.inRealm
      ? this.realmAutomaticTime(market, BigInt(market.at), BigInt(until))
      : BigInt(until - market.at);
    const timeScale = market.inRealm ? this.scale : 1n;
    const passive = this.amplifiedBetaProduction(market, elapsed, multiplierPercent, timeScale);
    const autoLevel = market.inRealm && !market.treeRoot ? 0n : BigInt(market.alphaAutomation ?? 0);
    let autoDivisor = 1n;
    if (market.inRealm && !this.hasTreeNode(market, "ss-2-13")) {
      autoDivisor = this.hasTreeNode(market, "ss-1-2") ? 5n : 13n;
    }
    const anchor = market.stickyAlphaAt;
    let stickyWeight = 0n;
    if (anchor != null) {
      const rate = BigInt(stickyRate);
      const firstTick = BigInt(market.at - anchor) * rate / 1000n;
      const lastTick = BigInt(until - anchor) * rate / 1000n;
      if (market.inRealm) {
        const origin = BigInt(anchor) * rate;
        stickyWeight = this.realmAutomaticTime(market, origin + firstTick * 1000n, origin + lastTick * 1000n, rate);
      } else {
        stickyWeight = (lastTick - firstTick) * 1000n;
      }
    }
    const click = stickyWeight || autoLevel ? this.rawClickYield(market) : 0n;
    const collected = (this.amplifyAlpha(market, click * autoLevel / autoDivisor) * elapsed +
      this.amplifyAlpha(market, click) * stickyWeight) / (1000n * timeScale);
    const earned = BigInt(market.earned);
    return earned + this.applyRealmIncome(market, passive + collected, manual + earned - BigInt(market.spent));
  },
  balance(manual, market, now) {
    return manual + this.produced(market, now, undefined, undefined, manual) - BigInt(market.spent);
  },
  settleProduction(market, now, manual = 0n) {
    return { ...market, earned: String(this.produced(market, now, undefined, undefined, manual)), at: Math.max(now, market.at) };
  },
  settlePurchase(market, now, manual = 0n) {
    return { ...this.settleProduction(market, now, manual), revision: market.revision + 1,
      a4Earned: Boolean(market.a4Earned || market.beta >= this.a4BetaGoal), peakGamma: this.highestGamma(market) };
  },
  upgradeLevelCap(kind, market) {
    if (kind === "alphaAutomation") return market.alphaClickLevelUnlock ? this.extendedAlphaMax : this.alphaAutomationMax;
    if (kind === "alphaClickBoost") return market.alphaClickLevelUnlock ? this.extendedAlphaMax : this.alphaClickBoostMax;
    if (kind === "alphaUpgradeDiscount") {
      return market.alphaDiscountLevelUnlock ? this.extendedAlphaMax : this.alphaUpgradeDiscountMax;
    }
    if (kind === "betaPriceReduction") return this.betaPriceReductionMax;
    if (kind === "betaAutomationSpeed") return this.betaAutomationSpeedMax;
    return null;
  },
  upgradeCurrency(kind) {
    if (kind.startsWith("alpha")) return "alpha";
    return kind.startsWith("gamma") ? "gamma" : "beta";
  },
  upgradeUnlocked(market, kind) {
    if (kind === "gammaFreeBeta") return market.gammaAlphaBoost;
    if (kind === "gammaBatchBoost") return market.gammaFreeBeta;
    if (kind === "alphaClickLevelUnlock" || kind === "alphaDiscountLevelUnlock" ||
        kind === "betaClickProduction" || kind === "betaAutomationSpeed" ||
        kind === "gammaBulkPurchase" || kind === "gammaKeepsResources") {
      return market.a4Earned || market.beta >= this.a4BetaGoal;
    }
    return true;
  },
  upgradeComplete(market, kind) {
    const cap = this.upgradeLevelCap(kind, market);
    return cap === null ? Boolean(market[kind]) : (market[kind] ?? 0) >= cap;
  },
  upgradePrice(market, kind) {
    const price = upgradePrices.get(kind);
    if (price == null || !this.upgradeUnlocked(market, kind) || this.upgradeComplete(market, kind)) return null;
    return typeof price === "function" ? price(market, this.scale) : price;
  },
  purchaseUpgrade(manual, market, now, kind) {
    if (this.highestGamma(market) < this.alchemyUnlockGamma) return null;
    const price = this.upgradePrice(market, kind);
    if (price === null) return null;
    const next = this.settlePurchase(market, now, manual);
    const currency = this.upgradeCurrency(kind);
    if (currency === "alpha") {
      if (manual + BigInt(next.earned) - BigInt(market.spent) < price) return null;
      next.spent = String(BigInt(market.spent) + price);
    } else {
      if (market[currency] < price) return null;
      next[currency] -= Number(price);
    }
    next[kind] = this.upgradeLevelCap(kind, market) === null ? true : (market[kind] ?? 0) + 1;
    if (currency === "gamma" || (currency === "beta" && market.gammaFreeBeta)) {
      return this.resetLowerFactors(manual, next);
    }
    return next;
  },
  resetGammaRun(manual, market, now) {
    if (this.highestGamma(market) === 0) return null;
    return this.resetLowerFactors(manual, this.settlePurchase(market, now, manual));
  },
  resetLowerFactors(manual, next) {
    next.realmActivityAt = next.inRealm ? next.at : null;
    next.realmTwelveAt = next.inRealm && next.gamma === 12 ? (next.realmTwelveAt ?? next.at) : null;
    next.beta = next.a4Earned && next.peakGamma >= this.alchemyUnlockGamma ? 3 : (next.betaRetention ? 1 : 0);
    next.betaCarry = "0";
    next.freeBetaOrders = 0;
    next.freeBetaUnits = 0;
    next.freeBetaOrderCredit = 0;
    const earned = BigInt(next.earned);
    next.spent = String(manual + earned);
    next.earned = String(earned + this.gammaResetAlpha * this.scale);
    return next;
  },
  purchase(manual, market, now, kind) {
    if (kind === "gamma") {
      const quote = this.quoteGamma(market);
      if (!quote || market.beta < quote.price) return null;
      const { count } = quote;
      const next = this.settlePurchase(market, now, manual);
      next.gamma += count;
      next.revision += count - 1;
      next.peakGamma = this.highestGamma(next);
      if (next.inRealm) next.realmRunPeak = Math.max(next.realmRunPeak, next.gamma);
      if (this.keepsLowerFactors(next)) {
        if (next.gammaFreeBeta) {
          // A gamma spent on an upgrade can leave the round with more used orders than held gamma.
          next.freeBetaOrderCredit = Math.max(next.freeBetaOrderCredit ?? 0, next.freeBetaOrders - market.gamma);
          this.creditFreeBeta(next);
        }
        return next;
      }
      return this.resetLowerFactors(manual, next);
    }
    return this.purchaseBeta(manual, market, now);
  },
  freeBetaRemaining(market) {
    return market.gammaFreeBeta ? Math.max(0, market.gamma + (market.freeBetaOrderCredit ?? 0) - market.freeBetaOrders) : 0;
  },
  creditFreeBeta(market) {
    const room = this.betaCapacity(market) - market.beta;
    if (!this.keepsLowerFactors(market) || !market.gammaFreeBeta || !market.freeBetaOrders || room <= 0) return;
    const entitlement = BigInt(market.freeBetaOrders) * this.currentBetaYield(market) / this.scale;
    const missing = entitlement - BigInt(market.freeBetaUnits);
    if (missing <= 0n) return;
    const granted = Math.min(Number(missing), room);
    market.beta += granted;
    market.freeBetaUnits += granted;
    if (market.beta >= this.a4BetaGoal) market.a4Earned = true;
  },
  betaBasePurchasePrice(market) {
    if (this.freeBetaRemaining(market) > 0) return 0n;
    const pricedBeta = Math.max(0, market.beta - (market.freeBetaUnits ?? 0));
    const price = this.price(pricedBeta, market.gamma, market.betaPriceReduction);
    if (!market.inRealm || !pricedBeta) return price;
    const extra = BigInt(Math.max(0, market.betaPriceReduction - 7));
    // Price each stretch by the beta actually held, including an Al34 bulk run.
    // The first 169 beta share one curve on every run.
    const priceNode = this.hasTreeNode(market, "ss-1");
    const discount = (priceNode ? 0.9 : 1) *
      (this.hasTreeNode(market, "ss-1-3") ? 13 / 24 : 1);
    let strain = 132n;
    let gate = Number(this.gammaPrice(0));
    for (let tier = 1; market.beta > gate && tier < this.realmGammaCap; tier++) {
      const nextGate = Number(this.gammaPrice(tier));
      const progress = Math.min(1, (market.beta - gate) / (nextGate - gate));
      let increment = 164 * progress;
      if (tier === 1) {
        // Build pressure earlier in the second gamma stretch until ss-1 is bought.
        increment = priceNode ? 245 * (1 - (1 - progress) ** 4) : 251 * (1 - (1 - progress) ** 9);
      }
      if (tier === 2) increment = 280 * progress;
      if (tier === 3) increment = 164 * (1 - (1 - progress) ** 4);
      if (tier >= 4) increment = tier <= 6 ? 0 : 10 * progress;
      strain += BigInt(Math.round(increment * discount));
      gate = nextGate;
    }
    // Strengthen Al23 from level nine without changing the realm's gate multipliers.
    const lateDiscount = extra > 1n ? extra - 1n : 0n;
    const growth = strain * pricePrecision * 499n ** extra * 39n ** lateDiscount /
      (10000n * 500n ** extra * 40n ** lateDiscount);
    const base = pricePrecision + growth;
    // Between the fourth and seventh gamma gates, soften only the additional
    // exponent. Later orders retain that discount and resume growth at the full rate.
    const fourthGate = Number(this.gammaPrice(3));
    const seventhGate = Number(this.gammaPrice(6));
    const softened = BigInt(Math.max(0, Math.min(pricedBeta, Math.min(market.beta, seventhGate) - fourthGate)));
    // Apply the seventh-gate surcharge to the held stock, so free orders and
    // a bulk gamma purchase cannot bypass the progression between gates.
    const excess = Math.max(0, market.beta - seventhGate);
    const finalDiscount = this.hasTreeNode(market, "ss-4-3");

    const lastStretch = Math.max(0, market.beta - Number(this.gammaPrice(11)));
    const wall = finalDiscount ? 1n : 2n ** BigInt(excess);
    const late = wall * fixedPower(112n * pricePrecision / 100n, BigInt(lastStretch));
    const regular = fixedPower(base, BigInt(pricedBeta) - softened);
    if (!softened) return price * regular * late / pricePrecision ** 2n;
    const softerBase = floorSquareRoot(base * pricePrecision);
    return price * regular * fixedPower(softerBase, softened) * late / (pricePrecision ** 3n);
  },
  betaPurchasePrice(market, balance = 0n, base = this.betaBasePurchasePrice(market), now = market.at) {
    if (base && market.inRealm && market.gamma === 12 && market.realmTwelveAt != null &&
        this.hasTreeNode(market, "ss-4-3") && market.beta > this.gammaPrice(6)) {
      // During the last push the outer seal gradually relents, including offline.
      const minutes = Math.max(0, now - market.realmTwelveAt) / 60000;
      const age = (minutes / 19.5) ** 20;
      const mastery = Math.min(market.alphaAutomation, market.alphaClickBoost) / this.extendedAlphaMax;
      const relief = 1 + 0.035 * mastery ** 8 * age / (1 + age);
      const reliefBase = BigInt(Math.round(relief * Number(this.scale))) * (pricePrecision / this.scale);
      base = base * pricePrecision / fixedPower(reliefBase, BigInt(market.beta) - this.gammaPrice(6));
    }
    if (!market.inRealm || !base || !balance) return base;
    // Continue the stock surcharge along its tangent at 24 times the base.
    // This keeps a lower base from increasing the final quote at large balances.
    if (balance > 24n * base) return (5n * balance + 6n * base) / 54n;
    const denominator = balance + 12n * base;
    return base + balance ** 3n / (8n * denominator ** 2n);
  },
  quoteBeta(market, balance = 0n, now = market.at) {
    const bundle = this.betaBundle(market);
    if (bundle.count > this.betaCapacity(market) - market.beta) return null;
    return { ...bundle, price: this.betaPurchasePrice(market, balance, undefined, now) };
  },
  purchaseBeta(manual, market, now, quote, automatic = false) {
    const next = this.settlePurchase(market, now, manual);
    const balance = manual + BigInt(next.earned) - BigInt(market.spent);
    if (!quote || market.inRealm) quote = this.quoteBeta(market, balance, now);
    if (!quote || balance < quote.price) return null;
    next.spent = String(BigInt(market.spent) + quote.price);
    next.beta += quote.count;
    next.betaCarry = quote.carry;
    if (quote.price === 0n) {
      next.freeBetaOrders++;
      next.freeBetaUnits += quote.count;
    } else if (next.inRealm && !automatic) {
      next.realmActivityAt = next.at;
    }
    if (next.beta >= this.a4BetaGoal) next.a4Earned = true;
    return next;
  },
  effectiveAutoSpeed(market) {
    const level = market.betaAutomationSpeed ?? 0;
    if (!market.inRealm) return level;
    return this.hasTreeNode(market, "ss-4-2") ? Math.min(12, level) : 0;
  },
  betaAutoReadyAt(market) {
    if (market.betaAutoAt == null) return market.at;
    const speed = this.effectiveAutoSpeed(market);
    const baseInterval = market.a4Earned ? this.betaAutoInterval / 2 : this.betaAutoInterval;
    const interval = speed >= this.betaAutomationSpeedMax ? 0 : Math.ceil(baseInterval / 1.3 ** speed);
    const afterCooldown = market.betaAutoAt + interval;
    return Math.max(market.at, afterCooldown);
  },
  purchaseAutoBeta(manual, market, now, quote) {
    if (!this.canAutoBuy(market) || now < this.betaAutoReadyAt(market)) return null;
    const next = this.purchaseBeta(manual, market, now, quote, true);
    if (next) next.betaAutoAt = now;
    return next;
  },
  replayBetaAutomation(manual, market, from, until) {
    if (!this.canAutoBuy(market)) return market;
    let cursor = Math.max(from, this.betaAutoReadyAt(market));
    while (cursor <= until) {
      const bundle = this.betaBundle(market);
      if (bundle.count > this.betaCapacity(market) - market.beta) break;
      const base = this.betaBasePurchasePrice(market);
      const quote = { ...bundle, price: base };
      const canAffordAt = instant => {
        const balance = this.balance(manual, market, instant);
        return balance >= this.betaPurchasePrice(market, balance, base, instant);
      };
      if (!canAffordAt(until)) break;
      if (!canAffordAt(cursor)) {
        // In the realm, the stock surcharge rises more slowly than the balance.
        let low = cursor + 1;
        let high = until;
        while (low < high) {
          const middle = low + Math.floor((high - low) / 2);
          if (canAffordAt(middle)) high = middle;
          else low = middle + 1;
        }
        cursor = low;
      }
      const purchased = this.purchaseAutoBeta(manual, market, cursor, quote);
      if (!purchased) break;
      market = purchased;
      cursor = this.betaAutoReadyAt(market);
    }
    return market;
  },
};
