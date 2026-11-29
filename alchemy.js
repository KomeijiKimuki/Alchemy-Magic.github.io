"use strict";

const byId = id => document.getElementById(id);
const collectButton = byId("collect-alpha");
const stickyButton = byId("sticky-alpha");
const stickySetting = byId("toggle-sticky-alpha");
const stickyHint = byId("sticky-hint");
const stickyHoldMs = 300;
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
  "gammaBulkPurchase", "gammaKeepsResources"];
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

let alpha = 0n, completed = 0, selected = -1, expanded = false;
let feedback, noticeTimer, hideTimer;
let activeView = "magic", returnArea = "magic";
let market = AlchemyEconomy.empty(), baseBetaPrice, cachedBundle, lastAffordable, painted = false;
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
  hideDetail();
  activeView = view;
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
}
magicNav.addEventListener("click", () => setView("magic"));
alchemyNav.addEventListener("click", () => setView("alchemy"));
nav.addEventListener("click", () => setView(activeView === "achievements" ? returnArea : "achievements"));
byId("return-laboratory").addEventListener("click", () => {
  setView(returnArea);
  byId(returnArea + "-nav").focus({ preventScroll: true });
});

const exponentialThreshold = 1_000_000_000n;

function exponentialCount(digits) {
  const fraction = digits.slice(1, 3).replace(/0+$/, "");
  return digits[0] + (fraction ? "." + fraction : "") + "e" + (digits.length - 1);
}

function factorCount(value) {
  const digits = String(value);
  return value >= exponentialThreshold ? exponentialCount(digits) : numberFormat.format(value);
}

function alphaUnits(nanos) {
  const cent = AlchemyEconomy.scale / 100n;
  const rounded = (nanos + cent / 2n) / cent;
  const whole = rounded / 100n;
  const digits = whole.toString();
  if (whole >= exponentialThreshold) return exponentialCount(digits);
  const fraction = String(rounded % 100n).padStart(2,"0").replace(/0+$/, "");
  return numberFormat.format(whole) + (fraction ? "." + fraction : "");
}

function renderResourceTotal(total, formatted) {
  if (total.textContent === formatted) return;
  total.textContent = formatted;
  total.title = formatted;
}

function renderAlchemy(nanos) {
  const discountEffect = byId("alpha-discount-effect");
  const discountText = "Al11 和 Al12 的价格每级 " + (market.alphaDiscountLevelUnlock ? "×0.1" : "×0.8");
  if (discountEffect.textContent !== discountText) discountEffect.textContent = discountText;
  const unlocked = AlchemyEconomy.highestGamma(market) >= AlchemyEconomy.alchemyUnlockGamma;
  alchemyNav.hidden = !unlocked;
  if (!unlocked && returnArea === "alchemy") {
    if (activeView === "alchemy") setView("magic");
    else returnArea = "magic";
  }
  for (const kind of upgradeKinds) {
    const button = byId("upgrade-" + kind);
    const price = AlchemyEconomy.upgradePrice(market, kind);
    const currency = AlchemyEconomy.upgradeCurrency(kind);
    const isAlpha = currency === "alpha";
    const cap = AlchemyEconomy.upgradeLevelCap(kind, market);
    const complete = AlchemyEconomy.upgradeComplete(market, kind);
    const locked = !AlchemyEconomy.upgradeUnlocked(market, kind);
    const funds = isAlpha ? nanos : BigInt(market[currency]);
    button.disabled = !unlocked || price === null || funds < price;
    button.title = price === null && !complete && !locked ? "价格待定" : "";
    let status = "";
    if (locked) {
      status = "封锁 · 需购买 " + (kind === "gammaFreeBeta" ? "Al31" : "Al32");
    } else if (complete) {
      status = cap === null ? "已购买" : "已满级";
    } else if (price !== null) {
      const scale = AlchemyEconomy.scale;
      const wholePrice = isAlpha ? (price + scale - 1n) / scale : price;
      status = factorCount(wholePrice) + " " + currencySymbols[currency];
    } else {
      status = "价格待定";
    }
    const level = cap === null ? "" : (market[kind] ?? 0) + " / " + cap + " 级";
    const suppressed = market.inRealm && (kind === "gammaKeepsResources" ||
      (kind === "betaAutomation" && !AlchemyEconomy.hasTreeNode(market, "ss-3-12")) ||
      (kind === "betaAutomationSpeed" && AlchemyEconomy.hasTreeNode(market, "ss-3-12") && !AlchemyEconomy.hasTreeNode(market, "ss-4-2")) ||
      (kind === "alphaAutomation" && !market.treeRoot));
    const cappedSpeed = market.inRealm && kind === "betaAutomationSpeed" && AlchemyEconomy.hasTreeNode(market, "ss-4-2");
    const statusText = [level, status, cappedSpeed ? "秘境内生效 " + AlchemyEconomy.effectiveAutoSpeed(market) + " 级" : suppressed ? "秘境内禁用" : ""].filter(Boolean).join(" · ");
    const statusLine = button.querySelector(".upgrade-status");
    if (statusLine.textContent !== statusText) statusLine.textContent = statusText;
  }
  const multiplier = AlchemyEconomy.gammaClickMultiplier(market.gammaAlphaBoost ? market.gamma : 0);
  const multiplierText = multiplierFormat.format(Number(multiplier.numerator) / Number(multiplier.denominator));
  const alphaEffect = byId("alpha-click-boost-effect");
  const alphaEffectText = "提高 β 提供的 α 点击增益。" + (market.inRealm ? "" : "每级 ×" + multiplierText + "。");
  if (alphaEffect.textContent !== alphaEffectText) alphaEffect.textContent = alphaEffectText;
  const autoButton = byId("auto-buy-beta");
  const autoSpeedEffect = byId("beta-auto-speed-effect");
  const autoSpeedText = market.betaAutomationSpeed >= AlchemyEconomy.betaAutomationSpeedMax - 1
    ? "删除 β 自动购买的频率限制。" : "每级使 β 自动购买速度 ×1.3。";
  if (autoSpeedEffect.textContent !== autoSpeedText) autoSpeedEffect.textContent = autoSpeedText;
  autoButton.hidden = !AlchemyEconomy.canUseBetaAutomation(market);
  autoButton.setAttribute("aria-pressed", String(Boolean(market.betaAutoEnabled)));
  byId("auto-buy-beta-state").textContent = market.betaAutoEnabled ? "开" : "关";
}

