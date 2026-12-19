// Registro de Obra - app sin servidor: datos en el equipo (IndexedDB) + envío a Google Drive vía conector Apps Script
const $ = id => document.getElementById(id);
const DEF = { autor:'', proyectos:[], actual:'', skipLogin:false,
  tareas:['Plantar','Podar','Limpiar','Reparar caminos','Armar senderos','Reparar riego','Cercos','Otro'], responsables:[] };
let cfg = Object.assign({}, DEF, JSON.parse(localStorage.getItem('cfg')||'{}'));
const P = () => cfg.proyectos.find(p=>p.id===cfg.actual) || cfg.proyectos[0] || {id:'',nombre:'',areas:[]};
const pNom = id => (cfg.proyectos.find(p=>p.id===id)||{}).nombre||'';
if(cfg.areas&&!cfg.proyectos.length){cfg.proyectos=[{id:'p1',nombre:cfg.proj||'Mi proyecto',areas:cfg.areas,centro:cfg.centro}];cfg.actual='p1';delete cfg.areas;}
let fotos = [], pos = null, regs = [], map, layer, pickMode = false, pickMarker, projMarker;
const fmt = n => '$' + Math.round(Number(n)||0).toLocaleString('es-CL');
const hoy = () => { const d=new Date(); d.setMinutes(d.getMinutes()-d.getTimezoneOffset()); return d.toISOString().slice(0,10); };
const esc = s => String(s??'').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
function toast(t,ms=2600){const e=$('toast');e.textContent=t;e.style.display='block';clearTimeout(e._t);e._t=setTimeout(()=>e.style.display='none',ms);}
function saveCfgLS(){localStorage.setItem('cfg',JSON.stringify(cfg));}

// ---------- IndexedDB ----------
let db;
function openDB(){return new Promise((ok,ko)=>{const r=indexedDB.open('registro-obra',1);r.onupgradeneeded=()=>r.result.createObjectStore('regs',{keyPath:'id'});r.onsuccess=()=>{db=r.result;ok();};r.onerror=ko;});}
const tx = m => db.transaction('regs',m).objectStore('regs');
const put = r => new Promise(ok=>{tx('readwrite').put(r).onsuccess=ok;});
const del = id => new Promise(ok=>{tx('readwrite').delete(id).onsuccess=ok;});
const all = () => new Promise(ok=>{const q=tx('readonly').getAll();q.onsuccess=()=>ok(q.result.sort((a,b)=>(b.fecha+b.creado).localeCompare(a.fecha+a.creado)));});

// ---------- vistas ----------
function show(v){['nuevo','lista','mapa','rep','aj'].forEach(x=>{$('v-'+x).classList.toggle('hide',x!==v);$('n-'+x).classList.toggle('on',x===v);});
  if(v!=='mapa'&&pickMode){pickMode=false;$('mapHint').style.display='none';}
  if(v==='lista')renderLista(); if(v==='mapa')renderMapa(); if(v==='aj')renderAjustes(); if(v==='rep')fillSel(); window.scrollTo(0,0);}

function fillSel(){
  const opt=(arr,ph)=>(ph!==undefined?`<option value="">${ph}</option>`:'')+arr.map(a=>`<option>${esc(a)}</option>`).join('');
  const keep=(id,html)=>{const s=$(id),v=s.value;s.innerHTML=html;if(v)s.value=v;};
  const ar=P().areas;
  $('projSel').innerHTML=cfg.proyectos.map(p=>`<option value="${p.id}">${esc(p.nombre)}</option>`).join('')+'<option value="__new">＋ Nuevo proyecto…</option>';$('projSel').value=P().id;
  keep('rProj',`<option value="">Todos los proyectos</option>`+cfg.proyectos.map(p=>`<option value="${p.id}">${esc(p.nombre)}</option>`).join(''));
  keep('area',opt(ar,ar.length?'— Elige área —':'— Crea un área con ＋ —'));
  keep('tarea',opt(cfg.tareas,'— Elige tarea —'));
  keep('responsable',opt(cfg.responsables,cfg.responsables.length?'— Elige responsable —':'— Agrega con ＋ —'));
  keep('fArea',opt(ar,'Todas las áreas')); keep('rArea',opt([...new Set(cfg.proyectos.flatMap(p=>p.areas))],'Todas las áreas')); keep('rResp',opt(cfg.responsables,'Todos'));
  $('welcome').classList.toggle('hide',!!(tok.email||cfg.skipLogin));
  $('welcomeProj').classList.toggle('hide',!(tok.email||cfg.skipLogin)||cfg.proyectos.length>0);
}
function cambiarProyecto(id){if(id==='__new'){const n=prompt('Nombre del nuevo proyecto');if(n&&n.trim())crearProyecto(n);else fillSel();return;}cfg.actual=id;saveCfgLS();fillSel();refresh().then(()=>{if(!$('v-lista').classList.contains('hide'))renderLista();if(map){map.remove();map=null;if(!$('v-mapa').classList.contains('hide'))renderMapa();}});}
function crearProyecto(n){n=(n||'').trim();if(!n)return toast('Escribe el nombre');const p={id:'p'+Date.now().toString(36),nombre:n,areas:[]};cfg.proyectos.push(p);cfg.actual=p.id;saveCfgLS();
  if($('n-proy'))$('n-proy').value='';fillSel();renderAjustes();refresh();if(map){map.remove();map=null;}toast('Proyecto creado. Ahora crea sus áreas con ＋');}
