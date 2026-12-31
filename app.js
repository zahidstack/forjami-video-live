"use strict";
const $ = id => document.getElementById(id);
const player = $("player"), canvas = $("program"), ctx = canvas.getContext("2d");
const state = { tracks: [], idx: -1, loop: "all", format: "16:9",
                logo: null, actx: null, gain: null, streamDest: null,
                thumbImg: null, thumbCanvas: null, waitingOn: false, keepLive: false, serverLiveOn: false };
window.videoLive = state; // test/debug handle (session only)

/* ---------- playlist ---------- */
function fmt(s){ if(!isFinite(s)||s<0)s=0; s=Math.floor(s);
  return String(Math.floor(s/60)).padStart(2,"0")+":"+String(s%60).padStart(2,"0"); }
function renderList(){
  const ul = $("playlist"); ul.innerHTML = "";
  state.tracks.forEach((t,i)=>{
    const li = document.createElement("li");
    if (i===state.idx) li.className = "active";
    const name = document.createElement("span"); name.className="name";
    name.textContent = (i===state.idx ? "▶ " : "") + (i+1) + ". " + t.name;
    const del = document.createElement("button"); del.className="del"; del.textContent="🗑️";
    del.title = "Delete";
    del.onclick = e => { e.stopPropagation(); removeTrack(i); };
    li.append(name, del);
    li.onclick = () => loadTrack(i, true);
    ul.appendChild(li);
  });
  $("emptyHint").style.display = state.tracks.length ? "none" : "grid";
  $("nowPlaying").textContent = state.idx >= 0 && state.tracks[state.idx]
    ? "Now: " + state.tracks[state.idx].name : "No video yet";
}
function addFiles(files){
  const vids = [...files].filter(f => f.type.startsWith("video/") || /\.(mp4|webm|mov|mkv|m4v)$/i.test(f.name));
  vids.forEach(f => state.tracks.push({ name: f.name, url: URL.createObjectURL(f), file: f }));
  if (state.idx < 0 && state.tracks.length) loadTrack(0, false);
  renderList();
}
function removeTrack(i){
  const [t] = state.tracks.splice(i,1);
  if (t) URL.revokeObjectURL(t.url);
  if (!state.tracks.length){ state.idx=-1; player.pause(); player.removeAttribute("src"); player.load(); }
  else if (i === state.idx) loadTrack(Math.min(i, state.tracks.length-1), !player.paused);
  else if (i < state.idx) state.idx--;
  renderList();
}
function loadTrack(i, autoplay){
  if (i < 0 || i >= state.tracks.length) return;
  state.idx = i;
  player.src = state.tracks[i].url;
  player.load();
  if (autoplay) play();
  renderList();
}
$("addBtn").onclick = $("emptyAdd").onclick = () => $("videoFile").click();
$("videoFile").onchange = e => { addFiles(e.target.files); e.target.value=""; };
$("clearBtn").onclick = () => {
  state.tracks.forEach(t => URL.revokeObjectURL(t.url));
  state.tracks = []; state.idx = -1;
  player.pause(); player.removeAttribute("src"); player.load(); renderList();
};

/* ---------- audio graph: player -> gain -> speakers + program stream ---------- */
function ensureAudio(){
  if (state.actx) { if (state.actx.state==="suspended") state.actx.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return;
  state.actx = new AC();
  const src = state.actx.createMediaElementSource(player);
  state.gain = state.actx.createGain();
  state.gain.gain.value = $("volume").value/100;
  state.streamDest = state.actx.createMediaStreamDestination();
  src.connect(state.gain);
  state.gain.connect(state.actx.destination);
  state.gain.connect(state.streamDest);
}
async function play(){
  if (state.idx < 0) { $("videoFile").click(); return; }
  ensureAudio();
  try { await player.play(); } catch(e){}
  paintPlay();
}
function paintPlay(){ $("playBtn").textContent = player.paused ? "▶️ Play" : "⏸️ Pause"; }
$("playBtn").onclick = () => player.paused ? play() : (player.pause(), paintPlay());
$("nextBtn").onclick = () => { if (state.tracks.length) loadTrack((state.idx+1)%state.tracks.length, true); };
$("prevBtn").onclick = () => { if (state.tracks.length) loadTrack((state.idx-1+state.tracks.length)%state.tracks.length, true); };
$("volume").oninput = e => { if (state.gain) state.gain.gain.value = e.target.value/100; player.volume = 1; };
$("seek").oninput = e => { if (isFinite(player.duration)) player.currentTime = player.duration * e.target.value/1000; };
player.addEventListener("timeupdate", () => {
  $("timeLabel").textContent = fmt(player.currentTime) + " / " + fmt(player.duration);
  if (isFinite(player.duration) && player.duration)
    $("seek").value = Math.round(player.currentTime/player.duration*1000);
});
player.addEventListener("play", paintPlay);
player.addEventListener("pause", paintPlay);
player.addEventListener("ended", () => {
  if (state.loop === "one") { player.currentTime = 0; play(); }
  else if (state.loop === "all" && state.tracks.length) loadTrack((state.idx+1)%state.tracks.length, true);
  else paintPlay();
});
$("loopBtn").onclick = () => {
  state.loop = state.loop==="all" ? "one" : state.loop==="one" ? "off" : "all";
  $("loopBtn").textContent = "🔁 Loop: " + (state.loop==="all"?"All":state.loop==="one"?"One":"Off");
  if(typeof keepSummary==="function") keepSummary();
};
function setFormat(f){
  state.format = f;
  const land = f==="16:9";
  canvas.width = land?1280:720; canvas.height = land?720:1280;
  canvas.classList.toggle("portrait", !land);
  $("fmtLand").classList.toggle("on", land);
  $("fmtVert").classList.toggle("on", !land);
  const pv=$("thumbPreview");
  pv.width=land?1280:720; pv.height=land?720:1280;
  pv.classList.toggle("portrait", !land);
  $("thumbSize").textContent = land?"(1280×720)":"(720×1280)";
  renderThumb();
}
$("fmtLand").onclick=()=>setFormat("16:9");
$("fmtVert").onclick=()=>setFormat("9:16");

/* ---------- logo + ticker ---------- */
$("logoBtn").onclick = () => $("logoFile").click();
$("logoFile").onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  const img = new Image();
  img.onload = () => { state.logo = img; $("logoRemove").classList.remove("hidden"); };
  img.src = URL.createObjectURL(f); e.target.value="";
};
$("logoRemove").onclick = () => { state.logo = null; $("logoRemove").classList.add("hidden"); };

