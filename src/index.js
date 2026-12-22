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

for (const method of ['playlists', 'writablePlaylists', 'searchPlaylists', 'playlistDetail', 'createPlaylist', 'renamePlaylist', 'deletePlaylist', 'addTrackToPlaylist', 'removePlaylistMember', 'movePlaylistMember']) {
  meloxPlugin[method] = (...args) => args.at(-1).localMedia.playlist();
}
for (const method of ['searchAlbums', 'albumDetail']) {
  meloxPlugin[method] = (...args) => args.at(-1).localMedia.albums();
}
for (const method of ['searchArtists', 'artistDetail']) {
  meloxPlugin[method] = (...args) => args.at(-1).localMedia.artists();
}
