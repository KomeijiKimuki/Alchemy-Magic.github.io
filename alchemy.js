"use strict";

const byId = id => document.getElementById(id);
const collectButton = byId("collect-alpha");
const clearAlchemyBetaButton = byId("clear-alchemy-beta");
let clearingAlchemyBeta = false;
const stickyButton = byId("sticky-alpha");
const stickySetting = byId("toggle-sticky-alpha");
const stickyHint = byId("sticky-hint");
const stickyHoldMs = 300;
const factorHoldStops = [];
let stickyPress, stickyFeedbackTimer, stickyHintTimer;
const resourceList = byId("resource-list");
const emptyNote = byId("empty-resources");
const alphaRow = byId("alpha-resource").content.firstElementChild.cloneNode(true);
const quantity = alphaRow.querySelector(".resource-total");
const betaRow = alphaRow.cloneNode(true);
betaRow.classList.add("beta-row");
betaRow.querySelector(".resource-icon").textContent = "β";
betaRow.querySelector(".resource-name").textContent = "魔法因子β";
betaRow.title = "已发现魔法因子β";
const gammaRow = betaRow.cloneNode(true);
gammaRow.className = "resource-row gamma-row";
gammaRow.querySelector(".resource-icon").textContent = "γ";
gammaRow.querySelector(".resource-name").textContent = "魔法因子γ";
gammaRow.title = "已发现魔法因子γ";
const gain = byId("gain");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const numberFormat = new Intl.NumberFormat("zh-CN");
const decimalFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 2 });
const multiplierFormat = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
const percentFormat = new Intl.NumberFormat("zh-CN", { style: "percent", maximumFractionDigits: 2 });
const laboratory = byId("laboratory-view");
const alchemyView = byId("alchemy-view");
const achievementView = byId("achievement-view");
const magicNav = byId("magic-nav");
const alchemyNav = byId("alchemy-nav");
const nav = byId("achievement-nav");
const grid = byId("achievement-grid");
const detail = byId("achievement-detail");
const firstGoal = 169n;
const alchemyGoal = BigInt(AlchemyEconomy.alchemyUnlockGamma);
const a4Goal = BigInt(AlchemyEconomy.a4BetaGoal);
const a5Goal = BigInt(AlchemyEconomy.a5GammaGoal);
const a4UpgradeButtons = document.querySelectorAll("[data-a4-upgrade]");
const upgradeKinds = ["alphaAutomation", "alphaClickBoost", "alphaUpgradeDiscount",
  "betaRetention", "betaAutomation", "betaPriceReduction", "gammaAlphaBoost", "gammaFreeBeta", "gammaBatchBoost",
  "alphaClickLevelUnlock", "alphaDiscountLevelUnlock", "betaClickProduction", "betaAutomationSpeed",
  "gammaBulkPurchase", "gammaKeepsResources", ...AlchemyEconomy.deltaKinds];
const currencySymbols = { alpha: "α", beta: "β", gamma: "γ" };

const achievements = Array.from({ length: 13 }, (_, index) => ({
  name: "第 " + (index + 1) + " 项成就", icon: index === 2 ? "γ" : "✧",
  condition: "待设定", reward: "待设定",
}));
achievements[0] = {
  name: "因子共鸣", icon: "α", condition: "拥有 169 个魔法因子α",
  reward: "发现魔法因子β",
  description: "在这个世界，13是很重要的数字，也是构成炼金魔法的基本数字。β可以让你挂机，但点击的作用也越发明显了",
  complete: () => alpha >= firstGoal || market.revision > 0,
};
achievements[1] = {
  name: "催化回响", icon: "β", condition: "拥有 169 个魔法因子β",
  reward: "发现魔法因子γ，每次 γ 重置时保留 " + AlchemyEconomy.gammaResetAlpha + " α",
  description: "恭喜解锁γ因子，它可以减少β的价格增长速率。相信你猜到了下一个成就的达成条件。温馨提醒：马上就会有自动购买了。",
  complete: () => market.beta >= 169 || AlchemyEconomy.highestGamma(market) > 0,
};
achievements[2] = {
  name: "炼金启程", icon: "γ", condition: "拥有 13 个魔法因子γ",
  reward: "解锁炼金区域",
  description: "骗你的，完成该成就只需要13个γ。解锁了新的区域，优先以减少点击墙为目标吧。",
  complete: () => AlchemyEconomy.highestGamma(market) >= AlchemyEconomy.alchemyUnlockGamma,
};
achievements[3] = {
  name: "十三立方", icon: "β", condition: "拥有 2,197 β",
  reward: "γ重置后保留3β，β 自动购买速度翻倍，解锁新的炼金升级",
  description: "13的3次方！什么时候γ也能到这个数呢？",
  complete: () => market.a4Earned || market.beta >= AlchemyEconomy.a4BetaGoal,
};
achievements[4] = {
  name: "秘境将启", icon: "γ", condition: "拥有 169 γ",
  reward: "解锁秘境区域",
  description: "新的内容来临，同时γ也达到了13的平方，短时间内不会解锁更多的魔法因子了，大概。",
  complete: () => AlchemyEconomy.highestGamma(market) >= AlchemyEconomy.a5GammaGoal,
};
achievements[5] = {
  name: "秘境初成", icon: "α", condition: "完成一次炼金秘境α", reward: "解锁秘境炼金",
  description: "炼金因子αmax能对你的α获取量产生指数加成，而炼金因子α本身则是秘境炼金的货币单位，点击炼金区域按钮看看？",
  complete: () => market.alchemyAlphaMax > 0,
};
achievements[6] = {
  name: "十三重秘境", icon: "β", condition: "在炼金秘境 α 中持有 13 γ 并退出",
  reward: "解锁炼金秘境β",
  description: "α秘境已经没用了——才怪。只是你现在的实力不足以挑战13以上的γ。β秘境的玩法会发生些许变化，和α秘境有不小的区别。",
  complete: () => market.a7Earned,
};
achievements[7] = {
  name: "首次 β 注能", icon: "δ", condition: "注能一次 β",
  reward: "重置时保留最高炼金因子 α 持有量的一半，解锁更多 δ 升级",
  description: "大大节省了刷炼金α的时间，可喜可贺。",
  complete: () => market.charges.beta > 0,
};

achievements[8] = {name:"首次 β 附魔", icon:"β", condition:"获得 1 βmax", reward:"解锁 β 附魔树",
  description:"βmax能为所有区域内β的获取提供强力指数加成，炼金因子β则是β附魔树的货币单位。",
  complete: () => market.alchemyBetaMax >= 1};
