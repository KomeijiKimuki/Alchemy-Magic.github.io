"use strict";

// Extra precision keeps compounded growth accurate before rounding the quote.
const pricePrecision = 10n ** 36n;
// In the beta rate, (gamma + 2)/(gamma + 1) is at most two. Once the
// discounted increment rounds to zero for all gamma, later levels do too.
const betaRateFactors = [];
for (let top = pricePrecision, bottom = 50n; 2n * top >= bottom; bottom *= 100n) {
  betaRateFactors.push({ top, bottom });
  top *= BigInt(75 - 2 * Math.min(betaRateFactors.length - 1, 13));
}
let extendedAlphaPriceLog;
function rangeProduct(first, last) {
  if (last - first < 16) {
    let result = 1n;
    for (let i = first; i <= last; i++) result *= BigInt(i);
    return result;
  }
  const mid = Math.floor((first + last) / 2);
  return rangeProduct(first, mid) * rangeProduct(mid + 1, last);
}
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
  for (let current = 39n; current <= previousLevel && current <= 168n; current++) {
    rawNumerator *= 169n * span + (2197n - 169n) * (current - 39n);
    rawDenominator *= span;
  }
  if (previousLevel > 168n) {
    const steps = previousLevel - 168n;
    const exponent = steps * (steps + 1n) / 2n;
    if (steps > 250n) {
      rawNumerator *= 2197n ** steps * fixedPower(14n * pricePrecision / 13n, exponent);
      rawDenominator *= pricePrecision;
    } else {
      rawNumerator *= 2197n ** steps * 14n ** exponent;
      rawDenominator *= 13n ** exponent;
    }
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
    if (steps > 250n) return basePrice * fixedPower(27n * pricePrecision / 25n, exponent) / pricePrecision;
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
  ["alphaAutomation", (market, scale) => alphaUpgradeCost(market.alphaAutomation, AlchemyEconomy.activeAlphaLevel(market, "alphaUpgradeDiscount"), scale, market.alphaDiscountLevelUnlock)],
  ["alphaClickBoost", (market, scale) => alphaUpgradeCost(market.alphaClickBoost, AlchemyEconomy.activeAlphaLevel(market, "alphaUpgradeDiscount"), scale, market.alphaDiscountLevelUnlock)],
  ["alphaUpgradeDiscount", (market, scale) => alphaDiscountUpgradeCost(market.alphaUpgradeDiscount, scale)],
  ["alphaClickLevelUnlock", (_, scale) => 10n ** 15n * scale],
  ["alphaDiscountLevelUnlock", (_, scale) => 10n ** 45n * scale],
  ["betaRetention", 800n],
  ["betaAutomation", 800n],
  ["betaPriceReduction", market => {
    const level = BigInt(market.betaPriceReduction ?? 0);
    if (level <= 17n) {
      const extra = level > 12n ? level - 12n : 0n;
      return 800n * 2n ** level * 21n ** extra / 20n ** extra;
    }
    // Match the previous marginal price, then grow in absolute increments.
    return 133827821n * (level - 11n) ** 5n / 6n ** 5n;
  }],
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
  ["alphaFoundation", (_, scale) => 10n ** 400n * scale],
  ["betaFlow", 819200n],
  ["gammaExpansion", market => {
    const level = BigInt(market.gammaExpansion);
    const late = level > 9n ? level - 9n : 0n;
    return 185n + 14n * level + 15n * level ** 2n / 4n + 60n * late ** 2n;
  }],
]);

const alphaPrecision = 6;
const compactAlphaDigits = 46;
const compactAlphaThreshold = 10n ** BigInt(compactAlphaDigits - 1);

// Keep one conversion per ledger column. Late-game strings can be tens of
// thousands of digits long. Compare the actual digits, even on a reused object.
const parsedAlpha = Object.create(null);
function ledgerValue(market, field) {
  const digits = market[field];
  if (digits.length < compactAlphaDigits) return BigInt(digits);
  const cached = parsedAlpha[field];
  if (cached?.digits === digits) return cached.value;
  const value = BigInt(digits);
  parsedAlpha[field] = { digits, value };
  return value;
}
function ledgerDigits(value, field) {
  const digits = String(value);
  if (digits.length >= compactAlphaDigits) parsedAlpha[field] = { digits, value };
  return digits;
}

function decimalLog(value) {
  if (value > 10n ** 120n) {
    const hex=value.toString(16);
    return Math.log10(parseInt(hex.slice(0,13),16)) + (hex.length-13)*Math.log10(16);
  }
  const digits = value.toString();
  const head = digits.slice(0, 15);
  return Math.log10(Number(head)) + digits.length - head.length;
}

function amountFromLog(log, digits = alphaPrecision) {
  if (log < 0) return 0n;
  const shift = Math.floor(log) - (digits - 1);
  const significant = BigInt(Math.round(10 ** (log - shift)));
  return shift >= 0 ? significant * 10n ** BigInt(shift) : significant / 10n ** BigInt(-shift);
}

function fixedPower(base, exponent) {
  // Keep the bounded exact path for early prices. Huge powers use a compact
  // intermediate and expand only the final value for the bigint ledger.
  const magnitude = Number(exponent) * Math.log1p(Number(base - pricePrecision) / Number(pricePrecision)) / Math.LN10;
  if (magnitude >= 1000) return amountFromLog(36 + magnitude);
  let power = pricePrecision;
  while (exponent > 0n) {
    if (exponent % 2n === 1n) power = power * base / pricePrecision;
    exponent /= 2n;
    if (exponent > 0n) base = base * base / pricePrecision;
  }
  return power;
}

