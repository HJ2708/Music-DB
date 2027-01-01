
/* ===== LRCLIB 자동 가사 검색 · 판본 선별 · 미확인 보관 ===== */
var LRC_KEY = "morningMusic.lrclib.v1";
var LRC_API = "https://lrclib.net/api/search";
var LRC_MIN_SEC = 30;
var LRC_MAX_SEC = 900;
var LRC_TIMEOUT_MS = 6000;

var lrcRuntimeCache = {};   // key -> filtered candidates (memory only, keeps localStorage light)
var lrcInFlight = {};       // key -> true while fetching
var lrcQueueTab = "pending";
var lrcPickCtx = { key: "", title: "", artist: "", candidates: [], loading: false, msg: "" };

function lrcNormalizeState(p){
  var items={};
  if(p && typeof p==="object" && !Array.isArray(p) && p.items && typeof p.items==="object" && !Array.isArray(p.items)) Object.keys(p.items).forEach(function(k){
    var it=p.items[k]; if(!it || typeof it!=="object" || Array.isArray(it)) return;
    var x=Object.assign({},it);
    if(x.status==="loading"){x.status="missing";x.reason="이전 검색 중단 · 재검색 필요";}
    if(x.bwWords!=null && !Array.isArray(x.bwWords)) x.bwWords=[];
    items[k]=x;
  });
  return {enabled:!(p && p.enabled===false),items:items};
}
function lrcLoadState(){
  var def = { enabled: true, items: {} };
  try{
    var raw = store.getItem(LRC_KEY);
    if(!raw) return def;
    var p = JSON.parse(raw);
    if(!p || typeof p!== "object") return def;
    return lrcNormalizeState(p);
  }catch(e){ return def; }
}
var lrcState = lrcLoadState();

function lrcSaveState(){
  try{
    var clean = {};
    Object.keys(lrcState.items).forEach(function(k){
      var it = lrcState.items[k];
      if(it && it.status!== "loading") clean[k] = it;
    });
    store.setItem(LRC_KEY, JSON.stringify({ enabled: lrcState.enabled, items: clean }));
  }catch(e){}
}

function lrcCleanText(s){
  return String(s || "")
.toLowerCase()
    .replace(/[\(\[\{（【][^)\]\}）】]*(feat|ft|official|video|audio|mv|ver|version|live|inst|remix|remaster|single|ost)[^)\]\}）】]*[\)\]\}）】]/gi, " ")
    .replace(/\b(feat|ft|featuring|official|video|audio|mv|ver|version|original)\b\.?/gi, " ")
    .replace(/[^a-z0-9가-힣ぁ-ゔァ-ヴー一-龥]/g, "");
}

function lrcArtistTokens(s){
  return String(s || "")
.toLowerCase()
.split(/[,/&·、;]|(?:\band\b)|(?:\bfeat\.?\b)|(?:\bft\.?\b)|(?:\bx\b)|및/i)
.map(function(x){ return lrcCleanText(x); })
.filter(Boolean);
}

function lrcWordSet(text){
  var out = {};
  var words = String(text || "").toLowerCase().match(/[a-z0-9가-힣]{2,}/g) || [];
  for(var i = 0; i < words.length; i++) out[words[i]] = 1;
  return out;
}

function lrcJaccard(a, b){
  var sa = lrcWordSet(a), sb = lrcWordSet(b);
  var ka = Object.keys(sa), kb = Object.keys(sb);
  if(!ka.length ||!kb.length) return 0;
  var inter = 0;
  for(var i = 0; i < ka.length; i++){ if(sb[ka[i]]) inter++; }
  return inter / (ka.length + kb.length - inter);
}

function lrcFmtDur(sec){
  sec = Math.round(Number(sec) || 0);
  if(sec <= 0) return "길이 없음";
  var m = Math.floor(sec / 60), s = sec % 60;
  return m + "분 " + (s < 10? "0" : "") + s + "초";
}

function lrcStats(text){
  var raw = String(text || "").replace(/\r\n/g, "\n").split("\n");
  var nonEmpty = raw.filter(function(l){ return l.trim().length > 0; });
  return {
    lines: nonEmpty.length,
    blanks: raw.length - nonEmpty.length,
    avgLen: nonEmpty.length? +(nonEmpty.reduce(function(a, b){ return a + b.trim().length; }, 0) / nonEmpty.length).toFixed(1) : 0
  };
}

function lrcMedian(nums){
  if(!nums.length) return 0;
  var a = nums.slice().sort(function(x, y){ return x - y; });
  var mid = Math.floor(a.length / 2);
  return a.length % 2? a[mid] : (a[mid - 1] + a[mid]) / 2;
}

