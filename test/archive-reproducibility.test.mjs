import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('the local archive uses identical bytes across timezones and zip defaults', () => {
  const dir=mkdtempSync(join(tmpdir(),'melox-local-dist-'));
  try {
    copyFileSync(new URL('../build.mjs',import.meta.url),join(dir,'build.mjs'));
    mkdirSync(join(dir,'src'));
    writeFileSync(join(dir,'VERSION'),'1.2.3.4');
    writeFileSync(join(dir,'manifest.json'),'{"id":"test.local"}');
    writeFileSync(join(dir,'src','index.js'),'globalThis.meloxPlugin = {};');
    const archive=join(dir,'dist','melox-local-1.2.3.4.melox-plugin');
    const pack=(TZ,ZIPOPT) => {
      execFileSync(process.execPath,[join(dir,'build.mjs')],{env:{...process.env,TZ,ZIPOPT}});
      return readFileSync(archive);
    };
    assert.deepEqual(pack('UTC','-0'),pack('Pacific/Honolulu','-9'));
  } finally { rmSync(dir,{recursive:true,force:true}); }
});
