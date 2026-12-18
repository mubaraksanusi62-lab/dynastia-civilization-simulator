import { recordRebellionOrSecessionMemory, recordSuccessionMemory } from './memory';
import { SeededRNG } from './rng';
import {
  AIDecision,
  ChronicleEvent,
  GovernmentType,
  InstitutionalState,
  InstitutionKind,
  InstitutionRecord,
  Kingdom,
  PartyIdeology,
  PoliticalParty,
  PoliticalState,
  Territory,
  WorldState,
} from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const ALL_GOVERNMENT_TYPES: GovernmentType[] = [
  'Absolute Monarchy',
  'Constitutional Monarchy',
  'Parliamentary Monarchy',
  'Presidential Republic',
  'Parliamentary Republic',
  'Federal Republic',
  'Empire',
  'Oligarchy',
  'Aristocratic Government',
  'Theocracy',
  'Military Junta',
  'Dictatorship',
  'One-Party State',
  'Revolutionary Government',
  'Tribal Confederation',
  'City-State',
  // Legacy aliases retained cleanly in the full catalog
  'Monarchy',
  'Republic',
  'Military Dictatorship',
];

export interface GovernmentAuthorityRule {
  profile: InstitutionalState['authorityProfile'];
  leaderTitle: string;
  successionLaw: string;
  executiveAuthority: number; // 0..100
  parliamentAuthority: number; // 0..100
  judicialIndependence: number; // 0..100
  decentralization: number; // 0..100
  hasElections: boolean;
  electionCycleYears: number;
  baseAristocraticPrivilege: number;
  baseEliteRivalry: number;
}