function renombrar(i){const n=prompt('Nuevo nombre',cfg.proyectos[i].nombre);if(n&&n.trim()){cfg.proyectos[i].nombre=n.trim();saveCfgLS();fillSel();renderAjustes();}}
function borrarProy(i){const p=cfg.proyectos[i];if(regs_all.some(r=>r.proyectoId===p.id))return toast('Tiene registros: no se puede quitar');if(!confirm('¿Quitar '+p.nombre+'?'))return;cfg.proyectos.splice(i,1);cfg.actual=(cfg.proyectos[0]||{}).id||'';saveCfgLS();fillSel();renderAjustes();refresh();}
const lst = l => l==='areas' ? P().areas : cfg[l];
function needProj(){if(!cfg.proyectos.length){toast('Primero crea un proyecto');return true;}}
function quickAdd(l,sel){if(l==='areas'&&needProj())return;const n=(prompt('Nuevo: '+({areas:'área',tareas:'tipo de tarea',responsables:'responsable'})[l])||'').trim();if(!n)return;
  if(!lst(l).includes(n)){lst(l).push(n);saveCfgLS();} fillSel(); $(sel).value=n;}
function addItem(l){if(l==='areas'&&needProj())return;const i=$('n-'+l),n=i.value.trim();if(!n)return;if(!lst(l).includes(n))lst(l).push(n);i.value='';saveCfgLS();renderAjustes();fillSel();}
function rmItem(l,i){if(!confirm('¿Quitar "'+lst(l)[i]+'" de la lista? Los registros antiguos no cambian.'))return;lst(l).splice(i,1);saveCfgLS();renderAjustes();fillSel();}
function renderAjustes(){['areas','tareas','responsables'].forEach(l=>{$('l-'+l).innerHTML=lst(l).map((a,i)=>`<li>${esc(a)}<button class="btn del sm" onclick="rmItem('${l}',${i})">Quitar</button></li>`).join('')||'<li class="hint">Aún no hay elementos</li>';});
  $('areasDe').textContent=P().nombre||'(sin proyecto)';$('cfgAutor').value=cfg.autor;
  $('l-proy').innerHTML=cfg.proyectos.map((p,i)=>`<li><span>${p.id===cfg.actual?'● ':''}${esc(p.nombre)}</span><span><button class="btn sec sm" onclick="renombrar(${i})">Renombrar</button> <button class="btn del sm" onclick="borrarProy(${i})">Quitar</button></span></li>`).join('')||'<li class="hint">Aún no hay proyectos</li>';
  $('cuentaTxt').innerHTML=tok.email?`Conectado como <b>${esc(tok.email)}</b>. Tus registros se guardan en tu Drive, carpeta “Registro de Obra”.`:'Sin cuenta: los registros quedan solo en este equipo.';
  const shk=tok.email&&dc()['sheet:'+P().id];if(shk)$('cuentaTxt').innerHTML+=` <br><a href="https://docs.google.com/spreadsheets/d/${shk.id}" target="_blank">Abrir planilla de ${esc(P().nombre)}</a>`;
  $('btnLogin').classList.toggle('hide',!!tok.email);$('btnLogout').classList.toggle('hide',!tok.email);}

// ---------- fotos ----------
function pick(cam){$(cam?'fCam':'fGal').click();}
['fCam','fGal'].forEach(id=>$(id).addEventListener('change',async e=>{for(const f of e.target.files){fotos.push({data:await comprimir(f),etiqueta:'Durante'});}e.target.value='';renderFotos();if(!pos)getGPS(true);}));
function comprimir(file,max=1600,q=.8){return new Promise(ok=>{const img=new Image();img.onload=()=>{let w=img.width,h=img.height,s=Math.min(1,max/Math.max(w,h));const c=document.createElement('canvas');c.width=w*s;c.height=h*s;c.getContext('2d').drawImage(img,0,0,c.width,c.height);URL.revokeObjectURL(img.src);ok(c.toDataURL('image/jpeg',q).split(',')[1]);};img.src=URL.createObjectURL(file);});}
function renderFotos(){$('fotos').innerHTML=fotos.map((f,i)=>`<div class="foto"><img src="data:image/jpeg;base64,${f.data}"><button class="x" onclick="fotos.splice(${i},1);renderFotos()">×</button>
 <select onchange="fotos[${i}].etiqueta=this.value">${['Antes','Durante','Después'].map(o=>`<option ${o===f.etiqueta?'selected':''}>${o}</option>`).join('')}</select></div>`).join('');}

