

/* ---- 앱 데이터 저장소: 동기 메모리 캐시를 유지하면서 영구 저장은 IndexedDB에 기록 ---- */
var blockedRecords = Object.create(null), mem = Object.create(null), storeOK = false, storageBackend = "memory", appDB = null, appStoreName = "kv";
(function(){ try{ var ls=window.localStorage; for(var i=0;i<ls.length;i++){var k=ls.key(i);if(k&&k.indexOf("morningMusic.")===0)mem[k]=ls.getItem(k);} }catch(e){} })();
function showStoreWarning(title, body){ var b=document.getElementById("storeWarn"); if(!b)return; var t=document.getElementById("storeWarnTitle"), m=document.getElementById("storeWarnBody"); if(t)t.textContent=title; if(m)m.textContent=body; b.hidden=false; }
function storeFail(){ storeOK=false; showStoreWarning("저장에 실패완료.","변경 내용이 이 화면에만 남아 있을 수 있음. 계속되면 텍스트 백업을 열어 보관 권장."); }
function localFallback(){
  try{ var ls=window.localStorage, probe="__morningMusic_probe"; ls.setItem(probe,"1"); ls.removeItem(probe); storageBackend="localstorage"; storeOK=true; Object.keys(mem).forEach(function(k){diskValues[k]=mem[k];}); Object.keys(mem).forEach(function(k){try{if(ls.getItem(k)===null)ls.setItem(k,mem[k]);}catch(e){}}); showStoreWarning("IndexedDB를 사용할 수 없어 호환 저장소를 사용함.","브라우저의 localStorage에 저장함. 저장 한도는 IndexedDB보다 작을 수 있으니 정기 백업 권장."); }
  catch(e){ storageBackend="memory"; storeOK=false; showStoreWarning("브라우저 저장을 사용 불가.","변경 내용이 이 화면에만 남아 있을 수 있음. 닫기 전에 텍스트 백업을 열어 보관 권장."); }
}
var diskValues=Object.create(null), writeQueue=Promise.resolve(), failedKeys=Object.create(null);
function appIdbWrite(op,key,value){
  var task=writeQueue.then(function(){
    return new Promise(function(resolve,reject){
      if(!appDB){reject(Error("IndexedDB is not open"));return;}
      if(failedKeys[key]){reject(Error("다른 탭과 충돌한 기록."));return;}
      var tx,os,req,conflict=false;
      try{tx=appDB.transaction(appStoreName,"readwrite");os=tx.objectStore(appStoreName);req=os.get(key);}
      catch(e){reject(e);return;}
      req.onsuccess=function(){
        var actual=req.result===undefined?null:String(req.result);
        var expected=Object.prototype.hasOwnProperty.call(diskValues,key)?diskValues[key]:null;
        if(actual!==expected){conflict=true;failedKeys[key]=true;tx.abort();return;}
        if(op==="delete")os.delete(key);else os.put(value,key);
      };
      tx.oncomplete=function(){
        if(op==="delete")delete diskValues[key];else diskValues[key]=String(value);
        storeOK=true;resolve(true);
      };
      tx.onerror=tx.onabort=function(){reject(conflict?Error("다른 탭에서 같은 기록 변경 완료."):tx.error||Error("저장 실패"));};
    });
  });
  writeQueue=task.catch(function(){});
  return task;
}
function persistValue(k,v){
  if(storageBackend==="indexeddb"){ appIdbWrite("put",k,v).catch(function(e){if(e&&(e.name==="QuotaExceededError"||e.code===22||e.code===1014))recoverIndexedDBQuota(k,v);else if(e&&e.message.indexOf("다른 탭")>=0){storeFail();showStoreWarning("다른 탭과 저장 충돌이 발생완료.","이 탭의 변경 내용은 저장되지 않았음. 텍스트 백업을 보관한 뒤 새로고침 필요.");}else storeFail();}); }
  else if(storageBackend==="localstorage"){try{var ls=window.localStorage, old=Object.prototype.hasOwnProperty.call(diskValues,k)?diskValues[k]:null; if(ls.getItem(k)!==old){showStoreWarning("다른 탭과 저장 충돌이 발생완료.","현재 탭의 변경은 저장하지 않았음. 백업 후 새로고침 필요.");storeOK=false;return;} ls.setItem(k,v);diskValues[k]=v;storeOK=true;}catch(e){if(e&&(e.name==="QuotaExceededError"||e.code===22||e.code===1014))handleQuotaError(k,v);else{storageBackend="memory";storeFail();}}}
  else storeFail();
  if(loaded&&typeof checkStorageGuard==="function")checkStorageGuard(false);
  if(loaded&&typeof schedAuto==="function"&&!/^morningMusic\.(lastBackup|resetLock\.v1|auditLog\.v1|year|month|alertOn|guideSeen)$/.test(k))schedAuto();   // 백업 기록·잠금·감사 로그·보기 설정은 백업 대상이 아니므로 저장해도 자동 백업을 다시 부르지 않음(무한 반복 방지)
}
var store = {
  getItem: function(k){ return Object.prototype.hasOwnProperty.call(mem,k)? mem[k] : null; },
  setItem: function(k,v){ if(blockedRecords[k]){showStoreWarning("손상된 기록을 보호하고 있음.","기존 기록을 덮어쓰지 않았음. 백업을 확인.");return;} v=String(v);mem[k]=v;persistValue(k,v); },
  removeItem: function(k){ delete mem[k]; if(storageBackend==="indexeddb")appIdbWrite("delete",k).catch(storeFail); else if(storageBackend==="localstorage"){try{var ls=window.localStorage,old=Object.prototype.hasOwnProperty.call(diskValues,k)?diskValues[k]:null;if(ls.getItem(k)!==old){showStoreWarning("다른 탭과 저장 충돌이 발생완료.","삭제 안 함. 백업 후 새로고침 필요.");return;}ls.removeItem(k);delete diskValues[k];}catch(e){storeFail();}} },
  key: function(i){ return Object.keys(mem)[i]; },
  get length(){ return Object.keys(mem).length; }
};
function initPersistentStore(){
  return new Promise(function(resolve){
    function fallback(){ localFallback(); resolve(); }
    if(!window.indexedDB){ fallback(); return; }
    var req, settled=false;
    try{ req=window.indexedDB.open("morningMusicData",1); }catch(e){ fallback(); return; }
    function finish(){ if(!settled){ settled=true; resolve(); } }
    function fail(){ if(settled)return; settled=true; localFallback(); resolve(); }
    req.onupgradeneeded=function(){ if(!req.result.objectStoreNames.contains(appStoreName))req.result.createObjectStore(appStoreName); };
    req.onerror=req.onblocked=fail;
    req.onsuccess=function(){
      var db=req.result;
      if(settled){ db.close(); return; }
      var data=Object.create(null), tx, cur;
      try{ tx=db.transaction(appStoreName,"readonly");cur=tx.objectStore(appStoreName).openCursor(); }
      catch(e){ db.close();fail();return; }
      cur.onsuccess=function(ev){var c=ev.target.result;if(c){data[c.key]=String(c.value);c.continue();}};
      tx.onerror=tx.onabort=function(){db.close();fail();};
      tx.oncomplete=function(){
        var legacy=Object.keys(mem), keys=Object.keys(data), initialized=!!data["__mmInitialized"];
        function activate(){
          Object.keys(mem).forEach(function(k){delete mem[k];});
          Object.keys(data).forEach(function(k){if(k!=="__mmInitialized")mem[k]=data[k];});
          Object.keys(data).forEach(function(k){diskValues[k]=data[k];}); appDB=db; storageBackend="indexeddb";storeOK=true;
          db.onversionchange=function(){db.close();appDB=null;storeFail();};
          finish();
        }
        if(initialized){activate();return;} if(keys.length)legacy=[];
        var wt;
        try{wt=db.transaction(appStoreName,"readwrite");var os=wt.objectStore(appStoreName);
          os.put("1","__mmInitialized");data["__mmInitialized"]="1"; legacy.forEach(function(k){os.put(mem[k],k);data[k]=mem[k];});
        }catch(e){db.close();fail();return;}
        wt.oncomplete=activate;
        wt.onerror=wt.onabort=function(){db.close();fail();};
      };
    };
  });
}
var loaded = false;   // 저장된 데이터를 다 불러오기 전에는 저장하지 않음 (덮어쓰기 방지)
function showErr(m){
  var b = document.getElementById("errbar");
  if(b){ b.hidden = false; b.textContent = "화면 오류: " + m + " (오류 문구 전달)"; }
}
window.addEventListener("error", function(ev){ showErr(ev.message || "알 수 없는 오류"); });
window.addEventListener("unhandledrejection", function(ev){ showErr(String((ev.reason && ev.reason.message) || ev.reason || "알 수 없는 오류")); });
var KEY = "morningMusic.v1", RKEY = "morningMusic.results.v1", year = new Date().getFullYear(), month = new Date().getMonth()+1;
function skey(y, m){ return "morningMusic.songs."+y+"-"+pad2(m); }   // 신청곡 목록은 1개월 단위
function legacyMonth(y){ return y===new Date().getFullYear()? new Date().getMonth()+1 : 12; }   // 연 단위로 저장돼 있던 옛 데이터를 넣을 달
var songs = [], results = [], filters = [], query = "";   // filters: 비어 있으면 전체
var editId = "";
var SYM = {ok:"✓", tri:"△", x:"✕"}, LABEL = {ok:"통과", tri:"주의", x:"불가"};

function loadKey(k){
  var raw=store.getItem(k);if(raw===null)return [];
  try{var d=JSON.parse(raw);if(Array.isArray(d))return d;}catch(e){}
  blockedRecords[k]=true;
  showStoreWarning("저장된 기록의 형식이 올바르지 않음.","원본 기록을 덮어쓰지 않도록 저장을 중단완료. 백업을 확인.");
  return [];
}
var afterSave = function(){};   // 저장 함수 공통 후처리
function save(){ saveData(); afterSave(); }
function saveData(){ if(!loaded) return; try{ store.setItem(skey(year, month), JSON.stringify(songs)); }catch(e){ console.warn("저장 실패", e); } schedAuto(); scheduleCheck(); }
function saveR(){ saveRData(); afterSave(); }
function saveRData(){ if(!loaded) return; try{ store.setItem(RKEY, JSON.stringify(results)); }catch(e){ console.warn("저장 실패", e); } schedAuto(); scheduleCheck(); }
function esc(s){
  return String(s).replace(/[&<>"']/g,function(c){
    return {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c];
  });
}
function nz(x){ return String(x).normalize("NFC"); }   // 한글 표기 방식(NFC/NFD) 통일
/* 아티스트 비교 기준: 대소문자·공백은 무시하고, 괄호 안과 밖의 글을 순서 없이 묶어 비교합니다.
   "Imagine Dragons (이매진 드래곤스)" = "(이매진 드래곤스) Imagine Dragons" = "이매진 드래곤스 (Imagine Dragons)" = "Imagine (이매진 드래곤스) Dragons".
   밖의 글은 같은데 안의 글만 다르면(또는 그 반대) ‘같은 곡인지’ 묻고, 정해 준 대로 기억함(곡명별). */
var AAKEY = "morningMusic.artAlias.v1", artSame = {}, artDiff = {};
function artKey(a){
  var s0 = nz(a==null? "" : a), ins = [];
  var out = s0.replace(/[\(（]([^()（）]*)[\)）]/g, function(_, x){ ins.push(x); return " "; });
  var parts = [out].concat(ins).map(function(p){ return p.toLowerCase().replace(/\s+/g,""); }).filter(Boolean);
  parts = parts.filter(function(p, i){ return parts.indexOf(p)===i; }).sort();
  return parts.join("\u0001");
}
function artCanon(tkey, k){ if(!artSame) return k; for(var i=0;i<12;i++){ var v = artSame[tkey+"\u0002"+k]; if(!v || v===k) break; k = v; } return k; }
function mk(t,a){ var tkey = nz(t).toLowerCase().replace(/\s+/g,""); return tkey+"|"+artCanon(tkey, artKey(a)); }
function artRel(t, a, b){   // 같은 곡명에서 두 아티스트 표기의 관계: same(같음) / maybe(괄호 안 또는 밖 한쪽만 같아 물어봐야 함) / diff(다름)
  var tkey = nz(t).toLowerCase().replace(/\s+/g,""), ka = artKey(a), kb = artKey(b);
  if(artCanon(tkey, ka)===artCanon(tkey, kb)) return "same";
  if(artDiff && artDiff[tkey+"\u0002"+[ka, kb].sort().join("\u0003")]) return "diff";
  var pa = ka.split("\u0001"), pb = kb.split("\u0001");
  return pa.some(function(p){ return pb.indexOf(p)>-1; })? "maybe" : "diff";
}
function artDecide(title, items, same){   // '같은 곡' → 표기를 하나로 간주 / '다른 곡' → 다시 묻지 않음
  var tkey = nz(title).toLowerCase().replace(/\s+/g,""), keys = [];
  items.forEach(function(x){ if(!x.artist) return; var k = artKey(x.artist); if(keys.indexOf(k)<0) keys.push(k); });
  if(same){ var head = artCanon(tkey, keys[0]); keys.slice(1).forEach(function(k){ var c = artCanon(tkey, k); if(c!==head) artSame[tkey+"\u0002"+c] = head; }); }
  else{ for(var i=0;i<keys.length;i++) for(var j=i+1;j<keys.length;j++) artDiff[tkey+"\u0002"+[keys[i], keys[j]].sort().join("\u0003")] = 1; }
  saveArtMaps(); try{ lyricRekey(); }catch(e){} try{ periodicCheck(); }catch(e){}
}
function aaEnc(k){ return String(k).replace(/\u0001/g,"¦").replace(/\u0002/g,"‖").replace(/\u0003/g,"¶"); }
function aaDec(k){ return String(k).replace(/¦/g,"\u0001").replace(/‖/g,"\u0002").replace(/¶/g,"\u0003"); }
function aaRows(){ var r = [["종류","키","값"]]; Object.keys(artSame).forEach(function(k){ r.push(["같음", aaEnc(k), aaEnc(artSame[k])]); }); Object.keys(artDiff).forEach(function(k){ r.push(["다름", aaEnc(k), "1"]); }); return r; }
function aaMerge(rows){ var n = 0; rows.forEach(function(r){ var kind = String(r[0]==null? "" : r[0]).trim(), k = aaDec(r[1]==null? "" : r[1]); if(!k) return; if(kind==="같음"){ if(!(k in artSame)){ artSame[k] = aaDec(r[2]==null? "" : r[2]); n++; } } else if(kind==="다름"){ if(!artDiff[k]){ artDiff[k] = 1; n++; } } }); if(n) saveArtMaps(); return n; }
function saveArtMaps(){ try{ store.setItem(AAKEY, JSON.stringify({same:artSame, diff:artDiff})); }catch(e){} }
function loadArtMaps(){ try{ var v = store.getItem(AAKEY); if(v){ var o = JSON.parse(v); artSame = Object.assign(Object.create(null), o.same || {}); artDiff = Object.assign(Object.create(null), o.diff || {}); } }catch(e){} try{ lyricRekey(); }catch(e){} }
function sid(v){ v = String(v==null ? "" : v).trim(); return /^[A-Za-z0-9_.\-]{1,80}$/.test(v) ? v : ""; }   // 파일에서 들어오는 ID 검사 (조건에 안 맞으면 "" → 새 ID 발급)
function uid(){ return "s"+Date.now().toString(36)+Math.random().toString(36).slice(2,6); }

function showTab(t){
  ["req","res","ev","q","dash"].forEach(function(n){
    document.getElementById("pane-"+n).hidden = (n!==t);
    document.getElementById("tab-"+n).setAttribute("aria-selected", n===t);
  });
  if(t==="req") render(); else if(t==="res") renderR(); else if(t==="ev") renderE(); else if(t==="q") renderQ(); else renderDash();
}

/* ---- 검열 결과 DB ----
   기준은 '검열 결과 목록'(results) 하나. 신청곡·이벤트 항목의 검열 표시는 그 곡(곡명+아티스트명)의 결과를 보여 주는 복사본이고,
   ✓ △ ✕ 를 누르든 결과 목록에서 고치든 모두 commitResult() 한 곳을 거쳐 같은 곡의 모든 신청(전체 월·연도)에 즉시 같은 값이 포함됨.
   그래서 같은 곡의 값이 서로 달라지거나, 출처에 따라 취소가 되고 안 되는 일이 생기지 않음. */
var UNC_MSG = "같은 곡이 재생 완료로 표시된 곳이 있어 검열 결과를 해제하거나 삭제 불가. 재생 ○를 먼저 해제.";
var X_MSG = "같은 곡이 재생 완료로 표시된 곳이 있어 ✕로 변경 불가. 재생 ○를 먼저 해제.";
function upsertResult(title, artist, res, fromId){   // 결과 목록의 기록만 만들거나 고침 (신청곡·이벤트는 건드리지 않으므로 보통은 commitResult를 씀)
  var k = mk(title, artist), r = results.find(function(x){return mk(x.title,x.artist)===k});
  if(r){ r.result = res; r.title = title; r.artist = artist; r.at = Date.now(); }
  else{ var nr = {id:uid(), title:title, artist:artist, result:res, at:Date.now()}; if(fromId) nr.from = fromId; results.unshift(nr); }   // from: 이 기록을 처음 등록하게 한 신청(엑셀·직접 등록·복원 기록에는 없음)
}
var DELKEY = "morningMusic.resDeleted.v1", delKeys = [];   // 옛 버전의 삭제 이력: 새 버전으로 처음 열 때 한 번 정리하는 데만 쓰고 지움

/* 저장된 모든 신청곡(전체 달)과 이벤트 신청(전체 연도)을 한 번에 모아서 다룸 */
function openAll(){
  var A = {files:[], items:[], _idx:null};
  function addSongs(arr, key, cur){
    var f = {kind:"songs", key:key, data:arr, cur:cur, dirty:false}; A.files.push(f);
    arr.forEach(function(x){ A.items.push({it:x, ent:false, file:f}); });
  }
  addSongs(songs, skey(year, month), true);
  savedMonths().forEach(function(ym){
    if(ym.y===year && ym.m===month) return;
    var key = skey(ym.y, ym.m); addSongs(loadKey(key), key, false);
  });
  evYears().forEach(function(y){
    var arr = getEv(y), f = {kind:"events", y:y, data:arr, dirty:false}; A.files.push(f);
    arr.forEach(function(ev){ ev.entries.forEach(function(e){ A.items.push({it:e, ent:true, file:f, ev:ev}); }); });
  });
  A.holders = function(k){   // 곡명+아티스트명이 완전히 같은 모든 항목
    if(!A._idx){ A._idx = {}; A.items.forEach(function(h){ var kk = mk(h.it.title, h.it.artist); (A._idx[kk] = A._idx[kk] || []).push(h); }); }
    return A._idx[k] || [];
  };
  A.flush = function(){   // 바뀐 파일만 저장
    A.files.forEach(function(f){
      if(!f.dirty) return; f.dirty = false;
      if(f.kind==="songs"){ if(f.cur) save(); else{ try{ store.setItem(f.key, JSON.stringify(f.data)); }catch(e){ console.warn("저장 실패", e); } } }
      else{ if(f.y===year) saveE(); else{ try{ store.setItem(evkey(f.y), JSON.stringify(f.data)); }catch(e){ console.warn("저장 실패", e); } } }
    });
    schedAuto(); scheduleCheck();
  };
  return A;
}
function itCen(h){ return (h.ent? h.it.result : h.it.censor) || ""; }
function itSetCen(h, v){   // 재생 완료(○) 기록이 있는 신청은 재생 기록·시각을 그대로 두고 검열 값만 바꿈
  if(h.it.play==="o"){ if(h.ent) h.it.result = v; else h.it.censor = v; }
  else if(h.ent) entCensorLocal(h.it, v); else applyCensor(h.it, v);
  h.file.dirty = true;
}

/* 검열 결과를 바꾸는 유일한 길: 결과 목록의 기록 + 같은 곡의 모든 신청. v="" 는 기록 삭제(검열 해제) */
/* ---- 앱 안 확인창: 브라우저 기본 확인창(confirm) 대신 사용. 여러 개가 겹치면 차례로 보여 줌 ---- */
var cfmQ = [], cfmBusy = false, cfmCur = null;
function appConfirm(msg, onOk, onCancel, labels){
  cfmQ.push({msg:msg, ok:onOk, cancel:onCancel, labels:labels||{}});
  if(!cfmBusy) cfmNext();
}
function cfmNext(){
  var it = cfmQ.shift(); if(!it){ cfmBusy = false; return; }
  cfmBusy = true; cfmCur = it;
  var d = document.getElementById("appCfmDlg");
  if(!d){
    d = document.createElement("dialog"); d.id = "appCfmDlg"; d.setAttribute("aria-labelledby","appCfmMsg");
    d.innerHTML = '<div class="dwrap"><p id="appCfmMsg" style="white-space:pre-wrap;margin:0 0 14px;line-height:1.55"></p><div class="acts"><button type="button" id="appCfmNo"></button> <button type="button" id="appCfmYes" class="pick"></button></div></div>';
    document.body.appendChild(d);
    d.addEventListener("cancel", function(e){ e.preventDefault(); cfmDone(false); });   // ESC = 취소
  }
  document.getElementById("appCfmMsg").textContent = it.msg;
  var no = document.getElementById("appCfmNo"), yes = document.getElementById("appCfmYes");
  no.textContent = it.labels.no || "취소"; yes.textContent = it.labels.yes || "확인";
  no.onclick = function(){ cfmDone(false); }; yes.onclick = function(){ cfmDone(true); };
  openD("appCfmDlg"); try{ yes.focus(); }catch(e){}
}
function cfmDone(ok){
  var it = cfmCur; if(!it) return; cfmCur = null; closeD("appCfmDlg");
  try{ if(ok){ if(it.ok) it.ok(); } else if(it.cancel) it.cancel(); }
  finally{ if(!cfmCur){ cfmBusy = false; if(cfmQ.length) cfmNext(); } }
}
/* 재생된 곡을 바꿀 때의 확인: 하던 동작을 한 번 멈추고 앱 확인창으로 묻고, 확인하면 같은 동작을 다시 실행 */
var playedForce = false, playedPending = null;
function askPlayed(n, what){ if(!n || playedForce) return true; if(!playedPending) playedPending = {n:n, what:what}; return false; }
function withPlayedAsk(fn){
  return function(){
    var self = this, args = arguments; playedPending = null;
    var r = fn.apply(self, args), p = playedPending; playedPending = null;
    if(p) appConfirm("이미 재생된 곡 ("+p.n+"건). 그래도 "+p.what+" 진행?\n재생 기록은 그대로 두고 검열 값만 바꿉니다.", function(){
      playedForce = true; try{ fn.apply(self, args); }finally{ playedForce = false; }
    });
    return r;
  };
}
function commitResult(A, title, artist, v, force, fromId){
  var k = mk(title, artist), hs = A.holders(k);
  var played = hs.filter(function(h){ return h.it.play==="o"; }).length;
  if((v==="" || v==="x") && played &&!force &&!askPlayed(played, v===""? "검열 결과를 해제할" : "✕로 바꿀")) return {ok:false, msg:"", pending:true};
  var had = findResult(title, artist);
  if(v==="" && (had || hs.some(function(h){ return itCen(h); }))) setUndo(title, artist, had, hs);   // 해제·삭제 직후 몇 초간 되돌리기
  if(v==="") removeResultByKey(k); else upsertResult(had? had.title : title, had? had.artist : artist, v, fromId);
  var n = 0;
  hs.forEach(function(h){ if(itCen(h)!==v){ itSetCen(h, v); n++; } });
  return {ok:true, n:n};
}
/* 신청을 지울 때: 그 신청이 검열 결과 목록에 등록하게 한 곡이면 결과 기록도 함께 지움.
   같은 곡의 다른 신청이 남아 있으면 기록은 두고 '등록한 신청' 표시만 남은 신청으로 넘김. 엑셀·직접 등록한 기록(표시 없음)은 항상 그대로 둠 */
function dropResultsFrom(removed){
  var A = openAll(), done = 0;
  removed.forEach(function(it){
    var r = results.find(function(x){ return x.from===it.id; });
    if(!r) return;
    var hs = A.holders(mk(r.title, r.artist));
    if(hs.length){ r.from = hs[0].it.id; return; }
    results = results.filter(function(x){ return x!==r; }); done++;
  });
  if(done){ saveR(); try{ note("지운 신청이 등록했던 검열 결과 "+done+"곡도 함께 삭제 완료."); }catch(e){} }
  return {done:done};
}
/* ---- 초기화 (비밀번호 보호) ----
   초기화 버튼 → 확인창 → 지울 데이터 선택 → 비밀번호.
   비밀번호는 처음부터 있는 것이 아니라 ‘비밀번호 등록’으로 한 번만 만들며, 등록하면 버튼이 사라지고 변경·삭제 불가. */
var _sha = (function(){
  var K = [], H0 = [], n = 2, c = 0;
  function isP(x){ for(var i=2;i*i<=x;i++) if(x%i===0) return false; return true; }
  while(c<64){ if(isP(n)){ if(c<8) H0[c] = (Math.pow(n,1/2)%1)*4294967296|0; K[c] = (Math.pow(n,1/3)%1)*4294967296|0; c++; } n++; }
  function rr(x,k){ return (x>>>k)|(x<<(32-k)); }
  return function(msg){
    var u = unescape(encodeURIComponent(msg)), b = [], i, j;
    for(i=0;i<u.length;i++) b.push(u.charCodeAt(i));
    var bl = b.length*8; b.push(0x80); while(b.length%64!==56) b.push(0);
    for(i=7;i>=0;i--) b.push(i>3? 0 : (bl>>>(8*i))&255);
    var H = H0.slice(), w = new Array(64);
    for(var o=0;o<b.length;o+=64){
      for(j=0;j<16;j++) w[j] = (b[o+4*j]<<24)|(b[o+4*j+1]<<16)|(b[o+4*j+2]<<8)|b[o+4*j+3];
      for(j=16;j<64;j++){ var s0 = rr(w[j-15],7)^rr(w[j-15],18)^(w[j-15]>>>3), s1 = rr(w[j-2],17)^rr(w[j-2],19)^(w[j-2]>>>10); w[j] = (w[j-16]+s0+w[j-7]+s1)|0; }
      var a=H[0],bb=H[1],cc=H[2],d=H[3],e=H[4],f=H[5],g=H[6],h=H[7];
      for(j=0;j<64;j++){
        var S1 = rr(e,6)^rr(e,11)^rr(e,25), ch = (e&f)^(~e&g), t1 = (h+S1+ch+K[j]+w[j])|0;
        var S0 = rr(a,2)^rr(a,13)^rr(a,22), mj = (a&bb)^(a&cc)^(bb&cc), t2 = (S0+mj)|0;
        h=g; g=f; f=e; e=(d+t1)|0; d=cc; cc=bb; bb=a; a=(t1+t2)|0;
      }
      H[0]=(H[0]+a)|0; H[1]=(H[1]+bb)|0; H[2]=(H[2]+cc)|0; H[3]=(H[3]+d)|0; H[4]=(H[4]+e)|0; H[5]=(H[5]+f)|0; H[6]=(H[6]+g)|0; H[7]=(H[7]+h)|0;
    }
    return H.map(function(x){ return ("00000000"+(x>>>0).toString(16)).slice(-8); }).join("");
  };
})();
var PW_ITER = 150000, PW_ALG = "PBKDF2-SHA256", PW_VER = 2;
function pwHash(pw, salt){ var h = _sha(salt+"|"+pw); for(var i=0;i<3000;i++) h = _sha(h+salt+pw); return h; }   // 구형 해시 자동 마이그레이션 검증 전용
function pwHasSubtle(){ return !!(window.crypto && crypto.subtle && typeof crypto.getRandomValues==="function" && typeof TextEncoder!=="undefined"); }
function pwBytesToHex(buf){ var a = new Uint8Array(buf), out = ""; for(var i=0;i<a.length;i++) out += ("0"+a[i].toString(16)).slice(-2); return out; }
function pwHexToBytes(hex){ var s = String(hex||""), n = Math.floor(s.length/2), out = new Uint8Array(n); for(var i=0;i<n;i++) out[i] = parseInt(s.slice(i*2, i*2+2), 16) || 0; return out; }
function pwEqConst(a, b){ var sa = String(a||""), sb = String(b||""); if(sa.length!==sb.length) return false; var diff = 0; for(var i=0;i<sa.length;i++) diff |= sa.charCodeAt(i)^sb.charCodeAt(i); return diff===0; }
function pwSaltHex(len){ var n = len || 16, a = new Uint8Array(n); crypto.getRandomValues(a); return pwBytesToHex(a); }
async function pwDeriveHex(pw, saltHex, iter){
  var enc = new TextEncoder();
  var key = await crypto.subtle.importKey("raw", enc.encode(String(pw||"")), {name:"PBKDF2"}, false, ["deriveBits"]);
  var bits = await crypto.subtle.deriveBits({name:"PBKDF2", salt:pwHexToBytes(saltHex), iterations:iter, hash:"SHA-256"}, key, 256);
  return pwBytesToHex(bits);
}
async function pwMakeRecord(pw){
  if(!pwHasSubtle()) throw new Error("이 브라우저 환경에서는 Web Crypto 암호화를 사용할 수 없습니다. HTTPS 또는 localhost 환경에서 다시 시도하세요.");
  var salt = pwSaltHex(16);
  var hash = await pwDeriveHex(pw, salt, PW_ITER);
  return {v:PW_VER, alg:PW_ALG, iter:PW_ITER, s:salt, h:hash};
}
async function pwVerifyRecord(pw, r){
  if(!r || !r.s || !r.h) return {ok:false, legacy:false};
  if(Number(r.v)===PW_VER && r.alg===PW_ALG){
    if(!pwHasSubtle()) throw new Error("Web Crypto 암호화를 지원하지 않는 환경입니다. HTTPS 또는 localhost에서 열어 주세요.");
    var iter = Math.max(10000, Math.min(1000000, Number(r.iter) || PW_ITER));
    var got = await pwDeriveHex(pw, r.s, iter);
    return {ok:pwEqConst(got, String(r.h)), legacy:false};
  }
  return {ok:pwEqConst(pwHash(pw, r.s), String(r.h)), legacy:true};
}
var PWKEY = "morningMusic.resetPw.v1", rstSel = null;
var LKKEY = "morningMusic.resetLock.v1", LK_STEPS = [30, 60, 300, 900, 3600];   // 잠금(초): 5번 틀리면 30초 → 이후 틀릴 때마다 1분 → 5분 → 15분 → 1시간
function lockRec(){   // until·t는 밀리초 시각이라 |0(32비트)로 읽으면 값이 잘려 잠금이 풀렸음 → Number로 읽음
  var best = null;
  [function(){ return store.getItem(LKKEY); }, function(){ return window.localStorage.getItem(LKKEY); }].forEach(function(g){
    try{ var v = g(); if(v){ var o = JSON.parse(v), c = {fails:(Number(o.fails)||0), level:(Number(o.level)||0), until:(Number(o.until)||0), t:(Number(o.t)||0)}; if(!best || c.t>=best.t) best = c; } }catch(e){}
  });
  return best || {fails:0, level:0, until:0, t:0};
}
function saveLock(r){ r.t = Date.now(); var s = JSON.stringify(r); try{ store.setItem(LKKEY, s); }catch(e){ console.warn("저장 실패", e); } try{ window.localStorage.setItem(LKKEY, s); }catch(e){} }   // 저장소 + 동기 localStorage 이중 기록
function fmtWait(sec){ sec = Math.ceil(sec); var h = Math.floor(sec/3600), m = Math.floor(sec%3600/60), s = sec%60, o = []; if(h) o.push(h+"시간"); if(m) o.push(m+"분"); if(s &&!h) o.push(s+"초"); return o.join(" ") || "0초"; }
function lockMsg(){ var r = lockRec(), now = Date.now(); return now<r.until? "비밀번호를 여러 번 틀려서 잠겼음. "+fmtWait((r.until-now)/1000)+" 뒤에 재시도 필요." : ""; }
function pwRec(){ try{ var v = store.getItem(PWKEY); return v? JSON.parse(v) : null; }catch(e){ return null; } }
function hasPw(){ var r = pwRec(); return!!(r && r.s && r.h); }
function updateResetUI(){
  try{ if(curView==="admin") admRenderPwBox(); }catch(e){}
}
var pwArmed = false;



var RST_OPTS = [{k:"songs", t:"신청곡 (모든 달)"}, {k:"events", t:"이벤트 (모든 연도)"}, {k:"res", t:"검열 결과 목록 (남아 있는 신청곡·이벤트의 검열 표시도 함께 풀림)"}, {k:"lyrics", t:"등록된 가사"}, {k:"bad", t:"금지어 목록 (기본 목록으로 되돌림)"}, {k:"extra", t:"방송 편성·곡 링크"}, {k:"club", t:"방송반 정보 (기본 정보·인수인계 메모와 파일)"}, {k:"board", t:"보드 (공지·할 일·메모)"}, {k:"files", t:"파일 보관함 (업로드한 별도 파일)"}];





var lkT = 0;
function lkTick(){   // 잠긴 동안 남은 시간을 1초마다 갱신하고, 풀리면 메시지를 지움
  clearTimeout(lkT);
  var m = document.getElementById("rstMsg2"), d = document.getElementById("rstDlg"), lm = lockMsg();
  if(!m ||!d ||!d.open) return;
  var go = document.getElementById("rstRunBtn"); if(go) go.disabled =!!lm;
  if(lm){ m.textContent = lm; m.setAttribute("data-lk","1"); lkT = setTimeout(lkTick, 1000); }
  else if(m.getAttribute("data-lk")){ m.textContent = ""; m.removeAttribute("data-lk"); }
}

function doReset(sel){
  var A = openAll(), names = [];
  if(sel.res){   // 검열 결과만 지우면 남는 신청의 검열 표시도 풀어야 다시 채워지지 않음
    A.items.forEach(function(h){ if((h.ent?!sel.events :!sel.songs) && itCen(h)) itSetCen(h, ""); });
    A.flush();
  }
  if(sel.songs){ savedMonths().forEach(function(ym){ store.removeItem(skey(ym.y, ym.m)); }); store.removeItem(skey(year, month)); songs = []; names.push("신청곡"); }
  if(sel.events){ evYears().forEach(function(y){ store.removeItem(evkey(y)); }); store.removeItem(evkey(year)); store.removeItem(STKEY); events = []; evOpen = ""; names.push("이벤트"); }
  if(sel.res){ results = []; notDup = []; delKeys = []; artSame = {}; artDiff = {}; store.removeItem(RKEY); store.removeItem(NDKEY); store.removeItem(DELKEY); store.removeItem(AAKEY); names.push("검열 결과"); }
  if(sel.lyrics){ lyricDB = []; store.removeItem(LYKEY); names.push("가사"); }
  if(sel.bad){ badWords = BAD_DEFAULT.slice(); store.removeItem(BWKEY); names.push("금지어"); }
  if(sel.extra){ bcQ = []; songLinks = []; lkVer++; [QKEY,LNKKEY,HISTKEY,FLTKEY,"morningMusic.phrases.v1"].forEach(function(k){ store.removeItem(k); }); try{ fuLinks.dates = {}; saveFuLinks(); }catch(e){} names.push("방송 편성·링크"); }
  if(sel.club){ hov.files.forEach(function(f){ cdb.remove(HOVFILE+f.id); }); club = {info:{}, members:[], duty:[], weekly:{}, prefs:{}}; cdb.remove(CLUBKEY); hov = {memo:"", html:"", files:[]}; cdb.remove(HOVKEY); chShown = null; try{ bcLog = {items:BCL_DEFAULTS.map(function(t,i){ return {id:"d"+(i+1), text:t}; }), logs:{}}; store.removeItem(BCLKEY); }catch(e){} names.push("방송반 정보"); }
  if(sel.board){ board = {items:[]}; store.removeItem(BKEY); names.push("보드"); }
  if(sel.files){ try{ fuClearAll(); fuLinks = {songs:{}, dates:{}}; store.removeItem(FU_LINK_KEY); fuBulkSel = {}; }catch(e){} names.push("파일 보관함"); }
  undoSnap = null; hideUndoBar();
  render(); renderE(); renderR(); try{ updateDupBtn(); }catch(e){}
  try{ if(typeof auditLog==="function" && names.length) auditLog("초기화", "초기화 완료: "+names.join(", ")); }catch(e){}
  return names;
}
/* ---- 되돌리기: 검열 해제·결과 삭제 직후 8초 동안 되돌릴 수 있음 ---- */
var undoSnap = null, qUndoSnap = null, undoT = 0;
function setUndo(title, artist, had, hs){
  qUndoSnap = null;
  undoSnap = {title:title, artist:artist,
    rec: had? {id:had.id, title:had.title, artist:had.artist, result:had.result, at:had.at, from:had.from} : null,
    items: hs.map(function(h){ return {id:h.it.id, cen:itCen(h), play:h.it.play||"", pAt:h.it.playedAt}; })};
  var n = undoSnap.items.filter(function(x){ return x.cen; }).length;
  showUndoBar("‘"+title+"’ 검열 해제 완료"+(n>1? " (신청 "+n+"건)" : "")+".");
}
function showUndoBar(text){
  var b = document.getElementById("undoBar");
  if(!b){
    b = document.createElement("div"); b.id = "undoBar"; b.setAttribute("role","status");
    b.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);bottom:calc(16px + env(safe-area-inset-bottom,0px));z-index:2147483647;background:var(--panel);color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:10px 14px;box-shadow:0 4px 18px rgba(0,0,0,.28);display:flex;gap:12px;align-items:center;max-width:92vw";
    b.innerHTML = '<span id="undoTxt"></span><button type="button" onclick="undoLast()">되돌리기</button>';
  }
  var dl = document.querySelectorAll("dialog[open]"), host = dl.length? dl[dl.length-1] : document.body;   // 창이 열려 있으면 그 안에 띄워야 가려지지 않음
  host.appendChild(b);
  document.getElementById("undoTxt").textContent = text; b.style.display = "flex";
  clearTimeout(undoT); undoT = setTimeout(hideUndoBar, 8000);
}
function hideUndoBar(){ var b = document.getElementById("undoBar"); if(b) b.style.display = "none"; clearTimeout(undoT); }
function undoLast(){
  if(qUndoSnap){
    var q = qUndoSnap; qUndoSnap=null; hideUndoBar();
    var A0=openAll(); A0.holders(q.key).forEach(function(h){ var x=q.items[h.it.id]; if(!x) return; if(x.play) h.it.play=x.play; else delete h.it.play; if(x.pAt!=null) h.it.playedAt=x.pAt; else delete h.it.playedAt; h.file.dirty=true; });
    var qe=bcQ.find(function(e){return e.id===q.qid}); if(qe) qe.done=q.done;
    A0.flush(); saveQ(); render(); renderE(); renderQ(); return;
  }
  var u = undoSnap; if(!u) return; undoSnap = null; hideUndoBar();
  var A = openAll(), byId = {}; u.items.forEach(function(x){ byId[x.id] = x; });
  if(u.rec){ var cur = findResult(u.rec.title, u.rec.artist); if(cur) cur.result = u.rec.result; else results.unshift({id:u.rec.id, title:u.rec.title, artist:u.rec.artist, result:u.rec.result, at:u.rec.at, from:u.rec.from}); }
  A.holders(mk(u.title, u.artist)).forEach(function(h){
    var x = byId[h.it.id]; if(!x) return;
    if(h.ent) h.it.result = x.cen; else h.it.censor = x.cen;
    if(x.play) h.it.play = x.play; else delete h.it.play;
    if(x.pAt!=null) h.it.playedAt = x.pAt; else delete h.it.playedAt;
    h.file.dirty = true;
  });
  A.flush(); saveR(); render(); renderE(); renderR();
}
/* 모든 항목의 검열 표시를 결과 목록(기준)에 맞춤. 결과 목록에 아직 없는 곡의 검열 표시(복원·옛 데이터)는 목록에 채움 */
function reconcile(A){
  var idx = {}, changed = 0, adopted = 0, held = 0;
  results.forEach(function(r){ idx[mk(r.title, r.artist)] = r; });
  A.items.forEach(function(h){
    var it = h.it, k = mk(it.title, it.artist), cur = itCen(h), r = idx[k];
    if(r){
      if(cur!==r.result){
        itSetCen(h, r.result); changed++;
      }
    }else if(cur){
      var rec = {id:uid(), title:it.title, artist:it.artist, result:cur, at:Date.now(), from:it.id};
      results.unshift(rec); idx[k] = rec; adopted++;
    }
  });
  return {changed:changed, adopted:adopted, held:held};
}
/* 자동 확인: 곡·검열 결과·이벤트가 바뀔 때마다(저장 직후 0.4초 뒤) 한 번 돌림. 예전에는 1분마다 돌렸음 */
var chkT = 0, inChk = false;
function scheduleCheck(){ if(inChk ||!loaded) return; clearTimeout(chkT); chkT = setTimeout(function(){ chkT = 0; try{ periodicCheck(); }catch(e){} }, 400); }
function periodicCheck(){   // 결과 목록 기준으로 맞추기 + 겹치는 곡 확인 (점검 중에 일어난 저장은 다시 예약하지 않아 반복되지 않음)
  if(!loaded || inChk) return;
  inChk = true; clearTimeout(chkT); chkT = 0;
  try{ runCheck(); }finally{ inChk = false; }
}
function runCheck(){
  var A = openAll(), s = reconcile(A); A.flush();
  var b = dedupe(results), merged = b.removed;
  if(merged) results = b.list;
  if(s.adopted || merged) saveR();
  var tg = titleDupes().length, d = new Date(), el = document.getElementById("chkInfo");
  if(el) el.textContent = "자동 확인 "+pad2(d.getHours())+":"+pad2(d.getMinutes())+" · 곡명만 같은 곡 "+tg+"그룹"
    + (s.changed? " · 결과 목록과 달랐던 신청 "+s.changed+"건을 맞춤" : "")
    + (s.adopted? " · 목록에 없던 검열 "+s.adopted+"곡을 목록에 채움" : "")
    + (merged? " · 완전히 같은 곡 "+merged+"곡을 하나로 합침" : "")
    + (s.held? " · 재생 완료된 곡이라 ✕로 못 바꾼 신청 "+s.held+"건" : "")
    + " (바꿀 때마다 확인)";
  updateDupBtn();
  if(s.changed || s.adopted || merged){ render(); renderE(); renderR(); }
}
function removeResultByKey(k){
  results = results.filter(function(x){return mk(x.title,x.artist)!==k});
}
function findResult(title, artist){
  var k = mk(title, artist);
  return results.find(function(x){return mk(x.title,x.artist)===k});
}

/* ---- 신청곡 ---- */
function applyCensor(s, v){
  var prev = s.censor;
  s.censor = v;
  if(v==="x") s.play = "x";            // 가위표면 재생 여부도 즉시 가위표
  else if(prev==="x") s.play = "";
  if(s.play!=="o") delete s.playedAt;
}
/* ---- 신청곡 목록 검색 / 필터 / 정렬 ---- */
var rq = "", rf = {c:[], p:[], k:[]}, sortMode = "reg";
var RF_OPTS = {
  c:[["","전체"],["ok","✓ 통과"],["tri","△ 주의"],["x","✕ 불가"],["none","미검열"]],
  p:[["","전체"],["o","○ 재생"],["x","✕ 안 함"],["none","미재생"]],
  k:[["","전체"],["req","신청곡"],["pick","선곡"]]
};
var RF_ID = {c:"fc", p:"fp", k:"fk"};
function renderReqChips(){
  Object.keys(RF_OPTS).forEach(function(g){
    document.getElementById(RF_ID[g]).innerHTML = RF_OPTS[g].map(function(o){
      var on = o[0]===""? rf[g].length===0 : rf[g].indexOf(o[0])>-1;
      return '<button type="button" aria-pressed="'+on+'" onclick="toggleRf(\''+g+'\',\''+o[0]+'\')">'+o[1]+'</button>';
    }).join("");
  });
}
function songMemoTarget(id){
  if(String(id).indexOf("ev-")===0){ var eid=String(id).slice(3), found=null; evYears().some(function(y){ var arr=getEv(y); return arr.some(function(ev){ var e=ev.entries.find(function(x){return x.id===eid}); if(e){found={it:e, ev:ev, y:y, arr:arr}; return true;} return false; }); }); return found; }
  var s=songs.find(function(x){return x.id===id}); return s? {it:s, ev:null, y:year} : null;
}
function openSongMemo(id){
  var t=songMemoTarget(id); if(!t) return;
  xdlg("songMemoDlg", '<div class="dwrap"><div class="dhead"><h2>신청곡별 메모</h2><button type="button" onclick="closeD(\'songMemoDlg\')">닫기</button></div><p class="hint">'+esc(t.it.title)+(t.it.artist?' · '+esc(t.it.artist):'')+'</p><textarea id="songMemoTa" rows="5" maxlength="1000" style="width:100%;box-sizing:border-box;font:inherit">'+esc(t.it.memo||"")+'</textarea><div class="acts"><button type="button" class="pick" onclick="saveSongMemo(\''+esc(id)+'\')">저장</button></div></div>');
  openD("songMemoDlg");
}
function saveSongMemo(id){
  var t=songMemoTarget(id); if(!t) return; var v=nz(document.getElementById("songMemoTa").value).trim().slice(0,1000);
  if(v) t.it.memo=v; else delete t.it.memo;
  if(t.ev){ if(t.y===year) saveE(); else{ store.setItem(evkey(t.y),JSON.stringify(t.arr)); schedAuto(); } } else save();
  closeD("songMemoDlg"); render(); renderE(); note("신청곡 메모 저장 완료.");
}
function toggleRf(g, v){
  if(v===""){ rf[g] = []; }                       // 전체를 누르면 전체만 표시
  else{
    var i = rf[g].indexOf(v);
    if(i>-1) rf[g].splice(i,1); else rf[g].push(v);   // 중복 선택
  }
  render();
}
function songVal(s, g){
  if(g==="c") return s.censor || "none";
  if(g==="p") return s.play || "none";
  return s.requested===true? "req" : s.requested===false? "pick" : "unk";
}
function passes(s){
  var q = nz(rq).trim().toLowerCase();
  if(q && nz(s.title).toLowerCase().indexOf(q)<0 && nz(s.artist).toLowerCase().indexOf(q)<0) return false;
  for(var g in rf){ if(rf[g].length && rf[g].indexOf(songVal(s,g))<0) return false; }
  return true;
}
function timeVal(s){
  if(!s.reqTime) return Infinity;
  return parseInt(s.reqTime.slice(0,2),10)*60 + parseInt(s.reqTime.slice(3),10);
}
function evOverlaps(ev){   // 이벤트 기간이 지금 보는 달과 겹치는지
  if(ev.archived) return false;
  var first = year+"-"+pad2(month)+"-01", last = year+"-"+pad2(month)+"-"+pad2(new Date(year, month, 0).getDate());
  var st = String(ev.start || ev.date || "").slice(0,10), en = String(ev.end || "").slice(0,10) || st;
  if(!st){ if(!ev.at) return false; var d = new Date(ev.at); st = en = d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-15"; }   // 날짜 없는 이벤트는 만든 달에 표시
  return st<=last && en>=first;
}
function eventRows(){   // 이벤트 목록의 신청곡을 신청곡 목록 형태로 (읽기 전용)
  var rows = [];
  [year-1, year].forEach(function(y){
    var arr = getEv(y);
    arr.filter(evOverlaps).forEach(function(ev){
      ev.entries.forEach(function(e){
        rows.push({id:"ev-"+e.id, fromEvent:true, evId:ev.id, evYear:y, evName:ev.name, title:e.title, artist:e.artist, censor:e.result||"", play:e.play||"", playedAt:e.playedAt,
          requested:(e.requested!==false), reqTime:e.reqTime, cls:e.cls, person:e.name, nd:e.nd, dupOk:e.dupOk, memo:e.memo, entry:e, evArr:arr});
      });
    });
  });
  return rows;
}
function saveEvArr(row){   // 이벤트 행을 고친 뒤 그 이벤트가 속한 연도에 저장
  if(row.evYear===year) saveE();
  else{ try{ store.setItem(evkey(row.evYear), JSON.stringify(row.evArr)); }catch(e){ console.warn("저장 실패", e); } schedAuto(); }
}
function allSongs(){ return songs.concat(eventRows()); }
var hlT = 0;
function goEvent(evId, y, enId){   // 이벤트 목록의 그 곡으로 이동해서 테두리를 강조
  if(y!==year) setPeriod(y, month);
  evOpen = evId; if(enId) evQuery[evId] = "";   // 검색어에 가려지지 않게
  showTab("ev");
  if(enId) setTimeout(function(){ focusEntry(enId); }, 30);
}
function focusEntry(enId){
  document.querySelectorAll("li.hl").forEach(function(x){ x.classList.remove("hl"); });
  var li = document.getElementById("en-"+enId);
  if(!li) return;
  li.scrollIntoView({block:"center", behavior:"smooth"});
  li.classList.add("hl");
  clearTimeout(hlT); hlT = setTimeout(function(){ li.classList.remove("hl"); }, 7000);
}
function ordered(){   // 정렬 -> 맨 밑: 재생 완료(검열순·재생시점순) → 재생 안 함(검열순·가나다순) -> 필터
  var base = allSongs().map(function(s,i){return {s:s, i:i}});
  if(sortMode==="regrev") base.reverse();
  else if(sortMode==="time" || sortMode==="timelate") base.sort(function(a,b){
    var ta = timeVal(a.s), tb = timeVal(b.s), late = (sortMode==="timelate");
    if(ta===tb) return a.i-b.i;                  // 같은 시간(또는 둘 다 시간 없음)은 등록순
    if(ta===Infinity) return 1;                  // 신청 시간이 없는 곡은 어느 쪽 정렬이든 맨 뒤
    if(tb===Infinity) return -1;
    return late? (ta>tb? -1 : 1) : (ta<tb? -1 : 1);
  });
  var list = base.map(function(x){return x.s});
  var CR = {ok:0, tri:1, x:2};   // 검열 ✓ → △ → ✕ (검열 없음은 맨 뒤)
  function cr(s){ var v = s.censor; return (v in CR)? CR[v] : 3; }
  function tcls(t){ var c = String(t||"").trim().charAt(0); return /[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(c) ? 0 : (/[A-Za-z]/.test(c) ? 1 : 2); }   // 한글 → 영문 → 숫자·기호
  function ttl(a,b){ var x = tcls(a.title), y = tcls(b.title); if(x!==y) return x-y; return String(a.title||"").localeCompare(String(b.title||""), x===1?"en":"ko", {sensitivity:"base", numeric:true}) || String(a.artist||"").localeCompare(String(b.artist||""), "ko"); }
  var played = list.filter(function(s){return s.play==="o"}).sort(function(a,b){ return cr(a)-cr(b) || (a.playedAt||0)-(b.playedAt||0); });   // 재생 완료: 검열 ✓ → △, 각 검열 안에서는 재생한 시점 순
  var skipped = list.filter(function(s){return s.play==="x"}).sort(function(a,b){ return cr(a)-cr(b) || ttl(a,b); });   // 재생 안 함: 검열 ✓ → △ → ✕, 각 검열 안에서는 가나다·ABC 순
  return list.filter(function(s){return s.play!=="o" && s.play!=="x"}).concat(played, skipped).filter(passes);
}
function fmtTime(t){
  try{ return new Date(t).toLocaleString("ko-KR", {year:"numeric",month:"numeric",day:"numeric",hour:"numeric",minute:"2-digit"}); }
  catch(e){ return ""; }
}
function autoCensor(){   // 결과 목록 기준으로 신청곡·이벤트의 검열 표시를 한 번 더 맞춤
  var A = openAll(), r = reconcile(A); A.flush();
  if(r.adopted) saveR();
  if(r.changed || r.adopted){ render(); renderE(); renderR(); if(r.changed) note("자동 검열 적용: 결과 목록과 달랐던 신청 "+r.changed+"건을 맞췄음."); }
  return r.changed + r.adopted;
}
function toggleResult(title, artist, cur, v, noteFn, fromId){   // ✓ △ ✕ 버튼: 같은 버튼을 다시 누르면 해제. 같은 곡의 모든 신청(전체 월·연도)과 결과 목록에 한꺼번에 반영
  var nv = (cur===v)? "" : v, A = openAll(), r = commitResult(A, title, artist, nv, false, fromId);
  if(!r.ok){ if(!r.pending) noteFn(r.msg, true); return false; }
  A.flush(); saveR();
  noteFn(r.n>1? "같은 곡의 다른 신청 "+(r.n-1)+"건도 함께 "+(nv? SYM[nv]+"로 바꿨" : "해제했")+"음." : "", false);
  return true;
}
function setCensor(id, v){   // 신청곡 목록(이벤트 곡 포함)의 검열 버튼
  rej = "";
  var s = songs.find(function(x){return x.id===id}), row = null;
  if(!s){ row = eventRows().find(function(x){return x.id===id}); if(!row) return; s = row; }
  var rec = findResult(s.title, s.artist);
  if(toggleResult(s.title, s.artist, rec? rec.result : (s.censor||""), v, note, row? row.entry.id : s.id)){ render(); renderE(); renderR(); }
}
var rej = "", rejT = 0;
function rejectPlay(id){   // 검열 결과 없이 재생 ○ 누른 경우: 흔들림 + 안내
  clearTimeout(rejT);
  rej = id; render();
  rejT = setTimeout(function(){ rej = ""; render(); }, 2500);
}
function setPlay(id, v){
  var s = songs.find(function(x){return x.id===id}), row = null;
  if(!s){ row = eventRows().find(function(x){return x.id===id}); s = row; }   // 이벤트 곡
  if(!s || s.censor==="x") return;
  if(v==="o" &&!s.censor){ rejectPlay(id); return; }
  s.play = (s.play===v)? "" : v;
  if(s.play==="o") s.playedAt = Date.now(); else delete s.playedAt;   // 끄면 시각 기록도 삭제
  if(row){
    if(s.play) row.entry.play = s.play; else delete row.entry.play;
    if(s.play==="o") row.entry.playedAt = s.playedAt; else delete row.entry.playedAt;
    saveEvArr(row); render(); renderE();
    return;
  }
  save(); render();
}
var pend = "", pendT = 0;
function confirmDel(id, fn){
  clearTimeout(pendT);
  if(pend===id){ pend = ""; fn(); return; }
  pend = id;
  pendT = setTimeout(function(){ pend = ""; render(); renderR(); renderE(); }, 4000);
  render(); renderR(); renderE();
}
function removeSong(id){
  var s = songs.find(function(x){return x.id===id});
  if(!s || s.play) return;   // 재생 여부가 선택된 곡은 삭제 불가
  confirmDel(id, function(){
    songs = songs.filter(function(x){return x.id!==id});
    save(); var d = dropResultsFrom([s]); render(); if(d.done) renderR();
  });
}
function tk(t){ return nz(t).toLowerCase().replace(/\s+/g,""); }   // 곡명만 비교 (대소문자·공백 무시, 아티스트명은 보지 않음)
function dupTitles(list){   // 곡명이 같은 곡끼리 묶음 ('다른 곡'인 곡명만 있는 곡도 같은 무리끼리는 중복으로 셈)
  var g = {};
  list.forEach(function(x){ var k = tk(x.title); (g[k] = g[k] || []).push(x); });
  return g;
}
function dupRel(x, o){   // 두 신청이 같은 곡일 가능성: same(확정 중복) / maybe(물어봐야 함) / none
  if(mk(o.title,o.artist)===mk(x.title,x.artist)) return "same";
  if(x.artist && o.artist) return artRel(x.title, x.artist, o.artist)==="maybe"? "maybe" : "none";
  var t = x.artist? o : x;   // 아티스트 없는 쪽
  return t.nd? "none" : "maybe";   // '다른 곡'로 구분한 곡명만 있는 곡은 아티스트 있는 곡과 묶지 않음
}
function dupTag(x, g, openCall){   // 곡명 옆 표시: 같은 곡인지 정해야 하면 '중복?', 나머지는 '중복 ×N'
  var all = g[tk(x.title)] || [];
  var grp = all.filter(function(o){ return o===x || o.id===x.id || dupRel(x, o)!=="none"; });
  var n = grp.length;
  if(n<2) return "";
  var ask = grp.some(function(o){
    if(o===x || o.id===x.id || dupRel(x, o)!=="maybe") return false;
    return x.artist?!!o.artist : (!x.nd &&!x.dupOk &&!!o.artist);   // 아티스트 표기가 비슷하거나, 곡명만 있는 곡이 아티스트 있는 곡과 겹칠 때
  });
  return ask? '<button type="button" class="tag dup dupq" onclick="'+openCall+'">중복?</button>' : '<span class="tag dup">중복 ×'+n+'</span>';
}
var dupAskCb = null;
function openDupAsk(matches, intro, cancelLabel, cb){   // cb(nd): null=취소/닫기, true=다른 곡, false=같은 곡(중복)
  dupAskCb = cb;
  document.getElementById("dupAskMsg").textContent = intro;
  document.getElementById("dupAskList").innerHTML = matches.map(function(m){
    var who = ((m.cls||"")+" "+(m.person||m.name||"")).trim(), r = m.censor || m.result;
    return '<div class="soonitem"><b>'+esc(m.title)+'</b><small>'+(m.artist? esc(m.artist) : '아티스트 없음')+' · '+(m.requested===false? '선곡' : '신청곡')
      + (m.evName? ' · '+esc(m.evName) : '')+(who? ' · '+esc(who) : '')+(r? ' · 검열 '+SYM[r] : '')+'</small></div>';
  }).join("");
  document.getElementById("dupAskBtns").innerHTML = '<button type="button" onclick="dupAskPick(null)">'+cancelLabel+'</button> <button type="button" onclick="dupAskPick(true)">다른 곡</button> <button type="button" class="pick" onclick="dupAskPick(false)">같은 곡 (중복)</button>';
  openD("dupAskDlg");
}
function dupAskPick(nd){ var cb = dupAskCb; dupAskCb = null; closeD("dupAskDlg"); if(cb) cb(nd); }
function dupAskList(matches, artist){   // 같은 곡명 중 '아티스트 있음 ↔ 곡명만 있음' 조합만 (이미 '다른 곡'으로 표시한 것은 제외)
  return matches.filter(function(m){ return!m.nd && (artist?!m.artist :!!m.artist); });
}
function needDupAsk(matches, title, artist){   // 곡명만 있는 곡끼리, 아티스트까지 있는 곡끼리는 묻지 않고 바로 중복으로 등록
  return dupAskList(matches, artist).length>0;
}
/* ---- '같은 곡이에요': 아티스트명을 무엇으로 통일할지 고르기 ---- */
var unifyCtx = null, RESRANK = {x:3, tri:2, ok:1};   // 결과가 서로 다르면 기본으로 더 엄격한 쪽을 고름
function unifyMembers(list){ return list.map(function(x){ return {title:x.title, artist:x.artist||"", result:(x.censor||x.result||""), pending:!!x.pending}; }); }
function unifyVariants(members){   // 곡명+아티스트명이 같은 것끼리 묶어서 후보로 보여 줌
  var by = {}, out = [];
  members.forEach(function(m){
    var k = mk(m.title, m.artist), v = by[k];
    if(!v){ v = by[k] = {key:k, title:m.title, artist:m.artist||"", n:0, result:"", pending:false, on:false}; out.push(v); }
    v.n++; if(m.pending) v.pending = true;
    var r = findResult(m.title, m.artist), res = (r && r.result) || m.result || "";
    if(res &&!v.result) v.result = res;
  });
  return out;
}
function openUnify(members, intro, cb){   // cb({title, artist, n}) : 통일을 마쳤을 때, cb(null) : 취소
  var vs = unifyVariants(members);
  if(!vs.length){ if(cb) cb(null); return; }
  var anyP = vs.some(function(v){ return v.pending; }), noA = vs.some(function(v){ return!v.artist; });
  var big = vs.filter(function(v){ return v.artist; }).sort(function(a,b){ return b.n-a.n; })[0];
  var pendA = vs.some(function(v){ return v.pending && v.artist; });
  vs.forEach(function(v){ v.on = v.pending ||!v.artist || (!noA &&!anyP) || (!pendA && v===big); });   // 아티스트 없는 곡 + (등록하는 곡 또는 가장 많은 아티스트)는 처음부터 체크, 나머지는 직접 고르기
  unifyCtx = {vs:vs, cb:cb, sel:undefined, own:"", res:"", arts:[], rs:[]};
  document.getElementById("unifyMsg").textContent = intro;
  document.getElementById("unifyErr").textContent = "";
  renderUnify(); openD("unifyDlg");
}
function renderUnify(){
  var c = unifyCtx; if(!c) return;
  var vs = c.vs, h = '<h3 class="udh">같은 곡으로 묶을 항목</h3>';
  h += vs.map(function(v,i){
    return '<label class="urow"><input type="checkbox"'+(v.on?' checked':'')+' onchange="unifyToggle('+i+',this.checked)"><span class="dart"><b>'+esc(v.title)+'</b> · '+(v.artist? esc(v.artist) : '<i>아티스트 없음</i>')
      + ' <small>'+(v.pending? '지금 등록하는 곡' : v.n+'곡')+'</small></span><span class="badge b-'+(v.result||'none')+'">'+(SYM[v.result]||'–')+'</span></label>';
  }).join("");
  var arts = [], seen = {};
  vs.forEach(function(v){ if(!v.on ||!v.artist) return; var ak = tk(v.artist), a = seen[ak]; if(!a){ a = seen[ak] = {artist:v.artist, title:v.title, n:0}; arts.push(a); } a.n += v.n; });
  arts.sort(function(a,b){ return b.n-a.n; });
  c.arts = arts;
  if(!arts.length) c.sel = -1; else if(c.sel===undefined || c.sel>=arts.length) c.sel = 0;
  h += '<h3 class="udh">아티스트명을 무엇으로 통일진행?</h3>';
  h += arts.map(function(a,i){ return '<label class="urow"><input type="radio" name="uArt"'+(c.sel===i?' checked':'')+' onchange="unifySel('+i+')"><span class="dart">'+esc(a.artist)+' <small>'+a.n+'곡</small></span></label>'; }).join("");
  h += '<label class="urow"><input type="radio" name="uArt"'+(c.sel===-1?' checked':'')+' onchange="unifySel(-1)"><span class="dart">직접 입력</span><input type="text" id="unifyOwn" autocomplete="off" placeholder="'+(arts.length? '아티스트명' : '아티스트명 (비워 두면 곡명만으로 같은 곡 확정)')+'" value="'+esc(c.own)+'" oninput="c_unifyOwn(this.value)" onfocus="unifyFocusOwn()"></label>';
  var rs = [];
  vs.forEach(function(v){ if(v.on && v.result && rs.indexOf(v.result)<0) rs.push(v.result); });
  rs.sort(function(a,b){ return RESRANK[b]-RESRANK[a]; });
  c.rs = rs;
  if(rs.length>1){
    if(rs.indexOf(c.res)<0) c.res = rs[0];
    h += '<h3 class="udh">검열 결과가 서로 달라요. 어느 결과로 통일진행?</h3>' + rs.map(function(r){
      return '<label class="urow"><input type="radio" name="uRes"'+(c.res===r?' checked':'')+' onchange="unifyRes(\''+r+'\')"><span class="dart">'+SYM[r]+' '+LABEL[r]+'</span></label>';
    }).join("");
  }
  var onK = vs.filter(function(v){ return v.on; }).map(function(v){ return v.key; }), tt = "", ta = "";
  if(c.sel>=0 && arts[c.sel]){ tt = arts[c.sel].title; ta = arts[c.sel].artist; }
  else{ ta = nz(c.own).trim(); var f0 = vs.filter(function(v){ return v.on && v.artist; })[0] || vs.filter(function(v){ return v.on; })[0]; tt = f0? f0.title : ""; }
  if(onK.length && tt){
    var AA = openAll(), nk = mk(tt, ta), seenH = [], tot = 0, hid = 0;
    onK.forEach(function(k){ AA.holders(k).forEach(function(hh){
      if(hh.it.nd || seenH.indexOf(hh)>-1) return; seenH.push(hh);
      if(mk(hh.it.title, hh.it.artist)===nk) return;
      tot++; if(!((hh.file.kind==="songs" && hh.file.cur) || (hh.file.kind==="events" && hh.file.y===year))) hid++;
    }); });
    h += '<p class="hint" style="margin-top:10px">'+(tot? '<b>전체 '+tot+'건</b>의 곡명·아티스트명이 변경됨'+(hid? ' (<b style="color:var(--bad)">지금 화면에 보이지 않는 다른 달·연도 '+hid+'건 포함</b>)' : '')+'. 결과 목록과 가사도 함께 바뀌며 되돌릴 수 없으니 확인 필요.' : '바뀌는 기존 신청은 없음.')+'</p>';
  }
  document.getElementById("unifyBody").innerHTML = h;
}
function unifyToggle(i, on){ if(unifyCtx){ unifyCtx.vs[i].on = on; renderUnify(); } }
function unifySel(i){ if(unifyCtx){ unifyCtx.sel = i; renderUnify(); if(i===-1){ var o = document.getElementById("unifyOwn"); if(o) o.focus(); } } }
function c_unifyOwn(v){ if(unifyCtx) unifyCtx.own = v; }
function unifyFocusOwn(){ if(unifyCtx && unifyCtx.sel!==-1){ unifyCtx.sel = -1; var rd = document.getElementsByName("uArt"); if(rd.length) rd[rd.length-1].checked = true; } }
function unifyRes(r){ if(unifyCtx) unifyCtx.res = r; }
function unifyCancel(){ var c = unifyCtx; unifyCtx = null; closeD("unifyDlg"); if(c && c.cb) c.cb(null); }
function unifyOk(){
  var c = unifyCtx; if(!c) return;
  var on = c.vs.filter(function(v){ return v.on; }), err = document.getElementById("unifyErr"); err.textContent = "";
  if(!on.length){ err.textContent = "같은 곡으로 묶을 항목을 하나 이상 선택 필요."; return; }
  var title, artist;
  if(c.sel>=0 && c.arts[c.sel]){ title = c.arts[c.sel].title; artist = c.arts[c.sel].artist; }
  else{
    artist = nz(c.own).trim();
    if(!artist && c.arts.length){ err.textContent = "직접 입력을 선택됨. 아티스트명 입력 필요."; return; }
    title = (on.filter(function(v){ return v.artist; })[0] || on[0]).title;
  }
  var res = c.rs.length>1? c.res : (c.rs[0] || "");
  var r = unifyApply({title:title, artist:artist, keys:on.map(function(v){ return v.key; }), result:res});
  if(!r.ok){ err.textContent = r.msg; return; }
  var cb = c.cb; unifyCtx = null; closeD("unifyDlg");
  if(cb) cb({title:title, artist:artist, n:r.n});
}
function unifyApply(plan){   // 고른 곡들을 한 곡(곡명+아티스트명)으로 합침: 모든 달·연도의 신청 + 결과 목록 + 등록된 가사
  var A = openAll(), keys = plan.keys.slice(), newK = mk(plan.title, plan.artist);
  if(keys.indexOf(newK)<0) keys.push(newK);
  var hs = [];
  keys.forEach(function(k){ A.holders(k).forEach(function(h){ if(!h.it.nd && hs.indexOf(h)<0) hs.push(h); }); });   // '다른 곡'으로 표시한 항목은 건드리지 않음
  var newRec = findResult(plan.title, plan.artist), res = plan.result || (newRec? newRec.result : "");
  if(res==="x" &&!askPlayed(hs.filter(function(h){ return h.it.play==="o"; }).length, "✕로 합칠")) return {ok:false, msg:"", pending:true};
  hs.forEach(function(h){
    h.it.title = plan.title; h.it.artist = plan.artist; h.file.dirty = true;
    if(plan.artist) delete h.it.dupOk; else h.it.dupOk = true;   // 아티스트 없이 확정하면 '같은 곡'으로 기억해 다시 묻지 않음
  });
  keys.forEach(function(k){ removeResultByKey(k); });
  if(res) results.unshift({id:uid(), title:plan.title, artist:plan.artist, result:res, at:Date.now()});
  hs.forEach(function(h){ if(itCen(h)!==res) itSetCen(h, res); });
  moveLyrics(keys, plan.title, plan.artist);
  A.flush(); saveR();
  return {ok:true, n:hs.length};
}
function moveLyrics(keys, t, a){   // 곡명·아티스트가 바뀌면 저장해 둔 가사도 새 이름으로 따라감
  var nk = lyricKey(t, a), pick = lyricDB.find(function(x){ return x.key===nk && x.text; }), had = false;
  keys.forEach(function(k){ if(k===nk) return; var x = lyricDB.find(function(y){ return y.key===k; }); if(x){ had = true; if(!pick && x.text) pick = x; } });
  if(!had) return;
  lyricDB = lyricDB.filter(function(x){ return keys.indexOf(x.key)<0 && x.key!==nk; });
  if(pick) lyricDB.push({key:nk, title:t, artist:a, text:pick.text, updated:Date.now()});
  saveLyrics();
}
/* ---- 곡명·아티스트명을 바꿨을 때: 그 곡의 가사를 초기화할지 묻기 ---- */
function lyricResetAsk(oldLy, oldK, newK, t, a, next){   // 물었으면 true (답한 뒤 next 실행), 묻지 않았으면 false
  if(!oldLy || oldK===newK || lyricText(t,a)!==oldLy) return false;
  function go(){ try{ if(next) next(); }catch(e){} }
  appConfirm("곡명·아티스트명 변경 완료.\n\u2018"+t+(a? " - "+a : "")+"\u2019에 등록된 가사를 초기화진행?\n(다른 곡으로 바꾼 거라면 이전 가사가 맞지 않을 수 있음. 초기화하면 복구 불가.)",
    function(){ var k = lyricKey(t,a); lyricDB = lyricDB.filter(function(x){ return x.key!==k; }); saveLyrics(); try{ render(); renderE(); renderR(); }catch(e){} try{ toast("가사 초기화 완료", true); }catch(e){} go(); },
    function(){ go(); }, {yes:"가사 초기화", no:"가사 유지"});
  return true;
}
function renameItem(A, h, t, a){   // 항목의 곡명·아티스트명을 바꾸고 검열 결과(기준)에 다시 맞춤. 반환: same | applied | kept | none
  var it = h.it, oldK = mk(it.title, it.artist), newK = mk(t, a), had = itCen(h);
  var oldRec = results.find(function(x){ return mk(x.title, x.artist)===oldK; });
  var others = A.holders(oldK).some(function(x){ return x.it!==it; });
  it.title = t; it.artist = a; h.file.dirty = true;
  if(newK===oldK){ if(oldRec &&!others){ oldRec.title = t; oldRec.artist = a; } return "same"; }
  if(!others) moveLyrics([oldK], t, a);
  var ex = findResult(t, a);
  if(ex){   // 바뀐 이름의 결과가 이미 있으면 그 결과를 따름 (옛 이름 기록은 쓰는 신청이 더 없으면 합쳐서 지움)
    if(itCen(h)!==ex.result) itSetCen(h, ex.result);
    if(oldRec &&!others && oldRec!==ex) removeResultByKey(oldK);
    return "applied";
  }
  if(had){   // 이 항목의 검열 값을 새 이름으로 가져감
    if(oldRec &&!others){ oldRec.title = t; oldRec.artist = a; oldRec.at = Date.now(); }
    else upsertResult(t, a, had);
    return "kept";
  }
  return "none";
}
function renameBlocked(it, t, a){   // 바뀐 이름의 결과가 ✕인데 이 곡이 재생 완료면 이름을 못 바꿈
  if(mk(it.title, it.artist)===mk(t, a)) return "";
  var ex = findResult(t, a);
  return (ex && ex.result==="x" && it.play==="o")? "바꾼 이름의 곡은 검열 ✕라서, 재생 완료로 표시된 이 곡의 이름은 변경 불가. 재생 ○를 먼저 해제필요." : "";
}
var V12KEY = "morningMusic.v12.done";
function migrateDupOk(){   // 옛 '같은 곡' 확정(dupOk): 같은 곡명에 아티스트가 하나뿐이면 그 아티스트로 통일
  var A = openAll(), groups = Object.create(null), plans = [], n = 0;
  A.items.forEach(function(h){ if(h.it.nd) return; var t = tk(h.it.title); (groups[t] = groups[t] || []).push(h); });
  Object.keys(groups).forEach(function(t){
    var g = groups[t], marked = g.filter(function(h){ return h.it.dupOk &&!h.it.artist; });
    if(!marked.length) return;
    var arts = {}; g.forEach(function(h){ if(h.it.artist){ var k = mk(h.it.title, h.it.artist); if(!arts[k]) arts[k] = h; } });
    var ks = Object.keys(arts); if(ks.length!==1) return;
    var base = arts[ks[0]].it, r1 = findResult(base.title, base.artist), r0 = findResult(marked[0].it.title, "");
    var rr = [r1, r0].filter(Boolean).map(function(r){ return r.result; }).sort(function(a,b){ return RESRANK[b]-RESRANK[a]; })[0] || "";
    plans.push({title:base.title, artist:base.artist, keys:[ks[0], mk(marked[0].it.title, "")], result:rr});
  });
  plans.forEach(function(p){ var r = unifyApply(p); if(r.ok) n += r.n; });
  return n;
}
function migrateV12(){   // 새 버전으로 처음 열 때 한 번: 옛 데이터를 '결과 목록이 기준'인 상태로 정리
  if(store.getItem(V12KEY)) return;
  var nd = 0, cl = 0;
  try{ nd = migrateDupOk(); }catch(e){}
  var A = openAll(), dk = {};
  delKeys.forEach(function(k){ dk[k] = 1; });
  A.items.forEach(function(h){   // 결과 목록에서 지웠는데 신청곡·이벤트에는 남아 있던 검열 표시를 풂 (재생 ○인 곡은 기록을 되살림)
    if(dk[mk(h.it.title, h.it.artist)] &&!findResult(h.it.title, h.it.artist) && itCen(h) && h.it.play!=="o"){ itSetCen(h, ""); cl++; }
  });
  var rc = reconcile(A); A.flush(); if(rc.adopted) saveR();
  try{ store.setItem(V12KEY, "1"); store.removeItem(DELKEY); }catch(e){ console.warn("저장 실패", e); }
  delKeys = [];
  var parts = [];
  if(rc.changed) parts.push("서로 달랐던 같은 곡의 검열 표시 "+rc.changed+"건을 결과 목록에 맞춤");
  if(cl) parts.push("결과 목록에서 지운 곡의 검열 표시 "+cl+"건을 해제");
  if(rc.adopted) parts.push("결과 목록에 없던 검열 "+rc.adopted+"곡을 목록에 채움");
  if(nd) parts.push("‘같은 곡’으로 확정했던 "+nd+"건의 아티스트명을 통일");
  if(parts.length) note("새 버전으로 데이터 정리 완료: "+parts.join(", ")+".");
}
function openDupTag(kind, id, evId){   // '중복?' 표시를 누르면 같은 곡인지 다시 정함
  var target = null, row = null, ev = null, base;
  if(kind==="ent"){ ev = evById(evId); target = ev && ev.entries.find(function(x){return x.id===id}); base = target; }
  else{ target = songs.find(function(x){return x.id===id}); if(!target){ row = eventRows().find(function(x){return x.id===id}); target = row && row.entry; base = row; } else base = target; }
  if(!target) return;
  var pool = kind==="ent"? ev.entries : allSongs();
  if(target.artist){   // 아티스트가 있는 곡끼리: 괄호 안/밖 표기만 다른 경우
    var cands = pool.filter(function(x){ return x!==base && x.id!==base.id && x.artist && tk(x.title)===tk(base.title) && artRel(base.title, base.artist, x.artist)==="maybe"; });
    if(!cands.length) return;
    openDupAsk(cands, "‘"+base.title+"’의 아티스트 표기가 서로 비슷함(괄호 안 또는 밖만 같음). 같은 곡이면 ‘같은 곡’, 다른 곡이면 ‘다른 곡’을 클릭", "닫기", function(nd){
      if(nd===null) return;
      artDecide(base.title, [base].concat(cands),!nd); render(); renderE(); renderR();
    });
    return;
  }
  var group = pool.filter(function(x){ return x!==base && x.id!==base.id &&!x.nd && tk(x.title)===tk(base.title); });
  var shown = group.filter(function(x){ return x.artist; }); if(!shown.length) shown = group;
  openDupAsk(shown, "‘"+base.title+"’은 아티스트명이 없어 같은 곡인지 알 수 없음. 같은 곡이면 ‘같은 곡’, 다른 곡이면 ‘다른 곡’을 클릭", "닫기", function(nd){
    if(nd===null) return;
    if(nd){   // 다른 곡: 중복에서 제외
      target.nd = true; delete target.dupOk;
      if(kind==="ent") saveE(); else if(row) saveEvArr(row); else save();
      render(); renderE(); return;
    }
    openUnify(unifyMembers([base].concat(group.filter(function(x){ return x!==base; }))), "‘"+base.title+"’을 같은 곡으로 묶음. 아티스트명을 무엇으로 통일할지 선택 필요. 같은 곡이 아닌 항목은 체크 해제.", function(pick){
      if(!pick) return;
      render(); renderE(); renderR();
    });
  });
}
function ta(title, artist){ return artist? title+" - "+artist : title; }   // 아티스트명은 선택이라 비어 있을 수 있음
function copyText(text){   // 클립보드 복사 (막힌 화면에서는 임시 입력칸으로 대체) → Promise<성공 여부>
  function fallback(){
    var ok = false, ta = document.createElement("textarea");
    ta.value = text; ta.setAttribute("readonly",""); ta.style.cssText = "position:fixed;top:0;left:0;opacity:0";
    document.body.appendChild(ta); ta.select();
    try{ ok = document.execCommand("copy"); }catch(e){}
    document.body.removeChild(ta);
    return ok;
  }
  try{
    if(navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function(){ return true; }, function(){ return fallback(); });
  }catch(e){}
  return Promise.resolve(fallback());
}
function artistCandidates(title){   // 같은 곡명이면서 아티스트명이 있는 곡들 (검열 결과·신청곡·이벤트 전체)
  var k = tk(title), seen = Object.create(null), out = [];
  function add(t, a, src){ if(!a || tk(t)!==k) return; var key = mk(t, a); if(seen[key]) return; seen[key] = 1; out.push({title:t, artist:a, src:src}); }
  results.forEach(function(r){ add(r.title, r.artist, "검열 결과 목록"); });
  songs.forEach(function(x){ add(x.title, x.artist, "신청곡 목록"); });
  savedMonths().forEach(function(ym){ if(ym.y===year && ym.m===month) return; loadKey(skey(ym.y, ym.m)).forEach(function(x){ add(x.title, x.artist, "신청곡 목록 "+ym.y+"-"+pad2(ym.m)); }); });
  evYears().forEach(function(y){ getEv(y).forEach(function(ev){ ev.entries.forEach(function(e){ add(e.title, e.artist, "이벤트 · "+ev.name); }); }); });
  return out;
}
function doCopy(btn, text){
  var old = btn.textContent;
  copyText(text).then(function(ok){
    toast(ok? "복사 완료" : "복사 실패", ok);
    btn.textContent = ok? "복사됨 ✓" : "복사 실패";
    setTimeout(function(){ if(btn.isConnected) btn.textContent = old; }, 1500);
  });
}
var copyCtx = null;
function openCopyRec(btn, title, cands){
  copyCtx = {btn:btn, title:title, cands:cands};
  document.getElementById("copyRecMsg").textContent = "‘"+title+"’은 아티스트명 없이 등록돼 있음. 곡명이 같고 아티스트명이 있는 곡을 찾음. 복사할 곡을 선택.";
  document.getElementById("copyRecList").innerHTML = cands.map(function(c, i){
    return '<div class="drow"><span class="dart">'+esc(ta(c.title, c.artist))+' <span class="dsrc">'+esc(c.src)+'</span></span><button type="button" class="pick" onclick="copyRecPick('+i+')">이 곡으로 복사</button></div>';
  }).join("");
  openD("copyRecDlg");
}
function copyRecPick(i){
  var c = copyCtx; if(!c) return;
  copyCtx = null; closeD("copyRecDlg");
  doCopy(c.btn, i<0? c.title : ta(c.cands[i].title, c.cands[i].artist));
}
function copyRecClose(){ copyCtx = null; closeD("copyRecDlg"); }
function copyName(btn, kind, id, id2){   // 곡명 복사 버튼: "곡명 - 아티스트명"
  var row = null;
  if(kind==="res") row = results.find(function(x){return x.id===id});
  else if(kind==="ent"){ var ev = evById(id); row = ev && ev.entries.find(function(x){return x.id===id2}); }
  else row = songs.find(function(x){return x.id===id}) || eventRows().find(function(x){return x.id===id});
  if(!row) return;
  if(!row.artist){   // 아티스트명 없이 곡명만 등록된 곡: 같은 곡명에 아티스트가 있는 곡이 있으면 추천창, 없으면 곡명만 복사
    var cands = artistCandidates(row.title);
    if(cands.length){ openCopyRec(btn, row.title, cands); return; }
  }
  doCopy(btn, ta(row.title, row.artist));
}
function lyrics(id){
  var s = songs.find(function(x){return x.id===id});
  if(s) openLyricsEditor(s.title, s.artist);
}

/* 화면 다시 그리기: 추가 기능은 renderHooks 에 등록 (before → 목록 → after → last) */
var renderHooks = { before: [], after: [], last: [] };
var renderKeepingMenus = null;
function render(){
  if(!renderKeepingMenus) renderKeepingMenus = keepMore(function(){
    renderHooks.before.forEach(function(f){ f(); });
    renderList();
    renderHooks.after.forEach(function(f){ f(); });
  });
  renderKeepingMenus();
  renderHooks.last.forEach(function(f){ f(); });
}
function renderList(){
  updateDupBtn();
  var list = document.getElementById("list");
  renderReqChips();
  var view = ordered(), all = allSongs(), nEv = all.length-songs.length;
  var n = function(k,v){return all.filter(function(s){return s[k]===v}).length};
  document.getElementById("sum").innerHTML =
    "전체 <b>"+all.length+"</b>곡 &nbsp; 통과 <b>"+n("censor","ok")+"</b> &nbsp; 주의 <b>"+n("censor","tri")+"</b> &nbsp; 불가 <b>"+n("censor","x")+"</b> &nbsp; 재생 <b>"+n("play","o")+"</b> &nbsp; 신청곡 <b>"+all.filter(function(s){return s.requested===true}).length+"</b>"+(nEv? " &nbsp; 이벤트 곡 <b>"+nEv+"</b>" : "")+(view.length!==all.length? " &nbsp; 표시 <b>"+view.length+"</b>" : "");
  if(!all.length){
    list.innerHTML = '<div class="empty">이 달에 등록된 신청곡이 없음. 위에서 곡명(아티스트명은 선택)을 입력해 첫 곡을 등록.</div>';
    return;
  }
  if(!view.length){
    list.innerHTML = '<div class="empty">조건에 맞는 신청곡이 없음. 검색어나 필터를 변경.</div>';
    return;
  }
  var h = "<ul>", dc = {};
  dc = dupTitles(all);   // 같은 곡이 몇 번 등록됐는지 (필터와 상관없이 전체 기준)
  view.forEach(function(s){
    var locked = s.censor==="x", isEv =!!s.fromEvent;
    var cls = s.censor==="ok"? "s-ok" : s.censor==="tri"? "s-tri" : locked? "s-x" : "";
    var tags = (s.requested===true?'<span class="tag req">신청곡</span>':s.requested===false?'<span class="tag sel">선곡</span>':'')
      + (isEv? '<span class="tag dup">'+esc(s.evName)+'</span>' : '')                                   // 이벤트명: 중복 표시와 같은 모양
      + dupTag(s, dc, "openDupTag('song','"+s.id+"')")
      + (isEv && (s.cls||s.person) ? '<span class="tag">'+(s.cls ? esc(s.cls)+(/반$/.test(s.cls)?'':'반') : '')+(s.cls&&s.person ? ' · ' : '')+esc(s.person||'')+'</span>' : '');
    var more = '<details class="more"><summary aria-label="더 보기">…</summary><div class="moremenu">'
      + '<button type="button" onclick="copyName(this,\'song\',\''+s.id+'\')">곡명, 아티스트 복사</button>'
      + '<button type="button" onclick="openSongMemo(\''+s.id+'\')">신청곡 메모'+(s.memo?' 있음':'')+'</button>'
      + ''
      + '<button type="button" onclick="'+(isEv? 'lyricsEv' : 'lyrics')+'(\''+s.id+'\')">가사 등록</button>'
      + (isEv? '<button type="button" onclick="eventLyricsCopy(\''+s.evId+'\',\''+s.entry.id+'\')">가사 복사</button><button type="button" onclick="eventLyricsPrompt(\''+s.evId+'\',\''+s.entry.id+'\')">검열 프롬프트 복사</button>' : '<button type="button" onclick="songLyricsCopy(\''+s.id+'\')">가사 복사</button><button type="button" onclick="songLyricsPrompt(\''+s.id+'\')">검열 프롬프트 복사</button>')
      + (isEv? '<button type="button" onclick="goEvent(\''+s.evId+'\','+s.evYear+',\''+s.entry.id+'\')">이벤트에서 보기</button>' : '')
      + '</div></details>';
    more = more.replace('</div></details>', xMenu(s)+'</div></details>');
    var acts = '<div class="top-actions">' + (isEv
? '<button type="button" onclick="openEnDlg(\''+s.evId+'\',\''+s.entry.id+'\','+s.evYear+')">수정</button>'
        + '<button type="button" class="del'+(pend===s.entry.id&&!s.play?' sure':'')+'"'+(s.play?' disabled title="재생 여부가 선택된 곡은 삭제 불가"':'')+' onclick="delEventRow(\''+s.evId+'\','+s.evYear+',\''+s.entry.id+'\')" aria-label="삭제">'+(pend===s.entry.id?'정말 삭제?':'삭제')+'</button>'
      : '<button type="button" onclick="editSong(\''+s.id+'\')">수정</button>'
        + '<button type="button" class="del'+(pend===s.id&&!s.play?' sure':'')+'"'+(s.play?' disabled title="재생 여부가 선택된 곡은 삭제 불가"':'')+' onclick="removeSong(\''+s.id+'\')" aria-label="삭제">'+(pend===s.id?'정말 삭제?':'삭제')+'</button>')
      + '</div>';
    h += '<li data-sid="'+esc(s.id)+'" class="'+cls+((s.play==="o"||s.play==="x")?' played':'')+'">'
      + '<div><div class="name"><input type="checkbox" class="selchk" '+(bulkSel[s.id]?'checked ':'')+'onchange="bulkToggle(\''+s.id+'\',this.checked)" aria-label="선택"> '+titleHtml(s.title,s.artist)+tags+'</div>'+(s.artist?'<div class="artist">'+esc(s.artist)+'</div>':'')+(s.reqTime? '<div class="ptime">신청 오전 '+parseInt(s.reqTime.slice(0,2),10)+'시 '+parseInt(s.reqTime.slice(3),10)+'분</div>' : '')+xRowExtra(s)+'</div>'
      + '<div class="actcol">'+acts+'</div>'
      + '<div class="row">'
      + '<div class="grp"><span>검열</span><div class="seg'+(rej===s.id?' nudge':'')+'">'
      + '<button type="button" class="c-ok" aria-label="검열 통과" aria-pressed="'+(s.censor==="ok")+'" onclick="setCensor(\''+s.id+'\',\'ok\')">✓</button>'
      + '<button type="button" class="c-tri" aria-label="검열 주의" aria-pressed="'+(s.censor==="tri")+'" onclick="setCensor(\''+s.id+'\',\'tri\')">△</button>'
      + '<button type="button" class="c-x" aria-label="검열 불가" aria-pressed="'+locked+'" onclick="setCensor(\''+s.id+'\',\'x\')">✕</button>'
      + '</div></div>'
      + '<div class="grp"><span>재생</span><div class="seg">'
      + '<button type="button" class="p-o'+(rej===s.id?' shake':'')+'" aria-label="재생함" aria-pressed="'+(s.play==="o")+'"'+(locked?' disabled':'')+' onclick="setPlay(\''+s.id+'\',\'o\')">○</button>'
      + '<button type="button" class="c-x" aria-label="재생 안 함" aria-pressed="'+(s.play==="x")+'"'+(locked?' disabled':'')+' onclick="setPlay(\''+s.id+'\',\'x\')">✕</button>'
      + '</div></div>'
      + (locked? '<span class="note">불가 · 재생 안 함 고정</span>' : '')
      + (rej===s.id? '<span class="note" role="alert">검열 결과(✓ △ ✕)를 먼저 선택 필요</span>' : '')
      + (s.play==="o"? '<span class="ptime">재생 완료'+(s.playedAt? ' · '+fmtTime(s.playedAt) : '')+'</span>' : '')
      + '<div class="rowact">'+more+'</div>'
      + '</div></li>';
  });
  list.innerHTML = h + "</ul>";
}

/* ---- 검열 결과 목록 ---- */
function renderChips(){
  var opts = [["","전체"],["ok","✓ 통과"],["tri","△ 주의"],["x","✕ 불가"]];
  document.getElementById("chips").innerHTML = opts.map(function(o){
    var on = o[0]===""? filters.length===0 : filters.indexOf(o[0])>-1;
    return '<button type="button" aria-pressed="'+on+'" onclick="setFilter(\''+o[0]+'\')">'+o[1]+'</button>';
  }).join("");
}
function setFilter(v){
  if(v===""){ filters = []; }                       // 전체를 누르면 전체만 표시
  else{
    var i = filters.indexOf(v);
    if(i>-1) filters.splice(i,1); else filters.push(v);   // ✓ △ ✕ 는 중복 선택
  }
  renderR();
}
function rnote(t, bad){ var m = document.getElementById("msg"); if(!m) return; m.style.color = bad? "var(--bad)" : ""; m.textContent = t || ""; }
function setResultValue(id, v){   // 검열 결과 목록에서 직접 ✓ △ ✕ 바꾸기: 같은 곡의 모든 신청에도 즉시 반영
  var r = results.find(function(x){return x.id===id});
  if(!r || r.result===v) return;
  var A = openAll(), c = commitResult(A, r.title, r.artist, v);
  if(!c.ok){ if(!c.pending) rnote(c.msg, true); return; }
  A.flush(); saveR();
  rnote(c.n? "신청곡·이벤트의 같은 곡 "+c.n+"건도 함께 "+SYM[v]+"로 변경 완료." : "");
  render(); renderE(); renderR();
}
function deleteResultEverywhere(title, artist){   // 결과 기록을 지우고, 그 곡을 검열해 둔 모든 신청의 검열 표시도 함께 풂
  var A = openAll(), c = commitResult(A, title, artist, "");
  if(c.ok){ A.flush(); saveR(); }
  return c;
}

function removeResult(id){
  var rr = results.find(function(x){return x.id===id}); if(!rr) return;
  confirmDel(id, withPlayedAsk(function(){
    var c = deleteResultEverywhere(rr.title, rr.artist);
    if(!c.ok){ if(!c.pending) rnote(c.msg, true); return; }
    rnote(c.n? "삭제 완료. 신청곡·이벤트 "+c.n+"건의 검열 표시도 함께 해제됨." : "삭제 완료.");
    render(); renderE(); renderR();
  }));
}
var keepOpenMenus = function(f){ return f; };
var afterRenderR = function(){};
function renderR(){
  return keepOpenMenus(function(){ renderListR(); afterRenderR(); })();
}
function renderListR(){
  updateDupBtn();
  renderChips();
  var q = nz(query).trim().toLowerCase();
  var shown = results.filter(function(r){
    if(filters.length && filters.indexOf(r.result)<0) return false;
    return!q || nz(r.title).toLowerCase().indexOf(q)>-1 || nz(r.artist).toLowerCase().indexOf(q)>-1;
  });
  shown = shown.slice().sort(cmpResult);   // 검열 ✓ → △ → ✕, 각각 가나다·ABC 순
  var n = function(v){return results.filter(function(r){return r.result===v}).length};
  document.getElementById("rsum").innerHTML =
    "기록 <b>"+results.length+"</b>곡 &nbsp; 통과 <b>"+n("ok")+"</b> &nbsp; 주의 <b>"+n("tri")+"</b> &nbsp; 불가 <b>"+n("x")+"</b> &nbsp; 표시 <b>"+shown.length+"</b>";
  var box = document.getElementById("rlist");
  if(!results.length){
    box.innerHTML = '<div class="empty">검열 결과가 없음. 신청곡 목록에서 검열하거나 엑셀 파일을 넣으면 여기에 쌓.</div>';
    return;
  }
  if(!shown.length){
    box.innerHTML = '<div class="empty">조건에 맞는 곡이 없음. 검색어나 필터를 변경.</div>';
    return;
  }
  var h = "<ul>";
  shown.forEach(function(r){
    var segB = ['ok','tri','x'].map(function(v){ return '<button type="button" class="c-'+v+'" aria-label="검열 '+LABEL[v]+'" aria-pressed="'+(r.result===v)+'" onclick="setResultValue(\''+r.id+'\',\''+v+'\')">'+SYM[v]+'</button>'; }).join("");
    h += '<li data-sid="res-'+esc(r.id)+'" class="s-'+r.result+'" style="grid-template-columns:auto 1fr auto">'
      + '<span class="badge b-'+r.result+'" aria-label="'+LABEL[r.result]+'">'+SYM[r.result]+'</span>'
      + '<div><div class="name">'+titleHtml(r.title,r.artist)+'</div>'+(r.artist?'<div class="artist">'+esc(r.artist)+'</div>':'')+(r.why?'<div class="why">사유: '+esc(r.why)+'</div>':'')+linksHtml(r.title,r.artist)+'</div>'
      + '<div class="actcol"><div class="top-actions"><button type="button" onclick="openResEdit(\''+r.id+'\')">수정</button><button type="button" onclick="openWhyById(\''+r.id+'\')">사유</button><button type="button" class="del'+(pend===r.id?' sure':'')+'" onclick="removeResult(\''+r.id+'\')" aria-label="삭제">'+(pend===r.id?'정말 삭제?':'삭제')+'</button><details class="more"><summary aria-label="더 보기">…</summary><div class="moremenu"><button type="button" onclick="copyName(this,\'res\',\''+r.id+'\')">곡명, 아티스트 복사</button><button type="button" onclick="lyricsR(\''+r.id+'\')">가사 등록</button><button type="button" onclick="resultLyricsCopy(\''+r.id+'\')">가사 복사</button><button type="button" onclick="resultLyricsPrompt(\''+r.id+'\')">검열 프롬프트 복사</button></div></details></div></div>'
      + '<div class="row"><div class="grp"><span>검열</span><div class="seg">'+segB+'</div></div></div></li>';
  });
  box.innerHTML = h + "</ul>";
}

/* ---- 엑셀 가져오기 ---- */
function parseResult(v){
  var t = String(v==null?"":v).trim().toLowerCase();
  if(!t) return "";
  if(["체크","✓","✔","☑","통과","o","ok","v","check"].indexOf(t)>-1) return "ok";
  if(["세모","△","▲","주의","triangle"].indexOf(t)>-1) return "tri";
  if(["가위표","✕","✗","✘","×","x","불가","엑스"].indexOf(t)>-1) return "x";
  return "";
}
function importFile(file){
  var msg = document.getElementById("msg");
  msg.style.color = "";
  if(typeof XLSX==="undefined"){ msg.style.color="var(--bad)"; msg.textContent="엑셀 라이브러리를 불러오기 실패. 인터넷 연결을 확인하고 새로고침 필요."; return; }
  var fr = new FileReader();
  fr.onerror = function(){ msg.style.color="var(--bad)"; msg.textContent="파일을 읽기 실패."; };
  fr.onload = function(e){
    try{
      var wb = XLSX.read(new Uint8Array(e.target.result), {type:"array"});
      var rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], {header:1, defval:""});
      var added = 0, skipped = 0, synced = 0, held = 0, A = openAll();
      rows.forEach(function(r, i){
        var title = nz(r[0]==null?"":r[0]).trim(), artist = nz(r[1]==null?"":r[1]).trim(), res = parseResult(r[2]);
        if(!title &&!artist &&!String(r[2]==null?"":r[2]).trim()) return;   // 빈 줄
        if(!title ||!res){ if(i>0) skipped++; return; }           // 첫 줄은 제목줄로 보고 건너뜀
        var c = commitResult(A, title, artist, res, true);
        if(c.ok){ added++; synced += c.n; } else held++;
      });
      A.flush(); saveR(); render(); renderE(); renderR();
      if(!added){ msg.style.color="var(--bad)"; msg.textContent= held? "재생 완료로 표시된 곡이라 ✕로 바꾸지 못한 곡이 "+held+"곡 있음. 재생 ○를 먼저 해제." : "등록된 곡이 없음. 열 순서(곡명, 아티스트명, 검열결과)와 결과 표기(체크·세모·가위표)를 확인."; }
      else msg.textContent = added+"곡의 검열 결과 등록 완료."+(synced?" 신청곡·이벤트 "+synced+"건에도 반영 완료.":"")+(held?" 재생 완료로 표시된 곡이라 ✕로 못 바꾼 "+held+"곡은 건너뛰었음.":"")+(skipped?" 형식이 맞지 않아 "+skipped+"줄은 건너뛰었음.":"");
    }catch(err){ msg.style.color="var(--bad)"; msg.textContent="엑셀 파일을 읽는 중 오류가 났음..xlsx,.xls,.csv 파일인지 확인."; }
  };
  fr.readAsArrayBuffer(file);
}
document.getElementById("xl").addEventListener("change", function(e){
  var f = e.target.files && e.target.files[0];
  if(f) importFile(f);
  e.target.value = "";
});
document.getElementById("q").addEventListener("input", function(e){ query = e.target.value; renderR(); });

/* 신청곡 등록: record → intercept → tidy → addSongForm 순서. 추가 기능은 addSongHooks 에 지정 */
var addSongHooks = {
  record: function(run){ return run(); },
  intercept: function(){ return false; },
  tidy: function(run){ run(); }
};
function addSong(e){
  return addSongHooks.record(function(){
    if(addSongHooks.intercept(e)) return false;
    addSongHooks.tidy(function(){ addSongForm(e); });
  });
}
function addSongForm(e){
  e.preventDefault();
  var t = document.getElementById("title"), a = document.getElementById("artist");
  var title = nz(t.value).trim(), artist = nz(a.value).trim();
  if(!title){
    note("곡명 입력 필요. (아티스트명은 비워 둘 수 있음)");
    t.focus();
    return;
  }
  var sameT = allSongs().filter(function(x){return tk(x.title)===tk(title)});   // 곡명이 같은 곡
  note("");
  var s = {id:uid(), title:title, artist:artist, censor:"", play:"", requested:(document.getElementById("kind").value==="req"), day:todayStr()};
  var mv = document.getElementById("reqMin").value.trim(), useT = mv!=="";
  if(useT){
    var mn = parseInt(mv, 10);
    if(mv === "" ||!(mn >= 0 && mn <= 59)){
      note("신청 시간(분)을 0~59 사이 숫자로 입력 필요.");
      document.getElementById("reqMin").focus();
      return;
    }
    s.reqTime = "0" + document.getElementById("reqHour").value + ":" + (mn < 10? "0" : "") + mn;
  }
  var finish = function(nd){
    if(nd) s.nd = true;   // '다른 곡'로 등록하면 중복으로 안 셈
    var known = findResult(s.title, s.artist);      // 이미 검열된 곡이면 결과 자동 반영
    if(known) applyCensor(s, known.result);
    songs.push(s);
    save(); render();
    if(useT) document.getElementById("reqMin").value = "";   // 다음 곡을 위해 비우기
    t.value = ""; a.value = ""; t.focus();
    if(typeof updateAddCooldown==="function") updateAddCooldown();
    if(sameT.length &&!known) note("곡명이 같은 곡이 이미 "+sameT.length+"곡 있지만 삭제하지 않고 그대로 등록 완료.");
    if(known) note("‘"+ta(s.title,s.artist)+"’은 검열 결과 목록에 있는 곡이라 결과 "+SYM[known.result]+"를 자동 적용 완료.");
    else { var tm = titleMatches(s.title, s.artist); if(tm.length) askTitle(s, tm); }
  };
  if(needDupAsk(sameT, title, artist)){   // 같은 곡인지 헷갈리면 등록 전에 물어봄 (어느 쪽이든 삭제는 하지 않음)
    var lst = dupAskList(sameT, artist);
    openDupAsk(lst, "‘"+title+"’과 곡명이 같은 곡이 이미 "+lst.length+"곡 있음. 같은 곡(중복)? 어느 쪽을 고르든 지우지 않고 등록함.", "등록 취소", function(nd){
      if(nd===null) return;
      if(nd===true){ finish(true); return; }
      var mem = unifyMembers(sameT.filter(function(x){ return!x.nd; })).concat([{title:title, artist:artist, result:"", pending:true}]);
      openUnify(mem, "‘"+title+"’을 같은 곡으로 등록함. 아티스트명을 무엇으로 통일할지 선택 필요. 같은 곡이 아닌 항목은 체크 해제.", function(pick){
        if(!pick) return;   // 취소하면 등록하지 않음
        s.title = pick.title; s.artist = pick.artist;
        finish(false);
      });
    });
    return;
  }
  finish(false);
}
document.getElementById("f").addEventListener("submit", function(e){
  e.preventDefault();
  try{ addSong(e); }
  catch(err){ note("등록 중 오류가 났음: " + err.message); showErr(err.message); }
});

function syncYear(){
  document.getElementById("yr").textContent = year;
  document.getElementById("yin").value = year;
  document.getElementById("mon").value = String(month);
  document.title = year+"년 "+month+"월 아침 방송 음악 검열 목록";
}
function setPeriod(y, m){
  flushAllMemos();   // 입력 중이던 메모가 연도 이동으로 사라지지 않게 먼저 저장
  y = parseInt(y, 10); m = parseInt(m, 10);
  if(!(y>=1 && y<=9999 && m>=1 && m<=12)){ syncYear(); return; }
  year = y; month = m; pend = "";
  try{ store.setItem("morningMusic.year", String(y)); store.setItem("morningMusic.month", String(m)); }catch(e){ console.warn("저장 실패", e); }
  songs = loadKey(skey(y, m)); loadEvents(); archiveExpiredEvents(); evOpen = "";
  note(""); var n = cleanup();
  syncYear(); render(); renderE();
  if(n) note("중복곡 "+n+"곡을 자동으로 삭제 완료.");
}
function setYear(y){ setPeriod(y, month); }
function setMonth(m){ setPeriod(year, m); }
function moveMonth(d){ var y = year, m = month+d; if(m<1){ m = 12; y--; } else if(m>12){ m = 1; y++; } setPeriod(y, m); }

try{
  var sy = parseInt(store.getItem("morningMusic.year"), 10);
  if(sy>=1 && sy<=9999) year = sy;
  var sm = parseInt(store.getItem("morningMusic.month"), 10);
  if(sm>=1 && sm<=12) month = sm;
}catch(e){}
function migrateSongs(){   // 연 단위로 저장하던 신청곡 → 월 단위로 (옛 데이터는 올해면 이번 달, 지난 연도면 12월에 넣음)
  try{
    var keys = [];
    for(var i=0;i<store.length;i++){ var k = String(store.key(i)); if(/^morningMusic\.songs\.\d+$/.test(k)) keys.push(k); }
    keys.forEach(function(k){
      var y = parseInt(k.split(".").pop(), 10), arr = loadKey(k);
      if(arr.length){ var tk = skey(y, legacyMonth(y)); store.setItem(tk, JSON.stringify(loadKey(tk).concat(arr))); }
      store.removeItem(k);
    });
  }catch(e){}
}
/* ---- 중복곡 자동 삭제 (곡명+아티스트명 동일) ---- */
function note(t){ document.getElementById("amsg").textContent = t || ""; }
function dedupe(arr, scoreFn){
  var idx = Object.create(null), out = [], removed = 0;
  arr.forEach(function(x){
    var k = mk(x.title, x.artist);
    if(k in idx){
      removed++;
      if(scoreFn && scoreFn(x) > scoreFn(out[idx[k]])) out[idx[k]] = x;   // 기록이 더 많은 쪽을 남길
    } else { idx[k] = out.length; out.push(x); }
  });
  return {list:out, removed:removed};
}

function cleanup(){
  var b = dedupe(results);   // 신청곡 목록은 중복이어도 지우지 않음
  results = b.list;
  if(b.removed) saveR();
  return b.removed;
}

/* ---- 곡명만 겹치는 곡 목록 창 ---- */
function tkey(t){ return nz(t).toLowerCase().replace(/\s+/g,""); }
var NDKEY = "morningMusic.notDup.v1", notDup = [];
function saveND(){ try{ store.setItem(NDKEY, JSON.stringify(notDup)); }catch(e){ console.warn("저장 실패", e); } scheduleCheck(); }
function groupSig(g){ return g.map(function(e){return e.key}).sort().join("||"); }
function titleDupes(){   // '중복 아님' 처리한 그룹은 제외
  return rawDupes().filter(function(g){ return notDup.indexOf(groupSig(g))<0; });
}
function rawDupes(){   // 검열 결과 목록 안에서만 곡명이 같은 곡 찾기 (전체)
  var g = Object.create(null);
  results.forEach(function(r){
    var tk = tkey(r.title);
    (g[tk] = g[tk] || []).push({key:mk(r.title,r.artist), inRes:true, title:r.title, artist:r.artist, result:r.result});
  });
  return Object.keys(g).filter(function(tk){return g[tk].length>1}).map(function(tk){return g[tk]})
.sort(function(a,b){return a[0].title.localeCompare(b[0].title)});
}
function updateDupBtn(){
  document.getElementById("dupBtn").textContent = "중복곡 관리 ("+titleDupes().length+")";
}
var dupFlat = [], pendD = -1, pendDT = 0;
var dupGroups = [];
function renderDup(msg){
  var all = rawDupes(), gs = titleDupes(), hidden = all.length - gs.length;
  var box = document.getElementById("dupBody");
  dupGroups = gs; dupFlat = [];
  document.getElementById("dupMsg").textContent = msg || (hidden? "\u2018\uc911\ubcf5 \uc544\ub2d8\u2019\uc73c\ub85c \ucc98\ub9ac\ud55c "+hidden+"\uac1c \uadf8\ub8f9\uc740 \uc228\uaca8\uc838 \uc788\uc2b5\ub2c8\ub2e4. \uc0c8\ub85c\uace0\uce68\ud558\uba74 \uc804\uccb4\ub97c \ub2e4\uc2dc \uac80\uc0c9\ud574 \ubaa8\ub450 \ubd88\ub7ec\uc635\ub2c8\ub2e4." : "");
  if(!gs.length){ box.innerHTML = '<div class="empty">\uace1\uba85\ub9cc \uacb9\uce58\ub294 \uace1\uc774 \uc5c6\uc2b5\ub2c8\ub2e4.</div>'; return; }
  box.innerHTML = gs.map(function(g, gi){
    return '<section class="dgroup"><div class="dgh"><h3>'+esc(g[0].title)+' <small>'+g.length+'\uace1</small></h3><span class="acts"><button type="button" onclick="dupSame('+gi+')">같은 곡</button> <button type="button" onclick="markNotDup('+gi+')">\uc911\ubcf5 \uc544\ub2d8</button></span></div>'
      + g.map(function(e){
        var i = dupFlat.push(e) - 1;
        return '<div class="drow"><span class="badge b-'+(e.result||"none")+'">'+(SYM[e.result]||"\u2013")+'</span><span class="dart">'+esc(e.artist)+'</span>'
          + '<button type="button" onclick="dupEditRes('+i+')">수정</button> <button type="button" class="del'+(pendD===i?' sure':'')+'" onclick="delDup('+i+')">'+(pendD===i?'\uc815\ub9d0 \uc0ad\uc81c?':'\uc0ad\uc81c')+'</button></div>';
      }).join("") + '</section>';
  }).join("");
}
function markNotDup(gi){
  var g = dupGroups[gi];
  if(!g) return;
  notDup.push(groupSig(g)); saveND();
  pendD = -1; renderDup(); updateDupBtn();
}
function refreshDup(){   // 전체 다시 검색: 중복 아님 표시도 모두 해제
  results = loadKey(RKEY);
  var back = rawDupes().length - titleDupes().length;
  notDup = []; saveND();
  pendD = -1; renderR();
  renderDup("\uc804\uccb4\ub97c \ub2e4\uc2dc \uac80\uc0c9\ud588\uc2b5\ub2c8\ub2e4."+(back? " \u2018\uc911\ubcf5 \uc544\ub2d8\u2019\uc73c\ub85c \ucc98\ub9ac\ud588\ub358 "+back+"\uac1c \uadf8\ub8f9\uc744 \ub2e4\uc2dc \ubd88\ub7ec\uc654\uc2b5\ub2c8\ub2e4." : ""));
}
function dupSame(gi){   // 곡명이 같고 아티스트가 다른 결과 기록들을 같은 곡으로 묶기
  var g = dupGroups[gi]; if(!g) return;
  openUnify(unifyMembers(g), "‘"+g[0].title+"’의 아티스트명이 다른 곡들을 같은 곡으로 묶음. 아티스트명을 무엇으로 통일할지 선택 필요. 같은 곡이 아닌 항목은 체크 해제.", function(pick){
    if(!pick) return;
    pendD = -1; render(); renderE(); renderR();
    renderDup("‘"+ta(pick.title, pick.artist)+"’로 통일완료.");
  });
}
function delDup(i){
  var e = dupFlat[i];
  if(!e) return;
  clearTimeout(pendDT);
  if(pendD===i){
    pendD = -1;
    withPlayedAsk(function(){
      var c = deleteResultEverywhere(e.title, e.artist);   // 결과 목록에서 지우고, 그 곡의 신청곡·이벤트 검열 표시도 함께 풂
      if(!c.ok){ if(!c.pending) renderDup(c.msg); return; }
      render(); renderE(); renderR(); renderDup();
    })();
    return;
  }
  pendD = i;
  pendDT = setTimeout(function(){ pendD = -1; renderDup(); }, 4000);
  renderDup();
}
function openDup(){
  pendD = -1; renderDup();
  var d = document.getElementById("dlg");
  if(!d.open){ if(d.showModal) d.showModal(); else d.setAttribute("open",""); }
}
/* ---- 곡명만 겹치는 곡을 등록할 때 묻기 ---- */
var askSongId = "", askMatches = [];
function titleMatches(title, artist){
  var tk = tkey(title), k = mk(title, artist);
  return results.filter(function(r){ return tkey(r.title)===tk && mk(r.title,r.artist)!==k; });
}
function askTitle(s, matches, evId){
  askSongId = s.id; askMatches = matches; askEvId = evId || "";
  document.getElementById("askHint").textContent = "\u2018"+ta(s.title,s.artist)+"\u2019\uc744 \ub4f1\ub85d\ud588\uc2b5\ub2c8\ub2e4. \uac80\uc5f4 \uacb0\uacfc \ubaa9\ub85d\uc5d0 \uace1\uba85\uc774 \uac19\uc740 \uace1\uc774 \uc788\uc5b4\uc694. \uac19\uc740 \uace1\uc774\uba74 \uadf8 \uacb0\uacfc\ub97c \uc801\uc6a9\ud560\uae4c\uc694?";
  document.getElementById("askBody").innerHTML = matches.map(function(m,i){
    return '<div class="drow"><span class="badge b-'+m.result+'" aria-label="'+LABEL[m.result]+'">'+SYM[m.result]+'</span><span class="dart">'+esc(ta(m.title,m.artist))+'</span><button type="button" class="pick" onclick="askApply('+i+')">\uc774 \uacb0\uacfc \uc801\uc6a9</button></div>';
  }).join("");
  var d = document.getElementById("askDlg");
  if(!d.open){ if(d.showModal) d.showModal(); else d.setAttribute("open",""); }
}
var askEvId = "";
function askApply(i){   // 곡명만 같은 곡의 결과를 이 곡에 적용: 이 곡의 기록을 만들고 같은 곡의 모든 신청에도 반영
  var m = askMatches[i], ev = askEvId? evById(askEvId) : null;
  var en = ev? ev.entries.find(function(x){return x.id===askSongId}) : songs.find(function(x){return x.id===askSongId});
  if(m && en){
    var A = openAll(), c = commitResult(A, en.title, en.artist, m.result, false, en.id);
    if(c.ok){ A.flush(); saveR(); }
    else if(!c.pending){ if(askEvId) enote(c.msg, true); else note(c.msg); }
    render(); renderE(); renderR();
  }
  askClose();
}
function askClose(){
  var d = document.getElementById("askDlg");
  if(d.close) d.close(); else d.removeAttribute("open");
}

/* ---- 신청 시간: 시간·분 입력칸은 항상 표시, 분이 비면 시간 미등록 ---- */

/* ---- 곡 정보 수정 ---- */
function editSong(id){
  var s = songs.find(function(x){return x.id===id});
  if(!s) return;
  editId = id;
  document.getElementById("eTitle").value = s.title;
  document.getElementById("eArtist").value = s.artist;
  document.getElementById("eKind").value = s.requested===true? "req" : s.requested===false? "pick" : "";
  var h = s.reqTime? parseInt(s.reqTime.slice(0,2),10) : 0;
  var opts = '<option value="">없음</option><option value="7">오전 7시</option><option value="8">오전 8시</option>';
  if(h && h!==7 && h!==8) opts += '<option value="'+h+'">오전 '+h+'시</option>';
  var eh = document.getElementById("eHour");
  eh.innerHTML = opts; eh.value = h? String(h) : "";
  document.getElementById("eMin").value = s.reqTime? String(parseInt(s.reqTime.slice(3),10)) : "";
  document.getElementById("editSongMsg").textContent = "";
  var d = document.getElementById("editDlg");
  if(!d.open){ if(d.showModal) d.showModal(); else d.setAttribute("open",""); }
}
function editClose(){
  var d = document.getElementById("editDlg");
  if(d.close) d.close(); else d.removeAttribute("open");
}
function saveEdit(){
  var s = songs.find(function(x){return x.id===editId});
  var em = document.getElementById("editSongMsg");
  if(!s){ editClose(); return; }
  var title = nz(document.getElementById("eTitle").value).trim(), artist = nz(document.getElementById("eArtist").value).trim();
  if(!title){ em.textContent = "곡명 입력 필요. (아티스트명은 비워 둘 수 있음)"; return; }
  var oldK = mk(s.title, s.artist), newK = mk(title, artist);
  var hour = document.getElementById("eHour").value, mv = document.getElementById("eMin").value.trim(), rt = "";
  if(hour){
    var mn = parseInt(mv, 10);
    if(mv==="" ||!(mn>=0 && mn<=59)){ em.textContent = "신청 시간(분)을 0~59 사이 숫자로 입력 필요."; return; }
    rt = ("0"+hour).slice(-2) + ":" + (mn<10? "0" : "") + mn;
  }
  var bm = renameBlocked(s, title, artist);
  if(bm){ em.textContent = bm; return; }
  var oldLy = lyricText(s.title, s.artist);
  if(rt) s.reqTime = rt; else delete s.reqTime;
  var kind = document.getElementById("eKind").value;
  if(kind==="") delete s.requested; else s.requested = (kind==="req");
  var A = openAll(), h = A.items.find(function(x){ return x.it===s; }), st = "none";
  if(h) st = renameItem(A, h, title, artist); else{ s.title = title; s.artist = artist; }
  A.flush(); saveR(); render(); renderE(); renderR();
  editClose();
  autoCensor();
  var nextT = function(){ if(st==="none" && newK!==oldK){ var tm = titleMatches(title, artist); if(tm.length) askTitle(s, tm); } };   // 검열 안 된 곡: 곡명만 같은 곡이 있는지 다시 확인
  if(!lyricResetAsk(oldLy, oldK, newK, title, artist, nextT)) nextT();
}
document.getElementById("rq").addEventListener("input", function(e){ rq = e.target.value; render(); });
document.getElementById("sortSel").addEventListener("change", function(e){ sortMode = e.target.value; render(); });

/* ---- 창 바깥(어두운 배경)을 누르면 닫기: 누르기와 떼기가 모두 배경일 때만 (입력창에서 드래그하다 놓아도 안 닫힘) ---- */
function backdropClose(id, fn){
  var d = document.getElementById(id), down = null;
  d.addEventListener("mousedown", function(e){ down = e.target; });
  d.addEventListener("click", function(e){ if(e.target===d && down===d) fn(); down = null; });
}
backdropClose("askDlg", function(){ askClose(); });
backdropClose("dlg", function(){ closeDup(); });
backdropClose("guideDlg", function(){ closeGuide(); });
backdropClose("copyRecDlg", function(){ copyRecClose(); });
backdropClose("unifyDlg", function(){ unifyCancel(); });

/* ---- 신청 시간 1분 전 알림 (기기의 현재 시각 사용) ---- */
var alertOn = true, soonItems = [];
try{ alertOn = store.getItem("morningMusic.alertOn")!=="0"; }catch(e){}
function todayStr(){ var d = new Date(); return d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-"+pad2(d.getDate()); }
function tomorrowStr(){ var d = new Date(); d.setDate(d.getDate()+1); return d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-"+pad2(d.getDate()); }
function setAlert(on){ alertOn =!!on; try{ store.setItem("morningMusic.alertOn", on? "1" : "0"); }catch(e){ console.warn("저장 실패", e); } if(on) checkAlerts(); }
function alertItems(){   // 오늘 신청 시간이 있고 아직 재생 표시가 없는 곡들 (신청곡 목록 + 오늘 진행 중인 이벤트 곡). 어느 탭·어느 달을 보고 있어도 대상
  var d = new Date(), ty = d.getFullYear(), tm = d.getMonth()+1, today = todayStr(), items = [], seenId = {};
  function pushSong(x){
    if(seenId[x.id] ||!x.reqTime || x.play) return;
    seenId[x.id] = 1;
    items.push({id:x.id, title:x.title, artist:x.artist, reqTime:x.reqTime, label:(x.requested===false? "선곡" : "신청곡")});
  }
  var thisMonth = (ty===year && tm===month);
  (thisMonth? songs : loadKey(skey(ty, tm))).forEach(function(x){ if(!x.day || x.day===today) pushSong(x); });
  if(!thisMonth) songs.forEach(function(x){ if(x.day===today) pushSong(x); });   // 지금 다른 달 목록을 보고 있어도 오늘 등록한 곡은 알림
  [ty-1, ty].forEach(function(y){
    getEv(y).forEach(function(ev){
      var st = String(ev.start || ev.date || "").slice(0,10), en = String(ev.end || "").slice(0,10) || st;
      if(!st){   // 날짜 없는 이벤트는 만든 달에 진행 중인 것으로 봄 (신청곡 목록 표시와 같은 기준)
        if(!ev.at) return;
        var cd = new Date(ev.at); if(cd.getFullYear()!==ty || cd.getMonth()+1!==tm) return;
      }else if(st>today || en<today) return;
      ev.entries.forEach(function(e){
        if(e.reqTime &&!e.play) items.push({id:"ev-"+e.id, title:e.title, artist:e.artist, reqTime:e.reqTime,
          label:"이벤트 "+ev.name+((e.cls||e.name)? " · "+(e.cls||"")+(e.cls&&e.name? " " : "")+(e.name||"") : "")});
      });
    });
  });
  return items;
}
function loadAlerted(today){
  try{ var o = JSON.parse(store.getItem("morningMusic.alerted") || "null"); if(o && o.day===today && o.ids) return o.ids; }catch(e){}
  return {};
}
function checkAlerts(){
  if(!loaded ||!alertOn) return;
  var d = new Date(), nowS = d.getHours()*3600 + d.getMinutes()*60 + d.getSeconds(), today = todayStr(), seen = loadAlerted(today), due = [];
  alertItems().forEach(function(it){
    var reqS = (parseInt(it.reqTime.slice(0,2),10)*60 + parseInt(it.reqTime.slice(3),10))*60, rem = reqS - nowS;
    if(rem<=60 && rem>-120 &&!seen[it.id]){ seen[it.id] = 1; it.rem = rem; due.push(it); }   // 1분 전부터 알림 (화면이 백그라운드라 늦게 확인돼도 2분 안이면 알림)
  });
  if(due.length){
    try{ store.setItem("morningMusic.alerted", JSON.stringify({day:today, ids:seen})); }catch(e){}
    showSoon(due);
  }
}
function showSoon(items){
  soonItems = soonItems.concat(items);
  var late = soonItems.every(function(it){ return it.rem<=0; });
  document.getElementById("soonT").textContent = late? "신청 시간 경과" : "신청 시간 1분 전";
  document.getElementById("soonList").innerHTML = soonItems.map(function(it){
    return '<div class="soonitem"><b>'+esc(ta(it.title, it.artist))+'</b><small>'+esc(it.label)+' · 신청 오전 '+parseInt(it.reqTime.slice(0,2),10)+'시 '+parseInt(it.reqTime.slice(3),10)+'분'+(it.rem>0? ' · 약 '+it.rem+'초 남음' : '')+'</small></div>';
  }).join("");
  openD("soonDlg");
}
function soonClose(){ soonItems = []; closeD("soonDlg"); }
setInterval(checkAlerts, 5000);
document.addEventListener("visibilitychange", function(){ if(!document.hidden) checkAlerts(); });

/* ---- 이벤트 목록 ---- */
var EVKEY = "morningMusic.events.v1", STKEY = "morningMusic.eventStats.v1";
var events = [], evOpen = "", evSortMode = "reg", evEditId = "", enEv = "", enId = "";
var evLateOpen = Object.create(null);
function newDraft(){ return {cls:"", name:"", title:"", artist:"", res:"", kind:"req", hour:"8", min:""}; }
var evDraft = newDraft();
function fmtReq(t){ return "오전 "+parseInt(t.slice(0,2),10)+"시 "+parseInt(t.slice(3),10)+"분"; }
function parseReq(h, m){   // 시·분 → "08:05" (잘못된 분이면 null)
  var mn = parseInt(m, 10);
  if(String(m).trim()==="" ||!(mn>=0 && mn<=59)) return null;
  return "0"+h+":"+(mn<10? "0" : "")+mn;
}
var STAT_DEFS = [["total","전체 신청 수"],["classes","참여 반 수"],["dupSongs","중복 신청된 곡 수"],["topSong","가장 많이 신청된 곡"],["topClass","가장 많이 신청한 반"],["topOk","✓ 체크가 가장 많은 반"],["tally","검열 결과 합계"]];
function evOn(ev){ var o = {}; STAT_DEFS.forEach(function(d){ o[d[0]] =!ev.stats || ev.stats[d[0]]!==false; }); return o; }
function fmtPeriod(ev){
  var a = fmtDate(ev.start || ev.date), b = fmtDate(ev.end);
  return a && b? a+" ~ "+b : a? a+" ~" : b? "~ "+b : "";
}
function evkey(y){ return "morningMusic.events."+y; }
function saveE(){ saveEData(); afterSave(); }
function saveEData(){ if(!loaded) return; try{ store.setItem(evkey(year), JSON.stringify(events)); }catch(e){ console.warn("저장 실패", e); } schedAuto(); scheduleCheck(); }
function cleanEvents(list){
  list = (Array.isArray(list)? list : []).filter(function(ev){ return ev && ev.id && ev.name; });
  list.forEach(function(ev){ if(!Array.isArray(ev.entries)) ev.entries = []; });
  return list;
}
function archiveExpiredEvents(){
  var today=todayStr(), changed=false;
  events.forEach(function(ev){ if(!ev.archived && ev.end && ev.end<today){ ev.archived=true; ev.archivedAt=Date.now(); changed=true; } });
  if(changed) saveE();
}
function getEv(y){ return y===year? events : cleanEvents(loadKey(evkey(y))); }
function evYears(){   // 이벤트가 저장된 연도들
  var ys = [];
  try{
    for(var i=0;i<store.length;i++){
      var m = String(store.key(i)).match(/^morningMusic\.events\.(\d+)$/);
      if(m){ var y = parseInt(m[1],10); if(getEv(y).length) ys.push(y); }
    }
  }catch(e){}
  if(events.length && ys.indexOf(year)<0) ys.push(year);
  return ys.sort(function(a,b){return a-b});
}
function migrateEvents(){   // 연도 구분 없이 저장하던 이전 버전 → 시작일(없으면 만든 해)의 연도로 나눠 옮김
  try{
    var old = store.getItem(EVKEY); if(old===null) return;
    var by = {};
    cleanEvents(JSON.parse(old)).forEach(function(ev){
      var y = parseInt(String(ev.start || ev.date || "").slice(0,4), 10) || (ev.at? new Date(ev.at).getFullYear() : year);
      (by[y] = by[y] || []).push(ev);
    });
    Object.keys(by).forEach(function(y){ store.setItem(evkey(y), JSON.stringify(cleanEvents(loadKey(evkey(y))).concat(by[y]))); });
    store.removeItem(EVKEY);
  }catch(e){}
}
function loadEvents(){ events = cleanEvents(loadKey(evkey(year))); }
function enote(t, bad){ var m = document.getElementById("emsg"); m.style.color = bad? "var(--bad)" : ""; m.textContent = t || ""; }
function ckey(c){ return nz(c).toLowerCase().replace(/\s+/g,"").replace(/반$/,""); }
function evById(id){ return events.find(function(x){return x.id===id}); }
function evIsEnded(ev){ var end = String(ev && (ev.end || ev.date) || "").slice(0,10); return !!end && end < todayStr(); }
function evLateCount(ev){ return Math.max(0, Number(ev && ev.lateAdded) || 0); }
function evOpenLate(id){ var ev=evById(id); if(!ev || !evIsEnded(ev) || evLateCount(ev)>=5) return; evLateOpen[id]=true; evOpen=id; renderE(); }
function fmtDate(d){ var m = String(d||"").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[1]+"."+parseInt(m[2],10)+"."+parseInt(m[3],10) : ""; }
function openD(id){ var d = document.getElementById(id); if(!d.open){ if(d.showModal) d.showModal(); else d.setAttribute("open",""); } }
function closeD(id){ var d = document.getElementById(id); if(d.close) d.close(); else d.removeAttribute("open"); }

function openEvDlg(id){
  evEditId = id;
  var ev = id? evById(id) : null;
  document.getElementById("evT").textContent = ev? "이벤트 수정" : "이벤트 추가하기";
  document.getElementById("evName").value = ev? ev.name : "";
  document.getElementById("evStart").value = ev? (ev.start || ev.date || "") : "";
  document.getElementById("evEnd").value = ev? (ev.end||"") : "";
  var on = ev? evOn(ev) : evOn({});
  document.getElementById("evStatBox").innerHTML = STAT_DEFS.map(function(d){
    return '<label><input type="checkbox" id="evSt_'+d[0]+'"'+(on[d[0]]?' checked':'')+'> '+d[1]+'</label>';
  }).join("");
  document.getElementById("evMsg").textContent = "";
  openD("evDlg");
  setTimeout(function(){ document.getElementById("evName").focus(); }, 50);
}
function evDlgClose(){ closeD("evDlg"); }
function saveEv(){
  var name = nz(document.getElementById("evName").value).trim(), st = document.getElementById("evStart").value || "", en = document.getElementById("evEnd").value || "";
  if(!name){ document.getElementById("evMsg").textContent = "이벤트 이름 입력 필요."; return; }
  if(st && en && en<st){ document.getElementById("evMsg").textContent = "종료일이 시작일보다 빠릅니다. 기간 확인 필요."; return; }
  var stats = {}; STAT_DEFS.forEach(function(d){ stats[d[0]] = document.getElementById("evSt_"+d[0]).checked; });
  var ev = evEditId? evById(evEditId) : null;
  if(ev){ ev.name = name; ev.start = st; ev.end = en; ev.stats = stats; delete ev.date; }
  else{ ev = {id:uid(), name:name, start:st, end:en, stats:stats, entries:[], at:Date.now()}; events.unshift(ev); evOpen = ev.id; evDraft = newDraft(); }
  saveE(); renderE(); evDlgClose();
}
function toggleEv(id){ evOpen = (evOpen===id)? "" : id; evDraft.name = ""; evDraft.title = ""; evDraft.artist = ""; evDraft.res = ""; evDraft.min = ""; enote(""); renderE(); }
function delEv(id){ confirmDel(id, function(){ var ev0 = events.find(function(x){return x.id===id}), ents = ev0? ev0.entries.slice() : []; events = events.filter(function(x){return x.id!==id}); if(evOpen===id) evOpen = ""; saveE(); var d = dropResultsFrom(ents); renderE(); render(); if(d.done) renderR(); }); }

function addEntry(e, evId){
  e.preventDefault();
  var ev = evById(evId); if(!ev) return false;
  var late = evIsEnded(ev);
  if(late && (!evLateOpen[evId] || evLateCount(ev)>=5)){ enote("기간이 끝난 이벤트는 ‘추가 등록’ 버튼으로 최대 5곡까지 등록할 수 있습니다.", true); return false; }
  var cls = nz(document.getElementById("evCls").value).trim(), person = nz(document.getElementById("evPerson").value).trim(),
      title = nz(document.getElementById("evTitle").value).trim(), artist = nz(document.getElementById("evArtist").value).trim();
  if(!cls ||!title){ enote("학년-반과 곡명 입력 필요. (이름·아티스트명은 비워 둘 수 있음)", true); (!cls? document.getElementById("evCls") : document.getElementById("evTitle")).focus(); return false; }
  var useT = document.getElementById("evReqMin").value.trim()!=="", rt = "";
  if(useT){
    rt = parseReq(document.getElementById("evReqHour").value, document.getElementById("evReqMin").value);
    if(rt===null){ enote("신청 시간(분)을 0~59 사이 숫자로 입력 필요.", true); document.getElementById("evReqMin").focus(); return false; }
  }
  var sameT = ev.entries.filter(function(x){ return tk(x.title)===tk(title); });
  var commit = function(nd){
    var res0 = document.getElementById("evRes").value, known0 = findResult(title, artist);
    if(res0 && known0 && known0.result!==res0){
      appConfirm("이 곡은 이미 검열 결과 목록에 "+SYM[known0.result]+"로 있음.\n"+SYM[res0]+"로 바꾸면 같은 곡의 모든 신청(다른 달·연도 포함)도 함께 변경됨. 변경 진행?\n(취소하면 기존 결과 "+SYM[known0.result]+"를 그대로 적용함.)", function(){ commit2(nd, res0); }, function(){ commit2(nd, ""); });
      return;
    }
    commit2(nd, res0);
  };
  var commit2 = function(nd, res){
    var auto = "";
    var en = {id:uid(), cls:cls, name:person, title:title, artist:artist, result:"", requested:(document.getElementById("evKind").value==="req")};
    if(rt) en.reqTime = rt;
    if(nd) en.nd = true;   // 다른 곡
    ev.entries.push(en);
    if(late) ev.lateAdded = evLateCount(ev) + 1;
    var known = findResult(en.title, en.artist);
    if(res){   // 직접 고른 결과: 결과 목록과 같은 곡의 모든 신청에 함께 반영
      var A = openAll(), c = commitResult(A, en.title, en.artist, res, true, en.id);
      if(c.ok){ A.flush(); if(known && known.result!==res) auto = " 같은 곡의 결과를 "+SYM[res]+"로 변경 완료."; }
      else{ auto = " "+c.msg; if(known) entCensorLocal(en, known.result); }
    }else if(known){ entCensorLocal(en, known.result); auto = " 검열 결과 목록에 있는 곡이라 "+SYM[known.result]+"를 자동 적용 완료."; }
    evDraft.cls = cls; evDraft.name = ""; evDraft.title = ""; evDraft.artist = ""; evDraft.res = ""; evDraft.min = "";
    saveE(); saveR();
    enote(sameT.length? "곡명이 같은 곡이 이미 "+sameT.length+"곡 있지만 삭제하지 않고 그대로 기록 완료."+auto : auto.trim());
    renderE(); render(); renderR();
    if(!res &&!known){ var tm = titleMatches(en.title, en.artist); if(tm.length) askTitle(en, tm, evId); }   // 곡명만 같은 곡이 검열 결과에 있으면 물어봄
    else { var tt = document.getElementById("evTitle"); if(tt) tt.focus(); }
  };
  if(needDupAsk(sameT, title, artist)){
    var lst = dupAskList(sameT, artist);
    openDupAsk(lst, "‘"+title+"’과 곡명이 같은 곡이 이 이벤트에 이미 "+lst.length+"곡 있음. 같은 곡(중복)? 어느 쪽을 고르든 지우지 않고 기록함.", "등록 취소", function(nd){
      if(nd===null) return;
      if(nd===true){ commit(true); return; }
      var mem = unifyMembers(sameT.filter(function(x){ return!x.nd; })).concat([{title:title, artist:artist, result:"", pending:true}]);
      openUnify(mem, "‘"+title+"’을 같은 곡으로 기록함. 아티스트명을 무엇으로 통일할지 선택 필요. 같은 곡이 아닌 항목은 체크 해제.", function(pick){
        if(!pick) return;
        title = pick.title; artist = pick.artist;
        commit(false);
      });
    });
    return false;
  }
  commit(false);
  return false;
}
function setEntryRes(evId, id, v){   // 이벤트 목록의 검열 버튼: 신청곡 목록과 같은 규칙(같은 곡의 모든 신청에 한꺼번에 반영)
  rej = "";
  var ev = evById(evId), en = ev && ev.entries.find(function(x){return x.id===id}); if(!en) return;
  var rec = findResult(en.title, en.artist);
  if(toggleResult(en.title, en.artist, rec? rec.result : (en.result||""), v, enote, en.id)){ renderE(); render(); renderR(); }
}
function refreshEvList(id){ var ev = evById(id), box = document.getElementById("evEnt-"+id); if(ev && box) box.innerHTML = evListHtml(ev); }
function setEntryPlay(evId, id, v){   // 이벤트 목록에서도 재생 여부 기록 (신청곡 목록과 같은 규칙)
  var ev = evById(evId), en = ev && ev.entries.find(function(x){return x.id===id});
  if(!en || en.result==="x") return;
  if(v==="o" &&!en.result){   // 검열 결과 없이 ○ → 흔들림 + 안내
    clearTimeout(rejT); rej = id; refreshEvList(evId);
    rejT = setTimeout(function(){ rej = ""; refreshEvList(evId); }, 2500);
    return;
  }
  rej = "";
  en.play = (en.play===v)? "" : v;
  if(en.play==="o") en.playedAt = Date.now(); else delete en.playedAt;   // 끄면 시각 기록도 삭제
  if(!en.play) delete en.play;
  saveE(); refreshEvList(evId); render();
}
function delEntry(evId, id){
  var ev0 = evById(evId), en0 = ev0 && ev0.entries.find(function(x){return x.id===id});
  if(!en0 || en0.play) return;   // 재생 여부가 선택된 곡은 삭제 불가
  confirmDel(id, function(){
    var ev = evById(evId); if(!ev) return;
    ev.entries = ev.entries.filter(function(x){return x.id!==id});
    saveE(); var d = dropResultsFrom([en0]); renderE(); render(); if(d.done) renderR();
  });
}
function delEventRow(evId, y, enId){   // 신청곡 목록에서 이벤트 곡 삭제 (지난해 이벤트 곡 포함, 재생 표시된 곡은 삭제 불가)
  var arr = getEv(y), ev = arr.find(function(x){return x.id===evId}), en0 = ev && ev.entries.find(function(x){return x.id===enId});
  if(!en0 || en0.play) return;
  confirmDel(enId, function(){ doDelEvEntry(arr, ev, en0, y); });
}
function doDelEvEntry(arr, ev, en0, y){
  ev.entries = ev.entries.filter(function(x){return x.id!==en0.id});
  if(y===year) saveE(); else{ try{ store.setItem(evkey(y), JSON.stringify(arr)); }catch(e){ console.warn("저장 실패", e); } schedAuto(); }
  var d = dropResultsFrom([en0]); renderE(); render(); if(d.done) renderR();
}
var enYear = 0, enArr = [];
function openEnDlg(evId, id, y){
  enYear = (y===undefined? year : y); enArr = getEv(enYear);   // 신청곡 목록에서 열면 이벤트가 속한 연도의 데이터를 사용
  var ev = enArr.find(function(x){return x.id===evId}), en = ev && ev.entries.find(function(x){return x.id===id}); if(!en) return;
  enEv = evId; enId = id;
  document.getElementById("enCls").value = en.cls; document.getElementById("enPerson").value = en.name || "";
  document.getElementById("enTitle").value = en.title; document.getElementById("enArtist").value = en.artist;
  document.getElementById("enKind").value = en.requested===false? "pick" : "req";
  document.getElementById("enHour").value = en.reqTime? String(parseInt(en.reqTime.slice(0,2),10)) : "";
  document.getElementById("enMin").value = en.reqTime? String(parseInt(en.reqTime.slice(3),10)) : "";
  document.getElementById("enMsg").textContent = ""; openD("enDlg");
}
function enDlgClose(){ closeD("enDlg"); }
function entCensorLocal(en, v){   // 이벤트 항목의 검열 표시만 바꿈 (검열 결과 목록은 건드리지 않음)
  var tmp = {censor:en.result||"", play:en.play||"", playedAt:en.playedAt};
  applyCensor(tmp, v);
  en.result = tmp.censor; if(tmp.play) en.play = tmp.play; else delete en.play;
  if(tmp.play!=="o") delete en.playedAt;
}
function saveEn(){
  var A = openAll(), h = A.items.find(function(x){ return x.ent && x.it.id===enId; }), msg = document.getElementById("enMsg");
  if(!h){ enDlgClose(); return; }
  var en = h.it;
  var c = nz(document.getElementById("enCls").value).trim(), p = nz(document.getElementById("enPerson").value).trim(),
      t = nz(document.getElementById("enTitle").value).trim(), a = nz(document.getElementById("enArtist").value).trim(), hr = document.getElementById("enHour").value, rt = "";
  if(!t){ msg.textContent = "곡명 입력 필요. (아티스트명은 비워 둘 수 있음)"; return; }
  if(hr){ rt = parseReq(hr, document.getElementById("enMin").value); if(rt===null){ msg.textContent = "신청 시간(분)을 0~59 사이 숫자로 입력 필요."; return; } }
  var bm = renameBlocked(en, t, a);
  if(bm){ msg.textContent = bm; return; }
  var oldK = mk(en.title, en.artist), newK = mk(t, a), oldLy = lyricText(en.title, en.artist);
  en.cls = c; en.name = p; en.requested = (document.getElementById("enKind").value==="req");
  if(rt) en.reqTime = rt; else delete en.reqTime;
  h.file.dirty = true;
  var st = renameItem(A, h, t, a);   // 곡이 바뀌면 바뀐 이름으로 검열 결과 목록을 다시 찾아서 반영 (신청곡 목록 수정과 같은 규칙)
  A.flush(); saveR();
  renderE(); render(); renderR(); enDlgClose();
  autoCensor();
  var nextT = function(){ if(st==="none" && newK!==oldK && enYear===year){ var tm = titleMatches(t, a); if(tm.length) askTitle(en, tm, enEv); } };
  if(!lyricResetAsk(oldLy, oldK, newK, t, a, nextT)) nextT();
}
function tops(map){   // 가장 큰 값을 가진 항목들 (공동 1위 포함)
  var max = 0, out = [];
  Object.keys(map).forEach(function(k){ if(map[k].n>max) max = map[k].n; });
  if(max>0) Object.keys(map).forEach(function(k){ if(map[k].n===max) out.push(map[k]); });
  return {max:max, items:out};
}
function listNames(items, fn, limit){
  var s = items.slice(0, limit).map(fn).join(", ");
  return items.length>limit? s+" 외 "+(items.length-limit)+"곳" : s;
}
function evStats(ev){
  var cl = {}, sg = {}, t = {ok:0, tri:0, x:0, none:0};
  ev.entries.forEach(function(e){
    var ck = ckey(e.cls);
    if(ck){ var c = cl[ck] || (cl[ck] = {name:e.cls, n:0, ok:0}); c.n++; if(e.result==="ok") c.ok++; }
    var sk = e.nd? "nd:"+tk(e.title) : tk(e.title), s = sg[sk] || (sg[sk] = {title:e.title, artist:e.artist, n:0});   // 곡명만 비교, '다른 곡'은 따로
    if(nz(s.artist).toLowerCase()!==nz(e.artist).toLowerCase()) s.mixed = true;   // 아티스트가 다르면 곡명만 표시
    s.n++; t[e.result || "none"]++;
  });
  var dupKeys = Object.keys(sg).filter(function(k){return sg[k].n>1});
  var okMap = {}; Object.keys(cl).forEach(function(k){ okMap[k] = {name:cl[k].name, n:cl[k].ok}; });
  return {total:ev.entries.length, classes:Object.keys(cl).length, sg:sg, dupSongs:dupKeys.length,
    dupExtra:dupKeys.reduce(function(a,k){return a+sg[k].n-1}, 0), topSong:tops(sg), topClass:tops(cl), topOk:tops(okMap), tally:t};
}
function statCards(ev){
  var st = evStats(ev), h = "", on = evOn(ev);
  function card(label, val){ return '<div class="stat"><small>'+label+'</small><b>'+val+'</b></div>'; }
  var nm = function(x){ return esc(x.name)+"반"; };
  if(on.total) h += card("전체 신청 수", st.total+"건");
  if(on.classes) h += card("참여 반 수", st.classes+"개 반");
  if(on.dupSongs) h += card("중복 신청된 곡 수", st.dupSongs+"곡"+(st.dupSongs? " (추가 신청 "+st.dupExtra+"건)" : ""));
  if(on.topSong) h += card("가장 많이 신청된 곡", st.topSong.max>1? listNames(st.topSong.items, function(s){return esc(s.mixed? s.title : ta(s.title,s.artist))}, 3)+" · "+st.topSong.max+"번" : "중복 신청 없음");
  if(on.topClass) h += card("가장 많이 신청한 반", st.topClass.max? listNames(st.topClass.items, nm, 5)+" · "+st.topClass.max+"건" : "기록 없음");
  if(on.topOk) h += card("✓ 체크가 가장 많은 반", st.topOk.max? listNames(st.topOk.items, nm, 5)+" · ✓ "+st.topOk.max+"개" : "✓ 기록 없음");
  if(on.tally) h += card("검열 결과 합계", "✓ "+st.tally.ok+" · △ "+st.tally.tri+" · ✕ "+st.tally.x+" · 미검열 "+st.tally.none);
  return h? '<div class="stats">'+h+'</div>' : '<p class="hint">표시할 통계가 선택되지 않았음. 이벤트 수정에서 선택.</p>';
}
function gradeClass(c){   // "2-3", "2-3반" → [2,3] / "3반" → [999,3] / 없음 → [9999,0]
  c = nz(c);
  var m = c.match(/(\d+)\D+(\d+)/);
  if(m) return [parseInt(m[1],10), parseInt(m[2],10)];
  m = c.match(/(\d+)/);
  return m? [999, parseInt(m[1],10)] : [9999, 0];
}
function entryOrder(ev){
  var arr = ev.entries.map(function(e,i){return {e:e,i:i}});
  if(evSortMode==="cls" || evSortMode==="clsrev") arr.sort(function(a,b){
    var x = gradeClass(a.e.cls), y = gradeClass(b.e.cls), dir = (evSortMode==="clsrev"? -1 : 1);
    if(x[0]!==y[0]) return x[0]===9999? 1 : y[0]===9999? -1 : dir*(x[0]-y[0]);   // 학년(반 정보가 없는 항목은 맨 뒤)
    if(x[1]!==y[1]) return dir*(x[1]-y[1]);                                       // 반
    return nz(a.e.name).localeCompare(nz(b.e.name), "ko") || a.i-b.i;             // 같은 반이면 이름 → 등록순
  });
  else if(evSortMode==="regrev") arr.reverse();
  else if(evSortMode==="time" || evSortMode==="timelate") arr.sort(function(a,b){
    var x = a.e.reqTime || "", y = b.e.reqTime || "", late = (evSortMode==="timelate");
    if(x===y) return a.i-b.i;
    if(!x) return 1;                              // 신청 시간이 없는 항목은 맨 뒤
    if(!y) return -1;
    return late? (x>y? -1 : 1) : (x<y? -1 : 1);
  });
  else if(evSortMode==="title") arr.sort(function(a,b){ return a.e.title.localeCompare(b.e.title, "ko") || a.i-b.i; });
  return arr.map(function(x){return x.e});
}
var evQuery = {};   // 이벤트마다 따로 기억하는 검색어
function evListHtml(ev){
  var dgE = dupTitles(ev.entries), q = String(evQuery[ev.id] || "").trim().toLowerCase();   // 검색어가 없으면 필터 없음
  var rows = entryOrder(ev);
  if(q) rows = rows.filter(function(e){ return [e.title, e.artist, e.cls, e.name].some(function(v){ return nz(v).toLowerCase().indexOf(q)>-1; }); });
  var h = '<div class="evsort"><span>'+(q? '조건에 맞는 곡 '+rows.length+'건 (전체 '+ev.entries.length+'건)' : '신청 '+ev.entries.length+'건')+'</span><label>정렬 <select onchange="evSortMode=this.value;renderE()">'
    + [["reg","등록순"],["regrev","등록 역순 (최근 먼저)"],["time","신청 시간 빠른순"],["timelate","신청 시간 느린순"],["cls","학년·반 순서"],["clsrev","학년·반 역순"],["title","곡명 순서"]].map(function(o){return '<option value="'+o[0]+'"'+(evSortMode===o[0]?' selected':'')+'>'+o[1]+'</option>'}).join("")+'</select></label></div>';
  if(!ev.entries.length) return h + '<div class="empty">아직 신청이 없음. 위에서 반과 곡을 입력해 추가.</div>';
  if(!rows.length) return h + '<div class="empty">검색 조건에 맞는 곡이 없음.</div>';
  return h + '<ul>'+rows.map(function(e){
        var r = e.result, locked = (r==="x");
        var bCopy = '<details class="more"><summary aria-label="더 보기">…</summary><div class="moremenu"><button type="button" onclick="copyName(this,\'ent\',\''+ev.id+'\',\''+e.id+'\')">곡명, 아티스트 복사</button><button type="button" onclick="openSongMemo(\'ev-'+e.id+'\')">신청곡 메모'+(e.memo?' 있음':'')+'</button><button type="button" onclick="evLyrics(\''+ev.id+'\',\''+e.id+'\')">가사 등록</button><button type="button" onclick="eventLyricsCopy(\''+ev.id+'\',\''+e.id+'\')">가사 복사</button><button type="button" onclick="eventLyricsPrompt(\''+ev.id+'\',\''+e.id+'\')">검열 프롬프트 복사</button>'+xMenu({id:"ev-"+e.id})+'</div></details>';
        var bEdit = '<button type="button" onclick="openEnDlg(\''+ev.id+'\',\''+e.id+'\')">수정</button>'
          + '<button type="button" class="del'+(pend===e.id&&!e.play?' sure':'')+'"'+(e.play?' disabled title="재생 여부가 선택된 곡은 삭제 불가"':'')+' onclick="delEntry(\''+ev.id+'\',\''+e.id+'\')" aria-label="삭제">'+(pend===e.id?'정말 삭제?':'삭제')+'</button>';
        return '<li id="en-'+e.id+'" class="'+(r?'s-'+r:'')+(e.play==="o"?' played':'')+'"><div><div class="name"><input type="checkbox" class="selchk" data-sid="ev-'+e.id+'" '+(bulkSel["ev-"+e.id]?'checked ':'')+'onchange="bulkToggle(\'ev-'+e.id+'\',this.checked)" aria-label="선택"> '+titleHtml(e.title,e.artist)+(e.requested===false?'<span class="tag sel">선곡</span>':'<span class="tag req">신청곡</span>')+(e.cls||e.name?'<span class="tag">'+(e.cls?esc(e.cls)+(/반$/.test(e.cls)?'':'반'):'')+(e.cls&&e.name?' · ':'')+esc(e.name||'')+'</span>':'')+dupTag(e, dgE, "openDupTag('ent','"+e.id+"','"+ev.id+"')")+'</div>'+(e.artist?'<div class="artist">'+esc(e.artist)+'</div>':'')+(e.reqTime?'<div class="ptime">신청 '+fmtReq(e.reqTime)+'</div>':'')+(e.play==="o"?'<div class="ptime">재생 완료'+(e.playedAt?' · '+fmtTime(e.playedAt):'')+'</div>':e.play==="x"?'<div class="ptime">재생 안 함</div>':'')+xRowExtra({id:"ev-"+e.id,title:e.title,artist:e.artist})+'</div>'
          + '<div class="top-actions">'+bEdit+'</div>'
          + '<div class="row"><div class="grp"><span>검열</span><div class="seg'+(rej===e.id?' nudge':'')+'">'
          + ['ok','tri','x'].map(function(v){ return '<button type="button" class="c-'+v+'" aria-label="검열 '+LABEL[v]+'" aria-pressed="'+(r===v)+'" onclick="setEntryRes(\''+ev.id+'\',\''+e.id+'\',\''+v+'\')">'+SYM[v]+'</button>'; }).join("")
          + '</div></div>'
          + '<div class="grp"><span>재생</span><div class="seg">'
          + '<button type="button" class="p-o'+(rej===e.id?' shake':'')+'" aria-label="재생함" aria-pressed="'+(e.play==="o")+'"'+(locked?' disabled':'')+' onclick="setEntryPlay(\''+ev.id+'\',\''+e.id+'\',\'o\')">○</button>'
          + '<button type="button" class="c-x" aria-label="재생 안 함" aria-pressed="'+(e.play==="x")+'"'+(locked?' disabled':'')+' onclick="setEntryPlay(\''+ev.id+'\',\''+e.id+'\',\'x\')">✕</button>'
          + '</div></div>'
          + (locked? '<span class="note">검열 불가 곡이라 재생 안 함으로 고정됨</span>' : '')
          + (rej===e.id? '<span class="note" role="alert">검열 결과(✓ △ ✕)를 먼저 선택 필요</span>' : '')
          + '<div class="rowact">'+bCopy+'</div>'
          + '</div></li>';
      }).join("")+'</ul>';
}
function evSearch(id, v){   // 이벤트 안 검색: 목록만 다시 그림
  evQuery[id] = v;
  var ev = evById(id), box = document.getElementById("evEnt-"+id);
  if(ev && box) box.innerHTML = evListHtml(ev);
}
/* ---- 이벤트 메모 ---- */
var memoT = {};
var evShowArchived = false;
function evMemoHtml(ev){
  return '<div class="evmemo"><label>이벤트 메모<textarea id="evMemo-'+ev.id+'" rows="3" placeholder="이 이벤트에 대한 메모를 적어 두기 (자동 저장)" oninput="evMemoInput(\''+ev.id+'\',this.value)" onblur="evMemoFlush(\''+ev.id+'\')">'+esc(ev.memo||"")+'</textarea></label><span class="yhint" id="evMemoSt-'+ev.id+'"></span></div>';
}
function evMemoInput(id, v){
  var ev = evById(id); if(!ev) return;
  ev.memo = v;
  var st = document.getElementById("evMemoSt-"+id); if(st) st.textContent = "저장 중…";
  clearTimeout(memoT[id]); memoT[id] = setTimeout(function(){ evMemoFlush(id); }, 600);
}
function flushAllMemos(){   // 아직 저장 대기 중인 메모를 지금 바로 저장 (연도·달을 바꾸거나 화면을 닫기 전에 호출)
  Object.keys(memoT).forEach(function(id){ if(memoT[id]) evMemoFlush(id); });
}
window.addEventListener("pagehide", flushAllMemos);
document.addEventListener("visibilitychange", function(){ if(document.hidden) flushAllMemos(); });
function evMemoFlush(id){
  clearTimeout(memoT[id]); memoT[id] = 0;
  var ev = evById(id); if(!ev) return;
  if(!String(ev.memo||"").trim()) delete ev.memo;
  saveE();
  var st = document.getElementById("evMemoSt-"+id); if(st) st.textContent = ev.memo? "저장됨" : "";
  var fl = document.getElementById("evFlag-"+id); if(fl) fl.hidden =!ev.memo;
}
var afterRenderE = function(){};
function renderE(){
  return keepOpenMenus(function(){ renderListE(); afterRenderE(); })();
}
function renderListE(){
  var ae = document.activeElement, keep = (ae && ae.id && ae.id.indexOf("evMemo-")===0)? {id:ae.id, s:ae.selectionStart, e:ae.selectionEnd} : null;   // 메모 입력 중이면 다시 그려도 커서 유지
  renderE0();
  if(keep){ var t = document.getElementById(keep.id); if(t){ t.focus(); try{ t.setSelectionRange(keep.s, keep.e); }catch(e){} } }
}
function renderE0(){
  var box = document.getElementById("evlist");
  var archivedCount=events.filter(function(ev){return !!ev.archived;}).length;
  var activeEvents=events.filter(function(ev){return evShowArchived?!!ev.archived:(!ev.archived || evIsEnded(ev));});
  if(!activeEvents.length){ box.innerHTML = '<div class="empty">'+(evShowArchived?'보관된 이벤트가 없음.':'등록된 이벤트가 없음. 위의 ‘이벤트 추가하기’ 버튼으로 첫 이벤트를 생성.')+'</div>'+(archivedCount?'<p class="hint">종료된 이벤트 '+archivedCount+'개 자동 보관 <button type="button" onclick="evShowArchived=!evShowArchived;renderE()">'+(evShowArchived?'진행 중 이벤트 보기':'보관 이벤트 보기')+'</button></p>':''); return; }
  box.innerHTML = (archivedCount?'<p class="hint">종료된 이벤트 '+archivedCount+'개 자동 보관 <button type="button" onclick="evShowArchived=!evShowArchived;renderE()">'+(evShowArchived?'진행 중 이벤트 보기':'보관 이벤트 보기')+'</button></p>':'')+activeEvents.map(function(ev){
    var open = evOpen===ev.id, nCls = Object.keys(ev.entries.reduce(function(o,e){ if(ckey(e.cls)) o[ckey(e.cls)] = 1; return o; }, {})).length;
    var ended = evIsEnded(ev), lateN = evLateCount(ev);
    var h = '<section class="evcard'+(ended?' ev-ended':'')+(evLateOpen[ev.id]?' ev-late-open':'')+'"><div class="evhead"><button type="button" class="evt" aria-expanded="'+open+'" onclick="toggleEv(\''+ev.id+'\')">'+(open?'▼ ':'▶ ')+esc(ev.name)
      + '<span class="evmeta">'+(fmtPeriod(ev)? fmtPeriod(ev)+' · ' : '')+ev.entries.length+'건 · '+nCls+'개 반'+(ended?' · 기간 종료':'')+'</span><span class="evmeta" id="evFlag-'+ev.id+'"'+(ev.memo? '' : ' hidden')+'>· 메모 있음</span></button>'
      + (ended? '<button type="button" '+(lateN>=5?'disabled':'')+' onclick="evOpenLate(\''+ev.id+'\')">추가 등록 '+lateN+'/5</button>' : '')
      + '<div class="top-actions"><button type="button" onclick="openEvDlg(\''+ev.id+'\')">수정</button>'
      + '<button type="button" class="del'+(pend===ev.id?' sure':'')+'" onclick="delEv(\''+ev.id+'\')">'+(pend===ev.id?'정말 삭제?':'삭제')+'</button></div></div>';
    if(open){
      var dgE = dupTitles(ev.entries);
      var classes = {}; ev.entries.forEach(function(e){ if(ckey(e.cls)) classes[ckey(e.cls)] = e.cls; });
      h += '<div class="evbody">'+statCards(ev)+evMemoHtml(ev)+(ended&&!evLateOpen[ev.id]? '<p class="hint">기간이 끝났습니다. 추가 등록 버튼을 누르면 5곡까지 더 등록할 수 있습니다.</p>' : '')
        + '<form class="evform" onsubmit="return addEntry(event,\''+ev.id+'\')" novalidate>'
        + '<input type="text" id="evCls" class="cls" list="clsList" placeholder="학년-반 (예: 2-3)" aria-label="학년-반" autocomplete="off" value="'+esc(evDraft.cls)+'" oninput="evDraft.cls=this.value">'
        + '<datalist id="clsList">'+Object.keys(classes).map(function(k){return '<option value="'+esc(classes[k])+'">'}).join("")+'</datalist>'
        + '<input type="text" id="evPerson" class="cls" placeholder="이름" aria-label="이름" autocomplete="off" value="'+esc(evDraft.name)+'" oninput="evDraft.name=this.value">'
        + '<input type="text" id="evTitle" placeholder="곡명" aria-label="곡명" autocomplete="off" value="'+esc(evDraft.title)+'" oninput="evDraft.title=this.value">'
        + '<input type="text" id="evArtist" placeholder="아티스트명 (선택)" aria-label="아티스트명" autocomplete="off" value="'+esc(evDraft.artist)+'" oninput="evDraft.artist=this.value">'
        + '<select id="evRes" aria-label="검열 결과" onchange="evDraft.res=this.value">'+[["","미검열"],["ok","✓ 통과"],["tri","△ 주의"],["x","✕ 불가"]].map(function(o){return '<option value="'+o[0]+'"'+(evDraft.res===o[0]?' selected':'')+'>'+o[1]+'</option>'}).join("")+'</select>'
        + '<button class="add" type="submit">신청 추가</button>'
        + '<div class="reqtime"><label>구분 <select id="evKind" aria-label="구분" onchange="evDraft.kind=this.value"><option value="req"'+(evDraft.kind==="req"?' selected':'')+'>신청곡</option><option value="pick"'+(evDraft.kind==="pick"?' selected':'')+'>선곡</option></select></label>'
        + '<label>신청 시간 <span id="evReqBox" class="reqbox"><select id="evReqHour" aria-label="신청 시간 시" onchange="evDraft.hour=this.value"><option value="8"'+(evDraft.hour==="8"?' selected':'')+'>오전 8시</option><option value="7"'+(evDraft.hour==="7"?' selected':'')+'>오전 7시</option></select> <input type="number" id="evReqMin" min="0" max="59" step="1" inputmode="numeric" placeholder="분 (선택)" aria-label="신청 시간 분" value="'+esc(evDraft.min)+'" oninput="evDraft.min=this.value"> 분</span></label></div></form>'
        + '<div class="evsearch"><input type="search" id="evQ-'+ev.id+'" placeholder="이 이벤트에서 곡명·아티스트·학년-반·이름 검색" aria-label="이벤트 안에서 검색" autocomplete="off" value="'+esc(evQuery[ev.id]||"")+'" oninput="evSearch(\''+ev.id+'\', this.value)"><div class="fgrp"><span>필터</span><div class="chips">'+evFilterHtml(ev.id)+'</div></div></div>'
        + '<div class="sumrow"><span></span><div style="display:flex;gap:6px;flex-wrap:wrap"><button type="button" onclick="openEventReport(\''+ev.id+'\')">결과 정리</button><button type="button" onclick="openDupMgr(\'ev\',\''+ev.id+'\')">중복곡 관리 ('+dupMgrGroups(ev.entries).length+')</button></div></div>'
        + '<div id="evEnt-'+ev.id+'">'+evListHtml(ev)+'</div>';
      h += '</div>';
    }
    return h + '</section>';
  }).join("");
}
/* 옛 백업처럼 한 칸에 '손민정 5-4', '태유민2-2' 식으로 이름과 학년-반이 같이 적힌 경우 나눔 */
function splitClsName(raw){
  raw = nz(raw).trim();
  var m = raw.match(/(\d{1,2})\s*[-~\u2013]\s*(\d{1,2})\s*반?/);
  if(m) return {cls:m[1]+"-"+m[2], name:(raw.slice(0, m.index)+" "+raw.slice(m.index+m[0].length)).replace(/\s+/g," ").trim()};
  if(/\d/.test(raw)) return {cls:raw, name:""};   // '3반' 처럼 반만 적힌 경우
  return {cls:"", name:raw};                      // 숫자가 없으면 이름으로 봄
}
function entKey(e){ return ckey(e.cls)+"|"+nz(e.name).trim()+"|"+mk(e.title,e.artist); }
function mergeInto(arr, list){   // 복원: 같은 이벤트에 이미 있는 만큼만 건너뛰고, 중복곡은 그대로 보존
  var added = 0;
  (Array.isArray(list)? list : []).forEach(function(inc){
    if(!inc ||!inc.name) return;
    var nm = nz(inc.name).trim(), st = String(inc.start || inc.date || ""), en = String(inc.end || ""); inc.id = sid(inc.id);
    var ev = (inc.id && arr.find(function(x){ return x.id===inc.id; })) || arr.find(function(x){ return nz(x.name)===nm && (x.start || x.date || "")===st && (x.end||"")===en; });   // 이름·기간을 고쳐 둔 이벤트도 id로 찾음
    if(!ev){ ev = {id:inc.id || uid(), name:nm, start:st, end:en, stats:inc.stats || null, entries:[], at:Date.now()}; if(!ev.stats) delete ev.stats; arr.push(ev); }
    if(inc.memo &&!ev.memo) ev.memo = String(inc.memo);   // 이미 적어 둔 메모가 있으면 그대로 둠
    var have = Object.create(null), seen = Object.create(null), ids = Object.create(null);
    ev.entries.forEach(function(e){ var k = entKey(e); have[k] = (have[k]||0)+1; ids[e.id] = 1; });
    (inc.entries || []).forEach(function(e){
      if(!e ||!e.title) return;
      var eid = sid(e.id);
      if(eid && ids[eid]) return;   // 이미 있는 항목(고쳐 둔 것 포함)은 그대로 둠 → 원본이 되살아나 2개가 되지 않음
      if(e.name==null){ var sp = splitClsName(e.cls); e = {cls:sp.cls, name:sp.name, title:e.title, artist:e.artist, result:e.result, requested:e.requested, reqTime:e.reqTime}; }
      if(!nz(e.cls).trim() &&!nz(e.name).trim()) return;
      var k = entKey(e); seen[k] = (seen[k]||0)+1;
      if(seen[k] <= (have[k]||0)) return;
      var ne = {id:eid || uid(), cls:nz(e.cls), name:nz(e.name).trim(), title:nz(e.title), artist:nz(e.artist), result:(e.result==="ok"||e.result==="tri"||e.result==="x")? e.result : "", requested:(e.requested!==false)};
      if(/^0[78]:\d{2}$/.test(String(e.reqTime||""))) ne.reqTime = e.reqTime;
      if(e.play==="o" || e.play==="x"){ ne.play = e.play; if(e.play==="o" && e.playedAt) ne.playedAt = e.playedAt; }
      if(e.nd) ne.nd = true;
      if(e.dupOk) ne.dupOk = true;
      if(String(e.story||"").trim()) ne.story = String(e.story).trim().slice(0,500);
      ev.entries.push(ne); ids[ne.id] = 1;
      added++;
    });
  });
  return added;
}
function mergeEvents(list, defY){   // 연도: 시트·백업의 연도 > 이벤트 시작일의 연도 > 현재 연도
  var by = Object.create(null), added = 0, known = Object.create(null);
  evYears().forEach(function(y0){ getEv(y0).forEach(function(x){ known[x.id] = y0; }); });
  (Array.isArray(list)? list : []).forEach(function(inc){
    if(!inc ||!inc.name) return;
    var y = (sid(inc.id) && known[inc.id]) || defY || parseInt(String(inc.start || inc.date || "").slice(0,4), 10) || year;
    (by[y] = by[y] || []).push(inc);
  });
  Object.keys(by).forEach(function(ys){
    var y = parseInt(ys,10), arr = getEv(y);
    added += mergeInto(arr, by[ys]);
    if(y===year) events = arr;
    try{ store.setItem(evkey(y), JSON.stringify(arr)); }catch(e){ console.warn("저장 실패", e); }
  });
  return added;
}
function hash36(str){ var h = 5381; for(var i=0;i<str.length;i++) h = ((h<<5)+h+str.charCodeAt(i))|0; return (h>>>0).toString(36); }
function importEventRows(rows, defY){
  var groups = [], idx = {}, isD = function(v){ return /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? String(v).slice(0,10) : ""; };
  rows.forEach(function(r){
    var nm = nz(r[0]==null? "" : r[0]).trim();
    if(!nm || nm==="이벤트명") return;
    var st = isD(r[1]), en = isD(r[2]), gk = nm+"|"+st+"|"+en;
    if(!(gk in idx)){
      var sl = String(r[3]==null? "" : r[3]), stats = {};
      STAT_DEFS.forEach(function(d){ stats[d[0]] = sl.indexOf(d[1])>-1; });
      idx[gk] = groups.length; groups.push({id:(sid(r[13]) || "Le"+hash36(gk)), name:nm, start:st, end:en, stats:stats, entries:[], occ:{}});
    }
    if(!groups[idx[gk]].memo && r[15]!=null && String(r[15]).trim()) groups[idx[gk]].memo = nz(r[15]);   // 메모 (이벤트 줄마다 같은 값)
    var c = nz(r[4]==null? "" : r[4]).trim(), t = nz(r[5]==null? "" : r[5]).trim(), a = nz(r[6]==null? "" : r[6]).trim();
    var nmc = (r[8]===undefined? undefined : nz(r[8]).trim());   // 이름 열이 없는 옛 백업이면 undefined → 반 칸에서 이름을 분리
    if(!(c || nmc) ||!t) return;
    var rtm = String(r[10]==null ? "" : r[10]).match(/^0?([78]):(\d{1,2})/);
    var grp = groups[idx[gk]], rk = c+"|"+(nmc||"")+"|"+t+"|"+a, on = grp.occ[rk] = (grp.occ[rk]||0)+1;
    var rid = sid(r[14]) || "Le"+hash36(gk+"|"+rk+"|"+on);   // id 열이 없는 옛 백업은 내용으로 같은 id를 만듦
    grp.entries.push({id:rid, cls:c, name:nmc, title:t, artist:a, result:parseResult(r[7]), play:parsePlay(r[11]), playedAt:(parseStamp(r[12])||0), requested:(String(r[9]||"")!=="선곡"), nd:(String(r[16]||"").trim()==="다른곡"), dupOk:(String(r[16]||"").trim()==="같은곡"), reqTime:(rtm? "0"+rtm[1]+":"+(rtm[2].length<2? "0" : "")+rtm[2] : ""), story:(r[17]==null? "" : nz(r[17]).trim().slice(0,500)), memo:(r[18]==null? "" : nz(r[18]).trim().slice(0,1000))});
  });
  return mergeEvents(groups, defY);
}

/* ---- 백업 / 복원 (엑셀: 검열결과 시트 + 연도별 신청곡 시트) ---- */
var KO_RES = {ok:"체크", tri:"세모", x:"가위표"}, KO_PLAY = {o:"동그라미", x:"가위표"};
var dlP = Promise.resolve(null);
try{ if(window.claude && window.claude.use) dlP = Promise.resolve(window.claude.use("downloads")).catch(function(){ return null; }); }catch(e){}
function bkNote(t){   // 지금 보고 있는 화면(홈·파일 저장 / 음악)의 안내 자리에 표시
  t = t || ""; var a = document.getElementById("bkmsg"), h = document.getElementById("bkmsgHome"), onMusic = (typeof curView!=="undefined" && curView==="music");
  if(a) a.textContent = onMusic? t : ""; if(h) h.textContent = onMusic? "" : t;
}
function pad2(n){ return (n<10? "0" : "") + n; }
function stamp(t){
  var d = new Date(t);
  return d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-"+pad2(d.getDate())+" "+pad2(d.getHours())+":"+pad2(d.getMinutes())+":"+pad2(d.getSeconds());
}
function savedMonths(){   // 신청곡이 저장된 달들 [{y,m}]
  var out = [];
  try{
    for(var i=0;i<store.length;i++){
      var k = String(store.key(i)), m = k.match(/^morningMusic\.songs\.(\d+)-(\d{2})$/);
      if(m && loadKey(k).length) out.push({y:parseInt(m[1],10), m:parseInt(m[2],10)});
    }
  }catch(e){}
  return out.sort(function(a,b){ return a.y-b.y || a.m-b.m; });
}
function lyCutMsg(cut){   // 엑셀 셀 한도(32,767자) 때문에 끝이 잘린 가사 안내
  if(!cut ||!cut.length) return "";
  return "⚠ 가사 "+cut.length+"곡은 32,000자를 넘어 끝부분이 잘려 저장완료 ("+cut.slice(0,2).join(", ")+(cut.length>2? " 외 "+(cut.length-2)+"곡" : "")+")";
}
function buildBackup(){
  var wb = XLSX.utils.book_new();
  var rr = [["곡명","아티스트명","검열결과"]];
  results.forEach(function(r){ rr.push([r.title, r.artist, KO_RES[r.result]||""]); });
  var ws = XLSX.utils.aoa_to_sheet(rr); ws["!cols"] = [{wch:36},{wch:26},{wch:12}];
  XLSX.utils.book_append_sheet(wb, ws, "검열결과");
  var lr = [["곡명","아티스트명","가사"]]; var lyCut = []; lyricDB.forEach(function(x){ if(x.text){ var lt = String(x.text); if(lt.length>32000) lyCut.push((x.title||"")+(x.artist? " - "+x.artist : "")); lr.push([x.title||"", x.artist||"", lt.slice(0,32000)]); } });   // 등록된 가사 전체 (검열 결과와 무관하게)
  var aar = aaRows(); if(aar.length>1){ var wa = XLSX.utils.aoa_to_sheet(aar); XLSX.utils.book_append_sheet(wb, wa, "같은곡판정"); }
  var wl = XLSX.utils.aoa_to_sheet(lr); wl["!cols"] = [{wch:36},{wch:26},{wch:80}]; XLSX.utils.book_append_sheet(wb, wl, "가사");
  if(notDup.length){ var nr = [["그룹"]]; notDup.forEach(function(g){ nr.push([g]); }); var wn = XLSX.utils.aoa_to_sheet(nr); wn["!cols"] = [{wch:60}]; XLSX.utils.book_append_sheet(wb, wn, "중복아님"); }   // '중복 아님'으로 숨긴 그룹
  if(badWords.length){ var bwr = [["금지어"]]; badWords.forEach(function(w){ bwr.push([w]); }); var wbw = XLSX.utils.aoa_to_sheet(bwr); wbw["!cols"] = [{wch:30}]; XLSX.utils.book_append_sheet(wb, wbw, "금지어"); }   // 금지어 목록
  try{ buildExtraSheets(wb); buildClubSheets(wb); buildBoardSheets(wb); }catch(e){}
  var ms = savedMonths(), nsongs = 0, parts = [];
  ms.forEach(function(ym){
    var arr = loadKey(skey(ym.y, ym.m));
    var rows = [["곡명","아티스트명","구분","신청시간","검열결과","재생","재생완료시각","중복판정","항목ID","사연","메모"]];
    arr.forEach(function(s){
      rows.push([s.title, s.artist,
        s.requested===true? "신청곡" : s.requested===false? "선곡" : "",
        s.reqTime? "오전 "+parseInt(s.reqTime.slice(0,2),10)+"시 "+parseInt(s.reqTime.slice(3),10)+"분" : "",
        KO_RES[s.censor]||"", KO_PLAY[s.play]||"", s.playedAt? stamp(s.playedAt) : "", s.nd? "다른곡" : s.dupOk? "같은곡" : "", s.id||"", s.story? String(s.story).slice(0,500) : "", s.memo? String(s.memo).slice(0,1000) : ""]);
    });
    var w2 = XLSX.utils.aoa_to_sheet(rows); w2["!cols"] = [{wch:36},{wch:26},{wch:8},{wch:16},{wch:10},{wch:10},{wch:20},{wch:10},{wch:22},{wch:36},{wch:50}];
    XLSX.utils.book_append_sheet(wb, w2, "신청곡 "+ym.y+"-"+pad2(ym.m));
    nsongs += arr.length; parts.push(ym.y+"년 "+ym.m+"월 "+arr.length+"곡");
  });
  var nev = 0, nevents = 0;
  evYears().forEach(function(y){
    var list = getEv(y), evRows = [["이벤트명","시작일","종료일","표시통계","반","곡명","아티스트명","검열결과","이름","구분","신청시간","재생","재생완료시각","이벤트ID","항목ID","메모","중복판정","사연","신청곡 메모"]];
    list.forEach(function(ev){
      var on = evOn(ev), sl = STAT_DEFS.filter(function(d){return on[d[0]]}).map(function(d){return d[1]}).join(", ") || "없음";
      var pre = [ev.name, ev.start || ev.date || "", ev.end||"", sl];
      if(!ev.entries.length) evRows.push(pre.concat(["","","","","","","","","", ev.id, "", String(ev.memo||"").slice(0,32000), "", ""]));
      ev.entries.forEach(function(e){ evRows.push(pre.concat([e.cls, e.title, e.artist, KO_RES[e.result]||"", e.name||"", e.requested===false? "선곡" : "신청곡", e.reqTime||"", KO_PLAY[e.play]||"", e.playedAt? stamp(e.playedAt) : "", ev.id, e.id, String(ev.memo||"").slice(0,32000), e.nd? "다른곡" : e.dupOk? "같은곡" : "", e.story? String(e.story).slice(0,500) : "", e.memo? String(e.memo).slice(0,1000) : ""])); nev++; });
    });
    nevents += list.length;
    var w3 = XLSX.utils.aoa_to_sheet(evRows); w3["!cols"] = [{wch:26},{wch:12},{wch:12},{wch:30},{wch:8},{wch:36},{wch:26},{wch:10},{wch:12},{wch:8},{wch:10},{wch:8},{wch:20},{wch:12},{wch:12},{wch:40},{wch:10}];
    XLSX.utils.book_append_sheet(wb, w3, "이벤트 "+y);
  });
  return {wb:wb, nres:results.length, nsongs:nsongs, parts:parts, nev:nev, nevents:nevents, lyCut:lyCut};
}
function exportBackup(){
  if(typeof XLSX==="undefined"){ bkNote("엑셀 라이브러리를 불러오기 실패. 인터넷 연결을 확인하고 새로고침 필요."); return; }
  var b = buildBackup();
  if(!b.nres &&!b.nsongs &&!b.nevents &&!lyricDB.some(function(x){ return x && x.text; })){ bkNote("백업할 데이터가 없음."); return; }
  dlP.then(function(dl){
    if(!dl &&!window.claude){
      dl = {save:function(o){ return new Promise(function(res){
        var bl = new Blob([o.data], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
        var a = document.createElement("a");
        a.href = URL.createObjectURL(bl); a.download = o.filename;
        document.body.appendChild(a); a.click();
        setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); res(); }, 500);
      }); }};
    }
    if(!dl){ showTextBackup(); return; }
    var buf = XLSX.write(b.wb, {type:"array", bookType:"xlsx"});
    var d = new Date(), fn = "아침방송음악_백업_"+d.getFullYear()+pad2(d.getMonth()+1)+pad2(d.getDate())+".xlsx";
    var summary = "검열 결과 "+b.nres+"곡"+(b.parts.length? ", 신청곡 "+b.parts.join(", ") : "")+(b.nevents? ", 이벤트 "+b.nevents+"개(신청 "+b.nev+"건)" : "");
    return dl.save({filename:fn, data:buf}).then(function(){ markBackedUp();
      var baseMsg = "백업 파일 저장 완료. "+summary+"."+(b.lyCut.length? " "+lyCutMsg(b.lyCut)+" 텍스트 백업에는 전체가 담겨요." : "");
      if(typeof fuSaveOnExport==="function" && fuSaveOnExport()){
        var bl = new Blob([buf], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
        var vn = fn.replace(/\.xlsx$/i, "")+"_"+pad2(d.getHours())+pad2(d.getMinutes())+".xlsx";
        return fuStoreBlob(bl, vn, "백업", summary).then(function(){
          try{ renderFu(); if(curView==="home") renderHome(); }catch(e){}
          bkNote(baseMsg+" 파일 보관함에도 함께 저장 완료.");
          try{ fuBkMaybeAutoPrune(); }catch(e){}
        }, function(err){
          bkNote(baseMsg+" (파일 보관함 저장 실패: "+((err && err.message) || "용량 제한 초과")+")");
        });
      }
      bkNote(baseMsg);
    }, function(e){
      bkNote(e && e.code==="declined"? "저장을 취소완료." : "저장 실패. ("+((e && e.code) || "오류")+")");
    });
  });
}
function showTextBackup(){
  if(curView!=="files") go("files");   // 텍스트 백업 상자는 ‘파일 저장’의 ‘백업·복원’ 탭에 있음
  try{ filesTab("fb"); }catch(e){}
  var o = {v:2, at:Date.now(), results:results, lyrics:lyricDB, notDup:notDup, artSame:artSame, artDiff:artDiff, years:{}, eventYears:{}, extra:extraObj()};
  savedMonths().forEach(function(ym){ o.years[ym.y+"-"+pad2(ym.m)] = loadKey(skey(ym.y, ym.m)); });
  evYears().forEach(function(y){ o.eventYears[y] = getEv(y); });
  var ta = document.getElementById("bkTa");
  ta.value = JSON.stringify(o);
  document.getElementById("bkBox").style.display = "block";
  ta.focus(); ta.select(); try{ ta.scrollIntoView({block:"nearest"}); }catch(e){}
  bkNote("이 화면에서는 엑셀 파일 저장이 막혀 있어 백업 텍스트로 대신 만들었음. ‘전체 복사’ 후 메모장이나 카카오톡 나에게 보내기 등에 붙여 넣어 보관 권장.");
}
function copyTextBackup(){
  var ta = document.getElementById("bkTa"), ok = false;
  ta.focus(); ta.select();
  try{ ok = document.execCommand("copy"); }catch(e){}
  if(ok) markBackedUp();
  bkNote(ok? "복사 완료." : "자동 복사가 막혀 있음. 선택된 텍스트를 직접 복사필요.");
}
function trimTextBackup(o){   // 텍스트 백업도 엑셀 복원처럼 곡명·아티스트명(등) 앞뒤 공백을 다듬음
  function tr(x, k){ if(x && typeof x[k]==="string") x[k] = nz(x[k]).trim(); }
  function each(a, f){ if(Array.isArray(a)) a.forEach(function(x){ if(x && typeof x==="object") f(x); }); }
  function ta(x){ tr(x,"title"); tr(x,"artist"); }
  function evs(a){ each(a, function(ev){ tr(ev,"name"); each(ev.entries, function(e){ ta(e); tr(e,"cls"); tr(e,"name"); }); }); }
  each(o.results, ta); each(o.lyrics, ta);
  if(o.years && typeof o.years==="object") Object.keys(o.years).forEach(function(k){ each(o.years[k], ta); });
  evs(o.events); if(o.eventYears && typeof o.eventYears==="object") Object.keys(o.eventYears).forEach(function(k){ evs(o.eventYears[k]); });
  if(o.extra && typeof o.extra==="object"){
    each(o.extra.links, ta); each(o.extra.queue, ta);
  }
}
function restoreTextBackup(){
  var o; rsIdMap = {}; rsQ = [];
  try{ o = JSON.parse(document.getElementById("bkTa").value.trim()); }catch(e){ bkNote("백업 텍스트 형식이 아님. 복사한 전체 내용을 붙여 넣었는지 확인."); return; }
  if(!o || (o.v!==1 && o.v!==2)){ bkNote("이 앱에서 만든 백업 텍스트가 아님."); return; }
  if(typeof o.at==="number" && o.at>0){ var am = backupAgeMsg({d:new Date(o.at), src:"백업 텍스트에 기록된 날짜"}); if(am){ bkNote(am); return; } }
  try{ trimTextBackup(o); }catch(e){}
  var rc = {n:0, same:0, ch:0}, parts = [], list = Array.isArray(o.results)? o.results : [];
  for(var i=list.length-1;i>=0;i--){
    var r = list[i];
    if(r && r.title && r.result){ var rk = findResult(r.title, r.artist); if(rk){ if(rk.result===r.result) rc.same++; else{ upsertResult(r.title, r.artist, r.result); delete rk.why; rc.ch++; } if(r.why) rk.why = r.why; } else{ upsertResult(r.title, r.artist, r.result); rc.n++; if(r.why){ var rw = findResult(r.title, r.artist); if(rw) rw.why = r.why; } } }   // 이미 있는 기록은 현재 값 유지
  }
  if(Array.isArray(o.notDup)){ o.notDup.forEach(function(g){ g = String(g); if(g && notDup.indexOf(g)<0) notDup.push(g); }); saveND(); }
  try{ restoreExtraObj(o.extra); }catch(e){}
  var nart = 0;
  if(o.artSame && typeof o.artSame==="object") Object.keys(o.artSame).forEach(function(k){ if(!(k in artSame)){ artSame[k] = o.artSame[k]; nart++; } });
  if(o.artDiff && typeof o.artDiff==="object") Object.keys(o.artDiff).forEach(function(k){ if(!artDiff[k]){ artDiff[k] = 1; nart++; } });
  if(nart) saveArtMaps();
  var lyC = {};
  if(Array.isArray(o.lyrics)){ o.lyrics.forEach(function(x){ if(x && x.title && x.text){ lyCount(lyC, upsertLyric(x.title,x.artist||"",x.text)); } }); saveLyrics(); }
  Object.keys(o.years || {}).forEach(function(ys){
    var mm = String(ys).match(/^(\d{1,4})(?:-(\d{1,2}))?$/), inc = o.years[ys];
    if(!mm ||!Array.isArray(inc)) return;
    var y = parseInt(mm[1],10), mo = mm[2]? parseInt(mm[2],10) : legacyMonth(y);   // 연 단위 옛 백업은 올해면 이번 달에 넣음
    if(!y || mo<1 || mo>12) return;
    var arr = loadKey(skey(y, mo)), cnt = mergeSongList(arr, inc);
    try{ store.setItem(skey(y, mo), JSON.stringify(arr)); }catch(e){ console.warn("저장 실패", e); }
    parts.push(y+"년 "+mo+"월 "+rsFmt(cnt));
    if(y===year && mo===month) songs = arr;
  });
  var nevT = mergeEvents(o.events);   // 연도 구분 없던 옛 백업
  Object.keys(o.eventYears || {}).forEach(function(ys){ var y = parseInt(ys,10); if(y) nevT += mergeEvents(o.eventYears[ys], y); });
  finishRestore(); saveR(); saveE(); periodicCheck(); render(); renderR(); renderE();
  bkNote("복원 완료. 검열 결과 "+rsFmt(rc)+(parts.length? ", 신청곡 "+parts.join(", ") : "")+(nevT? ", 이벤트 신청 새로 "+nevT+"건" : "")+(nart? ", 같은 곡 판정 "+nart+"건" : "")+lyMsg(lyC)+".");
}
function openGuide(){
  var d = document.getElementById("guideDlg");
  if(!d.open){ if(d.showModal) d.showModal(); else d.setAttribute("open",""); }
  var sc = document.getElementById("guideScroll"); if(sc) sc.scrollTop = 0;
  var btns = d.querySelectorAll("[data-gtoc]");
  btns.forEach(function(b, i){ b.classList.toggle("is-on", i === 0); });
}
function guideJump(id, btn){
  var el = document.getElementById(id);
  if(el && el.scrollIntoView) el.scrollIntoView({ behavior: "smooth", block: "start" });
  var d = document.getElementById("guideDlg");
  if(d){
    d.querySelectorAll("[data-gtoc]").forEach(function(b){ b.classList.toggle("is-on", b === btn || b.getAttribute("data-gtoc") === id); });
  }
}
function closeGuide(){
  try{ store.setItem("morningMusic.guideSeen","1"); }catch(e){ console.warn("저장 실패", e); }
  var d = document.getElementById("guideDlg");
  if(d.close) d.close(); else d.removeAttribute("open");
}
function markBackedUp(){
  try{ store.setItem("morningMusic.lastBackup", String(Date.now())); }catch(e){ console.warn("저장 실패", e); }
  try{ if(typeof auditLog==="function") auditLog("백업", "백업 파일 저장/내보내기"); }catch(e){}
  try{ if(typeof renderFbBkStatus==="function") renderFbBkStatus(); }catch(e){}
  try{ if(curView==="home") renderHome(); }catch(e){}
}

function parsePlay(v){
  var t = String(v==null? "" : v).trim().toLowerCase();
  if(["동그라미","○","o","재생","완료"].indexOf(t)>-1) return "o";
  if(["가위표","✕","✗","✘","×","x","안함"].indexOf(t)>-1) return "x";
  return "";
}
function parseKind(v){
  var t = String(v==null? "" : v).trim();
  return t==="신청곡"? true : t==="선곡"? false : undefined;
}
function parseReqTime(v){
  var h = -1, m = 0, x;
  if(typeof v==="number" && v>=0 && v<1){ var mins = Math.round(v*1440); h = Math.floor(mins/60); m = mins%60; }
  else{
    var t = String(v==null? "" : v).trim();
    if((x = t.match(/(\d{1,2})\s*시\s*(?:(\d{1,2})\s*분)?/))){ h = parseInt(x[1],10); m = x[2] ? parseInt(x[2],10) : 0; }
    else if((x = t.match(/^(\d{1,2}):(\d{2})/))){ h = parseInt(x[1],10); m = parseInt(x[2],10); }
  }
  if(h<1 || h>11 || m<0 || m>59) return "";
  return pad2(h)+":"+pad2(m);
}
function parseStamp(v){
  var t = new Date(String(v==null ? "" : v).trim().replace(" ","T")).getTime();
  return isNaN(t)? 0 : t;
}
/* ---- 백업 날짜 확인: 오늘과 10일을 넘게 차이나는 백업은 복원하지 않음 ---- */
var BK_MAX_DAYS = 10;
function ymdStr(d){ return d.getFullYear()+"-"+pad2(d.getMonth()+1)+"-"+pad2(d.getDate()); }
function backupFileDate(file){   // 파일 이름의 날짜(예: 아침방송음악_백업_20261214.xlsx)를 먼저 보고, 없으면 파일 수정일. 반환 {d:Date, src:"…"} 또는 null
  var m = String(file && file.name || "").match(/(?:^|[^0-9])(20\d{2})[-_.]?(0[1-9]|1[0-2])[-_.]?(0[1-9]|[12]\d|3[01])(?:[^0-9]|$)/);
  if(m){ var d = new Date(parseInt(m[1],10), parseInt(m[2],10)-1, parseInt(m[3],10)); if(d.getMonth()===parseInt(m[2],10)-1) return {d:d, src:"파일 이름 기준"}; }
  if(file && file.lastModified>0) return {d:new Date(file.lastModified), src:"파일 수정일 기준"};
  return null;
}
function backupAgeMsg(bd){   // 10일을 넘게 차이나면 거부 문구, 아니면 ""
  if(!bd ||!bd.d || isNaN(bd.d.getTime())) return "";
  var t = new Date(), a = new Date(t.getFullYear(), t.getMonth(), t.getDate()), b = new Date(bd.d.getFullYear(), bd.d.getMonth(), bd.d.getDate());
  var diff = Math.round(Math.abs(a-b)/86400000);
  if(diff<=BK_MAX_DAYS) return "";
  return "백업 날짜("+ymdStr(bd.d)+", "+bd.src+")가 오늘("+ymdStr(t)+")과 "+diff+"일 차이라서 복원하지 않았음. 오늘과 "+BK_MAX_DAYS+"일 넘게 차이나는 백업은 받아들이지 않음.";
}
function restoreBackup(file){
  if(typeof XLSX==="undefined"){ bkNote("엑셀 라이브러리를 불러오기 실패. 인터넷 연결을 확인하고 새로고침 필요."); return; }
  var ageMsg = backupAgeMsg(backupFileDate(file)); if(ageMsg){ bkNote(ageMsg); return; }
  var fr = new FileReader();
  fr.onerror = function(){ bkNote("파일을 읽기 실패."); };
  fr.onload = function(e){
    try{
      rsIdMap = {}; rsQ = [];
      var wb = XLSX.read(new Uint8Array(e.target.result), {type:"array"});
      var found = false, rc = {n:0, same:0, ch:0}, parts = [], nevX = 0, lyC = {}, nlyrSkip = 0, nart = 0, nbw = 0, nextra = 0; hovSkip = []; hovRestored = 0;
      wb.SheetNames.forEach(function(name){
        var rows = XLSX.utils.sheet_to_json(wb.Sheets[name], {header:1, defval:""});
        var nm = name.trim();
        if(nm==="검열결과"){
          found = true;
          var list = [];
          rows.forEach(function(r){
            var t = nz(r[0]==null? "" : r[0]).trim(), a = nz(r[1]==null? "" : r[1]).trim(), res = parseResult(r[2]);
            if(t && res) list.push([t,a,res,nz(r[3]==null? "" : r[3])]);
          });
          for(var i=list.length-1;i>=0;i--){ var ex0 = findResult(list[i][0], list[i][1]); if(ex0){ if(ex0.result===list[i][2]) rc.same++; else{ upsertResult(list[i][0], list[i][1], list[i][2]); delete ex0.why; rc.ch++; } } else{ upsertResult(list[i][0], list[i][1], list[i][2]); rc.n++; } if(list[i][3]) lyCount(lyC, upsertLyric(list[i][0],list[i][1],list[i][3])); }   // 이미 있는 기록은 현재 값 유지   // 원래 순서 유지
          return;
        }
        var xr = restoreExtraSheet(nm, rows); if(xr<0) xr = restoreClubSheet(nm, rows); if(xr<0) xr = restoreBoardSheet(nm, rows); if(xr>=0){ found = true; nextra += xr; return; }
        if(nm==="금지어"){ found = true; rows.forEach(function(r){ var w = String(r[0]==null? "" : r[0]).trim(); if(w && w!=="금지어" && badWords.indexOf(w)<0){ badWords.push(w); nbw++; } }); if(nbw) saveBadWords(); return; }
        if(nm==="같은곡판정"){ found = true; nart += aaMerge(rows); return; }
        if(nm==="가사"){ found = true; rows.forEach(function(r){ var t = nz(r[0]==null? "" : r[0]).trim(), a = nz(r[1]==null? "" : r[1]).trim(), x = nz(r[2]==null? "" : r[2]); if(t==="곡명" && a==="아티스트명") return; if(t && x){ lyCount(lyC, upsertLyric(t,a,x)); } else if(x.trim()) nlyrSkip++; }); return; }
        if(nm==="중복아님"){ found = true; rows.forEach(function(r){ var g = String(r[0]==null? "" : r[0]).trim(); if(g && g!=="그룹" && notDup.indexOf(g)<0) notDup.push(g); }); saveND(); return; }
        var me = nm.match(/^이벤트\s*(\d{4})?$/);
        if(me){ found = true; nevX += importEventRows(rows, me[1]? parseInt(me[1],10) : 0); return; }
        var m = nm.match(/^신청곡\s*(\d{1,4})(?:\s*[-.]\s*(\d{1,2}))?$/);
        if(!m) return;
        found = true;
        var y = parseInt(m[1],10), mo = m[2]? parseInt(m[2],10) : legacyMonth(y);   // 연 단위 옛 백업은 올해면 이번 달에 넣음
        if(mo<1 || mo>12) return;
        var arr = loadKey(skey(y, mo)), inc = [], cnt;
        rows.forEach(function(r){
          var t = nz(r[0]==null? "" : r[0]).trim(), a = nz(r[1]==null? "" : r[1]).trim();
          if(!t || (t==="곡명" && a==="아티스트명")) return;
          var s = {title:t, artist:a, censor:parseResult(r[4]) || "", play:parsePlay(r[5])};
          var kind = parseKind(r[2]); if(kind!==undefined) s.requested = kind;
          var rt = parseReqTime(r[3]); if(rt) s.reqTime = rt;
          if(s.censor==="x") s.play = "x";
          if(s.play==="o" &&!s.censor) s.play = "";
          if(s.play==="o"){ var pa = parseStamp(r[6]); if(pa) s.playedAt = pa; }
          var dj = String(r[7]==null? "" : r[7]).trim(); if(dj==="다른곡") s.nd = true; else if(dj==="같은곡") s.dupOk = true;
          var bid = String(r[8]==null? "" : r[8]).trim(); if(bid) s.id = bid;   // 백업의 항목ID (편성표 연결용)
          var sty = r[9]==null? "" : nz(r[9]).trim().slice(0,500); if(sty) s.story = sty; var smemo = r[10]==null? "" : nz(r[10]).trim().slice(0,1000); if(smemo) s.memo = smemo;
          inc.push(s);   // 같은 곡이 여러 줄이면 그 수만큼 보존
        });
        cnt = mergeSongList(arr, inc);
        try{ store.setItem(skey(y, mo), JSON.stringify(arr)); }catch(err){ console.warn("저장 실패", err); }
        parts.push(y+"년 "+mo+"월 "+rsFmt(cnt));
        if(y===year && mo===month) songs = arr;
      });
      if(!found){ bkNote("백업 파일 형식이 아님. ‘검열결과’ 시트나 ‘신청곡 2026-12’ 같은 시트가 필요."); return; }
      finishRestore(); saveR(); saveE(); saveLyrics(); periodicCheck(); render(); renderR(); renderE();
      bkNote("복원 완료. 검열 결과 "+rsFmt(rc)+(parts.length? ", 신청곡 "+parts.join(", ") : "")+(nevX? ", 이벤트 신청 새로 "+nevX+"건" : "")+lyMsg(lyC)+(nlyrSkip? " (곡명이 없어 건너뛴 가사 "+nlyrSkip+"건)" : "")+(nbw? ", 금지어 "+nbw+"개" : "")+(nextra? ", 방송 편성·링크 등 "+nextra+"건" : "")+(hovRestored? ", 인수인계 첨부 파일 "+hovRestored+"개" : "")+"."+(hovSkip.length? " 넣지 못한 첨부 파일: "+hovSkip.join(" / ")+"." : ""));
    }catch(err){ bkNote("백업 파일을 읽는 중 오류가 났음. 이 앱에서 내보낸.xlsx 파일인지 확인."); }
  };
  fr.readAsArrayBuffer(file);
}
document.getElementById("bkExport").addEventListener("click", exportBackup);
document.getElementById("bkImport").addEventListener("change", function(e){
  var f = e.target.files && e.target.files[0];
  if(f){
    if(curView!=="files"){ go("files"); try{ filesTab("fb"); }catch(z){} }
    restoreBackup(f);
  }
  e.target.value = "";
});
function restoreBackupFromSettings(){
  if(typeof macWinClose==="function") macWinClose("settings");
  else closeD("setHomeDlg");
  go("files");
  try{ filesTab("fb"); }catch(z){}
  var inp = document.getElementById("bkImport");
  if(inp) inp.click();
}

/* ---- 지정 파일 자동 백업 (Chrome·Edge): 파일을 한 번 지정하면 데이터가 바뀔 때마다, 그리고 창을 닫을 때 그 파일에 덮어씀 ---- */
var autoDirty = false, autoSeq = 0, autoH = null, autoGranted = false, autoT = 0, autoBusy = false, autoAgain = false, autoLast = 0, autoErr = "";
function idbRun(mode, fn){
  return new Promise(function(res, rej){
    var q;
    try{ q = indexedDB.open("morningMusicBk", 1); }catch(e){ rej(e); return; }
    q.onupgradeneeded = function(){ q.result.createObjectStore("h"); };
    q.onerror = function(){ rej(q.error); };
    q.onsuccess = function(){
      var db = q.result, tx = db.transaction("h", mode), r;
      try{ r = fn(tx.objectStore("h")); }catch(e){ db.close(); rej(e); return; }
      tx.oncomplete = function(){ db.close(); res(r && r.result); };
      tx.onerror = tx.onabort = function(){ db.close(); rej(tx.error); };
    };
  });
}
function autoUI(){
  var st = document.getElementById("bkAutoState"), pick = document.getElementById("bkAuto"), perm = document.getElementById("bkAutoPerm");
  if(!st) return;
  var sup =!!window.showSaveFilePicker, framed = sup && crossFrame();
  pick.hidden =!sup; perm.hidden =!(autoH &&!autoGranted);
  pick.textContent = autoH? "새 파일로 바꾸기" : "새 파일 지정";
  var t;
  if(!sup) t = "자동 백업은 Chrome·Edge에서 가능해요. 다른 브라우저에서는 ‘백업 내보내기’를 이용하세요.";
  else if(framed &&!autoH) t = "미리보기 화면에서는 설정할 수 없어요. 내려받은 HTML을 브라우저에서 직접 여세요.";
  else if(!autoH) t = "꺼짐 · 파일을 지정하면 변경 때마다 자동 저장해요.";
  else if(!autoGranted) t = autoH.name+"에 저장하려면 ‘자동 백업 권한 허용’을 눌러 주세요.";
  else t = "켜짐 · "+autoH.name+(autoLast? " · 마지막 저장 "+pad2(new Date(autoLast).getHours())+":"+pad2(new Date(autoLast).getMinutes()) : "");
  st.textContent = t + (autoErr? " · "+autoErr : "");
}
function autoCheckPerm(){
  if(!autoH) return Promise.resolve(false);
  return autoH.queryPermission({mode:"readwrite"}).then(function(p){ autoGranted = (p==="granted"); autoUI(); return autoGranted; }, function(){ autoGranted = false; autoUI(); return false; });
}
function autoBackupNow(){
  if(!autoH ||!autoGranted ||!loaded || typeof XLSX==="undefined") return Promise.resolve(false);
  if(autoBusy){ autoAgain = true; return Promise.resolve(false); }
  var b, seq = autoSeq;   // 이 저장이 시작된 시점의 변경 번호
  try{ b = buildBackup(); }catch(e){ return Promise.resolve(false); }
  if(!b.nres &&!b.nsongs &&!b.nevents &&!lyricDB.some(function(x){ return x && x.text; })){ autoDirty = false; return Promise.resolve(false); }   // 빈 데이터로 기존 백업 파일을 덮어쓰지 않음
  var buf;
  try{ buf = XLSX.write(b.wb, {type:"array", bookType:"xlsx"}); }catch(e){ return Promise.resolve(false); }
  autoBusy = true;
  var activeWriter = null;
  return autoH.createWritable().then(function(w){ activeWriter=w; return w.write(buf).then(function(){ return w.close(); }); })
.catch(function(e){
    if(activeWriter && typeof activeWriter.abort==="function") return activeWriter.abort().catch(function(){}).then(function(){ throw e; });
    throw e;
  })
.then(function(){ autoLast = Date.now(); autoErr = lyCutMsg(b.lyCut); if(seq===autoSeq) autoDirty = false; markBackedUp(); autoUI(); return true; },
          function(e){
            if(e && e.name==="NotAllowedError") autoGranted = false;
            else autoErr = "저장 실패 (그 파일이 다른 프로그램에서 열려 있는지 확인)";
            autoUI(); return false;
          })
.then(function(ok){ autoBusy = false; if(autoAgain){ autoAgain = false; autoBackupNow(); } return ok; });
}
function schedAuto(){ if(!autoH) return; autoDirty = true; autoSeq++; clearTimeout(autoT); autoT = setTimeout(autoBackupNow, 1000); }
function flushAuto(){ if(!autoH) return; clearTimeout(autoT); autoBackupNow(); }   // 화면이 숨겨질 때만 즉시 저장. 닫기 이벤트에서는 새 비동기 쓰기를 시작하지 않음
window.addEventListener("beforeunload", function(e){ if(autoH && autoGranted && autoDirty){ e.preventDefault(); e.returnValue = ""; } });   // 아직 파일에 저장되지 않은 변경이 있을 때만 닫기 경고
document.addEventListener("visibilitychange", function(){ if(document.hidden) flushAuto(); });
function delOldAuto(old, nw){   // 새 파일에 저장이 성공한 뒤에만, 기존 파일을 삭제 (같은 파일이면 삭제하지 않음)
  if(!old) return Promise.resolve({r:"none"});
  if(typeof old.remove!=="function") return Promise.resolve({r:"unsupported", name:old.name});
  return old.isSameEntry(nw).then(function(same){
    if(same) return {r:"same"};
    return Promise.resolve(old.requestPermission? old.requestPermission({mode:"readwrite"}) : "granted").then(function(p){
      if(p!=="granted") return {r:"fail", name:old.name};
      return old.remove().then(function(){ return {r:"deleted", name:old.name}; });
    });
  }).catch(function(){ return {r:"fail", name:old.name}; });
}
var autoPicking = false, autoSkipped = false;
function autoSkip(){ pwGate("파일 지정 건너뛰기", "건너뛰려면 암호를 입력.", function(){ autoSkipped = true; closeD("autoAskDlg"); }); }   // 숨은 건너뛰기: 안내문의 ‘지정되어’ 중 ‘지정’ 글자를 누르면 이번에는 파일 지정을 건너뜀
function crossFrame(){ try{ return window.top!==window && (void window.top.location.href, false); }catch(e){ return true; } }   // 다른 사이트 페이지 안에 끼워져 열렸는가
function pickAutoFile(){
  if(!window.showSaveFilePicker){ autoUI(); return; }
  var fn = "아침방송음악_자동백업.xlsx", old = autoH;
  autoPicking = true;   // 파일 선택창이 열려 있는 동안 (안내 창이 닫혀도 다시 띄우지 않음)
  window.showSaveFilePicker({suggestedName:fn, types:[{description:"엑셀 파일", accept:{"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":[".xlsx"]}}]})
.then(function(h){
      autoH = h; autoGranted = true; autoErr = "";
      return idbRun("readwrite", function(st){ return st.put(h, "handle"); }).catch(function(){}).then(function(){ autoUI(); return autoBackupNow(); })
.then(function(ok){ return ok? delOldAuto(old, h) : {r:"skip"}; })
.then(function(d){ return {ok:ok0(d), d:d}; });
      function ok0(d){ return d.r!=="skip"; }
    })
.then(function(x){
      if(!x.ok) return;
      var d = x.d, msg = "자동 백업 파일을 지정했고 지금 한 번 저장 완료. 앞으로 데이터가 바뀔 때마다, 그리고 창을 닫을 때 이 파일에 저장됨.";
      if(d.r==="deleted") msg += " 기존 파일("+d.name+")은 삭제 완료.";
      else if(d.r==="same") msg += " (기존과 같은 파일이라 삭제 안 함.)";
      else if(d.r==="fail" || d.r==="unsupported") msg += " 기존 파일("+d.name+")은 삭제 실패. 직접 직접 삭제.";
      bkNote(msg);
    })
.catch(function(e){ if(e && e.name==="AbortError"){ if(!autoH &&!autoSkipped) setTimeout(autoAskDlg, 0); return; }   // 파일을 아직 못 정했는데 취소했으면 안내 창을 다시 띄움 (지정할 때까지)
      var em = String((e && (e.message||e.name)) || "오류"), hint = (/cross origin|sub frame/i.test(em) || (e && e.name==="SecurityError")) ? " 미리보기·임베드 화면에선 파일 선택창 사용 불가. 내려받은 HTML 파일을 브라우저에서 직접 열기." : "";
      bkNote("파일을 지정 실패. ("+em+")"+hint); })
.then(function(){ autoPicking = false; }, function(){ autoPicking = false; });
}
function autoAllow(){   // 사용자가 버튼을 눌렀을 때만 권한을 다시 물을 수 있음
  if(!autoH) return;
  autoH.requestPermission({mode:"readwrite"}).then(function(p){ autoGranted = (p==="granted"); autoUI(); if(autoGranted) autoBackupNow(); else autoAskDlg(); }, function(){ autoUI(); autoAskDlg(); });   // 허용하지 않았으면 안내 창을 다시 띄움
}
function autoAskDlg(){   // 열 때마다 앱 안 창으로 요청: 파일이 지정돼 있으면 권한 허용, 미지정이면 파일 지정
  if(!window.showSaveFilePicker || autoGranted || crossFrame()) return;   // 끼워진 화면에서는 어차피 파일 선택창이 안 열리므로 묻지 않음
  var d = document.getElementById("autoAskDlg");
  if(!d){ d = document.createElement("dialog"); d.id = "autoAskDlg"; document.body.appendChild(d);
    d.addEventListener("cancel", function(e){ if(!autoH &&!autoSkipped) e.preventDefault(); });
    d.addEventListener("close", function(){ if(!autoH &&!autoPicking &&!autoSkipped) setTimeout(autoAskDlg, 0); });   // 닫혔는데 파일이 아직 없으면 바로 다시 띄움 (파일을 지정할 때까지)
  }
  d.innerHTML = autoH
? '<div class="dwrap"><div class="dhead"><h2>자동 백업 권한 허용</h2></div>'
      + '<p class="hint">자동 백업 파일 <b>'+esc(autoH.name)+'</b>에 저장하려면 권한 허용이 필요. 아래 버튼을 누른 뒤 브라우저에 뜨는 창에서 허용을 클릭</p>'
      + '<div class="acts"><button type="button" class="pick" onclick="closeD(\'autoAskDlg\');autoAllow()">권한 허용</button></div></div>'
    : '<div class="dwrap"><div class="dhead"><h2>자동 백업 파일 지정</h2></div>'
      + '<p class="hint">자동 백업 파일이 <span onclick="autoSkip()">지정</span>되어 있지 않음. 파일을 지정하면 데이터가 바뀔 때마다, 그리고 창을 닫을 때 그 파일에 저장됨.</p>'
      + '<div class="acts"><button type="button" class="pick" onclick="closeD(\'autoAskDlg\');pickAutoFile()">새 파일 지정</button>'
      + (window.showDirectoryPicker? '<button type="button" onclick="closeD(\'autoAskDlg\');findAutoBackupInFolder()">기존 파일 지정</button>' : '')+'</div></div>';
  openD("autoAskDlg");
}
async function findAutoBackupInFolder(){
  if(!window.showDirectoryPicker){ bkNote("기존 파일 자동 찾기는 Chrome·Edge에서 지원됩니다.", true); return; }
  try{
    var dir = await window.showDirectoryPicker({mode:"readwrite"}), found = [], scanned = 0;
    async function scan(folder, prefix, depth){
      if(depth>5 || scanned>10000) return;
      for await (var pair of folder.entries()){
        var name=pair[0], handle=pair[1], rel=prefix?prefix+"/"+name:name;
        if(handle.kind==="directory"){ await scan(handle,rel,depth+1); continue; }
        scanned++;
        if(!/\.xlsx$/i.test(name)) continue;
        var flat=name.replace(/[\s._()\[\]-]/g,"").toLowerCase();
        var appName=flat.indexOf("아침방송음악")>=0 || flat.indexOf("morningmusic")>=0;
        var autoName=flat.indexOf("자동백업")>=0 || flat.indexOf("autobackup")>=0;
        if(!appName || !autoName) continue;
        var file=await handle.getFile(); found.push({handle:handle,modified:file.lastModified,name:rel});
      }
    }
    await scan(dir,"",0);
    if(!found.length){ bkNote("선택한 폴더에 기존 자동 백업 파일이 없습니다. ‘자동 백업 파일 지정’으로 새 파일을 선택하세요.", true); return; }
    found.sort(function(a,b){ return b.modified-a.modified || a.name.localeCompare(b.name,"ko"); });
    autoH = found[0].handle; autoGranted = false; autoErr = "";
    try{ autoGranted = await autoH.requestPermission({mode:"readwrite"})==="granted"; }catch(e){}
    await idbRun("readwrite", function(st){ return st.put(autoH,"handle"); });
    autoLast = found[0].modified || 0;
    autoUI();
    bkNote("하위 폴더 포함 "+scanned+"개 파일을 확인했습니다. 자동 백업 후보 "+found.length+"개 중 가장 최근 수정된 ‘"+found[0].name+"’을 등록했습니다. 기존 내용은 유지되며 다음 데이터 변경부터 자동 저장합니다."+(!autoGranted?" 저장 권한이 필요하면 ‘자동 백업 권한 허용’을 눌러 주세요.":""));
  }catch(e){ if(e && e.name!=="AbortError") bkNote("기존 자동 백업을 찾지 못했습니다. ("+(e.message||e.name)+")", true); }
}
document.addEventListener("keydown", function(e){ if(e.key==="Escape"){ var pg = document.getElementById("pwGateDlg"); if(pg && pg.open) return; var d = document.getElementById("autoAskDlg"); if(d && d.open &&!autoH &&!autoSkipped) e.preventDefault(); } }, true);   // 암호 창이 위에 열려 있으면 ESC로 닫을 수 있음
function initAutoBackup(){
  document.getElementById("bkAuto").addEventListener("click", pickAutoFile);
  document.getElementById("bkAutoPerm").addEventListener("click", autoAllow);
  document.getElementById("bkAutoFind").hidden = !window.showDirectoryPicker;
  autoUI();
  if(!window.showSaveFilePicker ||!window.indexedDB) return;
  idbRun("readonly", function(st){ return st.get("handle"); })
.then(function(h){ if(h){ autoH = h; return autoCheckPerm(); } })
.then(function(){ autoUI(); autoAskDlg(); }, function(){ autoUI(); autoAskDlg(); });
}

function closeDup(){
  var d = document.getElementById("dlg");
  if(d.close) d.close(); else d.removeAttribute("open");
}

/* ---- 추가 기능: 가사·중복 동기화·이벤트 필터·용량 보호 ---- */
var LYKEY = "morningMusic.lyrics.v1", lyricDB = loadKey(LYKEY), evFilters = {}, trimAsked = false;
function saveLyrics(){ try{ store.setItem(LYKEY, JSON.stringify(lyricDB)); schedAuto(); }catch(e){ try{ toast("가사를 저장 실패. 브라우저 저장 공간 확인 필요.", false); }catch(z){} } }
function lyricKey(t,a){ return mk(t,a); }
function lyricFor(t,a){   // 저장해 둔 키가 옛 ‘같은 곡’ 기준이어도 곡명·아티스트로 다시 찾아 표시
  var k = lyricKey(t,a), x = lyricDB.find(function(y){ return y.key===k; });
  if(!x){ x = lyricDB.find(function(y){ return y && y.title && mk(y.title, y.artist||"")===k; }); if(x) x.key = k; }
  return x;
}
function lyricRekey(){   // 같은 곡 판정이 바뀌거나 백업을 합친 뒤, 가사 키를 현재 기준으로 맞추고 같은 곡이 된 것은 하나로 합침
  var out = [], idx = {}, ch = false;
  lyricDB.forEach(function(x){
    if(!x) { ch = true; return; }
    var k = x.title? mk(x.title, x.artist||"") : x.key; if(k!==x.key){ x.key = k; ch = true; }
    var j = idx[k]; if(j===undefined){ idx[k] = out.length; out.push(x); return; }
    ch = true; var d = out[j];
    if((!d.text && x.text) || (d.text && x.text && (x.updated||0)>(d.updated||0))) out[j] = x;
  });
  if(ch){ lyricDB = out; saveLyrics(); }
}
function lyricText(t,a){ var x=lyricFor(t,a); return x? String(x.text||"") : ""; }
function upsertLyric(t,a,text){   // 반환: "new"(새로 넣음) | "changed"(내용이 달라 바꿈) | "same"(이미 같아서 그대로)
  var k=lyricKey(t,a), x=lyricFor(t,a), v=String(text||"");
  if(x){ if(String(x.text||"")===v) return "same"; x.text=v; x.updated=Date.now(); return "changed"; }
  lyricDB.push({key:k,title:t,artist:a,text:v,updated:Date.now()}); return "new";
}
function lyCount(c, st){ c[st] = (c[st]||0)+1; }
function rsFmt(c){   // 복원 안내 문구 (검열 결과·신청곡·가사 공통): 새로 N곡 (이미 같은 N곡 · 바뀐 N곡 · 현재 값과 달라 유지 N곡)
  var d = []; if(c.same) d.push("이미 같은 "+c.same+"곡"); if(c.ch) d.push("바뀐 "+c.ch+"곡"); if(c.kept) d.push("현재 값과 달라 유지 "+c.kept+"곡");
  return "새로 "+(c.n||0)+"곡"+(d.length? " ("+d.join(" · ")+")" : "");
}
function lyMsg(c){   // 가사 안내 (가사가 한 건도 없는 백업이면 생략)
  var n=c["new"]||0, ch=c.changed||0, sm=c.same||0; if(!(n||ch||sm)) return "";
  return ", 가사 "+rsFmt({n:n, ch:ch, same:sm});
}
function ensureLyricsDialog(){
  var d=document.getElementById("lyricsDlg"); if(d) return d;
  d=document.createElement("dialog"); d.id="lyricsDlg"; d.innerHTML='<form method="dialog" class="dwrap"><div class="dhead"><h2 id="lyricsTitle">가사</h2><button type="submit">닫기</button></div><p id="lyricsMeta" class="hint"></p><textarea id="lyricsTa" rows="14" style="width:100%;box-sizing:border-box" placeholder="가사를 직접 붙여 넣기. 자동 검색은 검색 결과만 열며 가사를 자동으로 가져오지 않음."></textarea><div class="acts"><button type="button" onclick="saveLyricsDialog()">가사 등록</button><button type="button" onclick="copyLyricsDialog()">가사 복사</button><button type="button" onclick="makeLyricsPrompt()">검열 프롬프트 복사</button></div><p id="lyricsMsg" class="hint"></p></form>';
  document.body.appendChild(d); return d;
}
var lyricsCtx={title:"",artist:""};
function openLyricsEditor(t,a){ lyricsCtx={title:t||"",artist:a||""}; var d=ensureLyricsDialog(), x=lyricFor(t,a); document.getElementById("lyricsTitle").textContent="가사 등록"; document.getElementById("lyricsMeta").textContent=ta(t,a); document.getElementById("lyricsTa").value=x?x.text:""; document.getElementById("lyricsMsg").textContent=x?"등록된 가사가 있음.":"등록된 가사가 없음."; if(d.showModal)d.showModal();else d.setAttribute("open",""); }

function lyricsEv(evId,id){ var r; if(id){ var ev=evById(evId); r=ev&&ev.entries.find(function(x){return x.id===id}); }else{ r=eventRows().find(function(x){return x.id===evId}); } if(r) openLyricsEditor(r.title,r.artist); }
function evLyrics(evId,id){ var ev=evById(evId), e=ev&&ev.entries.find(function(x){return x.id===id}); if(e) openLyricsEditor(e.title,e.artist); }
function lyricsR(id){ var r=results.find(function(x){return x.id===id}); if(r) openLyricsEditor(r.title,r.artist); }
function saveLyricsDialog(){ setTimeout(function(){ if(typeof lrcRefreshUI==="function") lrcRefreshUI(); },0); var t=String(document.getElementById("lyricsTa").value||"").trim(), k=lyricKey(lyricsCtx.title,lyricsCtx.artist), i=lyricDB.findIndex(function(x){return x.key===k}); if(!t){if(i>-1)lyricDB.splice(i,1);}else if(i>-1){lyricDB[i].text=t;lyricDB[i].updated=Date.now();}else lyricDB.push({key:k,title:lyricsCtx.title,artist:lyricsCtx.artist,text:t,updated:Date.now()}); saveLyrics(); document.getElementById("lyricsMsg").textContent=t?"가사 등록 완료.":"등록된 가사 삭제 완료."; if(t) scanLyricsText(t); maybeTrimStorage(); }
var MOD_COND="조건\n🔴 제외 (방송 부적합)\n초등학생 대상 학교 방송에서 피해야 할 요소가 명확하게 포함된 곡\n다음 중 하나 이상에 해당하면 🔴\n성적 표현 또는 성적 은유\n노골적인 연애·성인 관계 묘사\n욕설·비속어·은어(슬랭)\n음주·마약·흡연을 직접 또는 간접적으로 다룸\n폭력·범죄를 미화하거나 직접적으로 언급\n학교 방송에서 사회적 논란이 될 가능성이 높은 표현\n핵심: 내용 자체가 부적절하다.\n\n🟡 조건부 (학교별 판단)\n가사 자체에는 큰 문제가 없지만, 제목·핵심 단어·콘셉트가 부정적이거나 오해를 살 수 있는 곡\n예시\nTOXIC\nPSYCHO\nBAD\nDirty Work\n\n판단 요소\n제목 자체가 부정적 의미\n핵심 키워드가 공격적·불안한 인상\n콘셉트가 지나치게 강렬하거나 다크함\n일부 학부모나 교사가 불편하게 느낄 가능성\n핵심: 내용보다 이미지와 인상이 걸린다.\n※ 단순히 \"분위기가 어둡다\"만으로는 🟡가 아니라 🟢에 둔다.\n\n🟢 추천 (방송 적합)\n학교 방송에서 무난하게 사용할 수 있는 곡\n다음을 포함한다.\n밝고 활기찬 곡\n희망적인 메시지\n청량한 분위기\n자존감·우정·꿈 등을 다루는 곡\n차분하거나 감성적이지만 특별한 유해 요소가 없는 곡\n\n예)\n숲\nBeautiful Things\nEVERYTHING\nGood Goodbye\n하루살이\n처럼 분위기가 잔잔하거나 슬퍼도 유해 요소가 없다면 🟢로 분류한다.\n핵심: 분위기보다 적합성이 우선이다.\n※ 단순히 차분하거나 우울한 분위기라는 이유만으로는 제외하지 않으며, 제목·가사·콘셉트에 교육적으로 부적절한 요소가 없는 경우 추천 대상으로 분류한다.";
function lyricsPromptText(title,artist,text){ return ta(title,artist)+"을 [가사]와 [조건]을 참조해 검열해줘\n[신청곡]: "+ta(title,artist)+"\n[가사]: "+(text||"")+"\n\n[조건]: \n"+MOD_COND; }
function songLyricsCopy(id){var s=songs.find(function(x){return x.id===id});if(s)copyLyricsOutside(s.title,s.artist);}
function songLyricsPrompt(id){var s=songs.find(function(x){return x.id===id});if(s)copyLyricsPrompt(s.title,s.artist);}
function eventLyricsData(evId,id){var ev=evById(evId),e=ev&&ev.entries.find(function(x){return x.id===id});return e;}
function eventLyricsCopy(evId,id){var e=eventLyricsData(evId,id);if(e)copyLyricsOutside(e.title,e.artist);}
function eventLyricsPrompt(evId,id){var e=eventLyricsData(evId,id);if(e)copyLyricsPrompt(e.title,e.artist);}
function resultLyricsCopy(id){var r=results.find(function(x){return x.id===id});if(r)copyLyricsOutside(r.title,r.artist);}
function resultLyricsPrompt(id){var r=results.find(function(x){return x.id===id});if(r)copyLyricsPrompt(r.title,r.artist);}
function toast(text, ok){   // 화면 아래에 잠깐 뜨는 알림 (창이 열려 있으면 그 안에 띄움)
  var b = document.getElementById("toastBar");
  if(!b){
    b = document.createElement("div"); b.id = "toastBar"; b.setAttribute("role","status");
    var st = document.createElement("style"); st.textContent = "@keyframes toastIn{from{opacity:0;transform:translate(-50%,12px) scale(.94)}to{opacity:1;transform:translate(-50%,0) scale(1)}}"; document.head.appendChild(st);
  }
  b.style.cssText = "position:fixed;left:50%;bottom:calc(24px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:2147483647;padding:10px 18px;border-radius:999px;font-weight:700;color:#fff;box-shadow:0 4px 18px rgba(0,0,0,.3);max-width:92vw;text-align:center;background:"+(ok? "var(--ok)" : "var(--bad)")+";animation:toastIn.18s ease-out";
  b.textContent = (ok? "✓ " : "⚠ ")+text;
  var dl = document.querySelectorAll("dialog[open]"), host = dl.length? dl[dl.length-1] : document.body;
  host.appendChild(b); b.style.display = "block";
  clearTimeout(toast.t); toast.t = setTimeout(function(){ b.style.display = "none"; }, 2200);
}
function copyLyricsDialog(){
  var t = document.getElementById("lyricsTa").value||"", m = document.getElementById("lyricsMsg");
  if(!t.trim()){ m.textContent = "등록된 가사가 없어서 복사 불가."; toast("등록된 가사가 없어서 복사 불가", false); return; }
  copyText(t).then(function(ok){ m.textContent = ok? "가사 복사 완료." : "복사 실패."; toast(ok? "가사 복사 완료" : "복사 실패", ok); });
}
function makeLyricsPrompt(){
  var t = document.getElementById("lyricsTa").value||"", m = document.getElementById("lyricsMsg");
  if(!t.trim()){ m.textContent = "등록된 가사가 없어서 검열 프롬프트를 만들 수 없음."; toast("등록된 가사가 없어서 프롬프트를 복사 불가", false); return; }
  copyText(lyricsPromptText(lyricsCtx.title, lyricsCtx.artist, t)).then(function(ok){ m.textContent = ok? "요청한 형식의 검열 프롬프트 복사 완료." : "복사 실패."; toast(ok? "검열 프롬프트 복사 완료" : "복사 실패", ok); });
}
function copyLyricsPrompt(title,artist){ var text = lyricText(title,artist); if(!text){ toast("등록된 가사가 없어서 프롬프트를 복사 불가", false); return; } copyText(lyricsPromptText(title,artist,text)).then(function(ok){ toast(ok? "검열 프롬프트 복사 완료" : "복사 실패", ok); }); }
function copyLyricsOutside(title,artist){ var text = lyricText(title,artist); if(!text){ toast("등록된 가사가 없어서 복사 불가", false); return; } copyText(text).then(function(ok){ toast(ok? "가사 복사 완료" : "복사 실패", ok); }); }
var BWKEY="morningMusic.badwords.v1";
var BAD_DEFAULT=["fuck","shit","bitch","damn","sex","porn","nigger","cocaine","heroin","drunk","alcohol","smoking","kill","murder","rape","씨발*","개새끼*","좆*","섹스*","죽여*","죽인다*","술","마약*","담배*","살인*","폭력*","강간*"];
var badWords=BAD_DEFAULT.slice();
function loadBadWords(){ try{ var v=store.getItem(BWKEY); if(v){ var a=JSON.parse(v); if(Array.isArray(a)) badWords=a.map(function(x){return String(x).trim();}).filter(Boolean); } }catch(e){} }
function saveBadWords(){ try{ store.setItem(BWKEY, JSON.stringify(badWords)); }catch(e){ console.warn("저장 실패", e); } schedAuto(); }
function bwRegex(w){   // 영어: 단어 단위 / 한글: 단어+조사까지만 / 앞뒤 * : 부분 일치
  var pre=false, suf=false; w=String(w).trim();
  if(w.charAt(0)==="*"){pre=true; w=w.slice(1);} if(w.charAt(w.length-1)==="*"){suf=true; w=w.slice(0,-1);}
  if(!w) return null;
  var e=w.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"), ko=/[가-힣]/.test(w), ch=ko ? "[가-힣A-Za-z0-9]" : "[A-Za-z0-9]";
  var head=pre? "" : "(?<!"+ch+")";
  var tail=suf? "" : (ko? "(?:을|를|이|가|은|는|도|에|에서|로|으로|과|와|의|만|까지|처럼)?(?!"+ch+")" : "(?:s|es|ed|ing)?(?!"+ch+")");
  try{ return new RegExp(head+e+tail,"i"); }catch(err){ return null; }
}
function bwHits(text){ var res=badWords.map(function(w){return {w:w,re:bwRegex(w)};}).filter(function(x){return x.re;}), lines=[], words={};
  String(text||"").split(/\r?\n/).forEach(function(l){ var hit=false; res.forEach(function(x){ if(x.re.test(l)){hit=true; words[x.w]=1;} }); if(hit) lines.push(l); });
  return {lines:lines, words:Object.keys(words)}; }
function forceCensorX(t,a){   // 같은 곡 전체를 ✕로. 재생 완료된 항목이 있으면 막고 그 건수를 돌려줌
  var A = openAll(), c = commitResult(A, t, a, "x");
  if(!c.ok) return 1;
  A.flush(); saveR(); return 0;
}
function scanLyricsText(text){ var h=bwHits(text); if(!h.lines.length) return;
  var excerpt=h.lines.slice(0,8).join("\n");
  appConfirm("금지 요소 후보가 발견완료. (걸린 단어: "+h.words.join(", ")+")\n해당 소절:\n\n"+excerpt+"\n\n검열 결과를 ✕로 설정진행?", withPlayedAsk(function(){
    var b=forceCensorX(lyricsCtx.title,lyricsCtx.artist); autoCensor(); render(); renderR(); renderE();
    document.getElementById("lyricsMsg").textContent=b? "이미 재생된 곡이라 ✕로 변경 안 함." : "검열 결과를 ✕로 설정 완료.";
  })); }
function openBadWords(){ var d=document.getElementById("bwDlg");
  if(!d){ d=document.createElement("dialog"); d.id="bwDlg"; d.innerHTML='<form method="dialog" class="dwrap"><div class="dhead"><h2>금지어 관리</h2><button type="submit">닫기</button></div><p class="hint">한 줄에 하나씩(쉼표도 가능). 영어는 단어 단위, 한글은 단어+조사(을·를·이·가…)까지만 잡음. 단어 뒤에 *를 붙이면 그 글자로 시작하는 말을 모두, 앞에 *를 붙이면 그 글자로 끝나는 말을 모두 잡음. (예: 씨발*)</p><textarea id="bwTa" rows="12" style="width:100%;box-sizing:border-box"></textarea><div class="acts"><button type="button" onclick="saveBadWordsDialog()">저장</button><button type="button" onclick="resetBadWords()">기본 목록으로 되돌리기</button></div><p id="bwMsg" class="hint"></p></form>'; document.body.appendChild(d); }
  document.getElementById("bwTa").value=badWords.join("\n"); document.getElementById("bwMsg").textContent="";
  if(d.showModal) d.showModal(); else d.setAttribute("open",""); }
function saveBadWordsDialog(){ var a=document.getElementById("bwTa").value.split(/[\n,]+/).map(function(x){return x.trim();}).filter(Boolean), seen={}; badWords=a.filter(function(x){var k=x.toLowerCase(); if(seen[k])return false; seen[k]=1; return true;}); saveBadWords(); document.getElementById("bwMsg").textContent="금지어 "+badWords.length+"개 저장 완료."; }
function resetBadWords(){ badWords=BAD_DEFAULT.slice(); saveBadWords(); document.getElementById("bwTa").value=badWords.join("\n"); document.getElementById("bwMsg").textContent="기본 목록으로 초기화 완료."; }
function evFilterState(id){ return evFilters[id]||(evFilters[id]={c:[],p:[],k:[]}); }
function evFilterHtml(id){
  var f = evFilterState(id), html = "";
  Object.keys(RF_OPTS).forEach(function(g){
    html += RF_OPTS[g].map(function(o){
      var on = o[0]===""? f[g].length===0 : f[g].indexOf(o[0])>-1;
      return '<button type="button" class="chip'+(on?' on':'')+'" aria-pressed="'+on+'" onclick="toggleEvFilter(\''+id+'\',\''+g+'\',\''+o[0]+'\')">'+o[1]+'</button>';
    }).join("");
  });
  return html;
}
function toggleEvFilter(id,g,v){ var f=evFilterState(id); if(v===""){f[g]=[];}else{var i=f[g].indexOf(v);if(i>-1)f[g].splice(i,1);else f[g].push(v);} renderE(); }
function evPassFilter(e,id){ var f=evFilterState(id), cv=e.result||"none", pv=e.play||"none", kv=e.requested===false?"pick":"req"; return (!f.c.length||f.c.indexOf(cv)>-1)&&(!f.p.length||f.p.indexOf(pv)>-1)&&(!f.k.length||f.k.indexOf(kv)>-1); }
function curCensor(id){ var s=songs.find(function(x){return x.id===id}); if(s) return {k:mk(s.title,s.artist), v:s.censor||""}; var r=eventRows().find(function(x){return x.id===id}); return r? {k:mk(r.title,r.artist), v:r.censor||""} : null; }
function curPlay(id){ var s=songs.find(function(x){return x.id===id}); if(s) return s.play||""; var r=eventRows().find(function(x){return x.id===id}); return r? (r.play||"") : ""; }
var _setPlay=setPlay, _setEntryPlay=setEntryPlay;
function askPlayedDuplicates(k){   // 같은 곡의 다른 신청(모든 달·연도)도 재생 완료로 표시할지 묻기
  var A = openAll(), others = A.holders(k).filter(function(h){ var c = itCen(h); return c && c!=="x" && h.it.play!=="o"; });
  if(!others.length) return;
  appConfirm("같은 곡으로 확인된 다른 신청 항목 "+others.length+"건도 재생 완료로 표시진행?", function(){
    var A2 = openAll(), hs2 = A2.holders(k).filter(function(h){ var c = itCen(h); return c && c!=="x" && h.it.play!=="o"; });
    hs2.forEach(function(h){ h.it.play = "o"; h.it.playedAt = Date.now(); h.file.dirty = true; });
    A2.flush(); render(); renderE();
  });
}
setPlay=function(id,v){var before=curPlay(id);_setPlay(id,v);if(v==="o"&&before!=="o"&&curPlay(id)==="o"){var c=curCensor(id);if(c)askPlayedDuplicates(c.k);}};   // 켜질 때만 묻기
setEntryPlay=function(eid,id,v){var ev0=evById(eid),e0=ev0&&ev0.entries.find(function(x){return x.id===id}),before=e0?(e0.play||""):"";_setEntryPlay(eid,id,v);var ev=evById(eid),e=ev&&ev.entries.find(function(x){return x.id===id});if(v==="o"&&before!=="o"&&e&&e.play==="o")askPlayedDuplicates(mk(e.title,e.artist));};
var _evListHtml=evListHtml;
evListHtml=function(ev){var f=evFilterState(ev.id), old=evQuery[ev.id]||"", html=_evListHtml(ev); if(!f.c.length&&!f.p.length&&!f.k.length)return html; var rows=ev.entries.filter(function(e){return evPassFilter(e,ev.id);}).map(function(e){return e.id;}); var box=document.createElement("div");box.innerHTML=html;Array.prototype.forEach.call(box.querySelectorAll("li[id^=en-]"),function(li){if(rows.indexOf(li.id.slice(3))<0)li.style.display="none";});return box.innerHTML;};

var quotaRecoveryBusy=false, quotaRecoveryNotice="";
function oldestDataYear(){ var ys=savedMonths().map(function(x){return x.y;}).concat(evYears()).sort(function(a,b){return a-b;}); return ys.length? ys[0] : 0; }
function trimOldestYear(reason, cb, info){ var y=oldestDataYear(); if(!y){ if(cb) cb(false); return false; } var why=reason==="quota"? "브라우저 저장 한도 도달." : "브라우저 저장 공간 한도 임박"+(info? " ("+info+")" : "")+"."; appConfirm(why+"\n가장 오래된 "+y+"년 신청곡·이벤트 삭제 진행?\n검열 결과·가사·백업 설정은 보존됨.", function(){ for(var m=1;m<=12;m++)store.removeItem(skey(y,m)); store.removeItem(evkey(y)); if(y===year){songs=[];events=[];if(loaded){render();renderE();}} quotaRecoveryNotice=y+"년 신청곡·이벤트 정리 완료 (검열 결과·가사·백업 설정 보존)."; note(quotaRecoveryNotice); if(cb) cb(true); }, function(){ if(cb) cb(false); }); }
function recoverIndexedDBQuota(k,v){
  storeOK=false;
  showStoreWarning("저장 공간이 부족함.","기존 기록은 보존 완료. 텍스트 백업을 보관하고 저장 공간 설정에서 정리 필요.");
}
function handleQuotaErrorLS(k,v){
  storeOK=false;
  showStoreWarning("저장 공간이 부족함.","기존 기록은 보존 완료. 텍스트 백업을 보관하고 저장 공간 설정에서 정리 필요.");
}
function handleQuotaError(k,v){
  handleQuotaErrorLS(k,v);
}
function upgradeToIndexedDB(cb){
  if(storageBackend==="indexeddb"){cb(true);return;}
  if(!window.indexedDB){cb(false);return;}
  var req;try{req=window.indexedDB.open("morningMusicData",1);}catch(e){cb(false);return;}
  var finished=false;
  function end(ok){if(!finished){finished=true;cb(ok);}}
  req.onupgradeneeded=function(){if(!req.result.objectStoreNames.contains(appStoreName))req.result.createObjectStore(appStoreName);};
  req.onerror=req.onblocked=function(){end(false);};
  req.onsuccess=function(){
    var db=req.result;if(finished){db.close();return;}
    var tx, conflict=false, keys=Object.keys(mem);
    try{tx=db.transaction(appStoreName,"readwrite");var os=tx.objectStore(appStoreName);
      keys.forEach(function(k){var r=os.get(k);r.onsuccess=function(){
        if(r.result!==undefined && String(r.result)!==mem[k]){conflict=true;tx.abort();}
        else os.put(mem[k],k);
      };});
    }catch(e){db.close();end(false);return;}
    tx.oncomplete=function(){Object.keys(mem).forEach(function(k){diskValues[k]=mem[k];});appDB=db;storageBackend="indexeddb";storeOK=true;
      db.onversionchange=function(){db.close();appDB=null;storeFail();};
      var b=document.getElementById("storeWarn");if(b)b.hidden=true;end(true);};
    tx.onerror=tx.onabort=function(){db.close();if(conflict)showStoreWarning("저장소 내용이 서로 다름.","자동 이전을 중단완료. 텍스트 백업을 보관 권장.");end(false);};
  };
}
var STORE_WARN_RATIO = 0.9, STORE_MIN_LEFT = 20*1024*1024, usageLast = 0, usageBusy = false, trimCool = 0;
function fmtBytes(n){ return n>=1073741824? (n/1073741824).toFixed(1)+"GB" : n>=1048576? (n/1048576).toFixed(1)+"MB" : Math.round(n/1024)+"KB"; }
function storageEstimate(cb){ try{ if(navigator.storage && navigator.storage.estimate){ navigator.storage.estimate().then(function(e){ cb(e && e.quota? e : null); }, function(){ cb(null); }); return; } }catch(x){} cb(null); }
function storageNear(e){ return!!(e && e.quota && (e.usage/e.quota>=STORE_WARN_RATIO || e.quota-e.usage<STORE_MIN_LEFT)); }
function renderUsage(){
  var cats=storageCategorySizes();
  var total=Object.keys(cats).reduce(function(sum,k){return sum+cats[k];},0);
  var text="앱 데이터 추정 사용량 "+fmtBytes(total)+" · "+backendName();
  ["homeUsage","fbUsage"].forEach(function(id){var el=document.getElementById(id);if(el)el.textContent=text;});
}
function distinctDataYears(){ var m = {}; try{ savedMonths().forEach(function(x){ m[x.y] = 1; }); evYears().forEach(function(y){ m[y] = 1; }); }catch(e){} return Object.keys(m).length; }
function checkStorageGuard(force){   // 저장 공간이 한도에 가까우면, 가장 오래된 해의 신청곡·이벤트를 정리할지 물음 (검열 결과·가사는 그대로)
  if(!loaded || usageBusy || quotaRecoveryBusy) return; var now = Date.now();
  if(!force && (now-usageLast<10*60*1000 || now<trimCool)) return;
  usageBusy = true; usageLast = now;
  storageEstimate(function(e){
    usageBusy = false; if(!storageNear(e) || trimAsked) return;
    var info = "사용 "+fmtBytes(e.usage)+" / 한도 "+fmtBytes(e.quota);
    if(distinctDataYears()<2){ try{ note("저장 공간이 한도에 가까워요 ("+info+"). 백업을 받아 두기."); }catch(x){} return; }   // 해가 하나뿐이면 지울 수 있는 오래된 해가 없음
    trimAsked = true;
    trimOldestYear("estimate", function(done){ trimCool = Date.now()+2*60*1000; if(done) trimAsked = false; }, info);   // 지웠으면 용량이 줄었는지 다시 확인할 수 있게 함
  });
}
function maybeTrimStorage(){ checkStorageGuard(false); }
/* ---- 중복곡 관리 (신청곡 목록 / 이벤트별) ---- */
var CRANK = {ok:0, tri:1, x:2};   // 검열 ✓ → △ → ✕
function cenRank(v){ return (v in CRANK)? CRANK[v] : 3; }
function titleCls(t){ var c = String(t||"").trim().charAt(0); return /[가-힣ㄱ-ㅎㅏ-ㅣ]/.test(c) ? 0 : (/[A-Za-z]/.test(c) ? 1 : 2); }   // 한글 → 영문 → 숫자·기호
function cmpTitleArtist(a,b){ var x = titleCls(a.title), y = titleCls(b.title); if(x!==y) return x-y; return String(a.title||"").localeCompare(String(b.title||""), x===1?"en":"ko", {sensitivity:"base", numeric:true}) || String(a.artist||"").localeCompare(String(b.artist||""), "ko"); }
function cmpResult(a,b){ return cenRank(a.result)-cenRank(b.result) || cmpTitleArtist(a,b); }   // 검열 결과 목록 정렬: 검열 ✓ → △ → ✕, 각각 가나다·ABC 순
function dupMgrGroups(list){   // 같은 곡으로 보이는 무리만 묶음: 중복(ask 제외)은 곡명+아티스트가 같은 무리끼리, 아티스트 없는 곡이 있으면 같은 곡인지 정하는 묶음
  var byT = Object.create(null), out = [];
  list.forEach(function(x){ var k = tk(x.title); (byT[k] = byT[k] || []).push(x); });
  function push(arr, kind){ arr.kind = kind; out.push(arr); }
  Object.keys(byT).forEach(function(k){
    var items = byT[k], T = items.filter(function(x){ return!x.artist &&!x.nd; }), N = items.filter(function(x){ return!x.artist && x.nd; }), A = items.filter(function(x){ return!!x.artist; });
    var cl = {}; A.forEach(function(x){ var m = mk(x.title, x.artist); (cl[m] = cl[m] || []).push(x); });
    var clusters = Object.keys(cl).map(function(m){ return cl[m]; });
    if(T.length && A.length) push(T.concat(A), "ask");
    else if(T.length>=2) push(T, "dup");
    else if(!T.length) clusters.forEach(function(c){ if(c.length>=2) push(c, "dup"); });
    if(N.length>=2) push(N, "nd");   // '다른 곡'으로 구분한 곡명만 있는 곡들끼리의 중복
    // 괄호 안/밖 표기만 달라 같은 곡인지 정해야 하는 아티스트 무리
    var inv = [];
    for(var i=0;i<clusters.length;i++) for(var j=i+1;j<clusters.length;j++){
      if(artRel(clusters[i][0].title, clusters[i][0].artist, clusters[j][0].artist)==="maybe"){ if(inv.indexOf(clusters[i])<0) inv.push(clusters[i]); if(inv.indexOf(clusters[j])<0) inv.push(clusters[j]); }
    }
    if(inv.length){ var mem = []; inv.forEach(function(c){ mem = mem.concat(c); }); push(mem, "art"); }
  });
  return out.sort(function(a,b){ return cmpTitleArtist(a[0], b[0]); });
}
var dmScope = {kind:"song", evId:""}, dmGroups = [], dmFlat = [], dmPend = -1, dmT = 0;
function dmItems(){ if(dmScope.kind==="ev"){ var ev = evById(dmScope.evId); return ev? ev.entries : []; } return allSongs(); }
function updateDupMgrBtn(){ var b = document.getElementById("dupMgrBtn"); if(b) b.textContent = "중복곡 관리 ("+dupMgrGroups(allSongs()).length+")"; }
function openDupMgr(kind, evId){ dmScope = {kind:kind, evId:evId||""}; dmPend = -1; renderDupMgr(); openD("dupMgrDlg"); }
function renderDupMgr(msg){
  var gs = dupMgrGroups(dmItems()), isEv = dmScope.kind==="ev";
  dmGroups = gs; dmFlat = [];
  document.getElementById("dupMgrMsg").textContent = msg || (gs.length? "아래 곡을 확인해 같은 곡인지 정리하세요." : "");
  var box = document.getElementById("dupMgrBody");
  if(!gs.length){ box.innerHTML = '<div class="empty">정리할 중복곡이 없음.</div>'; return; }
  box.innerHTML = gs.map(function(g, gi){
    var hasNoA = g.some(function(x){ return!x.artist; }), hint, btns = "";
    if(g.kind==="ask"){ hint = "아티스트가 빠진 곡이 있어 확인이 필요합니다."; btns = '<div class="acts"><button type="button" onclick="dmMark('+gi+',false)">다른 곡</button><button type="button" class="pick" onclick="dmMark('+gi+',true)">같은 곡</button></div>'; }
    else if(g.kind==="art"){ hint = "아티스트 표기가 비슷합니다. 같은 노래인지 확인하세요."; btns = '<div class="acts"><button type="button" onclick="dmMark('+gi+',false)">다른 곡</button><button type="button" class="pick" onclick="dmMark('+gi+',true)">같은 곡</button></div>'; }
    else if(g.kind==="nd"){ hint = "‘다른 곡’으로 구분한 곡. 이 무리끼리는 중복으로 안 셈."; btns = '<div class="acts"><button type="button" onclick="dmMark('+gi+',true)">구분 해제</button></div>'; }
    else hint = hasNoA? "아티스트 없이 곡명만 같은 중복곡." : "곡명과 아티스트가 같은 중복곡.";
    return '<section class="dgroup"><div class="dgh"><h3>'+esc(g[0].title)+' <small>'+g.length+'곡 · '+hint+'</small></h3>'+btns+'</div>'
      + g.map(function(x){
        var i = dmFlat.push(x) - 1, c = (isEv? x.result : x.censor) || "";
        var who = ((x.cls||"")+" "+(x.person||x.name||"")).trim();
        var info = (x.requested===false? "선곡" : "신청곡") + (x.evName? " · "+x.evName : "") + (who? " · "+who : "") + (x.dupOk? " · 중복 확정" : "") + (x.play==="o"? " · 재생 ○" : x.play==="x"? " · 재생 안 함" : "");
        return '<div class="drow"><span class="badge b-'+(c||"none")+'">'+(SYM[c]||"–")+'</span><span class="dart">'+(x.artist? esc(x.artist) : '<i>아티스트 없음</i>')+' <small>'+esc(info)+'</small></span>'
          + '<button type="button" onclick="dmEdit('+i+')">수정</button> <button type="button" class="del'+(dmPend===i&&!x.play?' sure':'')+'"'+(x.play?' disabled title="재생 여부가 선택된 곡은 삭제 불가"':'')+' onclick="dmDel('+i+')">'+(dmPend===i?'정말 삭제?':'삭제')+'</button></div>';
      }).join("") + '</section>';
  }).join("");
}
function dmSaveFlags(arr){   // 표시(nd 등)를 바꾼 항목 저장
  var evRows = [], plain = false;
  arr.forEach(function(m){ if(m.entry) evRows.push(m); else plain = true; });
  evRows.forEach(function(r){ saveEvArr(r); });
  if(plain){ if(dmScope.kind==="ev") saveE(); else save(); }
}
function dmMark(gi, same){   // 무리 단위로 같은 곡 / 다른 곡 정하기
  var g = dmGroups[gi]; if(!g) return;
  var title = g[0].title;
  if(g.kind==="art"){ artDecide(title, g, same); dmPend = -1; render(); renderE(); renderR(); renderDupMgr(); return; }
  if(g.kind==="nd"){ g.forEach(function(m){ delete (m.entry || m).nd; }); dmSaveFlags(g); dmPend = -1; render(); renderE(); renderDupMgr(); return; }
  if(same){   // 같은 곡: 아티스트명을 무엇으로 통일할지 고르고 모든 달·연도의 같은 곡을 함께 통일
    openUnify(unifyMembers(g), "‘"+title+"’을 같은 곡으로 묶음. 아티스트명을 무엇으로 통일할지 선택 필요. 같은 곡이 아닌 항목은 체크 해제.", function(pick){
      if(!pick) return;
      dmPend = -1; render(); renderE(); renderR();
      renderDupMgr("같은 곡 "+pick.n+"건을 ‘"+ta(pick.title, pick.artist)+"’로 통일완료.");
    });
    return;
  }
  var tgt = g.filter(function(m){ return!m.artist; });
  tgt.forEach(function(m){ var o = m.entry || m; o.nd = true; delete o.dupOk; });
  dmSaveFlags(tgt);
  dmPend = -1; render(); renderE(); renderDupMgr();
}
function dmDel(i){
  var x = dmFlat[i]; if(!x || x.play) return;
  clearTimeout(dmT);
  if(dmPend!==i){ dmPend = i; dmT = setTimeout(function(){ dmPend = -1; renderDupMgr(); }, 4000); renderDupMgr(); return; }
  dmPend = -1;
  if(x.fromEvent){ var arr = getEv(x.evYear), ev = arr.find(function(e){return e.id===x.evId;}); if(ev) doDelEvEntry(arr, ev, x.entry, x.evYear); }
  else if(dmScope.kind==="ev"){ var ev2 = evById(dmScope.evId); if(ev2) doDelEvEntry(events, ev2, x, year); }
  else{ songs = songs.filter(function(s){return s.id!==x.id;}); save(); var d = dropResultsFrom([x]); render(); if(d.done) renderR(); }
  renderDupMgr();
}
function dmEdit(i){   // 중복곡 관리 창에서 수정: 신청곡은 신청곡 수정 창, 이벤트 곡은 이벤트 수정 창
  var x = dmFlat[i]; if(!x) return;
  if(dmScope.kind==="ev") openEnDlg(dmScope.evId, x.id, year);
  else if(x.fromEvent) openEnDlg(x.evId, x.entry.id, x.evYear);
  else editSong(x.id);
}
var resEditId = "";
function openResEdit(id){
  var r = results.find(function(x){return x.id===id}); if(!r) return;
  resEditId = id;
  document.getElementById("reTitle").value = r.title; document.getElementById("reArtist").value = r.artist || "";
  document.getElementById("reRes").value = r.result; document.getElementById("reMsg").textContent = "";
  openD("resEditDlg");
}
function dupEditRes(i){ var e = dupFlat[i]; if(!e) return; var r = findResult(e.title, e.artist); if(r) openResEdit(r.id); }
function saveResEdit(){   // 검열 결과 수정: 곡명·아티스트 표기와 결과를 고치고, 같은 곡인 신청곡·이벤트 항목에도 함께 반영
  var r = results.find(function(x){return x.id===resEditId}), msg = document.getElementById("reMsg");
  if(!r){ closeD("resEditDlg"); return; }
  var t = nz(document.getElementById("reTitle").value).trim(), a = nz(document.getElementById("reArtist").value).trim(), v = document.getElementById("reRes").value;
  if(!t){ msg.textContent = "곡명 입력 필요. (아티스트명은 비워 둘 수 있음)"; return; }
  var oldK = mk(r.title, r.artist), newK = mk(t, a), other = findResult(t, a), oldLy = lyricText(r.title, r.artist);
  if(newK!==oldK && other && other!==r){ msg.textContent = "검열 결과 목록에 같은 곡이 이미 있음. 같은 곡이라면 ‘중복곡 관리’의 ‘같은 곡’으로 하나로 통합 필요."; return; }
  var A = openAll(), hs = A.holders(oldK);
  if(v!==r.result && v==="x" &&!askPlayed(hs.filter(function(h){ return h.it.play==="o"; }).length, "✕로 바꿀")) return;
  hs.forEach(function(h){ h.it.title = t; h.it.artist = a; h.file.dirty = true; });
  r.title = t; r.artist = a; r.result = v; r.at = Date.now();
  hs.forEach(function(h){ if(itCen(h)!==v) itSetCen(h, v); });
  if(newK!==oldK) moveLyrics([oldK], t, a);
  A.flush(); saveR();
  closeD("resEditDlg"); render(); renderE(); renderR();
  lyricResetAsk(oldLy, oldK, newK, t, a);
}
afterRenderR = function(){ var d = document.getElementById("dlg"); if(d && d.open) renderDup(); };
/* 재생된 곡을 바꿀 수 있는 동작: 앱 확인창을 거치도록 감쌈 */
setCensor = withPlayedAsk(setCensor); setEntryRes = withPlayedAsk(setEntryRes); setResultValue = withPlayedAsk(setResultValue);
unifyOk = withPlayedAsk(unifyOk); saveResEdit = withPlayedAsk(saveResEdit); askApply = withPlayedAsk(askApply);
renderHooks.after.push(function(){ updateDupMgrBtn(); var d = document.getElementById("dupMgrDlg"); if(d && d.open) renderDupMgr(); });   // 중복곡 관리 갱신
afterSave = maybeTrimStorage;   // 저장 뒤 용량 정리
document.addEventListener("click", function(e){ var inside=e.target.closest? e.target.closest(".more") : null; document.querySelectorAll(".more[open]").forEach(function(m){ if(m!==inside) m.removeAttribute("open"); }); });

/* ===== 추가 기능: 방송 편성·일괄 작업·검열 사유·대시보드·링크·방송 모드·곡명 정리=====  */
var rsIdMap = {}, rsQ = [];   // 복원 중: 백업의 옛 항목ID → 실제로 쓰인 항목ID, 이번 복원으로 들어온 편성 항목
var QKEY = "morningMusic.queue.v1", LNKKEY = "morningMusic.links.v1", HISTKEY = "morningMusic.hist.v1", FLTKEY = "morningMusic.filters.v1";
var bcQ = [], songLinks = [], lkVer = 0, lkCache = null, bulkSel = {}, bkQdSel = "", bkMvSel = "", qDate = "", qCandQ = "", onairIdx = 0, whyCtx = null, linkCtx = null, histCtx = null;
var xfCnt = {}, xfLy = {}, qRefMap = {};
function loadExtras(){
  bcQ = loadKey(QKEY); songLinks = loadKey(LNKKEY); lkVer++;
  qDate = todayStr();
}
function openLyricsSearch(){ openGlobalSearch(); setTimeout(function(){ gsSetCat("lyrics"); }, 0); }
function saveQ(){ try{ store.setItem(QKEY, JSON.stringify(bcQ)); }catch(e){ console.warn("저장 실패", e); } }
function saveLinks(){ lkVer++; try{ store.setItem(LNKKEY, JSON.stringify(songLinks)); }catch(e){ console.warn("저장 실패", e); } }
function xdlg(id, html){ var d = document.getElementById(id); if(!d){ d = document.createElement("dialog"); d.id = id; document.body.appendChild(d); } d.innerHTML = html; return d; }
function copyTxt(text, btn){
  function ok(){ if(btn){ var o = btn.textContent; btn.textContent = "복사 완료"; setTimeout(function(){ btn.textContent = o; }, 1200); } }
  function fb(){ var ta = document.createElement("textarea"); ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0"; document.body.appendChild(ta); ta.select(); try{ document.execCommand("copy"); ok(); }catch(e){} ta.remove(); }
  if(navigator.clipboard && navigator.clipboard.writeText){ navigator.clipboard.writeText(text).then(ok, fb); } else fb();
}
function itemId(h){ return h.ent? "ev-"+h.it.id : h.it.id; }
function rowById(id){
  var r = songs.find(function(x){return x.id===id}) || eventRows().find(function(x){return x.id===id}); if(r) return r;
  evYears().forEach(function(y){ getEv(y).forEach(function(ev){ ev.entries.forEach(function(e){ if("ev-"+e.id===id) r = {id:id, title:e.title, artist:e.artist, censor:e.result||"", play:e.play||"", fromEvent:true, entry:e}; }); }); });
  return r || null;
}
function findHolder(A, ref, title, artist){
  var h = A.items.find(function(x){ return itemId(x)===ref; }); if(h) return h;
  var hs = A.holders(mk(title, artist)); return hs.find(function(x){ return x.it.play!=="o"; }) || hs[0] || null;
}

function parseMS(v){
  v = String(v==null? "" : v).trim(); if(!v) return 0;
  var m = v.match(/^(\d+)\s*[:：]\s*(\d{1,2})$/); if(m) return parseInt(m[1],10)*60 + Math.min(59, parseInt(m[2],10));
  m = v.match(/^(?:(\d+)\s*분)?\s*(?:(\d+)\s*초)?$/); if(m && (m[1]||m[2])) return (parseInt(m[1]||0,10))*60 + parseInt(m[2]||0,10);
  m = v.match(/^\d+$/); if(m) return parseInt(v,10)*60;   // 숫자만 쓰면 분
  return -1;
}
function fmtDur(sec){
  sec = Math.max(0, Math.round(Number(sec)||0)); var h = Math.floor(sec/3600), m = Math.floor(sec%3600/60), s = sec%60;
  return h? h+"시간 "+pad2(m)+"분 "+pad2(s)+"초" : m+"분 "+pad2(s)+"초";
}

/* ---- 복원 보조: 신청곡 합치기·편성표 다시 연결 ---- */
function songSig(x){ return JSON.stringify([x.title, x.artist||"", x.censor||"", x.play||"", x.requested===undefined? "" : x.requested, x.reqTime||"", x.playedAt||0,!!x.nd,!!x.dupOk]); }
function mergeSongList(arr, inc){   // 백업 항목ID가 같으면 그 곡끼리 먼저 맞추고, 나머지는 곡명+아티스트명으로 빈 자리에 맞춤. 반환: {n:새로, same:이미 같음, ch:바뀜}
  var byId = Object.create(null), idx = Object.create(null), claimed = Object.create(null), rest = [], cnt = {n:0, same:0, ch:0};
  inc.forEach(function(x){ if(x) x.id = sid(x.id); });
  arr.forEach(function(x,i){ if(x.id) byId[x.id] = i; var k = mk(x.title,x.artist); (idx[k] = idx[k] || []).push(i); });
  inc.forEach(function(x){
    if(!x ||!x.title) return; var bi = x.id? byId[x.id] : undefined;
    if(bi!==undefined &&!claimed[bi]){ claimed[bi] = 1; if(songSig(arr[bi])===songSig(x)) cnt.same++; else cnt.ch++; arr[bi] = x; } else rest.push(x);
  });
  rest.forEach(function(x){
    var bid = x.id, k = mk(x.title,x.artist), list = idx[k] || [], j = -1;
    for(var q=0;q<list.length;q++){ if(!claimed[list[q]]){ j = list[q]; break; } }
    if(j>-1){ claimed[j] = 1; x.id = arr[j].id; if(songSig(arr[j])===songSig(x)) cnt.same++; else cnt.ch++; arr[j] = x; }
    else{ if(!x.id || byId[x.id]!==undefined) x.id = uid(); var ni = arr.length; arr.push(x); (idx[k] = idx[k] || []).push(ni); claimed[ni] = 1; byId[x.id] = ni; cnt.n++; }
    if(bid && bid!==x.id) rsIdMap[bid] = x.id;
  });
  return cnt;
}
function relinkQueue(){   // 복원한 편성 항목의 곡 연결을 점검: 옛 번호 → 바뀐 번호, 그래도 없으면 곡명+아티스트명으로 아직 연결 안 된 곡(재생 전 우선)에 연결
  if(!rsQ.length) return;
  var A = openAll(), valid = {}, used = {};
  A.items.forEach(function(h){ valid[itemId(h)] = h; });
  bcQ.forEach(function(e){ if(rsQ.indexOf(e)<0 && e.ref && valid[e.ref]) used[e.ref] = 1; });
  rsQ.forEach(function(e){
    if(e.ref && rsIdMap[e.ref]) e.ref = rsIdMap[e.ref];
    if(e.ref && valid[e.ref] &&!used[e.ref]){ used[e.ref] = 1; return; }
    var k = mk(e.title, e.artist), c = A.items.filter(function(h){ return mk(h.it.title, h.it.artist)===k &&!used[itemId(h)]; });
    var pick = c.find(function(h){ return h.it.play!=="o"; }) || c[0];
    if(pick){ e.ref = itemId(pick); used[e.ref] = 1; }
  });
  saveQ();
}
function finishRestore(){
  try{ lyricRekey(); }catch(e){}
  try{ relinkQueue(); }catch(e){}
  rsIdMap = {}; rsQ = [];
}

/* ---- 변경 이력 기능은 없앴음: 호출만 남은 곳을 위해 아무 일도 하지 않는 함수로 둠 ---- */
function histAdd(){}
function saveHist(){}

/* ---- 검열 사유·메모 ---- */
var WHY_PRESETS = ["욕설 포함","제목이 오해를 일으킬 수 있음","가사 일부 확인 필요","학교 기준상 방송 가능","편집 버전이면 방송 가능","담당자 확인 필요"];
function whyOf(t, a){ var r = findResult(t, a); return (r && r.why) || ""; }
function openWhy(title, artist, fromNew){
  var r = findResult(title, artist);
  if(!r){ note("검열 결과(✓ △ ✕)를 먼저 정한 곡에만 사유를 남길 수 있음."); return; }
  whyCtx = {title:title, artist:artist};
  var sym = SYM[r.result], cur = r.why || "";
  xdlg("whyDlg", '<div class="dwrap"><div class="dhead"><h2>검열 사유·메모</h2></div>'
    + '<p class="hint"><b>'+sym+'</b> ‘'+esc(title)+(artist?' - '+esc(artist):'')+'’ — 이 곡의 모든 신청에 같이 보여요.</p>'
    + '<div class="chips" id="whyChips">'+WHY_PRESETS.map(function(w,i){ return '<button type="button" onclick="whyAdd('+i+')">'+esc(w)+'</button>'; }).join("")+'</div>'
    + '<textarea id="whyTa" rows="3" maxlength="200" style="width:100%;margin-top:8px;font:inherit" placeholder="직접 입력 (예: 제목과 콘셉트가 학교 방송에 적합한지 추가 확인 필요)">'+esc(cur)+'</textarea>'
    + '<div class="acts" style="margin-top:8px"><button type="button" onclick="closeD(\'whyDlg\')">'+(fromNew?'건너뛰기':'취소')+'</button> <button type="button" onclick="whySave(true)">사유 지우기</button> <button type="button" class="pick" onclick="whySave(false)">저장</button></div></div>');
  openD("whyDlg");
}
function whyAdd(i){
  var ta = document.getElementById("whyTa"), w = WHY_PRESETS[i], parts = ta.value.split(/\s*;\s*/).filter(Boolean), k = parts.indexOf(w);
  if(k>-1) parts.splice(k,1); else parts.push(w);
  ta.value = parts.join("; ");
}
function whySave(clear){
  if(!whyCtx) return; var r = findResult(whyCtx.title, whyCtx.artist);
  if(r){ var v = clear? "" : document.getElementById("whyTa").value.trim(); if((r.why||"")!==v){ if(v) r.why = v; else delete r.why; saveR(); histAdd(whyCtx.title, whyCtx.artist, v? "검열 사유 저장: "+v : "검열 사유 삭제"); saveHist(); } }
  closeD("whyDlg"); render(); renderE(); renderR();
}
function openWhyById(rid){ var r = results.find(function(x){return x.id===rid}); if(r) openWhy(r.title, r.artist); }
function afterCensor(title, artist){
  var r = findResult(title, artist);
  if(r && (r.result==="tri" || r.result==="x") &&!r.why) setTimeout(function(){ if(!document.getElementById("whyDlg") ||!document.getElementById("whyDlg").open) openWhy(title, artist, true); }, 80);
}

/* ---- 곡 링크 ---- */
var LNK_FIELDS = [["yt","YouTube 링크","▶ YouTube"],["mv","공식 뮤직비디오 링크","▶ 뮤직비디오"],["edit","학교 방송용 편집본 링크","▶ 편집본"],["lyr","참고용 가사 링크","가사 링크"],["file","음원 파일 위치 (폴더·파일 경로)","음원 위치 복사"]];
function linkRec(t, a){   // 곡별 링크 기록 찾기 (곡 수가 많아도 느려지지 않게 한 번 만든 목록을 재사용)
  var st = songLinks.length+"|"+lkVer;
  if(!lkCache || lkCache.st!==st){ var m = Object.create(null); songLinks.forEach(function(x){ var k = mk(x.title, x.artist); if(!(k in m)) m[k] = x; }); lkCache = {st:st, m:m}; }
  return lkCache.m[mk(t, a)];
}
var LNK_CLICK = ["edit","yt","mv"];   // 곡명을 눌렀을 때 여는 링크 순서: 편집본 → YouTube → 뮤직비디오
function clickUrl(t, a){ var r = linkRec(t, a); if(!r) return ""; for(var i=0;i<LNK_CLICK.length;i++){ var v = r[LNK_CLICK[i]]; if(v && /^https?:\/\//i.test(v)) return v; } return ""; }
function titleHtml(t, a){ var u = clickUrl(t, a); return u? '<a class="tlink" href="'+esc(u)+'" target="_blank" rel="noopener noreferrer" title="링크 열기">'+esc(t)+'</a>' : esc(t); }
function linksHtml(t, a){
  var r = linkRec(t, a), h = "";
  if(r){
    LNK_FIELDS.forEach(function(f){
      var v = r[f[0]]; if(!v) return;
      if(f[0]!=="file" && /^https?:\/\//i.test(v)) h += '<a class="lnk" href="'+esc(v)+'" target="_blank" rel="noopener noreferrer">'+f[2]+'</a>';
      else h += '<button type="button" class="lnk" data-copy="'+esc(v)+'" onclick="copyTxt(this.getAttribute(\'data-copy\'), this)" title="'+esc(v)+'">'+(f[0]==="file"? f[2] : f[2]+" 복사")+'</button>';
    });
  }
  try{
    fuSongLinks(t, a).forEach(function(f){
      var label = (fuCanPreview(f)==="audio"? "♪ " : "📎 ") + f.name;
      h += '<button type="button" class="lnk fu" onclick="fuOpenOrDownload(\''+f.id+'\')" title="보관함 파일 열기: '+esc(f.name)+'">'+esc(label)+'</button>';
    });
  }catch(e){}
  return h? '<div class="lnks">'+h+'</div>' : "";
}
function openLinks(title, artist){
  linkCtx = {title:title, artist:artist}; var r = linkRec(title, artist) || {};
  var linkedHtml = "";
  try{ linkedHtml = fuSongLinksEditorHtml(title, artist); }catch(e){}
  xdlg("linkDlg", '<div class="dwrap"><div class="dhead"><h2>곡 링크·보관함 파일</h2></div><p class="hint">‘'+esc(title)+(artist?' - '+esc(artist):'')+'’ — 직접 등록한 링크와 파일 보관함의 음원·대본을 연결가능.</p>'
    + LNK_FIELDS.map(function(f){ return '<label class="lnkin">'+f[1]+'<input type="text" id="lk-'+f[0]+'" value="'+esc(r[f[0]]||"")+'" autocomplete="off"></label>'; }).join("")
    + '<div id="lkFuBox" style="margin-top:10px">'+linkedHtml+'</div>'
    + '<div class="acts" style="margin-top:8px"><button type="button" onclick="closeD(\'linkDlg\')">취소</button> <button type="button" class="pick" onclick="linkSave()">저장</button></div></div>');
  openD("linkDlg");
}
function linkSave(){
  if(!linkCtx) return; var r = linkRec(linkCtx.title, linkCtx.artist), vals = {}, any = false;
  LNK_FIELDS.forEach(function(f){ var v = document.getElementById("lk-"+f[0]).value.trim(); vals[f[0]] = v; if(v) any = true; });
  if(!r){ if(!any){ closeD("linkDlg"); return; } r = {title:linkCtx.title, artist:linkCtx.artist}; songLinks.push(r); }
  LNK_FIELDS.forEach(function(f){ if(vals[f[0]]) r[f[0]] = vals[f[0]]; else delete r[f[0]]; });
  if(!any) songLinks.splice(songLinks.indexOf(r), 1);
  saveLinks(); histAdd(linkCtx.title, linkCtx.artist, any? "링크 정보 저장" : "링크 정보 삭제"); saveHist();
  closeD("linkDlg"); render(); renderQ(); onairRefresh();
}

/* ---- 신청곡 목록 줄 꾸미기 ---- */
function xRowExtra(s){
  var w = whyOf(s.title, s.artist), q = qRefMap[s.id];
  return (w ? '<div class="why">사유: '+esc(w)+'</div>' : '') + linksHtml(s.title, s.artist) + (q ? '<div class="ptime">방송 편성 '+esc(q.slice(5).replace("-","/"))+'</div>' : '');
}
function xMenu(s){
  var id = esc(s.id);
  return '<button type="button" onclick="xAct(\'why\',\''+id+'\')">검열 사유 편집</button>'
    + '<button type="button" onclick="xAct(\'links\',\''+id+'\')">링크 등록·수정</button>'
    + '<button type="button" onclick="xAct(\'queue\',\''+id+'\')">방송 대기열에 추가</button>';
}
function xAct(kind, id){
  var r = rowById(id); if(!r) return;
  if(kind==="why") openWhy(r.title, r.artist);
  else if(kind==="links") openLinks(r.title, r.artist);
  else if(kind==="queue"){
    if(r.censor==="x"){ note("검열 불가(✕) 곡은 방송 대기열에 넣을 수 없음."); return; }
    var n = qAdd(qDate, [{ref:id, title:r.title, artist:r.artist}]);
    note(n? "‘"+r.title+"’을 "+qDate.slice(5).replace("-","/")+" 방송 대기열에 추가 완료. (날짜는 ‘방송 편성’ 탭에서 변경 가능)" : "이미 방송 대기열에 있는 곡.");
    render();
  }
}

/* ---- 일괄 작업 ---- */
function bulkToggle(id, on){ if(on) bulkSel[id] = 1; else delete bulkSel[id]; renderBulk(); }
function bulkAll(){
  if(!document.getElementById("pane-ev").hidden){ document.querySelectorAll("#pane-ev .selchk").forEach(function(c){ bulkSel[c.getAttribute("data-sid")] = 1; }); renderE(); }
  else{ ordered().forEach(function(s){ bulkSel[s.id] = 1; }); render(); }
}
function bulkClear(){ bulkSel = {}; render(); }
function renderBulk(){
  var onEv =!!document.getElementById("pane-ev") &&!document.getElementById("pane-ev").hidden;
  var bar = document.getElementById(onEv? "bulkBarE" : "bulkBar"), other = document.getElementById(onEv? "bulkBar" : "bulkBarE"); if(!bar) return;
  if(other){ other.hidden = true; other.innerHTML = ""; }
  var valid = {}; openAll().items.forEach(function(h){ valid[itemId(h)] = 1; });
  Object.keys(bulkSel).forEach(function(k){ if(!valid[k]) delete bulkSel[k]; });
  var n = Object.keys(bulkSel).length;
  if(!n){ bar.hidden = true; bar.innerHTML = ""; bar._h = ""; bkQdSel = ""; bkMvSel = ""; return; }
  bar.hidden = false;
  var ym = year+"-"+pad2(month);
  var html = '<details class="bulk-details"><summary>선택 '+n+'곡 · 일괄 작업</summary><div class="bulk-details-body"><div class="bk1"><button type="button" onclick="bulkAll()">보이는 곡 모두 선택</button> <button type="button" onclick="bulkClear()">선택 해제</button></div>'
    + '<div class="bk2"><span>검열</span><button type="button" onclick="bulkCensor(\'ok\')">✓</button><button type="button" onclick="bulkCensor(\'tri\')">△</button><button type="button" onclick="bulkCensor(\'x\')">✕</button><button type="button" onclick="bulkCensor(\'\')">해제</button>'
    + '<span>재생</span><button type="button" onclick="bulkPlay(\'o\')">○</button><button type="button" onclick="bulkPlay(\'x\')">✕</button><button type="button" onclick="bulkPlay(\'\')">해제</button>'
    + '<span>구분</span><button type="button" onclick="bulkKind(true)">신청곡</button><button type="button" onclick="bulkKind(false)">선곡</button></div>'
    + '<div class="bk2"><span>방송 대기열</span><input type="date" id="bkQd" value="'+esc(bkQdSel||qDate)+'" oninput="bkQdSel=this.value" aria-label="방송 날짜"><button type="button" onclick="bulkQueue()">추가</button>'
    + '<span>월 이동</span><input type="month" id="bkMv" value="'+esc(bkMvSel||ym)+'" oninput="bkMvSel=this.value" aria-label="이동할 달"><button type="button" onclick="bulkMove()">이동</button>'
    + '<button type="button" onclick="bulkCopy(this)">곡명·아티스트 복사</button><button type="button" onclick="bulkExport()">엑셀로 내보내기</button></div></div></details>';
  if(bar._h!==html){ bar.innerHTML = html; bar._h = html; }   // 내용이 같으면 다시 그리지 않음 (입력 중이던 칸 유지)
}
function bulkHolders(){ var A = openAll(), out = []; A.items.forEach(function(h){ if(bulkSel[itemId(h)]) out.push(h); }); return {A:A, hs:out}; }
function bulkDone(msg){ render(); renderE(); renderR(); note(msg); }
function bulkCensor(v){
  var r = bulkHolders(), A = r.A, seen = {}, n = 0, skip = 0;
  r.hs.forEach(function(h){
    var k = mk(h.it.title, h.it.artist); if(seen[k]) return; seen[k] = 1;
    if((v==="x" || v==="") && A.holders(k).some(function(x){ return x.it.play==="o"; })){ skip++; return; }   // 재생 완료 곡은 확인창 없이 건드리지 않음
    var res = commitResult(A, h.it.title, h.it.artist, v, false, itemId(h)); if(res && res.ok) n++; else skip++;
  });
  A.flush(); saveR(); saveHist(); undoSnap = null; try{ hideUndoBar(); }catch(e){}
  bulkDone("검열 결과를 "+(v? SYM[v]+"로" : "해제로")+" 바꾼 곡 "+n+"곡"+(skip? " (재생 완료 등으로 건너뛴 곡 "+skip+"곡)" : "")+".");
  try{ if(typeof auditLog==="function" && n>0) auditLog("일괄 수정", "검열 결과 → "+(v? LABEL[v] : "해제")+" ("+n+"곡)"); }catch(e){}
}
function bulkPlay(v){
  var r = bulkHolders(), n = 0, skip = 0, now = Date.now();
  r.hs.forEach(function(h){
    var c = itCen(h);
    if(c==="x" || (v==="o" && c!=="ok" && c!=="tri")){ skip++; return; }
    if((h.it.play||"")===v){ return; }
    h.it.play = v; if(v==="o") h.it.playedAt = now; else delete h.it.playedAt; h.file.dirty = true; n++;
    histAdd(h.it.title, h.it.artist, v==="o"? "재생 완료 처리 (일괄)" : v==="x"? "재생 안 함으로 변경 (일괄)" : "재생 상태 해제 (일괄)");
  });
  r.A.flush(); saveHist();
  bulkDone("재생 상태를 바꾼 곡 "+n+"곡"+(skip? " (검열 결과가 없거나 ✕라서 건너뛴 곡 "+skip+"곡)" : "")+".");
  try{ if(typeof auditLog==="function" && n>0) auditLog("일괄 수정", "재생 상태 → "+(v==="o"?"재생 완료":v==="x"?"재생 안 함":"해제")+" ("+n+"곡)"); }catch(e){}
}
function bulkKind(req){
  var r = bulkHolders(), n = 0;
  r.hs.forEach(function(h){ if(h.it.requested!==req){ h.it.requested = req; h.file.dirty = true; n++; } });
  r.A.flush(); bulkDone("구분을 ‘"+(req?"신청곡":"선곡")+"’으로 바꾼 곡 "+n+"곡.");
}
function bulkQueue(){
  var d = document.getElementById("bkQd").value || qDate, r = bulkHolders(), rows = [], skip = 0;
  r.hs.forEach(function(h){ if(itCen(h)==="x"){ skip++; return; } rows.push({ref:itemId(h), title:h.it.title, artist:h.it.artist}); });
  var n = qAdd(d, rows); qDate = d;
  render(); note(d.slice(5).replace("-","/")+" 방송 대기열에 "+n+"곡 추가 완료."+(rows.length-n? " (이미 대기열에 있는 곡 "+(rows.length-n)+"곡)" : "")+(skip? " (검열 불가 "+skip+"곡 제외)" : ""));
}
function bulkMove(){
  var v = document.getElementById("bkMv").value, m = String(v).match(/^(\d{4})-(\d{2})$/); if(!m) return;
  var y = parseInt(m[1],10), mo = parseInt(m[2],10), r = bulkHolders(), A = r.A, isCur = (y===year && mo===month), tkey = skey(y, mo);
  var tgt = isCur? songs : loadKey(tkey), n = 0, skip = 0;
  r.hs.forEach(function(h){
    if(h.ent || h.file.kind!=="songs"){ skip++; return; }
    if(h.file.key===tkey) return;
    var i = h.file.data.indexOf(h.it); if(i<0) return;
    h.file.data.splice(i,1); h.file.dirty = true; tgt.push(h.it); n++;
    histAdd(h.it.title, h.it.artist, y+"년 "+mo+"월로 이동");
  });
  A.flush(); if(isCur) save(); else{ try{ store.setItem(tkey, JSON.stringify(tgt)); }catch(e){ console.warn("저장 실패", e); } }
  saveHist();
  bkMvSel = ""; bulkDone(y+"년 "+mo+"월로 옮긴 곡 "+n+"곡"+(skip? " (이벤트 신청은 옮길 수 없어 건너뜀 "+skip+"곡)" : "")+".");
}
function bulkCopy(btn){
  var r = bulkHolders(); if(!r.hs.length) return;
  copyTxt(r.hs.map(function(h){ return h.it.title + (h.it.artist? " - "+h.it.artist : ""); }).join("\n"), btn);
}
function bulkExport(){
  var r = bulkHolders(); if(!r.hs.length) return;
  var rows = [["곡명","아티스트명","구분","신청 시간","검열","재생","재생 완료 시각","검열 사유","이벤트","반","신청자"]];
  r.hs.forEach(function(h){
    var it = h.it, c = itCen(h);
    rows.push([it.title, it.artist||"", it.requested===false?"선곡":"신청곡", it.reqTime||"", c?SYM[c]:"", it.play==="o"?"○":it.play==="x"?"✕":"", it.playedAt?fmtTime(it.playedAt):"", whyOf(it.title,it.artist), h.ev?h.ev.name:"", h.ent?(it.cls||""):"", h.ent?(it.name||""):""]);
  });
  var wb = XLSX.utils.book_new(), ws = XLSX.utils.aoa_to_sheet(rows); ws["!cols"] = [{wch:28},{wch:20},{wch:8},{wch:9},{wch:6},{wch:6},{wch:20},{wch:30},{wch:16},{wch:8},{wch:10}];
  XLSX.utils.book_append_sheet(wb, ws, "선택한 곡");
  var buf = XLSX.write(wb, {type:"array", bookType:"xlsx"}), bl = new Blob([buf], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  var d = new Date(), a = document.createElement("a"); a.href = URL.createObjectURL(bl); a.download = "선택한곡_"+d.getFullYear()+pad2(d.getMonth()+1)+pad2(d.getDate())+".xlsx";
  document.body.appendChild(a); a.click(); setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 500);
  note("선택한 곡 "+r.hs.length+"곡을 엑셀 파일로 저장 완료.");
}

/* ---- 방송 편성 ---- */
function qEntries(d){ return bcQ.filter(function(e){ return e.d===d; }).sort(function(a,b){ return (a.o||0)-(b.o||0); }); }
function qRenum(d){ qEntries(d).forEach(function(e,i){ e.o = i+1; }); }
function qAdd(d, rows){
  var ex = {}, n = 0; bcQ.forEach(function(e){ if(!e.done) ex[e.ref] = 1; });
  var last = qEntries(d).length;
  rows.forEach(function(r){
    if(ex[r.ref]) return; ex[r.ref] = 1;
    var prev = bcQ.filter(function(e){ return e.sec>0 && mk(e.title,e.artist)===mk(r.title,r.artist); }).pop();   // 같은 곡의 지난 재생 시간을 이어받음
    bcQ.push({id:uid(), d:d, o:++last, sec:(prev?prev.sec:0), ref:r.ref, title:r.title, artist:r.artist||"", done:false}); n++;
    histAdd(r.title, r.artist, "방송 대기열에 추가 ("+d+")");
  });
  if(n){ saveQ(); saveHist(); } return n;
}
function qMsg(t, bad){ var m = document.getElementById("qmsg"); if(m){ m.style.color = bad? "var(--bad)" : ""; m.textContent = t || ""; } }
function qSetDate(d){ if(!/^\d{4}-\d{2}-\d{2}$/.test(d)) return; qDate = d; qMsg(""); renderQ(); }
function qSetDur(id, v){
  var e = bcQ.find(function(x){return x.id===id}); if(!e) return; var s = parseMS(v);
  if(s<0){ qMsg("재생 시간은 ‘3:20’ 또는 ‘3분 20초’처럼 입력 필요.", true); renderQ(); return; }
  e.sec = s; saveQ(); qMsg(""); renderQ();
}
function qMove(id, dir){
  var e = bcQ.find(function(x){return x.id===id}); if(!e) return; var l = qEntries(e.d), i = l.indexOf(e), j = i+dir;
  if(j<0 || j>=l.length) return; l.splice(i,1); l.splice(j,0,e); l.forEach(function(x,k){ x.o = k+1; }); saveQ(); renderQ();
}
function qMoveTo(srcId, dstId){
  var s = bcQ.find(function(x){return x.id===srcId}), t = bcQ.find(function(x){return x.id===dstId}); if(!s ||!t || s===t || s.d!==t.d) return;
  var l = qEntries(s.d), si = l.indexOf(s), ti = l.indexOf(t); l.splice(si,1); l.splice(ti,0,s); l.forEach(function(x,k){ x.o = k+1; }); saveQ(); renderQ();
}
function qRemove(id){
  var e = bcQ.find(function(x){return x.id===id}); if(!e) return; bcQ.splice(bcQ.indexOf(e),1); qRenum(e.d);
  histAdd(e.title, e.artist, "방송 대기열에서 제외 ("+e.d+")"); saveQ(); saveHist(); render(); renderQ();
}
function qDone(id, confirmed, applyAll){
  var e = bcQ.find(function(x){return x.id===id}); if(!e) return false;
  var A = openAll(), h = findHolder(A, e.ref, e.title, e.artist), hs = h ? A.holders(mk(h.it.title, h.it.artist)) : [];
  var targets = applyAll===false? (h?[h]:[]) : hs, qBefore = {}; targets.forEach(function(x){ qBefore[x.it.id]={play:x.it.play||"",pAt:x.it.playedAt}; });
  if(e.done){
    targets.forEach(function(x){
      if(x.it.play==="o"){ x.it.play = ""; delete x.it.playedAt; x.file.dirty = true; }
    });
    if(hs.length) A.flush();
    e.done = false; histAdd(e.title, e.artist, "방송 완료 취소 (편성 "+e.d+")");
  }else{
    if(!h){ qMsg("삭제된 곡. 대기열에서 제외필요.", true); return false; }
    var c = itCen(h); if(c!=="ok" && c!=="tri"){ qMsg("검열 결과(✓ △)가 있는 곡만 방송 완료로 처리가능.", true); return false; }
    if(!confirmed && hs.length>1){
      appConfirm("같은 곡으로 등록된 신청곡·이벤트 "+hs.length+"건이 있습니다. 어디까지 재생 완료로 표시할까요?", function(){ qDone(id, true, true); }, function(){ qDone(id, true, false); }, {yes:"모두 완료", no:"이 편성만 완료"});
      return false;
    }
    var playedAt = Date.now();
    targets.forEach(function(x){
      if(x.it.play!=="o"){ x.it.play = "o"; x.it.playedAt = playedAt; x.file.dirty = true; }
    });
    A.flush();
    e.done = true; histAdd(e.title, e.artist, "방송 완료 처리 (편성 "+e.d+")");
  }
  undoSnap = null;
  qUndoSnap={qid:id, done:!e.done, key:h?mk(h.it.title,h.it.artist):mk(e.title,e.artist), items:qBefore};
  saveQ(); saveHist(); qMsg(""); render(); renderE(); renderQ(); showUndoBar(e.done? "방송 완료 처리 완료 · 되돌리기 가능" : "방송 완료 취소 완료 · 되돌리기 가능"); return true;
}
function qCopy(){
  var l = qEntries(qDate); if(!l.length){ qMsg("복사할 편성이 없음.", true); return; }
  var dd = qDate.split("-"), tot = 0, out = [parseInt(dd[1],10)+"월 "+parseInt(dd[2],10)+"일 방송"]; var du0 = dutyText(qDate); if(du0) out.push("당번: "+du0);
  l.forEach(function(e,i){out.push((i+1)+". "+e.title+(e.artist?" - "+e.artist:""));});
  copyTxt(out.join("\n")); qMsg("편성표 복사 완료.");
}
function qPreflight(){
  var l=qEntries(qDate), A=openAll(), bad=[], noLink=[];
  l.forEach(function(e){ var inf=qHolderInfo(A,e), links=fuSongLinks(e.title,e.artist); if(!inf.h || (inf.c!=="ok"&&inf.c!=="tri")) bad.push(e.title); if(!links.length) noLink.push(e.title); });
  var msg="방송 전 점검\n\n방송 가능: "+(l.length-bad.length)+"곡\n검열 확인 필요: "+bad.length+"곡\n곡 링크 없음: "+noLink.length+"곡";
  if(bad.length) msg+="\n\n검열 확인 필요\n- "+bad.slice(0,8).join("\n- ");
  appConfirm(msg, function(){} , function(){} , {ok:"닫기",cancel:"닫기"});
}
function qHolderInfo(A, e){
  var h = findHolder(A, e.ref, e.title, e.artist); if(!h) return {h:null};
  var c = itCen(h), who = h.ent ? ((h.it.cls ? h.it.cls+(/반$/.test(h.it.cls)?"":"반") : "")+(h.it.cls&&h.it.name?" · ":"")+(h.it.name||"")) : (h.it.requested===false ? "선곡" : "신청곡");
  return {h:h, c:c, who:who, ev:h.ev? h.ev.name : ""};
}
function qSync(A){   // 신청곡 목록에서 재생(○)을 바꿨으면 편성표의 완료 표시도 맞춤 (항목 번호로 찾은 것만)
  var ch = false;
  bcQ.forEach(function(e){ var h = A.items.find(function(x){ return itemId(x)===e.ref; }); if(!h) return; var p = h.it.play==="o"; if(p!==!!e.done){ e.done = p; ch = true; } });
  if(ch) saveQ();
}
function renderQ(){
  var box = document.getElementById("qList"); if(!box) return;
  var di = document.getElementById("qDate"); if(di && di.value!==qDate) di.value = qDate;
  var A = openAll(); qSync(A); var l = qEntries(qDate), tot = 0, rest = 0, nd = 0, lrcFilled = false;
  l.forEach(function(e){
    if(!(e.sec > 0)){
      try{
        var lk = (typeof lyricKey==="function")? lyricKey(e.title, e.artist) : "";
        var li = (lk && typeof lrcState!=="undefined" && lrcState.items)? lrcState.items[lk] : null;
        if(li && li.duration > 0){ e.sec = Math.round(li.duration); lrcFilled = true; }
      }catch(z){}
    }
    tot += e.sec||0; if(e.done) nd++; else rest += e.sec||0;
  });
  if(lrcFilled) saveQ();
  document.getElementById("qsum").textContent = l.length
    ? "편성 "+l.length+"곡 · 방송 완료 "+nd+"곡 · 남은 곡 "+(l.length-nd)+"곡"+(tot? " · 총 "+fmtDur(tot)+" (남은 "+fmtDur(rest)+")" : "")
    : "이 날짜에 편성된 곡이 없음. 아래에서 곡을 골라 대기열에 추가.";
  box.innerHTML = l.map(function(e,i){
    var inf = qHolderInfo(A, e), c = inf.c || "", meta = [];
    if(inf.h){ meta.push(c? '검열 '+SYM[c]+' '+LABEL[c] : '미검열'); if(inf.ev) meta.push(inf.ev); if(inf.who) meta.push(inf.who); } else meta.push("삭제된 곡");
    var w = whyOf(e.title, e.artist), nf = 0;
    try{ nf = fuSongLinks(e.title, e.artist).length; }catch(z){}
    var durVal = e.sec? fmtDur(e.sec) : "";
    return '<li class="qrow'+(c?' s-'+c:'')+(e.done?' played':'')+'" data-q="'+e.id+'">'
      + '<span class="qno" draggable="true" title="끌어서 순서 바꾸기">'+(i+1)+'</span>'
      + '<div><div class="name">'+titleHtml(e.title,e.artist)+(e.done?'<span class="tag dup">방송 완료</span>':'')+'</div>'+(e.artist?'<div class="artist">'+esc(e.artist)+'</div>':'')+'<div class="ptime">'+esc(meta.join(" · "))+'</div>'+(w?'<div class="why">사유: '+esc(w)+'</div>':'')+linksHtml(e.title, e.artist)+'</div>'
      + '<div class="qdurl"><input type="text" class="qdur" value="'+esc(durVal)+'" placeholder="3:20" aria-label="재생 시간" title="재생 시간 (예: 3:20 · LRCLIB 자동 입력)" onchange="qSetDur(\''+esc(e.id)+'\',this.value)"></div>'
      + '<div class="qbtns"><button type="button" onclick="fuPickSongLinkDlg(\''+esc(e.id)+'\')" title="보관함 파일 연결">'+(nf?'파일('+nf+')':'파일')+'</button><button type="button" onclick="qMove(\''+e.id+'\',-1)" aria-label="위로"'+(i===0?' disabled':'')+'>▲</button><button type="button" onclick="qMove(\''+e.id+'\',1)" aria-label="아래로"'+(i===l.length-1?' disabled':'')+'>▼</button>'
      + '<button type="button" class="pick" onclick="qDone(\''+e.id+'\')">'+(e.done?'완료 취소':'방송 완료')+'</button><button type="button" onclick="qRemove(\''+e.id+'\')">제외</button></div></li>';
  }).join("");
  try{ renderQFilesBar(); renderQChecklist(); }catch(z){}
  renderQCand(A);
}
function qSetStrict(on){ document.getElementById("qStrict").value = on?"strict":"all"; renderQCand(); }
function renderQCand(A){
  var box = document.getElementById("qCand"); if(!box) return; A = A && A.items? A : openAll();
  var strict = document.getElementById("qStrict").value==="strict", q = nz(qCandQ).trim().toLowerCase(), queued = {};
  bcQ.forEach(function(e){ if(!e.done) queued[e.ref] = 1; });
  var seen = {}, rows = [];
  A.items.forEach(function(h){
    var c = itCen(h), id = itemId(h);
    if(!(c==="ok" || (!strict && c==="tri"))) return;
    if(h.it.play==="o" || h.it.play==="x" || queued[id]) return;
    if(q && nz(h.it.title).toLowerCase().indexOf(q)<0 && nz(h.it.artist).toLowerCase().indexOf(q)<0) return;
    rows.push({h:h, id:id, c:c});
  });
  rows = rows.slice(0, 300);
  box.innerHTML = rows.length? rows.map(function(r){
    var it = r.h.it, who = r.h.ent ? ((it.cls?it.cls+(/반$/.test(it.cls)?"":"반"):"")+(it.cls&&it.name?" · ":"")+(it.name||"")) : "";
    return '<li class="s-'+r.c+'"><label class="qcl"><input type="checkbox" class="qcchk" data-ref="'+esc(r.id)+'" data-t="'+esc(it.title)+'" data-a="'+esc(it.artist||"")+'"> <span><b>'+SYM[r.c]+'</b> '+esc(it.title)+(it.artist?' <span class="artist">'+esc(it.artist)+'</span>':'')+(who?' <span class="tag">'+esc(who)+'</span>':'')+'</span></label></li>';
  }).join("") : '<li class="empty">추가할 수 있는 곡이 없음. (검열 통과 · 재생 전 · 대기열에 없는 곡)</li>';
}
function qAddSel(){
  var rows = []; document.querySelectorAll("#qCand .qcchk:checked").forEach(function(c){ rows.push({ref:c.getAttribute("data-ref"), title:c.getAttribute("data-t"), artist:c.getAttribute("data-a")}); });
  if(!rows.length){ qMsg("추가할 곡을 먼저 체크필요.", true); return; }
  var n = qAdd(qDate, rows); qMsg(n+"곡을 대기열에 추가 완료."); render(); renderQ();
}
function initQDrag(){
  var ul = document.getElementById("qList"), dragId = ""; if(!ul || ul._drag) return; ul._drag = true;
  function li(e){ return e.target && e.target.closest? e.target.closest("li[data-q]") : null; }
  ul.addEventListener("dragstart", function(e){ var x = li(e); if(!x) return; dragId = x.getAttribute("data-q"); try{ e.dataTransfer.setData("text/plain", dragId); e.dataTransfer.effectAllowed = "move"; if(e.dataTransfer.setDragImage) e.dataTransfer.setDragImage(x, 10, 10); }catch(z){} x.classList.add("dragging"); });
  ul.addEventListener("dragend", function(){ dragId = ""; ul.querySelectorAll(".dragging,.dropat").forEach(function(x){ x.classList.remove("dragging","dropat"); }); });
  ul.addEventListener("dragover", function(e){ if(!dragId) return; e.preventDefault(); ul.querySelectorAll(".dropat").forEach(function(x){ x.classList.remove("dropat"); }); var x = li(e); if(x) x.classList.add("dropat"); });
  ul.addEventListener("drop", function(e){ if(!dragId) return; e.preventDefault(); var x = li(e); if(x) qMoveTo(dragId, x.getAttribute("data-q")); dragId = ""; });
}

/* ---- 방송 모드 ---- */
function onairOpen(){
  var l = qEntries(qDate); if(!l.length){ qMsg("편성된 곡이 없음. 먼저 곡을 대기열에 추가 필요.", true); return; }
  var i = l.findIndex(function(e){ return!e.done; }); onairIdx = i<0? 0 : i;
  xdlg("onairDlg", ""); var dlg = document.getElementById("onairDlg"); dlg.className = "onair";
  if(!dlg._otBound){ dlg._otBound = true; dlg.addEventListener("close", function(){ try{ otStopTicker(); }catch(e){} }); }
  onairRender(); openD("onairDlg");
  try{ otStartTicker(); }catch(e){}
}
function onairRefresh(){ var d = document.getElementById("onairDlg"); if(d && d.open) onairRender(); }
function onairRender(){
  var d = document.getElementById("onairDlg"), A = openAll(); qSync(A); var l = qEntries(qDate);
  if(!l.length){ closeD("onairDlg"); return; }
  onairIdx = Math.max(0, Math.min(onairIdx, l.length-1));
  var cur = l[onairIdx], nxt = l[onairIdx+1], inf = qHolderInfo(A, cur), c = inf.c || "", all = l.every(function(e){ return e.done; });
  d.innerHTML = '<div class="dwrap onwrap"><div class="onhead"><span>'+esc(qDate.slice(5).replace("-","/"))+' 방송 · '+(onairIdx+1)+' / '+l.length+'</span><button type="button" onclick="closeD(\'onairDlg\')">닫기</button></div>'
    + '<div id="onTimerSlot"></div>'
    + (all? '<p class="onall">오늘 편성한 곡을 모두 방송완료.</p>' : '')
    + '<div class="onlabel">지금 방송할 곡'+(cur.done?' <span class="tag dup">방송 완료</span>':'')+'</div>'
    + '<div class="ontitle">'+esc(cur.title)+'</div>'+(cur.artist?'<div class="onartist">'+esc(cur.artist)+'</div>':'')
    + '<div class="onmeta"><span class="onbadge'+(c?' b-'+c:'')+'">'+(c?SYM[c]+' '+LABEL[c]:'미검열')+'</span>'+(inf.who?'<span>신청: '+esc((inf.ev?inf.ev+' · ':'')+inf.who)+'</span>':'')+(cur.sec?'<span>'+esc(fmtDur(cur.sec))+'</span>':'')+'</div>'
    + (whyOf(cur.title,cur.artist)? '<div class="why onwhy">사유: '+esc(whyOf(cur.title,cur.artist))+'</div>' : '')
    + (inf.h && inf.h.it.story? '<div class="why onwhy">사연: '+esc(inf.h.it.story)+'</div>' : '')
    + (inf.h && inf.h.it.memo? '<div class="why onwhy">메모: '+esc(inf.h.it.memo)+'</div>' : '')
    + linksHtml(cur.title, cur.artist)
    + (typeof onairFilesHtml==="function"? onairFilesHtml(qDate) : '')
    + '<div class="onnext">'+(nxt? '다음 곡: <b>'+esc(nxt.title)+'</b>'+(nxt.artist?' - '+esc(nxt.artist):'') : '마지막 곡')+'</div>'
    + '<div class="onbtns"><button type="button" onclick="onairGo(-1)"'+(onairIdx===0?' disabled':'')+'>◀ 이전 곡</button>'
    + '<button type="button" class="pick onbig" onclick="onairDone()">'+(cur.done?'완료 취소':'방송 완료')+'</button>'
    + '<button type="button" onclick="onairGo(1)"'+(!nxt?' disabled':'')+'>다음 곡으로 ▶</button></div><p class="msg" id="onmsg"></p></div>';
  try{ otRender(); }catch(e){}
}
function onairGo(dir){ onairIdx += dir; onairRender(); }
function onairDone(){
  var l = qEntries(qDate), cur = l[onairIdx]; if(!cur) return; var wasDone = cur.done;
  if(!qDone(cur.id)){ var m = document.getElementById("onmsg"); if(m){ m.style.color = "var(--bad)"; m.textContent = document.getElementById("qmsg").textContent; } return; }
  if(!wasDone && onairIdx < l.length-1) onairIdx++;
  onairRender(); if(qUndoSnap) showUndoBar(wasDone? "방송 완료 취소 완료 · 되돌리기 가능" : "방송 완료 처리 완료 · 되돌리기 가능");
}
document.addEventListener("keydown", function(e){
  var d=document.getElementById("onairDlg");
  if(!d || !d.open || (e.target && e.target.closest && e.target.closest("input,textarea,select"))) return;
  if(e.key===" "){ e.preventDefault(); otToggleRun(); }
  else if(e.key==="Enter"){ e.preventDefault(); onairDone(); }
  else if(e.key==="ArrowLeft" || e.key==="ArrowUp"){ e.preventDefault(); onairGo(-1); }
  else if(e.key==="ArrowRight" || e.key==="ArrowDown"){ e.preventDefault(); onairGo(1); }
}, true);

/* ---- 대시보드 ---- */
function dashStats(all){
  var st = {total:all.length, cen:0, unc:0, played:0, wait:0, skip:0, ok:0, tri:0, x:0};
  all.forEach(function(s){
    if(s.censor){ st.cen++; st[s.censor]++; } else st.unc++;
    if(s.play==="o") st.played++; else if(s.play==="x") st.skip++; else if(s.censor==="ok" || s.censor==="tri") st.wait++;
  });
  return st;
}
function updDashMini(){
  var box = document.getElementById("dashMini"); if(!box) return; var st = dashStats(allSongs());
  box.innerHTML = [["신청곡",st.total],["검열 완료",st.cen],["미검열",st.unc],["방송 완료",st.played],["방송 대기",st.wait]].map(function(x){ return '<div class="dm"><b>'+x[1]+'</b><span>'+x[0]+'</span></div>'; }).join("");
}
function dBar(label, n, max, cls){ return '<div class="dbar"><span class="dl">'+label+'</span><span class="dtrack"><i class="'+(cls||"")+'" style="width:'+(max?Math.round(n/max*100):0)+'%"></i></span><span class="dn">'+n+'</span></div>'; }
function broadcastStatsHtml(){
  var song={}, weekday=[0,0,0,0,0,0,0], byDay=Array.from({length:7},function(){return {}; }), total=0, played={}, A=openAll();
  A.items.forEach(function(h){ var it=h.it; if(it.playedAt){ var k=mk(it.title,it.artist), eventKey=k+"|"+it.playedAt; if(played[eventKey]) return; played[eventKey]=1; if(!song[k]) song[k]={t:it.title,a:it.artist,n:0}; song[k].n++; total++; var day=new Date(it.playedAt).getDay(); weekday[day]++; if(!byDay[day][k]) byDay[day][k]={t:it.title,a:it.artist,n:0}; byDay[day][k].n++; } });
  var top=Object.keys(song).map(function(k){return song[k];}).sort(function(a,b){return b.n-a.n;}).slice(0,7), max=top.length?top[0].n:1;
  var days=["일","월","화","수","목","금","토"], dmax=Math.max.apply(null,weekday.concat([1]));
  var popular=byDay.map(function(map,i){ var rows=Object.keys(map).map(function(k){return map[k];}).sort(function(a,b){return b.n-a.n||a.t.localeCompare(b.t,"ko");}).slice(0,3), m=rows.length?rows[0].n:1; return rows.length?rows.map(function(x,j){return dBar(days[i]+"요일 "+(j+1)+"위 · "+esc(x.t)+(x.a?" - "+esc(x.a):""),x.n,m);}).join(""):dBar(days[i]+"요일 · 방송 기록 없음",0,1); }).join("");
  return '<div class="dcard"><h3>실제 방송 통계</h3><p class="hint">기록된 재생 완료 기준 총 '+total+'회</p>'+(top.length?top.map(function(x,i){return dBar((i+1)+". "+esc(x.t)+(x.a?" - "+esc(x.a):""),x.n,max);}).join(""): '<p class="hint">방송 완료 기록이 없음.</p>')+'<h4>요일별 방송 곡 수</h4>'+weekday.map(function(n,i){return dBar(days[i]+"요일",n,dmax);}).join("")+'<h4>요일별 인기 곡 (TOP 3)</h4>'+popular+'</div>';
}
function renderDash(){
  var box = document.getElementById("dashBox"); if(!box) return;
  var all = allSongs(), st = dashStats(all);
  document.getElementById("dashTitle").textContent = year+"년 "+month+"월";
  var groups = {}; all.forEach(function(s){
    var k = mk(s.title, s.artist);
    var g = (groups[k] = groups[k] || {t:s.title, a:s.artist, n:0, c:s.censor||""});
    g.n++; if(s.censor) g.c = s.censor;
  });
  var gl = Object.keys(groups).map(function(k){ return groups[k]; }).sort(function(a,b){ return b.n-a.n; });
  var dups = gl.filter(function(g){ return g.n>=2; });
  var artMap = {}; all.forEach(function(s){ var a = String(s.artist||"").trim(); if(!a) return; artMap[a] = (artMap[a]||0)+1; });
  var arts = Object.keys(artMap).map(function(k){ return [k, artMap[k]]; }).sort(function(a,b){ return b[1]-a[1]; }).slice(0,7);
  var reqMap = {}; all.forEach(function(s){
    var p = String(s.person || s.name || s.requester || "").trim(); if(!p) return;
    var key = p + (s.cls ? " ("+String(s.cls).trim().replace(/반$/,"")+"반)" : "");
    reqMap[key] = (reqMap[key]||0)+1;
  });
  var reqs = Object.keys(reqMap).map(function(k){ return [k, reqMap[k]]; }).sort(function(a,b){ return b[1]-a[1]; }).slice(0,7);
  var cls = {}; all.forEach(function(s){ if(s.fromEvent && s.cls){ var c = String(s.cls).trim().replace(/반$/,"")+"반"; cls[c] = (cls[c]||0)+1; } });
  var cl = Object.keys(cls).map(function(k){ return [k, cls[k]]; }).sort(function(a,b){ return b[1]-a[1]; }).slice(0,7);
  var mon = [], monCen = [], mmax = 0;
  for(var m=1;m<=12;m++){
    var arr = (m===month)? songs : loadKey(skey(year,m));
    var n = arr.length, ok=0, tri=0, x=0, u=0;
    arr.forEach(function(s){ if(s.censor==="ok") ok++; else if(s.censor==="tri") tri++; else if(s.censor==="x") x++; else u++; });
    mon.push(n); monCen.push({n:n, ok:ok, tri:tri, x:x, u:u}); if(n>mmax) mmax = n;
  }
  var xfL = {}; lyricDB.forEach(function(x){ if(x && x.text) xfL[mk(x.title,x.artist)] = 1; });
  var nolyr = gl.filter(function(g){ return!xfL[mk(g.t,g.a)]; }).length;
  var cmax = Math.max(st.ok, st.tri, st.x, 1);
  var topList = gl.slice(0,7);
  box.innerHTML = '<div class="dgrid">'
    + [["신청곡",st.total],["검열 완료",st.cen],["미검열",st.unc],["방송 완료",st.played],["방송 대기",st.wait],["방송 안 함",st.skip]].map(function(x){ return '<div class="dm big"><b>'+x[1]+'</b><span>'+x[0]+'</span></div>'; }).join("")+'</div>'
    + '<div class="dcard"><h3>검열 결과 비율</h3>'+dBar("✓ 통과",st.ok,cmax,"c-ok")+dBar("△ 주의",st.tri,cmax,"c-tri")+dBar("✕ 불가",st.x,cmax,"c-x")
    + '<p class="hint">검열한 '+st.cen+'곡 중 ✓ '+(st.cen?Math.round(st.ok/st.cen*100):0)+'% · △ '+(st.cen?Math.round(st.tri/st.cen*100):0)+'% · ✕ '+(st.cen?Math.round(st.x/st.cen*100):0)+'%</p></div>'
    + '<div class="dcard"><h3>가장 많이 신청된 곡 (중복 '+dups.length+'곡)</h3>'+(dups.length? dups.slice(0,8).map(function(g,i){ return dBar((i+1)+". "+esc(g.t)+(g.a?" - "+esc(g.a):"")+(g.c?" "+SYM[g.c]:""), g.n, dups[0].n, g.c?"c-"+g.c:""); }).join("") : (topList.length? '<p class="hint">이 달에 2번 이상 중복 신청된 곡이 없음.</p>' : '<p class="hint">신청곡이 없음.</p>'))+'</div>'
    + broadcastStatsHtml()
    + '<div class="dcard"><h3>인기 가수 TOP 7</h3>'+(arts.length? arts.map(function(x,i){ return dBar((i+1)+". "+esc(x[0]), x[1], arts[0][1]); }).join("") : '<p class="hint">가수 정보가 있는 신청곡이 없음.</p>')+'</div>'
    + '<div class="dcard"><h3>신청자별 누적 횟수 TOP 7</h3>'+(reqs.length? reqs.map(function(x,i){ return dBar((i+1)+". "+esc(x[0]), x[1], reqs[0][1]); }).join("") : '<p class="hint">이 달에 신청자 이름이 적힌 곡이 없음.</p>')+'</div>'
    + '<div class="dcard"><h3>가장 많이 신청한 반 (이벤트)</h3>'+(cl.length? cl.map(function(x){ return dBar(esc(x[0]), x[1], cl[0][1]); }).join("") : '<p class="hint">이 달에 반 정보가 있는 이벤트 신청이 없음.</p>')+'</div>'
    + '<div class="dcard"><h3>'+year+'년 월별 신청곡 수 <span class="hint">(신청곡 목록 기준, 이벤트 제외)</span></h3>'+mon.map(function(n,i){ return dBar((i+1)+"월", n, mmax, i+1===month?"cur":""); }).join("")+'</div>'
    + '<div class="dcard"><h3>'+year+'년 월별 검열 통과·주의·불가 비율 추이</h3><div class="mstack-wrap">'
    + monCen.map(function(mc,i){
        var tot = mc.n, okP = tot? (mc.ok/tot*100) : 0, triP = tot? (mc.tri/tot*100) : 0, xP = tot? (mc.x/tot*100) : 0, uP = tot? (mc.u/tot*100) : 0;
        var summary = tot? (mc.ok+"·"+mc.tri+"·"+mc.x+" ("+tot+")") : "0";
        return '<div class="mstack-row"><span'+(i+1===month?' style="font-weight:700;color:var(--acc)"':'')+'>'+(i+1)+'월</span>'
          + '<div class="mstack-track" title="✓ '+mc.ok+' / △ '+mc.tri+' / ✕ '+mc.x+' / 미검열 '+mc.u+'">'
          + (okP?'<i class="c-ok" style="width:'+okP.toFixed(1)+'%"></i>':'')
          + (triP?'<i class="c-tri" style="width:'+triP.toFixed(1)+'%"></i>':'')
          + (xP?'<i class="c-x" style="width:'+xP.toFixed(1)+'%"></i>':'')
          + (uP?'<i class="c-u" style="width:'+uP.toFixed(1)+'%"></i>':'')
          + '</div><span class="stbreak-sz">'+summary+'</span></div>';
      }).join("")
    + '</div><div class="mstack-leg"><span><i style="background:var(--ok)"></i>✓ 통과</span><span><i style="background:#d97706"></i>△ 주의</span><span><i style="background:var(--bad)"></i>✕ 불가</span><span><i style="background:color-mix(in srgb,var(--sub) 40%,transparent)"></i>미검열</span></div></div>'
    + '<div class="dcard"><h3>가사</h3><p>가사가 등록되지 않은 곡 <b>'+nolyr+'</b>곡 <span class="hint">(서로 다른 곡 '+gl.length+'곡 중)</span></p></div>';
}

function xfBuild(){
  xfCnt = {}; allSongs().forEach(function(s){ var k = mk(s.title, s.artist); xfCnt[k] = (xfCnt[k]||0)+1; });
  xfLy = {}; lyricDB.forEach(function(x){ if(x && x.text) xfLy[mk(x.title,x.artist)] = 1; });
  qRefMap = {}; bcQ.forEach(function(e){ if(!e.done) qRefMap[e.ref] = e.d; });
}
/* ---- 곡명 자동 정리 (신청곡 등록 폼) ---- */
function tidyStr(v){ return String(v==null ? "" : v).replace(/[\u3000\s]+/g, " ").trim(); }
function parenBase(t){ return tidyStr(String(t).replace(/[\(（][^()（）]*[\)）]/g, " ")); }
function parenSimilar(title){
  var base = parenBase(title), me = tk(title), out = null;
  allSongs().some(function(x){
    var xb = parenBase(x.title), same = tk(x.title)===me; if(same) return false;
    if(base && tk(x.title)===tk(base) && base!==title){ out = "‘"+base+"’처럼 괄호 없는 곡이 이미 있음."; return true; }
    if(xb!==x.title && tk(xb)===me){ out = "‘"+x.title+"’처럼 괄호 표기가 붙은 같은 이름의 곡이 이미 있음."; return true; }
    return false;
  });
  return out;
}
addSongHooks.tidy = function(run){   // 곡명 다듬기 + 표기 경고
  var t = document.getElementById("title"), a = document.getElementById("artist"), extra = [];
  var nt = tidyStr(t.value), na = tidyStr(a.value); if(nt!==t.value) t.value = nt; if(na!==a.value) a.value = na;
  if(nt){
    var ps = parenSimilar(nt); if(ps) extra.push(ps+" 같은 곡이면 ‘중복곡 관리’에서 확인.");
    if(/(^|[\s\(\[（])(feat|ft|featuring)\b\.?/i.test(nt+" "+na)) extra.push("feat./ft. 표기 포함 · 동일 곡 다른 표기 여부 확인 필요");
  }
  run();
  if(extra.length){ var m = document.getElementById("amsg"); if(m) m.textContent = (m.textContent? m.textContent+" " : "")+extra.join(" "); }
};

/* ---- 기존 함수에 이력·사유 연결 ---- */
var _commitResult30 = commitResult;
commitResult = function(A, title, artist, v, force, fromId){
  var before = (findResult(title, artist) || {}).result || "", r = _commitResult30.apply(this, arguments);
  if(r && r.ok){
    var after = (findResult(title, artist) || {}).result || "";
    if(after==="ok"){ var rr = findResult(title, artist); if(rr && rr.why){ delete rr.why; saveR(); } }   // ✓가 되면 이전 사유는 의미가 없어 지움
    if(after!==before){ histAdd(title, artist, after? (before? "검열 결과를 "+SYM[before]+" → "+SYM[after]+"로 변경" : "검열 결과를 "+SYM[after]+"로 등록") : "검열 결과를 해제"); saveHist(); }
  }
  return r;
};
function playMsg(v){ return v==="o"? "재생 완료 처리" : v==="x"? "재생 안 함으로 변경" : "재생 상태 해제"; }
var _setPlay30 = setPlay;
setPlay = function(id, v){
  var before = curPlay(id), r0 = rowById(id), t = r0 && r0.title, a = r0 && r0.artist;
  _setPlay30.apply(this, arguments);
  var after = curPlay(id); if(r0 && after!==before){ histAdd(t, a, playMsg(after)); saveHist(); }
};
var _setEntryPlay30 = setEntryPlay;
setEntryPlay = function(eid, id, v){
  var ev0 = evById(eid), e0 = ev0 && ev0.entries.find(function(x){return x.id===id}), before = e0? (e0.play||"") : "";
  _setEntryPlay30.apply(this, arguments);
  var ev = evById(eid), e = ev && ev.entries.find(function(x){return x.id===id}), after = e? (e.play||"") : "";
  if(e && after!==before){ histAdd(e.title, e.artist, playMsg(after)); saveHist(); }
};
var _setCensor30 = setCensor;
setCensor = function(id, v){ var r0 = rowById(id), t = r0 && r0.title, a = r0 && r0.artist; _setCensor30.apply(this, arguments); if(r0) afterCensor(t, a); };
var _setEntryRes30 = setEntryRes;
setEntryRes = function(evId, id, v){ var ev = evById(evId), en = ev && ev.entries.find(function(x){return x.id===id}), t = en && en.title, a = en && en.artist; _setEntryRes30.apply(this, arguments); if(en) afterCensor(t, a); };
var _setResultValue30 = setResultValue;
setResultValue = function(rid, v){ var r0 = results.find(function(x){return x.id===rid}), t = r0 && r0.title, a = r0 && r0.artist; _setResultValue30.apply(this, arguments); if(r0) afterCensor(t, a); };
afterRenderE = renderBulk;

renderHooks.before.push(xfBuild);
renderHooks.after.push(function(){ updDashMini(); renderBulk(); var q = document.getElementById("pane-q"); if(q &&!q.hidden) renderQ(); });   // 필터·요약·일괄 작업·편성 갱신

/* ---- 화면이 다시 그려져도 펼쳐 둔 ‘…’ 메뉴 유지 ---- */
var inMoreClick = false;
document.addEventListener("click", function(e){ if(e.target.closest && e.target.closest(".more .moremenu")){ inMoreClick = true; setTimeout(function(){ inMoreClick = false; }, 0); } }, true);
function moreKey(d){ var li = d.closest("li"); return li? (li.getAttribute("data-sid") || li.id || "") : ""; }
function keepMore(fn){
  return function(){
    var ks = {}; if(!inMoreClick) document.querySelectorAll("details.more[open]").forEach(function(d){ var k = moreKey(d); if(k) ks[k] = 1; });
    var r = fn.apply(this, arguments);
    document.querySelectorAll("details.more").forEach(function(d){ var k = moreKey(d); if(k && ks[k]) d.open = true; });
    return r;
  };
}
keepOpenMenus = keepMore;   // 다시 그려도 펼친 … 메뉴 유지

/* ---- 백업·복원에 들어가는 추가 정보 ---- */
function buildExtraSheets(wb){
  function add(name, rows, cols){ if(rows.length<2) return; var ws = XLSX.utils.aoa_to_sheet(rows); ws["!cols"] = cols.map(function(w){ return {wch:w}; }); XLSX.utils.book_append_sheet(wb, ws, name); }
  var why = [["곡명","아티스트명","검열 사유"]]; results.forEach(function(r){ if(r.why) why.push([r.title, r.artist||"", r.why]); }); add("검열사유", why, [28,20,40]);
  var lk = [["곡명","아티스트명"].concat(LNK_FIELDS.map(function(f){ return f[1]; }))]; songLinks.forEach(function(r){ lk.push([r.title, r.artist||""].concat(LNK_FIELDS.map(function(f){ return r[f[0]]||""; }))); }); add("곡링크", lk, [28,20,30,30,30,30,30]);
  var q = [["방송 날짜","순서","곡명","아티스트명","재생 시간(초)","방송 완료","항목ID"]]; bcQ.slice().sort(function(a,b){ return a.d<b.d?-1:a.d>b.d?1:(a.o||0)-(b.o||0); }).forEach(function(e){ q.push([e.d, e.o||0, e.title, e.artist||"", e.sec||0, e.done?1:0, e.ref]); }); add("방송편성", q, [12,6,28,20,12,10,22]);
    
}
function restoreExtraSheet(nm, rows){   // 추가 정보 시트면 합쳐 넣고 넣은 건수를, 아니면 -1
  var n = 0, body = rows.slice(1);
  function s(v){ return String(v==null? "" : v).trim(); }
  if(nm==="검열사유"){
    body.forEach(function(r){ var t = s(r[0]), w = s(r[2]), rec = t && findResult(t, s(r[1])); if(rec && w && rec.why!==w){ rec.why = w; n++; } });
    if(n) saveR(); return n;
  }
  if(nm==="곡링크"){
    body.forEach(function(r){
      var t = s(r[0]); if(!t) return; var a = s(r[1]), rec = linkRec(t, a), add = false;
      if(!rec){ rec = {title:t, artist:a}; songLinks.push(rec); }
      LNK_FIELDS.forEach(function(f,i){ var v = s(r[2+i]); if(v && rec[f[0]]!==v){ rec[f[0]] = v; add = true; } });
      if(add) n++; else if(!LNK_FIELDS.some(function(f){ return rec[f[0]]; })) songLinks.splice(songLinks.indexOf(rec),1);
    });
    if(n) saveLinks(); return n;
  }
  if(nm==="방송편성"){
    body.forEach(function(r){
      var d = s(r[0]), t = s(r[2]); if(!/^\d{4}-\d{2}-\d{2}$/.test(d) || !t) return; var a = s(r[3]), ref = s(r[6]);
      if(bcQ.some(function(e){ return e.d===d && (ref? e.ref===ref : mk(e.title,e.artist)===mk(t,a)); })) return;
      var qe = {id:uid(), d:d, o:parseInt(r[1],10)||0, sec:Math.max(0,parseInt(r[4],10)||0), ref:ref, title:t, artist:a, done:String(r[5])==="1"}; bcQ.push(qe); rsQ.push(qe); n++;
    });
    if(n){ var ds = {}; bcQ.forEach(function(e){ ds[e.d] = 1; }); Object.keys(ds).forEach(function(d){ qRenum(d); }); saveQ(); } return n;
  }
  if(nm==="방송멘트") return 0; // 예전 백업은 오류 없이 건너뜀
  if(nm==="변경이력" || nm==="저장필터") return 0;   // 없앤 기능의 시트: 옛 백업에 있어도 오류 없이 건너뜀
  return -1;
}
function extraObj(){ return {queue:bcQ, links:songLinks, club:club, handover:hov.memo, handoverHtml:hov.html, board:boardObj(), fileLinks:fuLinks, bcLog:bcLog}; }
function restoreExtraObj(o){
  if(!o || typeof o!=="object") return 0; var n = 0;
  try{ restoreClubObj(o.club); }catch(e){}
  try{ if(!hov.memo &&!hov.html){
    if(typeof o.handoverHtml==="string" && o.handoverHtml){ hov.html = chSanitize(o.handoverHtml); hov.memo = htmlToText(hov.html); saveHov(); n++; }
    else if(typeof o.handover==="string" && o.handover){ hov.memo = o.handover; hov.html = textToHtml(o.handover); saveHov(); n++; } } }catch(e){}
  try{ n += restoreBoardObj(o.board); }catch(e){}
  try{ if(o.fileLinks && typeof o.fileLinks==="object"){ restoreFuLinksObj(o.fileLinks); } }catch(e){}
  try{ if(o.bcLog && typeof o.bcLog==="object"){ restoreBcLogObj(o.bcLog); } }catch(e){}
  (Array.isArray(o.links)? o.links : []).forEach(function(r){ if(r && r.title &&!linkRec(r.title, r.artist)){ songLinks.push(r); n++; } });
  (Array.isArray(o.queue)? o.queue : []).forEach(function(e){ if(e && e.d && e.title &&!bcQ.some(function(x){ return x.d===e.d && x.ref===e.ref; })){ e.id = uid(); bcQ.push(e); rsQ.push(e); n++; } });
  if(n){ saveQ(); saveLinks(); } return n;
}


/* ===== 암호 확인(공용) · 관리자 · 파일 저장 탭 · 배경 시계 ===== */
var PWPLAINKEY = "morningMusic.pwView.v1";
var admOK = false, ADM_FEAT = {view:"adminView", title:"관리자"}, pwGateCb = null, admPwShown = true, admCurPw = "";
var ADM_IDLE_LIMIT = 10 * 60 * 1000, admLastActivity = 0, admIdleTimer = 0;
function admTouch(){ if(admOK) admLastActivity = Date.now(); }
function admLock(reason){
  if(!admOK) return;
  admOK = false; admCurPw = ""; admPwShown = false; admLastActivity = 0;
  if(admIdleTimer){ clearInterval(admIdleTimer); admIdleTimer = 0; }
  if(curView === "admin") go("home");
  admRenderPwBox();
  if(reason) try{ if(typeof auditLog === "function") auditLog("암호", reason); }catch(e){}
}
function admStartIdleWatch(){
  admLastActivity = Date.now();
  if(admIdleTimer) clearInterval(admIdleTimer);
  admIdleTimer = setInterval(function(){ if(admOK && Date.now() - admLastActivity >= ADM_IDLE_LIMIT) admLock("관리자 비활성 10분으로 자동 잠금"); }, 15000);
}
window.addEventListener("pointerdown", admTouch, true);
window.addEventListener("keydown", admTouch, true);
window.addEventListener("touchstart", admTouch, {capture:true, passive:true});
document.addEventListener("visibilitychange", function(){ if(admOK && !document.hidden && Date.now() - admLastActivity >= ADM_IDLE_LIMIT) admLock("관리자 비활성 10분으로 자동 잠금"); });
function pwSaveView(){
  admCurPw = "";
  try{ store.removeItem(PWPLAINKEY); }catch(e){}
}


async function pwSave(p, keepSession){
  var was = hasPw();
  var rec = await pwMakeRecord(p);
  store.setItem(PWKEY, JSON.stringify(rec));
  try{ store.removeItem(PWPLAINKEY); }catch(e){}
  admCurPw = (keepSession && admOK)? String(p) : "";
  try{ updateResetUI(); }catch(e){}
  try{ if(typeof auditLog==="function") auditLog("암호", was? "관리자 암호 변경 (PBKDF2-SHA256)" : "관리자 암호 등록 (PBKDF2-SHA256)"); }catch(e){}
}
async function pwCheck(pw){   // 초기화·관리자·백업 정리 공용 비동기 암호 확인 (PBKDF2-SHA256 + 구형 자동 전환 + 5회 실패 잠금)
  var lm = lockMsg(); if(lm) return {ok:false, msg:lm};
  var r = pwRec();
  var v = await pwVerifyRecord(pw, r);
  if(!v.ok){
    var k = lockRec(); k.fails++;
    if(k.fails>=5){ var secs = LK_STEPS[Math.min(k.level, LK_STEPS.length-1)]; k.level++; k.fails = 0; k.until = Date.now()+secs*1000; saveLock(k); return {ok:false, msg:lockMsg()}; }
    saveLock(k); return {ok:false, msg:"암호가 맞지 않음. ("+k.fails+"/5)"};
  }
  saveLock({fails:0, level:0, until:0});
  if(v.legacy && pwHasSubtle()){
    try{
      var upgraded = await pwMakeRecord(pw);
      store.setItem(PWKEY, JSON.stringify(upgraded));
      try{ if(typeof auditLog==="function") auditLog("암호", "구형 암호 자동 업그레이드 (PBKDF2-SHA256)"); }catch(e){}
    }catch(e){}
  }
  return {ok:true, msg:"", upgraded:v.legacy};
}
function pwGate(title, desc, cb){   // 암호를 맞게 입력해야 cb 실행 (암호가 아직 없으면 새로 만들게 함)
  var reg =!hasPw(), d = document.getElementById("pwGateDlg");
  if(!d){ d = document.createElement("dialog"); d.id = "pwGateDlg"; document.body.appendChild(d); }
  pwGateCb = cb;
  d.innerHTML = '<div class="dwrap"><div class="dhead"><h2>'+esc(title)+'</h2></div>'
    + '<p class="hint">'+esc(reg? "아직 암호가 없음. 사용할 숫자 암호를 먼저 등록하세요. (숫자 4~12자리, PBKDF2-HMAC-SHA256 해시 저장)" : desc)+'</p>'
    + '<div style="display:grid;gap:10px;margin:8px 0"><label>숫자 암호 <input type="password" id="pwgP1" inputmode="numeric" pattern="[0-9]*"'+(reg? ' maxlength="12"' : '')+' autocomplete="off" style="width:100%;box-sizing:border-box"'+(reg? ' oninput="this.value=this.value.replace(/\\D/g,\'\')"' : ' onkeydown="if(event.key===\'Enter\')pwGateRun()"')+'></label>'
    + (reg? '<label>숫자 암호 확인 <input type="password" id="pwgP2" inputmode="numeric" pattern="[0-9]*" maxlength="12" autocomplete="off" style="width:100%;box-sizing:border-box" oninput="this.value=this.value.replace(/\\D/g,\'\')" onkeydown="if(event.key===\'Enter\')pwGateRun()"></label>' : '')+'</div>'
    + '<p class="hint" id="pwgMsg" style="color:var(--bad)">'+(reg? "" : esc(lockMsg()))+'</p>'
    + '<div class="acts"><button type="button" onclick="pwGateCancel()">취소</button> <button type="button" id="pwgGo" onclick="pwGateRun()">확인</button></div></div>';
  openD("pwGateDlg"); setTimeout(function(){ var i = document.getElementById("pwgP1"); if(i) i.focus(); }, 0);
}
function pwGateCancel(){ pwGateCb = null; closeD("pwGateDlg"); }
async function pwGateRun(){
  var m = document.getElementById("pwgMsg"), g = document.getElementById("pwgGo"), p1 = document.getElementById("pwgP1").value, reg =!hasPw();
  if(g) g.disabled = true;
  try{
    if(reg){
      var p2 = document.getElementById("pwgP2").value;
      if(!/^\d{4,12}$/.test(p1)){ m.textContent = "암호는 숫자만 4~12자리로 입력해 주세요."; return; }
      if(p1!==p2){ m.textContent = "암호가 서로 다름."; return; }
      await pwSave(p1, false);
    }else{
      var r = await pwCheck(p1);
      if(!r.ok){ m.textContent = r.msg; document.getElementById("pwgP1").value = ""; return; }
    }
  }catch(err){
    if(m) m.textContent = "처리 실패: "+(err && err.message? err.message : err);
    return;
  }finally{
    if(g) g.disabled = false;
  }
  var cb = pwGateCb; pwGateCb = null; closeD("pwGateDlg");
  try{ if(cb) cb(p1); }catch(e){ console.error(e); }
}
/* -- 관리자 -- */
function admOpen(){
  if(typeof window.admConsoleReset==="function") window.admConsoleReset();
  if(!hasPw()){ admOK = true; admCurPw = ""; admPwShown = true; admStartIdleWatch(); go("admin"); admRender(); return; }
  pwGate("관리자", "관리자 화면을 열려면 암호를 입력.", function(verifiedPw){
    admOK = true;
    admCurPw = String(verifiedPw || "");
    admPwShown = true;
    admStartIdleWatch();
    go("admin");
    admRender();
  });
}
function admMsg(t, bad){ var m = document.getElementById("admMsg"); if(m){ m.style.color = bad? "var(--bad)" : ""; m.textContent = t || ""; } }
function admRenderPwBox(){
  var valEl = document.getElementById("admPwShowVal");
  var eyeBtn = document.getElementById("admPwEyeBtn");
  var copyBtn = document.getElementById("admPwCopyBtn");
  var dBtn = document.getElementById("admPwDelBtn");
  var ae = document.getElementById("adminView");
  var inAdmin = !!(admOK && ae && !ae.hidden);
  if(!valEl) return;
  if(!inAdmin){
    valEl.textContent = "";
    valEl.classList.remove("masked");
    if(eyeBtn) eyeBtn.hidden = true;
    if(copyBtn) copyBtn.hidden = true;
    if(dBtn) dBtn.hidden = true;
    return;
  }
  var r = pwRec(), has = !!(r && r.s && r.h);
  if(dBtn) dBtn.hidden = !has;
  if(!has){
    valEl.classList.remove("masked");
    valEl.textContent = "등록된 암호가 없음.";
    if(eyeBtn) eyeBtn.hidden = true;
    if(copyBtn) copyBtn.hidden = true;
    return;
  }
  if(admCurPw){
    if(eyeBtn){ eyeBtn.hidden = false; eyeBtn.textContent = admPwShown? "숨기기" : "보기"; }
    if(copyBtn) copyBtn.hidden = false;
    if(admPwShown){
      valEl.classList.remove("masked");
      valEl.textContent = admCurPw;
    }else{
      valEl.classList.add("masked");
      valEl.textContent = "•".repeat(Math.max(4, admCurPw.length));
    }
    return;
  }
  if(eyeBtn) eyeBtn.hidden = true;
  if(copyBtn) copyBtn.hidden = true;
  valEl.classList.remove("masked");
  valEl.textContent = "보호됨 · PBKDF2-HMAC-SHA256 (관리자 잠금 해제 시에만 표시)";
}
function admTogglePwShow(){
  if(!admOK || !admCurPw) return;
  admPwShown = !admPwShown;
  admRenderPwBox();
}
function admCopyPw(){
  if(!admOK || !admCurPw) return;
  var okMsg = "현재 암호를 클립보드에 복사 완료.";
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(admCurPw).then(function(){ admMsg(okMsg); }, function(){ admMsg("복사 실패. 암호를 직접 선택해 복사해 주세요.", true); });
    return;
  }
  try{
    var ta = document.createElement("textarea");
    ta.value = admCurPw;
    ta.style.position = "fixed";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    document.body.removeChild(ta);
    admMsg(okMsg);
  }catch(e){
    admMsg("복사 실패. 암호를 직접 선택해 복사해 주세요.", true);
  }
}
function admDeletePw(){
  if(!hasPw()) return;
  pwGate("암호 삭제", "암호를 삭제하려면 현재 암호를 입력.", function(){
    appConfirm("정말 암호를 삭제 진행?\n삭제하면 관리자 화면에 암호 없이 바로 진입 가능.", function(){
      try{ store.removeItem(PWKEY); }catch(e){}
      pwSaveView("");
      try{ saveLock({fails:0, level:0, until:0}); }catch(e){}
      try{ if(typeof auditLog==="function") auditLog("암호", "관리자 암호 삭제"); }catch(e){}
      try{ updateResetUI(); }catch(e){}
      admRender();
      admMsg("암호 삭제 완료. 이제 관리자 화면에 암호 없이 바로 진입 가능.");
    });
  });
}
function admRender(){
  var has = hasPw();
  document.getElementById("admCurRow").hidden =!has;
  var lead = document.getElementById("admLead"), pwH = document.getElementById("admPwH"), pwBtn = document.getElementById("admPwSubmitBtn");
  if(lead) lead.textContent = has? "관리자 전용 화면. 암호로 보호됨." : "관리자 전용 화면. 아직 암호가 없어 바로 진입. 아래에서 암호를 등록 가능.";
  if(pwH) pwH.textContent = has? "암호 변경" : "암호 등록";
  if(pwBtn) pwBtn.textContent = has? "암호 변경" : "암호 등록";
  ["admPwCur","admPwNew","admPwNew2"].forEach(function(id){ document.getElementById(id).value = ""; });
  document.getElementById("admPwMsg").textContent = ""; admMsg("");
  admRenderPwBox();
  try{ if(typeof renderAdmLog==="function") renderAdmLog(); }catch(e){}
}
var _gbWinInit = false, _gbMax = false, _gbPlaced = false;
function _gbEnsureInit(){
  if(_gbWinInit) return;
  _gbWinInit = true;
  var win = document.getElementById("gbMacWin");
  var bar = document.getElementById("gbMacBar");
  var rsz = document.getElementById("gbMacResize");
  var dock = document.getElementById("gbMacDock");
  if(!win || !bar) return;
  if(win.parentNode !== document.body) document.body.appendChild(win);
  if(dock && dock.parentNode !== document.body) document.body.appendChild(dock);

  // 드래그 이동 (상단 타이틀 바)
  bar.addEventListener("dblclick", function(e){
    if(e.target && e.target.closest && e.target.closest(".gb-mac-dot")) return;
    gbMacToggleMax();
  });
  bar.addEventListener("pointerdown", function(e){
    if(_gbMax || (e.target && e.target.closest && e.target.closest(".gb-mac-dot"))) return;
    var rect = win.getBoundingClientRect();
    var startX = e.clientX, startY = e.clientY;
    var origL = rect.left, origT = rect.top;
    win.classList.add("is-busy");
    try{ bar.setPointerCapture(e.pointerId); }catch(err){}
    function onMove(ev){
      var maxL = Math.max(0, window.innerWidth - 120);
      var maxT = Math.max(0, window.innerHeight - 60);
      var nextL = Math.min(maxL, Math.max(-rect.width + 120, origL + (ev.clientX - startX)));
      var nextT = Math.min(maxT, Math.max(0, origT + (ev.clientY - startY)));
      win.style.left = nextL + "px";
      win.style.top = nextT + "px";
    }
    function onUp(){
      win.classList.remove("is-busy");
      bar.removeEventListener("pointermove", onMove);
      bar.removeEventListener("pointerup", onUp);
      bar.removeEventListener("pointercancel", onUp);
    }
    bar.addEventListener("pointermove", onMove);
    bar.addEventListener("pointerup", onUp);
    bar.addEventListener("pointercancel", onUp);
  });

  // 크기 조절 (우측 하단 핸들)
  if(rsz){
    rsz.addEventListener("pointerdown", function(e){
      if(_gbMax) return;
      e.stopPropagation();
      var rect = win.getBoundingClientRect();
      var startX = e.clientX, startY = e.clientY;
      var origW = rect.width, origH = rect.height;
      win.classList.add("is-busy");
      try{ rsz.setPointerCapture(e.pointerId); }catch(err){}
      function onMove(ev){
        var minW = Math.min(640, window.innerWidth - 24);
        var minH = Math.min(440, window.innerHeight - 24);
        var nextW = Math.min(window.innerWidth - rect.left - 8, Math.max(minW, origW + (ev.clientX - startX)));
        var nextH = Math.min(window.innerHeight - rect.top - 8, Math.max(minH, origH + (ev.clientY - startY)));
        win.style.width = nextW + "px";
        win.style.height = nextH + "px";
      }
      function onUp(){
        win.classList.remove("is-busy");
        rsz.removeEventListener("pointermove", onMove);
        rsz.removeEventListener("pointerup", onUp);
        rsz.removeEventListener("pointercancel", onUp);
      }
      rsz.addEventListener("pointermove", onMove);
      rsz.addEventListener("pointerup", onUp);
      rsz.addEventListener("pointercancel", onUp);
    });
  }
}
function _gbPlaceCenter(){
  var win = document.getElementById("gbMacWin");
  if(!win || _gbPlaced) return;
  _gbPlaced = true;
  var vw = window.innerWidth, vh = window.innerHeight;
  var w = Math.min(1120, Math.max(340, vw - 48));
  var h = Math.min(760, Math.max(380, vh - 72));
  win.style.width = w + "px";
  win.style.height = h + "px";
  win.style.left = Math.max(12, Math.round((vw - w) / 2)) + "px";
  win.style.top = Math.max(16, Math.round((vh - h) / 2)) + "px";
}
var _gbMin = false;
function _gbSyncBtn(){
  var win = document.getElementById("gbMacWin"), btn = document.getElementById("admGbToggleBtn");
  var open = !!(win && (!win.hidden || _gbMin));
  if(btn) btn.textContent = open? "빌더 창 닫기" : "빌더 창 열기";
  try{ if(typeof macDockSync==="function") macDockSync(); }catch(e){}
}
function gbMemberPwPayload(){
  return [];   // 부원 명단 기능을 없애서 넘길 부원 암호가 없음
}
function gbPushMemberPws(){
  var frame = document.getElementById("admGbFrame");
  if(!frame || !frame.contentWindow) return;
  try{
    frame.contentWindow.postMessage({type:"gb-member-pws", members:gbMemberPwPayload(), dailyLimitSec:300}, location.origin || "*");
  }catch(e){}
}
window.addEventListener("message", function(e){
  if(location.origin && location.origin !== "null" && e.origin !== location.origin) return;
  if(e.data && e.data.type === "gb-request-member-pws"){ gbPushMemberPws(); }
});
function admToggleSiteBlocker(){
  var win = document.getElementById("gbMacWin"), msg = document.getElementById("admGbMsg"), frame = document.getElementById("admGbFrame");
  if(!win || !frame) return;
  if(!win.hidden || _gbMin){
    gbMacClose();
    return;
  }
  if(location.protocol==="file:"){
    if(msg) msg.textContent = "사이트 차단 빌더는 웹 앱으로 열었을 때 관리자 탭 안에서 사용할 수 있습니다.";
    return;
  }
  _gbEnsureInit();
  _gbPlaceCenter();
  try{ if(frame.contentWindow && typeof frame.contentWindow.resetCommandSession==="function") frame.contentWindow.resetCommandSession(); }catch(e){}
  if(!frame.getAttribute("src")){
    frame.addEventListener("load", gbPushMemberPws);
    frame.setAttribute("src", "./blocker.html?v=20261231");
  }else{
    gbPushMemberPws();
  }
  _gbMin = false;
  win.hidden = false;
  if(msg) msg.textContent = "";
  _gbSyncBtn();
}
function gbMacClose(){
  var win = document.getElementById("gbMacWin");
  _gbMin = false;
  if(win) win.hidden = true;
  _gbSyncBtn();
}
function gbMacMinimize(){
  var win = document.getElementById("gbMacWin");
  _gbMin = true;
  if(win) win.hidden = true;
  _gbSyncBtn();
}
function gbMacRestore(){
  var win = document.getElementById("gbMacWin");
  _gbMin = false;
  if(win) win.hidden = false;
  _gbSyncBtn();
}
function gbMacToggleMax(){
  var win = document.getElementById("gbMacWin");
  if(!win) return;
  _gbMax = !_gbMax;
  win.classList.toggle("is-max", _gbMax);
}
async function admChangePw(){
  var m = document.getElementById("admPwMsg"), btn = document.getElementById("admPwSubmitBtn"), has = hasPw(), cur = document.getElementById("admPwCur").value, n1 = document.getElementById("admPwNew").value, n2 = document.getElementById("admPwNew2").value;
  if(btn) btn.disabled = true;
  try{
    if(has){
      var r = await pwCheck(cur);
      if(!r.ok){ m.textContent = r.msg; document.getElementById("admPwCur").value = ""; return; }
    }
    if(!/^\d{4,12}$/.test(n1)){ m.textContent = "새 암호는 숫자만 4~12자리로 입력해 주세요."; return; }
    if(n1!==n2){ m.textContent = "새 암호가 서로 다름."; return; }
    await pwSave(n1, true);
    document.getElementById("admPwCur").value = "";
    document.getElementById("admPwNew").value = "";
    document.getElementById("admPwNew2").value = "";
    admPwShown = true;
    admRender();
    admMsg(has? "숫자 암호 변경 완료 (PBKDF2-HMAC-SHA256 암호화 적용). 분실 주의." : "숫자 암호 등록 완료 (PBKDF2-HMAC-SHA256 암호화 적용). 이제 바탕화면 키패드로 관리자 화면을 열 수 있어요.");
  }catch(err){
    if(m) m.textContent = "저장 실패: "+(err && err.message? err.message : err);
  }finally{
    if(btn) btn.disabled = false;
  }
}
function admResetStart(){
  var next = function(){
    admResetAsk();
  };
  if(!hasPw()){ next(); return; }
  pwGate("초기화", "초기화를 진행하려면 관리자 암호를 먼저 입력.", next);
}
function admResetAsk(){
  var d = document.getElementById("admRstDlg"); if(!d){ d = document.createElement("dialog"); d.id = "admRstDlg"; document.body.appendChild(d); }
  d.innerHTML = '<div class="dwrap"><div class="dhead"><h2>초기화</h2></div>'
    + '<p class="hint">지울 데이터 선택. 모두 선택하면 전체 초기화됨. 되돌릴 수 없으니 먼저 백업을 받아 두기.</p>'
    + '<label class="urow"><input type="checkbox" id="admRstAll" onchange="admRstToggleAll(this.checked)"><span class="dart"><b>전체 선택</b></span></label>'
    + RST_OPTS.map(function(o){ return '<label class="urow"><input type="checkbox" class="admRstChk" value="'+o.k+'" onchange="admRstSyncAll()"><span class="dart">'+o.t+'</span></label>'; }).join("")
    + '<p class="hint" id="admRstMsg" style="color:var(--bad)"></p>'
    + '<div class="acts"><button type="button" onclick="exportBackup()">지금 백업 받기</button> <button type="button" onclick="admCancel()">취소</button> <button type="button" class="del" onclick="admResetRun()">초기화 실행</button></div></div>';
  openD("admRstDlg");
}
function admRstToggleAll(on){
  Array.prototype.forEach.call(document.querySelectorAll("#admRstDlg .admRstChk"), function(c){ c.checked = on; });
  var m = document.getElementById("admRstMsg"); if(m) m.textContent = "";
}
function admRstSyncAll(){
  var chks = Array.prototype.slice.call(document.querySelectorAll("#admRstDlg .admRstChk"));
  var all = document.getElementById("admRstAll");
  if(all) all.checked = chks.length > 0 && chks.every(function(c){ return c.checked; });
  var m = document.getElementById("admRstMsg"); if(m) m.textContent = "";
}
function admCancel(){ closeD("admRstDlg"); admMsg("초기화를 취소완료."); }
function admResetRun(){
  var sel = {}, labels = [], chks = Array.prototype.slice.call(document.querySelectorAll("#admRstDlg .admRstChk"));
  chks.forEach(function(c){
    if(c.checked){
      sel[c.value] = true;
      var opt = RST_OPTS.filter(function(o){ return o.k===c.value; })[0];
      labels.push(opt? opt.t.split(" (")[0] : c.value);
    }
  });
  var m = document.getElementById("admRstMsg");
  if(!labels.length){ if(m) m.textContent = "지울 데이터를 하나 이상 선택 필요."; return; }
  var isAll = labels.length === RST_OPTS.length;
  var askMsg = (isAll? "정말 전체 초기화진행?\n" : "선택한 항목을 초기화진행?\n") + "대상: " + labels.join(", ") + "\n복구 불가.";
  appConfirm(askMsg, function(){
    closeD("admRstDlg");
    var names = doReset(sel);
    admMsg((isAll? "전체 " : "") + "초기화 완료: " + names.join(", ") + ".");
  }, null, {yes:"초기화 실행", no:"취소"});
}
/* 계절 배경 */
var seasonDefaults={spring:"03-01",summer:"06-01",autumn:"09-01",winter:"12-01"};
var seasonNames={spring:"봄",summer:"여름",autumn:"가을",winter:"겨울"};
function seasonDates(){return Object.assign({},seasonDefaults,settings.seasonDates||{});}
function seasonFor(d,dates){
  var day=pad2(d.getMonth()+1)+"-"+pad2(d.getDate());
  var order=Object.keys(seasonDefaults).filter(function(k){return /^\d{2}-\d{2}$/.test(dates[k]);})
.sort(function(a,b){return dates[a].localeCompare(dates[b]);});
  if(!order.length)return "spring";
  var chosen=order[order.length-1];order.forEach(function(k){if(dates[k]<=day)chosen=k;});return chosen;
}

var seasonProgress=0;
// Low-precision solar/lunar ephemeris, horizontal coordinates and lunar parallax.
var astroCache=null;
function skyPositions(date){
  var loc=typeof settings!=="undefined"&&settings&&settings.observer||{};
  var lat=Number.isFinite(loc.lat)?loc.lat:37.4563,lon=Number.isFinite(loc.lon)?loc.lon:126.7052;
  var key=Math.floor(date.getTime()/60000)+":"+lat+":"+lon;
  if(astroCache&&astroCache.key===key)return astroCache.value;
  var rad=Math.PI/180, sin=function(x){return Math.sin(x*rad);},cos=function(x){return Math.cos(x*rad);},
    atan=function(y,x){return Math.atan2(y,x)/rad;}, norm=function(x){return (x%360+360)%360;},
    asin=function(x){return Math.asin(Math.max(-1,Math.min(1,x)))/rad;};
  var jd=date.getTime()/86400000+2440587.5,d=jd-2451543.5,eps=23.4393-3.563e-7*d;
  function orbit(N,i,w,a,e,M){
    var E=M+e/rad*sin(M)*(1+e*cos(M));
    for(var j=0;j<5;j++)E-= (E-e/rad*sin(E)-M)/(1-e*cos(E));
    var xv=a*(cos(E)-e),yv=a*Math.sqrt(1-e*e)*sin(E),v=atan(yv,xv),r=Math.hypot(xv,yv);
    return {lon:norm(atan(sin(N)*cos(v+w)+cos(N)*sin(v+w)*cos(i),
      cos(N)*cos(v+w)-sin(N)*sin(v+w)*cos(i))),
      lat:asin(sin(v+w)*sin(i)),r:r};
  }
  var Ms=356.047+0.9856002585*d,ws=282.9404+4.70935e-5*d;
  var sun=orbit(0,0,ws,1,0.016709-1.151e-9*d,Ms);
  var N=125.1228-0.0529538083*d,w=318.0634+0.1643573223*d,M=115.3654+13.0649929509*d;
  var moon=orbit(N,5.1454,w,60.2666,0.0549,M);
  var D=M+w+N-(Ms+ws),F=M+w;
  moon.lon+=-1.274*sin(M-2*D)+.658*sin(2*D)-.186*sin(Ms)-.059*sin(2*M-2*D)
    -.057*sin(M-2*D+Ms)+.053*sin(M+2*D)+.046*sin(2*D-Ms)+.041*sin(M-Ms)-.035*sin(D)-.031*sin(M+Ms);
  moon.lat+=-.173*sin(F-2*D)-.055*sin(M-F-2*D)-.046*sin(M+F-2*D)+.033*sin(F+2*D)+.017*sin(2*M+F);
  moon.r+=-.58*cos(M-2*D)-.46*cos(2*D);
  var sid=norm(280.46061837+360.98564736629*(jd-2451545)+lon);
  function horizontal(o,isMoon){
    var x=cos(o.lon)*cos(o.lat),y=sin(o.lon)*cos(o.lat)*cos(eps)-sin(o.lat)*sin(eps),
      z=sin(o.lon)*cos(o.lat)*sin(eps)+sin(o.lat)*cos(eps);
    var ra=atan(y,x),dec=asin(z),H=norm(sid-ra);
    var alt=asin(sin(lat)*sin(dec)+cos(lat)*cos(dec)*cos(H));
    var az=norm(atan(-sin(H)*cos(dec),sin(dec)*cos(lat)-cos(dec)*sin(lat)*cos(H)));
    if(isMoon)alt-=asin(1/o.r)*cos(alt);
    return {alt:alt,az:az};
  }
  var elong=norm(moon.lon-sun.lon),illum=(1-cos(moon.lat)*cos(elong))/2;
  var value={sun:horizontal(sun,false),moon:horizontal(moon,true),illum:illum,waxing:elong<180};
  astroCache={key:key,value:value};return value;
}
function seasonDaylight(d){return skyPositions(d).sun.alt>=-6;}
// One landscape is used throughout the year. Only its palette and seasonal details change.
function roadMix(a,b,t){
  var x=parseInt(a.slice(1),16),y=parseInt(b.slice(1),16),v=0;
  for(var i=0;i<3;i++){var q=i*8;v|=Math.round(((x>>q)&255)*(1-t)+((y>>q)&255)*t)<<q;}
  return "#"+v.toString(16).padStart(6,"0");
}
var roadHouses=[[235,565,.96],[375,470,.56],[990,570,1.12],[820,477,.64]];
var roadPalettes={
  spring:{sky:"#a9d3ed",horizon:"#f5dfe0",far:"#9eb5a5",mid:"#91a982",ground:"#a5b993",road:"#ead8ce",edge:"#d8c4b9",grain:"#bdad9e"},
  summer:{sky:"#66b7e7",horizon:"#d8f3f5",far:"#789c88",mid:"#71964f",ground:"#86a65f",road:"#d4c1a0",edge:"#b7aa88",grain:"#b5a080"},
  autumn:{sky:"#839fb8",horizon:"#efc58e",far:"#a68f74",mid:"#aa8654",ground:"#bc9b66",road:"#d1b392",edge:"#b49b83",grain:"#ad9279"},
  winter:{sky:"#9dbbdb",horizon:"#dce8f3",far:"#8098b6",mid:"#c4d6e5",ground:"#e0eaf2",road:"#d1dfeb",edge:"#b1c4d8",grain:"#a6b9ca"}
};
function roadPalette(k,p){
  var base=Object.assign({},roadPalettes[k]);
  base.snow=k==="winter"?1:k==="spring"?1-sceneSmooth(0,.32,p):k==="autumn"?sceneSmooth(.83,1,p):0;
  return base;
}
function seasonArt(k,palette){
  var p=palette||roadPalette(k,seasonProgress),seed=147;
  function rnd(){seed=seed*16807%2147483647;return (seed-1)/2147483646;}
  function path(d,c,o){return '<path d="'+d+'" fill="'+c+'" opacity="'+(o===undefined?1:o)+'"/>';}
  function circle(x,y,r,c,o){return '<circle cx="'+x+'" cy="'+y+'" r="'+r+'" fill="'+c+'" opacity="'+(o===undefined?1:o)+'"/>';}
  var alt=skyPositions(new Date()).sun.alt,dusk=sceneSmooth(-6,8,alt),daylight=seasonDaylight(new Date());
  var sky=roadMix("#14243e",p.sky,dusk),horizon=roadMix("#425879",p.horizon,dusk);
  var out='<defs><filter id="vergeSoft" x="-15%" y="-15%" width="130%" height="130%"><feGaussianBlur stdDeviation="3.5"/></filter><filter id="roadSoft" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation=".75"/></filter><radialGradient id="roadShadow"><stop stop-color="#3d493a" stop-opacity=".35"/><stop offset="1" stop-color="#3d493a" stop-opacity="0"/></radialGradient><linearGradient id="roadSky" x2="0" y2="1"><stop stop-color="'+sky+'"/><stop offset="1" stop-color="'+horizon+'"/></linearGradient></defs>'+
    '<rect width="1200" height="700" fill="url(#roadSky)"/>';
  if(!daylight)for(var n=0;n<65;n++)out+=circle(rnd()*1200,rnd()*260,.5+rnd()*1.1,"#e0ebff",.55);
  seed=147; // Keep terrain texture fixed when daylight changes.
  out+=path("M0 340 C95 233 165 239 250 286 S425 216 520 294 S700 232 800 284 S1015 210 1200 301 V700 H0Z",p.far);
  // Woodland crowns soften the mountain silhouettes.
  out+='<defs><clipPath id="farWood"><path d="M0 340 C95 233 165 239 250 286 S425 216 520 294 S700 232 800 284 S1015 210 1200 301 V430 H0Z"/></clipPath></defs>';
  out+='<g clip-path="url(#farWood)">';
  for(var n=0;n<1600;n++){
    var x=rnd()*1200,y=250+rnd()*180,r=1.4+rnd()*4.5;
    out+=path("M"+(x-r)+" "+y+" q"+(-r*.2)+" "+(-r*.8)+" "+(r*.5)+" "+(-r)+" q"+(r*.6)+" "+(-r*1.2)+" "+r+" "+(-r*.4)+" q"+(r*1.2)+" 0 "+(r*1.1)+" "+(r*1.2)+"Z",roadMix(p.far,p.mid,n%3===0?.65:.22),.55);
  }
  out+='</g>';
  out+=path("M0 370 C125 285 220 314 310 350 S505 299 600 340 S858 292 960 341 S1110 286 1200 328 V700 H0Z",p.mid);
  // Fixed woodland texture stays in the same places in every season.
  for(var n=0;n<850;n++){
    var x=rnd()*1200,y=351+rnd()*66,r=2+rnd()*5;
    var ridge= 340-35*Math.sin(Math.PI*x/1200);
    if(y>ridge)out+=path("M"+(x-r)+" "+y+" q"+(-r*.2)+" "+(-r*.8)+" "+(r*.5)+" "+(-r)+" q"+(r*.6)+" "+(-r*1.2)+" "+r+" "+(-r*.4)+" q"+(r*1.2)+" 0 "+(r*1.1)+" "+(r*1.2)+" Z",
      roadMix(p.mid,p.far,n%3===0?.7:.25),.65);
  }
  out+=path("M0 420 C175 365 315 358 450 381 S566 352 622 350 C800 341 1010 374 1200 385 V700 H0Z",p.ground);
  for(var n=0;n<850;n++){
    var x=rnd()*1200,y=425+rnd()*275,sz=1+rnd()*3;
    out+='<path d="M'+x+' '+y+'l'+sz+' '+(-sz*.8)+' m'+(-sz*.4)+' '+(sz*.5)+'l'+(sz*.9)+' '+(-sz*.4)+'" stroke="'+roadMix(p.ground,p.mid,.7)+'" stroke-width=".8" opacity=".48" fill="none"/>';
  }
  // Footpaths are painted first, ending at the nearest edge of the main road.
  function roadEdgeAt(y,right){
    var curves=right?
      [[[595,367],[581,384],[599,400],[631,424]],[[631,424],[689,470],[782,551],[945,700]]]:
      [[[592,367],[558,386],[562,404],[525,430]],[[525,430],[459,487],[443,578],[260,700]]];
    var c=y<=curves[0][3][1]?curves[0]:curves[1],lo=0,hi=1,t=.5;
    function at(axis,t){var u=1-t;return u*u*u*c[0][axis]+3*u*u*t*c[1][axis]+3*u*t*t*c[2][axis]+t*t*t*c[3][axis];}
    for(var i=0;i<18;i++){t=(lo+hi)/2;if(at(1,t)<y)lo=t;else hi=t;}
    return at(0,t);
  }
  roadHouses.forEach(function(q){
    var x=q[0],y=q[1],z=q[2],right=x>600,sy=y+2*z,ey=y+8*z;
    var start=x-3*z,end=roadEdgeAt(ey,right)+(right?2:-2);
    var mid=(start+end)/2, bend=10*z;
    out+=path("M"+(start-4*z)+" "+sy+" Q"+mid+" "+(sy+bend)+" "+end+" "+ey+
      " L"+end+" "+(ey+3*z)+" Q"+mid+" "+(sy+bend+4*z)+" "+(start+4*z)+" "+(sy+3*z)+"Z",
      roadMix(p.ground,p.road,.48),.55);
  });
  // A soft earth verge avoids a second hard outline along the road.
  out+='<path d="M592 367 C558 386 562 404 525 430 C459 487 443 578 260 700 H945 C782 551 689 470 631 424 C599 400 581 384 595 367Z" fill="'+roadMix(p.ground,p.road,.52)+'" stroke="'+roadMix(p.ground,p.road,.52)+'" stroke-width="13" filter="url(#vergeSoft)"/>'; 
  out+='<path d="M592 367 C558 386 562 404 525 430 C459 487 443 578 260 700 H945 C782 551 689 470 631 424 C599 400 581 384 595 367Z" fill="'+p.road+'" filter="url(#roadSoft)"/>'; 
  for(var n=0;n<210;n++){
    var y=390+Math.sqrt(rnd())*310,t=(y-365)/335,center=592-30*Math.sin(Math.PI*t)+50*t,half=2+300*Math.pow(t,1.75);
    var x=center+(rnd()-.5)*half*1.7;
    out+=circle(x,y,.5+rnd()*1.4,p.grain,.22);
  }
  if(dusk<1)out+='<rect width="1200" height="700" fill="#12213e" opacity="'+(.36*(1-dusk))+'"/>';
  return out;
}

// Three-quarter views share the road's perspective and sit on the ground.
function holidayKind(d){
  var m=d.getMonth(),day=d.getDate();
  if(m===11&&day>=23&&day<=26)return "christmas";
  if((m===11&&day>=30)||(m===0&&day<=2))return "newyear";
  return "";
}
function roadHouseArt(q,index,p){
  var x=q[0],y=q[1],z=q[2],dir=x<600?1:-1,daylight=seasonDaylight(new Date());
  function shape(d,c,o){return '<path d="'+d+'" fill="'+c+'" opacity="'+(o===undefined?1:o)+'"/>';}
  function line(d,c,w,o){return '<path d="'+d+'" fill="none" stroke="'+c+'" stroke-width="'+w+'" stroke-linecap="round" opacity="'+(o===undefined?1:o)+'"/>';}
  var wall=["#a67c63","#b6a28a","#8c9b93","#ad8e77"][index%4];
  var roof=["#59646a","#77675e","#526674","#71665e"][index%4];
  var h='<g transform="translate('+x+' '+y+') scale('+(z*dir)+' '+z+')">';
  h+='<ellipse cx="6" cy="2" rx="48" ry="7" fill="url(#roadShadow)"/>';
  // A short stone foundation follows the wall and receding side.
  h+=shape("M-34 -6 H27 L55 -18 V-10 L27 2 H-34Z","#776f64");
  h+=shape("M-34 -43 L-3 -67 27 -43 V-4 H-34Z",wall);
  h+=shape("M27 -43 L55 -56 V-17 L27 -4Z",roadMix(wall,"#39434a",.24));
  h+=shape("M-34 -43 L-3 -67 27 -43Z",roadMix(wall,"#e0cbb3",.23));
  for(var n=0;n<5;n++){
    var yy=-38+n*7;
    h+=line("M-33 "+yy+" H26",roadMix(wall,"#53483e",.45),.8,.55);
    h+=line("M28 "+(yy-1)+" l26 -12","#51483f",.7,.36);
  }
  // Roof planes meet at a shared ridge, with a visible overhang.
  h+=shape("M-41 -42 L-3 -72 34 -42 29 -39 -3 -65 -36 -39Z",roadMix(roof,"#302c2b",.25));
  h+=shape("M-3 -72 L26 -86 64 -56 34 -42Z",roof);
  for(var n=1;n<5;n++){
    var u=n/5;
    h+=line("M"+(-3+37*u)+" "+(-72+30*u)+" l29 -14", "#303b42",.9,.45);
  }
  h+=line("M-3 -72 L26 -86 64 -56",roadMix(roof,"#c9bcb0",.32),1.5);
  h+=shape("M16 -79 V-94 L24 -98 30 -94 V-82 L26 -79Z","#837467");
  h+=shape("M14 -94 L24 -100 32 -95 30 -92 23 -96 16 -91Z","#a29586");
  if(p.snow>0){
    h+='<g opacity="'+p.snow+'"><g class="surface-snow">';
    // Snow lies on the two sloping roof planes, with a thicker lip at the eaves.
    h+=shape("M-3 -73 Q9 -80 26 -87 L63 -58 Q60 -55 55 -55 L36 -44 Q32 -43 29 -47Z","#d9e6f0");
    h+=shape("M-3 -73 L26 -87 60 -60 Q48 -58 35 -48 Q29 -47 24 -53Z","#edf4fa");
    h+=shape("M-41 -43 L-3 -74 1 -71 -36 -40 Q-40 -39 -41 -43Z","#e7f0f7");
    h+=shape("M29 -46 Q36 -43 42 -49 L63 -59 63 -55 37 -42 Q32 -40 29 -46Z","#d1e1ed");
    h+='</g></g>';
  }
  h+='<g opacity="'+p.snow+'" transform="translate(24 -101)">';
  for(var n=0;n<5;n++)h+='<g class="smoke-puff" style="--smoke-drift:30px;--smoke-delay:'+(-n*1.25-index*.35)+'s;--still-x:'+(n*6)+'px;--still-y:'+(-n*9)+'px;--still-scale:'+(0.45+n*.19)+';--still-opacity:'+(.42*(1-n/5))+'"><path d="M-3 1 Q-7 -2 -4 -5 Q-1 -8 2 -6 Q6 -7 7 -3 Q8 1 4 3 Q0 5 -3 1Z" fill="#d4dfeb"/></g>';
  h+='</g>';
  var glass=daylight?"#9fbac3":"#f3c681";
  function win(wx,wy){
    return '<rect x="'+wx+'" y="'+wy+'" width="11" height="14" rx="1" fill="#54483f"/>'+
      '<rect x="'+(wx+1.7)+'" y="'+(wy+1.7)+'" width="7.6" height="10.6" fill="'+glass+'"/>'+
      line("M"+(wx+5.5)+" "+(wy+2)+" v10 M"+(wx+2)+" "+(wy+7)+" h7","#695a4b",.9)+
      shape("M"+(wx-1)+" "+(wy+14)+" h13 v2 h-13Z","#8d7c6a");
  }
  h+=win(-27,-33)+win(10,-33);
  h+=shape("M-8 -5 V-24 Q-3 -28 2 -24 V-5Z","#625247");
  h+=line("M-6 -22 V-7","#92745e",1);
  h+='<circle cx="0" cy="-14" r="1" fill="#d2b58c"/>';
  // Side window follows the wall's receding plane.
  h+=shape("M34 -36 L47 -42 V-29 L34 -23Z","#54483f");
  h+=shape("M36 -35 L45 -39 V-30 L36 -26Z",glass);
  h+=line("M40 -37 V-28 M36 -31 l9 -4","#695a4b",1);
  h+=shape("M-10 -4 H5 L8 -1 H-12Z","#9c9181");
  h+=shape("M-12 -1 H8 L11 2 H-15Z","#887e70");
  var holiday=holidayKind(new Date());
  if(holiday){
    var colors=holiday==="christmas"?["#f3ca76","#e97b65","#f4dca0"]:["#f4d27d","#b2a3ee","#f7e5b3"];
    // A cable follows the eaves; bulbs stay attached to it.
    h+=line("M-39 -41 Q-22 -48 -3 -69 Q14 -54 32 -41 L59 -54","#6f604a",1.2);
    var bulbs=[[-35,-42],[-26,-49],[-16,-57],[-5,-67],[6,-60],[17,-51],[29,-42],[40,-46],[52,-52]];
    bulbs.forEach(function(b,i){
      var c=colors[(i+index)%colors.length];
      h+='<g class="holiday-bulb" style="--twinkle-delay:'+(-i*.37-index*.6)+'s">'+
        '<circle cx="'+b[0]+'" cy="'+(b[1]+2)+'" r="4" fill="'+c+'" opacity=".19"/>'+
        '<circle cx="'+b[0]+'" cy="'+(b[1]+2)+'" r="1.8" fill="'+c+'"/></g>';
    });
    if(holiday==="christmas"){
      h+='<circle cx="-3" cy="-23" r="4.8" fill="none" stroke="#55744b" stroke-width="2.6"/>'+
        '<path d="M-6 -19 l3 -2 3 2 -1 3 -2 -2 -2 2Z" fill="#b95746"/>';
      h+='<g transform="translate(-54 0)">';
      h+=shape("M-2 0 H2 V-9 H-2Z","#72563f");
      h+=shape("M0 -48 Q-4 -37 -11 -30 L-7 -30 -15 -19 -10 -19 -19 -7 Q0 -2 19 -7 L10 -19 15 -19 7 -30 11 -30 Q4 -37 0 -48Z","#426d51");
      h+=line("M-9 -30 Q-2 -26 8 -29 M-13 -19 Q-1 -15 12 -19 M-17 -8 Q0 -3 16 -8","#d9b36d",1.3);
      [[-3,-35],[5,-27],[-7,-23],[8,-16],[-10,-12],[1,-10]].forEach(function(v,i){
        var c=colors[i%3];
        h+='<g class="holiday-bulb" style="--twinkle-delay:'+(-i*.53-index*.41)+'s">'+
          '<circle cx="'+v[0]+'" cy="'+v[1]+'" r="4.5" fill="'+c+'" opacity=".22"/>'+
          '<circle cx="'+v[0]+'" cy="'+v[1]+'" r="1.8" fill="'+c+'"/></g>';
      });
      h+='<g class="holiday-bulb" style="--twinkle-delay:-1.2s">'+
        shape("M0 -53 l1.4 3.3 3.6.3 -2.8 2.2.9 3.5 -3.1 -2 -3.1 2.9 -3.5 -2.8 -2.2 3.6 -.3Z","#f2ce78")+'</g>';
      h+='</g>';
    }
  }
  return h+'</g>';
}

function sceneSmooth(a,b,x){
  var v=Math.max(0,Math.min(1,(x-a)/(b-a)));return v*v*(3-2*v);
}
function foliageState(k,p){
  var growth= k==="spring"?sceneSmooth(.01,.72,p):k==="summer"||k==="autumn"?1:0;
  var loss=k==="autumn"?sceneSmooth(.34,.98,p):k==="winter"?1:0;
  var color=k==="autumn"?sceneSmooth(.02,.75,p):k==="winter"?1:0;
  var bloom=k==="spring"?sceneSmooth(0,.14,p)*(1-sceneSmooth(.36,.8,p)):0;
  return {leaves:growth*(1-loss),color:color,bloom:bloom,
    summer:k==="spring"?sceneSmooth(.68,1,p):k==="summer"?1:k==="autumn"?1-sceneSmooth(0,.22,p):0,
    lush:k==="spring"?p:k==="summer"||k==="autumn"?1:0};
}
function sceneTreeAnchor(j,side,coast){
  var x=side?650+j*78:556-j*68,y=361+j*42,z=.34+j*.17;
  if(coast){
    var shore=x<525?493-72*Math.sin(Math.PI*x/525)*.55:494+Math.min(68,(x-525)*.17);
    y=shore+26+j*9+(side?12:-8);z*=.82;
  }
  return {x:x,y:y,z:z};
}
function sharedTreeArt(state,roadPaletteForHouses){
  var out="",seed=937;
  function random(){seed=seed*16807%2147483647;return (seed-1)/2147483646;}
  function mix(a,b,t){
    var x=parseInt(a.slice(1),16),y=parseInt(b.slice(1),16),v=0;
    for(var i=0;i<3;i++){var q=i*8;v|=Math.round(((x>>q)&255)*(1-t)+((y>>q)&255)*t)<<q;}
    return "#"+v.toString(16).padStart(6,"0");
  }
  var greens=["#78945f","#8ca96e","#a2b780","#6f8d5c"],autumn=["#bd6336","#d78b39","#d9ab4c","#a65c35"];
  function drawTree(anchor,opacity,index){
    if(opacity<.005)return;
    // Reset the seed for each tree so its branches and leaf positions stay stable.
    seed=937+index*193;
    // Curved, tapered limbs grow from different heights on the trunk.
    var branches='<ellipse cx="0" cy="2" rx="15" ry="3.5" fill="#766b58" opacity=".18"/>'+
      '<path d="M-10 1 Q-6 -24 -9 -48 Q-12 -72 -7 -91 Q-3 -109 -13 -126 Q-4 -117 0 -103 Q3 -87 0 -71 Q-2 -41 5 -16 L9 1 Q0 5 -10 1Z" fill="#806b58"/>'+
      '<path d="M-6 -3 Q-3 -31 -6 -52 Q-9 -73 -4 -91" fill="none" stroke="#a18a72" stroke-width="2" stroke-linecap="round" opacity=".65"/>';
    var tips=[[-37,-120],[-20,-143],[1,-151],[24,-136],[38,-118],[-3,-121]];
    function limb(x,y,cx,cy,ex,ey,base,end){
      var dx=ex-x,dy=ey-y,len=Math.hypot(dx,dy)||1,nx=-dy/len,ny=dx/len;
      var d="M"+(x+nx*base/2)+" "+(y+ny*base/2)+
        " Q"+(cx+nx*base*.32)+" "+(cy+ny*base*.32)+" "+(ex+nx*end/2)+" "+(ey+ny*end/2)+
        " Q"+(ex+dx/len*end/2)+" "+(ey+dy/len*end/2)+" "+(ex-nx*end/2)+" "+(ey-ny*end/2)+
        " Q"+(cx-nx*base*.32)+" "+(cy-ny*base*.32)+" "+(x-nx*base/2)+" "+(y-ny*base/2)+"Z";
      branches+='<path d="'+d+'" fill="#806b58"/>';
    }
    limb(-6,-49,-19,-84,-37,-120,4.7,1.3);
    limb(-9,-80,-13,-111,-20,-143,4.5,1.4);
    limb(-4,-83,4,-112,1,-151,4.4,1.5);
    limb(-3,-62,17,-97,24,-136,4.6,1.3);
    limb(12,-92,28,-99,38,-118,3.1,1.3);
    limb(-4,-91,-2,-107,-3,-121,3,1.4);
    // Small rounded buds soften the silhouette during the leafless months.
    if(state.leaves<.98)tips.forEach(function(t,i){
      var op=(1-state.leaves)*.75;
      branches+='<ellipse cx="'+t[0]+'" cy="'+t[1]+'" rx="1.8" ry="2.4" fill="#a28a72" opacity="'+op+'"/>';
      if(i%2===0){
        var bx=t[0]+(i===0?6:-6),by=t[1]+7;
        branches+='<path d="M'+(t[0]+(i===0?2:-2))+' '+(t[1]+14)+' Q'+bx+' '+(by+2)+' '+bx+' '+by+'" fill="none" stroke="#927b65" stroke-width="1.5" stroke-linecap="round" opacity="'+op+'"/>';
      }
    });
    var buckets=Array.from({length:16},function(){return "";});
    var flowers="",crowns="";
    // Cherry blossoms form soft clusters before the leaves fully emerge.
    if(state.bloom>.005)tips.forEach(function(t,i){
      for(var n=0;n<3;n++){
        var x=t[0]+(n-1)*10,y=t[1]+(n===1?-6:3);
        crowns+='<g transform="translate('+x+' '+y+')" opacity="'+state.bloom*.82+'">'+
          '<path d="M-13 3 Q-17 -3 -10 -7 Q-7 -13 -1 -9 Q5 -14 10 -8 Q17 -7 15 0 Q17 6 8 8 Q0 11 -7 7 Q-12 8 -13 3Z" fill="'+(i%2?"#dfb4c1":"#e9c4cd")+'"/>'+
          '<path d="M-9 -3 Q-5 -9 0 -6 M2 -5 Q7 -9 10 -4" fill="none" stroke="#f3d8df" stroke-width="2.5" stroke-linecap="round"/></g>';
      }
    });
    // Rounded masses give the canopy depth; individual leaves remain visible at its edges.
    tips.forEach(function(t,ti){
      for(var n=0;n<3;n++){
        var rank=((ti*7+n*11+index*3)%19)/19;
        var vis=sceneSmooth(rank*.83,rank*.83+.17,state.leaves);
        if(vis<.005)continue;
        var x=t[0]+(n-1)*10,y=t[1]+(n===1?-7:4);
        var c=(ti+n)%4,r=12+((ti*3+n*5+index)%6);
        var green=mix(greens[c],["#698b4d","#80a451","#97b663","#5e8046"][c],state.lush);
        var col=mix(green,autumn[c],state.color);
        col=mix(col,"#dcb0bd",state.bloom*.22);
        crowns+='<g transform="translate('+x+' '+y+') scale('+r+' '+(r*.78)+')" opacity="'+vis+'">'+
          '<path d="M-1.25 Q-1.18 -.24 -.75 -.42 Q-.8 -.9 -.32 -.86 Q.02 -1.18.38 -.86 Q.89 -.91.91 -.43 Q1.27 -.13.95.31 Q.7.73.22.67 Q-.18 1 -.54.66 Q-.95.73 -1.25Z" fill="'+col+'"/>'+
          '<path d="M-.72 -.22 Q-.52 -.67 -.15 -.65 Q.18 -.92.47 -.59 Q.05 -.62 -.22 -.31 Q-.48 -.35 -.72 -.22Z" fill="#d4d7a1" opacity=".26"/>'+
          (roadPaletteForHouses&&roadPaletteForHouses.snow>0?"<g class=\"surface-snow\"><path d=\"M-.88 -.31 Q-.72 -.87 -.30 -.84 Q.02 -1.15.38 -.82 Q.70 -.89.84 -.55 Q.43 -.55.12 -.67 Q-.32 -.59 -.88 -.31Z\" fill=\"#e0ebf4\" opacity=\""+(roadPaletteForHouses.snow*.88)+'"/><\/g>':'')+
          '</g>';
      }
    });
    if(roadPaletteForHouses&&roadPaletteForHouses.snow>0){
      var snowAmt=roadPaletteForHouses.snow;
      branches+='<g opacity="'+snowAmt+'" class="snow-on-branches"><g class="surface-snow">';
      // Small deposits on upward-facing forks only.
      branches+='<path d="M-9 -76 Q-14 -83 -20 -87 Q-15 -88 -10 -81Z M1 -74 Q5 -81 11 -85 Q8 -85 4 -80Z" fill="#dae7f1" opacity=".65"/>';
      branches+='</g></g>';
    }
    tips.forEach(function(t,ti){
      for(var n=0;n<22;n++){
        var x=t[0]+(random()-.5)*29,y=t[1]+(random()-.5)*24;
        var rank=random(),size=2.3+random()*3.4,tilt=random()*.9-.45,c=Math.floor(random()*4);
        // Gradual emergence and loss, with fixed positions for each leaf.
        var visibility=Math.max(0,Math.min(1,(state.leaves-rank*.88)/.12));
        var bin=Math.min(3,Math.ceil(visibility*4)-1);
        if(bin>=0){
          var dx=size*Math.cos(tilt),dy=size*Math.sin(tilt);
          buckets[c*4+bin]+="M"+x+" "+y+" q"+dx+" "+(dy-size*.7)+" "+(2*dx)+" "+(2*dy)+
            " q"+(-dx)+" "+(-dy+size*.85)+" "+(-2*dx)+" "+(-2*dy)+"Z ";
        }
        if(n<5){
          var fr=random(),fx=x+(random()-.5)*6,fy=y-4;
          if(fr<state.bloom){
            for(var m=0;m<5;m++){
              var ang=m*Math.PI*2/5,px=fx+Math.cos(ang)*2.4,py=fy+Math.sin(ang)*2.4;
              flowers+="M"+(px+1.9)+" "+py+" a1.9 1.9 0 1 0 -3.8 0 a1.9 1.9 0 1 0 3.8 0Z ";
            }
          }
        }
      }
    });
    out+='<g transform="translate('+anchor.x+' '+anchor.y+') scale('+anchor.z+')" opacity="'+opacity+'">'+branches+crowns;
    buckets.forEach(function(d,i){
      if(!d)return;
      var c=Math.floor(i/4),alpha=(i%4+1)/4;
      var green=mix(greens[c],["#698b4d","#80a451","#97b663","#5e8046"][c],state.lush);
      out+='<path d="'+d+'" fill="'+mix(green,autumn[c],state.color)+'" opacity="'+alpha+'"/>';
    });
    if(flowers)out+='<path d="'+flowers+'" fill="#edc4cd" opacity=".94"/>';
    out+='</g>';
  }
  // Paint from back to front so nearer trees naturally cover distant buildings.
  var objects=[];
  for(var j=0;j<7;j++)for(var side=0;side<2;side++){
    var anchor=sceneTreeAnchor(j,side,false);
    var occupied=roadHouses.some(function(q){
      return Math.abs(anchor.x-q[0])<34*q[2] &&
        anchor.y>q[1]-12*q[2] && anchor.y<q[1]+15*q[2];
    });
    if(!occupied)objects.push({y:anchor.y,tree:anchor,index:j*2+side});
  }
  roadHouses.forEach(function(q,i){objects.push({y:q[1],house:q,index:i});});
  objects.sort(function(a,b){return a.y-b.y;});
  objects.forEach(function(o){
    if(o.tree)drawTree(o.tree,1,o.index);
    else out+=roadHouseArt(o.house,o.index,roadPaletteForHouses);
  });
  var alt=skyPositions(new Date()).sun.alt,shade=(1-sceneSmooth(-6,8,alt))*.48;
  if(shade>0)out=out.replace(/#[0-9a-f]{6}/gi,function(c){return mix(c,"#26384b",shade);});
  return out;
}
function sceneTransition(now,dates,k,progress){
  var events=[];
  for(var year=now.getFullYear()-1;year<=now.getFullYear()+1;year++){
    Object.keys(seasonDefaults).forEach(function(key){
      var m=String(dates[key]).match(/^(\d{2})-(\d{2})$/);
      if(m)events.push({key:key,t:new Date(year,+m[1]-1,+m[2]).getTime()});
    });
  }
  events.sort(function(a,b){return a.t-b.t;});
  var time=now.getTime(),day=86400000;
  for(var i=1;i<events.length-1;i++){
    var e=events[i],prev=events[i-1],next=events[i+1];
    var width=Math.min(14*day,(e.t-prev.t)/4,(next.t-e.t)/4);
    if(width<=0||time<e.t-width||time>e.t+width)continue;
    var w=sceneSmooth(e.t-width,e.t+width,time);
    var pp=Math.max(0,Math.min(1,(time-prev.t)/(e.t-prev.t)));
    var np=Math.max(0,Math.min(1,(time-e.t)/(next.t-e.t)));
    return [{key:prev.key,p:pp,opacity:1},{key:e.key,p:np,opacity:w}];
  }
  return [{key:k,p:progress,opacity:1}];
}
function holidaySky(now){
  var kind=holidayKind(now);
  if(kind!=="newyear"||seasonDaylight(now))return "";
  var out='<defs><clipPath id="holidaySkyClip"><path d="M0 0 H1200 V301 C1015 210 900 336 800 284 S615 242 520 294 S335 244 250 286 S95 233 0 340Z"/></clipPath></defs><g clip-path="url(#holidaySkyClip)">';
  [[245,115,46],[908,100,57],[682,68,32]].forEach(function(v,j){
    out+='<g transform="translate('+v[0]+' '+v[1]+')"><g class="holiday-burst" style="--burst-delay:'+(-j*2.3)+'s">';
    for(var i=0;i<22;i++){
      var a=i*Math.PI*2/22,r=v[2]*(.8+.2*Math.sin(i*2.1)),cx=Math.cos(a),cy=Math.sin(a);
      out+='<path d="M'+(cx*r*.34)+' '+(cy*r*.34)+' Q'+(cx*r*.75)+' '+(cy*r*.75-3)+' '+(cx*r)+' '+(cy*r)+'" fill="none" stroke="'+(j===1?"#e1b2ed":"#f4d389")+'" stroke-width="1.5" stroke-linecap="round"/>';
    }
    out+='</g></g>';
  });
  return out+'</g>';
}
function sceneLayers(now,dates,k,progress){
  var layers=sceneTransition(now,dates,k,progress);
  var first=layers[0],p=roadPalette(first.key,first.p);
  if(layers.length>1){
    var second=layers[1],q=roadPalette(second.key,second.p),t=second.opacity;
    Object.keys(p).forEach(function(key){
      p[key]=key==="snow"?p[key]*(1-t)+q[key]*t:roadMix(p[key],q[key],t);
    });
  }
  return seasonArt(k,p)+sharedTreeArt(foliageState(k,progress),p)+holidaySky(now);
}
function applySeason(){
  var el=document.getElementById("seasonBg");if(!el)return;
  var now=new Date(),dates=seasonDates(),k=seasonFor(now,dates);
  // Find the surrounding annual season boundaries, including year rollover.
  var boundaries=[];
  for(var y=now.getFullYear()-1;y<=now.getFullYear()+1;y++){
    Object.keys(seasonDefaults).forEach(function(key){
      var m=String(dates[key]||"").match(/^(\d{2})-(\d{2})$/);
      if(m && +m[1]>=1 && +m[1]<=12 && +m[2]>=1 && +m[2]<=31)
        boundaries.push(new Date(y,+m[1]-1,+m[2]).getTime());
    });
  }
  boundaries.sort(function(a,b){return a-b;});
  var t=now.getTime(),start=boundaries.filter(function(v){return v<=t;}).pop(),
      end=boundaries.find(function(v){return v>t;});
  var progress=start!=null && end>start? Math.max(0,Math.min(1,(t-start)/(end-start))) : 0;
  var solar=skyPositions(now).sun.alt;
  var phaseKey=holidayKind(now)+":"+k+":"+Math.floor(progress*365*4)+":"+seasonDaylight(now)+":"+Math.round(Math.max(-6,Math.min(8,solar)))+(k==="winter" && seasonDaylight(now)?":"+Math.floor((now.getHours()*60+now.getMinutes())/15):"");
  seasonProgress=progress;
  document.documentElement.dataset.sceneSeason=k;
  document.documentElement.toggleAttribute("data-season-still",settings.seasonMotion===false);
  document.documentElement.toggleAttribute("data-scene-night",!seasonDaylight(now));
  var strength=.62*(settings.seasonStrength==null?1:Math.max(0,Math.min(150,Number(settings.seasonStrength)||0))/100);
  el.style.setProperty("--season-strength",strength.toFixed(3));
  if(el.dataset.phase===phaseKey)return;
  el.dataset.phase=phaseKey;el.dataset.season=k;
  el.innerHTML='<svg viewBox="0 0 1200 700" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">'+sceneLayers(now,dates,k,progress)+'</svg>';
}
setInterval(applySeason,60000);
/* ===== 홈 화면 (여러 기능을 담는 첫 화면) ===== */
var APP_TITLE = document.title, curView = "home";
var HOME_FEATURES = [
  {id:"music", view:"appView", icon:"🎵", name:"아침 방송 음악 검열", desc:"신청곡·이벤트 신청곡의 검열 결과와 재생 여부를 관리하고, 방송 순서를 편성.",
   chips:function(){ var st = dashStats(allSongs()), q = qEntries(todayStr()), left = q.filter(function(e){ return!e.done; }).length;
     return [year+"년 "+month+"월 신청곡 "+st.total+"곡", "미검열 "+st.unc+"곡", q.length? "오늘 방송 편성 "+q.length+"곡 (남은 곡 "+left+"곡)" : "오늘 방송 편성 없음"]; },
   links:[["신청곡 목록","req"],["이벤트 목록","ev"],["방송 편성","q"],["대시보드","dash"]]}
];
function viewFromHash(){ var h = String(location.hash||"").replace(/^#/,""); return HOME_FEATURES.some(function(f){ return f.id===h; }) ? h : "home"; }
function maybeGuide(){
  if(curView!=="music") return;
  try{ if(!store.getItem("morningMusic.guideSeen") &&!songs.length &&!results.length &&!evYears().length &&!savedMonths().length) openGuide(); }catch(e){}
}
function featById(id){ return HOME_FEATURES.find(function(f){ return f.id===id; }); }
function go(view, fromHash){
  var f = (view==="admin" && admOK)? ADM_FEAT : featById(view); if(view!=="home" &&!f){ view = "home"; f = null; }
  if(curView==="admin" && view!=="admin"){ admOK = false; admCurPw=""; admPwShown=false; admLastActivity=0; if(admIdleTimer){ clearInterval(admIdleTimer); admIdleTimer=0; } }
  if(view!==curView){ var m1 = document.getElementById("bkmsg"), m2 = document.getElementById("bkmsgHome"); if(m1) m1.textContent = ""; if(m2) m2.textContent = ""; }   // 화면을 옮기면 이전 화면의 안내는 지움
  if(curView==="music" && view!=="music"){ try{ flushAllMemos(); }catch(e){} }
  if(curView==="club" && view!=="club"){ try{ ciFlush(); }catch(e){} try{ chFlush(); }catch(e){} }
  curView = view;
  document.getElementById("homeView").hidden = (view!=="home");
  HOME_FEATURES.forEach(function(x){ var el = document.getElementById(x.view); if(el) el.hidden = (view!==x.id); });
  var ae = document.getElementById("adminView"); if(ae) ae.hidden = (view!=="admin");
  document.title = view==="home"? "홈" : ((f && f.title) || APP_TITLE);
  if(!fromHash && view!=="admin"){ var want = view==="home"? "#home" : "#"+view; if(location.hash!==want) location.hash = want; }   // 관리자 화면은 주소(#)로 열 수 없게 주소를 바꾸지 않음
  if(view==="home") renderHome();
  else if(view==="music"){ try{ render(); }catch(e){} maybeGuide(); }
  else if(view==="club") clubTab(clubTabCur);
  else if(view==="board") boardTab(boardTabCur);
  else if(view==="files") filesTab(filesTabCur);
  window.scrollTo(0, 0);
  var root = document.getElementById(view==="home"? "homeView" : f.view), h1 = root && root.querySelector("h1"); if(h1){ h1.setAttribute("tabindex","-1"); try{ h1.focus({preventScroll:true}); }catch(e){} }
}

function openFeature(id, tab){ go(id); if(id==="music" && tab) showTab(tab); else if(id==="club" && tab) clubTab(tab); else if(id==="board" && tab) boardTab(tab); else if(id==="files" && tab) filesTab(tab); }
function renderHome(){
  var grid = document.getElementById("homeGrid"); if(!grid) return;
  var d = new Date(), wd = ["일","월","화","수","목","금","토"][d.getDay()];
  document.getElementById("homeDate").textContent = d.getFullYear()+"년 "+(d.getMonth()+1)+"월 "+d.getDate()+"일 "+wd+"요일";
  grid.innerHTML = HOME_FEATURES.map(function(f){
    var chips = []; try{ chips = loaded? f.chips() : []; }catch(e){}
    return '<div class="hcard"><button type="button" class="hopen" onclick="openFeature(\''+f.id+'\')"><span class="hicon" aria-hidden="true">'+f.icon+'</span><span class="hname">'+esc(f.name)+'</span><span class="hdesc">'+esc(f.desc)+'</span></button>'
      + (chips.length? '<div class="hchips">'+chips.map(function(c){ return '<span class="hchip">'+esc(c)+'</span>'; }).join("")+'</div>' : '')
      + '<div class="hlinks">'+f.links.map(function(l){ return '<button type="button" onclick="openFeature(\''+f.id+'\',\''+l[1]+'\')">'+esc(l[0])+'</button>'; }).join("")+'</div></div>';
  }).join("");
  var rows = [];
  var bki = (typeof bkElapsedInfo==="function")? bkElapsedInfo() : null;
  var lb = 0; try{ lb = parseInt(store.getItem("morningMusic.lastBackup"), 10) || 0; }catch(e){}
  if(bki){
    rows.push(['백업 파일', '<span class="bk-badge '+bki.cls+'">'+esc(bki.badge)+'</span>'+esc(bki.detail), '<button type="button" onclick="exportBackup()">지금 백업</button>']);
  } else {
    rows.push(['백업 파일', lb? '마지막으로 백업한 날 '+esc(fmtTime(lb)) : '아직 백업한 적이 없음. ‘파일 저장’ 카드의 “백업·복원”에서 받아 두기.', '<button type="button" onclick="openFeature(\'files\',\'fb\')">열기</button>']);
  }
  rows.push(['파일 보관함', fuFiles.length? '보관 파일 '+fuFiles.length+'개 · '+fmtSize(fuTotalBytes())+' / '+fuLimits().maxTotalMB+'MB (개별 최대 '+fuLimits().maxFileMB+'MB)' : '저장된 파일 없음 (개별 파일 최대 '+fuLimits().maxFileMB+'MB)', '<button type="button" onclick="openFeature(\'files\',\'fu\')">열기</button>']);
  if(typeof storageBackend!=="undefined" && storageBackend==="memory") rows.push(['저장 공간', '브라우저 저장을 쓸 수 없어 변경 내용이 닫으면 사라질 수 있음. 닫기 전에 백업하세요.', '<button type="button" onclick="showTextBackup()">텍스트 백업 열기</button>']);

  document.getElementById("homeStat").innerHTML = rows.map(function(r){ return '<div class="hs"><span class="hsl">'+r[0]+'</span><span class="hsm">'+r[1]+'</span>'+r[2]+'</div>'; }).join("");
  try{ renderUsage(); }catch(e){}
  try{ if(typeof renderHomeStorageBreak==="function") renderHomeStorageBreak(); }catch(e){}
}
var _autoUI33 = autoUI;
autoUI = function(){ _autoUI33.apply(this, arguments); if(curView==="home") renderHome(); };
window.addEventListener("hashchange", function(){ var v = viewFromHash(); if(v!==curView) go(v, true); });
(function(){   // 처음 보이는 화면: 주소 끝이 #music이면 앱, 아니면 홈 (데이터 로딩 뒤 startApp에서 go()로 마저 그림)
  var v = viewFromHash(), f = featById(v); curView = v; document.getElementById("homeView").hidden = (v!=="home"); HOME_FEATURES.forEach(function(x){ var el = document.getElementById(x.view); if(el) el.hidden = (v!==x.id); }); document.title = (v==="home")? "홈" : ((f && f.title) || APP_TITLE);
})();

/* ===== 방송반 정보 (기본 정보) ===== */
var CLUBKEY = "bcClub.club.v1", club = {info:{}, members:[], duty:[], weekly:{}, prefs:{}}, clubTabCur = "ci", ciT = 0;
var CLUB_INFO = [["name","방송반 이름"],["school","학교"],["teacher","담당 교사"],["tcontact","담당 교사 연락처"],["time","방송 시간 (예: 평일 오전 8:20)"],["room","방송실 위치"],["equip","장비 목록","t"],["notes","규칙·메모","t"]];
var WD = ["일","월","화","수","목","금","토"], WD_ORDER = [1,2,3,4,5];   // 당번표는 평일(월~금)만
function loadClub(){
  try{ var o = JSON.parse(cdb.get(CLUBKEY) || "{}") || {};
    club = {info:(o.info && typeof o.info==="object" &&!Array.isArray(o.info))? o.info : {}, members:Array.isArray(o.members)? o.members : [], duty:Array.isArray(o.duty)? o.duty : [],
            weekly:(o.weekly && typeof o.weekly==="object" &&!Array.isArray(o.weekly))? o.weekly : {},
            attendance:(o.attendance && typeof o.attendance==="object" &&!Array.isArray(o.attendance))? o.attendance : {},
            prefs:(o.prefs && typeof o.prefs==="object" &&!Array.isArray(o.prefs))? o.prefs : {}};
  }catch(e){ club = {info:{}, members:[], duty:[], weekly:{}, attendance:{}, prefs:{}}; }
  // 부원 명단 기능을 없애면서 당번의 부원 번호를 이름으로 바꿈 (저장돼 있던 명단 자료 자체는 지우지 않음)
  var nm={}; club.members.forEach(function(m){ nm[m.id]=m.name; });
  club.duty.concat(Object.keys(club.weekly).map(function(k){ return club.weekly[k]; })).forEach(function(e){ if(e) e.mids=(e.mids||[]).map(function(x){ return nm[x]||x; }); });
  try{ loadHov(); }catch(e){}
}
function saveClub(){ var ok = false; try{ ok = cdb.set(CLUBKEY, JSON.stringify(club)); }catch(e){} if(!ok) cdbFailed("방송반 정보"); }



function dutyOf(d){ return club.duty.find(function(x){ return x.d===d; }); }
function wdOf(d){ var p = d.split("-"); return new Date(parseInt(p[0],10), parseInt(p[1],10)-1, parseInt(p[2],10)).getDay(); }
function isWeekend(d){ var w = wdOf(d); return w===0 || w===6; }
function weeklyOf(d){ return isWeekend(d)? undefined : club.weekly[wdOf(d)]; }
function namesOf(ids){ return (ids||[]).filter(Boolean).join(", "); }

function dutyText(d){ return ""; }   // 당번표 기능 제거 (저장된 옛 자료는 지우지 않음)
function wdLabel(d){ var p = d.split("-"); return parseInt(p[1],10)+"월 "+parseInt(p[2],10)+"일 ("+WD[wdOf(d)]+")"; }
var cmPend = "", cmPendT = 0;
function clubRefresh(){ try{ boardRefresh(); }catch(e){} }
function clubConfirm(id, fn){   // 삭제 버튼: 한 번 누르면 ‘정말 삭제?’, 4초 안에 다시 누르면 삭제 (다른 목록과 같은 방식)
  clearTimeout(cmPendT);
  if(cmPend===id){ cmPend = ""; fn(); return; }
  cmPend = id; cmPendT = setTimeout(function(){ cmPend = ""; clubRefresh(); }, 4000); clubRefresh();
}
function clubTab(t){
  if(t==="cm"||t==="cd") t="ci";
  clubTabCur = t; cmPend = "";
  ["ci","ch","cl"].forEach(function(n){ var p = document.getElementById("pane-"+n), tb = document.getElementById("tab-"+n); if(p) p.hidden = (n!==t); if(tb) tb.setAttribute("aria-selected", n===t); });
  if(t==="ci") renderCi(); else if(t==="ch") renderCh(); else renderCl();
}

/* -- 부원 명단 -- */





var _cmPwTargetId = "";



var _memGate = {list:[], idx:0, done:{}, cb:null};











/* -- 당번표 (날짜별 + 요일별 기본 당번) -- */

function cdMsg(t, bad){ var m = document.getElementById("cdMsg"); if(m){ m.style.color = bad? "var(--bad)" : ""; m.textContent = t || ""; } }







function dayStr(d){ return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
// 새 학기 첫날: 3월 2일부터 첫 평일 (3·1절이 주말이면 대체공휴일도 건너뜀)

// 자동 채우기 기간: 올해분은 졸업식(없으면 12/20)까지, 겨울(12~2월)에는 새 학기 첫날~12/20도 함께







/* -- 기본 정보 -- */
function renderCi(){
  document.getElementById("ciBox").innerHTML = CLUB_INFO.map(function(f){
    var v = club.info[f[0]] || "", h = ' id="ci-'+f[0]+'" oninput="ciInput(\''+f[0]+'\',this.value)" onblur="ciFlush()"';
    return '<label class="lnkin">'+esc(f[1])+(f[2]==="t"? '<textarea'+h+' rows="4" maxlength="2000">'+esc(v)+'</textarea>' : '<input type="text"'+h+' value="'+esc(v)+'" maxlength="200" autocomplete="off">')+'</label>';
  }).join("");
}
function ciInput(k, v){
  if(String(v).trim()) club.info[k] = v; else delete club.info[k];
  var st = document.getElementById("ciSt"); if(st) st.textContent = "저장 중…";
  clearTimeout(ciT); ciT = setTimeout(ciFlush, 500);
}
function ciFlush(){ if(!ciT) return; clearTimeout(ciT); ciT = 0; saveClub(); var st = document.getElementById("ciSt"); if(st) st.textContent = "저장됨"; }
window.addEventListener("pagehide", ciFlush);
document.addEventListener("visibilitychange", function(){ if(document.hidden) ciFlush(); });

/* -- 인수인계 (메모 + 첨부 파일) -- */
var HOVKEY = "bcClub.handover.v1", HOVFILE = "bcClub.handover.file.", HOV_MAX_FILE = 2*1024*1024, HOV_MAX_TOTAL = 3*1024*1024, HOV_MAX_N = 10;   // localStorage 용량(보통 5MB 안팎)에 맞춘 한도
var hov = {memo:"", html:"", files:[]}, chT = 0, hovSkip = [], hovRestored = 0;
function loadHov(){
  try{ var o = JSON.parse(cdb.get(HOVKEY) || "{}") || {};
    var memo0 = (typeof o.memo==="string"? o.memo : ""), html0 = (typeof o.html==="string")? chSanitize(o.html) : textToHtml(memo0);
    hov = {memo:(typeof o.html==="string" ? htmlToText(html0) : memo0), html:html0, files:(Array.isArray(o.files) ? o.files : []).filter(function(f){ return f && /^[A-Za-z0-9_.\-]{1,80}$/.test(String(f.id||"")) && f.name; })
.map(function(f){ return {id:String(f.id), name:String(f.name).slice(0,200), size:Number(f.size)||0, type:String(f.type||""), at:Number(f.at)||0}; })};
  }catch(e){ hov = {memo:"", html:"", files:[]}; }
}
function saveHov(){ var ok = false; try{ ok = cdb.set(HOVKEY, JSON.stringify(hov)); }catch(e){} if(!ok) cdbFailed("인수인계 메모"); }
function fmtSize(n){ return n>=1048576? (n/1048576).toFixed(1)+"MB" : n>=1024? Math.round(n/1024)+"KB" : n+"B"; }
function chMsg(t, bad){ var m = document.getElementById("chMsg"); if(m){ m.style.color = bad? "var(--bad)" : ""; m.textContent = t || ""; } }
function chFlush(){ if(!chT) return; clearTimeout(chT); chT = 0; saveHov(); var st = document.getElementById("chSt"); if(st) st.textContent = "저장됨"; }
window.addEventListener("pagehide", chFlush);
document.addEventListener("visibilitychange", function(){ if(document.hidden) chFlush(); });
function renderCh(){
  var m = document.getElementById("chMemo"); if(m && document.activeElement!==m && chShown!==hov.html){ m.innerHTML = chSanitize(hov.html || ""); chShown = hov.html; if(m.toggleAttribute) m.toggleAttribute("data-empty",!(hov.memo||"").trim()); } chCount(hov.memo || "");
  var total = hov.files.reduce(function(a, f){ return a + f.size; }, 0);
  document.getElementById("chSum").textContent = hov.files.length? "첨부 "+hov.files.length+"개 · 합계 "+fmtSize(total)+" / "+fmtSize(HOV_MAX_TOTAL) : "첨부한 파일이 없음.";
  document.getElementById("chList").innerHTML = hov.files.map(function(f){ var pend = (cmPend===f.id);
    return '<li class="cmrow"><div><div class="name">'+esc(f.name)+'</div><div class="ptime">'+esc(fmtSize(f.size))+(f.at? ' · '+esc(stamp(f.at)) : '')+'</div></div>'
      + '<div class="rowact"><button type="button" onclick="chOpen(\''+f.id+'\')">열어보기</button><button type="button" onclick="chGet(\''+f.id+'\')">내려받기</button><button type="button" class="del'+(pend?' sure':'')+'" onclick="chDel(\''+f.id+'\')" aria-label="삭제">'+(pend?'정말 삭제?':'삭제')+'</button></div>'
      + (pend? '<div class="cmwarn" role="alert">‘'+esc(f.name)+'’ 파일을 삭제 진행? 복구 불가.</div>' : '')+'</li>'; }).join("");
}
function chOpen(id){
  var f = hov.files.find(function(x){ return x.id===id; }), d = f? cdb.get(HOVFILE+id) : null;
  if(!f ||!d){ chMsg("파일을 찾을 수 없음.", true); return; }
  try{
    var b64 = d.slice(d.indexOf(",")+1), bin = atob(b64), u = new Uint8Array(bin.length);
    for(var k=0;k<bin.length;k++) u[k] = bin.charCodeAt(k);
    var blob = new Blob([u], {type:f.type || "application/octet-stream"});
    openBlobViewer(blob, {name:f.name, type:f.type||"", size:f.size||blob.size, cat:"인수인계", at:f.at||0, memo:""}, function(){ chGet(id); });
  }catch(e){ chMsg("파일을 열기 실패.", true); }
}
function chAdd(inp){
  var fl = Array.prototype.slice.call(inp.files || []); inp.value = ""; if(!fl.length) return;
  var bad = [], ok = 0;
  (function next(i){
    if(i>=fl.length){ chMsg(ok? ok+"개를 첨부완료."+(bad.length? " ("+bad.join(" / ")+")" : "") : bad.join(" / "),!ok && bad.length>0); renderCh(); return; }
    var f = fl[i], total = hov.files.reduce(function(a, x){ return a + x.size; }, 0);
    if(hov.files.length>=HOV_MAX_N){ bad.push("파일은 "+HOV_MAX_N+"개까지 추가 가능"); return next(fl.length); }
    if(f.size>HOV_MAX_FILE){ bad.push("‘"+f.name+"’은 "+fmtSize(HOV_MAX_FILE)+"를 초과"); return next(i+1); }
    if(total+f.size>HOV_MAX_TOTAL){ bad.push("‘"+f.name+"’을 넣으면 전체 "+fmtSize(HOV_MAX_TOTAL)+"를 초과"); return next(i+1); }
    var r = new FileReader();
    r.onload = function(){ var id = uid(); if(!cdb.set(HOVFILE+id, String(r.result))){ bad.push("‘"+f.name+"’: 방송반 저장 공간(localStorage)이 부족해서 저장 실패"); return next(i+1); } hov.files.push({id:id, name:f.name, size:f.size, type:f.type||"", at:Date.now()}); saveHov(); ok++; next(i+1); };
    r.onerror = function(){ bad.push("‘"+f.name+"’을 읽기 실패"); next(i+1); };
    r.readAsDataURL(f);
  })(0);
}
function chGet(id){
  var f = hov.files.find(function(x){ return x.id===id; }), d = f? cdb.get(HOVFILE+id) : null;
  if(!f ||!d){ chMsg("파일을 찾을 수 없음.", true); return; }
  try{
    var b64 = d.slice(d.indexOf(",")+1), bin = atob(b64), u = new Uint8Array(bin.length);
    for(var k=0;k<bin.length;k++) u[k] = bin.charCodeAt(k);
    var url = URL.createObjectURL(new Blob([u], {type:f.type || "application/octet-stream"})), a = document.createElement("a");
    a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
  }catch(e){ chMsg("파일을 내려받지 실패.", true); }
}
function chDel(id){
  var f = hov.files.find(function(x){ return x.id===id; }); if(!f) return;
  clubConfirm(id, function(){ try{ cdb.remove(HOVFILE+id); }catch(e){} hov.files = hov.files.filter(function(x){ return x.id!==id; }); saveHov(); chMsg("파일 삭제 완료."); renderCh(); });
}

/* -- 다른 화면과 연결: 방송 편성의 당번 표시, 홈 카드 -- */
var _renderQ34 = renderQ;
renderQ = function(){ _renderQ34.apply(this, arguments); var e = document.getElementById("qduty"); if(e){ var t = dutyText(qDate); e.textContent = t? "방송 당번: "+t : ""; } };
HOME_FEATURES.push({id:"club", view:"clubView", icon:"📻", name:"방송반 정보", title:"방송반 정보",
  desc:"담당 교사·방송 시간·장비 같은 방송반의 기본 정보, 인수인계 메모와 방송 일지를 모아 모아 관리.",
  chips:function(){ var lg = Object.keys(bcLog.logs||{}).length; return [club.info.name || "방송반", lg? "방송 일지 "+lg+"건" : "체크리스트 "+bcLog.items.length+"항목"]; },
  links:[["기본 정보","ci"],["인수인계","ch"],["방송 일지","cl"]]});

/* -- 백업·복원 -- */
function buildClubSheets(wb){
  function add(name, rows, cols){ if(rows.length<2) return; var ws = XLSX.utils.aoa_to_sheet(rows); ws["!cols"] = cols.map(function(w){ return {wch:w}; }); XLSX.utils.book_append_sheet(wb, ws, name); }
  var ci = [["항목","내용"]]; CLUB_INFO.forEach(function(f){ if(club.info[f[0]]) ci.push([f[1], club.info[f[0]]]); }); add("방송반정보", ci, [30,50]);
  if(hov.memo || hov.html){ var hm = [["항목","내용"]]; for(var hi=0; hi<hov.memo.length; hi+=30000) hm.push(["메모", hov.memo.slice(hi, hi+30000)]); var hh = hov.html || ""; for(var hj=0; hj<hh.length; hj+=30000) hm.push(["서식", hh.slice(hj, hj+30000)]); add("방송반인수인계", hm, [10,80]); }   // 메모(글자만)와 서식(굵게·크기·목록)을 함께 저장   // 엑셀 셀 한도 때문에 30,000자씩 나눔
  if(hov.files.length){   // 첨부 파일: 저장된 data URL 문자열을 30,000자씩 나눠 한 줄에 한 조각씩 (파일 ID·조각 번호로 다시 이어 붙임)
    var hf = [["파일 ID","파일명","종류","크기(바이트)","첨부 시각(ms)","조각","데이터"]];
    hov.files.forEach(function(f){ var d = ""; try{ d = cdb.get(HOVFILE+f.id) || ""; }catch(e){} if(!d) return; for(var p=0, k=1; p<d.length; p+=30000, k++) hf.push([f.id, f.name, f.type||"", f.size, f.at||0, k, d.slice(p, p+30000)]); });
    add("방송반인수인계파일", hf, [14,28,18,12,14,6,40]);
  }
}
function restoreClubSheet(nm, rows){   // 방송반 시트면 합쳐 넣고 넣은 건수를, 아니면 -1
  var n = 0, body = rows.slice(1); function s(v){ return String(v==null? "" : v).trim(); }
  function idsOf(txt){ return s(txt).split(/\s*\/\s*/).filter(Boolean); }
  if(nm==="방송반인수인계"){
    var ht = body.filter(function(r){ return s(r[0])==="메모"; }).map(function(r){ return String(r[1]==null? "" : r[1]); }).join(""),
        hh = body.filter(function(r){ return s(r[0])==="서식"; }).map(function(r){ return String(r[1]==null? "" : r[1]); }).join("");
    if(!hov.memo &&!hov.html){
      if(hh){ hov.html = chSanitize(hh); hov.memo = htmlToText(hov.html); } else if(ht){ hov.memo = ht; hov.html = textToHtml(ht); } else return 0;
      saveHov(); try{ renderCh(); }catch(e){} return 1;
    }
    return 0;
  }
  if(nm==="방송반인수인계파일"){   // 조각을 파일별로 이어 붙여 되살림 (이미 있는 파일·한도를 넘는 파일은 건너뛰고 알려 줌)
    var g = {}, order = [];
    body.forEach(function(r){ var id = s(r[0]); if(!/^[A-Za-z0-9_.\-]{1,80}$/.test(id)) return; var o = g[id]; if(!o){ o = g[id] = {id:id, name:s(r[1]), type:s(r[2]), size:Number(r[3])||0, at:Number(r[4])||0, parts:[]}; order.push(id); } o.parts.push([Number(r[5])||0, String(r[6]==null ? "" : r[6])]); });
    order.forEach(function(id){
      var o = g[id]; if(!o.name) return;
      if(hov.files.some(function(f){ return f.id===id || (f.name===o.name && f.size===o.size); })) return;
      o.parts.sort(function(a,b){ return a[0]-b[0]; }); var d = o.parts.map(function(p){ return p[1]; }).join("");
      if(!/^data:[^,]*;base64,/.test(d)){ hovSkip.push("‘"+o.name+"’ 데이터가 데이터 오류"); return; }
      var size = o.size || Math.round((d.length - d.indexOf(",") - 1)*3/4), total = hov.files.reduce(function(a, x){ return a + x.size; }, 0);
      if(hov.files.length>=HOV_MAX_N){ hovSkip.push("‘"+o.name+"’ 파일은 "+HOV_MAX_N+"개까지만 추가 가능"); return; }
      if(size>HOV_MAX_FILE){ hovSkip.push("‘"+o.name+"’은 "+fmtSize(HOV_MAX_FILE)+"를 초과"); return; }
      if(total+size>HOV_MAX_TOTAL){ hovSkip.push("‘"+o.name+"’을 넣으면 전체 "+fmtSize(HOV_MAX_TOTAL)+"를 초과"); return; }
      if(!cdb.set(HOVFILE+id, d)){ hovSkip.push("‘"+o.name+"’을 저장 실패 (방송반 저장 공간 부족)"); return; }
      hov.files.push({id:id, name:o.name.slice(0,200), size:size, type:o.type, at:o.at}); hovRestored++;
    });
    if(hovRestored){ saveHov(); try{ renderCh(); }catch(e){} } return 0;
  }
  if(nm==="방송반정보"){
    body.forEach(function(r){ var f = CLUB_INFO.find(function(x){ return x[1]===s(r[0]); }), v = s(r[1]); if(f && v &&!club.info[f[0]]){ club.info[f[0]] = v; n++; } });
    if(n) saveClub(); return n;
  }
  if(nm==="방송반부원") return 0;   // 예전 백업의 부원 시트는 건너뜀
  if(nm==="방송반당번"){
    body.forEach(function(r){
      var d = s(r[0]); if(!/^\d{4}-\d{2}-\d{2}$/.test(d) || dutyOf(d) || isWeekend(d)) return;
      var ids = idsOf(r[1]), memo = s(r[2]); if(!ids.length &&!memo) return; club.duty.push({id:uid(), d:d, mids:ids, memo:memo}); n++;
    });
    if(n) saveClub(); return n;
  }
  if(nm==="방송반요일당번"){
    body.forEach(function(r){
      var k = WD.indexOf(s(r[0])); if(k<1 || k>5 || club.weekly[k]) return; var ids = idsOf(r[1]), memo = s(r[2]); if(!ids.length &&!memo) return;
      club.weekly[k] = {mids:ids, memo:memo}; n++;
    });
    if(n) saveClub(); return n;
  }
  return -1;
}
function restoreClubObj(o){   // 텍스트 백업: 부원 번호가 달라질 수 있어 (이름·학년·반)으로 맞춰 합침
  if(!o || typeof o!=="object") return 0; var n = 0, map = {};
  if(o.info && typeof o.info==="object") Object.keys(o.info).forEach(function(k){ if(o.info[k] &&!club.info[k]){ club.info[k] = o.info[k]; n++; } });
  (Array.isArray(o.members)? o.members : []).forEach(function(m){ if(m && m.id) map[m.id]=m.name; });   // 예전 백업: 번호 → 이름
  (Array.isArray(o.duty)? o.duty : []).forEach(function(e){
    if(!e || !/^\d{4}-\d{2}-\d{2}$/.test(e.d||"") || dutyOf(e.d) || isWeekend(e.d)) return;
    var ids = (e.mids||[]).map(function(x){ return map[x]||x; }).filter(Boolean); if(!ids.length &&!e.memo) return;
    club.duty.push({id:uid(), d:e.d, mids:ids, memo:e.memo||""}); n++;
  });
  if(o.weekly && typeof o.weekly==="object") Object.keys(o.weekly).forEach(function(k){
    var w = o.weekly[k]; if(!w || club.weekly[k] || !/^[1-5]$/.test(k)) return;
    var ids = (w.mids||[]).map(function(x){ return map[x]||x; }).filter(Boolean); if(!ids.length &&!w.memo) return; club.weekly[k] = {mids:ids, memo:w.memo||""}; n++;
  });
  if(o.attendance && typeof o.attendance==="object"){
    club.attendance = club.attendance || {};
    Object.keys(o.attendance).forEach(function(d){
      if(!/^\d{4}-\d{2}-\d{2}$/.test(d) || !o.attendance[d] || typeof o.attendance[d]!=="object") return;
      club.attendance[d] = club.attendance[d] || {};
      Object.keys(o.attendance[d]).forEach(function(oldMid){
        var nm = map[oldMid]; if(!nm || club.attendance[d][nm]) return;
        var rec = o.attendance[d][oldMid]; if(!rec || typeof rec!=="object") return;
        club.attendance[d][nm] = {status:rec.status||"", subId:(rec.subId && map[rec.subId])? map[rec.subId] : "", note:String(rec.note||"")};
        n++;
      });
    });
  }
  if(n) saveClub(); return n;
}

/* ===== 방송반 정보 저장소: IndexedDB가 아니라 localStorage에 저장 (나머지 앱 데이터는 그대로 IndexedDB) =====
   - 키 이름은 "bcClub."로 시작해서, 앱이 시작할 때 "morningMusic."로 시작하는 localStorage 값을 IndexedDB로 옮기는 기존 동작과 섞이지 않음.
   - 예전 버전(IndexedDB에 저장)의 방송반 정보는 처음 열 때 자동으로 옮겨 오고, 옮기지 못한 것은 예전 자리에서 그대로 읽어요. */
var CDB_PREFIX = "bcClub.", cdbMem = {}, cdbOK = true, cdbErr = "", cdbFallback = false;
(function(){ try{ var ls = window.localStorage; for(var i=0; i<ls.length; i++){ var k = ls.key(i); if(k && k.indexOf(CDB_PREFIX)===0) cdbMem[k] = ls.getItem(k); } }catch(e){ cdbOK = false; } })();
function cdbLegacyKey(k){ return k.replace(/^bcClub\./, "morningMusic."); }
function cdbShow(){ var w = document.getElementById("clubWarn"); if(w){ w.textContent = cdbErr; w.hidden =!cdbErr; } }
function cdbFailed(what){ cdbErr = (what || "방송반 정보")+"를 이 브라우저에 저장 실패. 저장 공간이 가득 찼거나 브라우저가 저장을 막고 있음. 백업을 받아 두기."; cdbShow(); }
var cdb = {
  get: function(k){
    try{ var lv = store.getItem(cdbLegacyKey(k)); if(lv!==null) return lv; }catch(e){}
    if(Object.prototype.hasOwnProperty.call(cdbMem, k)) return cdbMem[k];   // 아직 옮기지 못한 예전 저장 위치
    return null;
  },
  set: function(k, v){   // 저장에 성공하면 true
    v = String(v); var quota = false;
    try{
      window.localStorage.setItem(k, v);
      if(window.localStorage.getItem(k)!==v) throw new Error("verify");
    }catch(e){
      quota =!!(e && (e.name==="QuotaExceededError" || e.name==="NS_ERROR_DOM_QUOTA_REACHED" || e.code===22 || e.code===1014));
      if(quota){ /* 기존 사본은 대체 저장이 성공할 때까지 보존 */ }   // localStorage 한도를 넘으면 IndexedDB에 대신 저장 (옛 값이 남아 되살아나지 않도록 localStorage의 옛 값은 지움)
      // localStorage 자체를 쓸 수 없는 브라우저(예: 일부 file:// 설정): 데이터를 잃지 않도록 앱 기본 저장소(IndexedDB)에 대신 저장
      try{ store.setItem(cdbLegacyKey(k), v); cdbMem[k]=v; cdbFallback = true; cdbOK = true; if(cdbErr){ cdbErr = ""; cdbShow(); } try{ if(loaded && typeof schedAuto==="function") schedAuto(); }catch(x){} return true; }catch(e2){ cdbOK = false; return false; }
    }
    cdbMem[k] = v; cdbOK = true;
    try{ if(store.getItem(cdbLegacyKey(k))!==null) store.removeItem(cdbLegacyKey(k)); }catch(e){}   // 새 저장소에 안전하게 들어갔을 때만 예전 복사본을 지움
    if(cdbErr){ cdbErr = ""; cdbShow(); }
    try{ if(loaded && typeof schedAuto==="function") schedAuto(); }catch(e){}   // 방송반 정보가 바뀌어도 자동 백업이 돌도록
    return true;
  },
  remove: function(k){
    delete cdbMem[k];
    try{ window.localStorage.removeItem(k); }catch(e){}
    try{ store.removeItem(cdbLegacyKey(k)); }catch(e){}
    try{ if(loaded && typeof schedAuto==="function") schedAuto(); }catch(e){}
  },
  usage: function(){ var n = 0; Object.keys(cdbMem).forEach(function(k){ n += k.length + String(cdbMem[k]).length; }); return n; }
};
function cdbMigrate(){   // 예전 저장 위치(IndexedDB)의 방송반 정보·첨부 파일을 새 저장소로 옮김. 못 옮긴 것은 그대로 두고 계속 읽음
  var keys = [CLUBKEY, HOVKEY]; try{ hov.files.forEach(function(f){ keys.push(HOVFILE+f.id); }); }catch(e){}
  keys.forEach(function(k){
    if(Object.prototype.hasOwnProperty.call(cdbMem, k) && store.getItem(cdbLegacyKey(k))===null) return;
    var v = null; try{ v = store.getItem(cdbLegacyKey(k)); }catch(e){} if(v===null) return;
    cdb.set(k, v);
  });
}

/* ---- 인수인계 메모: 서식 있는 편집기 (굵게·글씨 크기·번호/글머리) ---- */
var CH_MAX = 30000, chRange = null, chShown = null;
function textToHtml(t){ var s = String(t==null? "" : t); if(!s) return ""; return s.split("\n").map(function(l){ return "<div>"+(l? esc(l) : "<br>")+"</div>"; }).join(""); }
function chSanitize(html){   // 허용한 서식(굵게·기울임·밑줄·목록·글씨 크기)만 남기고 나머지는 모두 제거
  var doc; try{ doc = new DOMParser().parseFromString("<body>"+String(html==null ? "" : html)+"</body>", "text/html"); }catch(e){ return textToHtml(String(html||"").replace(/<[^>]*>/g, "")); }
  var ALLOW = {B:1, I:1, U:1, BR:1, DIV:1, P:1, UL:1, OL:1, LI:1, SPAN:1};
  function clean(node){
    var out = "";
    Array.prototype.forEach.call(node.childNodes, function(n){
      if(n.nodeType===3){ out += esc(n.nodeValue); return; }
      if(n.nodeType!==1) return;
      var tag = n.tagName;
      if(tag==="SCRIPT" || tag==="STYLE") return;
      var inner = clean(n);
      if(tag==="STRONG") tag = "B"; else if(tag==="EM") tag = "I";
      if(tag==="FONT"){ var fz = parseInt(n.getAttribute("size"), 10); out += (fz>=1 && fz<=7)? '<span data-fs="'+fz+'">'+inner+'</span>' : inner; return; }
      if(!ALLOW[tag]){ out += inner; return; }
      if(tag==="BR"){ out += "<br>"; return; }
      var attr = "";
      if(tag==="SPAN"){ var fs = parseInt(n.getAttribute("data-fs"), 10); if(fs>=1 && fs<=7) attr = ' data-fs="'+fs+'"'; else{ out += inner; return; } }
      if(tag==="UL" && /(^|\s)dash(\s|$)/.test(n.getAttribute("class")||"")) attr = ' class="dash"';
      var lt = tag.toLowerCase(); out += "<"+lt+attr+">"+inner+"</"+lt+">";
    });
    return out;
  }
  return clean(doc.body);
}
function htmlToText(html){   // 서식 없는 글(백업·검색용). 목록은 "1. ", "- ", "• " 머리표가 붙은 줄이 됨
  var doc;
  try{ doc = new DOMParser().parseFromString("<body>"+chSanitize(html || "")+"</body>", "text/html"); }
  catch(e){ return String(html || "").replace(/<[^>]*>/g, "").replace(/\u00a0/g, " "); }
  var d = doc.body, lines = [], cur = "";
  function flush(){ lines.push(cur); cur = ""; }
  function walk(n){
    if(n.nodeType===3){ cur += n.nodeValue; return; }
    if(n.nodeType!==1) return; var tag = n.tagName;
    if(tag==="BR"){ flush(); return; }
    if(tag==="UL" || tag==="OL"){
      if(cur) flush(); var i = 0, dash = /(^|\s)dash(\s|$)/.test(n.getAttribute("class")||"");
      Array.prototype.forEach.call(n.children, function(c){ if(c.tagName!=="LI") return; i++; if(cur) flush(); cur += tag==="OL"? i+". " : (dash? "- " : "• "); Array.prototype.forEach.call(c.childNodes, walk); if(cur) flush(); });
      return;
    }
    var block = (tag==="DIV" || tag==="P"); if(block && cur) flush();
    Array.prototype.forEach.call(n.childNodes, walk);
    if(block && cur) flush();
  }
  Array.prototype.forEach.call(d.childNodes, walk); if(cur) flush();
  return lines.join("\n").replace(/\u00a0/g, " ");
}
document.addEventListener("selectionchange", function(){
  var el = document.getElementById("chMemo"), s = window.getSelection? window.getSelection() : null;
  if(el && s && s.rangeCount && el.contains(s.anchorNode)) chRange = s.getRangeAt(0).cloneRange();
});
function chRestore(){ var el = document.getElementById("chMemo"); if(!el) return false; el.focus(); try{ if(chRange){ var s = window.getSelection(); s.removeAllRanges(); s.addRange(chRange); } }catch(e){} return true; }
function chExec(cmd, val){ try{ return document.execCommand(cmd, false, val==null? null : val); }catch(e){ return false; } }
function chCurList(){
  var s = window.getSelection? window.getSelection() : null, el = document.getElementById("chMemo"); if(!s ||!s.rangeCount ||!el) return null;
  var n = s.anchorNode; while(n && n!==el){ if(n.nodeType===1 && (n.tagName==="UL" || n.tagName==="OL")) return n; n = n.parentNode; } return null;
}
function chFmt(cmd){ if(!chRestore()) return; chExec(cmd); chInput(); }
function chSize(v){ if(!v) return; if(chRestore()){ chExec("fontSize", v); chInput(); } var s = document.getElementById("chSize"); if(s) s.value = ""; }
function chList(kind){   // ol: 1. 2. 3. / ul: • / dash: -
  if(!chRestore()) return; var cur = chCurList(), isDash =!!(cur && cur.classList && cur.classList.contains("dash"));
  if(kind==="ol"){ chExec("insertOrderedList"); }
  else if(kind==="ul"){ if(cur && cur.tagName==="UL" && isDash){ cur.classList.remove("dash"); chInput(); return; } chExec("insertUnorderedList"); }
  else{ if(cur && cur.tagName==="UL" &&!isDash){ cur.classList.add("dash"); chInput(); return; } chExec("insertUnorderedList"); }
  var now = chCurList(); if(now){ if(now.tagName==="UL"){ if(kind==="dash") now.classList.add("dash"); else now.classList.remove("dash"); } else now.classList.remove("dash"); }
  chInput();
}
function chPaste(e){   // 붙여 넣을 때 다른 곳의 서식·그림이 딸려 오지 않게 글자만 넣음
  var cd = e.clipboardData || window.clipboardData; if(!cd) return; e.preventDefault();
  var t = cd.getData("text/plain") || cd.getData("text") || ""; chExec("insertText", t);
}
function chCount(txt){ var c = document.getElementById("chCnt"); if(c){ c.textContent = txt.length.toLocaleString()+" / "+CH_MAX.toLocaleString()+"자"; c.style.color = txt.length>CH_MAX? "var(--bad)" : ""; } }
function chInput(){
  var el = document.getElementById("chMemo"); if(!el) return;
  var html = chSanitize(el.innerHTML), text = htmlToText(html);
  if(text.length>CH_MAX){ chCount(text); chMsg("메모는 "+CH_MAX.toLocaleString()+"자까지 사용 가능. 방금 입력은 취소완료.", true); chExec("undo"); return; }
  hov.html = html; hov.memo = text; chShown = html; chCount(text); if(el.toggleAttribute) el.toggleAttribute("data-empty",!text.trim());
  var st = document.getElementById("chSt"); if(st) st.textContent = "저장 중…";
  clearTimeout(chT); chT = setTimeout(chFlush, 500);
}

/* ---- 신청곡 목록에서 이벤트곡 등록 ---- */
function qeEvents(){ try{ return getEv(year); }catch(e){ return []; } }
function qeSync(){
  var kind = document.getElementById("kind"), p = document.getElementById("qePanel"); if(!kind ||!p) return;
  var on = (kind.value==="event"); p.hidden =!on; if(on) qeFill();
}
function qeFill(){
  var sel = document.getElementById("qeEv"), none = document.getElementById("qeNone"), box = document.getElementById("qeFields"); if(!sel) return;
  var evs = qeEvents().filter(function(e){ return !evIsEnded(e); }), cur = sel.value, first = year+"-"+pad2(month)+"-01", last = year+"-"+pad2(month)+"-31";
  var ov = evs.filter(function(e){ return (!e.start || e.start<=last) && (!e.end || e.end>=first); }), rest = evs.filter(function(e){ return ov.indexOf(e)<0; });
  function opt(e){ return '<option value="'+esc(e.id)+'">'+esc(e.name)+(e.start ? ' ('+esc(e.start.slice(5).replace("-","/"))+(e.end && e.end!==e.start ? '~'+esc(e.end.slice(5).replace("-","/")) : '')+')' : '')+'</option>'; }
  sel.innerHTML = ov.map(opt).join("") + rest.map(opt).join("");
  if(cur && evs.some(function(e){ return e.id===cur; })) sel.value = cur;
  none.hidden = evs.length>0; box.hidden = evs.length===0;
}
function qeSubmit(){
  var $ = function(id){ return document.getElementById(id); }, am = $("amsg");
  function say(t, bad){ if(am){ am.style.color = bad? "var(--bad)" : ""; am.textContent = t; } }
  var title = tidyStr($("title").value), artist = tidyStr($("artist").value), cls = tidyStr($("qeCls").value), person = tidyStr($("qePerson").value), evId = $("qeEv").value;
  if(!title){ say("곡명 입력 필요.", true); $("title").focus(); return; }
  var ev = evById(evId); if(!ev){ say("이벤트를 먼저 선택 필요. 이벤트가 없으면 ‘이벤트 추가하기’로 먼저 등록 필요.", true); return; }
  if(!cls){ say("이벤트곡은 학년-반 입력 필요. (예: 2-3)", true); $("qeCls").focus(); return; }
  evOpen = evId; renderE();   // 이벤트 목록의 입력 칸을 만든 뒤, 이벤트 목록과 똑같은 등록 과정(중복 확인 포함)을 그대로 사용
  function put(id, v){ var el = $(id); if(el) el.value = v; }
  put("evCls", cls); put("evPerson", person); put("evTitle", title); put("evArtist", artist); put("evKind", $("qeKind").value); put("evRes", "");
  var reqMin = $("reqMin").value.trim();
  put("evReqHour", $("reqHour").value); put("evReqMin", reqMin);
  var before = ev.entries.length; $("emsg") && ($("emsg").textContent = "");
  addEntry({preventDefault:function(){}}, evId);
  var em = $("emsg")? $("emsg").textContent : "";
  if(ev.entries.length>before){
    say("이벤트 ‘"+ev.name+"’에 ‘"+title+"’을 "+cls+" 신청으로 등록 완료."+(em? " "+em : ""));
    $("title").value = ""; $("artist").value = ""; $("qePerson").value = ""; $("title").focus();   // 이벤트·학년-반은 이어서 넣기 쉽게 남김
  }else if(em) say(em, true);
}
addSongHooks.intercept = function(e){   // 신청 종류가 이벤트면 이벤트 등록으로
  var k = document.getElementById("kind");
  if(!(k && k.value==="event")) return false;
  if(e && e.preventDefault) e.preventDefault();
  qeSubmit(); return true;
};
(function(){ var k = document.getElementById("kind"); if(k) k.addEventListener("change", qeSync); })();

/* ===== 설정 (⚙): 전체 설정은 홈에서, 기능별 설정은 각 기능에서 ===== */
var SETKEY = "morningMusic.settings.v1", settings = {music:{}, board:{}, files:{}};
function loadSettings(){
  try{ var o = JSON.parse(store.getItem(SETKEY) || "{}"); settings = (o && typeof o==="object" &&!Array.isArray(o))? o : {}; }catch(e){ settings = {}; }
  ["music","board","files"].forEach(function(k){ if(!settings[k] || typeof settings[k]!=="object" || Array.isArray(settings[k])) settings[k] = {}; });
}
function saveSettings(){ try{ store.setItem(SETKEY, JSON.stringify(settings)); }catch(e){ console.warn("저장 실패", e); } }
function pref(scope, key, def){
  var o = scope==="club"? club.prefs : scope==="home"? settings : settings[scope]; var v = o? o[key] : undefined;
  return v===undefined? def : v;
}
function setPref(scope, key, val){
  var o; if(scope==="club"){ club.prefs = club.prefs || {}; o = club.prefs; } else if(scope==="home") o = settings; else{ settings[scope] = settings[scope] || {}; o = settings[scope]; }
  if(val==="" || val==null) delete o[key]; else o[key] = val;
  if(scope==="club") saveClub(); else saveSettings();
  applyPrefs(scope, key);
}
function applyLook(){
  applySeason();
  var root = document.documentElement;
  root.setAttribute("data-theme", "light");
  root.style.setProperty("--fsk", {sm:0.9, lg:1.15, xl:1.3}[settings.fs] || 1);
  root.style.setProperty("--chfs", {sm:".85rem", lg:"1.2rem"}[pref("club","memoFs","")] || "1rem");
}
function applyPrefs(scope, key){
  applyLook();
  if(scope==="music" && key==="sort"){ sortMode = pref("music","sort","reg"); var ss = document.getElementById("sortSel"); if(ss) ss.value = sortMode; try{ render(); }catch(e){} }
  else if(scope==="club"){ try{ clubRefresh(); }catch(e){} }
  else if(scope==="board"){ try{ boardRefresh(); renderHomeNotice(); }catch(e){} }
}
function backendName(){ return {indexeddb:"IndexedDB", localstorage:"localStorage(대체 저장)", memory:"저장 안 됨(임시)"}[storageBackend] || storageBackend; }
function setAutoBtn(){
  if(!window.showSaveFilePicker){ var m = document.getElementById("setHomeMsg"); if(m) m.textContent = "이 브라우저에서는 자동 백업을 쓸 수 없음. Chrome 또는 Edge에서 열기."; return; }
  if(!autoH) pickAutoFile(); else if(!autoGranted) autoAllow(); else{ var m2 = document.getElementById("setHomeMsg"); if(m2) m2.textContent = "자동 백업이 켜져 있음. 파일: "+autoH.name; }
}
function _macSyncSettingsUI(){
  var $ = function(id){ return document.getElementById(id); };
  try{ renderSeasonSettings(); }catch(e){}
  if($("sGrad")) $("sGrad").value = club.info.graduation || "";
  if($("sHomeFs")) $("sHomeFs").value = settings.fs || "";
  if($("sHomeWidget")) $("sHomeWidget").checked = (settings.showWidget !== false);
  if($("sHomeInfo")) $("sHomeInfo").textContent = "앱 데이터(신청곡·이벤트·보드 등): "+backendName()+" · 방송반 정보: "+(cdbFallback? "IndexedDB (localStorage를 쓸 수 없거나 한도를 넘은 항목을 대신 저장 중)" : "localStorage")+(cdbOK? "" : " (지금은 저장 불가)");
  if($("sHomeAuto")) $("sHomeAuto").textContent = !window.showSaveFilePicker? "자동 백업 (이 브라우저는 지원 안 함)" : !autoH? "자동 백업 파일 지정" : !autoGranted? "자동 백업 권한 허용" : "자동 백업 켜짐 ("+autoH.name+")";
  if($("setHomeMsg")) $("setHomeMsg").textContent = "";
}
function openSettings(scope){
  var $ = function(id){ return document.getElementById(id); };
  if(scope==="home"){
    _macSyncSettingsUI();
    if(typeof macWinOpen==="function" && document.getElementById("settingsView")){
      macWinOpen("settings");
    }else{
      openD("setHomeDlg");
    }
  }else if(scope==="music"){
    $("sMusicSort").value = pref("music","sort","reg"); openD("setMusicDlg");
  }else if(scope==="club"){
    $("sClubFs").value = pref("club","memoFs","");
    var kb = Math.round(cdb.usage()*2/1024); $("sClubInfo").textContent = (cdbFallback? "localStorage를 쓸 수 없거나 한도를 넘은 방송반 정보를 앱 기본 저장소(IndexedDB)에 대신 저장하고 있음." : "방송반 정보는 이 브라우저의 localStorage에 저장됨. 현재 약 "+kb.toLocaleString()+"KB 사용 중. (브라우저 한도는 보통 5MB 안팎.)"); $("sClubMsg").textContent = ""; openD("setClubDlg");
  }else if(scope==="board"){
    $("sBoardDone").checked =!!pref("board","hideDone",false); $("sBoardExp").checked =!!pref("board","hideExpired",false); $("sBoardHome").checked = pref("board","homeNotice",true)!==false; openD("setBoardDlg");
  }else if(scope==="files"){
    var lm = fuLimits();
    $("sFilesMaxFile").value = String(lm.maxFileMB);
    $("sFilesMaxTotal").value = String(lm.maxTotalMB);
    $("sFilesMaxCount").value = String(lm.maxCount);
    var sbk = $("sFilesSaveBk"); if(sbk) sbk.checked = fuSaveOnExport();
    var bkKeep = $("sFilesBkKeep"); if(bkKeep) bkKeep.value = String(fuBkKeepMax());
    try{ fuBkSyncUI(); }catch(e){}
    $("sFilesInfo").textContent = "현재 보관 파일 "+fuFiles.length+"개 · 사용량 "+fmtSize(fuTotalBytes())+" / "+lm.maxTotalMB+"MB · 개별 파일 제한 "+lm.maxFileMB+"MB";
    openD("setFilesDlg");
  }
}
function cdbCheck(){   // 방송반 저장소에 실제로 쓰고 읽을 수 있는지 확인
  var m = document.getElementById("sClubMsg"), ok = false;
  try{ var k = "bcClub.probe", v = "ok"+Date.now(); window.localStorage.setItem(k, v); ok = (window.localStorage.getItem(k)===v); window.localStorage.removeItem(k); }catch(e){}
  if(m){ m.style.color = ok? "" : "var(--bad)"; m.textContent = ok? "저장 확인 완료: 쓰기·읽기가 정상." : "저장 실패. 브라우저가 저장을 막고 있거나 공간이 공간 가득 참."; }
}
var _bkNote50 = bkNote;
bkNote = function(m){ _bkNote50.apply(this, arguments); var e = document.getElementById("setHomeMsg"); if(e) e.textContent = m; };

/* ===== 보드: 공지 · 할 일 · 메모 ===== */
var BKEY = "morningMusic.board.v1", board = {items:[]}, boardTabCur = "bn", btFilter = "all";
var BM_COLORS = ["노랑","분홍","하늘","연두","보라","회색"], BM_NAME = {n:"공지", t:"할 일", m:"메모"};
function bClean(x){
  return {id:(sid(x.id) || uid()), k:x.k, title:String(x.title||"").slice(0,200), body:String(x.body||"").slice(0,5000), d:/^\d{4}-\d{2}-\d{2}$/.test(x.d||"") ? x.d : "", done:!!x.done, pin:!!x.pin, who:String(x.who||"").slice(0,40), c:/^[0-5]$/.test(String(x.c)) ? String(x.c) : "0", at:Number(x.at)||Date.now()};
}
function loadBoard(){
  try{ var o = JSON.parse(store.getItem(BKEY) || "{}") || {}; board = {items:(Array.isArray(o.items) ? o.items : []).filter(function(x){ return x && x.id && /^[ntm]$/.test(x.k); }).map(bClean)}; }catch(e){ board = {items:[]}; }
}
function saveBoard(){ try{ store.setItem(BKEY, JSON.stringify(board)); }catch(e){ console.warn("저장 실패", e); } }
function bItems(k){ return board.items.filter(function(x){ return x.k===k; }); }
function bById(id){ return board.items.find(function(x){ return x.id===id; }); }
function bShort(d){ return d? parseInt(d.slice(5,7),10)+"/"+parseInt(d.slice(8,10),10) : ""; }
function boardTab(t){
  boardTabCur = t; cmPend = "";
  ["bn","bt","bm"].forEach(function(n){ document.getElementById("pane-"+n).hidden = (n!==t); document.getElementById("tab-"+n).setAttribute("aria-selected", n===t); });
  boardRefresh();
}
function boardRefresh(){
  var v = document.getElementById("boardView"); if(!v || v.hidden) return;
  if(boardTabCur==="bn") renderBn(); else if(boardTabCur==="bt") renderBt(); else renderBm();
}
function bMsg(id, t, bad){ var m = document.getElementById(id); if(m){ m.style.color = bad? "var(--bad)" : ""; m.textContent = t || ""; } }
function bPendNote(it){ return '<div class="cmwarn" role="alert">‘'+esc(it.title || it.body.slice(0,20))+'’ '+BM_NAME[it.k]+'을(를) 삭제 진행?<br>삭제하면 복구 불가. (백업을 받아 두었다면 복원가능.)</div>'; }
/* -- 공지 -- */
function bnAdd(e){
  if(e && e.preventDefault) e.preventDefault(); var $ = function(i){ return document.getElementById(i); };
  var title = tidyStr($("bnTitle").value), body = String($("bnBody").value||"").trim(), d = $("bnEnd").value;
  if(!title){ bMsg("bnMsg", "공지 제목 입력 필요.", true); $("bnTitle").focus(); return false; }
  board.items.push(bClean({id:uid(), k:"n", title:title, body:body, d:d, pin:$("bnPin").checked, at:Date.now()})); saveBoard();
  $("bnTitle").value = ""; $("bnBody").value = ""; $("bnEnd").value = ""; $("bnPin").checked = false; bMsg("bnMsg", "공지 등록 완료."); renderBn(); return false;
}
function renderBn(){
  var box = document.getElementById("bnList"); if(!box) return; var today = todayStr(), hideExp =!!pref("board","hideExpired",false);
  var all = bItems("n"), rows = all.filter(function(x){ return!(hideExp && x.d && x.d<today); }).sort(function(a,b){ return (b.pin-a.pin) || (b.at-a.at); });
  box.innerHTML = rows.length? rows.map(function(x){
    var exp = x.d && x.d<today, pend = (cmPend===x.id);
    return '<li class="cmrow'+(exp?' played':'')+'"><div><div class="name">'+(x.pin?'<span class="tag req">고정</span>':'')+esc(x.title)+(exp?'<span class="tag dup">기간 지남</span>':'')+'</div>'
      + (x.body? '<div class="bbody">'+esc(x.body)+'</div>' : '')+'<div class="ptime">'+bShort(new Date(x.at).toISOString().slice(0,10))+' 게시'+(x.d? ' · '+bShort(x.d)+'까지' : '')+'</div></div>'
      + '<div class="rowact"><button type="button" onclick="bdEdit(\''+x.id+'\')">수정</button><button type="button" onclick="bnPin(\''+x.id+'\')">'+(x.pin?'고정 해제':'고정')+'</button>'
      + '<button type="button" class="del'+(pend?' sure':'')+'" onclick="bdDel(\''+x.id+'\')" aria-label="삭제">'+(pend?'정말 삭제?':'삭제')+'</button></div>'+(pend?bPendNote(x):'')+'</li>';
  }).join("") : '<li class="empty">'+(all.length? '표시할 공지가 없음. (기간 지난 공지 숨김 설정이 켜져 있음)' : '아직 올린 공지가 없음.')+'</li>';
}
function bnPin(id){ var x = bById(id); if(!x) return; x.pin =!x.pin; saveBoard(); renderBn(); }
/* -- 할 일 -- */
function btAdd(e){
  if(e && e.preventDefault) e.preventDefault(); var $ = function(i){ return document.getElementById(i); };
  var text = tidyStr($("btText").value); if(!text){ bMsg("btMsg", "할 일 입력 필요.", true); $("btText").focus(); return false; }
  board.items.push(bClean({id:uid(), k:"t", title:text, d:$("btDue").value, who:tidyStr($("btWho").value), pin:$("btStar").checked, done:false, at:Date.now()})); saveBoard();
  $("btText").value = ""; $("btDue").value = ""; $("btStar").checked = false; bMsg("btMsg", "할 일 추가 완료."); renderBt(); $("btText").focus(); return false;
}
function btFilterSet(f){ btFilter = f; renderBt(); }
function btToggle(id, on){ var x = bById(id); if(!x) return; x.done =!!on; saveBoard(); renderBt(); }
function renderBt(){
  var box = document.getElementById("btList"); if(!box) return; var today = todayStr(), hideDone =!!pref("board","hideDone",false);
  var all = bItems("t"), open = all.filter(function(x){ return!x.done; }), late = open.filter(function(x){ return x.d && x.d<today; }).length, dueToday = open.filter(function(x){ return x.d===today; }).length;
  document.getElementById("btSum").innerHTML = "진행 중 <b>"+open.length+"</b> · 완료 "+(all.length-open.length)+(dueToday? " · 오늘 마감 <b>"+dueToday+"</b>" : "")+(late? ' · <span style="color:var(--bad)">기한 지남 <b>'+late+'</b></span>' : "");
  document.getElementById("btFilters").innerHTML = [["all","전체"],["open","진행 중"],["done","완료"]].map(function(f){ return '<button type="button" aria-pressed="'+(btFilter===f[0])+'" onclick="btFilterSet(\''+f[0]+'\')">'+f[1]+'</button>'; }).join("");
  var rows = all.filter(function(x){ if(btFilter==="open") return!x.done; if(btFilter==="done") return x.done; return!(hideDone && x.done); });
  rows.sort(function(a,b){
    if(a.done!==b.done) return a.done? 1 : -1;
    if(a.done) return b.at-a.at;
    return (b.pin-a.pin) || ((a.d||"9999")<(b.d||"9999")? -1 : (a.d||"9999")>(b.d||"9999")? 1 : 0) || (a.at-b.at);
  });
  box.innerHTML = rows.length? rows.map(function(x){
    var pend = (cmPend===x.id), tags = (x.pin?'<span class="tag req">★ 중요</span>':'')
      + (x.d? (x.d===today &&!x.done? '<span class="tag req">오늘 마감</span>' : (x.d<today &&!x.done? '<span class="tag dup">기한 지남 '+bShort(x.d)+'</span>' : '<span class="tag">마감 '+bShort(x.d)+'</span>')) : '')
      + (x.who? '<span class="tag">담당 '+esc(x.who)+'</span>' : '');
    return '<li class="cmrow'+(x.done?' played':'')+'"><div><label class="btck"><input type="checkbox" class="selchk"'+(x.done?' checked':'')+' onchange="btToggle(\''+x.id+'\',this.checked)" aria-label="완료"> <span class="name'+(x.done?' btdone':'')+'">'+esc(x.title)+'</span></label><div>'+tags+'</div></div>'
      + '<div class="rowact"><button type="button" onclick="bdEdit(\''+x.id+'\')">수정</button><button type="button" class="del'+(pend?' sure':'')+'" onclick="bdDel(\''+x.id+'\')" aria-label="삭제">'+(pend?'정말 삭제?':'삭제')+'</button></div>'+(pend?bPendNote(x):'')+'</li>';
  }).join("") : '<li class="empty">'+(all.length? '조건에 맞는 할 일이 없음.' : '아직 할 일이 없음.')+'</li>';
}
/* -- 메모 -- */
function bmAdd(e){
  if(e && e.preventDefault) e.preventDefault(); var $ = function(i){ return document.getElementById(i); };
  var body = String($("bmText").value||"").trim(); if(!body){ bMsg("bmMsg", "메모 내용 입력 필요.", true); $("bmText").focus(); return false; }
  board.items.push(bClean({id:uid(), k:"m", body:body, c:$("bmColor").value, at:Date.now()})); saveBoard(); $("bmText").value = ""; bMsg("bmMsg", "메모 추가 완료"); renderBm(); return false;
}
function renderBm(){
  var box = document.getElementById("bmList"); if(!box) return; var rows = bItems("m").sort(function(a,b){ return b.at-a.at; });
  box.innerHTML = rows.length? rows.map(function(x){
    var pend = (cmPend===x.id);
    return '<div class="bmc bmc'+x.c+'"><div class="bmt">'+esc(x.body)+'</div><div class="rowact"><button type="button" onclick="bdEdit(\''+x.id+'\')">수정</button><button type="button" class="del'+(pend?' sure':'')+'" onclick="bdDel(\''+x.id+'\')" aria-label="삭제">'+(pend?'정말 삭제?':'삭제')+'</button></div>'+(pend?bPendNote(x):'')+'</div>';
  }).join("") : '<div class="empty">아직 붙인 메모가 없음.</div>';
}
/* -- 수정·삭제 -- */
function bdEdit(id){
  var x = bById(id); if(!x) return; var h = '<div class="dwrap"><div class="dhead"><h2>'+BM_NAME[x.k]+' 수정</h2></div>';
  if(x.k==="n") h += '<label class="lnkin">제목<input type="text" id="bde-title" value="'+esc(x.title)+'" maxlength="200" autocomplete="off"></label><label class="lnkin">내용<textarea id="bde-body" rows="4" maxlength="5000">'+esc(x.body)+'</textarea></label><label class="lnkin">게시 기간 끝 (선택)<input type="date" id="bde-d" value="'+esc(x.d)+'"></label><label class="lnkin"><input type="checkbox" id="bde-pin"'+(x.pin?' checked':'')+' style="display:inline;width:auto"> 고정</label>';
  else if(x.k==="t") h += '<label class="lnkin">할 일<input type="text" id="bde-title" value="'+esc(x.title)+'" maxlength="200" autocomplete="off"></label><label class="lnkin">마감일 (선택)<input type="date" id="bde-d" value="'+esc(x.d)+'"></label><label class="lnkin">담당 (선택)<input type="text" id="bde-who" value="'+esc(x.who)+'" list="btWhoList" maxlength="40" autocomplete="off"></label><label class="lnkin"><input type="checkbox" id="bde-pin"'+(x.pin?' checked':'')+' style="display:inline;width:auto"> 중요</label><label class="lnkin"><input type="checkbox" id="bde-done"'+(x.done?' checked':'')+' style="display:inline;width:auto"> 완료</label>';
  else h += '<label class="lnkin">내용<textarea id="bde-body" rows="5" maxlength="5000">'+esc(x.body)+'</textarea></label><label class="lnkin">색<select id="bde-c">'+BM_COLORS.map(function(n,i){ return '<option value="'+i+'"'+(String(i)===x.c?' selected':'')+'>'+n+'</option>'; }).join("")+'</select></label>';
  h += '<p class="msg" id="bdeMsg" role="alert"></p><div class="acts"><button type="button" onclick="closeD(\'bdDlg\')">취소</button> <button type="button" class="pick" onclick="bdSave(\''+id+'\')">저장</button></div></div>';
  xdlg("bdDlg", h); openD("bdDlg");
}
function bdSave(id){
  var x = bById(id); if(!x) return; var g = function(i){ var el = document.getElementById(i); return el? el.value : ""; };
  if(x.k!=="m"){ var t = tidyStr(g("bde-title")); if(!t){ document.getElementById("bdeMsg").textContent = "제목 입력 필요."; return; } x.title = t; x.d = g("bde-d"); x.pin = document.getElementById("bde-pin").checked; }
  if(x.k==="n") x.body = String(g("bde-body")).trim();
  if(x.k==="t"){ x.who = tidyStr(g("bde-who")); x.done = document.getElementById("bde-done").checked; }
  if(x.k==="m"){ var b = String(g("bde-body")).trim(); if(!b){ document.getElementById("bdeMsg").textContent = "내용 입력 필요."; return; } x.body = b; x.c = g("bde-c"); }
  Object.assign(x, bClean(x)); saveBoard(); closeD("bdDlg"); boardRefresh();
}
function bdDel(id){ var x = bById(id); if(!x) return; clubConfirm(id, function(){ board.items.splice(board.items.indexOf(x), 1); saveBoard(); boardRefresh(); }); }
/* -- 홈 연결: 고정 공지 알림, 카드 -- */
function boardActiveNotices(){ var today = todayStr(); return bItems("n").filter(function(x){ return!x.d || x.d>=today; }).sort(function(a,b){ return (b.pin-a.pin) || (b.at-a.at); }); }
function renderHomeNotice(){
  var box = document.getElementById("homeNotice"); if(!box) return;
  var list = pref("board","homeNotice",true)===false? [] : boardActiveNotices().filter(function(x){ return x.pin; }).slice(0,3);
  box.innerHTML = list.length? '<div class="hnotices" role="region" aria-label="고정 공지">'+list.map(function(x){ return '<button type="button" class="hnotice" onclick="openFeature(\'board\',\'bn\')"><b>📢 '+esc(x.title)+'</b>'+(x.body? '<span>'+esc(x.body.split("\n")[0].slice(0,80))+'</span>' : '')+'</button>'; }).join("")+'</div>' : "";
}
var _renderHome50 = renderHome;
renderHome = function(){
  _renderHome50.apply(this, arguments); renderHomeNotice();
  if(cdbErr){ var hs = document.getElementById("homeStat"); if(hs) hs.insertAdjacentHTML("beforeend", '<div class="hs"><span class="hsl">방송반 저장</span><span class="hsm" style="color:var(--bad)">'+esc(cdbErr)+'</span></div>'); }
};
HOME_FEATURES.push({id:"board", view:"boardView", icon:"📌", name:"보드", title:"보드",
  desc:"공지, 할 일 목록, 메모를 한곳에 모아 두는 게시판.",
  chips:function(){ var today = todayStr(), open = bItems("t").filter(function(x){ return!x.done; }), c = [];
    c.push("공지 "+boardActiveNotices().length+"개"); c.push("남은 할 일 "+open.length+"개"); var dt = open.filter(function(x){ return x.d===today; }).length, late = open.filter(function(x){ return x.d && x.d<today; }).length;
    if(dt) c.push("오늘 마감 "+dt+"개"); if(late) c.push("기한 지남 "+late+"개"); return c; },
  links:[["공지","bn"],["할 일","bt"],["메모","bm"]]});
/* -- 백업·복원 (공지·할 일·메모와 기능별 설정) -- */
function buildBoardSheets(wb){
  function add(name, rows, cols){ if(rows.length<2) return; var ws = XLSX.utils.aoa_to_sheet(rows); ws["!cols"] = cols.map(function(w){ return {wch:w}; }); XLSX.utils.book_append_sheet(wb, ws, name); }
  var b = [["종류","제목","내용","날짜","완료","고정·중요","담당","색","시각(ms)","ID"]];
  board.items.forEach(function(x){ b.push([BM_NAME[x.k], x.title, x.body, x.d, x.done?1:0, x.pin?1:0, x.who, x.c, x.at, x.id]); }); add("보드", b, [8,30,50,12,6,8,10,6,16,14]);
  var st = [["범위","키","값"]]; ["music","board","files"].forEach(function(sc){ Object.keys(settings[sc]||{}).forEach(function(k){ st.push([sc, k, JSON.stringify(settings[sc][k])]); }); });
  Object.keys(club.prefs||{}).forEach(function(k){ st.push(["club", k, JSON.stringify(club.prefs[k])]); }); add("설정", st, [10,16,20]);
}
function restoreBoardSheet(nm, rows){   // 보드·설정 시트면 합쳐 넣은 건수를, 아니면 -1
  var n = 0, body = rows.slice(1); function s(v){ return String(v==null? "" : v).trim(); }
  if(nm==="보드"){
    var KIND = {"공지":"n", "할 일":"t", "메모":"m"};
    body.forEach(function(r){
      var k = KIND[s(r[0])], id = sid(s(r[9])); if(!k) return; if(!id) id = uid();
      if(bById(id)) return;
      var it = bClean({id:id, k:k, title:s(r[1]), body:String(r[2]==null? "" : r[2]), d:s(r[3]), done:s(r[4])==="1", pin:s(r[5])==="1", who:s(r[6]), c:s(r[7]), at:Number(r[8])||Date.now()});
      if(k==="m"?!it.body :!it.title) return; board.items.push(it); n++;
    });
    if(n) saveBoard(); try{ boardRefresh(); }catch(e){} return n;
  }
  if(nm==="설정"){
    body.forEach(function(r){
      var sc = s(r[0]), key = s(r[1]); if(!key || ["music","board","files","club"].indexOf(sc)<0) return; var val; try{ val = JSON.parse(s(r[2])); }catch(e){ return; }
      var o; if(sc==="club"){ club.prefs = club.prefs || {}; o = club.prefs; } else o = settings[sc]; if(!o || Object.prototype.hasOwnProperty.call(o, key)) return; o[key] = val; n++;
    });
    if(n){ saveSettings(); saveClub(); applyLook(); try{ renderFu(); }catch(e){} } return n;
  }
  return -1;
}
function boardObj(){ return {items:board.items, prefs:{music:settings.music, board:settings.board, files:settings.files}}; }
function restoreBoardObj(o){
  if(!o || typeof o!=="object") return 0; var n = 0;
  (Array.isArray(o.items) ? o.items : []).forEach(function(x){ if(x && x.id && /^[ntm]$/.test(x.k) && !bById(String(x.id))){ var it = bClean(x); if(bById(it.id)) return; if(it.k==="m" ? it.body : it.title){ board.items.push(it); n++; } } });
  if(o.prefs && typeof o.prefs==="object") ["music","board","files"].forEach(function(sc){ var src = o.prefs[sc]; if(src && typeof src==="object") Object.keys(src).forEach(function(k){ if(!Object.prototype.hasOwnProperty.call(settings[sc], k)){ settings[sc][k] = src[k]; n++; } }); });
  if(n){ saveBoard(); saveSettings(); } return n;
}

/* ===== 파일 저장 (백업·복원 + 파일 보관함: 별도 IndexedDB Blob 저장소 + 개별 파일 용량 제한) ===== */
var FUKEY = "morningMusic.files.v1", FU_DB_NAME = "morningMusicFiles", FU_STORE = "blobs";
var FU_CATS = ["일반","백업","음원","대본·큐시트","문서","이미지","기타"];
var FU_DEF_LIMITS = {maxFileMB:10, maxTotalMB:100, maxCount:50};
var fuFiles = [], fuDB = null, fuDbOK = false, fuDbReady = null, filesTabCur = "fb", fuQuery = "", fuCatFilter = "", fuSortMode = "new", fuPend = "", fuPendT = 0, fuPrevUrl = "";
function fuLimits(){
  var f = settings.files || {};
  var maxFileMB = parseInt(f.maxFileMB, 10) || FU_DEF_LIMITS.maxFileMB;
  var maxTotalMB = parseInt(f.maxTotalMB, 10) || FU_DEF_LIMITS.maxTotalMB;
  var maxCount = parseInt(f.maxCount, 10) || FU_DEF_LIMITS.maxCount;
  if(maxFileMB < 1) maxFileMB = 1;
  if(maxTotalMB < maxFileMB) maxTotalMB = maxFileMB;
  if(maxCount < 1) maxCount = 1;
  return {maxFileMB:maxFileMB, maxTotalMB:maxTotalMB, maxCount:maxCount, maxFileBytes:maxFileMB*1048576, maxTotalBytes:maxTotalMB*1048576};
}
function fuSetLimit(key, val){
  var n = parseInt(val, 10); if(!(n>=1)) return;
  settings.files = settings.files || {};
  settings.files[key] = n;
  var lm = fuLimits();
  if(key==="maxFileMB" && lm.maxTotalMB < n){ settings.files.maxTotalMB = n; var st = document.getElementById("sFilesMaxTotal"); if(st) st.value = String(n); }
  if(key==="maxTotalMB" && (parseInt(settings.files.maxFileMB, 10)||FU_DEF_LIMITS.maxFileMB) > n){ settings.files.maxFileMB = n; var sf = document.getElementById("sFilesMaxFile"); if(sf) sf.value = String(n); }
  saveSettings();
  var lm2 = fuLimits(), info = document.getElementById("sFilesInfo");
  if(info) info.textContent = "현재 보관 파일 "+fuFiles.length+"개 · 사용량 "+fmtSize(fuTotalBytes())+" / "+lm2.maxTotalMB+"MB · 개별 파일 제한 "+lm2.maxFileMB+"MB";
  renderFu();
  if(curView==="home") renderHome();
}
function fuLoad(){
  try{
    var a = JSON.parse(store.getItem(FUKEY) || "[]");
    fuFiles = (Array.isArray(a) ? a : []).filter(function(x){ return x && /^[A-Za-z0-9_.\-]{1,80}$/.test(String(x.id||"")) && x.name; })
.map(function(x){ return {id:String(x.id), name:String(x.name).slice(0,200), size:Math.max(0, Number(x.size)||0), type:String(x.type||""), cat:FU_CATS.indexOf(x.cat)>-1? x.cat : "일반", memo:String(x.memo||"").slice(0,200), at:Number(x.at)||0}; });
  }catch(e){ fuFiles = []; }
}
function fuSaveMeta(){ try{ store.setItem(FUKEY, JSON.stringify(fuFiles)); }catch(e){ console.warn("저장 실패", e); } }
function fuTotalBytes(){ return fuFiles.reduce(function(sum, f){ return sum + (f.size||0); }, 0); }
function fuInitDB(){
  if(fuDbReady) return fuDbReady;
  fuDbReady = new Promise(function(resolve){
    if(!window.indexedDB){ fuDbOK = false; resolve(false); return; }
    var req; try{ req = window.indexedDB.open(FU_DB_NAME, 1); }catch(e){ fuDbOK = false; resolve(false); return; }
    req.onupgradeneeded = function(){ if(!req.result.objectStoreNames.contains(FU_STORE)) req.result.createObjectStore(FU_STORE); };
    req.onerror = req.onblocked = function(){ fuDbOK = false; resolve(false); };
    req.onsuccess = function(){
      fuDB = req.result;
      fuDB.onversionchange = function(){ try{ fuDB.close(); }catch(e){} fuDB = null; fuDbOK = false; };
      fuDbOK = true;
      resolve(true);
    };
  });
  return fuDbReady;
}
function fuBlobPut(id, blob){
  return fuInitDB().then(function(ok){
    if(!ok ||!fuDB) throw new Error("이 브라우저에서는 파일 보관함(IndexedDB)을 사용 불가.");
    return new Promise(function(res, rej){
      var tx; try{ tx = fuDB.transaction(FU_STORE, "readwrite"); tx.objectStore(FU_STORE).put(blob, id); }catch(e){ rej(e); return; }
      tx.oncomplete = function(){ res(true); };
      tx.onerror = tx.onabort = function(){ rej(tx.error || new Error("파일 저장에 실패완료.")); };
    });
  });
}
function fuBlobGet(id){
  return fuInitDB().then(function(ok){
    if(!ok ||!fuDB) throw new Error("파일 저장소를 열기 실패.");
    return new Promise(function(res, rej){
      var tx, req; try{ tx = fuDB.transaction(FU_STORE, "readonly"); req = tx.objectStore(FU_STORE).get(id); }catch(e){ rej(e); return; }
      req.onsuccess = function(){ res(req.result || null); };
      req.onerror = function(){ rej(req.error || new Error("파일을 읽기 실패.")); };
    });
  });
}
function fuBlobDel(id){
  return fuInitDB().then(function(ok){
    if(!ok ||!fuDB) return false;
    return new Promise(function(res){
      var tx; try{ tx = fuDB.transaction(FU_STORE, "readwrite"); tx.objectStore(FU_STORE).delete(id); }catch(e){ res(false); return; }
      tx.oncomplete = function(){ res(true); };
      tx.onerror = tx.onabort = function(){ res(false); };
    });
  });
}
function fuClearAll(){
  fuFiles = []; store.removeItem(FUKEY);
  fuInitDB().then(function(ok){
    if(!ok ||!fuDB) return;
    try{ var tx = fuDB.transaction(FU_STORE, "readwrite"); tx.objectStore(FU_STORE).clear(); }catch(e){}
  });
  try{ renderFu(); }catch(e){}
  if(curView==="home") renderHome();
}
function fuMsg(t, bad){ var m = document.getElementById("fuMsg"); if(m){ m.style.color = bad? "var(--bad)" : ""; m.textContent = t || ""; } }
function fuExt(name){ var m = String(name||"").match(/\.([A-Za-z0-9]{1,8})$/); return m ? m[1].toUpperCase() : "파일"; }
function fuCanPreview(f){
  var t = String(f.type||"").toLowerCase(), n = String(f.name||"").toLowerCase();
  if(/^image\//.test(t) || /\.(png|jpe?g|gif|webp|bmp|svg|ico|avif)$/i.test(n)) return "image";
  if(/^audio\//.test(t) || /\.(mp3|wav|ogg|m4a|flac|aac|opus)$/i.test(n)) return "audio";
  if(/^video\//.test(t) || /\.(mp4|webm|mov|m4v|ogv)$/i.test(n)) return "video";
  if(t==="application/pdf" || /\.pdf$/i.test(n)) return "pdf";
  if(/\.(xlsx|xls|csv)$/i.test(n) || /spreadsheet|excel/.test(t)) return "sheet";
  if(/\.zip$/i.test(n) || t==="application/zip" || t==="application/x-zip-compressed") return "zip";
  if(/\.(html?|htm)$/i.test(n) || t==="text/html") return "html";
  if(/^text\//.test(t) || /\.(txt|md|json|log|xml|ya?ml|ini|srt|lrc|css|js|ts)$/i.test(n)) return "text";
  return "";
}
function filesTab(t){
  filesTabCur = (t==="fu")? "fu" : "fb"; fuPend = "";
  ["fb","fu"].forEach(function(n){
    var p = document.getElementById("pane-"+n), tb = document.getElementById("tab-"+n);
    if(p) p.hidden = (n!==filesTabCur);
    if(tb) tb.setAttribute("aria-selected", n===filesTabCur);
  });
  if(filesTabCur==="fu"){ fuInitDB().then(function(){ renderFu(); }); renderFu(); }
  else { try{ autoUI(); }catch(e){} try{ if(typeof renderFbBkStatus==="function") renderFbBkStatus(); }catch(e){} }
}
function fuSetCatFilter(c){ fuCatFilter = c; renderFu(); }
function fuInitDrop(){
  var dz = document.getElementById("fuDrop"); if(!dz || dz._bound) return; dz._bound = true;
  ["dragenter","dragover"].forEach(function(ev){
    dz.addEventListener(ev, function(e){ e.preventDefault(); e.stopPropagation(); dz.classList.add("over"); });
  });
  ["dragleave","drop"].forEach(function(ev){
    dz.addEventListener(ev, function(e){ e.preventDefault(); e.stopPropagation(); if(ev==="dragleave" && dz.contains(e.relatedTarget)) return; dz.classList.remove("over"); });
  });
  dz.addEventListener("drop", function(e){
    var files = e.dataTransfer && e.dataTransfer.files;
    if(files && files.length) fuAddFiles(files);
  });
  dz.addEventListener("keydown", function(e){
    if(e.key==="Enter" || e.key===" "){ e.preventDefault(); var inp = document.getElementById("fuFile"); if(inp) inp.click(); }
  });
}
function fuSaveOnExport(){ return!(settings.files && settings.files.saveBackupToVault===false); }
function fuSetSaveOnExport(on){
  settings.files = settings.files || {};
  settings.files.saveBackupToVault =!!on;
  saveSettings();
  var c1 = document.getElementById("bkToVault"), c2 = document.getElementById("sFilesSaveBk");
  if(c1) c1.checked =!!on;
  if(c2) c2.checked =!!on;
}
function fuStoreBlob(blob, name, cat, memo){
  var lm = fuLimits(), total = fuTotalBytes(), size = blob.size || 0;
  if(fuFiles.length >= lm.maxCount) return Promise.reject(new Error("보관 파일 최대 "+lm.maxCount+"개 저장 가능"));
  if(size > lm.maxFileBytes) return Promise.reject(new Error("‘"+name+"’("+fmtSize(size)+")은 개별 용량 제한("+lm.maxFileMB+"MB)을 초과"));
  if(total + size > lm.maxTotalBytes) return Promise.reject(new Error("‘"+name+"’을 넣으면 전체 용량 제한("+lm.maxTotalMB+"MB)을 초과"));
  var id = "f"+uid(), safeCat = FU_CATS.indexOf(cat)>-1? cat : "일반";
  return fuBlobPut(id, blob).then(function(){
    var item = {id:id, name:String(name||"이름 없음").slice(0,200), size:size, type:blob.type||"", cat:safeCat, memo:String(memo||"").slice(0,200), at:Date.now()};
    fuFiles.unshift(item); fuSaveMeta();
    return item;
  });
}
function saveBackupToVault(){
  if(typeof XLSX==="undefined"){ bkNote("엑셀 라이브러리를 불러오기 실패. 인터넷 연결을 확인하고 새로고침 필요."); return; }
  var b = buildBackup();
  if(!b.nres &&!b.nsongs &&!b.nevents &&!lyricDB.some(function(x){ return x && x.text; })){ bkNote("보관함에 저장할 백업 데이터가 없음."); return; }
  var buf = XLSX.write(b.wb, {type:"array", bookType:"xlsx"});
  var d = new Date(), fn = "아침방송음악_백업_"+d.getFullYear()+pad2(d.getMonth()+1)+pad2(d.getDate())+"_"+pad2(d.getHours())+pad2(d.getMinutes())+".xlsx";
  var bl = new Blob([buf], {type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  var summary = "검열 결과 "+b.nres+"곡"+(b.parts.length? ", 신청곡 "+b.parts.join(", ") : "")+(b.nevents? ", 이벤트 "+b.nevents+"개(신청 "+b.nev+"건)" : "");
  fuStoreBlob(bl, fn, "백업", summary).then(function(){
    markBackedUp();
    bkNote("‘"+fn+"’ 백업 파일을 파일 보관함에 저장 완료. ("+fmtSize(bl.size)+")"+(b.lyCut.length? " "+lyCutMsg(b.lyCut) : ""));
    renderFu(); if(curView==="home") renderHome();
    try{ fuBkMaybeAutoPrune(); }catch(e){}
  }, function(err){
    var msg = (err && (err.name==="QuotaExceededError" || err.code===22))? "브라우저 저장 공간이 부족" : ((err && err.message) || "저장 실패");
    bkNote("백업 파일을 보관함에 저장 실패: "+msg);
  });
}
function fuIsBackupFile(f){
  return f && (f.cat==="백업" || /\.xlsx?$/i.test(String(f.name||"")));
}
function fuRestore(id){
  var f = fuFiles.find(function(x){ return x.id===id; }); if(!f) return;
  appConfirm("‘"+f.name+"’ 파일 백업 복원?\n• 현재 데이터와 병합", function(){
    fuBlobGet(id).then(function(blob){
      if(!blob){ fuMsg("파일 원본을 찾을 수 없음.", true); return; }
      var file;
      try{ file = new File([blob], f.name, {type:f.type || blob.type || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", lastModified:f.at || Date.now()}); }
      catch(e){ blob.name = f.name; blob.lastModified = f.at || Date.now(); file = blob; }
      filesTab("fb");
      restoreBackup(file);
    }, function(){ fuMsg("백업 파일을 읽기 실패.", true); });
  });
}
function fuAddFiles(fileList){
  var fl = Array.prototype.slice.call(fileList || []); if(!fl.length) return;
  var catEl = document.getElementById("fuCat"), memoEl = document.getElementById("fuMemo");
  var cat = (catEl && FU_CATS.indexOf(catEl.value)>-1)? catEl.value : "일반";
  var memo = tidyStr(memoEl? memoEl.value : "").slice(0, 200);
  var ok = 0, bad = [];
  (function next(i){
    if(i>=fl.length){
      if(ok && memoEl) memoEl.value = "";
      var summary = ok? ok+"개 파일을 보관함에 저장 완료."+(bad.length? " ("+bad.join(" / ")+")" : "") : bad.join(" / ");
      fuMsg(summary,!ok && bad.length>0);
      renderFu();
      if(curView==="home") renderHome();
      return;
    }
    var f = fl[i];
    var useCat = (cat==="일반" && /백업/.test(String(f.name||"")) && /\.xlsx?$/i.test(String(f.name||""))) ? "백업" : cat;
    fuStoreBlob(f, f.name, useCat, memo).then(function(){
      ok++; next(i+1);
    }, function(err){
      var msg = (err && (err.name==="QuotaExceededError" || err.code===22))? "브라우저 저장 공간이 부족" : ((err && err.message) || "저장 실패");
      bad.push(msg.indexOf("‘")===0? msg : "‘"+f.name+"’: "+msg);
      next(/최대 .*개까지/.test(msg) ? fl.length : i+1);
    });
  })(0);
}
function fuDownload(id){
  var f = fuFiles.find(function(x){ return x.id===id; }); if(!f) return;
  fuBlobGet(id).then(function(blob){
    if(!blob){ fuMsg("파일 원본을 찾을 수 없음.", true); return; }
    var url = URL.createObjectURL(blob), a = document.createElement("a");
    a.href = url; a.download = f.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 1500);
  }, function(){ fuMsg("파일을 내려받지 실패.", true); });
}
function fuPreviewClose(){
  if(fuPrevUrl){ try{ URL.revokeObjectURL(fuPrevUrl); }catch(e){} fuPrevUrl = ""; }
  fuPrevDlFn = null; fuPrevWb = null; fuPrevHtmlSrc = "";
  closeD("fuPrevDlg");
}
var fuPrevDlFn = null, fuPrevWb = null, fuPrevHtmlSrc = "";
function fuPrevDownloadCurrent(){ if(typeof fuPrevDlFn==="function") fuPrevDlFn(); }
function fuGuessMime(f, kind){
  if(f.type) return f.type;
  if(kind==="pdf") return "application/pdf";
  if(kind==="html") return "text/html;charset=utf-8";
  if(kind==="text") return "text/plain;charset=utf-8";
  return "";
}
function fuReadZipEntries(buf){
  var v = new DataView(buf), u = new Uint8Array(buf), len = u.length;
  var eocd = -1;
  for(var i = len - 22; i >= Math.max(0, len - 65558); i--){
    if(v.getUint32(i, true) === 0x06054B50){ eocd = i; break; }
  }
  if(eocd < 0) return [];
  var count = v.getUint16(eocd + 10, true), cdOff = v.getUint32(eocd + 16, true), out = [], dec = window.TextDecoder? new TextDecoder("utf-8") : null;
  var p = cdOff;
  for(var k = 0; k < count && p + 46 <= len; k++){
    if(v.getUint32(p, true)!== 0x02014B50) break;
    var comp = v.getUint32(p + 20, true), size = v.getUint32(p + 24, true);
    var nLen = v.getUint16(p + 28, true), eLen = v.getUint16(p + 30, true), cLen = v.getUint16(p + 32, true);
    var nb = u.subarray(p + 46, p + 46 + nLen);
    var name = dec? dec.decode(nb) : String.fromCharCode.apply(null, nb);
    out.push({name:name, size:size, comp:comp});
    p += 46 + nLen + eLen + cLen;
  }
  return out;
}
function fuRenderSheetTab(idx){
  if(!fuPrevWb || typeof XLSX==="undefined") return;
  var names = fuPrevWb.SheetNames || [], nm = names[idx] || names[0];
  var ws = fuPrevWb.Sheets[nm], rows = ws? XLSX.utils.sheet_to_json(ws, {header:1, defval:""}) : [];
  var maxR = Math.min(rows.length, 300), maxC = 0;
  for(var r=0;r<maxR;r++) if(rows[r] && rows[r].length > maxC) maxC = Math.min(rows[r].length, 30);
  var tabs = document.getElementById("fuSheetTabs"), tbl = document.getElementById("fuSheetTable");
  if(tabs) tabs.querySelectorAll("button").forEach(function(b, i){ b.setAttribute("aria-pressed", String(i===idx)); });
  if(tbl){
    if(!rows.length){ tbl.innerHTML = '<div class="fuprev-empty"><span>빈 시트.</span></div>'; return; }
    var h = '<table class="fuprev-tbl"><thead><tr>';
    var head = rows[0] || [];
    for(var c=0;c<maxC;c++) h += '<th>'+esc(String(head[c]==null?"":head[c]))+'</th>';
    h += '</tr></thead><tbody>';
    for(var r2=1;r2<maxR;r2++){
      var row = rows[r2] || [];
      h += '<tr>';
      for(var c2=0;c2<maxC;c2++) h += '<td>'+esc(String(row[c2]==null?"":row[c2]))+'</td>';
      h += '</tr>';
    }
    h += '</tbody></table>';
    if(rows.length > 300) h += '<p class="hint" style="padding:6px 10px;margin:0">앞부분 300행만 표시 · 전체 '+rows.length+'행은 내려받기 확인</p>';
    tbl.innerHTML = h;
  }
}
function fuSetHtmlViewMode(mode){
  var b1 = document.getElementById("fuHtmlTabPrev"), b2 = document.getElementById("fuHtmlTabSrc"), box = document.getElementById("fuHtmlViewBox");
  if(b1) b1.setAttribute("aria-pressed", String(mode==="prev"));
  if(b2) b2.setAttribute("aria-pressed", String(mode==="src"));
  if(!box) return;
  if(mode==="src") box.innerHTML = '<div class="fuprev"><pre>'+esc(fuPrevHtmlSrc)+'</pre></div>';
  else box.innerHTML = '<div class="fuprev"><iframe sandbox="" title="HTML 미리보기" srcdoc="'+esc(fuPrevHtmlSrc)+'"></iframe></div>';
}
function openBlobViewer(blob, f, onDownload){
  if(fuPrevUrl){ try{ URL.revokeObjectURL(fuPrevUrl); }catch(e){} fuPrevUrl = ""; }
  fuPrevDlFn = onDownload || null; fuPrevWb = null; fuPrevHtmlSrc = "";
  var kind = fuCanPreview(f);
  var mime = fuGuessMime(f, kind);
  fuPrevUrl = URL.createObjectURL(new Blob([blob], {type: mime || "application/octet-stream"}));
  var openNewTab = (kind==="audio" || kind==="video") && /^((audio|video)\/)/i.test(mime || "")
? '<a class="btnlink" href="'+fuPrevUrl+'" target="_blank" rel="noopener">새 탭에서 열기</a>' : '';
  var head = '<div class="dwrap"><div class="dhead"><h2>'+esc(f.name)+'</h2><div style="display:flex;gap:6px;flex-wrap:wrap">'+openNewTab+'<button type="button" onclick="fuPrevDownloadCurrent()">내려받기</button></div></div>'
    + '<p class="hint">'+esc(f.cat||"파일")+' · '+esc(fmtSize(f.size||blob.size))+(f.at? ' · '+esc(stamp(f.at)) : '')+(f.memo? ' · '+esc(f.memo) : '')+'</p>';
  var show = function(inner, width){
    xdlg("fuPrevDlg", head + inner + '<div class="acts"><button type="button" class="pick" onclick="fuPreviewClose()">닫기</button></div></div>');
    var d = document.getElementById("fuPrevDlg");
    if(d){ d.style.width = width || "min(820px,calc(100% - 28px))"; d.onclose = function(){ if(fuPrevUrl){ URL.revokeObjectURL(fuPrevUrl); fuPrevUrl = ""; } fuPrevDlFn = null; fuPrevWb = null; fuPrevHtmlSrc = ""; }; }
    openD("fuPrevDlg");
  };
  if(kind==="sheet" && typeof XLSX!=="undefined"){
    blob.arrayBuffer().then(function(buf){
      try{
        fuPrevWb = XLSX.read(buf, {type:"array"});
        var names = fuPrevWb.SheetNames || [];
        var tabsHtml = '<div id="fuSheetTabs" class="fuprev-tabs">'+names.map(function(nm, i){ return '<button type="button" aria-pressed="'+(i===0)+'" onclick="fuRenderSheetTab('+i+')">'+esc(nm)+'</button>'; }).join("")+'</div>';
        show('<div class="fuprev-col">'+tabsHtml+'<div id="fuSheetTable" class="fuprev-tblwrap"></div></div>', "min(960px,calc(100% - 24px))");
        fuRenderSheetTab(0);
      }catch(e){
        show('<div class="fuprev"><div class="fuprev-empty"><b>표 형식을 읽기 실패</b><span>내려받아서 엑셀 프로그램으로 열기.</span></div></div>');
      }
    }, function(){ fuMsg("파일을 읽기 실패.", true); });
    return;
  }
  if(kind==="zip"){
    blob.arrayBuffer().then(function(buf){
      var list = [];
      try{ list = fuReadZipEntries(buf); }catch(e){}
      if(!list.length){
        show('<div class="fuprev"><div class="fuprev-empty"><b>ZIP 파일 내용을 읽기 실패</b><span>내려받아서 압축 해제 프로그램으로 열기.</span></div></div>');
        return;
      }
      var rows = list.map(function(en, i){
        return '<tr><td>'+(i+1)+'</td><td>'+esc(en.name)+'</td><td>'+esc(fmtSize(en.size))+'</td><td>'+esc(fmtSize(en.comp))+'</td></tr>';
      }).join("");
      show('<div class="fuprev-col"><div class="hint" style="margin:0">ZIP 내부 파일 <b>'+list.length+'</b>개 목록</div><div class="fuprev-tblwrap"><table class="fuprev-tbl"><thead><tr><th>#</th><th>파일명</th><th>원본 크기</th><th>압축 크기</th></tr></thead><tbody>'+rows+'</tbody></table></div></div>', "min(760px,calc(100% - 28px))");
    }, function(){ fuMsg("ZIP 파일을 읽기 실패.", true); });
    return;
  }
  if(kind==="html"){
    blob.slice(0, 300000).text().then(function(txt){
      fuPrevHtmlSrc = txt + (blob.size>300000? "\n<!-- 앞부분 300KB만 표시 -->" : "");
      show('<div class="fuprev-col"><div class="fuprev-tabs"><button type="button" id="fuHtmlTabPrev" aria-pressed="true" onclick="fuSetHtmlViewMode(\'prev\')">미리보기</button><button type="button" id="fuHtmlTabSrc" aria-pressed="false" onclick="fuSetHtmlViewMode(\'src\')">소스 보기</button></div><div id="fuHtmlViewBox"></div></div>', "min(860px,calc(100% - 24px))");
      fuSetHtmlViewMode("prev");
    }, function(){ fuMsg("HTML 파일을 읽기 실패.", true); });
    return;
  }
  if(kind==="text"){
    blob.slice(0, 200000).text().then(function(txt){
      var note = blob.size>200000? "\n\n… (앞부분 200KB만 미리 표시. 전체 내용은 내려받아서 확인.)" : "";
      show('<div class="fuprev"><pre>'+esc(txt+note)+'</pre></div>', "min(780px,calc(100% - 28px))");
    }, function(){ fuMsg("텍스트를 읽기 실패.", true); });
    return;
  }
  if(kind==="image"){ show('<div class="fuprev"><img src="'+fuPrevUrl+'" alt="'+esc(f.name)+'"></div>'); return; }
  if(kind==="audio"){ show('<div class="fuprev"><audio controls src="'+fuPrevUrl+'"></audio></div>', "min(620px,calc(100% - 28px))"); return; }
  if(kind==="video"){ show('<div class="fuprev"><video controls playsinline src="'+fuPrevUrl+'"></video></div>', "min(840px,calc(100% - 28px))"); return; }
  if(kind==="pdf"){ show('<div class="fuprev"><iframe src="'+fuPrevUrl+'" title="'+esc(f.name)+'"></iframe></div>', "min(880px,calc(100% - 24px))"); return; }
  // 지원되지 않는 형식: 정보 + 새 탭/내려받기 안내
  show('<div class="fuprev"><div class="fuprev-empty"><b>이 형식('+esc(fuExt(f.name))+')은 화면 안에서 바로 표시불가</b><span>아래 버튼으로 내려받으면 기기의 기본 프로그램으로 열어확인 가능.</span><div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:center"><button type="button" class="pick" onclick="fuPrevDownloadCurrent()">내려받아서 열기</button></div></div></div>', "min(560px,calc(100% - 28px))");
}
function fuPreview(id){
  var f = fuFiles.find(function(x){ return x.id===id; });
  if(!f) return;
  fuBlobGet(id).then(function(blob){
    if(!blob){ fuMsg("파일 원본을 찾을 수 없음.", true); return; }
    openBlobViewer(blob, f, function(){ fuDownload(id); });
  }, function(){ fuMsg("파일을 열기 실패.", true); });
}
function fuEdit(id){
  var f = fuFiles.find(function(x){ return x.id===id; }); if(!f) return;
  xdlg("fuEditDlg", '<div class="dwrap"><div class="dhead"><h2>파일 정보 수정</h2></div>'
    + '<label class="lnkin">파일명<input type="text" id="fueName" value="'+esc(f.name)+'" maxlength="200" autocomplete="off"></label>'
    + '<label class="lnkin">분류<select id="fueCat" style="width:100%;margin-top:2px;font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:8px 10px">'+FU_CATS.map(function(c){ return '<option value="'+esc(c)+'"'+(f.cat===c?' selected':'')+'>'+esc(c)+'</option>'; }).join("")+'</select></label>'
    + '<label class="lnkin">설명·메모<input type="text" id="fueMemo" value="'+esc(f.memo||"")+'" maxlength="200" autocomplete="off"></label>'
    + '<p class="note" id="fueMsg" role="alert"></p>'
    + '<div class="acts"><button type="button" onclick="closeD(\'fuEditDlg\')">취소</button> <button type="button" class="pick" onclick="fuEditSave(\''+id+'\')">저장</button></div></div>');
  openD("fuEditDlg");
}
function fuEditSave(id){
  var f = fuFiles.find(function(x){ return x.id===id; }); if(!f) return;
  var name = tidyStr(document.getElementById("fueName").value).slice(0, 200);
  if(!name){ document.getElementById("fueMsg").textContent = "파일명 입력 필요."; return; }
  f.name = name;
  var cat = document.getElementById("fueCat").value; f.cat = FU_CATS.indexOf(cat)>-1? cat : "일반";
  f.memo = tidyStr(document.getElementById("fueMemo").value).slice(0, 200);
  fuSaveMeta(); closeD("fuEditDlg"); fuMsg("파일 정보 수정 완료."); renderFu();
}
function fuDel(id){
  var f = fuFiles.find(function(x){ return x.id===id; }); if(!f) return;
  clearTimeout(fuPendT);
  if(fuPend===id){
    fuPend = "";
    fuBlobDel(id).then(function(){
      fuFiles = fuFiles.filter(function(x){ return x.id!==id; });
      delete fuBulkSel[id];
      fuCleanupLinks();
      fuSaveMeta(); fuMsg("‘"+f.name+"’ 파일 삭제 완료."); renderFu();
      if(curView==="home") renderHome();
      try{ renderQ(); onairRefresh(); }catch(e){}
    });
    return;
  }
  fuPend = id; fuPendT = setTimeout(function(){ fuPend = ""; renderFu(); }, 4000); renderFu();
}
function renderFu(){
  var listEl = document.getElementById("fuList"); if(!listEl) return;
  fuInitDrop();
  var warn = document.getElementById("fuWarn");
  if(warn){
    var noIdb =!window.indexedDB || (fuDbReady &&!fuDbOK && fuDB===null);
    warn.hidden =!noIdb;
    if(noIdb) warn.textContent = "이 브라우저에서는 파일 보관함 저장소(IndexedDB)를 사용 불가.";
  }
  var lm = fuLimits(), total = fuTotalBytes(), pct = lm.maxTotalBytes? Math.min(100, Math.round(total/lm.maxTotalBytes*100)) : 0;
  var qt = document.getElementById("fuQuotaText"), bar = document.getElementById("fuMeterBar"), meter = document.getElementById("fuMeter"), lh = document.getElementById("fuLimitHint"), dh = document.getElementById("fuDropHint");
  if(qt) qt.innerHTML = "보관함 사용 <b>"+esc(fmtSize(total))+"</b> / "+lm.maxTotalMB+"MB ("+pct+"%) · 파일 <b>"+fuFiles.length+"</b> / "+lm.maxCount+"개";
  if(bar){ bar.style.width = pct+"%"; bar.className = pct>=90? "bad" : pct>=75? "warn" : ""; }
  if(meter) meter.setAttribute("aria-valuenow", String(pct));
  var keepN = fuBkKeepMax();
  if(lh) lh.textContent = "개별 파일 최대 "+lm.maxFileMB+"MB · 전체 최대 "+lm.maxTotalMB+"MB · 최대 "+lm.maxCount+"개"+(keepN? " · 백업 보관 최대 "+keepN+"개 (🔒 정리 시 암호 필요)" : "")+" (⚙ 설정에서 변경 가능)";
  if(dh) dh.textContent = "개별 파일 최대 "+lm.maxFileMB+"MB · 여러 파일 동시 업로드 가능";
  try{ fuBkSyncUI(); }catch(e){}
  var chipBox = document.getElementById("fuCatChips");
  if(chipBox){
    var opts = [""].concat(FU_CATS);
    chipBox.innerHTML = opts.map(function(c){
      return '<button type="button" aria-pressed="'+(fuCatFilter===c)+'" onclick="fuSetCatFilter(\''+c+'\')">'+(c? esc(c) : '전체')+'</button>';
    }).join("");
  }
  var rows = fuFilteredRows();
  var sum = document.getElementById("fuSum");
  if(sum) sum.innerHTML = "전체 <b>"+fuFiles.length+"</b>개 · 합계 <b>"+esc(fmtSize(total))+"</b>"+(rows.length!==fuFiles.length? " · 표시 <b>"+rows.length+"</b>개" : "");
  renderFuBulk();
  listEl.innerHTML = rows.length? rows.map(function(f){
    var pend = (fuPend===f.id), prev =!!fuCanPreview(f), isBk = fuIsBackupFile(f), linkedCnt = fuFileUsedCount(f.id);
    return '<li class="cmrow"><div><div class="name"><input type="checkbox" class="selchk" '+(fuBulkSel[f.id]?'checked ':'')+'onchange="fuBulkToggle(\''+f.id+'\',this.checked)" aria-label="'+esc(f.name)+' 선택"> '+esc(f.name)+'<span class="tag cat">'+esc(f.cat)+'</span><span class="tag">'+esc(fuExt(f.name))+'</span>'+(linkedCnt?'<span class="tag req">편성 연결 '+linkedCnt+'</span>':'')+'</div>'
      + '<div class="ptime">'+esc(fmtSize(f.size))+(f.at? ' · '+esc(stamp(f.at)) : '')+'</div>'
      + (f.memo? '<div class="bbody">'+esc(f.memo)+'</div>' : '')+'</div>'
      + '<div class="rowact">'+(isBk? '<button type="button" onclick="fuRestore(\''+f.id+'\')">복원</button>' : '')
      + '<button type="button" onclick="fuPreview(\''+f.id+'\')">열어보기</button>'
      + '<button type="button" onclick="fuDownload(\''+f.id+'\')">내려받기</button>'
      + '<button type="button" onclick="fuEdit(\''+f.id+'\')">수정</button>'
      + '<button type="button" class="del'+(pend?' sure':'')+'" onclick="fuDel(\''+f.id+'\')" aria-label="삭제">'+(pend?'정말 삭제?':'삭제')+'</button></div>'
      + (pend? '<div class="cmwarn" role="alert">‘'+esc(f.name)+'’ 파일을 삭제 진행? 복구 불가.</div>' : '')+'</li>';
  }).join("") : '<li class="empty">'+(fuFiles.length? '조건에 맞는 파일이 없음.' : '아직 보관함에 올린 파일이 없음. 위에서 파일을 선택하거나 끌어다 놓기.')+'</li>';
}
HOME_FEATURES.push({id:"files", view:"filesView", icon:"🗂️", name:"파일 저장", title:"파일 저장",
  desc:"백업 내보내기·복원, 자동 백업·정리 설정과 별도 파일을 직접 업로드해 보관.",
  chips:function(){ var lm = fuLimits(), nbk = fuBkList().length, keep = fuBkKeepMax(), lb = 0; try{ lb = parseInt(store.getItem("morningMusic.lastBackup"), 10) || 0; }catch(e){}
    return ["보관 파일 "+fuFiles.length+"개"+(nbk? " (백업 "+nbk+(keep?"/"+keep:"")+")" : ""), fmtSize(fuTotalBytes())+" / "+lm.maxTotalMB+"MB", "개별 최대 "+lm.maxFileMB+"MB", lb? "최근 백업 "+bShort(new Date(lb).toISOString().slice(0,10)) : "백업 전"]; },
  links:[["백업·복원","fb"],["파일 보관함","fu"]]});

/* ===== 1. 파일 보관함 ↔ 방송 편성·곡 연결 ===== */
var FU_LINK_KEY = "morningMusic.fileLinks.v1";
var fuLinks = {songs:{}, dates:{}};
function loadFuLinks(){
  try{
    var o = JSON.parse(store.getItem(FU_LINK_KEY) || "{}") || {};
    fuLinks = {
      songs:(o.songs && typeof o.songs==="object" &&!Array.isArray(o.songs))? o.songs : {},
      dates:(o.dates && typeof o.dates==="object" &&!Array.isArray(o.dates))? o.dates : {}
    };
  }catch(e){ fuLinks = {songs:{}, dates:{}}; }
}
function saveFuLinks(){ try{ store.setItem(FU_LINK_KEY, JSON.stringify(fuLinks)); }catch(e){ console.warn("저장 실패", e); } }
function fuCleanupLinks(){
  var valid = {}; fuFiles.forEach(function(f){ valid[f.id] = 1; });
  var ch = false;
  ["songs","dates"].forEach(function(sec){
    Object.keys(fuLinks[sec]||{}).forEach(function(k){
      var arr = Array.isArray(fuLinks[sec][k])? fuLinks[sec][k].filter(function(id){ return valid[id]; }) : [];
      if(arr.length!== (fuLinks[sec][k]||[]).length) ch = true;
      if(arr.length) fuLinks[sec][k] = arr; else { delete fuLinks[sec][k]; ch = true; }
    });
  });
  if(ch) saveFuLinks();
}
function restoreFuLinksObj(o){
  if(!o || typeof o!=="object") return;
  if(o.songs && typeof o.songs==="object") Object.keys(o.songs).forEach(function(k){
    if(!Array.isArray(o.songs[k])) return;
    var cur = fuLinks.songs[k] || [];
    o.songs[k].forEach(function(id){ if(cur.indexOf(id)<0) cur.push(id); });
    if(cur.length) fuLinks.songs[k] = cur;
  });
  if(o.dates && typeof o.dates==="object") Object.keys(o.dates).forEach(function(k){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(k) || !Array.isArray(o.dates[k])) return;
    var cur = fuLinks.dates[k] || [];
    o.dates[k].forEach(function(id){ if(cur.indexOf(id)<0) cur.push(id); });
    if(cur.length) fuLinks.dates[k] = cur;
  });
  saveFuLinks();
}
function fuById(id){ return fuFiles.find(function(f){ return f.id===id; }) || null; }
function fuSongLinks(title, artist){
  var ids = fuLinks.songs[mk(title, artist)] || [];
  return ids.map(fuById).filter(Boolean);
}
function fuDateLinks(d){
  var ids = fuLinks.dates[d] || [];
  return ids.map(fuById).filter(Boolean);
}
function fuFileUsedCount(fid){
  var n = 0;
  Object.keys(fuLinks.songs).forEach(function(k){ if((fuLinks.songs[k]||[]).indexOf(fid)>-1) n++; });
  Object.keys(fuLinks.dates).forEach(function(k){ if((fuLinks.dates[k]||[]).indexOf(fid)>-1) n++; });
  return n;
}
function fuToggleSongLink(title, artist, fid, on){
  var k = mk(title, artist), arr = (fuLinks.songs[k]||[]).slice(), i = arr.indexOf(fid);
  if(on && i<0) arr.push(fid); else if(!on && i>-1) arr.splice(i, 1);
  if(arr.length) fuLinks.songs[k] = arr; else delete fuLinks.songs[k];
  saveFuLinks();
  try{ render(); renderQ(); onairRefresh(); renderFu(); }catch(e){}
}
function fuToggleDateLink(d, fid, on){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d)) return;
  var arr = (fuLinks.dates[d]||[]).slice(), i = arr.indexOf(fid);
  if(on && i<0) arr.push(fid); else if(!on && i>-1) arr.splice(i, 1);
  if(arr.length) fuLinks.dates[d] = arr; else delete fuLinks.dates[d];
  saveFuLinks();
  try{ renderQFilesBar(); onairRefresh(); renderFu(); }catch(e){}
}
function fuOpenOrDownload(id){
  var f = fuById(id);
  if(!f){ fuMsg("파일을 찾을 수 없음.", true); return; }
  fuPreview(id);
}
function fuToggleSongLinkCur(fid, on){
  if(!linkCtx) return;
  fuToggleSongLink(linkCtx.title, linkCtx.artist, fid, on);
}
function fuSongLinksEditorHtml(title, artist){
  var cur = fuLinks.songs[mk(title, artist)] || [];
  var avail = fuFiles.filter(function(f){ return f.cat!=="백업"; });
  if(!avail.length) return '<div class="hint">• 연결 가능 파일(음원·대본 등) 없음<br>• ‘홈 → 파일 저장 → 파일 보관함’ 먼저 업로드</div>';
  return '<div style="font-weight:600;margin-bottom:4px">파일 보관함 연결 (음원·대본·문서)</div>'
    + '<div class="fu-lklist">'
    + avail.map(function(f){
      var chk = cur.indexOf(f.id)>-1;
      return '<div class="fu-lkrow"><label><input type="checkbox"'+(chk?' checked':'')+' onchange="fuToggleSongLinkCur(\''+f.id+'\',this.checked)">'
        + '<span><b>'+esc(f.name)+'</b><br><span class="fmeta">'+esc(f.cat)+' · '+esc(fmtSize(f.size))+'</span></span></label>'
        + '<button type="button" onclick="fuOpenOrDownload(\''+f.id+'\')">'+(fuCanPreview(f)?'열기':'받기')+'</button></div>';
    }).join("")
    + '</div>';
}
function fuPickSongLinkDlg(qid){
  var e = bcQ.find(function(x){ return x.id===qid; }); if(!e) return;
  openLinks(e.title, e.artist);
}
function fuPickDateLinkDlg(){
  var cur = fuLinks.dates[qDate] || [];
  var avail = fuFiles.filter(function(f){ return f.cat!=="백업"; });
  var body = avail.length
? '<div class="fu-lklist">' + avail.map(function(f){
        var chk = cur.indexOf(f.id)>-1;
        return '<div class="fu-lkrow"><label><input type="checkbox"'+(chk?' checked':'')+' onchange="fuToggleDateLink(\''+qDate+'\',\''+f.id+'\',this.checked)">'
          + '<span><b>'+esc(f.name)+'</b><br><span class="fmeta">'+esc(f.cat)+' · '+esc(fmtSize(f.size))+'</span></span></label>'
          + '<button type="button" onclick="fuOpenOrDownload(\''+f.id+'\')">'+(fuCanPreview(f)?'열기':'받기')+'</button></div>';
      }).join("") + '</div>'
    : '<p class="hint">• 연결할 파일 없음<br>• ‘홈 → 파일 저장 → 파일 보관함’ 먼저 업로드</p>';
  xdlg("fuDateLkDlg", '<div class="dwrap"><div class="dhead"><h2>'+esc(qDate.slice(5).replace("-","/"))+' 방송 파일 연결</h2></div>'
    + '<p class="hint">• 방송용 대본·큐시트·오프닝 음원 등 체크 연결<br>• 방송 모드 바로 열기 가능</p>'
    + body + '<div class="acts"><button type="button" onclick="openFeature(\'files\',\'fu\');closeD(\'fuDateLkDlg\')">파일 보관함 열기</button> <button type="button" class="pick" onclick="closeD(\'fuDateLkDlg\')">닫기</button></div></div>');
  openD("fuDateLkDlg");
}
function renderQFilesBar(){
  var box = document.getElementById("qFilesBar"); if(!box) return;
  var files = fuDateLinks(qDate);
  box.innerHTML = '<div class="qfiles"><div class="qfiles-top"><span><b>이 날짜 방송 파일</b> ('+files.length+'개)</span>'
    + '<button type="button" onclick="fuPickDateLinkDlg()">파일 연결·관리</button></div>'
    + (files.length? '<div class="qfile-list">'+files.map(function(f){
        var ic = fuCanPreview(f)==="audio"? "♪ " : "📎 ";
        return '<span class="qfile-chip"><button type="button" onclick="fuOpenOrDownload(\''+f.id+'\')" title="'+esc(f.cat+' · '+fmtSize(f.size))+'">'+esc(ic+f.name)+'</button>'
          + '<button type="button" class="x" onclick="fuToggleDateLink(\''+qDate+'\',\''+f.id+'\',false)" aria-label="연결 해제" title="연결 해제">×</button></span>';
      }).join("")+'</div>' : '<span class="yhint">대본·큐시트·오프닝 음원 같은 보관함 파일을 연결해 두면 방송 모드에서 바로 열기 가능.</span>')
    + '</div>';
}
function onairFilesHtml(d){
  var files = fuDateLinks(d); if(!files.length) return "";
  return '<div class="onfiles"><span class="onfiles-lbl">오늘 방송 파일</span>'
    + files.map(function(f){
        var ic = fuCanPreview(f)==="audio"? "♪ " : "📎 ";
        return '<button type="button" class="lnk fu" onclick="fuOpenOrDownload(\''+f.id+'\')">'+esc(ic+f.name)+'</button>';
      }).join("") + '</div>';
}

/* ===== 3. 백업 자동 정리 (보관 개수 제한 · 실행 시 암호 필요) ===== */
function fuBkKeepMax(){
  var v = parseInt(settings.files && settings.files.backupKeepMax, 10);
  return v > 0? v : 0;
}
function fuBkList(){
  return fuFiles.filter(function(f){ return f.cat==="백업"; }).slice().sort(function(a,b){ return b.at - a.at; });
}
function fuBkExcess(keep){
  var k = (keep!==undefined)? keep : fuBkKeepMax();
  if(!(k > 0)) return [];
  var list = fuBkList();
  return list.length > k? list.slice(k) : [];
}
function fuBkSyncUI(){
  var keep = fuBkKeepMax(), list = fuBkList(), ex = fuBkExcess(keep);
  var h = document.getElementById("bkKeepHint");
  if(h) h.textContent = keep
? "백업 보관 제한: 최근 "+keep+"개 (현재 "+list.length+"개"+(ex.length?", 정리 대상 "+ex.length+"개":"")+") · 정리 시 암호 필요"
    : "백업 보관 제한: 꺼짐 (현재 백업 "+list.length+"개 · ⚙ 파일 저장 설정에서 설정)";
  var info = document.getElementById("sFilesBkInfo");
  if(info) info.textContent = keep
? "현재 보관 중인 백업 "+list.length+"개 · 최근 "+keep+"개를 넘는 오래된 백업 "+ex.length+"개가 정리 대상."
    : "현재 보관 중인 백업 "+list.length+"개 · 제한이 꺼져 있어 모든 백업을 유지.";
}
function fuBkSetKeep(val){
  var prev = fuBkKeepMax(), next = parseInt(val, 10) || 0;
  var sel = document.getElementById("sFilesBkKeep");
  if(sel) sel.value = String(prev);   // 암호 확인 전까지 이전 값 유지
  if(next === prev) return;
  pwGate("백업 자동 정리 설정", "백업 자동 정리 설정을 변경하려면 암호를 입력.", function(){
    settings.files = settings.files || {};
    settings.files.backupKeepMax = next;
    saveSettings();
    if(sel) sel.value = String(next);
    fuBkSyncUI(); renderFu(); if(curView==="home") renderHome();
    if(next > 0){
      var ex = fuBkExcess(next);
      if(ex.length){
        appConfirm("현재 백업이 "+fuBkList().length+"개 있음.\n최근 "+next+"개만 남기고 오래된 "+ex.length+"개를 지금 삭제 진행?", function(){
          fuBkPruneNow(next);
        });
      }
    }
  });
}
function fuBkPruneNow(keep){
  var ex = fuBkExcess(keep);
  if(!ex.length){ fuMsg("정리할 오래된 백업 파일이 없음."); bkNote("정리할 오래된 백업 파일이 없음."); return; }
  var ids = ex.map(function(f){ return f.id; });
  Promise.all(ids.map(fuBlobDel)).then(function(){
    var idSet = {}; ids.forEach(function(id){ idSet[id] = 1; delete fuBulkSel[id]; });
    fuFiles = fuFiles.filter(function(f){ return!idSet[f.id]; });
    fuCleanupLinks();
    fuSaveMeta();
    var msg = "오래된 백업 파일 "+ex.length+"개를 정리(삭제)완료. (최근 "+keep+"개 유지)";
    try{ if(typeof auditLog==="function") auditLog("백업", "오래된 백업 "+ex.length+"개 정리 (최근 "+keep+"개 유지)"); }catch(e){}
    fuMsg(msg); bkNote(msg);
    renderFu(); fuBkSyncUI(); if(curView==="home") renderHome();
  });
}
function fuBkPruneAsk(){
  var keep = fuBkKeepMax();
  if(!(keep > 0)){
    var msg = "먼저 ⚙ 파일 저장 설정에서 ‘백업 파일 최대 보관 개수’를 정필요.";
    if(curView==="files" && filesTabCur==="fu") fuMsg(msg, true); else bkNote(msg);
    openSettings("files");
    return;
  }
  var ex = fuBkExcess(keep);
  if(!ex.length){
    var okMsg = "현재 백업이 "+fuBkList().length+"개라 정리할 파일이 없음. (제한: 최근 "+keep+"개)";
    if(curView==="files" && filesTabCur==="fu") fuMsg(okMsg); else bkNote(okMsg);
    return;
  }
  pwGate("오래된 백업 정리", "최근 "+keep+"개를 넘는 오래된 백업 "+ex.length+"개를 삭제하려면 암호를 입력.", function(){
    fuBkPruneNow(keep);
  });
}
function fuBkMaybeAutoPrune(){
  var keep = fuBkKeepMax();
  if(!(keep > 0)) return;
  var ex = fuBkExcess(keep);
  if(!ex.length) return;
  pwGate("백업 자동 정리", "새 백업이 저장되어 보관 개수 제한("+keep+"개)을 "+ex.length+"개 초과. 오래된 백업을 삭제하려면 암호를 입력. (취소하면 삭제하지 않음)", function(){
    fuBkPruneNow(keep);
  });
}

/* ===== 4. 파일 보관함 일괄 작업 & ZIP 내려받기 (순수 JS STORE 방식) ===== */
var fuBulkSel = {};
function fuFilteredRows(){
  var q = nz(fuQuery).trim().toLowerCase();
  var rows = fuFiles.filter(function(f){
    if(fuCatFilter && f.cat!==fuCatFilter) return false;
    return!q || [f.name, f.memo, f.cat].join(" ").toLowerCase().indexOf(q)>-1;
  }).slice();
  if(fuSortMode==="old") rows.sort(function(a,b){ return a.at-b.at; });
  else if(fuSortMode==="name") rows.sort(function(a,b){ return String(a.name).localeCompare(String(b.name), "ko"); });
  else if(fuSortMode==="size") rows.sort(function(a,b){ return b.size-a.size; });
  else if(fuSortMode==="sizes") rows.sort(function(a,b){ return a.size-b.size; });
  else rows.sort(function(a,b){ return b.at-a.at; });
  return rows;
}
function fuBulkToggle(id, on){ if(on) fuBulkSel[id] = 1; else delete fuBulkSel[id]; renderFuBulk(); }
function fuBulkAll(){ fuFilteredRows().forEach(function(f){ fuBulkSel[f.id] = 1; }); renderFu(); }
function fuBulkClear(){ fuBulkSel = {}; renderFu(); }
function renderFuBulk(){
  var bar = document.getElementById("fuBulkBar"); if(!bar) return;
  var valid = {}; fuFiles.forEach(function(f){ valid[f.id] = 1; });
  Object.keys(fuBulkSel).forEach(function(id){ if(!valid[id]) delete fuBulkSel[id]; });
  var ids = Object.keys(fuBulkSel);
  if(!ids.length){ bar.hidden = true; bar.innerHTML = ""; bar._h = ""; return; }
  var selSize = fuFiles.filter(function(f){ return fuBulkSel[f.id]; }).reduce(function(s,f){ return s+(f.size||0); }, 0);
  bar.hidden = false;
  var html = '<div class="bk1"><b>선택 '+ids.length+'개 ('+esc(fmtSize(selSize))+')</b> <button type="button" onclick="fuBulkAll()">보이는 파일 모두 선택</button> <button type="button" onclick="fuBulkClear()">선택 해제</button></div>'
    + '<div class="bk2"><span>분류 변경</span><select id="fuBulkCat" aria-label="변경할 분류">'+FU_CATS.map(function(c){ return '<option value="'+esc(c)+'">'+esc(c)+'</option>'; }).join("")+'</select>'
    + '<button type="button" onclick="fuBulkSetCat()">적용</button>'
    + '<button type="button" class="pick" onclick="fuBulkZip()">ZIP 내려받기</button>'
    + '<button type="button" class="del" onclick="fuBulkDel()">선택 삭제</button></div>';
  if(bar._h!== html){ bar.innerHTML = html; bar._h = html; }
}
function fuBulkSetCat(){
  var sel = document.getElementById("fuBulkCat"), cat = sel? sel.value : "일반";
  if(FU_CATS.indexOf(cat)<0) return;
  var n = 0;
  fuFiles.forEach(function(f){ if(fuBulkSel[f.id] && f.cat!==cat){ f.cat = cat; n++; } });
  if(n){ fuSaveMeta(); fuMsg(n+"개 파일의 분류를 ‘"+cat+"’(으)로 변경 완료."); renderFu(); if(curView==="home") renderHome(); }
  else fuMsg("바꿀 파일이 없음.");
}
function fuBulkDel(){
  var targets = fuFiles.filter(function(f){ return fuBulkSel[f.id]; });
  if(!targets.length) return;
  appConfirm("선택한 파일 "+targets.length+"개를 삭제 진행?\n복구 불가.", function(){
    var ids = targets.map(function(f){ return f.id; });
    Promise.all(ids.map(fuBlobDel)).then(function(){
      var idSet = {}; ids.forEach(function(id){ idSet[id] = 1; delete fuBulkSel[id]; });
      fuFiles = fuFiles.filter(function(f){ return!idSet[f.id]; });
      fuCleanupLinks();
      fuSaveMeta(); fuMsg("선택한 파일 "+ids.length+"개 삭제 완료.");
      renderFu(); if(curView==="home") renderHome();
      try{ renderQ(); onairRefresh(); }catch(e){}
    });
  });
}
var CRC32_TBL = (function(){
  var t = new Uint32Array(256);
  for(var i=0;i<256;i++){ var c = i; for(var k=0;k<8;k++) c = (c&1)? (0xEDB88320^(c>>>1)) : (c>>>1); t[i] = c>>>0; }
  return t;
})();
function crc32(bytes){
  var c = 0xFFFFFFFF;
  for(var i=0;i<bytes.length;i++) c = CRC32_TBL[(c^bytes[i])&0xFF] ^ (c>>>8);
  return (c^0xFFFFFFFF)>>>0;
}
function utf8Bytes(str){
  if(window.TextEncoder) return new TextEncoder().encode(str);
  var s = unescape(encodeURIComponent(str)), u = new Uint8Array(s.length);
  for(var i=0;i<s.length;i++) u[i] = s.charCodeAt(i);
  return u;
}
function buildZipBlob(entries){
  // entries: [{name, bytes:Uint8Array, at:ms}]
  function dosDT(ms){
    var d = new Date(ms || Date.now());
    var yr = Math.max(1980, d.getFullYear()) - 1980;
    return {
      time: ((d.getHours()&31)<<11) | ((d.getMinutes()&63)<<5) | (Math.floor(d.getSeconds()/2)&31),
      date: ((yr&127)<<9) | (((d.getMonth()+1)&15)<<5) | (d.getDate()&31)
    };
  }
  var locals = [], centrals = [], offset = 0;
  entries.forEach(function(en){
    var nb = utf8Bytes(en.name), data = en.bytes, crc = crc32(data), dt = dosDT(en.at);
    var lh = new ArrayBuffer(30 + nb.length), lv = new DataView(lh);
    lv.setUint32(0, 0x04034B50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);   // UTF-8 filename
    lv.setUint16(8, 0, true);        // STORE (no compression)
    lv.setUint16(10, dt.time, true);
    lv.setUint16(12, dt.date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nb.length, true);
    lv.setUint16(28, 0, true);
    new Uint8Array(lh, 30).set(nb);
    locals.push(new Uint8Array(lh), data);

    var ch = new ArrayBuffer(46 + nb.length), cv = new DataView(ch);
    cv.setUint32(0, 0x02014B50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dt.time, true);
    cv.setUint16(14, dt.date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nb.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    new Uint8Array(ch, 46).set(nb);
    centrals.push(new Uint8Array(ch));
    offset += 30 + nb.length + data.length;
  });
  var cdSize = centrals.reduce(function(s, u){ return s + u.length; }, 0);
  var eocd = new ArrayBuffer(22), ev = new DataView(eocd);
  ev.setUint32(0, 0x06054B50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);
  return new Blob(locals.concat(centrals, [new Uint8Array(eocd)]), {type:"application/zip"});
}
function fuBulkZip(){
  var targets = fuFiles.filter(function(f){ return fuBulkSel[f.id]; });
  if(!targets.length) return;
  fuMsg("ZIP 파일을 묶는 중… ("+targets.length+"개)");
  var used = {};
  function uniqueName(nm){
    var safe = String(nm || "file").replace(/[\\/:*?"<>|]/g, "_");
    if(!used[safe]){ used[safe] = 1; return safe; }
    var dot = safe.lastIndexOf("."), base = dot>0? safe.slice(0,dot) : safe, ext = dot>0? safe.slice(dot) : "";
    var n = 2; while(used[base+" ("+n+")"+ext]) n++;
    var out = base+" ("+n+")"+ext; used[out] = 1; return out;
  }
  Promise.all(targets.map(function(f){
    return fuBlobGet(f.id).then(function(blob){
      if(!blob) return null;
      return blob.arrayBuffer().then(function(buf){ return {name:uniqueName(f.name), bytes:new Uint8Array(buf), at:f.at}; });
    });
  })).then(function(res){
    var entries = res.filter(Boolean);
    if(!entries.length){ fuMsg("압축할 파일 원본을 찾을 수 없음.", true); return; }
    var zip = buildZipBlob(entries);
    var d = new Date(), fn = "파일보관함_"+d.getFullYear()+pad2(d.getMonth()+1)+pad2(d.getDate())+"_"+pad2(d.getHours())+pad2(d.getMinutes())+".zip";
    var url = URL.createObjectURL(zip), a = document.createElement("a");
    a.href = url; a.download = fn; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function(){ URL.revokeObjectURL(url); }, 2000);
    fuMsg("‘"+fn+"’ ("+entries.length+"개, "+fmtSize(zip.size)+") 내려받기를 시작완료.");
  }, function(){ fuMsg("ZIP 파일을 생성 실패.", true); });
}

/* ===== 5. 방송 전 체크리스트 (장비·인수인계 연동) & 방송 일지 ===== */
var BCLKEY = "morningMusic.bcLog.v1";
var BCL_DEFAULTS = [
  "마이크·음향 믹서 전원 확인",
  "배경음·송출 볼륨 테스트",
  "오늘 방송 곡 검열·재생 순서 확인",
  "공지·대본 및 연결 파일 준비",
  "방송 종료 후 마이크 끄기·장비 정리"
];
var bcLog = {items:[], logs:{}}, clPend = "", clPendT = 0, bclOpen = false;
function loadBcLog(){
  try{
    var o = JSON.parse(store.getItem(BCLKEY) || "{}") || {};
    var items = (Array.isArray(o.items) && o.items.length)
? o.items.filter(function(x){ return x && x.id && x.text; }).map(function(x){ return {id:String(x.id), text:String(x.text).slice(0,120)}; })
      : BCL_DEFAULTS.map(function(t, i){ return {id:"d"+(i+1), text:t}; });
    bcLog = {items:items, logs:(o.logs && typeof o.logs==="object" &&!Array.isArray(o.logs))? o.logs : {}};
  }catch(e){
    bcLog = {items:BCL_DEFAULTS.map(function(t, i){ return {id:"d"+(i+1), text:t}; }), logs:{}};
  }
}
function saveBcLog(){ try{ store.setItem(BCLKEY, JSON.stringify(bcLog)); }catch(e){ console.warn("저장 실패", e); } }
function restoreBcLogObj(o){
  if(!o || typeof o!=="object") return;
  if(Array.isArray(o.items) && o.items.length &&!bcLog.items.length){
    bcLog.items = o.items.filter(function(x){ return x && x.id && x.text; });
  }
  if(o.logs && typeof o.logs==="object"){
    Object.keys(o.logs).forEach(function(d){
      if(/^\d{4}-\d{2}-\d{2}$/.test(d) && !bcLog.logs[d]) bcLog.logs[d] = o.logs[d];
    });
  }
  saveBcLog();
}
function bcLogOf(d){
  if(!bcLog.logs[d]) bcLog.logs[d] = {checks:{}, note:"", by:"", done:false, at:0};
  if(!bcLog.logs[d].checks || typeof bcLog.logs[d].checks!=="object") bcLog.logs[d].checks = {};
  return bcLog.logs[d];
}
function bclStats(d){
  var lg = bcLog.logs[d] || {checks:{}}, tot = bcLog.items.length, done = 0;
  bcLog.items.forEach(function(it){ if(lg.checks && lg.checks[it.id]) done++; });
  return {tot:tot, done:done};
}
function renderQChecklist(){
  var box = document.getElementById("qChecklist"); if(!box) return;
  var prevDet = box.querySelector("details"); if(prevDet) bclOpen = prevDet.open;
  var lg = bcLog.logs[qDate] || {checks:{}, note:"", by:"", done:false};
  var st = bclStats(qDate), equip = String((club.info && club.info.equip) || "").trim(), hovTxt = String((hov && hov.memo) || "").trim();
  var hovShort = hovTxt.length > 140? hovTxt.slice(0, 140) + "…" : hovTxt;
  var refHtml = '';
  if(equip || hovShort){
    refHtml = '<div class="bcl-ref">'
      + (equip ? '<div><b>장비 목록:</b> '+esc(equip).replace(/\n/g, ", ")+'</div>' : '')
      + (hovShort? '<div><b>인수인계 요약:</b> '+esc(hovShort)+' <button type="button" onclick="openFeature(\'club\',\'ch\')" style="padding:2px 6px;font-size:calc(.78rem * var(--fsk,1))">전체 보기</button></div>' : '')
      + '</div>';
  }
  box.innerHTML = '<details class="bcl-box"'+(bclOpen?' open':'')+' ontoggle="bclOpen=this.open">'
    + '<summary><span>방송 전 체크리스트 · '+st.done+' / '+st.tot+' 완료'+(lg.done?' <span class="tag dup">일지 마감</span>':'')+'</span><span class="yhint">클릭해서 '+(bclOpen?'접기':'펼치기')+'</span></summary>'
    + '<div class="bcl-body">'
    + refHtml
    + '<div class="bcl-items">'
    + (bcLog.items.length? bcLog.items.map(function(it){
        var c =!!(lg.checks && lg.checks[it.id]);
        return '<label class="bcl-item'+(c?' done':'')+'"><input type="checkbox"'+(c?' checked':'')+' onchange="bclToggle(\''+qDate+'\',\''+esc(it.id)+'\',this.checked)"><span>'+esc(it.text)+'</span></label>';
      }).join("") : '<span class="yhint">등록된 체크 항목이 없음. 방송반 정보 → 방송 일지에서 추가.</span>')
    + '</div>'
    + '<div class="bcl-note">'
    + '<textarea rows="2" placeholder="방송 일지 메모 (특이사항, 장비 이상, 다음 당번 전달사항 등)" aria-label="방송 일지 메모" oninput="bclSetField(\''+qDate+'\',\'note\',this.value)">'+esc(lg.note||"")+'</textarea>'
    + '<div class="bcl-foot">'
    + '<div class="bcl-meta"><input type="text" placeholder="작성자/담당" size="10" aria-label="작성자" value="'+esc(lg.by||"")+'" oninput="bclSetField(\''+qDate+'\',\'by\',this.value)">'
    + '<button type="button" class="'+(lg.done?'':'pick')+'" onclick="bclToggleDone(\''+qDate+'\')">'+(lg.done?'일지 마감 취소':'방송 완료 기록')+'</button></div>'
    + '<button type="button" onclick="openFeature(\'club\',\'cl\')">항목 편집·전체 일지</button>'
    + '</div></div></div></details>';
}
function bclToggle(d, itemId, on){
  var lg = bcLogOf(d);
  if(on) lg.checks[itemId] = true; else delete lg.checks[itemId];
  lg.at = Date.now(); saveBcLog(); renderQChecklist();
  if(curView==="club" && clubTabCur==="cl") renderCl();
}
function bclSetField(d, field, val){
  var lg = bcLogOf(d);
  lg[field] = String(val || "").slice(0, field==="note"? 2000 : 40);
  lg.at = Date.now(); saveBcLog();
}
function bclToggleDone(d){
  var lg = bcLogOf(d);
  lg.done =!lg.done; lg.at = Date.now();
  if(lg.done &&!lg.by) lg.by = dutyText(d) || "";
  saveBcLog(); renderQChecklist();
  qMsg(lg.done ? d.slice(5).replace("-","/")+" 방송 일지 기록 완료." : "일지 마감을 취소 완료.");
  if(curView==="club" && clubTabCur==="cl") renderCl();
}
function clMsg(t, bad){ var m = document.getElementById("clMsg"); if(m){ m.style.color = bad? "var(--bad)" : ""; m.textContent = t || ""; } }
function clAddItem(e){
  if(e && e.preventDefault) e.preventDefault();
  var inp = document.getElementById("clNewItem"), txt = tidyStr(inp? inp.value : "").slice(0, 120);
  if(!txt){ clMsg("체크할 항목 입력 필요.", true); return false; }
  bcLog.items.push({id:"c"+uid(), text:txt}); saveBcLog();
  if(inp) inp.value = ""; clMsg("체크 항목 추가 완료."); renderCl(); try{ renderQChecklist(); }catch(z){}
  return false;
}
function clDelItem(id){
  clearTimeout(clPendT);
  if(clPend===id){
    clPend = "";
    bcLog.items = bcLog.items.filter(function(x){ return x.id!==id; });
    saveBcLog(); clMsg("항목 삭제 완료."); renderCl(); try{ renderQChecklist(); }catch(z){}
    return;
  }
  clPend = id; clPendT = setTimeout(function(){ clPend = ""; renderCl(); }, 4000); renderCl();
}
function clResetTpl(){
  appConfirm("체크리스트 항목을 기본 5개 항목으로 초기화 진행?\n(지난 방송 일지 기록은 유지됨.)", function(){
    bcLog.items = BCL_DEFAULTS.map(function(t, i){ return {id:"d"+(i+1), text:t}; });
    saveBcLog(); clMsg("기본 항목으로 복원 완료."); renderCl(); try{ renderQChecklist(); }catch(z){}
  });
}
function clOpenDate(d){
  qDate = d; go("music"); showTab("q"); renderQ();
}
function renderCl(){
  var ref = document.getElementById("clRefBox"), tpl = document.getElementById("clTplList"), ls = document.getElementById("clLogList"), sum = document.getElementById("clLogSum");
  if(!tpl ||!ls) return;
  var equip = String((club.info && club.info.equip) || "").trim(), hovTxt = String((hov && hov.memo) || "").trim();
  if(ref){
    ref.innerHTML = '<div><b>연동된 장비 목록:</b> '+(equip? esc(equip).replace(/\n/g, ", ") : '<span class="yhint">기본 정보 탭에서 장비를 입력하면 여기에 자동으로 보여요.</span>')+'</div>'
      + '<div><b>연동된 인수인계 메모:</b> '+(hovTxt? esc(hovTxt.length>180?hovTxt.slice(0,180)+"…":hovTxt) : '<span class="yhint">인수인계 탭에 적은 메모가 자동으로 연결됨.</span>')+'</div>';
  }
  tpl.innerHTML = bcLog.items.length? bcLog.items.map(function(it, idx){
    var pend = (clPend===it.id);
    return '<li class="cmrow"><div><div class="name">'+(idx+1)+'. '+esc(it.text)+'</div></div>'
      + '<div class="rowact"><button type="button" class="del'+(pend?' sure':'')+'" onclick="clDelItem(\''+esc(it.id)+'\')">'+(pend?'정말 삭제?':'삭제')+'</button></div></li>';
  }).join("") : '<li class="empty">등록된 체크리스트 항목이 없음.</li>';
  var dates = Object.keys(bcLog.logs || {}).filter(function(d){
    var lg = bcLog.logs[d];
    return lg && (lg.done || (lg.note||"").trim() || Object.keys(lg.checks||{}).length);
  }).sort().reverse();
  if(sum) sum.innerHTML = dates.length? "기록된 방송 일지 <b>"+dates.length+"</b>건 (최근 30건 표시)" : "아직 기록된 방송 일지가 없음. 방송 편성 탭에서 체크리스트를 작성해 확인.";
  ls.innerHTML = dates.slice(0, 30).map(function(d){
    var lg = bcLog.logs[d], st = bclStats(d), du = dutyText(d), qn = qEntries(d).length;
    return '<div class="bcl-logcard"><div class="bcl-logtop"><b>'+esc(d)+' ('+esc(WD[wdOf(d)])+')'+(lg.done?' <span class="tag dup">완료</span>':'')+'</b>'
      + '<button type="button" onclick="clOpenDate(\''+d+'\')">편성 열기</button></div>'
      + '<div class="ptime">체크 '+st.done+'/'+st.tot+(qn?' · 편성 '+qn+'곡':'')+(du?' · 당번 '+esc(du):'')+(lg.by?' · 작성 '+esc(lg.by):'')+'</div>'
      + (lg.note? '<div class="bbody">'+esc(lg.note)+'</div>' : '')+'</div>';
  }).join("");
}

/* ===== 6. 이벤트 결과·월간 결산 화면 보기 ===== */
function rptOrgLine(){
  var parts = [];
  if(club.info && club.info.school) parts.push(club.info.school);
  if(club.info && club.info.name) parts.push(club.info.name);
  return parts.join(" ");
}
function showReportDlg(title, html){
  xdlg("rptDlg", '<div class="dwrap"><div class="dhead"><h2>'+esc(title)+'</h2><button type="button" onclick="closeD(\'rptDlg\')">닫기</button></div>'
    + '<div id="rptPreviewBox" style="border:1px solid var(--line);border-radius:10px;padding:14px;background:var(--panel);max-height:66vh;overflow:auto">'+html+'</div>'
    + '<div class="acts"><button type="button" onclick="closeD(\'rptDlg\')">닫기</button></div></div>');
  var d = document.getElementById("rptDlg"); if(d) d.style.width = "min(860px,calc(100% - 28px))";
  openD("rptDlg");
}
function openMonthlyReport(){
  var all = allSongs(), st = dashStats(all), ymStr = year+"년 "+month+"월";
  var groups = {}; all.forEach(function(s){ var k = mk(s.title, s.artist); (groups[k] = groups[k] || {t:s.title, a:s.artist, n:0}).n++; });
  var gl = Object.keys(groups).map(function(k){ return groups[k]; }).sort(function(a,b){ return b.n-a.n; });
  var cls = {}; all.forEach(function(s){ if(s.fromEvent && s.cls){ var c = String(s.cls).trim().replace(/반$/,"")+"반"; cls[c] = (cls[c]||0)+1; } });
  var cl = Object.keys(cls).map(function(k){ return [k, cls[k]]; }).sort(function(a,b){ return b[1]-a[1]; });
  var cmax = Math.max(st.ok, st.tri, st.x, 1), ymPrefix = year+"-"+pad2(month)+"-";
  var mLogs = Object.keys(bcLog.logs || {}).filter(function(d){ return d.indexOf(ymPrefix)===0; }).sort();
  var org = rptOrgLine(), today = new Date();
  var html = '<div class="rpt-wrap">'
    + '<div class="rpt-head"><div><h2>'+esc(ymStr)+' 아침 방송 월간 결산 리포트</h2>'+(org?'<div class="rpt-sub">'+esc(org)+'</div>':'')+'</div>'
    + '<div class="rpt-sub">출력일 '+today.getFullYear()+'.'+pad2(today.getMonth()+1)+'.'+pad2(today.getDate())+'</div></div>'
    + '<div class="rpt-kpis">'
    + [["총 신청곡",st.total],["검열 완료",st.cen],["미검열",st.unc],["✓ 통과",st.ok],["△ 주의",st.tri],["✕ 불가",st.x],["방송 완료",st.played],["방송 대기",st.wait],["방송 안 함",st.skip]].map(function(x){ return '<div class="rpt-kpi"><b>'+x[1]+'</b><span>'+x[0]+'</span></div>'; }).join("")
    + '</div>'
    + '<div class="rpt-sec"><h3>검열 결과 비율</h3>'+dBar("✓ 통과",st.ok,cmax,"c-ok")+dBar("△ 주의",st.tri,cmax,"c-tri")+dBar("✕ 불가",st.x,cmax,"c-x")
    + '<p class="hint">검열 완료 '+st.cen+'곡 기준: ✓ '+(st.cen?Math.round(st.ok/st.cen*100):0)+'% · △ '+(st.cen?Math.round(st.tri/st.cen*100):0)+'% · ✕ '+(st.cen?Math.round(st.x/st.cen*100):0)+'%</p></div>'
    + '<div class="rpt-sec"><h3>가장 많이 신청된 곡 (TOP 10)</h3>'
    + (gl.length? gl.slice(0,10).map(function(g,i){ return dBar((i+1)+". "+esc(g.t)+(g.a?" - "+esc(g.a):""), g.n, gl[0].n); }).join("") : '<p class="hint">신청곡이 없음.</p>')+'</div>'
    + (cl.length? '<div class="rpt-sec"><h3>이벤트 반별 신청 현황</h3>'+cl.slice(0,10).map(function(x){ return dBar(esc(x[0]), x[1], cl[0][1]); }).join("")+'</div>' : '')
    + (mLogs.length? '<div class="rpt-sec"><h3>이 달 방송 일지 요약 ('+mLogs.length+'일)</h3><table class="rpt-tbl"><thead><tr><th>날짜</th><th>체크</th><th>당번/작성</th><th>메모</th></tr></thead><tbody>'
      + mLogs.map(function(d){ var lg = bcLog.logs[d], bs = bclStats(d); return '<tr><td>'+esc(d)+'</td><td>'+bs.done+'/'+bs.tot+(lg.done?' (완료)':'')+'</td><td>'+esc(lg.by || dutyText(d) || '-')+'</td><td>'+esc(lg.note || '-')+'</td></tr>'; }).join("")
      + '</tbody></table></div>' : '')
    + '<div class="rpt-sec"><h3>전체 신청곡 목록 ('+all.length+'건)</h3>'
    + (all.length? '<table class="rpt-tbl"><thead><tr><th>#</th><th>구분</th><th>곡명</th><th>아티스트</th><th>검열</th><th>재생</th><th>비고</th></tr></thead><tbody>'
      + all.map(function(s,i){
          var kind = s.fromEvent? (s.evName||"이벤트") : (s.requested===false? "선곡" : "신청곡");
          var cen = s.censor? SYM[s.censor] : "미검열";
          var pl = s.play==="o"? "완료" : s.play==="x"? "안 함" : "대기";
          var note = s.fromEvent ? [s.cls?s.cls+( /반$/.test(s.cls)?"":"반"):"", s.person||s.name||""].filter(Boolean).join(" ") : (s.reqTime||"");
          return '<tr><td>'+(i+1)+'</td><td>'+esc(kind)+'</td><td>'+esc(s.title)+'</td><td>'+esc(s.artist||"-")+'</td><td>'+esc(cen)+'</td><td>'+esc(pl)+'</td><td>'+esc(note||"-")+'</td></tr>';
        }).join("") + '</tbody></table>' : '<p class="hint">표시할 곡이 없음.</p>')
    + '</div></div>';
  showReportDlg(ymStr+" 월간 결산 리포트", html);
}
function openEventReport(evId){
  var ev = evById(evId); if(!ev) return;
  var ens = ev.entries || [], st = {total:ens.length, cen:0, ok:0, tri:0, x:0, played:0, wait:0, skip:0};
  var cls = {}, groups = {};
  ens.forEach(function(e){
    if(e.result){ st.cen++; st[e.result]++; }
    if(e.play==="o") st.played++; else if(e.play==="x") st.skip++; else if(e.result==="ok"||e.result==="tri") st.wait++;
    var ck = String(e.cls||"").trim(); if(ck){ var clbl = ck.replace(/반$/,"")+"반"; cls[clbl] = (cls[clbl]||0)+1; }
    var gk = mk(e.title, e.artist); (groups[gk] = groups[gk] || {t:e.title, a:e.artist, n:0}).n++;
  });
  var cl = Object.keys(cls).map(function(k){ return [k, cls[k]]; }).sort(function(a,b){ return b[1]-a[1]; });
  var gl = Object.keys(groups).map(function(k){ return groups[k]; }).sort(function(a,b){ return b.n-a.n; });
  var cmax = Math.max(st.ok, st.tri, st.x, 1), org = rptOrgLine(), today = new Date(), per = fmtPeriod(ev);
  var html = '<div class="rpt-wrap">'
    + '<div class="rpt-head"><div><h2>'+esc(ev.name)+' 결과 리포트</h2><div class="rpt-sub">'+[org, per? "기간 "+per : ""].filter(Boolean).join(" · ")+'</div></div>'
    + '<div class="rpt-sub">출력일 '+today.getFullYear()+'.'+pad2(today.getMonth()+1)+'.'+pad2(today.getDate())+'</div></div>'
    + (ev.memo? '<div class="rpt-sec"><h3>이벤트 메모</h3><p class="rpt-memo">'+esc(ev.memo)+'</p></div>' : '')
    + '<div class="rpt-kpis">'
    + [["총 신청",st.total],["참여 반",cl.length],["✓ 통과",st.ok],["△ 주의",st.tri],["✕ 불가",st.x],["방송 완료",st.played],["방송 대기",st.wait]].map(function(x){ return '<div class="rpt-kpi"><b>'+x[1]+'</b><span>'+x[0]+'</span></div>'; }).join("")
    + '</div>'
    + '<div class="rpt-sec"><h3>검열 결과 비율</h3>'+dBar("✓ 통과",st.ok,cmax,"c-ok")+dBar("△ 주의",st.tri,cmax,"c-tri")+dBar("✕ 불가",st.x,cmax,"c-x")+'</div>'
    + (cl.length? '<div class="rpt-sec"><h3>반별 신청 현황</h3>'+cl.map(function(x){ return dBar(esc(x[0]), x[1], cl[0][1]); }).join("")+'</div>' : '')
    + (gl.length? '<div class="rpt-sec"><h3>인기 신청곡 (TOP 10)</h3>'+gl.slice(0,10).map(function(g,i){ return dBar((i+1)+". "+esc(g.t)+(g.a?" - "+esc(g.a):""), g.n, gl[0].n); }).join("")+'</div>' : '')
    + '<div class="rpt-sec"><h3>전체 신청 내역 ('+ens.length+'건)</h3>'
    + (ens.length? '<table class="rpt-tbl"><thead><tr><th>#</th><th>반</th><th>이름</th><th>곡명</th><th>아티스트</th><th>검열</th><th>재생</th></tr></thead><tbody>'
      + ens.map(function(e,i){
          return '<tr><td>'+(i+1)+'</td><td>'+esc(e.cls||"-")+'</td><td>'+esc(e.name||"-")+'</td><td>'+esc(e.title)+'</td><td>'+esc(e.artist||"-")+'</td><td>'+esc(e.result?SYM[e.result]:"미검열")+'</td><td>'+esc(e.play==="o"?"완료":e.play==="x"?"안 함":"대기")+'</td></tr>';
        }).join("") + '</tbody></table>' : '<p class="hint">신청 내역이 없음.</p>')
    + '</div></div>';
  showReportDlg(ev.name+" 결과 리포트", html);
}

/* ===== 로지텍 액션링 스타일 원형 더보기 메뉴 (원래 … 버튼 중심에 직접 펼침) ===== */
var _ringEl = null, _ringSum = null, _ringHost = null, _ringPrevFocus = null;
function ringIconOf(label){
  var t = String(label || "");
  if(t.indexOf("프롬프트")>-1) return "✨";
  if(t.indexOf("가사 복사")>-1) return "📝";
  if(t.indexOf("가사 검색")>-1) return "🔎";
  if(t.indexOf("가사 등록")>-1) return "📖";
  if(t.indexOf("복사")>-1) return "📋";
  if(t.indexOf("이벤트")>-1) return "🎉";
  if(t.indexOf("사유")>-1) return "💬";
  if(t.indexOf("링크")>-1) return "🔗";
  if(t.indexOf("대기열")>-1) return "📻";
  return "•";
}
function ringShortLabel(label){
  return String(label || "")
    .replace("곡명, 아티스트 복사", "곡명·가수 복사")
    .replace("검열 프롬프트 복사", "프롬프트 복사")
    .replace("검열 사유 편집", "검열 사유")
    .replace("링크 등록·수정", "링크·파일")
    .replace("방송 대기열에 추가", "대기열 추가")
    .replace("이벤트에서 보기", "이벤트 보기");
}
function positionActionRing(){
  if(!_ringHost ||!_ringSum) return;
  if(!document.body.contains(_ringSum)){ closeActionRing(); return; }
  var rect = _ringSum.getBoundingClientRect();
  _ringHost.style.left = Math.round(rect.left + rect.width / 2) + "px";
  _ringHost.style.top = Math.round(rect.top + rect.height / 2) + "px";
}
function closeActionRing(skipFocus){
  if(!_ringEl) return;
  var el = _ringEl, sum = _ringSum;
  _ringEl = null; _ringSum = null; _ringHost = null;
  if(sum) sum.classList.remove("aring-origin-open");
  el.classList.remove("open");
  el.querySelectorAll(".aring-item").forEach(function(b){ b.style.transform = "translate(-50%,-50%) scale(.3)"; b.style.opacity = "0"; });
  setTimeout(function(){ if(el.parentNode) el.parentNode.removeChild(el); }, 180);
  if(!skipFocus && _ringPrevFocus && _ringPrevFocus.focus){ try{ _ringPrevFocus.focus(); }catch(e){} }
  _ringPrevFocus = null;
}
function openActionRing(summaryEl, detailsEl){
  if(_ringSum === summaryEl){ closeActionRing(); return; }
  closeActionRing(true);
  var menu = detailsEl.querySelector(".moremenu");
  if(!menu) return;
  var btns = Array.prototype.slice.call(menu.querySelectorAll("button"));
  if(!btns.length) return;
  _ringSum = summaryEl;
  _ringPrevFocus = summaryEl;
  summaryEl.classList.add("aring-origin-open");

  var rect = summaryEl.getBoundingClientRect();
  var cx = Math.round(rect.left + rect.width / 2);
  var cy = Math.round(rect.top + rect.height / 2);
  var vw = window.innerWidth || document.documentElement.clientWidth;
  var vh = window.innerHeight || document.documentElement.clientHeight;
  var n = btns.length;
  var baseR = n <= 5? 92 : n <= 7? 108 : n <= 9? 122 : 134;
  var R = Math.max(76, Math.min(baseR, Math.floor(Math.min(vw, vh) * 0.34)));

  var layer = document.createElement("div");
  layer.id = "actionRingLayer";
  layer.setAttribute("role", "menu");
  layer.setAttribute("aria-label", "더 보기 원형 메뉴");

  var host = document.createElement("div");
  host.className = "aring-host";
  host.style.left = cx + "px";
  host.style.top = cy + "px";

  var orbit = document.createElement("div");
  orbit.className = "aring-orbit";
  var diam = (R * 2) + "px";
  orbit.style.width = diam;
  orbit.style.height = diam;
  host.appendChild(orbit);

  var halfW = 43, halfH = 34;
  var nodes = btns.map(function(orig, i){
    var angle = -Math.PI / 2 + (i * Math.PI * 2) / n;
    var dx = Math.round(Math.cos(angle) * R);
    var dy = Math.round(Math.sin(angle) * R);
    // 화면 끝으로만 나가지 않게 개별 항목 위치를 살짝 안쪽으로 맞춤 (중심은 원래 … 버튼 고정)
    var tx = cx + dx, ty = cy + dy;
    if(tx < halfW) dx = halfW - cx;
    else if(tx > vw - halfW) dx = (vw - halfW) - cx;
    if(ty < halfH) dy = halfH - cy;
    else if(ty > vh - halfH) dy = (vh - halfH) - cy;

    var b = document.createElement("button");
    b.type = "button";
    b.className = "aring-item";
    b.setAttribute("role", "menuitem");
    var rawLbl = (orig.textContent || "").trim();
    b.title = rawLbl;
    b.innerHTML = '<span class="aring-ic" aria-hidden="true">'+esc(ringIconOf(rawLbl))+'</span><span>'+esc(ringShortLabel(rawLbl))+'</span>';
    b.style.transitionDelay = (i * 16) + "ms";
    b.addEventListener("click", function(ev){
      ev.stopPropagation();
      closeActionRing(true);
      setTimeout(function(){ try{ orig.click(); }catch(e){} }, 10);
    });
    host.appendChild(b);
    return {el:b, dx:dx, dy:dy};
  });

  layer.appendChild(host);
  document.body.appendChild(layer);
  _ringEl = layer;
  _ringHost = host;

  requestAnimationFrame(function(){
    requestAnimationFrame(function(){
      if(_ringEl!== layer) return;
      layer.classList.add("open");
      nodes.forEach(function(nd){
        nd.el.style.transform = "translate(calc(-50% + "+nd.dx+"px), calc(-50% + "+nd.dy+"px)) scale(1)";
        nd.el.style.opacity = "1";
      });
    });
  });
}
document.addEventListener("click", function(e){
  var sum = e.target && e.target.closest? e.target.closest("#appView details.more > summary") : null;
  if(sum){
    var det = sum.parentElement;
    if(!det) return;
    e.preventDefault();
    e.stopPropagation();
    det.removeAttribute("open");
    openActionRing(sum, det);
    return;
  }
  if(_ringEl &&!(e.target && e.target.closest && e.target.closest("#actionRingLayer .aring-item"))){
    closeActionRing(true);
  }
}, true);
document.addEventListener("keydown", function(e){ if(e.key==="Escape" && _ringEl) closeActionRing(); });
window.addEventListener("scroll", function(){ if(_ringEl) positionActionRing(); }, true);
window.addEventListener("resize", function(){ if(_ringEl) closeActionRing(true); });

/* ===== 1. 통합 검색 (Ctrl+K) ===== */
var _gsCat = "all", _gsItems = [], _gsActive = 0;
function openGlobalSearch(){
  var d = document.getElementById("gSearchDlg");
  if(!d){
    d = document.createElement("dialog");
    d.id = "gSearchDlg";
    d.className = "gs-dlg";
    d.setAttribute("aria-label", "통합 검색");
    d.innerHTML = '<div class="gs-box">'
      + '<div style="display:flex;gap:8px;align-items:center">'
      + '<input type="search" id="gsInp" class="gs-inp" placeholder="신청곡·이벤트·검열 결과·보드·파일 검색…" autocomplete="off" oninput="gsRender()" onkeydown="gsKey(event)">'
      + '<button type="button" onclick="closeD(\'gSearchDlg\')">닫기</button></div>'
      + '<div class="gs-cats" id="gsCats"></div>'
      + '<ul class="gs-list" id="gsList"></ul>'
      + '<div class="hint" style="margin:0;display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px"><span>↑/↓ 이동 · Enter 열기 · Esc 닫기</span><span id="gsCount"></span></div>'
      + '</div>';
    document.body.appendChild(d);
  }
  _gsCat = "all"; _gsActive = 0;
  openD("gSearchDlg");
  var inp = document.getElementById("gsInp");
  if(inp){ inp.value = ""; setTimeout(function(){ inp.focus(); }, 0); }
  gsRender();
}
function gsSetCat(c){ _gsCat = c; _gsActive = 0; gsRender(); var i = document.getElementById("gsInp"); if(i) i.focus(); }
function gsCollect(){
  var out = [];
  // 신청곡 (모든 저장 달 + 현재 달)
  var seenYM = {}, mList = savedMonths().slice();
  mList.forEach(function(x){ seenYM[x.y+"-"+x.m] = 1; });
  if(!seenYM[year+"-"+month]) mList.push({y:year, m:month});
  mList.forEach(function(ym){
    var arr = (ym.y===year && ym.m===month)? songs : loadKey(skey(ym.y, ym.m));
    arr.forEach(function(s){
      if(!s ||!s.title) return;
      out.push({cat:"song", tag:"신청곡", title:s.title, sub:[s.artist||"", ym.y+"년 "+ym.m+"월", s.censor?SYM[s.censor]+" "+LABEL[s.censor]:"미검열", s.person||s.name||""].filter(Boolean).join(" · "),
        hay:(s.title+" "+(s.artist||"")+" "+(s.person||s.name||"")+" "+ym.y+" "+ym.m).toLowerCase(),
        go:function(){ setPeriod(ym.y, ym.m); openFeature("music","req"); var rqEl=document.getElementById("rq"); if(rqEl){ rqEl.value=s.title; rq=s.title; render(); } }});
    });
  });
  // 이벤트 & 이벤트 곡
  var yrs = evYears().slice(); if(yrs.indexOf(year)<0) yrs.push(year);
  yrs.forEach(function(y){
    getEv(y).forEach(function(ev){
      if(!ev) return;
      out.push({cat:"ev", tag:"이벤트", title:ev.name||"(이름 없는 이벤트)", sub:[y+"년", (ev.entries||[]).length+"곡"].join(" · "),
        hay:((ev.name||"")+" "+y).toLowerCase(),
        go:function(){ if(y!==year) setPeriod(y, month); openFeature("music","ev"); evOpen = ev.id; renderE(); }});
      (ev.entries||[]).forEach(function(e){
        if(!e ||!e.title) return;
        out.push({cat:"ev", tag:"이벤트곡", title:e.title, sub:[e.artist||"", ev.name||"", e.cls||"", e.name||""].filter(Boolean).join(" · "),
          hay:(e.title+" "+(e.artist||"")+" "+(ev.name||"")+" "+(e.cls||"")+" "+(e.name||"")).toLowerCase(),
          go:function(){ openFeature("music","ev"); if(typeof goEvent==="function") goEvent(ev.id, y, e.id); }});
      });
    });
  });
  // 검열 결과
  results.forEach(function(r){
    if(!r ||!r.title) return;
    out.push({cat:"res", tag:"검열 결과", title:r.title, sub:[r.artist||"", r.result?SYM[r.result]+" "+LABEL[r.result]:""].filter(Boolean).join(" · "),
      hay:(r.title+" "+(r.artist||"")+" "+(r.result?LABEL[r.result]:"")).toLowerCase(),
      go:function(){ openFeature("music","res"); var qEl=document.getElementById("q"); if(qEl){ qEl.value=r.title; query=r.title; renderR(); } }});
  });
  // 등록된 가사
  lyricDB.forEach(function(x){
    if(!x || !x.title || !x.text) return;
    out.push({cat:"lyrics", tag:"가사", title:x.title, sub:[x.artist||"", "등록 가사"].filter(Boolean).join(" · "),
      hay:(x.title+" "+(x.artist||"")+" "+x.text).toLowerCase(),
      go:function(){ openFeature("music","req"); var rqEl=document.getElementById("rq"); if(rqEl){ rqEl.value=x.title; rq=x.title; render(); } }});
  });
  // 보드 글
  ((board&&board.items)||[]).forEach(function(b){
    if(!b) return;
    var tab = b.k==="t"? "bt" : b.k==="m"? "bm" : "bn";
    var kname = b.k==="t"? "할 일" : b.k==="m"? "메모" : "공지";
    var ttl = b.title || (b.text||"").slice(0,50) || "("+kname+")";
    out.push({cat:"board", tag:kname, title:ttl, sub:(b.body||b.text||"").replace(/\s+/g," ").slice(0,80),
      hay:(ttl+" "+(b.body||"")+" "+(b.text||"")+" "+kname).toLowerCase(),
      go:function(){ openFeature("board", tab); }});
  });
  // 파일 보관함
  (fuFiles||[]).forEach(function(f){
    if(!f) return;
    out.push({cat:"file", tag:"파일", title:f.name||"(파일)", sub:[f.cat||"일반", fmtSize(f.size||0), f.memo||""].filter(Boolean).join(" · "),
      hay:((f.name||"")+" "+(f.cat||"")+" "+(f.memo||"")).toLowerCase(),
      go:function(){ openFeature("files","fu"); try{ fuOpenOrDownload(f.id); }catch(e){} }});
  });
  return out;
}
function gsRender(){
  var catEl = document.getElementById("gsCats"), listEl = document.getElementById("gsList"), cntEl = document.getElementById("gsCount");
  if(!listEl) return;
  var cats = [["all","전체"],["song","신청곡"],["ev","이벤트"],["res","검열 결과"],["lyrics","가사"],["club","방송반"],["board","보드"],["file","파일"]];
  if(catEl) catEl.innerHTML = cats.map(function(c){ return '<button type="button" aria-pressed="'+(_gsCat===c[0])+'" onclick="gsSetCat(\''+c[0]+'\')">'+c[1]+'</button>'; }).join("");
  var qStr = ((document.getElementById("gsInp")||{value:""}).value || "").trim().toLowerCase();
  var terms = qStr? qStr.split(/\s+/).filter(Boolean) : [];
  var all = gsCollect();
  var filt = all.filter(function(it){
    if(_gsCat!=="all" && it.cat!==_gsCat) return false;
    return!terms.length || terms.every(function(t){ return it.hay.indexOf(t)>=0; });
  });
  _gsItems = filt.slice(0, 40);
  if(_gsActive >= _gsItems.length) _gsActive = Math.max(0, _gsItems.length-1);
  if(cntEl) cntEl.textContent = filt.length? (filt.length > 40? "상위 40건 / 총 "+filt.length+"건" : "총 "+filt.length+"건") : "결과 없음";
  listEl.innerHTML = _gsItems.length
? _gsItems.map(function(it, i){
        return '<li><button type="button" class="gs-item'+(i===_gsActive?' active':'')+'" onclick="gsPick('+i+')" onmouseenter="_gsActive='+i+'">'
          + '<span class="gs-tag">'+esc(it.tag)+'</span>'
          + '<span class="gs-txt"><b>'+esc(it.title)+'</b>'+(it.sub?'<span>'+esc(it.sub)+'</span>':'')+'</span></button></li>';
      }).join("")
    : '<li class="empty" style="padding:18px">'+(qStr? '‘'+esc(qStr)+'’에 맞는 항목이 없음.' : '찾을 단어를 입력하거나 분류를 골라 확인.')+'</li>';
}
function gsPick(idx){
  var it = _gsItems[idx]; if(!it) return;
  closeD("gSearchDlg");
  try{ it.go(); }catch(e){ console.error(e); }
}
function gsKey(e){
  if(e.key==="Escape"){ e.preventDefault(); e.stopPropagation(); closeD("gSearchDlg"); return; }
  if(e.key==="ArrowDown"){ e.preventDefault(); if(_gsItems.length){ _gsActive = (_gsActive+1)%_gsItems.length; gsRender(); var el=document.querySelector("#gsList .gs-item.active"); if(el) el.scrollIntoView({block:"nearest"}); } }
  else if(e.key==="ArrowUp"){ e.preventDefault(); if(_gsItems.length){ _gsActive = (_gsActive-1+_gsItems.length)%_gsItems.length; gsRender(); var el=document.querySelector("#gsList .gs-item.active"); if(el) el.scrollIntoView({block:"nearest"}); } }
  else if(e.key==="Enter"){ e.preventDefault(); if(_gsItems.length) gsPick(_gsActive); }
}
document.addEventListener("keydown", function(e){
  if((e.ctrlKey || e.metaKey) &&!e.shiftKey &&!e.altKey && (e.key==="k" || e.key==="K")){
    var pw = document.getElementById("pwGateDlg");
    if(pw && pw.open) return;
    e.preventDefault();
    var gd = document.getElementById("gSearchDlg");
    if(gd && gd.open) closeD("gSearchDlg"); else openGlobalSearch();
  }
});

/* ===== 2. 방송 진행 타이머 (방송 모드 전용) ===== */
var otState = {mode:"end", endHM:"", durSec:900, leftSec:900, running:false, elapsed:0, startTs:0, lastTs:0, tickId:0};
function otFmtSec(sec){
  var neg = sec < 0, a = Math.abs(Math.round(sec));
  var h = Math.floor(a/3600), m = Math.floor((a%3600)/60), s = a%60;
  var body = h > 0? h+":"+pad2(m)+":"+pad2(s) : pad2(m)+":"+pad2(s);
  return (neg? "+" : "") + body;
}
function otTargetDate(){
  var parts = String(otState.endHM||"08:40").split(":");
  var hh = parseInt(parts[0],10), mm = parseInt(parts[1],10);
  if(isNaN(hh)||isNaN(mm)){ hh = 8; mm = 40; }
  var now = new Date(), tgt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
  return tgt;
}
function otDefaultEnd(){
  if(settings && settings.music && /^\d{2}:\d{2}$/.test(settings.music.onairEndTime||"")) return settings.music.onairEndTime;
  return "08:40";
}
function otStartTicker(){
  otStopTicker();
  if(!otState.endHM) otState.endHM = otDefaultEnd();
  if(!otState.startTs) otState.startTs = Date.now();
  otState.lastTs = Date.now();
  otState.tickId = setInterval(otTick, 500);
  otRender();
}
function otStopTicker(){ if(otState.tickId){ clearInterval(otState.tickId); otState.tickId = 0; } }
function otTick(){
  var d = document.getElementById("onairDlg");
  if(!d ||!d.open){ otStopTicker(); return; }
  var now = Date.now(), dt = (now - (otState.lastTs||now))/1000;
  otState.lastTs = now;
  if(otState.mode==="cd" && otState.running){
    otState.leftSec -= dt;
    otState.elapsed += dt;
  }
  otUpdateValues();
}
function otSetMode(m){
  otState.mode = m;
  if(m==="end" &&!otState.endHM) otState.endHM = otDefaultEnd();
  if(m==="cd" &&!otState.running && otState.elapsed===0) otState.leftSec = otState.durSec;
  otRender();
}
function otSetEndTime(v){
  if(/^\d{2}:\d{2}$/.test(v)){
    otState.endHM = v;
    try{ settings.music = settings.music || {}; settings.music.onairEndTime = v; saveSettings(); }catch(e){}
  }
  otUpdateValues();
}
function otSetMinutes(m){
  var mins = Math.max(1, Math.min(180, parseInt(m,10)||15));
  otState.mode = "cd";
  otState.durSec = mins * 60;
  otState.leftSec = otState.durSec;
  otState.elapsed = 0;
  otState.running = false;
  otRender();
}
function otToggleRun(){
  if(otState.mode!=="cd") return;
  otState.running =!otState.running;
  otState.lastTs = Date.now();
  otRender();
}
function otReset(){
  if(otState.mode==="cd"){
    otState.running = false;
    otState.leftSec = otState.durSec;
    otState.elapsed = 0;
  } else {
    otState.startTs = Date.now();
  }
  otRender();
}
function otCalc(){
  var now = new Date(), left = 0, elapsed = 0;
  if(otState.mode==="end"){
    left = (otTargetDate().getTime() - now.getTime()) / 1000;
    elapsed = (now.getTime() - (otState.startTs || now.getTime())) / 1000;
  } else {
    left = otState.leftSec;
    elapsed = otState.elapsed;
  }
  var cls = left < 0? "is-over" : (left <= 60? "is-warn" : "");
  return {now:now, left:left, elapsed:elapsed, cls:cls};
}
function otEstimateHtml(calc){
  var l = qEntries(qDate), cur = l[onairIdx];
  var curSec = (cur && cur.sec > 0)? cur.sec : 0;
  var remSec = 0, remCnt = 0, missing = 0;
  l.forEach(function(e, i){
    if(e.done && i!== onairIdx) return;
    if(i < onairIdx) return;
    if(e.sec > 0){ remSec += e.sec; remCnt++; } else missing++;
  });
  var useSec = curSec || remSec;
  if(!useSec) return '<div class="ontimer-est">현재 곡에 재생 길이를 입력하면 예상 종료 시각과 남은 시간 여유/부족을 바로 비교해 드려요.</div>';
  var fin = new Date(calc.now.getTime() + (remSec > 0? remSec : curSec) * 1000);
  var finStr = pad2(fin.getHours())+":"+pad2(fin.getMinutes())+":"+pad2(fin.getSeconds());
  var diff = calc.left - (remSec > 0? remSec : curSec);
  var lbl = (remSec > curSec && remCnt > 1)? "남은 "+remCnt+"곡 기준 예상 종료" : "현재 곡 예상 종료";
  var cmp = diff >= 0? "여유 "+otFmtSec(diff) : "부족 "+otFmtSec(Math.abs(diff));
  return '<div class="ontimer-est '+(diff>=0?'ok':'short')+'">'+lbl+' <b>'+finStr+'</b> · <b>'+cmp+'</b>'+(missing?' <span class="yhint">(길이 미입력 '+missing+'곡 제외)</span>':'')+'</div>';
}
function otRender(){
  var slot = document.getElementById("onTimerSlot"); if(!slot) return;
  if(!otState.endHM) otState.endHM = otDefaultEnd();
  var c = otCalc();
  slot.innerHTML = '<div class="ontimer '+c.cls+'" id="onTimerCard">'
    + '<div class="ontimer-top">'
    + '<div class="ontimer-modes">'
    + '<button type="button" aria-pressed="'+(otState.mode==="end")+'" onclick="otSetMode(\'end\')">종료 시각</button>'
    + '<button type="button" aria-pressed="'+(otState.mode==="cd")+'" onclick="otSetMode(\'cd\')">카운트다운</button>'
    + '</div>'
    + '<div class="ontimer-ctl">'
    + (otState.mode==="end"
? '<label>목표 <input type="time" value="'+esc(otState.endHM)+'" onchange="otSetEndTime(this.value)"></label><button type="button" onclick="otReset()">경과 초기화</button>'
        : [5,10,15,20].map(function(m){ return '<button type="button" onclick="otSetMinutes('+m+')">'+m+'분</button>'; }).join("")
          + '<input type="number" id="otMinInp" min="1" max="180" value="'+Math.round(otState.durSec/60)+'" style="width:52px" aria-label="분 입력" onchange="otSetMinutes(this.value)">'
          + '<button type="button" class="pick" onclick="otToggleRun()">'+(otState.running?'일시정지':'시작')+'</button>'
          + '<button type="button" onclick="otReset()">리셋</button>')
    + '</div></div>'
    + '<div class="ontimer-main">'
    + '<div class="ontimer-big" id="otBig">'+(c.left<0?'초과 ':'')+otFmtSec(c.left)+'</div>'
    + '<div class="ontimer-sub">경과 <b id="otElap">'+otFmtSec(c.elapsed)+'</b> · 현재 <b id="otNow">'+pad2(c.now.getHours())+':'+pad2(c.now.getMinutes())+':'+pad2(c.now.getSeconds())+'</b><span id="otFlag">'+(c.left<=60 && c.left>=0?' · <b style="color:#d97706">마감 1분 전</b>':'')+(c.left<0?' · <b style="color:var(--bad)">시간 초과</b>':'')+'</span></div>'
    + '</div>'
    + '<div id="otEst">'+otEstimateHtml(c)+'</div></div>';
}
function otUpdateValues(){
  var card = document.getElementById("onTimerCard"); if(!card) return;
  var c = otCalc();
  card.className = "ontimer " + c.cls;
  var big = document.getElementById("otBig"); if(big) big.textContent = (c.left<0?"초과 ":"") + otFmtSec(c.left);
  var elap = document.getElementById("otElap"); if(elap) elap.textContent = otFmtSec(c.elapsed);
  var nw = document.getElementById("otNow"); if(nw) nw.textContent = pad2(c.now.getHours())+":"+pad2(c.now.getMinutes())+":"+pad2(c.now.getSeconds());
  var fl = document.getElementById("otFlag"); if(fl) fl.innerHTML = (c.left<=60 && c.left>=0?' · <b style="color:#d97706">마감 1분 전</b>':'')+(c.left<0?' · <b style="color:var(--bad)">시간 초과</b>':'');
  var est = document.getElementById("otEst"); if(est) est.innerHTML = otEstimateHtml(c);
}

/* ===== 3. 방송반 당번 출석·교대 기록 ===== */
var cdAttFilterMonth = false;








/* ===== 4. 백업 경과 알림 & 저장공간 한눈에 보기 ===== */
function bkElapsedInfo(){
  var lb = 0; try{ lb = parseInt(store.getItem("morningMusic.lastBackup"), 10) || 0; }catch(e){}
  if(!lb) return {cls:"bad", badge:"미백업", detail:"아직 백업한 기록이 없음. 지금 백업을 받아 두기."};
  var days = Math.max(0, Math.floor((Date.now() - lb) / 86400000));
  var cls = days >= 14? "bad" : (days >= 7? "warn" : "ok");
  var badge = days === 0? "오늘 백업됨" : (days + "일 경과" + (days >= 14? " · 권장" : (days >= 7? " · 주의" : "")));
  return {cls:cls, badge:badge, detail:"마지막 백업: " + fmtTime(lb) + (days >= 7? " ("+days+"일 지남)" : "")};
}
function renderFbBkStatus(){
  var el = document.getElementById("fbBkStatus");
  if(el){
    var info = bkElapsedInfo();
    el.innerHTML = '<div class="bk-alert '+info.cls+'"><div><span class="bk-badge '+info.cls+'">'+esc(info.badge)+'</span>'+esc(info.detail)+'</div>'
      + '<button type="button" class="pick" onclick="exportBackup()">지금 백업 받기</button></div>';
  }
  var sb = document.getElementById("fbStorageBreak");
  if(sb) { sb.innerHTML = '<section class="storagecard"><h3>저장 용량</h3><p class="hint" id="fbUsage">확인 중…</p>'+storageBreakdownHtml()+'</section>';
    renderUsage(); }
}
function renderHomeStorageBreak(){
  var sb = document.getElementById("homeStorageBreak");
  if(sb) { sb.innerHTML = '<section class="storagecard"><h3>저장 용량</h3><p class="hint" id="homeUsage">확인 중…</p>'+storageBreakdownHtml()+'</section>'; renderUsage(); }
}
function strBytes(s){ return s? (String(s).length * 2) : 0; }
function storageCategorySizes(){
  var cats = {songs:0, events:0, res:0, lyrics:0, extra:0, club:0, board:0, files:0};
  try{
    savedMonths().forEach(function(ym){ cats.songs += strBytes(store.getItem(skey(ym.y, ym.m))); });
    evYears().forEach(function(y){ cats.events += strBytes(store.getItem(evkey(y))); });
    [RKEY,NDKEY,DELKEY,AAKEY].forEach(function(k){ cats.res += strBytes(store.getItem(k)); });
    [LYKEY,BWKEY].forEach(function(k){ cats.lyrics += strBytes(store.getItem(k)); });
    [QKEY,LNKKEY,HISTKEY,FLTKEY,BCLKEY,FU_LINK_KEY].forEach(function(k){ cats.extra += strBytes(store.getItem(k)); });
    cats.club += strBytes(cdb.get(CLUBKEY)) + strBytes(cdb.get(HOVKEY));
    try{ (hov.files||[]).forEach(function(f){ cats.club += (f.size||0) || strBytes(cdb.get(HOVFILE+f.id)); }); }catch(e){}
    cats.board += strBytes(store.getItem(BKEY));
    cats.files += fuTotalBytes();
  }catch(e){}
  return cats;
}
function storageBreakdownHtml(){
  var cats=storageCategorySizes();
  var defs = [
    ["신청곡", cats.songs, "#3b82f6"],
    ["이벤트", cats.events, "#8b5cf6"],
    ["검열 결과", cats.res, "#10b981"],
    ["가사·금지어", cats.lyrics, "#f59e0b"],
    ["방송 편성·링크·일지", cats.extra, "#06b6d4"],
    ["방송반·인수인계", cats.club, "#ec4899"],
    ["보드", cats.board, "#6366f1"],
    ["파일 보관함", cats.files, "#64748b"]
  ];
  var total = defs.reduce(function(a,b){ return a + b[1]; }, 0);
  if(!total) return '<div class="stbreak"><div class="stbreak-head"><h3>저장공간 구성</h3><span class="yhint">아직 저장된 데이터가 없음</span></div></div>';
  return '<div class="stbreak">'
    + '<div class="stbreak-head"><h3>저장공간 구성</h3><span class="yhint">전체 합계 <b>'+fmtBytes(total)+'</b></span></div>'
    + '<div class="stbreak-stack">'+defs.filter(function(d){ return d[1]>0; }).map(function(d){ return '<i style="width:'+Math.max(1,(d[1]/total*100)).toFixed(1)+'%;background:'+d[2]+'" title="'+esc(d[0])+': '+fmtBytes(d[1])+'"></i>'; }).join("")+'</div>'
    + '<p class="hint">위 사용량은 아래 분류별 데이터 크기의 추정 합계. 브라우저 내부 부가 저장 공간은 포함하지 않음.</p><div class="stbreak-rows">'+defs.map(function(d){
        var pct = total? Math.round(d[1]/total*1000)/10 : 0;
        return '<div class="stbreak-row"><span><i class="stbreak-dot" style="background:'+d[2]+'"></i>'+esc(d[0])+'</span>'
          + '<div class="stbreak-bar"><i style="width:'+pct+'%;background:'+d[2]+'"></i></div>'
          + '<span class="stbreak-sz">'+fmtBytes(d[1])+' ('+pct+'%)</span></div>';
      }).join("")+'</div></div>';
}

/* ===== 5. 관리자 작업 기록 (감사 로그) ===== */
var AUDITKEY = "morningMusic.auditLog.v1", _admLogCat = "all";
function loadAuditLog(){
  try{ var a = JSON.parse(store.getItem(AUDITKEY) || "[]"); return Array.isArray(a)? a : []; }catch(e){ return []; }
}
function auditLog(cat, detail){
  try{
    var arr = loadAuditLog();
    arr.unshift({t:Date.now(), c:String(cat||"기타"), d:String(detail||"")});
    if(arr.length > 100) arr = arr.slice(0, 100);
    store.setItem(AUDITKEY, JSON.stringify(arr));
    if(curView==="admin") renderAdmLog();
  }catch(e){}
}
function admLogSetCat(c){ _admLogCat = c; renderAdmLog(); }
function renderAdmLog(){
  var chips = document.getElementById("admLogChips"), list = document.getElementById("admLogList");
  if(!list) return;
  var cats = ["all","초기화","암호","백업","일괄 수정"];
  if(chips) chips.innerHTML = cats.map(function(c){ return '<button type="button" aria-pressed="'+(_admLogCat===c)+'" onclick="admLogSetCat(\''+c+'\')">'+(c==="all"?"전체":c)+'</button>'; }).join("");
  var arr = loadAuditLog().filter(function(r){ return _admLogCat==="all" || r.c===_admLogCat; });
  list.innerHTML = arr.length
? arr.map(function(r){
        return '<li class="admlog-row"><span class="admlog-ts">'+esc(fmtTime(r.t))+'</span><span class="admlog-tag">'+esc(r.c)+'</span><span class="admlog-dt">'+esc(r.d)+'</span></li>';
      }).join("")
    : '<li class="empty" style="padding:14px">아직 기록된 작업이 없음.</li>';
}
function admLogClear(){
  appConfirm("관리자 작업 기록을 모두 삭제 진행?", function(){
    try{ store.removeItem(AUDITKEY); }catch(e){}
    renderAdmLog(); admMsg("작업 기록 비우기 완료.");
  }, null, {yes:"비우기", no:"취소"});
}

/* ===== 관리자 CMD 명령 입력 ===== */
(function initAdminCommandConsole(){
  var input = document.getElementById("admCommandInput");
  var output = document.getElementById("admCommandOutput");
  var help = document.getElementById("admHelpDialog");
  if(!input || !output || !help) return;
  var consoleLines=[], pendingCommand="";
  function resetConsole(){
    consoleLines=[]; pendingCommand=""; commandHistory=[]; commandRecallIndex=-1; commandDraft=""; confirmPending=""; resetStage=""; resetSelection=null; input.value="";
    output.textContent="";
    output.style.color="#76b784";
  }
  window.admConsoleReset=resetConsole;
  function print(text, bad){
    consoleLines.push("C:\\ADMIN> "+(pendingCommand||"")+"\n"+String(text)); pendingCommand="";
    if(consoleLines.length>120) consoleLines=consoleLines.slice(-120);
    output.textContent = consoleLines.join("\n\n");
    output.style.color = bad? "#ff8585" : "#76b784";
    output.scrollTop=output.scrollHeight;
  }
  var commandHistory=[], commandRecallIndex=-1, commandDraft="", confirmPending="", resetStage="", resetSelection=null;
  var helpText = "명령어: help, status, pw tell, pw copy, pw change <현재암호|-> <새암호>, pw delete, reset, program download, logs [종류], logs clear, persist on|off, exit";
  input.addEventListener("keydown", async function(event){
    if(event.key === "ArrowUp" || event.key === "ArrowDown"){
      if(!commandHistory.length) return;
      event.preventDefault();
      if(commandRecallIndex < 0) commandDraft = input.value;
      commandRecallIndex = event.key === "ArrowUp"? Math.min(commandRecallIndex+1, commandHistory.length-1) : Math.max(commandRecallIndex-1, -1);
      input.value = commandRecallIndex < 0? commandDraft : commandHistory[commandRecallIndex];
      input.setSelectionRange(input.value.length, input.value.length);
      return;
    }
    if(event.key !== "Enter") return;
    event.preventDefault();
    var raw = input.value.trim();
    input.value = "";
    if(!raw) return;
    var parts = raw.split(/\s+/), cmd = parts[0].toLowerCase(), sub = (parts[1]||"").toLowerCase();
    if(resetStage==="scope"){
      pendingCommand=raw;
      if(raw.toLowerCase()==="취소"){resetStage="";print("초기화를 취소했습니다.");return;}
      var requested=raw.toLowerCase()==="전체"||raw.toLowerCase()==="all"?["all"]:raw.split(/[\s,]+/).filter(Boolean);
      var selected={};
      if(requested.length===1&&requested[0]==="all") RST_OPTS.forEach(function(o){selected[o.k]=true;});
      else requested.forEach(function(k){if(RST_OPTS.some(function(o){return o.k===k;}))selected[k]=true;});
      var keys=Object.keys(selected), names=RST_OPTS.filter(function(o){return selected[o.k];}).map(function(o){return o.t.split(" (")[0];});
      if(!keys.length||keys.length!==requested.length){print("범위 코드를 확인하세요. 하나 이상 선택해야 합니다.",true);return;}
      resetSelection=selected;resetStage="confirm";print("선택한 범위: "+names.join(", ")+"\n정말 수행할까요? 실행하려면 ‘실행’을 입력하세요. 취소는 ‘취소’ 입력.");return;
    }
    if(resetStage==="confirm"){
      pendingCommand=raw;
      if(raw==="실행"){
        var resetNames=doReset(resetSelection||{});resetStage="";resetSelection=null;
        print("초기화 완료: "+resetNames.join(", ")+".");return;
      }
      resetStage="";resetSelection=null;print("초기화를 취소했습니다.");return;
    }
    if(confirmPending){
      if(raw==="실행"){ var approved=confirmPending; confirmPending=""; parts=approved.split(/\s+/); cmd=parts[0].toLowerCase(); sub=(parts[1]||"").toLowerCase(); }
      else { confirmPending=""; pendingCommand=raw; print("확인이 취소되었습니다."); return; }
    }else if((cmd==="pw"&&sub==="delete")||(cmd==="logs"&&sub==="clear")){
      confirmPending=raw; pendingCommand=raw; print("정말 수행할까요? 실행하려면 ‘실행’을 입력하세요."); return;
    }
    pendingCommand = (cmd==="pw" && (sub==="set"||sub==="change"))? "pw "+sub+" [암호 숨김]" : raw;
    commandRecallIndex = -1; commandDraft = "";
    if(!(cmd === "pw" && (sub === "set" || sub === "change"))){ commandHistory.unshift(raw); commandHistory = commandHistory.slice(0,30); }
    try{
      if(cmd === "help"){ print(helpText); openHelp(); }
      else if(cmd === "status") print("관리자 인증: " + (admOK?"완료":"확인 필요") + "\n관리자 암호: " + (hasPw()?"등록됨":"미등록") + "\n사이트 차단 빌더: " + (document.getElementById("gbMacWin") && !document.getElementById("gbMacWin").hidden?"열림":"닫힘"));
      else if(cmd === "pw" && (sub === "show" || sub === "tell")){ admPwShown = true; admRenderPwBox(); print(admCurPw?"현재 세션 암호: "+admCurPw:"암호가 등록되어 있지 않거나 현재 세션에서 확인되지 않았습니다.", !admCurPw); }
      else if(cmd === "pw" && sub === "copy"){ admCopyPw(); print(admCurPw?"현재 세션 암호 복사를 요청했습니다.":"현재 세션 암호가 없어 복사할 수 없습니다.", !admCurPw); }
      else if(cmd === "pw" && sub === "delete"){ admDeletePw(); print("암호 삭제 확인 창을 열었습니다."); }
      else if(cmd === "pw" && (sub === "set" || sub === "change")){
        var current = sub === "set"? "" : (parts[2]||""), next = sub === "set"? (parts[2]||"") : (parts[3]||"");
        if((sub === "set" || current==="-") && hasPw()){ print("암호가 이미 등록되어 있습니다. 현재 암호를 입력해 pw change 현재암호 새암호 로 변경하세요.", true); return; }
        if(sub === "change" && current!=="-" && !hasPw()){ print("첫 등록은 pw change - 새암호 형식으로 입력하세요.", true); return; }
        if(!/^\d{4,12}$/.test(next) || (current!=="-" && current!=="" && !/^\d{4,12}$/.test(current))){ print("암호는 숫자 4~12자리여야 합니다. 첫 등록은 pw change - 새암호 형식입니다.", true); return; }
        if(current==="-") current="";
        document.getElementById("admPwCur").value = current;
        document.getElementById("admPwNew").value = next;
        document.getElementById("admPwNew2").value = next;
        await admChangePw();
        print(document.getElementById("admPwMsg").textContent || "암호 처리 완료.", !!document.getElementById("admPwMsg").textContent && /실패|오류|다르|올바르지/.test(document.getElementById("admPwMsg").textContent));
      }else if(cmd === "reset"){
        resetStage="scope";
        print("초기화 범위를 모두 골라주세요. 전체 또는 코드들을 쉼표로 입력하세요:\n전체 / "+RST_OPTS.map(function(o){return o.k+" = "+o.t;}).join("\n"));
      }
      else if(cmd === "program" && sub === "download"){ admDownloadProgram(); print("전체 프로그램 ZIP 내려받기를 시작했습니다."); }
      else if(cmd === "blocker"){ admToggleSiteBlocker(); print("사이트 차단 빌더 창 상태를 전환했습니다."); }
      else if(cmd === "logs" && sub === "clear"){ admLogClear(); print("작업 기록 삭제 확인 창을 열었습니다."); }
      else if(cmd === "logs"){
        var category = parts.slice(1).join(" ") || "all";
        var allowedCategories = ["all","초기화","암호","백업","일괄 수정"];
        if(allowedCategories.indexOf(category) < 0){ print("사용법: logs [all|초기화|암호|백업|일괄 수정]", true); return; }
        admLogSetCat(category);
        var records = loadAuditLog().filter(function(r){ return category === "all" || r.c === category; }).slice(-15).reverse();
        print(records.length? records.map(function(r){ return fmtTime(r.t)+" ["+r.c+"] "+r.d; }).join("\n") : "작업 기록이 없습니다.");
      }else if(cmd === "persist" && /^(on|off)$/.test(sub)){
        var toggle = document.getElementById("admPersistChk");
        if(!toggle){ print("저장소 영구 보존 설정을 찾지 못했습니다.", true); return; }
        toggle.checked = sub === "on";
        toggle.dispatchEvent(new Event("change", {bubbles:true}));
        print("저장소 영구 보존 요청: "+(toggle.checked?"켜짐":"꺼짐"));
      }else if(cmd === "window"){
        if(sub === "close") macWinClose("admin");
        else if(sub === "minimize") macWinMin("admin");
        else if(sub === "maximize"){ if(!_macWins.admin.max) macWinToggleMax("admin"); }
        else if(sub === "restore"){ if(_macWins.admin.max) macWinToggleMax("admin"); else macWinOpen("admin"); }
        else { print("사용법: window close|minimize|maximize|restore", true); return; }
        print("관리자 창 명령을 실행했습니다.");
      }else if(cmd === "exit"){ go("home"); }
      else print("알 수 없는 명령어입니다. help 를 입력하세요.", true);
    }catch(error){ print("명령 실행 오류: "+(error && error.message?error.message:"알 수 없는 오류"), true); }
  });
  function placeHelp(){
    if(!help.open) return;
    var r = input.getBoundingClientRect(), box = help.getBoundingClientRect();
    var left = Math.max(8, Math.min(window.innerWidth-box.width-8, r.right-box.width));
    var below = r.bottom+8;
    var top = below+box.height <= window.innerHeight-8 ? below : Math.max(8,r.top-box.height-8);
    help.style.setProperty("left", Math.round(left)+"px", "important");
    help.style.setProperty("top", Math.round(top)+"px", "important");
  }
  function openHelp(){ if(!help.open){ help.show(); placeHelp(); } }
  document.getElementById("admHelpClose").addEventListener("click", function(){ help.close(); });
  window.addEventListener("resize", placeHelp);
  window.addEventListener("scroll", placeHelp, true);
  document.addEventListener("pointerdown", function(event){
    if(help.open && !help.contains(event.target) && event.target !== input) help.close();
  });
})();

function migrateLegacySafely(){
  var writes=Object.create(null), deletes=[];
  function read(k){var raw=Object.prototype.hasOwnProperty.call(writes,k)?writes[k]:store.getItem(k);
    if(raw===null)return [];var a=JSON.parse(raw);if(!Array.isArray(a))throw Error("이전 기록 형식 오류");return a;}
  function append(k,arr){var dst=read(k);var ids=new Set(dst.filter(Boolean).map(function(x){return x.id;}).filter(Boolean));
    arr.forEach(function(x){if(x && (!x.id ||!ids.has(x.id))){dst.push(x);if(x.id)ids.add(x.id);}});
    writes[k]=JSON.stringify(dst);}
  var keys=Object.keys(mem).filter(function(k){return /^morningMusic\.songs\.\d+$/.test(k);});
  if(store.getItem(KEY)!==null)keys.push(KEY);
  keys.forEach(function(k){
    var y=k===KEY?2026:Number(k.split(".").pop());
    if(y<1||y>9999)throw Error("이전 연도 형식 오류");
    append(skey(y,legacyMonth(y)),read(k));deletes.push(k);
  });
  if(store.getItem(EVKEY)!==null){
    var groups=Object.create(null);
    read(EVKEY).forEach(function(ev){if(!ev||!ev.name)return;
      var y=Number(String(ev.start||ev.date||"").slice(0,4))||(ev.at?new Date(ev.at).getFullYear():year);
      if(!Number.isInteger(y)||y<1||y>9999)y=year;
      (groups[y]=groups[y]||[]).push(ev);});
    Object.keys(groups).forEach(function(y){append(evkey(y),groups[y]);});deletes.push(EVKEY);
  }
  if(!deletes.length)return Promise.resolve();
  function committed(){Object.keys(writes).forEach(function(k){mem[k]=writes[k];if(storageBackend==="indexeddb")diskValues[k]=writes[k];});deletes.forEach(function(k){delete mem[k];delete diskValues[k];});}
  if(storageBackend==="indexeddb")return new Promise(function(resolve,reject){
    var tx;try{tx=appDB.transaction(appStoreName,"readwrite");var os=tx.objectStore(appStoreName);
      Object.keys(writes).forEach(function(k){os.put(writes[k],k);});deletes.forEach(function(k){os.delete(k);});}
    catch(e){reject(e);return;}
    tx.oncomplete=function(){committed();resolve();};tx.onerror=tx.onabort=function(){reject(tx.error||Error("이전 기록 저장 실패"));};
  });
  if(storageBackend==="localstorage"){
    Object.keys(writes).forEach(function(k){window.localStorage.setItem(k,writes[k]);});
    deletes.forEach(function(k){window.localStorage.removeItem(k);});committed();return Promise.resolve();
  }
  throw Error("이전 기록을 안전하게 저장 불가.");
}
function startApp(){
  try{if(store.getItem(PWPLAINKEY)!==null)store.removeItem(PWPLAINKEY);}catch(e){}
  try{var sy=parseInt(store.getItem("morningMusic.year"),10);if(sy>=1&&sy<=9999)year=sy;var sm=parseInt(store.getItem("morningMusic.month"),10);if(sm>=1&&sm<=12)month=sm;}catch(e){}
  try{alertOn=store.getItem("morningMusic.alertOn")!=="0";}catch(e){}
  lyricDB=loadKey(LYKEY); loadExtras(); loadClub(); cdbMigrate(); loadSettings(); loadBoard(); fuLoad(); loadFuLinks(); loadBcLog(); fuInitDB(); applyLook(); loadBadWords(); loadArtMaps(); updateResetUI(); notDup=loadKey(NDKEY); delKeys=loadKey(DELKEY);
  songs = loadKey(skey(year, month)); results = loadKey(RKEY); loadEvents();
  loaded = true;
  archiveExpiredEvents();
  setTimeout(initObserverLocation,0);
  var dupN = cleanup();
  try{ migrateV12(); }catch(e){ showErr(e && e.message? e.message : "데이터 정리 중 오류"); }
  document.getElementById("alertChk").checked = alertOn;
  var btv = document.getElementById("bkToVault"); if(btv) btv.checked = fuSaveOnExport();
  try{ fuBkSyncUI(); }catch(e){}
  var sm0 = pref("music","sort",""); if(sm0){ sortMode = sm0; var ss0 = document.getElementById("sortSel"); if(ss0) ss0.value = sm0; }
  qeSync(); cdbShow();
  syncYear(); initQDrag(); render(); renderE(); go(viewFromHash(), true);
  if(dupN) note("중복곡 "+dupN+"곡을 자동으로 삭제 완료.");
  periodicCheck(); initAutoBackup();
  if(!storeOK && storageBackend==="memory") document.getElementById("storeWarn").hidden = false;
  if(storageBackend==="indexeddb"&&storeOK&&!Object.keys(blockedRecords).length)document.getElementById("storeWarn").hidden=true;
  maybeGuide();
  setTimeout(function(){ try{ checkStorageGuard(true); }catch(e){} }, 3000);   // 시작 3초 뒤 저장 용량 확인
  document.body.style.pointerEvents="";document.body.style.cursor="";
}

var carryRows=[];
function renderCarry(){
  var list=document.getElementById("list");if(!list)return;
  var old=document.getElementById("carrySongs");if(old)old.remove();
  carryRows=[];
  savedMonths().filter(function(p){return p.y*12+p.m<year*12+month;})
.reverse().forEach(function(p){
      loadKey(skey(p.y,p.m)).forEach(function(s){
        if(s && s.title &&!s.play && s.censor!=="x")carryRows.push({y:p.y,m:p.m,id:s.id,s:s});
      });
    });
  if(!carryRows.length)return;
  var box=document.createElement("section");box.id="carrySongs";box.className="hcard";
  box.innerHTML='<h3>이전 달 미재생곡</h3><ul>'+carryRows.map(function(r,i){
    var s=r.s;
    return '<li><div class="name">'+esc(s.title)+(s.artist?' · '+esc(s.artist):'')+'</div>'
      +'<span class="tag dup">'+r.y+'년 '+r.m+'월 곡</span> '
      +'<button type="button" onclick="completeCarry('+i+')"'+(!s.censor?' disabled':'')+'>○ 재생 완료</button>'
      +(!s.censor?' <span class="note">검열 필요</span>':'')+'</li>';
  }).join("")+'</ul>';
  list.parentNode.insertBefore(box,list);
}
function completeCarry(i){
  var r=carryRows[i];if(!r)return;
  var k=skey(r.y,r.m),a=loadKey(k),s=a.find(function(x){return x.id===r.id;});
  if(!s || s.play ||!s.censor || s.censor==="x"){render();return;}
  s.play="o";s.playedAt=Date.now();store.setItem(k,JSON.stringify(a));
  scheduleCheck();schedAuto();render();
}
renderHooks.last.push(renderCarry);


function renderSeasonSettings(){
  renderObserverMode();
  var strength=document.getElementById("seasonStrength"),on=document.getElementById("seasonMotionOn");
  if(strength){strength.value=settings.seasonStrength==null?100:settings.seasonStrength;document.getElementById("seasonStrengthValue").textContent=strength.value+"%";}
  if(on)on.checked=settings.seasonMotion!==false;
  var box=document.getElementById("seasonSettings"),dates=seasonDates();if(!box)return;
  box.innerHTML=Object.keys(seasonDefaults).map(function(k){return '<div class="setrow"><label for="season-'+k+'">'+seasonNames[k]+' 시작 (월-일)</label><input id="season-'+k+'" type="text" maxlength="5" placeholder="03-01" value="'+esc(dates[k])+'" onchange="saveSeasonDates()"></div>';}).join("");
}
function saveSeasonDates(){
  var dates={},msg=document.getElementById("seasonMsg"),ok=true;
  Object.keys(seasonDefaults).forEach(function(k){
    var v=document.getElementById("season-"+k).value.trim(),m=v.match(/^(\d{2})-(\d{2})$/);
    if(!m){ok=false;return;}var d=new Date(2000,+m[1]-1,+m[2]);
    if(d.getMonth()!==+m[1]-1||d.getDate()!==+m[2])ok=false;dates[k]=v;
  });
  if(new Set(Object.values(dates)).size!==4)ok=false;
  if(!ok){if(msg)msg.textContent="서로 다른 유효한 월-일을 입력. 예 03-01";return;}
  settings.seasonDates=dates;saveSettings();applySeason();if(msg)msg.textContent="계절 날짜 저장 완료.";
}
function resetSeasonDates(){settings.seasonDates=Object.assign({},seasonDefaults);saveSettings();renderSeasonSettings();applySeason();document.getElementById("seasonMsg").textContent="기본 날짜로 초기화 완료.";}

function setSeasonStrength(v){
  settings.seasonStrength=Math.max(0,Math.min(150,Number(v)||0));saveSettings();
  document.getElementById("seasonStrengthValue").textContent=settings.seasonStrength+"%";applySeason();
}
function setSeasonMotion(on){settings.seasonMotion=!!on;saveSettings();document.documentElement.toggleAttribute("data-season-still",!on);}
(function(){
  var cv=document.getElementById("seasonMotion"),ctx=cv&&cv.getContext("2d");if(!ctx)return;
  var w=0,h=0,dpr=1,last=0,particles=[],kind="",frame=0;
  var reduced=window.matchMedia("(prefers-reduced-motion: reduce)");
  function resize(){w=window.innerWidth;h=window.innerHeight;dpr=Math.min(2,window.devicePixelRatio||1);
    cv.width=Math.round(w*dpr);cv.height=Math.round(h*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);}
  window.addEventListener("resize",resize);resize();
  function spawn(k,initial){
    var x=Math.random()*w,y=initial?Math.random()*h:-20-Math.random()*80;
    if(k==="autumn"||k==="spring"){
      // Match the tree canopy positions in seasonArt's viewBox.
      var j=Math.floor(Math.random()*7),side=Math.random()<.5,scale=Math.max(w/1200,h/700);
      var ox=(w-1200*scale)/2,oy=(h-700*scale)/2,z=.34+j*.17;
      var anchor=sceneTreeAnchor(j,!side,false),tx=anchor.x,ty=anchor.y;z=anchor.z;
      x=ox+(tx+(Math.random()-.5)*75*z)*scale;
      y=oy+(ty-141*z+(Math.random()-.5)*45*z)*scale;
      if(initial)y+=Math.random()*Math.max(0,h-y);
    }
    return {x:x,y:y,depth:430+Math.random()*260,size:2+Math.random()*5,speed:22+Math.random()*45,
      phase:Math.random()*6.28,rot:Math.random()*6.28,kind:k};
  }
  var cloudCover=0, deposits=[],snowLoad=.7,lastSnowPaint=0;
  function groundTransform(){var z=Math.max(w/1200,h/700);return {z:z,x:(w-1200*z)/2,y:(h-700*z)/2};}
  function deposit(p,k,ts,g){
    var wx=(p.x-g.x)/g.z,wy=p.depth;
    if(wx<0||wx>1200||wy>700)return;
    if(k==="winter"){
      // Ground deposits cannot appear on a building or its immediate foundation.
      if(roadHouses.some(function(q){return Math.abs(wx-q[0])<68*q[2] && wy>q[1]-110*q[2] && wy<q[1]+10*q[2];}))return;
    }
    var snow=k==="winter";
    deposits.push({x:wx,y:wy,kind:k,born:ts,life:(snow?90000:45000)*(1+Math.random()),
      size:(snow?2.2:2.4)+Math.random()*(snow?4:3),angle:Math.random()*Math.PI,
      tone:Math.random()});
    if(deposits.length>800)deposits.splice(0,deposits.length-800);
  }
  function drawDeposits(k,ts,g,strength){
    deposits=deposits.filter(function(d){return ts-d.born<d.life;});
    if(k!=="autumn"&&k!=="winter")return;
    ctx.save();
    var fullScene=document.body.classList.contains("scene-only");
    var bg=document.getElementById("seasonBg");
    var sceneAlpha=fullScene?1:Number(bg&&bg.style.getPropertyValue("--season-strength"))||0;
    if(!fullScene)ctx.filter=k==="winter"?"blur(2px)":"blur(1px)";
    deposits.forEach(function(d){
      if(d.kind!==k)return;
      var age=Math.max(0,ts-d.born)/d.life,fade=1-Math.max(0,(age-.72)/.28);
      var x=g.x+d.x*g.z,y=g.y+d.y*g.z;
      // Perspective on the ground plane: distant deposits are smaller.
      var depth=Math.max(0,Math.min(1,(d.y-350)/350));
      var perspective=.20+.80*Math.pow(depth,1.45);
      var r=d.size*g.z*(k==="winter"?perspective:1);
      if(x< -r||x>w+r||y<0||y>h+r)return;
      var vertical=y/Math.max(1,h);
      var mask=fullScene?1:vertical<.48?1-.267*vertical/.48:.733-.2*(vertical-.48)/.52;
      ctx.save();ctx.translate(x,y);ctx.globalAlpha=Math.max(0,Math.min(1,fade*strength*sceneAlpha*mask*(k==="winter"?(.55+.45*perspective):1)));
      if(k==="winter"){
        // Settled snow blends into the ground rather than forming white discs.
        var rx=r*2.2,ry=r*.40;
        ctx.fillStyle="rgba(216,229,239,.42)";
        ctx.beginPath();ctx.moveTo(-rx,0);
        ctx.quadraticCurveTo(-rx*.65,-ry*.9,-rx*.18,-ry*.65);
        ctx.quadraticCurveTo(rx*.35,-ry*1.3,rx,0);
        ctx.quadraticCurveTo(rx*.45,ry*.75,-rx*.3,ry*.6);
        ctx.quadraticCurveTo(-rx*.8,ry*.45,-rx,0);ctx.fill();
      }else{
        ctx.rotate((d.angle-Math.PI/2)*.35);
        ctx.fillStyle=d.tone<.5?"#ad6035":"#d49a42";
        ctx.beginPath();ctx.moveTo(-r,0);ctx.quadraticCurveTo(0,-r*.8,r*1.1,0);
        ctx.quadraticCurveTo(0,r*.7,-r,0);ctx.fill();
      }
      ctx.restore();
    });
    ctx.restore();
  }
  function celestial(now,alpha,cloud,weatherKind){
    var pos=skyPositions(now),day=seasonDaylight(now);
    var body=day?pos.sun:pos.moon;

    if(body.alt<=0 || (!day && pos.illum<.012)){
      if(typeof window._macSetSkyHit==="function") window._macSetSkyHit(false);
      return;
    }
    // North is at the edges, south in the center; altitude maps to sky height.
    var x=w*(.02+.96*body.az/360),y=h*(.44-.40*Math.sin(body.alt*Math.PI/180)),
        r=Math.max(10,Math.min(30,w*.025));
    if(typeof window._macSetSkyHit==="function") window._macSetSkyHit(true,x,y,r,day);
    var air=Math.min(1,Math.max(0,body.alt/12));
    var visibility=day?(.55+.45*air):(.25+.75*Math.sqrt(pos.illum))*(.35+.65*air);
    ctx.save();ctx.globalAlpha=Math.min(.9,alpha*1.2)*visibility;
    var glow=ctx.createRadialGradient(x,y,r*.5,x,y,r*2.8);
    glow.addColorStop(0,day?"rgba(255,224,130,.85)":"rgba(216,233,255,.65)");glow.addColorStop(1,"rgba(255,255,255,0)");
    ctx.fillStyle=glow;ctx.beginPath();ctx.arc(x,y,r*2.8,0,Math.PI*2);ctx.fill();
    if(day){
      ctx.fillStyle="#ffe28a";ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
      ctx.strokeStyle="#ffe6a0";ctx.lineWidth=1.5;
      for(var i=0;i<12;i++){var a=i*Math.PI/6;ctx.beginPath();ctx.moveTo(x+Math.cos(a)*r*1.2,y+Math.sin(a)*r*1.2);ctx.lineTo(x+Math.cos(a)*r*1.5,y+Math.sin(a)*r*1.5);ctx.stroke();}
    }else{
      var phase=pos.waxing?Math.acos(1-2*pos.illum)/(2*Math.PI):1-Math.acos(1-2*pos.illum)/(2*Math.PI);
      ctx.fillStyle="#536b91";ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
      ctx.save();ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.clip();
      var waxing=phase<.5, litSide=waxing?1:-1, c=Math.cos(phase*2*Math.PI);
      ctx.fillStyle="#e3edfa";ctx.beginPath();ctx.rect(litSide>0?x:x-r,y-r,r,r*2);ctx.fill();
      ctx.fillStyle=c>0?"#536b91":"#e3edfa";ctx.beginPath();
      ctx.ellipse(x,y,Math.max(.01,Math.abs(c)*r),r,0,0,Math.PI*2);ctx.fill();ctx.restore();
    }
    ctx.restore();
  }
  function skyClouds(amount,k,night,ts){
    if(amount<.005||k==="spring"||k==="autumn")return;
    var colors=night?["#233149","#354660","#53637b"]:k==="summer"?["#414e65","#596a81","#8090a6"]:["#778ba4","#94a7bd","#b8c9da"];
    var pos=skyPositions(new Date()),body=seasonDaylight(new Date())?pos.sun:pos.moon;
    var bx=w*(.02+.96*body.az/360),by=h*(.44-.40*Math.sin(body.alt*Math.PI/180));
    // Each bank travels independently from an edge. The central bank shades the sun or moon.
    var banks=[
      {x:.12*w,y:.07*h,rx:.27*w,ry:.12*h,side:-1,delay:.08},
      {x:.88*w,y:.10*h,rx:.29*w,ry:.14*h,side:1,delay:.13},
      {x:.29*w,y:.30*h,rx:.28*w,ry:.10*h,side:-1,delay:.19},
      {x:.75*w,y:.31*h,rx:.29*w,ry:.11*h,side:1,delay:.23},
      {x:bx,y:by,rx:Math.max(w*.27,100),ry:Math.max(h*.14,55),side:bx<w/2?-1:1,delay:0}
    ];
    banks.forEach(function(bank,j){
      var t=Math.max(0,Math.min(1,(amount-bank.delay)/(1-bank.delay)));
      t=t*t*(3-2*t);
      if(t<=0)return;
      var edge=bank.side<0?-bank.rx*1.6:w+bank.rx*1.6;
      var x=edge+(bank.x-edge)*t,y=bank.y;
      // Keep the low cloud above the distant ridge as it enters the frame.
      if(j===4)y=Math.min(y,h*.29);
      var rx=bank.rx,ry=bank.ry;
      ctx.save();ctx.translate(x,y);
      // Overlapping curved lobes give each bank a soft, irregular silhouette.
      var g=ctx.createLinearGradient(0,-ry,0,ry*.72);
      g.addColorStop(0,colors[2]);g.addColorStop(.38,colors[1]);g.addColorStop(.78,colors[0]);g.addColorStop(1,colors[1]);
      if(j===4){
        // A broad cloud bank with a rounded, nearly level base.
        ctx.fillStyle=g;ctx.beginPath();
        ctx.moveTo(-rx,ry*.20);
        ctx.bezierCurveTo(-rx*1.03,-ry*.04,-rx*.86,-ry*.34,-rx*.67,-ry*.28);
        ctx.bezierCurveTo(-rx*.60,-ry*.70,-rx*.30,-ry*.97,-rx*.10,-ry*.62);
        ctx.bezierCurveTo(rx*.10,-ry*.99,rx*.43,-ry*.88,rx*.55,-ry*.45);
        ctx.bezierCurveTo(rx*.82,-ry*.56,rx*.99,-ry*.24,rx,.04*ry);
        ctx.bezierCurveTo(rx*1.04,ry*.31,rx*.81,ry*.49,rx*.58,ry*.48);
        ctx.bezierCurveTo(rx*.12,ry*.57,-rx*.45,ry*.50,-rx*.77,ry*.43);
        ctx.quadraticCurveTo(-rx,ry*.39,-rx,ry*.20);
        ctx.closePath();ctx.fill();ctx.restore();return;
      }
      ctx.fillStyle=g;ctx.beginPath();
      ctx.moveTo(-rx,ry*.23);
      ctx.bezierCurveTo(-rx*1.08,-ry*.1,-rx*.86,-ry*.43,-rx*.65,-ry*.37);
      ctx.bezierCurveTo(-rx*.59,-ry*.93,-rx*.28,-ry*1.08,-rx*.06,-ry*.76);
      ctx.bezierCurveTo(rx*.15,-ry*1.15,rx*.50,-ry*.89,rx*.56,-ry*.52);
      ctx.bezierCurveTo(rx*.81,-ry*.65,rx*.99,-ry*.27,rx*.94,-ry*.02);
      ctx.bezierCurveTo(rx*1.13,ry*.10,rx*1.02,ry*.47,rx*.75,ry*.50);
      ctx.bezierCurveTo(rx*.27,ry*.78,-rx*.38,ry*.63,-rx*.78,ry*.51);
      ctx.quadraticCurveTo(-rx,ry*.47,-rx,ry*.23);ctx.closePath();ctx.fill();
      ctx.globalAlpha=.16;ctx.fillStyle=colors[2];
      for(var n=0;n<3;n++){
        ctx.beginPath();ctx.ellipse(rx*(-.53+n*.45),ry*(-.29+.10*Math.sin(n*2+j)),rx*(.19+.025*n),ry*.12,-.12,0,Math.PI*2);ctx.fill();
      }
      ctx.restore();
    });
  }
  function clipToSky(k){
    // Match the SVG's xMidYMid slice transform and the distant ridgeline.
    var scale=Math.max(w/1200,h/700),ox=(w-1200*scale)/2,oy=(h-700*scale)/2;
    ctx.setTransform(dpr*scale,0,0,dpr*scale,dpr*ox,dpr*oy);
    // Reverse the exact cubic segments used by the painted mountain ridge.
    var ridge="M0 -1000 H1200 V301 C1015 210 900 336 800 284 C700 232 615 372 520 294 C425 216 335 333 250 286 C165 239 95 233 0 340 Z";
    ctx.clip(new Path2D(ridge));
    ctx.setTransform(dpr,0,0,dpr,0,0);
  }
  function draw(ts){
    frame=0;if(document.hidden)return;
    var dt=last?Math.min(.05,(ts-last)/1000):0;last=ts;
    var bg=document.getElementById("seasonBg"),k=bg&&bg.dataset.season||"spring";
    var strength=bg?Number(bg.style.getPropertyValue("--season-strength"))||0:0;
    ctx.clearRect(0,0,w,h);

    var animate=settings.seasonMotion!==false&&!reduced.matches;
    if(k!==kind){kind=k;particles=[];if(k==="spring"||k==="autumn")cloudCover=0;}
    // Summer showers fade in and out on a repeating, gently varying cycle.
    var p=seasonProgress,mid=Math.sin(Math.PI*p);
    var cycle=(ts/1000)%53, rain=k==="summer"?Math.max(0,Math.min(1,(cycle-(39-9*mid))/3,(46+5*mid-cycle)/4)):1;
    var phaseAmount=k==="spring"?Math.max(.08,Math.sin(Math.PI*Math.min(1,p*1.25))):k==="autumn"?.25+.75*Math.sin(Math.PI*p):k==="winter"?.3+.7*mid:1;
    var snowCycle=(ts/1000)%67;
    var snow=k==="winter" && animate? Math.max(0,Math.min(1,(snowCycle-5)/5,(48-snowCycle)/6)) : 0;
    ctx.save();clipToSky(k);
    if(strength>0)celestial(new Date(),strength,animate?(k==="summer"?rain:k==="winter"?snow:0):0,k);
    else if(typeof window._macSetSkyHit==="function") window._macSetSkyHit(false);
    ctx.restore();
    var weather=k==="winter"?snow:rain;
    // Accumulate during a snowfall, then settle and melt slowly.
    if(k==="winter"&&animate){
      snowLoad=Math.max(.45,Math.min(1,snowLoad+dt*(snow*.035-(snow<.05?.003:0))));
    }
    if(ts-lastSnowPaint>250){
      var snowBg=document.getElementById("seasonBg");
      if(snowBg)snowBg.style.setProperty("--surface-snow",String(snowLoad));
      lastSnowPaint=ts;
    }
    var cloudTarget=(animate&&strength>0&&(k==="summer"||k==="winter"))?Math.max(0,Math.min(1,weather*4)):0;
    cloudCover+=(cloudTarget-cloudCover)*.045;
    ctx.save();clipToSky(k);skyClouds(cloudCover,k,!seasonDaylight(new Date()),ts);ctx.restore();
    var count=animate?Math.round((k==="summer"?160:k==="winter"?105:75)*strength*weather*phaseAmount):0;
    while(particles.length<count)particles.push(spawn(k,true));
    if(particles.length>count)particles.length=count;
    ctx.save();ctx.globalAlpha=Math.min(.85,strength*1.25)*weather;
    var ground=groundTransform();
    particles.forEach(function(p){
      p.y+=p.speed*dt*(k==="summer"?6:1);p.x+=(k==="summer"?-45:Math.sin(ts/850+p.phase)*32)*dt;p.rot+=dt*.9;
      if(animate&&(k==="autumn"||k==="winter")&&p.y>=ground.y+p.depth*ground.z){
        if(p.y<ground.y+p.depth*ground.z+12&&p.y>0)deposit(p,k,ts,ground);
        Object.assign(p,spawn(k,false));return;
      }
      if(p.y>h+20||p.x< -40||p.x>w+40)Object.assign(p,spawn(k,false));
      ctx.save();ctx.translate(p.x,p.y);ctx.rotate(p.rot);
      if(k==="summer"){ctx.rotate(-p.rot);ctx.strokeStyle="#a6d8f3";ctx.lineWidth=1.5;ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(-4,14);ctx.stroke();}
      else if(k==="winter"){ctx.fillStyle="#f5faff";ctx.beginPath();ctx.arc(0,0,p.size*.6,0,Math.PI*2);ctx.fill();}
      else if(k==="spring"){ctx.fillStyle="#f3a4be";ctx.beginPath();ctx.ellipse(0,0,p.size*.65,p.size,0,0,Math.PI*2);ctx.fill();}
      else{
        ctx.fillStyle=p.phase>3?"#ba633a":"#d59a43";
        var r=p.size;ctx.beginPath();ctx.moveTo(0,r);
        ctx.lineTo(-r*.16,r*.38);ctx.lineTo(-r*.86,r*.05);
        ctx.lineTo(-r*.48,-r*.18);ctx.lineTo(-r*.63,-r*.72);
        ctx.lineTo(-r*.20,-r*.48);ctx.lineTo(0,-r*1.12);
        ctx.lineTo(r*.23,-r*.47);ctx.lineTo(r*.66,-r*.73);
        ctx.lineTo(r*.48,-r*.17);ctx.lineTo(r*.88,.02*r);
        ctx.lineTo(r*.16,r*.38);ctx.closePath();ctx.fill();
      }
      ctx.restore();
    });ctx.restore();
    drawDeposits(k,ts,ground,Math.min(1,strength*1.25));
    if(animate)frame=requestAnimationFrame(draw);
    else frame=setTimeout(function(){draw(performance.now());},30000);
  }
  document.addEventListener("visibilitychange",function(){
    if(document.hidden){cancelAnimationFrame(frame);clearTimeout(frame);last=0;}
    else if(!frame)frame=requestAnimationFrame(draw);
  });
  frame=requestAnimationFrame(draw);
})();

var observerRequest=0, observerStatus="";
var incheonObserver={lat:37.4563,lon:126.7052};
function renderObserverMode(){
  var info=document.getElementById("observerInfo");
  if(info)info.textContent=observerStatus||"위치를 사용할 수 없으면 인천을 사용함.";
}
function updateObserverLocation(loc,status){
  settings.observer=loc;observerStatus=status;saveSettings();astroCache=null;
  var bg=document.getElementById("seasonBg");if(bg)delete bg.dataset.phase;
  renderObserverMode();applySeason();
}
function requestObserverLocation(){
  var token=++observerRequest;
  observerStatus="현재 위치 권한을 확인하고 있음.";renderObserverMode();
  function fallback(){
    if(token!==observerRequest)return;
    updateObserverLocation({lat:incheonObserver.lat,lon:incheonObserver.lon},"위치를 사용할 수 없어 인천을 사용함.");
  }
  if(!navigator.geolocation){fallback();return;}
  try{
    navigator.geolocation.getCurrentPosition(function(p){
      if(token!==observerRequest)return;
      var lat=p.coords.latitude,lon=p.coords.longitude;
      if(!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>90||Math.abs(lon)>180){fallback();return;}
      updateObserverLocation({lat:+lat.toFixed(4),lon:+lon.toFixed(4)},"현재 위치를 관측 위치로 설정 완료.");
    },fallback,{enableHighAccuracy:false,timeout:12000,maximumAge:300000});
  }catch(e){fallback();}
}
function initObserverLocation(){
  settings.observerMode="auto";
  requestObserverLocation();
}
var sceneReturnFocus=null;
var sceneScrollY=0,sceneEnteredAt=0,sceneGestureSource="";
function enterSceneMode(source){
  if(document.body.classList.contains("scene-only"))return;
  sceneReturnFocus=document.activeElement;
  sceneScrollY=window.scrollY;
  sceneEnteredAt=performance.now();
  sceneGestureSource=source||"settings";
  if(typeof macWinClose==="function") macWinClose("settings");
  var dlg=document.getElementById("setHomeDlg");if(dlg&&dlg.open)closeD("setHomeDlg");
  document.body.classList.add("scene-only");
  document.getElementById("sceneExit").focus({preventScroll:true});
}
function exitSceneMode(){
  if(!document.body.classList.contains("scene-only"))return;
  document.body.classList.remove("scene-only");
  window.scrollTo(0,sceneScrollY);
  var home=sceneReturnFocus&&sceneReturnFocus.isConnected&&sceneReturnFocus!==document.body&&!sceneReturnFocus.closest("dialog:not([open])")
?sceneReturnFocus:document.querySelector("#homeView .gear");
  if(home)home.focus({preventScroll:true});
  sceneReturnFocus=null;
  document.dispatchEvent(new Event("scene-scroll-reset"));
}
document.addEventListener("keydown",function(e){
  if(e.key==="Escape"&&document.body.classList.contains("scene-only")){
    e.preventDefault();e.stopPropagation();exitSceneMode();
  }
},true);
(function(){
  var down=0,up=0,last=0,events=0,started=0,blockUntil=0,touchY=null,touchActive=false;
  function reset(){down=0;up=0;events=0;started=0;last=0;}
  document.addEventListener("scene-scroll-reset",function(){reset();blockUntil=performance.now()+650;});
  function scene(){return document.body.classList.contains("scene-only");}
  function homeReady(){
    if(document.body.classList.contains("mac-os-desktop"))return false;
    return curView==="home"&&!document.getElementById("homeView").hidden &&
!document.querySelector("dialog[open]");
  }
  function bottom(){
    var el=document.scrollingElement||document.documentElement;
    return el.scrollHeight-(window.scrollY+window.innerHeight)<=4;
  }
  function gesture(delta,now){
    if(!delta||now<blockUntil)return;
    if(last&&now-last>500)reset();
    if(!started)started=now;
    last=now;events++;
    if(scene()){
      down=0;
      // Ignore the tail of the downward gesture that opened the scene.
      if(now-sceneEnteredAt<350){up=0;return;}
      if(delta<0)up+=-delta;else up=0;
      if(up>=85){exitSceneMode();return;}
    }else{
      up=0;
      if(!homeReady()||!bottom()||delta<0){reset();return;}
      down+=Math.min(delta,160);
      if(down>=180&&events>=2&&now-started>=80){
        reset();enterSceneMode("scroll");
      }
    }
  }
  window.addEventListener("wheel",function(e){
    if(e.ctrlKey||e.metaKey)return;
    var unit=e.deltaMode===1?16:e.deltaMode===2?window.innerHeight:1;
    if(scene())e.preventDefault();
    gesture(e.deltaY*unit,performance.now());
  },{passive:false});
  window.addEventListener("keydown",function(e){
    if(e.altKey||e.ctrlKey||e.metaKey||(e.target&&e.target.closest&&e.target.closest("input,textarea,select,[contenteditable=true]")))return;
    if(e.key==="ArrowDown"||e.key==="PageDown"||e.key===" "){
      if(scene()){e.preventDefault();return;}
      if(homeReady()&&bottom())gesture(e.key==="ArrowDown"?90:180,performance.now());
    }else if(scene()&&(e.key==="ArrowUp"||e.key==="PageUp")){
      e.preventDefault();gesture(-100,performance.now());
    }
  });
  window.addEventListener("touchstart",function(e){
    if(e.touches.length!==1){touchActive=false;return;}
    touchY=e.touches[0].clientY;touchActive=true;
  },{passive:true});
  window.addEventListener("touchmove",function(e){
    if(!touchActive||e.touches.length!==1)return;
    var y=e.touches[0].clientY,delta=touchY-y;touchY=y;
    if(scene())e.preventDefault();
    gesture(delta,performance.now());
  },{passive:false});
  window.addEventListener("touchend",function(){touchActive=false;},{passive:true});
  window.addEventListener("touchcancel",function(){touchActive=false;},{passive:true});
  window.addEventListener("scroll",function(){if(!scene()&&!bottom())reset();},{passive:true});
})();
document.body.style.pointerEvents="none";document.body.style.cursor="wait";showStoreWarning("저장된 데이터를 불러오는 중.","IndexedDB에서 신청곡, 이벤트, 검열 결과와 가사를 확인하고 있음.");
initPersistentStore().then(migrateLegacySafely).then(startApp).catch(function(e){showErr(e&&e.message?e.message:"저장된 데이터를 불러오기 실패.");storeFail();document.body.style.pointerEvents="";document.body.style.cursor="";});