// lrclib → lrcmux(같은 형식) 순서로 시도
function lrcFetchJson(qs){
  return lrcFetchFrom(LRC_API,qs);
}
// 마지막 예비: lyrics.ovh (곡명·아티스트가 모두 있어야 함)
function lrcFetchOvh(t,a){ return Promise.resolve([]);
  var ctrl=new AbortController(), timer=setTimeout(function(){ ctrl.abort(); },LRC_TIMEOUT_MS);
  return fetch("https://api.lyrics.ovh/v1/"+encodeURIComponent(a)+"/"+encodeURIComponent(t),{signal:ctrl.signal,credentials:"omit"})
    .then(function(r){ return r.ok? r.json() : null; })
    .then(function(j){ clearTimeout(timer); return j&&j.lyrics? [{trackName:t,artistName:a,albumName:"",duration:LRC_MIN_SEC,plainLyrics:String(j.lyrics)}] : []; },
          function(e){ clearTimeout(timer); throw e; });
}
function lrcFetchFrom(base,qs){
  var url = base + "?" + qs;
  var ctrl = (typeof AbortController === "function")? new AbortController() : null;
  var timer = null;
  var timeoutPromise = new Promise(function(_, reject){
    timer = setTimeout(function(){
      if(ctrl){ try{ ctrl.abort(); }catch(e){} }
      var er = new Error("TIMEOUT");
      er.name = "AbortError";
      reject(er);
    }, LRC_TIMEOUT_MS);
  });
  var fetchPromise;
  try{
    fetchPromise = fetch(url, ctrl? { signal: ctrl.signal, mode: "cors", credentials: "omit" } : { mode: "cors", credentials: "omit" })
.then(function(res){
        if(!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      });
  }catch(syncErr){
    if(timer) clearTimeout(timer);
    return Promise.reject(syncErr);
  }
  return Promise.race([fetchPromise, timeoutPromise]).then(
    function(data){ if(timer) clearTimeout(timer); return data; },
    function(err){ if(timer) clearTimeout(timer); throw err; }
);
}

function lrcSearchRaw(title, artist){
  var t = String(title || "").trim(), a = String(artist || "").trim();
  if(!t) return Promise.resolve([]);
  var tries = [];
  if(a){
    tries.push("track_name=" + encodeURIComponent(t) + "&artist_name=" + encodeURIComponent(a));
    tries.push("q=" + encodeURIComponent(t + " " + a));
  } else {
    tries.push("track_name=" + encodeURIComponent(t));
    tries.push("q=" + encodeURIComponent(t));
  }
  var idx = 0;
  function next(){
    if(idx >= tries.length) return Promise.resolve([]);
    var qs = tries[idx++];
    return lrcFetchJson(qs).then(function(data){
      var valid = lrcFilterRaw(data);
      if(valid.length || idx >= tries.length) return valid;
      return next();
    });
  }
  if(!a) return next();
  return next().then(function(v){ return v.length? v : lrcFetchOvh(t,a).catch(function(){ return v; }); },
    function(err){ return lrcFetchOvh(t,a).then(function(v){ if(v.length) return v; throw err; }, function(){ throw err; }); });
}

function lrcFilterRaw(data){
  if(!Array.isArray(data)) return [];
  return data.filter(function(item){
    if(!item || item.instrumental === true) return false;
    var ly = String(item.plainLyrics || "").trim();
    if(ly.length < 10) return false;
    var dur = Number(item.duration);
    if(!(dur >= LRC_MIN_SEC && dur <= LRC_MAX_SEC)) return false;
    return true;
  });
}

function lrcScoreCandidates(rawList, title, artist){
  var nt = lrcCleanText(title);
  var na = lrcCleanText(artist);
  var aTokens = lrcArtistTokens(artist);
  var medDur = lrcMedian(rawList.map(function(x){ return Number(x.duration) || 0; }));

  var scored = rawList.map(function(item){
    var ct = lrcCleanText(item.trackName);
    var ca = lrcCleanText(item.artistName);
    var cTokens = lrcArtistTokens(item.artistName);
    var score = 0;
    var titleMatch = "none", artistMatch = "none";

    if(nt && ct === nt){ score += 45; titleMatch = "exact"; }
    else if(nt && ct && (ct.indexOf(nt) > -1 || nt.indexOf(ct) > -1)){ score += 24; titleMatch = "partial"; }
    else { score -= 25; }

    if(na){
      var tokenHit = aTokens.some(function(tk){
        return cTokens.some(function(ck){ return ck === tk || (tk.length >= 2 && (ck.indexOf(tk) > -1 || tk.indexOf(ck) > -1)); });
      });
      if(ca === na){ score += 40; artistMatch = "exact"; }
      else if(tokenHit || (ca && (ca.indexOf(na) > -1 || na.indexOf(ca) > -1))){ score += 26; artistMatch = "partial"; }
      else { score -= 35; }
    }

    var st = lrcStats(item.plainLyrics);
    if(st.blanks >= 2 && st.blanks <= 30) score += 6;
    if(item.syncedLyrics) score += 4;
    if(medDur > 0){
      var diff = Math.abs((Number(item.duration) || 0) - medDur);
      if(diff <= 15) score += 6;
      else if(diff <= 35) score += 2;
      else if(diff >= 70) score -= 6;
    }

    return {
      id: item.id || (item.trackName + "|" + item.artistName + "|" + Math.round(item.duration || 0)),
      trackName: String(item.trackName || ""),
      artistName: String(item.artistName || ""),
      albumName: String(item.albumName || ""),
      duration: Math.round(Number(item.duration) || 0),
      plainLyrics: String(item.plainLyrics || "").trim(),
      hasSynced:!!item.syncedLyrics,
      lines: st.lines,
      blanks: st.blanks,
      avgLen: st.avgLen,
      titleMatch: titleMatch,
      artistMatch: artistMatch,
      normArtist: ca,
      normTitle: ct,
      score: score
    };
  });

  scored.sort(function(a, b){
    if(b.score!== a.score) return b.score - a.score;
    return Math.abs(a.duration - medDur) - Math.abs(b.duration - medDur);
  });

  // Deduplicate exact same normalized lyrics text (keep best-scoring / cleanest)
  var out = [], seenText = {};
  for(var i = 0; i < scored.length; i++){
    var c = scored[i];
    var tkKey = c.plainLyrics.replace(/\s+/g, " ").toLowerCase();
    var grpKey = c.normArtist + "::" + tkKey.slice(0, 120) + "::" + tkKey.length;
    if(seenText[grpKey]) continue;
    seenText[grpKey] = 1;
    out.push(c);
  }
  return out;
}

function lrcEvaluate(candidates, title, artist){
  if(!candidates.length){
    return { status: "missing", reason: "정상 재생 시간·일반 가사 조건에 맞는 결과 없음", best: null };
  }
  var hasArtist =!!lrcCleanText(artist);
  var top = candidates[0];

  if(top.titleMatch === "none"){
    return { status: "ambiguous", reason: "제목 일치 가사 없음 · 직접 확인 필요", best: null };
  }

  if(!hasArtist){
    var artists = {};
    candidates.forEach(function(c){
      if(c.titleMatch!== "none") artists[c.normArtist || c.artistName.toLowerCase()] = 1;
    });
    var aCount = Object.keys(artists).length;
    if(aCount > 1){
      return { status: "ambiguous", reason: "가수 미입력 · 다른 가수 후보 " + aCount + "개", best: null };
    }
    if(top.score < 40){
      return { status: "ambiguous", reason: "일치도 낮음 · 직접 확인 필요", best: null };
    }
  } else {
    if(top.artistMatch === "none"){
      return { status: "ambiguous", reason: "가수 불일치 · 다른 가수 후보 확인 필요", best: null };
    }
    if(top.score < 55){
      return { status: "ambiguous", reason: "제목·가수 일치도 낮음 · 직접 확인 필요", best: null };
    }
  }

  // Check close competitors: same song with line-break differences vs genuinely different versions
  var closeDiff = [];
  for(var i = 1; i < Math.min(candidates.length, 6); i++){
    var c = candidates[i];
    if(top.score - c.score <= 15){
      var sameArtist = (c.normArtist === top.normArtist) || (hasArtist && c.artistMatch!== "none" && top.artistMatch!== "none");
      var sim = lrcJaccard(top.plainLyrics, c.plainLyrics);
      if(!sameArtist || sim < 0.80){
        closeDiff.push(c);
      }
    }
  }
  if(closeDiff.length){
    return {
      status: "ambiguous",
      reason: "내용·판본 다른 후보 " + (closeDiff.length + 1) + "건 · 선택 필요",
      best: null
    };
  }

  return { status: "found", reason: "", best: top };
}

function lrcCountPending(){
  var pending = 0, found = 0, loading = 0;
  Object.keys(lrcState.items).forEach(function(k){
    var it = lrcState.items[k];
    if(!it) return;
    if(it.status === "ambiguous" || it.status === "missing") pending++;
    else if(it.status === "found") found++;
  });
  Object.keys(lrcInFlight).forEach(function(){ loading++; });
  return { pending: pending, found: found, loading: loading };
}

function lrcPrune(){
  var changed=false;
  Object.keys(lrcState.items).forEach(function(k){ var it=lrcState.items[k]; if(it && it.status!=="found" && it.status!=="loading" && lyricText(it.title,it.artist).trim()){ delete lrcState.items[k]; changed=true; } });
  if(changed) lrcSaveState();
}
function lrcRefreshUI(){
  lrcPrune();
  lrcRenderQueueBar();
  try{
    if(document.getElementById("lrcQueueDlg") && document.getElementById("lrcQueueDlg").open){
      lrcRenderQueueDlg();
    }
  }catch(e){}
  try{ render(); }catch(e){}
}

function lrcAutoCheck(title, artist, opts){
  opts = opts || {};
  var t = String(title || "").trim(), a = String(artist || "").trim();
  if(!t) return Promise.resolve(null);
  var k = lyricKey(t, a);
  if(lrcInFlight[k]) return Promise.resolve(null);

  // Never overwrite lyrics already typed or saved unless explicitly forced
  if(!opts.force && lyricText(t, a).trim()){
    return Promise.resolve({ status: "skipped" });
  }

  lrcInFlight[k] = true;
  lrcState.items[k] = {
    key: k, title: t, artist: a, status: "loading",
    reason: "LRCLIB 검색 중…", candCount: 0, updated: Date.now()
  };
  lrcRefreshUI();

  return lrcSearchRaw(t, a).then(function(raw){
    delete lrcInFlight[k];
    var cands = lrcScoreCandidates(raw, t, a);
    lrcRuntimeCache[k] = cands;
    var ev = lrcEvaluate(cands, t, a);

    if(ev.status === "found" && ev.best){
      var changed = upsertLyric(t, a, ev.best.plainLyrics);
      if(changed!== "same") saveLyrics();
      var bw = [];
      try{ bw = bwHits(ev.best.plainLyrics).words || []; }catch(e){}
      lrcState.items[k] = {
        key: k, title: t, artist: a, status: "found",
        reason: "", candCount: cands.length,
        trackName: ev.best.trackName, artistName: ev.best.artistName,
        albumName: ev.best.albumName, duration: ev.best.duration,
        lines: ev.best.lines, bwWords: bw, updated: Date.now()
      };
      lrcSaveState();
      if(opts.notify!== false){
        try{
          if(bw.length) toast("‘" + t + "’ 가사 자동 등록 (금지어 후보: " + bw.join(", ") + ")", false);
          else toast("‘" + t + "’ 가사 자동 등록 완료", true);
        }catch(e){}
      }
    } else {
      lrcState.items[k] = {
        key: k, title: t, artist: a, status: ev.status,
        reason: ev.reason, candCount: cands.length, updated: Date.now()
      };
      lrcSaveState();
      if(opts.notify!== false){
        try{
          toast("‘" + t + "’ 가사 " + (ev.status === "ambiguous"? "구별 필요 (확인 목록 보관)" : "없음 (확인 목록 보관)"), false);
        }catch(e){}
      }
    }
    lrcRefreshUI();
    return lrcState.items[k];
  }).catch(function(err){
    delete lrcInFlight[k];
    var msg = (err && err.name === "AbortError")
? "응답 시간 초과 (후보 고르기에서 곡명 수정)"
      : "가사 서버 3곳 모두 연결 실패 (인터넷 연결·학교망 차단 확인 또는 가사 직접 입력)";
    lrcState.items[k] = {
      key: k, title: t, artist: a, status: "missing",
      reason: msg, candCount: 0, updated: Date.now()
    };
    lrcSaveState();
    lrcRefreshUI();
    if(opts.notify!== false){
      try{ toast("‘" + t + "’ 가사 검색 실패 (확인 목록 보관)", false); }catch(e){}
    }
    return lrcState.items[k];
  });
}


function lrcRemoveItem(key){
  delete lrcState.items[key];
  delete lrcRuntimeCache[key];
  lrcSaveState();
  lrcRefreshUI();
}

function lrcToggleEnabled(on){
  lrcState.enabled =!!on;
  lrcSaveState();
  lrcRenderQueueBar();
}

function lrcApplyCandidate(key, candIdx){
  var c = lrcPickCtx.candidates[candIdx];
  if(!c) return;
  var t = lrcPickCtx.title, a = lrcPickCtx.artist;
  var k = lyricKey(t, a);
  upsertLyric(t, a, c.plainLyrics);
  saveLyrics();
  var bw = [];
  try{ bw = bwHits(c.plainLyrics).words || []; }catch(e){}
  lrcState.items[k] = {
    key: k, title: t, artist: a, status: "found",
    reason: "", candCount: lrcPickCtx.candidates.length,
    trackName: c.trackName, artistName: c.artistName,
    albumName: c.albumName, duration: c.duration,
    lines: c.lines, bwWords: bw, updated: Date.now()
  };
  lrcSaveState();
  var dlg = document.getElementById("lrcPickDlg");
  if(dlg && dlg.close) dlg.close();
  lrcRefreshUI();
  try{
    if(bw.length) toast("가사 등록 완료 (금지어 후보: " + bw.join(", ") + ")", false);
    else toast("선택 가사 등록 완료", true);
  }catch(e){}
  // If opened while lyricsDlg is open, reflect immediately
  var lta = document.getElementById("lyricsTa");
  var ldl = document.getElementById("lyricsDlg");
  if(ldl && ldl.open && lta && lyricKey(lyricsCtx.title, lyricsCtx.artist) === k){
    lta.value = c.plainLyrics;
    var lm = document.getElementById("lyricsMsg");
    if(lm) lm.textContent = bw.length? "불러오기 완료 · 금지어 후보(" + bw.join(", ") + ") 확인 필요" : "LRCLIB 선택 가사 저장 완료";
  }
}

function lrcEnsureQueueBar(){
  var bar = document.getElementById("lrcQueueBar");
  if(bar) return bar;
  var pane = document.getElementById("pane-req");
  if(!pane) return null;
  bar = document.createElement("div");
  bar.id = "lrcQueueBar";
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "자동 가사 검색 상태");
  var sumRow = pane.querySelector(".sumrow");
  if(sumRow) pane.insertBefore(bar, sumRow);
  else pane.appendChild(bar);
  return bar;
}