// ---------- GPS ----------
function getGPS(silent){if(!navigator.geolocation){if(!silent)toast('Este equipo no tiene GPS');return;}
  $('gpsTxt').textContent='Buscando ubicación…';
  navigator.geolocation.getCurrentPosition(p=>{pos={lat:+p.coords.latitude.toFixed(6),lng:+p.coords.longitude.toFixed(6),precision:Math.round(p.coords.accuracy)};gpsTxt();},
   e=>{$('gpsTxt').textContent=pos?'':'Sin ubicación ('+(e.code===1?'permiso denegado':'no disponible')+'). Puedes marcarla en el mapa.';gpsTxt();},{enableHighAccuracy:true,timeout:15000,maximumAge:0});}
function gpsTxt(){if(pos)$('gpsTxt').innerHTML=`📍 ${pos.lat}, ${pos.lng}${pos.precision?' · ±'+pos.precision+' m':' · marcado en mapa'}`;}
function pickOnMap(){pickMode=true;show('mapa');pickMode=true;$('mapHint').style.display='block';}

// ---------- guardar ----------
async function guardar(){
  const r={id:Date.now().toString(36)+Math.random().toString(36).slice(2,7),creado:new Date().toISOString(),fecha:$('fecha').value||hoy(),
    area:$('area').value,tarea:$('tarea').value,responsable:$('responsable').value,estado:$('estado').value,descripcion:$('descripcion').value.trim(),
    costo:$('costo').value?Number($('costo').value):'',detalleCosto:$('detalleCosto').value.trim(),notas:$('notas').value.trim(),
    lat:pos?.lat||'',lng:pos?.lng||'',precision:pos?.precision||'',fotos:fotos.slice(),autor:cfg.autor||tok.name||'',proyectoId:P().id,proyecto:P().nombre,sync:'pend'};
  if(needProj())return;
  if(!r.area)return toast('Elige o crea un área');
  if(!r.tarea)return toast('Elige la tarea');
  if(!r.fotos.length&&!confirm('¿Guardar sin fotos?'))return;
  await put(r);
  fotos=[];pos=null;renderFotos();['descripcion','costo','detalleCosto','notas'].forEach(i=>$(i).value='');$('gpsTxt').textContent='Sin ubicación';
  toast('Registro guardado ✔');await refresh();syncAll(false,true);
}

// ---------- Google: Entrar con Google + Drive/Sheets directo desde el teléfono ----------
let tok = JSON.parse(localStorage.getItem('tok')||'{}'), tokenClient, syncing=false;
const APP='registro-obra', SCOPE='https://www.googleapis.com/auth/drive.file openid email profile';
const COLS=['Proyecto','Fecha','Área','Tarea','Descripción','Responsable','Estado','Costo (CLP)','Detalle costo','Latitud','Longitud','Precisión (m)','Mapa','N° fotos','Fotos (carpeta)','Notas','Registrado por','Guardado','ID'];
function saveTok(){localStorage.setItem('tok',JSON.stringify(tok));}
function pedirToken(prompt){return new Promise((ok,ko)=>{
  if(!window.GOOGLE_CLIENT_ID)return ko(new Error('La app aún no tiene configurada su conexión con Google.'));
  if(!window.google?.accounts?.oauth2)return ko(new Error('Sin conexión con Google. Revisa internet.'));
  tokenClient=google.accounts.oauth2.initTokenClient({client_id:GOOGLE_CLIENT_ID,scope:SCOPE,
    callback:r=>{if(r.error)return ko(new Error(r.error));tok.access=r.access_token;tok.exp=Date.now()+(r.expires_in-60)*1000;saveTok();ok();},
    error_callback:e=>ko(new Error(e.type==='popup_closed'?'Se cerró la ventana de Google':'No se pudo abrir Google'))});
  tokenClient.requestAccessToken({prompt,login_hint:tok.email||undefined});});}
async function login(){try{await pedirToken('select_account');
  const u=await (await fetch('https://www.googleapis.com/oauth2/v3/userinfo',{headers:{Authorization:'Bearer '+tok.access}})).json();
  tok.email=u.email;tok.name=u.name||'';saveTok();if(!cfg.autor){cfg.autor=tok.name;saveCfgLS();}
  fillSel();renderAjustes();await refresh();toast('Listo, conectado como '+u.email);syncAll(false,true);}
  catch(e){toast(e.message,4000);}}
function logout(){if(tok.access&&window.google?.accounts?.oauth2)google.accounts.oauth2.revoke(tok.access,()=>{});tok={};saveTok();cfg.skipLogin=false;saveCfgLS();fillSel();renderAjustes();refresh();}
async function token(interactivo){if(tok.access&&tok.exp>Date.now())return;if(!interactivo)throw new Error('need');await pedirToken('');}
async function g(url,opt={}){opt.headers=Object.assign({Authorization:'Bearer '+tok.access},opt.headers||{});
  const r=await fetch(url,opt);if(r.status===401){tok.exp=0;saveTok();throw new Error('Sesión de Google vencida');}
  const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error?.message||('Error '+r.status));return j;}
