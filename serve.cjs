const http=require("http"),fs=require("fs"),path=require("path");
const cache=new Map();
async function json(url){
  const r=await fetch(url,{signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error("HTTP "+r.status);
  return r.json();
}
function clean(s){
  return String(s).replace(/<[^>]*>/g,"").replace(/&amp;/g,"&").replace(/&quot;/g,'"').replace(/&#39;|&#039;/g,"'").replace(/&nbsp;/g," ").trim();
}
async function tj(q){
  const u=new URL("https://www.tjmedia.com/song/accompaniment_search");
  u.search=new URLSearchParams({pageNo:"1",pageRowCnt:"50",strSotrGubun:"ASC",strSortType:"",nationType:"",strType:"1",searchTxt:q});
  const r=await fetch(u,{signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error("TJ HTTP "+r.status);
  const chunks=(await r.text()).split('<span class="num2">').slice(1);
  return chunks.flatMap(c=>{
    const no=c.match(/^\d+/)?.[0],t=c.match(/title3"[\s\S]*?<p[^>]*>\s*<span>([\s\S]*?)<\/span>\s*<\/p>\s*<\/div>/)?.[1];
    const a=c.match(/title4 singer"><p><span>([\s\S]*?)<\/span>/)?.[1];
    return no&&t&&a?[{title:clean(t),artist:clean(a),number:no,source:"TJ"}]:[];
  });
}
async function deezer(q){
  const j=await json("https://api.deezer.com/search?"+new URLSearchParams({q,limit:"10"}));
  if(j.error)throw Error(j.error.message||"Deezer 오류");
  return (j.data||[]).map(t=>({title:t.title,artist:t.artist?.name||"",album:t.album?.title||"",seconds:t.duration||0,source:"Deezer"}));
}
async function chart(){
  // Optional locally hosted Korea Music Chart API (Spring Boot).
  const base=process.env.KOREA_CHART_BASE||"http://127.0.0.1:8080";
  const all=await Promise.allSettled(["melon","genie","bugs","vibe"].map(p=>json(base+"/api/chart/"+p+"/realtime")));
  if(all.every(x=>x.status==="rejected"))throw Error("국내 차트 서버에 연결할 수 없습니다.");
  return all.flatMap(x=>x.status==="fulfilled"?(x.value.data||[]).map(t=>({title:t.song_name,artist:t.artist_name,album:t.album_name,source:"차트"})):[]);
}
http.createServer(async(req,res)=>{
  const u=new URL(req.url,"http://127.0.0.1:8765");
  if(u.pathname==="/"||u.pathname==="/index.html"){
    fs.readFile(path.join(__dirname,"index.html"),(e,b)=>{res.writeHead(e?500:200,{"Content-Type":"text/html; charset=utf-8"});res.end(e?"파일 읽기 실패":b)});return;
  }
  if(u.pathname==="/blocker.html"){
    fs.readFile(path.join(__dirname,"blocker.html"),(e,b)=>{res.writeHead(e?404:200,{"Content-Type":"text/html; charset=utf-8"});res.end(e?"Not found":b)});return;
  }
  const rootFiles={".gitattributes":"text/plain; charset=utf-8",".gitignore":"text/plain; charset=utf-8",".nojekyll":"text/plain; charset=utf-8","README.md":"text/markdown; charset=utf-8","package.json":"application/json; charset=utf-8","serve.cjs":"text/javascript; charset=utf-8","start.cmd":"text/plain; charset=utf-8"};
  let rootName="";try{rootName=decodeURIComponent(u.pathname.slice(1));}catch(e){}
  if(Object.prototype.hasOwnProperty.call(rootFiles,rootName)){
    fs.readFile(path.join(__dirname,rootName),(e,b)=>{res.writeHead(e?404:200,{"Content-Type":rootFiles[rootName]});res.end(e?"Not found":b)});return;
  }
  if(/^\/(css|js)\/(core|features|mac|vendor)\/[a-z0-9-]+\.(css|js)$/.test(u.pathname)){
    const file=path.join(__dirname,u.pathname.slice(1));
    fs.readFile(file,(e,b)=>{res.writeHead(e?404:200,{"Content-Type":u.pathname.endsWith(".css")?"text/css; charset=utf-8":"text/javascript; charset=utf-8"});res.end(e?"Not found":b)});return;
  }
  res.setHeader("Content-Type","application/json; charset=utf-8");
  try{
    const q=(u.searchParams.get("q")||"").trim().slice(0,120);
    if(!q)throw Error("검색어 필요");
    const k=u.pathname+"|"+q, old=cache.get(k);
    if(old&&Date.now()-old.at<300000){res.end(JSON.stringify(old.data));return}
    let data;
    if(u.pathname==="/api/tj")data=await tj(q);
    else if(u.pathname==="/api/deezer")data=await deezer(q);
    else if(u.pathname==="/api/chart")data=(await chart()).filter(t=>(t.title+" "+t.artist).toLowerCase().includes(q.toLowerCase()));
    else {res.writeHead(404);res.end("{}");return}
    if(cache.size>300)cache.clear();
    cache.set(k,{at:Date.now(),data});res.end(JSON.stringify(data));
  }catch(e){res.writeHead(503);res.end(JSON.stringify({error:e.message}));}
}).listen(8765,"127.0.0.1",()=>console.log("http://127.0.0.1:8765/index.html"));
