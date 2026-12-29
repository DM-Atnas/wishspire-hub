const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const read=n=>fs.readFileSync(__dirname+'/'+n,'utf8');
const index=read('index.html'),journal=read('journal.html'),hall=read('hall.html'),theme=read('wishspire-theme.css');
for(let [name,source] of [['Journal',journal],['Hall',hall]]){
 const css=source.match(/<!-- WISHSPIRE_THEME_EMBED_BEGIN -->\n<style>\n([\s\S]*?)<\/style>\n<!-- WISHSPIRE_THEME_EMBED_END -->/);
 assert(css&&css[1]===theme,name+' must contain theme, independent of file:// iframe CSS access');
 assert(!source.includes('<link rel="stylesheet" href="wishspire-theme.css'),name+' must not rely on external CSS');
 assert(source.includes('document.body.classList.toggle("wish-embedded",window.parent!==window)'));
}
// A single navigation contract for every room, including the two Directory
// views and the Adventurer profile area; display names do not change route IDs.
const order=['Hub','Clock','Journal','Atlas','Records','Adventures','Hall'];
const navs=[...index.matchAll(/<nav[^>]*aria-label="Wishspire navigation"[^>]*>([\s\S]*?)<\/nav>/g)];
assert.equal(navs.length,7);
const expectedActive=['Hub','Records','Atlas','Adventures','Clock','Journal','Hall'];
let standardIcons;
for(const [i,nav] of navs.entries()){
 const buttons=[...nav[1].matchAll(/<button([^>]*)><span[^>]*>([^<]+)<\/span><span class="wish-nav-label">([^<]+)<\/span><\/button>/g)];
 assert.deepEqual(buttons.map(b=>b[3]),order);
 const icons=buttons.map(b=>b[2]);
 if(i===0)standardIcons=icons;else assert.deepEqual(icons,standardIcons);
 assert.deepEqual(buttons.filter(b=>b[1].includes('aria-current="page"')).map(b=>b[3]),[expectedActive[i]]);
 const dest=buttons.map(b=>b[1].match(/data-(?:wish|adv)-destination="([^"]*)"/)?.[1]??b[1].match(/id="([^"]+)"/)?.[1]);
 if(i===1)assert.deepEqual(dest,['dirBack','dirClockNav','dirJournalNav','dirAtlasNav','dirArchiveNav','dirAdventurersNav','dirHallNav']);
 else if(i===2)assert.deepEqual(dest,['atlasBack','atlasClockNav','atlasJournalNav','atlasNav','atlasArchiveNav','atlasAdventurersNav','atlasHallNav']);
 else assert.deepEqual(dest,[['','dirBack','atlasBack','','closeClock','closeJournal','closeHall'][i],'openClock','openJournal','openAtlas','openDirectory','openAdventurers','openHall']);
}
assert.equal((index.match(/class="wish-header-context"/g)||[]).length,7);