const DRV='https://www.googleapis.com/drive/v3/files';
let dcache=JSON.parse(localStorage.getItem('dcache')||'{}');
function dc(){return dcache[tok.email]=dcache[tok.email]||{};}
function saveDc(){localStorage.setItem('dcache',JSON.stringify(dcache));}
async function buscar(props,mime){const q=[`trashed=false`,...Object.entries(props).map(([k,v])=>`appProperties has {key='${k}' and value='${v}'}`)];if(mime)q.push(`mimeType='${mime}'`);
  const r=await g(DRV+'?fields=files(id,webViewLink)&q='+encodeURIComponent(q.join(' and ')));return r.files[0];}
async function carpeta(nombre,padre,props,crear=true){const k=JSON.stringify(props);if(dc()[k])return dc()[k];
  let f=await buscar(props,'application/vnd.google-apps.folder');
  if(!f){if(!crear)return null;f=await g(DRV+'?fields=id,webViewLink',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:nombre,mimeType:'application/vnd.google-apps.folder',parents:padre?[padre]:undefined,appProperties:Object.assign({app:APP},props)})});}
  dc()[k]=f;saveDc();return f;}
async function raiz(){return carpeta('Registro de Obra',null,{tipo:'raiz'});}
async function carpetaProy(pid,nombre){const r=await raiz();return carpeta(nombre||'Proyecto',r.id,{proj:pid});}
async function planilla(pid,nombre,crear=true){const k='sheet:'+pid;if(dc()[k])return dc()[k];
  let f=await buscar({proj:pid,tipo:'planilla'},'application/vnd.google-apps.spreadsheet');
  if(!f){if(!crear)return null;const fp=await carpetaProy(pid,nombre);
    f=await g(DRV+'?fields=id,webViewLink',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Registro General - '+nombre,mimeType:'application/vnd.google-apps.spreadsheet',parents:[fp.id],appProperties:{app:APP,proj:pid,tipo:'planilla'}})});
    await g(`https://sheets.googleapis.com/v4/spreadsheets/${f.id}/values/A1?valueInputOption=RAW`,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({values:[COLS]})});}
  dc()[k]=f;saveDc();return f;}
async function subirFoto(b64,nombre,padre){const bnd='xx'+Math.random().toString(36).slice(2);
  const bin=atob(b64),u8=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)u8[i]=bin.charCodeAt(i);
  const body=new Blob([`--${bnd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({name:nombre,parents:[padre]})}\r\n--${bnd}\r\nContent-Type: image/jpeg\r\n\r\n`,u8,`\r\n--${bnd}--`]);
  return g('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id',{method:'POST',headers:{'Content-Type':'multipart/related; boundary='+bnd},body});}
