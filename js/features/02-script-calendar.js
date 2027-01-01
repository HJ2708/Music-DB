
/* ===== Phase 2: 대본·프롬프터 ===== */
var SC_KEY = "bcClub.script.v1";
var SC_TYPE_LABELS = { opening: "시작 인사", song: "곡 소개", corner: "알림·코너", closing: "끝인사" };
var scriptTabCur = "sc-build";
var scCurDate = todayStr();
var scPlaying = false;
var scRafId = 0;
var scLastTs = 0;
var scScrollAcc = 0;
var scConfirmCb = null;

function scUid(){ return "b" + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
function scDefaultTemplates(){
  return [
    {
      id: "tpl-default-morning",
      name: "기본 아침 방송",
      updatedAt: Date.now(),
      blocks: [
        { type: "opening", title: "시작 인사", text: "안녕하세요. 오늘의 아침 방송을 시작한다." },
        { type: "corner", title: "오늘의 날씨·급식·알림", text: "오늘 날씨와 급식, 학교 알림을 전한다.\n(여기에 날씨·급식·전달할 내용을 적는다.)" },
        { type: "closing", title: "끝인사", text: "오늘 아침 방송은 여기까지다. 모두 즐거운 하루 보내길 바란다." }
      ]
    },
    {
      id: "tpl-exam-short",
      name: "행사·응원 짧은 방송",
      updatedAt: Date.now(),
      blocks: [
        { type: "opening", title: "짧은 시작 인사", text: "안녕하세요. 오늘은 특별한 날을 맞아 짧은 응원 곡을 전한다." },
        { type: "closing", title: "응원 끝인사", text: "모두 오늘 하루 힘내길 바란다." }
      ]
    }
  ];
}
function scDefaultState(){
  return {
    byDate: {},
    templates: scDefaultTemplates(),
    prompter: { size: 38, speed: 35, tone: "light" }
  };
}
function scNormalizeState(p){
  var def=scDefaultState();
  if(!p || typeof p!=="object" || Array.isArray(p)) return def;
  var byDate={};
  if(p.byDate && typeof p.byDate==="object" && !Array.isArray(p.byDate)) Object.keys(p.byDate).forEach(function(d){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(d) || !Array.isArray(p.byDate[d])) return;
    byDate[d]=p.byDate[d].filter(function(b){return b && typeof b==="object" && !Array.isArray(b);}).map(function(b){
      return {id:String(b.id||scUid()),type:SC_TYPE_LABELS[b.type]?b.type:"corner",title:String(b.title||""),text:String(b.text||"")};
    });
  });
  var templates=Array.isArray(p.templates)?p.templates.filter(function(t){return t && typeof t==="object" && !Array.isArray(t) && t.id && t.name;}).map(function(t){
    return {id:String(t.id),name:String(t.name),updatedAt:Number(t.updatedAt)||0,blocks:(Array.isArray(t.blocks)?t.blocks:[]).filter(function(b){return b && typeof b==="object" && !Array.isArray(b);}).map(function(b){
      return {id:String(b.id||scUid()),type:SC_TYPE_LABELS[b.type]?b.type:"corner",title:String(b.title||""),text:String(b.text||"")};
    })};
  }):[];
  if(!templates.length && !(Array.isArray(p.templates) && p.templates.length===0)) templates=def.templates;
  var pr=p.prompter && typeof p.prompter==="object" && !Array.isArray(p.prompter)?p.prompter:{};
  return {byDate:byDate,templates:templates,prompter:{size:Math.min(72,Math.max(24,parseInt(pr.size,10)||38)),speed:Math.min(140,Math.max(10,parseInt(pr.speed,10)||35)),tone:pr.tone==="dark"?"dark":"light"}};
}
function scLoadState(){
  var def = scDefaultState();
  try{
    var raw = localStorage.getItem(SC_KEY);
    if(!raw) return def;
    var p = JSON.parse(raw);
    if(!p || typeof p!== "object") return def;
    return scNormalizeState(p);
  }catch(e){ return def; }
}
var scState = scLoadState();
function scSaveState(){
  try{ localStorage.setItem(SC_KEY, JSON.stringify(scState)); }catch(e){ console.warn("저장 실패", e); }
}
function scBlocksOf(d){
  if(!Array.isArray(scState.byDate[d])) scState.byDate[d] = [];
  return scState.byDate[d];
}
function scSetMsg(msg, cls){
  var el = document.getElementById("scMsg");
  if(!el) return;
  el.textContent = msg || "";
  el.className = "sc-msg" + (cls? " " + cls : "");
}
function scEstSec(text){
  var clean = String(text || "").replace(/\s+/g, "");
  return clean.length? Math.max(1, Math.round(clean.length / 4.8)) : 0;
}
function scFmtSec(sec){
  if(sec < 60) return sec + "초";
  var m = Math.floor(sec / 60), s = sec % 60;
  return s? (m + "분 " + s + "초") : (m + "분");
}
function scChangeDate(d){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(d || "")) return;
  scCurDate = d;
  scStopPlay();
  scRenderAll();
}
function scGoToday(){ scChangeDate(todayStr()); }
function scriptTab(t){
  scriptTabCur = (t === "sc-prompt" || t === "sc-tpl")? t : "sc-build";
  if(scriptTabCur!== "sc-prompt") scStopPlay();
  ["sc-build","sc-prompt","sc-tpl"].forEach(function(id){
    var b = document.getElementById("tab-" + id);
    var p = document.getElementById("pane-" + id);
    if(b) b.setAttribute("aria-selected", id === scriptTabCur? "true" : "false");
    if(p) p.hidden = (id!== scriptTabCur);
  });
  scRenderAll();
}
function scAddBlock(type, title, text){
  var blocks = scBlocksOf(scCurDate);
  var defaultTitles = { opening: "시작 인사", song: "곡 소개", corner: "알림·코너", closing: "끝인사" };
  blocks.push({
    id: scUid(),
    type: SC_TYPE_LABELS[type]? type : "corner",
    title: typeof title === "string"? title : (defaultTitles[type] || "새 블록"),
    text: typeof text === "string"? text : ""
  });
  scSaveState();
  scRenderAll();
}
function scUpdateBlockField(idx, field, val){
  var blocks = scBlocksOf(scCurDate);
  if(!blocks[idx]) return;
  blocks[idx][field] = val;
  scSaveState();
  scRenderSummary();
  var meta = document.querySelector('#scBlockList [data-bmeta="' + idx + '"]');
  if(meta) meta.textContent = "약 " + scFmtSec(scEstSec(blocks[idx].text));
}
function scMoveBlock(idx, dir){
  var blocks = scBlocksOf(scCurDate);
  var ni = idx + dir;
  if(ni < 0 || ni >= blocks.length) return;
  var tmp = blocks[idx];
  blocks[idx] = blocks[ni];
  blocks[ni] = tmp;
  scSaveState();
  scRenderAll();
}
function scDupBlock(idx){
  var blocks = scBlocksOf(scCurDate);
  if(!blocks[idx]) return;
  var src = blocks[idx];
  blocks.splice(idx + 1, 0, { id: scUid(), type: src.type, title: src.title, text: src.text });
  scSaveState();
  scRenderAll();
}
function scDelBlock(idx){
  var blocks = scBlocksOf(scCurDate);
  if(!blocks[idx]) return;
  blocks.splice(idx, 1);
  scSaveState();
  scRenderAll();
}
function scFillDefault(){
  var blocks = scBlocksOf(scCurDate);
  if(blocks.length){
    scSetMsg("이미 작성된 블록 있음. 필요한 항목은 + 버튼으로 추가", "");
    return;
  }
  var tpl = scState.templates[0] || scDefaultTemplates()[0];
  tpl.blocks.forEach(function(b){ blocks.push({ id: scUid(), type: b.type, title: b.title, text: b.text }); });
  scSaveState();
  scSetMsg("'" + tpl.name + "' 기본 틀 적용 완료", "ok");
  scRenderAll();
}
function scImportQueue(){
  var list = [];
  try{ list = qEntries(scCurDate) || []; }catch(e){}
  if(!list.length){
    scSetMsg(scCurDate + " 편성 곡 없음 (방송 편성에서 먼저 추가)", "err");
    return;
  }
  var A = null;
  try{ A = openAll(); }catch(e){}
  var blocks = scBlocksOf(scCurDate);
  var hasOpen = blocks.some(function(b){ return b.type === "opening"; });
  var hasClose = blocks.some(function(b){ return b.type === "closing"; });
  if(!hasOpen){
    blocks.unshift({ id: scUid(), type: "opening", title: "시작 인사", text: "안녕하세요. 오늘 준비한 신청곡과 사연을 전한다." });
  }
  var added = 0;
  var insertAt = blocks.length;
  var closeIdx = blocks.findIndex(function(b){ return b.type === "closing"; });
  if(closeIdx >= 0) insertAt = closeIdx;
  list.forEach(function(cur, i){
    var inf = { who: "", h: null };
    try{ if(A) inf = qHolderInfo(A, cur) || inf; }catch(e){}
    var st = "";
    try{ if(inf.h && typeof storyOfObj === "function") st = storyOfObj(inf.h.it) || ""; }catch(e){}
    var songName = (typeof ta === "function")? ta(cur.title, cur.artist) : (cur.title + (cur.artist? " - " + cur.artist : ""));
    var lines = [];
    if(inf.who) lines.push(inf.who + " 신청곡이다.");
    if(st) lines.push("사연:\n“" + st + "”");
    lines.push((i === 0 ? "첫 번째 곡은 " : "다음 곡은 ") + songName + "이다.");
    blocks.splice(insertAt++, 0, {
      id: scUid(),
      type: "song",
      title: (i + 1) + "번 곡 · " + songName,
      text: lines.join("\n")
    });
    added++;
  });
  if(!hasClose){
    blocks.push({ id: scUid(), type: "closing", title: "끝인사", text: "오늘 아침 방송은 여기까지다. 즐거운 하루 보내길 바란다." });
  }
  scSaveState();
  scSetMsg("편성 곡 " + added + "곡과 사연 불러오기 완료", "ok");
  scRenderAll();
}
function scPlainText(){
  var blocks = scBlocksOf(scCurDate);
  if(!blocks.length) return "";
  return blocks.map(function(b){
    var tag = "[" + (SC_TYPE_LABELS[b.type] || "코너") + "] " + (b.title || "");
    return tag.trim() + "\n" + (b.text || "");
  }).join("\n\n---\n\n");
}
function scCopyAll(btn){
  var txt = scPlainText();
  if(!txt){ scSetMsg("복사할 대본 없음", "err"); return; }
  try{ if(typeof copyTxt === "function"){ copyTxt(txt, btn); return; } }catch(e){}
  if(navigator.clipboard && navigator.clipboard.writeText){
    navigator.clipboard.writeText(txt).then(function(){ scSetMsg("전체 대본 복사 완료", "ok"); }).catch(function(){});
  }
}
function scDownloadTxt(){
  var txt = scPlainText();
  if(!txt){ scSetMsg("저장할 대본 없음", "err"); return; }
  var bl = new Blob([txt], { type: "text/plain;charset=utf-8" });
  var url = URL.createObjectURL(bl);
  var a = document.createElement("a");
  a.href = url;
  a.download = "방송대본_" + scCurDate + ".txt";
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(function(){ URL.revokeObjectURL(url); }, 1000);
  scSetMsg("방송대본_" + scCurDate + ".txt 저장 완료", "ok");
}
function scOpenConfirm(title, desc, cb){
  document.getElementById("scConfirmTitle").textContent = title;
  document.getElementById("scConfirmDesc").textContent = desc;
  scConfirmCb = cb;
  openD("scConfirmDlg");
}
function scRunConfirm(){
  var cb = scConfirmCb;
  scConfirmCb = null;
  closeD("scConfirmDlg");
  if(typeof cb === "function") cb();
}
function scAskClearDay(){
  var blocks = scBlocksOf(scCurDate);
  if(!blocks.length) return;
  scOpenConfirm("이 날짜 대본 비우기", scCurDate + " 대본 블록 " + blocks.length + "개 모두 삭제", function(){
    scState.byDate[scCurDate] = [];
    scSaveState();
    scSetMsg("대본 비우기 완료", "");
    scRenderAll();
  });
}
function scOpenSaveTpl(){
  var blocks = scBlocksOf(scCurDate);
  if(!blocks.length){ scSetMsg("대본 블록 1개 이상 먼저 작성 필요", "err"); return; }
  document.getElementById("scTplNameInput").value = "";
  document.getElementById("scTplSaveMsg").textContent = "";
  openD("scTplSaveDlg");
}
function scConfirmSaveTpl(){
  var name = document.getElementById("scTplNameInput").value.trim();
  if(!name){
    document.getElementById("scTplSaveMsg").textContent = "템플릿 이름 입력 필요";
    return;
  }
  var blocks = scBlocksOf(scCurDate).map(function(b){ return { type: b.type, title: b.title, text: b.text }; });
  scState.templates.unshift({ id: "tpl-" + scUid(), name: name, updatedAt: Date.now(), blocks: blocks });
  scSaveState();
  closeD("scTplSaveDlg");
  scSetMsg("'" + name + "' 템플릿 저장 완료", "ok");
  scRenderTemplates();
}
function scApplyTplBtn(btn){
  var id = btn.dataset.id || "";
  var tpl = scState.templates.find(function(x){ return x.id === id; });
  if(!tpl) return;
  var apply = function(){
    scState.byDate[scCurDate] = tpl.blocks.map(function(b){ return { id: scUid(), type: b.type, title: b.title, text: b.text }; });
    scSaveState();
    scSetMsg("'" + tpl.name + "' 템플릿 → " + scCurDate + " 적용 완료", "ok");
    scriptTab("sc-build");
  };
  if(scBlocksOf(scCurDate).length){
    scOpenConfirm("템플릿 덮어쓰기", scCurDate + " 대본을 '" + tpl.name + "' 내용으로 교체", apply);
  } else apply();
}
function scDelTplBtn(btn){
  var id = btn.dataset.id || "";
  var tpl = scState.templates.find(function(x){ return x.id === id; });
  if(!tpl) return;
  scOpenConfirm("템플릿 삭제", "'" + tpl.name + "' 템플릿 삭제", function(){
    scState.templates = scState.templates.filter(function(x){ return x.id!== id; });
    scSaveState();
    scRenderTemplates();
  });
}
function scRenderSummary(){
  var blocks = scBlocksOf(scCurDate);
  var chars = 0, sec = 0;
  blocks.forEach(function(b){ chars += String(b.text || "").length; sec += scEstSec(b.text); });
  var el = document.getElementById("scSummaryText");
  if(el) el.textContent = "블록 " + blocks.length + "개 · 총 " + chars + "자 · 예상 시간 약 " + scFmtSec(sec);
}
function scRenderBlocks(){
  var dInp = document.getElementById("scDate");
  if(dInp) dInp.value = scCurDate;
  var qCount = 0;
  try{ qCount = (qEntries(scCurDate) || []).length; }catch(e){}
  var qBadge = document.getElementById("scQueueBadge");
  if(qBadge) qBadge.textContent = "편성 " + qCount + "곡";

  var box = document.getElementById("scBlockList");
  if(!box) return;
  var blocks = scBlocksOf(scCurDate);
  if(!blocks.length){
    box.innerHTML = '<div class="sc-empty">작성된 대본 없음<br><b>편성·사연 불러오기</b> 또는 <b>기본 틀 채우기</b>로 시작</div>';
    scRenderSummary();
    return;
  }
  box.innerHTML = blocks.map(function(b, i){
    var lbl = SC_TYPE_LABELS[b.type] || "알림·코너";
    return '<div class="sc-block">'
      + '<div class="sc-block-head">'
      + '<span class="sc-btype t-' + esc(b.type) + '">' + esc(lbl) + '</span>'
      + '<div class="sc-btools">'
      + '<span class="sc-bmeta" data-bmeta="' + i + '">약 ' + esc(scFmtSec(scEstSec(b.text))) + '</span>'
      + '<button type="button" ' + (i === 0? 'disabled ' : '') + 'onclick="scMoveBlock(' + i + ',-1)" aria-label="위로 이동">↑</button>'
      + '<button type="button" ' + (i === blocks.length - 1? 'disabled ' : '') + 'onclick="scMoveBlock(' + i + ',1)" aria-label="아래로 이동">↓</button>'
      + '<button type="button" onclick="scDupBlock(' + i + ')">복제</button>'
      + '<button type="button" class="sc-danger-btn" onclick="scDelBlock(' + i + ')">삭제</button>'
      + '</div></div>'
      + '<input type="text" class="sc-btitle" value="' + esc(b.title || "") + '" placeholder="제목" oninput="scUpdateBlockField(' + i + ',\'title\',this.value)">'
      + '<textarea class="sc-btext" placeholder="방송 멘트 입력" oninput="scUpdateBlockField(' + i + ',\'text\',this.value)">' + esc(b.text || "") + '</textarea>'
      + '</div>';
  }).join("");
  scRenderSummary();
}
function scRenderTemplates(){
  var box = document.getElementById("scTplList");
  if(!box) return;
  if(!scState.templates.length){
    box.innerHTML = '<div class="sc-empty">저장된 템플릿 없음 (대본 만들기에서 저장)</div>';
    return;
  }
  box.innerHTML = scState.templates.map(function(t){
    var preview = (t.blocks || []).map(function(b){ return "[" + (SC_TYPE_LABELS[b.type] || "알림·코너") + "] " + (b.title || ""); }).join(" · ");
    return '<div class="sc-tpl-card">'
      + '<div><b>' + esc(t.name) + '</b><small>블록 ' + (t.blocks? t.blocks.length : 0) + '개</small><div class="sc-tpl-prev">' + esc(preview) + '</div></div>'
      + '<div class="sc-acts"><button type="button" class="pick" data-id="' + esc(t.id) + '" onclick="scApplyTplBtn(this)">' + esc(scCurDate.slice(5).replace("-","/")) + ' 대본에 적용</button>'
      + '<button type="button" class="sc-danger-btn" data-id="' + esc(t.id) + '" onclick="scDelTplBtn(this)">삭제</button></div>'
      + '</div>';
  }).join("");
}