assert.match(index,/grid-template-areas:"brand nav context"/);
const standard=index.match(/<style id="wish-navigation-standard">([\s\S]*?)<\/style>/)[1];
assert.match(standard,/max-width:830px/);
assert.match(standard,/gap:9px/);
assert.match(standard,/grid-area:nav;display:flex;flex-wrap:wrap;justify-content:center/);
assert.match(standard,/flex:1 1 0;min-width:max-content/);
assert.match(standard,/button:nth-child\(6\)\{flex-grow:1.4\}/);
assert.match(standard,/\.wish-nav-label\{[^}]*min-width:max-content[^}]*white-space:nowrap[^}]*overflow-wrap:normal/);
assert.match(standard,/@media\(max-width:870px\)\{[\s\S]*?flex:0 0 calc\(\(100% - 15px\)\/4\)/);
assert.match(standard,/@media\(max-width:480px\)\{[\s\S]*?flex:0 0 calc\(\(100% - 10px\)\/3\)/);
assert.equal((index.match(/class="wish-nav-label"/g)||[]).length,49);
assert.match(index,/grid-template-areas:"brand context" "nav nav"/);
const tiles=[...index.matchAll(/<button class="tile" id="([^"]+)"/g)].map(b=>b[1]);
assert.deepEqual(tiles,['openClock','openJournal','openAtlas','openDirectory','openAdventurers','openHall','openReport','openIdeas']);
assert.match(index,/<b>Adventurer Records<\/b>/);
assert.match(index,/<b>Adventures<\/b>/);
assert(index.includes('sandbox="allow-scripts allow-modals"'));
assert(index.includes('sandbox="allow-scripts allow-modals allow-forms"'));
assert(!/id="(?:journalFrame|hallFrame)"[^>]*allow-same-origin/.test(index));
// Clock's outer navigation leaves its embedded timing and sound implementation alone.
const clockEls={clockPanel:{hidden:false},clockStatus:{textContent:''},closeClock:{},openClock:{},home:{},clockFrame:{removeAttribute(){}}};
let clockDestinations=[],clockCloses=0;
const clockContext=vm.createContext({$:id=>clockEls[id],member:{role:'dm'},document:{body:{classList:{remove(){clockCloses++},add(){}}}},window:{scrollTo(){}},goToWishPage:t=>clockDestinations.push(t),pollClock(){}});
const clockSnippet=index.slice(index.indexOf('function closeClock(){'),index.indexOf('async function pollClock(){'));
vm.runInContext('let clockBusy=true;'+clockSnippet,clockContext);
vm.runInContext("leaveClock('openJournal')",clockContext);assert.equal(clockCloses,0);assert.match(clockEls.clockStatus.textContent,/Saving/);
vm.runInContext("clockBusy=false;leaveClock('openJournal')",clockContext);assert.equal(clockCloses,1);assert.deepEqual(clockDestinations,['openJournal']);
// Parent: a click stores a single requested target. Only the active child frame
// and matching, affirmative close result may switch pages.
const els={},events=[],messages=[],destinations=[];
let closeCount=0,refreshes=0;
for(const id of ['journalPanel','journalFrame','journalCloseStatus','journalBannerUser','home','closeJournal','openJournal','openAtlas'])els[id]={hidden:true,textContent:'',contentWindow:{postMessage:m=>messages.push(m)},removeAttribute(){closeCount++}};
const hub=vm.createContext({$:id=>els[id],member:{role:'dm'},window:{scrollTo(){},addEventListener:(type,fn)=>events.push(fn)},document:{body:{classList:{add(){},remove(){}}}},goToWishPage:t=>destinations.push(t),setJournalDirty(){},refreshSession:()=>refreshes++});
let parentSnippet=index.slice(index.indexOf('function closeJournal(){'),index.indexOf('async function result(q)'));
vm.runInContext("let journalReady=false,journalDirty=false,journalCloseSeq=0,journalCloseWaiting=null;"+parentSnippet,hub);
let send=(data,source=els.journalFrame.contentWindow)=>events[0]({source,data}),request=()=>messages.at(-1).request;
els.openJournal.onclick();send({type:'journal-ready'});
vm.runInContext("leaveJournal('openAtlas')",hub);let r=request();
vm.runInContext("leaveJournal('openHall')",hub);assert.equal(request(),r,'rapid click cannot replace pending destination');
send({type:'journal-close-state',request:r,ready:true},{});assert.equal(closeCount,0);
send({type:'journal-close-state',request:r-1,ready:true});assert.equal(closeCount,0);
send({type:'journal-close-state',request:r,ready:false,busy:true});assert.equal(closeCount,0);assert.match(els.journalCloseStatus.textContent,/Saving/);
vm.runInContext("leaveJournal('openArchive')",hub);r=request();send({type:'journal-close-state',request:r,ready:false});assert.equal(closeCount,0);
vm.runInContext("leaveJournal('openAtlas')",hub);r=request();send({type:'journal-close-state',request:r,ready:true});assert.equal(closeCount,1);assert.equal(refreshes,1);assert.deepEqual(destinations,['openAtlas']);
els.openJournal.onclick();send({type:'journal-ready'});els.closeJournal.onclick();r=request();send({type:'journal-close-state',request:r,ready:true});assert.equal(closeCount,2);
els.openJournal.onclick();vm.runInContext("leaveJournal('openHall')",hub);assert.equal(closeCount,3);assert.equal(destinations.at(-1),'openHall');
// Child: actual close request path must preserve finishEdit and report refusal,
 // busy state and artwork changes before the parent is allowed to navigate.
const parent={postMessage:m=>responses.push(m)},responses=[],listeners=[],state={busy:false,dirty:false};
let finishCalls=0,finishResult=false,confirmResult=false;
const child=vm.createContext({parent,window:{WishspireMedia:{state:()=>state},addEventListener:(t,f)=>listeners.push(f)},confirm:()=>confirmResult,run:async f=>f(),finishEdit:async allow=>{assert.equal(allow,true);finishCalls++;return finishResult}});
const childCode=journal.slice(journal.indexOf("window.addEventListener('message',async e=>{\n if(e.source!==parent||e.data?.type!=='journal-close-request')"),journal.indexOf('setInterval(pollLocks'));
vm.runInContext('let busy=false;'+childCode,child);
(async()=>{
 assert.equal(responses.shift().type,'journal-ready');
 const send=async(request,source=parent)=>listeners[0]({source,data:{type:'journal-close-request',request}});
 await send(1,{});assert.equal(responses.length,0);
 vm.runInContext('busy=true',child);await send(2);assert.equal(responses.at(-1).busy,true);assert.equal(finishCalls,0);
 vm.runInContext('busy=false',child);state.dirty=true;await send(3);assert.equal(responses.at(-1).ready,false);assert.equal(finishCalls,0);
 state.dirty=false;await send(4);assert.equal(responses.at(-1).ready,false);assert.equal(finishCalls,1);
 finishResult=true;await send(5);assert.equal(responses.at(-1).ready,true);assert.equal(responses.at(-1).request,5);assert.equal(finishCalls,2);
 console.log('PASS: embedded themes, seven consistent navigation tabs and routes across all seven rooms, child isolation, journal busy/refusal/draft preservation, request correlation, direct navigation.');
})().catch(e=>{console.error(e);process.exitCode=1});
