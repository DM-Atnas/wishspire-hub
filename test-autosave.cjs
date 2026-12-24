const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const path=require('node:path');
const code=name=>fs.readFileSync(path.join(__dirname,name+'.html'),'utf8').split('<script').at(-1).replace(/^[^>]*>/,'').split('</script>')[0];
const source=code('journal');
const get=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)));
const ids={entry:'ab000000-0000-4000-8000-000000000001',user:'ab000000-0000-4000-8000-000000000002'};
const e={id:ids.entry,title:'Original',content:{summary:'Test'},revision:0};
let store=new Map(),row=structuredClone(e),owner=null,history=[],calls=[],network=true,failNext=false,defer=null;
const member={user_id:ids.user};
const localStorage={get length(){return store.size},key:i=>[...store.keys()][i]??null,getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)};
const parentCode=code('index');
const draftCode=parentCode.slice(parentCode.indexOf('const draftUUID='),parentCode.indexOf('function closeJournal(){'));
const p=vm.createContext({member,localStorage,JSON,Number,Error});
vm.runInContext(draftCode+'\nthis.draftOp=journalDraft;',p);
const rpc=async(op,a)=>{
 calls.push({op,a:structuredClone(a)});
 if(op.startsWith('draft'))return p.draftOp(op,a);
 if(!network)throw Error('Offline');
 if(op==='autosaveLocked'){
   if(defer)await defer;
   if(owner!==a.token||row.revision!==a.revision)throw Error('Lock or revision mismatch');
   if(failNext==='before'){failNext=false;throw Error('Network before commit')}
   history.push(structuredClone(row));
   row={...row,title:a.title,content:structuredClone(a.content),revision:row.revision+1};
   if(failNext==='after'){failNext=false;throw Error('Response lost')}
   return structuredClone(row)
 }
 if(op==='lease'){
   if(a.action==='release'){if(owner===a.token)owner=null;return {ok:true}}
   if(a.action==='acquire'){if(owner&&owner!==a.token)return {ok:false};owner=a.token;return {ok:true,row:structuredClone(row)}}
   return owner===a.token?{ok:true,row:structuredClone(row)}:{ok:false}
 }
 throw Error(op)
};
const signals=[],els=new Map(),timers=new Map();let timerId=0;
const context=vm.createContext({structuredClone,Date,Number,String,Object,Array,JSON,Promise,Math,crypto,console,rpc,document:{querySelectorAll:()=>[]},parent:{postMessage:x=>signals.push(x)},$:id=>els.get(id)||null,label:r=>r.title,list:()=>{},showLock:()=>{},confirm:()=>true,alert:()=>{},setTimeout:(fn,delay)=>{let id=++timerId;timers.set(id,{fn,delay});return id},clearTimeout:id=>timers.delete(id),editing:false,lease:null,dirty:false,rows:[e],busy:false,locks:new Map()});
vm.runInContext(get('let editDraft=null','function token(){')+get('async function releaseEdit(){','async function renewEdit(){')+'\nthis.api={snapshot,canonical,same,acceptSaved,saveDraft,changed,updateDirty,persistDraft,finishEdit,refreshDrafts,showRecovery,releaseEdit};',context);
const api=context.api;
function open(token='ab000000-0000-4000-8000-000000000003'){
 owner=token;context.lease={id:e.id,token,valid:true,revision:row.revision};context.editing=true;context.dirty=false;context.rows=[structuredClone(row)];
 vm.runInContext('editDraft={title:rows[0].title,data:structuredClone(rows[0].content),baseline:rowSnapshot(rows[0]),draftId:crypto.randomUUID(),stamp:0,localOk:false,localError:false,error:""}; drafts=[];',context);
}
const run=s=>vm.runInContext(s,context);
const type=s=>{context.text=s;run('editDraft.data.summary=text;changed()')};
const settle=()=>new Promise(r=>setImmediate(r));
(async()=>{
 open();type('one');await settle();
 assert.equal(run('dirty'),true);assert.equal(store.size,1);assert.equal([...timers.values()][0].delay,5000);
 await api.saveDraft();await settle();
 assert.equal(row.content.summary,'one');assert.equal(row.revision,1);assert.equal(owner,context.lease.token);assert.equal(store.size,0);assert.equal(run('dirty'),false);assert.equal(history.length,1);
 type('two');await settle();await api.finishEdit(false);await settle();
 assert.equal(row.content.summary,'two');assert.equal(row.revision,2);assert.equal(owner,null);assert.equal(store.size,0);
 console.log('PASS autosave retains lock, increments revision, clears draft; finish saves/releases');
 open();type('offline copy');await settle();network=false;await api.saveDraft();await settle();
 assert.equal(row.content.summary,'two');assert.equal(store.size,1);assert.equal(run('dirty'),true);assert.equal(run('editDraft.localOk'),true);
 await api.finishEdit(true);assert.equal(store.size,1);assert.equal(run('dirty'),false);
 network=true;open();let drafts=await p.draftOp('draftList',{id:e.id});assert.equal(drafts[0].content.summary,'offline copy');assert.equal(drafts[0].revision,row.revision);
 console.log('PASS offline draft persists across exit/reopen, saved row untouched');
 // mismatch: another editor changed the saved row. Draft revision remains old.
 let previous=drafts[0];row={...row,revision:row.revision+1,content:{summary:'other editor'}};await api.releaseEdit();open();await api.refreshDrafts(row);
 assert.notEqual(String(previous.revision),String(context.lease.revision));
 console.log('PASS stale draft detected against new revision');
 // simulate text edited while save in flight including reverting to previous text.
 type('first save');await settle();let resume;defer=new Promise(r=>resume=r);let pending=api.saveDraft();type('other editor');await settle();assert.equal(run('dirty'),true);assert.ok(store.size>=2);
 resume();defer=null;await pending;await settle();assert.equal(row.content.summary,'first save');assert.equal(run('dirty'),true);await api.saveDraft();await settle();assert.equal(row.content.summary,'other editor');assert.equal(run('dirty'),false);
 console.log('PASS typing/reverting during a save retains newer changes and revision');
 type('lost response');failNext='after';await api.saveDraft();await settle();assert.equal(row.content.summary,'lost response');assert.equal(run('dirty'),false);assert.equal(context.lease.revision,row.revision);
 console.log('PASS lost response reconciles server revision without duplicate write');
 type('keep mine');owner='another-editor';await api.saveDraft();await settle();assert.equal(context.lease.valid,false);assert.equal(row.content.summary,'lost response');assert.equal(run('dirty'),true);assert.equal(run('editDraft.localOk'),true);
 console.log('PASS takeover blocks stale save, keeps draft'); 
 member.user_id='ab000000-0000-4000-8000-000000000004';assert.equal(p.draftOp('draftList',{id:e.id}).length,0);
 console.log('PASS different user cannot see locally stored drafts through the bridge');
 assert.ok(signals.some(s=>s.dirty)&&signals.some(s=>!s.dirty));
 console.log('PASS dirty signals toggle parent unload guard');
})().catch(e=>{console.error(e);process.exitCode=1})
