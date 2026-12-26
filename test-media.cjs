const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
class E{
 constructor(tag,text=''){this.tagName=tag.toUpperCase();this.children=[];this._text=text;this.isConnected=true;this.classList={add:()=>{}};this.disabled=false;this.value='';this.checked=false}
 set textContent(t){this._text=t;this.children=[]}get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
 append(...args){for(const x of args){x.parent=this;this.children.push(x)}}replaceChildren(...args){this.children=[];this._text='';this.append(...args)}remove(){this.isConnected=false;if(this.parent)this.parent.children=this.parent.children.filter(x=>x!==this)}
 setAttribute(){}addEventListener(){}showModal(){this.open=true}close(){this.open=false}
 querySelectorAll(sel){let match=n=>sel[0]==='.'?n.className?.split(' ').includes(sel.slice(1)):n.tagName===sel.toUpperCase();return this.children.flatMap(n=>[...(match(n)?[n]:[]),...n.querySelectorAll(sel)])}querySelector(s){return this.querySelectorAll(s)[0]||null}
}
const document={body:new E('body'),documentElement:new E('html'),createElement:t=>new E(t),createTextNode:t=>new E('text',t)};
const ctx=vm.createContext({document,window:{},URL,Blob,Uint8Array,MutationObserver:class{observe(){}},console});
vm.runInContext(fs.readFileSync(__dirname+'/media-gallery.js','utf8'),ctx);
const m=ctx.window.WishspireMedia, parentId='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aH9sAAAAASUVORK5CYII=','base64'),payload=m.bytesToHex(png);
assert.deepEqual(Buffer.from(m.hexToBytes(payload)),png);
assert.throws(()=>m.hexToBytes('invalid'));
let trace=[];class Q{
 constructor(){this.out={data:[],error:null}}
 eq(...a){trace.push(['eq',...a]);return this}select(a){trace.push(['select',a]);return this}order(...a){trace.push(['order',...a]);return this}range(...a){trace.push(['range',...a]);return this}insert(a){trace.push(['insert',a]);this.out.data={id};return this}update(a){trace.push(['update',a]);this.out.data=null;return this}single(){return this}maybeSingle(){return this}then(a,b){return Promise.resolve(this.out).then(a,b)}
}
const api=m.createAPI({from:t=>{assert.equal(t,'campaign_media');return new Q()}});
(async()=>{
 await api('mediaList',{kind:'journal',parentId},['journal']);assert(trace.some(x=>x[0]==='eq'&&x[1]==='parent_id'&&x[2]===parentId));assert(!trace.find(x=>x[0]==='select')[1].includes('payload'));
 await assert.rejects(api('mediaGet',{kind:'archive_private',parentId,id},['journal']),/Invalid artwork location/);
 await assert.rejects(api('mediaUpload',{kind:'journal',parentId,caption:'',mime:'image/svg+xml',payload,private:false}),/Invalid upload/);
 await api('mediaUpload',{kind:'archive_private',parentId,mime:'image/png',payload,caption:'Joe',private:false});assert.equal(trace.find(x=>x[0]==='insert')[1].dm_only,true);
 await assert.rejects(api('mediaUpdate',{kind:'journal',parentId,id,revision:2,caption:'Joe',private:false,archived:true}),/changed or is no longer accessible/);
 const row={id,caption:'Joe portrait',revision:0,dm_only:true,archived:false,mime_type:'image/png'};
 let calls=[],cover;
 const host=new E('div');
 const stop=m.mount(host,{kind:'archive',parentId,canManage:true,canUpload:true,request:async(op,a)=>{calls.push([op,a]);if(op==='mediaList')return [row];if(op==='mediaGet')return {mime_type:'image/png',payload};if(op==='mediaUpdate'){row.archived=a.archived;row.revision++;return row}},onCover:c=>cover=c});
 await new Promise(setImmediate);assert(cover?.private);assert(host.textContent.includes('Joe portrait'));assert(host.textContent.includes('DM only'));assert(host.textContent.includes('Upload artwork'));assert.equal(calls[0][0],'mediaList');
 const manage=host.querySelectorAll('button').find(b=>b.textContent==='Manage');manage.onclick();let archive=host.querySelectorAll('input').filter(x=>x.type==='checkbox')[1];archive.checked=true;
 await host.querySelectorAll('button').find(b=>b.textContent==='Save artwork').onclick();await new Promise(setImmediate);assert(row.archived);assert.equal(cover,null);assert(host.textContent.includes('Archived'));stop();
 const player=new E('div');m.mount(player,{kind:'achievement',parentId,request:async(op)=>op==='mediaList'?[]:null,canManage:false,canUpload:false});await new Promise(setImmediate);assert(!player.textContent.includes('Upload artwork'));assert(player.textContent.includes('No artwork yet'));m.disposeAll();
 console.log('PASS: gallery metadata filtering, scoped requests, raster format, forced privacy, stale revision rejection, preview, archive controls and player read-only artwork.');
})().catch(e=>{console.error(e);process.exitCode=1});
