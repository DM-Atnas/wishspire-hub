const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
class Element{
 constructor(tag){this.tagName=tag.toUpperCase();this.children=[];this._text='';this.value='';this.hidden=false;this.checked=false;this.disabled=false;this.events={};this.classList={add(){},remove(){}};}
 set textContent(v){this._text=String(v??'');this.children=[]}get textContent(){return this._text+this.children.map(x=>x.textContent).join('')}
 append(...xs){for(let x of xs){x.parentElement=this;this.children.push(x)}}replaceChildren(...xs){this.children=[];this._text='';this.append(...xs)}
 get firstChild(){return this.children[0]}get childElementCount(){return this.children.length}
 setAttribute(){}addEventListener(k,fn){this.events[k]=fn}showModal(){this.open=true}close(){this.open=false}
 remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(x=>x!==this)}
 querySelectorAll(sel){let match=x=>sel.startsWith('.')?String(x.className||'').split(' ').includes(sel.slice(1)):x.tagName===sel.toUpperCase();return this.children.flatMap(x=>[...(match(x)?[x]:[]),...x.querySelectorAll(sel)])}
 querySelector(sel){return this.querySelectorAll(sel)[0]||null}click(){return this.onclick?.()}
}
const els=new Map(),$=id=>{if(!els.has(id))els.set(id,new Element('div'));return els.get(id)},document={createElement:t=>new Element(t),getElementById:$,body:new Element('body')};
let member={user_id:'xira',display_name:'Xira',role:'player'},serial=0;
const stamp='2026-12-27T12:00:00Z';
const profile=(id,owner,name,status='active')=>({id,owner_id:owner,name,status,ancestry:'',role_text:'',level:null,biography:'',favorite_memory:'',accomplishment:'',ambition:'',revision:0});
const tracker=(id,profile_id,title,is_private=false,archived=false)=>({id,profile_id,title,is_private,archived,kind:'counter',number_value:5,items:[],body:'',display_order:0,revision:0,created_at:stamp});
const db={adventurer_profiles:[profile('p1','xira','Xira'),profile('p2','riven','Riven')],adventurer_trackers:[tracker('t1','p1','Hotdogs'),tracker('t2','p1','Secret snack',true),tracker('t3','p2','Riven private',true),tracker('t4','p1','Archived QA',false,true)],adventurer_portraits:[],adventurer_tracker_history:[],adventurer_award_links:[],atlas_floors:[{id:'f1',revealed:true,floor_number:0,exploration_status:'Explored'},{id:'f2',revealed:false,floor_number:100,exploration_status:'Explored'}],campaign_members:[{user_id:'xira',display_name:'Xira',role:'player'},{user_id:'riven',display_name:'Riven',role:'player'}],achievement_awards:[],achievements:[]};
const owner=id=>db.adventurer_profiles.find(x=>x.id===id)?.owner_id===member.user_id||member.role==='dm';
class Query{
 constructor(t){this.t=t;this.filters=[];this.mode='read';this.one=false}
 select(){return this}eq(k,v){this.filters.push(x=>x[k]===v);return this}order(){return this}range(){return this}maybeSingle(){this.one=true;return this}single(){this.one=true;return this}
 insert(v){this.mode='insert';this.values=v;return this}update(v){this.mode='update';this.values=v;return this}
 then(resolve,reject){let rows=db[this.t].filter(x=>this.filters.every(fn=>fn(x)));if(this.t==='adventurer_trackers')rows=rows.filter(x=>owner(x.profile_id)||(!x.is_private&&!x.archived));if(this.mode==='insert'){let x={id:'new'+(++serial),created_at:stamp,revision:0,...this.values};db[this.t].push(x);rows=[x]}if(this.mode==='update'){for(let row of rows){Object.assign(row,this.values);row.revision++;if(this.t==='adventurer_trackers')db.adventurer_tracker_history.push({id:'h'+(++serial),tracker_id:row.id,profile_id:row.profile_id,revision:row.revision,snapshot:structuredClone(row),changed_by:member.user_id,changed_at:stamp})}}return Promise.resolve({data:structuredClone(this.one?rows[0]??null:rows),error:null}).then(resolve,reject)}
}
const window={addEventListener(){},scrollTo(){},WishspireMedia:{}};const ctx=vm.createContext({window,document,console,confirm:()=>true,URL,Blob,setTimeout,Date});
vm.runInContext(fs.readFileSync(__dirname+'/adventurers.js','utf8'),ctx);const A=window.WishspireAdventurers;
const ui=A.create({client:{from:t=>new Query(t)},getMember:()=>member,goToWishPage(){}});
const settle=async()=>{for(let i=0;i<15;i++)await new Promise(r=>setImmediate(r))};
const find=(host,text)=>host.querySelectorAll('button').find(b=>b._text===text);
const detail=$('advDetail'),panel=$('adventurerPanel');
const form=()=>panel.querySelector('form');
const field=(name)=>form().querySelectorAll('label').find(l=>l.firstChild?.textContent===name)?.children[1];
(async()=>{
 ui.open();await settle();assert.match(detail.textContent,/Xira/);assert.match(detail.textContent,/Hotdogs/);assert.match(detail.textContent,/Secret snack/);assert.doesNotMatch(detail.textContent,/Archived QA|Riven private|100/);
 assert.equal($('advNew').hidden,true);
 await find(detail,'+1').click();await settle();assert.equal(db.adventurer_trackers[0].number_value,6);
 find(detail,'+ Add tracker').click();let f=form();assert(f);field('Tracker name').value='Traps disarmed';field('Type').value='counter';field('Number').value='2';await f.onsubmit({preventDefault(){}});await settle();assert(db.adventurer_trackers.some(x=>x.title==='Traps disarmed'&&x.number_value===2));
 find(detail,'History').click();await settle();assert.match(panel.querySelector('dialog').textContent,/Revision 1/);find(panel,'Close').click();
 // Another player's changes are not accidentally overwritten.
 db.adventurer_trackers[0].revision++;db.adventurer_trackers[0].number_value=50;
 await find(detail,'+1').click();assert.equal(db.adventurer_trackers[0].number_value,50);assert.match($('advStatus').textContent,/changed elsewhere/);
 ui.close();member={user_id:'riven',display_name:'Riven',role:'player'};ui.open();await settle();let rb=$('advRoster').querySelectorAll('button').find(x=>x.textContent.includes('Xira'));rb.click();await settle();assert.match(detail.textContent,/Hotdogs/);assert.doesNotMatch(detail.textContent,/Secret snack|Archived QA/);assert.equal(find(detail,'Edit profile'),undefined);assert.equal(find(detail,'+ Add tracker'),undefined);
 assert.equal(A.progress(db.atlas_floors,db.adventurer_profiles[0]).highest,0);assert.equal(A.progress(db.atlas_floors,{status:'fallen',final_floors:8,final_highest:9}).cleared,8);
 const shared=A.exportText(db.adventurer_profiles,db.adventurer_trackers,db.atlas_floors,[],false);assert.match(shared,/Hotdogs/);assert.doesNotMatch(shared,/Secret snack|Archived QA|Riven private/);assert.match(A.exportText(db.adventurer_profiles,db.adventurer_trackers,[],[],true),/Secret snack/);
 assert.throws(()=>A.asNumber('-1',true));assert.equal(A.asNumber('0',true),0);
 const html=fs.readFileSync(__dirname+'/index.html','utf8');for(const id of ['homeNav','directoryPanel','atlasPanel','journalPanel','hallPanel','clockPanel','adventurerPanel']){let start=html.indexOf('id="'+id+'"'),end=html.indexOf('</nav>',start);assert(html.slice(start,end).includes('>Adventurers</button>'),id+' missing Adventurers')}
 console.log('PASS: personal profile, quick increments, tracker creation, history, stale revision, privacy, other-player controls, hidden floors, memorial progress, shared vs private export, navigation (mock client).');
})().catch(e=>{console.error(e);process.exitCode=1});