function lrcRenderQueueBar(){
  var bar = lrcEnsureQueueBar();
  if(!bar) return;
  var cnt = lrcCountPending();
  var chips = "";
  if(cnt.loading) chips += '<span class="lrc-chip run">검색 중 ' + cnt.loading + '곡</span>';
  if(cnt.pending) chips += '<span class="lrc-chip warn">확인 필요 ' + cnt.pending + '곡</span>';
  if(cnt.found) chips += '<span class="lrc-chip ok">자동 등록 ' + cnt.found + '곡</span>';
  if(!cnt.loading &&!cnt.pending &&!cnt.found){
    chips = '<span class="lrc-chip">곡 등록 시 자동 검색</span>';
  }
  bar.innerHTML =
    '<span class="lrc-title">가사 자동 검색</span>' +
    '<label class="lrc-toggle"><input type="checkbox" ' + (lrcState.enabled? 'checked' : '') + ' onchange="lrcToggleEnabled(this.checked)"> 켜기</label>' +
    '<div class="lrc-chips">' + chips + '</div>' +
    '<div class="lrc-acts">' +
      '<button type="button" onclick="lrcOpenQueueDlg()">확인 필요 목록' + (cnt.pending? ' (' + cnt.pending + ')' : '') + '</button>' +
      '' +
    '</div>';
}