let alpha = 0n, completed = 0, selected = -1, expanded = false;
let feedback, noticeTimer, hideTimer;
let activeView = "magic", returnArea = "magic";
let lastPeakPaint = -Infinity, lastOutsideGamma = 0;
let market = AlchemyEconomy.empty(), baseBetaPrice, cachedBundle, lastAffordable, painted = false;
// Short per-tier text for the extra Em purchases unlocked by the enchant tree.
const ENCHANT_DESC = {
  outside: ["AL16 作用于所有区域", "AL26 作用于所有区域", "AL36 作用于所有区域"],
  outside2: ["β 价格平滑增强", "β 价格平滑进一步增强", "β 涨幅按总注能次数削弱"],
  outsideBetaIncome: ["β 记录阈值降为 80 万", "降为 55 万", "降为 30 万"],
  outside3: ["γ 涨幅进一步降低", "γ 涨幅再降低", "大幅降低 γ 涨幅"],
  outside4: ["αmax 加成增强", "进一步增强", "达到最强"],
  outside6: ["强化 AL23 的效果和等级上限", "进一步强化", "再次强化"],
  outside7: ["AL13 折扣增强", "进一步增强", "达到最强"],
  alpha: ["α 秘境 γ 减免增强", "进一步增强", "达到最强"],
  alpha2: ["炼金 α 收益 ×6", "炼金 α 收益 ×24", "βmax 提升炼金 α 收益"],
  alpha3: ["α 秘境 αmax 增强", "进一步增强", "达到最强"],
  alpha4: ["β 价格不再随 α 增长", "α 秘境不再衰减", "改为负衰减"],
  alpha5: ["AL11/12 秘境效果增强", "进一步增强", "达到最强"],
  alpha6: ["α 秘境自动购买 γ", "进入 α 秘境保留最高 γ", "该效果作用于秘境外"],
  alpha7: ["按历史最高 α 的 1.5 倍", "按 2 倍", "按 3 倍"],
  beta: ["升级给予 β ×2", "改为 ×3", "给予的 β 吃 γ 批量加成"],
  betaAutoAlpha: ["AL11 按 5% 结算", "按 10% 结算", "按 20% 结算"],
  beta2: ["β 秘境 αmax 增强", "进一步增强", "达到最强"],
  beta3: ["升级给予 β ×2", "改为 ×3", "按总持有 δ ×3"],
  betaChargeGrant: ["注能给予 β ×1.5", "改为 ×2", "改为 ×3"],
  beta6: ["β 起价降低", "进一步降低", "β 价格软上限延后"],
  beta7: ["β 秘境 AL12 基数提高", "少许提高", "提高"],
};
function syncEnchantDescription(button, id, level, enchantLevel, m) {
  const desc = button.querySelector("span:not(.upgrade-status):not(.enchant-dots)");
  if (!desc) return;
  if (button.dataset.baseDesc === undefined) button.dataset.baseDesc = desc.textContent;
  const active = Math.min(3, Math.max(0, level - 1), enchantLevel);
  const tiers = ENCHANT_DESC[id] || [];
  const cumulative = ["outside", "outside2", "alpha6", "beta6"].includes(id);
  const effect = cumulative ? tiers.slice(0, active).join("、") : tiers[active - 1];
  let next = button.dataset.baseDesc;
  if (active && id === "alpha2") next = active === 3 ?
    "炼金 α ×24，倍率每分钟 +" + factorCount(AlchemyEconomy.enchantedAlphaMultiplier(m)) + "，4 分钟后放缓。" :
    "炼金 α 收益 ×" + factorCount(AlchemyEconomy.alphaRealmMultiplier(m));
  else if (active && id === "beta") next = "本区每项升级 +" + (active === 1 ? 2 : 3) + " β" + (active === 3 ? "，享受 γ 批量加成。" : "。");
  else if (active && id === "beta3") next = "按" + (active === 3 ? "总" : "剩余") + " δ ×" + (active === 1 ? 2 : 3) + " 加成 Em-3-1。";
  else if (active && id === "alpha4") next = ["", "α 不再抬高 β 价格，减缓衰减。", "取消 α 加价与收益衰减。", "取消 α 加价，收益随挂机时间增长。"][active];
  else if (active && id === "alpha7") next = "按炼金 α 最高持有量 ×" + [1,1.5,2,3][active] + " 生效。";
  else if (active && id === "betaAutoAlpha") next = "AL11 按 " + [1,5,10,20][active] + "% 等级自动收集 α。";
  else if (active && id === "outsideBetaIncome") next = "秘境外每 " + [100,80,55,30][active] + " 万 β 纪录提供 1 倍 β 秘境 α 收益。";
  else if (active) next += " " + effect;
  if (desc.textContent !== next) desc.textContent = next;
}
const realmUI = createRealmUI();
const tiles = achievements.map((achievement, index) => {
  const item = document.createElement("li");
  const tile = document.createElement("button");
  tile.type = "button";
  tile.className = "achievement-tile";
  tile.setAttribute("aria-controls", "achievement-description");
  tile.setAttribute("aria-expanded", "false");
  const mark = document.createElement("span");
  mark.className = "tile-sigil";
  mark.setAttribute("aria-hidden", "true");
  tile.append(mark);
  item.append(tile);
  grid.append(item);

  tile.addEventListener("pointerenter", event => { if (event.pointerType !== "touch") showDetail(index); });
  tile.addEventListener("pointerleave", event => { if (event.pointerType !== "touch") delayHide(); });
  tile.addEventListener("focus", () => showDetail(index));
  tile.addEventListener("blur", delayHide);
  tile.addEventListener("click", () => showDetail(index, true));
  return tile;
});

function updateTiles() {
  const firstUnfinished = achievements.findIndex(entry => !entry.complete?.(alpha));
  completed = firstUnfinished < 0 ? achievements.length : firstUnfinished;
  byId("achievement-count").textContent = completed + " / " + achievements.length;
  for (const button of a4UpgradeButtons) button.hidden = completed < 4;
  tiles.forEach((tile, index) => {
    const state = index < completed ? "complete" : index === completed ? "open" : "locked";
    tile.dataset.state = state;
    tile.firstElementChild.textContent = state === "locked" ? "" : achievements[index].icon;
    tile.setAttribute("aria-label", state === "locked" ? "成就 " + (index + 1) + "，未揭示" :
      achievements[index].name + (state === "complete" ? "，已完成" : "，已揭示"));
  });
  if (selected >= 0) renderDetail();
}

function clearTileDetail() {
  if (selected < 0) return;
  tiles[selected].removeAttribute("aria-describedby");
  tiles[selected].setAttribute("aria-expanded", "false");
}

function showDetail(index, openDescription = selected === index && expanded) {
  clearTimeout(hideTimer);
  if (selected !== index) clearTileDetail();
  selected = index;
  expanded = openDescription;
  renderDetail();
  detail.hidden = false;
  byId("detail-hint").hidden = true;
}