/* ---------- compose program ---------- */
let tickerX = null;
function draw(){
  const W = canvas.width, H = canvas.height;
  ctx.fillStyle = "#000"; ctx.fillRect(0,0,W,H);
  if (state.waitingOn && state.thumbCanvas) { // waiting screen replaces program
    const tw=state.thumbCanvas.width, th=state.thumbCanvas.height;
    const sc = Math.max(W/tw, H/th), w = tw*sc, h = th*sc;
    ctx.drawImage(state.thumbCanvas, (W-w)/2, (H-h)/2, w, h);
    requestAnimationFrame(draw); return;
  }
  if (player.readyState >= 2 && player.videoWidth) {
    const scale = Math.max(W/player.videoWidth, H/player.videoHeight);
    const w = player.videoWidth*scale, h = player.videoHeight*scale;
    ctx.drawImage(player, (W-w)/2, (H-h)/2, w, h);
  }
  if (state.logo) {
    const w = +$("logoSize").value * (W/1280), h = w * state.logo.height/state.logo.width;
    const pos = $("logoPos").value, m = 24*(W/1280);
    const x = pos.includes("l") ? m : W-w-m;
    const y = pos.startsWith("t") ? m : H-h-m-((tickerText())?64*(H/720):0);
    ctx.drawImage(state.logo, x, y, w, h);
  }
  const text = tickerText();
  if (text) {
    const bh = 56*(H/720);
    ctx.fillStyle = "#c8102e"; ctx.fillRect(0, H-bh, W, bh);
    ctx.fillStyle = "#fff"; ctx.font = `700 ${30*(H/720)}px system-ui,sans-serif`;
    ctx.textBaseline = "middle";
    const tw = ctx.measureText(text).width;
    if (tickerX === null || tickerX < -tw) tickerX = W;
    ctx.fillText(text, tickerX, H-bh/2);
    tickerX -= 3*(W/1280);
  } else tickerX = null;
  requestAnimationFrame(draw);
}
function tickerText(){ return $("tickerText").value.trim(); }
requestAnimationFrame(draw);


/* ---------- HD thumbnail (1280x720) + waiting screen ----------
   Session only, nothing saved. Same pattern as Live Studio. */
function thumbDims(){ return state.format==="16:9" ? [1280,720] : [720,1280]; }
function renderThumb(){
  const [TW,TH]=thumbDims();
  if (!state.thumbCanvas) state.thumbCanvas=document.createElement("canvas");
  state.thumbCanvas.width=TW; state.thumbCanvas.height=TH;
  const x=state.thumbCanvas.getContext("2d");
  x.imageSmoothingEnabled=true; x.imageSmoothingQuality="high";
  if (state.thumbImg){
    const iw=state.thumbImg.naturalWidth||state.thumbImg.width, ih=state.thumbImg.naturalHeight||state.thumbImg.height;
    const r=Math.max(TW/iw,TH/ih), w=iw*r, h=ih*r;
    x.drawImage(state.thumbImg,(TW-w)/2,(TH-h)/2,w,h);
  } else {
    const g=x.createLinearGradient(0,0,TW,TH);
    g.addColorStop(0,"#16203c"); g.addColorStop(1,"#05070d");
    x.fillStyle=g; x.fillRect(0,0,TW,TH);
  }
  const title=($("thumbTitle").value||"").trim();
  if (title){
    const u=TW/1280, baseY=TH-100*u;
    const g=x.createLinearGradient(0,TH-290*u,0,TH);
    g.addColorStop(0,"rgba(0,0,0,0)"); g.addColorStop(1,"rgba(0,0,0,.88)");
    x.fillStyle=g; x.fillRect(0,TH-290*u,TW,290*u);
    x.fillStyle="#ffb020"; x.fillRect(48*u,baseY-60*u,12*u,110*u);
    x.fillStyle="#fff"; x.textBaseline="alphabetic";
    let fs=76*u;
    const wrap=()=>{ x.font="800 "+fs+"px system-ui,sans-serif";
      const words=title.split(/\s+/), lines=[]; let line="";
      for(const w of words){
        if(x.measureText(line+" "+w).width>TW-160*u && line){lines.push(line);line=w;}
        else line=line?line+" "+w:w;
      }
      if(line)lines.push(line); return lines; };
    let lines=wrap();
    while(lines.length>2 && fs>40*u){fs-=8*u;lines=wrap();}
    lines.slice(0,2).forEach((ln,i)=>
      x.fillText(ln,84*u,baseY+(i-(lines.length-1)/2)*(fs+10*u)));
  }
  const pv=$("thumbPreview");
  if(pv){ if(pv.width!==TW){pv.width=TW;pv.height=TH;}
    pv.getContext("2d").drawImage(state.thumbCanvas,0,0); }
  return state.thumbCanvas;
}
function thumbUI(){
  const has=!!state.thumbImg;
  $("thumbAddBtn").classList.toggle("hidden",has);
  $("thumbChangeBtn").classList.toggle("hidden",!has);
  $("thumbDeleteBtn").classList.toggle("hidden",!has);
  $("thumbState").textContent=has?"Thumbnail image set ✅ Change it, or delete it any time.":"No thumbnail image yet.";
}
$("thumbAddBtn").onclick=()=>$("thumbFile").click();
$("thumbChangeBtn").onclick=()=>$("thumbFile").click();
$("thumbDeleteBtn").onclick=()=>{
  state.thumbImg=null; $("thumbTitle").value="";
  if(state.waitingOn){ state.waitingOn=false;
    $("waitingBtn").textContent="⏳ Show in live (waiting screen): Off";
    $("waitingBtn").classList.remove("on"); }
  renderThumb(); thumbUI();
  $("thumbNote").textContent="Thumbnail deleted 🗑️ Add a new one any time.";
};
$("thumbFile").addEventListener("change", e => {
  const file = e.target.files && e.target.files[0]; if (!file) return;
  const img = new Image();
  img.onload = () => { state.thumbImg = img; renderThumb(); thumbUI();
    $("thumbNote").textContent = "Image set ✅ Turn ON waiting screen, or HD Download for YouTube."; };
  img.src = URL.createObjectURL(file); e.target.value = "";
});
$("thumbCaptureBtn").onclick = () => {
  const c=document.createElement("canvas"); c.width=canvas.width; c.height=canvas.height;
  c.getContext("2d").drawImage(canvas,0,0);
  state.thumbImg=c; renderThumb(); thumbUI();
  $("thumbNote").textContent = "Frame captured 📸 Turn ON waiting screen, or HD Download.";
};
$("thumbTitle").addEventListener("input", renderThumb);
$("thumbDlBtn").onclick = () => {
  renderThumb().toBlob(blob => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    const [dw,dh]=thumbDims(); a.download = "forjami-thumbnail-"+dw+"x"+dh+".jpg"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    $("thumbNote").textContent = "HD image downloaded ✅ Upload it on YouTube/Facebook.";
  }, "image/jpeg", 0.92);
};
$("waitingBtn").onclick = e => {
  renderThumb();
  state.waitingOn = !state.waitingOn;
  e.currentTarget.textContent = "⏳ Show in live (waiting screen): " + (state.waitingOn ? "On" : "Off");
  e.currentTarget.classList.toggle("on", state.waitingOn);
  $("thumbNote").textContent = state.waitingOn
    ? "Viewers see this image in the live ✅ Press again to start the video."
    : "Waiting screen off — video is showing.";
  if (!state.waitingOn && state.idx >= 0 && player.paused) play(); // roll video after waiting
};
renderThumb(); thumbUI();
/* Send thumbnail direct to YouTube (Advanced, optional): own OAuth
   Client ID + Google Identity Services, session only, thumbnails.set. */
