import { spawnSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { catalog, exerciseDetails, exercisesForMuscle, findMuscles, GROUPS, listExercises, muscles } from '../../mcp/atlas.mjs';

const rpc = (...messages) => spawnSync(process.execPath, ['mcp/server.mjs'], { input: messages.map((m) => (typeof m === 'string' ? m : JSON.stringify({ jsonrpc: '2.0', ...m }))).join('\n') + '\n', encoding: 'utf8' })
  .stdout.trim().split('\n').map((l) => JSON.parse(l));

describe('atlas questions', () => {
  it('gym names lead to existing muscles, and "biceps" is the arm muscle', () => {
    for (const [name, keys] of Object.entries(GROUPS)) { expect(keys.length, name).toBeGreaterThan(0); for (const k of keys) expect(muscles[k], `${name}: ${k}`).toBeTruthy(); }
    expect(findMuscles('biceps')).toEqual(['biceps_brachii_long', 'biceps_brachii_short']);
    expect(findMuscles('Glute')).toContain('gluteus_maximus');
    expect(findMuscles('Gluteus Maximus')).toEqual(['gluteus_maximus']);
    expect(findMuscles('qwerty')).toEqual([]);
  });
  it('ranks measured exercises high to low and keeps unmeasured ones apart', () => {
    const r = exercisesForMuscle({ muscle: 'glutes', limit: 50 });
    const best = r.measured.map((x) => Math.max(...x.measured.map((m) => m.pct_mvic)));
    expect(best).toEqual([...best].sort((a, b) => b - a));
    const ids = new Set(r.measured.map((x) => x.id));
    for (const x of r.targets_without_measurement) { expect(ids.has(x.id)).toBe(false); expect(x).not.toHaveProperty('pct_mvic'); }
  });
  it('every exercise can be looked up by its name; values match the catalogue', () => {
    for (const [id, e] of Object.entries(catalog)) {
      const d = exerciseDetails({ exercise: e.en });
      expect(d.id, e.en).toBe(id);
      expect(d.measured.length).toBe(Object.keys(e.emg ?? {}).length);
    }
    expect(exerciseDetails({ exercise: 'back squat' }).id).toBe('barbell_back_squat');
    expect(() => exerciseDetails({ exercise: 'zercher squat' })).toThrow(/not in the atlas.*Barbell Back Squat/);
  });
  it('filters by equipment', () => {
    for (const x of listExercises({ equipment: 'kettlebell' }).exercises) expect(catalog[x.id].params.load).toBe('kettlebell');
  });
});

describe('MCP server', () => {
  it('handshake, tool list and a call', () => {
    const [init, list, call] = rpc(
      { id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } },
      { method: 'notifications/initialized' }, { id: 2, method: 'tools/list' },
      { id: 3, method: 'tools/call', params: { name: 'exercise_details', arguments: { exercise: 'barbell back squat' } } });
    expect(init.result.protocolVersion).toBe('2025-06-18');
    expect(list.result.tools.map((t) => t.name)).toEqual(['exercises_for_muscle', 'exercise_details', 'list_exercises', 'list_muscles']);
    expect(JSON.parse(call.result.content[0].text).measured[0]).toMatchObject({ muscle: 'Vastus Lateralis', pct_mvic: 94.9 });
  });
  it('bad input gets an answer and does not stop the server', () => {
    const out = rpc('{broken', 'null', { id: 1, method: 'nope' }, { id: 2, method: 'tools/call', params: { name: 'exercises_for_muscle', arguments: {} } },
      { id: 3, method: 'tools/call', params: { name: 'exercises_for_muscle', arguments: { muscle: 'qwerty' } } },
      { id: 4, method: 'tools/call', params: { name: 'exercises_for_muscle', arguments: { muscle: 'lats', limit: 0 } } }, { id: 5, method: 'ping' });
    expect(out.map((m) => m.error?.code ?? m.result.isError ?? 'ok')).toEqual([-32700, -32600, -32601, true, true, true, 'ok']);
  });
});
