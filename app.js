'use strict';
/* Portal SEA-MCM. O Supabase verifica as permissões de escrita. */
const SPORTS = [
  {id:'futsal',name:'Futsal',icon:'⚽',season:'verao',group:'Esportes'},
  {id:'queimada',name:'Queimada Mista',icon:'🟠',season:'verao',group:'Esportes'},
  {id:'volei',name:'Vôlei',icon:'🏐',season:'verao',group:'Esportes'},
  {id:'basquete',name:'Basquete',icon:'🏀',season:'verao',group:'Esportes'},
  {id:'tenis-mesa',name:'Tênis de Mesa',icon:'🏓',season:'inverno',group:'Esportes'},
  {id:'xadrez',name:'Xadrez',icon:'♟️',season:'inverno',group:'Esportes'},
  {id:'fifa',name:'FIFA / EA FC',icon:'🎮',season:'inverno',group:'Jogos Eletrônicos'},
  {id:'rocket-league',name:'Rocket League',icon:'🚙',season:'inverno',group:'Jogos Eletrônicos'},
  {id:'dama',name:'Dama',icon:'⚫',season:'inverno',group:'Jogos de Mesa'},
  {id:'domino',name:'Dominó',icon:'🀄',season:'inverno',group:'Jogos de Mesa'},
  {id:'ludo',name:'Ludo',icon:'🎲',season:'inverno',group:'Jogos de Mesa'},
  {id:'uno',name:'UNO',icon:'🃏',season:'inverno',group:'Jogos de Mesa'}
];
const STORAGE='sea-mcm-data-v4';
const USERS_STORAGE='sea-mcm-users-v4';
const SESSION='sea-mcm-session-v4';
const $=selector=>document.querySelector(selector);
const $$=selector=>Array.from(document.querySelectorAll(selector));
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const id=()=>globalThis.crypto?.randomUUID?.()||('id-'+Date.now()+'-'+Math.random().toString(36).slice(2));
const getSport=s=>SPORTS.find(x=>x.id===s)||SPORTS[0];
const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')};
const daysFromToday=d=>{const x=new Date();x.setDate(x.getDate()+d);return [x.getFullYear(),String(x.getMonth()+1).padStart(2,'0'),String(x.getDate()).padStart(2,'0')].join('-')};
const dateBR=iso=>/^\d{4}-\d{2}-\d{2}$/.test(iso||'')?iso.split('-').reverse().join('/'):'A definir';
const matchStatus=m=>m.status==='finished'?'Finalizada':m.status==='live'?'Em andamento':(m.date&&m.date<today()?'Atrasada':'Agendada');
const matchTag=m=>m.status==='finished'?'done':m.status==='live'?'live':m.date&&m.date<today()?'late':'scheduled';
const badgeStatus=c=>c.status==='Em andamento'?'active':c.status==='Concluído'?'done':'';
const localData=loadData();
let db=structuredClone(localData), baseline=[], versions=new Map(), orders=new Map();
let cloud, cloudInit, stopSync, saving=false, syncReady=false, syncFailed=false;
const state={user:null,mode:'public',page:'inicio',sport:null,comp:null,tab:'equipes',selectedStanding:null,authEmail:'',muralSport:'',shift:''};
let toastTimer;
function safeRead(key){try{return localStorage.getItem(key)}catch{return null}}
function migrate(items){return SeaData.prepareBackup(items,SPORTS)}
function loadData(){
 for(const key of [STORAGE,'sea-mcm-campeonatos-v3','sea-mcm-campeonatos-v2','sea-mcm-campeonatos-v1']){
   try{const raw=safeRead(key);if(raw){const items=JSON.parse(raw);if(Array.isArray(items))return migrate(items)}}catch{}
 }
 return [];
}
async function save(){
 const previous=baseline;
 const next=db;
 db=structuredClone(previous);
 saving=true;
 try {
   const existing=previous.find(c=>!SeaData.same(c,next.find(n=>n.id===c.id)));
   const changed=existing ? next.find(c=>c.id===existing.id) : next.find(c=>!versions.has(c.id));
   if(!existing&&!changed)return true;
   const cid=(existing||changed).id;
   const expected=existing ? versions.get(cid) : null;
   const order=orders.get(cid)??Date.now();
   const revision=await cloud.write(existing,changed,expected,order);
   if ((versions.get(cid)??null)===expected) {
     baseline=next;db=structuredClone(next);
     if(changed){versions.set(cid,revision);orders.set(cid,order)}
     else {versions.delete(cid);orders.delete(cid)}
   }
   return true;
 }catch(err){
   notify(err.code==='42501'?'O Supabase recusou a gravação. Verifique o acesso de organizador.':err.message,true);
   render();
   return false;
 }finally{saving=false}
}
function pinForm(form,c){
 form.dataset.competition=c?.id||'';
 form.dataset.revision=String(c?versions.get(c.id):'');
}
function checkForm(form){
 if(!ensureAdmin())return false;
 const cid=form.dataset.competition;
 if(!cid||String(versions.get(cid))===form.dataset.revision)return true;
 notify('O campeonato mudou em outro dispositivo. Feche e reabra o formulário.',true);
 return false;
}
function users(){try{const list=JSON.parse(safeRead(USERS_STORAGE)||'[]');return Array.isArray(list)?list:[]}catch{return []}}
function saveUsers(list){try{localStorage.setItem(USERS_STORAGE,JSON.stringify(list));return true}catch{return false}}
async function passwordHash(email,passwd){
 const plain='SEA-MCM-TEST:'+email+':'+passwd;
 if(globalThis.crypto?.subtle){const arr=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(plain)));return [...arr].map(x=>x.toString(16).padStart(2,'0')).join('')}
 // Fallback de compatibilidade file://; nunca tratar como segurança de verdade.
 let h=2166136261;for(const ch of plain){h=Math.imul(h^ch.charCodeAt(0),16777619)}return 'demo-'+(h>>>0).toString(16);
}
function isAdmin(){return state.user?.role==='admin'}
function canEdit(){return isAdmin()&&syncReady&&!syncFailed&&state.mode==='admin'}
function getComp(){return db.find(c=>c.id===state.comp)||null}
function getTeamName(c,teamId){return c.teams.find(t=>t.id===teamId)?.name||'Equipe removida'}
function notify(message,error=false){const e=$('#toast');e.textContent=message;e.className='toast'+(error?' error':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>e.classList.add('is-hidden'),4400)}
function message(title,desc){$('#message-title').textContent=title;$('#message-text').textContent=desc;showDialog('#message-dialog')}
function authError(msg){$('#auth-error').textContent=msg;$('#auth-error').classList.remove('is-hidden')}
function resetAuthError(){$('#auth-error').classList.add('is-hidden');$('#auth-error').textContent=''}
function authStep(step){$('#auth-start').classList.toggle('is-hidden',step!=='start');$('#auth-password-step').classList.toggle('is-hidden',step!=='password');$('#auth-signup-step').classList.toggle('is-hidden',step!=='signup');resetAuthError()}
function beginSession(email,name,provider='local'){
 state.user={email,name,role:'public',provider};state.mode='public';state.page='inicio';state.sport=null;state.comp=null;
 if(provider==='local'){
   db=structuredClone(localData);
   try{sessionStorage.setItem(SESSION,JSON.stringify({email,name,provider}))}catch{}
 }else{
   db=[];baseline=[];versions=new Map();orders=new Map();syncReady=false;syncFailed=false;
   try{sessionStorage.removeItem(SESSION)}catch{}
 }
 $('#auth').classList.add('is-hidden');$('#app').classList.remove('is-hidden');render();
}
function restoreSession(){
 try{
   const s=JSON.parse(sessionStorage.getItem(SESSION)||'null');
   if(s?.provider==='local'&&typeof s.name==='string'){beginSession(s.email,s.name);return true}
 }catch{}
 return false;
}
function showLogin(){
 stopSync?.();stopSync=null;syncReady=false;syncFailed=false;state.user=null;state.mode='public';state.page='inicio';state.comp=null;
 for(const dialog of $$('dialog[open]'))dialog.close();
 $('#app').classList.add('is-hidden');$('#auth').classList.remove('is-hidden');authStep('start');
 for(const selector of ['#auth-email-form','#auth-password-form','#auth-signup-form'])$(selector).reset();
}
async function logout(){
 if(state.user?.provider==='visitor'){showLogin();return}
 if(!confirm('Deseja sair do SEA-MCM?'))return;
 try{
   if(state.user?.provider==='google'||state.user?.provider==='email')await cloud.auth.signOut();
   try{sessionStorage.removeItem(SESSION)}catch{}
   showLogin();
 }catch{notify('Não foi possível encerrar a sessão. Tente novamente.',true)}
}
async function loginByEmail(){
 const email=state.authEmail;const pwd=$('#auth-password').value;
 const button=$('#auth-password-form button[type="submit"], #auth-password-form button');
 if(button)button.disabled=true;
 resetAuthError();
 try{
   const {auth}=await startCloud();
   const {error}=await auth.signInWithPassword({email,password:pwd});
   if(error)throw error;
 }catch(err){
   authError('Não foi possível entrar. Confira o e-mail e a senha ou use o Google.');
 }finally{if(button)button.disabled=false}
}
async function enterVisitor(){
 stopSync?.();stopSync=null;
 beginSession('','Visitante','visitor');
 try{
   const service=await startCloud();
   if(state.user?.provider!=='visitor')return;
   stopSync=service.subscribe(null,{
     role(){},
     data(items,newVersions,newOrders,ready){db=structuredClone(items);baseline=[];versions=newVersions;orders=newOrders;syncReady=ready;syncFailed=false;renderLive()},
     error(){syncFailed=true;renderLive()}
   });
 }catch{if(state.user?.provider==='visitor'){syncFailed=true;renderLive()}}
}
function startCloud(){
 if(cloudInit)return cloudInit;
 const cfg=window.SEA_SUPABASE_CONFIG;
 if(!cfg?.url||!cfg?.publishableKey)return Promise.reject(new Error('A configuração do Supabase está incompleta.'));
 if(location.protocol==='file:')return Promise.reject(new Error('Abra o site por HTTP ou HTTPS para usar o Google.'));
 cloudInit=(async()=>{
   try{
     await loadScript('vendor/supabase.js');
   }catch{
     await loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js');
   }
   cloud=SeaCloud.create(window.supabase,cfg);
   let signedInUserId;
   cloud.auth.onAuthStateChange((_event,session)=>{
     const user=session?.user;
     if(!user?.email||!user.email_confirmed_at||!['google','email'].includes(user.app_metadata?.provider)){
       signedInUserId=undefined;
       if(['google','email'].includes(state.user?.provider))showLogin();
       return;
     }
     if(signedInUserId===user.id&&stopSync)return;
     signedInUserId=user.id;
     stopSync?.();
     beginSession(user.email,user.user_metadata?.full_name||user.email.split('@')[0],user.app_metadata.provider);
     stopSync=cloud.subscribe(user,{
       role(active){
         if(active&&!isAdmin())state.mode='admin';
         if(!active){state.mode='public';if(state.page==='administracao')state.page='inicio'}
         state.user.role=active?'admin':'public';
         renderLive();
       },
       data(items,newVersions,newOrders,ready){
         db=structuredClone(items);baseline=items;versions=newVersions;orders=newOrders;
         syncReady=ready;syncFailed=false;renderLive();
       },
       error(){
         if(!syncFailed)notify('A conexão com o Supabase caiu. O portal vai tentar reconectar.',true);
         syncFailed=true;
         renderLive();
       }
     });
   });
   return cloud;
 })().catch(err=>{cloudInit=null;throw err});
 return cloudInit;
}
let googleLoginPending=false;
async function googleLogin(){
 if(googleLoginPending)return;
 googleLoginPending=true;
 const googleButton=$('#google-login');
 googleButton.disabled=true;
 try{
   const {auth}=await startCloud();
   const {error}=await auth.signInWithOAuth({
     provider:'google',
     options:{redirectTo:location.origin+location.pathname}
   });
   if(error)throw error;
 }catch(err){
   message('Não foi possível entrar com Google',err.message);
   googleLoginPending=false;
   googleButton.disabled=false;
 }
}
function loadScript(url){return new Promise((resolve,reject)=>{
 const tag=document.createElement('script');
 tag.src=url;
 tag.onload=resolve;
 tag.onerror=()=>{tag.remove();reject(Error('Não foi possível carregar o Supabase.'))};
 document.head.append(tag);
})}
function navigate(page){
 $('#more-nav').open=false;
 if(page==='administracao'&&!canEdit()){notify('Área restrita ao organizador.',true);return}
 state.page=page;state.comp=null;state.tab='equipes';render();window.scrollTo(0,0);
}
function openSport(sport){state.sport=sport;state.page='sport';state.comp=null;render();window.scrollTo(0,0)}
function openComp(id){const c=db.find(x=>x.id===id);if(!c)return;state.comp=c.id;state.sport=c.sport;state.page='competition';state.tab='equipes';render();window.scrollTo(0,0)}
function setTab(tab){state.tab=tab;render()}
const header=(title,subtitle,icon='🏆',tone='')=>`<section class="hero ${tone}"><div><div class="overline gold-text">SEA-MCM · 2026</div><h1>${esc(title)}</h1><p>${esc(subtitle)}</p></div><div class="hero-icon" aria-hidden="true">${icon}</div></section>`;
function title(text,meta=''){return `<h2 class="section-title">${text}${meta?` <small>${esc(meta)}</small>`:''}</h2>`}
function stats(cards){return `<div class="stat-grid">${cards.map(([label,n,desc])=>`<article class="stat-card"><small>${esc(label)}</small><strong>${esc(n)}</strong><span>${esc(desc||'')}</span></article>`).join('')}</div>`}
function empty(head,desc,action=''){return `<div class="empty"><div class="empty-icon">🏆</div><b>${esc(head)}</b><p>${esc(desc)}</p>${action}</div>`}
const btn=(act,label,css='primary',attrs='')=>`<button type="button" class="btn ${css}" data-action="${act}" ${attrs}>${label}</button>`;
function visibleCompetitions(){
 return state.shift ? db.filter(c=>c.shift===state.shift) : db;
}
function shiftFilter(){
 return '<label class="shift-filter">Turno<select id="shift-filter"><option value="">Todos os turnos</option>'+
   ['Manhã','Tarde','Noite'].map(s=>'<option '+(state.shift===s?'selected':'')+'>'+s+'</option>').join('')+'</select></label>';
}
function sportTile(s){
 const comps=visibleCompetitions().filter(c=>c.sport===s.id);
 const teams=comps.reduce((n,c)=>n+c.teams.length,0);
 return `<button class="tile" type="button" data-sport="${s.id}" aria-label="Abrir ${esc(s.name)}"><span class="tile-icon">${s.icon}</span><span class="tile-arrow" aria-hidden="true">›</span><b>${esc(s.name)}</b><small>♙ ${teams} equipe${teams===1?'':'s'} · ${comps.length} campeonato${comps.length===1?'':'s'}</small></button>`;
}
function seasonScreen(season){
 const winter=season==='inverno';const list=SPORTS.filter(x=>x.season===season);
 const groups=[...new Set(list.map(x=>x.group))];
 return '<button class="breadcrumbs" data-page="competicoes">← Voltar para Competições</button>'+header(winter?'Jogos de Inverno':'Jogos de Verão',winter?'Xadrez, tênis de mesa, jogos eletrônicos e jogos de mesa.':'Futsal, vôlei, basquete e queimada.',winter?'❄️':'☀️',winter?'indigo':'gold')+
 groups.map(g=>title((g==='Esportes'?'♟️ ':g==='Jogos Eletrônicos'?'🎮 ':'🎲 ')+esc(g))+`<div class="tiles">${list.filter(x=>x.group===g).map(sportTile).join('')}</div>`).join('');
}
function competitionCard(c){
 const sport=getSport(c.sport);const done=c.matches.filter(m=>m.status==='finished').length;
 return `<article class="competition-card"><div><span class="tag ${badgeStatus(c)}">${esc(c.status)}</span><h3>${sport.icon} ${esc(c.name)}</h3><small>${esc(sport.name)} · ${esc(c.shift||'Turno a definir')} · ${dateBR(c.date)} · ${c.teams.length} equipes · ${done}/${c.matches.length} jogos</small></div><div class="competition-actions"><button class="btn secondary small" data-action="open-comp" data-id="${esc(c.id)}">Abrir</button>${canEdit()?`<button class="btn secondary small" data-action="edit-comp" data-id="${esc(c.id)}">Editar</button>`:''}</div></article>`;
}
function seasonSummary(){
 const teams=visibleCompetitions().reduce((sum,c)=>sum+c.teams.length,0),matches=visibleCompetitions().reduce((sum,c)=>sum+c.matches.length,0),done=visibleCompetitions().reduce((sum,c)=>sum+c.matches.filter(m=>m.status==='finished').length,0);
 return stats([['Campeonatos',visibleCompetitions().length,'cadastrados'],['Equipes',teams,'inscrições'],['Partidas',matches,'confrontos'],['Finalizadas',done,'resultados']]);
}
function seasonCards(){
 const seasons=[
   ['verao','☀️','Jogos de Verão','Futsal, vôlei, basquete e queimada'],
   ['inverno','❄️','Jogos de Inverno','Esportes, eletrônicos e jogos de mesa']
 ];
 return `<div class="card-grid">${seasons.map(([id,icon,name,description])=>`
   <button type="button" class="feature-card" data-page="${id}">
     <span class="bubble" aria-hidden="true">${icon}</span>
     <span><b>${name}</b><small>${description}</small></span>
     <span class="season-card-action">Abrir <span aria-hidden="true">→</span></span>
   </button>`).join('')}</div>`;
}
function competitionsScreen(){
 return header('Competições','Escolha Verão ou Inverno para encontrar a modalidade.','🏆')+seasonCards();
}
function homeScreen(){
 const recent=[...visibleCompetitions()].reverse().slice(0,3);
 return `<section class="hero dark"><div><div class="overline gold-text">TEMPORADA 2026 · SEA-MCM</div><h1>Os jogos começam aqui.</h1><p>Acompanhe equipes, confrontos e resultados da Sociedade Esportiva e Acadêmica.</p><div style="margin-top:16px">${canEdit()?btn('new-comp','+ Criar campeonato','gold-btn'):btn('go-competitions','Explorar modalidades','gold-btn')}</div></div><img src="assets/escudo-sea-mcm.jpeg" alt="Escudo SEA-MCM" class="crest"></section>`+
 seasonSummary()+ title('Explore as competições')+
 seasonCards()+
 `<div class="row-heading" style="margin-top:24px">${title('Campeonatos recentes')}<button class="inline-nav" data-page="administracao" ${canEdit()?'':'hidden'}>Gerenciar modalidades →</button></div>`+
 (recent.length?`<div class="list-stack">${recent.map(competitionCard).join('')}</div>`:empty('Nenhum campeonato cadastrado','Entre como organizador e crie seu primeiro campeonato. Espectadores podem acompanhar os resultados com uma conta Google.'));
}
function sportScreen(){
 const sport=getSport(state.sport),comps=visibleCompetitions().filter(c=>c.sport===sport.id);
 return `<button class="breadcrumbs" data-page="${sport.season}">← Voltar para Jogos de ${sport.season==='verao'?'Verão':'Inverno'}</button>`+
 header(sport.name,`${sport.season==='verao'?'☀️ Verão':'❄️ Inverno'} · ${sport.group}`,sport.icon,sport.season==='inverno'?'indigo':'')+
 `<div class="row-heading">${title('Campeonatos da modalidade')}${canEdit()?btn('new-comp','+ Novo campeonato','primary',`data-sport="${sport.id}"`):''}</div>`+
 (comps.length?`<div class="competition-grid" style="margin-top:15px">${comps.map(competitionCard).join('')}</div>`:empty('Sem campeonatos nesta modalidade','A organização ainda não cadastrou competições aqui.'));
}
function teamRow(c,t){
 const players=t.players;
 const photo=SeaData.teamPhotoSource(t.muralPhoto);
 const key=SeaData.key(c.id,t.id);
 return `<article class="team-entry"><button type="button" class="team-entry-photo" data-action="view-photo" data-title="${esc(t.name)}" aria-label="Ampliar foto da equipe ${esc(t.name)}"><span class="team-photo-fallback" ${photo?'hidden':''}>👥</span><img data-team-photo-key="${esc(key)}" alt="Foto da equipe ${esc(t.name)}" loading="lazy" ${photo?'src="'+photo+'"':'hidden'}></button><div class="team-entry-main"><h3>${esc(t.name)}</h3><p>Turma: ${esc(t.className||'Não informada')} · Capitão: ${esc(t.captain||'Não informado')} · ${players.length} jogador(es)</p>${players.length?`<div class="chip-row" style="margin-top:9px">${players.map(p=>'<span class="chip player-chip"><strong>'+esc(p.name)+'</strong>'+(Number.isInteger(p.number)?'<small class="player-jersey">#'+p.number+'</small>':'')+'</span>').join('')}</div>`:''}${t.notes?`<p style="margin-top:8px">${esc(t.notes)}</p>`:''}</div>${canEdit()?`<div class="competition-actions"><button class="btn secondary small" data-action="edit-team" data-id="${esc(t.id)}">Editar</button><button class="btn danger small" data-action="delete-team" data-id="${esc(t.id)}">Arquivar</button></div>`:''}</article>`;
}
function matchItem(c,m){
 const teams=[c.teams.find(t=>t.id===m.teamA),c.teams.find(t=>t.id===m.teamB)];
 const names=teams.map(t=>t?.name||'Equipe removida');
 const score=m.status==='scheduled'?'×':(m.scoreA??'–')+' : '+(m.scoreB??'–');
 const data=' data-comp="'+esc(c.id)+'" data-id="'+esc(m.id)+'"';
 const penalty=m.kicks?.length?SeaLogic.shootout(m):null;
 const summary=penalty?'<div class="match-meta">Pênaltis '+penalty.scored.join(' : ')+
   (penalty.winner?' · '+esc(getTeamName(c,penalty.winner)):' · em disputa')+'</div>':'';
 const detail=btn('match-detail','Detalhes','secondary small',data);
 const edit=canEdit()?btn('edit-match','Corrigir','secondary small',data)+
   btn('delete-match','Arquivar','danger small',data):'';
 const teamFace=(team,side)=>{
   const key=team?SeaData.key(c.id,team.id):'';
   const photo=SeaData.teamPhotoSource(team?.muralPhoto);
   return '<span class="match-team '+side+'"><button type="button" class="match-team-photo" data-action="view-photo" data-title="'+esc(team?.name||'Equipe')+'" aria-label="Ver foto de '+esc(team?.name||'equipe')+'">'+
     '<span class="match-team-fallback" '+(photo?'hidden':'')+'>'+esc((team?.name||'?').trim().slice(0,1).toUpperCase())+'</span><img data-team-photo-key="'+esc(key)+'" alt="Foto da equipe '+esc(team?.name||'')+'" loading="lazy" '+(photo?'src="'+photo+'"':'hidden')+'></button><span>'+esc(team?.name||'Equipe removida')+'</span></span>';
 };
 return '<article class="match-card"><div class="match-main"><div class="match-league">'+esc(c.name)+' · '+(m.stage==='semi'?'Semifinal':m.stage==='final'?'Final':'Rodada '+(Number(m.round)||1))+(c.sport==='queimada'?(m.stage==='final'?' · 25 min':' · 15 min'):'')+
   '</div><div class="match-display">'+teamFace(teams[0],'left')+'<div class="score">'+esc(score)+
   '</div>'+teamFace(teams[1],'right')+'</div><div class="match-meta">'+dateBR(m.date)+
   (m.time?' · '+esc(m.time):'')+'</div>'+summary+'</div><div class="match-side"><span class="tag '+matchTag(m)+'">'+matchStatus(m)+
   '</span><div class="competition-actions">'+detail+edit+'</div></div></article>';
}
function scorersFor(c,withPhotos=false){
 const rows=SeaLogic.scorers(c);
 if(!rows.length)return empty('Sem gols registrados','Os gols atribuídos a jogadores aparecem aqui.');
 return '<div class="table-wrap"><table><thead><tr><th>Jogador</th><th>Equipe</th><th>Gols</th></tr></thead><tbody>'+
   rows.map(row=>{
     const team=c.teams.find(t=>t.id===row.teamId);
     const player=team?.players.find(p=>p.id===row.playerId);
     const photo=withPhotos?SeaData.photoSource(player?.photo):'';
     const image=withPhotos?'<img class="scorer-photo" alt="" data-photo-key="'+esc(SeaData.key(c.id,row.teamId,row.playerId))+'" '+(photo?'src="'+photo+'"':'hidden')+'>':'';
     return '<tr><td>'+image+esc(player?.name||row.name)+'</td><td>'+esc(team?.name||'Equipe arquivada')+
       '</td><td><b>'+row.goals+'</b></td></tr>';
   }).join('')+'</tbody></table></div>';
}
function historyScreen(){
 const records=allMatchRecords().filter(m=>m.status==='finished')
   .sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time));
 return header('Histórico de partidas','Consulte placares finais, gols e disputas de pênaltis.','▣')+
   (records.length?'<div class="list-stack">'+records.map(m=>matchItem(m.competition,m)).join('')+
     '</div>':empty('Nenhum resultado','As partidas finalizadas aparecem aqui.'));
}
function tableFor(c){
 if(c.format!=='grupos')return standingsTable(c);
 return ['A','B'].map(pool=>title('Grupo '+pool)+standingsTable({
   teams:c.teams.filter(t=>t.pool===pool),matches:c.matches.filter(m=>!m.stage||m.stage==='grupo')
 })).join('');
}
function standingsTable(c){
 const rows=SeaLogic.standings(c.teams,c.matches);
 if(!rows.length)return empty('Sem classificação','Cadastre equipes e registre resultados para visualizar a tabela.');
 return `<div class="table-wrap"><table><thead><tr><th>Pos.</th><th>Equipe</th><th>P</th><th>J</th><th>V</th><th>E</th><th>D</th><th>SG</th><th>GP</th></tr></thead><tbody>${rows.map((r,i)=>`<tr><td class="medal">${i+1}º</td><td class="bold-td">${esc(r.name)}</td><td><b>${r.p}</b></td><td>${r.j}</td><td>${r.v}</td><td>${r.e}</td><td>${r.d}</td><td>${r.sg}</td><td>${r.gf}</td></tr>`).join('')}</tbody></table></div><p class="hint">Critérios: pontos (3 por vitória), vitórias, saldo e gols/pontos pró. Confirme o regulamento oficial da modalidade antes de utilizar em competição real.</p>`;
}
function bracketFor(c){
 if(c.format==='grupos'){const games=c.matches.filter(m=>['semi','final'].includes(m.stage));return games.length?games.map(m=>matchItem(c,m)).join(''):empty('Aguardando semifinais','Os dois primeiros de cada grupo avançam.')}
 if(c.format!=='mata-mata')return empty('Formato de pontos corridos','A visualização de chaveamento está disponível para campeonatos eliminatórios.');
 if(!c.matches.length)return empty('Chaveamento ainda não gerado','Cadastre pelo menos duas equipes e clique em “Gerar confrontos”.');
 const rounds=[...new Set(c.matches.map(m=>Number(m.round)||1))].sort((a,b)=>a-b);
 return `<div class="bracket">${rounds.map(round=>`<div class="bracket-round"><h4>FASE ${round}</h4>${c.matches.filter(m=>Number(m.round)===round).map(m=>`<div class="bracket-entry"><div><span>${esc(getTeamName(c,m.teamA))}</span><b>${m.status==='finished'?m.scoreA:'–'}</b></div><div><span>${esc(getTeamName(c,m.teamB))}</span><b>${m.status==='finished'?m.scoreB:'–'}</b></div><small class="tag ${matchTag(m)}">${matchStatus(m)}</small></div>`).join('')}${(c.byes||[]).filter(b=>b.round===round).map(b=>`<div class="bracket-entry"><div>→ ${esc(getTeamName(c,b.teamId))}</div><small>Avança automaticamente</small></div>`).join('')}</div>`).join('')}</div>`;
}
function competitionScreen(){
 const c=getComp();if(!c)return empty('Campeonato não encontrado','Volte à página de modalidades.');
 const sport=getSport(c.sport);const finished=c.matches.filter(m=>m.status==='finished').length;
 const champion=c.championId?getTeamName(c,c.championId):null;
 let body='';
 if(state.tab==='equipes')body=`<div class="row-heading">${title('Equipes participantes')}${canEdit()?btn('new-team','+ Nova equipe'):''}</div>`+(c.teams.length?`<div class="list-stack" style="margin-top:14px">${c.teams.map(t=>teamRow(c,t)).join('')}</div>`:empty('Nenhuma equipe cadastrada','Cadastre as equipes, turmas, capitães e jogadores para começar.'));
 if(state.tab==='partidas')body=`<div class="row-heading">${title('Partidas e resultados')}<div>${canEdit()?btn('new-match','+ Partida','secondary')+' '+btn('generate','Gerar confrontos','primary'):''}</div></div>`+(c.matches.length?`<div class="list-stack" style="margin-top:14px">${[...c.matches].sort((a,b)=>(a.round||1)-(b.round||1)||(a.date||'').localeCompare(b.date||'')).map(m=>matchItem(c,m)).join('')}</div>`:empty('Nenhuma partida registrada','Gere automaticamente os confrontos ou adicione uma partida manualmente.'));
 if(state.tab==='historico'){
   const results=c.matches.filter(m=>m.status==='finished').sort((a,b)=>(b.date+b.time).localeCompare(a.date+a.time));
   body=title('Histórico')+(results.length?`<div class="list-stack">${results.map(m=>matchItem(c,m)).join('')}</div>`:empty('Nenhum resultado','As partidas finalizadas deste campeonato aparecem aqui.'));
 }
 if(state.tab==='classificacao')body=title('Classificação')+tableFor(c);
 if(state.tab==='artilharia')body=title('Artilharia')+scorersFor(c);
 if(state.tab==='chaveamento')body=`<div class="row-heading">${title('Chaveamento')}${canEdit()&&c.format!=='liga'?btn('advance','Avançar fase','secondary'):''}</div>`+bracketFor(c);
 return `<button class="breadcrumbs" data-sport="${sport.id}">← Voltar para ${esc(sport.name)}</button>`+
 header(c.name,`${sport.name} · ${c.shift||'Turno a definir'} · ${dateBR(c.date)} · ${c.format==='mata-mata'?'Eliminatória':c.format==='grupos'?'Grupos A e B':'Pontos corridos'}`,sport.icon)+
 `${champion?`<div class="winner-box">🏆 Campeão: ${esc(champion)}</div>`:''}`+
 stats([['Equipes',c.teams.length,'inscritas'],['Finalizadas',finished,'partidas'],['Pendentes',c.matches.length-finished,'partidas'],['Situação',c.status,'do campeonato']])+
 `${canEdit()?`<div class="line-actions"><div class="chip-row">${btn('edit-comp','Editar campeonato','secondary',`data-id="${esc(c.id)}"`)} ${btn('reset-results','Zerar resultados','danger')} ${btn('delete-comp','Arquivar campeonato','danger',`data-id="${esc(c.id)}"`)}</div>${btn('choose-champion','Definir campeão','gold-btn')}</div>`:''}`+
 `<div class="tabs">${[['equipes','♙ Equipes'],['partidas','▣ Partidas'],['classificacao','▤ Classificação'],['chaveamento','🏆 Chaveamento'],['historico','Histórico'],...(SeaLogic.goalSports.includes(c.sport)?[['artilharia','Artilharia']]:[])].map(([v,label])=>`<button class="tab ${state.tab===v?'active':''}" data-tab="${v}">${label}</button>`).join('')}</div>`+body;
}

