/** The overview for the operator. In German; server/README.md names the labels in both languages. */
export const ADMIN_PAGE = `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Manahoard Kopplung</title>
<style>
:root{color-scheme:light dark;--line:color-mix(in srgb,currentColor 16%,transparent);--soft:color-mix(in srgb,currentColor 65%,transparent)}
body{font:16px/1.5 system-ui,sans-serif;max-width:760px;margin:0 auto;padding:24px 16px 64px}
h1{font-size:24px}h2{font-size:18px;margin:32px 0 8px}
input,select,button{box-sizing:border-box;font:inherit;padding:8px 12px;border:1px solid var(--line);border-radius:8px;background:transparent;color:inherit;min-height:44px}
option{background:Canvas;color:CanvasText}
button{cursor:pointer;font-weight:600}button.main{background:#1f6fd6;color:#fff;border-color:transparent}button.bad{color:#c62f2f}
form{display:flex;flex-wrap:wrap;gap:12px;align-items:end}label{display:grid;gap:4px;font-size:14px;color:var(--soft)}label>*{color:CanvasText;font-size:16px}
dl{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:12px;margin:0}dl div{border:1px solid var(--line);border-radius:10px;padding:10px 14px}dt{font-size:14px;color:var(--soft)}dd{margin:0;font-size:22px;font-weight:600}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}th,td{padding:6px 10px;text-align:right;border-top:1px solid var(--line);white-space:nowrap}th{font-size:14px;color:var(--soft);border:0}th:first-child,td:first-child{text-align:left;padding-left:0}
.soft{color:var(--soft);font-size:14px}[hidden]{display:none!important}
</style>
<h1>Manahoard Kopplung</h1>
<form id="in"><label>Passwort<input id="pw" type="password" autocomplete="current-password" required></label><button class="main">Öffnen</button></form>
<p id="say" role="status"></p>
<main id="all" hidden>
<dl id="sums"></dl>
<h2>Betrieb</h2>
<form id="set">
<label>Zustand<select id="mode"><option value="open">Offen</option><option value="full">Keine neuen Kopplungen</option><option value="paused">Pausiert</option><option value="ended">Eingestellt</option></select></label>
<label>Abfrage alle (Sekunden)<input id="poll" type="number" min="10" max="3600" required></label>
<label>Höchstens Kopplungen<input id="boxes" type="number" min="0" required></label>
<label>Anfragen am Tag erlaubt<input id="daily" type="number" min="1000" required></label>
<button class="main">Übernehmen</button></form>
<p class="soft">Gilt sofort. Ab der Hälfte der erlaubten Anfragen fragen die Apps von selbst seltener nach. „Eingestellt“ sagt allen Geräten, dass sie aufhören sollen, und lässt sich zurücknehmen. Karten gehen dabei nie verloren.</p>
<p><button id="wipe" class="bad" hidden>Alle gespeicherten Kopplungen löschen</button></p>
<h2>Geräte je Kopplung</h2><p id="dev"></p>
<h2>Letzte 60 Tage</h2><div class="scroll"><table><thead><tr><th>Tag<th>Anfragen<th>Gesichert<th>Aktiv<th>Geräte<th>Neu<th>Beendet</thead><tbody id="days"></tbody></table></div>
<p class="soft">Ab 1.000 Anfragen am Tag sind Anfragen und Sicherungen hochgerechnet. Aktive Kopplungen und Geräte stehen am Folgetag fest.</p>
</main>
<script>
const $=(i)=>document.getElementById(i),n=(x)=>x==null?'–':Number(x).toLocaleString('de-DE'),mb=(x)=>(x/1e6).toLocaleString('de-DE',{maximumFractionDigits:1})+' MB';let pw='';
const WHY={token:'Das Passwort stimmt nicht.',often:'Zu viele Versuche. Bitte später noch einmal.',off:'Auf dem Server ist kein Passwort hinterlegt (mindestens 16 Zeichen).',value:'Ein Wert liegt außerhalb der Grenzen.',mode:'Erst den Dienst einstellen, dann löschen.'};
async function call(body){const r=await fetch('/v1/admin',{method:body?'POST':'GET',headers:{Authorization:'Bearer '+pw},body:body&&JSON.stringify(body)});const d=await r.json().catch(()=>({}));if(!r.ok)throw new Error(WHY[d.why]||'Fehler '+r.status);show(d)}
function cells(row,list){for(const x of list){const c=document.createElement('td');c.textContent=x;row.append(c)}}
function show(d){$('in').hidden=true;$('all').hidden=false;const s=d.settings;for(const k of ['mode','poll','boxes','daily'])$(k).value=s[k];$('wipe').hidden=s.mode!=='ended'||!d.boxes.n;
$('sums').replaceChildren(...[['Kopplungen',n(d.boxes.n)],['Heute aktiv',n(d.active.today)],['Letzte 7 Tage',n(d.active.week)],['Letzte 30 Tage',n(d.active.month)],['Speicher',mb(d.boxes.size)+(d.space?' von '+mb(d.space):'')],['Größte',mb(d.boxes.largest)],['Anfragen heute',n(d.days[0]&&d.days[0].requests)]].map(([a,b])=>{const e=document.createElement('div'),t=document.createElement('dt'),v=document.createElement('dd');t.textContent=a;v.textContent=b;e.append(t,v);return e}));
$('dev').textContent=d.devices.map((x)=>n(x.boxes)+' mit '+(x.devices===1?'einem Gerät':x.devices+' Geräten')).join(', ')||'Noch keine.';
$('days').replaceChildren(...d.days.map((x)=>{const r=document.createElement('tr');cells(r,[new Date(x.day).toLocaleDateString('de-DE',{timeZone:'UTC'}),n(x.requests),n(x.saves),n(x.active),n(x.devices),n(x.fresh),n(x.gone)]);return r}))}
const run=(f)=>async(e)=>{e.preventDefault();$('say').textContent='';try{await f()}catch(x){$('say').textContent=x.message}};
$('in').onsubmit=run(()=>{pw=$('pw').value;return call()});
$('set').onsubmit=run(async()=>{const mode=$('mode').value;if(mode==='ended'&&!confirm('Den Dienst wirklich einstellen? Alle Geräte hören auf, sich abzugleichen.'))return;await call({mode,poll:+$('poll').value,boxes:+$('boxes').value,daily:+$('daily').value});$('say').textContent='Übernommen.'});
$('wipe').onclick=run(async()=>{if(confirm('Wirklich alles löschen? Die Sammlungen auf den Geräten bleiben.'))await call({wipe:true})});
</script></html>`;
