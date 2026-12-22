/* SPDX-License-Identifier: GPL-3.0-only */
const scanSummary = ({total, added, updated, removed, incompleteSources}) =>
  `共 ${total} 首（新增 ${added} / 更新 ${updated} / 移除 ${removed}）${incompleteSources > 0 ? `；${incompleteSources} 个来源暂不可读，已保留原记录` : ''}`;
const indexedTrack = id => typeof id === 'string' && /^[a-f0-9]{64}$/.test(id);
globalThis.meloxPlugin = {
  async search(query, page, pageSize, host) {
    return host.localMedia.search(query.trim(), page, pageSize);
  },
  async lyrics(track, host) {
    if (!indexedTrack(track?.id)) return { lines: [] };
    return host.localMedia?.lyrics ? host.localMedia.lyrics(track.id) : { lines: [] };
  },
  async isFavorite(track, host) {
    if (!indexedTrack(track?.id)) return false;
    return host.localMedia.isFavorite(track.id);
  },
  async setFavorite(track, favorite, host) {
    if (!indexedTrack(track?.id)) throw new Error('Invalid indexed track');
    await host.localMedia.setFavorite(track.id, favorite);
  },
  async resolvePlayback(track) {
    if (!indexedTrack(track?.id)) return { type: 'unavailable' };
    return { type: 'localTrack', id: track.id };
  },
  async uiPage(request, host) {
    if (request.entry === 'recognize' && request.page === 'recognize' && request.scope?.type === 'track' && indexedTrack(request.scope.id)) {
      const saved = await host.storage.get(`recognize:${request.scope.id}`);
      return {
        title: '听歌识曲匹配',
        template: 'detail',
        controls: [
          { id: 'info', type: 'status', label: '当前曲目', value: saved ?? '尚未识别或暂无缓存结果' },
          { id: 'do_recognize', type: 'button', label: '开始识别当前歌曲信息' },
        ],
      };
    }
    const scan = await host.localMedia.scanStatus?.();
    const running = scan?.state === 'running';
    const lastScan = scan?.state === 'complete' ? scanSummary(scan) : await host.storage.get('last_scan');
    const status = running ? '正在后台扫描……' : scan?.state === 'failed' ? '扫描未完成，请检查权限或目录后重试' : lastScan;
    return {
      title: '本地音乐管理',
      template: 'settings',
      ...(running ? {pollIntervalMs: 2000} : {}),
      controls: [
        { id: 'scan_status', type: 'status', label: '曲库状态', value: status ?? '点击下方按钮扫描设备音频与同目录歌词' },
        { id: 'do_scan', type: 'button', label: '立即扫描本地音乐', disabled: running },
      ],
    };
  },
  async uiAction(request, host) {
    if (['scan', 'home-scan', 'service-scan'].includes(request.entry) && request.page === request.entry &&
        !request.scope && request.control === 'do_scan') {
      if (host.localMedia.scanStart) {
        await host.localMedia.scanStart();
        return {message: '已开始后台扫描', refresh: true};
      }
      const result = await host.localMedia.scan();
      const summary = scanSummary(result);
      await host.storage.set('last_scan', summary);
      return { message: `扫描完成：${summary}`, refresh: true };
    }
    if (request.control === 'do_recognize' && request.entry === 'recognize' && request.page === 'recognize' && request.scope?.type === 'track' && indexedTrack(request.scope.id)) {
      const result = await host.localMedia.recognize(request.scope.id);
      const summary = result?.matched
        ? `${result.title ?? '未知歌曲'} - ${result.artists ?? '未知歌手'}${result.album ? ` · ${result.album}` : ''}`
        : '未能匹配到曲库歌曲';
      if (result?.matched) await host.storage.set(`recognize:${request.scope.id}`, summary);
      return { message: result?.matched ? `匹配成功：${summary}` : summary, refresh: true };
    }
    return { refresh: false };
  },
};