function lrcEnsureQueueDlg(){
  var d = document.getElementById("lrcQueueDlg");
  if(d) return d;
  d = document.createElement("dialog");
  d.id = "lrcQueueDlg";
  d.innerHTML =
    '<form method="dialog" class="dwrap">' +
      '<div class="dhead"><h2>자동 가사 확인 목록</h2><button type="submit">닫기</button></div>' +
      '<p class="hint hintlist">• 구별 어렵거나 못 찾은 곡 따로 보관<br>• 후보 선택·직접 입력 시 완료 처리</p>' +
      '<div class="lrc-tabs" role="tablist">' +
        '<button type="button" role="tab" data-ltab="pending" onclick="lrcSetQueueTab(\'pending\')">확인 필요</button>' +
        '<button type="button" role="tab" data-ltab="found" onclick="lrcSetQueueTab(\'found\')">자동 등록됨</button>' +
      '</div>' +
      '<div id="lrcQueueList" class="lrc-list"></div>' +
    '</form>';
  document.body.appendChild(d);
  d.addEventListener("click", function(e){
    var btn = e.target && e.target.closest? e.target.closest("[data-lrc-act]") : null;
    if(!btn) return;
    var act = btn.getAttribute("data-lrc-act");
    var key = btn.getAttribute("data-lrc-key");
    var it = lrcState.items[key];
    if(!it) return;
    if(act === "pick") lrcOpenPickDlg(it.title, it.artist);
    else if(act === "edit") openLyricsEditor(it.title, it.artist);
    else if(act === "remove") lrcRemoveItem(key);
  });
  return d;
}

