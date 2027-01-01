
var _macZ = 20;
var _macBootDone = false;
var _skyHitActive = false;
var MAC_VIEWS = {
  music: {el:"appView",   title:"아침 방송 음악 검열",   w:1080, h:650, ox:0,   oy:0},
  club:  {el:"clubView",  title:"방송반 정보",           w:940,  h:610, ox:24,  oy:18},
  board: {el:"boardView", title:"보드",                  w:920,  h:600, ox:-26, oy:26},
  files: {el:"filesView", title:"파일 저장",             w:940,  h:610, ox:20,  oy:-12},
  cal:      {el:"calView",      title:"캘린더",                w:920,  h:620, ox:-14, oy:-8},
  settings: {el:"settingsView", title:"설정",                  w:680,  h:600, ox:18,  oy:-10},
  school:   {el:"schoolDayView",title:"시간표·급식",            w:900,  h:620, ox:-8,  oy:6},
  admin:    {el:"adminView",    title:"관리자",                w:780,  h:600, ox:12,  oy:10}
};
var _macWins = {};
Object.keys(MAC_VIEWS).forEach(function(k){
  _macWins[k] = {open:false, min:false, max:false, placed:false, z:0};
});

/* 해/달 클릭 관리자 열기 비활성화 (바탕화면 숫자 키패드로 전환) */
window._macSetSkyHit = function(){
  var btn = document.getElementById("skyCelestialHit");
  _skyHitActive = false;
  if(btn) btn.hidden = true;
};

function _macNextZ(){ _macZ += 1; return _macZ; }
function macWinBringGbFront(){
  var gb = document.getElementById("gbMacWin");
  if(gb) gb.style.zIndex = String(_macNextZ());
}
function _macTopWin(){
  var bestId = null, bestZ = -1;
  Object.keys(MAC_VIEWS).forEach(function(k){
    var st = _macWins[k];
    var el = document.getElementById(MAC_VIEWS[k].el);
    if(st && st.open && !st.min && el && !el.hidden && st.z > bestZ){
      bestZ = st.z; bestId = k;
    }
  });
  return bestId;
}
function _macSyncChrome(){
  var topId = _macTopWin();
  Object.keys(MAC_VIEWS).forEach(function(k){
    var el = document.getElementById(MAC_VIEWS[k].el);
    if(el) el.classList.toggle("is-focused", k === topId);
  });
  var mb = document.getElementById("macMenuActiveApp");
  if(mb) mb.textContent = topId? MAC_VIEWS[topId].title : "바탕화면";
  if(topId){
    curView = topId;
    document.title = MAC_VIEWS[topId].title;
  }else{
    curView = "home";
    document.title = "아침 방송";
  }
  try{ if(typeof macDockSync==="function") macDockSync(); }catch(e){}
}
function _macPlaceCenter(id){
  var cfg = MAC_VIEWS[id], el = document.getElementById(cfg.el), st = _macWins[id];
  if(!el || !st || st.placed) return;
  st.placed = true;
  if(window.innerWidth <= 640) return;
  var vw = window.innerWidth, vh = window.innerHeight;
  var minTop = 36, bottomPad = 94;
  var availH = Math.max(300, vh - minTop - bottomPad);
  var w = Math.min(cfg.w, vw - 28);
  var h = Math.min(cfg.h, availH);
  var left = Math.round((vw - w) / 2 + cfg.ox);
  var top = Math.round(minTop + (availH - h) / 2 + cfg.oy);
  left = Math.max(12, Math.min(vw - w - 12, left));
  top = Math.max(minTop, Math.min(vh - bottomPad - h, top));
  el.style.width = w + "px";
  el.style.height = h + "px";
  el.style.left = left + "px";
  el.style.top = top + "px";
}
function _macRenderView(id){
  try{
    if(id==="home" && typeof renderHome==="function") renderHome();
    else if(id==="music"){ if(typeof render==="function") render(); if(typeof maybeGuide==="function") maybeGuide(); }
    else if(id==="club" && typeof clubTab==="function") clubTab(clubTabCur);
    else if(id==="board" && typeof boardTab==="function") boardTab(boardTabCur);
    else if(id==="files" && typeof filesTab==="function") filesTab(filesTabCur);
    else if(id==="cal" && typeof calRender==="function") calRender();
    else if(id==="settings" && typeof _macSyncSettingsUI==="function") _macSyncSettingsUI();
    else if(id==="school" && typeof renderSchoolDayApp==="function") renderSchoolDayApp();
    else if(id==="admin" && typeof admRender==="function") admRender();
  }catch(e){ console.error(e); }
}
function macWinFocus(id){
  var cfg = MAC_VIEWS[id]; if(!cfg) return;
  var el = document.getElementById(cfg.el), st = _macWins[id];
  if(!el || !st || !st.open || st.min) return;
  st.z = _macNextZ();
  el.style.zIndex = String(st.z);
  _macSyncChrome();
}
function macShowDesktop(){
  var hv = document.getElementById("homeView");
  if(hv) hv.hidden = false;
  Object.keys(MAC_VIEWS).forEach(function(k){
    var st = _macWins[k], el = document.getElementById(MAC_VIEWS[k].el);
    if(st && st.open && !st.min){
      st.min = true;
      if(el) el.hidden = true;
    }
  });
  var gb = document.getElementById("gbMacWin");
  if(gb && !gb.hidden){
    try{ if(typeof gbMacMinimize==="function") gbMacMinimize(); }catch(e){}
  }
  try{ if(typeof admRenderPwBox==="function") admRenderPwBox(); }catch(e){}
  try{ if(typeof renderHome==="function") renderHome(); }catch(e){}
  try{ history.replaceState(null, "", "#home"); }catch(e){}
  _macSyncChrome();
}
function macWinOpen(id, fromHash){
  if(id==="home"){ macShowDesktop(); return; }
  var cfg = MAC_VIEWS[id]; if(!cfg) return;
  if(id==="admin" && !admOK){ if(typeof admOpen==="function") admOpen(); return; }
  var el = document.getElementById(cfg.el), st = _macWins[id];
  if(!el || !st) return;
  var hv = document.getElementById("homeView");
  if(hv) hv.hidden = false;
  _macPlaceCenter(id);
  st.open = true;
  st.min = false;
  el.hidden = false;
  st.z = _macNextZ();
  el.style.zIndex = String(st.z);
  if(id!=="admin" && !fromHash){
    var want = id==="home"? "#home" : "#" + id;
    if(location.hash !== want) try{ history.replaceState(null, "", want); }catch(e){}
  }
  _macRenderView(id);
  _macSyncChrome();
}
function macWinMin(id){
  var cfg = MAC_VIEWS[id]; if(!cfg) return;
  var el = document.getElementById(cfg.el), st = _macWins[id];
  if(!el || !st || !st.open) return;
  st.min = true;
  el.hidden = true;
  if(id==="admin"){
    try{ if(typeof admRenderPwBox==="function") admRenderPwBox(); }catch(e){}
  }
  _macSyncChrome();
}
function macWinRestore(id){
  var cfg = MAC_VIEWS[id]; if(!cfg) return;
  var el = document.getElementById(cfg.el), st = _macWins[id];
  if(!el || !st || !st.open) return;
  st.min = false;
  el.hidden = false;
  st.z = _macNextZ();
  el.style.zIndex = String(st.z);
  if(id==="admin"){
    try{ if(typeof admRenderPwBox==="function") admRenderPwBox(); }catch(e){}
  }
  _macSyncChrome();
}
function macWinClose(id){
  var cfg = MAC_VIEWS[id]; if(!cfg) return;
  var el = document.getElementById(cfg.el), st = _macWins[id];
  if(!el || !st) return;
  if(id==="music"){ try{ flushAllMemos(); }catch(e){} try{ if(typeof scStopPlay==="function") scStopPlay(); }catch(e){} }
  if(id==="club"){ try{ ciFlush(); }catch(e){} try{ chFlush(); }catch(e){} }
  st.open = false;
  st.min = false;
  st.max = false;
  el.classList.remove("is-max");
  el.hidden = true;
  if(id==="admin"){
    admOK = false;
    admCurPw = "";
    try{ if(typeof admRenderPwBox==="function") admRenderPwBox(); }catch(e){}
    try{ if(typeof gbMacClose==="function") gbMacClose(); }catch(e){}
  }
  _macSyncChrome();
}
function macWinToggleMax(id){
  var cfg = MAC_VIEWS[id]; if(!cfg) return;
  var el = document.getElementById(cfg.el), st = _macWins[id];
  if(!el || !st) return;
  st.max = !st.max;
  el.classList.toggle("is-max", st.max);
  macWinFocus(id);
}