/* Continuação 2.0.1 — inicialização, páginas e ações (corrige splash permanente). */
function allMatchRecords(){return visibleCompetitions().flatMap(c=>c.matches.map(m=>({...m,competition:c})))}
function matchesScreen(){
 const list=allMatchRecords();
 return header('Partidas','Calendário, confrontos e resultados de todas as modalidades.','▣')+
 `<div class="row-heading">${title('Calendário de jogos',`${list.length} partida(s)`)}</div>`+
 (list.length?`<div class="list-stack">${list.sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999')).map(m=>matchItem(m.competition,m)).join('')}</div>`:empty('Nenhuma partida agendada','O organizador poderá criar confrontos em cada campeonato.'));
}
function classificationScreen(){
 if(!state.selectedStanding||!visibleCompetitions().some(c=>c.id===state.selectedStanding))state.selectedStanding=visibleCompetitions()[0]?.id||null;
 const c=visibleCompetitions().find(x=>x.id===state.selectedStanding);
 return header('Classificação','Resultados e posições atualizados após cada placar registrado.','▤')+
 (c?`<div class="panel"><label>Escolha o campeonato<select id="standings-select">${visibleCompetitions().map(x=>`<option value="${esc(x.id)}" ${c.id===x.id?'selected':''}>${esc(x.name)} · ${esc(getSport(x.sport).name)}</option>`).join('')}</select></label></div>${tableFor(c)}`:empty('Sem classificação','Cadastre um campeonato e suas equipes para consultar a tabela.'));
}
function statisticsScreen(){
 const records=allMatchRecords();const finished=records.filter(m=>m.status==='finished');
 const sports=SPORTS.map(s=>({sport:s,comps:visibleCompetitions().filter(c=>c.sport===s.id)})).filter(x=>x.comps.length);
 return header('Estatísticas','Resumo das competições, partidas e artilheiros.','◫')+
 seasonSummary()+title('Por modalidade')+
 (sports.length?`<div class="tiles">${sports.map(x=>`<button class="tile" data-sport="${x.sport.id}"><span class="tile-icon">${x.sport.icon}</span><b>${esc(x.sport.name)}</b><small>${x.comps.length} campeonato(s) · ${x.comps.reduce((n,c)=>n+c.teams.length,0)} equipes</small></button>`).join('')}</div>`:empty('Ainda sem estatísticas','Adicione campeonatos e registre resultados.'))+
 `<p class="hint">${finished.length} partidas finalizadas · ${records.length-finished.length} não finalizadas.</p>`+
 cardStatsTable(records)+bestPlayerTable(records)+
 sports.filter(x=>SeaLogic.goalSports.includes(x.sport.id)).flatMap(x=>x.comps).map(c=>title('Artilharia · '+esc(c.name))+scorersFor(c,true)).join('');
}
function cardStatsTable(records){
 const rows=new Map();
 for(const {competition:c,...m} of records){
   if(m.status==='scheduled')continue;
   for(const card of m.cards||[]){
     const team=c.teams.find(t=>t.id===card.teamId),player=team?.players.find(p=>p.id===card.playerId);
     const key=JSON.stringify([c.id,card.teamId,card.playerId]);
     if(!rows.has(key))rows.set(key,{name:card.name||player?.publicName||player?.name||'Jogador',team:team?.name||'Equipe removida',competition:c.name,yellow:0,red:0});
     const row=rows.get(key);if(card.type==='yellow')row.yellow++;if(card.type==='red')row.red++;
   }
 }
 const values=[...rows.values()].sort((a,b)=>(b.yellow+b.red)-(a.yellow+a.red)||b.red-a.red||a.name.localeCompare(b.name,'pt-BR'));
 return title('Cartões',`${values.reduce((n,r)=>n+r.yellow+r.red,0)} registro(s)`)+(values.length?'<div class="table-wrap"><table><thead><tr><th>Jogador</th><th>Equipe</th><th>Campeonato</th><th>🟨 Amarelos</th><th>🟥 Vermelhos</th></tr></thead><tbody>'+values.map(r=>'<tr><td>'+esc(r.name)+'</td><td>'+esc(r.team)+'</td><td>'+esc(r.competition)+'</td><td>'+r.yellow+'</td><td>'+r.red+'</td></tr>').join('')+'</tbody></table></div>':empty('Nenhum cartão registrado','Os cartões adicionados nos detalhes das partidas aparecerão nesta tabela.'));
}
function bestPlayerTable(records){
 const rows=new Map();
 for(const {competition:c,...m} of records){
   const award=m.playerOfMatch;if(!award)continue;
   const team=c.teams.find(t=>t.id===award.teamId),player=team?.players.find(p=>p.id===award.playerId);
   const key=JSON.stringify([c.id,award.teamId,award.playerId]);
   if(!rows.has(key))rows.set(key,{name:award.name||player?.publicName||player?.name||'Jogador',team:team?.name||'Equipe removida',competition:c.name,matches:0});
   rows.get(key).matches++;
 }
 const values=[...rows.values()].sort((a,b)=>b.matches-a.matches||a.name.localeCompare(b.name,'pt-BR'));
 return title('Melhores jogadores',`${values.reduce((n,r)=>n+r.matches,0)} prêmio(s)`)+(values.length?'<div class="table-wrap"><table><thead><tr><th>Jogador</th><th>Equipe</th><th>Campeonato</th><th>Melhor do jogo</th></tr></thead><tbody>'+values.map(r=>'<tr><td>'+esc(r.name)+'</td><td>'+esc(r.team)+'</td><td>'+esc(r.competition)+'</td><td><b>'+r.matches+'</b></td></tr>').join('')+'</tbody></table></div>':empty('Nenhum destaque registrado','O melhor jogador escolhido em cada partida aparecerá nesta tabela.'));
}
function teamsScreen(){
 const all=visibleCompetitions().flatMap(c=>c.teams.map(t=>({t,c})));
 return header('Equipes','Consulte os participantes por campeonato e modalidade.','♙')+
 (all.length?`<div class="list-stack">${all.map(({t,c})=>`<article class="team-entry"><div><h3>${esc(t.name)}</h3><p>${esc(t.className||'Turma não informada')} · ${esc(c.name)} · ${esc(getSport(c.sport).name)}</p><small>${(t.players||[]).length} jogador(es)</small></div><button class="btn secondary small" data-action="open-comp" data-id="${esc(c.id)}">Ver campeonato</button></article>`).join('')}</div>`:empty('Nenhuma equipe cadastrada','Crie um campeonato, abra-o e cadastre uma equipe.'));
}
function operationScreen(){
 const all=allMatchRecords();let live=all.filter(m=>m.status==='live'),upcoming=all.filter(m=>m.status==='scheduled'&&(!m.date||m.date>=today())),late=all.filter(m=>m.status==='scheduled'&&m.date&&m.date<today()),done=all.filter(m=>m.status==='finished');
 const section=(name,arr,desc)=>`<div class="row-heading">${title(name,`${arr.length}`)}</div>`+(arr.length?`<div class="list-stack">${arr.map(m=>matchItem(m.competition,m)).join('')}</div>`:empty(desc,'Não há partidas nessa situação.'));
 return header('Operação do Dia','Acompanhe partidas em andamento, próximas, atrasadas e finalizadas.','◷','dark')+section('🔴 Acontecendo agora',live,'Nenhuma partida em andamento')+section('🔵 Próximas partidas',upcoming,'Nenhuma partida agendada')+section('🟠 Atrasadas',late,'Nenhuma partida atrasada')+section('🟢 Finalizadas',done,'Nenhuma partida finalizada');
}
function muralScreen(){
 const competitions=visibleCompetitions().filter(c=>c.teams.length);
 const sports=SPORTS.filter(s=>competitions.some(c=>c.sport===s.id));
 const heading=header('Mural dos Times','Veja as fotos das equipes por modalidade.','📸');
 if(!sports.length)return heading+empty('Nenhuma equipe neste turno','Escolha outro turno para ver as equipes.');
 const sport=sports.find(s=>s.id===state.muralSport)||sports[0];
 const select='<label class="mural-filter">Modalidade<select id="mural-sport">'+sports.map(s=>
   `<option value="${s.id}" ${sport.id===s.id?'selected':''}>${esc(s.name)}</option>`).join('')+'</select></label>';
 return heading+select+competitions.filter(c=>c.sport===sport.id).map(c=>
   title(esc(c.name),c.shift||'')+`<div class="mural-grid">${c.teams.map(t=>`
     <article class="mural-card">
       <div class="mural-frame">
         <span class="mural-placeholder">Foto ainda não publicada</span>
         <img data-mural-key="${esc(SeaData.key(c.id,t.id))}" alt="Foto da equipe ${esc(t.name)}" loading="lazy" hidden>
       </div>
       <div class="mural-caption"><h3>${esc(t.name)}</h3>${t.className?`<small>${esc(t.className)}</small>`:''}</div>
     </article>`).join('')}</div>`).join('');
}
async function loadMuralPhotos(){
 const select=$('#mural-sport');
 if(!select)return;
 const frames=$$('img[data-mural-key]');
 const localPhotos=new Map(visibleCompetitions().filter(c=>c.sport===select.value).flatMap(c=>
   c.teams.map(t=>[SeaData.key(c.id,t.id),t.muralPhoto])));
 try{
   const local=state.user?.provider==='local';
   if(!local&&!cloud)return;
   const photos=local?Object.fromEntries(localPhotos):await cloud.muralPhotos(select.value,state.shift);
   for(const frame of frames){
     const src=SeaData.teamPhotoSource(photos?.[frame.dataset.muralKey]);
     if(!src||!frame.isConnected)continue;
     frame.src=src;
     frame.hidden=false;
     frame.previousElementSibling.hidden=true;
   }
 }catch(error){
   if(select.isConnected)frames.forEach(frame=>{
     frame.previousElementSibling.textContent='Foto indisponível no momento';
   });
   console.warn('Fotos do mural indisponíveis',error.code);
 }
}
function adminScreen(){
 if(!canEdit())return empty('Área restrita','Entre como organizador para gerenciar as modalidades.');
 return header('Painel do Organizador','Gerencie equipes, confrontos, classificação e campeões.','⚙','dark')+
 `<div class="panel">Selecione uma modalidade para administrar os campeonatos sincronizados.</div>`+
 title('Modalidades')+`<div class="tiles">${SPORTS.map(sportTile).join('')}</div>`+
 `<div class="row-heading">${title('Campeonatos cadastrados')}${btn('new-comp','+ Criar campeonato')}</div>`+
 (visibleCompetitions().length?`<div class="list-stack">${visibleCompetitions().map(competitionCard).join('')}</div>`:empty('Nenhum campeonato','Crie uma competição para começar.'))+
 `<div class="panel info"><h3>Backup de dados</h3><p>Exporte um backup dos campeonatos sincronizados ou importe os que ainda estiverem ausentes do Supabase.</p>${btn('export-data','Exportar backup JSON','secondary')} <label class="import-label">Importar backup JSON <input type="file" accept="application/json,.json" id="import-data"></label>${localData.length?' <button class="btn secondary" data-action="migrate-local">Migrar dados deste navegador</button> <button class="btn secondary" data-action="export-local">Exportar dados locais</button>':''}</div>`;
}
function render(){
 if(!state.user)return;
 const screens={historico:historyScreen,inicio:homeScreen,competicoes:competitionsScreen,verao:()=>seasonScreen('verao'),inverno:()=>seasonScreen('inverno'),partidas:matchesScreen,classificacao:classificationScreen,estatisticas:statisticsScreen,equipes:teamsScreen,operacao:operationScreen,mural:muralScreen,administracao:adminScreen,sport:sportScreen,competition:competitionScreen};
 $('#content').innerHTML=(state.page==='competition'?'':shiftFilter())+(screens[state.page]||homeScreen)();
 if(state.page==='estatisticas')void loadStatisticsPhotos();
 if(state.page==='competition'||state.page==='partidas'||state.page==='historico')void loadPublicPhotos();
 if(state.page==='mural')void loadMuralPhotos();
 const currentNav=['verao','inverno','sport','competition'].includes(state.page)?'competicoes':state.page;
 $$('#main-nav button[data-page]').forEach(button=>{
   const active=button.dataset.page===currentNav;
   button.classList.toggle('active',active);
   if(active)button.setAttribute('aria-current','page');
   else button.removeAttribute('aria-current');
 });
 $('#more-nav summary').classList.toggle('active',Boolean($('#more-nav button.active')));
 $$('.admin-control').forEach(e=>e.classList.toggle('is-hidden',!canEdit()));
 $('#account-name').textContent=state.user.name;
 $('#account-role').textContent=state.mode==='admin'?'Organizador':state.user.role==='admin'?'Modo público':'Público';
 $('#account-avatar').textContent=state.user.name[0]?.toUpperCase()||'V';
 $('#context-label').textContent=canEdit()?'PAINEL ADMINISTRATIVO · TEMPORADA 2026':'PORTAL PÚBLICO · TEMPORADA 2026';
 $('#switch-mode').classList.toggle('is-hidden',!isAdmin());
 $('#switch-mode').textContent=canEdit()?'Visão pública':'Visão administrativa';
 $('#sync-status').textContent=state.user.provider==='local'?'Dados locais · leitura':syncFailed?'Sincronização indisponível':syncReady?'Sincronizado':'Aguardando Supabase';
 $('#local-backup').classList.toggle('is-hidden',!localData.length || state.user.provider!=='local');
 const exit=$('.header-exit');
 exit.textContent=state.user.provider==='visitor'?'Área administrativa':'↪';
 exit.title=state.user.provider==='visitor'?'Entrar como organizador ou com Google':'Sair';
}
async function loadStatisticsPhotos(){
 const missing=[...document.querySelectorAll('img[data-photo-key][hidden]')];
 if(!cloud||!missing.length||state.user?.provider==='local')return;
 try{
   const photos=await cloud.statisticsPhotos(missing.map(img=>img.dataset.photoKey));
   for(const img of missing){
     const src=SeaData.photoSource(photos[img.dataset.photoKey]);
     if(img.isConnected&&src){img.src=src;img.hidden=false}
   }
 }catch(error){console.warn('Fotos da artilharia indisponíveis',error.code)}
}
async function loadPublicPhotos(){
 if(!cloud||state.user?.provider==='local')return;
 const teams=[...document.querySelectorAll('img[data-team-photo-key][hidden]')];
 const teamKeys=[...new Set(teams.map(img=>img.dataset.teamPhotoKey).filter(Boolean))];
 try{
   const teamPhotos=teamKeys.length?await cloud.matchTeamPhotos(teamKeys):{};
   for(const img of teams){const src=SeaData.teamPhotoSource(teamPhotos[img.dataset.teamPhotoKey]);if(img.isConnected&&src){img.src=src;img.hidden=false;if(img.previousElementSibling)img.previousElementSibling.hidden=true}}
 }catch(error){console.warn('Fotos públicas indisponíveis',error.code)}
}
function renderLive(){render()}
function ensureAdmin(){
 if(saving){notify('Aguarde a gravação em andamento.',true);return false}
 if(!canEdit()){notify('Ação exclusiva do organizador com o Supabase conectado.',true);return false}
 return true;
}
function showDialog(selector){const el=$(selector);if(el&&!el.open)el.showModal()}
function openCompForm(champ=null,sport=null){
 if(!ensureAdmin())return;
 const f=$('#comp-form');f.reset();pinForm(f,champ);f.elements.id.value=champ?.id||'';
 const select=f.elements.sport;select.replaceChildren(...SPORTS.map(s=>new Option(s.name,s.id)));
 select.value=champ?.sport||sport||state.sport||'futsal';
 f.elements.shift.value=champ?.shift??state.shift;
 f.elements.name.value=champ?.name||'';f.elements.format.value=champ?.format||'liga';
 f.elements.date.value=champ?.date||today();f.elements.status.value=champ?.status||'Planejado';
 $('#comp-form-title').textContent=champ?'Editar campeonato':'Novo campeonato';showDialog('#comp-dialog');
}
function playerInputs(players=[]){
 const root=$('#player-inputs');root.replaceChildren();
 (players.length?players:[null]).forEach(addPlayerInput);
}
function addPlayerInput(player=null){
 const row=document.createElement('fieldset');
 row.className='roster-row';
 row.dataset.player=player?.id||'';
 row.innerHTML='<label>Nome<input class="player-name" maxlength="80" autocomplete="off"></label>'+
   '<label>Nº<input class="player-number" type="number" min="0" max="999" step="1"></label>'+
   '<label class="public-name-field">Nome no portal (opcional)<input class="player-public-name" maxlength="60" placeholder="Primeiro nome ou apelido" autocomplete="off"></label>'+
   '<label class="player-image">Foto<input class="player-photo" type="file" accept="image/jpeg,image/png,image/webp"></label>'+
   (SeaData.photoSource(player?.photo)?'<label class="player-image"><img src="'+player.photo+
     '" alt="" width="36" height="36"><span><input class="remove-photo" type="checkbox"> Remover foto</span></label>':'')+
   '<button type="button" class="btn secondary small remove-player">Remover jogador</button>';
 row.querySelector('.player-name').value=player?.name||'';
 row.querySelector('.player-public-name').value=player?.publicName||'';
 row.querySelector('.player-number').value=player?.number??'';
 row.querySelector('.remove-player').addEventListener('click',()=>row.remove());
 $('#player-inputs').append(row);
}
async function readPlayers(team){
 const numbers=new Set();
 const players=await Promise.all($$('#player-inputs .roster-row').map(async row=>{
   const old=team?.players.find(p=>p.id===row.dataset.player);
   const name=row.querySelector('.player-name').value.trim();
   const publicName=row.querySelector('.player-public-name').value.trim();
   const field=row.querySelector('.player-number');
   const file=row.querySelector('.player-photo').files[0];
   if(!name){
     if(!old&&!publicName&&!field.value&&!file)return null;
     throw new Error('Informe o nome de cada jogador ou remova a linha.');
   }
   const number=field.value===''?null:field.valueAsNumber;
   if(number===null&&(!old||old.number!==null))throw new Error('Informe o número de '+name+'.');
   if(number!==null){
     if(!Number.isInteger(number)||number<0||number>999||numbers.has(number)){
       throw new Error('Use números inteiros distintos de 0 a 999 na equipe.');
     }
     numbers.add(number);
   }
   const photo=file?await SeaData.preparePhoto(file):row.querySelector('.remove-photo')?.checked?'':old?.photo||'';
   return {id:old?.id||id(),name,publicName,number,photo};
 }));
 return players.filter(Boolean);
}
function openTeamForm(t=null){
 if(!ensureAdmin())return;const c=getComp();if(!c){notify('Selecione um campeonato.',true);return}
 const f=$('#team-form');f.reset();pinForm(f,c);f.elements.id.value=t?.id||'';f.elements.name.value=t?.name||'';f.elements.className.value=t?.className||'';f.elements.captain.value=t?.captain||'';f.elements.notes.value=t?.notes||'';
 $('#team-group').hidden=c.format!=='grupos';f.elements.pool.value=t?.pool||'A';
 const preview=$('#mural-photo-preview');
 const photo=SeaData.teamPhotoSource(t?.muralPhoto);
 preview.hidden=!photo;
 if(photo)preview.querySelector('img').src=photo;
 else preview.querySelector('img').removeAttribute('src');
 playerInputs(t?.players||[]);$('#team-form-title').textContent=t?'Editar equipe':'Nova equipe';showDialog('#team-dialog');
}
function openMatchForm(m=null){
 if(!ensureAdmin())return;const c=getComp();if(!c)return;
 if(c.teams.length<2){message('Cadastre equipes','Adicione pelo menos duas equipes antes de registrar uma partida.');return}
 const f=$('#match-form');f.reset();pinForm(f,c);f.elements.id.value=m?.id||'';
 for(const key of ['teamA','teamB'])f.elements[key].replaceChildren(...c.teams.map(t=>new Option(t.name,t.id)));
 f.elements.teamA.value=m?.teamA||c.teams[0].id;
 f.elements.teamB.value=m?.teamB||c.teams[1].id;
 f.elements.date.value=m?.date||today();f.elements.time.value=m?.time||'';
 f.elements.status.value=m?.status||'scheduled';
 f.elements.scoreA.value=m?.scoreA??'';f.elements.scoreB.value=m?.scoreB??'';
 $('#match-form-title').textContent=m?'Corrigir partida':'Nova partida';syncScoreVisibility();showDialog('#match-dialog');
}
function syncScoreVisibility(){const scoring=$('#match-form').elements.status.value!=='scheduled';$('#score-grid').classList.toggle('is-hidden',!scoring)}
async function updateAndStay(msg){if(!await save())return;render();notify(msg)}
function generateMatches(){
 if(!ensureAdmin())return;const c=getComp();if(!c)return;
 if(c.teams.length<2){message('São necessárias duas equipes','Cadastre pelo menos duas equipes para gerar os confrontos.');return}
 if(c.matches.length&&!confirm('Arquivar as partidas atuais e gerar uma nova tabela de jogos?'))return;
 let pairs,byes=[];
 if(c.format==='mata-mata'){const fixture=SeaLogic.eliminationPairs(c.teams.map(t=>t.id));pairs=fixture.matches;byes=fixture.byes}else if(c.format==='grupos'){
   if(c.teams.some(t=>!['A','B'].includes(t.pool))||['A','B'].some(g=>c.teams.filter(t=>t.pool===g).length<2)){
     notify('Distribua todas as equipes entre os grupos, com pelo menos duas por grupo.',true);return
   }
   pairs=['A','B'].flatMap(g=>SeaLogic.roundRobin(c.teams.filter(t=>t.pool===g).map(t=>t.id)).map(m=>({...m,stage:'grupo'})));
 }else pairs=SeaLogic.roundRobin(c.teams.map(t=>t.id));
 c.matches=pairs.map(x=>({id:id(),...x,date:c.date||today(),time:'',scoreA:null,scoreB:null,status:'scheduled',goals:[],kicks:[],cards:[],playerOfMatch:null}));c.byes=byes;c.championId=null;
 state.tab='partidas';updateAndStay(`${c.matches.length} confronto(s) criado(s).`);
}
function advanceGroups(c){
 const semis=c.matches.filter(m=>m.stage==='semi'), final=c.matches.find(m=>m.stage==='final');
 let pairs,stage;
 if(final){
   const winner=SeaLogic.winnerOf(final);
   if(!winner)return notify('Finalize a decisão com um vencedor.',true);
   c.championId=winner;return updateAndStay('Campeão definido.');
 }
 if(semis.length){
   const winners=SeaLogic.winners(semis);
   if(semis.length!==2||!winners)return notify('Finalize as duas semifinais com um vencedor.',true);
   pairs=[winners];stage='final';
 }else{
   if(c.teams.some(t=>!['A','B'].includes(t.pool)))return notify('Defina o grupo de cada equipe.',true);
   const leaders=[];
   for(const group of ['A','B']){
     const teams=c.teams.filter(t=>t.pool===group);
     const games=c.matches.filter(m=>(!m.stage||m.stage==='grupo')&&[m.teamA,m.teamB].every(id=>teams.some(t=>t.id===id)));
     const expected=SeaLogic.roundRobin(teams.map(t=>t.id));
     if(!expected.length||games.some(m=>m.status!=='finished')||expected.some(p=>!games.some(m=>[m.teamA,m.teamB].includes(p.teamA)&&[m.teamA,m.teamB].includes(p.teamB)))){
       return notify('Complete os jogos de todos contra todos em cada grupo.',true);
     }
     leaders.push(SeaLogic.standings(teams,games).map(t=>t.id));
   }
   pairs=[[leaders[0][0],leaders[1][1]],[leaders[1][0],leaders[0][1]]];stage='semi';
 }
 const round=Math.max(0,...c.matches.map(m=>m.round))+1;
 pairs.forEach(([teamA,teamB],i)=>{
   const official=c.id==='queimada-tarde-2026';
   const time=official?(stage==='final'?'14:40':['13:00','13:15'][i]):'';
   c.matches.push({id:id(),round,stage,teamA,teamB,date:official?'2026-12-10':'',time,scoreA:null,scoreB:null,status:'scheduled',goals:[],kicks:[],cards:[],playerOfMatch:null});
 });
 return updateAndStay(stage==='semi'?'Semifinais criadas.':'Final criada.');
}
function advanceRound(){
 if(!ensureAdmin())return;const c=getComp();if(c?.format==='grupos'){advanceGroups(c);return}if(!c||c.format!=='mata-mata')return;
 if(!c.matches.length){notify('Gere os confrontos da eliminatória primeiro.',true);return}
 const round=Math.max(1,...c.matches.map(m=>Number(m.round)||1));const games=c.matches.filter(m=>m.round===round);const winners=SeaLogic.winners(games);
 if(!winners){message('Resultados pendentes','Finalize todas as partidas e complete a disputa de pênaltis nos empates antes de avançar.');return}
 const all=[...winners,...c.byes.filter(b=>b.round===round).map(b=>b.teamId)];
 if(all.length<=1){c.championId=all[0]||null;updateAndStay('Campeão definido!');return}
 if(c.matches.some(m=>m.round===round+1)){message('Fase já gerada','A próxima fase já está cadastrada.');return}
 const next=SeaLogic.eliminationPairs(all,round+1);
 c.matches.push(...next.matches.map(m=>({...m,id:id(),date:'',time:'',scoreA:null,scoreB:null,status:'scheduled',goals:[],kicks:[],cards:[],playerOfMatch:null})));
 c.byes.push(...next.byes);updateAndStay('Próxima fase gerada!');
}
async function handleAction(e){
 const button=e.target.closest('[data-action],[data-page],[data-sport],[data-tab],[data-close]');if(!button)return;
 const {action,page,sport,tab,close,id:targetId}=button.dataset;
 if(close){$('#'+close)?.close();return}
 if(page){navigate(page);return}
 if(sport && !action){openSport(sport);return}
 if(tab){setTab(tab);return}
 const c=button.dataset.comp?db.find(item=>item.id===button.dataset.comp):getComp();
 switch(action){
 case 'logout':logout();break;
 case 'toggle-mode':if(isAdmin()){state.mode=canEdit()?'public':'admin';navigate('inicio')}break;
 case 'auth-back':authStep('start');break;
 case 'go-competitions':navigate('competicoes');break;
 case 'open-comp':openComp(targetId);break;
 case 'new-comp':openCompForm(null,button.dataset.sport);break;
 case 'edit-comp':openCompForm(db.find(x=>x.id===targetId)||c);break;
 case 'delete-comp':if(ensureAdmin()&&confirm('Arquivar campeonato, equipes e partidas?')){db=db.filter(x=>x.id!==targetId);if(await save()){navigate('administracao');notify('Campeonato arquivado.')}}break;
 case 'new-team':openTeamForm();break;
 case 'edit-team':if(c)openTeamForm(c.teams.find(t=>t.id===targetId));break;
 case 'delete-team':if(ensureAdmin()&&c){if(c.matches.some(m=>m.teamA===targetId||m.teamB===targetId)||c.championId===targetId||c.byes.some(b=>b.teamId===targetId)){message('Não foi possível excluir','A equipe está vinculada a partidas ou ao chaveamento.');return}if(confirm('Arquivar esta equipe?')){c.teams=c.teams.filter(t=>t.id!==targetId);updateAndStay('Equipe arquivada.')}}break;
 case 'new-match':openMatchForm();break;
 case 'edit-match':if(c){openComp(c.id);state.tab='partidas';render();openMatchForm(c.matches.find(m=>m.id===targetId))}break;
 case 'delete-match':if(ensureAdmin()&&c&&c.matches.some(m=>m.id===targetId)&&confirm('Arquivar esta partida?')){c.matches=c.matches.filter(m=>m.id!==targetId);updateAndStay('Partida arquivada.')}break;
 case 'generate':generateMatches();break;
 case 'advance':advanceRound();break;
 case 'reset-results':if(ensureAdmin()&&c&&confirm('Zerar todos os placares deste campeonato?')){c.matches.forEach(m=>{m.status='scheduled';m.scoreA=null;m.scoreB=null;m.goals=[];m.kicks=[];m.cards=[];m.playerOfMatch=null});c.championId=null;updateAndStay('Resultados zerados.')}break;
 case 'choose-champion':if(ensureAdmin()&&c){if(!c.teams.length){message('Sem equipes','Cadastre pelo menos uma equipe.');return}const names=c.teams.map((t,i)=>`${i+1} — ${t.name}`).join('\n');const input=prompt(`Escolha o número do campeão:\n${names}`);if(input!==null){const t=c.teams[Number(input)-1];if(t){c.championId=t.id;updateAndStay(`Campeão: ${t.name}`)}else notify('Número inválido.',true)}}break;
 case 'export-data':exportData(db);break;
 case 'export-local':exportData(localData);break;
 case 'migrate-local':await importRecords(localData);break;
 case 'match-detail':if(c)openMatchDetail(c,targetId);break;
 case 'clear-best-player':await clearPlayerOfMatch();break;
 case 'view-photo':{
   const img=button.querySelector('img:not([hidden])');
   if(img?.src){$('#photo-viewer-image').src=img.src;$('#photo-viewer-image').alt=button.dataset.title||'Foto';$('#photo-viewer-title').textContent=button.dataset.title||'Foto';showDialog('#photo-viewer')}
   break;
 }
 case 'undo-match-event':await undoMatchEvent(button.dataset.event);break;
 }
}
function exportData(items){
 const payload={version:3,exportedAt:new Date().toISOString(),championships:items};
 const blob=new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');
 a.href=url;a.download='SEA-MCM-backup.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
}
async function importRecords(items){
 if(!ensureAdmin()||!items.length)return;
 if(!confirm('Importar somente campeonatos ausentes e conservar os dados locais?'))return;
 let imported=0, skipped=0;
 saving=true;
 try{
   for(const c of items){
     if(versions.has(c.id)){skipped++;continue}
     try{await cloud.write(null,c,null,Date.now()+imported);imported++}
     catch(err){if(err.code!=='PT409')throw err;skipped++}
   }
   notify(imported+' campeonato(s) importado(s) · '+skipped+' já existente(s) ou arquivado(s).');
 }catch(err){
   message('Importação interrompida',imported+' campeonato(s) gravado(s). O original foi preservado. '+err.message);
 }finally{saving=false}
}
async function importData(file){
 if(!ensureAdmin()||!file)return;
 try{
   const data=JSON.parse(await file.text());
   const items=Array.isArray(data)?data:data.championships;
   if(!Array.isArray(items))throw new Error('Formato inválido');
   await importRecords(migrate(items));
 }catch{notify('Arquivo de backup inválido.',true)}
}
function activeDetail(){
 const dialog=$('#match-detail');
 const c=db.find(x=>x.id===dialog.dataset.competition);
 return {c,m:c?.matches.find(x=>x.id===dialog.dataset.match)};
}
function eventPlayers(c,m){
 return c.teams.filter(t=>[m.teamA,m.teamB].includes(t.id)).flatMap(t=>
   t.players.map(p=>({...p,teamId:t.id,teamName:t.name})));
}
function eventOptions(c,m,teamId=null){
 return eventPlayers(c,m).filter(p=>!teamId||p.teamId===teamId).map(p=>
   new Option((p.number===null?'':'#'+p.number+' · ')+p.name+' · '+p.teamName,JSON.stringify([p.teamId,p.id])));
}
function openMatchDetail(c,mid){
 const m=c.matches.find(x=>x.id===mid);
 if(!m)return;
 const dialog=$('#match-detail');
 pinForm(dialog,c);
 dialog.dataset.match=mid;
 $('#match-detail-title').textContent=getTeamName(c,m.teamA)+' × '+getTeamName(c,m.teamB);
 $('#match-detail-score').textContent=m.status==='scheduled'?'Partida agendada':'Placar · '+m.scoreA+' : '+m.scoreB;
 const goals=m.goals||[], kicks=m.kicks||[];
 $('#goal-detail').hidden=!SeaLogic.goalSports.includes(c.sport)&&!goals.length;
 $('#goal-log').innerHTML=goals.map(g=>'<li>'+esc(g.name)+' · '+esc(getTeamName(c,g.teamId))+
   (g.minute===null?'':' · '+esc(g.minute)+' min')+'</li>').join('')||'<li>Sem gols atribuídos.</li>';
 const goalForm=$('#goal-form');
 goalForm.reset();
 const players=eventOptions(c,m);
 goalForm.elements.player.replaceChildren(...players);
 goalForm.hidden=!canEdit()||m.status==='scheduled'||!players.length||!SeaLogic.goalSports.includes(c.sport);
 const tie=m.status==='finished'&&m.scoreA===m.scoreB&&SeaLogic.penaltySports.includes(c.sport);
 $('#penalty-detail').hidden=!tie&&!kicks.length;
 const shootout=SeaLogic.shootout(m);
 $('#penalty-summary').textContent='Pênaltis · '+shootout.scored.join(' : ')+
   (shootout.winner?' · Vitória de '+getTeamName(c,shootout.winner):' · Próxima cobrança: '+getTeamName(c,shootout.nextTeam));
 $('#penalty-log').innerHTML=kicks.map(k=>'<li>'+esc(k.name)+' · '+esc(getTeamName(c,k.teamId))+
   ' · '+(k.converted?'Convertida':'Perdida')+'</li>').join('');
 const penaltyForm=$('#penalty-form');
 penaltyForm.reset();
 const options=shootout.nextTeam?eventOptions(c,m,shootout.nextTeam):[];
 penaltyForm.elements.player.replaceChildren(...options);
 penaltyForm.hidden=!canEdit()||!tie||!options.length;
 $('#penalty-hint').hidden=!canEdit()||!tie||!shootout.nextTeam||options.length>0;
 $('#undo-goal').hidden=!canEdit()||!goals.length;
 $('#undo-kick').hidden=!canEdit()||!kicks.length;
 const cards=m.cards||[];
 $('#card-log').innerHTML=cards.map(card=>'<li>'+(card.type==='yellow'?'🟨 Cartão amarelo':'🟥 Cartão vermelho')+' · '+esc(card.name)+' · '+esc(getTeamName(c,card.teamId))+'</li>').join('')||'<li>Sem cartões registrados.</li>';
 const cardForm=$('#card-form');cardForm.reset();cardForm.elements.player.replaceChildren(...eventOptions(c,m));
 cardForm.hidden=!canEdit()||m.status==='scheduled'||!eventPlayers(c,m).length;
 $('#undo-card').hidden=!canEdit()||!cards.length;
 const award=m.playerOfMatch;
 const awardPlayer=award&&eventPlayers(c,m).find(player=>player.teamId===award.teamId&&player.id===award.playerId);
 $('#best-player-summary').textContent=award?(award.name||awardPlayer?.name||'Jogador')+' · '+getTeamName(c,award.teamId):'Ainda não foi escolhido.';
 const bestForm=$('#best-player-form');bestForm.reset();bestForm.elements.player.replaceChildren(new Option('Selecione um jogador',''),...eventOptions(c,m));
 if(award)bestForm.elements.player.value=JSON.stringify([award.teamId,award.playerId]);
 bestForm.hidden=!canEdit()||m.status!=='finished'||!eventPlayers(c,m).length;
 $('#clear-best-player').hidden=!canEdit()||!award;
 showDialog('#match-detail');
}
async function saveEvent(form,type){
 if(!checkForm($('#match-detail')))return;
 const {c,m}=activeDetail();
 if(!m||!form.elements.player.value)return;
 const [teamId,playerId]=JSON.parse(form.elements.player.value);
 const player=eventPlayers(c,m).find(p=>p.teamId===teamId&&p.id===playerId);
 if(!player)return;
 const event={teamId,playerId,name:player.name};
 if(type==='goals'){
   if(m.status==='scheduled'||!SeaLogic.goalSports.includes(c.sport))return;
   const side=teamId===m.teamA?'scoreA':'scoreB';
   const prior=(m.goals||[]).filter(goal=>goal.teamId===teamId).length;
   if(prior>=m[side]){
     if(m.status!=='live'||m[side]>=999){notify('Corrija o placar para registrar mais gols desta equipe.',true);return}
     m[side]++;
   }
   event.minute=form.elements.minute.value===''?null:form.elements.minute.valueAsNumber;
 }else if(type==='cards'){
   if(m.status==='scheduled')return;
   event.type=form.elements.type.value;
 }else{
   if(m.status!=='finished'||m.scoreA!==m.scoreB||!SeaLogic.penaltySports.includes(c.sport)||
     SeaLogic.shootout(m).nextTeam!==teamId)return;
   event.converted=form.elements.result.value==='converted';
 }
 (m[type]??=[]).push(event);
 if(await save()){
   render();
   openMatchDetail(db.find(x=>x.id===c.id)||c,m.id);
   notify(type==='goals'?'Gol registrado.':type==='cards'?'Cartão registrado.':'Cobrança registrada.');
 }
}
async function savePlayerOfMatch(e){
 e.preventDefault();if(!checkForm($('#match-detail')))return;
 const {c,m}=activeDetail(),value=e.currentTarget.elements.player.value;
 if(!m||m.status!=='finished'||!value)return;
 const [teamId,playerId]=JSON.parse(value);
 const player=eventPlayers(c,m).find(p=>p.teamId===teamId&&p.id===playerId);if(!player)return;
 m.playerOfMatch={teamId,playerId,name:player.name};
 if(await save()){render();openMatchDetail(db.find(x=>x.id===c.id)||c,m.id);notify('Melhor do jogo salvo.');}
}
async function clearPlayerOfMatch(){
 if(!checkForm($('#match-detail')))return;
 const {c,m}=activeDetail();if(!m?.playerOfMatch)return;
 m.playerOfMatch=null;
 if(await save()){render();openMatchDetail(db.find(x=>x.id===c.id)||c,m.id);notify('Destaque removido.');}
}
async function undoMatchEvent(eventType){
 if(!checkForm($('#match-detail')))return;
 const {c,m}=activeDetail();
 if(!m?.[eventType]?.length)return;
 const prompt=eventType==='goals'?'Remover a última atribuição de gol? O placar será mantido.':eventType==='cards'?'Remover o último cartão?':'Remover a última cobrança?';
 if(!confirm(prompt))return;
 m[eventType].pop();
 if(await save()){render();openMatchDetail(db.find(x=>x.id===c.id)||c,m.id)}
}
async function submitCompetition(e){
 e.preventDefault();
 const f=e.currentTarget;
 if(!checkForm(f))return;
 const entry={name:f.elements.name.value.trim(),sport:f.elements.sport.value,
   shift:f.elements.shift.value,season:getSport(f.elements.sport.value).season,format:f.elements.format.value,date:f.elements.date.value,status:f.elements.status.value};
 if(!entry.name)return;
 const found=db.find(c=>c.id===f.elements.id.value);
 if(found)Object.assign(found,entry);
 else db.push({id:id(),...entry,teams:[],matches:[],byes:[],championId:null});
 if(await save()){$('#comp-dialog').close();render();notify(found?'Campeonato atualizado.':'Campeonato salvo!')}
}
async function submitTeam(e){
 e.preventDefault();
 const f=e.currentTarget;
 if(!checkForm(f))return;
 const tid=f.elements.id.value, name=f.elements.name.value.trim();
 if(!name)return;
 const c=db.find(x=>x.id===f.dataset.competition);
 if(!c)return;
 if(c.teams.some(t=>t.name.toLowerCase()===name.toLowerCase()&&t.id!==tid)){
   notify('Já existe uma equipe com esse nome neste campeonato.',true);return;
 }
 let players,muralPhoto;
 try{
   f.querySelector('[type="submit"]').disabled=true;
   const old=c.teams.find(t=>t.id===tid);
   const file=f.elements.muralPhoto.files[0];
   [players,muralPhoto]=await Promise.all([
     readPlayers(old),
     file?SeaData.prepareTeamPhoto(file):f.elements.removeMuralPhoto.checked?'':SeaData.teamPhotoSource(old?.muralPhoto)
   ]);
 }catch(err){notify(err.message,true);return}
 finally{f.querySelector('[type="submit"]').disabled=false}
 if(!$('#team-dialog').open||!checkForm(f))return;
 const current=db.find(x=>x.id===c.id);
 const entry={name,pool:c.format==='grupos'?f.elements.pool.value:'',className:f.elements.className.value.trim(),captain:f.elements.captain.value.trim(),notes:f.elements.notes.value.trim(),players,muralPhoto};
 const team=current.teams.find(t=>t.id===tid);
 if(team)Object.assign(team,entry);
 else current.teams.push({id:id(),...entry});
 if(await save()){$('#team-dialog').close();render();notify(team?'Equipe atualizada.':'Equipe cadastrada.')}
}
async function submitMatch(e){
 e.preventDefault();
 const f=e.currentTarget;
 if(!checkForm(f))return;
 const c=db.find(item=>item.id===f.dataset.competition);
 if(!c)return;
 const teamA=f.elements.teamA.value,teamB=f.elements.teamB.value,status=f.elements.status.value;
 const scoreA=status==='scheduled'?null:f.elements.scoreA.valueAsNumber;
 const scoreB=status==='scheduled'?null:f.elements.scoreB.valueAsNumber;
 if(teamA===teamB){notify('Selecione equipes diferentes.',true);return}
 if(status!=='scheduled'&&[scoreA,scoreB].some(score=>!Number.isInteger(score)||score<0||score>999)){
   notify('Preencha placares válidos.',true);return;
 }
 const tie=status==='finished'&&scoreA===scoreB;
 const canUsePenalties=SeaLogic.penaltySports.includes(c.sport);
 if(tie&&(c.format==='mata-mata'||['semi','final'].includes(c.matches.find(m=>m.id===f.elements.id.value)?.stage))&&!canUsePenalties){notify('A eliminatória desta modalidade exige um vencedor.',true);return}
 const old=c.matches.find(m=>m.id===f.elements.id.value);
 if(c.format==='grupos'&&(!old||!old.stage||old.stage==='grupo')&&(!old||old.teamA!==teamA||old.teamB!==teamB)){
   const pool=c.teams.find(t=>t.id===teamA)?.pool;
   if(!pool||pool!==c.teams.find(t=>t.id===teamB)?.pool)return notify('Na fase de grupos, escolha duas equipes do mesmo grupo.',true);
 }
 const goals=old?.goals||[], kicks=old?.kicks||[], cards=old?.cards||[], playerOfMatch=old?.playerOfMatch||null;
 const teamsChanged=old&&(old.teamA!==teamA||old.teamB!==teamB);
 if((goals.length&&(teamsChanged||status==='scheduled'||[teamA,teamB].some((team,i)=>
   goals.filter(g=>g.teamId===team).length>[scoreA,scoreB][i])))||(kicks.length&&(teamsChanged||!tie))){
   notify('Remova os registros de gols ou pênaltis incompatíveis antes de corrigir a partida.',true);return;
 }
 if((cards.length&&(teamsChanged||status==='scheduled'))||(playerOfMatch&&(teamsChanged||status!=='finished'))){
   notify('Remova os cartões ou o destaque incompatíveis antes de corrigir a partida.',true);return;
 }
 const entry={teamA,teamB,date:f.elements.date.value,time:f.elements.time.value,status,scoreA,scoreB,goals,kicks,cards,playerOfMatch};
 if(old)Object.assign(old,entry);
 else c.matches.push({id:id(),round:1,...entry});
 if(await save()){$('#match-dialog').close();render();notify(old?'Partida corrigida.':'Partida registrada.')}
}
function bindUI(){
 document.addEventListener('click',e=>{
   const menu=$('#more-nav');
   if(menu.open&&!menu.contains(e.target))menu.open=false;
   handleAction(e);
 });
 document.addEventListener('keydown',e=>{
   const menu=$('#more-nav');
   if(e.key==='Escape'&&menu.open){menu.open=false;menu.querySelector('summary').focus()}
 });
 $('#guest-login').addEventListener('click',()=>void enterVisitor());
 $('#google-login').addEventListener('click',googleLogin);
 $('#auth-email-form').addEventListener('submit',e=>{e.preventDefault();const email=$('#auth-email').value.trim().toLowerCase();state.authEmail=email;$('#auth-identity').textContent=email;authStep('password');$('#auth-password').focus()});
 $('#auth-password-form').addEventListener('submit',async e=>{e.preventDefault();await loginByEmail()});
 $('#auth-signup-form').addEventListener('submit',async e=>{e.preventDefault();const email=state.authEmail,name=$('#auth-new-name').value.trim(),pwd=$('#auth-new-password').value;const list=users();if(list.some(u=>u.email===email)){authError('Conta existente. Volte e entre.');return}list.push({email,name,hash:await passwordHash(email,pwd)});if(!saveUsers(list)){authError('Não foi possível salvar o cadastro local.');return}beginSession(email,name)});
 $('#comp-form').addEventListener('submit',submitCompetition);
 $('#team-form').addEventListener('submit',submitTeam);
 $('#match-form').addEventListener('submit',submitMatch);
 $('#goal-form').addEventListener('submit',e=>{e.preventDefault();saveEvent(e.currentTarget,'goals')});
 $('#card-form').addEventListener('submit',e=>{e.preventDefault();saveEvent(e.currentTarget,'cards')});
 $('#best-player-form').addEventListener('submit',savePlayerOfMatch);
 $('#clear-best-player').addEventListener('click',()=>void clearPlayerOfMatch());
 $('#penalty-form').addEventListener('submit',e=>{e.preventDefault();saveEvent(e.currentTarget,'kicks')});
 $('#match-status').addEventListener('change',syncScoreVisibility);
 $('#add-player').addEventListener('click',()=>addPlayerInput());
 $('#content').addEventListener('change',e=>{if(e.target.id==='mural-sport'){state.muralSport=e.target.value;render();$('#mural-sport')?.focus()}else if(e.target.id==='shift-filter'){state.shift=e.target.value;render()}else if(e.target.id==='standings-select'){state.selectedStanding=e.target.value;render()}else if(e.target.id==='import-data')importData(e.target.files?.[0])});

}
function start(){
 try{bindUI();void enterVisitor();window.SEA_BOOT_OK=true}
 catch(err){console.error('Erro de inicialização SEA-MCM:',err);$('#auth').classList.remove('is-hidden');const box=$('#auth-error');box.textContent='Ocorreu um erro ao iniciar. Tente atualizar a página.';box.classList.remove('is-hidden')}
 finally{window.setTimeout(()=>{const splash=$('#splash');splash?.classList.add('is-hidden');if(splash)splash.style.display='none'},1700)}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