function lrcSetQueueTab(t){
  lrcQueueTab = (t === "found")? "found" : "pending";
  lrcRenderQueueDlg();
}

function lrcOpenQueueDlg(tab){
  if(tab) lrcQueueTab = tab;
  var d = lrcEnsureQueueDlg();
  lrcRenderQueueDlg();
  if(d.showModal) d.showModal(); else d.setAttribute("open", "");
}

function lrcRenderQueueDlg(){
  var d = lrcEnsureQueueDlg();
  d.querySelectorAll("[data-ltab]").forEach(function(b){
    b.setAttribute("aria-selected", b.getAttribute("data-ltab") === lrcQueueTab? "true" : "false");
  });
  var box = document.getElementById("lrcQueueList");
  if(!box) return;
  var all = Object.keys(lrcState.items).map(function(k){ return lrcState.items[k]; }).filter(Boolean);
  all.sort(function(a, b){ return (b.updated || 0) - (a.updated || 0); });
  var list = (lrcQueueTab === "found")
? all.filter(function(x){ return x.status === "found"; })
    : all.filter(function(x){ return x.status === "ambiguous" || x.status === "missing" || x.status === "loading"; });

  if(!list.length){
    box.innerHTML = '<div class="lrc-empty">' +
      (lrcQueueTab === "found"? "자동 등록된 가사 없음" : "확인할 가사 항목 없음") +
      '</div>';
    return;
  }

  box.innerHTML = list.map(function(it){
    var ek = esc(it.key);
    var stLabel = it.status === "ambiguous"? "구별 필요" : it.status === "missing"? "가사 없음/오류" : it.status === "loading"? "검색 중…" : "자동 등록됨";
    var bwWarn = (it.status === "found" && it.bwWords && it.bwWords.length)
? '<div class="lrc-item-reason miss">금지어 후보 발견: ' + esc(it.bwWords.join(", ")) + '</div>' : '';
    var sub = it.status === "found"
? esc((it.trackName || it.title) + " — " + (it.artistName || it.artist || "가수 미상") + " · " + lrcFmtDur(it.duration) + " · " + (it.lines || 0) + "줄")
      : esc(it.artist || "아티스트 미입력");
    var reason = it.reason
? '<div class="lrc-item-reason' + (it.status === "missing"? " miss" : "") + '">' + esc(it.reason) + '</div>' : '';
    return '<div class="lrc-item">' +
      '<div class="lrc-item-head">' +
        '<span class="lrc-item-title">' + esc(it.title) + '</span>' +
        '<span class="lrc-badge ' + (it.bwWords && it.bwWords.length? 'flagged' : esc(it.status)) + '">' + stLabel + '</span>' +
      '</div>' +
      '<div class="lrc-item-sub">' + sub + '</div>' +
      reason + bwWarn +
      '<div class="lrc-item-acts">' +
        '<button type="button" data-lrc-act="pick" data-lrc-key="' + ek + '">' + (it.status === "found"? "다른 판본 보기" : "후보 고르기") + '</button>' +
        '<button type="button" data-lrc-act="pick" data-lrc-key="' + ek + '">곡명 수정</button>' +
        '<button type="button" data-lrc-act="edit" data-lrc-key="' + ek + '">가사 직접 확인</button>' +
        '<button type="button" data-lrc-act="remove" data-lrc-key="' + ek + '">목록에서 빼기</button>' +
      '</div>' +
    '</div>';
  }).join("");
}

function lrcEnsurePickDlg(){
  var d = document.getElementById("lrcPickDlg");
  if(d) return d;
  d = document.createElement("dialog");
  d.id = "lrcPickDlg";
  d.innerHTML =
    '<form method="dialog" class="dwrap">' +
      '<div class="dhead"><h2>LRCLIB 가사 후보 선택</h2><button type="submit">닫기</button></div>' +
      '<p id="lrcPickTarget" class="hint"></p>' +
      '<div class="lrc-search-row">' +
        '<input type="text" id="lrcPickTitle" placeholder="곡명" aria-label="검색할 곡명">' +
        '<input type="text" id="lrcPickArtist" placeholder="아티스트명 (선택)" aria-label="검색할 아티스트명">' +
        '<button type="button" onclick="lrcRename()">곡명 수정</button>' +
      '</div>' +
      '<p id="lrcPickMsg" class="hint"></p>' +
      '<div id="lrcPickList" class="lrc-list"></div>' +
      '<div class="acts" style="margin-top:12px">' +
        '<button type="button" onclick="lrcPickManual()">가사 직접 입력</button>' +
        '<button type="submit">보류(나중에 확인)</button>' +
      '</div>' +
    '</form>';
  document.body.appendChild(d);
  d.addEventListener("click", function(e){
    var b = e.target && e.target.closest? e.target.closest("[data-pick-act]") : null;
    if(!b) return;
    var act = b.getAttribute("data-pick-act");
    var idx = parseInt(b.getAttribute("data-pick-idx"), 10);
    if(act === "use") lrcApplyCandidate(lrcPickCtx.key, idx);
    else if(act === "preview"){
      var pv = document.getElementById("lrcPv-" + idx);
      if(pv){
        pv.hidden =!pv.hidden;
        b.textContent = pv.hidden? "미리보기" : "접기";
      }
    }
  });
  return d;
}

