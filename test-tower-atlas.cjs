const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
class Element{
 constructor(tag,text=''){this.tagName=tag.toUpperCase();this._text=text;this.children=[];this.value='';this.checked=false;this.hidden=false;this.disabled=false;this._classes=new Set();this.classList={add:k=>this._classes.add(k),remove:k=>this._classes.delete(k),toggle:(k,v)=>v?this._classes.add(k):this._classes.delete(k)}}
 set textContent(t){this._text=t;this.children=[]}get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
 append(...n){for(let x of n){x.parentElement=this;this.children.push(x)}}prepend(...n){for(let x of n)x.parentElement=this;this.children.unshift(...n)}replaceChildren(...n){this.children=[];this._text='';this.append(...n)}get options(){return this.children}get childElementCount(){return this.children.length}get isConnected(){return true}get lastChild(){return this.children.at(-1)}
 add(n){this.append(n)}setAttribute(){}addEventListener(){}focus(){}remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(x=>x!==this)}
 querySelectorAll(sel){let match=n=>sel.startsWith('.')?String(n.className||'').split(' ').includes(sel.slice(1)):n.tagName===sel.toUpperCase();return this.children.flatMap(n=>[...(match(n)?[n]:[]),...n.querySelectorAll(sel)])}
 querySelector(sel){return this.querySelectorAll(sel)[0]||null}
}
const els=new Map(),document={createElement:t=>new Element(t),createTextNode:t=>new Element('text',t),getElementById:id=>{if(!els.has(id))els.set(id,new Element('div'));return els.get(id)},body:new Element('body')};
const Option=function(text,value){let e=new Element('option',text);e.value=value;return e};
const localStore=new Map(),timers=new Map(),localStorage={getItem:k=>localStore.get(k),setItem:(k,v)=>localStore.set(k,v),removeItem:k=>localStore.delete(k)};let timerId=0;
const ctx=vm.createContext({document,Option,localStorage,window:{addEventListener(){},scrollTo(){}},confirm:()=>true,console,setTimeout:(f)=>{let n=++timerId;timers.set(n,f);return n},clearTimeout:n=>timers.delete(n),structuredClone});
const fixture=`
let member={user_id:'dm',role:'dm',display_name:'DM'},serial=0;
const $=id=>document.getElementById(id),dn=(tag,text)=>{let n=document.createElement(tag);if(text!==undefined)n.textContent=text;return n};
const dirEmblem=()=>dn('div','Archive'),dirCanLeave=()=>true,closeDirectory=()=>{},loadDirectory=()=>{};
const db={atlas_floors:[],atlas_categories:[],atlas_sections:[],atlas_links:[],atlas_private:[],atlas_history:[],directory_entries:[{id:'a',title:'Joe',entry_type:'npc',dm_only:false},{id:'secret',title:'Hidden person',dm_only:true}],journal_entries:[{id:'j',title:'First steps',entry_type:'session',session_number:1,dm_only:false}]};
function visible(t,r){let dm=member.role==='dm',f=id=>db.atlas_floors.find(x=>x.id===id),c=id=>db.atlas_categories.find(x=>x.id===id);switch(t){case 'atlas_floors':return dm||r.revealed;case 'atlas_categories':return dm||(r.unlocked&&(!r.local_floor_id||f(r.local_floor_id)?.revealed));case 'atlas_sections':return (dm||f(r.floor_id)?.revealed)&&(dm||c(r.category_id)?.unlocked);case 'atlas_links':return dm||f(r.floor_id)?.revealed;case 'atlas_private':case 'atlas_history':return dm;default:return dm||!r.dm_only}}
class Query{constructor(t){this.t=t;this.filters=[]}select(){return this}eq(k,v){this.filters.push(x=>x[k]===v);return this}single(){this.one=true;return this}then(resolve,reject){let rows=db[this.t].filter(r=>visible(this.t,r)&&this.filters.every(f=>f(r)));return Promise.resolve({data:structuredClone(this.one?rows[0]:rows),error:null}).then(resolve,reject)}}
async function reportPages(t,cols,configure){let q=new Query(t);configure(q);return result(q)}
async function result(q){let r=await q;if(r.error)throw r.error;return r.data}
function save(t,id,revision,values,key='id'){let r=db[t].find(x=>x[key]===id);if(!r||r.revision!==revision)throw Error('Record unavailable or revised. Refresh before saving.');db.atlas_history.push({id:'h'+(++serial),floor_id:r.floor_id||r.id,record_id:r.id||r.floor_id,record_kind:t==='atlas_sections'?'section':t==='atlas_private'?'private':'floor',previous_revision:r.revision,snapshot:structuredClone(r),change_type:'update',changed_at:new Date().toISOString()});Object.assign(r,values,{revision:r.revision+1,updated_at:new Date().toISOString()});return r.revision}
function insert(t,v){let row={id:'id'+(++serial),revision:0,updated_at:new Date().toISOString(),...v};db[t].push(row);return row.id}
const client={from:t=>new Query(t),rpc:async(name,a)=>{let data;try{switch(name){
 case 'atlas_create_floor':data=insert('atlas_floors',{floor_number:a.p_number,title:a.p_title,overview:'',exploration_status:'Discovered',revealed:false});db.atlas_private.push({floor_id:data,notes:'',revision:0});break;
 case 'atlas_renumber_floor':if(member.role!=='dm')throw Error('Not permitted');if(db.atlas_floors.some(x=>x.id!==a.p_id&&x.floor_number===a.p_number))throw Error('That floor number is already in use.');data=save('atlas_floors',a.p_id,a.p_expected,{floor_number:a.p_number});break;
 case 'atlas_reveal_floor':data=save('atlas_floors',a.p_id,a.p_expected,{revealed:a.p_revealed});break;
 case 'atlas_create_category':data=insert('atlas_categories',{name:a.p_name,official:a.p_official,unlocked:a.p_unlocked,local_floor_id:a.p_local_floor});break;
 case 'atlas_manage_category':data=save('atlas_categories',a.p_id,a.p_expected,{name:a.p_name,unlocked:a.p_unlocked});break;
 case 'atlas_add_section':data=insert('atlas_sections',{floor_id:a.p_floor,category_id:a.p_category,body:a.p_body});break;
 case 'atlas_save_section':data=save('atlas_sections',a.p_id,a.p_expected,{body:a.p_body});break;
 case 'atlas_save_floor':data=save('atlas_floors',a.p_id,a.p_expected,{title:a.p_title,overview:a.p_overview,exploration_status:a.p_status});break;
 case 'atlas_save_private':data=save('atlas_private',a.p_floor,a.p_expected,{notes:a.p_notes},'floor_id');break;
 case 'atlas_remove_section':{let r=db.atlas_sections.find(x=>x.id===a.p_id);if(r.revision!==a.p_expected)throw Error('Stale');db.atlas_sections=db.atlas_sections.filter(x=>x!==r);break}
 case 'atlas_add_link':data=insert('atlas_links',{floor_id:a.p_floor,archive_id:a.p_archive,journal_id:a.p_journal});break;
 case 'atlas_remove_link':db.atlas_links=db.atlas_links.filter(x=>x.id!==a.p_id);break;
 default:throw Error(name)
 }return {data,error:null}}catch(e){return {data:null,error:e}}}};
`;
vm.runInContext(fixture+'\n'+'// Atlas: all permission'+fs.readFileSync(require('node:path').join(__dirname,'index.html'),'utf8').split('// Atlas: all permission')[1].split('</script>')[0],ctx);
const run=s=>vm.runInContext(s,ctx),settle=()=>new Promise(r=>setImmediate(r));
const panel=()=>document.getElementById('atlasDetail'),form=()=>panel().querySelector('form'),button=(el,text)=>el.querySelectorAll('button').find(n=>n._text===text);
async function submit(f){await f.onsubmit({preventDefault(){}});await settle()}
(async()=>{
 run("$('atlasPanel').hidden=false;atlasMode='shared'");await run('aLoad()');assert.match(panel().textContent,/No floors/);assert.equal(run('aFloors().length'),0);
 run("atlasMode='dm'");await run('aLoad()');run('aNewFloor()');let f=form();f.querySelectorAll('input')[0].value='0';f.querySelectorAll('input')[1].value='QA Entrance';await submit(f);assert.equal(run('atlasFloors[0].revealed'),false);assert.match(panel().textContent,/Hidden from party/);
 run('aManage()');let manager=form();assert.equal(manager.querySelectorAll('label')[1].className,'atlas-check');manager.querySelectorAll('input')[0].value='QA Hidden Category';await submit(manager);assert.equal(run('atlasCategories[0].unlocked'),false);
 run("atlasMode='shared'");await run('aLoad()');assert.equal(run('aFloors().length'),0);assert.equal(run('aCategories().length'),0);
 run("atlasMode='dm'");await run('aLoad()');await run('aReveal(atlasFloors[0])');assert.equal(run('atlasFloors[0].revealed'),true);
 run("atlasMode='shared';member={user_id:'player',role:'player',display_name:'Test'}");await run('aLoad()');assert.equal(run('atlasFloors.length'),1);assert.equal(run('atlasCategories.length'),0);assert.equal(document.getElementById('atlasNew').hidden,true);assert.equal(document.getElementById('atlasManage').hidden,true);assert.equal(button(panel(),'Change floor number'),undefined);run('aRenumber(atlasFloors[0])');assert.equal(panel().querySelector('form'),null);
 run('aAddSection(atlasFloors[0])');let custom=panel().querySelectorAll('form')[1];custom.querySelectorAll('input')[0].value='QA Custom';assert.equal(custom.querySelectorAll('input')[1].checked,true);assert.equal(custom.querySelectorAll('label')[1].className,'atlas-check');await submit(custom);assert.equal(run('atlasSections.length'),1);
 run('aEditSection(atlasFloors[0],atlasSections[0])');f=form();f.querySelector('textarea').value='**A useful discovery**';f.oninput();assert.equal(localStore.size,1);assert.equal(timers.size,1);await [...timers.values()][0]();await settle();assert.equal(run('atlasSections[0].body'),'**A useful discovery**');assert.equal(localStore.size,0);
 f.querySelector('textarea').value='Unsaved after collision';f.oninput();run("db.atlas_sections[0].revision++;db.atlas_sections[0].body='Other player saved'");await [...timers.values()][0]();await settle();assert.equal(run('db.atlas_sections[0].body'),'Other player saved');assert.equal(localStore.size,1);assert.match(panel().textContent,/Your text is still here/);
 run('aClearEditor()');await run('aLoad()');run('aEditSection(atlasFloors[0],atlasSections[0])');assert.match(panel().textContent,/older draft/);assert.equal(button(panel(),'Recover draft'),undefined);assert.equal(form().querySelector('textarea').value,'Other player saved');
 run('aClearEditor()');await run('aLoad()');run("$('atlasSearch').value='Other player saved';aList()");assert.match(document.getElementById('atlasList').textContent,/QA Entrance/);run("$('atlasCategoryFilter').value=atlasCategories[0].id;aList()");assert.match(document.getElementById('atlasList').textContent,/QA Custom/);
 await run("aMutation(()=>aRPC('atlas_add_link',{p_floor:atlasFloors[0].id,p_archive:'a',p_journal:null}),atlasFloors[0].id)");await settle();assert.match(document.getElementById('atlasContext').textContent,/Joe/);
 run("member={user_id:'dm',role:'dm',display_name:'DM'};atlasMode='dm'");await run('aLoad()');await run('aPrivate(atlasFloors[0])');f=form();f.querySelector('textarea').value='Private planning';f.oninput();assert.equal(run('atlasEditorState.draftKey'),null);await submit(f);assert.equal(run('db.atlas_private[0].notes'),'Private planning');
 run('aClearEditor()');await run('aLoad()');
 const floorId=run('atlasFloors[0].id'),sectionId=run('atlasSections[0].id'),linkId=run('atlasLinks[0].id');
 run("insert('atlas_floors',{floor_number:2,title:'Occupied floor',overview:'',exploration_status:'Discovered',revealed:false})");
 await run('aLoad('+JSON.stringify(floorId)+')');
 button(panel(),'Change floor number').onclick();f=form();assert.equal(f.querySelector('input').value,'0');
 f.querySelector('input').value='2';await submit(f);assert.match(panel().textContent,/already in use/);assert.equal(run('db.atlas_floors[0].floor_number'),0);
 f.querySelector('input').value='1';await submit(f);
 assert.equal(run('aFloor('+JSON.stringify(floorId)+').floor_number'),1);
 assert.equal(run('aFloor('+JSON.stringify(floorId)+').title'),'QA Entrance');
 assert.equal(run('atlasSelected'),floorId);
 assert.equal(run('atlasSections[0].id'),sectionId);
 assert.equal(run('atlasLinks[0].id'),linkId);
 assert.equal(run('db.atlas_private[0].notes'),'Private planning');
 assert.equal(run("db.atlas_history.some(x=>x.record_kind==='floor'&&x.snapshot.floor_number===0)"),true);
 await run('aHistory(aFloor('+JSON.stringify(floorId)+'))');assert.match(panel().textContent,/floor number/);assert.match(panel().textContent,/Revision/);assert.match(panel().textContent,/Private preparation/);
 run("closeAtlas();member={user_id:'player',role:'player',display_name:'Test'};$('atlasPanel').hidden=false");await run('aLoad()');assert.doesNotMatch(panel().textContent,/Private planning|QA Hidden Category/);assert.equal(document.getElementById('atlasDM').hidden,true);
 console.log('PASS: empty Atlas, hidden floor/category UI, player permissions UI, reusable sections, autosave, conflict and draft recovery, search/filter, links, private preparation, history, DM-only renumbering and duplicate rejection (mock database).');
})().catch(e=>{console.error(e);process.exit(1)});
