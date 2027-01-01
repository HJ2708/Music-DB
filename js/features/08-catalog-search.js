
(function(){
  const isLocal=location.origin==="http://127.0.0.1:8765";
  const norm=s=>String(s||"").toLowerCase().replace(/[^a-z0-9가-힣]/g,"");
  async function local(type,q){
    if(!isLocal)throw Error("로컬 서버(start.cmd) 전용 기능입니다.");
    const r=await fetch("/api/"+type+"?q="+encodeURIComponent(q));
    const j=await r.json();if(!r.ok)throw Error(j.error||"조회 실패");return j;
  }
  async function brain(t,a){
    const q='recording:"'+t.replace(/["\\]/g," ")+'"'+(a?' AND artist:"'+a.replace(/["\\]/g," ")+'"':"");
    const ctrl=new AbortController(), timer=setTimeout(()=>ctrl.abort(),8000);
    try{
      const r=await fetch("https://musicbrainz.org/ws/2/recording/?"+new URLSearchParams({query:q,fmt:"json",limit:"8"}),{signal:ctrl.signal});
      if(!r.ok)throw Error("MusicBrainz HTTP "+r.status);
      const j=await r.json();
      return (j.recordings||[]).map(x=>({title:x.title,artist:(x["artist-credit"]||[]).map(y=>y.name||y.artist?.name||"").join(""),seconds:Math.round((x.length||0)/1000),source:"MusicBrainz"}));
    }finally{clearTimeout(timer);}
  }
  function itunesJsonp(term){
    return new Promise((resolve,reject)=>{
      const cb="__catItunes_"+Date.now()+"_"+Math.floor(Math.random()*1e6);
      const sc=document.createElement("script");
      let done=false;
      const cleanup=()=>{try{delete window[cb];}catch(_){window[cb]=undefined;}sc.remove();};
      const timer=setTimeout(()=>{if(done)return;done=true;cleanup();reject(Error("카탈로그 응답 시간 초과"));},8000);
      window[cb]=data=>{if(done)return;done=true;clearTimeout(timer);cleanup();resolve(data);};
      sc.onerror=()=>{if(done)return;done=true;clearTimeout(timer);cleanup();reject(Error("카탈로그 연결 실패"));};
      sc.src="https://itunes.apple.com/search?"+new URLSearchParams({term,entity:"song",country:"KR",limit:"20",callback:cb});
      document.head.appendChild(sc);
    });
  }
  async function spotify(t,a){
    const q=[t,a].filter(Boolean).join(" ");
    const j=await itunesJsonp(q);
    return (j.results||[]).map(x=>({title:x.trackName,artist:x.artistName,album:x.collectionName,seconds:Math.round((x.trackTimeMillis||0)/1000),source:"음원 카탈로그"}));
  }
  const d=document.createElement("dialog");d.id="catalogDlg";
  d.innerHTML='<div class="dwrap"><div class="dhead"><h2>곡·가사 통합 검색</h2><button type="button" id="catClose">닫기</button></div><label class="lnkin">곡명<input id="catTitle" type="text"></label><label class="lnkin">아티스트<input id="catArtist" type="text"></label><button type="button" id="catTJ"'+(isLocal?'':' hidden title="로컬 서버(start.cmd)에서만 사용 가능"')+'>TJ 교정 후보</button> <button type="button" id="catMeta">곡과 가사 찾기</button><p id="catMsg" role="status"></p><div id="catList"></div><button type="button" id="catLyrics" disabled>가사 후보 직접 고르기</button></div>';
  document.body.appendChild(d);
  const el=id=>document.getElementById(id), message=s=>el("catMsg").textContent=s;
  function show(rows){
    const box=el("catList");box.replaceChildren();
    rows.forEach(x=>{
      const b=document.createElement("button");b.type="button";b.style.display="block";b.style.margin="5px 0";
      const sec=x.seconds||0;
      b.textContent=[x.source,x.title,x.artist,x.album,sec?Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0"):"",x.number?"#"+x.number:""].filter(Boolean).join(" · ");
      b.onclick=()=>{
        el("catTitle").value=x.title;el("catArtist").value=x.artist;
        el("catLyrics").disabled=false;
        if(el("title"))el("title").value=x.title;
        if(el("artist"))el("artist").value=x.artist;
        message("곡 선택 완료 · 가사도 자동으로 찾는 중…");
        if(typeof lrcAutoCheck==="function") lrcAutoCheck(x.title,x.artist,{notify:false}).then(r=>{ if(r) message(r.status==="found"?"곡 선택 완료 · 가사 자동 저장 완료":"곡 선택 완료 · 가사 후보를 확인 목록에 저장"); });
        if(x.source==="TJ")el("catMeta").click();
      };
      box.appendChild(b);
    });
  }
  function input(){return [el("catTitle").value.trim(),el("catArtist").value.trim()]}
  function matches(rows,t,a){
    return rows.filter(x=>x.title&&x.artist&&norm(x.title)===norm(t)&&(!a||norm(x.artist)===norm(a)));
  }
  el("catTJ").onclick=async()=>{
    const [t]=input();if(!t)return;
    if(!isLocal){message("TJ 교정 후보는 로컬 서버(start.cmd)에서만 지원됩니다. ‘곡 정보 조회’를 이용해 주세요.");return;}
    message("TJ 교정 후보 조회 중…");el("catList").replaceChildren();
    try{const rows=await local("tj",t);show(rows);message(rows.length?"제목과 가수를 확인해 선택하세요.":"TJ 결과 없음");}
    catch(e){message("TJ 조회 실패 · "+e.message)}
  };
  el("catMeta").onclick=async()=>{
    const [t,a]=input();if(!t)return;
    el("catList").replaceChildren();message("곡 정보 조회 중…");
    let rows=[], errors=[];
    try{rows=await spotify(t,a);}catch(e){errors.push("곡 카탈로그 조회 실패")}
    let exact=matches(rows,t,a);
    if(!exact.length){
      message("MusicBrainz 조회 중…");
      try{rows=await brain(t,a);exact=matches(rows,t,a);}catch(e){errors.push("MusicBrainz 조회 실패")}
    }
    if(!exact.length && isLocal){
      message("국내 차트 조회 중…");
      try{rows=await local("chart",t);exact=matches(rows,t,a);}catch(e){errors.push("국내 차트 서버 미연결")}
    }
    show(exact.length?exact:rows);
    message(exact.length?"일치 후보를 선택하세요.":rows.length?"정확히 일치하지 않는 후보입니다. 확인 후 선택하세요.":("검색 결과 없음"+(errors.length?" · "+errors.join(" · "):"")));
  };
  el("catLyrics").onclick=()=>{
    const [t,a]=input();if(!t)return;
    if(typeof lrcOpenPickDlg==="function"){d.close();lrcOpenPickDlg(t,a);}
    else if(typeof openLyricsEditor==="function"){d.close();openLyricsEditor(t,a);}
  };
  el("catClose").onclick=()=>d.close();
  window.openCatalogSearch=()=>{el("catTitle").value=el("title")?.value||"";el("catArtist").value=el("artist")?.value||"";el("catLyrics").disabled=true;el("catList").replaceChildren();message("");d.showModal();if(el("catTitle").value){if(isLocal)el("catTJ").click();else el("catMeta").click();}};
})();
