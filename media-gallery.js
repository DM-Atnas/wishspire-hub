/* Wishspire v0.9.1 — protected raster artwork. No public URLs or permanent client cache. */
(function(root){
'use strict';
const LIMIT=524288, KINDS=['archive','archive_private','atlas','atlas_private','journal','achievement','record','idea_private'], MIMES=['image/jpeg','image/png','image/webp'];
const PRIVATE=['archive_private','atlas_private','idea_private'];
const META='id,parent_kind,parent_id,caption,mime_type,byte_size,dm_only,archived,is_main,created_by,created_at,updated_at,revision';
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);
const checked=(v,msg)=>{if(!v)throw Error(msg)};
const bytesToHex=b=>'\\x'+Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
function hexToBytes(h){checked(typeof h==='string'&&h.startsWith('\\x')&&h.length>=26&&h.length<=LIMIT*2+2&&/^(?:[a-f0-9]{2})+$/i.test(h.slice(2)),'Invalid image data.');let b=new Uint8Array((h.length-2)/2);for(let i=0;i<b.length;i++)b[i]=parseInt(h.slice(2+i*2,4+i*2),16);return b}
function createAPI(client){
 return async function request(op,a={},allowed=KINDS){
  checked(a&&allowed.includes(a.kind)&&KINDS.includes(a.kind)&&uuid(a.parentId),'Invalid artwork location.');
  let table=()=>client.from('campaign_media'),scope=q=>q.eq('parent_kind',a.kind).eq('parent_id',a.parentId);
  let result=async(q)=>{let {data,error}=await q;if(error)throw Error(error.message||'Artwork request failed.');return data};
  if(op==='mediaList'){let start=Number(a.start||0);checked(Number.isInteger(start)&&start>=0&&start<100000,'Invalid page.');return result(scope(table().select(META)).order('archived',{ascending:true}).order('is_main',{ascending:false}).order('dm_only',{ascending:true}).order('created_at',{ascending:false}).order('id').range(start,start+7))}
  if(op==='mediaGet'){checked(uuid(a.id),'Invalid artwork.');return result(scope(table().select('id,mime_type,payload')).eq('id',a.id).single())}
  if(op==='mediaUpload'){checked(MIMES.includes(a.mime)&&typeof a.caption==='string'&&a.caption.length<=160&&typeof a.private==='boolean','Invalid upload.');hexToBytes(a.payload);return result(table().insert({parent_kind:a.kind,parent_id:a.parentId,caption:a.caption,mime_type:a.mime,payload:a.payload,dm_only:PRIVATE.includes(a.kind)||a.private}).select(META).single())}
  if(op==='mediaUpdate'){checked(uuid(a.id)&&Number.isSafeInteger(a.revision)&&a.revision>=0&&typeof a.caption==='string'&&a.caption.length<=160&&typeof a.private==='boolean'&&typeof a.archived==='boolean','Invalid artwork change.');let updated=await result(scope(table().update({caption:a.caption,dm_only:PRIVATE.includes(a.kind)||a.private,archived:a.archived})).eq('id',a.id).eq('revision',a.revision).select(META).maybeSingle());checked(updated,'Artwork changed or is no longer accessible. Refresh the gallery.');return updated}
  if(op==='mediaSetMain'){checked(uuid(a.id)&&Number.isSafeInteger(a.revision)&&a.revision>=0&&typeof a.main==='boolean','Invalid main picture selection.');return result(client.rpc('media_set_main',{p_kind:a.kind,p_parent:a.parentId,p_id:a.id,p_expected:a.revision,p_main:a.main}))}
  throw Error('Unknown artwork operation.');
 }
}
const canvasBlob=(canvas,type,quality)=>new Promise(resolve=>canvas.toBlob(resolve,type,quality));
async function compress(file){
 checked(file&&MIMES.includes(file.type),'Choose a JPEG, PNG or WebP image.');
 checked(file.size>0&&file.size<=20*1024*1024,'Choose an image smaller than 20 MB.');
 let url=URL.createObjectURL(file),img=new Image();
 try{img.src=url;await img.decode();checked(img.naturalWidth>0&&img.naturalHeight>0&&img.naturalWidth*img.naturalHeight<=40000000,'Image dimensions are too large.');
  let edge=Math.min(1600,Math.max(img.naturalWidth,img.naturalHeight)),canvas=document.createElement('canvas');
  for(;edge>=320||edge===Math.max(img.naturalWidth,img.naturalHeight);edge=Math.floor(edge*.78)){
   let scale=Math.min(1,edge/Math.max(img.naturalWidth,img.naturalHeight));canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
   let ctx=canvas.getContext('2d',{alpha:false});ctx.fillStyle='#ffffff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
   for(let q of [.86,.72,.58,.42]){let blob=await canvasBlob(canvas,'image/webp',q);if(!blob||blob.type!=='image/webp')blob=await canvasBlob(canvas,'image/jpeg',q);if(blob&&MIMES.includes(blob.type)&&blob.size<=LIMIT)return {mime:blob.type,payload:bytesToHex(new Uint8Array(await blob.arrayBuffer())),size:blob.size}}
   if(edge<320)break;
  }
  throw Error('Image could not be compressed below 512 KiB. Try a smaller image.');
 }finally{URL.revokeObjectURL(url)}
}
const el=(tag,text,cls)=>{let x=document.createElement(tag);if(text!==undefined)x.textContent=text;if(cls)x.className=cls;return x};
const btn=(t,fn)=>{let b=el('button',t);b.type='button';b.onclick=fn;return b};
const box=(label,child)=>{let l=el('label',undefined,'wm-label');l.append(child,document.createTextNode(label));return l};
const registry=new Map();
let observer;
function mount(host,o){
 if(registry.has(host))registry.get(host)();
 let dead=false,version=0,urls=new Set(),viewer=null,offset=0,busy=false,uploadDirty=()=>false;const manageDrafts=new Set();
 let live=()=>!dead&&host.isConnected&&(!o.alive||o.alive());
 let revoke=()=>{for(let u of urls)URL.revokeObjectURL(u);urls.clear();if(viewer){viewer.remove();viewer=null}};
 let dispose=()=>{if(dead)return;dead=true;version++;revoke();registry.delete(host);if(o.onCover)o.onCover(null)};
 dispose.state=()=>live()?{busy,dirty:uploadDirty()||[...manageDrafts].some(check=>check())}:{busy:false,dirty:false};registry.set(host,dispose);
 if(!observer){observer=new MutationObserver(()=>{for(let [h,stop] of registry)if(!h.isConnected)stop()});observer.observe(document.documentElement,{childList:true,subtree:true})}
 host.classList.add('wm-gallery');host.replaceChildren();
 const ident={kind:o.kind,parentId:o.parentId},call=(op,a={})=>o.request(op,{...ident,...a});
 const heading=el('div',undefined,'wm-heading'),title=el('h3',o.title||'Artwork'),status=el('p','','wm-status'),images=el('div',undefined,'wm-grid'),controls=el('div',undefined,'wm-actions'),form=el('div',undefined,'wm-upload');
 status.setAttribute('role','status');heading.append(title,btn('Refresh',()=>load()));host.append(heading,status,images,controls);
 function report(t){if(live())status.textContent=t}
 function view(url,caption){if(!live())return;if(viewer)viewer.remove();const dialog=el('dialog',undefined,'wm-viewer');viewer=dialog;dialog.setAttribute('aria-label',caption||'Campaign artwork');let close=btn('Close',()=>dialog.close());close.className='wm-viewer-close';let stage=el('div',undefined,'wm-viewer-stage'),img=el('img');img.src=url;img.alt=caption||'Campaign artwork';stage.append(img);dialog.append(close,stage);if(caption)dialog.append(el('p',caption,'wm-viewer-caption'));dialog.addEventListener('close',()=>{dialog.remove();if(viewer===dialog)viewer=null});document.body.append(dialog);dialog.showModal();}
 async function load(){
  if(!live()||busy)return;let v=++version;revoke();if(o.onCover)o.onCover(null);images.replaceChildren();controls.replaceChildren();manageDrafts.clear();report('Loading artwork…');
  try{let [rows,firstPage]=offset?await Promise.all([call('mediaList',{start:offset}),call('mediaList',{start:0})]):[await call('mediaList',{start:0}),null];if(!live()||v!==version)return;
   if(offset&&!rows.length){offset=Math.max(0,offset-8);return load()}
   report(rows.length?'':'No artwork yet.');
   if(offset)controls.append(btn('Previous',()=>{offset=Math.max(0,offset-8);load()}));
   if(rows.length===8)controls.append(btn('Next',()=>{offset+=8;load()}));
   let candidates=firstPage||rows,cover=candidates.find(r=>r.is_main&&!r.archived)||candidates.find(r=>!r.archived&&!r.dm_only)||candidates.find(r=>!r.archived);
   if(cover&&o.onCover&&!rows.some(r=>r.id===cover.id)){(async()=>{try{let item=await call('mediaGet',{id:cover.id});if(!live()||v!==version)return;let url=imageURL(item);o.onCover({url,caption:cover.caption,private:cover.dm_only,open:()=>view(url,cover.caption)})}catch(e){if(live()&&v===version)report('Main picture unavailable — refresh.')}})()}
   for(let r of rows){
    let card=el('article',undefined,'wm-card'),imageButton=btn('Loading image…',()=>{});imageButton.disabled=true;imageButton.className='wm-image-button';
    let name=el('p',r.caption||'Untitled artwork','wm-caption');card.append(imageButton,name);
    if(r.is_main||r.dm_only||r.archived)card.append(el('span',[r.is_main?'★ Main picture':'',r.dm_only?'DM only':'',r.archived?'Archived':''].filter(Boolean).join(' · '),'wm-tag'));
    if(o.canManage&&!r.archived){let choose=btn(r.is_main?'Use automatic picture':'Set as main picture',()=>setMain(r,choose));choose.className='wm-main-choice';card.append(choose)}
    if(o.canManage){let edit=btn('Manage',()=>manage(r,card,edit));card.append(edit)}
    images.append(card);
    (async()=>{try{let item=await call('mediaGet',{id:r.id});if(!live()||v!==version)return;let url=imageURL(item);let img=el('img');img.src=url;img.alt=r.caption||'Campaign artwork';imageButton.replaceChildren(img);imageButton.disabled=false;imageButton.onclick=()=>view(url,r.caption);if(cover?.id===r.id&&o.onCover)o.onCover({url,caption:r.caption,private:r.dm_only,open:()=>view(url,r.caption)});}catch(e){if(live()&&v===version)imageButton.textContent='Image unavailable — refresh';}})();
   }
  }catch(e){report(e.message||'Artwork unavailable.')}
 }
 function imageURL(item){checked(MIMES.includes(item.mime_type),'Invalid image type.');let url=URL.createObjectURL(new Blob([hexToBytes(item.payload)],{type:item.mime_type}));urls.add(url);return url}
 async function setMain(r,b){if(busy||!live())return;busy=true;b.disabled=true;report('Saving main picture…');try{await call('mediaSetMain',{id:r.id,revision:r.revision,main:!r.is_main});if(!live())return;offset=0;busy=false;await load()}catch(e){report(e.message||'Main picture could not be saved.')}finally{busy=false;b.disabled=false}}
 function manage(r,card,b){
  if(!live()||card.querySelector('.wm-manage'))return;b.disabled=true;let panel=el('div',undefined,'wm-manage'),caption=el('input');caption.value=r.caption;caption.maxLength=160;
  let privacy=el('input');privacy.type='checkbox';privacy.checked=r.dm_only;privacy.disabled=PRIVATE.includes(o.kind);
  let archived=el('input');archived.type='checkbox';archived.checked=r.archived;const checkDraft=()=>panel.isConnected&&(caption.value!==r.caption||privacy.checked!==r.dm_only||archived.checked!==r.archived);manageDrafts.add(checkDraft);
  let save=btn('Save artwork',async()=>{if(busy||!live())return;busy=true;save.disabled=true;try{await call('mediaUpdate',{id:r.id,revision:r.revision,caption:caption.value.trim(),private:privacy.checked,archived:archived.checked});busy=false;await load()}catch(e){report(e.message);busy=false;save.disabled=false}});
  panel.append(el('label','Caption'),caption,box(PRIVATE.includes(o.kind)?'Private record — DM only':'DM only',privacy),box('Archived (retained for recovery)',archived),save,btn('Cancel',()=>{manageDrafts.delete(checkDraft);panel.remove();b.disabled=false}));card.append(panel);
 }
 if(o.canUpload){
  let file=el('input');file.type='file';file.accept=MIMES.join(',');file.setAttribute('aria-label','Choose artwork image');
  let caption=el('input');caption.placeholder='Caption (optional)';caption.maxLength=160;caption.setAttribute('aria-label','Artwork caption');
  let privacy=el('input');privacy.type='checkbox';privacy.checked=!!o.canManage;privacy.disabled=PRIVATE.includes(o.kind);
  uploadDirty=()=>!!file.files?.length||!!caption.value.trim();let upload=btn('Upload artwork',async()=>{if(!live()||busy)return;if(!file.files?.[0]){report('Choose an image first.');return}busy=true;upload.disabled=true;file.disabled=true;report('Compressing image…');try{let packed=await compress(file.files[0]);if(!live())return;report('Saving artwork…');await call('mediaUpload',{mime:packed.mime,payload:packed.payload,caption:caption.value.trim(),private:!!privacy.checked});if(!live())return;file.value='';caption.value='';offset=0;busy=false;await load()}catch(e){report(e.message||'Upload failed.')}finally{busy=false;upload.disabled=false;file.disabled=false}});
  form.append(file,caption);if(o.canManage)form.append(box(PRIVATE.includes(o.kind)?'Private record — DM only':'DM only (uncheck to share when the record is visible)',privacy));form.append(upload,el('small','JPEG, PNG or WebP · resized and compressed automatically. Artwork is saved separately from text.'));host.append(form);
 }
 load();return dispose;
}
root.WishspireMedia={createAPI,mount,compress,hexToBytes,bytesToHex,state:()=>{let busy=false,dirty=false;for(let stop of registry.values()){let state=stop.state();busy||=state.busy;dirty||=state.dirty}return {busy,dirty}},disposeAll:()=>{for(let stop of [...registry.values()])stop()}};
})(window);
