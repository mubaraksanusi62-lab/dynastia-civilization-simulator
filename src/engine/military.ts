import { getSubEraInfo, mapLegacyTierToSubEra } from './tech';
import { Kingdom, MilitaryDoctrine, MilitaryExtendedState, WorldState } from './types';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function deriveArmamentStageName(subEraIndex: number): {
  armamentTierName: string;
  navalClass: string;
  aviationLevel: number;
  cyberEwLevel: number;
} {
  if (subEraIndex <= 4) return { armamentTierName: 'Spears, Bows & Leather Shields', navalClass: 'Reed & Dugout Skiffs', aviationLevel: 0, cyberEwLevel: 0 };
  if (subEraIndex <= 7) return { armamentTierName: 'Bronze Phalanx & War Chariots', navalClass: 'Oared Bronze Galleys', aviationLevel: 0, cyberEwLevel: 0 };
  if (subEraIndex <= 11) return { armamentTierName: 'Iron Legions & Torsion Siege', navalClass: 'Triremes & Quinqueremes', aviationLevel: 0, cyberEwLevel: 0 };
  if (subEraIndex <= 14) return { armamentTierName: 'Crossbows, Plate & Trebuchets', navalClass: 'Cogs & War Carracks', aviationLevel: 0, cyberEwLevel: 0 };
  if (subEraIndex <= 20) return { armamentTierName: 'Muskets, Pike & Blackpowder Artillery', navalClass: 'Ships of the Line', aviationLevel: 0, cyberEwLevel: 0 };
  if (subEraIndex <= 23) return { armamentTierName: 'Industrial Rifles, Machine Guns & Ironclads', navalClass: 'Steam Ironclads', aviationLevel: 0, cyberEwLevel: 0 };
  if (subEraIndex === 24) return { armamentTierName: 'Mechanized Infantry, Armor & Dreadnoughts', navalClass: 'Dreadnought Battleships', aviationLevel: 1, cyberEwLevel: 0 };
  if (subEraIndex === 25) return { armamentTierName: 'Combined Arms Armor, Submarines & Air Wings', navalClass: 'Carriers & Submarines', aviationLevel: 2, cyberEwLevel: 1 };
  if (subEraIndex === 26) return { armamentTierName: 'Jet Aviation, Radar & Strategic Deterrence', navalClass: 'Missile Cruisers & Nuclear Subs', aviationLevel: 3, cyberEwLevel: 2 };
  if (subEraIndex <= 29) return { armamentTierName: 'Guided Missiles, Electronic Warfare & Precision', navalClass: 'Aegis Strike Fleets', aviationLevel: 4, cyberEwLevel: 4 };
  return { armamentTierName: 'Autonomous Precision & Multi-Domain Defense', navalClass: 'Unmanned & Orbital-Linked Fleets', aviationLevel: 5, cyberEwLevel: 5 };
}

export function createInitialMilitaryExtended(k: Kingdom): MilitaryExtendedState {
  const subEra = k.techTree?.subEraIndex ?? mapLegacyTierToSubEra(k.techLevel);
  const stage = deriveArmamentStageName(subEra);
  const gov = k.government;
  let doctrine: MilitaryDoctrine = 'phalanx_wall';
  if (subEra >= 26) doctrine = 'strategic_deterrence';
  else if (subEra >= 24) doctrine = 'combined_arms';
  else if (subEra >= 18) doctrine = 'line_artillery';
  else if (subEra >= 12) doctrine = 'pike_and_shot';
  else if (gov === 'Tribal Confederation') doctrine = 'levy_horde';

  return {
    ...stage,
    doctrine,
    officerTraining: clamp(45 + k.techLevel * 4, 20, 95),
    logistics: clamp(48 + k.infrastructure.roads * 5 + k.techLevel * 3, 20, 95),
    ammunitionReserves: clamp(78, 20, 100),
    equipmentMaintenance: clamp(75, 20, 100),
    industrialCapacity: clamp(20 + k.infrastructure.factories * 12 + k.infrastructure.workshops * 6, 10, 98),
    conscriptionRate: k.status === 'at_war' ? 6 : 3,
    readiness: clamp(Math.round((k.military.morale + 70) / 2), 20, 98),
    intelligenceCapability: clamp(32 + k.techLevel * 5, 15, 95),
    deterrenceIndex: clamp(subEra >= 26 ? 65 : Math.round(k.techLevel * 4), 5, 98),
    nuclearProgram: subEra >= 26 ? 'energy' : 'none',
    bioPreparedness: clamp(25 + k.infrastructure.hospitals * 8 + k.techLevel * 4, 15, 96),
    armsTreatySigned: false,
  };
}

export function ensureMilitaryExtended(k: Kingdom): MilitaryExtendedState {
  if (!k.militaryExtended || !k.militaryExtended.armamentTierName) {
    k.militaryExtended = createInitialMilitaryExtended(k);
  }
  return k.militaryExtended;
}