export function getGovernmentRule(gov: GovernmentType): GovernmentAuthorityRule {
  switch (gov) {
    case 'Absolute Monarchy':
    case 'Monarchy':
      return {
        profile: 'autocratic',
        leaderTitle: 'King',
        successionLaw: 'Agnatic Primogeniture',
        executiveAuthority: 86,
        parliamentAuthority: 22,
        judicialIndependence: 25,
        decentralization: 22,
        hasElections: false,
        electionCycleYears: 0,
        baseAristocraticPrivilege: 78,
        baseEliteRivalry: 35,
      };
    case 'Constitutional Monarchy':
      return {
        profile: 'semi_constitutional',
        leaderTitle: 'Monarch',
        successionLaw: 'Constitutional Primogeniture',
        executiveAuthority: 42,
        parliamentAuthority: 78,
        judicialIndependence: 76,
        decentralization: 40,
        hasElections: true,
        electionCycleYears: 5,
        baseAristocraticPrivilege: 46,
        baseEliteRivalry: 24,
      };
    case 'Parliamentary Monarchy':
      return {
        profile: 'parliamentary',
        leaderTitle: 'Prime Minister',
        successionLaw: 'Parliamentary Confidence & Crown',
        executiveAuthority: 32,
        parliamentAuthority: 88,
        judicialIndependence: 82,
        decentralization: 45,
        hasElections: true,
        electionCycleYears: 4,
        baseAristocraticPrivilege: 36,
        baseEliteRivalry: 22,
      };
    case 'Presidential Republic':
    case 'Republic':
      return {
        profile: 'semi_constitutional',
        leaderTitle: 'President',
        successionLaw: 'National Presidential Election',
        executiveAuthority: 62,
        parliamentAuthority: 72,
        judicialIndependence: 78,
        decentralization: 42,
        hasElections: true,
        electionCycleYears: 4,
        baseAristocraticPrivilege: 18,
        baseEliteRivalry: 28,
      };
    case 'Parliamentary Republic':
      return {
        profile: 'parliamentary',
        leaderTitle: 'Prime Minister',
        successionLaw: 'Parliamentary Mandate',
        executiveAuthority: 44,
        parliamentAuthority: 88,
        judicialIndependence: 84,
        decentralization: 48,
        hasElections: true,
        electionCycleYears: 4,
        baseAristocraticPrivilege: 14,
        baseEliteRivalry: 26,
      };
    case 'Federal Republic':
      return {
        profile: 'federated',
        leaderTitle: 'Federal President',
        successionLaw: 'Federal Constitutional Election',
        executiveAuthority: 54,
        parliamentAuthority: 76,
        judicialIndependence: 85,
        decentralization: 82,
        hasElections: true,
        electionCycleYears: 4,
        baseAristocraticPrivilege: 12,
        baseEliteRivalry: 24,
      };
    case 'Empire':
      return {
        profile: 'federated',
        leaderTitle: 'Emperor',
        successionLaw: 'Imperial Appointment & Dynasty',
        executiveAuthority: 84,
        parliamentAuthority: 28,
        judicialIndependence: 30,
        decentralization: 65,
        hasElections: false,
        electionCycleYears: 0,
        baseAristocraticPrivilege: 72,
        baseEliteRivalry: 45,
      };
    case 'Oligarchy':
      return {
        profile: 'council_consensus',
        leaderTitle: 'Archon',
        successionLaw: 'Merchant Syndicate Vote',
        executiveAuthority: 55,
        parliamentAuthority: 64,
        judicialIndependence: 42,
        decentralization: 38,
        hasElections: true,
        electionCycleYears: 6,
        baseAristocraticPrivilege: 68,
        baseEliteRivalry: 48,
      };
    case 'Aristocratic Government':
      return {
        profile: 'council_consensus',
        leaderTitle: 'Lord Protector',
        successionLaw: 'Noble Chamber Electorate',
        executiveAuthority: 52,
        parliamentAuthority: 70,
        judicialIndependence: 38,
        decentralization: 54,
        hasElections: true,
        electionCycleYears: 7,
        baseAristocraticPrivilege: 88,
        baseEliteRivalry: 52,
      };
    case 'Theocracy':
      return {
        profile: 'theocratic',
        leaderTitle: 'Hierophant',
        successionLaw: 'Sacred Conclave Election',
        executiveAuthority: 82,
        parliamentAuthority: 36,
        judicialIndependence: 24,
        decentralization: 30,
        hasElections: false,
        electionCycleYears: 0,
        baseAristocraticPrivilege: 50,
        baseEliteRivalry: 32,
      };
    case 'Military Junta':
    case 'Military Dictatorship':
      return {
        profile: 'council_consensus',
        leaderTitle: 'Supreme Marshal',
        successionLaw: 'Joint Staff Consensus',
        executiveAuthority: 74,
        parliamentAuthority: 20,
        judicialIndependence: 18,
        decentralization: 28,
        hasElections: false,
        electionCycleYears: 0,
        baseAristocraticPrivilege: 40,
        baseEliteRivalry: 58,
      };
    case 'Dictatorship':
      return {
        profile: 'autocratic',
        leaderTitle: 'Supreme Leader',
        successionLaw: 'Designated Successor',
        executiveAuthority: 92,
        parliamentAuthority: 12,
        judicialIndependence: 14,
        decentralization: 18,
        hasElections: false,
        electionCycleYears: 0,
        baseAristocraticPrivilege: 42,
        baseEliteRivalry: 62,
      };
    case 'One-Party State':
      return {
        profile: 'council_consensus',
        leaderTitle: 'General Secretary',
        successionLaw: 'Central Committee Plenum',
        executiveAuthority: 80,
        parliamentAuthority: 38,
        judicialIndependence: 20,
        decentralization: 24,
        hasElections: false,
        electionCycleYears: 0,
        baseAristocraticPrivilege: 22,
        baseEliteRivalry: 46,
      };
    case 'Revolutionary Government':
      return {
        profile: 'council_consensus',
        leaderTitle: 'Chair of the Directorate',
        successionLaw: 'Revolutionary Directorate',
        executiveAuthority: 76,
        parliamentAuthority: 48,
        judicialIndependence: 22,
        decentralization: 34,
        hasElections: true,
        electionCycleYears: 3,
        baseAristocraticPrivilege: 10,
        baseEliteRivalry: 54,
      };
    case 'Tribal Confederation':
      return {
        profile: 'federated',
        leaderTitle: 'High Chieftain',
        successionLaw: 'Clan Assembly Tanistry',
        executiveAuthority: 46,
        parliamentAuthority: 72,
        judicialIndependence: 45,
        decentralization: 86,
        hasElections: true,
        electionCycleYears: 6,
        baseAristocraticPrivilege: 35,
        baseEliteRivalry: 42,
      };
    case 'City-State':
      return {
        profile: 'parliamentary',
        leaderTitle: 'Magistrate',
        successionLaw: 'Civic Council Ballot',
        executiveAuthority: 50,
        parliamentAuthority: 76,
        judicialIndependence: 70,
        decentralization: 20,
        hasElections: true,
        electionCycleYears: 3,
        baseAristocraticPrivilege: 38,
        baseEliteRivalry: 30,
      };
  }
}