const DEFAULT_YT_CLIENT_ID="520663570666-92m8n0dicrhhhvmsvs5rk06ov65dke8d.apps.googleusercontent.com"; /* public identifier, owner setup */
const ytThumb = { token:null, client:null };
function ytNote(m){ const n=$("ytThumbNote"); if(n) n.textContent=m; }
function ytVideoIdFrom(v){ v=(v||"").trim();
  const m=v.match(/(?:v=|youtu\.be\/|live\/|shorts\/)([\w-]{6,})/);
  return m?m[1]:(/^[\w-]{6,}$/.test(v)?v:""); }
function loadGis(){ return new Promise((res,rej)=>{
  if (window.google && google.accounts && google.accounts.oauth2) return res();
  const sc=document.createElement("script");
  sc.src="https://accounts.google.com/gsi/client"; sc.async=true;
  sc.onload=()=>res(); sc.onerror=()=>rej(new Error("gis"));
  document.head.appendChild(sc); }); }
async function ytApi(path){
  const r=await fetch("https://www.googleapis.com/youtube/v3/"+path,
    {headers:{Authorization:"Bearer "+ytThumb.token}});
  const j=await r.json().catch(()=>({}));
  if(!r.ok) throw new Error((j.error&&j.error.message)||("HTTP "+r.status));
  return j;
}
async function ytListBroadcasts(){
  const sel=$("ytBroadcastSel"); sel.innerHTML=""; let items=[];
  for(const st of ["active","upcoming"]){
    try{ const j=await ytApi("liveBroadcasts?part=id,snippet,status&mine=true&broadcastStatus="+st+"&maxResults=20");
      items=items.concat((j.items||[]).map(b=>({id:b.id,
        title:(b.snippet&&b.snippet.title)||b.id,
        state:(b.status&&b.status.lifeCycleStatus)||st})));
    }catch(e){ if(st==="active") throw e; }
  }
  if(!items.length){
    sel.innerHTML='<option value="">No live found — start/schedule a live, or paste link below</option>';
    ytNote("Connected ✅ No active/upcoming live found. Paste the live link below, or start the live first.");
    return;
  }
  items.forEach(b=>{ const o=document.createElement("option");
    o.value=b.id; o.textContent="🔴 "+b.title+" ("+b.state+")"; sel.appendChild(o); });
  ytNote("Connected ✅ Pick your live, then press Set thumbnail on YouTube.");
}
const _co=$("copyOriginBtn"); if(_co) _co.onclick=()=>{navigator.clipboard&&navigator.clipboard.writeText("https://forjamilive.bbroot.com"); _co.textContent="✅ Copied";};
$("ytConnectBtn").onclick = async () => {
  const cid=($("ytClientId").value||"").trim()||DEFAULT_YT_CLIENT_ID;
  ytNote("Opening Google login…");
  try{
    await loadGis();
    ytThumb.client=google.accounts.oauth2.initTokenClient({
      client_id:cid, scope:"https://www.googleapis.com/auth/youtube.force-ssl",
      callback:async resp=>{
        if(resp.error){ ytNote("Login failed: "+resp.error+" — this Google account may not be a test user yet."); return; }
        ytThumb.token=resp.access_token;
        $("ytConnectBtn").textContent="✅ YouTube connected";
        try{ await ytListBroadcasts(); }
        catch(e){ ytNote("Connected, but live list failed: "+e.message); }
      },
      error_callback:err=>ytNote("Login closed/blocked: "+((err&&err.type)||"try again")+". Allow popups for this site.")
    });
    ytThumb.client.requestAccessToken({prompt:""});
  }catch(e){ ytNote("Google login could not load — check internet, try again."); }
};
$("ytThumbSendBtn").onclick = () => {
  if(!ytThumb.token){ ytNote("Press Connect YouTube first."); return; }
  const vid=ytVideoIdFrom($("ytThumbVideo").value)||$("ytBroadcastSel").value;
  if(!vid){ ytNote("Pick your live above, or paste the live link."); return; }
  ytNote("Sending HD thumbnail to YouTube…");
  renderThumb().toBlob(async blob=>{
    try{
      const r=await fetch("https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId="+
        encodeURIComponent(vid)+"&uploadType=media",
        {method:"POST",headers:{Authorization:"Bearer "+ytThumb.token,
          "Content-Type":"image/jpeg"},body:blob});
      const j=await r.json().catch(()=>({}));
      if(!r.ok) throw new Error((j.error&&j.error.message)||("HTTP "+r.status));
      ytNote("Thumbnail set on YouTube ✅ It may take a minute to show everywhere.");
    }catch(e){
      ytNote("Send failed: "+e.message+" — channel may need thumbnail permission; HD Download still works.");
    }
  },"image/jpeg",0.92);
};


/* ---------- Live title + description ----------
   Stream key cannot set title. Copy + paste in YouTube Studio /
   Facebook, or Advanced OAuth sets it via liveBroadcasts.update. */
function titleNote(m){ const n=$("titleNote"); if(n) n.textContent=m; }
async function copyLiveText(id,label){
  const el=$(id); if(!el) return;
  const v=(el.value||"").trim();
  if(!v){ titleNote("Write the "+label.toLowerCase()+" first."); el.focus(); return; }
  try{ await navigator.clipboard.writeText(v); }
  catch(e){ el.select(); try{ document.execCommand("copy"); }catch(_){} }
  titleNote(label+" copied ✅ Paste it in YouTube Studio / Facebook.");
}
if($("copyTitleBtn")) $("copyTitleBtn").onclick=()=>copyLiveText("liveTitle","Title");
if($("copyDescBtn")) $("copyDescBtn").onclick=()=>copyLiveText("liveDesc","Description");
if($("ytTitleSendBtn")) $("ytTitleSendBtn").onclick=async()=>{
  if(!ytThumb.token){ ytNote("Press Connect YouTube first."); return; }
  const title=(($("liveTitle")||{}).value||"").trim();
  if(!title){ ytNote("Write the live title in the 🔴 Live tab first."); return; }
  const vid=ytVideoIdFrom($("ytThumbVideo").value)||$("ytBroadcastSel").value;
  if(!vid){ ytNote("Pick your live above, or paste the live link."); return; }
  ytNote("Setting title + description on YouTube…");
  try{
    const cur=await ytApi("liveBroadcasts?part=snippet&id="+encodeURIComponent(vid));
    const b=(cur.items||[])[0];
    if(!b) throw new Error("live not found on this channel");
    const sn=b.snippet||{};
    const snippet={ title:title, description:(($("liveDesc")||{}).value||"").trim() };
    if(sn.scheduledStartTime) snippet.scheduledStartTime=sn.scheduledStartTime;
    if(sn.scheduledEndTime) snippet.scheduledEndTime=sn.scheduledEndTime;
    const r=await fetch("https://www.googleapis.com/youtube/v3/liveBroadcasts?part=snippet",
      { method:"PUT",
        headers:{ Authorization:"Bearer "+ytThumb.token, "Content-Type":"application/json" },
        body:JSON.stringify({ id:vid, snippet:snippet }) });
    const j=await r.json().catch(()=>({}));
    if(!r.ok) throw new Error((j.error&&j.error.message)||("HTTP "+r.status));
    ytNote("Title + description set on YouTube ✅");
    titleNote("Title set on YouTube ✅");
  }catch(e){
    ytNote("Title send failed: "+e.message+" — copy + paste in YouTube Studio still works.");
  }
};

