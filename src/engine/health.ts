import { recordDisasterOrTraumaMemory } from './memory';
import { SeededRNG } from './rng';
import {
  ActiveOutbreak,
  ChronicleEvent,
  DiseaseCategory,
  HealthState,
  Kingdom,
  MedicalStage,
  Territory,
  WorldState,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const MEDICAL_STAGES: Array<{ stage: MedicalStage; index: number; label: string; minSubEra: number }> = [
  { stage: 'traditional_medicine', index: 1, label: 'Traditional Medicine', minSubEra: 1 },
  { stage: 'herbal_knowledge', index: 2, label: 'Herbal Knowledge', minSubEra: 3 },
  { stage: 'early_surgery', index: 3, label: 'Early Surgery', minSubEra: 8 },
  { stage: 'public_sanitation', index: 4, label: 'Public Sanitation & Aqueducts', minSubEra: 9 },
  { stage: 'hospitals', index: 5, label: 'Civic Hospitals', minSubEra: 14 },
  { stage: 'anatomy', index: 6, label: 'Systematic Anatomy', minSubEra: 16 },
  { stage: 'germ_theory', index: 7, label: 'Germ Theory', minSubEra: 21 },
  { stage: 'vaccination', index: 8, label: 'Vaccination Programs', minSubEra: 22 },
  { stage: 'modern_medicine', index: 9, label: 'Modern Clinical Medicine', minSubEra: 24 },
  { stage: 'antibiotics', index: 10, label: 'Antibiotics', minSubEra: 25 },
  { stage: 'advanced_diagnostics', index: 11, label: 'Advanced Diagnostics', minSubEra: 27 },
  { stage: 'biotechnology', index: 12, label: 'Medical Biotechnology', minSubEra: 29 },
  { stage: 'advanced_medical', index: 13, label: 'Regenerative & Precision Medicine', minSubEra: 32 },
];

export function deriveMedicalStage(k: Kingdom): { stage: MedicalStage; index: number } {
  const medScore = Math.max(
    k.techTree?.techScores.medicine ?? k.techLevel * 3,
    k.techTree?.techScores.biotechnology ?? k.techLevel * 2,
    k.disciplines.medicine * 3
  );
  let matched = MEDICAL_STAGES[0];
  for (const s of MEDICAL_STAGES) {
    if (medScore >= s.minSubEra || (s.stage === 'hospitals' && k.infrastructure.hospitals >= 1)) {
      matched = s;
    }
  }
  return { stage: matched.stage, index: matched.index };
}

export function createInitialHealth(k: Kingdom): HealthState {
  const { stage, index } = deriveMedicalStage(k);
  return {
    medicalStage: stage,
    medicalStageIndex: index,
    sanitation: clamp(24 + k.infrastructure.hospitals * 12 + index * 5, 15, 96),
    publicHealthCapacity: clamp(22 + k.infrastructure.hospitals * 14 + index * 5, 12, 98),
    vaccinationCoverage: index >= 8 ? clamp(25 + (index - 7) * 14, 10, 96) : 0,
    treatmentAvailability: clamp(18 + index * 6 + k.infrastructure.hospitals * 8, 12, 98),
    quarantinePolicy: 'none',
    healthcareSpendingPct: k.economy?.budget.healthcare ?? 14,
    populationVulnerability: clamp(68 - index * 4 - k.infrastructure.hospitals * 5, 10, 90),
    activeOutbreaks: [],
    cumulativeRecovered: 0,
  };
}

export function ensureHealth(k: Kingdom): HealthState {
  if (!k.health || !k.health.medicalStage) {
    k.health = createInitialHealth(k);
  }
  return k.health;
}

const OUTBREAK_NAMES: Record<DiseaseCategory, string[]> = {
  waterborne: ['River Cholera', 'Marsh Dysentery', 'Tainted Well Fever'],
  respiratory: ['Winter Bronchial Cough', 'Crimson Influenza', 'Port Pneumonic Wave'],
  vector_borne: ['Lowland Swamp Fever', 'Monsoon Vector Ague', 'Caravan Tick Fever'],
  foodborne: ['Blighted Granary Flux', 'Summer Spoilage Sickness'],
  endemic: ['Seasonal Urban Consumption', 'Borderland Camp Fever'],
};

/**
 * Historical Disease, Epidemic, Pandemic & Public Health Simulation.
 * Purely high-level epidemiological and civic health modeling without pathogen engineering.
 */
export function stepPublicHealth(
  world: WorldState,
  k: Kingdom,
  owned: Territory[],
  famine: boolean,
  rng: SeededRNG,
  addChronicleFn: (w: WorldState, ev: Omit<ChronicleEvent, 'id'>) => void
): { diseaseMortalityRate: number } {
  const h = ensureHealth(k);
  const derived = deriveMedicalStage(k);
  h.medicalStage = derived.stage;
  h.medicalStageIndex = derived.index;
  h.healthcareSpendingPct = k.economy?.budget.healthcare ?? 14;

  const hasWater = owned.some((t) => t.hasRiver);
  const tradeDensity = world.relations.filter(
    (r) => (r.kingdomAId === k.id || r.kingdomBId === k.id) && (r.treaty === 'trade' || r.treaty === 'alliance')
  ).length;

  h.sanitation = clamp(
    Math.round(
      18 +
        derived.index * 5.2 +
        k.infrastructure.hospitals * 10 +
        (hasWater ? 6 : 0) -
        Math.max(0, k.urbanization - 45) * 0.35
    ),
    12,
    99
  );
  h.publicHealthCapacity = clamp(
    Math.round(16 + k.infrastructure.hospitals * 12 + derived.index * 5 + h.healthcareSpendingPct * 0.8),
    10,
    99
  );
  h.vaccinationCoverage = derived.index >= 8 ? clamp(Math.round(35 + (derived.index - 8) * 12 + h.publicHealthCapacity * 0.3), 15, 97) : 0;
  h.treatmentAvailability = clamp(Math.round(15 + derived.index * 6 + h.publicHealthCapacity * 0.25), 10, 99);
  h.populationVulnerability = clamp(
    Math.round(80 - h.sanitation * 0.35 - h.treatmentAvailability * 0.35 - h.vaccinationCoverage * 0.25 + (famine ? 16 : 0)),
    6,
    92
  );

  // Trigger new outbreak based on density, trade, sanitation, climate & famine
  const outbreakRisk =
    0.025 +
    (k.urbanization > 45 ? 0.02 : 0) +
    tradeDensity * 0.008 +
    (famine ? 0.06 : 0) +
    (world.config.climate === 'monsoon' ? 0.015 : 0) -
    h.sanitation * 0.0005;

  if (h.activeOutbreaks.length < 2 && rng.chance(clamp(outbreakRisk, 0.005, 0.14))) {
    const category: DiseaseCategory =
      famine
        ? 'foodborne'
        : world.config.climate === 'monsoon'
        ? 'vector_borne'
        : h.sanitation < 40
        ? 'waterborne'
        : 'respiratory';
    const scale: ActiveOutbreak['scale'] =
      tradeDensity >= 3 && h.publicHealthCapacity < 50 ? 'pandemic' : h.sanitation < 55 ? 'epidemic' : 'endemic';
    const name = rng.pick(OUTBREAK_NAMES[category]);
    const prevalencePct = scale === 'pandemic' ? 14 : scale === 'epidemic' ? 8 : 3;
    const baseMortality = scale === 'pandemic' ? 2.4 : scale === 'epidemic' ? 1.4 : 0.4;
    const mitigatedMortality = Math.max(0.15, Number((baseMortality * (h.populationVulnerability / 70)).toFixed(2)));

    const outbreak: ActiveOutbreak = {
      id: `out_${k.id}_${world.year}_${rng.int(10, 99)}`,
      name,
      category,
      scale,
      startedYear: world.year,
      prevalencePct,
      mortalityRiskPct: mitigatedMortality,
      durationYears: 0,
    };
    h.activeOutbreaks.push(outbreak);

    if (scale === 'epidemic' || scale === 'pandemic') {
      recordDisasterOrTraumaMemory({
        worldYear: world.year,
        eventKey: `health_${outbreak.id}`,
        kingdom: k,
        title: `${name} (${world.year})`,
        summary: `A ${scale} ${category.replace('_', '-')} outbreak struck ${k.capitalName}; public health readiness stood at ${h.publicHealthCapacity}%.`,
        location: k.capitalName,
        traumaDelta: scale === 'pandemic' ? 12 : 7,
      });
      addChronicleFn(world, {
        year: world.year,
        type: 'disaster',
        title: `${scale === 'pandemic' ? 'Pandemic' : 'Epidemic'} Outbreak: ${name} in ${k.name}`,
        description: `Overcrowding and regional trade carried ${name} into ${k.capitalName}. Public health boards deployed ${derived.index >= 5 ? 'hospital wards & quarantine' : 'civic isolation'}.`,
        location: k.capitalName,
        kingdomIds: [k.id],
        consequence: `Infection prevalence ${prevalencePct}%; mortality risk ${mitigatedMortality}%.`,
      });
    }
  }

  // Resolve & progress active outbreaks
  let totalMortality = 0;
  const remaining: ActiveOutbreak[] = [];
  for (const ob of h.activeOutbreaks) {
    ob.durationYears += 1;
    const containment = h.publicHealthCapacity * 0.14 + h.treatmentAvailability * 0.1 + h.vaccinationCoverage * 0.08;
    const quarantineBonus = h.quarantinePolicy === 'strict' ? 4 : h.quarantinePolicy === 'regional' ? 2.5 : 1;
    const nextPrev = ob.prevalencePct - (containment * 0.25 + quarantineBonus) + (famine ? 3 : 0);

    if (ob.durationYears >= 4 || nextPrev <= 1.2) {
      h.cumulativeRecovered += Math.round(k.population * (ob.prevalencePct / 100) * 0.85);
      continue;
    }
    ob.prevalencePct = Math.round(clamp(nextPrev, 1, 35) * 10) / 10;
    totalMortality += (ob.prevalencePct / 100) * (ob.mortalityRiskPct / 100);
    remaining.push(ob);
  }
  h.activeOutbreaks = remaining;
  h.quarantinePolicy =
    h.activeOutbreaks.some((o) => o.scale === 'pandemic')
      ? 'strict'
      : h.activeOutbreaks.length > 0
      ? 'regional'
      : 'none';

  for (const t of owned) {
    t.diseasePrevalencePct = h.activeOutbreaks.reduce((s, o) => s + o.prevalencePct, 0);
  }

  return { diseaseMortalityRate: Math.min(0.045, totalMortality) };
}