const INSTITUTION_DEFS: Array<{ kind: InstitutionKind; label: string; baseFunding: number }> = [
  { kind: 'parliament', label: 'National Assembly / Parliament', baseFunding: 6 },
  { kind: 'cabinet', label: 'Executive Cabinet', baseFunding: 6 },
  { kind: 'ministries', label: 'Domestic Ministries', baseFunding: 12 },
  { kind: 'regional_governors', label: 'Regional Governors', baseFunding: 10 },
  { kind: 'courts', label: 'Supreme Courts & Magistracy', baseFunding: 7 },
  { kind: 'central_bank', label: 'Monetary & Central Bank', baseFunding: 6 },
  { kind: 'treasury', label: 'Treasury & Revenue Office', baseFunding: 9 },
  { kind: 'military_command', label: 'High Military Command', baseFunding: 18 },
  { kind: 'civil_service', label: 'Civil Service Bureaucracy', baseFunding: 8 },
  { kind: 'intelligence', label: 'State Intelligence Bureau', baseFunding: 5 },
  { kind: 'public_health', label: 'Public Health Authority', baseFunding: 6 },
  { kind: 'research_institutions', label: 'National Academies & Research', baseFunding: 7 },
];

export function createInitialInstitutions(k: Kingdom, owned: Territory[]): InstitutionalState {
  const rule = getGovernmentRule(k.government);
  const institutions: InstitutionRecord[] = INSTITUTION_DEFS.map((def) => {
    let authority = 55;
    if (def.kind === 'parliament') authority = rule.parliamentAuthority;
    if (def.kind === 'courts') authority = rule.judicialIndependence;
    if (def.kind === 'regional_governors') authority = rule.decentralization;
    if (def.kind === 'military_command') authority = k.government.includes('Military') ? 92 : 64;
    if (def.kind === 'central_bank') authority = k.techLevel >= 6 ? 72 : 35;

    return {
      kind: def.kind,
      label: def.label,
      authority,
      efficiency: clamp(58 + k.techLevel * 4 - Math.round(k.corruption * 0.45), 25, 95),
      loyalty: clamp(k.stability, 25, 95),
      fundingShare: def.baseFunding,
      activePolicy:
        def.kind === 'treasury'
          ? `Maintaining ${k.taxRate}% statutory tax collection`
          : def.kind === 'military_command'
          ? k.status === 'at_war'
            ? 'Active theater command & logistics'
            : 'Standing frontier readiness'
          : def.kind === 'public_health'
          ? 'Civic sanitation & granary inspection'
          : 'Routine portfolio administration',
      recommendation:
        k.stability < 50
          ? 'Stabilize domestic order before foreign campaigns'
          : k.treasury < 400
          ? 'Restrain expenditures and audit revenue'
          : 'Maintain balanced realm growth',
    };
  });

  return {
    authorityProfile: rule.profile,
    vetoPower: Math.max(10, Math.min(95, 100 - rule.executiveAuthority + Math.round(rule.parliamentAuthority * 0.35))),
    judicialIndependence: rule.judicialIndependence,
    decentralization: clamp(rule.decentralization + Math.min(15, owned.length * 2), 10, 95),
    eliteOpposition: clamp(rule.baseEliteRivalry + (100 - k.stability) * 0.25, 8, 90),
    constitutionalCrisisRisk: clamp(100 - k.stability - rule.judicialIndependence * 0.1, 4, 85),
    institutions,
  };
}

export function ensureInstitutions(k: Kingdom, owned: Territory[]): InstitutionalState {
  if (!k.institutions || !Array.isArray(k.institutions.institutions) || k.institutions.institutions.length === 0) {
    k.institutions = createInitialInstitutions(k, owned);
  }
  return k.institutions;
}

