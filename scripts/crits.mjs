// Brutal critical hits: on a critical hit, the normal damage dice count as their maximum and the extra critical dice
// are rolled (2d6 -> 12 + 2d6).
//
// Midi-QOL path: Midi's critical damage option "Max Base Roll Crit" (maxBaseRollCrit) is exactly this. Switching the
// rule on sets that option for players and the GM (remembering the old values); switching it off puts them back.
// dnd5e path: dnd5e's own "maximize critical dice" maximizes the extra dice too, which isn't this rule, so the engine
// rewrites the damage roll itself.

import { MODULE_ID, enabled, midiActive } from "./rules.mjs";

const MIDI_VALUE = "maxBaseRollCrit";

/** Bring Midi's option in line with the rule (GM only). */
export async function syncMidiCrits() {
  if ( !midiActive() || !game.user.isGM ) return;
  const cfg = foundry.utils.deepClone(game.settings.get("midi-qol", "ConfigSettings") ?? {});
  const restore = foundry.utils.deepClone(game.settings.get(MODULE_ID, "restore") ?? {});
  if ( enabled("brutalCrits") ) {
    if ( cfg.criticalDamage === MIDI_VALUE && cfg.criticalDamageGM === MIDI_VALUE ) return;
    restore.midiCrits ??= { criticalDamage: cfg.criticalDamage ?? "default", criticalDamageGM: cfg.criticalDamageGM ?? "default" };
    cfg.criticalDamage = MIDI_VALUE;
    cfg.criticalDamageGM = MIDI_VALUE;
  } else {
    if ( !restore.midiCrits ) return;
    if ( cfg.criticalDamage === MIDI_VALUE ) cfg.criticalDamage = restore.midiCrits.criticalDamage;
    if ( cfg.criticalDamageGM === MIDI_VALUE ) cfg.criticalDamageGM = restore.midiCrits.criticalDamageGM;
    delete restore.midiCrits;
  }
  await game.settings.set("midi-qol", "ConfigSettings", cfg);
  await game.settings.set(MODULE_ID, "restore", restore);
}

/** Whether Midi's option was changed away from the rule after it was set (shown as a warning in the window). */
export function midiCritsDrifted() {
  if ( !midiActive() || !enabled("brutalCrits") ) return false;
  const cfg = game.settings.get("midi-qol", "ConfigSettings") ?? {};
  return cfg.criticalDamage !== MIDI_VALUE || cfg.criticalDamageGM !== MIDI_VALUE;
}

/** dnd5e path: max the normal dice, roll the extra ones. */
export function registerCoreCrits() {
  const DamageRoll = CONFIG.Dice.DamageRoll;
  const original = DamageRoll.prototype.configureDamage;
  DamageRoll.prototype.configureDamage = function(...args) {
    if ( midiActive() || !enabled("brutalCrits") || !this.isCritical ) return original.apply(this, args);
    const critical = this.options.critical ?? {};
    const keep = { multiplier: critical.multiplier, powerfulCritical: critical.powerfulCritical };
    // Let dnd5e do everything except doubling the dice, then double them our way.
    this.options.critical = { ...critical, multiplier: 1, powerfulCritical: false };
    const out = original.apply(this, args);
    this.options.critical = { ...this.options.critical, ...keep };
    const { DiceTerm, Die, OperatorTerm } = foundry.dice.terms;
    const terms = [];
    for ( const t of this.terms ) {
      terms.push(t);
      if ( !(t instanceof DiceTerm) || t.options?.hreBrutal || !t.faces ) continue;
      t.options.hreBrutal = true;
      const extra = new Die({ number: t.number, faces: t.faces, options: { ...foundry.utils.deepClone(t.options), criticalBonusDamage: true } });
      t.modifiers = [...(t.modifiers ?? []), `min${t.faces}`];
      terms.push(new OperatorTerm({ operator: "+" }), extra);
    }
    this.terms = terms;
    this.resetFormula();
    return out;
  };
}
