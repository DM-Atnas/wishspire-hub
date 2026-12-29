const assert=require('node:assert/strict');
require('./mini-clock.js');
const {snapshot,modePatch,saveState,create,destinations}=globalThis.WishspireMiniClock;
const anchor=Date.parse('2026-12-29T12:00:00Z');
const row=(world,tower,rate=4,running=false,mode='town')=>({revision:12,updated_at:new Date(anchor).toISOString(),clock_state:{world,tower,day:4,year:1100,rate,running,mini_location:mode}});
const snap=(r,seconds=0,failed=false)=>snapshot(r,anchor+seconds*1000,anchor+seconds*1000,failed);
const H=3600,M=60;
assert.equal(snap(row(18*H,19*H)).time,'6:00 PM');
assert.equal(snap(row(18*H,19*H)).status,'Nightfall in 2h · Paused');
for(const rate of [1,2,3,4]){
 assert.equal(snap(row(18*H,18*H,rate,true,'town'),M).time,'6:01 PM');
 assert.equal(snap(row(18*H,18*H,rate,true,'tower'),M).time,'6:0'+rate+' PM');
}
assert.equal(snap(row(19*H,0)).phase,'sunset');
assert.match(snap(row(19*H,0)).status,/Sunset · Nightfall in 1h/);
assert.equal(snap(row(20*H,0)).phase,'night');
assert.match(snap(row(20*H,0)).status,/Dawn in 10h/);
assert.equal(snap(row(0,0)).time,'12:00 AM');
assert.match(snap(row(5*H+59*M,0)).status,/Dawn in 1m/);
assert.equal(snap(row(6*H,0)).phase,'day');
assert.equal(snap(row(25*H,0)).time,'1:00 AM');
assert.equal(snap(row(0,-M,4,false,'tower')).time,'11:59 PM');
assert.equal(snapshot(null,anchor,anchor).time,'—:—');
const live=row(18*H,18*H,4,true,'tower');
let stale=snapshot(live,anchor+60*1000,anchor+1000);
assert.equal(stale.phase,'unknown');assert.equal(stale.status,'Sync interrupted');assert.equal(stale.time,'6:00 PM');
assert.equal(snap(live,1,true).ready,false);
const legacy={...live,clock_state:{...live.clock_state}};delete legacy.clock_state.mini_location;
assert.equal(snap(legacy).mode,'town');
const patch=modePatch(live,'town');
assert.equal(patch.revision,13);assert.equal(patch.clock_state.mini_location,'town');
assert.equal(patch.clock_state.world,live.clock_state.world);assert.equal(patch.clock_state.tower,live.clock_state.tower);
assert.ok(!('updated_at' in patch));assert.equal(live.clock_state.mini_location,'tower');
const saved=saveState({...live.clock_state,mini_location:'town',unknown:'invalid'},live);
assert.equal(saved.mini_location,'tower');assert.ok(!('unknown' in saved));
assert.ok(!('mini_location' in saveState(live.clock_state,legacy)));
assert.throws(()=>modePatch(live,'other'));
// DOM mock: seven click routes plus the full Clock's read-only display.
class Element{constructor(tag){this.tag=tag;this.children=[];this.dataset={};}append(...args){this.children.push(...args)}setAttribute(k,v){this[k]=v}click(){this.clicked=(this.clicked||0)+1}}
const els=new Map();
for(const [selector,target] of destinations){
 const banner=new Element('header');
 if(target!=='report'){
  banner.context=new Element('div');banner.append(banner.context);
  banner.querySelector=sel=>sel==='.wish-header-context'?banner.context:null;
 }
 els.set(selector,banner);if(target&&target!=='report')els.set(target,new Element('button'));
}
const doc={createElement:tag=>new Element(tag),querySelector:s=>els.get(s)};
let report=0,change;
const ui=create({document:doc,openFromReport:()=>report++,onLocation:v=>change=v});
assert.equal(ui.entries.length,8);
for(const [i,[selector,target]] of destinations.entries()){
 const banner=els.get(selector);
 assert.ok((banner.context||banner).children.includes(ui.entries[i].box),'Header clock stays within the context region');
}
assert.ok(els.get('#clockPanel .wish-nav-banner').context.children.includes(ui.control));
ui.render({row:live,member:null,now:anchor,lastSync:anchor});
assert.ok(ui.entries.every(e=>e.box.hidden));assert.equal(ui.control.hidden,true);
ui.render({row:live,member:{role:'player'},now:anchor,lastSync:anchor});
assert.ok(ui.entries.every(e=>!e.box.hidden&&e.time.textContent==='Tower · 6:00 PM'));
assert.equal(ui.control.hidden,true);
ui.render({row:live,member:{role:'dm'},now:anchor,lastSync:anchor});
assert.equal(ui.control.hidden,false);assert.equal(ui.select.disabled,false);assert.equal(ui.select.value,'tower');
ui.select.value='town';ui.select.onchange();assert.equal(change,'town');
for(let i=0;i<destinations.length;i++){
 const target=destinations[i][1],e=ui.entries[i];
 if(target){e.box.onclick();if(target!=='report')assert.equal(els.get(target).clicked,1)}
 else assert.equal(e.box.tag,'div');
}
assert.equal(report,1);
ui.render({row:live,member:{role:'dm'},now:anchor,lastSync:anchor,busy:true});
assert.equal(ui.select.disabled,true);
console.log('PASS: header time, multiplier, sunset, nightfall, dawn, stale data, legacy fallback, non-destructive location patch, save preservation, all 8 headers, DM selector and guarded navigation');
