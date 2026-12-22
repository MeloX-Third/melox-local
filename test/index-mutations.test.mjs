import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const p=vm.runInNewContext(readFileSync(new URL('../src/index.js',import.meta.url),'utf8')+'\nglobalThis.meloxPlugin');
const stamp='1'.repeat(64),key='f'.repeat(64);
function fake(change=()=>{}) {
 const calls=[], receipts=[];
 const localMedia={playlist:()=>assert.fail('unexpected legacy fallback'),async indexMutation(req) {
   calls.push(JSON.parse(JSON.stringify(req)));const i=req.intent;
   const result=req.phase==='prepare'?{lease:'nonce',generation:'epoch-a',...(i.member?{memberStamp:stamp,memberCount:4,positions:i.anchor?[1,3]:[1]}:{})}
     :{committed:true,lease:'nonce',generation:'epoch-a',method:i.method,playlistId:i.playlistId,created:{id:'new',name:i.name,count:0}};
   change(req,result);receipts.push(result);return result;
 }};
 return {calls,receipts,localMedia};
}
test('all six writes create only metadata intents and bind each commit to its preparation',async()=>{
 const cases=[['createPlaylist',['  New  ']],['renamePlaylist',['old',' Next ']],['deletePlaylist',['old']],
 ['addTrackToPlaylist',[{id:key,path:'/must-not-leave',sourceId:'local'},'old']],['removePlaylistMember',['old',stamp+':1']],
 ['movePlaylistMember',['old',key,stamp+':3',false]]];
 for(const [method,args] of cases) {
   const f=fake();const result=await p[method](...args,f);
   assert.deepEqual(f.calls.map(c=>c.phase),['prepare','commit']);
   assert.deepEqual(f.calls[0].intent,f.calls[1].intent);assert.equal(f.calls[1].lease,'nonce');assert.equal(f.calls[1].generation,'epoch-a');
   assert.doesNotMatch(JSON.stringify(f.calls),/must-not-leave|elsewhere/);
   if(method==='createPlaylist') assert.deepEqual({...result},{id:'new',title:'New',trackCount:0,isEditable:true});else assert.equal(result,null);
 }
});
test('bad playlist IDs, noncanonical member references, cross-snapshot moves cannot reach broker',async()=>{
 const cases=[['deletePlaylist',['melox_unified_favorites']],['deletePlaylist',['../other']],['renamePlaylist',['a',' ']],
 ['addTrackToPlaylist',[{id:'file:///disk'},'p']],['addTrackToPlaylist',[{id:key,sourceId:'other'},'p']],['removePlaylistMember',['p',stamp+':00']],
 ['movePlaylistMember',['p',stamp+':0',key+':1',true]],['movePlaylistMember',['p',key,key,false]]];
 for (const [method,args] of cases){const f=fake();await assert.rejects(p[method](...args,f));assert.equal(f.calls.length,0);}
});
test('stale or ambiguous occurrences, malformed preparations and revoked scopes issue no commit',async()=>{
 for(const change of [(q,r)=>r.memberStamp=key,(q,r)=>r.positions=[0],(q,r)=>r.memberCount=1,
   (q,r)=>r.generation='bad epoch',(q,r)=>{throw {code:'CANCELLED'};}]) {
   const f=fake(change);await assert.rejects(p.removePlaylistMember('p',stamp+':1',f));assert.equal(f.calls.length,1);
 }
 const alias=fake(()=>{throw {code:'CONFLICT'};});await assert.rejects(p.removePlaylistMember('p',key,alias),{code:'CONFLICT'});
 const same=fake((q,r)=>r.positions=[1,1]);await assert.rejects(p.movePlaylistMember('p',key,stamp+':1',false,same));
 assert.equal(same.calls.length,1);
});
test('ambiguous write/receipt never retries or reports success',async()=>{
 for(const corrupt of [(r)=>r.lease='other',(r)=>r.generation='new',(r)=>r.playlistId='other',(r)=>r.committed=false,
   ()=>{throw {code:'NETWORK_REQUEST_FAILED'};}]) {
   const f=fake((q,r)=>{if(q.phase==='commit') corrupt(r);});
   await assert.rejects(p.deletePlaylist('p',f));assert.equal(f.calls.length,2);
 }
 const f=fake((q,r)=>{if(q.phase==='commit') r.created.name='different';});
 await assert.rejects(p.createPlaylist('NEW',f));assert.equal(f.calls.length,2);
});

test('host trackJson canonical local source is accepted but no sibling plugin can publish an add',async()=>{
 const h=fake();await p.addTrackToPlaylist({source:'plugin:org.melox.local',id:key},'old',h);
 assert.equal(h.calls[1].intent.fileKey,key);
 const other=fake();await assert.rejects(p.addTrackToPlaylist({source:'plugin:org.melox.other',id:key},'old',other),{code:'INVALID_ARGUMENT'});
 assert.equal(other.calls.length,0);
});