const localError = code => { throw {code}; };
const localCheck = (ok, code='CONFLICT') => { if (!ok) localError(code); };
const boundedText = (value, n) => typeof value==='string' && value.length>0 && value.length<=n;
const localCount = n => Number.isInteger(n) && n>=0 && n<=2147483647;
const localListId = id => typeof id==='string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id) && id!=='melox_unified_favorites';
function indexSummary(kind,r) {
  localCheck(r && typeof r==='object' && !Array.isArray(r));
  localCheck((kind==='playlist' ? localListId(r.id) : indexedTrack(r.id)) && localCount(r.count));
  if (kind==='artist') {
    localCheck(boundedText(r.name,512) && (r.albumCount===undefined || localCount(r.albumCount)));
    return {id:r.id,name:r.name,songCount:r.count,...(r.albumCount ? {albumCount:r.albumCount} : {})};
  }
  localCheck(boundedText(r.name,4096));
  if (kind==='playlist') return {id:r.id,title:r.name,trackCount:r.count,isEditable:true};
  localCheck(Array.isArray(r.artists) && r.artists.length<=16 && r.artists.every(a=>boundedText(a,512)));
  return {id:r.id,title:r.name,trackCount:r.count,...(r.artists.length ? {artists:r.artists.map(name=>({name}))} : {})};
}
function indexTrack(r) {
  localCheck(r && indexedTrack(r.fileKey) && boundedText(r.title,512) && boundedText(r.artist,256));
  localCheck(r.album===undefined || boundedText(r.album,256));
  localCheck(r.durationMs===undefined || Number.isInteger(r.durationMs) && r.durationMs>0 && r.durationMs<=86400000);
  return {id:r.fileKey,title:r.title,artists:[{name:r.artist}],...(r.album ? {album:{name:r.album}} : {}),
    ...(r.durationMs ? {durationMs:r.durationMs} : {})};
}
// Scoped catalogRead is optional and invocation-bound. It is never selected as a retry after a V1 call.
async function indexedRead(method,kind,detail,args,host) {
  const arity = method==='playlists' || method==='writablePlaylists' ? 2 : 3;
  localCheck(args.length===arity,'INVALID_ARGUMENT');
  const [page,pageSize]=args.slice(-2);
  localCheck(Number.isInteger(page)&&page>0&&page<=2147483647&&Number.isInteger(pageSize)&&pageSize>=1&&pageSize<=100,'INVALID_ARGUMENT');
  if(detail) localCheck(kind==='playlist'?localListId(args[0]):indexedTrack(args[0]),'INVALID_ARGUMENT');
  else if(arity===3) localCheck(typeof args[0]==='string'&&args[0].length<=1024,'INVALID_ARGUMENT');
  const start=(page-1)*pageSize, stop=start+pageSize, items=[], memberIds=[], ids=new Set();
  let generation,total,summary,stamp,previous=-1;
  for(let offset=start;offset<stop;) {
    const limit=Math.min(32,stop-offset);
    const reply=await host.catalogRead('local.index.rows.v1',{});
    localCheck(reply && reply.status===200);
    const v=reply.data;
    localCheck(v && typeof v==='object' && boundedText(v.generation,128) && /^[A-Za-z0-9_.:-]+$/.test(v.generation) && localCount(v.total));
    localCheck(v.offset===offset && Array.isArray(v.rows) && v.rows.length===Math.max(0,Math.min(limit,v.total-offset)));
    if (generation!==undefined) localCheck(generation===v.generation && total===v.total);
    generation=v.generation; total=v.total;
    if (detail) {
      const candidate=indexSummary(kind,v.summary);
      localCheck(candidate.id===args[0] && (kind==='artist'?candidate.songCount:candidate.trackCount)===total);
      if (summary) localCheck(JSON.stringify(candidate)===JSON.stringify(summary));
      summary=candidate;
      if (kind==='playlist') {
        localCheck(indexedTrack(v.memberStamp) && (stamp===undefined || stamp===v.memberStamp));
        stamp=v.memberStamp;
      }
    }
    for(const r of v.rows) {
      if(!detail) {
        const dto=indexSummary(kind,r);localCheck(!ids.has(dto.id));ids.add(dto.id);items.push(dto);
      } else {
        const dto=indexTrack(r);items.push(dto);
        if(kind==='playlist') {
          localCheck(localCount(r.position)&&r.position>previous); previous=r.position;memberIds.push(stamp+':'+r.position);
        }
      }
    }
    offset+=limit;
    if (offset>=total) break;
  }
  const result={items,page,pageSize,total,hasMore:start+items.length<total};
  return detail?{summary,tracks:result,...(kind==='playlist'?{memberIds}:{})}:result;
}
const indexedReads = {playlists:'playlist',writablePlaylists:'playlist',searchPlaylists:'playlist',playlistDetail:'playlist',
  searchAlbums:'album',albumDetail:'album',searchArtists:'artist',artistDetail:'artist'};
