// The rule list, the saved state (one world setting), presets, and how each rule is carried out ("path").
//
// State: game.settings "house-rules-engine.rules" = { <ruleId>: { enabled, params: {...} } }. World scope, so each
// world has its own rules (WoW can run Hardcore while another campaign runs Standard).

export const MODULE_ID = "house-rules-engine";

export const midiActive = () => !!game.modules.get("midi-qol")?.active;
export const daeActive = () => !!game.modules.get("dae")?.active;

/**
 * Every rule, in the order the windows show them.
 *  - summary: one line for the GM window; party: what players are told on the rules page.
 *  - params:  { key: { label, type: "number"|"text", default, min, max, step, hint } }
 *  - built:   false for rules planned but not built yet (shown, can't be switched on).
 */
export const RULES = [
  { id: "brutalCrits", name: "Brutal critical hits", built: true,
    summary: "A critical hit deals the maximum on its normal damage dice, plus one extra roll of those dice.",
    party: "Critical hits hurt: the normal damage dice count as their maximum, and you roll the extra critical dice on top.",
    params: {} },
  { id: "lingeringDeathSaves", name: "Lingering death saves", built: true,
    summary: "Failed death saves stay until a long rest. Healing or stabilizing doesn't clear them.",
    party: "Failed death saves stay with you until you finish a long rest, even after you're healed or stabilized. Three failures, whenever they add up, and you die.",
    params: {} },
  { id: "dawnDurations", name: "Until dawn", built: true,
    summary: "An \"Until dawn\" box on effects; tagged effects end when the world clock passes the dawn hour.",
    party: "Some effects last until dawn: they end when the sun rises, whether or not you rest.",
    params: { dawnHour: { label: "Dawn hour", type: "number", default: 6, min: 0, max: 23, step: 1, hint: "Hour of the day (0-23) when \"until dawn\" effects end." } } },
  { id: "saveExtremes", name: "Save extremes", built: true,
    summary: "Against damage: a natural 1 on the save doubles the damage, a natural 20 takes none.",
    party: "When a saving throw is against damage, a natural 1 doubles the damage you take and a natural 20 means you take none.",
    params: {} },
  { id: "rests", name: "Long rests need the GM", built: true,
    summary: "Players request long rests; the GM rates the spot's safety and the rest can be interrupted (no benefit, plus an encounter).",
    party: "A long rest has to be approved by the GM. Where you rest matters: the wilder the place, the likelier you're interrupted, and an interrupted rest gives no benefit.",
    params: {
      chance_town: { label: "Town: interruption %", type: "number", default: 0, min: 0, max: 100, step: 5 },
      chance_safe: { label: "Safe: interruption %", type: "number", default: 10, min: 0, max: 100, step: 5 },
      chance_wild: { label: "Wild: interruption %", type: "number", default: 30, min: 0, max: 100, step: 5 },
      chance_hostile: { label: "Hostile: interruption %", type: "number", default: 60, min: 0, max: 100, step: 5 },
      tableAll: { label: "Encounter table", type: "text", default: "", hint: "A RollTable name or UUID, used for every rating that has no table of its own. Leave blank to roll no encounter." },
      table_town: { label: "Town table", type: "text", default: "" },
      table_safe: { label: "Safe table", type: "text", default: "" },
      table_wild: { label: "Wild table", type: "text", default: "" },
      table_hostile: { label: "Hostile table", type: "text", default: "" },
    } },
  { id: "lingeringInjuries", name: "Lingering injuries", built: true,
    summary: "A single hit for a large share of max HP rolls on an injury table; the result goes on the creature as an effect.",
    party: "A single hit that takes a big share of your hit points can leave a lasting injury: a limp, a scar, a lost eye.",
    params: {
      threshold: { label: "Hit of at least (% of max HP)", type: "number", default: 30, min: 5, max: 100, step: 5 },
      table: { label: "Injury table", type: "text", default: "", hint: "A RollTable name or UUID. Blank: a starter table (House Rules: Lingering Injuries) is made the first time it's needed." },
      npcs: { label: "NPCs and monsters too", type: "boolean", default: 0 },
    } },
  { id: "massiveDamage", name: "Massive damage", built: true,
    summary: "A single hit for half max HP or more calls for a Constitution save; a failure rolls on the system shock table.",
    party: "A single hit for half your hit points or more forces a Constitution save; failing it means system shock: you may be stunned, reel, or drop.",
    params: {
      threshold: { label: "Hit of at least (% of max HP)", type: "number", default: 50, min: 10, max: 100, step: 5 },
      dc: { label: "Constitution save DC", type: "number", default: 15, min: 5, max: 30, step: 1 },
      table: { label: "System shock table", type: "text", default: "", hint: "A RollTable name or UUID. Blank: a starter table (House Rules: System Shock) is made the first time it's needed." },
      npcs: { label: "NPCs and monsters too", type: "boolean", default: 0 },
    } },
  { id: "flanking", name: "Flanking", built: true,
    summary: "A melee attack with an ally on the target's opposite side gets advantage or +2 to hit.",
    party: "Attack a creature in melee while an ally stands on its opposite side and you have the edge.",
    params: {
      bonus: { label: "Bonus", type: "select", choices: { advantage: "Advantage", 2: "+2 to hit" }, default: "advantage" },
      ignoreIncapacitated: { label: "Incapacitated allies don't count", type: "boolean", default: 1 },
    } },
  { id: "restVariant", name: "Gritty rests", built: true,
    summary: "Longer rests (dnd5e's own rest variant): gritty is a short rest of 8 hours and a long rest of 7 days; epic is 5 minutes and 1 hour.",
    party: "Rests take longer than in the book: a short rest is a full night (8 hours) and a long rest is a week of downtime somewhere safe.",
    params: { variant: { label: "Rest length", type: "select", choices: { gritty: "Gritty: 8 hours / 7 days", epic: "Epic: 5 minutes / 1 hour" }, default: "gritty" } } },
  { id: "encumbrance", name: "Encumbrance by weight", built: true,
    summary: "dnd5e's encumbrance option: variant slows you at 5 × Strength and again at 10 × Strength; normal only caps carrying capacity.",
    party: "What you carry matters: past 5 × your Strength in pounds you're slowed, and past 10 × you're heavily encumbered.",
    params: { variant: { label: "Encumbrance", type: "select", choices: { variant: "Variant: encumbered and heavily encumbered", normal: "Normal: carrying capacity only" }, default: "variant" } } },
  { id: "potionsBonus", name: "Potions as a bonus action", built: true,
    summary: "Drinking a potion is a bonus action. Potions on actors that take an action are switched (and back when the rule is off); 2024 potions already are.",
    party: "Drinking a potion takes a bonus action. Giving one to someone else still takes your action.",
    params: {} },
  { id: "bardicInspiration", name: "Bardic Inspiration after the roll", built: true,
    summary: "Bardic Inspiration goes to a creature; its d20 rolls then show a button to add the die after seeing the result. (Rules as written, automated.)",
    party: "When a bard inspires you, an \"Add Bardic Inspiration\" button appears on your next d20 rolls: add the die after you see whether you succeeded.",
    params: {} },
  { id: "markDamage", name: "Hunter's Mark and Hex damage", built: true,
    summary: "Casting Hunter's Mark or Hex on a target marks it; the caster's attacks against it add the 1d6 automatically while concentration lasts. (Rules as written, automated.)",
    party: "Hunter's Mark and Hex add their extra 1d6 to your attacks against the marked creature by themselves.",
    params: {} },
  { id: "weaponMastery", name: "Weapon mastery effects", built: true,
    summary: "Applies the mastery chosen on an attack: Vex advantage, Sap disadvantage, Slow speed, Topple save and prone, Push and Graze buttons, Cleave and Nick reminders. (Rules as written, automated.)",
    party: "Your weapon masteries happen by themselves: target the creature, attack, and Vex, Sap, Slow, Topple and the rest are applied or offered on the card.",
    params: {} },
  { id: "durability", name: "Equipment durability", built: true,
    summary: "Weapons wear on a natural 1, armor and shields when their wearer is critically hit; at 0 they break until repaired. Carried out by Campaign Professions.",
    party: "Gear wears out: a natural 1 with a weapon, or a critical hit against you, costs your weapon or armor durability. At 0 it breaks until it's repaired.",
    params: {} },
  { id: "spreadingThreat", name: "A spreading threat", built: true,
    summary: "The world has a spreading threat (corruption, blight, shadow…) with six levels. Campaign Atlas tracks it per region; Professions (ripe finds and the hunger), Ledger, Hearth and Homebrew use its name and switch off their parts of it when this is off.",
    party: "Something is spreading through the world. Where it's strong, the land and what grows on it are touched by it.",
    params: {
      name: { label: "Its name", type: "text", default: "Corruption", hint: "What it's called: Corruption, Blight, Shadow, Influence, Plague…" },
      adjective: { label: "Touched by it", type: "text", default: "Corrupted", hint: "The word for things it touched: Corrupted, Blighted, Shadowed…" },
      levels: { label: "Its six levels", type: "text", default: "None, Tainted, Festering, Spreading, Rampant, Consumed", hint: "From none to the worst, separated by commas." }
    } },
];