async function enviar(r){
  const pid=r.proyectoId||P().id,pn=pNom(pid)||r.proyecto||'Proyecto';
  const fp=await carpetaProy(pid,pn);
  if(!r.dFolder){const fm=await carpeta('Fotos '+(r.fecha||'').slice(0,7),fp.id,{proj:pid,mes:(r.fecha||'').slice(0,7)});
    const fr=await carpeta(`${r.fecha} ${r.area} - ${r.tarea}`,fm.id,{rid:r.id});r.dFolder=fr.webViewLink;r.dFolderId=fr.id;r.dFotos=0;await put(r);}
  while((r.dFotos||0)<r.fotos.length){const i=r.dFotos||0,f=r.fotos[i];await subirFoto(f.data,`${i+1}_${f.etiqueta||'foto'}.jpg`,r.dFolderId);r.dFotos=i+1;await put(r);}
  if(!r.dRow){const sh=await planilla(pid,pn);
    const fila=[pn,r.fecha,r.area,r.tarea,r.descripcion,r.responsable,r.estado,r.costo,r.detalleCosto,r.lat,r.lng,r.precision,r.lat?`https://www.google.com/maps?q=${r.lat},${r.lng}`:'',r.fotos.length,r.dFolder,r.notas,r.autor,new Date().toLocaleString('es-CL'),r.id];
    await g(`https://sheets.googleapis.com/v4/spreadsheets/${sh.id}/values/A1:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({values:[fila]})});
    r.dRow=true;}
  r.carpeta=r.dFolder;r.sync='ok';delete r.error;await put(r);}
async function syncAll(manual,gesto){
  if(syncing)return;if(!tok.email){if(manual){toast('Entra con Google para guardar en tu Drive');show('aj');}return;}
  if(!navigator.onLine){if(manual)toast('Sin internet: se enviará al volver la señal');return;}
  const pend=(await all()).filter(x=>x.sync!=='ok').reverse();if(!pend.length){if(manual)toast('Todo al día ✔');return;}
  try{await token(manual||gesto);}catch(e){updSync('⏳ Toca para enviar');if(manual)toast(e.message);return;}
  syncing=true;updSync('Enviando…');let ok=0,err=0;
  for(const r of pend){try{await enviar(r);ok++;}catch(e){r.sync='err';r.error=e.message;await put(r);err++;if(/vencida/.test(e.message))break;}}
  syncing=false;await refresh();toast(err?`${ok} enviados, ${err} pendientes`:`${ok} enviado(s) a Drive ✔`);}
function updSync(t){$('sync').textContent=t;}
async function leerDrive(pj){await token(true);const ids=pj?[pj]:cfg.proyectos.map(p=>p.id);let rows=[];
  for(const id of ids){const sh=await planilla(id,pNom(id),false);if(!sh)continue;
    const v=(await g(`https://sheets.googleapis.com/v4/spreadsheets/${sh.id}/values/A2:S`)).values||[];
    rows=rows.concat(v.map(x=>({proyecto:x[0],fecha:x[1],area:x[2],tarea:x[3],descripcion:x[4],responsable:x[5],estado:x[6],costo:Number(String(x[7]||'').replace(/[^\d]/g,''))||'',detalleCosto:x[8],lat:x[9],lng:x[10],fotos:Number(x[13])||0,notas:x[15]})));}
  return rows;}

let regs_all=[];
async function refresh(){regs_all=await all();regs=regs_all.filter(r=>(r.proyectoId||P().id)===P().id);const p=regs_all.filter(r=>r.sync!=='ok').length;updSync(!tok.email?'Sin cuenta':p?`⏳ ${p} por enviar`:'✔ Drive al día');}

// ---------- lista ----------
function renderLista(){const a=$('fArea').value,e=$('fEstado').value;
  const L=regs.filter(r=>(!a||r.area===a)&&(!e||r.estado===e));
  $('lista').innerHTML=L.map(r=>`<div class="card"><div class="item">${r.fotos[0]?`<img src="data:image/jpeg;base64,${r.fotos[0].data}">`:''}<div style="flex:1">
   <h3>${esc(r.tarea)} · ${esc(r.area)}</h3><p>${r.fecha} · ${esc(r.responsable||'Sin responsable')}${r.costo?' · '+fmt(r.costo):''} · ${r.fotos.length} foto(s)</p>
   ${r.descripcion?`<p style="color:var(--t);margin-top:4px">${esc(r.descripcion)}</p>`:''}
   <p style="margin-top:6px"><span class="tag">${esc(r.estado)}</span>${r.sync==='ok'?'<span class="tag">En Drive</span>':r.sync==='err'?`<span class="tag err">Error envío: ${esc(r.error)}</span> <a href="#" onclick="syncAll(true);return false" style="font-size:12px">Reintentar</a>`:'<span class="tag pend">Por enviar</span>'}
   ${r.lat?`<a href="https://www.google.com/maps?q=${r.lat},${r.lng}" target="_blank" style="font-size:12px">Ver ubicación</a>`:''}
   ${r.carpeta?` · <a href="${esc(r.carpeta)}" target="_blank" style="font-size:12px">Fotos en Drive</a>`:''}</p></div>
   <div style="display:flex;flex-direction:column;gap:6px"><button class="btn sec sm noprint" title="Compartir" onclick="compartirRegistro('${r.id}')">📤</button><button class="btn del sm noprint" onclick="borrar('${r.id}')">🗑</button></div></div></div>`).join('')||'<p class="hint">Aún no hay registros.</p>';}
async function borrar(id){if(!confirm('¿Borrar este registro del equipo? (Si ya está en Drive, allá se mantiene)'))return;await del(id);await refresh();renderLista();}

// ---------- mapa ----------
function initMap(){
  const c=P().centro||{lat:-33.45,lng:-70.66,z:12};
  map=L.map('map').setView([c.lat,c.lng],c.z||17);
  const sat=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,attribution:'Esri'});
  const calles=L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap'});
  sat.addTo(map);L.control.layers({'Satélite':sat,'Calles':calles}).addTo(map);
  layer=L.layerGroup().addTo(map);
  map.on('click',e=>{if(!pickMode)return;pos={lat:+e.latlng.lat.toFixed(6),lng:+e.latlng.lng.toFixed(6),precision:''};gpsTxt();
    if(pickMarker)pickMarker.remove();pickMarker=L.marker(e.latlng).addTo(map).bindPopup('Ubicación del nuevo registro').openPopup();});
}
function renderMapa(){if(!map)initMap();setTimeout(()=>map.invalidateSize(),50);layer.clearLayers();
  if(projMarker)projMarker.remove();
  if(P().centro)projMarker=L.circleMarker([P().centro.lat,P().centro.lng],{radius:9,color:'#f4c542',weight:3}).addTo(map).bindTooltip(P().nombre||'Proyecto');
  const col={Terminada:'#2f6b3a','En curso':'#1e6bb8',Pendiente:'#c77700'};
  regs.filter(r=>r.lat).forEach(r=>L.circleMarker([r.lat,r.lng],{radius:8,color:'#fff',weight:2,fillColor:col[r.estado]||'#2f6b3a',fillOpacity:.95}).addTo(layer)
    .bindPopup(`<b>${esc(r.tarea)}</b><br>${esc(r.area)} · ${r.fecha}<br>${esc(r.responsable)}${r.costo?'<br>'+fmt(r.costo):''}${r.fotos[0]?`<br><img src="data:image/jpeg;base64,${r.fotos[0].data}" style="width:150px;border-radius:6px;margin-top:4px">`:''}`));
  if(!P().centro&&regs.some(r=>r.lat))fitAll();
  if(!P().centro&&!regs.some(r=>r.lat)&&navigator.geolocation)navigator.geolocation.getCurrentPosition(p=>map.setView([p.coords.latitude,p.coords.longitude],17),()=>{});}
