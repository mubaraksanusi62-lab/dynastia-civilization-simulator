import test from 'node:test';
import assert from 'node:assert/strict';
import { generateWorld } from './worldGen';
import {
  applyGodIntervention,
  buildScopedKingdomPromptContext,
  canDeclareWar,
  computeKingdomCarryingCapacity,
  generateFallbackDecision,
  getCurrentMilitaryPersonnel,
  getKingdomTerritories,
  getMaxMilitaryManpower,
  getNeighborKingdomIds,
  getRelation,
  stepSimulation,
  validateAndExecuteAIDecision,
} from './simulation';
import {
  applyYearlyMemoryDecay,
  ensureDiplomaticMemoryEntry,
  recordSuccessionMemory,
  retrieveStrategicMemories,
} from './memory';
import { migrateWorldState } from '../services/worldPersistence';
import { WorldConfig, WorldState } from './types';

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

test('procedural world generator is deterministic for the same seed and never assigns Gemini', () => {
  const w1 = generateWorld(baseConfig);
  const w2 = generateWorld(baseConfig);
  const w3 = generateWorld({ ...baseConfig, seed: 'AE-9999' });

  assert.equal(w1.kingdoms.length, 6);
  assert.equal(w1.territories.length, w2.territories.length);
  assert.equal(w1.kingdoms[0].name, w2.kingdoms[0].name);
  assert.notEqual(w1.id, w2.id); // Unique IDs per created world
  assert.notEqual(w1.territories[0].cx, w3.territories[0].cx);
  assert.ok(w1.rivers.length >= 2);
  assert.ok(w1.chronicle.length >= 6);

  for (const k of w1.kingdoms) {
    assert.ok(['openrouter', 'nvidia', 'grok', 'glm5', 'local'].includes(k.aiConfig.provider));
    assert.ok(!k.aiConfig.model.toLowerCase().includes('gemini'));
  }
});

test('legacy world migration converts Gemini providers safely to local fallback without altering other worlds', () => {
  const w = generateWorld(baseConfig);
  const legacy = structuredClone(w) as unknown as Record<string, unknown>;
  (legacy.aiSettings as Record<string, unknown>).defaultProvider = 'gemini';
  (legacy.aiSettings as Record<string, unknown>).defaultModel = 'gemini-4-hydrogen';
  const k0 = (legacy.kingdoms as Array<Record<string, unknown>>)[0];
  (k0.aiConfig as Record<string, unknown>).provider = 'gemini';
  (k0.aiConfig as Record<string, unknown>).model = 'gemini-4-hydrogen';
  (k0.aiConfig as Record<string, unknown>).enabled = true;

  const migrated = migrateWorldState(legacy as unknown as WorldState);
  assert.equal(migrated.aiSettings.defaultProvider, 'local');
  assert.equal(migrated.kingdoms[0].aiConfig.provider, 'local');
  assert.equal(migrated.kingdoms[0].aiConfig.enabled, false);
  assert.ok(migrated.kingdoms[0].aiConfig.decisionHistory.length >= 1);
});

test('two generated worlds remain completely isolated when mutated', () => {
  const worldA = generateWorld({ ...baseConfig, name: 'Realm Alpha', seed: 'ALPHA-1' });
  const worldB = generateWorld({ ...baseConfig, name: 'Realm Beta', seed: 'BETA-2' });

  const mutatedA = applyGodIntervention(worldA, {
    type: 'add_gold',
    targetKingdomId: worldA.kingdoms[0].id,
    amount: 5000,
  });
  const steppedA = stepSimulation(mutatedA);

  assert.equal(worldB.year, 1200);
  assert.equal(steppedA.year, 1201);
  assert.notEqual(steppedA.id, worldB.id);
  assert.equal(
    worldB.chronicle.some((e) => e.title.includes('Treasury Adjusted')),
    false
  );
});