/** The spreading threat as every module reads it: { on, name, adjective, names[6], noun }. */
const THREAT_LEVELS = ["None", "Tainted", "Festering", "Spreading", "Rampant", "Consumed"];
export function threat() {
  const st = state("spreadingThreat");
  const name = String(st.params.name || "Corruption").trim() || "Corruption";
  const list = String(st.params.levels ?? "").split(",").map(x => x.trim());
  return { on: st.enabled, name, adjective: String(st.params.adjective || "Corrupted").trim() || "Corrupted",
    names: THREAT_LEVELS.map((d, i) => list[i] || d), noun: name.toLowerCase() };
}

/**
 * The threat used to be Campaign Atlas's own campaign feature (0.14). The first time this world has the rule, it
 * starts the way the Atlas had it (the WoW world: Blight, on). Lead GM only.
 */
export async function adoptThreat() {
  if ( !game.user.isGM || game.users.activeGM?.id !== game.user.id ) return;
  const all = game.settings.get(MODULE_ID, "rules") ?? {};
  if ( all.spreadingThreat ) return;
  let b = null;
  try { b = game.settings.get("campaign-atlas", "features")?.blight ?? null; } catch { /* Atlas not installed */ }
  if ( !b || !Object.keys(b).length ) return setRule("spreadingThreat", { enabled: false });
  await setRule("spreadingThreat", { enabled: b.on !== false, params: { name: b.name || "Corruption", adjective: b.adjective || "Corrupted",
    levels: (Array.isArray(b.names) && b.names.length === 6 ? b.names : THREAT_LEVELS).join(", ") } });
}

