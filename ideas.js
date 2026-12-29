/* Wishspire — DM Idea Inbox. All data and artwork permissions are enforced by Supabase. */
(function(root){
'use strict';
const CATEGORIES={npc:'People / NPCs',team:'Teams',merchant:'Merchants',inn:'Inns',point_of_interest:'Points of interest',quest:'Quests',encounter:'Encounters',trap:'Traps',floor:'Tower floors',lore:'Lore',item:'Items',monster:'Monsters',other:'Other'};
const STATUSES={concept:'Concept',development:'In development',ready:'Ready to use',introduced:'Introduced',archived:'Archived'};
const FIELDS=['title','category','status','location','tags','summary','details','questions'];
const valid=(ok,msg)=>{if(!ok)throw Error(msg)};
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const string=(v,max,key)=>{valid(typeof v==='string'&&v.length<=max,key+' must be text of at most '+max+' characters.');return v.trim()};
function normalize(x){
 valid(x&&typeof x==='object'&&!Array.isArray(x),'Each idea must be an object.');
 valid(Object.keys(x).every(k=>FIELDS.includes(k)),'Only title, category, status, location, tags, summary, details and questions are allowed.');
 let title=string(x.title,160,'Title');valid(title,'Title is required.');
 let category=x.category??'other',status=x.status??'concept';
 valid(own(CATEGORIES,category),'Unknown category: '+category);valid(own(STATUSES,status)&&status!=='archived','Choose an active status.');
 let tags=x.tags??[];valid(Array.isArray(tags)&&tags.length<=20,'Use at most 20 tags.');
 tags=[...new Set(tags.map(t=>string(t,100,'Tag')).filter(Boolean))];valid(tags.join(',').length<=800,'Tags are too long.');
 return {title,category,status,location:string(x.location??'',200,'Location'),tags,summary:string(x.summary??'',4000,'Summary'),details:string(x.details??'',30000,'Details'),questions:string(x.questions??'',8000,'Questions')};
}
const duplicateKey=r=>JSON.stringify([r.title.trim().toLowerCase(),r.category,r.location.trim().toLowerCase()]);
function parseImport(s,existing=[]){
 valid(typeof s==='string'&&s.length<=2000000,'Import is too large.');
 let data;try{data=JSON.parse(s)}catch(e){throw Error('Paste valid JSON in the template format.')}
 if(data&&!Array.isArray(data)&&Object.keys(data).length===1&&own(data,'ideas'))data=data.ideas;
 valid(Array.isArray(data)&&data.length>0&&data.length<=50,'Import between 1 and 50 ideas.');
 let seen=new Set(existing.map(duplicateKey));
 return data.map((raw,i)=>{try{let r=normalize(raw),k=duplicateKey(r);valid(!seen.has(k),'Duplicate idea (title, category and location).');seen.add(k);return r}catch(e){throw Error('Idea '+(i+1)+': '+e.message)}});
}
function filter(rows,{query='',category='',status='active',location=''}={}){
 let q=query.trim().toLowerCase(),loc=location.trim().toLowerCase();
 return rows.filter(r=>(!category||r.category===category)&&(!status||(status==='active'?r.status!=='archived':r.status===status))&&(!loc||r.location.toLowerCase().includes(loc))&&(!q||[r.title,r.location,r.summary,r.details,r.questions,CATEGORIES[r.category],...r.tags].join(' ').toLowerCase().includes(q)));
}
function createStore(client){
 const result=async(q)=>{let {data,error}=await q;if(error)throw Error(error.message||'Database request failed.');return data};
 const all=async(make)=>{let rows=[];for(let start=0;;start+=200){let page=await result(make().range(start,start+199));rows.push(...page);if(page.length<200)return rows}};
 return {
  list:()=>all(()=>client.from('dm_ideas').select('*').order('updated_at',{ascending:false}).order('id')),
  history:id=>all(()=>client.from('dm_idea_history').select('*').eq('idea_id',id).order('previous_revision',{ascending:false})),
  insert:async(rows,source='manual')=>result(client.from('dm_ideas').insert(rows.map(r=>({...normalize(r),source}))).select('*')),
  update:async(r,patch)=>{let changed=await result(client.from('dm_ideas').update(patch).eq('id',r.id).eq('revision',r.revision).select('*').maybeSingle());valid(changed,'This idea changed elsewhere. Your text has not been discarded. Copy it before refreshing.');return changed},
  promote:r=>result(client.rpc('promote_dm_idea',{p_id:r.id,p_expected:r.revision}))
 };
}
const labels={title:'Title',category:'Category',status:'Status',location:'Location',tags:'Tags',summary:'Summary',details:'Brainstorm / development notes',questions:'Open questions',promoted_id:'Promoted record'};
function changes(before,after){return [...FIELDS,'promoted_id'].filter(k=>JSON.stringify(before[k]??null)!==JSON.stringify(after[k]??null))}
function create({client,getMember,mediaAttach,mediaState=()=>({}),document:doc=root.document,confirm=root.confirm.bind(root)}){
 const $=id=>doc.getElementById(id),panel=$('ideaPanel'),store=createStore(client);
 const node=(tag,t,cls)=>{let e=doc.createElement(tag);if(t!==undefined)e.textContent=t;if(cls)e.className=cls;return e};
 const button=(t,fn,cls)=>{let b=node('button',t,cls);b.type='button';b.onclick=fn;return b};
 let rows=[],selected=null,mode='read',dirty=false,busy=false,epoch=0,dispose=null;
 const dm=()=>getMember()?.role==='dm',isOpen=()=>!panel.hidden,alive=g=>g===epoch&&dm()&&isOpen();
 const status=t=>$('ideaStatus').textContent=t||'';
 const mediaStop=()=>{if(dispose){dispose();dispose=null}};
 const guard=()=>{let m=mediaState();if(busy||m.busy){status('A save is in progress. Please wait.');return false}return !((dirty||m.dirty)&&!confirm('Leave without saving these changes?'))};
 function close(){epoch++;mediaStop();rows=[];selected=null;mode='read';dirty=false;busy=false;panel.hidden=true;$('ideaList').replaceChildren();$('ideaDetail').replaceChildren();$('ideaSearch').value='';$('ideaLocation').value='';$('ideaCategory').value='';$('ideaFilter').value='active';status('');}
 function leave(){if(!isOpen())return true;if(!guard())return false;close();$('home').hidden=!getMember();return true}
 async function run(fn){if(busy||!dm()||!isOpen())return;let g=epoch;busy=true;status('Working…');try{await fn(g);if(alive(g))status('')}catch(e){if(alive(g))status(e.message||'Request failed.')}finally{if(alive(g))busy=false}}
 const setListFilter=()=>list();
 function list(){
  if(!dm()||!isOpen())return;
  let filtered=filter(rows,{query:$('ideaSearch').value,category:$('ideaCategory').value,status:$('ideaFilter').value,location:$('ideaLocation').value});
  $('ideaCount').textContent=filtered.length+' of '+rows.length+' ideas';
  let h=$('ideaList');h.replaceChildren();
  if(!filtered.length)h.append(node('p','No matching ideas.','idea-muted'));
  for(let r of filtered){let b=button('',()=>{if(!guard())return;show(r.id)},'idea-row'+(r.id===selected?' active':''));b.append(node('strong',r.title),node('small',CATEGORIES[r.category]+' · '+STATUSES[r.status]+(r.location?' · '+r.location:'')));h.append(b)}
 }
 function empty(){mediaStop();mode='read';dirty=false;selected=null;let h=$('ideaDetail');h.replaceChildren(node('h2','Your next great idea'),node('p','Capture a thought now and develop it when you are ready. Nothing here is visible to players.'));list()}
 function show(id){
  if(!dm()||!isOpen())return;
  mediaStop();mode='read';dirty=false;selected=id;let r=rows.find(x=>x.id===id);if(!r){empty();return}
  let h=$('ideaDetail');h.replaceChildren();
  let head=node('div',undefined,'idea-header'),title=node('div');title.append(node('h2',r.title),node('p',CATEGORIES[r.category]+' · '+STATUSES[r.status]+(r.location?' · '+r.location:''),'idea-muted'));head.append(title);
  let actions=node('div',undefined,'idea-actions');
  if(r.status!=='archived')actions.append(button('Edit idea',()=>{if(guard())edit(r)}));
  actions.append(button(r.status==='archived'?'Restore':'Archive',()=>{if(!guard())return;if(r.status!=='archived'&&!confirm('Archive this idea? You can restore it later.'))return;run(async g=>{let saved=await store.update(r,{status:r.status==='archived'?'concept':'archived'});if(alive(g)){replace(saved);$('ideaFilter').value=saved.status==='archived'?'archived':'active';show(id)}})}),button('History',()=>{if(guard())history(r)}));
  head.append(actions);h.append(head);
  if(r.tags.length){let tags=node('div',undefined,'idea-tags');r.tags.forEach(t=>tags.append(node('span',t)));h.append(tags)}
  let content=node('div',undefined,'idea-paper');for(let k of ['summary','details','questions']){content.append(node('h3',labels[k]),node('p',r[k]||'Not added yet.',r[k]?'idea-text':'idea-muted'))}h.append(content);
  let info=node('div',undefined,'idea-meta');info.append(node('p','Source: '+({manual:'Manual',chat:'ChatGPT',import:'Import'}[r.source]||r.source)+' · Updated '+new Date(r.updated_at).toLocaleString()+' · Revision '+r.revision));
  if(r.promoted_id)info.append(node('p','A separate DM-only record was created in Records. Edits here do not change it.'));
  else if(r.status!=='archived')info.append(button('Create private record',()=>{if(!guard()||!confirm('Create a separate private record in Records? The original idea and its artwork remain here; nothing is shared with players.'))return;run(async g=>{await store.promote(r);let fresh=await store.list();if(alive(g)){rows=fresh;show(id)}})}));
  h.append(info);
  const art=node('section',undefined,'idea-art');art.append(node('h3','Private artwork'));h.append(art);
  if(mediaAttach)dispose=mediaAttach(art,{kind:'idea_private',parentId:r.id,canUpload:r.status!=='archived',canManage:r.status!=='archived',title:'Private artwork',alive:()=>dm()&&isOpen()&&selected===r.id&&mode==='read'});
  list();
 }
 function replace(r){rows=[r,...rows.filter(x=>x.id!==r.id)]}
 function edit(r=null){
  if(!dm()||!isOpen())return;
  mediaStop();mode='edit';dirty=false;selected=r?.id||null;
  let h=$('ideaDetail');h.replaceChildren(node('h2',r?'Edit idea':'New idea'));
  let form=node('form',undefined,'idea-form'),inputs={};
  for(let k of FIELDS){let l=node('label',labels[k]);let input;
   if(k==='category'||k==='status'){input=node('select');for(let [v,t] of Object.entries(k==='category'?CATEGORIES:STATUSES)){if(v==='archived')continue;let o=node('option',t);o.value=v;input.append(o)}input.value=r?.[k]||(k==='category'?'other':'concept')}
   else{input=node(['summary','details','questions'].includes(k)?'textarea':'input');input.value=k==='tags'?(r?.tags||[]).join(', '):r?.[k]||'';if(k==='title')input.required=true;
    if(k==='details')input.rows=10;if(k==='summary'||k==='questions')input.rows=4;
    let max={title:160,location:200,summary:4000,details:30000,questions:8000,tags:1000}[k];if(max)input.maxLength=max}
   input.oninput=input.onchange=()=>{dirty=true};l.append(input);form.append(l);inputs[k]=input
  }
  let actions=node('div',undefined,'idea-actions'),save=node('button','Save idea');save.type='submit';actions.append(save,button('Cancel',()=>{if(guard())r?show(r.id):empty()}));form.append(actions);
  form.onsubmit=e=>{e.preventDefault();if(busy||!dm())return;run(async g=>{let raw=Object.fromEntries(FIELDS.map(k=>[k,k==='tags'?inputs[k].value.split(',').map(t=>t.trim()).filter(Boolean):inputs[k].value]));let data=normalize(raw);
    let saved=r?await store.update(r,data):(await store.insert([data]))[0];if(alive(g)){replace(saved);dirty=false;$('ideaFilter').value='active';show(saved.id)}})};
  h.append(form);list();
 }
 function history(r){
  mediaStop();mode='history';dirty=false;let h=$('ideaDetail');h.replaceChildren(node('h2','Revision history — '+r.title),button('Back to idea',()=>{if(!busy)show(r.id)}));
  run(async g=>{let hist=await store.history(r.id);if(!alive(g))return;if(!hist.length)h.append(node('p','No previous revisions yet.'));let newer=r;
    for(let item of hist){let details=node('details'),fields=changes(item.snapshot,newer),label=node('summary','Revision '+item.previous_revision+' → '+(item.previous_revision+1)+' · '+new Date(item.changed_at).toLocaleString());details.append(label);if(!fields.length)details.append(node('p','No visible field changes.'));for(let k of fields){details.append(node('h3',labels[k]||k),node('small','Before'),node('p',String(item.snapshot[k]??''),'idea-text'),node('small','After'),node('p',String(newer[k]??''),'idea-text'))}h.append(details);newer=item.snapshot}
  });
 }
 function importForm(){
  mediaStop();mode='import';dirty=false;selected=null;let h=$('ideaDetail');h.replaceChildren(node('h2','Import ideas'),node('p','Paste a JSON batch from your brainstorming chat. Existing ideas are never overwritten.'));
  let template=JSON.stringify({ideas:[{title:'A new idea',category:'other',status:'concept',location:'',tags:[],summary:'',details:'',questions:''}]},null,2);
  let example=node('details'),summary=node('summary','JSON template'),pre=node('pre',template);example.append(summary,pre);h.append(example);
  let area=node('textarea');area.rows=12;area.placeholder='Paste JSON here';let preview=node('div');let commit=button('Import ideas',()=>{});commit.disabled=true;let parsed=null;
  area.oninput=()=>{dirty=!!area.value;parsed=null;commit.disabled=true;preview.replaceChildren()};
  let check=button('Preview import',()=>{try{parsed=parseImport(area.value,rows);preview.replaceChildren(node('h3',parsed.length+' new ideas'));parsed.forEach(r=>preview.append(node('p',r.title+' · '+CATEGORIES[r.category])));commit.disabled=false;status('')}catch(e){parsed=null;commit.disabled=true;status(e.message)}});
  commit.onclick=()=>{if(!parsed||busy)return;run(async g=>{let saved=await store.insert(parsed,'import');if(alive(g)){saved.forEach(replace);dirty=false;$('ideaFilter').value='active';show(saved[0].id)}})};
  h.append(area,node('p','Maximum 50 ideas per batch. Titles, categories and locations must be unique.'),check,commit,button('Cancel',()=>{if(guard())empty()}),preview);list()
 }
 async function open(){if(!dm())return;close();$('home').hidden=true;panel.hidden=false;root.scrollTo?.(0,0);empty();await run(async g=>{let fresh=await store.list();if(alive(g)){rows=fresh;list()}})}
 $('ideaNew').onclick=()=>{if(dm()&&guard())edit()};$('ideaImport').onclick=()=>{if(dm()&&guard())importForm()};$('ideaBack').onclick=leave;
 $('ideaRefresh').onclick=()=>{if(!dm()||!guard())return;run(async g=>{let fresh=await store.list();if(alive(g)){rows=fresh;selected&&rows.some(r=>r.id===selected)?show(selected):empty()}})};
 for(let id of ['ideaSearch','ideaLocation','ideaCategory','ideaFilter'])$(id).oninput=$(id).onchange=setListFilter;
 for(let [v,t] of Object.entries(CATEGORIES)){let o=node('option',t);o.value=v;$('ideaCategory').append(o)}
 for(let [v,t] of Object.entries(STATUSES)){let o=node('option',t);o.value=v;$('ideaFilter').append(o)}
 root.addEventListener?.('beforeunload',e=>{let m=mediaState();if(isOpen()&&(dirty||busy||m.busy||m.dirty)){e.preventDefault();e.returnValue=''}});
 return {open,close,leave,isOpen,canLeave:guard};
}
const api={create,createStore,normalize,parseImport,filter,duplicateKey,changes,CATEGORIES,STATUSES};
root.WishspireIdeas=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