test('AI declare_war campaigns progress cleanly into actual wars and invalid campaigns are rejected cleanly', () => {
  const w0 = generateWorld(baseConfig);
  const atk = w0.kingdoms[0];
  const neighborId = getNeighborKingdomIds(w0, atk.id)[0] ?? w0.kingdoms[1].id;
  const def = w0.kingdoms.find((k) => k.id === neighborId)!;

  // Ensure legal war prerequisites
  const rel = getRelation(w0, atk.id, def.id)!;
  rel.treaty = 'rivalry';
  rel.score = -50;
  atk.treasury = 1200;
  atk.stability = 75;
  atk.military.infantry = 12000;

  assert.equal(canDeclareWar(w0, atk, def).allowed, true);

  const warRes = validateAndExecuteAIDecision(
    w0,
    atk.id,
    {
      action: 'declare_war',
      targetKingdomId: def.name, // also verify name resolution works
      reasoning: 'Border opportunity demands decisive action.',
      edictTitle: `Campaign Against ${def.adjective} Marches`,
    },
    'openrouter'
  );

  assert.equal(warRes.valid, true);
  assert.equal(warRes.world.wars.filter((w) => w.status === 'active').length, 1);
  assert.equal(warRes.world.kingdoms[0].status, 'at_war');
  assert.equal(warRes.world.kingdoms[0].aiConfig.lastDecisionStatus, 'executed');
  assert.equal(warRes.world.kingdoms[0].aiConfig.lastDecisionYear, w0.year);

  // Attempting a duplicate war against an allied/truced kingdom must be rejected cleanly and NOT keep fake campaign edict
  const wAllied = structuredClone(warRes.world);
  const relAllied = getRelation(wAllied, atk.id, def.id)!;
  relAllied.treaty = 'alliance';
  const dupRes = validateAndExecuteAIDecision(
    wAllied,
    atk.id,
    {
      action: 'declare_war',
      targetKingdomId: def.id,
      reasoning: 'Attempt illegal duplicate campaign.',
      edictTitle: 'Duplicate Campaign',
    },
    'nvidia'
  );
  const updatedAtk = dupRes.world.kingdoms.find((k) => k.id === atk.id)!;
  assert.equal(updatedAtk.aiConfig.decisionHistory.some((d) => d.status === 'rejected' && d.edictTitle === 'Duplicate Campaign'), true);
  assert.notEqual(updatedAtk.aiConfig.lastActionSummary, 'Duplicate Campaign');
});

test('100-year simulation prevents uncontrolled population and military inflation', () => {
  let w = generateWorld(baseConfig);
  const initialPop = w.kingdoms.reduce((s, k) => s + k.population, 0);

  for (let i = 0; i < 100; i++) {
    w = stepSimulation(w);
    if (w.year % w.aiSettings.decisionIntervalYears === 0) {
      for (const k of w.kingdoms) {
        if (k.status === 'collapsed') continue;
        const d = generateFallbackDecision(w, k.id);
        w = validateAndExecuteAIDecision(w, k.id, d, 'local').world;
      }
    }
  }

  const active = w.kingdoms.filter((k) => k.status !== 'collapsed');
  const finalPop = active.reduce((s, k) => s + k.population, 0);
  const totalCap = active.reduce((s, k) => s + computeKingdomCarryingCapacity(w, k), 0);

  // Must remain bounded near carrying capacity — never runaway 3x+ explosion (e.g. 4.4M -> 14M)
  assert.ok(finalPop <= totalCap * 1.15, `Expected bounded pop <= ${totalCap * 1.15}, got ${finalPop}`);
  assert.ok(finalPop < initialPop * 2.1, `Expected <2.1x growth over 100y, initial=${initialPop}, final=${finalPop}`);

  for (const k of active) {
    const troops = getCurrentMilitaryPersonnel(k);
    const maxAllowed = getMaxMilitaryManpower(k);
    assert.ok(troops <= maxAllowed * 1.05, `Army ${troops} exceeded manpower ceiling ${maxAllowed} for ${k.name}`);
  }
});