export const PRESETS = {
  standard: { label: "Standard", hint: "Every house rule off: the rules as written. (The spreading threat is a campaign feature and is left as it is.)", on: [], leave: ["spreadingThreat"] },
  hardcore: { label: "Hardcore", hint: "The dangerous rules on: brutal crits, lingering death saves, until dawn, save extremes, GM-approved long rests, massive damage, lingering injuries and flanking. Gritty rests, encumbrance and bonus-action potions are left as they are.",
    on: ["brutalCrits", "lingeringDeathSaves", "dawnDurations", "saveExtremes", "rests", "massiveDamage", "lingeringInjuries", "flanking"],
    leave: ["restVariant", "encumbrance", "potionsBonus", "durability", "bardicInspiration", "markDamage", "weaponMastery", "spreadingThreat"] },
};

export function registerSettings(onChange) {
  game.settings.register(MODULE_ID, "rules", { scope: "world", config: false, type: Object, default: {}, onChange });
  // What a rule changed in another module's settings, to put back when the rule is switched off.
  game.settings.register(MODULE_ID, "restore", { scope: "world", config: false, type: Object, default: {} });
}

export const ruleById = id => RULES.find(r => r.id === id);

/** A rule's saved state with defaults filled in. */
export function state(id) {
  const rule = ruleById(id);
  const saved = (game.settings.get(MODULE_ID, "rules") ?? {})[id] ?? {};
  const params = Object.fromEntries(Object.entries(rule?.params ?? {}).map(([k, p]) => [k, saved.params?.[k] ?? p.default]));
  return { enabled: !!saved.enabled && !!rule?.built, params };
}