/* ---------- LIVE via existing relay (same protocol as Live Studio) ---------- */
/* Relay failover: try free relay hosts in order, first healthy+free wins.
   Add new deployed relay URLs here as hosts come online. */
const RELAYS = (new URLSearchParams(location.search).get("liveRelay") || "").split(",").filter(Boolean);
if (!RELAYS.length) RELAYS.push(
  "https://forjami-live-relay-production.up.railway.app", // Railway trial (main)
  "https://forjami-live-relay.onrender.com"              // Render free (pending deploy; skipped until live)
);
let RELAY = RELAYS[0];
async function pickRelay(){
  for (const base of RELAYS){
    try{
      const ctl=new AbortController(); const to=setTimeout(()=>ctl.abort(),3500);
      const r=await fetch(base+"/health",{signal:ctl.signal}); clearTimeout(to);
      const j=await r.json();
      if (j && j.ok && (j.active??0) < (j.max??1)) { RELAY=base; return base; }
    }catch(e){}
  }
  return null;
}
const live = { ws:null, rec:null, on:false, starting:false, start:0, timerId:null,
               dests:[], state:{} };
window.videoLiveLive = live;
function liveErr(m){ const el=$("liveErr"); el.textContent=m||""; el.classList.toggle("hidden",!m); }
async function checkRelay(){
  const ok = await pickRelay();
  $("encNote").textContent = ok ? "Live ready ✅" : "Live server waking… wait a moment";
}
checkRelay(); setInterval(checkRelay, 20000);

/* ===== Multi-destination: host + guest channels, up to 6 rows =====
   Each row: platform, label (e.g. My channel / Guest channel), stream
   key (password, this tab only), on/off, remove. Add destination for
   more YouTube/Facebook channels. Keys never saved. */
const MAX_DESTS = 6;
let destSeq = 0;
function destName(d){ return (d.labelEl.value||"").trim() ||
  (d.platformEl.value==="facebook" ? "Facebook" : "YouTube"); }