const PARTY_TEMPLATES: Array<{ id: string; name: string; ideology: PartyIdeology }> = [
  { id: 'crown_order', name: 'Crown & Order Coalition', ideology: 'conservative' },
  { id: 'civic_reform', name: 'Civic Reform League', ideology: 'liberal' },
  { id: 'national_front', name: 'Sovereign Vanguard', ideology: 'nationalist' },
  { id: 'labor_union', name: 'Guild & Labor Syndicate', ideology: 'socialist' },
  { id: 'scholars_bloc', name: 'Academy Technocrats', ideology: 'technocratic' },
  { id: 'sacred_conv', name: 'Sacred Conclave', ideology: 'clerical' },
];

export function createInitialPolitics(k: Kingdom, year: number): PoliticalState {
  const rule = getGovernmentRule(k.government);
  const rng = new SeededRNG(`${k.id}_${year}_politics`);
  const chosen = PARTY_TEMPLATES.slice(0, 5);
  const rawWeights = chosen.map((p) => {
    let w = rng.int(12, 32);
    if (k.government === 'Theocracy' && p.ideology === 'clerical') w += 35;
    if (k.government.includes('Republic') && p.ideology === 'liberal') w += 18;
    if (k.government.includes('Monarchy') && p.ideology === 'conservative') w += 20;
    if (k.government === 'One-Party State' && p.ideology === 'nationalist') w += 48;
    return w;
  });
  const totalW = rawWeights.reduce((a, b) => a + b, 1);

  const parties: PoliticalParty[] = chosen.map((tpl, i) => {
    const pct = Math.max(5, Math.round((rawWeights[i] / totalW) * 100));
    return {
      id: tpl.id,
      name: tpl.name,
      ideology: tpl.ideology,
      seatsPct: pct,
      supportPct: pct,
      inCoalition: i === 0,
    };
  });
  // Normalize seats to 100
  const seatDiff = 100 - parties.reduce((s, p) => s + p.seatsPct, 0);
  parties[0].seatsPct += seatDiff;
  parties.sort((a, b) => b.seatsPct - a.seatsPct);
  parties[0].inCoalition = true;
  if (parties[0].seatsPct < 51 && parties[1]) {
    parties[1].inCoalition = true;
  }

  const coalitionNames = parties.filter((p) => p.inCoalition).map((p) => p.name);
  const ministerFirsts = ['Valerius', 'Helena', 'Cassian', 'Miriam', 'Soren', 'Katarina'];
  const portfolios = ['Treasury & Finance', 'Defense & War', 'Interior & Law', 'Foreign Affairs', 'Science & Education'];

  return {
    parties,
    governingCoalition: coalitionNames,
    cabinetMinisters: portfolios.map((port, idx) => ({
      portfolio: port,
      ministerName: `Minister ${ministerFirsts[idx % ministerFirsts.length]} ${k.adjective.slice(0, 5)}`,
      partyName: coalitionNames[idx % coalitionNames.length] ?? parties[0].name,
      competence: rng.int(55, 88),
      loyalty: rng.int(58, 92),
    })),
    nextElectionYear: rule.hasElections ? year + rule.electionCycleYears : null,
    lastElectionYear: rule.hasElections ? year : null,
    publicApproval: clamp(Math.round((k.happiness + k.stability) / 2), 18, 92),
    patronage: clamp(Math.round(k.corruption * 1.15), 8, 85),
    aristocraticPrivilege: rule.baseAristocraticPrivilege,
    oppositionStrength: clamp(100 - parties[0].seatsPct, 12, 82),
    protestIntensity: clamp(Math.round((100 - k.happiness) * 0.65), 0, 90),
    strikeIntensity: 0,
    separatistPressure: 8,
    coupRisk: clamp(k.government.includes('Military') ? 22 : 8, 2, 75),
    revolutionRisk: clamp(Math.round((100 - k.stability) * 0.45), 2, 85),
    civilWarActive: false,
    regencyActive: k.ruler.age < 18,
    regencyEndsYear: k.ruler.age < 18 ? year + (18 - k.ruler.age) : null,
    royalMarriages: [],
    dynasticRivals: [],
    institutionalStability: clamp(k.stability, 20, 95),
  };
}

