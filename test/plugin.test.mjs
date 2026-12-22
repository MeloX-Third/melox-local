import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const context = vm.createContext({});
vm.runInContext(readFileSync(new URL('../src/index.js', import.meta.url), 'utf8'), context);
const plugin = context.meloxPlugin;

test('every manifest capability has required methods', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  const required = {
    localMedia: [],
    ui: ['uiPage', 'uiAction'],
    search: ['search'],
    playback: ['resolvePlayback'],
    lyrics: ['lyrics'],
    favorites: ['isFavorite', 'setFavorite'],
    playlists: ['playlists', 'searchPlaylists', 'playlistDetail'],
    playlistWrite: ['writablePlaylists', 'addTrackToPlaylist'],
    playlistCreate: ['createPlaylist'],
    playlistRename: ['renamePlaylist'],
    playlistDelete: ['deletePlaylist'],
    playlistRemoveMember: ['removePlaylistMember'],
    playlistReorder: ['movePlaylistMember'],
    albums: ['searchAlbums', 'albumDetail'],
    artists: ['searchArtists', 'artistDetail'],
  };
  for (const cap of manifest.capabilities) {
    for (const method of required[cap]) assert.equal(typeof plugin[method], 'function', method);
  }
});

test('passes search paging to the host and returns an indexed handle for playback', async () => {
  const id = 'a'.repeat(64);
  const page = { items: [{ id, title: 'Song', artists: [{ name: 'Artist' }] }], page: 2, pageSize: 10, hasMore: false };
  assert.equal(await plugin.search(' Song ', 2, 10, {
    localMedia: {
      search(...args) {
        assert.deepEqual(args, ['Song', 2, 10]);
        return page;
      },
    },
  }), page);
  const result = await plugin.resolvePlayback(page.items[0]);
  assert.equal(result.type, 'localTrack');
  assert.equal(result.id, id);
  assert.equal((await plugin.resolvePlayback({ id: 'content://media/1' })).type, 'unavailable');
});

test('reads and writes favorites for the same indexed track', async () => {
  const track = { id: 'a'.repeat(64) };
  let favorite = false;
  const host = {
    localMedia: {
      isFavorite(id) { assert.equal(id, track.id); return favorite; },
      setFavorite(id, value) { assert.equal(id, track.id); favorite = value; },
    },
  };
  assert.equal(await plugin.isFavorite(track, host), false);
  await plugin.setFavorite(track, true, host);
  assert.equal(await plugin.isFavorite(track, host), true);
});

test('playlist, album and artist operations use scoped host endpoints', async () => {
  const response = { id: 'playlist', title: 'Local songs' };
  const albumPage = { items: [{ id: 'al1', title: 'Album' }], page: 1, pageSize: 10, hasMore: false };
  const artistPage = { items: [{ id: 'ar1', name: 'Artist' }], page: 1, pageSize: 10, hasMore: false };
  const host = {
    localMedia: {
      playlist: async () => response,
      albums: async () => albumPage,
      artists: async () => artistPage,
    },
  };
  assert.equal(await plugin.createPlaylist('Local songs', host), response);
  assert.equal(await plugin.playlistDetail('playlist', 1, 10, host), response);
  assert.equal(await plugin.searchAlbums('', 1, 10, host), albumPage);
  assert.equal(await plugin.searchArtists('', 1, 10, host), artistPage);
});