test('Chronicle locations stay consistent with actual territory ownership after transfers and conquests', () => {
  let w = generateWorld(baseConfig);
  const k1 = w.kingdoms[0];
  const k2 = w.kingdoms[1];
  const k2CapId = k2.capitalTerritoryId;
  const k2CapName = k2.capitalName;

  // Transfer k2's capital to k1
  w = applyGodIntervention(w, {
    type: 'transfer_territory',
    targetKingdomId: k1.id,
    territoryId: k2CapId,
  });

  const updatedK2 = w.kingdoms.find((k) => k.id === k2.id)!;
  if (updatedK2.status !== 'collapsed') {
    assert.notEqual(updatedK2.capitalName, k2CapName);
    const k2OwnedNames = new Set(getKingdomTerritories(w, updatedK2.id).map((t) => t.settlementName));
    assert.ok(k2OwnedNames.has(updatedK2.capitalName));
  }

  // Subsequent natural events on k2 must only reference a province k2 actually owns
  for (let i = 0; i < 15; i++) {
    w = stepSimulation(w);
  }
  for (const evt of w.chronicle) {
    if (evt.year >= 1201 && evt.kingdomIds.length === 1 && evt.type !== 'collapse') {
      const owner = w.kingdoms.find((k) => k.id === evt.kingdomIds[0]);
      if (owner && owner.status !== 'collapsed') {
        const ownedNames = new Set(getKingdomTerritories(w, owner.id).map((t) => t.settlementName));
        if (ownedNames.size > 0) {
          assert.ok(
            ownedNames.has(evt.location),
            `Chronicle event "${evt.title}" cited location "${evt.location}" not owned by ${owner.name}`
          );
        }
      }
    }
  }
});

test('God Mode actions mutate actual world state across economy, diplomacy, war, and genesis', () => {
  let w = generateWorld(baseConfig);
  const k1 = w.kingdoms[0];
  const k2 = w.kingdoms[1];

  w = applyGodIntervention(w, { type: 'bless', targetKingdomId: k1.id });
  assert.ok(w.kingdoms[0].blessedUntilYear > w.year);

  const goldBefore = w.kingdoms[0].treasury;
  w = applyGodIntervention(w, { type: 'add_gold', targetKingdomId: k1.id, amount: 2000 });
  assert.equal(w.kingdoms[0].treasury, goldBefore + 2000);

  const popBefore = w.kingdoms[0].population;
  w = applyGodIntervention(w, { type: 'add_population', targetKingdomId: k1.id });
  assert.ok(w.kingdoms[0].population > popBefore);

  w = applyGodIntervention(w, { type: 'change_government', targetKingdomId: k1.id, government: 'Republic' });
  assert.equal(w.kingdoms[0].government, 'Republic');

  w = applyGodIntervention(w, { type: 'influence_ruler', targetKingdomId: k1.id, personality: 'militaristic' });
  assert.equal(w.kingdoms[0].ruler.personality, 'militaristic');

  w = applyGodIntervention(w, { type: 'start_war', targetKingdomId: k1.id, secondaryKingdomId: k2.id });
  assert.equal(w.wars.filter((war) => war.status === 'active').length, 1);

  w = stepSimulation(w);
  assert.ok(w.wars[0].attackerCasualties > 0 || w.wars[0].status === 'ended');

  w = applyGodIntervention(w, { type: 'end_war', targetKingdomId: k1.id });
  assert.equal(w.wars.filter((war) => war.status === 'active').length, 0);

  const beforeCreate = w.kingdoms.length;
  w = applyGodIntervention(w, { type: 'create_kingdom' });
  assert.equal(w.kingdoms.length, beforeCreate + 1);

  const doomed = w.kingdoms[w.kingdoms.length - 1];
  w = applyGodIntervention(w, { type: 'destroy_kingdom', targetKingdomId: doomed.id });
  assert.equal(w.kingdoms.find((k) => k.id === doomed.id)?.status, 'collapsed');
});