function lrcPickManual(){
  var dlg = document.getElementById("lrcPickDlg");
  if(dlg && dlg.close) dlg.close();
  openLyricsEditor(lrcPickCtx.title, lrcPickCtx.artist);
}

function lrcOpenPickDlg(title, artist){
  var d = lrcEnsurePickDlg();
  var t = String(title || "").trim(), a = String(artist || "").trim();
  var k = lyricKey(t, a);
  lrcPickCtx = { key: k, title: t, artist: a, candidates: lrcRuntimeCache[k] || [], loading: false, msg: "" };
  document.getElementById("lrcPickTarget").textContent = "대상 곡: " + ta(t, a);
  document.getElementById("lrcPickTitle").value = t;
  document.getElementById("lrcPickArtist").value = a;
  if(d.showModal) d.showModal(); else d.setAttribute("open", "");
  if(lrcPickCtx.candidates.length){
    lrcPickCtx.msg = "후보 " + lrcPickCtx.candidates.length + "건 · 알맞은 판본 선택";
    lrcRenderPickList();
  } else {
    lrcRunPickSearch();
  }
}

// 곡명·아티스트를 고쳐 신청곡·이벤트·검열 결과에 반영한 뒤 그 이름으로 검색
function lrcRename(){
  var t=String(document.getElementById("lrcPickTitle").value||"").trim(), a=String(document.getElementById("lrcPickArtist").value||"").trim();
  if(!t){ document.getElementById("lrcPickMsg").textContent="곡명 입력 필요"; return; }
  var old=lrcPickCtx.key, nk=lyricKey(t,a);
  if(t!==lrcPickCtx.title || a!==lrcPickCtx.artist){
    var all=songs.concat(results); events.forEach(function(ev){ all=all.concat(ev.entries||[]); });
    all.forEach(function(x){ if(x && lyricKey(x.title,x.artist)===old){ x.title=t; x.artist=a; } });
    moveLyrics([old],t,a); delete lrcState.items[old]; delete lrcRuntimeCache[old];
    lrcState.items[nk]={key:nk,title:t,artist:a,status:"missing",reason:"",candCount:0,updated:Date.now()};
    lrcSaveState(); save(); saveR(); saveE(); renderR(); renderE();
    lrcPickCtx.key=nk; lrcPickCtx.title=t; lrcPickCtx.artist=a;
    document.getElementById("lrcPickTarget").textContent="대상 곡: "+ta(t,a);
    lrcRefreshUI();
  }
  lrcRunPickSearch();
}
function lrcRunPickSearch(){
  var qt = String(document.getElementById("lrcPickTitle").value || "").trim();
  var qa = String(document.getElementById("lrcPickArtist").value || "").trim();
  if(!qt){
    document.getElementById("lrcPickMsg").textContent = "검색할 곡명 입력 필요";
    return;
  }
  lrcPickCtx.loading = true;
  lrcPickCtx.msg = "LRCLIB 검색 중…";
  lrcRenderPickList();
  lrcSearchRaw(qt, qa).then(function(raw){
    var cands = lrcScoreCandidates(raw, qt, qa);
    lrcPickCtx.loading = false;
    lrcPickCtx.candidates = cands;
    lrcRuntimeCache[lrcPickCtx.key] = cands;
    if(!cands.length){
      lrcPickCtx.msg = "조건에 맞는 가사 없음 (곡명 수정 또는 직접 입력)";
    } else {
      lrcPickCtx.msg = "후보 " + cands.length + "건 (재생 시간·줄 수 비교 후 선택)";
    }
    lrcRenderPickList();
  }).catch(function(){
    lrcPickCtx.loading = false;
    lrcPickCtx.candidates = [];
    lrcPickCtx.msg = "네트워크 오류 (인터넷·학교망 차단 확인)";
    lrcRenderPickList();
  });
}

function lrcRenderPickList(){
  var msgEl = document.getElementById("lrcPickMsg");
  var box = document.getElementById("lrcPickList");
  if(msgEl) msgEl.textContent = lrcPickCtx.msg || "";
  if(!box) return;
  if(lrcPickCtx.loading){
    box.innerHTML = '<div class="lrc-empty">가사 후보 불러오는 중…</div>';
    return;
  }
  if(!lrcPickCtx.candidates.length){
    box.innerHTML = '<div class="lrc-empty">표시할 가사 후보 없음</div>';
    return;
  }
  box.innerHTML = lrcPickCtx.candidates.map(function(c, i){
    var tags = [];
    if(c.titleMatch === "exact" && c.artistMatch === "exact") tags.push("제목·가수 일치");
    else if(c.titleMatch === "exact") tags.push("제목 일치");
    if(c.hasSynced) tags.push("동기화 가사 있음");
    return '<div class="lrc-item">' +
      '<div class="lrc-item-head">' +
        '<span class="lrc-item-title">' + esc(c.trackName) + ' — ' + esc(c.artistName) + '</span>' +
        (tags.length? '<span class="lrc-badge found">' + esc(tags.join(" · ")) + '</span>' : '') +
      '</div>' +
      '<div class="lrc-item-sub">' +
        (c.albumName? '앨범: ' + esc(c.albumName) + ' · ' : '') +
        esc(lrcFmtDur(c.duration)) + ' · ' + c.lines + '줄 (빈 줄 ' + c.blanks + '개)' +
      '</div>' +
      '<div class="lrc-item-acts">' +
        '<button type="button" data-pick-act="use" data-pick-idx="' + i + '">이 가사로 등록</button>' +
        '<button type="button" data-pick-act="preview" data-pick-idx="' + i + '">미리보기</button>' +
      '</div>' +
      '<div id="lrcPv-' + i + '" class="lrc-cand-preview" hidden>' + esc(c.plainLyrics) + '</div>' +
    '</div>';
  }).join("");
}

