{
const CFG=window.TORAST_CONFIG||{};

const SHORT={"FC Bayern München":"Bayern","VfB Stuttgart":"Stuttgart","RB Leipzig":"Leipzig","Borussia Mönchengladbach":"Gladbach","1. FSV Mainz 05":"Mainz","SC Paderborn 07":"Paderborn","1. FC Union Berlin":"Union","Eintracht Frankfurt":"Frankfurt","1. FC Köln":"Köln","TSG Hoffenheim":"Hoffenheim","SV 07 Elversberg":"Elversberg","Bayer 04 Leverkusen":"Leverkusen","Borussia Dortmund":"Dortmund","Hamburger SV":"HSV","SC Freiburg":"Freiburg","SV Werder Bremen":"Bremen","FC Augsburg":"Augsburg","FC Schalke 04":"Schalke","VfL Wolfsburg":"Wolfsburg","1. FC Heidenheim 1846":"Heidenheim","FC St. Pauli":"St. Pauli"};
const sn=t=>SHORT[t]||t;
const esc=s=>String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const de=x=>x.toLocaleString("de-DE",{maximumFractionDigits:2});
const WD=["So","Mo","Di","Mi","Do","Fr","Sa"];
const when=d=>{const [y,mo,da]=d.slice(0,10).split("-").map(Number);const w=new Date(y,mo-1,da).getDay();return `${WD[w]} ${d.slice(8,10)}.${d.slice(5,7)}. ${d.slice(11,16)}`};
const pts=n=>n===0?0:n<=3?0.5:n<=6?1:n<=9?1.5:2;
const view=document.getElementById("view");

let tried=false,lastErr="",setupMsg="",M=[],sb=null,me=null,experts=[],names={},online=false,loginOpen=false;
const votes=new Map(),counts=new Map(),prov=new Map(),clips=new Map(),videos=new Map();
// Eingeloggte Spiele: Der Experte, der als Letzter abstimmt, loggt das Spiel ein. Erst dann sind die Noten fest und mit Kürzel sichtbar.
const locked=new Map(),lastVoter=new Map(),confirms=new Map(); // matchId -> userId; confirms: matchId -> Set der Experten, die bestätigt haben
const G2M=new Map();
function matchIdOf(gid){if(!G2M.has(gid)){G2M.clear();for(const m of M) for(const g of m.g) G2M.set(g.id,m.id)}return G2M.get(gid)}
const isLocked=mid=>locked.has(mid);
const allVoted=m=>m.g.length>0&&m.g.every(g=>(counts.get(g.id)||0)>=3);
// Jeder Experte bestätigt sein Spiel, sobald er alle Tore bewertet hat. Haben alle drei bestätigt, ist das Spiel eingeloggt (offiziell).
const iConf=m=>!!me&&(confirms.get(m.id)||new Set()).has(me);
const canLock=m=>isExpert()&&m.fin&&!isLocked(m.id)&&!iConf(m)&&m.g.length>0&&m.g.every(g=>(votes.get(g.id)||new Map()).has(me));
// Der letzte Experte (die anderen beiden haben schon alle Tore bewertet) sieht bis zum Einloggen keinen Schnitt
function amLast(m){
  if(!m||!isExpert()||!m.fin||isLocked(m.id)||!m.g.length) return false;
  if(allVoted(m)) return lastVoter.get(m.id)===me;
  return m.g.every(g=>{const vs=votes.get(g.id);const mine=vs&&vs.has(me)?1:0;return (counts.get(g.id)||0)-mine>=2});
}
const matchOf=gid=>{const id=matchIdOf(gid);return M.find(m=>m.id===id)};
// Community: ohne Anmeldung eine zufällige Geräte-ID, mit Anmeldung die Konto-ID (Benutzername + Passwort)
const mOpen=new Set(),mShut=new Set();
const community=new Map(),myC=new Map(),cOpen=new Set();const cmCount=new Map(),cmList=new Map(),cmOpen=new Set(),cmDraft=new Map(),cmEdit=new Map();
view.addEventListener("input",ev=>{const f=ev.target.closest("[data-cmform]");if(f) cmDraft.set(Number(f.dataset.cmform),ev.target.value);const e=ev.target.closest("[data-cmeditf]");if(e){const x=cmEdit.get(Number(e.dataset.cmeditf));if(x) x.text=ev.target.value}});
let visitStats=null,userStats=null,loginMode="login",acctOpen=false;
const mkId=()=>crypto.randomUUID?crypto.randomUUID():"10000000-1000-4000-8000-100000000000".replace(/[018]/g,c=>(c^crypto.getRandomValues(new Uint8Array(1))[0]&15>>c/4).toString(16));
const DEVICE=()=>{try{let v=localStorage.getItem("torast_voter");if(!v||!/^[0-9a-f-]{36}$/i.test(v)){v=mkId();localStorage.setItem("torast_voter",v)}return v}catch(e){return mkId()}};
// Community-Konto: ein zufälliger Schlüssel, der nach 30 Tagen abläuft (die Datenbank prüft ihn bei jeder Stimme)
let cAcc=(()=>{try{const a=JSON.parse(localStorage.getItem("torast_session")||"null");return a&&/^[0-9a-f]{64}$/.test(a.token)&&a.name?a:null}catch(e){return null}})();
const VOTER=DEVICE(); // nur noch für den Besucherzähler und um Gast-Noten bei der Registrierung zu übernehmen
function setAccount(a){cAcc=a;try{if(a) localStorage.setItem("torast_session",JSON.stringify(a)); else localStorage.removeItem("torast_session")}catch(e){}}
let day=null,pending=false,dayChosen=false;

function gs(g){
  const vs=votes.get(g.id)||new Map();
  const n=counts.get(g.id)||0;
  const mine=me?vs.get(me):undefined;
  if(n<3||vs.size<3||!isLocked(matchIdOf(g.id))){
    if(amLast(matchOf(g.id))) return {done:false,count:n,mine,last:true};
    if(isExpert()&&n>=3) return {done:false,count:n,mine,last:true}; // 3/3: Experten sehen den Schnitt erst nach dem Einloggen
    const pv=prov.get(g.id);
    if(pv&&pv.n>0){const pnote=Math.round(pv.avg);return {done:false,count:n,mine,pn:pv.n,pavg:pv.avg,pp:pts(pnote)}}
    return {done:false,count:n,mine};
  }
  const pairs=[...vs.entries()].slice(0,3).sort((x,y)=>(names[x[0]]||"").localeCompare(names[y[0]]||""));
  const each=pairs.map(x=>x[1]), avg=each.reduce((a,b)=>a+b,0)/3, note=Math.round(avg);
  return {done:true,count:3,avg,note,p:pts(note),each,pairs,mine};
}
const showProv=s=>s.pn>0&&(!isExpert()||s.mine!==undefined);
function provMatch(m){ // vorläufiges Ergebnis: fertige Tore endgültig, angefangene vorläufig, unbewertete zählen 1
  if(!(m.fin||isLiveWindow(m))||!m.g.length) return null;
  const a=[0,0];let any=false;
  for(const g of m.g){const s=gs(g);if(s.last) return null;if(s.done){a[g.s]+=s.p;any=true}else if(showProv(s)){a[g.s]+=s.pp;any=true}else a[g.s]+=1}
  return any?a:null;
}
function evalMatch(m){
  if(!m.fin) return null;
  const a=[0,0];
  for(const g of m.g){const s=gs(g);if(!s.done) return null;a[g.s]+=s.p}
  return a;
}
const ini=u=>((names[u]||"?").trim()[0]||"?").toUpperCase();
const isExpert=()=>!!me&&experts.includes(me);

function videoId(m){
  const v=videos.get(m.id);
  if(v&&/^https:\/\//.test(v)){
    try{const u=new URL(v);let id=null;
      if(/(^|\.)youtu\.be$/.test(u.hostname)) id=u.pathname.slice(1).split("/")[0];
      else if(/(^|\.)youtube\.com$/.test(u.hostname)) id=u.searchParams.get("v")||(u.pathname.match(/\/(shorts|embed|live)\/([\w-]{6,})/)||[])[2];
      if(id&&/^[\w-]{6,20}$/.test(id)) return id;
    }catch(e){}
  }
  return m.yt&&/^[\w-]{6,20}$/.test(m.yt)?m.yt:null;
}
function ytLink(m,gid){const id=videoId(m);if(!id) return null;const t=clips.get(gid);return `https://www.youtube.com/watch?v=${id}`+(t!=null?`&t=${t}s`:"")}
const fmtT=s=>s==null?"":`${Math.floor(s/60)}:${String(s%60).padStart(2,"0")}`;
const parseT=x=>{x=x.trim();if(!x) return null; // erlaubt 3:40, 3,40, 3.40, 3 40 oder 340
  let m=x.match(/^(\d{1,3})\s*[:.,;\-\s]\s*(\d{1,2})$/);if(m) return Number(m[2])>59?undefined:Number(m[1])*60+Number(m[2]);
  m=x.match(/^\d{1,5}$/);if(!m) return undefined;if(x.length<=2) return Number(x); // 45 = 0:45
  const sec=Number(x.slice(-2));return sec>59?undefined:Number(x.slice(0,-2))*60+sec};

function stats(){
  let all=0,done=0;for(const m of M) for(const g of m.g){all++;if(gs(g).done) done++}
  document.getElementById("sGoals").textContent=all;
  document.getElementById("sDone").textContent=online?done:"–";
}
function setRole(){
  const r=document.getElementById("role");
  if(!sb){r.textContent=setupMsg?"Nicht verbunden":"Verbinde …";return}
  r.textContent=me?`${isExpert()?names[me]||"Experte":"Konto"} · Konto`:cAcc?`${cAcc.name} · Konto`:"Anmelden";
}

const needsMe=m=>isExpert()&&m.g.length>0&&!isLocked(m.id)&&(m.g.some(g=>gs(g).mine===undefined)||canLock(m));
function openCount(md){let o=0,mine=0;for(const m of M) if(m.md===md&&(m.fin||isLiveWindow(m))){if(needsMe(m)) mine++;for(const g of m.g){const s=gs(g);if(!s.done) o++}}return {o,mine}}

function renderDays(){
  const mds=[...new Set(M.map(m=>m.md))];
  return `<div class="days" role="group" aria-label="Spieltag">`+mds.map(md=>{
    const {o,mine}=openCount(md), any=M.some(m=>m.md===md&&(m.fin||isLiveWindow(m)));
    const sub=!any?"offen":isExpert()?(mine?`${mine} für dich`:"✓ erledigt"):(o?`${o} offen`:"✓ fertig");
    return `<button data-day="${md}" aria-pressed="${md===day}"><span class="num">${md}.</span><small>${sub}</small></button>`}).join("")+`</div>`;
}

function renderGoal(m,g){
  const s=gs(g), side=g.s===0?m.h:m.a;
  const link=s.done?ytLink(m,g.id):null;
  const name=link?`<a href="${esc(link)}" target="_blank" rel="noopener">${esc(g.n)}</a>`:esc(g.n);
  const tags=(g.og?`<span class="tag">Eigentor</span>`:"")+(g.pen?`<span class="tag">Elfmeter</span>`:"");
  let res="";
  if(s.done) res=`<span class="gres">${s.pairs.map(([u,v])=>`<span class="card" title="${esc(names[u]||"Experte")}: ${v}">${v}<sub>${esc(ini(u))}</sub></span>`).join("")}<span class="pts">= ${de(s.p)}</span></span>`;
  else if(online&&showProv(s)) res=`<span class="gres prov" title="Vorläufig: ${s.pn} von 3 Experten haben abgestimmt">vorläufig Ø ${de(Math.round(s.pavg*10)/10)} <span class="pts">= ${de(s.pp)}</span> <small>${s.pn}/3</small></span>`;
  else if(online&&s.last) res=`<span class="gres wait">Schnitt nach dem Einloggen</span>`;
  else if(online) res=`<span class="gres wait">${s.count}/3 Experten</span>`;
  let tools="";
  if(isExpert()&&(m.fin||isLiveWindow(m))){
    tools=(isLocked(m.id)||iConf(m)?"":`<div class="rate" role="group" aria-label="Deine Note für ${esc(g.n)}">`+Array.from({length:11},(_,i)=>`<button data-g="${g.id}" data-m="${m.id}" data-v="${i}" aria-pressed="${s.mine===i}">${i}</button>`).join("")+`</div>`)+
      `<label class="clip">Stelle im Video (m:ss) <input inputmode="numeric" data-clip="${g.id}" value="${esc(fmtT(clips.get(g.id)))}" placeholder="1:42"></label>`;
  }
  const own=isExpert()&&!s.done&&s.mine!==undefined?` · deine Note ${s.mine}`:"";
  return `<div class="goal"><div class="gh"><span class="gmin">${g.min}'</span><span class="gname">${name}</span><span class="gside">${esc(sn(side))}${own}</span>${tags}${res}</div>${tools}${m.fin&&online?fanBox(g):""}${m.fin&&online?commentBox(g):""}</div>`;
}

const fanAvg=c=>de(Math.round(c.avg*10)/10);
function fanBox(g){
  const c=community.get(g.id), mine=myC.get(g.id);
  const line=c&&c.n?`<span class="fan">Community <b>${fanAvg(c)}</b> <small>(${c.n} ${c.n===1?"Stimme":"Stimmen"})</small></span>`:`<span class="fan">Community: noch keine Stimme</span>`;
  if(isExpert()) return `<div class="fanrow">${line}</div>`; // Experten stimmen nicht in der Community ab
  if(!cAcc) return `<div class="fanrow"><button class="fanbtn" data-clogin="1">Zum Abstimmen anmelden</button>${c&&c.n?`<span class="fan">${c.n} ${c.n===1?"Stimme":"Stimmen"} aus der Community</span>`:""}</div>`;
  if(mine!==undefined&&!cOpen.has(g.id)) return `<div class="fanrow">${line}<span class="fan">· deine Note ${mine}</span><button class="linkbtn" data-cedit="${g.id}">ändern</button></div>`;
  if(!cOpen.has(g.id)) return `<div class="fanrow"><button class="fanbtn" data-copen="${g.id}">Deine Community-Note</button>${c&&c.n?`<span class="fan">${c.n} ${c.n===1?"Stimme":"Stimmen"} aus der Community</span>`:""}</div>`;
  return `<div class="fanrate"><span class="fan">Deine Community-Note. Den Schnitt der Community siehst du danach.</span><div class="rate fan-r" role="group" aria-label="Deine Community-Note für ${esc(g.n)}">`+Array.from({length:11},(_,i)=>`<button data-cv="${g.id}" data-cval="${i}" aria-pressed="${mine===i}">${i}</button>`).join("")+`</div></div>`;
}

// Kommentare: aufklappbar unter jedem Tor, schreiben nur für angemeldete Mitglieder
const ago=d=>{const s=(Date.now()-new Date(d).getTime())/1000;if(s<60) return "gerade eben";if(s<3600) return `vor ${Math.floor(s/60)} Min.`;if(s<86400) return `vor ${Math.floor(s/3600)} Std.`;return new Date(d).toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit",year:"2-digit"})};
function commentBox(g){
  const n=cmCount.get(g.id)||0,open=cmOpen.has(g.id);
  const btn=`<button class="linkbtn cmtoggle" data-cm="${g.id}" aria-expanded="${open}">💬 ${n?`${n} ${n===1?"Kommentar":"Kommentare"}`:"Kommentieren"}</button>`;
  if(!open) return `<div class="cm">${btn}</div>`;
  const list=cmList.get(g.id);
  const ed=cmEdit.get(g.id);
  const items=!list?`<p class="wait">Lade …</p>`:list.length?list.map(c=>{const editing=ed&&ed.id===c.id&&c.own;
    return `<li><span class="cmh"><b>${esc(c.name)}</b>${c.is_expert?` <span class="cmx">Experte</span>`:""} <span class="wait">${esc(ago(c.created_at))}${c.edited_at?" · bearbeitet":""}</span>${c.own&&!editing?` <button class="linkbtn" data-cmedit="${c.id}" data-cmg="${g.id}">bearbeiten</button>`:""}${(c.own||isExpert())&&!editing?` <button class="linkbtn" data-cmdel="${c.id}" data-cmg="${g.id}">löschen</button>`:""}</span>${editing?`<form class="cmf" data-cmeditf="${g.id}"><textarea name="body" maxlength="500" rows="3" aria-label="Kommentar bearbeiten" required>${esc(ed.text)}</textarea><button class="btn" type="submit">Speichern</button><button class="linkbtn" type="button" data-cmcancel="${g.id}">Abbrechen</button></form>`:`<span class="cmb">${esc(c.body)}</span>`}</li>`}).join(""):`<p class="wait">Noch keine Kommentare.</p>`;
  const form=(me&&isExpert())||cAcc?`<form class="cmf" data-cmform="${g.id}"><textarea name="body" maxlength="500" rows="2" placeholder="Dein Kommentar zu diesem Tor" required>${esc(cmDraft.get(g.id)||"")}</textarea><button class="btn" type="submit">Senden</button></form>`:`<p class="wait"><button class="linkbtn" data-clogin="1">Anmelden</button>, um mitzureden.</p>`;
  return `<div class="cm">${btn}<ul class="cml">${items}</ul>${form}</div>`;
}
async function loadComments(gid){
  if(!sb) return;
  const {data,error}=await sb.rpc("goal_comments_list",{p_goal:gid,p_token:cAcc?cAcc.token:null});
  cmList.set(gid,error?[]:(data||[]));cmCount.set(gid,(data||[]).length);render();
}
function vidBox(m){const manual=videos.get(m.id)||"";return `<div class="vid"><input type="url" data-vid="${m.id}" value="${esc(manual)}" placeholder="${m.yt?"Automatisch gefunden. Anderen Link hier einfügen":"YouTube-Link zur Zusammenfassung"}" aria-label="YouTube-Link zur Zusammenfassung ${esc(sn(m.h))} gegen ${esc(sn(m.a))}"></div>`}
function renderMatch(m){
  const e=evalMatch(m);
  const live=isLiveWindow(m), last=m.g.at(-1);
  const real=m.fin?`${m.r[0]}:${m.r[1]}`:live?`${last?m.g.filter(g=>g.s===0).length:0}:${last?m.g.filter(g=>g.s===1).length:0}`:"–:–";
  const pm=e?null:provMatch(m);
  const ae=e?`<span class="ae">Ästhetik ${de(e[0])}:${de(e[1])}</span>`:pm?`<span class="ae prov">vorläufig ${de(pm[0])}:${de(pm[1])}</span>`:"";
  const id=videoId(m), manual=videos.get(m.id)||"";
  const vid=isExpert()&&m.fin?vidBox(m):"";
  const watch=id?`<a class="watch" href="https://www.youtube.com/watch?v=${esc(id)}" target="_blank" rel="noopener">▶ Zusammenfassung ansehen</a>`:"";
  const st=live?`<span class="livebadge">LIVE</span>`:!m.fin?"noch nicht gespielt":e?"fertig bewertet":m.g.length?"Bewertung läuft":"";
  const vidNote=m.fin&&!id&&m.g.length?" · noch kein Video":"";
  return `<article class="match"><div class="mh"><span class="t">${esc(sn(m.h))}</span><span class="score${e?" hasae":""}"><span class="real num">${real}</span>${ae}</span><span class="t t2">${esc(sn(m.a))}</span></div><div class="meta"><span>${when(m.d)}</span><span>${st}${vidNote}</span>${watch}</div>${m.g.length?matchGoals(m):vid}</article>`;
}
// Tore aufklappen: alle Spiele starten zugeklappt.
function matchOpen(m){
  return mOpen.has(m.id);
}
function matchGoals(m){
  const open=matchOpen(m),label=open?"Tore ausblenden":"Tore anzeigen";
  const st=needsMe(m)?`<span class="mst">noch offen</span>`:"";
  const btn=`<button class="mtog" data-mt="${m.id}" aria-expanded="${open}">${label}${st}<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M5 7.5l5 5 5-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button>`;
  if(!open) return btn;
  return btn+(isExpert()&&m.fin?vidBox(m):"")+m.g.map(g=>renderGoal(m,g)).join("")+lockBox(m)+btn;
}
function lockBox(m){
  if(!online||!m.fin) return "";
  if(isLocked(m.id)) return isExpert()?`<p class="conf done">✓ Spiel eingeloggt. Alle haben bestätigt, die Noten sind fest.</p>`:"";
  if(!isExpert()) return "";
  const cs=confirms.get(m.id)||new Set(), open=experts.filter(u=>!cs.has(u)&&u!==me).map(u=>esc(names[u]||"Experte"));
  const rest=open.length?` Noch nicht bestätigt: ${open.join(" und ")}.`:"";
  if(iConf(m)) return `<p class="conf done">✓ Du hast das Spiel bestätigt. Deine Noten sind fest.${rest} Wenn alle bestätigt haben, ist das Spiel eingeloggt.</p>`;
  if(canLock(m)) return `<div class="conf"><button class="btn" data-lock="${m.id}">Spiel bestätigen</button><span>Du hast alle Tore bewertet. Nach dem Bestätigen sind deine Noten fest. Wenn alle bestätigt haben, ist das Spiel eingeloggt.</span></div>`;
  const left=m.g.filter(g=>!(votes.get(g.id)||new Map()).has(me)).length;
  return `<p class="conf">Noch ${left} ${left===1?"Tor":"Tore"} ohne deine Note. Danach kannst du das Spiel hier bestätigen.</p>`;
  return "";
}

function topBox(){
  if(!sb&&setupMsg) return `<p class="note warn">${esc(setupMsg)}</p>`;
  if(!sb) return "";
  if(acctOpen&&(me||cAcc)) return `<form class="note login" id="acctForm"><strong>Dein Konto${cAcc?`: ${esc(cAcc.name)}`:me&&isExpert()?`: ${esc(names[me]||"Experte")}`:""}</strong><span class="wait">Passwort ändern</span><input type="password" name="old" autocomplete="current-password" placeholder="Aktuelles Passwort" required><input type="password" name="pw" autocomplete="new-password" placeholder="Neues Passwort (mindestens ${me?8:6} Zeichen)" minlength="${me?8:6}" required><button class="btn" type="submit">Passwort ändern</button><span id="acctMsg" class="wait"></span><button class="btn alt" type="button" data-logout="1">Abmelden</button></form>`;
  if(loginOpen&&!me&&!cAcc) return loginMode==="register"
    ?`<form class="note login" id="loginForm" data-mode="register"><strong>Registrieren</strong><span class="wait">Such dir einen Benutzernamen aus (3 bis 20 Zeichen, Buchstaben, Zahlen, Punkt, Strich). Deine Community-Noten werden dann deinem Namen zugeordnet und sind auf jedem Gerät da.</span><input name="user" autocomplete="username" placeholder="Benutzername" minlength="3" maxlength="20" required><input type="password" name="pw" autocomplete="new-password" placeholder="Passwort (mindestens 6 Zeichen)" minlength="6" required><button class="btn" type="submit">Registrieren</button><span id="loginMsg" class="wait"></span><button class="linkbtn" type="button" data-lmode="login">Schon registriert? Anmelden</button></form>`
    :`<form class="note login" id="loginForm" data-mode="login"><strong>Anmelden</strong><span class="wait">Community mit Benutzername, Experten mit ihrer E-Mail.</span><input name="user" autocomplete="username" placeholder="Benutzername oder E-Mail" required><input type="password" name="pw" autocomplete="current-password" placeholder="Passwort" required><button class="btn" type="submit">Anmelden</button><span id="loginMsg" class="wait"></span><button class="linkbtn" type="button" data-lmode="register">Neu hier? Mit Benutzername registrieren</button></form>`;
  if(!online&&!tried) return `<p class="note">Lade Bewertungen …</p>`;
  if(!online) return `<p class="note warn">Die Bewertungen konnten gerade nicht geladen werden. Es wird automatisch neu versucht.${lastErr?`<br><small>Fehler: ${esc(lastErr)}</small>`:""}</p>`;
  if(me&&!isExpert()) return `<p class="note warn">Du bist angemeldet, aber nicht als Experte eingetragen. Ein Experte kann dich in Supabase in die Tabelle „experts“ aufnehmen.</p>`;
  if(isExpert()){const others=experts.filter(u=>u!==me).map(u=>names[u]||"Experte");return `<p class="note">Du bewertest als ${esc(names[me]||"Experte")}${others.length?` mit ${esc(others.join(" und "))}`:""}. Den vorläufigen Schnitt siehst du, sobald du selbst abgestimmt hast, aber nur bis alle drei abgestimmt haben. Bist du mit allen Toren durch, bestätigst du das Spiel, dann sind deine Noten fest. Haben alle drei bestätigt, ist das Spiel eingeloggt.</p>`}
  return "";
}

function totd(md){ // Tor des Spieltags: Experten und Community
  const ms=M.filter(m=>m.md===md&&m.fin);let ex=null,co=null,open=false;
  for(const m of ms) for(const g of m.g){
    const s=gs(g);if(!s.done) open=true;
    if(s.done&&(!ex||s.avg>ex.s.avg)) ex={m,g,s};
    const c=community.get(g.id);if(c&&c.n){const w=c.avg;if(!co||w>co.w||(w===co.w&&c.n>co.c.n)) co={m,g,c,w}}
  }
  return {ex,co,open,any:ms.length>0};
}
function totdBox(){
  if(!online) return "";
  const t=totd(day);if(!t.any) return "";
  const who=x=>`${esc(x.g.n)} <small>${esc(sn(x.g.s===0?x.m.h:x.m.a))}, ${x.g.min}'</small>`;
  const vlink=x=>{const l=ytLink(x.m,x.g.id);return l?` <a class="watch" href="${esc(l)}" target="_blank" rel="noopener">▶ ansehen</a>`:""};
  const exHtml=t.ex?`<p class="tname">${who(t.ex)}</p><p class="tsub">Experten Ø ${de(Math.round(t.ex.s.avg*10)/10)} · ${t.ex.s.each.join(" / ")}${vlink(t.ex)}</p>`:`<p class="tsub">Noch kein Tor fertig bewertet.</p>`;
  const coHtml=t.co?`<p class="tname">${who(t.co)}</p><p class="tsub">Community Ø ${fanAvg(t.co.c)} · ${t.co.c.n} ${t.co.c.n===1?"Stimme":"Stimmen"}${vlink(t.co)}</p>`:`<p class="tsub">Noch keine Community-Stimmen. Stimm unten bei den Toren ab.</p>`;
  const same=t.ex&&t.co&&t.ex.g.id===t.co.g.id;
  return `<section class="totd" aria-label="Tor des ${day}. Spieltags"><h2>Tor des ${day}. Spieltags${t.open?` <small>Zwischenstand</small>`:""}</h2>${same?`<p class="agree">Experten und Community sind sich einig.</p>`:""}<div class="tgrid"><div class="tcell"><span class="tlabel">Experten</span>${exHtml}</div><div class="tcell"><span class="tlabel">Community</span>${coHtml}</div></div></section>`;
}

function renderSpiele(){
  const ms=M.filter(m=>m.md===day);
  view.innerHTML=topBox()+renderDays()+totdBox()+ms.map(renderMatch).join("");
  const c=view.querySelector(".days"),b=c&&c.querySelector("[aria-pressed=true]");
  if(b) c.scrollLeft=b.offsetLeft-c.offsetLeft-(c.clientWidth-b.offsetWidth)/2;
}

let sortBy="ae";
// Tabelle und Torjäger erscheinen erst, wenn alle Spiele bis zum vorletzten Spieltag eingeloggt sind (alle Experten haben bestätigt).
// Der aktuellste Spieltag (der neueste mit einem beendeten oder laufenden Spiel) darf noch offen sein.
function rankGate(){
  const cur=Math.max(0,...M.filter(m=>m.fin||isLiveWindow(m)).map(m=>m.md));
  const open=M.filter(m=>m.md<cur&&m.fin&&m.g.length>0&&!isLocked(m.id));
  return {ok:online&&!open.length,cur,open};
}
function gateNote(title,what){
  const {cur,open}=rankGate(),mds=[...new Set(open.map(m=>m.md))].sort((a,b)=>a-b);
  const why=!online?"Die Bewertungen werden noch geladen.":`Noch nicht eingeloggt: ${open.length===1?"1 Spiel":`${open.length} Spiele`} vom ${mds.map(x=>x+".").join(", ").replace(/, ([^,]*)$/," und $1")} Spieltag.`;
  view.innerHTML=`<h2>${title}</h2><p class="note">${what} erscheint, sobald alle Experten die Spiele bis zum ${cur-1}. Spieltag bewertet und bestätigt haben. Der aktuelle ${cur}. Spieltag darf noch offen sein. ${why}</p>`;
}
function standings(score){ // score(m) -> [heim, gast] oder null
  const T={};for(const m of M){T[m.h]??={t:m.h,sp:0,tf:0,ta:0,p:0};T[m.a]??={t:m.a,sp:0,tf:0,ta:0,p:0}}
  for(const m of M){const e=score(m);if(!e) continue;const h=T[m.h],a=T[m.a];h.sp++;a.sp++;h.tf+=e[0];h.ta+=e[1];a.tf+=e[1];a.ta+=e[0];
    if(e[0]>e[1]) h.p+=3; else if(e[0]<e[1]) a.p+=3; else {h.p++;a.p++}}
  const rows=Object.values(T).sort((x,y)=>y.p-x.p||(y.tf-y.ta)-(x.tf-x.ta)||y.tf-x.tf||sn(x.t).localeCompare(sn(y.t)));
  rows.forEach((r,i)=>r.rank=i+1);return Object.fromEntries(rows.map(r=>[r.t,r]));
}
function table(){
  if(!rankGate().ok) return gateNote("Ästhetiktabelle und echte Tabelle","Die Tabelle");
  const real=standings(m=>m.fin&&m.r?m.r:null);
  const ae=standings(evalMatch);
  let n=0,all=0;for(const m of M){if(!m.fin) continue;all++;if(evalMatch(m)) n++}
  // bei gleichen Ästhetik-Werten entscheidet der echte Platz
  const aeRank=Object.values(ae).sort((x,y)=>x.rank-y.rank||real[x.t].rank-real[y.t].rank);aeRank.forEach((r,i)=>r.rank=i+1);
  const rows=Object.keys(real).sort((x,y)=>sortBy==="real"?real[x].rank-real[y].rank:ae[x].rank-ae[y].rank);
  const diff=t=>{const d=real[t].rank-ae[t].rank;return d>0?`<span class="up" title="${d} Plätze besser als echt">▲${d}</span>`:d<0?`<span class="down" title="${-d} Plätze schlechter als echt">▼${-d}</span>`:`<span class="same">=</span>`};
  const body=rows.map(t=>{const a=ae[t],r=real[t];return `<tr><td class="r big">${sortBy==="real"?r.rank:a.rank}</td><td>${esc(sn(t))}</td><td class="r sun">${a.sp}</td><td class="r">${de(a.tf)}:${de(a.ta)}</td><td class="r big">${a.p}</td><td class="r sep">${r.rank}.</td><td class="r sun">${r.p}</td><td class="r">${diff(t)}</td></tr>`}).join("");
  view.innerHTML=`<h2>Ästhetiktabelle und echte Tabelle</h2><p class="note">Links die Ästhetiktabelle aus ${n} von ${all} fertig bewerteten Spielen, rechts die echte Bundesliga-Tabelle nach ${all} Spielen. ▲ heißt: In der Ästhetik steht der Verein besser als in Wirklichkeit.</p>
  <div class="seg" role="group" aria-label="Sortieren nach"><button data-sort="ae" aria-pressed="${sortBy==="ae"}">Nach Ästhetik</button><button data-sort="real" aria-pressed="${sortBy==="real"}">Nach echter Tabelle</button></div>
  <div class="scroll"><table><thead><tr><th class="r">#</th><th>Verein</th><th class="r sun">Sp</th><th class="r">Ästh. Tore</th><th class="r">Ästh. Pkt</th><th class="r sep">Echt</th><th class="r sun">Echt Pkt</th><th class="r">±</th></tr></thead><tbody>${body}</tbody></table></div>`;
}

let scMode="pts";
function scorers(){
  if(!rankGate().ok) return gateNote("Ästhetik-Torjäger","Die Torjägerliste");
  const S={},R={}; // R: echte Tore je Spieler, ohne Eigentore
  for(const m of M) for(const g of m.g){if(g.og) continue;const team=g.s===0?m.h:m.a,k=g.n+"|"+team;R[k]=(R[k]||0)+1;const s=gs(g);if(!s.done) continue;
    const r=S[k]||(S[k]={n:g.n,t:team,p:0,c:0,best:-1,sum:0});r.p+=s.p;r.c++;r.sum+=s.avg;r.best=Math.max(r.best,s.note)}
  for(const k in S) S[k].real=R[k]||S[k].c;
  const realTxt=" Die Spalte „Tore“ zeigt, wie viele Tore der Spieler in Wirklichkeit geschossen hat.";
  const MIN=1,seg=`<div class="seg" role="group" aria-label="Rangliste"><button data-sc="pts" aria-pressed="${scMode==="pts"}">Nach Toren</button><button data-sc="avg" aria-pressed="${scMode==="avg"}">Nach Notenschnitt</button></div>`;
  if(scMode==="avg"){
    const rows=Object.values(S).filter(r=>r.c>=MIN).map(r=>({...r,avg:r.sum/r.c})).sort((x,y)=>y.avg-x.avg||y.c-x.c||y.best-x.best||x.n.localeCompare(y.n)).slice(0,50);
    view.innerHTML=`<h2>Ästhetik-Torjäger</h2>${seg}<p class="note">Wer schießt die schönsten Tore? Gezählt wird der Durchschnitt der Expertennoten über alle fertig bewerteten Tore eines Spielers, ohne Eigentore. Bei gleichem Schnitt liegt vorn, wer mehr Tore hat.${realTxt}</p>`+
     (rows.length?`<div class="scroll"><table><thead><tr><th class="r">#</th><th>Spieler</th><th>Verein</th><th class="r" title="Tore in Wirklichkeit">Tore</th><th class="r sun">Beste Note</th><th class="r">Ø-Note</th></tr></thead><tbody>${rows.map((r,i)=>`<tr><td class="r">${i+1}</td><td>${esc(r.n)}</td><td>${esc(sn(r.t))}</td><td class="r">${r.real}</td><td class="r sun">${r.best}</td><td class="r big">${de(Math.round(r.avg*10)/10)}</td></tr>`).join("")}</tbody></table></div>`:`<p class="note">Noch kein Tor fertig bewertet.</p>`);
    return;
  }
  const rows=Object.values(S).sort((x,y)=>y.p-x.p||x.c-y.c||y.best-x.best||x.n.localeCompare(y.n)).slice(0,50);
  view.innerHTML=`<h2>Ästhetik-Torjäger</h2>${seg}<p class="note">Gezählt werden nur fertig bewertete Tore, ohne Eigentore. Jedes Tor zählt so viel wie seine Wertung. Bei Gleichstand liegt vorn, wer dafür weniger Tore brauchte. „echt“ zeigt, wie viele Tore der Spieler in Wirklichkeit geschossen hat.</p>`+
   (rows.length?`<div class="scroll"><table><thead><tr class="grp"><th colspan="3"></th><th class="sun"></th><th colspan="2" class="c">Tore</th></tr><tr><th class="r">#</th><th>Spieler</th><th>Verein</th><th class="r sun">Beste Note</th><th class="r" title="Tore in Wirklichkeit">echt</th><th class="r" title="Tore nach Ästhetik">Ästhetik</th></tr></thead><tbody>${rows.map((r,i)=>`<tr><td class="r">${i+1}</td><td>${esc(r.n)}</td><td>${esc(sn(r.t))}</td><td class="r sun">${r.best}</td><td class="r">${r.real}</td><td class="r big">${de(r.p)}</td></tr>`).join("")}</tbody></table></div>`:`<p class="note">Noch kein Tor fertig bewertet.</p>`);
}

function communityView(){
  const rows=[];let tot=0;
  for(const m of M) for(const g of m.g){const c=community.get(g.id);if(!c||!c.n) continue;tot+=c.n;rows.push({m,g,c,w:c.avg})}
  rows.sort((a,b)=>b.w-a.w||b.c.n-a.c.n);
  view.innerHTML=`<h2>Die schönsten Tore laut Community</h2><p class="note">Die schönsten Tore nach den Noten der Community, ${tot} Stimmen bisher. Gezählt wird der Durchschnitt aller Stimmen. Bei gleichem Schnitt liegt das Tor mit mehr Stimmen vorn.</p>`+
   (rows.length?`<div class="scroll"><table><thead><tr><th class="r">#</th><th>Tor</th><th class="sun">Spiel</th><th class="r">Community Ø</th><th class="r">Stimmen</th></tr></thead><tbody>${rows.slice(0,50).map((r,i)=>`<tr><td class="r">${i+1}</td><td>${esc(r.g.n)} <small class="wait">${r.g.min}'</small></td><td class="sun">${esc(sn(r.m.h))} – ${esc(sn(r.m.a))}</td><td class="r big">${fanAvg(r.c)}</td><td class="r">${r.c.n}</td></tr>`).join("")}</tbody></table></div>`:`<p class="note">Noch keine Community-Stimmen. Unter jedem Tor eines beendeten Spiels kannst du selbst abstimmen.</p>`);
}

const BIO=[
 {key:"andre",name:"André",club:"Schalke 04",color:"#0055a5",text:"Obwohl oder gerade weil er als Schalke-Fan leiderprobt ist, bewertet er strenger, als Felix Magath trainieren lässt."},
 {key:"tilman",name:"Tilman",club:"VfB Stuttgart",color:"#e32219",text:"Der Philosoph unter den VfB-Fans. Für ihn ist Dennis Bergkamp der größere holländische Künstler als Van Gogh."},
 {key:"chris",name:"Chris",club:"Stuttgarter Kickers",color:"#1d3f8f",text:"Vom Mainstream-Bayern-Fan zum Fußballromantiker bei den Stuttgarter Kickers. Für ihn ist der VAR der Gianni Infantino der Fußball-Ästhetik."}];
const keyOf=n=>(n||"").normalize("NFKD").replace(/[̀-ͯ]/g,"").toLowerCase().trim();
function expertsView(){
  // Statistik nur aus fertig bewerteten Toren (die sieht jeder)
  const st={};for(const u of experts) st[u]={n:0,sum:0,tens:0,zeros:0};
  for(const m of M) for(const g of m.g){const s=gs(g);if(!s.done) continue;for(const [u,v] of s.pairs){const x=st[u];if(!x) continue;x.n++;x.sum+=v;if(v===10) x.tens++;if(v===0) x.zeros++}}
  const avg=u=>st[u]&&st[u].n?st[u].sum/st[u].n:null;
  const rated=experts.filter(u=>avg(u)!=null);
  const strict=rated.length>1?rated.reduce((a,b)=>avg(b)<avg(a)?b:a):null, mild=rated.length>1?rated.reduce((a,b)=>avg(b)>avg(a)?b:a):null;
  const cards=BIO.map(b=>{
    const u=experts.find(x=>keyOf(names[x])===b.key), x=u?st[u]:null, a=u?avg(u):null;
    const badge=u&&u===strict?`<span class="badge">Strengster Experte</span>`:u&&u===mild?`<span class="badge">Gnädigster Experte</span>`:"";
    return `<article class="ex" style="--club:${b.color}"><div class="ini" aria-hidden="true">${b.name[0]}</div><h3>${esc(b.name)}</h3><p class="club">${esc(b.club)}</p>${badge}<p>${esc(b.text)}</p>
    <dl><div><dt>Bewertete Tore</dt><dd>${x?x.n:0}</dd></div><div><dt>Ø-Note</dt><dd>${a!=null?de(Math.round(a*10)/10):"–"}</dd></div><div><dt>Zehner</dt><dd>${x?x.tens:0}</dd></div></dl></article>`}).join("");
  let vs="";
  if(isExpert()){
    if(!visitStats) vs=`<h2>Besucher</h2><p class="note">Lade Besucherzahlen …</p>`;
    else if(visitStats.error) vs=`<h2>Besucher</h2><p class="note warn">Besucherzahlen konnten nicht geladen werden.</p>`;
    else{const d=visitStats.rows,sum=(a,k)=>a.reduce((x,r)=>x+r[k],0),last7=d.slice(0,7);
      vs=`<h2>Besucher <small class="wait">(nur für Experten sichtbar)</small></h2><p class="note">Ein Besucher ist ein Gerät pro Tag. Aufrufe zählt jedes Öffnen der Seite.</p>
      <div class="vstats"><div><b>${d[0]&&d[0].day===todayStr()?d[0].besucher:0}</b>heute</div><div><b>${sum(last7,"besucher")}</b>letzte 7 Tage</div><div><b>${sum(d,"aufrufe")}</b>Aufrufe gesamt</div></div>`+
      (d.length?`<div class="scroll"><table><thead><tr><th>Tag</th><th class="r">Besucher</th><th class="r">Aufrufe</th></tr></thead><tbody>${d.slice(0,30).map(r=>`<tr><td>${esc(r.day.split("-").reverse().join("."))}</td><td class="r">${r.besucher}</td><td class="r">${r.aufrufe}</td></tr>`).join("")}</tbody></table></div>`:"");}
  }
  let us="";
  if(isExpert()){
    if(!userStats) us=`<h2>Community-Konten</h2><p class="note">Lade Konten …</p>`;
    else if(userStats.error) us=`<h2>Community-Konten</h2><p class="note warn">Konten konnten nicht geladen werden.</p>`;
    else{const u=userStats.rows;
      us=`<h2>Community-Konten <small class="wait">(nur für Experten sichtbar)</small></h2><div class="vstats"><div><b>${u.length}</b>Konten</div><div><b>${u.filter(r=>r.stimmen>0).length}</b>haben abgestimmt</div><div><b>${u.reduce((a,r)=>a+r.stimmen,0)}</b>Noten gesamt</div></div>`+
      (u.length?`<div class="scroll"><table><thead><tr><th>Benutzername</th><th>Registriert</th><th class="r">Noten</th></tr></thead><tbody>${u.map(r=>`<tr><td>${esc(r.username)}</td><td>${esc(r.seit)}</td><td class="r">${r.stimmen}</td></tr>`).join("")}</tbody></table></div>`:`<p class="note">Noch niemand registriert.</p>`);}
  }
  view.innerHTML=`<h2>Die drei Experten</h2><p class="note">Die Zahlen zählen nur Tore, die alle drei schon bewertet haben.</p><div class="experts">${cards}</div>${vs}${us}`;
  if(isExpert()&&!visitStats) loadVisits();
  if(isExpert()&&!userStats) loadUsers();
}

const todayStr=()=>new Date().toLocaleDateString("sv-SE",{timeZone:"Europe/Berlin"});
async function loadUsers(){
  if(!sb) return;
  const {data,error}=await sb.rpc("community_user_stats");
  userStats=error?{error:true}:{rows:(data||[]).map(r=>({username:String(r.username),seit:new Date(r.created_at).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short",timeZone:"Europe/Berlin"}),stimmen:Number(r.stimmen)||0}))};
  if((location.hash||"").slice(1)==="experten") render();
}
async function loadVisits(){
  if(!sb) return;
  const {data,error}=await sb.rpc("visit_stats");
  visitStats=error?{error:true}:{rows:(data||[]).map(r=>({day:String(r.day),besucher:Number(r.besucher)||0,aufrufe:Number(r.aufrufe)||0}))};
  if((location.hash||"").slice(1)==="experten") render();
}

function rules(){
  view.innerHTML=`<div class="rules"><h2>So wird bewertet</h2><ol><li>Jeder der drei Experten gibt jedem Tor eine Note von 0 bis 10, nur nach Ästhetik.</li><li>Aus den drei Noten wird der Durchschnitt gebildet und auf eine ganze Note gerundet.</li><li>Die Note bestimmt, wie viel das Tor zählt:</li></ol>
  <table class="ptab"><thead><tr><th>Note</th><th class="r">Das Tor zählt</th></tr></thead><tbody><tr><td>0</td><td class="r">0 Tore</td></tr><tr><td>1 bis 3</td><td class="r">0,5 Tore</td></tr><tr><td>4 bis 6</td><td class="r">1 Tor</td></tr><tr><td>7 bis 9</td><td class="r">1,5 Tore</td></tr><tr><td>10</td><td class="r">2 Tore</td></tr></tbody></table>
  <h2>Korrigiertes Ergebnis</h2><p>Statt 1 zählt jedes Tor so viel wie seine Wertung. Eigentore zählen für die Mannschaft, die davon profitiert. Aus den korrigierten Ergebnissen entstehen Ästhetiktabelle (3 Punkte für einen Sieg, 1 für ein Unentschieden) und Torjägerliste. Beide erscheinen erst, wenn alle drei Experten alle Spiele bis zum vorletzten Spieltag bestätigt haben. Der aktuelle Spieltag darf noch offen sein.</p>
  <h2>Wer sieht was</h2><p>Sobald ein Experte abgestimmt hat, erscheint ein vorläufiges Ergebnis in Grau: der Schnitt der bisherigen Noten, aber nicht, wer was gegeben hat. Haben alle drei Experten ein Tor bewertet, sehen sie den Schnitt erst nach dem Einloggen. Ein Experte sieht das vorläufige Ergebnis eines Tores erst, wenn er selbst abgestimmt hat, damit sich niemand beeinflussen lässt. Hat ein Experte alle Tore eines Spiels bewertet, bestätigt er das Spiel. Bis dahin kann er seine Noten ändern, danach sind sie fest. Haben alle drei bestätigt, ist das Spiel eingeloggt. Die einzelnen Noten mit Kürzel erscheinen, wenn das Spiel eingeloggt ist. Unbewertete Tore zählen im vorläufigen Ergebnis normal als 1 Tor. Ist ein Tor fertig bewertet, führt ein Tipp auf den Torschützen zum Zusammenfassungsvideo, an die Stelle des Tores, sobald ein Experte sie eingetragen hat.</p>
  <h2>Die Community-Note</h2><p>Jeder Besucher kann jedem Tor eines beendeten Spiels selbst eine Note von 0 bis 10 geben, eine Stimme pro Tor, später änderbar. Dafür meldest du dich oben über „Anmelden“ mit einem Benutzernamen an oder registrierst dich neu. Deine Noten hast du dann auf jedem Gerät dabei. Eine Anmeldung gilt 30 Tage. Experten melden sich über denselben Knopf mit ihrer E-Mail an und werden automatisch als Experten erkannt. Den Schnitt der Community siehst du erst nach deiner eigenen Stimme. Die Community-Note zählt nicht für Ästhetiktabelle und Torjäger. Dafür gibt es den eigenen Bereich „Community“ mit den schönsten Toren laut Community.</p>
  <h2>Kommentare</h2><p>Unter jedem Tor eines beendeten Spiels kann jedes angemeldete Mitglied einen Kommentar schreiben, Gäste können mitlesen. Kommentare von Experten sind markiert. Eigene Kommentare kannst du bearbeiten und löschen, die Experten können jeden Kommentar löschen.</p><h2>Tor des Spieltags</h2><p>Für jeden Spieltag gibt es zwei Tore des Spieltags. Bei den Experten gewinnt das fertig bewertete Tor mit dem höchsten Schnitt der drei Noten. In der Community gewinnt das Tor mit dem besten Durchschnitt der Community-Noten. Bei Gleichstand gewinnt das Tor mit mehr Stimmen bzw. das frühere Tor. Solange noch abgestimmt wird, ist es ein Zwischenstand.</p></div>`;
}

function route(){
  let h=(location.hash||"#spieltag").slice(1);if(h==="spiele") h="spieltag";
  document.querySelectorAll("nav a").forEach(a=>a.setAttribute("aria-current",a.getAttribute("href")==="#"+h?"page":"false"));
  if(!M.length) return;
  if(h==="tabelle") table(); else if(h==="torjaeger") scorers(); else if(h==="experten") expertsView(); else if(h==="community"||h==="fans") communityView(); else if(h==="regeln") rules(); else renderSpiele();
  stats();setRole();
}
const typing=()=>view.contains(document.activeElement)&&/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName);
function render(){if(typing()){pending=true;return}const y=window.scrollY;route();window.scrollTo(0,y)}
view.addEventListener("focusout",()=>setTimeout(()=>{if(pending&&!typing()){pending=false;render()}},0));
addEventListener("hashchange",route);

function pickDay(){
  const lv=M.find(isLiveWindow);if(lv) return lv.md;
  const fin=M.filter(m=>m.fin).map(m=>m.md);if(!fin.length) return M[0]?.md??1;
  return Math.max(...fin);
}
function openLogin(mode){loginMode=mode;loginOpen=true;if(location.hash&&location.hash!=="#spieltag"&&location.hash!=="#spiele") location.hash="#spieltag";render();window.scrollTo(0,0);const f=document.querySelector('#loginForm input');if(f) f.focus()}
function flash(msg){const p=document.createElement("p");p.className="note warn";p.textContent=msg;view.prepend(p);setTimeout(()=>p.remove(),5000)}

document.getElementById("role").addEventListener("click",async()=>{
  if(!sb) return;
  if(me||cAcc){acctOpen=!acctOpen;if(location.hash&&location.hash!=="#spieltag"&&location.hash!=="#spiele") location.hash="#spieltag"; else route();window.scrollTo(0,0);return}
  loginOpen=!loginOpen;loginMode="login";if(location.hash&&location.hash!=="#spieltag"&&location.hash!=="#spiele") location.hash="#spieltag"; else route();
  const f=document.querySelector('#loginForm input');if(f) f.focus();
});

// Prüft, ob ein Passwort schon in Datenlecks aufgetaucht ist (haveibeenpwned.com). Verschickt nur die ersten 5 Zeichen eines Hashwerts, nie das Passwort.
async function pwned(pw){
  try{const h=[...new Uint8Array(await crypto.subtle.digest("SHA-1",new TextEncoder().encode(pw)))].map(b=>b.toString(16).padStart(2,"0")).join("").toUpperCase();
    const r=await timeout(fetch(`https://api.pwnedpasswords.com/range/${h.slice(0,5)}`),5000);if(!r.ok) return false;
    const rest=h.slice(5);return (await r.text()).split("\n").some(l=>l.split(":")[0].trim()===rest&&Number(l.split(":")[1])>0);
  }catch(e){return false}
}
const PWNED="Dieses Passwort ist schon in öffentlichen Datenlecks aufgetaucht. Bitte nimm ein anderes.";
view.addEventListener("submit",async ev=>{
  if(ev.target.dataset.cmeditf){ev.preventDefault();const g=Number(ev.target.dataset.cmeditf),x=cmEdit.get(g),body=ev.target.querySelector("textarea").value.trim();if(!x||!body) return;
    const btn=ev.target.querySelector("button[type=submit]");btn.disabled=true;
    const {error}=await sb.rpc("comment_edit",{p_id:x.id,p_body:body,p_token:cAcc?cAcc.token:null});
    btn.disabled=false;
    if(error){const t=String(error.message||"");
      if(/not_logged_in/.test(t)&&cAcc){setAccount(null);openLogin("login");flash("Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.");return}
      flash(/body_blocked/.test(t)?"Bitte bleib fair: Dein Kommentar enthält ein Wort, das hier nicht erlaubt ist.":/body_invalid/.test(t)?"Ein Kommentar darf höchstens 500 Zeichen haben.":"Deine Änderung wurde nicht gespeichert. Bitte noch einmal versuchen.");return}
    cmEdit.delete(g);await loadComments(g);return}
  if(ev.target.dataset.cmform){ev.preventDefault();const g=Number(ev.target.dataset.cmform),ta=ev.target.querySelector("textarea"),body=ta.value.trim();if(!body) return;
    const btn=ev.target.querySelector("button");btn.disabled=true;
    const {error}=await sb.rpc("comment_add",{p_goal:g,p_body:body,p_token:cAcc?cAcc.token:null});
    btn.disabled=false;
    if(error){const t=String(error.message||"");
      if(/not_logged_in/.test(t)&&cAcc){setAccount(null);openLogin("login");flash("Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.");return}
      flash(/body_blocked/.test(t)?"Bitte bleib fair: Dein Kommentar enthält ein Wort, das hier nicht erlaubt ist.":/too_many/.test(t)?"Du hast gerade sehr viele Kommentare geschrieben. Bitte warte ein paar Minuten.":/body_invalid/.test(t)?"Ein Kommentar darf höchstens 500 Zeichen haben.":"Dein Kommentar wurde nicht gespeichert. Bitte noch einmal versuchen.");return}
    ta.value="";cmDraft.delete(g);await loadComments(g);return}
  if(ev.target.id==="acctForm"){
    ev.preventDefault();
    const f=new FormData(ev.target),msg=document.getElementById("acctMsg"),old=String(f.get("old")||""),pw=String(f.get("pw")||"");
    if(pw===old){msg.textContent="Das neue Passwort ist dasselbe wie das alte.";return}
    msg.textContent="Prüfe …";
    if(await pwned(pw)){msg.textContent=PWNED;return}
    if(cAcc){
      const {error}=await sb.rpc("community_change_password",{p_token:cAcc.token,p_old:old,p_new:pw});
      if(error){const t=String(error.message||"");
        if(/session_invalid/.test(t)){setAccount(null);acctOpen=false;openLogin("login");flash("Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.");return}
        msg.textContent=/old_wrong/.test(t)?"Das aktuelle Passwort stimmt nicht.":/pw_short/.test(t)?"Das neue Passwort braucht mindestens 6 Zeichen.":/locked/.test(t)?"Zu viele Fehlversuche. Bitte in 5 Minuten noch einmal versuchen.":"Ändern hat nicht geklappt. Bitte noch einmal versuchen.";return}
    }else if(me){
      let email=null;try{email=(await sb.auth.getUser()).data.user.email}catch(e){}
      if(!email){msg.textContent="Ändern hat nicht geklappt. Bitte neu anmelden und noch einmal versuchen.";return}
      // erst das aktuelle Passwort prüfen (frische Anmeldung), dann ändern
      const a=await sb.auth.signInWithPassword({email,password:old});
      if(a.error){msg.textContent="Das aktuelle Passwort stimmt nicht.";return}
      const {error}=await sb.auth.updateUser({password:pw});
      if(error){msg.textContent=/weak|short|least/i.test(error.message||"")?"Das neue Passwort ist zu schwach. Nimm mindestens 8 Zeichen.":"Ändern hat nicht geklappt: "+(error.message||"unbekannter Fehler");return}
    }
    acctOpen=false;render();flash("Dein Passwort ist geändert.");return;
  }
  if(ev.target.id!=="loginForm") return;
  ev.preventDefault();
  const f=new FormData(ev.target),msg=document.getElementById("loginMsg"),reg=ev.target.dataset.mode==="register";
  const u=String(f.get("user")||"").trim(),pw=String(f.get("pw")||"");
  const slow=e=>/Zeitüberschreitung/.test(e&&e.message||"");
  if(!reg&&u.includes("@")){ // Experten: Anmeldung mit E-Mail wie bisher
    msg.textContent="Melde an …";
    let error;
    try{({error}=await timeout(sb.auth.signInWithPassword({email:u,password:pw})))}catch(e){error=e}
    if(error){msg.textContent=slow(error)?"Keine Antwort vom Server. Bitte Seite neu laden und noch einmal versuchen.":"Anmeldung fehlgeschlagen. E-Mail oder Passwort stimmt nicht.";return}
    loginOpen=false;return;
  }
  // Community: Benutzername und Passwort
  msg.textContent=reg?"Registriere …":"Melde an …";
  if(reg&&await pwned(pw)){msg.textContent=PWNED;return}
  let data,error;
  try{({data,error}=await timeout(reg?sb.rpc("community_signup",{p_username:u,p_password:pw,p_device:DEVICE()}):sb.rpc("community_signin",{p_username:u,p_password:pw})))}catch(e){error=e}
  const row=Array.isArray(data)?data[0]:null;
  if(error||!row){const t=String(error&&error.message||"");
    msg.textContent=slow(error)?"Keine Antwort vom Server. Bitte noch einmal versuchen.":
      /name_taken/.test(t)?"Den Benutzernamen gibt es schon. Bitte einen anderen wählen.":
      /name_blocked/.test(t)?"Dieser Benutzername ist nicht erlaubt. Bitte wähle einen anderen.":
      /name_invalid/.test(t)?"Der Benutzername braucht 3 bis 20 Zeichen: Buchstaben, Zahlen, Punkt, Strich oder Unterstrich.":
      /pw_short/.test(t)?"Das Passwort braucht mindestens 6 Zeichen.":
      /locked/.test(t)?"Zu viele Fehlversuche. Bitte in 5 Minuten noch einmal versuchen.":
      reg?"Registrieren hat nicht geklappt. Bitte noch einmal versuchen.":"Anmeldung fehlgeschlagen. Benutzername oder Passwort stimmt nicht.";
    return}
  setAccount({token:row.token,name:row.username});
  loginOpen=false;dayChosen=false;day=pickDay();
  await loadCommunity();render();
});

view.addEventListener("click",async ev=>{
  const mt=ev.target.closest("[data-mt]");
  if(mt){const id=Number(mt.dataset.mt),was=mt.getAttribute("aria-expanded")==="true";
    if(was){mOpen.delete(id);mShut.add(id)}else{mShut.delete(id);mOpen.add(id)}
    render();
    if(was){const c=[...document.querySelectorAll("[data-mt]")].find(b=>Number(b.dataset.mt)===id);if(c){const top=c.closest(".match").getBoundingClientRect().top;if(top<0) c.closest(".match").scrollIntoView({block:"start"})}}
    return}
  if(ev.target.closest("[data-clogin]")){openLogin("login");return}
  const cmt=ev.target.closest("[data-cm]");if(cmt){const g=Number(cmt.dataset.cm);if(cmOpen.has(g)) cmOpen.delete(g); else{cmOpen.add(g);loadComments(g)}render();return}
  const cme=ev.target.closest("[data-cmedit]");if(cme){const g=Number(cme.dataset.cmg),id=Number(cme.dataset.cmedit),c=(cmList.get(g)||[]).find(x=>Number(x.id)===id);if(!c) return;
    cmEdit.set(g,{id:c.id,text:c.body});render();const ta=document.querySelector(`[data-cmeditf="${g}"] textarea`);if(ta){ta.focus();ta.setSelectionRange(ta.value.length,ta.value.length)}return}
  const cmc=ev.target.closest("[data-cmcancel]");if(cmc){cmEdit.delete(Number(cmc.dataset.cmcancel));render();return}
  const cmd=ev.target.closest("[data-cmdel]");if(cmd){const g=Number(cmd.dataset.cmg);
    const {error}=await sb.rpc("comment_delete",{p_id:Number(cmd.dataset.cmdel),p_token:cAcc?cAcc.token:null});
    if(error) flash("Löschen hat nicht geklappt.");await loadComments(g);return}
  if(ev.target.closest("[data-logout]")){acctOpen=false;
    if(me){await sb.auth.signOut();return}
    if(cAcc){const t=cAcc.token;setAccount(null);sb.rpc("community_logout",{p_token:t}).then(()=>{},()=>{});dayChosen=false;day=pickDay();await loadCommunity();render()}
    return}
  const lm=ev.target.closest("[data-lmode]");if(lm){loginMode=lm.dataset.lmode;render();const f=document.querySelector('#loginForm input');if(f) f.focus();return}
  const d=ev.target.closest("[data-day]");if(d){day=Number(d.dataset.day);dayChosen=true;render();return}
  const so=ev.target.closest("[data-sort]");if(so){sortBy=so.dataset.sort;render();return}
  const sc=ev.target.closest("[data-sc]");if(sc){scMode=sc.dataset.sc;render();return}
  const co=ev.target.closest("[data-copen]");if(co){cOpen.add(Number(co.dataset.copen));render();return}
  const ce=ev.target.closest("[data-cedit]");if(ce){cOpen.add(Number(ce.dataset.cedit));render();return}
  const cv=ev.target.closest("[data-cv]");
  if(cv&&sb&&!isExpert()&&cAcc){const g=Number(cv.dataset.cv),v=Number(cv.dataset.cval);
    cv.parentElement.querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",b===cv));
    const {error}=await sb.rpc("community_vote_auth",{p_token:cAcc.token,p_goal:g,p_score:v});
    if(error&&/session_invalid/.test(error.message||"")){setAccount(null);openLogin("login");flash("Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.");return}
    if(error){flash("Deine Community-Note wurde nicht gespeichert. Bitte nochmal tippen.");return}
    myC.set(g,v);cOpen.delete(g);await loadCommunity();render();return}
  const lk=ev.target.closest("[data-lock]");
  if(lk&&sb&&isExpert()){const mid=Number(lk.dataset.lock);lk.disabled=true;
    const {error}=await sb.from("match_confirms").insert({match_id:mid,user_id:me});
    if(error&&error.code!=="23505"){lk.disabled=false;flash("Bestätigen hat nicht geklappt. Bitte nochmal tippen.");return}
    const cs=confirms.get(mid)||new Set();cs.add(me);confirms.set(mid,cs);await loadDb();return}
  const r=ev.target.closest("[data-v]");
  if(r&&sb&&isExpert()){const g=Number(r.dataset.g),v=Number(r.dataset.v);mOpen.add(Number(r.dataset.m));mShut.delete(Number(r.dataset.m));
    r.parentElement.querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",b===r));
    const {error}=await sb.from("votes").upsert({goal_id:g,match_id:Number(r.dataset.m),user_id:me,score:v,updated_at:new Date().toISOString()},{onConflict:"goal_id,user_id"});
    if(error){flash("Speichern hat nicht geklappt. Bitte nochmal tippen.");return}
    await loadDb();}
});
view.addEventListener("change",async ev=>{
  const t=ev.target;if(!sb||!isExpert()) return;
  if(t.dataset.vid){const v=t.value.trim();
    if(!v){return}
    if(!/^https:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//.test(v)){flash("Bitte einen YouTube-Link einfügen, der mit https:// beginnt.");return}
    const {error}=await sb.from("videos").upsert({match_id:Number(t.dataset.vid),url:v},{onConflict:"match_id"});
    if(error) flash("Link nicht gespeichert."); else loadDb();}
  if(t.dataset.clip){const s=parseT(t.value);if(s===undefined){flash("Stelle bitte als Minuten und Sekunden eingeben, z. B. 1:42, 1,42 oder 142.");return}
    if(s===null) return;
    const {error}=await sb.from("clips").upsert({goal_id:Number(t.dataset.clip),seconds:s},{onConflict:"goal_id"});
    if(error) flash("Stelle nicht gespeichert."); else loadDb();}
});

const timeout=(p,ms=15000)=>Promise.race([p,new Promise((_,rej)=>setTimeout(()=>rej(new Error("Zeitüberschreitung: Die Datenbank hat nicht geantwortet")),ms))]);
async function all(q){ // holt alle Zeilen, auch über 1000 hinaus
  const out=[];for(let i=0;;i+=1000){const {data,error}=await q().range(i,i+999);if(error) throw error;out.push(...data);if(data.length<1000) return out}
}
async function loadCommunity(){
  if(!sb) return;
  try{
    const [cs,mine]=await timeout(Promise.all([sb.rpc("community_scores"),cAcc?sb.rpc("my_community_votes_auth",{p_token:cAcc.token}):Promise.resolve({data:[],error:null})]));
    sb.rpc("comment_counts").then(({data,error})=>{if(error) return;cmCount.clear();for(const x of data||[]) cmCount.set(Number(x.goal_id),x.n)},()=>{});
    if(!cs.error){community.clear();for(const x of cs.data||[]) community.set(Number(x.goal_id),{n:x.n,avg:Number(x.avg)})}
    if(!mine.error){myC.clear();for(const x of mine.data||[]) myC.set(Number(x.goal_id),x.score)}
  }catch(e){}
}
let loading=false;
async function loadDb(){
  if(!sb||loading) return;loading=true;
  try{
    const pr=await timeout(sb.rpc("provisional_scores").then(r=>r.error?[]:r.data||[],()=>[]));
    prov.clear();for(const x of pr) prov.set(Number(x.goal_id),{n:x.n,avg:Number(x.avg_score)});
    const [ex,vs,cn,cl,vi,lk,lv,mc]=await timeout(Promise.all([
      all(()=>sb.from("experts").select("user_id,name").order("user_id")),
      all(()=>sb.from("votes").select("goal_id,user_id,score").order("goal_id")),
      sb.rpc("vote_counts").then(r=>{if(r.error) throw r.error;return r.data}),
      all(()=>sb.from("clips").select("goal_id,seconds").order("goal_id")),
      all(()=>sb.from("videos").select("match_id,url").order("match_id")),
      all(()=>sb.from("match_locks").select("match_id,user_id").order("match_id")),
      sb.rpc("match_last_voter").then(r=>r.error?[]:r.data||[],()=>[]),
      all(()=>sb.from("match_confirms").select("match_id,user_id").order("match_id")).catch(()=>[])]));
    experts=ex.map(x=>x.user_id);names={};for(const x of ex) names[x.user_id]=x.name;
    votes.clear();for(const x of vs){if(!experts.includes(x.user_id)) continue;const m=votes.get(x.goal_id)||new Map();m.set(x.user_id,x.score);votes.set(x.goal_id,m)}
    counts.clear();for(const x of cn||[]) counts.set(Number(x.goal_id),x.n);
    clips.clear();for(const x of cl) clips.set(Number(x.goal_id),x.seconds);
    videos.clear();for(const x of vi) videos.set(Number(x.match_id),x.url);
    locked.clear();for(const x of lk) locked.set(Number(x.match_id),x.user_id);
    lastVoter.clear();for(const x of lv) lastVoter.set(Number(x.match_id),x.user_id);
    confirms.clear();for(const x of mc){const k=Number(x.match_id),c=confirms.get(k)||new Set();c.add(x.user_id);confirms.set(k,c)}
    await loadCommunity();
    online=true;tried=true;lastErr="";
  }catch(e){online=false;tried=true;lastErr=[e&&e.code,e&&(e.message||e.msg||e.error_description),e&&e.hint].filter(Boolean).join(" · ")||String(e)}
  loading=false;
  if(!dayChosen) day=pickDay();
  render();
}

// ---------- Live: Tore während des Spieltags direkt von OpenLigaDB ----------
const kick=m=>new Date(m.d).getTime();
const isLiveWindow=m=>!m.fin&&Date.now()>=kick(m)-60000&&Date.now()<=kick(m)+3*3600e3;
function cleanName(n){n=(n||"").trim()||"Unbekannt";if(n.includes(",")){const [l,f]=n.split(",",2).map(x=>x.trim());n=`${f} ${l}`}
  if(n.length>2&&n[1]==="."&&n[2]!==" ") n=n.slice(0,2)+" "+n.slice(2);return n.replace(/\s+/g," ").trim()}
function convertOLG(raw){
  return raw.map(m=>{let p=[0,0];const goals=[...(m.goals||[])].sort((a,b)=>((a.scoreTeam1||0)+(a.scoreTeam2||0))-((b.scoreTeam1||0)+(b.scoreTeam2||0))||(a.matchMinute||0)-(b.matchMinute||0)).map(g=>{
      const s1=g.scoreTeam1||0,s2=g.scoreTeam2||0;const side=(s1===p[0]+1&&s2===p[1])?0:(s1===p[0]&&s2===p[1]+1)?1:(s1>p[0]?0:1);p=[s1,s2];
      return {id:g.goalID,min:g.matchMinute||0,n:cleanName(g.goalGetterName),s:side,og:!!g.isOwnGoal,pen:!!g.isPenalty}});
    const res=(m.matchResults||[]).find(r=>r.resultTypeID===2),fin=!!m.matchIsFinished;
    return {id:m.matchID,md:m.group.groupOrderID,d:m.matchDateTime,h:m.team1.teamName,a:m.team2.teamName,fin,r:res?[res.pointsTeam1,res.pointsTeam2]:(fin?p:null),g:goals}});
}
let liveTimer=null,liveOk=true;
async function liveTick(){
  clearTimeout(liveTimer);
  const soon=M.filter(m=>!m.fin&&Math.abs(Date.now()-kick(m))<4*3600e3);
  if(!soon.length||!liveOk){liveTimer=setTimeout(liveTick,10*60e3);return}
  const md=soon[0].md, season=Number(M[0].d.slice(0,4));
  try{
    const r=await fetch(`https://api.openligadb.de/getmatchdata/bl1/${season}/${md}`,{cache:"no-store"});
    if(!r.ok) throw new Error(r.status);
    const fresh=convertOLG(await r.json());let changed=false;
    for(const f of fresh){const i=M.findIndex(m=>m.id===f.id);if(i<0) continue;const o=M[i];
      if(JSON.stringify([o.fin,o.r,o.g])!==JSON.stringify([f.fin,f.r,f.g])){M[i]={...o,fin:f.fin,r:f.r,g:f.g};changed=true}}
    if(changed) render();
  }catch(e){liveOk=false;setTimeout(()=>{liveOk=true},30*60e3)}
  if(M.some(isLiveWindow)){render();liveTimer=setTimeout(liveTick,60e3)} else liveTimer=setTimeout(liveTick,5*60e3);
}

async function start(){
  try{
    const r=await fetch("matches.json",{cache:"no-cache"});M=await r.json();
    const lm=r.headers.get("last-modified");if(lm) document.getElementById("stand").textContent="Stand: "+new Date(lm).toLocaleString("de-DE",{dateStyle:"short",timeStyle:"short"})+".";
  }catch(e){view.innerHTML=`<p class="note warn">Die Spieldaten konnten nicht geladen werden. Bitte Seite neu laden.</p>`;return}
  day=pickDay();route();
  if(!CFG.url||!CFG.key) setupMsg="Die App ist noch nicht mit der Datenbank verbunden. Trage in config.js die Supabase-Adresse und den Schlüssel ein.";
  else if(!window.supabase) setupMsg="Die Datenbank-Bibliothek (supabase.js) konnte nicht geladen werden. Prüfe, ob supabase.js und 591.supabase.js im Repository liegen, und lade die Seite neu.";
  if(setupMsg){setRole();route();liveTick();return}
  try{
    sb=window.supabase.createClient(CFG.url,CFG.key,{auth:{lock:async(_name,_timeout,fn)=>await fn()}});
    const {data}=await sb.auth.getSession();me=data.session?.user?.id||null;
  }catch(e){sb=null;setupMsg="Verbindung zur Datenbank fehlgeschlagen: "+(e&&e.message||e);setRole();route();liveTick();return}
  sb.rpc("log_visit",{p_visitor:VOTER}).then(()=>{},()=>{}); // Besucherzähler, einmal pro Seitenaufruf
  if(cAcc) sb.rpc("community_me",{p_token:cAcc.token}).then(({data,error})=>{if(!error&&!(data&&data.length)){setAccount(null);myC.clear();render()}},()=>{}); // abgelaufene Anmeldung erkennen
  render(); // zeigt "Lade Bewertungen …", bis die Datenbank antwortet
  sb.auth.onAuthStateChange((_e,session)=>{const id=session?.user?.id||null;if(id!==me){me=id;dayChosen=false;visitStats=null;userStats=null;loadDb()}});
  await loadDb();
  liveTick();
  setInterval(()=>{if(document.visibilityState==="visible") loadDb()},60000);
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="visible") loadDb()});
}
start();
}