export function ensurePolitics(k: Kingdom, year: number): PoliticalState {
  if (!k.politics || !Array.isArray(k.politics.parties) || k.politics.parties.length === 0) {
    k.politics = createInitialPolitics(k, year);
  }
  return k.politics;
}

/**
 * Evaluates a Leadership (Level 1) proposed decision against Level 2 Institutions
 * according to the kingdom's GovernmentType authority mechanics.
 */
export function evaluateInstitutionalCheck(
  world: WorldState,
  k: Kingdom,
  decision: AIDecision
): {
  outcome: 'approved' | 'modified' | 'rejected' | 'delayed' | 'constitutional_crisis';
  decision: AIDecision;
  body: string;
  note: string;
} {
  const owned = world.territories.filter((t) => t.ownerId === k.id);
  const inst = ensureInstitutions(k, owned);
  const pol = ensurePolitics(k, world.year);
  const rule = getGovernmentRule(k.government);

  // Survival / hold_steady actions are always fast-tracked
  if (decision.action === 'hold_steady' || decision.action === 'boost_agriculture') {
    return {
      outcome: 'approved',
      decision,
      body: 'Cabinet',
      note: 'Routine national priority approved smoothly by the executive cabinet.',
    };
  }

  const rng = new SeededRNG(`${world.config.seed}_${world.year}_${k.id}_${decision.action}_check`);

  // Check Parliamentary / Constitutional restraint on war or tax hikes
  const highImpact =
    decision.action === 'declare_war' ||
    decision.action === 'change_taxation' ||
    decision.action === 'demand_territory';

  if (highImpact && rule.parliamentAuthority >= 68) {
    const coalitionSupport = pol.parties
      .filter((p) => p.inCoalition)
      .reduce((s, p) => s + p.seatsPct, 0);
    const approvalScore = coalitionSupport * 0.6 + pol.publicApproval * 0.4;

    if (decision.action === 'declare_war' && (approvalScore < 48 || (pol.publicApproval < 42 && pol.oppositionStrength >= 30))) {
      // Parliament blocks reckless offensive war!
      return {
        outcome: 'rejected',
        decision,
        body: 'Parliament',
        note: `Parliament vetoed war mobilization (${Math.round(approvalScore)}% coalition backing).`,
      };
    }

    if (decision.action === 'change_taxation' && (decision.taxRate ?? k.taxRate) > k.taxRate + 3 && approvalScore < 55) {
      const moderatedTax = Math.min(28, k.taxRate + 2);
      return {
        outcome: 'modified',
        decision: { ...decision, taxRate: moderatedTax },
        body: 'Parliament & Treasury',
        note: `Assembly scaled back the tax hike to ${moderatedTax}% after fiscal debate.`,
      };
    }
  }

  // Military Junta consensus check
  if (rule.profile === 'council_consensus' && decision.action === 'declare_war') {
    const milCmd = inst.institutions.find((i) => i.kind === 'military_command');
    if (milCmd && milCmd.loyalty < 42) {
      return {
        outcome: 'delayed',
        decision: { ...decision, action: 'recruit_troops', edictTitle: 'Joint Command Mobilization Review' },
        body: 'Military Council',
        note: 'Senior officers required frontier readiness build-up before approving war.',
      };
    }
  }

  // Dictatorship / Autocracy elite friction if stability & legitimacy collapse
  if (rule.profile === 'autocratic' && inst.eliteOpposition >= 72 && k.ruler.legitimacy < 40 && rng.chance(0.28)) {
    inst.constitutionalCrisisRisk = Math.min(95, inst.constitutionalCrisisRisk + 12);
    return {
      outcome: 'constitutional_crisis',
      decision,
      body: 'High Court & Aristocratic Factions',
      note: 'Senior elites openly challenged royal decree, sparking a constitutional crisis.',
    };
  }

  // Courts check unlawful fiscal seizures
  if (decision.action === 'change_taxation' && (decision.taxRate ?? 15) > 29 && rule.judicialIndependence >= 65) {
    return {
      outcome: 'modified',
      decision: { ...decision, taxRate: 26 },
      body: 'Supreme Court',
      note: 'Constitutional Court capped emergency tax rate at 26%.',
    };
  }

  return {
    outcome: 'approved',
    decision,
    body: rule.parliamentAuthority >= 60 ? 'Parliament & Cabinet' : 'Executive Council',
    note: `Ratified under ${k.government} authority rules.`,
  };
}

