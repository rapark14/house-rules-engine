// Save extremes: against a save that halves or negates damage, a natural 1 doubles the damage taken and a natural 20
// takes none. Saves against effects that don't deal damage aren't affected.
//
// dnd5e path: dnd5e.calculateDamage runs per target after resistances, with options.originatingMessage = the damage
// card; its system.origin is the activity's usage message, whose associated "save" rolls hold each target's save.
// Midi-QOL path: midi-qol.preTargetDamageApplication gives the workflow (criticalSaves / fumbleSaves token sets) and
// the target's damage item before Midi applies it.
// Either way a GM card says what changed, with Undo applying the difference back.

import { MODULE_ID, enabled, midiActive } from "./rules.mjs";
import { changeCard, registerUndo } from "./undo.mjs";

function saveRollFor(actor, damageMessage) {
  const origin = damageMessage?.system?.origin;
  if ( !origin?.getAssociatedRolls ) return null;
  const uuids = new Set([actor.token?.uuid, ...actor.getActiveTokens(false, true).map(t => t.uuid), actor.uuid].filter(Boolean));
  for ( const m of origin.getAssociatedRolls("save") ) {
    const tok = m.getAssociatedToken?.()?.uuid;
    if ( tok && uuids.has(tok) ) return m.rolls?.[0] ?? null;
  }
  return null;
}

async function card(actor, kind, normal, applied) {
  const delta = normal - applied;
  if ( !delta ) return;
  await changeCard({ title: kind === "fumble" ? "Natural 1 on the save" : "Natural 20 on the save", kind: "saveExtremes",
    data: { uuid: actor.uuid, delta },
    body: `<p><strong>${foundry.utils.escapeHTML(actor.name)}</strong> ${kind === "fumble" ? `takes double damage: ${applied} instead of ${normal}` : `takes no damage instead of ${normal}`} (Save extremes).</p>` });
}

export function registerSaveExtremes() {
  // dnd5e path.
  Hooks.on("dnd5e.calculateDamage", (actor, damages, options) => {
    if ( midiActive() || !enabled("saveExtremes") || !Array.isArray(damages) ) return;
    const roll = saveRollFor(actor, options?.originatingMessage);
    if ( !roll || !(roll.isFumble || roll.isCritical) ) return;
    const healing = d => ["healing", "temphp"].includes(d.type);
    const normal = damages.filter(d => !healing(d)).reduce((s, d) => s + (d.value ?? 0), 0);
    if ( !(normal > 0) ) return;
    for ( const d of damages ) if ( !healing(d) ) d.value = roll.isFumble ? d.value * 2 : 0;
    // dnd5e has already summed the parts into damages.amount, which is what gets applied.
    if ( typeof damages.amount === "number" ) damages.amount += roll.isFumble ? normal : -normal;
    const kind = roll.isFumble ? "fumble" : "critical";
    card(actor, kind, normal, roll.isFumble ? normal * 2 : 0).catch(err => console.error(`${MODULE_ID} | save extremes`, err));
  });

  // Midi-QOL path.
  Hooks.on("midi-qol.preTargetDamageApplication", (token, { workflow, damageItem }) => {
    if ( !midiActive() || !enabled("saveExtremes") || !workflow || !damageItem ) return;
    const fumble = workflow.fumbleSaves?.has(token), crit = workflow.criticalSaves?.has(token);
    if ( !fumble && !crit ) return;
    const normal = damageItem.totalDamage ?? 0;
    if ( !(normal > 0) ) return;
    const f = fumble ? 2 : 0;
    for ( const k of ["totalDamage", "hpDamage", "tempDamage"] ) if ( typeof damageItem[k] === "number" ) damageItem[k] *= f;
    if ( typeof damageItem.oldHP === "number" ) damageItem.newHP = Math.max(0, damageItem.oldHP - (damageItem.hpDamage ?? 0));
    if ( typeof damageItem.oldTempHP === "number" ) damageItem.newTempHP = Math.max(0, damageItem.oldTempHP - (damageItem.tempDamage ?? 0));
    const actor = token.actor ?? token.document?.actor;
    if ( actor ) card(actor, fumble ? "fumble" : "critical", normal, normal * f).catch(err => console.error(`${MODULE_ID} | save extremes`, err));
  });

  // Undo: apply the difference (positive = the damage the rule took away, negative = the extra it added, healed back).
  registerUndo("saveExtremes", async ({ uuid, delta }) => {
    const actor = await fromUuid(uuid);
    if ( actor ) await actor.applyDamage(delta);
  });
}
