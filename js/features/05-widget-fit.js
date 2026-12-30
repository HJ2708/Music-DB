
(function(){
  var home = document.getElementById("homeView"), queued = false;
  if(!home) return;
  function over(el){ return el.scrollHeight > el.clientHeight + 1; }
  function fit(el){
    el.classList.remove("is-tight","is-scroll");
    var kids = [].slice.call(el.children);
    kids.forEach(function(c){ c.style.zoom = ""; });
    if(!el.clientHeight || !over(el)) return;
    el.classList.add("is-tight");                 /* 1) 설명 문구 숨김 */
    for(var z = .95; over(el) && z >= .8; z -= .05){   /* 2) 최대 80%까지 축소 */
      kids.forEach(function(c){ c.style.zoom = z; });
    }
    if(over(el)) el.classList.add("is-scroll");   /* 3) 그래도 넘치면 스크롤바 표시 */
  }
  function run(){
    queued = false;
    home.querySelectorAll("#homeStat, #homeStorageBreak .storagecard, #homeTimetable").forEach(fit);
  }
  function later(){ if(!queued){ queued = true; requestAnimationFrame(run); } }
  new MutationObserver(later).observe(home, {childList:true, subtree:true, characterData:true, attributes:true, attributeFilter:["hidden","data-whidden"]});
  if(window.ResizeObserver){
    var ro = new ResizeObserver(later);
    ["homeStat","homeStorageBreak","homeTimetable"].forEach(function(id){ var el = document.getElementById(id); if(el) ro.observe(el); });
    setTimeout(function(){ var t = document.getElementById("homeTimetable"); if(t) ro.observe(t); later(); }, 300);
  }
  window.addEventListener("resize", later);
  later();
})();
