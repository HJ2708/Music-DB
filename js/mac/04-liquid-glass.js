
(function(){
  if(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  function bindSheen(el, getTarget, defX, defY){
    if(!el) return;
    var raf = 0;
    el.addEventListener("pointermove", function(e){
      if(e.pointerType === "touch") return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(function(){
        var target = getTarget? getTarget(el) : el;
        if(!target) return;
        var r = target.getBoundingClientRect();
        if(!r.width || !r.height) return;
        var mx = Math.max(0, Math.min(100, ((e.clientX - r.left) / r.width) * 100));
        var my = Math.max(0, Math.min(100, ((e.clientY - r.top) / r.height) * 100));
        target.style.setProperty("--lg-mx", mx.toFixed(1) + "%");
        target.style.setProperty("--lg-my", my.toFixed(1) + "%");
      });
    });
    el.addEventListener("pointerleave", function(){
      cancelAnimationFrame(raf);
      var target = getTarget? getTarget(el) : el;
      if(!target) return;
      target.style.setProperty("--lg-mx", defX);
      target.style.setProperty("--lg-my", defY);
    });
  }
  bindSheen(document.getElementById("macAppDock"), null, "50%", "0%");
  ["homeSummary","homeStat","homeStorageBreak","homeNotice"].forEach(function(id){
    bindSheen(document.getElementById(id), function(el){
      return (id==="homeNotice" || id==="homeStorageBreak")? (el.firstElementChild || el) : el;
    }, "20%", "0%");
  });
  document.querySelectorAll("main.mac-win .mac-win-bar").forEach(function(bar){
    bindSheen(bar, null, "50%", "0%");
  });
})();
document.documentElement.classList.add("mac-ready");
