
(function(){
  // Keep historical duty records while removing the remaining navigation.
  function removeDutyLinks(root){
    function remove(el){if(el.textContent.trim()==="당번표") el.remove();}
    if(root.nodeType===1 && root.matches("button,a,summary")) remove(root);
    if(root.querySelectorAll) root.querySelectorAll("button,a,summary").forEach(remove);
  }
  removeDutyLinks(document);
  new MutationObserver(function(records){
    records.forEach(function(r){r.addedNodes.forEach(removeDutyLinks);});
  }).observe(document.body,{childList:true,subtree:true});
  // MusicBrainz supplies recording metadata. LRCLIB supplies the lyrics.
  var originalSearch=window.lrcSearchRaw, lastRequest=0, chain=Promise.resolve();
  function escapeQuery(s){return String(s).replace(/[\\"]/g,"\\$&");}
  function lookup(title,artist){
    var task=chain.then(async function(){
      var delay=Math.max(0,1100-(Date.now()-lastRequest));
      await new Promise(function(resolve){setTimeout(resolve,delay);});
      lastRequest=Date.now();
      var q='recording:"'+escapeQuery(title)+'"'+(artist?' AND artist:"'+escapeQuery(artist)+'"':'');
      var ctrl=new AbortController(), timer=setTimeout(function(){ctrl.abort();},6000);
      try{
        var r=await fetch("https://musicbrainz.org/ws/2/recording/?fmt=json&limit=5&query="+encodeURIComponent(q),{signal:ctrl.signal});
        if(!r.ok) return [];
        var j=await r.json();
        return (j.recordings||[]).filter(function(x){return x.score>=95 && lrcCleanText(x.title)===lrcCleanText(title);}).map(function(x){
          return {title:x.title,artist:(x["artist-credit"]||[]).map(function(a){return a.name||(a.artist||{}).name||"";}).join("")};
        }).filter(function(x){return x.artist && (!artist || lrcCleanText(x.artist)===lrcCleanText(artist));});
      }catch(e){return [];}finally{clearTimeout(timer);}
    });
    chain=task.catch(function(){return [];});
    return task;
  }
  if(typeof originalSearch==="function") window.lrcSearchRaw=async function(title,artist){
    var matches=await lookup(title,artist);
    if(matches.length){
      try{
        var found=await originalSearch(matches[0].title,matches[0].artist);
        if(found.length) return found;
      }catch(e){}
    }
    try{return await originalSearch(title,artist);}catch(e){return [];}
  };
})();