function betaExponentialSum(base, count) {
  if (base === pricePrecision) return 0n;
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

function integerRoot(value, degree) {
  if (value < 2n) return value;
  let root = 1n << BigInt(Math.ceil(value.toString(2).length / Number(degree)));
  while (true) {
    const next = ((degree - 1n) * root + value / root ** (degree - 1n)) / degree;
    if (next >= root) return root;
    root = next;
  }
}

// Apply a fractional exponent to whole alpha units, retaining significant digits
// even when the fixed-point amount is larger than a JavaScript Number.
function powerAlpha(units, exponent) {
  const scale = AlchemyEconomy.scale;
  if (units <= scale || exponent === 1) return units;
  const log = (decimalLog(units) - 9) * exponent + 9;
  return amountFromLog(log, log >= compactAlphaDigits - 1 ? alphaPrecision : 15);
}

// Money and production use billionths of an alpha.
const AlchemyEconomy = {
  alphaPrecision,
  compactAlphaDigits,
  deltaCosts: { outside: 1, outside2: 1, outside3: 2, outside4: 2, outsideBetaIncome: 1,
    alpha: 1, alpha2: 1, alpha3: 2, alpha4: 2, alpha5: 2, beta: 1, beta2: 2, beta3: 2, betaAutoAlpha: 1, betaChargeGrant: 2,
    outside6: 3, outside7: 3, alpha6: 3, alpha7: 3, beta6: 4, beta7: 4,
    omega: 1, omegaOne: 1, outsideOmega: 0, alphaOmega: 0, betaOmega: 0 },
  enchantNodes: {
    "En-1-1": "outside", "En-1-2": "outside2", "En-1-3": "outsideBetaIncome", "En-1-4": "outside3",
    "En-1-5": "outside4", "En-1-6": "outside6", "En-1-7": "outside7",
    "En-2-1": "alpha", "En-2-2": "alpha2", "En-2-3": "alpha3", "En-2-4": "alpha4",
    "En-2-5": "alpha5", "En-2-6": "alpha6", "En-2-7": "alpha7",
    "En-3-1": "beta", "En-3-2": "betaAutoAlpha", "En-3-3": "beta2", "En-3-4": "beta3",
    "En-3-5": "betaChargeGrant", "En-3-6": "beta6", "En-3-7": "beta7",
  },
  enchantForDelta(deltaId) {
    return enchantByDelta.get(deltaId) ?? null;
  },
  enchantLevel(m, deltaId) {
    const id = this.enchantForDelta(deltaId);
    return id ? Number(m.enchants?.[id] || 0) : 0;
  },
  // Extra purchases of an Em upgrade light the matching enchant tiers in order.
  emTier(m, deltaId) {
    const bought = this.deltaLevel(m, deltaId);
    if (bought <= 1) return 0;
    return Math.min(3, bought - 1, this.enchantLevel(m, deltaId));
  },
  enchantPrice(m, id) {
    const target = this.enchantNodes[id];
    const level = Number(m.enchants?.[id] || 0);
    if (!target || level >= 3) return null;
    return this.deltaCosts[target] * 2 ** level;
  },
  // Each layer costs twice the previous layer. Em charges are bought with δ
  // and do not belong in this total.
  enchantRefund(m) {
    let total = 0;
    for (const [id, level] of Object.entries(m.enchants ?? {})) {
      total += this.deltaCosts[this.enchantNodes[id]] * (2 ** level - 1);
    }
    return total;
  },
  transferBeta(m, action) {
    if (!m.betaVaultUnlocked) return null;
    const room = m.peakAlchemyBeta - m.alchemyBeta;
    let change;
    switch (action) {
      case "depositOne": change = -1; break;
      case "depositAll": change = -m.alchemyBeta; break;
      case "withdrawOne": change = 1; break;
      case "withdrawMax": change = Math.min(m.betaVault, room); break;
      default: return null;
    }
    const held = m.alchemyBeta + change;
    const vault = m.betaVault - change;
    if (!change || change > room || held < 0 || vault < 0 ||
        !Number.isSafeInteger(held) || !Number.isSafeInteger(vault)) return null;
    return { ...m, alchemyBeta: held, betaVault: vault, revision: m.revision + 1 };
  },
  // One research curve across all three branches. Derive the index from
  // permanent purchases so old saves and delta refunds need no migration.
  enchantPeaks: [
    1000, 1500, 2000, 2500, 3000, 3600, 4400,
    5500, 7100, 9600, 13500, 20000, 29000, 41000,
    57000, 72000, 90000, 112000, 139000, 172000, 210000,
    265000, 340000, 435000, 550000, 690000, 855000, 1060000,
    1300000, 1580000, 1910000, 2310000, 2770000, 3300000, 3900000,
    4600000, 5400000, 6350000, 7450000, 8650000, 10000000, 11600000,
    13600000, 15900000, 18700000, 21900000, 25600000, 30200000, 35500000,
    41600000, 48800000, 57200000, 67000000, 78400000, 91800000, 107400000,
    125600000, 147000000, 172000000, 200000000, 234000000, 274000000, 320000000
  ],
  enchantCount(m) {
    return Object.values(m.enchants ?? {}).reduce((sum, level) => sum + level, 0);
  },
  enchantPeak(m) { return this.enchantPeaks[this.enchantCount(m)] ?? null; },
  purchaseEnchant(manual,m,now,id) {
    if (!Object.prototype.hasOwnProperty.call(this.enchantNodes, id) || !m.alchemyBetaMax) return null;
    const [,region,step] = id.split("-");
    const level = Number(m.enchants?.[id] || 0);
    if (level >= 3) return null;
    const previous = "En-"+region+"-"+(+step-1);
    if (+step > 1 && Number(m.enchants?.[previous] || 0) < 3) return null;
    const price = this.enchantPrice(m, id);
    const peak = this.enchantPeak(m);
    if (price === null || m.alchemyBeta < price || peak === null || !(m.peakAlchemyAlpha >= peak)) return null;
    const next = this.settlePurchase(m,now,manual);
    next.alchemyBeta = this.roundAlchemyAlpha(next.alchemyBeta - price);
    next.enchants = {...m.enchants,[id]:level+1};
    return next;
  },
  chargeRewards: { alpha: 1, beta: 2, gamma: 3 },
  totalDelta(m) {
    return Object.entries(this.chargeRewards).reduce((sum, [kind, reward]) => sum + m.charges[kind] * reward, 0);
  },
  lateDelta(id) { return id === "omega" || id === "omegaOne" || id.endsWith("Omega") || /[67]$/.test(id); },
  deltaLevel(m, id) {
    const upgrades = m.deltaUpgrades;
    let count = 0;
    if (upgrades) for (let i = 0; i < upgrades.length; i++) if (upgrades[i] === id) count++;
    return count;
  },
  deltaVisible(m, id) {
    return (!this.lateDelta(id) || m.charges.beta > 0) && (!id.endsWith("Omega") || m.deltaUpgrades.includes("omega"));
  },
  nextDeltaCost(m, id) {
    if (!Object.prototype.hasOwnProperty.call(this.deltaCosts,id) || !this.deltaVisible(m,id)) return null;
    const level = this.deltaLevel(m,id);
    if (id === "omegaOne") return level ? null : 1;
    if (id.endsWith("Omega")) return level >= 13 ? null : level + Number(m.deltaUpgrades.includes("omegaOne"));
    const enchant = this.enchantLevel(m, id);
    return level < 1 + enchant ? this.deltaCosts[id] : null;
  },
  omegaLevels(m) {
    return ["outsideOmega", "alphaOmega", "betaOmega"].reduce((sum, id) => sum + this.deltaLevel(m, id), 0);
  },
  // Ω-1 gives the charge multiplier 13; each Ω pulls it toward 1 with diminishing returns.
  chargeMultiplier(m) {
    return m.deltaUpgrades?.includes("omegaOne") ? 1 + 44 / (4 + this.omegaLevels(m)) : 13;
  },
  realmAlchemyBalance(m) {
    if (!m.deltaUpgrades.includes("alpha7")) return m.alchemyAlpha;
    const tier = this.emTier(m, "alpha7");
    return this.roundAlchemyAlpha(Math.max(m.peakAlchemyAlpha, m.alchemyAlpha) * [1, 1.5, 2, 3][tier]);
  },
  discountPower(m) {
    if (m.inRealm || m.inBetaRealm || !m.deltaUpgrades.includes("outside7")) return 0;
    return m.charges.alpha * (1 + 0.5 * this.emTier(m, "outside7"));
  },
  extendedBeta(m) {
    if (!m.deltaUpgrades.includes("outside6")) return false;
    return !m.inBetaRealm;
  },
  alpha6Active(m) {
    if (!m.deltaUpgrades.includes("alpha6")) return false;
    return m.inRealm;
  },
  beta6Active(m) {
    if (!m.deltaUpgrades.includes("beta6")) return false;
    return m.inBetaRealm;
  },
  autoGammaActive(m) {
    if (!m.deltaUpgrades.includes("alpha6")) return false;
    const tier = this.emTier(m, "alpha6");
    // Only the enchant tier grants auto-buying; base Em-2-6 keeps its old effect.
    return m.inRealm ? tier >= 1 : (!m.inBetaRealm && tier >= 3);
  },
  spentDelta(market) {
    let spent = 0;
    const omegaCounts = new Map();
    for (const id of market.deltaUpgrades) {
      if (id.endsWith("Omega")) {
        omegaCounts.set(id, (omegaCounts.get(id) ?? 0) + 1);
      } else {
        spent += this.deltaCosts[id];
      }
    }
    const omegaOne = market.deltaUpgrades.includes("omegaOne") ? 1 : 0;
    for (const count of omegaCounts.values()) {
      for (let level = 0; level < count; level++) spent += level + omegaOne;
    }
    return spent - (market.legacyEm13PaidWithGamma ? this.deltaCosts.outside3 : 0);
  },
  alphaRealmMultiplier(m, now = m.at) {
    if (!m.deltaUpgrades.includes("alpha2")) return 1;
    const tier = this.emTier(m, "alpha2");
    if (tier < 3) return [2, 6, 24][tier];
    // En-2-2 adds a sustained return on top of tier 2. Progress belongs
    // to the run, not the last click, purchase, save or gamma reset.
    const minutes = Math.max(0, now - (m.alphaAccrualAt ?? now)) / 60000;
    const duration = minutes <= 4 ? minutes : 4 + 2 * (Math.sqrt(minutes - 3) - 1);
    return 24 + Math.floor(this.enchantedAlphaMultiplier(m) * duration);
  },
  enchantedAlphaMultiplier(m) {
    // Historical out-of-cycle saves may already have a record above 13.
    const best = m.alchemyBetaMax;
    const realm = m.inRealm ? m : {...m, inRealm:true, inBetaRealm:false};
    const discount = Math.max(0, this.activeAlphaLevel(realm, "alphaUpgradeDiscount") - 169);
    const factor = 5 * 1.8 ** (Math.min(13, best) - 1) * (1 + Math.log1p(Math.max(0, best - 13)));
    return Math.round(30 * factor * (1 + discount / 720));
  },
  alphaRealmReward(m, now = m.at) {
    const amount = m.gamma * this.alphaRealmMultiplier(m, now);
    const goal = this.enchantPeak(m);
    if (!goal || this.emTier(m,"alpha2") < 3 || m.alchemyAlpha + amount <= goal) return this.roundAlchemyAlpha(amount);
    // Smooth only the extra tier-3 yield banked beyond the next goal.
    // Apply the same integral across exits, so splitting a run cannot
    // restart the curve. Never reduce the base tier-2 payout.
    const room = Math.max(0, goal - m.alchemyAlpha);
    const start = 1 + 2 * Math.max(0, m.alchemyAlpha / goal - 1);
    const extra = amount - room;
    const bank = 2 * extra / (start + Math.sqrt(start * start + 4 * extra / goal));
    return this.roundAlchemyAlpha(Math.max(m.gamma * 24, room + bank));
  },
  deltaRegions: { outside: "outside", outside2: "outside", outside3: "outside", outside4: "outside", outsideBetaIncome: "outside",
    alpha: "alpha", alpha2: "alpha", alpha3: "alpha", alpha4: "alpha", alpha5: "alpha",
    beta: "beta", beta2: "beta", beta3: "beta", betaAutoAlpha: "beta", betaChargeGrant: "beta", outside6:"outside", outside7:"outside", alpha6:"alpha", alpha7:"alpha", beta6:"beta", beta7:"beta", outsideOmega:"outside", alphaOmega:"alpha", betaOmega:"beta" },
  regionUpgradeCount(m, region) {
    const ordinary = new Set();
    let omega = 0;
    for (const id of m.deltaUpgrades) {
      if (this.deltaRegions[id] !== region) continue;
      if (id.endsWith("Omega")) omega++;
      else ordinary.add(id);
    }
    return ordinary.size + omega;
  },
  betaRealmGrant(m) {
    const t1 = this.emTier(m, "beta");
    const t3 = this.emTier(m, "beta3");
    const t5 = this.emTier(m, "betaChargeGrant");
    const chargeFactor = [1, 1.5, 2, 3][t5];
    let chargeGrant = m.deltaUpgrades.includes("betaChargeGrant")
      ? (m.charges.alpha + m.charges.beta + m.charges.gamma) * chargeFactor : 0;
    let perUpgrade = 1;
    if (m.deltaUpgrades.includes("beta3")) {
      perUpgrade += (t3 === 3 ? this.totalDelta(m) : m.delta) * [1, 2, 3, 3][t3];
    }
    const count = m.deltaUpgrades.includes("beta") ? this.regionUpgradeCount(m, "beta") : 0;
    const batch = t1 >= 3 ? Number(this.betaYield(m.gamma, m.gammaBatchBoost)) / Number(this.scale) : 1;
    const grant = chargeGrant + count * perUpgrade * [1, 2, 3, 3][t1] * batch;
    const units = BigInt(Math.round(grant * Number(this.scale)));
    return Number(this.amplifyBeta(m, units) / this.scale);
  },
  updateBetaGrant(previous, next) {
    if (!next.inBetaRealm) return;
    const available = next.beta + next.betaGrantOverflow;
    const change = this.betaRealmGrant(next) - this.betaRealmGrant(previous);
    const total = Math.max(0, Math.min(Number.MAX_SAFE_INTEGER, available + change));
    next.beta = Math.min(total, this.betaCapacity(next));
    next.betaGrantOverflow = total - next.beta;
  },
  deltaKinds: ["alphaFoundation", "betaFlow", "gammaExpansion"],
  outsideDelta(m) { return !m.inRealm && !m.inBetaRealm && m.deltaUpgrades?.includes("outside"); },
  expansionUnlocked(m) {
    return m.deltaUpgrades.includes("outside") && (this.emTier(m, "outside") >= 3 ||
      (!m.inBetaRealm && (!m.inRealm || m.deltaUpgrades.includes("alpha5"))));
  },
  continuousBeta(m) { return m.betaFlow && (this.outsideDelta(m) || this.emTier(m, "outside") >= 2); },
  capMemo: new Map(),
  resourceCap(m, kind) {
    const start = { alpha: 169n, beta: 13n, gamma: 1n }[kind];
    const charges = BigInt(m.charges[kind]);
    const omega = m.deltaUpgrades?.includes("omegaOne") ? this.omegaLevels(m) : -1;
    const last = this.capMemo.get(kind);
    if (last?.charges === charges && last.omega === omega) return last.value;
    const base = BigInt(4 + omega);
    // Cap after 9 infusions is the tenth target. The eleventh and later
    // targets compound successive square factors in addition to the usual base.
    const growth = kind === "alpha" && charges >= 10n ? rangeProduct(2, Number(charges) - 8) ** 2n : 1n;
    const value = omega < 0 ? start * growth * 13n ** charges :
      start * growth * (base + 44n) ** charges / base ** charges;
    this.capMemo.set(kind,{charges,omega,value});
    return value;
  },
  treeNodes: {
    "ss-0": { cost: 1, requires: [], text: "秘境内启用 AL11，效果为等级 ÷ 13。" },
    "ss-1": { cost: 1, requires: ["ss-0"], text: "削弱秘境内 β 价格软上限。" },
    "ss-2": { cost: 1, requires: ["ss-0"], text: "小幅削弱秘境内 α 获取量软上限。" },
    "ss-3": { cost: 1, requires: ["ss-0"], text: "略微加强 AL12 在秘境内的效果。" },
    "ss-1-2": { cost: 2, requires: ["ss-1", "ss-2"], text: "AL11 在秘境内的效果改为等级 ÷ 5。" },
    "ss-1-3": { cost: 3, requires: ["ss-1", "ss-3"], text: "进一步削弱秘境内 β 价格软上限。" },
    "ss-2-3": { cost: 3, requires: ["ss-2", "ss-3"], text: "略微增强炼金因子 αmax 在秘境内的效果。" },
    "ss-1-23": { cost: 7, requires: ["ss-1-2", "ss-1-3"], text: "大幅削弱秘境内 α 获取量软上限，并延缓挂机收益衰减。" },
    "ss-2-13": { cost: 8, requires: ["ss-1-2", "ss-2-3"], text: "秘境内完全解禁 AL11。" },
    "ss-3-12": { cost: 9, requires: ["ss-1-3", "ss-2-3"], text: "秘境内解禁 AL22，同时禁用 AL25。" },
    "ss-4-1": { cost: 91, requires: ["ss-1-23", "ss-2-13"], text: "根据累计获得的炼金因子 α，提升秘境外的 β 获取量及其对 α 的增益。" },
    "ss-4-2": { cost: 26, requires: ["ss-1-23", "ss-3-12"], text: "秘境内解禁 AL25 的前 12 级。" },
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
  // Outside the beta realm, holdings are limited only by exact integer storage.
  betaCapacity(market) {
    return market.inBetaRealm ? Math.min(Number.MAX_SAFE_INTEGER, Number(this.resourceCap(market, "beta"))) : Number.MAX_SAFE_INTEGER;
  },
  empty() {
    return { beta: 0, betaCarry: "0", gamma: 0, revision: 0, spent: "0", earned: "0", at: 0, stickyAlphaAt: null,
      alphaAutomation: 0, alphaClickBoost: 0, alphaUpgradeDiscount: 0, betaRetention: false, betaAutomation: false,
      betaAutoEnabled: false, betaPriceReduction: 0,
      betaAutoAt: null, a4Earned: false, peakGamma: 0, gammaAlphaBoost: false,
      gammaFreeBeta: false, freeBetaOrders: 0, freeBetaUnits: 0, gammaBatchBoost: false,
      alphaClickLevelUnlock: false, alphaDiscountLevelUnlock: false, betaClickProduction: false, betaAutomationSpeed: 0,
      gammaBulkPurchase: false, gammaKeepsResources: false, freeBetaOrderCredit: 0,
      realmOpensAt: 0, inRealm: false, realmRunPeak: 0, alphaAccrualAt: null, realmActivityAt: null, realmTwelveAt: null, alchemyAlphaMax: 0, alchemyAlpha: 0,
      peakOutsideAlpha: "0", peakOutsideBeta: 0, peakOutsideGamma: 0, peakAlchemyAlpha: 0, peakAlchemyBeta: 0,
      betaVaultUnlocked: false, betaVault: 0, enchantResets: 0,
      alchemyAlphaSpent: 0, alchemyAlphaCleared: 0, alchemyAlphaRestored: 0, treeRoot: false, treeUpgrades: [], a7Earned: false,
      inBetaRealm: false, deltaSeen: false, delta: 0, betaGrantOverflow: 0, deltaUpgrades: [], legacyEm13PaidWithGamma: false,
      charges: { alpha: 0, beta: 0, gamma: 0 },
      enchants: {}, betaPaidUnits: 0, betaStartLevel: 13, alchemyBeta: 0, gammaGateAt: 0, alchemyBetaMax: 0, alphaFoundation: false, betaFlow: false, gammaExpansion: 0, flowWork: "0" };
  },
  recordHoldings(market, alpha = null) {
    if (!market.inRealm && !market.inBetaRealm) {
      if (alpha !== null && alpha > ledgerValue(market,"peakOutsideAlpha")) market.peakOutsideAlpha = ledgerDigits(alpha,"peakOutsideAlpha");
      market.peakOutsideBeta = Math.max(market.peakOutsideBeta, market.beta);
      market.peakOutsideGamma = Math.max(market.peakOutsideGamma, market.gamma);
    }
    market.peakAlchemyAlpha = Math.max(market.peakAlchemyAlpha, market.alchemyAlpha);
    market.peakAlchemyBeta = Math.max(market.peakAlchemyBeta || 0, market.alchemyBeta || 0);
    return market;
  },
  retainAlchemyAlpha(market, clearsBalance) {
    const floor = market.charges.beta > 0 ? Math.floor(Math.round(market.peakAlchemyAlpha * 100) / 2) / 100 : 0;
    const retained = clearsBalance ? floor : Math.max(floor, market.alchemyAlpha);
    const difference = market.alchemyAlpha - retained;
    market.alchemyAlphaCleared = this.roundAlchemyAlpha(market.alchemyAlphaCleared + Math.max(0, difference));
    market.alchemyAlphaRestored = this.roundAlchemyAlpha(market.alchemyAlphaRestored + Math.max(0, -difference));
    market.alchemyAlpha = retained;
  },
  roundAlchemyAlpha(amount) { return Math.round(amount * 100) / 100; },
  highestGamma(market) {
    return Math.max(market.gamma, market.peakGamma ?? 0);
  },
  betaBase(gamma, discountLevel = 0) {
    const factors = betaRateFactors[discountLevel];
    if (!factors) return pricePrecision;
    const g = BigInt(gamma);
    return pricePrecision + (g + 2n) * factors.top / ((g + 1n) * factors.bottom);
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
    const rise = this.betaBase(gamma) - pricePrecision;
    if (level <= 18) return pricePrecision + rise * 4n * 13n ** late / (5n * 20n ** late);
    // Keep the exponent reduction per lifetime investment in line with the
    // original 2.1x schedule. Raw level still boosts AL26 and stocking.
    const equivalent = 10 + 5 * Math.log1p((level - 18) / 6) / Math.log(2.1);
    return pricePrecision + rise * BigInt(Math.round(8e15 * 0.65 ** equivalent)) / 10000000000000000n;
  },
  keepsLowerFactors(market) { return market.gammaKeepsResources && !market.inRealm && !market.inBetaRealm; },
  canUseBetaAutomation(market) {
    return (!market.inBetaRealm || this.beta6Active(market)) && !this.continuousBeta(market) && market.betaAutomation && (!market.inRealm || this.hasTreeNode(market, "ss-3-12"));
  },
  canAutoBuy(market) { return market.betaAutoEnabled && this.canUseBetaAutomation(market); },
  unlockRealm(manual, market, now) {
    if (market.realmOpensAt || this.highestGamma(market) < this.a5GammaGoal ||
        this.balance(manual, market, now) < this.realmUnlockCost) return null;
    return { ...this.settlePurchase(market, now, manual), realmOpensAt: now + this.realmUnlockMs };
  },
  enterRealm(manual, market, now) {
    if (!market.realmOpensAt || now < market.realmOpensAt || market.inRealm || market.inBetaRealm) return null;
    const next = this.settlePurchase(market, now, manual);
    const keep = this.emTier(market, "alpha6") >= 2
      ? market.alchemyAlphaMax : 0;
    next.gamma = keep;
    next.realmRunPeak = keep;
    next.inRealm = true;
    next.alphaAccrualAt = this.emTier(next, "alpha2") === 3 ? next.at : null;
    return this.resetLowerFactors(manual, next);
  },
  leaveRealm(manual, market, now) {
    if (!market.inRealm) return null;
    return this.resetLowerFactors(manual, this.exitAlphaRealm(this.settlePurchase(market, now, manual)));
  },
  exitAlphaRealm(next) {
    next.alchemyAlphaMax = Math.max(next.alchemyAlphaMax, next.realmRunPeak);
    next.alchemyAlpha = this.roundAlchemyAlpha(next.alchemyAlpha + this.alphaRealmReward(next));
    next.alphaAccrualAt = null;
    next.a7Earned = next.a7Earned || next.gamma >= this.realmGammaCap;
    next.inRealm = false;
    next.realmRunPeak = 0;
    return next;
  },
  enterBetaRealm(manual, market, now) {
    if (!market.a7Earned || market.inRealm || market.inBetaRealm) return null;
    const next = this.settlePurchase(market, now, manual);
    this.retainAlchemyAlpha(next, true);
    Object.assign(next, { inBetaRealm: true, deltaSeen: true, gamma: 0, realmRunPeak: 0,
      stickyAlphaAt: null });
    return this.resetLowerFactors(manual, next);
  },
  leaveBetaRealm(manual, market, now) {
    if (!market.inBetaRealm) return null;
    return this.resetLowerFactors(manual, this.exitBetaRealm(this.settlePurchase(market, now, manual)));
  },
  exitBetaRealm(next) {
    next.alchemyBetaMax = Math.max(next.alchemyBetaMax, next.realmRunPeak);
    next.alchemyBeta += next.gamma;
    next.peakAlchemyBeta = Math.max(next.peakAlchemyBeta || 0, next.alchemyBeta);
    next.inBetaRealm = false;
    next.realmRunPeak = 0;
    return next;
  },
  clearAlchemyBeta(manual, market, now) {
    if (!market.alchemyBetaMax || (!market.alchemyBeta && !market.inRealm && !market.inBetaRealm)) return null;
    const next = this.settleProduction(market, now, manual);
    return { ...next, revision: next.revision + 1, alchemyBeta: 0, inRealm: false, inBetaRealm: false,
      realmRunPeak: 0, alphaAccrualAt: null, realmActivityAt: null, realmTwelveAt: null, betaPaidUnits: 0, betaGrantOverflow: 0 };
  },
  chargeDelta(manual, market, now, kind) {
    if (!market.inBetaRealm || !Object.prototype.hasOwnProperty.call(this.chargeRewards, kind)) return null;
    const cap = this.resourceCap(market, kind);
    const next = this.settlePurchase(market, now, manual);
    const held = kind === "alpha" ? this.balance(manual, next, now) / this.scale : BigInt(next[kind]);
    if (held < cap) return null;
    next.charges = { ...next.charges, [kind]: next.charges[kind] + 1 };
    next.delta += this.chargeRewards[kind];
    this.updateBetaGrant(market, next);
    return next;
  },
  purchaseDelta(manual, market, now, kind) {
    const cost = this.nextDeltaCost(market,kind);
    if (!market.deltaSeen || cost === null || market.delta < cost) return null;
    const next = this.settlePurchase(market, now, manual);
    next.delta -= cost;
    if (kind === "outside6" && !market.deltaUpgrades.includes(kind)) next.betaStartLevel = Math.min(13,next.betaPriceReduction);
    if (kind === "omegaOne") {
      // Refund every δ paid for the regional Ω levels bought before this upgrade.
      const counts = new Map();
      for (const id of market.deltaUpgrades) {
        if (id.endsWith("Omega")) counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      for (const level of counts.values()) next.delta += level * (level - 1) / 2;
      next.deltaUpgrades = market.deltaUpgrades.filter(id => !id.endsWith("Omega"));
    }
    // Before the first unlock, existing beta came from grants, not orders.
    if (kind === "beta6" && next.inBetaRealm && !this.beta6Active(market) && !this.continuousBeta(market)) {
      next.betaPaidUnits = 0;
    }
    next.deltaUpgrades = [...next.deltaUpgrades, kind];
    if (kind === "alpha2" && next.inRealm && this.emTier(next, kind) === 3) next.alphaAccrualAt = next.at;
    this.updateBetaGrant(market, next);
    return next;
  },
  resetDelta(manual, market, now) {
    if (!market.deltaSeen) return null;
    const settled = this.settlePurchase(market, now, manual);
    const next = market.inRealm ? this.exitAlphaRealm(settled) :
      market.inBetaRealm ? this.exitBetaRealm(settled) : settled;
    next.delta += this.spentDelta(next);
    this.retainAlchemyAlpha(next, true);
    Object.assign(next, { deltaUpgrades: [], legacyEm13PaidWithGamma: false, gamma: 0,
      realmRunPeak: 0 });
    return this.resetLowerFactors(manual, next, true);
  },
  hasTreeNode(market, id) {
    return id === "ss-0" ? market.treeRoot : market.treeUpgrades?.includes(id) ?? false;
  },
  meetsTreePrerequisites(market, id) {
    return this.treeNodes[id].requires.every(parent => this.hasTreeNode(market, parent));
  },
  purchaseTreeNode(manual, market, now, id) {
    if (!Object.prototype.hasOwnProperty.call(this.treeNodes, id) || !market.alchemyAlphaMax ||
        this.hasTreeNode(market, id) || !this.meetsTreePrerequisites(market, id)) return null;
    const { cost } = this.treeNodes[id];
    if (cost === null || market.alchemyAlpha < cost) return null;
    const next = this.settlePurchase(market, now, manual);
    next.alchemyAlpha = this.roundAlchemyAlpha(next.alchemyAlpha - cost);
    next.alchemyAlphaSpent += cost;
    if (id === "ss-0") next.treeRoot = true;
    else next.treeUpgrades = [...(market.treeUpgrades ?? []), id];
    if (id === "ss-4-1") this.creditFreeBeta(next);
    return next;
  },
  gammaPrice(gamma, inRealm = false, betaPriceReduction = 0) {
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
    if (inRealm && gamma === 12 && betaPriceReduction >= 10) price -= 1n;
    return price;
  },
  betaRealmFirstGammaPrice(market) {
    const held = BigInt(market.alchemyBeta ?? 0);
    const record = BigInt(Math.min(13, market.alchemyBetaMax ?? 0));
    const pressure = 12n * held + 6n * held ** 2n + 3n * held ** 3n;
    // Use the digit count, never parse the full outside alpha record.
    const orders = Math.max(0, (market.peakOutsideAlpha?.length ?? 0) - 10);
    const relief = record ? Math.floor(1000 * orders / (orders + 5500)) : 0;
    return this.gammaPrice(0) + pressure * (169n + record ** 3n) * 1000n / (169n * BigInt(1000 + 2 * relief));
  },
  quoteGamma(market, now = market.at) {
    // The branch and upgrade effects stay fixed while searching a bulk price.
    let layers, alphaTier, alphaStock, outsideDivisor, outsideBase;
    const priceAt = gamma => {
      if (market.inBetaRealm) {
        if (!gamma) return this.betaRealmFirstGammaPrice(market);
        const g = BigInt(gamma);
        // The 14th gamma starts the next price curve. Its entry price is above
        // the beta realm's supported holdings even after further infusions.
        if (g >= 13n) return 10n ** 16n * (g - 12n) ** 4n;
        // A fixed ladder in held beta. Infusing a resource never moves its goalpost.
        const base = 169n + 120n * g + 350n * g * g + 16n * g ** 4n;
        const preparation = 20 + 65 * gamma / (gamma + 17);
        const strain = Math.max(0, preparation - market.alchemyAlphaMax) / 6;
        const discovery = Math.max(0, gamma + 1 - market.alchemyBetaMax);
        const advance = discovery / (1 + Math.sqrt(market.alchemyBetaMax) / 4);
        layers ??= this.enchantCount(market);
        const shortfall = gamma >= 3 ? Math.max(0, 10 + 4 * gamma - layers) : 0;
        const weight = Math.ceil(1000 * (1 + strain * strain) *
          (1 + advance * advance + shortfall ** 2 / 6));
        // The last gate of the first cycle prices unfinished enchantment research.
        // The surcharge is a price, so players can still push it with other builds.
        const missing = this.enchantPeaks.length - layers;
        const unfinished = BigInt(missing);
        const capstone = g === 12n && market.alchemyBetaMax < 13
          ? 1350000n + 16000000n * unfinished ** 2n + 350000n * unfinished / (unfinished + 1n) : 0n;
        return (base * BigInt(weight) + 999n) / 1000n + 4n * g ** 4n * (g + 2n) + capstone;
      }
      if (market.inRealm && market.deltaUpgrades?.includes("alpha")) {
        const a = alphaStock ??= this.realmAlchemyBalance(market);
        const tier = alphaTier ??= this.emTier(market, "alpha");
        const relief = 1.04 + (0.58 + [0, 0.1, 0.2, 0.35][tier]) * Math.sqrt(a / (169 + a));
        const lastEarlyGate = this.realmGammaCap - 1;
        const base = this.gammaPrice(Math.min(gamma, lastEarlyGate), false) -
          BigInt(gamma >= lastEarlyGate && market.betaPriceReduction >= 10);
        // Continue from the softened 13th gate, with gradual growth past it.
        const excess = Math.max(0, gamma - lastEarlyGate);
        const growth = 50 + 73 / (1 + (a / 750) ** 3);
        // The extra gates soften up to 80 gamma; subsequent gates progressively stiffen.
        const softened = Math.min(excess, 80 - lastEarlyGate);
        const discount = [1, 1.75, 3, 5][tier];
        const late = excess - softened;
        // Gamma-batch free orders grow faster than a quadratic once beta-max is unlocked.
        // Keep the old pre-enchantment route, and make paid beta matter beyond the old record.
        const postTree = Math.max(0, gamma - 20);
        const mastery = market.alchemyBetaMax ? 10 * postTree ** 2 * (1 + postTree / 15) /
          [1, 1.25, 3, 15][tier] + 3 * late ** 3 : 0;
        // After the first beta-max, increase the growth above the 13th gate smoothly.
        const treeGrowth = market.alchemyBetaMax ? 0.65 * excess / (excess + 12) : 0;
        const discovery = market.alchemyBetaMax ? Math.max(0, gamma + 1 - Math.max(26, market.alchemyAlphaMax)) : 0;
        const pressure = 1 + (discovery / (10 + 4 * tier)) ** 1.45;
        const start = Number(base) / relief;
        const price = start + softened * (growth + softened) / discount +
          late * (growth + 2 * softened) / discount + late * late + mastery;
        return BigInt(Math.ceil((price + (price - start) * treeGrowth) * pressure));
      }
      if (!market.inRealm && gamma > 168 && market.deltaUpgrades?.includes("outside3")) {
        outsideDivisor ??= BigInt(10 + (6 + 2 * this.emTier(market, "outside3")) * this.regionUpgradeCount(market, "outside"));
        outsideBase ??= this.gammaPrice(168);
        return outsideBase + (this.gammaPrice(gamma) - outsideBase) * 10n / outsideDivisor;
      }
      return this.gammaPrice(gamma, market.inRealm, market.betaPriceReduction);
    };
    if (market.inBetaRealm && BigInt(market.gamma) >= this.resourceCap(market, "gamma")) return null;
    const price = priceAt(market.gamma);
    if (!market.gammaBulkPurchase || market.beta < price) return { price, count: 1 };
    let low = market.gamma;
    let high = Math.min(Number.MAX_SAFE_INTEGER - 1, market.gamma + market.beta);

    if (market.inBetaRealm) high = Math.min(high, Number(this.resourceCap(market, "gamma")) - 1);
    if (low > high) return null;
    if (market.inRealm && market.beta < priceAt(this.realmGammaCap)) {
      high = this.realmGammaCap - 1;
    }
    while (low < high) {
      const middle = low + Math.ceil((high - low) / 2);
      const middlePrice = priceAt(middle);
      if (middlePrice !== null && middlePrice <= market.beta) low = middle;
      else high = middle - 1;
    }
    const finalPrice = priceAt(low);
    if (finalPrice === null) return null;
    // A bulk order starting at zero must also afford the first gamma gate.
    const bulkPrice = market.inBetaRealm && market.gamma === 0 && finalPrice < price ? price : finalPrice;
    return { price: bulkPrice, count: low - market.gamma + 1 };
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
    if (market.inRealm || market.inBetaRealm || !this.hasTreeNode(market, "ss-4-1")) return this.scale;
    const total = market.alchemyAlpha + market.alchemyAlphaSpent + (market.alchemyAlphaCleared ?? 0) - (market.alchemyAlphaRestored ?? 0);
    const softCap = 169;
    const softened = total <= softCap ? total : softCap + softCap * Math.log1p((total - softCap) / softCap);
    return BigInt(Math.round((1 + 2.25 * (Math.sqrt(1 + softened / 13) - 1)) * Number(this.scale)));
  },
  amplifyBeta(market, units) {
    const best = market.alchemyBetaMax || 0;
    if (!best || units <= this.scale) return units;
    const exponent = 1 + best * (0.018 + 0.012 * (best / (best + 13)));
    const limit = BigInt(Number.MAX_SAFE_INTEGER) * this.scale;
    if ((decimalLog(units) - 9) * exponent >= Math.log10(Number.MAX_SAFE_INTEGER)) return limit;
    const amplified = powerAlpha(units, exponent);
    return amplified > limit ? limit : amplified;
  },
  currentBetaYield(market) {
    return this.amplifyBeta(market,this.betaYield(market.gamma, market.gammaBatchBoost) * this.outsideBetaMultiplier(market) / this.scale);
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
  clickYield(beta, boostLevel = 0, legacyBoost = false, gammaBoost = 0, foundation = 1000n) {
    if (!beta) return this.scale;
    const n = BigInt(beta);
    const growthScale = 800n;
    const weight = n * (n + growthScale);
    const level = BigInt(boostLevel);
    const base = this.gammaClickMultiplier(gammaBoost);
    if (foundation !== 1000n) {
      base.numerator *= foundation;
      base.denominator *= 1000n;
    }
    const numerator = 320n * this.scale * weight;
    const denominator = growthScale * growthScale + weight;
    if (!legacyBoost) {
      const logBonus = decimalLog(numerator) - decimalLog(denominator) + Number(level) *
        Math.log1p(Number(base.numerator - base.denominator) / Number(base.denominator)) / Math.LN10;
      if (logBonus >= compactAlphaDigits - 1) return this.scale + amountFromLog(logBonus);
    }
    const multiplier = legacyBoost ? 10n + level : base.numerator ** level;
    const divisor = legacyBoost ? 10n : base.denominator ** level;
    // Apply the independent multiplier to the bonus from all currently held beta, then round.
    return this.scale + numerator * multiplier / (denominator * divisor);
  },
  foundation(m) {
    return (this.outsideDelta(m) || this.emTier(m, "outside") >= 1) && m.alphaFoundation ? 1000n + BigInt(Math.floor(8 * Math.sqrt(this.activeAlphaLevel(m, "alphaUpgradeDiscount")))) : 1000n;
  },
  activeAlphaLevel(m, kind) {
    const bought = m[kind] || 0;
    return bought <= this.extendedAlphaMax ? bought : Math.min(bought, this.upgradeLevelCap(kind, m));
  },
  // Levels past 1000 only count for effects, with square-root diminishing returns.
  effectLevel(m, kind) {
    const level = this.activeAlphaLevel(m, kind);
    if (level <= 1000) return level;
    // Keep late AL36 useful after the price overtakes the level cap.
    const expansion = m.alchemyBetaMax && this.expansionUnlocked(m) ? m.gammaExpansion : 0;
    return 1000 + Math.floor((2 + expansion / 26) * (Math.sqrt(1 + level - 1000) - 1));
  },
  betaRealmClickBase(m) {
    return 1000 + Math.round([17, 20, 24, 30][this.emTier(m, "beta7")] * Number(this.foundation(m)) / 1000);
  },
  rawClickYield(market) {
    if (market.inBetaRealm) {
      const level = market.deltaUpgrades.includes("beta7") ? this.effectLevel(market,"alphaClickBoost") : 0;
      const base = this.betaRealmClickBase(market);
      return this.scale + (this.clickYield(market.beta)-this.scale) * BigInt(base) ** BigInt(level) / 1000n ** BigInt(level);
    }
    if (market.inRealm) {
      const base = this.gammaClickMultiplier(market.gammaAlphaBoost ? market.gamma : 0);
      const level = this.effectLevel(market, "alphaClickBoost");
      const strength = (this.hasTreeNode(market, "ss-3") ? 1.18 : 1) * (1 + 0.15 * this.emTier(market, "alpha5"));
      const effect = (Number(base.numerator) / Number(base.denominator) * Number(this.foundation(market)) / 1000) ** (strength * Math.sqrt(level) / 3);
      return this.scale + (this.clickYield(market.beta) - this.scale) * BigInt(Math.round(effect * 1e6)) / 1000000n;
    }
    const click = this.clickYield(market.beta, this.effectLevel(market, "alphaClickBoost"), market.legacyClickBoost,
      market.gammaAlphaBoost ? market.gamma : 0, this.foundation(market));
    return this.scale + (click - this.scale) * this.outsideBetaMultiplier(market) / this.scale;
  },
  alphaMaxActive(market) {
    return market.alchemyAlphaMax > 0 && (!market.inBetaRealm || market.deltaUpgrades.includes("beta2"));
  },
  amplifyAlpha(market, units) {
    if (!this.alphaMaxActive(market)) return units;
    const best = market.alchemyAlphaMax ?? 0;
    let strength = market.inRealm && this.hasTreeNode(market, "ss-2-3") ? 0.162 : 0.15;
    if (market.inBetaRealm) strength += [0, 0.03, 0.06, 0.10][this.emTier(market, "beta2")];
    let bonus = 1;
    if (market.inRealm && market.deltaUpgrades?.includes("alpha3")) {
      const a = this.realmAlchemyBalance(market);
      bonus += (0.2 + [0, 0.07, 0.15, 0.25][this.emTier(market, "alpha3")]) * a / (169 + a);
    }
    if (!market.inRealm && !market.inBetaRealm && market.deltaUpgrades?.includes("outside4")) {
      bonus += (0.24 + [0, 0.08, 0.18, 0.3][this.emTier(market, "outside4")]) * market.gamma / (169 + market.gamma);
    }
    const lateRecords = Math.max(0, best - 17);
    const lateBonus = 0.36 * lateRecords / (2 + lateRecords);
    return powerAlpha(units, 1 + strength * best ** 0.82 * bonus + lateBonus);
  },
  realmDecayDivisor(market) {
    return market.inRealm && market.deltaUpgrades?.includes("alpha4") ? 1 + this.regionUpgradeCount(market, "alpha") : 1;
  },
  applyRealmIncome(market, raw, balance = 0n) {
    if (!market.inRealm || !raw || this.emTier(market, "alpha4") >= 2) return raw;
    // Marginal yield is k/(k + alpha). Integrate across the changing balance
    // so an offline grant follows the same curve as many active ticks.
    const stockScale = this.hasTreeNode(market, "ss-2") ? 845000n : 650000n;
    const stockBoost = this.hasTreeNode(market, "ss-1-23") ? 8n : 1n;
    const k = stockScale * stockBoost * this.scale;
    const start = k + balance;
    const degree = BigInt(this.realmDecayDivisor(market));
    if (start >= compactAlphaThreshold || raw >= compactAlphaThreshold) {
      const d = Number(degree);
      const slope = 1 + 1 / d;
      const logStart = decimalLog(start);
      const logStock = decimalLog(k);
      const logRaw = decimalLog(raw);
      const logRatio = (logRaw + Math.log10(slope) + logStock / d - slope * logStart) * Math.LN10;
      if (logRatio < -30) return amountFromLog(logRaw + (logStock - logStart) / d);
      const growth = (logRatio > 40 ? logRatio : Math.log1p(Math.exp(logRatio))) / slope;
      return amountFromLog(logStart + (growth > 40 ? growth : Math.log(Math.expm1(growth))) / Math.LN10);
    }
    if (degree === 1n) return floorSquareRoot(start * start + 2n * k * raw) - start;
    // Integrate (k / (k + balance))^(1/degree) and invert its primitive.
    const numerator = degree + 1n;
    const before = integerRoot(start ** numerator / k, degree);
    const after = before + raw * numerator / degree;
    const end = integerRoot(after ** degree * k, numerator);
    return end > start ? end - start : 0n;
  },
  realmAutomaticTime(market, from, until, unitsPerMs = 1n) {
    const activity = BigInt(market.realmActivityAt ?? market.at) * unitsPerMs;
    const improved = this.hasTreeNode(market, "ss-1-23");
    const grace = (improved ? 1200000n : 180000n) * unitsPerMs;
    const taper = (improved ? 5400000n : 240000n) * unitsPerMs;
    const elapsed = until - from;
    const alpha4Tier = market.inRealm ? this.emTier(market, "alpha4") : 0;
    if (alpha4Tier >= 2) {
      if (alpha4Tier === 2) return elapsed * this.scale;
      const minutesUnit = 60000 * Number(unitsPerMs);
      const count = this.regionUpgradeCount(market, "alpha");
      const integral = time => {
        const minutes = Math.max(0, Number(time - activity) / minutesUnit);
        return minutes + count * ((1 + minutes) * Math.log1p(minutes) - minutes) / 13;
      };
      return BigInt(Math.round((integral(until) - integral(from)) * minutesUnit * Number(this.scale)));
    }
    if (until - activity <= grace) return elapsed * this.scale;
    // Integrate the rate (taper / (taper + idle))² past the grace period.
    const pastGrace = until - activity - grace;
    const earlier = from - activity - grace;
    const tailFrom = earlier > 0n ? earlier : 0n;
    const fullRateTime = earlier < 0n ? -earlier : 0n;
    const divisor = this.realmDecayDivisor(market);
    if (divisor > 1) {
      const exponent = 1 - 2 / divisor;
      const start = Number(taper + tailFrom);
      const span = Math.log1p(Number(pastGrace - tailFrom) / start);
      const integral = exponent === 0 ? span : Math.expm1(exponent * span) / exponent;
      const effective = Number(taper) * (start / Number(taper)) ** exponent * integral;
      return fullRateTime * this.scale + BigInt(Math.floor(effective * Number(this.scale)));
    }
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
    return this.alphaMaxActive(market)
      ? this.amplifyAlpha(market, this.rawBetaProduction(market, 1000n, multiplierPercent)) * elapsed / (1000n * timeScale)
      : this.rawBetaProduction(market, elapsed, multiplierPercent, timeScale);
  },
  betaAutoPercent(m) {
    return m.deltaUpgrades.includes("betaAutoAlpha") ? [0.01, 0.05, 0.10, 0.20][this.emTier(m, "betaAutoAlpha")] : 0;
  },
  betaRealmIncome(market, passive, elapsed) {
    const clicks = market.deltaUpgrades.includes("betaAutoAlpha")
      ? BigInt(Math.round(this.effectLevel(market, "alphaAutomation") * this.betaAutoPercent(market))) : 0n;
    const automation = clicks ? this.amplifyAlpha(market, this.rawClickYield(market) * clicks * this.foundation(market) / 1000n) * elapsed / 1000n : 0n;
    const tier = this.emTier(market, "outsideBetaIncome");
    const floor = [1000000, 800000, 550000, 300000][tier];
    const record = market.deltaUpgrades.includes("outsideBetaIncome") ? market.peakOutsideBeta : 0;
    return (passive + automation) * BigInt(Math.max(floor, record)) / BigInt(floor);
  },
  betaProduction(market, elapsed, multiplierPercent = this.productionMultiplierPercent, now = market.at, balance = 0n) {
    const active = market.inRealm
      ? this.realmAutomaticTime(market, BigInt(now), BigInt(now) + elapsed)
      : elapsed;
    const timeScale = market.inRealm ? this.scale : 1n;
    // In the β realm β is the currency: holdings past the first charge must not
    // feed their own production, or every later charge fills instantly.
    const source = market;
    const passive = this.amplifiedBetaProduction(source, active, multiplierPercent, timeScale);
    return market.inBetaRealm ? this.betaRealmIncome(source, passive, elapsed) : this.applyRealmIncome(market, passive, balance);
  },
  produced(market, now, multiplierPercent = this.productionMultiplierPercent,
    stickyRate = this.stickyAlphaClicksPerSecond, manual = 0n) {
    if (now <= market.at) return ledgerValue(market,"earned");
    const until = now;
    const elapsed = market.inRealm
      ? this.realmAutomaticTime(market, BigInt(market.at), BigInt(until))
      : BigInt(until - market.at);
    const timeScale = market.inRealm ? this.scale : 1n;
    const passive = this.amplifiedBetaProduction(market, elapsed, multiplierPercent, timeScale);
    const canAutoClick = !market.inBetaRealm && (!market.inRealm || market.treeRoot);
    let autoLevel = canAutoClick ? BigInt(this.effectLevel(market, "alphaAutomation")) : 0n;
    let autoDivisor = 1n;
    if (market.inRealm && !this.hasTreeNode(market, "ss-2-13")) {
      autoDivisor = this.hasTreeNode(market, "ss-1-2") ? 5n : 13n;
    }
    if (market.inRealm) {
      const tier = this.emTier(market, "alpha5");
      if (tier) autoLevel = autoLevel * BigInt(4 + tier) / 4n;
    }
    const anchor = market.stickyAlphaAt;
    let stickyWeight = 0n;
    if (anchor != null && !market.inBetaRealm) {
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
    const collected = (this.amplifyAlpha(market, click * autoLevel * this.foundation(market) / (1000n * autoDivisor)) * elapsed +
      this.amplifyAlpha(market, click) * stickyWeight) / (1000n * timeScale);
    const earned = ledgerValue(market,"earned");
    const held = manual + earned - ledgerValue(market,"spent");
    let gain = this.applyRealmIncome(market, passive + collected, held);
    if (market.inBetaRealm) {
      gain = this.betaRealmIncome(market, passive, elapsed);
      const room = this.resourceCap(market, "alpha") * this.scale - held;
      if (gain > room) gain = room > 0n ? room : 0n;
    }
    return earned + gain;
  },
  balance(manual, market, now) {
    return manual + this.produced(market, now, undefined, undefined, manual) - ledgerValue(market,"spent");
  },
  settleProduction(market, now, manual = 0n) {
    const earned = this.produced(market, now, undefined, undefined, manual);
    const next = { ...market, earned: ledgerDigits(earned,"earned"), at: Math.max(now, market.at) };
    return this.recordHoldings(next, manual + earned - ledgerValue(next,"spent"));
  },
  settlePurchase(market, now, manual = 0n) {
    return { ...this.settleProduction(market, now, manual), revision: market.revision + 1,
      a4Earned: Boolean(market.a4Earned || market.beta >= this.a4BetaGoal), peakGamma: this.highestGamma(market) };
  },
  upgradeLevelCap(kind, market) {
    const level = market.gammaExpansion || 0;
    const ratio = level * 0.19;
    const gamma = !market.inBetaRealm && market.deltaUpgrades.includes("alpha5") ? market.peakOutsideGamma : market.gamma;
    const extended = this.extendedAlphaMax + (ratio && this.expansionUnlocked(market) ? Math.floor(gamma * ratio) : 0);
    if (kind === "gammaExpansion") return 13;
    if (kind === "alphaAutomation") return market.alphaClickLevelUnlock ? extended : this.alphaAutomationMax;
    if (kind === "alphaClickBoost") return market.alphaClickLevelUnlock ? extended : this.alphaClickBoostMax;
    if (kind === "alphaUpgradeDiscount") {
      return market.alphaDiscountLevelUnlock ? extended : this.alphaUpgradeDiscountMax;
    }
    if (kind === "betaPriceReduction") return 13 + (this.extendedBeta(market) ? (13 + 2 * this.emTier(market, "outside6")) * market.charges.beta : 0);
    if (kind === "betaAutomationSpeed") return this.betaAutomationSpeedMax;
    return null;
  },
  upgradeCurrency(kind) {
    if (kind.startsWith("alpha")) return "alpha";
    return kind.startsWith("gamma") ? "gamma" : "beta";
  },
  upgradeUnlocked(market, kind) {
    if (kind === "gammaExpansion") return this.expansionUnlocked(market);
    if (this.deltaKinds.includes(kind)) return this.outsideDelta(market) ||
      this.emTier(market, "outside") >= (kind === "alphaFoundation" ? 1 : 2);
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
  priceMemo: new Map(),
  upgradePrice(market, kind) {
    const price = upgradePrices.get(kind);
    if (price == null || !this.upgradeUnlocked(market, kind) || this.upgradeComplete(market, kind)) return null;
    if (typeof price !== "function") return price;
    if (!kind.startsWith("alpha")) return price(market, this.scale);
    const key = [market[kind], this.activeAlphaLevel(market,"alphaUpgradeDiscount"), market.alphaDiscountLevelUnlock,this.discountPower(market)].join("/");
    const clickUpgrade = kind === "alphaAutomation" || kind === "alphaClickBoost";
    const cached = this.priceMemo.get(kind);
    if (cached?.key === key) return cached.value;
    if (clickUpgrade) {
      const twin = this.priceMemo.get(kind === "alphaAutomation" ? "alphaClickBoost" : "alphaAutomation");
      if (twin?.key === key) { this.priceMemo.set(kind,twin); return twin.value; }
      const steps = market[kind] - 168;
      if (steps > 250) {
        extendedAlphaPriceLog ??= decimalLog(alphaUpgradeCost(168,0,this.scale,true));
        const discount = this.activeAlphaLevel(market,"alphaUpgradeDiscount");
        const log = extendedAlphaPriceLog + steps * Math.log10(2197) +
          steps * (steps + 1) / 2 * Math.log10(14/13) - discount *
          (this.discountPower(market) + (market.alphaDiscountLevelUnlock ? 1 : Math.log10(1.25)));
        if (log >= compactAlphaDigits || log < -1) {
          const value = log < -1 ? 1n : amountFromLog(log,12);
          this.priceMemo.set(kind,{key,value});
          return value;
        }
      }
    }
    let value = price(market, this.scale);
    if (kind === "alphaAutomation" || kind === "alphaClickBoost") {
      const exponent = this.discountPower(market) * this.activeAlphaLevel(market,"alphaUpgradeDiscount");
      if (!Number.isInteger(exponent)) value = value * pricePrecision / floorSquareRoot(10n * pricePrecision ** 2n);
      value /= 10n ** BigInt(Math.floor(exponent));
      if (!value) value = 1n;
    }
    this.priceMemo.set(kind, { key, value });
    return value;
  },
  purchaseUpgrade(manual, market, now, kind) {
    if (this.highestGamma(market) < this.alchemyUnlockGamma ||
        (market.inBetaRealm && (kind === "betaPriceReduction" || (kind === "alphaClickBoost" && !market.deltaUpgrades.includes("beta7"))))) return null;
    const price = this.upgradePrice(market, kind);
    if (price === null) return null;
    const next = this.settlePurchase(market, now, manual);
    const currency = this.upgradeCurrency(kind);
    if (currency === "alpha") {
      const spent = ledgerValue(market,"spent");
      if (manual + ledgerValue(next,"earned") - spent < price) return null;
      next.spent = ledgerDigits(spent + price,"spent");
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
  resetLowerFactors(manual, next, clearAll = false) {
    this.retainAlchemyAlpha(next, false);
    next.realmActivityAt = next.inRealm ? next.at : null;
    next.realmTwelveAt = next.inRealm && next.gamma === 12 ? (next.realmTwelveAt ?? next.at) : null;
    next.beta = 0;
    next.flowWork = "0";
    next.betaPaidUnits = 0;
    next.betaGrantOverflow = 0;
    if (!clearAll) {
      if (next.inBetaRealm) {
        next.beta = 1;
        this.updateBetaGrant({ deltaUpgrades: [] }, next);
      } else {
        next.beta = next.a4Earned && next.peakGamma >= this.alchemyUnlockGamma ? 3 : (next.betaRetention ? 1 : 0);
      }
    }
    next.betaCarry = "0";
    next.freeBetaOrders = 0;
    next.freeBetaUnits = 0;
    next.freeBetaOrderCredit = 0;
    // A reset cancels both sides of the old ledger. Avoid carrying tens of
    // thousands of identical digits into the next realm before the next save.
    const earned = next.earned.length >= compactAlphaDigits && !this.autoGammaActive(next) ? 0n : BigInt(next.earned);
    next.spent = String(manual + earned);
    const startingAlpha = clearAll || next.inBetaRealm ? 0n : this.gammaResetAlpha * this.scale;
    next.earned = String(earned + startingAlpha);
    return this.recordHoldings(next, startingAlpha);
  },
  autoGamma(manual, market, now) {
    if (!this.autoGammaActive(market)) return market;
    const quote = this.quoteGamma(market, now);
    if (!quote || market.beta < quote.price) return market;
    return this.purchase(manual, market, now, "gamma") || market;
  },
  purchase(manual, market, now, kind) {
    if (kind === "gamma") {
      const quote = this.quoteGamma(market, now);
      if (!quote || market.beta < quote.price) return null;
      const { count } = quote;
      const next = this.settlePurchase(market, now, manual);
      next.gamma += count;
      next.revision += count - 1;
      next.peakGamma = this.highestGamma(next);
      if (next.inRealm || next.inBetaRealm) next.realmRunPeak = Math.max(next.realmRunPeak, next.gamma);
      if (this.keepsLowerFactors(next)) {
        if (next.gammaFreeBeta) {
          // A gamma spent on an upgrade can leave the round with more used orders than held gamma.
          next.freeBetaOrderCredit = Math.max(next.freeBetaOrderCredit ?? 0, next.freeBetaOrders - market.gamma);
          this.creditFreeBeta(next);
        }
        return this.recordHoldings(next);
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
  betaPriceAbove(market, alphaLimit) {
    if (alphaLimit < 0n || (!market.inBetaRealm && this.freeBetaRemaining(market))) return false;
    if (!market.inRealm) {
      if (market.inBetaRealm) {
        // Even the cheapest beta-realm path has full 6% steps after 169 paid units.
        const stretch = market.betaPaidUnits - 169;
        return stretch >= 12 && stretch >= 12 * alphaLimit.toString(2).length;
      }
      if (market.beta < 1000000) return false;
      const { stock, level } = this.betaPriceInputs(market);
      const growth = this.tailBase(market.gamma, level) - pricePrecision;
      if (!growth || stock < 2) return false;
      // Bernoulli's inequality gives a doubling block for the retained
      // exponential term. Leave two extra doublings for quote rounding.
      const block = (pricePrecision + growth - 1n) / growth;
      const doublings = BigInt(stock - 1) / block;
      return doublings >= BigInt(alphaLimit.toString(2).length + 2);
    }
    // Late alpha-realm orders include 1.12 per beta beyond the eleventh gate.
    // Eight such steps more than double the quote. Compare this lower bound
    // by its bit length, without constructing a possibly enormous integer.
    const stretch = market.beta - Number(this.gammaPrice(11));
    return stretch >= 8 && stretch >= 8 * alphaLimit.toString(2).length;
  },
  betaBasePurchasePrice(market, now = market.at) {
    if (market.inBetaRealm) {
      const paid = BigInt(market.betaPaidUnits || 0);
      const tier = this.emTier(market, "beta6");
      const base = [200000000n, 100000000n, 50000000n, 50000000n][tier];
      const early = paid < 169n ? paid : 169n;
      // Preserve the route to the first beta-max. Once unlocked, the early
      // paid orders climb more gradually so small farms need fewer buys.
      const softenEarlyOrders = market.alchemyBetaMax > 0 && tier < 3;
      const halfSteps = tier === 3 ? 2n * paid - early : softenEarlyOrders ? 2n * (paid - early) : 2n * paid;
      const steps = halfSteps / 2n;
      let quote = steps < 1000n ? base * this.scale * 106n ** steps / 100n ** steps :
        base * this.scale * fixedPower(106n * pricePrecision / 100n, steps) / pricePrecision;
      if (softenEarlyOrders) quote = quote * 1046n ** early / 1000n ** early;
      return halfSteps % 2n ? quote * floorSquareRoot(106n * pricePrecision ** 2n / 100n) / pricePrecision : quote;
    }
    if (this.freeBetaRemaining(market) > 0) return 0n;
    const { pricedBeta, stock, level, enhanced } = this.betaPriceInputs(market);
    const price = this.price(stock, market.gamma, level)
      + (enhanced ? this.betaStartingPrice(market.betaStartLevel) - this.betaStartingPrice(level) : 0n);
    if (!market.inRealm || !pricedBeta) return price;
    return this.alphaRealmBetaPrice(market, now, price, pricedBeta, level);
  },
  betaPriceInputs(market) {
    const pricedBeta = Math.max(0, market.beta - (market.freeBetaUnits ?? 0));
    // AL26 uses this same marginal price in its conversion formula.
    let smoother = 1;
    if (!market.inRealm && !market.inBetaRealm && market.deltaUpgrades?.includes("outside2")) {
      const tier = this.emTier(market, "outside2");
      smoother = [1.12 + Math.sqrt(market.alchemyAlpha) / 68,
        1.2 + Math.sqrt(market.alchemyAlpha) / 55,
        1.28 + Math.sqrt(market.alchemyAlpha) / 45,
        1.35 + Math.sqrt(market.alchemyAlpha) / 38][tier];
    }
    if (!market.inRealm && !market.inBetaRealm && this.emTier(market, "outside2") >= 3) {
      const {alpha, beta, gamma} = market.charges;
      smoother *= 1 + (alpha + beta + gamma) / 50;
    }
    const enhanced = this.extendedBeta(market);
    const level = enhanced ? market.betaPriceReduction : Math.min(13,market.betaPriceReduction);
    const enhancement = enhanced ? 1 + this.emTier(market, "outside6") / 12 : 1;
    const stock = Math.floor(pricedBeta / (smoother * (enhanced ? 1 + level * enhancement / 52 : 1)));
    return { pricedBeta, stock, level, enhanced };
  },
  alphaRealmBetaPrice(market, now, price, pricedBeta, level) {
    const extra = BigInt(Math.max(0, level - 7));
    // Price each stretch by the beta actually held, including an AL34 bulk run.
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
    // Strengthen AL23 from level nine without changing the realm's gate multipliers.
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

    const lastStretch = BigInt(Math.max(0, market.beta - Number(this.gammaPrice(11))));
    const wall = finalDiscount ? 1n : 2n ** BigInt(excess);
    const late = wall * fixedPower(112n * pricePrecision / 100n, lastStretch);
    const ordinarySteps = BigInt(pricedBeta) - softened;
    let regular = fixedPower(base, ordinarySteps);
    if (this.hasThirteenthGateRelief(market)) {
      const lastGate = Number(this.gammaPrice(12, true, market.betaPriceReduction));
      const gateSpan = BigInt(Math.min(excess, lastGate - seventhGate));
      const steps = gateSpan < ordinarySteps ? gateSpan : ordinarySteps;
      const minutes = Math.max(0, now - market.realmTwelveAt) / 60000;
      const buildup = (minutes / 19.5) ** 20;
      const level = Math.min(this.extendedAlphaMax, this.activeAlphaLevel(market, "alphaAutomation"),
        this.activeAlphaLevel(market, "alphaClickBoost")) / this.extendedAlphaMax;
      const relief = BigInt(Math.round((1 + .035 * level ** 8 * buildup / (1 + buildup)) * Number(this.scale)));
      const adjustedBase = base * this.scale / relief;
      const softenedBase = adjustedBase > pricePrecision ? adjustedBase : pricePrecision;
      regular = fixedPower(softenedBase, steps) * fixedPower(base, ordinarySteps - steps) / pricePrecision;
    }
    if (!softened) return price * regular * late / pricePrecision ** 2n;
    const softerBase = floorSquareRoot(base * pricePrecision);
    return price * regular * fixedPower(softerBase, softened) * late / pricePrecision ** 3n;
  },
  hasThirteenthGateRelief(market) {
    return market.inRealm && market.gamma === 12 && market.realmTwelveAt != null &&
      this.hasTreeNode(market, "ss-4-3") && market.beta > this.gammaPrice(6);
  },
  betaPurchasePrice(market, balance = 0n, base, now = market.at) {
    if (base === undefined || this.hasThirteenthGateRelief(market)) base = this.betaBasePurchasePrice(market, now);
    if (!market.inRealm || !base || !balance || this.emTier(market, "alpha4") >= 1) return base;
    // Continue the stock surcharge along its tangent at 24 times the base.
    // This keeps a lower base from increasing the final quote at large balances.
    if (balance > 24n * base) return (5n * balance + 6n * base) / 54n;
    const denominator = balance + 12n * base;
    if (balance >= compactAlphaThreshold) {
      const logSurcharge = 3 * decimalLog(balance) - 2 * decimalLog(denominator) - Math.log10(8);
      if (logSurcharge >= compactAlphaDigits - 1) return base + amountFromLog(logSurcharge);
      // A tiny surcharge can be determined without cubing a late-game balance.
      return base + amountFromLog(logSurcharge, 15);
    }
    return base + balance ** 3n / (8n * denominator ** 2n);
  },
  betaBundleForPurchase(market) {
    if (this.continuousBeta(market) || (market.inBetaRealm && !this.beta6Active(market))) return null;
    const bundle = this.betaBundle(market);
    const room = this.betaCapacity(market) - market.beta;
    if (market.inBetaRealm) bundle.count = Math.min(bundle.count, room);
    return bundle.count <= 0 || bundle.count > room ? null : bundle;
  },
  quoteBeta(market, balance = 0n, now = market.at) {
    const bundle = this.betaBundleForPurchase(market);
    return bundle && { ...bundle, price: this.betaPurchasePrice(market, balance, undefined, now) };
  },
  purchaseBeta(manual, market, now, quote, automatic = false) {
    if (this.continuousBeta(market) || (market.inBetaRealm && !market.deltaUpgrades.includes("beta6"))) return null;
    const next = this.settlePurchase(market, now, manual);
    const spent = ledgerValue(market,"spent");
    const balance = manual + ledgerValue(next,"earned") - spent;
    if (this.betaPriceAbove(next, balance)) return null;
    if (!quote || market.inRealm || market.inBetaRealm) quote = this.quoteBeta(market, balance, now);
    if (!quote || balance < quote.price) return null;
    next.spent = ledgerDigits(spent + quote.price,"spent");
    next.beta += quote.count;
    if (next.inBetaRealm) next.betaPaidUnits += quote.count;
    next.betaCarry = quote.carry;
    if (quote.price === 0n) {
      next.freeBetaOrders++;
      next.freeBetaUnits += quote.count;
    } else if (next.inRealm && !automatic) {
      next.realmActivityAt = next.at;
    }
    if (next.beta >= this.a4BetaGoal) next.a4Earned = true;
    return this.recordHoldings(next);
  },
  hasDeltaAutomation(m) {
    return this.continuousBeta(m) || (m.gammaExpansion > 0 && this.expansionUnlocked(m));
  },
  finishAutomation(steps) {
    let step = steps.next();
    while (!step.done) step = steps.next();
    return step.value;
  },
  advanceDelta(manual, market, until, clickIncome = 0n) {
    return this.finishAutomation(this.deltaAutomationSteps(manual, market, until, clickIncome));
  },
  *deltaAutomationSteps(manual, market, until, clickIncome = 0n) {
    if (!this.hasDeltaAutomation(market)) return market;
    let next = market;
    // Advance to a purchase, or straight to the end when nothing is affordable.
    do {
      const from = next.at;
      let work = BigInt(next.flowWork || "0") + (this.continuousBeta(next) ? clickIncome : 0n);
      clickIncome = 0n;
      const before = ledgerValue(next,"earned");
      const rate = next.inBetaRealm && this.continuousBeta(next) ? this.betaProduction(next, 1000n) :
        this.produced(next, from + 1000, undefined, undefined, manual) - before;
      const funds = manual + before - ledgerValue(next,"spent");
      let step = Math.max(0, until - from);
      const waitFor = gap => {
        if (gap > 0n && rate === 0n) return;
        const duration = gap <= 0n ? 1 : Number((gap * 1000n + rate - 1n) / rate);
        const tickMs = this.continuousBeta(next) ? 100 : 1000;
        const tick = Math.ceil((from + Math.max(1, duration)) / tickMs) * tickMs;
        step = Math.min(step, tick - from);
      };
      const autoKinds = next.gammaExpansion && this.expansionUnlocked(next) ? ["alphaAutomation", "alphaClickBoost"] : [];
      for (const id of autoKinds) {
        const cost = this.upgradePrice(next, id);
        if (cost !== null) waitFor(cost - funds);
      }
      const capacity = this.betaCapacity(next);
      const batch = this.currentBetaYield(next);
      const cooldown = next.betaAutomation ?
        Math.max(0, this.betaAutoReadyAt({ ...next, at: 0, betaAutoAt: 0 })) : 0;
      const boost = 12 + this.emTier(next, "outside6");
      const effectiveBatch = this.extendedBeta(next) ?
        batch * BigInt(156 + next.betaPriceReduction * boost) / 156n : batch;
      const unitCost = (workLimit, stock = next) => {
        if (workLimit !== undefined && this.betaPriceAbove(stock, workLimit * effectiveBatch / this.scale)) {
          return workLimit + 1n;
        }
        const quote = this.betaPurchasePrice(stock, stock.inRealm ? this.balance(manual,stock,stock.at) : 0n);
        const throughput = rate * BigInt(cooldown) / 1000n;
        const orderCost = quote > throughput ? quote : throughput;
        return (orderCost * this.scale + effectiveBatch - 1n) / effectiveBatch || 1n;
      };
      if (this.continuousBeta(next) && next.beta < capacity) {
        if (!next.inBetaRealm && this.freeBetaRemaining(next)) waitFor(0n);
        else {
          const maxWork = next.inBetaRealm ? work + rate * BigInt(step) / 1000n :
            work + this.balance(manual, next, from + step) - funds;
          const cost = unitCost(maxWork);
          if (cost <= maxWork) waitFor(cost - work);
        }
      }
      if (!this.continuousBeta(next) && this.canAutoBuy(next)) {
        const maxFunds = this.balance(manual, next, from + step);
        const quote = this.betaPriceAbove(next, maxFunds) ? null : this.quoteBeta(next, funds);
        if (quote) {
          const gap = quote.price - funds;
          if (gap <= 0n || rate > 0n) {
            const affordableAt = gap <= 0n ? from : from + Number((gap * 1000n + rate - 1n) / rate);
            step = Math.min(step, Math.max(1, Math.max(affordableAt, this.betaAutoReadyAt(next)) - from));
          }
        }
      }
      const at = from + step;
      next = this.settleProduction(next, at, manual);
      if (this.continuousBeta(next)) {
        work += next.inBetaRealm ? rate * BigInt(at - from) / 1000n : ledgerValue(next,"earned") - before;
        // Free orders retain their own fractional ledger when gamma changes.
        const free = next.inBetaRealm ? 0 : this.freeBetaRemaining(next);
        if (free && next.beta < capacity) {
          const orders = Math.min(free, Number((BigInt(capacity - next.beta) * this.scale + batch - 1n) / batch));
          if (orders > 0) {
            const old = BigInt(next.freeBetaOrders) * batch / this.scale;
            next.freeBetaOrders += orders;
            const grant = Math.min(capacity - next.beta, Number(BigInt(next.freeBetaOrders) * batch / this.scale - old));
            next.freeBetaUnits += grant;
            next.beta += grant;
            next.revision += orders;
          }
        }
        while (next.beta < capacity && work > 0n) {
          const cost = unitCost(work);
          if (work < cost) break;
          // Requote at least once per old batch so AL23 and price growth still apply.
          let lots = Math.min(capacity - next.beta, Math.max(1, Number(batch / this.scale)), Number(work / cost));
          let debit = cost * BigInt(lots);
          // Outside, a huge AL26 conversion can span millions of batches.
          // Use the last (highest) unit price as an upper bound. Refine large
          // debits with right-endpoint sums, never issuing unfunded units.
          if (!next.inRealm && !next.inBetaRealm && work >= debit * 128n && (work >= compactAlphaThreshold || next.alchemyBetaMax)) {
            const stride = lots;
            const limit = Math.min(capacity-next.beta, Number(work / cost));
            const upperAt = count => unitCost(work,{...next,beta:next.beta+count-stride});
            const extreme = next.alchemyBetaMax && this.extendedBeta(next) && next.betaPriceReduction >= 18;
            for (let count = lots * 2; count <= limit; count *= 2) {
              const upper = BigInt(count) * upperAt(count);
              if (upper > work || (!extreme && upper * 1000000000000000n > work)) break;
              debit = upper;
              lots = count;
            }
            if (lots >= 2 * stride && debit * 1000000000n > work) {
              const width = Math.max(stride, lots / 256);
              debit = 0n;
              for (let end = width; end <= lots; end += width) debit += BigInt(width) * upperAt(end);
            }
          }
          next.beta += lots;
          if (next.inBetaRealm) next.betaPaidUnits += lots;
          // Revision counts operations for validation. Preserve a safe
          // integer even when processing old, very high production saves.
          next.revision = Math.min(Number.MAX_SAFE_INTEGER - 1000000, next.revision + lots);
          work -= debit;
          yield;
        }
        next.flowWork = next.beta < capacity ? String(work) : "0";
        if (next.beta >= this.a4BetaGoal) next.a4Earned = true;
      }
      if (!this.continuousBeta(next) && this.canAutoBuy(next)) {
        let bought;
        while ((bought = this.purchaseAutoBetaBatch(manual, next, at))) {
          next = bought;
          yield;
        }
      }
      for (const id of autoKinds) {
        let purchased;
        while ((purchased = this.purchaseUpgrade(manual, next, at, id))) {
          next = purchased;
          yield;
        }
      }
      next = this.autoGamma(manual, next, at);
      yield;
    } while (next.at < until);
    return this.recordHoldings(next);
  },
  effectiveAutoSpeed(market) {
    const level = market.betaAutomationSpeed ?? 0;
    if (!market.inRealm || this.alpha6Active(market)) return level;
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
  purchaseAutoBetaBatch(manual, market, now, firstQuote) {
    if (!this.canAutoBuy(market) || now < this.betaAutoReadyAt(market)) return null;
    if (this.effectiveAutoSpeed(market) < this.betaAutomationSpeedMax || this.autoGammaActive(market)) {
      return this.purchaseAutoBeta(manual, market, now, firstQuote);
    }
    const next = this.settleProduction(market, now, manual);
    const spent = ledgerValue(next,"spent");
    let funds = manual + ledgerValue(next,"earned") - spent;
    const startingFunds = funds;
    let orders = 0;
    const units = this.currentBetaYield(next);
    const free = this.freeBetaRemaining(next);
    if (free && !next.inBetaRealm) {
      const carry = this.keepsLowerFactors(next) ?
        BigInt(next.freeBetaOrders) * units % this.scale : BigInt(next.betaCarry);
      const room = BigInt(Math.max(0, this.betaCapacity(next) - next.beta));
      orders = Math.min(free, Number(((room + 1n) * this.scale - 1n - carry) / units));
      if (orders > 0) {
        const credited = carry + units * BigInt(orders);
        const granted = Number(credited / this.scale);
        next.beta += granted;
        next.freeBetaOrders += orders;
        next.freeBetaUnits += granted;
        if (!this.keepsLowerFactors(next)) next.betaCarry = String(credited % this.scale);
      }
    }
    // Requote paid orders against the changing stock, but account for the
    // whole same-instant group once. Bound a group so the caller can yield.
    let paid = 0;
    while (paid < 96 && !this.betaPriceAbove(next, funds)) {
      const quote = !orders && !next.inRealm && !next.inBetaRealm && firstQuote ?
        firstQuote : this.quoteBeta(next, funds, now);
      if (!quote || quote.price === 0n || funds < quote.price) break;
      next.beta += quote.count;
      if (next.inBetaRealm) next.betaPaidUnits += quote.count;
      next.betaCarry = quote.carry;
      funds -= quote.price;
      orders++;
      paid++;
    }
    if (orders === 0) return null;
    next.spent = ledgerDigits(spent + startingFunds - funds,"spent");
    next.revision += orders;
    next.betaAutoAt = now;
    next.peakGamma = this.highestGamma(next);
    next.a4Earned ||= next.beta >= this.a4BetaGoal;
    return this.recordHoldings(next);
  },
  replayBetaAutomation(manual, market, from, until) {
    return this.finishAutomation(this.betaAutomationSteps(manual, market, from, until));
  },
  *betaAutomationSteps(manual, market, from, until) {
    const expansion = market.inRealm && market.gammaExpansion > 0 && this.expansionUnlocked(market);
    if (this.continuousBeta(market) || (!market.inRealm && this.hasDeltaAutomation(market))) return yield* this.deltaAutomationSteps(manual, market, until);
    if (!expansion && !this.canAutoBuy(market) && !this.autoGammaActive(market)) return market;
    let cursor = Math.max(from, market.at);
    while (cursor <= until) {
      const gamma = this.autoGamma(manual, market, cursor);
      if (gamma !== market) { market = gamma; yield; continue; }
      let selected = null;
      let instant = until + 1;
      if (expansion) {
        for (const kind of ["alphaAutomation", "alphaClickBoost"]) {
          const price = this.upgradePrice(market, kind);
          if (price === null) continue;
          const at = this.firstAffordable(cursor, instant - 1, time => this.balance(manual, market, time) >= price);
          if (at !== null) {
            selected = kind;
            instant = at;
          }
        }
      }
      let quote;
      if (this.canAutoBuy(market)) {
        const bundle = this.betaBundleForPurchase(market);
        const latest = Math.min(instant, until);
        const upperFunds = this.balance(manual, market, latest);
        if (bundle && !this.betaPriceAbove(market, upperFunds)) {
          const base = this.betaBasePurchasePrice(market);
          const at = this.firstAffordable(Math.max(cursor, this.betaAutoReadyAt(market)), latest, time => {
            const balance = this.balance(manual, market, time);
            return balance >= this.betaPurchasePrice(market, balance, base, time);
          });
          if (at !== null) {
            quote = { ...bundle, price: base };
            instant = at;
          }
        }
      }
      const purchased = quote ? this.purchaseAutoBetaBatch(manual, market, instant, quote)
        : selected ? this.purchaseUpgrade(manual, market, instant, selected) : null;
      if (!purchased) break;
      market = purchased;
      cursor = instant;
      yield;
    }
    return market;
  },
  firstAffordable(low, high, affordable) {
    if (low > high || !affordable(high)) return null;
    if (affordable(low)) return low;
    while (low < high) {
      const middle = low + Math.floor((high - low) / 2);
      if (affordable(middle)) high = middle;
      else low = middle + 1;
    }
    return low;
  },
};

// Effect and price calculations share this immutable index on each game tick.
const enchantByDelta = new Map(Object.entries(AlchemyEconomy.enchantNodes).map(([id, target]) => [target, id]));
