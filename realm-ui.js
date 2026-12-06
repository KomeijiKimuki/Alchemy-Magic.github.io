"use strict";

function createRealmUI() {
  const game = document.querySelector(".game");
  const ledger = byId("resource-ledger");
  const toggle = byId("ledger-toggle");
  const compact = byId("compact-resources");
  const compactTotals = [...compact.querySelectorAll("b")];
  const portal = byId("realm-portal");
  const entryPromptToggle = byId("toggle-realm-entry-prompt");
  const alphaEntryHint = byId("realm-action-hint");
  const betaEntryHint = byId("beta-realm-hint");
  const shield = byId("unlock-shield");
  const viewport = byId("tree-viewport");
  const plane = byId("tree-plane");
  const treeDetail = byId("tree-detail");
  const nodes = [...plane.querySelectorAll(".tree-node")];
  const links = new Map([...plane.querySelectorAll("[data-link]")].map(link => [link.dataset.link, link]));
  const economy = AlchemyEconomy;
  const entryPromptKey = "alchemy-magic:hide-realm-entry-prompt";
  let hideEntryPrompt = false;
  try { hideEntryPrompt = localStorage.getItem(entryPromptKey) === "1"; }
  catch { /* The setting also works until reload without storage. */ }
  function renderEntryPromptPreference() {
    entryPromptToggle.setAttribute("aria-pressed", String(hideEntryPrompt));
    entryPromptToggle.lastElementChild.textContent = hideEntryPrompt ? " · 开" : " · 关";
  }
  function renderEntryHints(m) {
    alphaEntryHint.hidden = hideEntryPrompt && portal.dataset.state === "open";
    betaEntryHint.hidden = hideEntryPrompt && !m.inRealm && !m.inBetaRealm;
  }
  renderEntryPromptPreference();
  entryPromptToggle.addEventListener("click", () => {
    if (entryPromptToggle.hidden) return;
    hideEntryPrompt = !hideEntryPrompt;
    renderEntryPromptPreference();
    renderEntryHints(market);
    try { localStorage.setItem(entryPromptKey, hideEntryPrompt ? "1" : "0"); }
    catch { /* The current preference is already applied. */ }
  });
  window.addEventListener("storage", event => {
    if (event.key !== entryPromptKey && event.key !== null) return;
    hideEntryPrompt = event.newValue === "1";
    renderEntryPromptPreference();
    renderEntryHints(market);
  });
  const confirmEntry = message => hideEntryPrompt || window.confirm(message);
  function factorRow(symbol, label) {
    const item = gammaRow.cloneNode(true);
    item.className = "resource-row realm-resource";
    item.querySelector(".resource-icon").textContent = symbol;
    item.querySelector(".resource-name").textContent = label;
    item.title = label;
    return item;
  }
  const deltaRow = factorRow("δ", "魔法因子δ");
  deltaRow.classList.add("delta-resource");
  function realmRecord(symbol) {
    const row = factorRow(symbol, "炼金因子" + symbol);
    row.classList.add("realm-record");
    row.title = "括号内为最高纪录 " + symbol + "max，括号外为可用的炼金因子 " + symbol;
    const record = document.createElement("span");
    record.className = "realm-record-peak";
    const balance = document.createElement("span");
    balance.className = "realm-record-balance";
    row.querySelector(".resource-total").replaceChildren(record, balance);
    return { row, record, balance };
  }
  const realmAlpha = realmRecord("α");
  const realmBeta = realmRecord("β");
  function renderRecord(factor, peak, balance) {
    if (!peak) {
      factor.row.remove();
      return;
    }
    if (!factor.row.isConnected) resourceList.append(factor.row);
    renderResourceTotal(factor.record, "（" + factorCount(peak) + "）");
    renderResourceTotal(factor.balance, factorCount(balance));
  }
  let deltaOpen = false;
  function selectDelta(open) {
    deltaOpen = open;
    byId("normal-bands").hidden = open;
    byId("delta-panel").hidden = !open;
    byId("normal-upgrades").setAttribute("aria-pressed", String(!open));
    byId("delta-tab").setAttribute("aria-pressed", String(open));
  }
  byId("normal-upgrades").onclick = () => selectDelta(false);
  byId("delta-tab").onclick = () => selectDelta(market.deltaSeen);
  byId("delta-reset").onclick = () => {
    if (window.confirm("返还已花费的 δ，移除全部 δ 升级，并重置资源？若在秘境中会先退出并结算本轮最高纪录。")) store.realmAction("resetDelta");
  };
  for (const button of document.querySelectorAll("[data-charge]")) button.onclick = () => store.realmAction("charge", button.dataset.charge);
  for (const button of document.querySelectorAll("[data-delta]")) button.onclick = () => store.realmAction("buyDelta", button.dataset.delta);
  byId("beta-portal").onclick = async () => {
    if (market.inBetaRealm) {
      const earned = market.gamma;
      if (window.confirm("退出炼金秘境 β 并结算本轮？") && await store.realmAction("leaveBeta")) {
        byId("beta-receipt").textContent = "本轮获得 " + earned + " 炼金因子 β。";
      }
    } else if (confirmEntry("进入炼金秘境 β？重置资源，从 1 β 起步。δ、升级、成就保留量和最高纪录保留。") && await store.realmAction("enterBeta")) {
      byId("beta-receipt").textContent = "";
      setView("magic");
    }
  };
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

  function positionTree() { plane.style.transform = "translate(-50%, -50%) translate(" + panX + "px," + panY + "px)"; }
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
  const enchantTab = byId("enchant-tab");
  const enchantTree = byId("enchant-tree");
  const enchantButtons = [];
  const enchantSegments = [];
  const ENCHANT_INFO = {
    "En-1-1": ["AL16 的效果作用于所有区域。", "AL26 的效果作用于所有区域。", "AL36 的效果作用于所有区域。"],
    "En-1-2": ["Em-1-2 效果增强。", "Em-1-2 效果进一步增强。", "β 价格涨幅按总注能次数削弱。"],
    "En-1-3": ["Em-1-3 倍率阈值降为 80 万 β。", "再降为 55 万 β。", "降为 30 万 β。"],
    "En-1-4": ["Em-1-4 的 γ 价格软上限增强。", "进一步增强。", "达到最强。"],
    "En-1-5": ["Em-1-5 的 αmax 增益增强。", "进一步增强。", "达到最强。"],
    "En-1-6": ["强化 AL23 的效果和等级上限。", "进一步增强。", "达到最强。"],
    "En-1-7": ["Em-1-7 的折扣增强。", "进一步增强。", "达到最强。"],
    "En-2-1": ["Em-2-1 的 γ 价格折扣增强。", "进一步增强。", "达到最强，α 秘境可轻易获得大量 γ。"],
    "En-2-2": ["炼金因子 α 收益再 ×3。", "再 ×4。", "再 ×5。"],
    "En-2-3": ["Em-2-3 的 αmax 增益增强。", "进一步增强。", "达到最强。"],
    "En-2-4": ["β 价格不再随持有的魔法因子 α 数量增长。", "α 秘境内资源不再衰减。", "根据本区已购升级数，收益随挂机时间缓慢递增。"],
    "En-2-5": ["AL11、AL12 在 α 秘境中的效果增强。", "进一步增强。", "达到最强。"],
    "En-2-6": ["α 秘境自动购买 γ。", "进入 α 秘境时保留曾达到的最高 γ。", "该效果作用于秘境外。"],
    "En-2-7": ["按历史最高炼金 α 的 1.5 倍生效。", "按 2 倍生效。", "按 3 倍生效。"],
    "En-3-1": ["升级给予的 β 数量 ×2。", "改为 ×3。", "给予的 β 也能吃到 γ 的批量加成。"],
    "En-3-2": ["AL11 在 β 秘境按 5% 结算。", "按 10% 结算。", "按 20% 结算。"],
    "En-3-3": ["β 秘境 αmax 效果增强。", "进一步增强。", "达到最强。"],
    "En-3-4": ["升级给予的 β 数量 ×2。", "改为 ×3。", "改为按总持有 δ 数量 ×3 结算。"],
    "En-3-5": ["注能给予的 β 数量 ×1.5。", "改为 ×2。", "改为 ×3。"],
    "En-3-6": ["β 起价降低。", "起价进一步降低。", "β 价格增长的软上限延后。"],
    "En-3-7": ["β 秘境 AL12 效果基数略微提高。", "少许提高。", "提高。"],
  };
  let enchantHover = null;
  function describeEnchant(id, m) {
    const box = byId("enchant-detail");
    const level = Number(m.enchants?.[id] || 0);
    const price = economy.enchantPrice(m, id);
    const info = ENCHANT_INFO[id] || [];
    const lines = [];
    lines.push(`<strong>${id}</strong> <span>${level} / 3 级</span>`);
    if (level < 3) lines.push(`下一级效果：${info[level] || "待定"}`);
    else lines.push(`已满级：${info[2] || ""}`);
    if (level > 0) lines.push(`已解锁附魔：${info.slice(0, level).join(" / ")}`);
    lines.push("额外购买对应 Em 后生效 · 已激活 " + economy.emTier(m, economy.enchantNodes[id]) + " / 3 级");
    lines.push(price === null ? "已满级" : `价格：${price} 炼金因子 β`);
    if (level < 3 && +id.split("-")[2] > 1 && Number(m.enchants?.["En-"+id.split("-")[1]+"-"+(+id.split("-")[2]-1)] || 0) < 3) {
      lines.push(`需先把上一项买到 3 级。`);
    }
    box.innerHTML = lines.join("<br>");
    box.hidden = false;
    enchantHover = id;
  }
  let enchantBuilt = false;
  function ensureEnchantChart() { if (!enchantBuilt) { enchantBuilt = true; buildEnchantChart(); } }
  function selectEnchant(active) {
    if (active) {
      ensureEnchantChart();
      // The chart is built lazily; refresh its node rings immediately so a
      // reload does not leave purchased nodes showing unlit rings.
      try { if (market) renderEnchants(market); } catch { /* first paint */ }
    }
    enchantTree.hidden = !active;
    viewport.hidden = active;
    enchantTab.setAttribute("aria-pressed", String(active));
    byId("alpha-tree-tab").setAttribute("aria-pressed", String(!active));
    recenter();
  }
  enchantTab.onclick = () => selectEnchant(true);
  byId("alpha-tree-tab").onclick = () => selectEnchant(false);
  // Constellation: three star chains fan out from a shared β core.
  const svgNS = "http://www.w3.org/2000/svg";
  let chart = null;
  function buildEnchantChart() {
    chart = document.createElementNS(svgNS,"svg");
    chart.setAttribute("viewBox","0 0 1200 800");
    chart.setAttribute("aria-label","β 附魔星图");
    enchantTree.append(chart);
    const defs = document.createElementNS(svgNS,"defs");
    const radial = document.createElementNS(svgNS,"radialGradient");
    radial.setAttribute("id","en-core");
    for (const [offset,color,opacity] of [["0","#f0dcb0"],["0.45","#9d7f48"],["1","#2a2333"]]) {
      const stop = document.createElementNS(svgNS,"stop");
      stop.setAttribute("offset",offset); stop.setAttribute("stop-color",color);
      if (opacity) stop.setAttribute("stop-opacity",opacity);
      radial.append(stop);
    }
    const glow = document.createElementNS(svgNS,"filter");
    for (const [k,v] of Object.entries({id:"en-glow",x:"-80%",y:"-80%",width:"260%",height:"260%"})) glow.setAttribute(k,v);
    const blur = document.createElementNS(svgNS,"feGaussianBlur");
    blur.setAttribute("stdDeviation","3"); blur.setAttribute("result","b");
    const merge = document.createElementNS(svgNS,"feMerge");
    for (const input of ["b","SourceGraphic"]) { const node = document.createElementNS(svgNS,"feMergeNode"); node.setAttribute("in",input); merge.append(node); }
    glow.append(blur,merge); defs.append(radial,glow); chart.append(defs);

    let seed = 20261202;
    const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i=0;i<240;i++) {
      const dust = document.createElementNS(svgNS,"circle");
      dust.setAttribute("cx",(rand()*1200).toFixed(1)); dust.setAttribute("cy",(rand()*800).toFixed(1));
      dust.setAttribute("r",(rand()*1.3+0.3).toFixed(2)); dust.setAttribute("fill","#cfc6e6");
      dust.setAttribute("opacity",(rand()*0.45+0.12).toFixed(2));
      chart.append(dust);
    }

    const title = document.createElementNS(svgNS,"text");
    title.setAttribute("x","54"); title.setAttribute("y","66"); title.setAttribute("fill","#e8c98d");
    title.setAttribute("font-size","26"); title.setAttribute("letter-spacing","4");
    title.textContent = "β 附魔 · 星图";
    const legend = document.createElementNS(svgNS,"text");
    legend.setAttribute("x","1146"); legend.setAttribute("y","62"); legend.setAttribute("text-anchor","end");
    legend.setAttribute("font-size","13"); legend.setAttribute("fill","#a99cc0");
    const parts = [["En-1 局外","#eac880"],[" · ","#a99cc0"],["En-2 α秘境","#ec918e"],[" · ","#a99cc0"],["En-3 β秘境","#94cbd5"]];
    for (const [text,color] of parts) { const span = document.createElementNS(svgNS,"tspan"); span.setAttribute("fill",color); span.textContent = text; legend.append(span); }
    const note = document.createElementNS(svgNS,"text");
    note.setAttribute("x","1146"); note.setAttribute("y","84"); note.setAttribute("text-anchor","end");
    note.setAttribute("font-size","12"); note.setAttribute("fill","#8b81a6");
    note.textContent = "实心＝已附魔 · 呼吸环＝可购买 · 暗点＝未解锁";
    chart.append(title,legend,note);

    const core = [600, 712];
    const wing = [
      { region:1, tip:[238,214], c1:[470,600], c2:[300,420] },
      { region:2, tip:[600,132], c1:[600,560], c2:[600,330] },
      { region:3, tip:[962,214], c1:[730,600], c2:[900,420] },
    ];
    const bezier = (t,[x0,y0],[x1,y1],[x2,y2],[x3,y3]) => {
      const u = 1-t;
      return [u*u*u*x0+3*u*u*t*x1+3*u*t*t*x2+t*t*t*x3, u*u*u*y0+3*u*u*t*y1+3*u*t*t*y2+t*t*t*y3];
    };
    for (const {region,tip,c1,c2} of wing) {
      const points = Array.from({length:121},(_,i)=>bezier(i/120,core,c1,c2,tip));
      const arc = document.createElementNS(svgNS,"path");
      arc.setAttribute("class","en-line en-"+region);
      arc.setAttribute("d",points.map(([x,y],i)=>(i?"L":"M")+x.toFixed(1)+" "+y.toFixed(1)).join(" "));
      chart.append(arc);
      const stars = Array.from({length:7},(_,i)=>points[Math.round((0.16 + i*0.135)*120)]);
      for (let i=0;i<6;i++) {
        const line = document.createElementNS(svgNS,"line");
        line.setAttribute("class","en-line en-"+region);
        line.setAttribute("x1",stars[i][0]); line.setAttribute("y1",stars[i][1]);
        line.setAttribute("x2",stars[i+1][0]); line.setAttribute("y2",stars[i+1][1]);
        chart.append(line);
        enchantSegments.push({line,region,index:i});
      }
      stars.forEach(([x,y],index)=>{
        const step=index+1, id="En-"+region+"-"+step;
        const group = document.createElementNS(svgNS,"g");
        group.setAttribute("class","en-star en-"+region);
        const haloStar = document.createElementNS(svgNS,"circle");
        haloStar.setAttribute("class","en-halo"); haloStar.setAttribute("cx",x); haloStar.setAttribute("cy",y); haloStar.setAttribute("r","26");
        const ring = document.createElementNS(svgNS,"circle");
        ring.setAttribute("class","en-ring"); ring.setAttribute("cx",x); ring.setAttribute("cy",y); ring.setAttribute("r","0");
        const coreStar = document.createElementNS(svgNS,"circle");
        coreStar.setAttribute("class","en-core"); coreStar.setAttribute("cx",x); coreStar.setAttribute("cy",y); coreStar.setAttribute("r","13");
        const levelRings = [12.5, 7.5, 5].map(radius => {
          const nodeRing = document.createElementNS(svgNS,"circle");
          nodeRing.setAttribute("class",radius===5 ? "en-level-ring en-center" : "en-level-ring");
          nodeRing.setAttribute("cx",x); nodeRing.setAttribute("cy",y); nodeRing.setAttribute("r",radius);
          return nodeRing;
        });
        const label = document.createElementNS(svgNS,"text");
        label.setAttribute("class","en-label");
        label.setAttribute("x", region===3 ? x+30 : x-30);
        label.setAttribute("y", y+4);
        label.setAttribute("text-anchor", region===3 ? "start" : "end");
        label.textContent = region+"-"+step;
        group.append(haloStar,ring,...levelRings,coreStar,label);
        const box = document.createElementNS(svgNS,"foreignObject");
        box.setAttribute("x",(x-30).toFixed(1)); box.setAttribute("y",(y-30).toFixed(1));
        box.setAttribute("width","60"); box.setAttribute("height","60");
        const button = document.createElement("button");
        button.className="en-node en-"+region;
        button.setAttribute("aria-label", id);
        button.onclick=()=>store.realmAction("enchant",id);
        button.addEventListener("pointerenter", ()=>describeEnchant(id, market));
        button.addEventListener("focus", ()=>describeEnchant(id, market));
        button.addEventListener("pointerleave", ()=>{ if (enchantHover===id) { enchantHover = null; byId("enchant-detail").hidden = true; } });
        button.addEventListener("blur", ()=>{ if (enchantHover===id) { enchantHover = null; byId("enchant-detail").hidden = true; } });
        box.append(button);
        chart.append(group,box);
        enchantButtons.push({button,id,previous:step===1 ? null : "En-"+region+"-"+(step-1),group,coreStar,ring,levelRings});
      });
    }
    const halo = document.createElementNS(svgNS,"circle");
    halo.setAttribute("cx",core[0]); halo.setAttribute("cy",core[1]); halo.setAttribute("r","76");
    halo.setAttribute("fill","url(#en-core)"); halo.setAttribute("opacity",".38");
    const coreRing = document.createElementNS(svgNS,"circle");
    coreRing.setAttribute("cx",core[0]); coreRing.setAttribute("cy",core[1]); coreRing.setAttribute("r","36");
    coreRing.setAttribute("fill","#17121f"); coreRing.setAttribute("stroke","#d9b977"); coreRing.setAttribute("stroke-width","2");
    const betaMark = document.createElementNS(svgNS,"text");
    betaMark.setAttribute("x",core[0]); betaMark.setAttribute("y",core[1]+13);
    betaMark.setAttribute("text-anchor","middle"); betaMark.setAttribute("fill","#f2dfb4");
    betaMark.setAttribute("font-size","36"); betaMark.setAttribute("font-style","italic");
    betaMark.textContent="β";
    chart.append(halo,coreRing,betaMark);
  }
  function renderEnchants(m) {
    enchantTab.hidden = !m.alchemyBetaMax;
    if (enchantTab.hidden && !enchantTree.hidden) selectEnchant(false);
    if (enchantTab.hidden) return;
    for(const {button,id,previous,group,coreStar,ring,levelRings} of enchantButtons) {
      const level=m.enchants?.[id] || 0;
      const locked=previous && Number(m.enchants?.[previous] || 0) < 3;
      const state = locked ? "locked" : level>0 ? "owned" : "open";
      const price = economy.enchantPrice(m, id);
      group.dataset.state=state;
      coreStar.setAttribute("r", level>0 ? "0" : state==="open" ? "13" : "9");
      ring.setAttribute("r", state==="open" ? "24" : "0");
      levelRings.forEach((nodeRing, index) => { nodeRing.dataset.lit = String(index < level); });
      button.dataset.state=state;
      button.dataset.locked=Boolean(locked);
      button.setAttribute("aria-disabled",String(Boolean(locked || level>=3 || price===null || m.alchemyBeta<price)));
      button.title=locked ? "需先把 "+previous+" 买到 3 级" : id+" · "+level+" / 3 级" + (price===null ? " · 已满级" : " · "+price+" 炼金因子 β");
    }
    for (const {line,region,index} of enchantSegments) {
      line.dataset.lit = String(m.enchants?.["En-"+region+"-"+(index+1)] === 3);
    }
    if (enchantHover) describeEnchant(enchantHover, m);
  }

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
      const earned = economy.alphaRealmReward(market);
      if (await store.realmAction("leave")) {
        const receipt = byId("realm-receipt");
        receipt.textContent = earned ? "本轮获得 " + factorCount(earned) + " 炼金因子 α。" : "已退出秘境。";
        receipt.hidden = false;
      }
    } else if (confirmEntry("进入炼金秘境 α？当前 γ 将清零，α 和 β 按 γ 级重置，已购升级保留。")) {
      if (await store.realmAction("enter")) {
        byId("realm-receipt").hidden = true;
        setView("magic");
      }
    }
  });

  function render(m, nanos) {
    const open = m.realmOpensAt > 0;
    const pending = open && Date.now() < m.realmOpensAt;
    entryPromptToggle.hidden = !open || pending;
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
    const disabled = m.deltaUpgrades.includes("alpha6") ? (economy.hasTreeNode(m,"ss-3-12") ? "AL35" : "AL22、AL35") : economy.hasTreeNode(m, "ss-4-2") ? "AL35，AL25 至多生效 12 级" :
      economy.hasTreeNode(m, "ss-3-12") ? "AL25、AL35" : "AL22、AL35";
    byId("realm-al11-rule").textContent = m.treeRoot ? "禁用 " + disabled + "，AL11 按 " + automationNode + " 的效果生效" :
      "禁用 AL11、" + disabled;
    byId("realm-beta").hidden = !m.a7Earned;
    portal.disabled = m.inBetaRealm;
    byId("beta-portal").disabled = m.inRealm;
    byId("beta-portal").dataset.state = m.inBetaRealm ? "active" : "open";
    betaEntryHint.textContent = m.inBetaRealm ? "退出秘境 · 当前 " + m.gamma + " γ · 本轮最高 " + m.realmRunPeak + " γ" :
      m.inRealm ? "先退出炼金秘境 α" : "点击进入秘境";
    byId("beta-alpha-max-rule").lastChild.textContent = m.deltaUpgrades.includes("beta2") ? " 的效果已解禁。" : " 的效果已禁用。";
    byId("beta-gamma-growth").hidden = !m.a7Earned;
    renderEnchants(m);
    byId("beta-exchange-rule").textContent = (economy.continuousBeta({...m, inBetaRealm:true, inRealm:false}) ? "可通过 AL26 凝聚 β。" : m.deltaUpgrades.includes("beta6") ? "可购买 β。" : "禁用 α 兑换 β。") + (m.deltaUpgrades.includes("beta7") ? "AL12 弱化生效。" : "禁用 AL12。");
    byId("beta-al11-rule").textContent = m.deltaUpgrades.includes("betaAutoAlpha") ? "AL11 的自动 α 收益弱化生效。" : "AL11 已禁用。";
    byId("delta-tabs").hidden = !m.deltaSeen;
    if (!m.deltaSeen && deltaOpen) selectDelta(false);
    byId("realm-run-link").textContent = "炼金秘境 " + (m.inBetaRealm ? "β" : "α") + " · 查看本轮";
    byId("realm-run-link").hidden = !m.inRealm && !m.inBetaRealm;
    byId("realm-seal").hidden = open && !pending;
    byId("realm-glyph").hidden = !open || pending;
    portal.dataset.state = !open || pending ? "locked" : m.inRealm ? "active" : "open";
    const hint = !open ? (nanos >= AlchemyEconomy.realmUnlockCost ? "点击破除封印" : "封印中") :
      pending ? "封印正在破碎" : m.inRealm ? "退出秘境 · 当前 " + m.gamma + " γ · 本轮最高 " + m.realmRunPeak + " γ" : "点击进入秘境";
    if (alphaEntryHint.textContent !== hint) alphaEntryHint.textContent = hint;
    renderEntryHints(m);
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
    if (m.deltaSeen) {
      if (!deltaRow.isConnected) gammaRow.after(deltaRow);
      renderResourceTotal(deltaRow.querySelector(".resource-total"), factorCount(m.delta));
    } else deltaRow.remove();
    byId("compact-delta").hidden = !m.deltaSeen;
    renderResourceTotal(compactTotals[3], factorCount(m.delta));
    renderRecord(realmAlpha, m.alchemyAlphaMax, m.alchemyAlpha);
    renderRecord(realmBeta, m.alchemyBetaMax, m.alchemyBeta);
    if (realmBeta.row.isConnected && realmAlpha.row.isConnected && realmAlpha.row.nextElementSibling !== realmBeta.row)
      realmAlpha.row.after(realmBeta.row);
  }
  return { render, renderFactors, recenter };
}
