const assert=require('node:assert/strict'),fs=require('node:fs');
class E{
 constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this._text='';this.value='';this.hidden=false;this.disabled=false;this.checked=false;this.isConnected=true;this.className=''}
 set textContent(v){this._text=String(v);this.children=[]}get textContent(){return this._text+this.children.map(x=>x.textContent).join('')}
 append(...x){for(let n of x){n.parentElement=this;this.children.push(n)}}replaceChildren(...x){this._text='';this.children=[];this.append(...x)}
 get childElementCount(){return this.children.length}setAttribute(k,v){this[k]=v}focus(){}
}
global.document={createElement:t=>new E(t),createTextNode:t=>{let e=new E('text');e.textContent=t;return e}};
require('./merchant-directory.js');
const {create,itemData,parseBulk,filterItems,visibleShops,previousData}=global.WishspireMerchants;
const shops=[{id:'s',entry_type:'merchant',title:'General Goods',content:{location:'Muskeg',inventory:'Old notes: hemp rope'}},{id:'j',entry_type:'merchant',title:'Silver Thread',content:{location:'Allsend'}},{id:'hidden',entry_type:'merchant',title:'Secret shop',dm_only:true},{id:'npc',entry_type:'npc',title:'Not a shop'},{id:'locked',entry_type:'merchant',title:'Locked shop',locked:true},{id:'inn',entry_type:'inn',title:'Silver Inn',content:{location:'Allsend'}},{id:'poi',entry_type:'point_of_interest',title:'Landmark'},{id:'other',entry_type:'other',title:'Other place'}];
let counter=0;const date='2026-12-29T20:00:00.000Z';
const make=(merchant_id,name,price='',other={})=>({id:'i'+(++counter),merchant_id,...itemData({name,price}),revision:0,archived:false,created_by:'dm',updated_by:'dm',updated_at:date,...other});
let items=[make('s','Hemp Rope','1 gp'),make('j','Silk Rope','10 gp'),make('hidden','Secret Rope','100 gp'),make('s','Removed Rope','4 gp',{archived:true}),make('inn','Room for a night','2 gp',{category:'Services'})],history=[];
assert.deepEqual(visibleShops(shops).map(x=>x.id),['s','locked','inn','j']);
assert.deepEqual(filterItems(items,shops,{query:'rope'}).map(x=>x.name),['Hemp Rope','Silk Rope']);
assert.deepEqual(filterItems(items,shops,{query:'silk allsend'}).map(x=>x.name),['Silk Rope']);
assert.equal(filterItems(items,shops,{query:'rope',location:'Muskeg'}).length,1);
assert.equal(filterItems(items,shops,{category:'Weapons'}).length,0);
assert.deepEqual(parseBulk('Silk Rope | 10 gp | Discount\nRations').map(x=>[x.name,x.price,x.notes]),[['Silk Rope','10 gp','Discount'],['Rations','','']]);
assert.throws(()=>parseBulk('Rope\nrope'),/Duplicate/);assert.throws(()=>itemData({name:'   '}));
assert.equal(previousData({...items[0],archived:true}).archived,true);
let member={role:'player',user_id:'player',display_name:'Test Immortal'},dirty=false,busy=false,alive=true,opens=[],created=[],approval=true,createdBusinesses=[],returns=0;
const clone=o=>JSON.parse(JSON.stringify(o));
class Query{
 constructor(table){this.table=table;this.filters=[];this.op='read'}
 eq(k,v){this.filters.push(x=>x[k]===v);return this}
 update(v){this.op='update';this.data=v;return this}insert(v){this.op='insert';this.data=v;return this}
 select(){return this}single(){this.one=true;return this}maybeSingle(){this.one=true;return this}
 then(resolve,reject){try{
  const matches=(this.table==='merchant_inventory_history'?history:items).filter(x=>this.filters.every(f=>f(x)));
  let data=matches;
  if(this.op==='insert'){if(this.table==='directory_entries'){let shop={id:'business'+(++counter),...this.data};createdBusinesses.push(shop);data=[shop]}else{this.data.forEach(x=>items.push(make(x.merchant_id,x.name,x.price,{...x,created_by:member.user_id,updated_by:member.user_id})));data=null}}
  if(this.op==='update'){data=[];for(let i of matches){history.push({id:'h'+(++counter),item_id:i.id,previous_revision:i.revision,snapshot:clone(i),changed_by:member.user_id,changed_at:date});Object.assign(i,this.data,{revision:i.revision+1,updated_by:member.user_id,updated_at:date});data.push(i)}}
  if(this.one)data=data[0]||null;
  return Promise.resolve({data:clone(data),error:null}).then(resolve,reject)
 }catch(e){return Promise.reject(e).then(resolve,reject)}}
}
const client={from:t=>new Query(t)},result=async q=>{const r=await q;if(r.error)throw Error(r.error.message);return r.data},readRows=async(t,fn)=>{let data=await result(fn(client.from(t)));return member.role==='dm'?data:data.filter(x=>!x.archived&&x.merchant_id!=='hidden')};
let ui;
ui=create({client,readRows,result,getMember:()=>member,canEdit:r=>member.role==='dm'||!r.locked,canLeave:()=>{if(busy||dirty&&!approval)return false;if(ui.hasEditor())ui.discardEditor();return true},isDirty:()=>dirty,isBusy:()=>busy,setDirty:v=>dirty=v,setBusy:v=>busy=v,reportMembers:async()=>[{user_id:'dm',display_name:'DM'},{user_id:'player',display_name:'Test Immortal'}],openMerchant:id=>opens.push(id),onCreated:id=>created.push(id),returnDirectory:()=>returns++,confirm:()=>approval});
const descendants=(host,p)=>host.children.flatMap(n=>[...(p(n)?[n]:[]),...descendants(n,p)]);
const buttons=(h,t)=>descendants(h,n=>n.tagName==='BUTTON'&&n.textContent===t),b=(h,t)=>{const x=buttons(h,t)[0];assert.ok(x,'No '+t+' button');return x};
const clazz=(h,c)=>descendants(h,n=>n.className.split(' ').includes(c))[0],byTag=(h,t)=>descendants(h,n=>n.tagName===t.toUpperCase());
const tick=()=>new Promise(r=>setImmediate(r));
const submit=async host=>{const f=byTag(host,'form')[0];assert.ok(f,'No form');await f.onsubmit({preventDefault(){}});await tick()};
(async()=>{
 const host=new E('div');
 ui.directory(host,shops,()=>alive);await tick();assert.match(host.textContent,/Hemp Rope/);assert.match(host.textContent,/Silk Rope/);assert.doesNotMatch(host.textContent,/Secret Rope|Secret shop|Removed Rope/);
 let search=byTag(host,'input')[0];search.value='silk';search.oninput();assert.match(clazz(host,'merchant-results').textContent,/Silk Rope/);assert.doesNotMatch(clazz(host,'merchant-results').textContent,/Hemp Rope/);
 b(host,'Silver Thread · Allsend').onclick();assert.deepEqual(opens,['j']);
 search.value='room';search.oninput();assert.match(clazz(host,'merchant-results').textContent,/Room for a night/);assert.match(clazz(host,'merchant-results').textContent,/Silver Inn/);assert.doesNotMatch(clazz(host,'merchant-results').textContent,/Landmark|Other place/);
 b(host,'+ New merchant / inn').onclick();assert.equal(dirty,true);assert.ok(ui.hasEditor());assert.equal(clazz(host,'merchant-results').hidden,true);
 const bf=byTag(host,'form')[0];byTag(bf,'input')[0].value='New inn';byTag(bf,'select')[0].value='Inn / tavern';byTag(bf,'input')[1].value='Allsend';await submit(host);
 assert.equal(created.length,1);assert.equal(createdBusinesses[0].entry_type,'inn');assert.equal(createdBusinesses[0].party_editable,true);assert.equal(createdBusinesses[0].content.location,'Allsend');assert.equal(dirty,false);assert.equal(clazz(host,'merchant-results').hidden,false);
 b(host,'+ New merchant / inn').onclick();b(host,'Cancel').onclick();assert.equal(created.length,1);assert.equal(dirty,false);
 ui.inventory(host,shops[0],()=>alive);await tick();assert.match(host.textContent,/Old notes/);assert.equal(buttons(host,'Remove item').length,0);assert.equal(buttons(host,'History').length,0);
 b(host,'+ Add item').onclick();assert.ok(dirty);assert.ok(ui.hasEditor());assert.equal(clazz(host,'merchant-inventory-list').hidden,true);
 const f=byTag(host,'form')[0];const inps=byTag(f,'input');inps[0].value='Climbing Kit';inps[1].value='25 gp';byTag(f,'textarea')[0].value='Ask about delivery';await submit(host);assert.equal(dirty,false);assert.equal(busy,false);assert.ok(items.some(i=>i.name==='Climbing Kit'&&i.updated_by==='player'));
 b(host,'Bulk add').onclick();byTag(host,'textarea')[0].value='Lantern | 5 gp\nTorch | 1 cp';await submit(host);assert.ok(items.some(i=>i.name==='Torch'));assert.ok(items.some(i=>i.name==='Lantern'));
 b(host,'+ Add item').onclick();byTag(host,'input').find(x=>x['aria-label']==='Item or service name').value='Torch';await submit(host);assert.match(host.textContent,/already listed/);assert.ok(dirty);b(host,'Cancel').onclick();assert.equal(dirty,false);
 // A concurrent edit leaves the form and its text intact.
 const hemp=items.find(x=>x.name==='Hemp Rope');const hempCard=descendants(host,n=>n.className.includes('merchant-inventory-card')).find(n=>n.textContent.includes('Hemp Rope'));
 b(hempCard,'Edit').onclick();byTag(host,'input').find(x=>x['aria-label']==='Price, e.g. 10 gp').value='2 gp';hemp.revision++;hemp.price='3 gp';await submit(host);assert.equal(hemp.price,'3 gp');assert.match(host.textContent,/changed elsewhere/);assert.ok(dirty);assert.equal(byTag(host,'input').find(x=>x['aria-label']==='Price, e.g. 10 gp').value,'2 gp');
 approval=false;assert.equal(ui.hasEditor(),true);assert.equal(dirty,true);approval=true;ui.discardEditor();assert.equal(dirty,false);
 // Player locked shop read-only.
 ui.inventory(host,shops[4],()=>alive);await tick();assert.equal(buttons(host,'+ Add item').length,0);
 // DM edit, audit, restore and reversible removal.
 member={role:'dm',user_id:'dm',display_name:'DM'};ui.inventory(host,shops[0],()=>alive);await tick();
 const findCard=n=>descendants(host,x=>x.className.includes('merchant-inventory-card')).find(x=>x.textContent.includes(n));
 b(findCard('Hemp Rope'),'Edit').onclick();byTag(host,'input').find(x=>x['aria-label']==='Price, e.g. 10 gp').value='4 gp';await submit(host);assert.equal(hemp.price,'4 gp');
 await b(findCard('Hemp Rope'),'History').onclick();await tick();assert.match(findCard('Hemp Rope').textContent,/Before: 3 gp/);assert.match(findCard('Hemp Rope').textContent,/After: 4 gp/);
 b(findCard('Hemp Rope'),'Restore this version').onclick();await tick();await tick();assert.equal(hemp.price,'3 gp');assert.equal(hemp.revision,3);
 b(findCard('Hemp Rope'),'Remove item').onclick();await tick();await tick();assert.equal(hemp.archived,true);assert.equal(findCard('Hemp Rope'),undefined);
 const cb=byTag(host,'input').find(x=>x.type==='checkbox');cb.checked=true;cb.onchange();assert.ok(findCard('Hemp Rope'));b(findCard('Hemp Rope'),'Restore item').onclick();await tick();await tick();assert.equal(hemp.archived,false);
 // Verify integration points are present and user navigation honors existing dirty guard.
 const html=fs.readFileSync('index.html','utf8');assert.match(html,/id="dirMerchants"/);assert.match(html,/tab\('Inventory',pane=>merchantUI.inventory/);assert.match(html,/point_of_interest:'Points of Interest'/);assert.match(html,/\['merchant','inn'\].includes\(type\)/);assert.match(html,/onCreated:id=>loadDirectory\(id,false,'Inventory'\)/);assert.match(html,/if\(merchantUI.hasEditor\(\)\)merchantUI.discardEditor/);assert.match(html,/readDirectory\(r,'Inventory'\)/);assert.match(html,/if\(activeTab!==name&&!dirCanLeave\(\)\)return/);
 console.log('PASS: merchant filtering, legacy notes, empty/optional fields, search navigation, player add/edit/bulk, duplicate protection, stale save draft, locked shop, DM history/restore/remove, and Archive guard integration.');
})().catch(e=>{console.error(e);process.exitCode=1});
