import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

test('history migration preserves recent points, bounds reads, and survives reopening', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'thesis-history-'));
  const previous = process.env.DATA_DIR;
  process.env.DATA_DIR = dir;
  try {
    for (const name of ['data-dir', 'db', 'recorder']) {
      const source = readFileSync(new URL(`../lib/${name}.ts`, import.meta.url), 'utf8');
      const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText
        .replace(/from "\.\/(data-dir|db)"/g, 'from "./$1.mjs"');
      writeFileSync(path.join(dir, `${name}.mjs`), output);
    }
    const now = Date.now();
    const points = Array.from({length: 18000}, (_, i) => ({t: now - 18000 + i, v: 42}));
    writeFileSync(path.join(dir, 'snapshots.json'), JSON.stringify({ 'test-☀': points, expired: [{t: 1, v: 3}] }));
    const r = await import(pathToFileURL(path.join(dir, 'recorder.mjs')));
    assert.equal(r.recorded('test-☀').length, 14400);
    assert.equal(r.recorded('expired').length, 0);
    r.record([{id: 'new', index: 55}]);
    r.record([{id: 'new', index: 56}]);
    assert.equal(r.recorded('new').length, 1);
    assert.equal(r.recorded('new')[0].v, 55);
    globalThis.__db.close(); delete globalThis.__db; delete globalThis.__historyReady;
    assert.equal(r.recorded('new')[0].v, 55);
    assert.ok(readFileSync(path.join(dir, 'snapshots.json')).length > 0);
  } finally {
    globalThis.__db?.close(); delete globalThis.__db; delete globalThis.__historyReady;
    if (previous === undefined) delete process.env.DATA_DIR; else process.env.DATA_DIR = previous;
    rmSync(dir, { recursive: true, force: true });
  }
});
