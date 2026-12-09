import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { Catalog, COMPLETE } from '../packages/byokit/index.js';
test('import preserves snapshot observation dates, has no per-provider cap, and cannot freshen an unobserved changed file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'byokit-observation-')),
    file = join(dir, 'upstream.json'),
    out = join(dir, 'out'),
    reports = join(dir, 'verifications.json');
  writeFileSync(reports, '[]');
  const ids = Object.keys(JSON.parse(readFileSync('catalog/overlays.json')).providers);
  const upstream = Object.fromEntries(ids.map((id) => [id, { name: id, models: {} }]));
  for (let i = 0; i < 30; i++)
    upstream.openai.models['model-' + i] = {
      id: 'model-' + i,
      name: 'Model ' + i,
      release_date: '2025-12-01',
      modalities: { input: ['text'], output: ['text'] },
      limit: { context: 8192, output: 1024 },
    };
  writeFileSync(file, JSON.stringify({ providers: upstream, models: {} }));
  const imported = (args = []) => {
    const run = spawnSync(
      'node',
      ['scripts/import-catalog.mjs', file, '--out', out, '--verifications', reports, ...args],
      { encoding: 'utf8' },
    );
    assert.equal(run.status, 0, run.stderr);
    return JSON.parse(readFileSync(join(out, 'catalog.json')));
  };
  const stamp = '2026-10-13T00:00:00Z';
  let data = imported(['--observed-at', stamp]);
  assert.equal(data.offerings[0].releaseDate, '2025-12-01');
  assert.equal(
    new Catalog(data).getModels(COMPLETE, { asOf: '2026-10-13T01:00:00Z', local: false }).length,
    30,
  );
  assert.ok(
    data.offerings
      .filter((o) => o.deployment === 'hosted')
      .every((o) => o.listingEvidence.checkedAt === stamp),
  );
  data = imported();
  assert.equal(data.offerings[0].listingEvidence.checkedAt, stamp);
  upstream.openai.models['model-0'].name = 'Changed';
  writeFileSync(file, JSON.stringify({ providers: upstream, models: {} }));
  data = imported();
  assert.ok(data.offerings.every((o) => !o.lifecycleEvidence));
  assert.equal(new Catalog(data).getModels(COMPLETE, { local: false }).length, 30);
  assert.ok(
    new Catalog(data)
      .getModels(COMPLETE, { local: false })
      .every((o) => o.lifecycle.status === 'UNCERTAIN'),
  );
});

test('import keeps historical verification targets when upstream removes an offering', () => {
  const dir = mkdtempSync(join(tmpdir(), 'byokit-verified-offering-'));
  const source = join(dir, 'upstream.json');
  const out = join(dir, 'out');
  const reports = join(dir, 'verifications.json');
  const model = {
    id: 'gpt-6.1-sol',
    name: 'Test model',
    family: 'test-family',
    modalities: { input: ['text'], output: ['text'] },
  };
  const offeringId = `openai/${model.id}`;
  const provider = { name: 'OpenAI', models: { [model.id]: model } };
  const report = {
    ...JSON.parse(readFileSync('catalog/verification.example.json')),
    offeringId,
  };
  writeFileSync(reports, JSON.stringify([report]));

  const run = (providers) => {
    writeFileSync(source, JSON.stringify({ providers, models: {} }));
    return spawnSync(
      'node',
      [
        'scripts/import-catalog.mjs',
        source,
        '--out',
        out,
        '--verifications',
        reports,
        '--observed-at',
        '2026-10-13T00:00:00Z',
      ],
      { encoding: 'utf8' },
    );
  };
  const imported = (providers) => {
    const result = run(providers);
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(readFileSync(join(out, 'catalog.json')));
  };
  const listed = imported({ openai: provider });
  const original = listed.offerings.find((o) => o.id === offeringId);
  assert.ok(original.listingEvidence);
  assert.ok(listed.presets.find((p) => p.id === 'official').offeringIds.includes(offeringId));

  const removed = imported({});
  const retained = removed.offerings.find((o) => o.id === offeringId);
  assert.equal(retained.listingEvidence, undefined);
  assert.equal(retained.lifecycleEvidence, undefined);
  assert.equal(retained.modelId, original.modelId);
  assert.ok(removed.providers.some((p) => p.id === 'openai'));
  assert.ok(removed.models.some((m) => m.id === original.modelId));
  assert.ok(removed.families.some((f) => f.id === model.family));
  assert.ok(removed.presets.every((p) => !p.offeringIds?.includes(offeringId)));
  assert.deepEqual(removed.verifications, [report]);
  assert.deepEqual(imported({}), removed);
  assert.deepEqual(imported({ openai: provider }), listed);

  writeFileSync(reports, JSON.stringify([{ ...report, offeringId: 'openai/unknown' }]));
  const invalid = run({ openai: provider });
  assert.notEqual(invalid.status, 0);
  assert.match(invalid.stderr, /Verification target is missing/);
});