test('Dynastic Memory Engine tracks betrayal, succession retention, cultural inheritance, collapse preservation, and decay floors', () => {
  let w = generateWorld(baseConfig);
  const k1 = w.kingdoms[0];
  const neighborId = getNeighborKingdomIds(w, k1.id)[0] ?? w.kingdoms[1].id;
  const k2 = w.kingdoms.find((k) => k.id === neighborId)!;

  // Baseline founding memories seeded
  assert.ok(k1.memory && k1.memory.memories.length >= 1);
  assert.ok(k1.memory.diplomaticMemory[k2.id]);

  // Forge alliance, then betray via start_war -> defender records betrayal & blood debt
  const rel = getRelation(w, k1.id, k2.id)!;
  rel.treaty = 'alliance';
  rel.score = 60;
  w = applyGodIntervention(w, { type: 'start_war', targetKingdomId: k1.id, secondaryKingdomId: k2.id });

  const atkAfter = w.kingdoms.find((k) => k.id === k1.id)!;
  const defAfter = w.kingdoms.find((k) => k.id === k2.id)!;
  const betrayalMem = defAfter.memory!.memories.find((m) => m.category === 'betrayal');
  assert.ok(betrayalMem, 'Defender should record a betrayal memory when an active alliance is broken');
  assert.ok((betrayalMem?.baseImportance ?? 0) >= 90);
  const dipEntry = defAfter.memory!.diplomaticMemory[atkAfter.id];
  assert.equal(dipEntry.treatiesBroken, 1);
  assert.ok(dipEntry.resentment >= 40);
  assert.ok(dipEntry.grievances.length >= 1);
  assert.ok(dipEntry.historySnapshots.length >= 2);

  // Dynastic succession must preserve all national/diplomatic/cultural memories
  const prevRuler = `${defAfter.ruler.title} ${defAfter.ruler.name}`;
  const memCountBeforeSucc = defAfter.memory!.memories.length;
  defAfter.ruler.name = 'Helena Vance';
  defAfter.ruler.personality = 'diplomatic';
  recordSuccessionMemory({ worldYear: w.year + 1, kingdom: defAfter, previousRulerName: prevRuler });
  assert.equal(defAfter.memory!.dynasticSuccessionCount, 1);
  assert.ok(defAfter.memory!.memories.length > memCountBeforeSucc);
  assert.ok(defAfter.memory!.memories.some((m) => m.category === 'betrayal'));
  assert.ok(defAfter.memory!.memories.some((m) => m.layer === 'dynastic' && m.category === 'succession'));

  // 80 years of decay must preserve high-importance milestone floor (45% of baseImportance)
  for (let yr = 1; yr <= 80; yr++) {
    applyYearlyMemoryDecay(defAfter, w.year + 1 + yr);
  }
  const decayedBetrayal = defAfter.memory!.memories.find((m) => m.category === 'betrayal')!;
  const expectedFloor = Math.round(decayedBetrayal.baseImportance * 0.45);
  assert.ok(decayedBetrayal.importance >= expectedFloor, `Expected milestone floor >= ${expectedFloor}, got ${decayedBetrayal.importance}`);

  // Secession / independence transfers cultural heritage to child state
  const k1Terrs = getKingdomTerritories(w, k1.id);
  if (k1Terrs.length >= 2) {
    const beforeLen = w.kingdoms.length;
    w = applyGodIntervention(w, { type: 'trigger_rebellion', targetKingdomId: k1.id });
    if (w.kingdoms.length > beforeLen) {
      const rebel = w.kingdoms[w.kingdoms.length - 1];
      assert.ok(rebel.memory!.cultural.inheritedFromKingdoms.some((inh) => inh.id === k1.id));
    }
  }

  // Collapse via total annexation preserves collapsed identity & embeds heritage inside conqueror
  const victim = w.kingdoms.find((k) => k.id !== k1.id && k.status !== 'collapsed')!;
  for (const terr of getKingdomTerritories(w, victim.id)) {
    w = applyGodIntervention(w, { type: 'transfer_territory', targetKingdomId: k1.id, territoryId: terr.id });
  }
  const collapsedVictim = w.kingdoms.find((k) => k.id === victim.id)!;
  const victor = w.kingdoms.find((k) => k.id === k1.id)!;
  assert.equal(collapsedVictim.status, 'collapsed');
  assert.equal(collapsedVictim.memory!.cultural.collapsedIdentityPreserved, true);
  assert.ok(collapsedVictim.memory!.memories.some((m) => m.category === 'collapse'));
  assert.ok(victor.memory!.cultural.inheritedFromKingdoms.some((inh) => inh.id === collapsedVictim.id));

  // Migration / load round-trip preserves memories cleanly without duplication
  const migrated = migrateWorldState(JSON.parse(JSON.stringify(w)) as WorldState);
  const migVictor = migrated.kingdoms.find((k) => k.id === k1.id)!;
  assert.equal(migVictor.memory!.memories.length, victor.memory!.memories.length);
});

