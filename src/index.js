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
};