function renderDetail() {
  const index = selected;
  const locked = index > completed;
  const entry = achievements[index];
  byId("detail-name").textContent = locked ? "第 " + (index + 1) + " 项成就" : entry.name;
  byId("detail-state").textContent = locked ? "未揭示" : index < completed ? "已完成" : "已揭示";
  byId("detail-locked").hidden = !locked;
  byId("detail-locked").textContent = locked ? "完成第 " + index + " 项成就后揭示。" : "";
  byId("detail-content").hidden = locked;
  byId("detail-condition").textContent = locked ? "" : entry.condition;
  byId("detail-reward").textContent = locked ? "" : entry.reward;
  const goal = [firstGoal, firstGoal, alchemyGoal, a4Goal, a5Goal][index];
  byId("detail-progress").hidden = goal === undefined || locked;
  if (goal !== undefined && !locked) {
    const factor = ["α", "β", "γ", "β", "γ"][index];
    const held = factor === "α" ? alpha : BigInt(factor === "β" ? market.beta : market.gamma);
    const amount = index < completed || held >= goal ? goal : held;
    const progress = byId("alpha-progress");
    progress.setAttribute("aria-label", factor + " 收集进度");
    progress.max = Number(goal);
    progress.value = Number(amount);
    byId("progress-value").textContent = amount + " / " + goal;
  }
  tiles[index].setAttribute("aria-describedby", "achievement-detail");
  tiles[index].setAttribute("aria-expanded", String(expanded));
  byId("description-hint").hidden = expanded;
  const description = byId("achievement-description");
  const descriptionText = locked ? "揭示该成就后可查看详情描述。" : (entry.description ?? "详情描述待补充。");
  const visibleText = expanded ? descriptionText : "";
  if (description.textContent !== visibleText) {
    if (index === 5 && expanded && !locked) {
      const [before, after] = visibleText.split("max");
      const sub = document.createElement("sub");
      sub.textContent = "max";
      description.replaceChildren(before, sub, after);
    } else description.textContent = visibleText;
  }
  description.hidden = !expanded;
}

function hideDetail() {
  clearTimeout(hideTimer);
  clearTileDetail();
  selected = -1;
  expanded = false;
  detail.hidden = true;
  byId("detail-hint").hidden = false;
}

function delayHide() {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    if (!expanded && document.activeElement !== tiles[selected] && !detail.matches(":hover")) hideDetail();
  }, 160);
}

detail.addEventListener("pointerenter", () => clearTimeout(hideTimer));
detail.addEventListener("pointerleave", delayHide);

function setView(view) {
  if (view === "alchemy" && alchemyNav.hidden) return;
  if (view === "realm" && byId("realm-nav").hidden) return;
  if (view !== "magic") stopFactorHolds();
  hideDetail();
  activeView = view;
  if (view === "achievements") lastPeakPaint = -Infinity;
  if (view !== "achievements") returnArea = view;
  laboratory.hidden = view !== "magic";
  alchemyView.hidden = view !== "alchemy";
  achievementView.hidden = view !== "achievements";
  byId("realm-view").hidden = view !== "realm";
  byId("realm-nav").setAttribute("aria-expanded", String(view === "realm"));
  if (view === "alchemy") realmUI.recenter();
  magicNav.setAttribute("aria-expanded", String(view === "magic"));
  alchemyNav.setAttribute("aria-expanded", String(view === "alchemy"));
  nav.setAttribute("aria-expanded", String(view === "achievements"));
  if (view === "achievements") store.refreshStats();
}
magicNav.addEventListener("click", () => setView("magic"));
alchemyNav.addEventListener("click", () => setView("alchemy"));
nav.addEventListener("click", () => setView(activeView === "achievements" ? returnArea : "achievements"));
byId("return-laboratory").addEventListener("click", () => {
  setView(returnArea);
  byId(returnArea + "-nav").focus({ preventScroll: true });
});

const exponentialThreshold = 1_000_000_000n;
const distantBetaQuote = 10n ** 4000n;

function exponentialCount(digits) {
  const fraction = digits.slice(1, 3).replace(/0+$/, "");
  return digits[0] + (fraction ? "." + fraction : "") + "e" + (digits.length - 1);
}

function factorCount(value) {
  if (typeof value === "bigint" && value > 10n ** 120n) {
    const hex = value.toString(16);
    const log = Math.log10(parseInt(hex.slice(0,12),16)) + (hex.length-12)*Math.log10(16);
    const exponent = Math.floor(log);
    const prefix = 10 ** (log-exponent+2);
    // Resolve a decimal display boundary exactly if logarithmic rounding could cross it.
    if (Math.abs(prefix-Math.round(prefix)) > Math.max(1,exponent)*1e-11)
      return String(Math.floor(prefix)/100) + "e" + exponent;
  }
  return value >= exponentialThreshold ? exponentialCount(String(value).split(".")[0]) : numberFormat.format(value);
}

function alphaUnits(nanos) {
  const cent = AlchemyEconomy.scale / 100n;
  const rounded = (nanos + cent / 2n) / cent;
  const whole = rounded / 100n;
  if (whole >= exponentialThreshold) return factorCount(whole);
  const fraction = String(rounded % 100n).padStart(2,"0").replace(/0+$/, "");
  return numberFormat.format(whole) + (fraction ? "." + fraction : "");
}

function renderResourceTotal(total, formatted) {
  if (total.textContent === formatted) return;
  total.textContent = formatted;
  total.title = formatted;
}