function fitAll(){const p=regs.filter(r=>r.lat).map(r=>[r.lat,r.lng]);if(P().centro)p.push([P().centro.lat,P().centro.lng]);if(p.length)map.fitBounds(p,{padding:[30,30],maxZoom:18});}
function setProjectHere(){if(needProj())return;const c=map.getCenter();P().centro={lat:+c.lat.toFixed(6),lng:+c.lng.toFixed(6),z:map.getZoom()};saveCfgLS();renderMapa();toast('Centro del proyecto guardado');}

// ---------- reportes ----------
let repRows=[];
async function reporte(){
  let rows;
  const pj=$('rProj').value;
  if($('rFuente').value==='drive'){if(!tok.email)return toast('Entra con Google en Ajustes');$('repOut').innerHTML='<p class="hint">Leyendo planillas en Drive…</p>';
    try{rows=await leerDrive(pj);}catch(e){$('repOut').innerHTML='<p class="hint">No se pudo leer Drive: '+esc(e.message||e)+'</p>';return;}}
  else rows=regs_all.filter(r=>!pj||r.proyectoId===pj).map(r=>Object.assign({},r,{fotos:r.fotos.length}));
  const d=$('rDesde').value,h=$('rHasta').value,a=$('rArea').value,p=$('rResp').value;
  rows=rows.filter(r=>(!d||r.fecha>=d)&&(!h||r.fecha<=h)&&(!a||r.area===a)&&(!p||r.responsable===p)).sort((x,y)=>x.fecha.localeCompare(y.fecha));
  repRows=rows;
  const tot=rows.reduce((s,r)=>s+(Number(r.costo)||0),0),fot=rows.reduce((s,r)=>s+(Number(r.fotos)||0),0);
  const grp=k=>{const m={};rows.forEach(r=>{const g=r[k]||'(sin dato)';m[g]=m[g]||{n:0,c:0};m[g].n++;m[g].c+=Number(r.costo)||0;});return Object.entries(m).sort((x,y)=>y[1].c-x[1].c||y[1].n-x[1].n);};
  const tabla=(t,k)=>`<div class="card"><b>${t}</b><table><tr><th>${t.replace('Por ','')}</th><th class="n">Registros</th><th class="n">Costo</th></tr>${grp(k).map(([g,v])=>`<tr><td>${esc(g)}</td><td class="n">${v.n}</td><td class="n">${fmt(v.c)}</td></tr>`).join('')}</table></div>`;
  $('repOut').innerHTML=`<div class="card"><h2 style="margin:0 0 4px;font-size:18px">${esc(pj?pNom(pj):'Todos los proyectos')}</h2><p class="hint" style="margin:0 0 10px">${d||'inicio'} a ${h||hoy()}${a?' · '+esc(a):''}${p?' · '+esc(p):''}</p>
   <div class="kpis"><div class="kpi"><b>${rows.length}</b><span>Registros</span></div><div class="kpi"><b>${fmt(tot)}</b><span>Costo total</span></div><div class="kpi"><b>${fot}</b><span>Fotos</span></div></div></div>
   ${pj?'':tabla('Por proyecto','proyecto')}${tabla('Por área','area')}${tabla('Por tarea','tarea')}${tabla('Por responsable','responsable')}
   <div class="card"><b>Detalle</b><table><tr><th>Fecha</th><th>Área</th><th>Tarea</th><th>Responsable</th><th>Estado</th><th class="n">Costo</th></tr>
   ${rows.map(r=>`<tr><td>${r.fecha}</td><td>${esc(r.area)}</td><td>${esc(r.tarea)}${r.descripcion?`<br><span class="hint">${esc(r.descripcion)}</span>`:''}</td><td>${esc(r.responsable)}</td><td>${esc(r.estado)}</td><td class="n">${r.costo?fmt(r.costo):''}</td></tr>`).join('')}</table></div>`;
}
function exportCSV(){if(!repRows.length)return toast('Genera el reporte primero');
  const C=['proyecto','fecha','area','tarea','descripcion','responsable','estado','costo','detalleCosto','lat','lng','fotos','notas'];
  const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  const csv='\ufeff'+['Proyecto;Fecha;Área;Tarea;Descripción;Responsable;Estado;Costo;Detalle costo;Latitud;Longitud;Fotos;Notas',...repRows.map(r=>C.map(k=>q(r[k])).join(';'))].join('\n');
  dl(new Blob([csv],{type:'text/csv'}),'reporte-obra-'+hoy()+'.csv');}
function dl(b,n){const a=document.createElement('a');a.href=URL.createObjectURL(b);a.download=n;a.click();}
async function backup(){dl(new Blob([JSON.stringify({cfg,regs:await all()})],{type:'application/json'}),'respaldo-registro-obra-'+hoy()+'.json');}
$('fImp').addEventListener('change',async e=>{const f=e.target.files[0];if(!f)return;const j=JSON.parse(await f.text());if(j.cfg){cfg=Object.assign({},DEF,j.cfg);saveCfgLS();}for(const r of j.regs||[])await put(r);await refresh();fillSel();renderAjustes();toast('Respaldo restaurado');});


