
/* 곡명 입력 시 iTunes Search API(키 불필요, 한국 스토어)에서 곡·가수 후보 표시 */
(function(){
  var input=document.getElementById("title"); if(!input) return;
  var box=document.createElement("div"); box.id="songFind"; input.insertAdjacentElement("afterend",box);
  var timer=0, seq=0;
  function search(q){
    var n=++seq, name="itunesCb"+n, sc=document.createElement("script"), timer2=0;
    function done(){ clearTimeout(timer2); try{ delete window[name]; }catch(_){ window[name]=undefined; } sc.remove(); }
    timer2=setTimeout(done,8000);
    window[name]=function(j){
      done(); if(n!==seq) return;
      box.textContent="";
      (j.results||[]).forEach(function(r){
        var b=document.createElement("button"); b.type="button"; b.textContent=r.trackName+" · "+r.artistName;
        b.onclick=function(){ input.value=r.trackName; document.getElementById("artist").value=r.artistName; seq++; box.textContent=""; };
        box.appendChild(b);
      });
    };
    sc.onerror=done;
    sc.src="https://itunes.apple.com/search?country=KR&media=music&entity=song&limit=6&term="+encodeURIComponent(q)+"&callback="+name;
    document.head.appendChild(sc);
  }
  input.addEventListener("input",function(){
    clearTimeout(timer); var q=input.value.trim(); seq++;
    if(q.length<2){ box.textContent=""; return; }
    timer=setTimeout(function(){ search(q); },400);
  });
  input.addEventListener("keydown",function(e){ if(e.key==="Escape"||e.key==="Enter"){ clearTimeout(timer); seq++; box.textContent=""; } });
  if(input.form) input.form.addEventListener("submit",function(){ clearTimeout(timer); seq++; box.textContent=""; });
})();
