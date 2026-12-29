
/* ===== Phase 1: 오늘 방송 요약 위젯 + 최근 재생 쿨타임 경고 + 사연 카드 ===== */
function getCooldownDays(){
  var m = settings && settings.music;
  if(m && m.cooldownDays!== undefined && m.cooldownDays!== null && m.cooldownDays!== ""){
    var n = parseInt(m.cooldownDays, 10);
    if(n >= 0 && n <= 365) return n;
  }
  return 14;
}
function saveCooldownDays(n){
  n = parseInt(n, 10);
  if(!(n >= 0 && n <= 365)) n = 14;
  settings.music = settings.music || {};
  settings.music.cooldownDays = n;
  saveSettings();
  syncCooldownUI();
  updateAddCooldown();
  try{ render(); }catch(e){}
  try{ renderQ(); }catch(e){}
  try{ onairRefresh(); }catch(e){}
}
function syncCooldownUI(){
  var sel = document.getElementById("sMusicCooldown");
  var cu = document.getElementById("sMusicCooldownCustom");
  var un = document.getElementById("sMusicCooldownUnit");
  if(!sel) return;
  var d = getCooldownDays();
  if(d === 0 || d === 7 || d === 14 || d === 30){
    sel.value = String(d);
    if(cu) cu.hidden = true;
    if(un) un.hidden = true;
  } else {
    sel.value = "custom";
    if(cu){ cu.hidden = false; cu.value = String(d); }
    if(un) un.hidden = false;
  }
}
function setCooldownPreset(val){
  var cu = document.getElementById("sMusicCooldownCustom");
  var un = document.getElementById("sMusicCooldownUnit");
  if(val === "custom"){
    if(cu){ cu.hidden = false; cu.value = String(getCooldownDays() || 14); cu.focus(); }
    if(un) un.hidden = false;
    return;
  }
  saveCooldownDays(val);
}
function setCooldownCustom(val){
  var n = parseInt(val, 10);
  if(!(n >= 1 && n <= 365)) return;
  saveCooldownDays(n);
}
function setShowHomeWidget(on){
  settings.showWidget =!!on;
  saveSettings();
  renderHomeSummary();
}
function p1DaysAgo(ts){
  if(!ts) return 99999;
  return Math.max(0, Math.floor((Date.now() - ts) / 86400000));
}
function p1DaysLabel(d){
  return d === 0? "오늘 재생됨" : "최근 재생 · "+d+"일 전";
}
function cooldownInfo(title, artist, excludeId){
  var limit = getCooldownDays();
  if(!limit) return null;
  var t = nz(title).trim();
  if(!t) return null;
  var key = mk(t, nz(artist).trim());
  var A = null;
  try{ A = openAll(); }catch(e){ return null; }
  var hs = A.holders(key) || [];
  var items = [];
  hs.forEach(function(h){
    if(h.it.play!== "o" ||!h.it.playedAt) return;
    if(excludeId && (h.it.id === excludeId || (h.ev && ("ev-"+h.it.id) === excludeId))) return;
    var days = p1DaysAgo(h.it.playedAt);
    var src = h.ev? (h.ev.name + (h.it.cls? " · "+h.it.cls : "")) : (h.file && h.file.y? h.file.y+"년 "+h.file.m+"월" : "신청곡 목록");
    items.push({ts:h.it.playedAt, days:days, src:src, title:h.it.title, artist:h.it.artist});
  });
  if(!items.length) return null;
  items.sort(function(a,b){ return b.ts - a.ts; });
  if(items[0].days > limit) return null;
  return {daysAgo:items[0].days, count:items.length, limit:limit, items:items};
}
function cdBadgeHtml(title, artist, excludeId){
  var info = cooldownInfo(title, artist, excludeId);
  if(!info) return "";
  return '<button type="button" class="cdbadge" data-t="'+esc(title||"")+'" data-a="'+esc(artist||"")+'" data-ex="'+esc(excludeId||"")+'" onclick="event.stopPropagation();openCooldownFromBtn(this)" title="최근 재생 이력 보기">⏱ '+esc(p1DaysLabel(info.daysAgo))+'</button>';
}
function openCooldownFromBtn(btn){
  openCooldownDlg(btn.dataset.t || "", btn.dataset.a || "", btn.dataset.ex || "");
}
function openCooldownDlg(title, artist, excludeId){
  var info = cooldownInfo(title, artist, excludeId);
  var limit = getCooldownDays();
  var hint = document.getElementById("cooldownHint");
  var body = document.getElementById("cooldownBody");
  if(hint) hint.textContent = "‘"+ta(title, artist)+"’ · 현재 쿨타임 기준 "+limit+"일 이내 재생 이력. 등록·편성은 그대로 가능.";
  if(body){
    if(!info ||!info.items.length){
      body.innerHTML = '<div class="empty">기준 기간 내 재생 이력이 없음.</div>';
    } else {
      body.innerHTML = info.items.map(function(x){
        return '<div class="cdhist-row"><div><b>'+esc(x.src)+'</b><small>'+esc(stamp(x.ts))+'</small></div><span class="cdhist-days">'+(x.days===0?'오늘':x.days+'일 전')+'</span></div>';
      }).join("");
    }
  }
  openD("cooldownDlg");
}
function updateAddCooldown(){
  var box = document.getElementById("addCooldownWarn");
  var ti = document.getElementById("title"), ar = document.getElementById("artist");
  if(!box ||!ti) return;
  var t = ti.value.trim(), a = ar? ar.value.trim() : "";
  var info = t? cooldownInfo(t, a, "") : null;
  if(!info){ box.hidden = true; box.innerHTML = ""; return; }
  box.hidden = false;
  box.innerHTML = '<span>⏱ <b>'+esc(p1DaysLabel(info.daysAgo))+'</b> (최근 '+info.count+'회 재생 · 기준 '+info.limit+'일 이내). 그대로 등록 가능.</span>'
    + '<button type="button" data-t="'+esc(t)+'" data-a="'+esc(a)+'" data-ex="" onclick="openCooldownFromBtn(this)">이력 보기</button>';
}
function storyOfObj(s){
  if(!s) return "";
  if(s.entry && s.entry.story) return String(s.entry.story).trim();
  return String(s.story || "").trim();
}
function storyBadgeHtml(title, artist, who, story){
  var st = String(story || "").trim();
  if(!st) return "";
  return '<button type="button" class="storybadge" data-t="'+esc(title||"")+'" data-a="'+esc(artist||"")+'" data-who="'+esc(who||"")+'" data-story="'+esc(st)+'" onclick="event.stopPropagation();openStoryFromBtn(this)" title="신청 사연 크게 보기">💌 사연</button>';
}
function openStoryFromBtn(btn){
  openStoryDlg(btn.dataset.t || "", btn.dataset.a || "", btn.dataset.who || "", btn.dataset.story || "");
}
function openStoryDlg(title, artist, who, story){
  var body = document.getElementById("storyBody");
  if(!body) return;
  body.innerHTML = '<div class="storydlg-song">'+esc(ta(title, artist))+'</div>'
    + (who? '<div class="storydlg-who">신청: '+esc(who)+'</div>' : '')
    + '<div class="storydlg-text">'+esc(story)+'</div>';
  openD("storyDlg");
}
function p1OpenTodayOnAir(){
  var td = todayStr();
  qDate = td;
  var l = qEntries(td);
  if(l.length){
    go("music");
    showTab("q");
    setTimeout(function(){ try{ onairOpen(); }catch(e){} }, 40);
  } else {
    go("music");
    showTab("q");
    try{ qMsg("오늘("+td.slice(5).replace("-","/")+") 편성된 곡이 아직 없음. 아래에서 곡을 추가 필요.", false); }catch(e){}
  }
}
function renderHomeSummary(){
  var el = document.getElementById("homeSummary");
  if(!el) return;
  if(settings && settings.showWidget === false){ el.hidden = true; return; }
  el.hidden = false;
  var d = new Date(), td = todayStr(), wd = ["일","월","화","수","목","금","토"][d.getDay()];
  var isWknd = (d.getDay() === 0 || d.getDay() === 6);
  var calInfo = (typeof calDayInfo === "function")? calDayInfo(td) : null;
  var isOff = calInfo?!!calInfo.off : isWknd;
  var badgeText = calInfo && calInfo.off? (calInfo.tag? "휴방 · "+calInfo.tag : "휴방") : (isWknd? "주말 휴방" : "오늘 방송");
  var duty = "";
  try{ duty = dutyText(td) || ""; }catch(e){}
  var q = [];
  try{ q = qEntries(td) || []; }catch(e){}
  var left = q.filter(function(e){ return!e.done; }).length;
  var unc = 0;
  try{ unc = loaded? dashStats(allSongs()).unc : 0; }catch(e){}
  var btime = "";
  try{ btime = (club && club.info && club.info.time)? String(club.info.time).trim() : ""; }catch(e){}
  el.innerHTML = '<div class="homesum-top">'
    + '<div class="homesum-title"><span>'+(d.getMonth()+1)+'월 '+d.getDate()+'일 ('+wd+')</span>'
    + '<span class="hsbadge '+(isOff?'off':'on')+'">'+esc(badgeText)+'</span></div>'
    + (btime? '<span class="homesum-time">🕒 '+esc(btime)+'</span>' : '')
    + '</div>'
    + '<div class="homesum-grid">'
    + '<div class="homesum-cell"><small>오늘 급식</small><b>'+esc(window.suiteMealText? suiteMealText() : "-")+'</b></div>'
    + '<div class="homesum-cell"><small>오늘 편성</small><b>'+(q.length? q.length+'곡 (남음 '+left+'곡)' : '편성된 곡 없음')+'</b></div>'
    + '<div class="homesum-cell"><small>미검열 곡</small><b>'+unc+'곡</b></div>'
    + '</div>'
    + '<div class="homesum-acts">'
    + '<button type="button" class="pick" onclick="p1OpenTodayOnAir()">'+(q.length? '방송 모드 시작' : '오늘 편성 만들기')+'</button>'
    + '<button type="button" onclick="openFeature(\'music\',\'q\')">방송 편성</button>'
    + '<button type="button" onclick="openFeature(\'club\',\'cd\')">당번표</button>'
    + '</div>';
}

