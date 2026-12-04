/* SPDX-License-Identifier: GPL-3.0-only */
globalThis.meloxPlugin = {
  async search(query, page, pageSize, host) {
    return host.localMedia.search(query.trim(), page, pageSize);
  },
  async lyrics(track, host) {
    return host.localMedia?.lyrics ? host.localMedia.lyrics(track.id) : { lines: [] };
  },
  async isFavorite(track, host) {
    return host.localMedia.isFavorite(track.id);
  },
  async setFavorite(track, favorite, host) {
    await host.localMedia.setFavorite(track.id, favorite);
  },
  async resolvePlayback(track) {
    if (typeof track.id !== 'string' || !/^[a-f0-9]{64}$/.test(track.id)) return { type: 'unavailable' };
    return { type: 'localTrack', id: track.id };
  },
  async uiPage(request, host) {
    if (request.entry === 'recognize' && request.scope?.type === 'track') {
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
    const lastScan = await host.storage.get('last_scan');
    return {
      title: '本地音乐管理',
      template: 'settings',
      controls: [
        { id: 'scan_status', type: 'status', label: '曲库状态', value: lastScan ?? '点击下方按钮扫描设备音频与同目录歌词' },
        { id: 'do_scan', type: 'button', label: '立即扫描本地音乐' },
      ],
    };
  },
  async uiAction(request, host) {
    if (request.control === 'do_scan') {
      const result = await host.localMedia.scan();
      const summary = `共 ${result.total} 首（新增 ${result.added} / 更新 ${result.updated} / 移除 ${result.removed}）`;
      await host.storage.set('last_scan', summary);
      return { message: `扫描完成：${summary}`, refresh: true };
    }
    if (request.control === 'do_recognize' && request.scope?.type === 'track') {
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
