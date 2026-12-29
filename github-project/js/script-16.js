
(function(){
  const cfg="morningMusic.spotify.client", durations="morningMusic.spotify.durations";
  const redirect="http://127.0.0.1:8765/index.html";
  let token=null, expires=0, pending=null;
  const read=()=>{try{return JSON.parse(localStorage.getItem(durations)||"{}")}catch(e){return {}}};
  const key=(t,a)=>String(t).trim().toLowerCase()+"|"+String(a).trim().toLowerCase();
  function dialog(){
    let d=document.getElementById("spotifyDlg");
    if(d)return d;
    d=document.createElement("dialog"); d.id="spotifyDlg";
    d.innerHTML='<div class="dwrap"><div class="dhead"><h2>Spotify 곡 검색</h2><button type="button" id="spClose">닫기</button></div><label class="lnkin">Client ID<input id="spClient" type="text" placeholder="Spotify 앱의 Client ID"></label><p class="hint">Redirect URI에 '+redirect+' 등록 후 로그인하세요.</p><button type="button" id="spLogin">설정 저장·Spotify 연결</button><p id="spMsg" role="status"></p><label class="lnkin">곡명 검색<input id="spQuery" type="search"></label><button type="button" id="spSearch">검색</button><div id="spResults"></div><label class="lnkin">재생 시간 (분:초)<input id="spDuration" type="text" placeholder="3:25"></label><button type="button" id="spSave">선택 곡 시간 저장</button></div>';
    document.body.appendChild(d);
    d.querySelector("#spClose").onclick=()=>d.close();
    d.querySelector("#spLogin").onclick=login;
    d.querySelector("#spSearch").onclick=search;
    d.querySelector("#spQuery").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();search()}};
    d.querySelector("#spSave").onclick=saveDuration;
    return d;
  }
  const el=id=>document.getElementById(id);
  const msg=s=>{el("spMsg").textContent=s};
  const b64=a=>btoa(String.fromCharCode(...a)).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
  async function login(){
    const id=el("spClient").value.trim();
    if(!id){msg("Client ID를 입력하세요.");return}
    if(location.origin!=="http://127.0.0.1:8765"){msg("함께 제공된 실행 파일로 HTML을 여세요.");return}
    localStorage.setItem(cfg,id);
    const verifier=b64(crypto.getRandomValues(new Uint8Array(48)));
    const challenge=b64(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier))));
    const state=b64(crypto.getRandomValues(new Uint8Array(24)));
    sessionStorage.setItem("spAuth",JSON.stringify({verifier,state,id}));
    const p=new URLSearchParams({client_id:id,response_type:"code",redirect_uri:redirect,code_challenge_method:"S256",code_challenge:challenge,state});
    location.href="https://accounts.spotify.com/authorize?"+p;
  }
  async function callback(){
    const p=new URLSearchParams(location.search);
    if(!p.has("code")&&!p.has("error"))return;
    const saved=JSON.parse(sessionStorage.getItem("spAuth")||"null");
    sessionStorage.removeItem("spAuth");
    history.replaceState(null,"",location.pathname);
    dialog().showModal();
    if(!saved||p.get("state")!==saved.state||!p.get("code")){msg("연결이 취소되었거나 인증 요청이 만료되었습니다.");return}
    try{
      const r=await fetch("https://accounts.spotify.com/api/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"authorization_code",code:p.get("code"),redirect_uri:redirect,client_id:saved.id,code_verifier:saved.verifier})});
      const j=await r.json(); if(!r.ok||!j.access_token)throw Error("인증 실패");
      token=j.access_token; expires=Date.now()+j.expires_in*1000; msg("Spotify 연결 완료");
    }catch(e){msg("Spotify 연결 실패 · 다시 연결해 주세요.")}
  }
  window.spotifyCatalogSearch=async function(t,a){
    if(!token||Date.now()>expires)throw Error("Spotify 연결 필요");
    const q='track:"'+t+'"'+(a?' artist:"'+a+'"':"");
    const r=await fetch("https://api.spotify.com/v1/search?"+new URLSearchParams({q,type:"track",market:"KR",limit:"10"}),{headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(8000)});
    if(!r.ok)throw Error("Spotify HTTP "+r.status);
    const j=await r.json();
    return (j.tracks?.items||[]).map(x=>({title:x.name,artist:x.artists.map(y=>y.name).join(", "),album:x.album?.name,seconds:Math.round(x.duration_ms/1000),source:"Spotify"}));
  };
  let chosen=null;
  async function search(){
    if(!token||Date.now()>expires){msg("Spotify 연결이 필요합니다. 연결 버튼을 누르세요.");return}
    const q=el("spQuery").value.trim();if(!q)return;
    msg("검색 중…");el("spResults").replaceChildren();
    try{
      const r=await fetch("https://api.spotify.com/v1/search?"+new URLSearchParams({q,type:"track",market:"KR",limit:"10"}),{headers:{Authorization:"Bearer "+token}});
      if(!r.ok)throw Error("HTTP "+r.status);
      const j=await r.json();const tracks=j.tracks?.items||[];
      tracks.forEach(t=>{
        const b=document.createElement("button");b.type="button";
        const a=t.artists.map(x=>x.name).join(", ");const s=Math.round(t.duration_ms/1000);
        b.textContent=t.name+" · "+a+" · "+t.album.name+" · "+Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
        b.style.display="block";b.style.margin="5px 0";
        b.onclick=()=>{
          chosen={title:t.name,artist:a};el("spDuration").value=Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
          if(el("title"))el("title").value=t.name;
          if(el("artist"))el("artist").value=a;
          saveDuration();msg("곡명·가수·재생 시간을 등록했습니다.");
        };
        el("spResults").appendChild(b);
      });
      msg(tracks.length?"곡을 선택하세요.":"검색 결과 없음");
    }catch(e){msg("검색 실패 · "+e.message+" · 연결 상태와 앱 접근 조건을 확인하세요.")}
  }
  function saveDuration(){
    if(!chosen){msg("먼저 검색 결과에서 곡을 선택하세요.");return}
    const v=el("spDuration").value.trim(), m=v.match(/^(\d{1,3}):([0-5]\d)$/);
    if(!m){msg("3:25 형식으로 입력하세요.");return}
    const data=read();data[key(chosen.title,chosen.artist)]=Number(m[1])*60+Number(m[2]);
    localStorage.setItem(durations,JSON.stringify(data));
  }
  function open(){
    const d=dialog();el("spClient").value=localStorage.getItem(cfg)||"";
    el("spQuery").value=el("title")?.value||"";
    d.showModal();
  }
  const btn=document.createElement("button");btn.type="button";btn.textContent="Spotify 곡 검색·시간 등록";btn.onclick=open;
  const title=el("title");if(title)title.insertAdjacentElement("afterend",btn);
  const grad=el("sGrad");if(grad){const b=document.createElement("button");b.type="button";b.textContent="Spotify 설정";b.onclick=open;grad.closest(".setrow").insertAdjacentElement("afterend",b)}
  window.spotifyDurationFor=(t,a)=>read()[key(t,a)]||0;
  callback();
})();
