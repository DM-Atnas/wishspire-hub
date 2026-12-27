/* Wishspire character chronicles — v0.9.3. All writes use Supabase RLS and revision checks. */
(function(root){
'use strict';
const KINDS={counter:'Counter',record:'Personal record',collection:'Collection',milestone:'Written milestone'};
const SUGGESTIONS=[['Enemies defeated','counter'],['Natural 20s','counter'],['Natural 1s','counter'],['Traps disarmed','counter'],['Allies saved','counter'],['Biggest damage roll','record'],['Favorite discoveries','collection'],['Memorable moments','milestone']];
const MAX=1e12;
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n};
const button=(text,fn,cls)=>{let b=el('button',text,cls);b.type='button';b.onclick=fn;return b};
const field=(label,node)=>{let l=el('label',undefined,'adv-field');l.append(el('span',label),node);return l};
const input=(value='',type='text',max=120)=>{let n=el('input');n.type=type;n.value=value??'';if(type==='text')n.maxLength=max;return n};
const area=(value='',max=12000)=>{let n=el('textarea');n.value=value;n.rows=4;n.maxLength=max;return n};
const select=(options,value)=>{let n=el('select');for(let [v,label] of options){let o=el('option',label);o.value=v;n.append(o)}n.value=value;return n};
const check=(text,value)=>{let n=input('', 'checkbox');n.checked=!!value;let l=el('label',undefined,'adv-check');l.append(n,el('span',text));return [l,n]};
const num=(value='',min=0,max=MAX)=>{let n=input(value,'number');n.min=min;n.max=max;n.step=1;return n};
const asNumber=(v,required=false,min=0,max=MAX)=>{if(v===''&&!required)return null;let n=Number(v);if(v===''||!Number.isSafeInteger(n)||n<min||n>max)throw Error('Enter a whole number from '+min+' to '+max+'.');return n};
const progress=(floors,p)=>p.status==='active'?{cleared:floors.filter(f=>f.revealed&&f.exploration_status==='Explored').length,highest:floors.filter(f=>f.revealed).reduce((x,f)=>x===null?f.floor_number:Math.max(x,f.floor_number),null)}:{cleared:p.final_floors??0,highest:p.final_highest??null};
const visibleTrackers=(rows,includePrivate=false)=>rows.filter(t=>includePrivate||(!t.is_private&&!t.archived));
const formatValue=t=>t.kind==='counter'?String(t.number_value??0):t.kind==='record'?(t.number_value==null?'':String(t.number_value))+(t.body?' — '+t.body:''):t.kind==='collection'?(t.items||[]).join('\n'):t.body;
const sortTrackers=(a,b)=>a.display_order-b.display_order||a.created_at.localeCompare(b.created_at)||a.id.localeCompare(b.id);
const statusText=p=>({active:'Active adventurer',retired:'Retired',fallen:'Fallen hero'})[p.status]||p.status;
const date=t=>new Date(t).toLocaleString();
const exportText=(profiles,trackers,floors,awards,allowPrivate=false)=> {
 let lines=['# Wishspire — Adventurer chronicles','Generated: '+new Date().toLocaleString(),'Scope: '+(allowPrivate?'DM copy — includes private and archived trackers':'Shared current trackers only'),''];
 for(let p of profiles){let pr=progress(floors,p);lines.push('## '+p.name,statusText(p),[p.ancestry,p.role_text,p.level?'Level '+p.level:''].filter(Boolean).join(' · '),'Party Atlas floors cleared: '+pr.cleared,'Highest revealed floor: '+(pr.highest??'Not recorded'),'');
 for(let [label,k] of [['Biography','biography'],['Biggest accomplishment','accomplishment'],['Favorite memory','favorite_memory'],['Ambition','ambition']])if(p[k])lines.push('**'+label+'**',p[k],'');
 for(let t of visibleTrackers(trackers.filter(t=>t.profile_id===p.id),allowPrivate).sort(sortTrackers)){lines.push('### '+t.title+(t.is_private?' (Private)':'')+(t.archived?' (Archived)':''),formatValue(t)||'Not recorded');if(t.kind!=='record'&&t.kind!=='milestone'&&t.body)lines.push(t.body);if(t.session_number)lines.push('Last referenced session: '+t.session_number);lines.push('')}
 let earned=awards.filter(a=>a.profile_id===p.id);if(earned.length){lines.push('### Achievements');for(let a of earned)lines.push('- '+a.title+(a.session_number?' (Session '+a.session_number+')':''));lines.push('')}
 }
 return lines.join('\n');
};
function create({client,getMember,goToWishPage}){
 const $=id=>document.getElementById(id),panel=$('adventurerPanel'),detail=$('advDetail'),roster=$('advRoster'),status=$('advStatus');
 let epoch=0,busy=false,selected=null,profiles=[],trackers=[],floors=[],awards=[],members=[],portrait=null,portraitURL=null,editor=null,showArchived=false;
 const dm=()=>getMember()?.role==='dm', own=p=>!!p&&(dm()||p.owner_id===getMember()?.user_id);
 const alive=e=>e===epoch&&!panel.hidden&&!!getMember();
 const message=t=>{status.textContent=t};
 const q=async promise=>{let {data,error}=await promise;if(error)throw Error(error.message||'Request failed');return data};
 const pages=async(table,cols='*',config=x=>x,key='id')=>{let rows=[];for(let i=0;;i+=250){let part=await q(config(client.from(table).select(cols)).order(key).range(i,i+249));rows.push(...part);if(part.length<250)return rows}};
 const row=()=>profiles.find(p=>p.id===selected);
 const revoke=()=>{if(portraitURL)URL.revokeObjectURL(portraitURL);portraitURL=null;portrait=null};
 const closeDialog=()=>{if(editor){let e=editor;editor=null;e.dialog.close();e.dialog.remove();}};
 function canLeave(){if(busy){message('A save or load is in progress. Please wait.');return false}if(editor?.dirty&&!confirm('Discard unsaved changes to this character?'))return false;return true}
 function close(){epoch++;busy=false;selected=null;profiles=[];trackers=[];floors=[];awards=[];members=[];revoke();closeDialog();showArchived=false;roster.replaceChildren();detail.replaceChildren();status.textContent='';panel.hidden=true;document.body.classList.remove('adventurers-open');$('home').hidden=!getMember();}
 function nav(target){if(!canLeave())return;close();goToWishPage(target);window.scrollTo(0,0)}
 function renderRoster(){
  roster.replaceChildren();
  for(let [label,group] of [['Active adventurers',profiles.filter(p=>p.status==='active')],['Hall of Heroes',profiles.filter(p=>p.status!=='active')]]){
   if(!group.length)continue;roster.append(el('h3',label,'adv-roster-heading'));
   for(let p of group.sort((a,b)=>a.name.localeCompare(b.name))){let b=button('',()=>{if(canLeave())loadCharacter(p.id)},'adv-roster-item'+(p.id===selected?' active':''));let t=el('span',p.name);t.append(el('small',p.status==='active'?(p.role_text||'Adventurer'):statusText(p)));b.append(el('span',p.status==='fallen'?'✦':'♙','adv-roster-icon'),t);roster.append(b)}
  }
  if(!profiles.length)roster.append(el('p','No adventurers recorded yet.'));
 }
 function facts(p){
  let pr=progress(floors,p),wrap=el('div',undefined,'adv-progress');
  for(let [name,value] of [['Party floors cleared',pr.cleared],['Highest revealed floor',pr.highest===null?'—':pr.highest]]){let box=el('div',undefined,'adv-fact');box.append(el('strong',String(value)),el('span',name));wrap.append(box)}
  wrap.append(el('small',p.status==='active'?'Shared Atlas progress · cleared means marked Explored.':'Shared Atlas progress at retirement or death.','adv-muted'));return wrap;
 }
 function render(){
  renderRoster();detail.replaceChildren();
  let p=row();if(!p){detail.append(el('h2','Adventurer chronicles'),el('p','Select a character to view their personal record.'));return}
  let editable=own(p),head=el('div',undefined,'adv-hero'),heroArt=el('div',undefined,'adv-portrait');
  if(portraitURL){let img=el('img');img.src=portraitURL;img.alt=p.name+' portrait';heroArt.append(img)}else heroArt.append(el('span','♙'));
  let info=el('div',undefined,'adv-hero-text');info.append(el('span',statusText(p),'adv-status-badge'),el('h1',p.name),el('p',[p.ancestry,p.role_text,p.level?'Level '+p.level:''].filter(Boolean).join(' · '),'adv-muted'));
  if(editable){let actions=el('div',undefined,'adv-actions');actions.append(button('Edit profile',()=>profileForm(p)),button(portrait?'Change portrait':'Add portrait',()=>portraitForm(p)));if(dm())actions.append(button('Character status',()=>lifecycle(p)));info.append(actions)}
  head.append(heroArt,info);detail.append(head,facts(p));
  let story=el('section',undefined,'adv-section'),st=el('div',undefined,'adv-section-heading');st.append(el('h2','The character’s story'));if(editable)st.append(button('Edit story',()=>profileForm(p)));story.append(st);
  let has=false;for(let [label,key] of [['Biography','biography'],['Biggest accomplishment','accomplishment'],['Favorite memory','favorite_memory'],['Ambition','ambition']])if(p[key]){has=true;let card=el('div',undefined,'adv-story');card.append(el('h3',label),el('p',p[key],'adv-pre'));story.append(card)}
  if(!has)story.append(el('p','Their story is still being written.','adv-muted'));detail.append(story);
  let section=el('section',undefined,'adv-section'),header=el('div',undefined,'adv-section-heading');header.append(el('h2','Personal statistics'));if(editable)header.append(button('+ Add tracker',()=>trackerForm(p)));section.append(header);
  if(editable){let tools=el('div',undefined,'adv-toolbar');let [l,c]=check('Show archived trackers',showArchived);c.onchange=()=>{showArchived=c.checked;render()};tools.append(l);let sess=num('',1,100000);sess.id='advSessionReference';sess.placeholder='Optional';tools.append(field('Session for quick updates',sess));section.append(tools)}
  let grid=el('div',undefined,'adv-grid');for(let t of trackers.filter(t=>showArchived||!t.archived).sort(sortTrackers))grid.append(trackerCard(p,t));if(!grid.childElementCount)grid.append(el('p',editable?'Choose what matters to this character. Add any counter, record, collection, or milestone.':'No shared trackers yet.','adv-muted'));section.append(grid);detail.append(section);
  let hall=el('section',undefined,'adv-section');hall.append(el('h2','Achievement Hall'));let earned=awards.filter(a=>a.profile_id===p.id);
  if(earned.length){let g=el('div',undefined,'adv-grid');for(let a of earned){let b=el('article',undefined,'adv-award');b.append(el('h3','✦ '+a.title));if(a.description)b.append(el('p',a.description));if(a.session_number)b.append(el('small','Session '+a.session_number));g.append(b)}hall.append(g)}else hall.append(el('p','No achievements awarded to this character yet.','adv-muted'));detail.append(hall);
  if(dm()) {let ex=el('section',undefined,'adv-section');ex.append(el('h2','DM export'));let [l,priv]=check('Include private and archived trackers (DM copy)',false);ex.append(l,button('Export this character',()=>download([p],priv.checked)),button('Export all adventurers',()=>download(profiles,priv.checked)));detail.append(ex)}
 }
 async function load(keep=null){
  let e=++epoch;busy=true;closeDialog();message('Loading adventurers…');revoke();detail.replaceChildren();
  try{let [ps,fs,ms,ls,as,defs]=await Promise.all([pages('adventurer_profiles'),pages('atlas_floors','id,floor_number,revealed,exploration_status',q=>q.eq('revealed',true)),pages('campaign_members','user_id,display_name,role',q=>q,'user_id'),pages('adventurer_award_links','*',q=>q.order('profile_id'),'award_id'),pages('achievement_awards','id,achievement_id,session_number'),pages('achievements','id,title,description')]);if(!alive(e))return;profiles=ps;floors=fs;members=ms;awards=ls.flatMap(l=>{let a=as.find(a=>a.id===l.award_id),d=defs.find(d=>d.id===a?.achievement_id);return a&&d?[{profile_id:l.profile_id,title:d.title,description:d.description,session_number:a.session_number}]:[]});
   let current=profiles.find(p=>p.id===keep)||profiles.find(p=>p.owner_id===getMember().user_id&&p.status==='active')||profiles.find(p=>p.status==='active')||profiles[0];busy=false;if(current)await loadCharacter(current.id);else{selected=null;message('Connected · Wishspire');render()}
  }catch(err){if(alive(e)){busy=false;message('Could not load adventurers: '+err.message)}}
 }
 async function loadCharacter(id){
  const e=++epoch;busy=true;selected=id;closeDialog();revoke();trackers=[];detail.replaceChildren();renderRoster();message('Loading character…');
  try{let [ts,pt]=await Promise.all([pages('adventurer_trackers','*',q=>q.eq('profile_id',id)),q(client.from('adventurer_portraits').select('*').eq('profile_id',id).maybeSingle())]);if(!alive(e))return;trackers=ts;portrait=pt;if(pt)try{portraitURL=URL.createObjectURL(new Blob([root.WishspireMedia.hexToBytes(pt.payload)],{type:pt.mime_type}))}catch{}busy=false;message('Connected · Wishspire');render()}
  catch(err){if(alive(e)){busy=false;message('Could not load character: '+err.message)}}
 }
 function open(){if(!getMember())return;panel.hidden=false;$('home').hidden=true;document.body.classList.add('adventurers-open');$('advNew').hidden=!dm();$('advUser').textContent=getMember().display_name;window.scrollTo(0,0);load()}
 function modal(title,build,save){
  if(busy||editor)return;let dialog=el('dialog',undefined,'adv-modal'),form=el('form'),heading=el('h2',title),body=el('div',undefined,'adv-form'),error=el('p','','adv-error'),actions=el('div',undefined,'adv-actions');error.setAttribute('role','alert');
  let submit=el('button','Save');submit.type='submit';let cancel=button(save?'Cancel':'Close',()=>{if(!busy&&(!editor.dirty||confirm('Discard unsaved changes?')))closeDialog()});
  if(save)actions.append(submit);actions.append(cancel);form.append(heading,body,error,actions);dialog.append(form);panel.append(dialog);editor={dialog,dirty:false};
  dialog.addEventListener('cancel',e=>{e.preventDefault();cancel.click()});form.addEventListener('input',()=>{if(save)editor.dirty=true});
  let get=build(body);form.onsubmit=async e=>{e.preventDefault();if(!save||busy)return;let token=epoch;busy=true;submit.disabled=true;cancel.disabled=true;error.textContent='';try{let update=await save(get);if(!alive(token))return;editor.dirty=false;closeDialog();busy=false;await load(update||selected)}catch(err){if(alive(token)){busy=false;error.textContent=err.message;submit.disabled=false;cancel.disabled=false}}};
  dialog.showModal();
 }
 async function update(table,key,id,revision,changes){let data=await q(client.from(table).update(changes).eq(key,id).eq('revision',revision).select(key).maybeSingle());if(!data)throw Error('This record changed elsewhere. Close and refresh before trying again.');return data}
 function profileForm(p=null){
  if(p&&!own(p)||!p&&!dm())return;
  modal(p?'Edit '+p.name:'New adventurer',body=>{
   let name=input(p?.name),ancestry=input(p?.ancestry),role=input(p?.role_text),level=num(p?.level,1,100),bio=area(p?.biography),ac=area(p?.accomplishment,4000),mem=area(p?.favorite_memory,4000),amb=area(p?.ambition,4000);
   name.required=true;let owner=null;
   if(!p){let activeOwners=new Set(profiles.filter(x=>x.status==='active').map(x=>x.owner_id));owner=select([['','Choose a player'],...members.filter(m=>m.role==='player'&&!activeOwners.has(m.user_id)).map(m=>[m.user_id,m.display_name])],'');owner.required=true;body.append(field('Player account',owner))}
   body.append(field('Character name',name),field('Ancestry',ancestry),field('Role / class',role),field('Level (optional)',level),field('Biography',bio),field('Biggest accomplishment',ac),field('Favorite memory',mem),field('Ambition',amb));
   return ()=>({name:name.value.trim(),ancestry:ancestry.value.trim(),role_text:role.value.trim(),level:asNumber(level.value,false,1,100),biography:bio.value,accomplishment:ac.value,favorite_memory:mem.value,ambition:amb.value,...(!p?{owner_id:owner.value}:{})})
  },async get=>{let v=get();if(!v.name)throw Error('Enter a character name.');return p?(await update('adventurer_profiles','id',p.id,p.revision,v),p.id):(await q(client.from('adventurer_profiles').insert(v).select('id').single())).id})
 }
 function lifecycle(p){if(!dm())return;modal('Character status',body=>{let s=select([['active','Active adventurer'],['retired','Retired'],['fallen','Fallen hero']],p.status);body.append(el('p','Retired and fallen characters remain in the Hall of Heroes. Their Atlas progress is preserved, and future awards go to the player’s new active character. Existing trackers and achievements remain intact.'),field('Status',s));return ()=>s.value},async get=>{await update('adventurer_profiles','id',p.id,p.revision,{status:get()});return p.id})}
 function portraitForm(p){if(!own(p))return;let previous=portrait;modal('Character portrait',body=>{let f=input('','file');f.accept='image/jpeg,image/png,image/webp';f.required=true;body.append(el('p','Shared with the party. Images are compressed automatically.'),field('Choose an image',f));return ()=>f.files[0]},async get=>{let f=get();if(!f)throw Error('Choose an image.');let packed=await root.WishspireMedia.compress(f),v={mime_type:packed.mime,payload:packed.payload};if(previous)await update('adventurer_portraits','profile_id',p.id,previous.revision,v);else await q(client.from('adventurer_portraits').insert({profile_id:p.id,...v}));return p.id})}
 function trackerForm(p,t=null){
  if(!own(p))return;
  modal(t?'Edit '+t.title:'Add a personal tracker',body=>{
   let name=input(t?.title),kind=select(Object.entries(KINDS),t?.kind||'counter'),val=num(t?.number_value??(t?'':0)),notes=area(t?.body),items=area((t?.items||[]).join('\n'),40000),session=num(t?.session_number,1,100000),order=num(t?.display_order??(Math.max(0,...trackers.map(x=>x.display_order))+10),-1000000,1000000),[privacy,priv]=check('Private — only you and the DM',t?.is_private),[archive,arch]=check('Archived — keep for reference',t?.archived);name.required=true;kind.disabled=!!t;
   if(!t){let preset=select([['','Choose an example (optional)'],...SUGGESTIONS.map((x,i)=>[String(i),x[0]])],'');preset.onchange=()=>{if(preset.value!==''){let s=SUGGESTIONS[Number(preset.value)];name.value=s[0];kind.value=s[1];val.value=s[1]==='counter'?'0':'';toggle();editor.dirty=true}};body.append(field('Suggested tracker',preset))}
   let nl=field('Number',val),il=field('Collection items (one per line)',items),bl=field('Notes / details (optional)',notes);
   function toggle(){nl.hidden=!['counter','record'].includes(kind.value);val.disabled=nl.hidden;il.hidden=kind.value!=='collection';items.disabled=il.hidden;bl.firstChild.textContent=kind.value==='milestone'?'Your milestone':'Notes / details (optional)';val.required=kind.value==='counter'}
   kind.onchange=()=>{if(kind.value==='counter'&&val.value==='')val.value='0';toggle()};body.append(field('Tracker name',name),field('Type',kind),nl,il,bl,field('Session reference (optional)',session),field('Display order (lower appears first)',order),privacy,archive);toggle();
   return ()=>{let k=kind.value;return {title:name.value.trim(),kind:k,number_value:['counter','record'].includes(k)?asNumber(val.value,k==='counter'):null,body:notes.value,items:k==='collection'?items.value.split('\n').map(s=>s.trim()).filter(Boolean):[],session_number:asNumber(session.value,false,1,100000),display_order:asNumber(order.value,true,-1000000,1000000),is_private:priv.checked,archived:arch.checked}}
  },async get=>{let v=get();if(!v.title)throw Error('Enter a tracker name.');if(v.items.length>200)throw Error('A collection can contain up to 200 items.');if(t)await update('adventurer_trackers','id',t.id,t.revision,v);else await q(client.from('adventurer_trackers').insert({profile_id:p.id,...v}));return p.id})
 }
 async function quick(p,t,delta){if(busy||!own(p)||t.archived)return;let e=epoch;try{let n=asNumber(String(Number(t.number_value)+delta),true),sn=asNumber($('advSessionReference')?.value||'',false,1,100000);busy=true;message('Saving '+t.title+'…');await update('adventurer_trackers','id',t.id,t.revision,{number_value:n,session_number:sn});if(!alive(e))return;busy=false;await loadCharacter(p.id);if(alive(epoch)&&$('advSessionReference')&&sn)$('advSessionReference').value=sn}catch(err){if(alive(e)){busy=false;message(err.message)}}}
 function trackerCard(p,t){
  let c=el('article',undefined,'adv-tracker'),h=el('div',undefined,'adv-tracker-title');h.append(el('h3',t.title),el('small',KINDS[t.kind]+(t.is_private?' · Private':'')+(t.archived?' · Archived':'')));c.append(h);
  if(t.kind==='counter'||t.kind==='record'){if(t.number_value!==null)c.append(el('strong',String(t.number_value),'adv-number'))}
  if(t.kind==='collection'&&t.items?.length){let list=el('ul');for(let v of t.items)list.append(el('li',v));c.append(list)}
  if(t.body)c.append(el('p',t.body,'adv-pre'));
  if(t.session_number)c.append(el('small','Last referenced session: '+t.session_number,'adv-muted'));
  if(own(p)){let a=el('div',undefined,'adv-actions');if(t.kind==='counter'&&!t.archived){let amount=num('',-MAX,MAX);amount.placeholder='± amount';amount.setAttribute('aria-label','Custom amount for '+t.title);a.append(button('−1',()=>quick(p,t,-1)),button('+1',()=>quick(p,t,1)),amount,button('Apply',()=>{try{quick(p,t,asNumber(amount.value,true,-MAX,MAX))}catch(e){message(e.message)}}))}
   a.append(button('Edit',()=>trackerForm(p,t)),button('History',()=>history(p,t)));c.append(a);
  }return c;
 }
 async function history(p,t){
  if(busy||!own(p))return;let e=epoch;busy=true;message('Loading tracker history…');
  try{let entries=await pages('adventurer_tracker_history','*',q=>q.eq('tracker_id',t.id));if(!alive(e))return;busy=false;message('Connected · Wishspire');modal(t.title+' — history',body=>{for(let h of entries.sort((a,b)=>b.revision-a.revision)){let card=el('article',undefined,'adv-history');let who=members.find(m=>m.user_id===h.changed_by)?.display_name||'System';card.append(el('h3','Revision '+h.revision+' · '+who),el('small',date(h.changed_at)),el('p',formatValue(h.snapshot)||'Not recorded','adv-pre'));if(h.snapshot.body&&['counter','collection'].includes(h.snapshot.kind))card.append(el('p',h.snapshot.body,'adv-pre'));if(h.snapshot.session_number)card.append(el('small','Session '+h.snapshot.session_number));body.append(card)}if(!entries.length)body.append(el('p','No history yet.'))})}catch(err){if(alive(e)){busy=false;message(err.message)}}
 }
 async function download(ps,includePrivate){if(!dm()||busy)return;let e=epoch;busy=true;message('Preparing export…');try{let ts=await pages('adventurer_trackers','*',q=>includePrivate?q:q.eq('is_private',false).eq('archived',false));if(!alive(e))return;let url=URL.createObjectURL(new Blob([exportText(ps,ts,floors,awards,includePrivate)],{type:'text/markdown;charset=utf-8'}));let a=el('a');a.href=url;a.download='wishspire-adventurer-chronicles-'+new Date().toISOString().slice(0,10)+'.md';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);message('Export ready · '+(includePrivate?'DM copy':'shared records'))}catch(err){if(alive(e))message(err.message)}finally{if(alive(e))busy=false}}
 $('advNew').onclick=()=>profileForm();$('advRefresh').onclick=()=>{if(canLeave())load(selected)};
 for(let b of panel.querySelectorAll('[data-adv-destination]'))b.onclick=()=>{if(b.dataset.advDestination!=='openAdventurers')nav(b.dataset.advDestination)};
 window.addEventListener('beforeunload',e=>{if(!panel.hidden&&(busy||editor?.dirty)){e.preventDefault();e.returnValue=''}});
 return {open,close};
}
root.WishspireAdventurers={create,progress,visibleTrackers,formatValue,exportText,asNumber};
})(typeof window!=='undefined'?window:globalThis);
