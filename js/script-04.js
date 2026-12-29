(function(){
  var timer=0, dark="data-auto-ink", observer;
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
  function background(el){
    var chain=[],n=el;
    while(n&&n.nodeType===1){var c=rgba(getComputedStyle(n).backgroundColor);if(c){chain.push(c);if(c[3]>=.999)break;}n=n.parentElement;}
    var base=[255,255,255,1];for(var i=chain.length-1;i>=0;i--)base=over(chain[i],base);
    return base;
  }
  function scan(){
    timer=0;
    var nodes=new Set(),walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
    while(walk.nextNode()){
      var t=walk.currentNode,e=t.parentElement;
      if(e&&t.textContent.trim()&&!e.closest("script,style,svg,canvas,option,[aria-hidden=true]"))nodes.add(e);
    }
    document.querySelectorAll("input:not([type=hidden]),textarea,select").forEach(function(e){nodes.add(e);});
    nodes.forEach(function(e){
      e.removeAttribute(dark);
      if(!e.getClientRects().length)return;
      var cs=getComputedStyle(e),fg=rgba(cs.color);if(!fg||cs.visibility==="hidden")return;
      var bg=background(e),color=over(fg,bg);
      var large=parseFloat(cs.fontSize)>=24||(parseFloat(cs.fontSize)>=18.66&&Number(cs.fontWeight)>=700);
      if(contrast(color,bg)>=(large?3:4.5))return;
      e.setAttribute(dark,contrast([0,0,0],bg)>contrast([255,255,255],bg)?"dark":"light");
    });
  }
  function schedule(){if(!timer)timer=setTimeout(scan,120);}
  function start(){
    observer=new MutationObserver(function(records){
      if(records.some(function(r){return!r.target.closest||!r.target.closest("#seasonBg,#seasonMotion,svg");}))schedule();
    });
    observer.observe(document.body,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["class","hidden","open"]});
    new MutationObserver(schedule).observe(document.documentElement,{attributes:true,attributeFilter:["data-theme","data-scene-night","class"]});
    window.addEventListener("resize",schedule);schedule();
  }
  if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",start);else start();
})();
