import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';
const p=vm.runInNewContext(readFileSync(new URL('../src/index.js',import.meta.url),'utf8')+'\nglobalThis.meloxPlugin');
const fileKey='0'.repeat(64), stamp='1'.repeat(64), group='2'.repeat(64);
const row=i=>({fileKey,title:'Track '+i,artist:'A',album:'B',durationMs:1234,position:i*2+1});
const listing=i=>({id:'list-'+i,name:'List '+i,count:i});
function fixture(total=153, make=listing, extra=()=>({}), mutate=()=>{}, start=0, size=100) {
  const offsets=[];
  let offset=start; return {offsets,localMedia:{playlist(){assert.fail('unexpected v1 retry');}},async catalogRead(op,args) {
    assert.equal(op,'local.index.rows.v1');assert.deepEqual(Object.keys(args),[]); const limit=Math.min(32,start+size-offset);offsets.push(offset);
    assert.ok(limit>0 && limit<=32);
    const b={generation:'index-1',offset,total,rows:Array.from({length:Math.max(0,Math.min(limit,total-offset))},(_,i)=>make(i+offset)),...extra()};
    mutate(b);offset+=limit;return {status:200,data:b};
  }};
}
test('playlist rows preserve requested positions across small index reads and past end',async()=>{
  const h=fixture(153,listing,()=>({}),()=>{},60,60);
  const x=await p.searchPlaylists('filtered by bound original query',2,60,h);
  assert.deepEqual(h.offsets,[60,92]);assert.equal(x.items[0].id,'list-60');assert.equal(x.items.at(-1).id,'list-119');
  assert.equal(x.total,153);assert.equal(x.hasMore,true);
  const y=await p.writablePlaylists(4,60,fixture(153,listing,()=>({}),()=>{},180,60));assert.equal(y.items.length,0);assert.equal(y.hasMore,false);
  await assert.rejects(p.playlists(0,10,h),{code:'INVALID_ARGUMENT'});
});
test('duplicate local tracks retain exact original positions, whitelist DTO fields, no paths',async()=>{
  const h=fixture(75,i=>({...row(i),path:'/private',uri:'content://dummy'}),()=>({memberStamp:stamp,summary:{id:'playlist',name:'Mix',count:75}}),()=>{},40,40);
  const x=await p.playlistDetail('playlist',2,40,h);
  assert.equal(x.tracks.items.length,35);assert.equal(x.memberIds.length,35);
  assert.equal(x.memberIds[0],stamp+':81');assert.equal(x.memberIds.at(-1),stamp+':149');
  assert.equal(x.tracks.items[0].id,x.tracks.items[1].id);assert.doesNotMatch(JSON.stringify(x),/private|content:|fileKey/);
});
test('album and artist rows preserve requested historical id and typed scalar counts',async()=>{
 for(const kind of ['album','artist']) {
   const summary=kind==='album'?{id:group,name:'Album',count:1,artists:['One','Two']}:{id:group,name:'One',count:1,albumCount:2};
   const list=fixture(1,()=>summary);
   const x=await p[kind==='album'?'searchAlbums':'searchArtists']('',1,6,list);
   if(kind==='album') assert.equal(x.items[0].artists[1].name,'Two');else assert.equal(x.items[0].albumCount,2);
   const y=await p[kind+'Detail'](group,1,2,fixture(1,row,()=>({summary})));assert.equal(y.summary.id,group);assert.equal(y.tracks.items[0].id,fileKey);
 }
});
test('foreign scope/changed index/incomplete reads/invalid identity fail closed, no partial success',async()=>{
 const changes=[b=>b.generation='next',b=>b.total++,b=>b.rows.pop(),b=>b.offset++,b=>b.rows[0].id='list-0'];
 for(const alter of changes) {
   const h=fixture(70,listing,()=>({}),b=>{if(b.offset) alter(b);},0,50);
   await assert.rejects(p.playlists(1,50,h),{code:'CONFLICT'});
 }
 for(const alter of [b=>b.memberStamp='no',b=>b.rows[1].position=b.rows[0].position,b=>b.rows[0].fileKey='content://not-a-handle',b=>b.summary.id='other']) {
   const h=fixture(2,row,()=>({memberStamp:stamp,summary:{id:'p',name:'P',count:2}}),alter);
   await assert.rejects(p.playlistDetail('p',1,2,h),{code:'CONFLICT'});
 }
 await assert.rejects(p.playlists(1,5,{catalogRead:async()=>{throw {code:'CANCELLED'};},localMedia:{playlist:()=>assert.fail('no fallback')}}),{code:'CANCELLED'});
 const h=fixture();await assert.rejects(p.playlistDetail('melox_unified_favorites',1,2,h),{code:'INVALID_ARGUMENT'});assert.equal(h.offsets.length,0);
});