function transitionGovernment(
  world: WorldState,
  k: Kingdom,
  newGov: GovernmentType,
  reason: string,
  addChronicleFn: (w: WorldState, ev: Omit<ChronicleEvent, 'id'>) => void
) {
  const prevGov = k.government;
  if (prevGov === newGov) return;
  const rule = getGovernmentRule(newGov);
  k.government = newGov;
  k.successionLaw = rule.successionLaw;
  k.ruler.title = rule.leaderTitle;
  k.ruler.legitimacy = clamp(k.ruler.legitimacy + 12, 35, 95);
  k.stability = clamp(k.stability + 8, 20, 95);

  const owned = world.territories.filter((t) => t.ownerId === k.id);
  k.institutions = createInitialInstitutions(k, owned);
  k.politics = createInitialPolitics(k, world.year);

  recordSuccessionMemory({
    worldYear: world.year,
    kingdom: k,
    previousRulerName: `${prevGov} Order`,
  });

  addChronicleFn(world, {
    year: world.year,
    type: 'succession',
    title: `Regime Transition in ${k.name}: ${newGov}`,
    description: `${reason} ${k.name} transitioned from ${prevGov} to ${newGov}.`,
    location: k.capitalName,
    kingdomIds: [k.id],
    consequence: `Constitutional order reformed; institutions rebalanced.`,
  });
}

/**
 * Runs annual Level 2 Institution maintenance & Part 3 Political Dynamics
 * (elections, coalitions, approval, protests, coups, revolutions, dynastic marriages, regime evolution).
 */
