/* Shared header clock: display only, using the Hub's existing campaign clock poll. */
(function(root){
'use strict';
const DAY=86400, SUNSET=19*3600, NIGHT=20*3600, DAWN=6*3600, STALE=10000;
const location=row=>row?.clock_state?.mini_location==='tower'?'tower':'town';
function duration(seconds){
 const minutes=Math.max(0,Math.ceil(seconds/60)),h=Math.floor(minutes/60),m=minutes%60;
 return h?(h+'h'+(m?' '+m+'m':'')):(m+'m');
}
function snapshot(row,now,lastSync,failed=false){
 const s=row?.clock_state,mode=location(row),name=mode==='tower'?'Tower':'Town';
 const unknown={mode,name,time:'—:—',phase:'unknown',icon:'◷',status:'Synchronizing…',ready:false};
 if(!s||!Number.isFinite(mode==='tower'?s.tower:s.world))return {...unknown,status:failed?'Sync interrupted':'Synchronizing…'};
 const anchor=Date.parse(row.updated_at);
 if(s.running&&(!Number.isFinite(anchor)||(mode==='tower'&&![1,2,3,4].includes(s.rate))))return {...unknown,status:'Clock unavailable'};
 const stale=failed||!lastSync||now-lastSync>STALE;
 const at=stale?(lastSync||now):now;
 const elapsed=s.running?Math.max(0,(at-anchor)/1000)*(mode==='tower'?s.rate:1):0;
 const total=(mode==='tower'?s.tower:s.world)+elapsed,t=((total%DAY)+DAY)%DAY;
 const hh=Math.floor(t/3600),mm=Math.floor(t/60)%60;
 const time=(hh%12||12)+':'+String(mm).padStart(2,'0')+(hh<12?' AM':' PM');
 if(stale)return {...unknown,time,status:'Sync interrupted'};
 const phase=(t<DAWN||t>=NIGHT)?'night':(t>=SUNSET?'sunset':'day');
 const status=phase==='night'?'Nightfall · Dawn in '+duration(t<DAWN?DAWN-t:DAY+DAWN-t):
 (phase==='sunset'?'Sunset · ':'')+'Nightfall in '+duration(NIGHT-t);
 return {mode,name,time,phase,icon:phase==='night'?'☾':phase==='sunset'?'◒':'☀',status:status+(s.running?'':' · Paused'),ready:true};
}
function modePatch(row,mode){
 if(!row||!row.clock_state||!['town','tower'].includes(mode))throw Error('Invalid header clock location');
 // Intentionally preserve updated_at: a display preference must never reset the running clock.
 return {clock_state:{...row.clock_state,mini_location:mode},revision:row.revision+1};
}
function saveState(s,row){
 const out={tower:s.tower,world:s.world,day:s.day,year:s.year,rate:s.rate,running:s.running};
 if(['town','tower'].includes(row?.clock_state?.mini_location))out.mini_location=location(row);
 return out;
}
const destinations=[
 ['body > header', '#openClock'],
 ['#directoryPanel .dir-banner','#dirClockNav'],
 ['#atlasPanel .dir-banner','#atlasClockNav'],
 ['#adventurerPanel .wish-nav-banner','#adventurerPanel [data-adv-destination="openClock"]'],
 ['#clockPanel .wish-nav-banner',null],
 ['#journalPanel .wish-nav-banner','#journalPanel [data-wish-destination="openClock"]'],
 ['#hallPanel .wish-nav-banner','#hallPanel [data-wish-destination="openClock"]'],
 ['#reportPanel .clock-nav','report']
];
function create({document,openFromReport,onLocation}){
 const entries=[];
 const context=banner=>banner?.querySelector?.('.wish-header-context')||banner;
 function make(tag,cls,text){
  const el=document.createElement(tag);el.className=cls;if(text!==undefined)el.textContent=text;return el;
 }
 for(const [selector,target] of destinations){
  const banner=document.querySelector(selector);if(!banner)continue;
  const route=target==='report'?openFromReport:target?()=>document.querySelector(target)?.click():null;
  const box=make(route?'button':'div','wish-mini-clock');box.hidden=true;
  if(route){box.type='button';box.onclick=route;box.title='Open the full clock';}
  const icon=make('span','wish-mini-icon');icon.setAttribute('aria-hidden','true');
  const readout=make('span','wish-mini-readout');
  const time=make('span','wish-mini-time'),status=make('span','wish-mini-status');
  readout.append(time,status);box.append(icon,readout);context(banner).append(box);
  entries.push({box,icon,time,status,route});
 }
 const control=make('label','wish-mini-control','Header clock');
 control.hidden=true;
 const select=make('select','wish-mini-select');select.setAttribute('aria-label','Header clock location');
 for(const [value,label] of [['town','Town'],['tower','Tower']]){const option=make('option','',label);option.value=value;select.append(option);}
 select.onchange=()=>onLocation(select.value);
 control.append(select);context(document.querySelector('#clockPanel .wish-nav-banner'))?.append(control);
 function render({row,member,now=Date.now(),lastSync,failed,busy}){
  const state=snapshot(row,now,lastSync,failed);
  for(const {box,icon,time,status,route} of entries){
   box.hidden=!member;
   if(!member)continue;
   box.dataset.phase=state.phase;
   icon.textContent=state.icon;
   time.textContent=state.name+' · '+state.time;
   status.textContent=state.status;
   if(route)box.setAttribute('aria-label',state.name+' '+state.time+', '+state.status+'. Open full clock');
  }
  control.hidden=member?.role!=='dm';
  select.value=state.mode;select.disabled=!state.ready||!!busy;
  return state;
 }
 return {render,entries,control,select};
}
root.WishspireMiniClock={snapshot,location,modePatch,saveState,create,destinations};
})(typeof window!=='undefined'?window:globalThis);