const formattedUpgradeCosts = new Map();
function renderAlchemy(nanos) {
  byId("late-expansion").hidden = !market.alchemyBetaMax;
  const expansionSource = byId("gamma-expansion-source");
  const source = market.deltaUpgrades.includes("alpha5") && AlchemyEconomy.expansionUnlocked(market) ? "秘境外最高 γ 持有量" : "γ";
  if (expansionSource.textContent !== source) expansionSource.textContent = source;
  const discountEffect = byId("alpha-discount-effect");
  const extraDiscount = AlchemyEconomy.discountPower(market);
  const discountBase = market.alphaDiscountLevelUnlock ? 0.1 : 0.8;
  const discountFactor = extraDiscount ? (discountBase * 10 ** -extraDiscount).toExponential(2).replace(/\.?0+e/, "e") : discountBase;
  const discountText = "AL11 和 AL12 的价格每级 ×" + discountFactor;
  if (discountEffect.textContent !== discountText) discountEffect.textContent = discountText;
  const al23 = byId("upgrade-betaPriceReduction");
  const enhanced = AlchemyEconomy.extendedBeta(market);
  if (al23.dataset.enhanced !== String(enhanced)) {
    al23.dataset.enhanced = String(enhanced);
    al23.querySelector("strong").lastChild.textContent = enhanced ? " 弱化 β 涨幅" : " 降低 β 起价";
    al23.children[1].textContent = enhanced ? "降低 β 价格的指数涨幅，加强 AL26 凝聚速度。" : "降低 β 起价和指数涨幅。";
  }
  const unlocked = AlchemyEconomy.highestGamma(market) >= AlchemyEconomy.alchemyUnlockGamma;
  alchemyNav.hidden = !unlocked;
  if (!unlocked && returnArea === "alchemy") {
    if (activeView === "alchemy") setView("magic");
    else returnArea = "magic";
  }
  for (const kind of upgradeKinds) {
    const button = byId("upgrade-" + kind);
    if (AlchemyEconomy.deltaKinds.includes(kind)) {
      button.hidden = !market.deltaUpgrades.includes("outside") && !market[kind];
      if (button.hidden) continue;
    }
    const price = AlchemyEconomy.upgradePrice(market, kind);
    const currency = AlchemyEconomy.upgradeCurrency(kind);
    const isAlpha = currency === "alpha";
    const cap = AlchemyEconomy.upgradeLevelCap(kind, market);
    const ownedLevel = market[kind] ?? 0;
    const excessSealed = (isAlpha || kind === "betaPriceReduction") && cap !== null && ownedLevel > cap;
    const complete = AlchemyEconomy.upgradeComplete(market, kind);
    const locked = !AlchemyEconomy.upgradeUnlocked(market, kind);
    const funds = isAlpha ? nanos : BigInt(market[currency]);
    button.disabled = !unlocked || price === null || funds < price ||
      (market.inBetaRealm && (kind === "betaPriceReduction" || (kind === "alphaClickBoost" && !market.deltaUpgrades.includes("beta7"))));
    button.title = price === null && !complete && !locked ? "价格待定" : "";
    let status = "";
    if (locked) {
      status = AlchemyEconomy.deltaKinds.includes(kind) ? (market[kind] ? "已购 · 封印中" : "仅秘境外生效") : "封锁 · 需购买 " + (kind === "gammaFreeBeta" ? "AL31" : "AL32");
    } else if (complete) {
      status = excessSealed ? "超出等级封印" : cap === null ? "已购买" : "已满级";
    } else if (price !== null) {
      const scale = AlchemyEconomy.scale;
      let cached = formattedUpgradeCosts.get(kind);
      if (cached?.price !== price) {
        const whole = isAlpha ? (price + scale - 1n) / scale : price;
        cached = {price, text: factorCount(whole) + " " + currencySymbols[currency]};
        formattedUpgradeCosts.set(kind, cached);
      }
      status = cached.text;
    } else {
      status = "价格待定";
    }
    const level = excessSealed ? "已购 " + ownedLevel + " 级 · 上限 " + cap + " 级" :
      cap === null ? "" : ownedLevel + " / " + cap + " 级";
    const betaAutoAlpha = market.inBetaRealm && kind === "alphaAutomation" && market.deltaUpgrades.includes("betaAutoAlpha");
    const suppressed = (market.inBetaRealm && ((kind === "betaPriceReduction" || (kind === "alphaClickBoost" && !market.deltaUpgrades.includes("beta7"))) ||
      (kind === "alphaAutomation" && !betaAutoAlpha))) || market.inRealm && (kind === "gammaKeepsResources" ||
      (kind === "betaAutomation" && !AlchemyEconomy.hasTreeNode(market, "ss-3-12")) ||
      (kind === "betaAutomationSpeed" && !market.deltaUpgrades.includes("alpha6") && AlchemyEconomy.hasTreeNode(market, "ss-3-12") && !AlchemyEconomy.hasTreeNode(market, "ss-4-2")) ||
      (kind === "alphaAutomation" && !market.treeRoot));
    const cappedSpeed = market.inRealm && kind === "betaAutomationSpeed" && !market.deltaUpgrades.includes("alpha6") && AlchemyEconomy.hasTreeNode(market, "ss-4-2");
    const effect = cappedSpeed ? "秘境内生效 " + AlchemyEconomy.effectiveAutoSpeed(market) + " 级"
      : betaAutoAlpha ? "弱化生效" : suppressed ? "秘境内禁用" : "";
    const statusText = [level, status, effect].filter(Boolean).join(" · ");
    const statusLine = button.querySelector(".upgrade-status");
    if (statusLine.textContent !== statusText) statusLine.textContent = statusText;
  }
  const multiplier = AlchemyEconomy.gammaClickMultiplier(market.gammaAlphaBoost ? market.gamma : 0);
  const multiplierText = multiplierFormat.format(market.inBetaRealm ? AlchemyEconomy.betaRealmClickBase(market) / 1000 : Number(multiplier.numerator) / Number(multiplier.denominator) * Number(AlchemyEconomy.foundation(market)) / 1000);
  const alphaEffect = byId("alpha-click-boost-effect");
  const alphaEffectText = "提高 β 提供的 α 点击增益。" + (market.inRealm ? "" : "每级 ×" + multiplierText + "。");
  if (alphaEffect.textContent !== alphaEffectText) alphaEffect.textContent = alphaEffectText;
  const autoButton = byId("auto-buy-beta");
  const autoSpeedEffect = byId("beta-auto-speed-effect");
  const autoSpeedText = market.betaAutomationSpeed >= AlchemyEconomy.betaAutomationSpeedMax - 1
    ? "删除 β 自动购买的频率限制。" : "每级使 β 自动购买速度 ×1.3。";
  if (autoSpeedEffect.textContent !== autoSpeedText) autoSpeedEffect.textContent = autoSpeedText;
  autoButton.hidden = !AlchemyEconomy.canUseBetaAutomation(market);
  clearAlchemyBetaButton.hidden = !market.alchemyBetaMax;
  clearAlchemyBetaButton.disabled = clearingAlchemyBeta || (!market.alchemyBeta && !market.inRealm && !market.inBetaRealm);
  byId("beta-controls").hidden = autoButton.hidden && clearAlchemyBetaButton.hidden;
  autoButton.setAttribute("aria-pressed", String(Boolean(market.betaAutoEnabled)));
  byId("auto-buy-beta-state").textContent = market.betaAutoEnabled ? "开" : "关";
}

