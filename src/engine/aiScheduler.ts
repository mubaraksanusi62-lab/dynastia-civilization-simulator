import { AIDecision, AIProviderId, Kingdom, KingdomAIBudget, WorldState } from './types';

export interface ConsultationCheck {
  shouldCallAI: boolean;
  reason: string;
}

export function ensureKingdomAIBudget(k: Kingdom, currentYear: number): KingdomAIBudget {
  if (!k.aiConfig.budget) {
    k.aiConfig.budget = {
      maxCallsPerDecade: 4,
      callsThisDecade: 0,
      decadeStartYear: currentYear,
      lastConsultedYear: currentYear,
      lastConsultReason: 'Initial charter',
      tokensUsed: 0,
      estimatedCostUsd: 0,
    };
  }
  const b = k.aiConfig.budget;
  if (currentYear - b.decadeStartYear >= 10) {
    b.decadeStartYear = currentYear;
    b.callsThisDecade = 0;
  }
  return b;
}

/**
 * Determines whether Level 1 AI Leadership genuinely needs to be consulted this year.
 * Level 2 Institutions handle routine administration locally, conserving API budgets and preventing rate-limit exhaustion.
 */
export function evaluateLeadershipConsultation(world: WorldState, k: Kingdom): ConsultationCheck {
  if (k.status === 'collapsed') {
    return { shouldCallAI: false, reason: 'Kingdom collapsed' };
  }
  const budget = ensureKingdomAIBudget(k, world.year);

  const hasCloudProvider =
    k.aiConfig.enabled && (k.aiConfig.provider === 'openrouter' || k.aiConfig.provider === 'nvidia');
  const hasSecondaryCloud =
    k.aiConfig.secondaryProvider === 'openrouter' || k.aiConfig.secondaryProvider === 'nvidia';

  if (!hasCloudProvider && !hasSecondaryCloud) {
    return { shouldCallAI: false, reason: 'Local governance mode' };
  }

  if (k.aiConfig.cooldownUntilYear && world.year < k.aiConfig.cooldownUntilYear) {
    return {
      shouldCallAI: false,
      reason: `Provider cooldown until ${k.aiConfig.cooldownUntilYear} A.F. (Level 2 institutions governing)`,
    };
  }

  if (budget.callsThisDecade >= budget.maxCallsPerDecade) {
    return {
      shouldCallAI: false,
      reason: `Decade AI budget reached (${budget.callsThisDecade}/${budget.maxCallsPerDecade}); institutions executing existing strategy`,
    };
  }

  // Event-triggered national emergencies requiring Level 1 AI leadership
  const activeWars = world.wars.filter(
    (w) => w.status === 'active' && (w.attackerId === k.id || w.defenderId === k.id)
  );
  const yearsSinceConsult = world.year - budget.lastConsultedYear;

  if (activeWars.length > 0 && yearsSinceConsult >= 2) {
    return { shouldCallAI: true, reason: 'Wartime strategic review' };
  }
  if ((k.stability < 35 || k.politics?.civilWarActive) && yearsSinceConsult >= 2) {
    return { shouldCallAI: true, reason: 'National political crisis' };
  }
  if ((k.health?.activeOutbreaks.some((o) => o.scale === 'pandemic') || (k.economy?.inDefault ?? false)) && yearsSinceConsult >= 2) {
    return { shouldCallAI: true, reason: 'Economic or public health emergency' };
  }

  // Scheduled periodic strategic review
  if (world.year % Math.max(1, world.aiSettings.decisionIntervalYears) === 0 && yearsSinceConsult >= world.aiSettings.decisionIntervalYears) {
    return { shouldCallAI: true, reason: 'Scheduled strategic review' };
  }

  return { shouldCallAI: false, reason: 'Handled locally by Level 2 Government Institutions' };
}

/**
 * Generates a deterministic deduplication signature so identical world contexts aren't re-queried.
 */
export function buildContextSignature(world: WorldState, k: Kingdom): string {
  const activeWarCount = world.wars.filter(
    (w) => w.status === 'active' && (w.attackerId === k.id || w.defenderId === k.id)
  ).length;
  return [
    world.id,
    k.id,
    k.government,
    k.ruler.personality,
    Math.floor(k.treasury / 250),
    Math.floor(k.stability / 10),
    Math.floor(k.food / 400),
    k.techTree?.subEraIndex ?? k.techLevel,
    activeWarCount,
    k.economy?.inDefault ? 1 : 0,
    k.health?.activeOutbreaks.length ?? 0,
  ].join('|');
}

const VALID_ACTIONS = new Set<AIDecision['action']>([
  'construct_building',
  'improve_infrastructure',
  'boost_agriculture',
  'change_taxation',
  'recruit_troops',
  'research_tech',
  'establish_trade',
  'negotiate_alliance',
  'demand_territory',
  'declare_war',
  'offer_peace',
  'suppress_rebellion',
  'expand_settlements',
  'hold_steady',
]);

export function validateStructuredDecisionJson(raw: unknown): AIDecision | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.action !== 'string' || !VALID_ACTIONS.has(obj.action as AIDecision['action'])) {
    return null;
  }
  return {
    action: obj.action as AIDecision['action'],
    targetKingdomId: typeof obj.targetKingdomId === 'string' ? obj.targetKingdomId.slice(0, 80) : undefined,
    buildingType: typeof obj.buildingType === 'string' ? (obj.buildingType as AIDecision['buildingType']) : undefined,
    taxRate: typeof obj.taxRate === 'number' && Number.isFinite(obj.taxRate) ? Math.max(5, Math.min(35, obj.taxRate)) : undefined,
    discipline: typeof obj.discipline === 'string' ? (obj.discipline as AIDecision['discipline']) : undefined,
    reasoning:
      typeof obj.reasoning === 'string' && obj.reasoning.trim().length > 0
        ? obj.reasoning.trim().slice(0, 220)
        : 'Strategic council directive.',
    edictTitle:
      typeof obj.edictTitle === 'string' && obj.edictTitle.trim().length > 0
        ? obj.edictTitle.trim().slice(0, 90)
        : 'National Strategic Directive',
  };
}

export function getEligibleFailoverChain(k: Kingdom, world: WorldState): Array<{ provider: AIProviderId; model: string }> {
  const chain: Array<{ provider: AIProviderId; model: string }> = [];
  if (k.aiConfig.enabled && (k.aiConfig.provider === 'openrouter' || k.aiConfig.provider === 'nvidia')) {
    chain.push({ provider: k.aiConfig.provider, model: k.aiConfig.model });
  }
  const secProv = k.aiConfig.secondaryProvider ?? world.aiSettings.secondaryProvider;
  const secModel = k.aiConfig.secondaryModel ?? world.aiSettings.secondaryModel;
  if (secProv && (secProv === 'openrouter' || secProv === 'nvidia') && secProv !== k.aiConfig.provider) {
    chain.push({
      provider: secProv,
      model: secModel || (secProv === 'openrouter' ? 'qwen/qwen-2.5-72b-instruct' : 'nvidia/nemotron-3.5-lightning-30b-a3b'),
    });
  }
  return chain;
}
