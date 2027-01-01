
(function(){
  var K_GEAR = "morningMusic.suiteGear.v1";
  var K_TT   = "morningMusic.suiteTimetable.v1";
  var K_LALW = "morningMusic.suiteLyricAllow.v1";
  var K_PERS = "morningMusic.persistPref.v1";
  var K_AUTO = "morningMusic.suiteAutoCfg.v1";

  function jLoad(k, def){ try{ var v = store.getItem(k); return v? JSON.parse(v) : def; }catch(e){ return def; } }
  function jSave(k, v){
    try{ store.setItem(k, JSON.stringify(v)); return true; }
    catch(e){
      console.warn("저장 실패", e);
      try{ if(typeof toast === "function") toast("브라우저 저장 실패 (저장 공간 부족 또는 차단됨)", false); }catch(_){}
      return false;
    }
  }

  function objMap(v){ return v && typeof v==="object" && !Array.isArray(v)?v:{}; }
  function cleanGear(v){ return Array.isArray(v)?v.filter(function(g){return g && typeof g==="object" && !Array.isArray(g);}).map(function(g){return {id:String(g.id||uid()),name:String(g.name||""),type:String(g.type||"기타"),status:String(g.status||"정상"),cycleDays:Math.max(0,Number(g.cycleDays)||0),lastDate:String(g.lastDate||"")};}):[]; }
  function cleanTimetable(v){
    function grid(g){ if(!Array.isArray(g))return null;return Array.from({length:7},function(_,i){return Array.from({length:5},function(__,j){return String(Array.isArray(g[i])?g[i][j]||"":"");});}); }
    v=objMap(v); var classes={},weeks={};
    Object.keys(objMap(v.classes)).forEach(function(k){var g=grid(v.classes[k]);if(g)classes[k]=g;});
    Object.keys(objMap(v.weeks)).forEach(function(w){var source=objMap(v.weeks[w]),week={};Object.keys(source).forEach(function(k){var g=grid(source[k]);if(g)week[k]=g;});weeks[w]=week;});
    return {classes:classes,notes:objMap(v.notes),weeks:weeks,sel:String(v.sel||"6-1")};
  }
  var suiteGear = cleanGear(jLoad(K_GEAR, []));
  var suiteTT = cleanTimetable(jLoad(K_TT, {classes:{}, notes:{}, sel:"6-1"}));
  var suiteLyricAllow = jLoad(K_LALW, {});
  var suitePersistPref = (store.getItem(K_PERS) !== "0");
  var suiteAutoCfg = jLoad(K_AUTO, {lat:37.5665, lon:126.9780, atpt:"", schul:"", neisKey:""});

  function saveGear(){ jSave(K_GEAR, suiteGear); }
  function saveTT(){ jSave(K_TT, suiteTT); }
  function saveLAlw(){ jSave(K_LALW, suiteLyricAllow); }
  function saveAutoCfg(){ jSave(K_AUTO, suiteAutoCfg); }

  /* ===== 1-2. 백업·복원 확장 (대본·캘린더·출결·LRCLIB·장비·시간표·예외·설정) ===== */
  if(typeof extraObj === "function" && typeof restoreExtraObj === "function"){
    var _sExtraObj = extraObj;
    extraObj = function(){
      var o = _sExtraObj.apply(this, arguments) || {};
      o.suiteGear = suiteGear;
      o.suiteTimetable = suiteTT;
      o.suiteLyricAllow = suiteLyricAllow;
      o.suitePersistPref = suitePersistPref;
      o.allStored = {};
      try{ for(var i=0;i<localStorage.length;i++){var k=localStorage.key(i);if(k){var v=localStorage.getItem(k);if(v!==null){
        // The per-browser NEIS key is a credential; never include it in exported backups.
        if(k===K_AUTO){try{var cfg=JSON.parse(v);if(cfg&&typeof cfg==="object"){cfg.neisKey="";v=JSON.stringify(cfg);}}catch(_){}}
        o.allStored[k]=v;
      }}} }catch(e){}
      try{var autoCfg=jLoad(K_AUTO,null);if(autoCfg&&typeof autoCfg==="object"){autoCfg.neisKey="";o.allStored[K_AUTO]=JSON.stringify(autoCfg);}}catch(e){}
      try{ if(typeof scState !== "undefined") o.suiteSc = scState; }catch(e){}
      try{ if(typeof calState !== "undefined") o.suiteCal = calState; }catch(e){}
      try{ if(typeof lrcState !== "undefined") o.suiteLrc = lrcState; }catch(e){}
      try{ var attRaw = localStorage.getItem("morningMusic.att.v1"); if(attRaw) o.suiteAtt = JSON.parse(attRaw); }catch(e){}
      return o;
    };
    var _sRestoreExtraObj = restoreExtraObj;
    restoreExtraObj = function(o){
      _sRestoreExtraObj.apply(this, arguments);
      if(!o || typeof o !== "object") return;
      if(o.allStored && typeof o.allStored === "object"){
        try{Object.keys(o.allStored).forEach(function(k){if(typeof o.allStored[k]==="string"){
          var v=o.allStored[k];
          // Keep this browser's key on restore; imported backups cannot set or replace it.
          if(k===K_AUTO){try{var incoming=JSON.parse(v),current=jLoad(K_AUTO,{});if(incoming&&typeof incoming==="object"){incoming.neisKey=String(current.neisKey||"");v=JSON.stringify(incoming);store.setItem(K_AUTO,v);}}catch(_){}}
          else localStorage.setItem(k,v);
        }});}catch(e){}
        suiteAutoCfg=jLoad(K_AUTO,suiteAutoCfg);
      }
      if(Array.isArray(o.suiteGear)){ suiteGear = cleanGear(o.suiteGear); saveGear(); }
      if(o.suiteTimetable && typeof o.suiteTimetable === "object"){ suiteTT = cleanTimetable(o.suiteTimetable); saveTT(); }
      if(o.suiteLyricAllow && typeof o.suiteLyricAllow === "object"){ suiteLyricAllow = o.suiteLyricAllow; saveLAlw(); }
      if(typeof o.suitePersistPref === "boolean"){ suitePersistPref = o.suitePersistPref; try{ store.setItem(K_PERS, suitePersistPref?"1":"0"); }catch(e){ console.warn("저장 실패", e); } }
      try{ if(o.suiteSc && typeof scState !== "undefined"){ scState = typeof scNormalizeState==="function"?scNormalizeState(o.suiteSc):o.suiteSc; if(typeof scSaveState==="function") scSaveState(); } }catch(e){}
      try{ if(o.suiteCal && typeof calState !== "undefined"){ calState = o.suiteCal; if(typeof calSaveState==="function") calSaveState(); } }catch(e){}
      try{ if(o.suiteLrc && typeof lrcState !== "undefined"){ lrcState = typeof lrcNormalizeState==="function"?lrcNormalizeState(o.suiteLrc):o.suiteLrc; if(typeof lrcSaveState==="function") lrcSaveState(); } }catch(e){}
      try{ if(o.suiteAtt) localStorage.setItem("morningMusic.att.v1", JSON.stringify(o.suiteAtt)); }catch(e){}
      try{ renderSuiteWidgets(); renderSuiteGear(); }catch(e){}
    };
  }

  /* ===== 1-3. 백업 복원 전 변경 사항 미리보기 ===== */
  window.suitePreviewRestore = function(nextObj, onConfirm){
    var cur = (typeof extraObj === "function")? extraObj() : {};
    var rows = [
      ["신청곡(현재 달)", (songs||[]).length, (nextObj && Array.isArray(nextObj.songs)? nextObj.songs.length : "유지")],
      ["방송 편성", (cur.queue||[]).length, (nextObj && Array.isArray(nextObj.queue)? nextObj.queue.length : "유지")],
      ["장비 기록", (cur.suiteGear||[]).length, (nextObj && Array.isArray(nextObj.suiteGear)? nextObj.suiteGear.length : "유지")],
      ["시간표 반 수", Object.keys((cur.suiteTimetable&&cur.suiteTimetable.classes)||{}).length, (nextObj && nextObj.suiteTimetable && nextObj.suiteTimetable.classes? Object.keys(nextObj.suiteTimetable.classes).length : "유지")],
    ];
    xdlg("suiteRestorePrevDlg", '<div class="dwrap"><div class="dhead"><h2>백업 복원 변경 미리보기</h2></div>'
      + '<p class="hint">아래 항목 수를 비교한 뒤 복원을 진행하세요.</p>'
      + '<table class="rpt-tbl"><thead><tr><th>항목</th><th>현재</th><th>복원 후</th></tr></thead><tbody>'
      + rows.map(function(r){ return '<tr><td>'+esc(r[0])+'</td><td>'+esc(String(r[1]))+'</td><td><b>'+esc(String(r[2]))+'</b></td></tr>'; }).join("")
      + '</tbody></table>'
      + '<div class="acts" style="margin-top:10px"><button type="button" onclick="closeD(\'suiteRestorePrevDlg\')">취소</button> <button type="button" class="pick" id="suiteRestPrevGo">확인 후 복원</button></div></div>');
    openD("suiteRestorePrevDlg");
    var goBtn = document.getElementById("suiteRestPrevGo");
    if(goBtn) goBtn.onclick = function(){ closeD("suiteRestorePrevDlg"); if(onConfirm) onConfirm(); };
  };

  /* ===== 2-1. 가사 금칙어 하이라이트 및 곡별 예외 허용 ===== */
  function highlightBanned(txt){
    var s = esc(String(txt || ""));
    try{
      var hits = (typeof bwHits === "function")? (bwHits(txt).words || []) : [];
      hits.slice().sort(function(a,b){ return b.length - a.length; }).forEach(function(w){
        if(!w) return;
        var re = new RegExp(w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
        s = s.replace(re, function(m){ return '<mark class="suite-bw">'+m+'</mark>'; });
      });
    }catch(e){}
    return s;
  }
  function injectLyricHighlight(){
    var d = document.getElementById("lyricsDlg"); if(!d || !d.open) return;
    var ta = d.querySelector("textarea"); if(!ta) return;
    var key = (typeof lyricsCtx !== "undefined" && lyricsCtx)? lyricKey(lyricsCtx.title, lyricsCtx.artist) : "";
    var bar = document.getElementById("suiteLyricWarnBar");
    if(!bar){
      bar = document.createElement("div");
      bar.id = "suiteLyricWarnBar";
      ta.parentNode.insertBefore(bar, ta.nextSibling);
      ta.addEventListener("input", injectLyricHighlight);
    }
    var allowed = !!(key && suiteLyricAllow[key]);
    var words = [];
    try{ words = (typeof bwHits === "function")? (bwHits(ta.value).words || []) : []; }catch(e){}
    var html = '<div class="suite-bar"><span>'
      + (words.length? (allowed? '예외 허용됨 ('+esc(words.join(", "))+')' : '금칙어 감지: <b style="color:var(--bad)">'+esc(words.join(", "))+'</b>') : '금칙어 없음')
      + '</span>'
      + (key && words.length? '<button type="button" id="suiteAllowBtn">'+(allowed?'예외 해제':'이 곡 예외 허용')+'</button>' : '')
      + '</div>';
    if(words.length){
      html += '<div class="suite-prev" aria-label="금칙어 하이라이트 미리보기">'+highlightBanned(ta.value)+'</div>';
    }
    bar.innerHTML = html;
    var ab = document.getElementById("suiteAllowBtn");
    if(ab) ab.onclick = function(){
      if(suiteLyricAllow[key]) delete suiteLyricAllow[key]; else suiteLyricAllow[key] = true;
      saveLAlw(); injectLyricHighlight();
    };
  }
  if(typeof openLyricsEditor === "function"){
    var _sOpenLyrics = openLyricsEditor;
    openLyricsEditor = function(){
      var r = _sOpenLyrics.apply(this, arguments);
      setTimeout(injectLyricHighlight, 30);
      return r;
    };
  }

  /* ===== 2-2. LRCLIB 가사 일괄 스캔 ===== */
  var _scanStop = false;
  window.suiteLrcBatchScan = async function(){
    if(typeof lrcAutoCheck !== "function"){ toast("LRCLIB 모듈을 찾을 수 없습니다.", false); return; }
    var list = (songs || []).filter(function(s){
      return s && s.title && !(typeof lyricText==="function" && lyricText(s.title, s.artist).trim());
    });
    if(!list.length){ toast("가사가 비어 있는 곡이 없습니다.", true); return; }
    _scanStop = false;
    xdlg("suiteScanDlg", '<div class="dwrap"><div class="dhead"><h2>빈 가사 일괄 스캔</h2></div>'
      + '<p class="hint" id="suiteScanProg">준비 중… (0 / '+list.length+')</p>'
      + '<ul id="suiteScanLog" style="max-height:40vh;overflow:auto;display:grid;gap:4px"></ul>'
      + '<div class="acts" style="margin-top:8px"><button type="button" id="suiteScanCancel">중지</button> <button type="button" onclick="closeD(\'suiteScanDlg\')">닫기</button></div></div>');
    openD("suiteScanDlg");
    var cb = document.getElementById("suiteScanCancel");
    if(cb) cb.onclick = function(){ _scanStop = true; cb.disabled = true; };
    var prog = document.getElementById("suiteScanProg"), log = document.getElementById("suiteScanLog");
    var found = 0;
    for(var i=0;i<list.length;i++){
      if(_scanStop) break;
      var s = list[i];
      if(prog) prog.textContent = "스캔 중… ("+(i+1)+" / "+list.length+"): "+s.title;
      try{
        var r = await lrcAutoCheck(s.title, s.artist, {notify:false});
        if(r && r.status === "found") found++;
        if(log){
          var li = document.createElement("li");
          li.textContent = (i+1)+". "+s.title+(s.artist?" - "+s.artist:"")+" → "+(r&&r.status? r.status : "완료");
          log.appendChild(li);
        }
      }catch(e){}
      await new Promise(function(res){ setTimeout(res, 350); });
    }
    if(prog) prog.textContent = (_scanStop?"중지됨":"완료")+" · 찾음 "+found+"건 / 대상 "+list.length+"곡";
    try{ render(); }catch(e){}
  };

  /* ===== 2-3. 공정성 필터 (최근 선정 횟수 기준) ===== */
  window.suiteOpenFairness = function(){
    var A = openAll(), counts = {};
    A.items.forEach(function(h){
      var it = h.it;
      var key = h.ent? (it.cls || it.name || "미기재") : (it.requested===false? "선곡" : "신청곡");
      if(!counts[key]) counts[key] = {total:0, played:0, name:key};
      counts[key].total++;
      if(it.play === "o") counts[key].played++;
    });
    var rows = Object.keys(counts).map(function(k){ return counts[k]; }).sort(function(a,b){
      return a.played - b.played || a.total - b.total;
    });
    xdlg("suiteFairDlg", '<div class="dwrap"><div class="dhead"><h2>공정성 현황 (선정 적은순)</h2></div>'
      + '<p class="hint">학급·구분별 신청 및 재생(선정) 횟수입니다. 적게 선정된 학급부터 정렬됩니다.</p>'
      + '<table class="rpt-tbl"><thead><tr><th>학급/구분</th><th>신청</th><th>선정(재생)</th></tr></thead><tbody>'
      + (rows.length? rows.map(function(r){ return '<tr><td>'+esc(r.name)+'</td><td>'+r.total+'</td><td><b>'+r.played+'</b></td></tr>'; }).join("") : '<tr><td colspan="3">데이터 없음</td></tr>')
      + '</tbody></table>'
      + '<div class="acts" style="margin-top:10px"><button type="button" onclick="closeD(\'suiteFairDlg\')">닫기</button></div></div>');
    openD("suiteFairDlg");
  };

  /* ===== 2-4. 실행 취소(Undo) 범위 확대 ===== */
  var _suiteUndoStack = [];
  var _undoToastTimer = 0;
  function suiteShowUndoToast(label){
    var el = document.getElementById("suiteUndoToast");
    if(!el){
      el = document.createElement("div"); el.id = "suiteUndoToast"; el.className = "suite-toast";
      document.body.appendChild(el);
    }
    el.innerHTML = '<span>'+esc(label)+'</span><button type="button" onclick="suiteDoUndo()">되돌리기 (Ctrl+Z)</button>';
    el.hidden = false;
    clearTimeout(_undoToastTimer);
    _undoToastTimer = setTimeout(function(){ el.hidden = true; }, 8000);
  }
  function suiteUndoPush(label, fn){
    _suiteUndoStack.push({label:label, fn:fn});
    if(_suiteUndoStack.length > 20) _suiteUndoStack.shift();
    suiteShowUndoToast(label);
  }
  window.suiteDoUndo = function(){
    var u = _suiteUndoStack.pop(); if(!u) return;
    try{ u.fn(); }catch(e){}
    var el = document.getElementById("suiteUndoToast"); if(el) el.hidden = true;
    try{ toast("되돌림: "+u.label, true); }catch(e){}
  };
  document.addEventListener("keydown", function(e){
    if((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === "KeyZ"){
      var t = e.target;
      if(t && (t.tagName==="INPUT" || t.tagName==="TEXTAREA" || t.isContentEditable)) return;
      if(_suiteUndoStack.length){ e.preventDefault(); suiteDoUndo(); }
    }
  });
  if(typeof qRemove === "function"){
    var _sQRemove = qRemove;
    qRemove = function(id){
      var snap = JSON.parse(JSON.stringify(bcQ));
      var r = _sQRemove.apply(this, arguments);
      suiteUndoPush("편성표 곡 제외", function(){ bcQ = snap; saveQ(); renderQ(); render(); });
      return r;
    };
  }
  if(typeof saveResEdit === "function"){
    var _sSaveResEdit = saveResEdit;
    saveResEdit = function(){
      var snap = JSON.parse(JSON.stringify(results));
      var r = _sSaveResEdit.apply(this, arguments);
      suiteUndoPush("검열 결과 수정", function(){ results = snap; saveR(); renderR(); render(); });
      return r;
    };
  }

  /* ===== 3-1. 날씨·급식(NEIS) 대본 자동 채우기 ===== */
  function injectScriptBar(){
    var pane = document.getElementById("pane-script"); if(!pane || document.getElementById("suiteScriptBar")) return;
    var bar = document.createElement("div"); bar.id = "suiteScriptBar"; bar.className = "suite-bar";
    bar.innerHTML = '<b>날씨·급식 자동 채우기</b>'
      + '<button type="button" onclick="suiteFillWeatherMeal()">오늘 날씨·급식 대본 삽입</button>'
      + '<button type="button" onclick="suiteAutoCfgDlg()">API·학교 설정</button>'
      + '<span id="suiteAutoMsg" class="hint" style="margin:0"></span>';
    pane.insertBefore(bar, pane.firstChild);
  }
  window.suiteAutoCfgDlg = function(){
    xdlg("suiteAutoDlg", '<div class="dwrap"><div class="dhead"><h2>날씨·NEIS 학교 설정</h2></div>'
      + '<label class="lnkin">위도 (Open-Meteo)<input type="text" id="saLat" value="'+esc(suiteAutoCfg.lat)+'"></label>'
      + '<label class="lnkin">경도 (Open-Meteo)<input type="text" id="saLon" value="'+esc(suiteAutoCfg.lon)+'"></label>'
      + '<label class="lnkin">학교 이름<input type="text" id="saName" placeholder="예: 서울OO초등학교" onkeydown="if(event.key===\'Enter\')suiteFindSchool()"></label><button type="button" onclick="suiteFindSchool()">학교 검색</button><div id="saFound" class="hint"></div>'
      + '<label class="lnkin">시도교육청 코드 (ATPT_OFCDC_SC_CODE)<input type="text" id="saAtpt" placeholder="예: B10" value="'+esc(suiteAutoCfg.atpt||"")+'"></label>'
      + '<label class="lnkin">표준학교코드 (SD_SCHUL_CODE)<input type="text" id="saSchul" placeholder="예: 7010536" value="'+esc(suiteAutoCfg.schul||"")+'"></label>'
      + '<div class="suite-key-row"><label class="lnkin">NEIS API 키 (선택)<input type="password" id="saKey" autocomplete="off" spellcheck="false" value="'+esc(suiteAutoCfg.neisKey||"")+'"></label><button type="button" onclick="suiteNeisKeyHelp()">발급 방법</button></div>'
      + '<p class="hint">입력한 키는 이 브라우저에만 저장되고 백업 파일에는 포함되지 않습니다. 비워 두면 NEIS 샘플 키로 조회하며 결과가 제한될 수 있습니다.</p>'
      + '<div class="acts" style="margin-top:8px"><button type="button" onclick="closeD(\'suiteAutoDlg\')">취소</button> <button type="button" class="pick" onclick="suiteSaveAutoCfg()">저장</button></div></div>');
    openD("suiteAutoDlg");
  };
  window.suiteNeisKeyHelp = function(){
    xdlg("suiteNeisKeyHelpDlg", '<div class="dwrap"><div class="dhead"><h2>NEIS API 키 발급 방법</h2></div>'
      + '<ol class="suite-key-steps"><li><a href="https://open.neis.go.kr/portal/guide/actKeyPage.do" target="_blank" rel="noopener">나이스 교육정보 개방 포털</a>을 엽니다.</li>'
      + '<li>포털에서 로그인합니다. 별도 회원가입 대신 제공되는 간편 로그인을 이용합니다.</li>'
      + '<li><b>활용가이드 → 인증키 신청</b>에서 인증키를 신청합니다.</li>'
      + '<li>발급된 키는 <b>마이페이지 → 인증키 발급 내역</b>에서 확인합니다.</li>'
      + '<li>키를 복사해 이전 설정 창의 <b>NEIS API 키</b> 칸에 붙여 넣고 저장합니다.</li></ol>'
      + '<p class="hint"><a href="https://open.neis.go.kr/portal/guide/apiGuidePage.do" target="_blank" rel="noopener">공식 개발자 가이드 보기</a></p>'
      + '<div class="acts"><button type="button" class="pick" onclick="closeD(\'suiteNeisKeyHelpDlg\')">확인</button></div></div>');
    openD("suiteNeisKeyHelpDlg");
  };
  window.suiteFindSchool = async function(){
    var box=document.getElementById("saFound"), name=(document.getElementById("saName").value||"").trim(), key=(document.getElementById("saKey").value||"").trim();
    if(!name){ box.textContent="학교 이름 입력 필요"; return; }
    box.textContent="검색 중…";
    try{
      var j=await (await fetch("https://open.neis.go.kr/hub/schoolInfo?Type=json&pIndex=1&pSize=20&SCHUL_NM="+encodeURIComponent(name)+(key?"&KEY="+encodeURIComponent(key):""))).json();
      var rows=j&&j.schoolInfo&&j.schoolInfo[1]&&j.schoolInfo[1].row;
      if(!rows){ box.textContent=(j&&j.RESULT&&j.RESULT.MESSAGE)||"검색 결과 없음"; return; }
      box.textContent="";
      rows.forEach(function(r){
        var btn=document.createElement("button"); btn.type="button"; btn.textContent=r.SCHUL_NM+" · "+(r.ORG_RDNMA||r.ATPT_OFCDC_SC_NM||"");
        btn.onclick=function(){ document.getElementById("saAtpt").value=r.ATPT_OFCDC_SC_CODE; document.getElementById("saSchul").value=r.SD_SCHUL_CODE; suiteAutoCfg.kind=r.SCHUL_KND_SC_NM||""; suiteAutoCfg.schoolName=r.SCHUL_NM||""; box.textContent=r.SCHUL_NM+" 선택 완료. 아래 저장을 누르기."; };
        box.appendChild(btn);
      });
    }catch(e){ box.textContent="NEIS 연결 실패 (인터넷 연결·학교망 차단 확인)"; }
  };
  window.suiteSaveAutoCfg = function(){
    suiteAutoCfg.lat = parseFloat(document.getElementById("saLat").value) || 37.5665;
    suiteAutoCfg.lon = parseFloat(document.getElementById("saLon").value) || 126.9780;
    suiteAutoCfg.atpt = (document.getElementById("saAtpt").value || "").trim();
    suiteAutoCfg.schul = (document.getElementById("saSchul").value || "").trim();
    suiteAutoCfg.neisKey = (document.getElementById("saKey").value || "").trim();
    saveAutoCfg(); closeD("suiteAutoDlg"); suiteSync().then(function(t){ toast(t, true); renderSchoolDayApp(); });
  };
  window.suiteFillWeatherMeal = async function(){
    var m = document.getElementById("suiteAutoMsg"); if(m) m.textContent = "불러오는 중…";
    var lines = [];
    try{
      var wRes = await fetch("https://api.open-meteo.com/v1/forecast?latitude="+suiteAutoCfg.lat+"&longitude="+suiteAutoCfg.lon+"&current_weather=true&daily=temperature_2m_max,temperature_2m_min&timezone=auto");
      var w = await wRes.json();
      if(w && w.current_weather){
        var tmax = w.daily&&w.daily.temperature_2m_max? w.daily.temperature_2m_max[0] : "";
        var tmin = w.daily&&w.daily.temperature_2m_min? w.daily.temperature_2m_min[0] : "";
        lines.push("오늘 현재 기온은 "+w.current_weather.temperature+"도"+(tmin!==""?" (최저 "+tmin+"도 / 최고 "+tmax+"도)":"")+"입니다.");
      }
    }catch(e){ lines.push("(날씨 정보를 불러오지 못했습니다.)"); }
    if(suiteAutoCfg.atpt && suiteAutoCfg.schul){
      try{
        var ymd = todayStr().replace(/-/g, "");
        var url = "https://open.neis.go.kr/hub/mealServiceDietInfo?Type=json&ATPT_OFCDC_SC_CODE="+encodeURIComponent(suiteAutoCfg.atpt)+"&SD_SCHUL_CODE="+encodeURIComponent(suiteAutoCfg.schul)+"&MLSV_YMD="+ymd+(suiteAutoCfg.neisKey?"&KEY="+encodeURIComponent(suiteAutoCfg.neisKey):"");
        var mr = await fetch(url); var mj = await mr.json();
        var row = mj && mj.mealServiceDietInfo && mj.mealServiceDietInfo[1] && mj.mealServiceDietInfo[1].row && mj.mealServiceDietInfo[1].row[0];
        if(row && row.DDISH_NM){
          var menu = String(row.DDISH_NM).replace(/<br\s*\/?>/gi, ", ").replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
          lines.push("오늘 급식 메뉴는 "+menu+"입니다.");
        }else lines.push("(오늘 등록된 급식 정보가 없습니다.)");
      }catch(e){ lines.push("(급식 정보를 불러오지 못했습니다.)"); }
    }else{
      lines.push("(급식 연동을 위해 API·학교 설정에서 학교 코드를 입력해 주세요.)");
    }
    var txt = lines.join("\n");
    try{
      if(typeof scState !== "undefined" && typeof scBlocksOf === "function"){
        var d = (typeof qDate !== "undefined" && qDate)? qDate : todayStr();
        var blks = scBlocksOf(d);
        var idx = blks.findIndex(function(b){ return b && b.title === "날씨·급식 안내"; });
        if(idx >= 0) blks[idx].text = txt;
        else blks.push({id:uid(), title:"날씨·급식 안내", text:txt});
        if(typeof scSaveState === "function") scSaveState();
        if(typeof scRenderBlocks === "function") scRenderBlocks();
        if(m) m.textContent = "대본 블록에 삽입 완료!";
      }
    }catch(e){ if(m) m.textContent = "삽입 실패"; }
  };

  /* ===== 3-2. 방송 장비·배터리 관리 기록 ===== */
  function renderSuiteGear(){
    var pane = document.getElementById("pane-cl"); if(!pane) return;
    var box = document.getElementById("suiteGearSection");
    if(!box){
      box = document.createElement("div"); box.id = "suiteGearSection";
      pane.appendChild(box);
    }
    var today = new Date(todayStr()).getTime();
    var rows = suiteGear.map(function(g, i){
      var days = g.cycleDays? Math.round((new Date(g.lastDate||todayStr()).getTime() + g.cycleDays*86400000 - today)/86400000) : null;
      var badge = days===null? "" : (days<=0? '<span class="tag dup">교체 필요</span>' : '<span class="tag">D-'+days+'</span>');
      return '<div class="suite-gear-row"><div><b>'+esc(g.name)+'</b> <span class="tag">'+esc(g.type)+'</span> <span class="tag">'+esc(g.status)+'</span> '+badge
        + '<div class="ptime">최근 점검/교체: '+esc(g.lastDate||"-")+(g.cycleDays?' · 주기 '+g.cycleDays+'일':'')+'</div></div>'
        + '<div class="rowact"><button type="button" onclick="suiteGearToday('+i+')">오늘 교체</button><button type="button" class="del" onclick="suiteGearDel('+i+')">삭제</button></div></div>';
    }).join("");
    box.innerHTML = '<h3 class="qh">장비·배터리 관리</h3>'
      + '<div class="suite-bar"><input type="text" id="sgName" placeholder="장비명 (예: 무선 마이크 1)" style="flex:1 1 150px">'
      + '<select id="sgType"><option>마이크</option><option>배터리</option><option>케이블</option><option>기타</option></select>'
      + '<select id="sgStatus"><option>정상</option><option>점검 필요</option><option>교체 필요</option></select>'
      + '<input type="number" id="sgCycle" placeholder="주기(일)" min="0" style="width:82px">'
      + '<button type="button" class="add" onclick="suiteGearAdd()">추가</button></div>'
      + '<div class="suite-gear-list">'+(rows || '<div class="empty">등록된 장비가 없습니다.</div>')+'</div>';
  }
  window.suiteGearAdd = function(){
    var nm = (document.getElementById("sgName")||{}).value || "";
    if(!nm.trim()) return;
    suiteGear.push({
      id:uid(), name:nm.trim(),
      type:document.getElementById("sgType").value,
      status:document.getElementById("sgStatus").value,
      cycleDays:parseInt(document.getElementById("sgCycle").value, 10) || 0,
      lastDate:todayStr()
    });
    saveGear(); renderSuiteGear();
  };
  window.suiteGearToday = function(i){
    if(!suiteGear[i]) return;
    suiteGear[i].lastDate = todayStr(); suiteGear[i].status = "정상";
    saveGear(); renderSuiteGear();
  };
  window.suiteGearDel = function(i){
    suiteGear.splice(i, 1); saveGear(); renderSuiteGear();
  };

  /* ===== 3-4. 전 학급 시간표 (추가·삭제 + ±1달 주간 이동) ===== */
  var TT_DAYS = ["월","화","수","목","금"];
  var ttWeekOffset = 0; // -4 .. +4 weeks (약 1달 이전 ~ 1달 이후)
  function ttCurCls(){ return suiteTT.sel || "6-1"; }
  function ttAllClasses(){
    var list = Object.keys(suiteTT.classes || {}).filter(function(c){ return /^6\s*[-–]\s*\d+$/.test(c); });
    if(!list.length) list = ["6-1"];
    list.sort(function(a,b){ return Number(a.match(/\d+$/)[0]) - Number(b.match(/\d+$/)[0]); });
    return list;
  }
  function ttMondayOf(offsetWeeks){
    var d = new Date();
    d = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    var wd = d.getDay();
    d.setDate(d.getDate() + (wd===0? 1 : 1-wd) + (offsetWeeks||0)*7);
    return d;
  }
  function ttWeekKey(offsetWeeks){ return ymd(ttMondayOf(offsetWeeks)); }
  function ttGridOf(cls, offsetWeeks){
    var wk = (typeof offsetWeeks === "number")? offsetWeeks : ttWeekOffset;
    var target;
    if(wk === 0){
      if(!suiteTT.classes[cls]) suiteTT.classes[cls] = Array.from({length:7}, function(){ return ["","","","",""]; });
      target = suiteTT.classes[cls];
    }else{
      if(!suiteTT.weeks) suiteTT.weeks = {};
      var key = ttWeekKey(wk);
      if(!suiteTT.weeks[key]) suiteTT.weeks[key] = {};
      if(!suiteTT.weeks[key][cls]) suiteTT.weeks[key][cls] = Array.from({length:7}, function(){ return ["","","","",""]; });
      target = suiteTT.weeks[key][cls];
    }
    for(var i=0;i<7;i++){
      if(!Array.isArray(target[i])) target[i]=[];
      for(var j=0;j<5;j++) if(target[i][j]==null) target[i][j]="";
    }
    return target;
  }
  var schoolSelectedDay = null;
  window.renderSchoolDayApp = function(){
    var sel=document.getElementById("schoolClassSelect"), tabs=document.getElementById("schoolDayTabs");
    if(!sel || !tabs) return;
    var classes=ttAllClasses(), current=sel.value||suiteTT.sel||classes[0];
    if(classes.indexOf(current)<0) current=classes[0];
    sel.innerHTML=classes.map(function(c){return '<option value="'+esc(c)+'">'+esc(c)+'반</option>';}).join("");
    sel.value=current;
    var now=new Date(), dow=now.getDay(), todayIndex=(dow>=1&&dow<=5)?dow-1:0;
    if(schoolSelectedDay==null) schoolSelectedDay=todayIndex;
    tabs.innerHTML=TT_DAYS.map(function(day,i){return '<button type="button" role="tab" aria-selected="'+(i===schoolSelectedDay)+'" class="'+(i===schoolSelectedDay?'pick':'')+'" onclick="schoolDaySelectDay('+i+')">'+day+'</button>';}).join("");
    var date=new Date(now.getFullYear(),now.getMonth(),now.getDate());
    date.setDate(date.getDate()+(dow===0?-6:1-dow)+schoolSelectedDay);
    var dateText=(date.getMonth()+1)+"월 "+date.getDate()+"일 ("+TT_DAYS[schoolSelectedDay]+")";
    var dateEl=document.getElementById("schoolScheduleDate"), mealDate=document.getElementById("schoolMealDate"), menu=document.getElementById("schoolMealMenu"), status=document.getElementById("schoolDayStatus");
    if(dateEl) dateEl.textContent=dateText;
    if(mealDate) mealDate.textContent=todayStr()+" 기준";
    if(menu) menu.textContent=(meal.ymd===todayStr()&&meal.menu)?meal.menu:"급식 정보를 불러오지 못했습니다. 학교·API 설정을 확인해 주세요.";
    if(status) status.textContent=suiteAutoCfg.atpt&&suiteAutoCfg.schul?"학교: "+(suiteAutoCfg.schoolName||suiteAutoCfg.schul):"학교를 등록하면 NEIS에서 시간표와 급식을 불러옵니다.";
    var grid=ttGridOf(current,0), periodList=document.getElementById("schoolPeriodList");
    if(periodList){
      periodList.innerHTML=grid.map(function(row,i){var subject=String(row[schoolSelectedDay]||"").trim();return '<div class="school-period-row"><span class="school-period-number">'+(i+1)+'교시</span><span class="school-period-subject">'+esc(subject||"—")+'</span></div>';}).join("");
    }
  };
  window.schoolDaySelectDay=function(day){schoolSelectedDay=Math.max(0,Math.min(4,Number(day)||0));renderSchoolDayApp();};
  window.suiteRefreshSchoolApp=function(){
    var status=document.getElementById("schoolDayStatus"); if(status) status.textContent="시간표와 급식을 불러오는 중…";
    return suiteSync(0).then(function(message){renderSchoolDayApp();if(status)status.textContent=message;});
  };
  window.suiteTTMoveWeek = function(delta){
    var next = (delta === 0)? 0 : Math.max(-4, Math.min(4, ttWeekOffset + delta));
    ttWeekOffset = next;
    suiteOpenTimetableDlg();
    if(suiteAutoCfg.atpt && suiteAutoCfg.schul){
      suiteSync(ttWeekOffset).then(function(t){
        toast(t, true);
        var dlg = document.getElementById("suiteTTDlg");
        if(dlg && dlg.open) suiteOpenTimetableDlg();
      });
    }
  };
  window.suiteTTDelClass = function(cls){
    var list = ttAllClasses();
    if(list.length <= 1){ toast("최소 1개 반은 남겨 두어야 합니다.", false); return; }
    delete suiteTT.classes[cls];
    if(suiteTT.weeks){
      Object.keys(suiteTT.weeks).forEach(function(k){ if(suiteTT.weeks[k]) delete suiteTT.weeks[k][cls]; });
    }
    if(suiteTT.sel === cls) suiteTT.sel = ttAllClasses()[0];
    saveTT(); suiteOpenTimetableDlg(); renderSuiteWidgets();
    toast(cls+"반 시간표를 삭제했습니다.", true);
  };
  window.suiteOpenTimetableDlg = function(){
    var classes = ttAllClasses();
    var mon = ttMondayOf(ttWeekOffset), fri = new Date(mon); fri.setDate(mon.getDate()+4);
    var wkLabel = (mon.getMonth()+1)+"/"+mon.getDate()+" ~ "+(fri.getMonth()+1)+"/"+fri.getDate() + (ttWeekOffset===0? " (이번 주)" : (ttWeekOffset>0? " (+"+ttWeekOffset+"주)" : " ("+ttWeekOffset+"주)"));
    var qToday=(typeof qEntries==="function")?qEntries(todayStr()):[];
    var qTxt=qToday.length?qToday.map(function(e,i){return (i+1)+". "+e.title;}).join(" · "):"오늘 방송 편성 없음";
    var body='<div class="dwrap" style="max-width:1000px"><div class="dhead"><h2>6학년 전체 시간표</h2><button type="button" onclick="closeD(\'suiteTTDlg\')">닫기</button></div>'
      +'<p class="hint">학급을 추가·삭제하고 각 반의 시간표를 관리하세요. 오늘 방송: '+esc(qTxt)+'</p>'
      +'<div class="suite-bar">'
      +'<label>학급 추가 <input type="number" id="ttNewClass" min="1" max="20" placeholder="반 번호"></label>'
      +'<button type="button" onclick="suiteTTAddClass()">추가</button>'
      +'<span style="margin-left:auto;display:inline-flex;gap:4px;align-items:center">'
      +'<button type="button" onclick="suiteTTMoveWeek(-1)"'+(ttWeekOffset<=-4?' disabled':'')+'>◀ 이전 주</button>'
      +'<button type="button" onclick="suiteTTMoveWeek(0)">'+esc(wkLabel)+'</button>'
      +'<button type="button" onclick="suiteTTMoveWeek(1)"'+(ttWeekOffset>=4?' disabled':'')+'>다음 주 ▶</button>'
      +'</span></div>'
      +classes.map(function(cls){
        var grid=ttGridOf(cls, ttWeekOffset);
        return '<section class="dcard"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px"><h3 style="margin:0">'+esc(cls)+'반</h3><button type="button" class="del" onclick="suiteTTDelClass(\''+esc(cls)+'\')">삭제</button></div><table class="suite-tt-tbl"><thead><tr><th>교시</th>'+TT_DAYS.map(function(d){return '<th>'+d+'</th>';}).join("")+'</tr></thead><tbody>'
          +grid.map(function(row,r){return '<tr><th>'+(r+1)+'</th>'+row.map(function(v,c){return '<td><input type="text" value="'+esc(v)+'" onchange="suiteTTSetFor(\''+esc(cls)+'\','+r+','+c+',this.value)"></td>';}).join("")+'</tr>';}).join("")
          +'</tbody></table></section>';
      }).join("")+'</div>';
    xdlg("suiteTTDlg",body);openD("suiteTTDlg");
  };
  window.suiteTTAddClass=function(){
    var n=Number((document.getElementById("ttNewClass")||{}).value);
    if(!Number.isInteger(n)||n<1||n>20){toast("반 번호를 1~20 사이로 입력하세요.",false);return;}
    var cls="6-"+n;
    if(!suiteTT.classes[cls])suiteTT.classes[cls]=Array.from({length:7},function(){return ["","","","",""];});
    saveTT();suiteOpenTimetableDlg();renderSuiteWidgets();
    if(suiteAutoCfg.atpt && suiteAutoCfg.schul) suiteSync(ttWeekOffset);
  };
  window.suiteTTSetFor=function(cls,r,c,v){ttGridOf(cls, ttWeekOffset)[r][c]=String(v||"").trim();saveTT();renderSuiteWidgets();};  window.suiteTTSet = function(r, c, v){ ttGridOf(ttCurCls(), 0)[r][c] = String(v||"").trim(); saveTT(); renderSuiteWidgets(); };
  window.suiteTTNote = function(v){ suiteTT.notes[ttCurCls()] = String(v||""); saveTT(); };
  window.suiteTTExportXlsx = function(){
    if(typeof XLSX === "undefined"){ toast("XLSX 라이브러리를 찾을 수 없습니다.", false); return; }
    var wb = XLSX.utils.book_new(), cls = ttCurCls(), grid = ttGridOf(cls);
    var aoa = [["교시"].concat(TT_DAYS)].concat(grid.map(function(r,i){ return [String(i+1)].concat(r); }));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), cls.slice(0,28));
    XLSX.writeFile(wb, "시간표_"+cls+".xlsx");
  };
  window.suiteTTImportXlsx = function(inp){
    var f = inp && inp.files && inp.files[0]; if(!f || typeof XLSX==="undefined") return;
    var rd = new FileReader();
    rd.onload = function(){
      try{
        var wb = XLSX.read(rd.result, {type:"array"});
        var sh = wb.Sheets[wb.SheetNames[0]];
        var rows = XLSX.utils.sheet_to_json(sh, {header:1});
        var cls = ttCurCls(), g = ttGridOf(cls);
        for(var r=1;r<=7;r++){
          for(var c=0;c<5;c++){ g[r-1][c] = String((rows[r]&&rows[r][c+1])||"").trim(); }
        }
        saveTT(); suiteOpenTimetableDlg(); toast("시간표 불러오기 완료", true);
      }catch(e){ toast("엑셀 파싱 실패", false); }
    };
    rd.readAsArrayBuffer(f);
  };

  /* ===== 3-5. NEIS 시간표·급식 자동 가져오기 ===== */
  var MEALKEY="morningMusic.meal.v1", meal={};
  try{ meal=JSON.parse(localStorage.getItem(MEALKEY))||{}; }catch(e){}
  var neisNote="";
  window.suiteMealText=function(){
    if(meal.ymd===todayStr()) return todayStr()+" · "+(meal.menu || "급식 정보 없음");
    return suiteAutoCfg.schul? (neisNote||"불러오는 중") : "설정에서 학교를 등록하기";
  };
  function ymd(d){ return d.getFullYear()+String(d.getMonth()+1).padStart(2,"0")+String(d.getDate()).padStart(2,"0"); }
  async function neis(name,params){
    var q="Type=json&pSize=100&ATPT_OFCDC_SC_CODE="+encodeURIComponent(suiteAutoCfg.atpt)+"&SD_SCHUL_CODE="+encodeURIComponent(suiteAutoCfg.schul)+params;
    if(suiteAutoCfg.neisKey) q+="&KEY="+encodeURIComponent(suiteAutoCfg.neisKey);
    var ctl=new AbortController(), timeout=setTimeout(function(){ctl.abort();},10000), j;
    try {
      var response=await fetch("https://open.neis.go.kr/hub/"+name+"?"+q,{signal:ctl.signal});
      if(!response.ok) throw new Error("NEIS HTTP "+response.status);
      j=await response.json();
    } finally { clearTimeout(timeout); }
    if(j.RESULT && j.RESULT.CODE!=="INFO-200") throw new Error(j.RESULT.MESSAGE);
    return (j[name] && j[name][1] && j[name][1].row) || [];
  }
  var syncPending = null;
  window.suiteSync = function(offsetWeeks){
    var wk = (typeof offsetWeeks === "number")? offsetWeeks : 0;
    if(syncPending) return syncPending;
    syncPending = (async function(){
      if(!suiteAutoCfg.atpt || !suiteAutoCfg.schul) return "학교 등록 필요";
      var msg = [];
      neisNote = "";
      if(wk === 0){
        try {
          var meals = await neis("mealServiceDietInfo","&MLSV_YMD="+ymd(new Date()));
          meal = {ymd:todayStr(), menu:meals.map(function(r){
            return String(r.DDISH_NM||"").replace(/<br\s*\/?>/gi,", ").replace(/\([^)]*\)/g,"").trim();
          }).filter(Boolean).join(" / ")};
          localStorage.setItem(MEALKEY,JSON.stringify(meal));
          msg.push(meal.menu ? "급식 완료" : "오늘 급식 정보 없음");
        } catch(e){ neisNote = "급식 조회 실패 · 학교 설정과 인터넷 연결 확인"; msg.push(neisNote); }
      }
      var mon = ttMondayOf(wk), fri = new Date(mon); fri.setDate(mon.getDate()+4);
      var kind = suiteAutoCfg.kind || "";
      var apis = /중학/.test(kind)? ["misTimetable"] : /고등/.test(kind)? ["hisTimetable"] : /초등/.test(kind)? ["elsTimetable"] : ["elsTimetable","misTimetable","hisTimetable"];
      var allClasses = ttAllClasses(), okCount = 0;
      for(var ci=0; ci<allClasses.length; ci++){
        var cls = allClasses[ci];
        var c = cls.match(/^(\d+)\s*[-–학년 ]+\s*(\d+)\s*반?$/);
        if(!c) continue;
        try {
          var rows = [], lastErr;
          for(var i=0;i<apis.length && !rows.length;i++){
            try { rows = await neis(apis[i],"&GRADE="+encodeURIComponent(c[1])+"&CLASS_NM="+encodeURIComponent(c[2])+"&TI_FROM_YMD="+ymd(mon)+"&TI_TO_YMD="+ymd(fri)); }
            catch(e){ lastErr=e; }
          }
          if(rows.length){
            var fresh = Array.from({length:7},function(){return ["","","","",""];});
            var count = 0;
            rows.forEach(function(r){
              var t=String(r.ALL_TI_YMD||""), date=new Date(+t.slice(0,4),+t.slice(4,6)-1,+t.slice(6,8));
              var d=date.getDay()-1, p=Number(r.PERIO)-1;
              if(t.length!==8 || d<0 || d>4 || !Number.isInteger(p) || p<0 || p>6) return;
              fresh[p][d]=String(r.ITRT_CNTNT||"").replace(/^\s*-\s*/,"").trim(); count++;
            });
            if(count){
              if(wk === 0) suiteTT.classes[cls] = fresh;
              else {
                if(!suiteTT.weeks) suiteTT.weeks = {};
                var wKey = ttWeekKey(wk);
                if(!suiteTT.weeks[wKey]) suiteTT.weeks[wKey] = {};
                suiteTT.weeks[wKey][cls] = fresh;
              }
              okCount++;
            }
          }
        } catch(e){}
      }
      if(okCount){ saveTT(); msg.push("시간표 "+okCount+"개 반 완료"); }
      else msg.push("시간표 정보 없음");
      try { renderSuiteWidgets(); if(typeof renderHome==="function") renderHome(); } catch(e){}
      return msg.join(" · ");
    })().finally(function(){ syncPending=null; });
    return syncPending;
  };
  setTimeout(function(){ suiteSync(); },1500);
  setInterval(function(){ if(meal.ymd!==todayStr()) suiteSync(); },3600000);

  /* ===== 4-1. 새 데스크톱 위젯 3종 (오늘 편성 · 당번/D-Day · 오늘 시간표) ===== */
  function renderSuiteWidgets(){
    var hv = document.getElementById("homeView"); if(!hv) return;
    ["homeQueue","homeMeal","homeTimetable"].forEach(function(id){
      if(!document.getElementById(id)){
        var el = document.createElement("section"); el.id = id; el.className = "suite-wg-card";
        hv.appendChild(el);
      }
    });
    var today = todayStr();
    // 오늘 편성
    var hq = document.getElementById("homeQueue");
    if(hq){
      var ql = (typeof qEntries==="function")? qEntries(today) : [];
      hq.innerHTML = '<h3><span>오늘 방송 편성</span><span>'+ql.length+'곡</span></h3><ul>'
        + (ql.length? ql.slice(0,5).map(function(e,i){ return '<li><span>'+(i+1)+'. '+esc(e.title)+'</span><span>'+(e.done?'✓':(e.sec?fmtDur(e.sec):''))+'</span></li>'; }).join("") : '<li><span>편성된 곡 없음</span></li>')
        + '</ul>';
    }
    // 당번·D-Day
    var hd = document.getElementById("homeMeal");
    if(hd){
      var grad = club && club.info && club.info.graduation;
      var dday = grad? Math.round((Date.parse(grad+"T00:00:00Z") - Date.parse(today+"T00:00:00Z"))/86400000) : null;
      if(dday !== null && dday <= -1){
        club.info.graduation = "";
        try{ if(typeof saveClub === "function") saveClub(); }catch(_){}
        var sg = document.getElementById("sGrad"); if(sg) sg.value = "";
        dday = null;
      }
      hd.innerHTML = '<h3><span>오늘 급식</span></h3><div class="meal">'+esc(suiteMealText())+'</div>'
        + (dday!==null && dday>=0? '<div class="dday">졸업식 '+(dday? 'D-'+dday : 'D-Day')+'</div>' : '');
    }
    // 오늘 반별 시간표 (위젯 크기에 따라 표시 반 개수 자동 조절)
    var ht = document.getElementById("homeTimetable");
    if(ht){
      var wd = new Date().getDay(); var di = (wd>=1 && wd<=5)? wd-1 : 0;
      var allCls = ttAllClasses();
      var w = ht.clientWidth || 320, h = ht.clientHeight || 220;
      var maxShow = Math.max(1, Math.min(allCls.length, (w >= 540? 2 : 1) * (h >= 340? 2 : 1) + (h >= 500? 2 : 0)));
      var shown = allCls.slice(0, maxShow);
      ht.innerHTML = '<h3><span>오늘 ('+TT_DAYS[di]+') 시간표 · '+shown.length+'/'+allCls.length+'반</span><button type="button" onclick="suiteOpenTimetableDlg()">편집</button></h3>'
        + '<div style="display:grid;grid-template-columns:repeat('+(w>=540&&shown.length>1?2:1)+',minmax(0,1fr));gap:8px;overflow:auto">'
        + shown.map(function(c){
            var g = ttGridOf(c, 0);
            return '<div class="tt-widget-class"><div class="tt-widget-class-title">'+esc(c)+'반</div><ul>'
              + g.slice(0, g[6] && g[6][di]? 7 : 6).map(function(row,i){ return '<li class="tt-widget-period"><span>'+(i+1)+'교시</span><b>'+esc(row[di]||"-")+'</b></li>'; }).join("")
              + '</ul></div>';
          }).join("")
        + '</div>';
      if(!ht._ttRo && window.ResizeObserver){
        ht._ttRo = new ResizeObserver(function(){
          var nw = ht.clientWidth || 320, nh = ht.clientHeight || 220;
          var key = Math.round(nw/40)+"x"+Math.round(nh/40);
          if(ht._ttSizeKey !== key){ ht._ttSizeKey = key; renderSuiteWidgets(); }
        });
        ht._ttRo.observe(ht);
      }
    }
    try{ if(typeof _macWgApply==="function") _macWgApply(); }catch(e){}
  }

  /* ===== 4-2. 온에어 모드 키보드 단축키 ===== */
  document.addEventListener("keydown", function(e){
    var dlg = document.getElementById("onairDlg");
    if(!dlg || !dlg.open) return;
    var t = e.target;
    if(t && (t.tagName==="INPUT" || t.tagName==="TEXTAREA" || t.isContentEditable)) return;
    if(e.code === "ArrowRight" || e.code === "KeyN"){ e.preventDefault(); try{ onairGo(1); }catch(z){} }
    else if(e.code === "ArrowLeft" || e.code === "KeyP"){ e.preventDefault(); try{ onairGo(-1); }catch(z){} }
    else if(e.code === "Space"){ e.preventDefault(); var tb = dlg.querySelector(".ontimer-ctl button"); if(tb) tb.click(); }
    else if(e.code === "Enter" || e.code === "KeyD"){ e.preventDefault(); try{ onairDone(); }catch(z){} }
    else if(e.code === "KeyR"){ e.preventDefault(); var rb = dlg.querySelector(".ontimer-ctl button:last-child"); if(rb) rb.click(); }
    else if(e.code === "KeyS"){
      e.preventDefault();
      var pop = dlg.querySelector(".suite-story-pop");
      if(pop){ pop.remove(); return; }
      var l = qEntries(qDate), cur = l[onairIdx];
      var story = (cur && cur.story)? cur.story : "등록된 사연이 없습니다.";
      var box = document.createElement("div"); box.className = "suite-story-pop"; box.textContent = story;
      var wrap = dlg.querySelector(".onwrap"); if(wrap) wrap.appendChild(box);
    }else if(e.key === "?" || e.code === "KeyH"){
      e.preventDefault();
      var tip = document.getElementById("suiteOnKeyTip");
      if(tip){ tip.remove(); return; }
      tip = document.createElement("div"); tip.id = "suiteOnKeyTip"; tip.className = "suite-onkey-tip";
      tip.innerHTML = "<b>온에어 단축키</b><br>←/P 이전 · →/N 다음<br>Space 타이머 시작/정지<br>Enter/D 방송 완료<br>S 사연 카드 · R 타이머 리셋<br>?/H 안내 닫기";
      dlg.appendChild(tip);
    }
  });

  /* ===== 4-3. 관리자 저장소 영구 보존(navigator.storage.persist) 온/오프 ===== */
  function injectPersistUI(){
    var ae = document.getElementById("adminView"); if(!ae || document.getElementById("admPersistSec")) return;
    var host = ae.querySelector(".mac-win-body") || ae;
    var sec = document.createElement("section"); sec.id = "admPersistSec"; sec.className = "hcard admsec";
    sec.innerHTML = '<h2>저장소 영구 보존</h2>'
      + '<p class="hint">브라우저 정책상 한 번 허용된 영구 권한은 코드로 강제 회수할 수 없어, 오프 시 자동 요청·안내 동작을 끄는 방식으로 적용됩니다.</p>'
      + '<div class="setrow"><label><input type="checkbox" id="admPersistChk" '+(suitePersistPref?'checked':'')+'> 영구 보존 자동 요청·안내 사용</label>'
      + '<span id="admPersistSt" class="hint">확인 중…</span></div>'
      + '<div><button type="button" onclick="suiteRequestPersist()">지금 영구 보존 요청</button></div>';
    host.appendChild(sec);
    var chk = document.getElementById("admPersistChk");
    if(chk) chk.onchange = function(){
      suitePersistPref = !!chk.checked;
      try{ store.setItem(K_PERS, suitePersistPref?"1":"0"); }catch(e){ console.warn("저장 실패", e); }
      suiteUpdatePersistStatus();
    };
    suiteUpdatePersistStatus();
  }
  window.suiteUpdatePersistStatus = async function(){
    var el = document.getElementById("admPersistSt"); if(!el) return;
    if(!(navigator.storage && navigator.storage.persisted)){ el.textContent = "미지원 브라우저"; return; }
    try{
      var ok = await navigator.storage.persisted();
      el.textContent = ok? "현재 상태: 영구 보존 허용됨" : "현재 상태: 일반 저장소";
    }catch(e){ el.textContent = "상태 확인 실패"; }
  };
  window.suiteRequestPersist = async function(){
    if(!suitePersistPref){ toast("먼저 영구 보존 설정을 켜 주세요.", false); return; }
    if(location.protocol === "file:"){ toast("file:// 환경에서는 브라우저 정책상 영구 보존을 허용하지 않습니다. HTTPS 또는 localhost에서 시도해 주세요.", false); suiteUpdatePersistStatus(); return; }
    if(!(navigator.storage && navigator.storage.persist)){ toast("이 브라우저는 영구 보존 API를 지원하지 않습니다.", false); return; }
    try{
      var ok = await navigator.storage.persist();
      toast(ok? "저장소 영구 보존이 허용되었습니다." : "브라우저가 영구 보존을 보류/거부했습니다. (HTTPS·북마크·자주 방문·웹 앱 설치 조건이 필요할 수 있음)", ok);
      suiteUpdatePersistStatus();
    }catch(e){ toast("영구 보존 요청 실패", false); }
  };

  /* ===== 공용 UI 버튼 주입 & 초기화 ===== */
  function injectToolButtons(){
    if(typeof HOME_FEATURES!="undefined" && !HOME_FEATURES.some(function(f){return f.id==="school";})){
      HOME_FEATURES.push({id:"school",view:"schoolDayView",icon:"🏫",name:"시간표·급식",title:"시간표·급식",desc:"학급별 주간 시간표와 오늘 급식을 확인합니다.",links:[],chips:function(){return [suiteAutoCfg.schoolName||"학교 미등록",meal.ymd===todayStr()?"오늘 급식 준비됨":"급식 새로고침 필요"];}});
      if(typeof renderHome==="function" && typeof curView!=="undefined" && curView==="home") renderHome();
    }
    // #pane-req toolbar: LRCLIB 일괄 스캔 & 공정성 필터
    var reqTb = document.querySelector("#pane-req .toolbar");
    if(reqTb && !document.getElementById("suiteReqBtns")){
      var grp = document.createElement("div"); grp.id = "suiteReqBtns"; grp.className = "fgrp";
      grp.innerHTML = '<span>도구</span><button type="button" onclick="suiteLrcBatchScan()">빈 가사 일괄 스캔</button>'
        + '<button type="button" onclick="suiteOpenFairness()">공정성 현황</button>'
        + '<button type="button" onclick="suiteOpenTimetableDlg()">전 학급 시간표</button>';
      reqTb.appendChild(grp);
    }
    injectScriptBar();
    renderSuiteGear();
    injectPersistUI();
    renderSuiteWidgets();
    if(suitePersistPref && navigator.storage && navigator.storage.persist){
      try{ navigator.storage.persisted().then(function(ok){ if(!ok) navigator.storage.persist(); }); }catch(e){}
    }
  }

  if(typeof renderHome === "function"){
    var _sRenderHome = renderHome;
    renderHome = function(){ var r = _sRenderHome.apply(this, arguments); try{ renderSuiteWidgets(); }catch(e){} return r; };
  }
  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", function(){ setTimeout(injectToolButtons, 80); });
  else setTimeout(injectToolButtons, 80);
})();