function addDestRow(platform, label, on, presetId){
  if (live.dests.length >= MAX_DESTS) { liveErr("Maximum " + MAX_DESTS + " destinations."); return null; }
  const id = presetId || ("d" + (++destSeq) + Date.now().toString(36).slice(-4));
  const d = { id, on: on !== false, added:false, initial:false };
  const card = document.createElement("div"); card.className = "dest-card";
  const top = document.createElement("div"); top.className = "dest";
  const sel = document.createElement("select"); sel.className = "dest-platform";
  sel.setAttribute("aria-label","Platform");
  sel.innerHTML = '<option value="youtube">▶️ YouTube</option><option value="facebook">📘 Facebook</option>';
  sel.value = platform || "youtube";
  const toggle = document.createElement("button"); toggle.className = "btn dest-toggle";
  const st = document.createElement("span"); st.className = "status";
  const rm = document.createElement("button"); rm.className = "btn danger dest-remove";
  rm.textContent = "🗑️"; rm.title = "Remove destination";
  top.append(sel, toggle, st, rm);
  const inputs = document.createElement("div"); inputs.className = "dest-inputs";
  const labelEl = document.createElement("input"); labelEl.type = "text";
  labelEl.placeholder = "Label (e.g. Guest channel)"; labelEl.value = label || "";
  labelEl.maxLength = 40; labelEl.autocomplete = "off";
  const keyEl = document.createElement("input"); keyEl.type = "password";
  keyEl.placeholder = "Stream key"; keyEl.autocomplete = "off";
  if (presetId === "youtube") { toggle.id="ytToggle"; st.id="ytStatus"; keyEl.id="ytKey"; }
  if (presetId === "facebook") { toggle.id="fbToggle"; st.id="fbStatus"; keyEl.id="fbKey"; }
  inputs.append(labelEl, keyEl);
  card.append(top, inputs);
  Object.assign(d, { card, platformEl: sel, labelEl, keyEl, toggleEl: toggle, statusEl: st, removeEl: rm });
  $("destList").appendChild(card);
  live.dests.push(d); live.state[id] = "off";
  sel.onchange = () => { keyEl.placeholder = (sel.value==="facebook"?"Facebook":"YouTube") + " stream key"; paintDests(); };
  sel.onchange();
  labelEl.oninput = paintDests;
  toggle.onclick = () => toggleDest(d);
  rm.onclick = () => removeDestRow(d);
  paintDests();
  return d;
}
function removeDestRow(d){
  if (live.dests.length <= 1) { liveErr("Keep at least one destination."); return; }
  if (live.on && d.initial && live.state[d.id] === "live") {
    liveErr(destName(d) + " is live — stop LIVE to remove it."); return; }
  if (live.on && d.added && live.ws && live.ws.readyState === 1)
    live.ws.send(JSON.stringify({ type:"removeDest", id:d.id }));
  live.dests = live.dests.filter(x => x !== d);
  delete live.state[d.id]; d.card.remove(); liveErr(""); paintDests();
}
function toggleDest(d){
  const turningOn = !d.on;
  if (live.on && !turningOn && d.initial && live.state[d.id] === "live") {
    liveErr(destName(d) + " will not stop in running LIVE — stop LIVE and start again."); return; }
  d.on = turningOn; liveErr("");
  if (live.on && live.ws && live.ws.readyState === 1) {
    if (turningOn && live.state[d.id] !== "live") {
      const key = d.keyEl.value.trim();
      if (!key) { d.on = false;
        liveErr(destName(d) + " — paste the stream key and tick ✓ again; it joins while live."); }
      else {
        d.added = true; live.state[d.id] = "starting";
        live.ws.send(JSON.stringify({ type:"addDest",
          dest:{ id:d.id, platform:d.platformEl.value, label:destName(d), key } }));
        setTimeout(() => { if (live.on && live.state[d.id] === "starting") {
          live.state[d.id] = "error"; paintDests();
          liveErr("⚠️ " + destName(d) + " was not added — check its stream key."); } }, 20000);
      }
    } else if (!turningOn && d.added) {
      d.added = false;
      live.ws.send(JSON.stringify({ type:"removeDest", id:d.id }));
      live.state[d.id] = "off";
    }
  }
  paintDests();
}
function paintDests(){
  const map = { off:"off", starting:"Starting…", live:"🔴 LIVE", error:"⚠️ Problem" };
  for (const d of live.dests) {
    const icon = d.platformEl.value === "facebook" ? "📘" : "▶️";
    d.toggleEl.textContent = icon + " " + destName(d) + (d.on ? " ✓ on" : " ✕ off");
    d.toggleEl.classList.toggle("on", d.on);
    d.toggleEl.setAttribute("aria-pressed", d.on ? "true" : "false");
    d.statusEl.textContent = (!live.on && !live.starting)
      ? (d.on ? "Goes live on LIVE" : "off") : (map[live.state[d.id]] || live.state[d.id] || "off");
    d.removeEl.disabled = live.dests.length <= 1;
  }
  const add = $("addDestBtn");
  if (add) { add.disabled = live.dests.length >= MAX_DESTS;
    add.textContent = live.dests.length >= MAX_DESTS
      ? "➕ Add destination (max " + MAX_DESTS + ")" : "➕ Add destination"; }
  const note = $("destNote");
  if (note) {
    const on = live.dests.filter(d => d.on).length;
    const kbps = +($("liveBitrate") ? $("liveBitrate").value : 2500) + 128;
    const per = kbps / 8 * 3600 / 1e6; // GB per hour per destination
    note.textContent = "Each destination uses about " + per.toFixed(1) +
      " GB/hour of server bandwidth" + (on > 1
        ? " — " + on + " on = about " + (per*on).toFixed(1) + " GB/hour total. Free budget ends faster with more channels."
        : ". Add a guest's channel with its stream key to go live there together.");
  }
}
function collectDestinations(){
  const on = live.dests.filter(d => d.on);
  if (!on.length) return { error:"Turn on at least one destination." };
  const seen = new Set(), list = [];
  for (const d of on) {
    const key = d.keyEl.value.trim();
    if (!key) return { error:"Paste the stream key for " + destName(d) + "." };
    const sig = d.platformEl.value + ":" + key;
    if (seen.has(sig)) return { error:"Same stream key twice (" + destName(d) + ") — remove the duplicate." };
    seen.add(sig);
    list.push({ id:d.id, platform:d.platformEl.value, label:destName(d), key, enabled:true });
  }
  const first = pl => list.find(d => d.platform === pl);
  const yt = first("youtube"), fb = first("facebook");
  // Wrapper: new relay uses list (all channels); old relay reads
  // youtube/facebook (first of each) so LIVE works before relay push.
  return { list, payload: { list,
    youtube: { enabled: !!yt, key: yt ? yt.key : "" },
    facebook: { enabled: !!fb, key: fb ? fb.key : "" } } };
}
function applyDestStatus(m){
  if (m.destinations) live.state = { ...live.state, ...m.destinations };
  else { // old relay: first YouTube / first Facebook row
    const yt = live.dests.find(d => d.platformEl.value==="youtube");
    const fb = live.dests.find(d => d.platformEl.value==="facebook");
    if (yt && m.youtube) live.state[yt.id] = m.youtube;
    if (fb && m.facebook) live.state[fb.id] = m.facebook;
  }
  paintDests();
  const on = live.dests.filter(d => d.on);
  const bad = on.filter(d => live.state[d.id] === "error");
  const good = on.filter(d => live.state[d.id] === "live");
  if (bad.length && !good.length) liveErr("Live did not start — check the stream keys.");
  else if (bad.length) liveErr("⚠️ " + bad.map(destName).join(", ") +
    " did not start — check its key. Others are running.");
}
function resetDestStates(){
  live.dests.forEach(d => { live.state[d.id] = "off"; d.added = false; d.initial = false; });
  paintDests();
}
addDestRow("youtube", "My channel", true, "youtube");
addDestRow("facebook", "My Page", true, "facebook");
$("addDestBtn").onclick = () => { const d = addDestRow("youtube", "Guest channel", !live.on);
  if (d && live.on) liveErr("Paste the guest stream key, then tick ✓ on — it joins while live."); };
if ($("liveBitrate")) $("liveBitrate").addEventListener("change", paintDests);
paintDests();