export function stepPoliticsAndInstitutions(
  world: WorldState,
  k: Kingdom,
  owned: Territory[],
  rng: SeededRNG,
  unrestPressure: number,
  addChronicleFn: (w: WorldState, ev: Omit<ChronicleEvent, 'id'>) => void
): { institutionalEfficiency: number; civilWarTaxPenalty: number } {
  const inst = ensureInstitutions(k, owned);
  const pol = ensurePolitics(k, world.year);
  const rule = getGovernmentRule(k.government);

  // Sync Regency expiration
  if (pol.regencyActive && pol.regencyEndsYear && world.year >= pol.regencyEndsYear) {
    pol.regencyActive = false;
    pol.regencyEndsYear = null;
    k.ruler.legitimacy = clamp(k.ruler.legitimacy + 10, 30, 95);
  }

  // Update institution performance & recommendations locally (Level 2)
  let effSum = 0;
  for (const rec of inst.institutions) {
    const corrDrag = k.corruption * 0.32;
    const targetEff = clamp(Math.round(52 + k.techLevel * 4.2 + (rec.fundingShare * 0.9) - corrDrag), 20, 98);
    rec.efficiency = Math.round(rec.efficiency * 0.8 + targetEff * 0.2);
    rec.loyalty = clamp(Math.round(rec.loyalty * 0.82 + (k.stability * 0.18)), 15, 98);
    if (rec.kind === 'public_health') {
      rec.recommendation =
        (k.health?.activeOutbreaks.length ?? 0) > 0
          ? 'Expand quarantine & medical funding immediately'
          : 'Maintain urban sanitation standards';
    } else if (rec.kind === 'treasury') {
      rec.recommendation =
        (k.economy?.publicDebt ?? 0) > (k.economy?.gdp ?? 1000) * 0.8
          ? 'Issue austerity & restrain military spending'
          : 'Treasury balance healthy';
    }
    effSum += rec.efficiency;
  }
  const institutionalEfficiency = Math.round(effSum / Math.max(1, inst.institutions.length));

  // Public approval & opposition tracking
  const econBoost = k.lastTreasuryDelta > 0 ? 6 : -6;
  const approvalTarget = clamp(
    Math.round(k.happiness * 0.6 + k.stability * 0.3 + econBoost - k.corruption * 0.28 - unrestPressure),
    10,
    96
  );
  pol.publicApproval = Math.round(pol.publicApproval * 0.72 + approvalTarget * 0.28);
  pol.patronage = clamp(Math.round(k.corruption * 1.1), 5, 90);
  pol.protestIntensity = clamp(
    Math.round(unrestPressure * 2.5 + Math.max(0, 55 - pol.publicApproval) * 0.85),
    0,
    95
  );
  pol.strikeIntensity = k.society?.activeStrike ? clamp(pol.strikeIntensity + 15, 25, 90) : Math.max(0, pol.strikeIntensity - 12);
  pol.separatistPressure = clamp(
    Math.round((owned.length > 4 ? (owned.length - 4) * 5 : 2) + (100 - k.stability) * 0.4 - rule.decentralization * 0.15),
    2,
    95
  );

  // Scheduled Elections in democratic / semi-constitutional / council regimes
  if (rule.hasElections && pol.nextElectionYear !== null && world.year >= pol.nextElectionYear) {
    pol.lastElectionYear = world.year;
    pol.nextElectionYear = world.year + rule.electionCycleYears;

    // Shift party seats based on approval, war, tech, and society
    for (const p of pol.parties) {
      let swing = rng.int(-6, 7);
      if (p.inCoalition) swing += pol.publicApproval >= 55 ? 4 : -7;
      if (!p.inCoalition && pol.publicApproval < 48) swing += 6;
      if (p.ideology === 'technocratic' && k.techLevel >= 6) swing += 3;
      if (p.ideology === 'nationalist' && k.status === 'at_war') swing += 5;
      p.supportPct = clamp(p.supportPct + swing, 4, 65);
    }
    const tot = pol.parties.reduce((s, p) => s + p.supportPct, 0);
    for (const p of pol.parties) {
      p.seatsPct = Math.max(3, Math.round((p.supportPct / Math.max(1, tot)) * 100));
      p.inCoalition = false;
    }
    pol.parties.sort((a, b) => b.seatsPct - a.seatsPct);
    let coalSeats = 0;
    const newCoal: string[] = [];
    for (const p of pol.parties) {
      p.inCoalition = true;
      newCoal.push(p.name);
      coalSeats += p.seatsPct;
      if (coalSeats >= 52) break;
    }
    pol.governingCoalition = newCoal;
    pol.oppositionStrength = clamp(100 - coalSeats, 10, 70);

    // Update leader if opposition won plurality
    const leaderParty = pol.parties[0];
    if (leaderParty && rng.chance(0.55)) {
      const oldRuler = `${k.ruler.title} ${k.ruler.name}`;
      k.ruler.name = `${rng.pick(['Elena', 'Marcus', 'Nadia', 'Tariq', 'Soren', 'Katarina'])} ${rng.pick(['Vance', 'Solari', 'Castell', 'Moreau'])}`;
      k.ruler.age = rng.int(34, 58);
      k.ruler.legitimacy = clamp(65 + Math.round(leaderParty.seatsPct * 0.4), 55, 95);
      recordSuccessionMemory({ worldYear: world.year, kingdom: k, previousRulerName: oldRuler });
    }
    for (const cab of pol.cabinetMinisters) {
      cab.partyName = newCoal[0] ?? pol.parties[0].name;
      cab.competence = clamp(cab.competence + rng.int(-4, 5), 40, 96);
    }
  }

  // Royal Marriage Diplomacy (dynastic states)
  if (
    (k.government.includes('Monarchy') || k.government === 'Empire') &&
    pol.royalMarriages.length < 3 &&
    rng.chance(0.03)
  ) {
    const eligible = world.kingdoms.filter(
      (o) =>
        o.id !== k.id &&
        o.status !== 'collapsed' &&
        (o.government.includes('Monarchy') || o.government === 'Empire') &&
        !pol.royalMarriages.some((m) => m.partnerKingdomId === o.id)
    );
    if (eligible.length > 0) {
      const partner = rng.pick(eligible);
      pol.royalMarriages.push({ partnerKingdomId: partner.id, partnerKingdomName: partner.name, year: world.year });
      const rel = world.relations.find(
        (r) => (r.kingdomAId === k.id && r.kingdomBId === partner.id) || (r.kingdomAId === partner.id && r.kingdomBId === k.id)
      );
      if (rel) rel.score = Math.min(100, rel.score + 12);
    }
  }

  // Dynamic Coup, Revolution, Civil War & Regime Transitions
  pol.coupRisk = clamp(
    Math.round((100 - k.stability) * 0.45 + (100 - k.military.morale) * 0.25 + (k.corruption * 0.2) - (rule.parliamentAuthority * 0.25)),
    2,
    90
  );
  pol.revolutionRisk = clamp(
    Math.round(pol.protestIntensity * 0.55 + pol.strikeIntensity * 0.25 + (100 - pol.publicApproval) * 0.35 - k.stability * 0.25),
    2,
    92
  );
  pol.institutionalStability = clamp(Math.round((institutionalEfficiency + k.stability + k.ruler.legitimacy) / 3), 10, 98);

  // Organic constitutional transitions
  if (
    (k.government === 'Absolute Monarchy' || k.government === 'Monarchy') &&
    k.techLevel >= 6 &&
    pol.protestIntensity >= 55 &&
    pol.oppositionStrength >= 45 &&
    rng.chance(0.14)
  ) {
    transitionGovernment(
      world,
      k,
      'Constitutional Monarchy',
      `Reformist assemblies compelled the crown to sign a constitutional charter in ${k.capitalName}.`,
      addChronicleFn
    );
  } else if (
    k.government.includes('Republic') &&
    pol.coupRisk >= 62 &&
    k.stability < 36 &&
    rng.chance(0.12)
  ) {
    transitionGovernment(
      world,
      k,
      'Military Junta',
      `Senior officers dissolved the civilian assembly amid severe instability.`,
      addChronicleFn
    );
  } else if (pol.revolutionRisk >= 76 && k.stability < 28 && rng.chance(0.16)) {
    const postRev: GovernmentType = k.techLevel >= 6 ? 'Parliamentary Republic' : 'Revolutionary Government';
    recordRebellionOrSecessionMemory({
      worldYear: world.year,
      eventKey: `rev_${k.id}_${world.year}`,
      parent: k,
      location: k.capitalName,
    });
    transitionGovernment(
      world,
      k,
      postRev,
      `A sweeping popular revolution overturned the old regime in ${k.capitalName}.`,
      addChronicleFn
    );
  } else if (k.government.includes('Monarchy') && k.ruler.age > 65 && k.corruption > 40 && pol.coupRisk > 58 && rng.chance(0.05)) {
    // Abstract political assassination / succession crisis
    const victimName = `${k.ruler.title} ${k.ruler.name}`;
    k.ruler.name = `${rng.pick(['Valerius', 'Lyra', 'Darius', 'Octavia'])} ${k.ruler.name.split(' ').slice(-1)[0] || 'Vance'}`;
    k.ruler.age = rng.int(15, 36);
    if (k.ruler.age < 18) {
      pol.regencyActive = true;
      pol.regencyEndsYear = world.year + (18 - k.ruler.age);
    }
    k.stability = clamp(k.stability - 12, 10, 100);
    recordSuccessionMemory({ worldYear: world.year, kingdom: k, previousRulerName: victimName });
    addChronicleFn(world, {
      year: world.year,
      type: 'assassination',
      title: `Court Assassination Shakes ${k.name}`,
      description: `${victimName} fell victim to factional intrigue in ${k.capitalName}, triggering a tense succession.`,
      location: k.capitalName,
      kingdomIds: [k.id],
      consequence: pol.regencyActive ? `Regency council installed until ${pol.regencyEndsYear} A.F.` : `Succession contested.`,
    });
  }

  // Civil war state when separatists or revolutions boil over without immediate regime overthrow
  if (!pol.civilWarActive && pol.revolutionRisk >= 72 && k.stability < 30 && rng.chance(0.15)) {
    pol.civilWarActive = true;
  } else if (pol.civilWarActive && k.stability >= 55) {
    pol.civilWarActive = false;
  }

  const civilWarTaxPenalty = pol.civilWarActive ? 0.72 : 1.0;
  return { institutionalEfficiency, civilWarTaxPenalty };
}