function renderAmount(value, clicked, quote, nanos) {
  const realmChanged = !painted || quote.inRealm !== market.inRealm || quote.realmOpensAt !== market.realmOpensAt ||
    quote.realmRunPeak !== market.realmRunPeak || quote.treeRoot !== market.treeRoot ||
    quote.treeUpgrades.length !== market.treeUpgrades.length || quote.treeUpgrades.some(id => !market.treeUpgrades.includes(id)) ||
    quote.alchemyAlphaMax !== market.alchemyAlphaMax || quote.alchemyAlpha !== market.alchemyAlpha ||
    quote.alchemyAlphaSpent !== market.alchemyAlphaSpent || quote.a7Earned !== market.a7Earned;
  const stickyChanged = !painted || quote.stickyAlphaAt !== market.stickyAlphaAt;
  const gammaQuoteChanged = realmChanged || quote.beta !== market.beta || quote.gamma !== market.gamma ||
    quote.gammaBulkPurchase !== market.gammaBulkPurchase || quote.gammaKeepsResources !== market.gammaKeepsResources;
  const factorsChanged = realmChanged || quote.beta !== market.beta || quote.gamma !== market.gamma ||
    quote.betaPriceReduction !== market.betaPriceReduction;
  const betaTermsChanged = factorsChanged || quote.gammaFreeBeta !== market.gammaFreeBeta ||
    quote.freeBetaOrders !== market.freeBetaOrders || quote.freeBetaUnits !== market.freeBetaUnits ||
    quote.freeBetaOrderCredit !== market.freeBetaOrderCredit;
  const bundleChanged = betaTermsChanged || quote.betaCarry !== market.betaCarry ||
    quote.gammaBatchBoost !== market.gammaBatchBoost || quote.gammaKeepsResources !== market.gammaKeepsResources;
  const quoteChanged = quote.inRealm || bundleChanged;
  const clickBoostChanged = quote.alphaClickBoost !== market.alphaClickBoost ||
    quote.gammaAlphaBoost !== market.gammaAlphaBoost;
  if (bundleChanged) cachedBundle = AlchemyEconomy.betaBundle(quote);
  const bundle = cachedBundle;
  const betaYield = bundle.count;
  const bundleFits = betaYield <= AlchemyEconomy.betaCapacity(quote) - quote.beta;
  if (betaTermsChanged) baseBetaPrice = AlchemyEconomy.betaBasePurchasePrice(quote);
  const betaPrice = AlchemyEconomy.betaPurchasePrice(quote, nanos, baseBetaPrice, Date.now());
  const affordable = bundleFits && nanos >= betaPrice;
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
  const realmDisplayChanged = realmChanged || quote.gamma !== market.gamma || quote.peakGamma !== market.peakGamma ||
    (alpha >= AlchemyEconomy.realmUnlockCost / AlchemyEconomy.scale) !== (nanos >= AlchemyEconomy.realmUnlockCost);
  market = quote;
  alpha = value;
  if (realmDisplayChanged) realmUI.render(quote, nanos);
  if (stickyChanged) renderSticky(market.stickyAlphaAt !== null);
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
    const cost = betaPrice === 0n ? "本次免费" : "购买消耗 " + alphaUnits(betaPrice) + " α";
    byId("beta-cost").textContent = cost + "，获得 " + numberFormat.format(betaYield) + " β";
    byId("buy-beta").setAttribute("aria-label", "购买 " + factorCount(betaYield) + " 个魔法因子β");
    byId("gamma-bundle").textContent = "每次购买平均获得 " + decimalFormat.format(bundle.average) + " β，余量累计";
    const gammaDiscount = market.gamma / (2 * (market.gamma + 1));
    byId("gamma-effect").textContent = "β 价格的指数增长率降低 " + percentFormat.format(gammaDiscount);
  }
  if (market.inRealm || factorsChanged || clickBoostChanged) {
    byId("click-yield").hidden = !market.beta;
    const wholeYield = AlchemyEconomy.currentClickYield(market, nanos) / AlchemyEconomy.scale;
    byId("click-yield").textContent = "每次点击至少获得 " + factorCount(wholeYield) + " α，余量累计";
  }
  byId("beta-rate").textContent = "当前产量 " + alphaUnits(AlchemyEconomy.betaProduction(market, 1000n, undefined, Date.now(), nanos)) + " α / 秒";
  if (gammaQuoteChanged) {
    const quote = AlchemyEconomy.quoteGamma(market);
    const gammaButton = byId("buy-gamma");
    gammaButton.disabled = !quote || market.beta < quote.price;
    if (!quote) {
      byId("gamma-cost").textContent = "已达到秘境上限 " + AlchemyEconomy.realmGammaCap + " γ";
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

function showOfflineReport({ elapsed, alpha, beta, spent }) {
  let seconds = Math.floor(elapsed / 1000);
  const parts = [];
  for (const [duration, label] of [[86400, "天"], [3600, "小时"], [60, "分"], [1, "秒"]]) {
    const amount = Math.floor(seconds / duration);
    if (amount) parts.push(amount + " " + label);
    seconds %= duration;
  }
  const notice = byId("offline-notice");
  const purchases = beta ? "，自动买入 " + factorCount(beta) + " β，花费 " + alphaUnits(spent) + " α" : "";
  notice.textContent = "离线 " + parts.join(" ") + "，产出 " + alphaUnits(alpha) + " α" + purchases + "。";
  notice.hidden = false;
}

const pagesLoading = byId("pages-loading");
if (pagesLoading) window.dispatchEvent(new Event("alchemy:preparing"));
updateTiles();
const store = createProgressStore(renderAmount, (label, mode) => {
  const status = byId("save-indicator");
  if (status.textContent !== label) status.textContent = label;
  status.dataset.mode = mode;
  status.title = mode === "saved" ? "操作后立即保存，每分钟再次保存。换浏览器可以导入存档。" :
    "浏览器无法写入本机存储，请在离开前导出存档。";
}, showOfflineReport);

for (const kind of ["beta","gamma"]) {
  byId("buy-"+kind).addEventListener("click", () => store.purchase(kind));
}
for (const kind of upgradeKinds) {
  byId("upgrade-" + kind).addEventListener("click", () => store.upgrade(kind));
}
byId("auto-buy-beta").addEventListener("click", () => store.toggleBetaAutomation());
byId("reset-gamma-run").addEventListener("click", () => store.resetGammaRun());

const settingsDialog = byId("settings-dialog");

byId("settings-open").addEventListener("click", () => settingsDialog.showModal());
byId("settings-close").addEventListener("click", () => settingsDialog.close());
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
  collectButton.disabled = active;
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
    if (file.size > 32768) {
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
    window.alert(error instanceof FutureSaveVersionError ? "存档版本比当前游戏更新，请先打开最新版游戏。" : failure);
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
collectButton.addEventListener("click", () => {
  if (market.stickyAlphaAt === null) collectAlpha();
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
      window.dispatchEvent(new Event("alchemy:startup-error"));
    }
  );
}