function liveMime(){
  const c = ["video/mp4;codecs=avc1,mp4a.40.2","video/mp4;codecs=avc1","video/mp4",
             "video/webm;codecs=vp8,opus","video/webm"];
  for (const m of c) if (window.MediaRecorder && MediaRecorder.isTypeSupported(m)) return m;
  return "";
}
function programStream(){
  ensureAudio();
  const stream = canvas.captureStream(25);
  if (state.streamDest) state.streamDest.stream.getAudioTracks().forEach(t=>stream.addTrack(t));
  if (!stream.getAudioTracks().length && state.actx) { // silent track fallback
    const d = state.actx.createMediaStreamDestination();
    const o = state.actx.createOscillator(), g = state.actx.createGain();
    g.gain.value = 0; o.connect(g); g.connect(d); o.start();
    d.stream.getAudioTracks().forEach(t=>stream.addTrack(t));
  }
  return stream;
}
async function startLive(){
  liveErr("");
  const dests = collectDestinations();
  if (dests.error) return liveErr(dests.error);
  if (state.idx < 0) return liveErr("Add a video first.");
  const mime = liveMime();
  if (!mime) return liveErr("For Live, open in Chrome/Edge on PC.");
  $("liveBtn").disabled = true; live.starting = true;
  live.dests.forEach(d=>{ d.initial=d.on; live.state[d.id]=d.on?"starting":"off"; }); paintDests();
  try {
    if (!state.waitingOn) await play(); // waiting screen first; video rolls when toggled off
    if (!await pickRelay()) throw new Error("no-relay");
    const tokRes = await fetch(RELAY+"/token");
    const { token } = await tokRes.json();
    if (!token) throw new Error("token");
    const ws = new WebSocket(RELAY.replace(/^http/,"ws") + "/ws?token=" + encodeURIComponent(token));
    live.ws = ws; ws.binaryType = "arraybuffer";
    await new Promise((resolve,reject)=>{
      const to = setTimeout(()=>reject(new Error("timeout")),30000);
      ws.onopen = ()=>{ clearTimeout(to); resolve(); };
      ws.onerror = ()=>{ clearTimeout(to); reject(new Error("ws")); };
    });
    ws.onmessage = e => {
      let m; try { m = JSON.parse(e.data); } catch(err){ return; }
      if (m.type === "status") applyDestStatus(m); else if (m.type === "error") {
        liveErr(m.message==="bad-key" ? "Stream key is not valid." : "Live did not start.");
      }
    };
    ws.onclose = () => { if (live.on) stopLive(true); };
    const bitrate = +$("liveBitrate").value;
    const codec = mime.includes("mp4") ? "h264" : "vp8";
    ws.send(JSON.stringify({ type:"start", bitrateKbps:bitrate, codec,
      width: canvas.width>canvas.height?1280:720,
      height: canvas.width>canvas.height?720:1280,
      destinations:dests.payload }));
    const rec = new MediaRecorder(programStream(), { mimeType:mime,
      videoBitsPerSecond:(codec==="h264"?bitrate:bitrate+800)*1000,
      audioBitsPerSecond:128000 });
    live.rec = rec;
    let chain = Promise.resolve();
    rec.ondataavailable = e => {
      if (!e.data || !e.data.size) return;
      const blob = e.data;
      chain = chain.then(async ()=>{ if (ws.readyState===1) ws.send(await blob.arrayBuffer()); }).catch(()=>{});
    };
    rec.start(100);
    live.on = true; live.starting = false; live.start = Date.now(); paintDests();
    $("liveBtn").textContent = "■ Stop LIVE"; $("liveBtn").classList.add("live");
    $("liveBadge").classList.remove("hidden");
    let slowWarned = false;
    live.timerId = setInterval(()=>{
      $("liveTimer").textContent = fmt((Date.now()-live.start)/1000);
      const behind = ws.bufferedAmount > 1500000;
      if (behind && !slowWarned){ slowWarned=true; liveErr("⚠️ Slow internet — lower Quality and go LIVE again."); }
      else if (!behind && slowWarned){ slowWarned=false; liveErr(""); }
    },500);
  } catch(e) {
    live.starting = false;
    liveErr("Could not reach live server. Press LIVE again shortly.");
    resetDestStates();
    if (live.ws){ try{live.ws.close();}catch(err){} live.ws=null; }
  } finally { $("liveBtn").disabled = false; }
}
function stopLive(fromClose){
  if (live.rec && live.rec.state!=="inactive") try{live.rec.stop();}catch(e){}
  live.rec = null;
  if (live.ws){
    if (!fromClose && live.ws.readyState===1) live.ws.send(JSON.stringify({type:"stop"}));
    const ws = live.ws; live.ws = null;
    setTimeout(()=>{ try{ws.close();}catch(e){} },400);
  }
  live.on = false; live.starting = false;
  resetDestStates();
  clearInterval(live.timerId);
  $("liveBtn").textContent = "🔴 LIVE"; $("liveBtn").classList.remove("live");
  $("liveBadge").classList.add("hidden"); $("liveTimer").textContent = "00:00";
}
/* Keep live when PC is off: ON = server streams, window/PC can close.
   OFF = browser live, closing window stops it. */
function paintKeepLive(){
  const t=$("keepLiveToggle"); if(!t) return;
  t.setAttribute("aria-checked", state.keepLive ? "true" : "false");
  t.closest(".keep-live").classList.toggle("on", state.keepLive);
  $("keepLiveState").textContent = state.keepLive ? "ON" : "OFF";
  $("keepLiveNote").textContent = state.keepLive
    ? "ON — press LIVE and the server streams your current video (max 100 MB upload, or Drive link in ☁️ Server tab). Close the window / turn PC off — live keeps running until you stop it (24-hour safety cap)."
    : "OFF — live runs from this window. Closing the window / PC off stops the live.";
  if(!live.on && !state.serverLiveOn)
    $("liveBtn").textContent = (typeof keepMode==="function" && keepMode()==="schedule")
      ? "🗓️ Schedule live"
      : state.keepLive ? "☁️ LIVE — keeps running if PC off" : "🔴 LIVE";
}
if($("keepLiveToggle")) $("keepLiveToggle").onclick=()=>{
  if(live.on || state.serverLiveOn){ liveErr("Stop the live first, then change this switch."); return; }
  state.keepLive=!state.keepLive; liveErr(""); paintKeepLive();
};
window.addEventListener("beforeunload", e=>{
  if(live.on && !state.keepLive){ e.preventDefault(); e.returnValue=""; }
});

/* Schedule presets + summary (Bangladesh time, UTC+6) */
function bdParts(ms){ const d=new Date(ms+6*3600e3);
  return {date:d.toISOString().slice(0,10), time:d.toISOString().slice(11,16)}; }
function bdAt(dayOffset,hour,min){ const now=new Date(Date.now()+6*3600e3);
  return Date.UTC(now.getUTCFullYear(),now.getUTCMonth(),now.getUTCDate()+dayOffset,hour,min)-6*3600e3; }
function presetMs(kind){
  if(kind==="1h") return Math.ceil((Date.now()+3600e3)/60000)*60000;
  if(kind==="tonight"){ const t=bdAt(0,20,0); return t>Date.now()+5*60000?t:bdAt(1,20,0); }
  return bdAt(1,9,0); // tomorrow 9 AM
}
function fmtGoesLive(ms){
  return new Date(ms).toLocaleString("en-GB",{timeZone:"Asia/Dhaka",weekday:"short",day:"numeric",month:"short",hour:"numeric",minute:"2-digit",hour12:true}).replace(/\s(am|pm)$/i,m=>" "+m.trim().toUpperCase());
}
function relIn(ms){ let m=Math.round((ms-Date.now())/60000);
  if(m<1) return "in under a minute"; if(m<60) return "in "+m+" min";
  const h=Math.floor(m/60); m%=60;
  if(h<24) return "in "+h+" h"+(m?" "+m+" min":"");
  const d=Math.floor(h/24); return "in "+d+" day"+(d>1?"s":"")+(h%24?" "+(h%24)+" h":""); }