/* Teleprompter Engine */
function scRenderPrompter(){
  var content = document.getElementById("scPromptContent");
  var shell = document.getElementById("scPromptShell");
  var sp = document.getElementById("scSpeed"), spv = document.getElementById("scSpeedVal");
  var sz = document.getElementById("scSize"), szv = document.getElementById("scSizeVal");
  var tBtn = document.getElementById("scToneBtn");
  if(sp) sp.value = String(scState.prompter.speed);
  if(spv) spv.textContent = String(scState.prompter.speed);
  if(sz) sz.value = String(scState.prompter.size);
  if(szv) szv.textContent = String(scState.prompter.size);
  if(shell) shell.classList.toggle("dark", scState.prompter.tone === "dark");
  if(tBtn) tBtn.textContent = scState.prompter.tone === "dark"? "계절 화이트" : "집중 다크";
  if(!content) return;
  content.style.fontSize = scState.prompter.size + "px";
  var blocks = scBlocksOf(scCurDate);
  if(!blocks.length){
    content.innerHTML = '<div style="text-align:center;font-size:.55em;opacity:.75">표시할 대본 없음<br><br>대본 만들기에서 작성하거나 편성·사연 불러오기</div>';
    scUpdateCurSec();
    return;
  }
  content.innerHTML = blocks.map(function(b, i){
    var lbl = SC_TYPE_LABELS[b.type] || "코너";
    return '<div class="sc-psec" data-sec="' + i + '" data-label="' + esc(lbl + (b.title? " · " + b.title : "")) + '">'
      + '<div class="sc-psec-title">' + esc(lbl + (b.title? " · " + b.title : "")) + '</div>'
      + '<div class="sc-psec-body">' + esc(b.text || "(내용 없음)") + '</div>'
      + '</div>';
  }).join("");
  scUpdateCurSec();
}
function scUpdateCurSec(){
  var vp = document.getElementById("scPromptViewport");
  var badge = document.getElementById("scCurSecBadge");
  if(!vp ||!badge) return;
  var secs = vp.querySelectorAll(".sc-psec");
  if(!secs.length){ badge.textContent = "대본 없음"; badge.classList.remove("on"); return; }
  var refY = vp.scrollTop + vp.clientHeight * 0.34;
  var cur = secs[0];
  secs.forEach(function(s){ if(s.offsetTop <= refY) cur = s; });
  badge.textContent = (scPlaying? "읽는 중 · " : "") + (cur.dataset.label || "");
  badge.classList.toggle("on", scPlaying);
}
function scStepScroll(ts){
  if(!scPlaying) return;
  var vp = document.getElementById("scPromptViewport");
  if(!vp){ scStopPlay(); return; }
  if(!scLastTs) scLastTs = ts;
  var dt = Math.min(0.1, (ts - scLastTs) / 1000);
  scLastTs = ts;
  scScrollAcc += scState.prompter.speed * dt;
  if(scScrollAcc >= 1){
    var step = Math.floor(scScrollAcc);
    scScrollAcc -= step;
    vp.scrollTop += step;
  }
  scUpdateCurSec();
  if(vp.scrollTop + vp.clientHeight >= vp.scrollHeight - 2){
    scStopPlay();
    return;
  }
  scRafId = requestAnimationFrame(scStepScroll);
}
function scTogglePlay(){
  if(scPlaying){ scStopPlay(); return; }
  scPlaying = true;
  scLastTs = 0;
  scScrollAcc = 0;
  var btn = document.getElementById("scPlayBtn");
  if(btn) btn.textContent = "⏸ 일시정지";
  scUpdateCurSec();
  scRafId = requestAnimationFrame(scStepScroll);
}
function scStopPlay(){
  scPlaying = false;
  if(scRafId){ cancelAnimationFrame(scRafId); scRafId = 0; }
  var btn = document.getElementById("scPlayBtn");
  if(btn) btn.textContent = "▶ 재생";
  scUpdateCurSec();
}
function scResetScroll(){
  scStopPlay();
  var vp = document.getElementById("scPromptViewport");
  if(vp) vp.scrollTop = 0;
  scUpdateCurSec();
}
function scSetSpeed(v){
  scState.prompter.speed = Math.min(140, Math.max(10, parseInt(v, 10) || 35));
  var el = document.getElementById("scSpeedVal");
  if(el) el.textContent = String(scState.prompter.speed);
  scSaveState();
}
function scSetSize(v){
  scState.prompter.size = Math.min(72, Math.max(24, parseInt(v, 10) || 38));
  var el = document.getElementById("scSizeVal");
  if(el) el.textContent = String(scState.prompter.size);
  var ct = document.getElementById("scPromptContent");
  if(ct) ct.style.fontSize = scState.prompter.size + "px";
  scSaveState();
}
function scToggleTone(){
  scState.prompter.tone = scState.prompter.tone === "dark"? "light" : "dark";
  scSaveState();
  scRenderPrompter();
}
function scToggleFull(){
  var shell = document.getElementById("scPromptShell");
  var btn = document.getElementById("scFullBtn");
  if(!shell) return;
  var on = shell.classList.toggle("sc-full");
  if(btn) btn.textContent = on? "전체 화면 닫기" : "전체 화면";
}
function scRenderAll(){
  scRenderBlocks();
  scRenderPrompter();
  scRenderTemplates();
}
(function(){
  var vp = document.getElementById("scPromptViewport");
  if(vp) vp.addEventListener("scroll", scUpdateCurSec);
})();