function playDuration(ms) {
  const seconds = Math.floor(ms / 1000);
  const days = Math.floor(seconds / 86400);
  return (days ? days + " 天 " : "") + [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map(v => String(v).padStart(2, "0")).join(":");
}
let lastDeltaCards = "";
function renderDelta(m, nanos) {
  byId("delta-charge").hidden = !m.inBetaRealm;
  if (m.inBetaRealm) for (const button of document.querySelectorAll("[data-charge]")) {
    const kind = button.dataset.charge;
    const cap = AlchemyEconomy.resourceCap(m, kind);
    const held = kind === "alpha" ? nanos / AlchemyEconomy.scale : BigInt(m[kind]);
    button.disabled = held < cap;
    renderResourceTotal(button.lastElementChild, factorCount(held) + " / " + factorCount(cap) + " · +" + AlchemyEconomy.chargeRewards[kind] + " δ");
  }
  if (!m.deltaSeen) return;
  const cardState = [m.delta, m.alchemyBetaMax, m.alphaUpgradeDiscount, m.peakOutsideGamma, m.gammaExpansion, m.charges.alpha, m.charges.beta, m.charges.gamma,
    m.deltaUpgrades.join(","), JSON.stringify(m.enchants)].join("/");
  if (lastDeltaCards === cardState) {
    if (!byId("delta-panel").hidden) alignDeltaCards();
    return;
  }
  lastDeltaCards = cardState;
  deltaAlignKey = "";
  byId("delta-balance").textContent = factorCount(m.delta) + "（" + factorCount(AlchemyEconomy.totalDelta(m)) + "）";
  const omegaStats = byId("omega-stats");
  omegaStats.hidden = !m.deltaSeen;
  if (m.deltaSeen) {
    byId("omega-total").textContent = factorCount(AlchemyEconomy.omegaLevels(m));
    const omegaOn = m.deltaUpgrades.includes("omegaOne");
    const multiplier = AlchemyEconomy.chargeMultiplier(m);
    byId("omega-row-1").hidden = !omegaOn;
    byId("omega-row-2").hidden = true;
    byId("omega-row-3").hidden = true;
    omegaStats.querySelector("dl").hidden = !omegaOn;
    byId("omega-effect-1").textContent = multiplier < 13
      ? "注能基础倍率从 13 倍降至 " + decimalFormat.format(multiplier) + " 倍。"
      : "注能基础倍率为 13 倍，获得 Ω 后可降低。";
  }
  byId("omega-domain").hidden = !m.charges.beta;
  byId("region-count-rule").hidden = !m.charges.beta;
  byId("region-charge-rule").hidden = !m.alchemyBetaMax;
  for (const region of ["outside", "alpha", "beta"]) {
    const count = AlchemyEconomy.regionUpgradeCount(m, region);
    byId(region + "-upgrade-count").textContent = "已购 " + count + " 项";
  }
  const {alpha,beta,gamma} = m.charges;
  renderResourceTotal(byId("charge-counts"),"注能次数　α "+alpha+"　β "+beta+"　γ "+gamma+"　合计 "+(alpha+beta+gamma));
  for (const button of document.querySelectorAll("[data-delta]")) {
    const id = button.dataset.delta, cost = AlchemyEconomy.nextDeltaCost(m,id), level = AlchemyEconomy.deltaLevel(m,id);
    button.hidden = !AlchemyEconomy.deltaVisible(m,id);
    const enchantLevel = AlchemyEconomy.enchantLevel(m, id);
    button.style.setProperty("--enchantment", enchantLevel / 3);
    if (id.endsWith("Omega")) button.dataset.omegaLevel = String(level);
    let dots = button.querySelector(".enchant-dots");
    if (enchantLevel > 0) {
      if (!dots) {
        dots = document.createElement("span");
        dots.className = "enchant-dots";
        for (let i=0;i<3;i++) dots.append(document.createElement("i"));
        button.append(dots);
      }
      const lit = Math.min(3, Math.max(0, level - 1));
      [...dots.children].forEach((dot, index) => { dot.dataset.lit = String(index < lit); });
    } else if (dots) dots.remove();
    const owned = level > 0 && cost === null;
    button.disabled = owned || cost === null || m.delta < cost;
    const extra = level > 0 && cost !== null;

    renderResourceTotal(button.querySelector(".upgrade-status"), (id.endsWith("Omega") ? level+" / 13 级 · " : "")
      + (extra ? "激活 " + cost + " δ" : owned ? "已购买" : cost === null ? "价格待定" : cost + " δ"));
    syncEnchantDescription(button, id, level, enchantLevel, m);
    button.title = level > 0 ? "已购买 " + level + " 次 · 附魔 " + Math.min(enchantLevel, level-1) + " / 3" : "";
  }
  alignDeltaCards();
}
// Match δ cards row by row so the three domains keep a common baseline.
let deltaAlignKey = "", deltaAlignPending = false;
function alignDeltaCards() {
  if (deltaAlignPending) return;
  deltaAlignPending = true;
  requestAnimationFrame(() => {
    deltaAlignPending = false;
    const panel = byId("delta-panel");
    if (!panel || panel.hidden || document.hidden) return;
    const lists = [...panel.querySelectorAll(".delta-domain:not(.domain-special)")]
      .map(domain => [...domain.querySelectorAll("[data-delta]")]);
    const key = panel.clientWidth + "|" + lists.map(list => list.map(card => card.hidden ? 0 : 1).join("")).join("/");
    if (!lists.length || key === deltaAlignKey) return;
    deltaAlignKey = key;
    const rows = Math.max(...lists.map(list => list.length));
    const heights = new Array(rows).fill(0);
    for (const list of lists) for (const card of list) card.style.minHeight = "";
    for (const list of lists) list.forEach((card, index) => {
      if (!card.hidden) heights[index] = Math.max(heights[index], card.offsetHeight);
    });
    for (const list of lists) list.forEach((card, index) => {
      if (!card.hidden && heights[index]) card.style.minHeight = heights[index] + "px";
    });
  });
}
function renderAmount(value, clicked, quote, nanos, time) {
  if (quote.inRealm && quote.alphaAccrualAt != null) realmUI.renderReward(quote);
  if (time && activeView === "achievements") {
    renderResourceTotal(byId("time-total"), playDuration(time.total));
    renderResourceTotal(byId("time-visible"), playDuration(time.visible));
    const now = Date.now();
    if (now < lastPeakPaint || now - lastPeakPaint >= 10000 || lastOutsideGamma !== quote.peakOutsideGamma) {
      let peakAlpha = BigInt(quote.peakOutsideAlpha);
      if (!quote.inRealm && !quote.inBetaRealm && nanos > peakAlpha) peakAlpha = nanos;
      renderResourceTotal(byId("peak-outside-alpha"), factorCount(peakAlpha / AlchemyEconomy.scale));
      renderResourceTotal(byId("peak-outside-beta"), factorCount(quote.peakOutsideBeta));
      renderResourceTotal(byId("peak-outside-gamma"), factorCount(quote.peakOutsideGamma));
      renderResourceTotal(byId("peak-alchemy-alpha"), factorCount(quote.peakAlchemyAlpha));
      byId("peak-alchemy-beta-label").hidden = byId("peak-alchemy-beta").hidden = !quote.alchemyBetaMax;
      renderResourceTotal(byId("peak-alchemy-beta"), factorCount(quote.peakAlchemyBeta ?? quote.alchemyBeta));
      lastPeakPaint = now;
      lastOutsideGamma = quote.peakOutsideGamma;
    }
  }
  const realmChanged = !painted || quote.inBetaRealm !== market.inBetaRealm || quote.deltaSeen !== market.deltaSeen ||
    quote.delta !== market.delta || quote.deltaUpgrades.join() !== market.deltaUpgrades.join() || quote.betaFlow !== market.betaFlow ||
    quote.gammaExpansion !== market.gammaExpansion || quote.alphaFoundation !== market.alphaFoundation || quote.inRealm !== market.inRealm || quote.realmOpensAt !== market.realmOpensAt ||
    quote.realmRunPeak !== market.realmRunPeak || quote.treeRoot !== market.treeRoot ||
    quote.treeUpgrades.length !== market.treeUpgrades.length || quote.treeUpgrades.some(id => !market.treeUpgrades.includes(id)) ||
    quote.alchemyBeta !== market.alchemyBeta || quote.alchemyAlphaMax !== market.alchemyAlphaMax || quote.alchemyAlpha !== market.alchemyAlpha ||
    quote.peakAlchemyAlpha !== market.peakAlchemyAlpha || quote.alchemyBetaMax !== market.alchemyBetaMax ||
    quote.enchants !== market.enchants && JSON.stringify(quote.enchants) !== JSON.stringify(market.enchants) ||
    quote.alchemyAlphaSpent !== market.alchemyAlphaSpent || quote.a7Earned !== market.a7Earned ||
    quote.charges.beta !== market.charges.beta || quote.peakOutsideBeta !== market.peakOutsideBeta ||
    quote.peakOutsideGamma !== market.peakOutsideGamma;
  const stickyChanged = !painted || quote.stickyAlphaAt !== market.stickyAlphaAt;
  const gammaQuoteChanged = realmChanged || quote.beta !== market.beta || quote.gamma !== market.gamma ||
    quote.betaPriceReduction !== market.betaPriceReduction ||
    quote.gammaBulkPurchase !== market.gammaBulkPurchase || quote.gammaKeepsResources !== market.gammaKeepsResources;
  const factorsChanged = realmChanged || quote.beta !== market.beta || quote.gamma !== market.gamma ||
    quote.betaPriceReduction !== market.betaPriceReduction;
  const betaTermsChanged = factorsChanged || quote.betaPaidUnits !== market.betaPaidUnits || quote.gammaFreeBeta !== market.gammaFreeBeta ||
    quote.freeBetaOrders !== market.freeBetaOrders || quote.freeBetaUnits !== market.freeBetaUnits ||
    quote.freeBetaOrderCredit !== market.freeBetaOrderCredit;
  const bundleChanged = betaTermsChanged || quote.betaCarry !== market.betaCarry ||
    quote.gammaBatchBoost !== market.gammaBatchBoost || quote.gammaKeepsResources !== market.gammaKeepsResources;
  const quoteChanged = quote.inRealm || bundleChanged;
  const clickBoostChanged = quote.alphaClickBoost !== market.alphaClickBoost ||
    quote.gammaAlphaBoost !== market.gammaAlphaBoost;
  if (bundleChanged) {
    cachedBundle = AlchemyEconomy.betaBundleForPurchase(quote) ?? { ...AlchemyEconomy.betaBundle(quote), count: 0 };
  }
  const bundle = cachedBundle;
  const betaYield = bundle.count;
  const bundleFits = betaYield > 0 && betaYield <= AlchemyEconomy.betaCapacity(quote) - quote.beta;
  const exchangeDisabled = (quote.inBetaRealm && !quote.deltaUpgrades.includes("beta6")) || AlchemyEconomy.continuousBeta(quote);
  const priceNow = Date.now();
  const displayBudget = nanos > distantBetaQuote ? nanos : distantBetaQuote;
  if (exchangeDisabled || !bundleFits) baseBetaPrice = 0n;
  else if (betaTermsChanged || baseBetaPrice === null) {
    baseBetaPrice = AlchemyEconomy.betaPriceAbove(quote, displayBudget)
      ? null : AlchemyEconomy.betaBasePurchasePrice(quote, priceNow);
  }
  const betaPrice = baseBetaPrice === null || exchangeDisabled || !bundleFits ? baseBetaPrice :
    AlchemyEconomy.betaPurchasePrice(quote, nanos, baseBetaPrice, priceNow);
  const affordable = !exchangeDisabled && bundleFits && betaPrice !== null && nanos >= betaPrice;
  const changed = quote.inRealm || alpha !== value || quote.revision !== market.revision || quoteChanged || clickBoostChanged || stickyChanged ||
    quote.betaAutoEnabled !== market.betaAutoEnabled ||
    quote.alphaAutomation !== market.alphaAutomation ||
    quote.alphaUpgradeDiscount !== market.alphaUpgradeDiscount ||
    quote.alphaClickLevelUnlock !== market.alphaClickLevelUnlock ||
    quote.alphaDiscountLevelUnlock !== market.alphaDiscountLevelUnlock ||
    quote.betaClickProduction !== market.betaClickProduction ||
    quote.betaAutomationSpeed !== market.betaAutomationSpeed ||
    gammaQuoteChanged ||
    quote.betaRetention !== market.betaRetention || quote.betaAutomation !== market.betaAutomation ||
    quote.a4Earned !== market.a4Earned || quote.peakGamma !== market.peakGamma;
  if (painted && !changed && affordable === lastAffordable) {
    if (activeView === "alchemy") renderAlchemy(nanos);
    return;
  }
  painted = true;
  lastAffordable = affordable;
  const previous = completed;
  const realmDisplayChanged = realmChanged || quote.alphaUpgradeDiscount !== market.alphaUpgradeDiscount || quote.gamma !== market.gamma || quote.peakGamma !== market.peakGamma ||
    (alpha >= AlchemyEconomy.realmUnlockCost / AlchemyEconomy.scale) !== (nanos >= AlchemyEconomy.realmUnlockCost);
  market = quote;
  alpha = value;
  if (realmDisplayChanged) realmUI.render(quote, nanos);
  if (stickyChanged || realmChanged) renderSticky(market.stickyAlphaAt !== null);
  stickyButton.disabled = market.inBetaRealm;
  renderDelta(market, nanos);
  emptyNote.hidden = alpha > 0n || market.revision > 0;
  renderResourceTotal(quantity, factorCount(alpha));
  if (emptyNote.hidden && !alphaRow.isConnected) resourceList.append(alphaRow);
  if (!emptyNote.hidden) alphaRow.remove();
  if (changed) updateTiles();
  for (const [row, amount, unlocked] of [[betaRow,market.beta,completed>=1],[gammaRow,market.gamma,completed>=2]]) {
    if (unlocked && !row.isConnected) resourceList.append(row);
    if (!unlocked) row.remove();
    renderResourceTotal(row.querySelector(".resource-total"), factorCount(amount));
  }
  realmUI.renderFactors(quote, value);
  byId("beta-action").hidden = completed < 1;
  byId("gamma-action").hidden = completed < 2;
  byId("reset-gamma-run").hidden = AlchemyEconomy.highestGamma(market) === 0;
  if (quoteChanged) {
    const cost = betaPrice === null ? "所需 α 超过当前持有量" :
      betaPrice === 0n ? "本次免费" : "购买消耗 " + alphaUnits(betaPrice) + " α";
    byId("beta-cost").textContent = AlchemyEconomy.continuousBeta(market) ? "随 α 产出持续凝聚 β" : market.inBetaRealm && exchangeDisabled ? "秘境内禁用 α 兑换 β" : !bundleFits ? "已达到 β 持有上限" : cost + "，获得 " + numberFormat.format(betaYield) + " β";
    byId("buy-beta").setAttribute("aria-label", "购买 " + factorCount(betaYield) + " 个魔法因子β");
    byId("gamma-bundle").textContent = "每次购买平均获得 " + decimalFormat.format(bundle.average) + " β，余量累计";
    const gammaDiscount = market.gamma / (2 * (market.gamma + 1));
    byId("gamma-effect").textContent = "β 价格的指数增长率降低 " + percentFormat.format(gammaDiscount);
  }
  if (market.inRealm || factorsChanged || clickBoostChanged || realmChanged) {
    byId("click-yield").hidden = !market.beta || market.inBetaRealm;
    byId("key-hint").textContent = market.inBetaRealm ? "秘境内禁用 α 点击" : "点击或按 1 收集";
    const wholeYield = AlchemyEconomy.currentClickYield(market, nanos) / AlchemyEconomy.scale;
    byId("click-yield").textContent = "每次点击至少获得 " + factorCount(wholeYield) + " α，余量累计";
  }
  byId("beta-rate").textContent = "当前产量 " + alphaUnits(AlchemyEconomy.betaProduction(market, 1000n, undefined, Date.now(), nanos)) + " α / 秒";
  if (gammaQuoteChanged) {
    const quote = AlchemyEconomy.quoteGamma(market, Date.now());
    const gammaButton = byId("buy-gamma");
    gammaButton.disabled = !quote || market.beta < quote.price;
    if (!quote) {
      byId("gamma-cost").textContent = "已达到秘境上限 " + factorCount(AlchemyEconomy.resourceCap(market,"gamma")) + " γ";
      gammaButton.setAttribute("aria-label", "已达到秘境 γ 上限");
    } else {
      const gammaPrice = factorCount(quote.price) + " β";
      const batch = market.gammaBulkPurchase ? "获得 " + factorCount(quote.count) + " γ" : "";
      byId("gamma-cost").textContent = AlchemyEconomy.keepsLowerFactors(market)
        ? "持有 " + gammaPrice + (batch ? " 即可" + batch : " 即可购买")
        : "需要 " + gammaPrice + (batch ? "，" + batch : "") + "，购买后重置 α 和 β";
      gammaButton.setAttribute("aria-label", "购买 " + factorCount(quote.count) + " 个魔法因子γ");
    }
  }
  byId("buy-beta").disabled = !affordable;
  renderAlchemy(nanos);
  if (clicked && completed > previous) {
    const achievement = achievements[completed - 1];
    byId("discovery-notice").textContent = "达成「" + achievement.name + "」。" +
      achievement.reward + "。";
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { byId("discovery-notice").textContent = ""; }, 4000);
  }
}