function schedSummary(prefix,msFn){
  const ms=msFn(), el=$(prefix+"SchedSummary"); if(!el) return;
  if(!ms){ el.classList.remove("past");
    el.innerHTML="Pick a time — live starts by itself, PC can stay off."; return; }
  const loopOn=prefix==="srv" ? $("srvLoop").checked : state.loop!=="off";
  const durTxt=loopOn?"🔁 Loop on — repeats until you stop it":"Loop off — plays once, ends when the video ends";
  if(ms<Date.now()){ el.classList.add("past");
    el.innerHTML="⚠️ That time is already past.<small>Pick a future date / time (Bangladesh).</small>"; return; }
  el.classList.remove("past");
  el.innerHTML="🗓️ Goes live "+fmtGoesLive(ms)+" (Bangladesh)<small>"+relIn(ms)+" · "+durTxt+" · PC can stay off</small>";
}
function wireSched(prefix,msFn,summaryFn){
  const box=document.querySelector('[data-chips="'+prefix+'"]');
  const tonightBtn=box&&box.querySelector('[data-preset="tonight"]');
  if(tonightBtn && bdAt(0,20,0)<=Date.now()+5*60000) tonightBtn.textContent="Tomorrow 8:00 PM";
  function setPreset(kind){
    const parts=bdParts(presetMs(kind));
    $(prefix+"Date").value=parts.date; $(prefix+"Time").value=parts.time;
    if(box) box.querySelectorAll(".chip").forEach(c=>c.classList.toggle("on",c.dataset.preset===kind));
    summaryFn();
  }
  if(box) box.querySelectorAll(".chip").forEach(c=>c.onclick=()=>setPreset(c.dataset.preset));
  [prefix+"Date",prefix+"Time"].forEach(id=>{
    const el=$(id); if(!el) return;
    el.addEventListener("change",()=>{ if(box)
      box.querySelectorAll(".chip").forEach(c=>c.classList.remove("on")); summaryFn(); });
    el.addEventListener("input",summaryFn);
  });
  return setPreset;
}
function keepMode(){ const r=document.querySelector('input[name="keepMode"]:checked'); return r?r.value:"now"; }
function keepSchedMs(){
  const d=$("keepDate").value, t=$("keepTime").value; if(!d||!t) return null;
  const [Y,M,D]=d.split("-").map(Number); const [hh,mm]=t.split(":").map(Number);
  return Date.UTC(Y,M-1,D,hh,mm)-6*3600e3; // Asia/Dhaka UTC+6
}
function keepSummary(){ schedSummary("keep",keepSchedMs); }
document.querySelectorAll('input[name="keepMode"]').forEach(r=>r.onchange=()=>{
  const sched=keepMode()==="schedule";
  $("keepSchedRow").classList.toggle("hidden",!sched);
  if(sched && !$("keepDate").value) keepPreset("tonight");
  if(sched && !state.keepLive){ state.keepLive=true; paintKeepLive(); }
  if(!live.on && !state.serverLiveOn)
    $("liveBtn").textContent=sched?"🗓️ Schedule live":(state.keepLive?"☁️ LIVE — keeps running if PC off":"🔴 LIVE");
  keepSummary();
});
const keepPreset=wireSched("keep",keepSchedMs,keepSummary);
async function startKeepLive(){
  liveErr("");
  const dests=collectDestinations();
  if(dests.error) return liveErr(dests.error);
  const url=$("srvUrl").value.trim();
  const track=state.idx>=0 ? state.tracks[state.idx] : null;
  const file=!url && track ? track.file : null;
  if(!url && !file) return liveErr("Add your video first (➕ Add video), or paste a Drive link in the ☁️ Server tab.");
  if(file && file.size>100*1024*1024)
    return liveErr("This video is over 100 MB — paste its public Drive link in the ☁️ Server tab, then press LIVE.");
  $("liveBtn").disabled=true;
  try{
    if(!await pickRelay()) throw new Error("live server not reachable — try again shortly");
    srv.relay=RELAY;
    let uploadId=null;
    if(file){
      $("keepLiveBox").classList.remove("hidden");
      $("keepLiveStatus").textContent="⬆️ Uploading your video to the live server… keep this window open until LIVE starts.";
      const up=await fetch(RELAY+"/video-live/upload",{method:"POST",headers:{"X-File-Name":file.name},body:file});
      const uj=await up.json(); if(!up.ok) throw new Error(uj.error||"upload failed");
      uploadId=uj.uploadId;
    }
    const loop=state.loop!=="off"; $("srvLoop").checked=loop;
    let startAt=null, durationMin=null;
    if(keepMode()==="schedule"){
      startAt=keepSchedMs();
      if(!startAt) throw new Error("Pick the schedule date and time first.");
      if(startAt<Date.now()+10e3) throw new Error("That time is already past. Pick a future date/time (Bangladesh time).");
      durationMin=null; // loop decides: on=until stop, off=once
    }
    const {token}=await (await fetch(RELAY+"/token")).json();
    const r=await fetch(RELAY+"/video-live/start",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({token,url:url||null,uploadId,loop,startAt,durationMin,
        format:state.format,bitrateKbps:+$("liveBitrate").value,
        destinations:dests.payload})});
    const j=await r.json(); if(!r.ok) throw new Error(j.hint||j.error||"start failed");
    srv.code=j.code; state.serverLiveOn=true;
    $("keepLiveBox").classList.remove("hidden");
    $("keepLiveStatus").textContent=startAt
      ? "🗓️ Scheduled ✅ Live starts "+new Date(startAt).toLocaleString("en-GB",{timeZone:"Asia/Dhaka"})+" (Bangladesh time). You can close this window / turn PC off."
      : "🔴 LIVE on server ✅ You can close this window / turn PC off — live keeps running"+(loop?" (looping)":"")+" until you stop it (max "+(j.maxHours||24)+"h).";
    $("keepLiveCode").textContent="Session code: "+j.code+" — save it to stop/check later from the ☁️ Server tab.";
    $("srvCode").textContent="Session code: "+j.code+" — save it to check/stop later";
    $("srvStatus").textContent="🔴 Server live running. Your net/PC can go off — it keeps streaming.";
    $("srvStopBtn").classList.remove("hidden");
    srvListAdd(j.code,startAt?"schedule":"now",startAt);
    $("liveBtn").textContent="■ Stop LIVE"; $("liveBtn").classList.add("live");
    $("liveBadge").classList.remove("hidden");
    clearInterval(srv.timer); srv.timer=setInterval(srvCheck,15000);
  }catch(e){
    liveErr("Server live did not start: "+e.message);
    if(!state.serverLiveOn){ $("keepLiveBox").classList.add("hidden"); paintKeepLive(); }
  }finally{ $("liveBtn").disabled=false; }
}
async function stopKeepLive(){
  $("liveBtn").disabled=true;
  try{ await srvStop(); }finally{ $("liveBtn").disabled=false; }
}
$("liveBtn").onclick = () => state.serverLiveOn ? stopKeepLive()
  : live.on ? stopLive(false)
  : state.keepLive ? startKeepLive() : startLive();
paintKeepLive();
$("ytViewers").onclick = () => window.open("https://studio.youtube.com/","_blank");
$("fbViewers").onclick = () => window.open("https://business.facebook.com/latest/live_videos","_blank");
renderList(); paintPlay();