/* Hook live cooldown check on the add-song form */
(function(){
  var ti = document.getElementById("title"), ar = document.getElementById("artist");
  var tmr = 0;
  function sched(){ clearTimeout(tmr); tmr = setTimeout(updateAddCooldown, 140); }
  if(ti) ti.addEventListener("input", sched);
  if(ar) ar.addEventListener("input", sched);
})();

/* Wrap openSettings to sync Phase 1 controls */
var _p1OpenSettings = openSettings;
openSettings = function(scope){
  _p1OpenSettings.apply(this, arguments);
  if(scope === "home"){
    var hw = document.getElementById("sHomeWidget");
    if(hw) hw.checked = (settings.showWidget!== false);
  } else if(scope === "music"){
    syncCooldownUI();
  }
};

/* Wrap editSong / saveEdit to persist song story */
var _p1EditSong = editSong;
editSong = function(id){
  _p1EditSong.apply(this, arguments);
  var s = songs.find(function(x){ return x.id === id; });
  var el = document.getElementById("eStory");
  if(el) el.value = s? String(s.story || "") : "";
};
var _p1SaveEdit = saveEdit;
saveEdit = function(){
  var targetId = editId;
  var stEl = document.getElementById("eStory");
  var stVal = stEl? nz(stEl.value).trim().slice(0,500) : "";
  _p1SaveEdit.apply(this, arguments);
  var d = document.getElementById("editDlg");
  if(d &&!d.open){
    var s = songs.find(function(x){ return x.id === targetId; });
    if(s){
      if(stVal) s.story = stVal; else delete s.story;
      save(); render();
      try{ renderQ(); }catch(e){}
      try{ onairRefresh(); }catch(e){}
    }
  }
};