// ---------- Informe PDF (con fotos) + compartir por WhatsApp ----------
function cargarJsPDF(){return window.jspdf?Promise.resolve():new Promise((ok,ko)=>{const s=document.createElement('script');s.src='https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';s.onload=ok;s.onerror=()=>ko(new Error('Sin internet para crear el PDF'));document.head.appendChild(s);});}
function dimImg(b64){return new Promise(ok=>{const i=new Image();i.onload=()=>ok({w:i.width,h:i.height});i.onerror=()=>ok({w:4,h:3});i.src='data:image/jpeg;base64,'+b64;});}
function filtroInforme(){const d=$('rDesde').value,h=$('rHasta').value,a=$('rArea').value,p=$('rResp').value,pj=$('rProj').value;
  return {pj,d,h,a,p,rows:regs_all.filter(r=>(!pj||r.proyectoId===pj)&&(!d||r.fecha>=d)&&(!h||r.fecha<=h)&&(!a||r.area===a)&&(!p||r.responsable===p)).sort((x,y)=>x.fecha.localeCompare(y.fecha))};}
const fFecha=f=>{if(!f)return'';const [y,m,d]=f.split('-');return `${d}-${m}-${y}`;};
async function crearPDF(rows,titulo,sub){
  await cargarJsPDF();const {jsPDF}=window.jspdf;const doc=new jsPDF({unit:'mm',format:'a4'});
  const W=210,M=14,V=[47,107,58],G=[107,122,110],T=[29,42,32];let y=0;
  const pie=()=>{const n=doc.getNumberOfPages();for(let i=1;i<=n;i++){doc.setPage(i);doc.setFontSize(8);doc.setTextColor(...G);doc.text(`Registro de Obra · ${titulo} · Página ${i} de ${n}`,W/2,290,{align:'center'});}};
  const nueva=()=>{doc.addPage();y=16;};
  const necesito=h=>{if(y+h>280)nueva();};
  // portada / encabezado
  doc.setFillColor(...V);doc.rect(0,0,W,38,'F');
  doc.setTextColor(255,255,255);doc.setFont('helvetica','bold');doc.setFontSize(20);doc.text(titulo,M,17);
  doc.setFont('helvetica','normal');doc.setFontSize(10.5);doc.text(sub,M,25);
  doc.text('Emitido el '+fFecha(hoy())+(cfg.autor?' por '+cfg.autor:''),M,31);
  y=48;
  const tot=rows.reduce((s,r)=>s+(Number(r.costo)||0),0),fot=rows.reduce((s,r)=>s+r.fotos.length,0);
  const kp=[[String(rows.length),'Registros'],[fmt(tot),'Costo total'],[String(fot),'Fotos'],[String(new Set(rows.map(r=>r.area)).size),'Áreas']];
  const kw=(W-2*M-9)/4;kp.forEach(([v,l],i)=>{const x=M+i*(kw+3);doc.setFillColor(232,243,234);doc.roundedRect(x,y,kw,20,2,2,'F');
    doc.setTextColor(...V);doc.setFont('helvetica','bold');doc.setFontSize(14);doc.text(v,x+4,y+10);doc.setFont('helvetica','normal');doc.setFontSize(8.5);doc.setTextColor(...G);doc.text(l,x+4,y+16);});
  y+=30;
  // resumen por área
  const grp={};rows.forEach(r=>{const g=r.area||'(sin área)';grp[g]=grp[g]||{n:0,c:0};grp[g].n++;grp[g].c+=Number(r.costo)||0;});
  doc.setTextColor(...T);doc.setFont('helvetica','bold');doc.setFontSize(12);doc.text('Resumen por área',M,y);y+=6;
  doc.setFontSize(9);doc.setTextColor(...G);doc.text('Área',M,y);doc.text('Trabajos',150,y,{align:'right'});doc.text('Costo',W-M,y,{align:'right'});y+=2;doc.setDrawColor(214,226,216);doc.line(M,y,W-M,y);y+=5;
  doc.setFont('helvetica','normal');doc.setTextColor(...T);
  Object.entries(grp).sort((a,b)=>b[1].c-a[1].c||b[1].n-a[1].n).forEach(([g,v])=>{necesito(7);doc.text(g,M,y);doc.text(String(v.n),150,y,{align:'right'});doc.text(fmt(v.c),W-M,y,{align:'right'});y+=6;});
  y+=6;
  // detalle con fotos
  doc.setFont('helvetica','bold');doc.setFontSize(12);necesito(12);doc.text('Detalle de trabajos',M,y);y+=4;
  for(const r of rows){
    const fotos=r.fotos.slice(0,3),dims=await Promise.all(fotos.map(f=>dimImg(f.data)));
    const ph=fotos.length?52:0;const desc=doc.setFontSize(9.5)&&doc.splitTextToSize(r.descripcion||'',W-2*M-8);
    const alto=22+desc.length*4.4+(r.notas?5:0)+ph+6;necesito(Math.min(alto,250));
    const y0=y+3;doc.setDrawColor(214,226,216);doc.setFillColor(255,255,255);doc.roundedRect(M,y0,W-2*M,alto,2,2,'S');
    doc.setFillColor(...V);doc.rect(M,y0,1.6,alto,'F');
    y=y0+7;doc.setFont('helvetica','bold');doc.setFontSize(11.5);doc.setTextColor(...T);doc.text(`${r.tarea} · ${r.area}`,M+5,y);
    doc.setFont('helvetica','normal');doc.setFontSize(9);doc.setTextColor(...G);
    doc.text(fFecha(r.fecha),W-M-4,y,{align:'right'});y+=5.5;
    const linea=[r.responsable?'Responsable: '+r.responsable:'',r.estado?'Estado: '+r.estado:'',r.costo?'Costo: '+fmt(r.costo)+(r.detalleCosto?' ('+r.detalleCosto+')':''):'',r.lat?`GPS: ${r.lat}, ${r.lng}`:''].filter(Boolean).join('   ·   ');
    doc.text(doc.splitTextToSize(linea,W-2*M-8),M+5,y);y+=5.5;
    if(desc.length){doc.setFontSize(9.5);doc.setTextColor(...T);doc.text(desc,M+5,y);y+=desc.length*4.4;}
    if(r.notas){doc.setFontSize(8.5);doc.setTextColor(...G);doc.text('Notas: '+r.notas,M+5,y);y+=5;}
    if(fotos.length){y+=1;const gap=3,bw=(W-2*M-10-gap*2)/3;let x=M+5;
      fotos.forEach((f,i)=>{const d=dims[i],s=Math.min(bw/d.w,46/d.h),w=d.w*s,h=d.h*s;
        doc.addImage('data:image/jpeg;base64,'+f.data,'JPEG',x+(bw-w)/2,y+(46-h)/2,w,h,undefined,'FAST');
        doc.setFontSize(7.5);doc.setTextColor(...G);doc.text(f.etiqueta||'',x+bw/2,y+50,{align:'center'});x+=bw+gap;});
      y+=ph;}
    y=y0+alto+2;
  }
  if(!rows.length){doc.setFont('helvetica','normal');doc.setFontSize(10);doc.text('No hay trabajos en el período elegido.',M,y+8);}
  pie();return doc;
}
async function informe(enviar){
  const f=filtroInforme();if(!f.rows.length)return toast('No hay registros con esos filtros en este equipo');
  toast('Creando informe…',8000);
  const titulo=f.pj?pNom(f.pj):(cfg.proyectos.length===1?cfg.proyectos[0].nombre:'Todos los proyectos');
  const sub=`Informe de trabajos · ${f.d?fFecha(f.d):fFecha(f.rows[0].fecha)} al ${f.h?fFecha(f.h):fFecha(f.rows[f.rows.length-1].fecha)}`+(f.a?' · '+f.a:'')+(f.p?' · '+f.p:'');
  try{
    const doc=await crearPDF(f.rows,titulo,sub);
    const nombre=`Informe ${titulo} ${hoy()}.pdf`.replace(/[\\/:*?"<>|]/g,'');
    const blob=doc.output('blob'),file=new File([blob],nombre,{type:'application/pdf'});
    const tot=f.rows.reduce((s,r)=>s+(Number(r.costo)||0),0);
    const texto=`${titulo}\n${sub}\n${f.rows.length} trabajos · Costo total ${fmt(tot)}`;
    if(enviar&&navigator.canShare&&navigator.canShare({files:[file]})){
      try{await navigator.share({files:[file],title:nombre,text:texto});toast('Elige WhatsApp en la lista para enviarlo');}catch(e){if(e.name!=='AbortError')throw e;}
    }else{
      dl(blob,nombre);
      if(enviar){toast('PDF descargado. Adjúntalo en WhatsApp',4000);window.open('https://wa.me/?text='+encodeURIComponent(texto+'\n(Informe PDF adjunto)'),'_blank');}
      else toast('Informe PDF guardado ✔');
    }
  }catch(e){toast('No se pudo crear el informe: '+e.message,5000);}
}
async function compartirRegistro(id){const r=regs_all.find(x=>x.id===id);if(!r)return;
  try{const doc=await crearPDF([r],pNom(r.proyectoId)||r.proyecto||'Registro',`${r.tarea} · ${r.area} · ${fFecha(r.fecha)}`);
    const nombre=`${r.tarea} ${r.area} ${r.fecha}.pdf`.replace(/[\\/:*?"<>|]/g,''),blob=doc.output('blob'),file=new File([blob],nombre,{type:'application/pdf'});
    if(navigator.canShare&&navigator.canShare({files:[file]}))await navigator.share({files:[file],title:nombre}).catch(()=>{});else dl(blob,nombre);}
  catch(e){toast(e.message);}}

// ---------- inicio ----------
window.addEventListener('online',()=>syncAll());
function skipLogin(){cfg.skipLogin=true;saveCfgLS();fillSel();}
(async()=>{await openDB();$('fecha').value=hoy();fillSel();await refresh();syncAll();
  if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
})();