/* ===== Phase 3: 월간 방송·휴방·당번 캘린더 ===== */
var CAL_KEY = "bcClub.cal.v1";
var calCurYM = (function(){ var d = new Date(); return { y: d.getFullYear(), m: d.getMonth() + 1 }; })();
var calSelDate = todayStr();

function calLoadState(){
  try{
    var raw = localStorage.getItem(CAL_KEY);
    if(!raw) return { days: {} };
    var p = JSON.parse(raw);
    return { days: (p && p.days && typeof p.days === "object")? p.days : {} };
  }catch(e){ return { days: {} }; }
}
var calState = calLoadState();
function calSaveState(){
  try{ localStorage.setItem(CAL_KEY, JSON.stringify(calState)); }catch(e){ console.warn("저장 실패", e); }
}
function calDayInfo(d){
  var r = calState.days[d];
  return r? { off:!!r.off, tag: String(r.tag || ""), note: String(r.note || "") } : null;
}
function calSetMsg(msg, cls){
  var el = document.getElementById("calMsg");
  if(!el) return;
  el.textContent = msg || "";
  el.className = "sc-msg" + (cls? " " + cls : "");
}
function calMoveMonth(delta){
  var m = calCurYM.m + delta, y = calCurYM.y;
  if(m < 1){ m = 12; y--; }
  else if(m > 12){ m = 1; y++; }
  calCurYM = { y: y, m: m };
  calRender();
}
function calGoToday(){
  var d = new Date();
  calCurYM = { y: d.getFullYear(), m: d.getMonth() + 1 };
  calSelDate = todayStr();
  calRender();
}
function calSelectDate(d){
  calSelDate = d;
  calSetMsg("", "");
  calRender();
}
function calSetTag(tag){
  var off = document.getElementById("calOffChk");
  var inp = document.getElementById("calTagInp");
  if(off) off.checked = true;
  if(inp) inp.value = tag;
}
function calSaveSelected(){
  var off =!!document.getElementById("calOffChk").checked;
  var tag = document.getElementById("calTagInp").value.trim();
  var note = document.getElementById("calNoteInp").value.trim();
  if(!off &&!tag &&!note){
    delete calState.days[calSelDate];
  } else {
    calState.days[calSelDate] = { off: off, tag: tag, note: note };
  }
  calSaveState();
  calSetMsg(calSelDate + " 일정을 저장했다.", "ok");
  calRender();
  try{ if(typeof renderHomeSummary === "function") renderHomeSummary(); }catch(e){}
}
function calClearSelected(){
  delete calState.days[calSelDate];
  calSaveState();
  calSetMsg("이 날짜의 휴방·메모 기록을 삭제했다.", "");
  calRender();
  try{ if(typeof renderHomeSummary === "function") renderHomeSummary(); }catch(e){}
}
function calEventsOn(d){
  var hit = [];
  try{
    var yrs = evYears();
    yrs.forEach(function(y){
      getEv(y).forEach(function(ev){
        var st = String(ev.start || ev.date || "").slice(0, 10);
        var en = String(ev.end || "").slice(0, 10) || st;
        if(st && d >= st && d <= en) hit.push(ev.name || "이벤트");
      });
    });
  }catch(e){}
  return hit;
}
function calOpenQueue(){
  qDate = calSelDate;
  go("music");
  showTab("q");
}
function calOpenScript(){
  scCurDate = calSelDate;
  go("music");
  showTab("script");
  scriptTab("sc-build");
}
function calRender(){
  var title = document.getElementById("calMonthTitle");
  var grid = document.getElementById("calGrid");
  var stats = document.getElementById("calStatsRow");
  if(!grid) return;
  var y = calCurYM.y, m = calCurYM.m;
  if(title) title.textContent = y + "년 " + m + "월";
  var firstWd = new Date(y, m - 1, 1).getDay();
  var lastDay = new Date(y, m, 0).getDate();
  var td = todayStr();
  var offCnt = 0, qDayCnt = 0, qSongCnt = 0;
  var cells = [];
  for(var b = 0; b < firstWd; b++) cells.push('<div class="cal-cell blank" aria-hidden="true"></div>');
  for(var day = 1; day <= lastDay; day++){
    var ds = y + "-" + pad2(m) + "-" + pad2(day);
    var wd = new Date(y, m - 1, day).getDay();
    var info = calDayInfo(ds);
    var isWknd = (wd === 0 || wd === 6);
    var isOff = info? info.off : false;
    if(isOff) offCnt++;
    var q = [];
    try{ q = qEntries(ds) || []; }catch(e){}
    if(q.length){ qDayCnt++; qSongCnt += q.length; }
    var evs = calEventsOn(ds);
    var duty = "";
    try{ duty = dutyText(ds) || ""; }catch(e){}
    var cls = "cal-cell" + (wd === 0? " sun" : wd === 6? " sat" : "") + (isWknd? " wknd" : "") + (isOff? " off" : "") + (ds === td? " today" : "") + (ds === calSelDate? " sel" : "");
    var chips = "";
    if(isOff) chips += '<span class="cal-chip off">' + esc(info.tag || "휴방") + '</span>';
    else if(info && info.tag) chips += '<span class="cal-chip ev">' + esc(info.tag) + '</span>';
    if(evs.length) chips += '<span class="cal-chip ev">' + esc(evs[0]) + (evs.length > 1? ' 외' : '') + '</span>';
    if(q.length) chips += '<span class="cal-chip q">편성 ' + q.length + '곡</span>';
    if(false && duty &&!isOff) chips += '<span class="cal-chip duty">' + esc(duty) + '</span>';
    cells.push('<button type="button" class="' + cls + '" data-d="' + ds + '" onclick="calSelectDate(this.dataset.d)"><span class="cal-dnum">' + day + '</span>' + chips + '</button>');
  }
  grid.innerHTML = cells.join("");
  if(stats){
    stats.innerHTML = '<span>이달 휴방 ' + offCnt + '일</span><span>편성 있는 날 ' + qDayCnt + '일</span><span>총 편성 ' + qSongCnt + '곡</span>';
  }
  calRenderDetail();
}
function calRenderDetail(){
  var p = calSelDate.split("-");
  var dt = new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10));
  var wds = ["일","월","화","수","목","금","토"];
  var isWknd = (dt.getDay() === 0 || dt.getDay() === 6);
  var info = calDayInfo(calSelDate);
  var title = document.getElementById("calSelTitle");
  var badge = document.getElementById("calSelBadge");
  var offChk = document.getElementById("calOffChk");
  var tagInp = document.getElementById("calTagInp");
  var noteInp = document.getElementById("calNoteInp");
  if(title) title.textContent = (dt.getMonth() + 1) + "월 " + dt.getDate() + "일 (" + wds[dt.getDay()] + ")";
  var isOff = info? info.off : isWknd;
  if(badge){
    badge.textContent = info && info.off? (info.tag? "휴방 · " + info.tag : "휴방") : (isWknd? "주말 휴방" : "방송일");
    badge.className = "sc-badge " + (isOff? "off" : "on");
  }
  if(offChk) offChk.checked =!!(info && info.off);
  if(tagInp) tagInp.value = info? info.tag : "";
  if(noteInp) noteInp.value = info? info.note : "";

  var box = document.getElementById("calSelInfo");
  if(!box) return;
  var duty = "";
  try{ duty = dutyText(calSelDate) || ""; }catch(e){}
  var q = [];
  try{ q = qEntries(calSelDate) || []; }catch(e){}
  var scCnt = (scState.byDate[calSelDate] || []).length;
  var evs = calEventsOn(calSelDate);
  var html = '<div hidden class="cal-info-row"><small hidden>담당 당번</small><b>' + esc(duty || (isOff? "휴방일" : "지정된 당번 없음")) + '</b></div>';
  html += '<div class="cal-info-row"><small>편성 곡 (' + q.length + '곡)</small>' + (q.length? '<ul>' + q.map(function(e){ return '<li>' + esc((typeof ta === "function"? ta(e.title, e.artist) : e.title)) + (e.done? ' ✓' : '') + '</li>'; }).join("") + '</ul>' : '<span>편성된 곡 없음</span>') + '</div>';
  html += '<div class="cal-info-row"><small>방송 대본</small><b>' + (scCnt? '블록 ' + scCnt + '개 작성됨' : '작성된 대본 없음') + '</b></div>';
  if(evs.length){
    html += '<div class="cal-info-row"><small>진행 중 이벤트</small><b>' + esc(evs.join(", ")) + '</b></div>';
  }
  box.innerHTML = html;
}