/* ---------- Server live: relay streams video, net/PC off holeo chole ---------- */
const srv = { code:null, timer:null, relay:null };
function srvErr(m){ const el=$("srvErr"); el.textContent=m||""; el.classList.toggle("hidden",!m); }
$("srvFileBtn").onclick = () => $("srvFile").click();
$("srvFile").onchange = () => { $("srvFileName").textContent = $("srvFile").files[0] ? $("srvFile").files[0].name : ""; };
async function srvStart(){
  srvErr("");
  const dests=collectDestinations();
  if(dests.error) return srvErr(dests.error+" — fill the 🔴 Live tab first");
  const url=$("srvUrl").value.trim(), file=$("srvFile").files[0];
  if(!url && !file) return srvErr("Paste your video link (public Drive / direct MP4) or choose a small file.");
  $("srvStartBtn").disabled=true;
  try{
    if (!await pickRelay()) throw new Error("no live server reachable");
    srv.relay = RELAY;
    let uploadId=null;
    if(file && !url){
      if(file.size>100*1024*1024) throw new Error("File too big for server live (max 100 MB). Use a Drive link.");
      $("srvStatus").textContent="Uploading video to live server…";
      const up=await fetch(RELAY+"/video-live/upload",{method:"POST",headers:{"X-File-Name":file.name},body:file});
      const uj=await up.json(); if(!up.ok) throw new Error(uj.error||"upload failed");
      uploadId=uj.uploadId;
    }
    let startAt=null;
    const mode=document.querySelector('input[name="srvMode"]:checked').value;
    if(mode==="schedule"){
      startAt=srvSchedMs();
      if(!startAt) throw new Error("Pick the schedule date and time first.");
      if(startAt<Date.now()+10e3) throw new Error("That time is already past. Pick a future date/time (Bangladesh time).");
    }
    const durationMin=null; // loop decides: on=until stop, off=once
    const {token}=await (await fetch(RELAY+"/token")).json();
    const r=await fetch(RELAY+"/video-live/start",{method:"POST",headers:{"Content-Type":"application/json"},
      body:JSON.stringify({token,url:url||null,uploadId,loop:$("srvLoop").checked,startAt,durationMin,
        format:state.format,bitrateKbps:+$("liveBitrate").value,
        destinations:dests.payload})});
    const j=await r.json(); if(!r.ok) throw new Error(j.hint||j.error||"start failed");
    srv.code=j.code;
    $("srvCode").textContent="Session code: "+j.code+" — save it to check/stop later";
    $("srvStatus").textContent=mode==="schedule"
      ? "🗓️ Scheduled ✅ Live will start "+new Date(startAt).toLocaleString("en-GB",{timeZone:"Asia/Dhaka"})+" (Bangladesh time). You can go offline."
      : "🔴 Server live running. Your net/PC can go off — it keeps streaming (max "+j.maxHours+"h).";
    srvListAdd(j.code, mode, startAt);
    $("srvStopBtn").classList.remove("hidden");
    clearInterval(srv.timer); srv.timer=setInterval(srvCheck,15000);
  }catch(e){ srvErr("Server live did not start: "+e.message); $("srvStatus").textContent=""; }
  finally{ $("srvStartBtn").disabled=false; }
}
async function srvCheck(){
  const code=(srv.code||$("srvCodeInput").value.trim()).toUpperCase(); if(!code) return;
  try{
    let r=null;
    for (const base of [srv.relay, ...RELAYS].filter(Boolean)){
      try{ const rr=await fetch(base+"/video-live/status?code="+encodeURIComponent(code));
        if (rr.ok){ r=rr; srv.relay=base; break; } if(!r) r=rr; }catch(e){}
    }
    if(!r) throw new Error("unreachable");
    const j=await r.json();
    $("srvStatus").textContent=r.ok?("State: "+j.state+(j.state==="scheduled"&&j.scheduledStart?" · starts "+new Date(j.scheduledStart).toLocaleString("en-GB",{timeZone:"Asia/Dhaka"})+" BD time":" · "+fmt(j.elapsedSec))+" · "+j.destinations.join("+")+(j.loop?" · loop":"")):"Session not found (ended or server restarted — schedule lost).";
    if(r.ok&&j.state!=="live"&&j.state!=="scheduled"){clearInterval(srv.timer);$("srvStopBtn").classList.add("hidden");}
  }catch(e){ $("srvStatus").textContent="Could not check — server waking…"; }
}
async function srvStop(){
  const code=(srv.code||$("srvCodeInput").value.trim()).toUpperCase(); if(!code) return;
  for (const base of [srv.relay, ...RELAYS].filter(Boolean))
    await fetch(base+"/video-live/stop",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({code})}).catch(()=>{});
  clearInterval(srv.timer); $("srvStatus").textContent="Server live stopped.";
  $("srvStopBtn").classList.add("hidden"); srv.code=null;
  state.serverLiveOn=false;
  if($("keepLiveBox")){ $("keepLiveBox").classList.add("hidden");
    $("keepLiveStatus").textContent=""; $("keepLiveCode").textContent=""; }
  $("liveBtn").classList.remove("live"); $("liveBadge").classList.add("hidden");
  paintKeepLive();
}
document.querySelectorAll('input[name="srvMode"]').forEach(r=>r.onchange=()=>{
  const sched=document.querySelector('input[name="srvMode"]:checked').value==="schedule";
  $("srvSchedRow").classList.toggle("hidden",!sched);
  if(sched && !$("srvDate").value) srvPreset("tonight");
  $("srvSchedNote").classList.toggle("hidden",!sched);
  $("srvStartBtn").textContent=sched?"🗓️ Schedule live":"☁️ Start server live";
});
function srvSchedMs(){
  const d=$("srvDate").value, t=$("srvTime").value; if(!d||!t) return null;
  const [Y,M,D]=d.split("-").map(Number); const [h,m]=t.split(":").map(Number);
  return Date.UTC(Y,M-1,D,h,m)-6*3600e3; // Asia/Dhaka UTC+6
}
function srvSummary(){ schedSummary("srv",srvSchedMs); }
const srvPreset=wireSched("srv",srvSchedMs,srvSummary);
function srvListAdd(code,mode,startAt){
  const rows=[];
  for(const boxId of ["keepSchedList","srvList"]){
    const box=$(boxId); if(!box) continue;
    const row=document.createElement("div"); row.className="row";
    row.innerHTML="<span style='flex:1'>"+(mode==="schedule"?"🗓️ Scheduled "+new Date(startAt).toLocaleString("en-GB",{timeZone:"Asia/Dhaka"})+" BD":"🔴 Live now")+" · code <b>"+code+"</b></span>";
    const b=document.createElement("button"); b.className="btn danger"; b.textContent="✕ Cancel";
    b.onclick=async()=>{ $("srvCodeInput").value=code; srv.code=code; await srvStop(); rows.forEach(r=>r.remove()); };
    row.appendChild(b); box.appendChild(row); rows.push(row);
  }
}
$("srvStartBtn").onclick=srvStart; $("srvStopBtn").onclick=srvStop; $("srvCheckBtn").onclick=srvCheck;
if($("keepLiveStopBtn")) $("keepLiveStopBtn").onclick=stopKeepLive;

/* mobile bottom tabs */
document.querySelectorAll(".tabbar .tab").forEach(b=>b.onclick=()=>{
  document.querySelectorAll(".tabbar .tab").forEach(x=>x.classList.toggle("on",x===b));
  document.querySelectorAll("aside .panel").forEach(p=>p.classList.toggle("tab-active",p.dataset.tab===b.dataset.go));
  const a=document.querySelector("aside"); if(a) a.scrollTop=0;
});

if($("srvLoop")) $("srvLoop").addEventListener("change",()=>{ if(typeof srvSummary==="function") srvSummary(); });