/* 드래그 & 리사이즈 & 포커스 바인딩 */
function _macSetupWindow(id){
  var cfg = MAC_VIEWS[id], el = document.getElementById(cfg.el);
  if(!el || el.dataset.macWinReady==="1") return;
  el.dataset.macWinReady = "1";
  el.classList.add("mac-win");
  el.hidden = true;

  var body = document.createElement("div");
  body.className = "mac-win-body";
  while(el.firstChild){ body.appendChild(el.firstChild); }

  var bar = document.createElement("div");
  bar.className = "mac-win-bar";
  var lights = document.createElement("div");
  lights.className = "mac-win-lights";
  var bClose = document.createElement("button");
  bClose.type = "button"; bClose.className = "mac-win-dot close"; bClose.title = "닫기"; bClose.setAttribute("aria-label", cfg.title + " 닫기");
  bClose.innerHTML = "<span>×</span>";
  bClose.onclick = function(e){ e.stopPropagation(); macWinClose(id); };
  var bMin = document.createElement("button");
  bMin.type = "button"; bMin.className = "mac-win-dot min"; bMin.title = "최소화"; bMin.setAttribute("aria-label", cfg.title + " 최소화");
  bMin.innerHTML = "<span>−</span>";
  bMin.onclick = function(e){ e.stopPropagation(); macWinMin(id); };
  var bMax = document.createElement("button");
  bMax.type = "button"; bMax.className = "mac-win-dot max"; bMax.title = "확대 / 복원"; bMax.setAttribute("aria-label", cfg.title + " 확대 또는 복원");
  bMax.innerHTML = "<span>+</span>";
  bMax.onclick = function(e){ e.stopPropagation(); macWinToggleMax(id); };
  lights.appendChild(bClose); lights.appendChild(bMin); lights.appendChild(bMax);

  var title = document.createElement("div");
  title.className = "mac-win-title";
  title.textContent = cfg.title;

  var spacer = document.createElement("div");
  spacer.className = "mac-win-spacer";

  bar.appendChild(lights); bar.appendChild(title); bar.appendChild(spacer);

  var rsz = document.createElement("div");
  rsz.className = "mac-win-resize";
  rsz.setAttribute("aria-hidden", "true");

  el.appendChild(bar);
  el.appendChild(body);
  el.appendChild(rsz);

  el.addEventListener("pointerdown", function(){ macWinFocus(id); });

  bar.addEventListener("dblclick", function(e){
    if(e.target.closest("button")) return;
    macWinToggleMax(id);
  });

  var drag = null;
  bar.addEventListener("pointerdown", function(e){
    if(e.button!==0 || e.target.closest("button") || _macWins[id].max || window.innerWidth<=640) return;
    macWinFocus(id);
    var r = el.getBoundingClientRect();
    drag = {pid:e.pointerId, sx:e.clientX, sy:e.clientY, ox:r.left, oy:r.top};
    try{ bar.setPointerCapture(e.pointerId); }catch(err){}
  });
  bar.addEventListener("pointermove", function(e){
    if(!drag || e.pointerId!==drag.pid) return;
    var nx = drag.ox + (e.clientX - drag.sx);
    var ny = drag.oy + (e.clientY - drag.sy);
    nx = Math.max(-el.offsetWidth + 140, Math.min(window.innerWidth - 100, nx));
    ny = Math.max(28, Math.min(window.innerHeight - 96, ny));
    el.style.left = Math.round(nx) + "px";
    el.style.top = Math.round(ny) + "px";
  });
  function endDrag(e){
    if(!drag || (e && e.pointerId!==drag.pid)) return;
    try{ bar.releasePointerCapture(drag.pid); }catch(err){}
    drag = null;
  }
  bar.addEventListener("pointerup", endDrag);
  bar.addEventListener("pointercancel", endDrag);

  var rz = null;
  rsz.addEventListener("pointerdown", function(e){
    if(e.button!==0 || _macWins[id].max || window.innerWidth<=640) return;
    e.stopPropagation();
    macWinFocus(id);
    var r = el.getBoundingClientRect();
    rz = {pid:e.pointerId, sx:e.clientX, sy:e.clientY, sw:r.width, sh:r.height, left:r.left, top:r.top};
    try{ rsz.setPointerCapture(e.pointerId); }catch(err){}
  });
  rsz.addEventListener("pointermove", function(e){
    if(!rz || e.pointerId!==rz.pid) return;
    var maxW = window.innerWidth - rz.left - 6;
    var maxH = window.innerHeight - rz.top - 86;
    var nw = Math.max(340, Math.min(maxW, rz.sw + (e.clientX - rz.sx)));
    var nh = Math.max(240, Math.min(maxH, rz.sh + (e.clientY - rz.sy)));
    el.style.width = Math.round(nw) + "px";
    el.style.height = Math.round(nh) + "px";
  });
  function endRz(e){
    if(!rz || (e && e.pointerId!==rz.pid)) return;
    try{ rsz.releasePointerCapture(rz.pid); }catch(err){}
    rz = null;
  }
  rsz.addEventListener("pointerup", endRz);
  rsz.addEventListener("pointercancel", endRz);
}

