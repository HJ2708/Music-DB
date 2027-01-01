
function macDockOpen(id){
  var btn = document.querySelector('#macAppDock .mac-dock-item[data-dock="' + id + '"]');
  if(btn){
    btn.classList.remove("is-bounce");
    void btn.offsetWidth;
    btn.classList.add("is-bounce");
  }
  if(id==="home"){
    if(typeof macShowDesktop==="function"){ macShowDesktop(); return; }
  }
  if(id==="admin"){
    if(typeof _macWins!=="undefined" && _macWins.admin && _macWins.admin.open){
      if(_macWins.admin.min){ macWinRestore("admin"); return; }
      macWinMin("admin");
      return;
    }
    if(typeof admOpen==="function") admOpen();
    return;
  }
  if(id==="blocker"){
    if(typeof _macWins!=="undefined" && (!_macWins.admin || !_macWins.admin.open)) return;
    var win = document.getElementById("gbMacWin");
    if(typeof _gbMin!=="undefined" && _gbMin){ gbMacRestore(); if(typeof macWinBringGbFront==="function") macWinBringGbFront(); return; }
    if(win && !win.hidden){ gbMacMinimize(); return; }
    if(typeof admToggleSiteBlocker==="function"){ admToggleSiteBlocker(); if(typeof macWinBringGbFront==="function") macWinBringGbFront(); }
    return;
  }
  if(typeof _macWins!=="undefined" && _macWins[id]){
    var st = _macWins[id];
    if(st.open && st.min){ macWinRestore(id); return; }
    if(st.open && !st.min){
      if(typeof _macTopWin==="function" && _macTopWin()===id){ macWinMin(id); return; }
      macWinFocus(id);
      return;
    }
    macWinOpen(id);
    return;
  }
  if(typeof go==="function") go(id);
}
function macDockSync(){
  var map = {
    home: "homeView",
    music: "appView",
    club: "clubView",
    board: "boardView",
    files: "filesView",
    cal: "calView",
    settings: "settingsView",
    school: "schoolDayView",
    admin: "adminView"
  };
  var admEl = document.getElementById("adminView");
  var admOpenState = (typeof _macWins!=="undefined" && _macWins.admin)? !!_macWins.admin.open : !!(admEl && !admEl.hidden);
  var admVisible = !!(admEl && !admEl.hidden);
  var sep = document.getElementById("macDockAdminSep");
  if(sep) sep.hidden = !admOpenState;
  var win = document.getElementById("gbMacWin");
  // 관리자 창이 닫히면 사이트 차단 빌더 창과 메모리 암호 표시를 즉시 정리
  if(!admOpenState){
    try{ if(typeof admCurPw!=="undefined") admCurPw = ""; }catch(e){}
    try{ if(typeof admRenderPwBox==="function") admRenderPwBox(); }catch(e){}
    if(win && (!win.hidden || (typeof _gbMin!=="undefined" && _gbMin))){
      try{ if(typeof gbMacClose==="function") gbMacClose(); }catch(e){}
    }
  }else if(!admVisible){
    // 최소화 등 비가시 상태에서는 암호 텍스트가 DOM에 남지 않도록 즉시 비움
    try{ if(typeof admRenderPwBox==="function") admRenderPwBox(); }catch(e){}
  }
  var items = document.querySelectorAll("#macAppDock .mac-dock-item");
  items.forEach(function(el){
    var k = el.getAttribute("data-dock");
    el.classList.remove("is-active", "is-min");
    if(k==="admin"){
      el.hidden = !admOpenState;
      if(!admOpenState) return;
      if(typeof _macWins!=="undefined" && _macWins.admin && _macWins.admin.min) el.classList.add("is-min");
      else if(admVisible) el.classList.add("is-active");
      return;
    }
    if(k==="blocker"){
      el.hidden = !admOpenState;
      if(!admOpenState) return;
      if(win && !win.hidden) el.classList.add("is-active");
      else if(typeof _gbMin!=="undefined" && _gbMin) el.classList.add("is-min");
      return;
    }
    if(k==="home"){
      var topWin = (typeof _macTopWin==="function")? _macTopWin() : null;
      if(!topWin) el.classList.add("is-active");
      return;
    }
    if(typeof _macWins!=="undefined" && _macWins[k]){
      if(_macWins[k].open){
        el.classList.add(_macWins[k].min? "is-min" : "is-active");
      }
      return;
    }
    var viewEl = document.getElementById(map[k]);
    if(viewEl && !viewEl.hidden) el.classList.add("is-active");
  });
}
(function(){
  // 오늘 날짜를 macOS 캘린더 아이콘에 실시간 표시
  try{
    var now = new Date();
    var dows = ["일","월","화","수","목","금","토"];
    var d1 = document.getElementById("macDockCalDow");
    var d2 = document.getElementById("macDockCalDay");
    if(d1) d1.textContent = dows[now.getDay()] + "요일";
    if(d2) d2.textContent = String(now.getDate());
  }catch(e){}

  // macOS 피시아이(파동) 확대 물리 효과
  var dock = document.getElementById("macAppDock");
  var tip = document.getElementById("macDockTip");
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var rafId = 0;

  var baseCenters = null;
  function visibleItems(){
    return Array.prototype.slice.call(dock.querySelectorAll(".mac-dock-item")).filter(function(el){ return !el.hidden; });
  }
  function snapshotCenters(){
    var items = visibleItems();
    items.forEach(function(el){
      el.style.transform = "";
      el.style.marginLeft = "";
      el.style.marginRight = "";
    });
    baseCenters = items.map(function(el){
      var r = el.getBoundingClientRect();
      return {el: el, cx: r.left + r.width / 2};
    });
  }
  function resetWave(){
    baseCenters = null;
    visibleItems().forEach(function(el){
      el.style.transform = "";
      el.style.marginLeft = "";
      el.style.marginRight = "";
    });
    if(tip) tip.classList.remove("show");
  }
  function applyWave(clientX){
    if(reduced || window.innerWidth <= 640) return;
    if(!baseCenters) snapshotCenters();
    var maxLift = 12, range = 115, maxScale = 1.44;
    var active = null, bestDist = Infinity;
    for(var i = 0; i < baseCenters.length; i++){
      var entry = baseCenters[i];
      var el = entry.el;
      if(el.hidden) continue;
      var dist = Math.abs(clientX - entry.cx);
      if(dist < bestDist){ bestDist = dist; active = el; }
      if(dist >= range){
        el.style.transform = "";
        el.style.marginLeft = "";
        el.style.marginRight = "";
        continue;
      }
      var t = Math.cos((dist / range) * (Math.PI / 2));
      var p = t * t;
      var scale = 1 + (maxScale - 1) * p;
      var lift = -Math.round(maxLift * p);
      var gap = Math.round(9 * p);
      el.style.transform = "translateY(" + lift + "px) scale(" + scale.toFixed(3) + ")";
      el.style.marginLeft = gap + "px";
      el.style.marginRight = gap + "px";
    }
    return active;
  }
  if(dock && tip){
    dock.addEventListener("pointerenter", function(e){
      if(e.pointerType === "touch" || reduced || window.innerWidth <= 640) return;
      snapshotCenters();
    });
    dock.addEventListener("pointermove", function(e){
      if(e.pointerType === "touch") return;
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(function(){
        applyWave(e.clientX);
        var btn = e.target && e.target.closest? e.target.closest(".mac-dock-item") : null;
        if(btn && !btn.hidden){
          var r = btn.getBoundingClientRect();
          tip.textContent = btn.getAttribute("data-tip") || "";
          tip.style.left = Math.round(r.left + r.width / 2) + "px";
          tip.style.top = Math.round(r.top - 12) + "px";
          tip.classList.add("show");
        }else{
          tip.classList.remove("show");
        }
      });
    });
    dock.addEventListener("pointerleave", function(){
      cancelAnimationFrame(rafId);
      resetWave();
    });
    dock.addEventListener("click", function(){
      tip.classList.remove("show");
    });
    window.addEventListener("resize", function(){ baseCenters = null; });
  }
  var obs = new MutationObserver(function(){ baseCenters = null; macDockSync(); });
  ["homeView","appView","clubView","boardView","filesView","calView","adminView"].forEach(function(id){
    var el = document.getElementById(id);
    if(el) obs.observe(el, {attributes:true, attributeFilter:["hidden"]});
  });
  macDockSync();
})();
