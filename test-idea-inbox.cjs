const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {create,normalize,parseImport,filter,changes}=require('./ideas.js');
const tick=()=>new Promise(setImmediate);
class E{
 constructor(tag,t=''){this.tagName=tag;this._text=t;this.children=[];this.hidden=false;this.value='';this.disabled=false}
 set textContent(t){this._text=t;this.children=[]}get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
 append(...a){this.children.push(...a)}replaceChildren(...a){this.children=a;this._text=''}all(tag){return this.children.flatMap(x=>[...(x.tagName===tag?[x]:[]),...x.all(tag)])}
}
const ids=['ideaPanel','ideaList','ideaDetail','ideaSearch','ideaLocation','ideaCategory','ideaFilter','ideaStatus','ideaCount','ideaNew','ideaImport','ideaBack','ideaRefresh','home'];
const els=Object.fromEntries(ids.map(id=>[id,new E('div')]));
els.ideaPanel.hidden=true;
const doc={getElementById:id=>els[id],createElement:t=>new E(t)};
const base=normalize({title:'QA example',category:'npc',status:'development',location:'QA village',tags:['qa'],details:'Original note'});
assert.throws(()=>normalize({title:'x',status:'archived'}),/active status/);
assert.throws(()=>parseImport(JSON.stringify([{title:'x',dm_only:false}])),/Only title/);
assert.throws(()=>parseImport(JSON.stringify([base,{...base,title:'qa EXAMPLE'}])),/Duplicate/);
assert.throws(()=>parseImport(JSON.stringify([base]),[base]),/Duplicate/);
assert.deepEqual(parseImport(JSON.stringify({ideas:[base]})),[base]);
assert.equal(filter([base],{query:'original note',location:'village',status:'development'}).length,1);
assert.equal(filter([{...base,status:'archived'}],{}).length,0);
assert.deepEqual(changes(base,{...base,details:'Changed'}),['details']);
let rows=[],hist=[],calls=[],dm=false,approve=true,media={busy:false,dirty:false},seq=0;
const makeRow=r=>({...r,id:'id'+(++seq),revision:0,updated_at:new Date().toISOString(),promoted_id:null});
class Q{
 constructor(table){this.table=table;this.op='list';this.f=[]}
 select(){return this}order(){return this}eq(k,v){this.f.push([k,v]);return this}
 insert(r){this.op='insert';this.payload=r;return this}
 update(p){this.op='update';this.payload=p;return this}
 range(a,b){this.a=a;this.b=b;return this}
 maybeSingle(){return this}
 then(resolve,reject){try{
  calls.push([this.table,this.op,this.payload,this.f]);let data=null,error=null;
  if(!dm)throw Error('Player query');
  if(this.op==='insert'){data=this.payload.map(makeRow);rows.push(...data)}
  else if(this.op==='update'){let i=rows.findIndex(r=>this.f.every(([k,v])=>r[k]===v));if(i!==-1){let r=rows[i];hist.push({idea_id:r.id,previous_revision:r.revision,snapshot:{...r},changed_at:new Date().toISOString()});let n={...r,...this.payload,revision:r.revision+1};if(n.status==='archived')n.previous_status=r.status;if(r.status==='archived')n.status=r.previous_status;rows[i]=n;data=n}}
  else {let src=this.table==='dm_ideas'?rows:hist.slice().reverse();data=src.filter(r=>this.f.every(([k,v])=>r[k]===v)).slice(this.a??0,(this.b??199)+1).map(r=>({...r}))}
  return Promise.resolve({data,error}).then(resolve,reject)
 }catch(e){return Promise.reject(e).then(resolve,reject)}}
}
const client={from:t=>new Q(t),rpc:async(n,a)=>{assert.equal(n,'promote_dm_idea');let r=rows.find(r=>r.id===a.p_id);assert.equal(r.revision,a.p_expected);r.promoted_id='private-record';r.revision++;return {data:r.promoted_id,error:null}}};
let lastGallery=null,disposeCount=0;
const ui=create({client,getMember:()=>({role:dm?'dm':'player'}),document:doc,confirm:()=>approve,mediaState:()=>media,mediaAttach:(h,o)=>{lastGallery=o;return ()=>{disposeCount++}}});
const detail=els.ideaDetail,click=t=>{let b=detail.all('button').find(x=>x.textContent===t);assert(b,'missing '+t);b.onclick()};
(async()=>{
 await ui.open();assert(els.ideaPanel.hidden);assert.equal(calls.length,0);
 dm=true;await ui.open();assert(!els.ideaPanel.hidden);assert(els.home.hidden);
 els.ideaNew.onclick();let form=detail.all('form')[0],fields=form.all('input');fields[0].value='QA example';fields[1].value='QA village';fields[2].value='qa';form.all('select')[0].value='npc';form.all('select')[1].value='development';form.all('textarea')[1].value='Original note';fields[0].oninput();
 approve=false;assert(!ui.leave());approve=true;form.onsubmit({preventDefault(){}});await tick();
 assert.equal(rows.length,1);assert(detail.textContent.includes('Original note'));assert.equal(lastGallery.kind,'idea_private');
 click('Edit idea');form=detail.all('form')[0];form.all('textarea')[1].value='Unsaved revision';form.all('textarea')[1].oninput();rows[0]={...rows[0],revision:rows[0].revision+1};form.onsubmit({preventDefault(){}});await tick();assert.match(els.ideaStatus.textContent,/changed elsewhere/);assert.equal(form.all('textarea')[1].value,'Unsaved revision');
 approve=true;els.ideaRefresh.onclick();await tick();click('Edit idea');form=detail.all('form')[0];form.all('textarea')[1].value='Revision saved';form.onsubmit({preventDefault(){}});await tick();assert.equal(rows[0].details,'Revision saved');
 click('History');await tick();assert(detail.textContent.includes('Original note'));click('Back to idea');
 click('Archive');await tick();assert.equal(rows[0].status,'archived');assert.equal(els.ideaFilter.value,'archived');click('Restore');await tick();assert.equal(rows[0].status,'development');
 media.dirty=true;approve=false;assert.equal(ui.leave(),false);media.dirty=false;approve=true;
 click('Create private record');await tick();assert(detail.textContent.includes('separate DM-only record'));
 els.ideaImport.onclick();let a=detail.all('textarea')[0];a.value=JSON.stringify([{title:'QA imported',category:'floor'}]);a.oninput();click('Preview import');assert(detail.textContent.includes('1 new ideas'));click('Import ideas');await tick();assert.equal(rows.length,2);assert.equal(rows[1].source,'import');
 assert(ui.leave());assert(els.ideaPanel.hidden);assert(!els.home.hidden);assert.equal(detail.textContent,'');assert(disposeCount>0);
 dm=false;await ui.open();assert(els.ideaPanel.hidden);assert.equal(detail.textContent,'');
 const html=fs.readFileSync(path.join(__dirname,'index.html'),'utf8');assert(html.includes("ideasUI.close();$('openIdeas').hidden=true"));assert(html.includes("$('openIdeas').hidden=member?.role!=='dm'"));assert(html.includes('if(ideasUI.isOpen()&&!ideasUI.leave())return'));
 console.log('PASS: private inbox UI, DM guard, edit and save, stale revision draft retained, history, archive/restore, media leave guard, private promotion, previewed import, and auth cleanup (mock database).');
})().catch(e=>{console.error(e);process.exitCode=1});
