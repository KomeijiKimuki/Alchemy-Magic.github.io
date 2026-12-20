"use strict";

function createRealmUI() {
  const game = document.querySelector(".game");
  const ledger = byId("resource-ledger");
  const toggle = byId("ledger-toggle");
  const compact = byId("compact-resources");
  const compactTotals = [...compact.querySelectorAll("b")];
  const portal = byId("realm-portal");
  const betaPortal = byId("beta-portal");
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
    setText(entryPromptToggle.firstChild, m.a7Earned ? "隐藏 α、β 秘境入场提示" : "隐藏进入秘境提示");
    renderGatePrompt(portal, alphaEntryHint, "α");
    renderGatePrompt(betaPortal, betaEntryHint, "β");
  }
  function renderGatePrompt(gate, hint, symbol) {
    const hide = hideEntryPrompt && gate.dataset.state === "open";
    setHidden(hint, hide);
    hint.parentElement.classList.toggle("receipt-only", hide);
    const label = "炼金秘境 " + symbol;
    setAttr(gate, "aria-label", hide ? label : label + "，" + hint.textContent);
    setAttr(gate, "aria-describedby", hide ? hint.nextElementSibling.id : hint.parentElement.id);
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
  async function enterRealm(action, message) {
    if (!hideEntryPrompt && !window.confirm(message)) return;
    if (!await store.realmAction(action)) return;
    if (action === "enterBeta") byId("beta-receipt").textContent = "";
    else byId("realm-receipt").hidden = true;
    setView("magic");
  }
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
      if (factor.row.isConnected) factor.row.remove();
      return;
    }
    if (!factor.row.isConnected) resourceList.append(factor.row);
    if (peak !== factor.peak) {
      factor.peak = peak;
      const value = factorCount(peak);
      factor.record.classList.toggle("long-number", value.length > 7);
      renderResourceTotal(factor.record, "（" + value + "）");
    }
    if (balance !== factor.amount) {
      factor.amount = balance;
      const value = factorCount(balance);
      factor.balance.classList.toggle("long-number", value.length > 9);
      renderResourceTotal(factor.balance, value);
    }
  }
  let deltaOpen = false;
  function selectDelta(open) {
    deltaOpen = open;
    byId("normal-bands").hidden = open;
    byId("delta-panel").hidden = !open;
    byId("normal-upgrades").setAttribute("aria-pressed", String(!open));
    byId("delta-tab").setAttribute("aria-pressed", String(open));
    if (open) alignDeltaCards();
  }
  byId("normal-upgrades").onclick = () => selectDelta(false);
  byId("delta-tab").onclick = () => selectDelta(market.deltaSeen);
  byId("delta-reset").onclick = () => {
    if (window.confirm("返还已花费的 δ，移除全部 δ 升级，并重置资源？若在秘境中会先退出并结算本轮最高纪录。")) store.realmAction("resetDelta");
  };
  for (const button of document.querySelectorAll("[data-charge]")) button.onclick = () => store.realmAction("charge", button.dataset.charge);
  for (const button of document.querySelectorAll("[data-delta]")) button.onclick = () => store.realmAction("buyDelta", button.dataset.delta);
  betaPortal.onclick = async () => {
    if (market.inBetaRealm) {
      const earned = market.gamma;
      if (window.confirm("退出炼金秘境 β 并结算本轮？") && await store.realmAction("leaveBeta")) {
        byId("beta-receipt").textContent = "本轮获得 " + earned + " 炼金因子 β。";
      }
    } else await enterRealm("enterBeta", "进入炼金秘境 β？重置资源，保留 1 β 和成就奖励。");
  };
  let treeOpen = false, treeTarget, panX = 0, panY = 0, drag, suppressClick = false;
  let openingUntil = 0, openingTimer;

  function collapse(closed) {
    game.classList.toggle("ledger-closed", closed);
    ledger.hidden = closed;
    compact.hidden = !closed;
    if (closed && painted) renderCompact(market, factorCount(alpha), factorCount(market.beta), factorCount(market.gamma));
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
    if (!open && deltaOpen) alignDeltaCards();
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
    "En-1-4": ["进一步降低 γ 涨幅。", "进一步增强。", "达到最强。"],
    "En-1-5": ["Em-1-5 的 αmax 增益增强。", "进一步增强。", "达到最强。"],
    "En-1-6": ["强化 AL23 的效果和等级上限。", "进一步增强。", "达到最强。"],
    "En-1-7": ["Em-1-7 的折扣增强。", "进一步增强。", "达到最强。"],
    "En-2-1": ["Em-2-1 的 γ 价格折扣增强。", "进一步增强。", "大幅降低 γ 涨幅。"],
    "En-2-2": ["炼金 α 收益 ×6。", "炼金 α 收益 ×24。", "βmax 提升炼金 α 收益。"],
    "En-2-3": ["Em-2-3 的 αmax 增益增强。", "进一步增强。", "达到最强。"],
    "En-2-4": ["β 价格不再随持有的魔法因子 α 数量增长。", "α 秘境内资源不再衰减。", "根据本区已购升级数，收益随挂机时间缓慢递增。"],
    "En-2-5": ["AL11、AL12 在 α 秘境中的效果增强。", "进一步增强。", "达到最强。"],
    "En-2-6": ["α 秘境自动购买 γ。", "进入 α 秘境时保留曾达到的最高 γ。", "该效果作用于秘境外。"],
    "En-2-7": ["按历史最高炼金 α 的 1.5 倍生效。", "按 2 倍生效。", "按 3 倍生效。"],
    "En-3-1": ["升级给予的 β 数量 ×2。", "改为 ×3。", "γ 批量加成也作用于赠送的 β。"],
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
    const target = economy.enchantNodes[id];
    const active = economy.emTier(m, target);
    const [, region, step] = id.split("-");
    const prev = "En-" + region + "-" + (Number(step) - 1);
    const locked = step !== "1" && m.enchants[prev] !== 3;
    const effect = id === "En-2-2" && level >= 2
      ? "βmax 与 AL13 提升炼金 α 倍率，每分钟 +" + factorCount(economy.enchantedAlphaMultiplier(m)) + "。4 分钟后或超过下一层需求时放缓。" : info[Math.min(level, 2)];
    const lines = [`<strong>${id}　${level}/3</strong>　${level < 3 ? "下一级 · " : ""}${effect}`];
    if (locked) lines.push("需 " + prev + " 满级");
    else if (price !== null) lines.push(`消耗 ${price} 炼金 β　·　炼金 α 最高持有量 ≥ ${factorCount(economy.enchantPeak(m))}`);
    lines.push(`增购 ${id.replace("En","Em")} 激活${level ? "　" + active + "/" + level : ""}`);
    const html = lines.join("<br>");
    if (box.innerHTML !== html) box.innerHTML = html;
    box.hidden = false;
    enchantHover = id;
  }
  let enchantBuilt = false, lastChartKey;
  function ensureEnchantChart() { if (!enchantBuilt) { enchantBuilt = true; buildEnchantChart(); } }
  function selectEnchant(active) {
    if (!active) {
      enchantHover = null;
      byId("enchant-detail").hidden = true;
    }
    byId("enchant-progress").hidden = !active;
    byId("reset-beta-enchants").hidden = !active;
    enchantTree.hidden = !active;
    if (active) {
      ensureEnchantChart();
      // The chart is built lazily; refresh its node rings immediately so a
      // reload does not leave purchased nodes showing unlit rings.
      renderEnchants(market);
    }
    viewport.hidden = active;
    enchantTab.setAttribute("aria-pressed", String(active));
    byId("alpha-tree-tab").setAttribute("aria-pressed", String(!active));
    recenter();
  }
  enchantTab.onclick = () => selectEnchant(true);
  byId("alpha-tree-tab").onclick = () => selectEnchant(false);
  // The paths and their medallions share the same quadratic curves.
  const svgNS = "http://www.w3.org/2000/svg";
  function svg(parent, type, attrs = {}, value) {
    const item = document.createElementNS(svgNS, type);
    for (const [key, val] of Object.entries(attrs)) item.setAttribute(key, val);
    if (value !== undefined) item.textContent = value;
    parent.append(item);
    return item;
  }
  function buildEnchantChart() {
    const chart = svg(enchantTree, "svg", {"aria-label":"β 附魔星图",role:"group"});
    const defs = svg(chart,"defs");
    const spark = "M0 -10 Q1 -1 7 0 Q1 1 0 10 Q-1 1 -7 0 Q-1 -1 0 -10Z";
    const light = svg(defs,"radialGradient",{id:"en-light"});
    for (const [offset,opacity] of [[0,.88],[.4,.32],[1,0]])
      svg(light,"stop",{offset,"stop-color":"#ffcf82","stop-opacity":opacity});
    const dust = svg(defs,"pattern",{id:"en-dust",width:371,height:283,patternUnits:"userSpaceOnUse"});
    let seed = 447;
    const rand = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let i=0;i<54;i++) {
      const x=rand()*371, y=rand()*283;
      svg(dust,i<3?"path":"circle",{...(i<3?{d:spark,transform:"translate("+x+" "+y+") scale(.47)"}:{cx:x,cy:y,r:.4+rand()}),fill:"#fff2cb",opacity:.16+rand()*.48});
    }
    svg(chart,"rect",{width:"100%",height:"100%",fill:"url(#en-dust)"});
    const ornament = svg(chart,"g",{class:"en-engraving"});
    const lines = svg(chart,"g",{fill:"none"});
    const nodes = svg(chart,"g");
    const nucleus = svg(chart,"g",{class:"en-nucleus"});
    svg(nucleus,"circle",{r:94,fill:"url(#en-light)"});
    const dial = svg(nucleus,"g",{class:"en-dial",fill:"none",stroke:"#eac880"});
    for (const r of [40,45,54]) svg(dial,"circle",{r,"stroke-width":r===45?5:1,"stroke-dasharray":r===45?"1 4.89":"none"});
    for(let a=0;a<360;a+=45)svg(dial,"path",{transform:"rotate("+a+")",d:"M-8 -39 L0 -67 L8 -39 M0 -45 V-59",fill:"#382839"});
    svg(nucleus,"circle",{r:36,fill:"#201729",stroke:"#f5d297","stroke-width":2});
    svg(nucleus,"text",{y:14,"font-size":46,"font-style":"italic","text-anchor":"middle",fill:"#ffdf9e"},"β");

    const wings = ["秘境外","α 秘境","β 秘境"].map((name,i)=>{
      const region=i+1;
      const branch=svg(lines,"g",{class:"en-"+region});
      const caption=svg(branch,"text",{class:"en-caption","text-anchor":"middle"},"En-"+region+"  ·  "+name);
      const chain=[];
      for(let index=0;index<7;index++){
        const step=index+1,id="En-"+region+"-"+step;
        const line=svg(branch,"path",{class:"en-line"});
        if(index)enchantSegments.push({line,region,index:index-1});
        else line.dataset.lit="true";
        const jewel=svg(nodes,"g");
        const group=svg(jewel,"g",{class:"en-star en-"+region});
        svg(group,"circle",{r:22,fill:"#171425"});
        svg(group,"circle",{class:"en-halo",r:27});
        svg(group,"path",{class:"en-setting",d:"M0 -26 L11 -17 L19 -10 L26 0 L19 10 L11 17 L0 26 L-11 17 L-19 10 L-26 0 L-19 -10 L-11 -17Z M0 -30 L30 0 L0 30 L-30 0Z"});
        const ring=svg(group,"circle",{class:"en-ring",r:24});
        const coreStar=svg(group,"circle",{class:"en-core",r:13});
        const levelRings=[15,9,5].map(r=>svg(group,"circle",{class:r===5?"en-level-ring en-center":"en-level-ring",r}));
        svg(group,"path",{d:spark,class:"en-gem"});
        const label=svg(group,"text",{class:"en-label","text-anchor":"middle"},region+"-"+step);
        const box=svg(jewel,"foreignObject",{x:-30,y:-30,width:60,height:60});
        const button=document.createElement("button");
        button.className="en-node en-"+region;
        button.setAttribute("aria-label",id);
        button.onclick=()=>store.realmAction("enchant",id);
        const describe=()=>describeEnchant(id,market);
        const close=()=>{if(enchantHover===id){enchantHover=null;byId("enchant-detail").hidden=true;}};
        button.addEventListener("pointerenter",describe);
        button.addEventListener("focus",describe);
        button.addEventListener("pointerleave",event=>{if(event.pointerType!=="touch")close();});
        button.addEventListener("blur",close);
        box.append(button);
        enchantButtons.push({button,id,previous:step===1?null:"En-"+region+"-"+(step-1),group,coreStar,ring,levelRings});
        chain.push({line,jewel,label});
      }
      return {chain,caption,name,region,side:i-1};
    });
    let compact;
    function layout(){
      const width=enchantTree.clientWidth;
      if(!width || compact===(width<690))return;
      compact=width<690;
      const cx=compact?170:550, cy=compact?695:598;
      chart.setAttribute("viewBox","0 0 "+(2*cx)+" "+(cy+84));
      chart.classList.toggle("en-compact",compact);
      nucleus.setAttribute("transform","translate("+cx+" "+cy+")");
      ornament.replaceChildren();
      const arc=(parent,d,opacity=.6)=>svg(parent,"path",{d,opacity});
      const compass=svg(ornament,"g",{transform:"translate("+cx+" "+cy+")",stroke:"#dbb77e"});
      for(const r of (compact?[76,86]:[86,93,212,347,477,485]))
        svg(compass,"circle",{r,opacity:r===93 ? .6:.22,"stroke-dasharray":r===485?"2 8":"none"});
      if(!compact)for(const sign of [-1,1]){
        const side=svg(compass,"g",{transform:"scale("+sign+" 1)",stroke:sign<0?"#deb770":"#8acedd",opacity:.78});
        // Mirrored vanes, curved inwards to a shared focus.
        for(let n=0;n<6;n++){
          const a=0.16+n*.18, x=465*Math.sin(a), y=-465*Math.cos(a);
          arc(side,"M0 -42 Q"+(x*.9)+" -100 "+x+" "+y+" Q"+(x*.44)+" "+(y*.67)+" 0 -42",.27);
          svg(side,"path",{d:spark,fill:"currentColor",stroke:"none",transform:"translate("+x+" "+y+") scale(.8)"});
        }
        arc(side,"M0 -60 Q145 -298 0 -522 M0 -60 Q106 -295 0 -522",.42);
        arc(side,"M0 0 Q448 24 507 -364 Q462 -108 0 0 M0 0 Q328 103 445 -166",.55);
        arc(side,"M0 0 Q352 -81 447 -460 Q185 -459 0 0",.45);
        arc(side,"M90 0 H491 M462 -6 L478 0 L462 6 L446 0Z M90 7 H400",.48);
      }
      for(const {chain,caption,name,region,side} of wings){
        caption.textContent=compact?name:"En-"+region+" · "+name;
        const endX=cx+side*(compact?108:451),endY=compact?74:side?118:78;
        const dx=side*392,dy=side?-73:(endY-cy)/2;
        const point=t=>compact
          ? [endX + 40*side*t*(1-t), 570 + (endY-570)*t]
          : [cx+2*t*(1-t)*dx+t*t*(endX-cx),cy+2*t*(1-t)*dy+t*t*(endY-cy)];
        const first=side ? .15 : .21;
        const pos=i=>compact ? (i-1)/6 : i ? first+(i-1)*(1-first)/6 : 0;
        caption.setAttribute("x",endX);
        caption.setAttribute("y",endY-42);
        chain.forEach(({line,jewel,label},index)=>{
          const a=pos(index), b=pos(index+1);
          const [x,y]=point(b), [u,v]=point(a), [mx,my]=point((a+b)/2);
          line.setAttribute("d",compact && index===0
            ? "M"+cx+" "+cy+" Q"+x+" "+(cy-21)+" "+x+" "+y
            : "M"+u+" "+v+" Q"+(2*mx-(u+x)/2)+" "+(2*my-(v+y)/2)+" "+x+" "+y);
          jewel.setAttribute("transform","translate("+x+" "+y+")");
          label.setAttribute("x",compact?0:(side||1)*48);
          label.setAttribute("y",compact?46:side?14:6);
        });
      }
    }
    layout();
    if(typeof ResizeObserver==="function")new ResizeObserver(layout).observe(enchantTree);
    else window.addEventListener("resize",layout);
  }
  function renderEnchants(m) {
    setHidden(enchantTab, !m.alchemyBetaMax);
    if (enchantTab.hidden && !enchantTree.hidden) selectEnchant(false);
    if (enchantTab.hidden || enchantTree.hidden || !enchantBuilt) return;
    const chartKey = [m.peakAlchemyAlpha, m.alchemyBeta, m.alchemyBetaMax, m.alphaUpgradeDiscount,
      m.gammaExpansion, m.peakOutsideGamma, m.deltaUpgrades.join(), enchantSignature(m.enchants)].join("/");
    if (chartKey === lastChartKey) return;
    lastChartKey = chartKey;
    const peak = economy.enchantPeak(m);
    const need = peak !== null && m.peakAlchemyAlpha < peak;
    const bar = byId("enchant-progress");
    const status = peak === null ? "附魔已满" :
      "炼金 α 最高持有量　" + factorCount(m.peakAlchemyAlpha) + " / " + factorCount(peak) + "　·　不消耗";
    if (bar.textContent !== status) bar.textContent = status;
    setAttr(bar, "data-ready", String(!need));
    for(const {button,id,previous,group,coreStar,ring,levelRings} of enchantButtons) {
      const level=m.enchants?.[id] || 0;
      const locked=previous && Number(m.enchants?.[previous] || 0) < 3;
      const state = locked ? "locked" : level>0 ? "owned" : "open";
      const price = economy.enchantPrice(m, id);
      setAttr(group, "data-state", state);
      setAttr(coreStar, "r", level>0 ? "0" : state==="open" ? "13" : "9");
      setAttr(ring, "r", state==="open" ? "24" : "0");
      levelRings.forEach((nodeRing, index) => setAttr(nodeRing, "data-lit", String(index < level)));
      setAttr(button, "data-state", state);
      setAttr(button, "data-locked", String(Boolean(locked)));
      const ready = !locked && level<3 && !need && price !== null && m.alchemyBeta>=price;
      setAttr(group, "data-ready", String(ready));
      setAttr(button, "aria-disabled", String(!ready));
      const title = locked ? "需先把 "+previous+" 买到 3 级" : id+" · "+level+" / 3 级" + (price===null ? " · 已满级" : " · "+price+" 炼金因子 β");
      if (button.title !== title) button.title = title;
    }
    for (const {line,region,index} of enchantSegments) {
      setAttr(line, "data-lit", String(m.enchants?.["En-"+region+"-"+(index+1)] === 3));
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
      (owned ? "已购买" : "炼金因子 α ×" + cost + (market.alchemyAlpha < cost ? "（余额不足）" : "")) + " · " + text;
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
      const result = await store.realmAction("leave");
      if (result) {
        const earned = result.reward;
        const receipt = byId("realm-receipt");
        receipt.textContent = earned ? "本轮获得 " + factorCount(earned) + " 炼金因子 α。" : "已退出秘境。";
        receipt.hidden = false;
      }
    } else await enterRealm("enter", "进入炼金秘境 α？重置 α、β，γ 从 " + (economy.emTier(market, "alpha6") >= 2 ? market.alchemyAlphaMax : 0) + " 开始。");
  });

  function render(m, nanos) {
    const open = m.realmOpensAt > 0;
    const pending = open && Date.now() < m.realmOpensAt;
    setHidden(entryPromptToggle, !open || pending);
    const realmNav = byId("realm-nav");
    setHidden(realmNav, AlchemyEconomy.highestGamma(m) < AlchemyEconomy.a5GammaGoal);
    if (realmNav.hidden && returnArea === "realm") {
      if (activeView === "realm") setView("magic");
      else returnArea = "magic";
    }
    setHidden(byId("alchemy-tabs"), !m.alchemyAlphaMax);
    if (!m.alchemyAlphaMax && treeOpen) chooseTree(false);
    setHidden(byId("realm-requirement"), open && !pending);
    setHidden(byId("realm-rules"), !open || pending);
    const automationNode = economy.hasTreeNode(m, "ss-2-13") ? "ss-2-13" :
      economy.hasTreeNode(m, "ss-1-2") ? "ss-1-2" : "ss-0";
    const disabled = m.deltaUpgrades.includes("alpha6") ? (economy.hasTreeNode(m,"ss-3-12") ? "AL35" : "AL22、AL35") : economy.hasTreeNode(m, "ss-4-2") ? "AL35，AL25 至多生效 12 级" :
      economy.hasTreeNode(m, "ss-3-12") ? "AL25、AL35" : "AL22、AL35";
    setText(byId("realm-start"), economy.emTier(m,"alpha6") >= 2 ? "初始 γ " + factorCount(m.alchemyAlphaMax) : "γ 清零");
    setHidden(byId("alpha-decay"), economy.emTier(m,"alpha4") >= 2);
    setText(byId("realm-al11-rule"), m.treeRoot ? "禁用 " + disabled + "，AL11 按 " + automationNode + " 的效果生效" :
      "禁用 AL11、" + disabled);
    setHidden(byId("realm-beta"), !m.a7Earned);
    setDisabled(portal, m.inBetaRealm);
    setDisabled(betaPortal, m.inRealm);
    setAttr(betaPortal, "data-state", m.inBetaRealm ? "active" : "open");
    setText(betaEntryHint, m.inBetaRealm ? "退出秘境 · 当前 " + m.gamma + " γ · 本轮最高 " + m.realmRunPeak + " γ" :
      m.inRealm ? "先退出炼金秘境 α" : "点击进入秘境");
    setText(byId("beta-alpha-max-rule").lastChild, m.deltaUpgrades.includes("beta2") ? " 的效果已解禁。" : " 的效果已禁用。");
    setHidden(byId("beta-gamma-growth"), !m.a7Earned);
    renderEnchants(m);
    setText(byId("beta-exchange-rule"), (economy.continuousBeta({...m, inBetaRealm:true, inRealm:false}) ? "可通过 AL26 凝聚 β。" : m.deltaUpgrades.includes("beta6") ? "可购买 β。" : "禁用 α 兑换 β。") + (m.deltaUpgrades.includes("beta7") ? "AL12 弱化生效。" : "禁用 AL12。"));
    setText(byId("beta-al11-rule"), m.deltaUpgrades.includes("betaAutoAlpha") ? "AL11 的自动 α 收益弱化生效。" : "AL11 已禁用。");
    setHidden(byId("delta-tabs"), !m.deltaSeen);
    if (!m.deltaSeen && deltaOpen) selectDelta(false);
    if (!m.inRealm) setText(byId("realm-run-link"), "炼金秘境 β · 查看本轮");
    setHidden(byId("realm-run-link"), !m.inRealm && !m.inBetaRealm);
    setHidden(byId("realm-seal"), open && !pending);
    setHidden(byId("realm-glyph"), !open || pending);
    setAttr(portal, "data-state", !open || pending ? "locked" : m.inRealm ? "active" : "open");
    const hint = !open ? (nanos >= AlchemyEconomy.realmUnlockCost ? "点击破除封印" : "封印中") :
      pending ? "封印正在破碎" : m.inRealm ? "退出秘境 · 当前 " + m.gamma + " γ · 本轮最高 " + m.realmRunPeak + " γ" : "点击进入秘境";
    if (m.inRealm) renderReward(m, true);
    else setText(alphaEntryHint, hint);
    renderEntryHints(m);
    setAttr(portal, "aria-disabled", String(pending || (!open && nanos < AlchemyEconomy.realmUnlockCost)));
    blockInput(pending ? m.realmOpensAt : 0);
    if (!open) setHidden(byId("realm-receipt"), true);
    renderAlphaTree(m);
  }
  let lastTreeKey = "";
  function renderAlphaTree(m) {
    const key = [m.treeRoot, m.treeUpgrades.join(), m.alchemyAlpha].join("/");
    if (key === lastTreeKey) return;
    lastTreeKey = key;
    for (const node of nodes) {
      const id = node.dataset.ss;
      const { requires, cost } = economy.treeNodes[id];
      const owned = economy.hasTreeNode(m, id);
      const available = economy.meetsTreePrerequisites(m, id);
      const visible = available || requires.every(parent => economy.meetsTreePrerequisites(m, parent));
      const state = owned ? "owned" : available ? "available" : "preview";
      setHidden(node, !visible);
      setAttr(node, "data-state", state);
      setAttr(node, "aria-disabled", String(state !== "available" || cost === null || m.alchemyAlpha < cost));
      const link = links.get(id);
      if (link) {
        link.toggleAttribute("hidden", !visible);
        setAttr(link, "data-state", state);
      }
    }
    plane.classList.toggle("tree-complete", nodes.every(node => economy.hasTreeNode(m, node.dataset.ss)));
    if (treeTarget) describeNode(treeTarget);
  }
  const deltaTotal = deltaRow.querySelector(".resource-total");
  function renderCompact(m, alphaText, betaText, gammaText) {
    renderResourceTotal(compactTotals[0], alphaText);
    renderResourceTotal(compactTotals[1], betaText);
    renderResourceTotal(compactTotals[2], gammaText);
    setHidden(byId("compact-delta"), !m.deltaSeen);
    if (m.deltaSeen) renderResourceTotal(compactTotals[3], factorCount(m.delta));
  }
  function renderFactors(m, value, alphaText = factorCount(value), betaText = factorCount(m.beta), gammaText = factorCount(m.gamma)) {
    if (!compact.hidden) renderCompact(m, alphaText, betaText, gammaText);
    if (m.deltaSeen) {
      if (!deltaRow.isConnected) gammaRow.after(deltaRow);
      renderResourceTotal(deltaTotal, factorCount(m.delta));
    } else if (deltaRow.isConnected) deltaRow.remove();
    renderRecord(realmAlpha, m.alchemyAlphaMax, m.alchemyAlpha);
    renderRecord(realmBeta, m.alchemyBetaMax, m.alchemyBeta);
    if (realmBeta.row.isConnected && realmAlpha.row.isConnected && realmAlpha.row.nextElementSibling !== realmBeta.row)
      realmAlpha.row.after(realmBeta.row);
  }
  let lastSecond = -1;
  function renderReward(m, force = false) {
    const now = Date.now();
    const second = Math.floor(now / 1000);
    if (!force && second === lastSecond) return;
    lastSecond = second;
    const reward = factorCount(economy.alphaRealmReward(m,now));
    const hint = "退出秘境 · " + m.gamma + " γ · 炼金 α +" + reward;
    if (alphaEntryHint.textContent !== hint) alphaEntryHint.textContent = hint;
    const link = byId("realm-run-link");
    const label = "炼金秘境 α · 退出可得 " + reward + " 炼金 α";
    if (link.textContent !== label) link.textContent = label;
  }
  return { render, renderFactors, recenter, renderReward };
}