test('AI Strategic Recall feeds compact memory context and varies decisions by personality without pure determinism', () => {
  const w = generateWorld(baseConfig);
  const actor = w.kingdoms[0];
  const neighborId = getNeighborKingdomIds(w, actor.id)[0] ?? w.kingdoms[1].id;
  const neighbor = w.kingdoms.find((k) => k.id === neighborId)!;

  // Give actor strong grievance against neighbor while remaining neutral legally
  const rel = getRelation(w, actor.id, neighbor.id)!;
  rel.treaty = 'neutral';
  rel.score = -15;
  actor.treasury = 1600;
  actor.stability = 80;
  actor.military.infantry = 15000;

  const entry = ensureDiplomaticMemoryEntry(actor, neighbor, w.year, rel.score);
  entry.resentment = 82;
  entry.rivalry = 75;
  entry.grievances.unshift(`Broken trade charter (${w.year - 8} A.F.)`);
  entry.warsFought = 1;

  // Prompt context includes compact strategicRecall without dumping Chronicle
  const ctx = buildScopedKingdomPromptContext(w, actor.id)!;
  assert.ok(ctx.strategicRecall);
  assert.ok(ctx.strategicRecall.neighborRecalls.some((nr) => nr.kingdomId === neighbor.id && nr.resentment >= 80));
  assert.ok(ctx.recentEvents.length <= 3);

  const recall = retrieveStrategicMemories(w, actor.id, [neighbor.id], 5)!;
  assert.ok(recall.topMemories.length <= 5);

  // Compare militaristic vs diplomatic interpretation across multiple simulation years (showing variability & personality contrast)
  const milActions = new Set<string>();
  const dipActions = new Set<string>();
  for (let offset = 0; offset < 12; offset++) {
    const milWorld = structuredClone(w);
    milWorld.year += offset;
    milWorld.kingdoms[0].ruler.personality = 'militaristic';
    milActions.add(generateFallbackDecision(milWorld, actor.id).action);

    const dipWorld = structuredClone(w);
    dipWorld.year += offset;
    dipWorld.kingdoms[0].ruler.personality = 'diplomatic';
    dipActions.add(generateFallbackDecision(dipWorld, actor.id).action);
  }

  assert.ok(milActions.has('declare_war'), 'Vindictive militaristic ruler should pursue war over high grievances in some years');
  assert.ok(
    dipActions.has('negotiate_alliance') || dipActions.has('establish_trade') || dipActions.has('construct_building'),
    'Diplomatic ruler should be capable of forgiving moderate feuds or pursuing peaceful priorities'
  );
  assert.ok(milActions.size >= 2 || dipActions.size >= 2, 'AI decisions should not be 100% deterministic across years');
});

