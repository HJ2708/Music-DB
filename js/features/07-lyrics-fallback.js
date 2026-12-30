
(function(){
  // LRCLIB is queried first for fast responses. MusicBrainz is used as fallback only when LRCLIB returns no matches.
  var originalSearch=window.lrcSearchRaw, lastRequest=0, chain=Promise.resolve();
  function escapeQuery(s){return String(s).replace(/[\\"]/g,"\\$&");}
  function lookup(title,artist){
    var task=chain.then(async function(){
      var delay=Math.max(0,1100-(Date.now()-lastRequest));
      if(delay>0)await new Promise(function(resolve){setTimeout(resolve,delay);});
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
    try{
      var direct=await originalSearch(title,artist);
      if(direct&&direct.length) return direct;
    }catch(e){}
    var matches=await lookup(title,artist);
    if(matches.length){
      try{
        var found=await originalSearch(matches[0].title,matches[0].artist);
        if(found&&found.length) return found;
      }catch(e){}
    }
    return [];
  };
})();