const v1 = {playlist:'playlist',album:'albums',artist:'artists'};
for (const [method,kind] of Object.entries(indexedReads)) {
  meloxPlugin[method] = (...args) => {
    const host=args.pop(), media=host?.localMedia;
    if (!host) return localError('PERMISSION_DENIED');
    if (host.catalogRead===undefined) {
      if (!media) return localError('PERMISSION_DENIED');
      if(typeof media[v1[kind]]!=='function') return localError('UNSUPPORTED_OPERATION');
      return media[v1[kind]]();
    }
    if(typeof host.catalogRead!=='function') return localError('CONFLICT');
    return indexedRead(method,kind,method.endsWith('Detail'),args,host);
  };
}
const writes = {createPlaylist:1,renamePlaylist:2,deletePlaylist:1,addTrackToPlaylist:2,removePlaylistMember:2,movePlaylistMember:4};
function localMember(value) {
  if(indexedTrack(value)) return {fileKey:value}; // compatibility alias; broker must prove it occurs exactly once.
  const m=typeof value==='string' && /^([0-9a-f]{64}):(0|[1-9][0-9]{0,9})$/.exec(value);
  localCheck(m && localCount(Number(m[2])),'INVALID_ARGUMENT');
  return {stamp:m[1],position:Number(m[2])};
}
function mutationIntent(method,args) {
  localCheck(args.length===writes[method],'INVALID_ARGUMENT');
  const intent={method};
  if(method!=='createPlaylist') {
    intent.playlistId=args[method==='addTrackToPlaylist'?1:0];localCheck(localListId(intent.playlistId),'INVALID_ARGUMENT');
  }
  if(method==='createPlaylist'||method==='renamePlaylist') {
    const name=args.at(-1);localCheck(typeof name==='string' && boundedText(name.trim(),4096),'INVALID_ARGUMENT');
    intent.name=name.trim();
  }
  if(method==='addTrackToPlaylist') {
    const track=args[0];
    localCheck(indexedTrack(track?.id) && [track.source,track.sourceId].every(v=>v===undefined || v==='local' || v==='org.melox.local' || v==='plugin:org.melox.local'),'INVALID_ARGUMENT');
    intent.fileKey=track.id;
  }
  if(method==='removePlaylistMember'||method==='movePlaylistMember') intent.member=localMember(args[1]);
  if(method==='movePlaylistMember') {
    intent.anchor=localMember(args[2]);localCheck(args[1]!==args[2] && typeof args[3]==='boolean','INVALID_ARGUMENT');
    localCheck(!intent.member.stamp || !intent.anchor.stamp || intent.member.stamp===intent.anchor.stamp);
    intent.before=args[3];
  }
  return intent;
}
const opaque = x=>boundedText(x,128) && /^[A-Za-z0-9_.:-]+$/.test(x);
async function writeIndex(media,method,args) {
  // No writes during preparation. No saved leases, no implicit retries or fallback after selection.
  const intent=mutationIntent(method,args);
  const report=await media.indexMutation({phase:'prepare',intent});
  localCheck(report && opaque(report.lease) && opaque(report.generation));
  if(intent.member) {
    const refs=intent.anchor?[intent.member,intent.anchor]:[intent.member];
    localCheck(indexedTrack(report.memberStamp) && localCount(report.memberCount) &&
      Array.isArray(report.positions) && report.positions.length===refs.length);
    refs.forEach((ref,i)=>{
      const pos=report.positions[i];localCheck(localCount(pos) && pos<report.memberCount);
      if(ref.stamp) localCheck(ref.stamp===report.memberStamp && ref.position===pos);
    });
    if(intent.anchor) localCheck(report.positions[0]!==report.positions[1],'INVALID_ARGUMENT');
  }
  const {lease,generation}=report;
  const receipt=await media.indexMutation({phase:'commit',lease,generation,intent});
  localCheck(receipt && receipt.lease===lease && receipt.generation===generation && receipt.method===method && receipt.committed===true);
  if(method==='createPlaylist') {
    const result=indexSummary('playlist',receipt.created);
    localCheck(result.title===intent.name && result.trackCount===0);return result;
  }
  localCheck(receipt.playlistId===intent.playlistId);
  return null;
}
for(const method of Object.keys(writes)) {
  meloxPlugin[method]=(...args)=>{
    const media=args.pop()?.localMedia;
    if(!media) return localError('PERMISSION_DENIED');
    if(media.indexMutation===undefined) {
      if(typeof media.playlist!=='function') return localError('UNSUPPORTED_OPERATION');
      return media.playlist();
    }
    if(typeof media.indexMutation!=='function') return localError('CONFLICT');
    return writeIndex(media,method,args);
  };
}