test('ui triggers host local scan and track recognition without network access', async () => {
  const storage = new Map();
  const trackId = 'b'.repeat(64);
  const host = {
    storage: { get: async k => storage.get(k) ?? null, set: async (k, v) => { storage.set(k, v); } },
    localMedia: {
      scan: async () => ({ total: 12, added: 3, updated: 9, removed: 0 }),
      recognize: async id => {
        assert.equal(id, trackId);
        return { matched: true, title: 'Recognized', artists: 'Artist', album: 'Album' };
      },
    },
  };
  const scanRes = await plugin.uiAction({ entry: 'scan', page: 'scan', index: 1, query: '', control: 'do_scan' }, host);
  assert.match(scanRes.message, /共 12 首/);
  const recPage = await plugin.uiPage({ entry: 'recognize', page: 'recognize', index: 1, query: '', scope: { type: 'track', id: trackId } }, host);
  assert.equal(recPage.controls.length, 2);
  const recRes = await plugin.uiAction({ entry: 'recognize', page: 'recognize', index: 1, query: '', scope: { type: 'track', id: trackId }, control: 'do_recognize' }, host);
  assert.match(recRes.message, /Recognized - Artist/);
});

test('reviewed background scan polls status without replaying the scan button', async () => {
  let state = {state:'idle'};
  let starts = 0;
  const host = {storage:{get: async () => null}, localMedia:{
    scanStart: async () => { starts++; return state = {state:'running'}; },
    scanStatus: async () => state,
    scan: async () => { throw new Error('must not use synchronous scan'); },
  }};
  const request = { entry:'scan', page:'scan', index:1, query:'' };
  const first = await plugin.uiPage(request, host);
  assert.equal(first.pollIntervalMs, undefined);
  assert.equal((await plugin.uiAction({...request, control:'do_scan'},host)).refresh,true);
  const running = await plugin.uiPage(request,host);
  assert.equal(running.pollIntervalMs, 2000);
  assert.equal(running.controls.find(x => x.id === 'do_scan').disabled,true);
  assert.equal(starts, 1);
  state = { state:'complete', total:8, added:1, updated:0, removed:0, incompleteSources:1 };
  const complete = await plugin.uiPage(request,host);
  assert.match(complete.controls[0].value,/保留原记录/);
  assert.equal(complete.pollIntervalMs,undefined);
  assert.equal(starts, 1);
});


test('the music services scan row uses the same guarded background action', async () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  const entry = manifest.contributions.find(item => item.slot === 'services');
  assert.equal(entry.id, 'service-scan');
  let starts = 0;
  const host = { storage: { get: async () => null }, localMedia: { scanStart: async () => { starts++; } } };
  const request = { entry: entry.id, page: entry.id, index: 1, query: '' };
  const page = await plugin.uiPage(request, host);
  assert.ok(page.controls.some(control => control.id === 'do_scan'));
  assert.equal((await plugin.uiAction({ ...request, page: 'scan', control: 'do_scan' }, host)).refresh, false);
  assert.equal((await plugin.uiAction({ ...request, scope: { type: 'track', id: 'x' }, control: 'do_scan' }, host)).refresh, false);
  assert.equal((await plugin.uiAction({ ...request, control: 'do_scan' }, host)).refresh, true);
  assert.equal(starts, 1);
});

test('never delegates raw paths, foreign IDs or cross-entry actions to media brokers', async () => {
  const forbidden = new Proxy({}, {get() {throw Error('broker invoked')}});
  const host = {localMedia: forbidden, storage: forbidden};
  for (const id of ['content://media/1', '/storage/audio.mp3', null, 'G'.repeat(64)]) {
    const track = {id};
    assert.equal((await plugin.resolvePlayback(track)).type, 'unavailable');
    assert.equal((await plugin.lyrics(track, host)).lines.length, 0);
    assert.equal(await plugin.isFavorite(track, host), false);
    await assert.rejects(plugin.setFavorite(track, true, host), /Invalid indexed track/);
    assert.equal((await plugin.uiAction({entry:'recognize', page:'recognize', control:'do_recognize', scope:{type:'track', id}}, host)).refresh, false);
  }
  assert.equal((await plugin.uiAction({entry:'recognize', page:'recognize', control:'do_scan'}, host)).refresh, false);
  assert.equal((await plugin.uiAction({entry:'scan', control:'do_recognize', scope:{type:'track', id:'a'.repeat(64)}}, host)).refresh, false);
});