/**
 * Updates military readiness, ammunition, equipment maintenance, defense industrial capacity,
 * and abstract geopolitical strategic capabilities (deterrence, nuclear energy/deterrence treaties, bio preparedness).
 * Strictly simulates policy/geopolitics without any real-world weapon/agent engineering instructions.
 */
export function stepMilitarySystem(world: WorldState, k: Kingdom): { combatEffectivenessMult: number } {
  const mx = ensureMilitaryExtended(k);
  const subEra = k.techTree?.subEraIndex ?? mapLegacyTierToSubEra(k.techLevel);
  const stage = deriveArmamentStageName(subEra);
  mx.armamentTierName = stage.armamentTierName;
  mx.navalClass = stage.navalClass;
  mx.aviationLevel = stage.aviationLevel;
  mx.cyberEwLevel = stage.cyberEwLevel;

  const budgetMilPct = k.economy?.budget.military ?? 26;
  const ironCount = k.stockpiles?.iron ?? k.resources.iron;
  const oilCount = k.stockpiles?.petroleum ?? 0;
  const uraniumCount = k.stockpiles?.uranium ?? 0;

  mx.industrialCapacity = clamp(
    Math.round(18 + k.infrastructure.factories * 14 + k.infrastructure.workshops * 6 + k.techLevel * 3),
    8,
    99
  );
  mx.logistics = clamp(
    Math.round(32 + k.infrastructure.roads * 5 + (subEra >= 21 ? 15 : 0) + budgetMilPct * 0.6),
    15,
    98
  );
  mx.officerTraining = clamp(
    Math.round(35 + k.infrastructure.universities * 5 + k.techLevel * 4 + budgetMilPct * 0.5),
    20,
    98
  );

  // Ammunition & equipment maintenance drain during war, replenish in peace if funded & supplied
  const funded = k.treasury > 150 && !k.economy?.inDefault;
  const supplyHealth = (ironCount > 15 ? 1 : 0.65) * (subEra >= 24 && oilCount <= 0 ? 0.8 : 1.0);
  if (k.status === 'at_war') {
    mx.ammunitionReserves = clamp(Math.round(mx.ammunitionReserves - 9 + (funded ? 5 * supplyHealth : 0)), 10, 100);
    mx.equipmentMaintenance = clamp(Math.round(mx.equipmentMaintenance - 6 + (funded ? 4 * supplyHealth : 0)), 15, 100);
  } else {
    mx.ammunitionReserves = clamp(Math.round(mx.ammunitionReserves + (funded ? 7 : -2)), 15, 100);
    mx.equipmentMaintenance = clamp(Math.round(mx.equipmentMaintenance + (funded ? 6 : -3)), 15, 100);
  }

  // Intelligence & readiness
  mx.intelligenceCapability = clamp(
    Math.round(25 + (k.institutions?.institutions.find((i) => i.kind === 'intelligence')?.efficiency ?? 50) * 0.5 + mx.cyberEwLevel * 5),
    15,
    98
  );
  mx.readiness = clamp(
    Math.round((k.military.morale * 0.3 + mx.ammunitionReserves * 0.25 + mx.equipmentMaintenance * 0.25 + mx.logistics * 0.2) * (funded ? 1 : 0.82)),
    15,
    99
  );

  // Abstract strategic nuclear/bio policy states (geopolitical simulation only)
  const eraInfo = getSubEraInfo(subEra);
  if (eraInfo.index >= 26 && uraniumCount > 5) {
    if (mx.nuclearProgram === 'none') {
      mx.nuclearProgram = 'research';
    } else if (mx.nuclearProgram === 'research' && mx.industrialCapacity >= 55) {
      mx.nuclearProgram = k.ruler.personality === 'militaristic' || k.ruler.personality === 'defensive' ? 'deterrent' : 'energy';
    }
  }
  mx.bioPreparedness = clamp(
    Math.round(20 + (k.health?.publicHealthCapacity ?? 30) * 0.65 + k.infrastructure.hospitals * 4),
    10,
    99
  );

  // Arms race & treaty awareness with rivals
  const hasHostileNuclearRival = world.kingdoms.some(
    (o) => o.id !== k.id && o.status !== 'collapsed' && o.militaryExtended?.nuclearProgram === 'deterrent'
  );
  if (hasHostileNuclearRival && mx.nuclearProgram === 'energy' && k.ruler.personality === 'defensive' && !mx.armsTreatySigned && uraniumCount > 10) {
    mx.nuclearProgram = 'deterrent';
  }

  mx.deterrenceIndex = clamp(
    Math.round(
      (mx.readiness * 0.35 + mx.officerTraining * 0.2 + mx.industrialCapacity * 0.25) *
        (mx.nuclearProgram === 'deterrent' ? 1.35 : 1.0)
    ),
    10,
    100
  );

  const combatEffectivenessMult = Number(
    clamp((mx.readiness / 75) * (0.75 + mx.officerTraining / 400) * (0.8 + mx.logistics / 500), 0.55, 1.55).toFixed(2)
  );
  return { combatEffectivenessMult };
}
