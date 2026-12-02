import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const context = vm.createContext({});
vm.runInContext(readFileSync(new URL('../src/index.js', import.meta.url), 'utf8'), context);
const plugin = context.meloxPlugin;

test('passes search paging to the host and returns an indexed handle for playback', async () => {
  const id = 'a'.repeat(64);
  const page = {items: [{id, title: 'Song', artists: [{name: 'Artist'}]}], page: 2, pageSize: 10, hasMore: false};
  assert.equal(await plugin.search(' Song ', 2, 10, {localMedia: {search(...args) {
    assert.deepEqual(args, ['Song', 2, 10]);
    return page;
  }}}), page);
  const result = await plugin.resolvePlayback(page.items[0]);
  assert.equal(result.type, 'localTrack');
  assert.equal(result.id, id);
  assert.equal((await plugin.resolvePlayback({id: 'content://media/1'})).type, 'unavailable');
});

test('reads and writes favorites for the same indexed track', async () => {
  const track = { id: 'a'.repeat(64) };
  let favorite = false;
  const host = { localMedia: {
    isFavorite(id) { assert.equal(id, track.id); return favorite; },
    setFavorite(id, value) { assert.equal(id, track.id); favorite = value; },
  } };
  assert.equal(await plugin.isFavorite(track, host), false);
  await plugin.setFavorite(track, true, host);
  assert.equal(await plugin.isFavorite(track, host), true);
});

test('playlist operations use the scoped host request', async () => {
  const response = { id: 'playlist', title: 'Local songs' };
  const host = { localMedia: { playlist: async () => response } };
  assert.equal(await plugin.createPlaylist('Local songs', host), response);
  assert.equal(await plugin.playlistDetail('playlist', 1, 10, host), response);
});
