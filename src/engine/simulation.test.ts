import test from 'node:test';
import assert from 'node:assert/strict';
import { generateWorld } from './worldGen';
import {
  applyGodIntervention,
  generateFallbackDecision,
  stepSimulation,
  validateAndExecuteAIDecision,
} from './simulation';
import { WorldConfig } from './types';

const baseConfig: WorldConfig = {
  name: 'Aethelgard',
  seed: 'AE-8841',
  size: 'standard',
  kingdomCount: 6,
  terrain: 'continental',
  climate: 'temperate',
  resources: 'balanced',
  populationScale: 4,
  startingTechLevel: 4,
  eventFrequency: 'dynamic',
};

test('procedural world generator is deterministic for the same seed and differs across seeds', () => {
  const w1 = generateWorld(baseConfig);
  const w2 = generateWorld(baseConfig);
  const w3 = generateWorld({ ...baseConfig, seed: 'AE-9999' });

  assert.equal(w1.kingdoms.length, 6);
  assert.equal(w1.territories.length, w2.territories.length);
  assert.equal(w1.kingdoms[0].name, w2.kingdoms[0].name);
  assert.notEqual(w1.territories[0].cx, w3.territories[0].cx);
  assert.ok(w1.rivers.length >= 2);
  assert.ok(w1.chronicle.length >= 6);
});

test('simulation tick advances year, population, economy, and technology', () => {
  const w0 = generateWorld(baseConfig);
  const k0 = w0.kingdoms[0];
  const w1 = stepSimulation(w0);
  const k1 = w1.kingdoms[0];

  assert.equal(w1.year, w0.year + 1);
  assert.notEqual(k1.population, k0.population);
  assert.notEqual(k1.food, k0.food);
  assert.ok(k1.techProgress !== k0.techProgress || k1.techLevel > k0.techLevel);
});

test('AI decision validator rejects illegal/unaffordable actions and falls back safely', () => {
  const w0 = generateWorld(baseConfig);
  const k = w0.kingdoms[0];
  k.treasury = 10; // Cannot afford factory or building
  k.techLevel = 1; // Cannot build Age 7 factory

  const res = validateAndExecuteAIDecision(w0, k.id, {
    action: 'construct_building',
    buildingType: 'factories',
    reasoning: 'Attempt illegal factory in Stone Age with empty treasury.',
    edictTitle: 'Build Factory',
  });

  assert.equal(res.world.kingdoms[0].infrastructure.factories, 0);
  assert.ok(res.executed.edictTitle.length > 0);
});

test('fallback AI responds to low food with agricultural expansion', () => {
  const w0 = generateWorld(baseConfig);
  const k = w0.kingdoms[0];
  k.food = 10;
  k.foodDemand = 500;
  k.treasury = 2000;

  const decision = generateFallbackDecision(w0, k.id);
  assert.equal(decision.action, 'boost_agriculture');
});

test('God Mode interventions mutate state, start/end wars, and record chronicle events', () => {
  let w = generateWorld(baseConfig);
  const k1 = w.kingdoms[0];
  const k2 = w.kingdoms[1];
  const initChronicleCount = w.chronicle.length;

  w = applyGodIntervention(w, { type: 'bless', targetKingdomId: k1.id });
  assert.ok(w.kingdoms[0].blessedUntilYear > w.year);
  assert.equal(w.chronicle.length, initChronicleCount + 1);

  w = applyGodIntervention(w, { type: 'start_war', targetKingdomId: k1.id, secondaryKingdomId: k2.id });
  assert.equal(w.wars.filter((war) => war.status === 'active').length, 1);

  // Step war forward
  w = stepSimulation(w);
  assert.ok(w.wars[0].attackerCasualties > 0 || w.wars[0].status === 'ended');

  w = applyGodIntervention(w, { type: 'end_war', targetKingdomId: k1.id });
  assert.equal(w.wars.filter((war) => war.status === 'active').length, 0);

  // Trigger rebellion / independence split
  const beforeKingdoms = w.kingdoms.length;
  w = applyGodIntervention(w, { type: 'trigger_rebellion', targetKingdomId: k1.id });
  assert.ok(w.kingdoms.length >= beforeKingdoms);
});