function showOfflineReport({ elapsed, alpha, beta, spent, flow, autoLevels }) {
  let seconds = Math.floor(elapsed / 1000);
  const parts = [];
  for (const [duration, label] of [[86400, "天"], [3600, "小时"], [60, "分"], [1, "秒"]]) {
    const amount = Math.floor(seconds / duration);
    if (amount) parts.push(amount + " " + label);
    seconds %= duration;
  }
  const notice = byId("offline-notice");
  const gains = beta ? (flow ? "，凝聚 " : "，自动买入 ") + factorCount(beta) + " β" : "";
  const costs = spent || (beta && !flow) ? (autoLevels ? "，自动购买共花费 " : "，花费 ") + alphaUnits(spent) + " α" : "";
  const purchases = gains + costs;
  notice.textContent = "离线 " + parts.join(" ") + "，产出 " + alphaUnits(alpha) + " α" + purchases + "。";
  notice.hidden = false;
}

const pagesLoading = byId("pages-loading");
const recoveryMode = Boolean(pagesLoading && new URLSearchParams(location.search).get("recover") === "1");
byId("recovery-notice").hidden = !recoveryMode;
if (pagesLoading) window.dispatchEvent(new Event("alchemy:preparing"));
updateTiles();
const store = createProgressStore(renderAmount, (label, mode) => {
  const status = byId("save-indicator");
  if (status.textContent !== label) status.textContent = label;
  status.dataset.mode = mode;
  status.title = mode === "saved" ? "操作后立即保存，每分钟再次保存。换浏览器可以导入存档。" :
    "浏览器无法写入本机存储，请在离开前导出存档。";
}, showOfflineReport, recoveryMode);

