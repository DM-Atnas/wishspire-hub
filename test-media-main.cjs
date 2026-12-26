// Run with Node. Mock DOM + query bridge, with real embedded gallery code.
// No authentication or campaign records are required.
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
class E{
 constructor(tag,text=''){this.tagName=tag.toUpperCase();this.children=[];this._text=text;this.isConnected=true;this.classList={add:()=>{}};this.disabled=false;this.value='';this.checked=false;this.events={}}
 set textContent(t){this._text=t;this.children=[]}get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
 append(...args){for(const x of args){x.parent=this;this.children.push(x)}}replaceChildren(...args){this.children=[];this._text='';this.append(...args)}remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this)}
 setAttribute(k,v){this[k]=v}addEventListener(k,fn){this.events[k]=fn}showModal(){this.open=true}close(){this.open=false;this.events.close?.()}
 querySelectorAll(sel){let match=n=>sel[0]==='.'?n.className?.split(' ').includes(sel.slice(1)):n.tagName===sel.toUpperCase();return this.children.flatMap(n=>[...(match(n)?[n]:[]),...n.querySelectorAll(sel)])}querySelector(s){return this.querySelectorAll(s)[0]||null}
}
const read=n=>fs.readFileSync(__dirname+'/'+n,'utf8'),canonical=read('media-gallery.js'),css=read('media-gallery.css');
const fixture=()=>{const document={body:new E('body'),documentElement:new E('html'),createElement:t=>new E(t),createTextNode:t=>new E('text',t)};let ctx=vm.createContext({document,window:{},URL,Blob,Uint8Array,MutationObserver:class{observe(){}},console});return {document,ctx}};
for(let name of ['journal.html','hall.html']){
 let html=read(name),block=html.match(/<!-- WISHSPIRE_MEDIA_EMBED_BEGIN -->[\s\S]*?<!-- WISHSPIRE_MEDIA_EMBED_END -->/)[0];
 assert(block.includes(css));assert(block.includes(canonical));
 assert(!/<script src="media-gallery\.js/.test(html));
 let {ctx}=fixture();
 vm.runInContext(block.match(/<script>([\s\S]*?)<\/script>/)[1],ctx);
 assert.equal(typeof ctx.window.WishspireMedia.mount,'function',name+' gallery not loaded');
 assert(html.indexOf('WISHSPIRE_MEDIA_EMBED_END')<html.indexOf('function rpc('));
}
let index=read('index.html');
assert(index.includes("case 'mediaSetMain':data=await mediaAPI(op,a,['journal'])"));
assert(index.includes("'mediaList','mediaGet','mediaUpload','mediaUpdate','mediaSetMain'"));
assert(index.includes('sandbox="allow-scripts allow-modals"')&&index.includes('sandbox="allow-scripts allow-modals allow-forms"'));
assert(!/id="(?:journalFrame|hallFrame)"[^>]*allow-same-origin/.test(index));
assert(css.includes('.wm-viewer[open]')&&css.includes('calc(100dvh - 24px)')&&css.includes('object-fit:contain'));
const {ctx,document}=fixture();vm.runInContext(canonical,ctx);
const m=ctx.window.WishspireMedia,pk='00000000-0000-4000-8000-000000000001',uid=n=>'00000000-0000-4000-8000-'+String(n+100).padStart(12,'0');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH9sAAAAASUVORK5CYII=','base64');// only fake blob bytes in UI tests
const payload=m.bytesToHex(png),tick=()=>new Promise(setImmediate);
let trace=[];
class Q{constructor(){this.out={data:[],error:null}}eq(...a){trace.push(['eq',...a]);return this}select(a){trace.push(['select',a]);return this}order(...a){trace.push(['order',...a]);return this}range(...a){trace.push(['range',...a]);return this}then(a,b){return Promise.resolve(this.out).then(a,b)}}
const api=m.createAPI({from:()=>new Q(),rpc:(name,args)=>{trace.push(['rpc',name,args]);return Promise.resolve({data:1,error:null})}});
let rows=Array.from({length:10},(_,n)=>({id:uid(n),revision:0,is_main:n===0,archived:false,dm_only:n===9,caption:'Image '+n,created_at:n,mime_type:'image/png'}));
function request(dm){return async(op,a)=>{
 if(op==='mediaList')return rows.filter(r=>dm||(!r.archived&&!r.dm_only)).sort((a,b)=>Number(a.archived)-Number(b.archived)||Number(b.is_main)-Number(a.is_main)||Number(a.dm_only)-Number(b.dm_only)||b.created_at-a.created_at).slice(a.start,a.start+8).map(r=>({...r}));
 let r=rows.find(r=>r.id===a.id);assert(r);if(!dm)assert(!r.dm_only&&!r.archived);
 if(op==='mediaGet')return {mime_type:'image/png',payload};
 assert(dm,'player cannot mutate main or metadata');assert.equal(r.revision,a.revision);
 if(op==='mediaSetMain'){if(a.main)for(let x of rows)if(x!==r&&x.is_main){x.is_main=false;x.revision++}r.is_main=a.main;r.revision++;return r.revision}
 if(op==='mediaUpdate'){r.archived=a.archived;r.dm_only=a.private;r.caption=a.caption;if(r.archived)r.is_main=false;r.revision++;return {...r}}
 throw Error(op);
}}
const button=(el,t)=>el.querySelectorAll('button').find(b=>b.textContent===t),card=(el,name)=>el.querySelectorAll('.wm-card').find(c=>c.querySelector('.wm-caption')?.textContent===name);
(async()=>{
 await api('mediaList',{kind:'journal',parentId:pk});assert.deepEqual(trace.filter(x=>x[0]==='order').map(x=>x[1]),['archived','is_main','dm_only','created_at','id']);assert.match(trace.find(x=>x[0]==='select')[1],/is_main/);
 await api('mediaSetMain',{kind:'journal',parentId:pk,id:uid(0),revision:5,main:true},['journal']);
 let call=trace.find(x=>x[0]==='rpc');assert.equal(call[1],'media_set_main');assert.equal(call[2].p_expected,5);assert.equal(call[2].p_parent,pk);assert.equal(call[2].p_main,true);
 await assert.rejects(api('mediaSetMain',{kind:'archive_private',parentId:pk,id:uid(0),revision:5,main:true},['journal']),/Invalid artwork location/);
 let dmHost=new E('div'),cover;
 m.mount(dmHost,{kind:'archive',parentId:pk,canManage:true,canUpload:true,request:request(true),onCover:c=>{cover=c}});
 await tick();assert.equal(cover.caption,'Image 0');assert(card(dmHost,'Image 0').textContent.includes('Main picture'));
 assert(!m.state().dirty&&!m.state().busy);
 const uploadInput=dmHost.querySelectorAll('input').find(x=>x.type==='file');uploadInput.files=[{}];assert(m.state().dirty);uploadInput.files=[];assert(!m.state().dirty);
 const pinned=card(dmHost,'Image 0');button(pinned,'Manage').onclick();let unsaved=pinned.querySelectorAll('input')[0];unsaved.value='Unsaved caption';assert(m.state().dirty);button(pinned,'Cancel').onclick();assert(!m.state().dirty);
 
 rows.push({...rows[1],id:uid(10),created_at:10,caption:'New upload',is_main:false});button(dmHost,'Refresh').onclick();await tick();assert.equal(cover.caption,'Image 0','new image must not replace pin');
 button(dmHost,'Next').onclick();await tick();assert.equal(cover.caption,'Image 0','pagination must not clear cover');
 // Select a DM-only picture from the second gallery page.
 await button(card(dmHost,'Image 9'),'Set as main picture').onclick();await tick();assert.equal(cover.caption,'Image 9');assert(cover.private);
 const playerHost=new E('div');let playerCover;
 m.mount(playerHost,{kind:'archive',parentId:pk,canManage:false,canUpload:true,request:request(false),onCover:c=>{playerCover=c}});await tick();
 assert.equal(playerCover.caption,'New upload');assert(!playerHost.textContent.includes('Image 9'));assert(!playerHost.textContent.includes('Set as main picture'));assert(!playerHost.textContent.includes('Use automatic picture'));
 // Opening a full size portrait creates an isolated, bounded stage.
 cover.open();let dialog=document.body.querySelector('dialog');assert(dialog.open);assert(dialog.querySelector('.wm-viewer-stage').querySelector('img'));button(dialog,'Close').onclick();assert(!document.body.querySelector('dialog'));
 // Archive the selected private image; fall back to the newest shared image.
 const privateCard=card(dmHost,'Image 9');button(privateCard,'Manage').onclick();let boxes=privateCard.querySelectorAll('input').filter(x=>x.type==='checkbox');boxes[1].checked=true;await button(privateCard,'Save artwork').onclick();await tick();
 assert.equal(cover.caption,'New upload');assert(!rows.find(r=>r.id===uid(9)).is_main);
 // An older shared image can become the cover, and choosing automatic reverts.
 await button(card(dmHost,'Image 8'),'Set as main picture').onclick();await tick();assert.equal(cover.caption,'Image 8');
 await button(card(dmHost,'Image 8'),'Use automatic picture').onclick();await tick();assert.equal(cover.caption,'New upload');
 m.disposeAll();console.log('PASS: both sandboxed frames self-initialize with embedded assets; bridges scoped; main selection, pagination, new uploads, private fallback, archive, automatic picture, viewer stage, player controls.');
})().catch(e=>{console.error(e);process.exitCode=1});