/* Wrap openEnDlg / saveEn to persist event entry story */
var _p1OpenEnDlg = openEnDlg;
openEnDlg = function(evId, id, y){
  _p1OpenEnDlg.apply(this, arguments);
  var arr = getEv(y === undefined? year : y);
  var ev = arr.find(function(x){ return x.id === evId; });
  var en = ev && ev.entries.find(function(x){ return x.id === id; });
  var el = document.getElementById("enStory");
  if(el) el.value = en? String(en.story || "") : "";
};
var _p1SaveEn = saveEn;
saveEn = function(){
  var targetId = enId;
  var stEl = document.getElementById("enStory");
  var stVal = stEl? nz(stEl.value).trim().slice(0,500) : "";
  _p1SaveEn.apply(this, arguments);
  var d = document.getElementById("enDlg");
  if(d &&!d.open){
    var A = openAll(), h = A.items.find(function(x){ return x.ent && x.it.id === targetId; });
    if(h){
      if(stVal) h.it.story = stVal; else delete h.it.story;
      h.file.dirty = true;
      A.flush();
      render(); renderE();
      try{ renderQ(); }catch(e){}
      try{ onairRefresh(); }catch(e){}
    }
  }
};

/* Wrap xRowExtra to show cooldown badge and story card trigger in song list */
var _p1XRowExtra = xRowExtra;
xRowExtra = function(s){
  var base = _p1XRowExtra.apply(this, arguments);
  var st = storyOfObj(s);
  var who = s.cls ? (s.cls+(/반$/.test(s.cls)?"":"반")+(s.person?" · "+s.person:"")) : (s.person || "");
  var cd = (s.play === "o")? "" : cdBadgeHtml(s.title, s.artist, s.id);
  var sb = st? storyBadgeHtml(s.title, s.artist, who, st) : "";
  var extra = (cd || sb)? '<div class="p1meta">'+cd+sb+'</div>' : '';
  if(st) extra += '<div class="storysnip">“'+esc(st)+'”</div>';
  return base + extra;
};