/* ===== Mount #scriptView inside #appView's #pane-script & Wire Tabs / Calendar Route ===== */
(function(){
  var sv = document.getElementById("scriptView");
  var ps = document.getElementById("pane-script");
  if(sv && ps) ps.appendChild(sv);
  /* Add shortcut link inside the music home card */
  if(typeof HOME_FEATURES!== "undefined"){
    var mf = HOME_FEATURES.find(function(f){ return f.id === "music"; });
    if(mf && Array.isArray(mf.links) &&!mf.links.some(function(l){ return l[1] === "script"; })){
      mf.links.push(["대본·프롬프터", "script"]);
    }
  }
})();

if(typeof featureGuideTexts!== "undefined"){
  featureGuideTexts.script = ["대본·프롬프터", "• 대본 만들기: 편성·사연 자동 불러오기 · 자유 편집\n• 템플릿: 자주 쓰는 멘트 저장 · 불러오기\n• 프롬프터 단축키\n  - Space: 재생 / 정지\n  - ↑ / ↓: 줄 이동\n  - + / -: 스크롤 속도 조절\n  - R: 처음으로\n  - Esc: 정지 · 닫기"];
  featureGuideTexts.cal = ["방송 캘린더", "• 날짜 클릭 → 휴방일 · 사유 · 메모 저장\n• 저장 내용 → 홈 상단 요약 위젯 즉시 반영\n• 월간 이벤트 · 편성 곡 수 확인"];
}