/* 기존 go() 함수를 다중 창 매니저와 자연스럽게 연결 */
var _origGo = go;
go = function(view, fromHash){
  if(view!=="home" && view!=="admin" && view!=="cal" && view!=="settings" && !featById(view)) view = "home";
  if(view==="admin" && !admOK){ if(typeof admOpen==="function") admOpen(); return; }
  if(view!=="music"){ try{ if(typeof scStopPlay==="function") scStopPlay(); }catch(e){} }
  if(curView==="music" && view!=="music"){ try{ if(typeof flushAllMemos==="function") flushAllMemos(); }catch(e){} }
  if(curView==="club" && view!=="club"){ try{ if(typeof ciFlush==="function") ciFlush(); }catch(e){} try{ if(typeof chFlush==="function") chFlush(); }catch(e){} }
  if(curView==="admin" && view!=="admin"){ admOK = false; admCurPw = ""; try{ if(typeof admRenderPwBox==="function") admRenderPwBox(); }catch(e){} }
  var hv = document.getElementById("homeView");
  if(hv) hv.hidden = false;
  if(!_macBootDone){
    _macBootDone = true;
    try{ if(typeof renderHome==="function") renderHome(); }catch(e){}
    var h = String(location.hash || "").replace(/^#/, "");
    if(view==="home" && (!h || h==="home")){
      _macSyncChrome();
      return;
    }
  }
  if(view==="home"){
    macShowDesktop();
    return;
  }
  macWinOpen(view, fromHash);
};

/* 사이트 차단 빌더 창 클릭 시에도 창 z-index 통합 정렬 */
(function(){
  var gb = document.getElementById("gbMacWin");
  if(gb) gb.addEventListener("pointerdown", macWinBringGbFront);
})();

/* 메뉴바 실시간 시계 */
function _macUpdateClock(){
  var el = document.getElementById("macMenuClock");
  if(!el) return;
  var d = new Date();
  var wds = ["일","월","화","수","목","금","토"];
  var hh = d.getHours(), ap = hh < 12 ? "오전" : "오후";
  var h12 = hh % 12 || 12;
  var mm = String(d.getMinutes()).padStart(2, "0");
  el.textContent = (d.getMonth() + 1) + "월 " + d.getDate() + "일 (" + wds[d.getDay()] + ") " + ap + " " + h12 + ":" + mm;
}

/* ===== macOS 바탕화면 위젯 격자(칸) 배치 편집기 (칸 스냅 이동 · 1:1/2:1/1:2 비율 확장 · 자유 확장 · 겹침 자동 정리 · 숨김/복원) ===== */
var MAC_WG_KEY = "macDesktop.widgets.grid.v3";
var MAC_WG_META = {
  homeSummary:      {label:"오늘 요약",     defSize:"2x1"},
  homeStat:         {label:"백업·보관함",   defSize:"1x1"},
  homeStorageBreak: {label:"저장 용량",     defSize:"1x1"},
  homeNotice:       {label:"고정 공지",     defSize:"2x1"},
  homeQueue:        {label:"오늘 편성",     defSize:"2x1"},
  homeMeal:         {label:"오늘 급식",    defSize:"1x1"},
  homeTimetable:    {label:"오늘 시간표",   defSize:"2x1"}
};
var _macWgEditing = false;

function _macWgNormSize(size){
  return (size==="1x1" || size==="2x1" || size==="1x2" || size==="free")? size : null;
}
function _macWgBaseSpan(size){
  if(size==="2x1") return {w:2, h:1};
  if(size==="1x2") return {w:1, h:2};
  return {w:1, h:1};
}
function _macWgSpan(size, spanW, spanH, g, maxW, maxH){
  var base = _macWgBaseSpan(size);
  var limW = Math.max(1, (typeof maxW==="number")? maxW : (g? g.cols : 99));
  var limH = Math.max(1, (typeof maxH==="number")? maxH : (g? g.rows : 99));
  var rawW = Number(spanW), rawH = Number(spanH);
  if(size==="free"){
    var fw = (rawW > 0)? Math.round(rawW) : base.w;
    var fh = (rawH > 0)? Math.round(rawH) : base.h;
    return {w: Math.max(1, Math.min(limW, fw)), h: Math.max(1, Math.min(limH, fh))};
  }
  if(limW < base.w || limH < base.h){
    return {w: Math.min(base.w, limW), h: Math.min(base.h, limH)};
  }
  var maxK = Math.max(1, Math.min(Math.floor(limW / base.w), Math.floor(limH / base.h)));
  var wVal = (rawW > 0)? rawW : base.w;
  var hVal = (rawH > 0)? rawH : base.h;
  /* (base.w, base.h) 비율 직선으로 투영해 선택한 비율 그대로 확장/축소 */
  var k = (wVal * base.w + hVal * base.h) / (base.w * base.w + base.h * base.h);
  k = Math.max(1, Math.min(maxK, Math.round(k)));
  return {w: base.w * k, h: base.h * k};
}
function _macWgGridMetrics(){
  var vw = window.innerWidth || 1280, vh = window.innerHeight || 720;
  var gap = Math.max(8, Math.min(16, Math.round(Math.min(vw, vh) * 0.014)));
  var sideMargin = Math.max(12, Math.min(28, Math.round(vw * 0.02)));
  var topMin = 40, bottomReserve = 92;
  var availW = Math.max(220, vw - sideMargin * 2);
  var availH = Math.max(220, vh - topMin - bottomReserve);
  var cell = Math.round(Math.min(168, Math.max(96, Math.min(availW / 6, availH / 4.2))));
  var cols = Math.max(2, Math.floor((availW + gap) / (cell + gap)));
  var rows = Math.max(2, Math.floor((availH + gap) / (cell + gap)));
  if(cols * cell + (cols - 1) * gap > availW){
    cell = Math.max(72, Math.floor((availW - (cols - 1) * gap) / cols));
  }
  if(rows * cell + (rows - 1) * gap > availH){
    cell = Math.max(72, Math.floor((availH - (rows - 1) * gap) / rows));
  }
  cols = Math.max(2, Math.floor((availW + gap) / (cell + gap)));
  rows = Math.max(2, Math.floor((availH + gap) / (cell + gap)));
  var gridW = cols * cell + (cols - 1) * gap;
  var gridH = rows * cell + (rows - 1) * gap;
  var left = Math.max(sideMargin, Math.round((vw - gridW) / 2));
  var top = Math.max(topMin, topMin + Math.round((availH - gridH) / 2));
  return {cols:cols, rows:rows, cell:cell, gap:gap, left:left, top:top};
}
function _macWgRect(col, row, size, g, spanW, spanH){
  g = g || _macWgGridMetrics();
  var sp = _macWgSpan(size, spanW, spanH, g, g.cols, g.rows);
  var c = Math.max(0, Math.min(g.cols - sp.w, Math.round(Number(col) || 0)));
  var r = Math.max(0, Math.min(g.rows - sp.h, Math.round(Number(row) || 0)));
  return {
    col: c, row: r, spanW: sp.w, spanH: sp.h,
    x: g.left + c * (g.cell + g.gap),
    y: g.top + r * (g.cell + g.gap),
    w: sp.w * g.cell + (sp.w - 1) * g.gap,
    h: sp.h * g.cell + (sp.h - 1) * g.gap
  };
}
function _macWgOverlaps(a, b){
  return a.col < b.col + b.spanW && a.col + a.spanW > b.col &&
         a.row < b.row + b.spanH && a.row + a.spanH > b.row;
}
function _macWgFindSlot(items, ignoreId, size, spanW, spanH, prefCol, prefRow, g){
  g = g || _macWgGridMetrics();
  var sp = _macWgSpan(size, spanW, spanH, g, g.cols, g.rows);
  var cands = [];
  for(var r = 0; r <= g.rows - sp.h; r++){
    for(var c = 0; c <= g.cols - sp.w; c++){
      var dist = Math.abs(c - prefCol) + Math.abs(r - prefRow);
      cands.push({c:c, r:r, dist:dist});
    }
  }
  cands.sort(function(a, b){
    if(a.dist !== b.dist) return a.dist - b.dist;
    if(a.r !== b.r) return b.r - a.r;
    return a.c - b.c;
  });
  var others = [];
  Object.keys(items).forEach(function(k){
    if(k === ignoreId) return;
    var o = items[k];
    if(!o || o.hidden) return;
    others.push(_macWgRect(o.col, o.row, o.size, g, o.spanW, o.spanH));
  });
  for(var i = 0; i < cands.length; i++){
    var cand = {col:cands[i].c, row:cands[i].r, spanW:sp.w, spanH:sp.h};
    var hit = others.some(function(o){ return _macWgOverlaps(cand, o); });
    if(!hit) return {col:cand.col, row:cand.row};
  }
  return {
    col: Math.max(0, Math.min(g.cols - sp.w, Math.round(prefCol) || 0)),
    row: Math.max(0, Math.min(g.rows - sp.h, Math.round(prefRow) || 0))
  };
}
function _macWgResolveAll(cfg, anchorId, g){
  g = g || _macWgGridMetrics();
  var placed = {};
  var order = Object.keys(MAC_WG_META);
  if(anchorId && order.indexOf(anchorId) >= 0){
    order = [anchorId].concat(order.filter(function(k){ return k !== anchorId; }));
  }
  order.forEach(function(id){
    var defSize = MAC_WG_META[id].defSize;
    var defBase = _macWgBaseSpan(defSize);
    var raw = cfg.items[id] || {col:0, row:0, size:defSize, spanW:defBase.w, spanH:defBase.h, hidden:false};
    var size = _macWgNormSize(raw.size) || defSize;
    var rect = _macWgRect(raw.col, raw.row, size, g, raw.spanW, raw.spanH);
    if(raw.hidden){
      placed[id] = {col:rect.col, row:rect.row, size:size, spanW:rect.spanW, spanH:rect.spanH, hidden:true};
      return;
    }
    var collides = Object.keys(placed).some(function(pk){
      var p = placed[pk];
      if(p.hidden) return false;
      return _macWgOverlaps(rect, _macWgRect(p.col, p.row, p.size, g, p.spanW, p.spanH));
    });
    if(collides){
      var slot = _macWgFindSlot(placed, id, size, rect.spanW, rect.spanH, rect.col, rect.row, g);
      placed[id] = {col:slot.col, row:slot.row, size:size, spanW:rect.spanW, spanH:rect.spanH, hidden:false};
    }else{
      placed[id] = {col:rect.col, row:rect.row, size:size, spanW:rect.spanW, spanH:rect.spanH, hidden:false};
    }
  });
  return {items: placed};
}
function _macWgDefault(){
  var g = _macWgGridMetrics();
  var bottomRow = Math.max(0, g.rows - 1);
  var placed = {};
  Object.keys(MAC_WG_META).forEach(function(id){
    var size = MAC_WG_META[id].defSize;
    var base = _macWgBaseSpan(size);
    var sp = _macWgSpan(size, base.w, base.h, g, g.cols, g.rows);
    var slot = _macWgFindSlot(placed, id, size, sp.w, sp.h, 0, bottomRow, g);
    placed[id] = {col:slot.col, row:slot.row, size:size, spanW:sp.w, spanH:sp.h, hidden:false};
  });
  return {items: placed};
}
function _macWgLoad(){
  var g = _macWgGridMetrics();
  var def = _macWgDefault();
  try{
    var raw = localStorage.getItem(MAC_WG_KEY);
    if(!raw) return def;
    var o = JSON.parse(raw);
    if(!o || typeof o!=="object" || !o.items) return def;
    Object.keys(MAC_WG_META).forEach(function(k){
      var it = o.items[k];
      if(it && typeof it==="object"){
        var size = _macWgNormSize(it.size) || MAC_WG_META[k].defSize;
        var rect = _macWgRect(it.col, it.row, size, g, it.spanW, it.spanH);
        def.items[k] = {col:rect.col, row:rect.row, size:size, spanW:rect.spanW, spanH:rect.spanH, hidden:!!it.hidden};
      }
    });
    return _macWgResolveAll(def, null, g);
  }catch(e){
    return def;
  }
}
var _macWgCfg = _macWgLoad();
function _macWgSave(){
  try{ localStorage.setItem(MAC_WG_KEY, JSON.stringify(_macWgCfg)); }catch(e){ console.warn("저장 실패", e); }
}
function _macWgApplyOne(id, g){
  g = g || _macWgGridMetrics();
  var el = document.getElementById(id), it = _macWgCfg.items[id];
  if(!el || !it) return;
  var rect = _macWgRect(it.col, it.row, it.size, g, it.spanW, it.spanH);
  it.col = rect.col;
  it.row = rect.row;
  it.spanW = rect.spanW;
  it.spanH = rect.spanH;
  el.style.left = rect.x + "px";
  el.style.top = rect.y + "px";
  el.style.width = rect.w + "px";
  el.style.height = rect.h + "px";
  if(it.hidden) el.setAttribute("data-whidden", "1");
  else el.removeAttribute("data-whidden");
  if(id==="homeSummary"){
    if(rect.w < 240) el.setAttribute("data-wnarrow", "1");
    else el.removeAttribute("data-wnarrow");
  }
}
function _macWgApply(){
  var g = _macWgGridMetrics();
  _macWgCfg = _macWgResolveAll(_macWgCfg, null, g);
  Object.keys(MAC_WG_META).forEach(function(id){ _macWgApplyOne(id, g); });
  if(_macWgEditing) _macWgRenderEditor();
}
function _macWgSetPreset(id, size){
  var g = _macWgGridMetrics();
  var it = _macWgCfg.items[id]; if(!it) return;
  var norm = _macWgNormSize(size) || "1x1";
  if(norm==="free"){
    /* 자유 모드 전환 시 현재 칸 크기를 유지한 채 비율 제한만 해제 */
    var cur = _macWgRect(it.col, it.row, it.size, g, it.spanW, it.spanH);
    it.size = "free";
    it.spanW = cur.spanW;
    it.spanH = cur.spanH;
  }else{
    /* 비율 선택 시 해당 비율의 기본 칸 크기로 맞추고, 모서리 드래그 시 이 비율로 확장 */
    var base = _macWgBaseSpan(norm);
    var sp = _macWgSpan(norm, base.w, base.h, g, g.cols, g.rows);
    it.size = norm;
    it.spanW = sp.w;
    it.spanH = sp.h;
  }
  var rect = _macWgRect(it.col, it.row, it.size, g, it.spanW, it.spanH);
  it.col = rect.col;
  it.row = rect.row;
  it.spanW = rect.spanW;
  it.spanH = rect.spanH;
  _macWgCfg = _macWgResolveAll(_macWgCfg, id, g);
  _macWgSave();
  _macWgApply();
}
function _macWgHide(id){
  if(!_macWgCfg.items[id]) return;
  _macWgCfg.items[id].hidden = true;
  _macWgSave();
  _macWgApply();
}
function _macWgShow(id){
  var g = _macWgGridMetrics();
  var it = _macWgCfg.items[id]; if(!it) return;
  it.hidden = false;
  _macWgCfg = _macWgResolveAll(_macWgCfg, id, g);
  _macWgSave();
  _macWgApply();
}
function _macWgReset(){
  _macWgCfg = _macWgDefault();
  _macWgSave();
  _macWgApply();
}
function _macWgIsPresent(id){
  var el = document.getElementById(id);
  if(!el || el.hidden) return false;
  if(id==="homeNotice" || id==="homeStorageBreak" || id==="homeStat"){
    return el.children.length > 0;
  }
  return true;
}
function _macWgRenderToolbar(){
  var tb = document.getElementById("macWgToolbar");
  if(!tb) return;
  tb.innerHTML = "";

  var tipLbl = document.createElement("span");
  tipLbl.className = "mac-wg-tb-lbl";
  tipLbl.textContent = "드래그로 칸 이동 · 모서리를 끌어 확장 (비율 고정 / 자유)";
  tb.appendChild(tipLbl);

  var hiddenList = Object.keys(MAC_WG_META).filter(function(k){ return _macWgCfg.items[k] && _macWgCfg.items[k].hidden; });
  if(hiddenList.length){
    var sep1 = document.createElement("span"); sep1.className = "mac-wg-tb-sep";
    tb.appendChild(sep1);
    var addG = document.createElement("span"); addG.className = "mac-wg-tb-group";
    hiddenList.forEach(function(k){
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = "+ " + MAC_WG_META[k].label;
      b.onclick = function(){ _macWgShow(k); };
      addG.appendChild(b);
    });
    tb.appendChild(addG);
  }

  var sep2 = document.createElement("span"); sep2.className = "mac-wg-tb-sep";
  tb.appendChild(sep2);

  var rst = document.createElement("button");
  rst.type = "button";
  rst.textContent = "기본값";
  rst.onclick = _macWgReset;
  tb.appendChild(rst);

  var done = document.createElement("button");
  done.type = "button";
  done.className = "done";
  done.textContent = "완료";
  done.onclick = function(){ macToggleWidgetEdit(false); };
  tb.appendChild(done);
}
function _macWgRenderOverlay(){
  var ov = document.getElementById("macWgOverlay");
  if(!ov) return;
  ov.innerHTML = "";
  if(!_macWgEditing) return;

  var g = _macWgGridMetrics();

  /* 전체 격자 칸 표시 */
  for(var rr = 0; rr < g.rows; rr++){
    for(var cc = 0; cc < g.cols; cc++){
      var slot = document.createElement("div");
      slot.className = "mac-wg-slot";
      slot.style.left = (g.left + cc * (g.cell + g.gap)) + "px";
      slot.style.top = (g.top + rr * (g.cell + g.gap)) + "px";
      slot.style.width = g.cell + "px";
      slot.style.height = g.cell + "px";
      ov.appendChild(slot);
    }
  }

  /* 드래그/확장 시 스냅될 목표 칸 하이라이트 */
  var preview = document.createElement("div");
  preview.className = "mac-wg-drop-preview";
  preview.hidden = true;
  ov.appendChild(preview);

  function showPreview(r){
    preview.style.left = r.x + "px";
    preview.style.top = r.y + "px";
    preview.style.width = r.w + "px";
    preview.style.height = r.h + "px";
    preview.hidden = false;
  }

  Object.keys(MAC_WG_META).forEach(function(id){
    var it = _macWgCfg.items[id];
    if(!it || it.hidden || !_macWgIsPresent(id)) return;
    var el = document.getElementById(id);
    if(!el) return;

    var rect = _macWgRect(it.col, it.row, it.size, g, it.spanW, it.spanH);

    var card = document.createElement("div");
    card.className = "mac-wg-ctrl" + (it.size==="free"? " is-free" : "");
    card.style.left = rect.x + "px";
    card.style.top = rect.y + "px";
    card.style.width = rect.w + "px";
    card.style.height = rect.h + "px";

    var hideBtn = document.createElement("button");
    hideBtn.type = "button";
    hideBtn.className = "mac-wg-ctrl-hide";
    hideBtn.textContent = "×";
    hideBtn.title = "위젯 숨기기";
    hideBtn.onclick = function(e){ e.stopPropagation(); _macWgHide(id); };
    card.appendChild(hideBtn);

    var name = document.createElement("div");
    name.className = "mac-wg-ctrl-name";
    name.textContent = MAC_WG_META[id].label;
    card.appendChild(name);

    var dim = document.createElement("div");
    dim.className = "mac-wg-ctrl-dim";
    function updateDim(r){
      dim.textContent = (r.col + 1) + "열 · " + (r.row + 1) + "행 · " + r.spanW + "×" + r.spanH;
    }
    updateDim(rect);
    card.appendChild(dim);

    var sizesRow = document.createElement("div");
    sizesRow.className = "mac-wg-ctrl-row";
    [["1x1","1:1"],["2x1","2:1"],["1x2","1:2"],["free","자유"]].forEach(function(s){
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = s[1];
      if(it.size === s[0]) b.className = "is-on";
      b.onclick = function(e){ e.stopPropagation(); _macWgSetPreset(id, s[0]); };
      sizesRow.appendChild(b);
    });
    card.appendChild(sizesRow);

    /* 오른쪽 아래 모서리 핸들: 자유면 비율 무시 확장, 비율 선택 시 해당 비율로 확장 */
    var rsz = document.createElement("div");
    rsz.className = "mac-wg-ctrl-rsz";
    rsz.title = (it.size==="free")
      ? "드래그해 비율 상관없이 칸 크기 확장"
      : ("드래그해 " + (it.size==="2x1"? "2:1" : it.size==="1x2"? "1:2" : "1:1") + " 비율로 칸 크기 확장");
    card.appendChild(rsz);

    /* 칸 스냅 드래그 이동 */
    var drag = null;
    card.addEventListener("pointerdown", function(e){
      if(e.button!==0 || e.target.closest("button") || e.target.closest(".mac-wg-ctrl-rsz")) return;
      var cur = _macWgRect(it.col, it.row, it.size, g, it.spanW, it.spanH);
      drag = {pid:e.pointerId, sx:e.clientX, sy:e.clientY, ox:cur.x, oy:cur.y, tCol:cur.col, tRow:cur.row};
      try{ card.setPointerCapture(e.pointerId); }catch(err){}
      showPreview(cur);
    });
    card.addEventListener("pointermove", function(e){
      if(!drag || e.pointerId!==drag.pid) return;
      var nx = drag.ox + (e.clientX - drag.sx);
      var ny = drag.oy + (e.clientY - drag.sy);
      card.style.left = Math.round(nx) + "px";
      card.style.top = Math.round(ny) + "px";
      var step = g.cell + g.gap;
      var snapCol = Math.round((nx - g.left) / step);
      var snapRow = Math.round((ny - g.top) / step);
      var snapRect = _macWgRect(snapCol, snapRow, it.size, g, it.spanW, it.spanH);
      drag.tCol = snapRect.col;
      drag.tRow = snapRect.row;
      showPreview(snapRect);
      updateDim(snapRect);
    });
    function endDrag(e){
      if(!drag || (e && e.pointerId!==drag.pid)) return;
      try{ card.releasePointerCapture(drag.pid); }catch(err){}
      var tCol = drag.tCol, tRow = drag.tRow;
      drag = null;
      preview.hidden = true;
      it.col = tCol;
      it.row = tRow;
      _macWgCfg = _macWgResolveAll(_macWgCfg, id, g);
      _macWgSave();
      _macWgApply();
    }
    card.addEventListener("pointerup", endDrag);
    card.addEventListener("pointercancel", endDrag);

    /* 비율 고정 / 자유 칸 확장 드래그 */
    var rdrag = null;
    rsz.addEventListener("pointerdown", function(e){
      if(e.button!==0) return;
      e.stopPropagation();
      var cur = _macWgRect(it.col, it.row, it.size, g, it.spanW, it.spanH);
      rdrag = {
        pid: e.pointerId,
        sx: e.clientX,
        sy: e.clientY,
        ow: cur.w,
        oh: cur.h,
        col: cur.col,
        row: cur.row,
        tSpanW: cur.spanW,
        tSpanH: cur.spanH
      };
      try{ rsz.setPointerCapture(e.pointerId); }catch(err){}
      showPreview(cur);
    });
    rsz.addEventListener("pointermove", function(e){
      if(!rdrag || e.pointerId!==rdrag.pid) return;
      e.stopPropagation();
      var step = g.cell + g.gap;
      var nw = Math.max(g.cell, rdrag.ow + (e.clientX - rdrag.sx));
      var nh = Math.max(g.cell, rdrag.oh + (e.clientY - rdrag.sy));
      var maxSpanW = Math.max(1, g.cols - rdrag.col);
      var maxSpanH = Math.max(1, g.rows - rdrag.row);
      var rawSpanW = (nw + g.gap) / step;
      var rawSpanH = (nh + g.gap) / step;
      var sp = _macWgSpan(it.size, rawSpanW, rawSpanH, g, maxSpanW, maxSpanH);
      var snapRect = _macWgRect(rdrag.col, rdrag.row, it.size, g, sp.w, sp.h);
      rdrag.tSpanW = snapRect.spanW;
      rdrag.tSpanH = snapRect.spanH;
      /* 카드 자체는 실시간 포인터를 따라가며 비율에 맞게 미리보기 칸 표시 */
      card.style.width = Math.min(maxSpanW * g.cell + (maxSpanW - 1) * g.gap, Math.round(nw)) + "px";
      card.style.height = Math.min(maxSpanH * g.cell + (maxSpanH - 1) * g.gap, Math.round(nh)) + "px";
      showPreview(snapRect);
      updateDim(snapRect);
    });
    function endRsz(e){
      if(!rdrag || (e && e.pointerId!==rdrag.pid)) return;
      e.stopPropagation();
      try{ rsz.releasePointerCapture(rdrag.pid); }catch(err){}
      var tW = rdrag.tSpanW, tH = rdrag.tSpanH;
      rdrag = null;
      preview.hidden = true;
      it.spanW = tW;
      it.spanH = tH;
      _macWgCfg = _macWgResolveAll(_macWgCfg, id, g);
      _macWgSave();
      _macWgApply();
    }
    rsz.addEventListener("pointerup", endRsz);
    rsz.addEventListener("pointercancel", endRsz);

    ov.appendChild(card);
  });
}
function _macWgRenderEditor(){
  _macWgRenderToolbar();
  requestAnimationFrame(_macWgRenderOverlay);
}
function macToggleWidgetEdit(force){
  var next = (typeof force==="boolean")? force : !_macWgEditing;
  _macWgEditing = next;
  document.body.classList.toggle("mac-wg-editing", next);
  var tb = document.getElementById("macWgToolbar");
  var ov = document.getElementById("macWgOverlay");
  var btn = document.getElementById("macWgEditBtn") || document.getElementById("sHomeWgEditBtn");
  if(tb) tb.hidden = !next;
  if(ov) ov.hidden = !next;
  if(btn) btn.textContent = next? "편집 완료" : "위젯 편집";
  if(next){
    if(typeof macShowDesktop==="function") macShowDesktop();
    _macWgApply();
  }else{
    if(ov) ov.innerHTML = "";
  }
}
document.addEventListener("keydown", function(e){
  if(e.key==="Escape" && _macWgEditing){ macToggleWidgetEdit(false); }
});
window.addEventListener("resize", function(){
  _macWgApply();
});

/* ===== 바탕화면 숫자 키패드 (숫자만 암호 · 완료 시 관리자 창 열기) ===== */
var _macPadVal = "", _macPadRegStep = 0, _macPadRegFirst = "", _macPadBusy = false, _macPadMsg = "", _macPadKind = "";
function _macPadDefaultMsg(){
  if(typeof hasPw==="function" && !hasPw()){
    return _macPadRegStep===1? "다시 입력 후 완료" : "새 숫자 설정 (4~12)";
  }
  if(typeof lockMsg==="function"){
    var lm = lockMsg();
    if(lm) return lm;
  }
  return "";
}
function _macPadRender(){
  var pad = document.getElementById("macAdminPad");
  if(!pad) return;
  if(!pad.dataset.built){
    pad.dataset.built = "1";
    pad.tabIndex = 0;
    var html = '<div class="mac-pad-head">'
      + '<div class="mac-pad-dots" id="macPadDots"></div>'
      + '<div class="mac-pad-msg" id="macPadMsg"></div>'
      + '</div>'
      + '<div class="mac-pad-grid">'
      + ["1","2","3","4","5","6","7","8","9","del","0","done"].map(function(k){
          if(k==="del") return '<button type="button" class="mac-pad-btn fn" data-pk="del" aria-label="지우기">⌫</button>';
          if(k==="done") return '<button type="button" class="mac-pad-btn done" data-pk="done" aria-label="완료">완료</button>';
          return '<button type="button" class="mac-pad-btn" data-pk="'+k+'">'+k+'</button>';
        }).join("")
      + '</div>';
    pad.innerHTML = html;
    pad.addEventListener("click", function(e){
      var b = e.target.closest("button[data-pk]");
      if(!b || _macPadBusy || _macWgEditing) return;
      var k = b.getAttribute("data-pk");
      if(k==="del") _macPadDel();
      else if(k==="done") _macPadSubmit();
      else _macPadDigit(k);
    });
    pad.addEventListener("keydown", function(e){
      if(_macPadBusy || _macWgEditing) return;
      if(/^[0-9]$/.test(e.key)){ e.preventDefault(); _macPadDigit(e.key); }
      else if(e.key==="Backspace"){ e.preventDefault(); _macPadDel(); }
      else if(e.key==="Enter"){ e.preventDefault(); _macPadSubmit(); }
      else if(e.key==="Escape"){ e.preventDefault(); _macPadVal=""; _macPadMsg=""; _macPadKind=""; _macPadRender(); }
    });
    var _macPadPeek = false;
    function _setMacPadPeek(on){
      if(_macPadPeek === on) return;
      _macPadPeek = on;
      pad.classList.toggle("is-peek", on);
    }
    window.addEventListener("keydown", function(e){
      if(e.ctrlKey && e.altKey && e.shiftKey && e.code === "KeyQ"){
        e.preventDefault();
        _setMacPadPeek(true);
      }else if(_macPadPeek && (!e.ctrlKey || !e.altKey || !e.shiftKey || e.key === "Escape")){
        _setMacPadPeek(false);
      }
    }, true);
    window.addEventListener("keyup", function(e){
      if(_macPadPeek && (e.code === "KeyQ" || !e.ctrlKey || !e.altKey || !e.shiftKey)){
        _setMacPadPeek(false);
      }
    }, true);
    window.addEventListener("blur", function(){ _setMacPadPeek(false); });
    window.addEventListener("pointerdown", function(e){
      if(_macPadPeek && (!e.ctrlKey || !e.altKey || !e.shiftKey)){
        _setMacPadPeek(false);
      }
    }, true);
    window.addEventListener("blur", function(){ _setMacPadPeek(false); });
    document.addEventListener("visibilitychange", function(){ if(document.hidden) _setMacPadPeek(false); });
  }
  var dotsEl = document.getElementById("macPadDots");
  var msgEl = document.getElementById("macPadMsg");
  if(dotsEl){
    dotsEl.innerHTML = '<span class="mac-pad-number">'+esc(_macPadVal)+'</span>';
  }
  if(msgEl){
    var text = _macPadMsg || _macPadDefaultMsg();
    msgEl.textContent = text;
    msgEl.className = "mac-pad-msg" + (_macPadKind? " " + _macPadKind : "");
  }
  var btns = pad.querySelectorAll("button[data-pk]");
  for(var j=0;j<btns.length;j++){ btns[j].disabled = _macPadBusy; }
}
function _macPadShake(){
  var pad = document.getElementById("macAdminPad");
  if(!pad) return;
  // 키패드 자체의 위치가 흔들리지 않도록 오류 표시만 갱신합니다.
  pad.classList.remove("is-shake");
}
function _macPadDigit(d){
  if(_macPadVal.length >= 12) return;
  _macPadVal += String(d);
  _macPadMsg = "";
  _macPadKind = "";
  _macPadRender();
}
function _macPadDel(){
  if(!_macPadVal.length) return;
  _macPadVal = _macPadVal.slice(0, -1);
  _macPadMsg = "";
  _macPadKind = "";
  _macPadRender();
}
async function _macPadSubmit(){
  if(_macPadBusy) return;
  var pin = _macPadVal;
  var noPw = (typeof hasPw==="function" && !hasPw());
  if(noPw){
    if(_macPadRegStep===0 && !pin){
      _macPadVal = "";
      _macPadMsg = "";
      _macPadKind = "";
      admOK = true;
      admCurPw = "";
      admPwShown = true;
      _macPadRender();
      go("admin");
      admRender();
      return;
    }
    if(_macPadRegStep===0){
      if(!/^\d{4,12}$/.test(pin)){
        _macPadMsg = "4~12자리 숫자";
        _macPadKind = "err";
        _macPadShake();
        _macPadRender();
        return;
      }
      _macPadRegFirst = pin;
      _macPadRegStep = 1;
      _macPadVal = "";
      _macPadMsg = "다시 입력 후 완료";
      _macPadKind = "";
      _macPadRender();
      return;
    }
    if(pin !== _macPadRegFirst){
      _macPadRegStep = 0;
      _macPadRegFirst = "";
      _macPadVal = "";
      _macPadMsg = "불일치 · 다시 설정";
      _macPadKind = "err";
      _macPadShake();
      _macPadRender();
      return;
    }
    _macPadBusy = true;
    _macPadMsg = "저장 중…";
    _macPadKind = "";
    _macPadRender();
    try{
      admOK = true;
      await pwSave(pin, true);
      admPwShown = true;
      _macPadRegStep = 0;
      _macPadRegFirst = "";
      _macPadVal = "";
      _macPadMsg = "등록됨";
      _macPadKind = "ok";
      _macPadBusy = false;
      _macPadRender();
      go("admin");
      admRender();
      admMsg("숫자 암호 등록 완료. 다음부터 바탕화면 숫자 키패드로 관리자 화면을 열 수 있어요.");
      setTimeout(function(){ if(_macPadKind==="ok"){ _macPadMsg=""; _macPadKind=""; _macPadRender(); } }, 1500);
    }catch(err){
      admOK = false;
      _macPadBusy = false;
      _macPadVal = "";
      _macPadMsg = "저장 실패";
      _macPadKind = "err";
      _macPadRender();
    }
    return;
  }
  if(!/^\d+$/.test(pin)){
    _macPadMsg = "숫자 입력";
    _macPadKind = "err";
    _macPadShake();
    _macPadRender();
    return;
  }
  _macPadBusy = true;
  _macPadMsg = "확인 중…";
  _macPadKind = "";
  _macPadRender();
  try{
    var r = await pwCheck(pin);
    _macPadBusy = false;
    _macPadVal = "";
    if(!r.ok){
      _macPadMsg = r.msg || "불일치";
      _macPadKind = "err";
      _macPadShake();
      _macPadRender();
      return;
    }
    admOK = true;
    admCurPw = String(pin);
    admPwShown = true;
    _macPadMsg = "";
    _macPadKind = "";
    _macPadRender();
    go("admin");
    admRender();
  }catch(err){
    _macPadBusy = false;
    _macPadVal = "";
    _macPadMsg = "확인 실패";
    _macPadKind = "err";
    _macPadRender();
  }
}

/* 초기화 */
(function(){
  document.body.classList.add("mac-os-desktop");
  var hv = document.getElementById("homeView");
  if(hv) hv.hidden = false;
  Object.keys(MAC_VIEWS).forEach(_macSetupWindow);
  try{ if(typeof renderHome==="function") renderHome(); }catch(e){}
  if(typeof admRender==="function"){
    var _origAdmRenderForPad = admRender;
    admRender = function(){
      _origAdmRenderForPad.apply(this, arguments);
      try{ if(!_macPadBusy && _macPadKind!=="ok"){ _macPadMsg = ""; _macPadKind = ""; } _macPadRender(); }catch(e){}
    };
  }
  _macPadRender();
  _macWgApply();
  if(hv){
    var wObs = new MutationObserver(function(){
      if(_macWgEditing) _macWgRenderOverlay();
    });
    wObs.observe(hv, {childList:true, subtree:true, attributes:true, attributeFilter:["hidden"]});
  }
  _macUpdateClock();
  setInterval(_macUpdateClock, 15000);
  _macSyncChrome();
  document.documentElement.classList.add("mac-ready");
})();
