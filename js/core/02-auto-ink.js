(function(){
  var timer=0, idle=0, dark="data-auto-ink", observer;
  function rgba(s){
    var m=s.match(/^rgba?\(([^)]+)\)/);if(!m)return null;
    var a=m[1].split(/[, /]+/).map(Number);
    return a.length>=3?[a[0],a[1],a[2],a.length>3?a[3]:1]:null;
  }
  function over(top,base){
    var a=top[3];return [0,1,2].map(function(i){return top[i]*a+base[i]*(1-a);}).concat(1);
  }
  function lum(c){
    var v=c.slice(0,3).map(function(n){n/=255;return n<=.04045?n/12.92:Math.pow((n+.055)/1.055,2.4);});
    return.2126*v[0]+.7152*v[1]+.0722*v[2];
  }
  function contrast(a,b){var x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
  function background(el,cache){
    if(cache.has(el))return cache.get(el);
    var c=rgba(getComputedStyle(el).backgroundColor);
    var base=el.parentElement?background(el.parentElement,cache):[255,255,255,1];
    var res=(c&&c[3]>0)?(c[3]>=.999?c:over(c,base)):base;
    cache.set(el,res);
    return res;
  }
  function scan(){
    timer=0;idle=0;
    var bgCache=new WeakMap();
    var nodes=new Set(),walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    while(walk.nextNode()){
      var t=walk.currentNode,e=t.parentElement;
      if(e&&t.textContent.trim()&&!e.closest("script,style,svg,canvas,option,[aria-hidden=true]"))nodes.add(e);
    }
    document.querySelectorAll("input:not([type=hidden]),textarea,select").forEach(function(e){nodes.add(e);});
    var changes=[];
    nodes.forEach(function(e){
      var prev=e.getAttribute(dark);
      if(!e.getClientRects().length){if(prev!==null)changes.push([e,null]);return;}
      var cs=getComputedStyle(e),fg=rgba(cs.color);if(!fg||cs.visibility==="hidden")return;
      var bg=background(e,bgCache),color=over(fg,bg);
      var large=parseFloat(cs.fontSize)>=24||(parseFloat(cs.fontSize)>=18.66&&Number(cs.fontWeight)>=700);
      var next=contrast(color,bg)>=(large?3:4.5)?null:(contrast([0,0,0],bg)>contrast([255,255,255],bg)?"dark":"light");
      if(next!==prev)changes.push([e,next]);
    });
    for(var i=0;i<changes.length;i++){
      if(changes[i][1]===null)changes[i][0].removeAttribute(dark);
      else changes[i][0].setAttribute(dark,changes[i][1]);
    }
  }
  function runSoon(){
    timer=0;
    if(window.requestIdleCallback)idle=requestIdleCallback(scan,{timeout:1000});
    else scan();
  }
  function schedule(ms){
    if(timer)return;
    if(idle&&window.cancelIdleCallback){cancelIdleCallback(idle);idle=0;}
    timer=setTimeout(runSoon,typeof ms==="number"?ms:450);
  }
  function start(){
    observer=new MutationObserver(function(records){
      for(var i=0;i<records.length;i++){
        var r=records[i],t=r.target;
        if(t.closest&&t.closest("#seasonBg,#seasonMotion,svg,#macMenuClock,#macDockTip"))continue;
        schedule(450);
        return;
      }
    });
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:["hidden","open"]});
    new MutationObserver(function(){schedule(120);}).observe(document.documentElement,{attributes:true,attributeFilter:["data-theme","data-scene-night","class"]});
    window.addEventListener("resize",function(){schedule(250);});
    schedule(120);
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start);else start();
})();