byId("buy-gamma").addEventListener("click", () => store.purchase("gamma"));
for (const kind of upgradeKinds) {
  byId("upgrade-" + kind).addEventListener("click", () => store.upgrade(kind));
}
byId("auto-buy-beta").addEventListener("click", () => store.toggleBetaAutomation());
byId("reset-gamma-run").addEventListener("click", () => store.resetGammaRun());

const settingsDialog = byId("settings-dialog");

byId("settings-open").addEventListener("click", () => {
  stopFactorHolds();
  settingsDialog.showModal();
});
byId("settings-close").addEventListener("click", () => settingsDialog.close());
clearAlchemyBetaButton.addEventListener("click", async () => {
  if (!window.confirm("清空当前持有的炼金因子 β？如果正在挑战秘境，将立即退出且不结算本轮奖励。")) return;
  clearingAlchemyBeta = clearAlchemyBetaButton.disabled = true;
  try {
    if (await store.clearAlchemyBeta()) {
      byId("realm-receipt").hidden = true;
      byId("beta-receipt").textContent = "";
    }
  } finally {
    clearingAlchemyBeta = false;
    clearAlchemyBetaButton.disabled = !market.alchemyBeta && !market.inRealm && !market.inBetaRealm;
  }
});
stickySetting.addEventListener("click", async () => {
  const show = stickyButton.hidden;
  if (!show) {
    endStickyPress();
    await store.setStickyAlpha(false);
  }
  setStickyVisible(show);
});

function setStickyVisible(visible) {
  stickyButton.hidden = !visible;
  stickySetting.setAttribute("aria-pressed", String(visible));
  if (!visible) stickyHint.hidden = true;
}

function renderSticky(active) {
  if (active) setStickyVisible(true);
  collectButton.disabled = active || market.inBetaRealm;
  stickyButton.setAttribute("aria-pressed", String(active));
  stickyButton.textContent = active ? "粘滞 α · 开" : "粘滞 α · 关";
  clearInterval(stickyFeedbackTimer);
  if (active && !reducedMotion.matches) {
    stickyFeedbackTimer = setInterval(() => {
      if (document.hidden) return;
      const earned = AlchemyEconomy.currentClickYield(market, alpha * AlchemyEconomy.scale, Date.now());
      if (!market.inRealm || earned >= AlchemyEconomy.scale) showAlphaGain(earned);
    }, 1000 / AlchemyEconomy.stickyAlphaClicksPerSecond);
  }
}

function showStickyHint() {
  clearTimeout(stickyHintTimer);
  stickyHint.hidden = false;
  stickyHintTimer = setTimeout(() => { stickyHint.hidden = true; }, 2200);
}

function startStickyPress(input) {
  stickyPress = { ...input, timer: setTimeout(() => {
    showStickyHint();
    store.setStickyAlpha(market.stickyAlphaAt === null);
  }, stickyHoldMs) };
}

function endStickyPress() {
  if (!stickyPress) return;
  clearTimeout(stickyPress.timer);
  stickyPress = undefined;
}

function moveStickyButton(left, top) {
  const x = Math.max(0, Math.min(left, innerWidth - stickyButton.offsetWidth));
  const y = Math.max(0, Math.min(top, innerHeight - stickyButton.offsetHeight));
  Object.assign(stickyButton.style, { left: x + "px", top: y + "px", right: "auto", bottom: "auto" });
}