/* Hook lyrics dialog so users can trigger LRCLIB search manually from any song */
var _lrcEnsureLyricsDialog = ensureLyricsDialog;
ensureLyricsDialog = function(){
  var d = _lrcEnsureLyricsDialog.apply(this, arguments);
  if(!d.getAttribute("data-lrc-wired")){
    d.setAttribute("data-lrc-wired", "1");
    var taEl = d.querySelector("#lyricsTa");
    if(taEl) taEl.setAttribute("placeholder", "가사를 직접 붙여 넣거나 LRCLIB 자동 검색으로 불러온다.");
    var acts = d.querySelector(".acts");
    if(acts){
      var btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "LRCLIB 자동 검색";
      btn.onclick = function(){ lrcOpenPickDlg(lyricsCtx.title, lyricsCtx.artist); };
      acts.insertBefore(btn, acts.children[1] || null);
    }
  }
  return d;
};

/* Hook song registration (regular & event songs) to auto-search LRCLIB */
var _lrcSongIdsBefore = null;
var _lrcSongArmUntil = 0;
var _lrcEvIdsBefore = null;
var _lrcEvArmUntil = 0;

function lrcSnapshotSongs(){
  var m = {};
  (songs || []).forEach(function(s){ if(s && s.id) m[s.id] = 1; });
  return m;
}
function lrcSnapshotEvents(){
  var m = {};
  try{
    (getEv(year) || []).forEach(function(ev){
      (ev.entries || []).forEach(function(en){ if(en && en.id) m[en.id] = 1; });
    });
  }catch(e){}
  return m;
}

addSongHooks.record = function(run){   // 가사 저장용: 새로 추가된 곡 추적
  if(lrcState.enabled){
    _lrcSongIdsBefore = lrcSnapshotSongs();
    _lrcSongArmUntil = Date.now() + 60000;
  }
  try{ return run(); }
  finally{ _lrcSongIdsBefore = null; _lrcSongArmUntil = 0; }
};

var _lrcSave = save;
save = function(){
  var res = _lrcSave.apply(this, arguments);
  if(lrcState.enabled && _lrcSongIdsBefore && Date.now() <= _lrcSongArmUntil){
    var added = (songs || []).filter(function(s){ return s && s.id &&!_lrcSongIdsBefore[s.id]; });
    if(added.length){
      _lrcSongIdsBefore = null;
      _lrcSongArmUntil = 0;
      added.forEach(function(s){
        setTimeout(function(){ lrcAutoCheck(s.title, s.artist, {notify:false}); }, 50);
      });
    }
  }
  return res;
};

var _lrcAddEntry = addEntry;
addEntry = function(e, evId){
  if(lrcState.enabled){
    _lrcEvIdsBefore = lrcSnapshotEvents();
    _lrcEvArmUntil = Date.now() + 60000;
  }
  try{ return _lrcAddEntry.apply(this, arguments); }
  finally{ _lrcEvIdsBefore = null; _lrcEvArmUntil = 0; }
};

var _lrcSaveE = saveE;
saveE = function(){
  var res = _lrcSaveE.apply(this, arguments);
  if(lrcState.enabled && _lrcEvIdsBefore && Date.now() <= _lrcEvArmUntil){
    var added = [];
    try{
      (getEv(year) || []).forEach(function(ev){
        (ev.entries || []).forEach(function(en){
          if(en && en.id &&!_lrcEvIdsBefore[en.id]) added.push(en);
        });
      });
    }catch(e){}
    if(added.length){
      _lrcEvIdsBefore = null;
      _lrcEvArmUntil = 0;
      added.forEach(function(en){
        setTimeout(function(){ lrcAutoCheck(en.title, en.artist, {notify:false}); }, 50);
      });
    }
  }
  return res;
};

/* Show status badge on each song row inside #list */
function lrcBadgeHtml(title, artist){
  var k = lyricKey(title, artist);
  var it = lrcState.items[k];
  if(!it) return "";
  if(it.status!=="found" && it.status!=="loading" && lyricText(title,artist).trim()) return "";
  var ek = esc(k);
  if(it.status === "loading"){
    if(lrcInFlight[k]) return '<span class="lrc-badge loading">가사 검색 중…</span>';
    return '<button type="button" class="lrc-badge missing" data-lrc-row="pick" data-lrc-key="' + ek + '">가사 확인</button>';
  }
  if(it.status === "found"){
    if(it.bwWords && it.bwWords.length){
      return '<button type="button" class="lrc-badge flagged" data-lrc-row="edit" data-lrc-key="' + ek + '" title="금지어 후보: ' + esc(it.bwWords.join(", ")) + '">가사 금지어 후보</button>';
    }
    return '<button type="button" class="lrc-badge found" data-lrc-row="edit" data-lrc-key="' + ek + '">가사 자동 등록</button>';
  }
  if(it.status === "ambiguous"){
    var lbl = "가사 구별 필요" + (it.candCount? " (" + it.candCount + ")" : "");
    return '<button type="button" class="lrc-badge ambiguous" data-lrc-row="pick" data-lrc-key="' + ek + '">' + esc(lbl) + '</button>';
  }
  if(it.status === "missing"){
    return '<button type="button" class="lrc-badge missing" data-lrc-row="pick" data-lrc-key="' + ek + '">가사 없음</button>';
  }
  return "";
}