export const enabled = id => state(id).enabled;

/**
 * Durability used to be Campaign Professions' own setting. The first time this world has the rule, it starts the way
 * that setting was, so nothing changes until the GM switches it here. Lead GM only.
 */
export async function adoptDurability() {
  if ( !game.user.isGM || game.users.activeGM?.id !== game.user.id ) return;
  const all = game.settings.get(MODULE_ID, "rules") ?? {};
  if ( all.durability ) return;
  let on = false;
  try { on = !!game.settings.get("campaign-professions", "durability"); } catch { /* Professions not installed */ }
  await setRule("durability", { enabled: on });
}
export const param = (id, key) => state(id).params[key];

export async function setRule(id, patch) {
  const all = foundry.utils.deepClone(game.settings.get(MODULE_ID, "rules") ?? {});
  all[id] = foundry.utils.mergeObject(all[id] ?? {}, patch, { inplace: false });
  await game.settings.set(MODULE_ID, "rules", all);
}

export async function applyPreset(key) {
  const p = PRESETS[key];
  const all = foundry.utils.deepClone(game.settings.get(MODULE_ID, "rules") ?? {});
  for ( const r of RULES ) {
    if ( p.leave?.includes(r.id) ) continue;
    all[r.id] = { ...(all[r.id] ?? {}), enabled: r.built && p.on.includes(r.id) };
  }
  await game.settings.set(MODULE_ID, "rules", all);
}

/** How a rule is carried out right now, for the windows: { label, kind: "midi"|"engine-midi"|"engine" }. */
export function pathOf(id) {
  const midi = midiActive();
  switch ( id ) {
    case "brutalCrits": return midi ? { kind: "midi", label: "Handled by Midi-QOL's critical damage setting (Max Base Roll Crit)" }
      : { kind: "engine", label: "Engine via dnd5e damage rolls" };
    case "lingeringDeathSaves": return { kind: "engine", label: "Engine via dnd5e (death saves and healing)" };
    case "dawnDurations": return { kind: "engine", label: daeActive() ? "Engine via the world clock (DAE long-rest durations are removed from dawn effects)" : "Engine via the world clock" };
    case "saveExtremes": return midi ? { kind: "engine-midi", label: "Engine via Midi workflow" } : { kind: "engine", label: "Engine via dnd5e" };
    case "flanking": return midi ? { kind: "midi", label: "Handled by Midi-QOL's flanking setting (its incapacitated-ally check isn't available)" } : { kind: "engine", label: "Engine via dnd5e attack rolls" };
    case "lingeringInjuries": case "massiveDamage": return { kind: "engine", label: "Engine via dnd5e damage application" };
    case "restVariant": return { kind: "engine", label: "Sets dnd5e's Rest Variant setting (put back when switched off)" };
    case "encumbrance": return { kind: "engine", label: "Sets dnd5e's Encumbrance Tracking setting (put back when switched off)" };
    case "bardicInspiration": case "markDamage": case "weaponMastery": return midi
      ? { kind: "engine", label: "Engine via dnd5e (Midi-QOL users may prefer Midi's own versions)" } : { kind: "engine", label: "Engine via dnd5e activities and rolls" };
    case "durability": return game.modules.get("campaign-professions")?.active
      ? { kind: "engine", label: "Carried out by Campaign Professions (wear, breaking and repairs)" }
      : { kind: "engine", label: "Needs Campaign Professions, which does the wear and repairs; nothing happens without it" };
    case "spreadingThreat": return { kind: "engine", label: "A campaign setting: Campaign Atlas, Professions, Ledger, Hearth and Homebrew read it" };
    case "potionsBonus": return { kind: "engine", label: "Engine: changes potions' activation on actors (changed back when switched off)" };
    default: return midi ? { kind: "engine-midi", label: "Engine via Midi workflow" } : { kind: "engine", label: "Engine via dnd5e" };
  }
}
