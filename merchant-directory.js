/* Wishspire merchant reference guide. No purchases, wallets or stock accounting. */
(function(root){
'use strict';
const CATEGORIES=['Adventuring gear','Weapons','Armor','Consumables','Magical items','Food & drink','Services','Other'];
const AVAILABILITY=['Unknown','Usually stocked','Limited availability','Special order','Unavailable'];
const fields=['name','price','category','availability','notes'];
const labels={name:'Item or service',price:'Last known price',category:'Category',availability:'Availability',notes:'Notes',archived:'Removed'};
const str=v=>typeof v==='string'?v:'';
const trim=v=>str(v).trim();
const norm=v=>trim(v).toLocaleLowerCase();
const shopName=s=>str(s?.title)||'Unnamed merchant';
const location=s=>str(s?.content?.location);
const isBusiness=s=>['merchant','inn'].includes(s?.entry_type);
const shopType=s=>s?.entry_type==='inn'?'Inn / tavern':'Merchant / shop';
const visibleShops=shops=>shops.filter(s=>isBusiness(s)&&!s.dm_only&&!s.archived).sort((a,b)=>shopName(a).localeCompare(shopName(b)));
function itemData(raw){
 const item={name:trim(raw.name),price:trim(raw.price),category:raw.category||'Other',availability:raw.availability||'Unknown',notes:trim(raw.notes)};
 if(!item.name||item.name.length>180)throw Error('Enter an item or service name (1–180 characters).');
 if(item.price.length>120)throw Error('Price must be 120 characters or fewer.');
 if(item.notes.length>6000)throw Error('Notes must be 6,000 characters or fewer.');
 if(!CATEGORIES.includes(item.category)||!AVAILABILITY.includes(item.availability))throw Error('Choose a valid category and availability.');
 return item;
}
function parseBulk(text,category='Other',availability='Unknown'){
 const lines=String(text||'').split(/\r?\n/).filter(x=>x.trim());
 if(!lines.length)throw Error('Enter at least one item.');
 if(lines.length>100)throw Error('Add up to 100 items at a time.');
 const names=new Set();
 return lines.map((line,i)=>{
  const [name,price,...notes]=line.split('|');
  let item;
  try{item=itemData({name,price,notes:notes.join('|'),category,availability})}catch(e){throw Error('Line '+(i+1)+': '+e.message)}
  if(names.has(norm(item.name)))throw Error('Duplicate item on line '+(i+1)+': '+item.name);
  names.add(norm(item.name));return item;
 });
}
function matches(text,query){return norm(query).split(/\s+/).every(part=>norm(text).includes(part))}
function filterItems(items,shops,opts={}){
 const map=new Map(visibleShops(shops).map(s=>[s.id,s]));
 return items.filter(i=>{
  const s=map.get(i.merchant_id);return s&&!i.archived&&(!opts.category||i.category===opts.category)&&(!opts.availability||i.availability===opts.availability)&&(!opts.location||location(s)===opts.location)&&matches([i.name,i.price,i.notes,i.category,i.availability,shopName(s),shopType(s),location(s)].join(' '),opts.query);
 }).sort((a,b)=>a.name.localeCompare(b.name)||shopName(map.get(a.merchant_id)).localeCompare(shopName(map.get(b.merchant_id))));
}
function previousData(s){return {...itemData(s),archived:!!s.archived}}
function create({client,readRows,result,getMember,canEdit,canLeave,isDirty,isBusy,setDirty,setBusy,reportMembers,openMerchant,onCreated,returnDirectory,confirm:ask=root.confirm?.bind(root)}){
 const el=(tag,cls,text)=>{let n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n};
 const button=(text,fn,cls)=>{let b=el('button',cls,text);b.type='button';b.onclick=fn;return b};
 const muted=t=>el('p','merchant-muted',t);
 const label=(name,input)=>{const l=el('label','merchant-field',name);l.append(input);return l};
 const input=(placeholder,value='',max=120,type='text')=>{let n=el('input');n.type=type;n.placeholder=placeholder;n.value=value;n.maxLength=max;n.setAttribute('aria-label',placeholder);return n};
 const select=(items,value,empty=null)=>{let n=el('select');if(empty!==null){let o=el('option','',empty);o.value='';n.append(o)}for(let v of items){let o=el('option','',v);o.value=v;n.append(o)}n.value=value;return n};
 const area=(placeholder,value='',max=6000)=>{let n=el('textarea');n.placeholder=placeholder;n.value=value;n.maxLength=max;n.rows=4;n.setAttribute('aria-label',placeholder);return n};
 const dm=()=>getMember()?.role==='dm';
 const date=v=>v?new Date(v).toLocaleString():'Unknown';
 const notice=(host,text)=>host.textContent=text;
 let activeCancel=null;
 function discardEditor(){if(activeCancel){const cancel=activeCancel;activeCancel=null;cancel()}}
 function reset(){discardEditor()}
 function canStart(alive){return alive()&&!isBusy()&&!isDirty()}
 async function loadItems(config){return readRows('merchant_inventory',config,['id'])}
 async function saveExisting(item,data){
  const row=await result(client.from('merchant_inventory').update(data).eq('id',item.id).eq('revision',item.revision).select('*').maybeSingle());
  if(!row)throw Error('This item was changed elsewhere or is no longer editable. Your changes were not overwritten. Copy any unsaved text and refresh.');
  return row;
 }
 function directory(host,allShops,alive){
  let shops=visibleShops(allShops),items=[],loaded=false;
  const map=new Map(shops.map(s=>[s.id,s]));
  const head=el('div','merchant-directory-head'),heading=el('div');heading.append(el('h2','','Merchant directory'),muted('Search the party’s last known items, services, prices and locations.'));
  const addBusiness=button('+ New merchant / inn',()=>businessForm(),'merchant-primary');head.append(heading,addBusiness);host.replaceChildren(head);
  const controls=el('div','merchant-filters'),q=input('Search items, merchants or notes…','','200','search'),cat=select(CATEGORIES,'','All categories'),av=select(AVAILABILITY,'','All availability'),loc=select([...new Set(shops.map(location).filter(Boolean))].sort(),'','All locations');
  controls.append(label('Search',q),label('Category',cat),label('Availability',av),label('Location',loc));
  const msg=el('p','merchant-muted','Loading inventories…'),list=el('div','merchant-results'),stores=el('div','merchant-stores'),creator=el('div','merchant-new-business');
  msg.setAttribute('role','status');host.append(creator,controls,msg,list,stores);
  function businessForm(){
   if(!canStart(alive)||!canLeave())return;
   setDirty(true);addBusiness.hidden=true;controls.hidden=true;msg.hidden=true;list.hidden=true;stores.hidden=true;
   const f=el('form','merchant-item-form merchant-business-form'),formMsg=el('p','merchant-form-message');formMsg.setAttribute('role','status');
   f.append(el('h3','','New merchant or inn'),muted('Record the business first. Add items, lodging or services after saving.'));
   const name=input('Business name','',180),type=select(['Merchant / shop','Inn / tavern'],'Merchant / shop'),loc=input('Location (optional)','',180),summary=input('Short summary (optional)','',300),desc=area('Description or notes (optional)','',6000);
   name.required=true;
   let top=el('div','merchant-form-grid');top.append(label('Business name *',name),label('Business type',type));f.append(top,label('Location',loc),label('Short summary',summary),label('Description / notes',desc));
   const actions=el('div','merchant-actions'),save=el('button','merchant-primary','Create business'),cancel=button('Cancel',()=>{if(!isBusy())finish()});
   save.type='submit';actions.append(save,cancel);f.append(formMsg,actions);creator.replaceChildren(f);
   function finish(){activeCancel=null;creator.replaceChildren();addBusiness.hidden=false;controls.hidden=false;msg.hidden=false;list.hidden=false;stores.hidden=false;setDirty(false)}
   activeCancel=finish;name.focus();
   f.onsubmit=async ev=>{
    ev.preventDefault();if(!alive()||isBusy())return;
    if(!trim(name.value)){notice(formMsg,'Enter a business name.');return}
    if(trim(name.value).length>180){notice(formMsg,'Business name must be 180 characters or fewer.');return}
    const entry_type=type.value==='Inn / tavern'?'inn':'merchant';
    const content={location:trim(loc.value),summary:trim(summary.value),description:trim(desc.value)};
    setBusy(true);save.disabled=true;cancel.disabled=true;notice(formMsg,'Saving…');
    try{
     const saved=await result(client.from('directory_entries').insert({title:trim(name.value),entry_type,party_editable:true,content}).select('id').single());
     if(!saved?.id)throw Error('The business could not be saved.');
     if(!alive())return;
     setBusy(false);finish();onCreated(saved.id);
    }catch(e){if(alive()){setBusy(false);save.disabled=false;cancel.disabled=false;notice(formMsg,e.message+' Your unsaved text is still here.')}}
   };
  }
  function render(){
   if(!alive())return;
   let opts={query:q.value,category:cat.value,availability:av.value,location:loc.value};
   const found=filterItems(items,shops,opts);
   list.replaceChildren();stores.replaceChildren();
   if(loaded)notice(msg,found.length+' item'+(found.length===1?'':'s')+' · '+shops.length+' known business'+(shops.length===1?'':'es'));
   for(let i of found){
    let s=map.get(i.merchant_id),row=el('article','merchant-search-row'),main=el('div'),price=el('div','merchant-price');
    main.append(el('h3','',i.name),button(shopName(s)+(location(s)?' · '+location(s):''),()=>{if(alive()&&canLeave())openMerchant(s.id)},'merchant-shop-link'),el('div','merchant-item-meta',i.category+' · '+i.availability));
    if(i.notes)main.append(el('p','merchant-item-notes',i.notes));
    price.append(el('small','','Last known price'),el('strong','',i.price||'Not recorded'));
    row.append(main,price);list.append(row);
   }
   if(loaded&&!found.length)list.append(muted(q.value||cat.value||av.value||loc.value?'No matching inventory. Try a different search or filter.':'No structured inventory recorded yet. Open a merchant to add discovered items.'));
   const known=shops.filter(s=>(!opts.location||location(s)===opts.location)&&(!opts.query||matches([shopName(s),shopType(s),location(s),s.content?.summary,s.content?.description,s.content?.inventory,s.content?.price_notes].join(' '),opts.query)||found.some(i=>i.merchant_id===s.id)));
   if(known.length){
    stores.append(el('h3','','Known merchants & inns'));const cards=el('div','merchant-shop-grid');
    for(let s of known){
     let card=el('article','merchant-shop-card'),count=items.filter(i=>i.merchant_id===s.id&&!i.archived).length;
     card.append(el('h4','',shopName(s)),el('small','merchant-item-meta',shopType(s)),muted(location(s)||'Location not recorded'));
     if(s.content?.summary)card.append(el('p','merchant-item-notes',str(s.content.summary)));
     card.append(el('small','',count+' recorded item'+(count===1?'':'s')+(s.content?.inventory?' · Inventory notes available':'')),button(s.entry_type==='inn'?'Open inn':'Open merchant',()=>{if(alive()&&canLeave())openMerchant(s.id)}));cards.append(card);
    }stores.append(cards);
   }else if(!shops.length)stores.append(muted('No stores or inns have been added to the Archive yet.'));
  }
  q.oninput=render;cat.onchange=render;av.onchange=render;loc.onchange=render;render();
  loadItems(q=>q.eq('archived',false)).then(r=>{if(!alive())return;items=r;loaded=true;render()}).catch(e=>{if(alive())notice(msg,'Could not load inventory: '+e.message+'. Refresh to try again.')});
 }
 function inventory(host,shop,alive){
  let rows=[],names=new Map(),showRemoved=false,seq=0;
  const title=el('div','merchant-inventory-head'),heading=el('div');
  heading.append(el('h3','','Items & services'),muted('Last known information, as recorded by the party.'));
  const tools=el('div','merchant-actions'),list=el('div','merchant-inventory-list'),editor=el('div','merchant-editor'),status=el('p','merchant-muted');
  status.setAttribute('role','status');title.append(heading,tools);host.replaceChildren(title,status,editor,list);
  if(shop.content?.inventory||shop.content?.price_notes){
   const legacy=el('details','merchant-legacy'),summary=el('summary','','Existing inventory & trade notes');legacy.append(summary);
   if(shop.content.inventory)legacy.append(el('p','merchant-item-notes',str(shop.content.inventory)));
   if(shop.content.price_notes)legacy.append(el('p','merchant-item-notes',str(shop.content.price_notes)));
   host.append(legacy);
  }
  const editable=()=>canEdit(shop);
  const message=t=>{if(alive())notice(status,t)};
  const nameFor=id=>names.get(id)|| (id===getMember()?.user_id?getMember().display_name:'Adventurer');
  const query=()=>loadItems(q=>q.eq('merchant_id',shop.id));
  async function reload(keepMessage=''){
   const n=++seq;message('Loading inventory…');
   try{
    const [r,m]=await Promise.all([query(),reportMembers().catch(()=>[])]);
    if(!alive()||n!==seq)return;
    rows=r.sort((a,b)=>a.name.localeCompare(b.name));names=new Map(m.map(x=>[x.user_id,x.display_name]));
    message(keepMessage);renderList();
   }catch(e){if(alive()&&n===seq)message('Could not load inventory: '+e.message)}
  }
  if(editable())tools.append(button('+ Add item',()=>form(null,false),'merchant-primary'),button('Bulk add',()=>form(null,true)));
  if(dm()){
   const checkbox=el('input');checkbox.type='checkbox';checkbox.onchange=()=>{if(!canStart(alive)){checkbox.checked=showRemoved;return;}showRemoved=checkbox.checked;renderList()};
   const wrap=el('label','merchant-toggle');wrap.append(checkbox,document.createTextNode(' Show removed'));tools.append(wrap);
  }
  tools.append(button('Refresh',()=>{if(alive()&&canLeave())reload()}));if(returnDirectory)tools.append(button('Back to directory',()=>{if(alive()&&canLeave())returnDirectory()}));
  function finishEditor(){activeCancel=null;editor.replaceChildren();list.hidden=false;tools.hidden=false;setDirty(false)}
  async function mutate(item,patch,description){
   if(!canStart(alive)||!editable())return;
   if(!dm()||!ask?.(description+'? Previous information will remain in history.'))return;
   setBusy(true);message('Saving…');
   let saved=false;
   try{await saveExisting(item,patch);saved=true}catch(e){message(e.message)}
   finally{if(alive())setBusy(false)}
   if(saved&&alive())await reload('Saved.');
  }
  function form(item,bulk){
   if(!canStart(alive)||!editable()){message('Finish the current edit before starting another.');return}
   setDirty(true);list.hidden=true;tools.hidden=true;
   const f=el('form','merchant-item-form'),formMsg=el('p','merchant-form-message');formMsg.setAttribute('role','status');
   f.append(el('h4','',bulk?'Add several items':item?'Edit item':'Add item or service'));
   const name=bulk?null:input('Item or service name',item?.name||'',180),price=bulk?null:input('Price, e.g. 10 gp',item?.price||'',120);
   const category=select(CATEGORIES,item?.category||'Other'),availability=select(AVAILABILITY,item?.availability||'Unknown');
   const notes=bulk?area('One item per line', '',30000):area('Additional notes (optional)',item?.notes||'');
   if(bulk){
    f.append(muted('One item per line. Optional format: name | price | notes. Category and availability apply to the whole batch.'),label('Items',notes));
    notes.rows=7;
   }else{
    name.required=true;f.append(label('Item or service *',name),label('Last known price (optional)',price));
   }
   const selectors=el('div','merchant-form-grid');selectors.append(label('Category',category),label('Availability',availability));f.append(selectors);
   if(!bulk)f.append(label('Notes',notes));
   const actions=el('div','merchant-actions'),save=el('button','merchant-primary',bulk?'Add items':item?'Save changes':'Add item'),cancel=button('Cancel',()=>{if(!isBusy())finishEditor()});save.type='submit';actions.append(save,cancel);f.append(formMsg,actions);editor.replaceChildren(f);
   activeCancel=finishEditor;
   (name||notes).focus();
   f.onsubmit=async ev=>{
    ev.preventDefault();if(!alive()||isBusy())return;
    let data;
    try{
     data=bulk?parseBulk(notes.value,category.value,availability.value):[itemData({name:name.value,price:price.value,category:category.value,availability:availability.value,notes:notes.value})];
     let existing=new Set(rows.filter(r=>!r.archived&&r.id!==item?.id).map(r=>norm(r.name)));
     let duplicate=data.find(v=>existing.has(norm(v.name)));if(duplicate)throw Error(duplicate.name+' is already listed. Edit the existing item instead.');
    }catch(e){notice(formMsg,e.message);return}
    setBusy(true);save.disabled=true;cancel.disabled=true;notice(formMsg,'Saving…');
    try{
     if(item)await saveExisting(item,data[0]);
     else await result(client.from('merchant_inventory').insert(data.map(x=>({merchant_id:shop.id,...x}))));
     if(!alive())return;
     setBusy(false);finishEditor();await reload(bulk?data.length+' items added.':'Saved.');
    }catch(e){if(alive()){setBusy(false);save.disabled=false;cancel.disabled=false;notice(formMsg,e.message+' Your unsaved text is still here.')}}
   };
  }
  async function history(item,host){
   if(!dm()||!alive())return;
   if(host.childElementCount){host.replaceChildren();return}
   host.append(muted('Loading history…'));
   try{
    let historyRows=await readRows('merchant_inventory_history',q=>q.eq('item_id',item.id),['id']);
    if(!alive()||!dm()||!host.isConnected)return;
    host.replaceChildren(el('h4','','Revision history'));
    const sorted=historyRows.sort((a,b)=>Number(b.previous_revision)-Number(a.previous_revision));
    if(!sorted.length)host.append(muted('No previous edits yet.'));
    for(let [idx,h] of sorted.entries()){
     const snap=h.snapshot||{},after=idx===0?item:sorted[idx-1].snapshot,box=el('details','merchant-history-event');
     box.append(el('summary','',nameFor(h.changed_by)+' · '+date(h.changed_at)+' · rev '+h.previous_revision));
     const diff=el('div','merchant-diff');let changed=0;
     for(let k of [...fields,'archived'])if((snap[k]??'')!==(after[k]??'')){
      changed++;const line=el('div','merchant-difference');line.append(el('b','',labels[k]),el('span','','Before: '+(String(snap[k]??'')||'—')),el('span','','After: '+(String(after[k]??'')||'—')));diff.append(line);
     }
     if(!changed)diff.append(muted('No field differences.'));box.append(diff);
     if(editable())box.append(button('Restore this version',()=>{if(dm()&&alive()){try{mutate(item,previousData(snap),'Restore the values before revision '+(Number(h.previous_revision)+1))}catch(e){message(e.message)}}}));host.append(box);
    }
   }catch(e){if(alive())host.replaceChildren(muted('Could not load history: '+e.message))}
  }
  function renderList(){
   if(!alive())return;list.replaceChildren();
   const displayed=rows.filter(r=>!r.archived||(dm()&&showRemoved));
   if(!displayed.length)list.append(muted('No inventory items recorded yet.'));
   for(let item of displayed){
    const card=el('article','merchant-inventory-card'+(item.archived?' merchant-removed':'')),line=el('div','merchant-card-top'),info=el('div'),cost=el('div','merchant-price');
    info.append(el('h4','',item.name),el('small','merchant-item-meta',item.category+' · '+item.availability+(item.archived?' · Removed':'')));
    cost.append(el('small','','Last known price'),el('strong','',item.price||'Not recorded'));line.append(info,cost);card.append(line);
    if(item.notes)card.append(el('p','merchant-item-notes',item.notes));
    card.append(el('small','merchant-updated','Updated by '+nameFor(item.updated_by)+' · '+date(item.updated_at)));
    const actions=el('div','merchant-actions'),historyHost=el('div','merchant-history');
    if(editable()&&!item.archived)actions.append(button('Edit',()=>form(item,false)));
    if(dm()){
     if(editable())actions.append(button(item.archived?'Restore item':'Remove item',()=>mutate(item,{archived:!item.archived},(item.archived?'Restore ':'Remove ')+item.name)));actions.append(button('History',()=>history(item,historyHost)));
    }
    if(actions.childElementCount)card.append(actions);card.append(historyHost);list.append(card);
   }
  }
  reload();
 }
 return {directory,inventory,discardEditor,reset,hasEditor:()=>!!activeCancel};
}
root.WishspireMerchants={create,isBusiness,itemData,parseBulk,filterItems,visibleShops,previousData,CATEGORIES,AVAILABILITY};
})(typeof window==='undefined'?globalThis:window);