var _lrcXRowExtra = xRowExtra;
xRowExtra = function(s){
  var base = _lrcXRowExtra.apply(this, arguments);
  if(!s) return base;
  var b = lrcBadgeHtml(s.title, s.artist);
  if(!b) return base;
  return base + '<div class="p1meta">' + b + '</div>';
};

document.addEventListener("click", function(e){
  var btn = e.target && e.target.closest? e.target.closest("[data-lrc-row]") : null;
  if(!btn) return;
  var act = btn.getAttribute("data-lrc-row");
  var key = btn.getAttribute("data-lrc-key");
  var it = lrcState.items[key];
  if(!it) return;
  if(act === "edit") openLyricsEditor(it.title, it.artist);
  else if(act === "pick") lrcOpenPickDlg(it.title, it.artist);
});

/* Backup/restore integration for pending LRCLIB queue items */
var _lrcExtraObj = extraObj;
extraObj = function(){
  var o = _lrcExtraObj.apply(this, arguments) || {};
  o.lrcState = lrcState;
  return o;
};
var _lrcRestoreExtraObj = restoreExtraObj;
restoreExtraObj = function(o){
  var n = _lrcRestoreExtraObj.apply(this, arguments) || 0;
  if(o && o.lrcState && typeof o.lrcState === "object"){
    try{
      if(typeof o.lrcState.enabled === "boolean") lrcState.enabled = o.lrcState.enabled;
      if(o.lrcState.items && typeof o.lrcState.items === "object"){
        Object.keys(o.lrcState.items).forEach(function(k){
          var it = o.lrcState.items[k];
          if(it && it.title &&!lrcState.items[k]){
            lrcState.items[k] = it;
            n++;
          }
        });
      }
      lrcSaveState();
      lrcRenderQueueBar();
    }catch(e){}
  }
  return n;
};

/* Admin: download the complete runnable source package */
function admDownloadProgram(){
  var btn=document.getElementById("admProgramBtn"),msg=document.getElementById("admProgramMsg"),lnk=document.getElementById("admProgramLink");
  var name="아침방송음악_프로그램.zip";
  var files=[
    "index.html","blocker.html","README.md","package.json","serve.cjs","start.cmd",
    "css/core/01-font-scale.css","css/core/02-base.css","css/core/03-auto-ink.css","css/core/04-typography.css","css/core/05-dialogs.css","css/core/06-date-inputs.css","css/core/07-surfaces.css","css/core/08-seasonal-theme.css",
    "css/features/01-home-summary.css","css/features/02-script-calendar.css","css/features/03-lrclib-lyrics.css","css/features/04-suite-extensions.css","css/features/05-censor-buttons.css","css/features/06-game-blocker-win.css",
    "css/mac/01-fouc-guard.css","css/mac/02-dock.css","css/mac/03-desktop.css","css/mac/04-liquid-glass.css","css/mac/05-ui-fixes.css","css/mac/06-widget-shape.css","css/mac/07-glass-cards.css","css/mac/08-glass-finish.css",
    "js/core/01-app.js","js/core/02-auto-ink.js","js/core/03-feature-guide.js",
    "js/features/01-home-cooldown.js","js/features/02-script-calendar.js","js/features/03-lrclib-lyrics.js","js/features/04-suite-extensions.js","js/features/05-widget-fit.js","js/features/06-itunes-search.js","js/features/07-lyrics-fallback.js","js/features/08-catalog-search.js",
    "js/mac/01-fouc-fallback.js","js/mac/02-dock.js","js/mac/03-desktop.js","js/mac/04-liquid-glass.js","js/vendor/xlsx.js"
  ];
  function setMsg(text,bad){if(msg){msg.style.color=bad?"var(--bad)":"";msg.textContent=text;}}
  if(btn)btn.disabled=true;
  if(lnk)lnk.style.display="none";
  setMsg("프로그램 파일을 모으는 중… ("+files.length+"개)",false);
  var base=new URL("./",location.href);
  Promise.all(files.map(function(path){
    return fetch(new URL(path,base),{cache:"no-store"}).then(function(res){
      if(!res.ok)throw new Error(path+" · HTTP "+res.status);
      return res.arrayBuffer().then(function(buf){return {name:path,bytes:new Uint8Array(buf),at:Date.now()};});
    });
  })).then(function(entries){
    entries.push({name:".nojekyll",bytes:new Uint8Array(0),at:Date.now()});
    if(typeof buildZipBlob!=="function")throw new Error("ZIP 생성 도구를 찾지 못했습니다.");
    var blob=buildZipBlob(entries),url=URL.createObjectURL(blob),a=document.createElement("a");
    a.href=url;a.download=name;a.rel="noopener";document.body.appendChild(a);a.click();a.remove();
    if(lnk){lnk.href=url;lnk.download=name;lnk.style.display="inline-flex";}
    setTimeout(function(){try{URL.revokeObjectURL(url);}catch(e){}},60000);
    var kb=Math.max(1,Math.round(blob.size/1024)),size=kb>=1024?(kb/1024).toFixed(1)+"MB":kb+"KB";
    setMsg("전체 프로그램 ZIP 생성 완료 · "+entries.length+"개 파일 · "+size+". 압축을 푼 뒤 index.html을 여세요.",false);
    try{auditLog("백업","프로그램 ZIP 내려받기 ("+size+")");}catch(e){}
  }).catch(function(error){setMsg("프로그램 ZIP 생성 실패: "+(error&&error.message?error.message:"파일을 가져오지 못했습니다."),true);})
    .then(function(){if(btn)btn.disabled=false;});
}
function admDownloadHtml(){return admDownloadProgram();}

/* Initial mount */
lrcRenderQueueBar();
