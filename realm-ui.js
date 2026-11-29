"use strict";

function createRealmUI() {
  const game = document.querySelector(".game");
  const ledger = byId("resource-ledger");
  const toggle = byId("ledger-toggle");
  const compact = byId("compact-resources");
  const compactTotals = [...compact.querySelectorAll("b")];
  const portal = byId("realm-portal");
  const shield = byId("unlock-shield");
  const viewport = byId("tree-viewport");
  const plane = byId("tree-plane");
  const treeDetail = byId("tree-detail");
  const nodes = [...plane.querySelectorAll(".tree-node")];
  const links = new Map([...plane.querySelectorAll("[data-link]")].map(link => [link.dataset.link, link]));
  const economy = AlchemyEconomy;
  const row = gammaRow.cloneNode(true);
  row.className = "resource-row realm-resource";
  row.querySelector(".resource-name").textContent = "炼金因子α";
  row.querySelector(".resource-icon").textContent = "α";
  row.title = "括号内为炼金因子 αmax，括号外为可用的炼金因子 α";
  let treeOpen = false, treeTarget, panX = 0, panY = 0, drag, suppressClick = false;
  let openingUntil = 0, openingTimer;

  function collapse(closed) {
    game.classList.toggle("ledger-closed", closed);
    ledger.hidden = closed;
    compact.hidden = !closed;
    toggle.textContent = closed ? "›" : "‹";
    toggle.setAttribute("aria-expanded", String(!closed));
    toggle.title = closed ? "展开资源统计面板" : "收起资源统计面板";
    toggle.setAttribute("aria-label", toggle.title);
  }
  try { collapse(localStorage.getItem("alchemy-magic:ledger-collapsed") === "1"); }
  catch { collapse(false); }
  toggle.addEventListener("click", () => {
    collapse(!ledger.hidden);
    try { localStorage.setItem("alchemy-magic:ledger-collapsed", ledger.hidden ? "1" : "0"); }
    catch { /* The control also works when storage is unavailable. */ }
  });

  function positionTree() { plane.style.transform = "translate(" + panX + "px," + panY + "px)"; }
  function recenter() {
    panX = panY = 0;
    drag = undefined;
    treeTarget = null;
    treeDetail.hidden = true;
    positionTree();
  }
  function chooseTree(open) {
    treeOpen = open;
    byId("realm-alchemy").hidden = !open;
    byId("magic-alchemy").hidden = open;
    byId("realm-alchemy-tab").setAttribute("aria-pressed", String(open));
    byId("magic-alchemy-tab").setAttribute("aria-pressed", String(!open));
    recenter();
  }
  byId("magic-alchemy-tab").addEventListener("click", () => chooseTree(false));
  byId("realm-alchemy-tab").addEventListener("click", () => { if (market.alchemyAlphaMax) chooseTree(true); });
  byId("alpha-tree-tab").addEventListener("click", recenter);
  function describeNode(node) {
    treeTarget = node?.hidden ? null : node;
    treeDetail.hidden = !treeTarget;
    if (!treeTarget) return;
    const id = node.dataset.ss;
    const { cost, requires, text } = economy.treeNodes[id];
    const owned = node.dataset.state === "owned";
    const status = node.dataset.state === "preview" ? "未解锁 · 需完成前置升级　" + requires.join("、") :
      cost === null ? "未购买 · 价格与效果待定" :
      (owned ? "已购买" : "未购买 · 价格　炼金因子 α ×" + cost + (market.alchemyAlpha < cost ? "（余额不足）" : "")) + " · " + text;
    const message = id + " · " + status;
    if (treeDetail.textContent !== message) treeDetail.textContent = message;
  }
  for (const node of nodes) {
    node.addEventListener("pointerenter", () => { if (!drag) describeNode(node); });
    node.addEventListener("pointerleave", () => { if (document.activeElement !== node) describeNode(null); });
    node.addEventListener("focus", () => describeNode(node));
    node.addEventListener("blur", () => describeNode(null));
    node.addEventListener("click", () => {
      describeNode(node);
      if (node.getAttribute("aria-disabled") === "false") store.realmAction("tree", node.dataset.ss);
    });
  }
  viewport.addEventListener("pointerdown", event => {
    if (event.button !== 0 || drag) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, panX, panY, moved: false };
    suppressClick = false;
  });
  viewport.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
    if (!drag.moved && Math.hypot(dx, dy) < 5) return;
    if (!drag.moved) {
      viewport.setPointerCapture(event.pointerId);
      describeNode(null);
    }
    drag.moved = true;
    panX = drag.panX + dx;
    panY = drag.panY + dy;
    positionTree();
  });
  function stopDrag(event) {
    if (drag?.id !== event.pointerId) return;
    suppressClick = drag.moved;
    drag = undefined;
  }
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) window.addEventListener(type, stopDrag);
  viewport.addEventListener("click", event => {
    if (suppressClick && event.detail) { event.stopImmediatePropagation(); event.preventDefault(); }
    suppressClick = false;
  }, true);
  viewport.addEventListener("keydown", event => {
    const delta = { ArrowUp: [0, 40], ArrowDown: [0, -40], ArrowLeft: [40, 0], ArrowRight: [-40, 0] }[event.key];
    if (!delta) return;
    event.preventDefault();
    panX += delta[0];
    panY += delta[1];
    positionTree();
  });

  function blockInput(until) {
    if (openingUntil === until) return;
    clearTimeout(openingTimer);
    openingUntil = until;
    const pending = until > 0;
    game.inert = stickyButton.inert = pending;
    shield.hidden = !pending;
    document.documentElement.classList.toggle("breaking-seal", pending);
    portal.classList.toggle("breaking", pending);
    if (!pending) return;
    if (byId("settings-dialog").open) byId("settings-dialog").close();
    if (byId("reset-dialog").open) byId("reset-dialog").close();
    endStickyPress();
    setView("realm");
    portal.style.setProperty("--elapsed", (until - Date.now() - AlchemyEconomy.realmUnlockMs) + "ms");
    openingTimer = setTimeout(() => {
      render(market, alpha * AlchemyEconomy.scale);
      if (!openingUntil) portal.focus({ preventScroll: true });
    }, Math.max(0, until - Date.now()) + 5);
  }
  for (const type of ["click", "keydown", "keyup", "pointerdown", "pointerup", "wheel", "contextmenu"]) {
    window.addEventListener(type, event => {
      if (!openingUntil) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, { capture: true, passive: false });
  }
  byId("realm-nav").addEventListener("click", () => setView("realm"));
  byId("realm-run-link").addEventListener("click", () => setView("realm"));
  portal.addEventListener("click", async () => {
    if (!market.realmOpensAt) { await store.realmAction("unlock"); return; }
    if (market.inRealm) {
      if (!market.realmRunPeak && !window.confirm("本轮尚未获得 γ。现在退出将无法领取炼金因子。退出秘境？")) return;
      const earned = market.gamma;
      if (await store.realmAction("leave")) {
        const receipt = byId("realm-receipt");
        receipt.textContent = earned ? "本轮获得 " + factorCount(earned) + " 炼金因子 α。" : "已退出秘境。";
        receipt.hidden = false;
      }
    } else if (window.confirm("进入炼金秘境 α？当前 γ 将清零，α 和 β 按 γ 级重置，已购升级保留。")) {
      if (await store.realmAction("enter")) {
        byId("realm-receipt").hidden = true;
        setView("magic");
      }
    }
  });

  function render(m, nanos) {
    const open = m.realmOpensAt > 0;
    const pending = open && Date.now() < m.realmOpensAt;
    const realmNav = byId("realm-nav");
    realmNav.hidden = AlchemyEconomy.highestGamma(m) < AlchemyEconomy.a5GammaGoal;
    if (realmNav.hidden && returnArea === "realm") {
      if (activeView === "realm") setView("magic");
      else returnArea = "magic";
    }
    byId("alchemy-tabs").hidden = !m.alchemyAlphaMax;
    if (!m.alchemyAlphaMax && treeOpen) chooseTree(false);
    byId("realm-requirement").hidden = open && !pending;
    byId("realm-rules").hidden = !open || pending;
    const automationNode = economy.hasTreeNode(m, "ss-2-13") ? "ss-2-13" :
      economy.hasTreeNode(m, "ss-1-2") ? "ss-1-2" : "ss-0";
    const disabled = economy.hasTreeNode(m, "ss-4-2") ? "Al35，Al25 至多生效 12 级" :
      economy.hasTreeNode(m, "ss-3-12") ? "Al25、Al35" : "Al22、Al35";
    byId("realm-al11-rule").textContent = m.treeRoot ? "禁用 " + disabled + "，Al11 按 " + automationNode + " 的效果生效" :
      "禁用 Al11、" + disabled;
    byId("realm-beta").hidden = !m.a7Earned;
    byId("realm-run-link").hidden = !m.inRealm;
    byId("realm-seal").hidden = open && !pending;
    byId("realm-glyph").hidden = !open || pending;
    portal.dataset.state = !open || pending ? "locked" : m.inRealm ? "active" : "open";
    const hint = !open ? (nanos >= AlchemyEconomy.realmUnlockCost ? "点击破除封印" : "封印中") :
      pending ? "封印正在破碎" : m.inRealm ? "退出秘境 · 当前 " + m.gamma + " γ · 本轮最高 " + m.realmRunPeak + " γ" : "点击进入秘境";
    if (byId("realm-action-hint").textContent !== hint) byId("realm-action-hint").textContent = hint;
    portal.setAttribute("aria-label", "炼金秘境 α，" + hint);
    portal.setAttribute("aria-disabled", String(pending || (!open && nanos < AlchemyEconomy.realmUnlockCost)));
    blockInput(pending ? m.realmOpensAt : 0);
    if (!open) byId("realm-receipt").hidden = true;
    for (const node of nodes) {
      const id = node.dataset.ss;
      const { requires, cost } = economy.treeNodes[id];
      const owned = economy.hasTreeNode(m, id);
      const available = economy.meetsTreePrerequisites(m, id);
      const visible = available || requires.every(parent => economy.meetsTreePrerequisites(m, parent));
      const state = owned ? "owned" : available ? "available" : "preview";
      node.hidden = !visible;
      node.dataset.state = state;
      node.setAttribute("aria-disabled", String(state !== "available" || cost === null || m.alchemyAlpha < cost));
      const link = links.get(id);
      if (link) {
        link.toggleAttribute("hidden", !visible);
        link.dataset.state = state;
      }
    }
    plane.classList.toggle("tree-complete", nodes.every(node => economy.hasTreeNode(m, node.dataset.ss)));
    if (treeTarget) describeNode(treeTarget);
  }
  function renderFactors(m, value) {
    [value, m.beta, m.gamma].forEach((amount, i) => renderResourceTotal(compactTotals[i], factorCount(amount)));
    if (m.alchemyAlphaMax) {
      if (!row.isConnected) resourceList.append(row);
      renderResourceTotal(row.querySelector(".resource-total"), "（" + factorCount(m.alchemyAlphaMax) + "）" + factorCount(m.alchemyAlpha));
    } else row.remove();
  }
  return { render, renderFactors, recenter };
}