/* Override showTab so 'script' behaves as a first-class tab inside 아침 방송 음악 검열 */
var _p23ShowTab = showTab;
var _curMusicTab = "req";
showTab = function(t){
  var allTabs = ["req","res","ev","q","dash","script"];
  if(t!== "script") scStopPlay();
  _curMusicTab = t;
  if(t === "script"){
    allTabs.forEach(function(n){
      var pn = document.getElementById("pane-" + n);
      var tb = document.getElementById("tab-" + n);
      if(pn) pn.hidden = (n!== "script");
      if(tb) tb.setAttribute("aria-selected", n === "script"? "true" : "false");
    });
    scriptTab(scriptTabCur);
    return;
  }
  var ps = document.getElementById("pane-script");
  var ts = document.getElementById("tab-script");
  if(ps) ps.hidden = true;
  if(ts) ts.setAttribute("aria-selected", "false");
  _p23ShowTab.apply(this, arguments);
};

/* Allow #cal hash & go('cal') without adding a standalone Home card */
var _p23ViewFromHash = viewFromHash;
viewFromHash = function(){
  var h = String(location.hash || "").replace(/^#/, "");
  if(h === "cal") return "cal";
  return _p23ViewFromHash.apply(this, arguments);
};
var _p23Go = go;
go = function(view, fromHash){
  if(view!== "music") scStopPlay();
  var cv = document.getElementById("calView");
  if(view === "cal"){
    if(curView === "music"){ try{ flushAllMemos(); }catch(e){} }
    if(curView === "club"){ try{ ciFlush(); }catch(e){} try{ chFlush(); }catch(e){} }
    if(curView === "admin"){ admOK = false; admCurPw = ""; }
    curView = "cal";
    var hv = document.getElementById("homeView"); if(hv) hv.hidden = true;
    HOME_FEATURES.forEach(function(x){ var el = document.getElementById(x.view); if(el) el.hidden = true; });
    var ae = document.getElementById("adminView"); if(ae) ae.hidden = true;
    if(cv) cv.hidden = false;
    document.title = "방송 캘린더";
    if(!fromHash && location.hash!== "#cal") location.hash = "#cal";
    calRender();
    window.scrollTo(0, 0);
    var h1 = cv && cv.querySelector("h1");
    if(h1){ h1.setAttribute("tabindex", "-1"); try{ h1.focus({preventScroll:true}); }catch(e){} }
    return;
  }
  if(cv) cv.hidden = true;
  _p23Go.apply(this, arguments);
};
var _p23OpenFeature = openFeature;
openFeature = function(id, tab){
  if(id === "cal"){ go("cal"); return; }
  _p23OpenFeature.apply(this, arguments);
};

/* Route prompter hotkeys when viewing the 'script' tab inside #appView */
document.addEventListener("keydown", function(e){
  if(curView!== "music" || _curMusicTab!== "script" || scriptTabCur!== "sc-prompt") return;
  var tag = e.target && e.target.tagName;
  if(tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  var vp = document.getElementById("scPromptViewport");
  if(e.code === "Space"){ e.preventDefault(); scTogglePlay(); }
  else if(e.key === "ArrowDown"){ e.preventDefault(); if(vp) vp.scrollTop += 60; }
  else if(e.key === "ArrowUp"){ e.preventDefault(); if(vp) vp.scrollTop -= 60; }
  else if(e.key === "+" || e.key === "="){ e.preventDefault(); scSetSpeed(scState.prompter.speed + 10); scRenderPrompter(); }
  else if(e.key === "-"){ e.preventDefault(); scSetSpeed(scState.prompter.speed - 10); scRenderPrompter(); }
  else if(e.key === "r" || e.key === "R"){ e.preventDefault(); scResetScroll(); }
  else if(e.key === "Escape"){
    var sh = document.getElementById("scPromptShell");
    if(sh && sh.classList.contains("sc-full")) scToggleFull();
    else scStopPlay();
  }
});

/* JSON backup/restore integration (optional fields for backward compatibility) */
var _p23ExtraObj = extraObj;
extraObj = function(){
  var o = _p23ExtraObj.apply(this, arguments) || {};
  o.scriptData = scState;
  o.calDays = calState.days;
  return o;
};
var _p23RestoreExtraObj = restoreExtraObj;
restoreExtraObj = function(o){
  var n = _p23RestoreExtraObj.apply(this, arguments) || 0;
  if(o && typeof o === "object"){
    try{
      if(o.scriptData && typeof o.scriptData === "object"){
        if(o.scriptData.byDate && typeof o.scriptData.byDate === "object"){
          Object.keys(o.scriptData.byDate).forEach(function(d){
            if(Array.isArray(o.scriptData.byDate[d]) &&!(scState.byDate[d] && scState.byDate[d].length)){
              scState.byDate[d] = o.scriptData.byDate[d];
              n++;
            }
          });
        }
        if(Array.isArray(o.scriptData.templates)){
          o.scriptData.templates.forEach(function(t){
            if(t && t.id && t.name &&!scState.templates.some(function(x){ return x.id === t.id; })){
              scState.templates.push(t); n++;
            }
          });
        }
        scSaveState();
      }
      if(o.calDays && typeof o.calDays === "object"){
        Object.keys(o.calDays).forEach(function(d){
          if(/^\d{4}-\d{2}-\d{2}$/.test(d) && !calState.days[d]){
            var r = o.calDays[d];
            if(r && typeof r === "object"){
              calState.days[d] = { off:!!r.off, tag: String(r.tag || ""), note: String(r.note || "") };
              n++;
            }
          }
        });
        calSaveState();
      }
    }catch(e){}
  }
  return n;
};

/* Initial paint */
scRenderAll();
calRender();
try{ if(curView === "home") renderHome(); }catch(e){}
try{ if(viewFromHash() === "cal" && curView!== "cal") go("cal", true); }catch(e){}