stickyButton.addEventListener("pointerdown", event => {
  if (event.button !== 0 || stickyPress) return;
  const { left, top } = stickyButton.getBoundingClientRect();
  startStickyPress({ pointerId: event.pointerId, x: event.clientX, y: event.clientY, left, top, dragging: false });
  stickyButton.setPointerCapture(event.pointerId);
});
window.addEventListener("pointermove", event => {
  if (stickyPress?.pointerId !== event.pointerId) return;
  const dx = event.clientX - stickyPress.x, dy = event.clientY - stickyPress.y;
  if (!stickyPress.dragging && Math.hypot(dx, dy) < 6) return;
  stickyPress.dragging = true;
  clearTimeout(stickyPress.timer);
  moveStickyButton(stickyPress.left + dx, stickyPress.top + dy);
  showStickyHint();
});
for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
  window.addEventListener(type, event => {
    if (stickyPress?.pointerId === event.pointerId) endStickyPress();
  });
}
window.addEventListener("blur", endStickyPress);
stickyButton.addEventListener("contextmenu", event => event.preventDefault());
stickyButton.addEventListener("keydown", event => {
  if (event.key !== " " && event.key !== "Enter") return;
  event.preventDefault();
  if (!event.repeat && !stickyPress) startStickyPress({ key: event.key });
});
stickyButton.addEventListener("keyup", event => {
  if (stickyPress?.key === event.key) endStickyPress();
});
stickyButton.addEventListener("blur", () => {
  if (stickyPress?.key) endStickyPress();
});
window.addEventListener("resize", () => {
  if (!stickyButton.hidden && stickyButton.style.left) {
    moveStickyButton(parseFloat(stickyButton.style.left), parseFloat(stickyButton.style.top));
  }
});

byId("export-save").addEventListener("click", () => {
  const url = URL.createObjectURL(new Blob([store.exportSave()], {type:"application/json"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "炼金魔法存档.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
const saveFile = byId("save-file");
byId("import-save").addEventListener("click", () => saveFile.click());
saveFile.addEventListener("change", async () => {
  const file = saveFile.files[0];
  if (!file) return;
  let failure = "无法读取这个文件。请先将存档保存到当前设备，再从文件列表里选择。";
  try {
    if (file.size > 4 * 1024 * 1024) {
      window.alert("文件过大，请选择单独的 .json 存档文件。");
      return;
    }
    const raw = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reader.onabort = () => reject(reader.error);
      reader.readAsText(file);
    });
    failure = "文件内容无法识别，请确认选择的是《炼金魔法》的 .json 存档。";
    await store.importSave(raw);
  } catch (error) {
    window.alert(error instanceof FutureSaveVersionError ? "存档版本比当前游戏更新，请先打开最新版游戏。" : error.message?.includes("校验") || error.message?.includes("账目异常") ? error.message : failure);
  }
  finally { saveFile.value = ""; }
});

const resetDialog = byId("reset-dialog");
const resetNo = byId("reset-no");
let lastResetWarning = false;
byId("reset-game").addEventListener("click", () => {
  lastResetWarning = false;
  byId("reset-title").textContent = "完全重置";
  byId("reset-warning").textContent = "这会清空全部资源、成就和炼金升级。是否继续？";
  resetDialog.showModal();
});
resetNo.addEventListener("click", () => resetDialog.close());
byId("reset-yes").addEventListener("click", async event => {
  if (!resetDialog.open || event.detail > 1) return;
  if (!lastResetWarning) {
    lastResetWarning = true;
    byId("reset-title").textContent = "最后一次确认";
    byId("reset-warning").textContent = "当前存档将被覆盖，此操作无法撤销。是否确定从头开始？";
    resetNo.focus();
    return;
  }
  resetDialog.close();
  if (settingsDialog.open) settingsDialog.close();
  endStickyPress();
  await store.reset();
  setView("magic");
  clearTimeout(noticeTimer);
  byId("discovery-notice").textContent = "";
  byId("offline-notice").hidden = true;
  feedback?.cancel();
});

async function collectAlpha() {
  const earned = await store.increment();
  if (earned !== false) showAlphaGain(earned);
}

function showAlphaGain(earned) {
  if (!laboratory.hidden && !reducedMotion.matches && gain.animate) {
    gain.textContent = "+" + factorCount(earned / AlchemyEconomy.scale);
    feedback?.cancel();
    feedback = gain.animate([
      { opacity: 1, transform: "translate(-50%, -35%)" },
      { opacity: 0, transform: "translate(-50%, -165%)" }
    ], { duration: 490, easing: "ease-out" });
  }
}
function bindFactorPress(button, activate) {
  const repeatInterval = 200;
  let press = null, ignorePointerClick = false, pending = false;
  const canActivate = () => !button.disabled && !button.closest("[hidden], [inert]") &&
    !document.hidden && !settingsDialog.open && !resetDialog.open;

  function finish(cancelled = false) {
    if (!press) return;
    clearInterval(press.timer);
    press = null;
    if (cancelled) ignorePointerClick = true;
  }

  button.addEventListener("pointerdown", event => {
    if (event.button !== 0 || !event.isPrimary || press) return;
    ignorePointerClick = false;
    if (!canActivate()) return;
    const timer = setInterval(async () => {
      if (!canActivate()) { finish(true); return; }
      ignorePointerClick = true;
      if (pending) return;
      pending = true;
      try { await activate(); } finally { pending = false; }
    }, repeatInterval);
    press = { id: event.pointerId, timer, touch: event.pointerType === "touch" };
  });

  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
    window.addEventListener(type, event => {
      if (press?.id === event.pointerId) finish(type !== "pointerup");
    }, true);
  }
  button.addEventListener("pointerleave", event => {
    if (press?.id === event.pointerId) finish(true);
  });
  button.addEventListener("pointermove", event => {
    if (!press?.touch || press.id !== event.pointerId) return;
    const { left, right, top, bottom } = button.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) finish(true);
  });
  button.addEventListener("contextmenu", event => {
    if (event.pointerType === "touch" || press?.touch) event.preventDefault();
  });
  button.addEventListener("click", event => {
    if (event.detail > 0 && ignorePointerClick) {
      ignorePointerClick = false;
      return;
    }
    if (canActivate()) activate();
  });
  return () => finish(true);
}

factorHoldStops.push(bindFactorPress(collectButton, collectAlpha));
factorHoldStops.push(bindFactorPress(byId("buy-beta"), () => store.purchase("beta")));
function stopFactorHolds() {
  for (const stop of factorHoldStops) stop();
}
window.addEventListener("blur", stopFactorHolds);
window.addEventListener("pagehide", stopFactorHolds);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopFactorHolds();
});

document.addEventListener("keydown", event => {
  if ((pagesLoading && !pagesLoading.hidden) || resetDialog.open || settingsDialog.open) return;
  if (event.key === "Escape" && selected >= 0) { hideDetail(); return; }
  if (laboratory.hidden || market.stickyAlphaAt !== null || event.key !== "1" ||
      event.repeat || event.isComposing || event.defaultPrevented) return;
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.target instanceof HTMLElement &&
      (event.target.isContentEditable || event.target.matches("input, textarea, select"))) return;
  event.preventDefault();
  collectButton.click();
});

if (pagesLoading) {
  store.ready.then(
    () => window.dispatchEvent(new Event("alchemy:ready")),
    error => {
      console.error(error);
      window.dispatchEvent(new CustomEvent("alchemy:startup-error",{detail:String(error?.message || error)}));
    }
  );
}