/* Wrap renderQ to add cooldown & story badges on queued rows */
var _p1RenderQ = renderQ;
renderQ = function(){
  _p1RenderQ.apply(this, arguments);
  var box = document.getElementById("qList");
  if(!box) return;
  var A = openAll(), l = qEntries(qDate);
  box.querySelectorAll("li.qrow").forEach(function(li){
    var qid = li.getAttribute("data-q");
    var e = l.find(function(x){ return x.id === qid; });
    if(!e) return;
    var inf = qHolderInfo(A, e);
    var st = inf.h? storyOfObj(inf.h.it) : "";
    var cd = e.done? "" : cdBadgeHtml(e.title, e.artist, e.ref);
    var sb = st? storyBadgeHtml(e.title, e.artist, inf.who || "", st) : "";
    if(!cd &&!sb) return;
    var target = li.children[1];
    if(!target) return;
    var wrap = document.createElement("div");
    wrap.className = "p1meta";
    wrap.innerHTML = cd + sb;
    target.appendChild(wrap);
    if(st){
      var sn = document.createElement("div");
      sn.className = "storysnip";
      sn.textContent = "“"+st+"”";
      target.appendChild(sn);
    }
  });
};

/* Wrap onairRender to display a large readable listener story card & cooldown notice */
var _p1OnairRender = onairRender;
onairRender = function(){
  _p1OnairRender.apply(this, arguments);
  var d = document.getElementById("onairDlg");
  if(!d ||!d.open) return;
  var A = openAll(), l = qEntries(qDate);
  if(!l.length) return;
  var cur = l[Math.max(0, Math.min(onairIdx, l.length - 1))];
  var inf = qHolderInfo(A, cur);
  var st = inf.h? storyOfObj(inf.h.it) : "";
  var cd = cur.done? "" : cdBadgeHtml(cur.title, cur.artist, cur.ref);
  var meta = d.querySelector(".onmeta");
  if(meta && cd){
    var cdWrap = document.createElement("div");
    cdWrap.className = "oncooldown";
    cdWrap.innerHTML = cd;
    meta.appendChild(cdWrap);
  }
  if(st){
    var card = document.createElement("div");
    card.className = "onstory";
    card.innerHTML = '<div class="onstory-h"><span>💌 신청 사연</span>'+(inf.who? '<span>'+esc(inf.who)+'</span>' : '')+'</div><div class="onstory-b">'+esc(st)+'</div>';
    var anchor = d.querySelector(".onnext");
    if(anchor && anchor.parentNode) anchor.parentNode.insertBefore(card, anchor);
  }
};

/* Wrap renderHome to refresh the top today summary widget */
var _p1RenderHome = renderHome;
renderHome = function(){
  _p1RenderHome.apply(this, arguments);
  try{ renderHomeSummary(); }catch(e){}
};

/* Initial paint if app already finished booting */
try{ if(curView === "home") renderHomeSummary(); }catch(e){}
