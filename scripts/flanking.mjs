// Flanking: a melee attack against a creature with an ally of the attacker on its opposite side gets advantage or +2
// (setting). Optionally, incapacitated allies don't count.
//
// dnd5e path: dnd5e.preRollAttackV2 (before the attack roll, dialog or not). Attacker = the activity's actor's token
// on the current scene; target = the user's single target. "Opposite side": the ally is within 5 feet of the target's
// edge and on the far side of it from the attacker (the angle attacker-target-ally is at least 135 degrees, which is
// the same as the line between their centres crossing the target's space for creatures up to Large).
// Midi-QOL path: Midi's own flanking (optionalRules.checkFlanking "advonly" and flankingBonus) is switched on to match,
// and put back when the rule is turned off. Midi has no "incapacitated allies don't count" option.

import { MODULE_ID, enabled, param, midiActive } from "./rules.mjs";

const INCAPACITATED = ["incapacitated", "paralyzed", "petrified", "stunned", "unconscious", "dead"];

function gridFeet() { return canvas.scene?.grid?.distance ?? 5; }

/** Whether `ally` flanks `target` with `attacker`. */
export function flanks(attacker, target, ally) {
  if ( !attacker || !target || !ally || ally === attacker || ally === target ) return false;
  if ( ally.document.disposition !== attacker.document.disposition ) return false;
  if ( Number(param("flanking", "ignoreIncapacitated")) === 1 && INCAPACITATED.some(s => ally.actor?.statuses?.has(s)) ) return false;
  const c = t => t.center;
  const T = c(target), A = c(attacker), B = c(ally);
  const size = Math.max(target.document.width, target.document.height) * canvas.grid.size;
  const reach = size / 2 + canvas.grid.size * (5 / gridFeet()) + canvas.grid.size / 2;   // ally adjacent to the target
  const dist = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);
  if ( dist(B, T) > reach || dist(A, T) > reach ) return false;
  const ax = A.x - T.x, ay = A.y - T.y, bx = B.x - T.x, by = B.y - T.y;
  const cos = (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1);
  return cos <= Math.cos(135 * Math.PI / 180);
}

export function flankingAlly(attacker, target) {
  return canvas.tokens?.placeables.find(t => flanks(attacker, target, t)) ?? null;
}

export async function syncMidiFlanking() {
  if ( !midiActive() || !game.user.isGM ) return;
  const cfg = foundry.utils.deepClone(game.settings.get("midi-qol", "ConfigSettings") ?? {});
  const rules = cfg.optionalRules ??= {};
  const restore = foundry.utils.deepClone(game.settings.get(MODULE_ID, "restore") ?? {});
  const bonus = String(param("flanking", "bonus") ?? "advantage") === "2" ? "2" : "advantage";
  if ( enabled("flanking") ) {
    if ( rules.checkFlanking === "advonly" && rules.flankingBonus === bonus ) return;
    restore.midiFlanking ??= { checkFlanking: rules.checkFlanking ?? "off", flankingBonus: rules.flankingBonus ?? "advantage" };
    rules.checkFlanking = "advonly";
    rules.flankingBonus = bonus;
  } else {
    if ( !restore.midiFlanking ) return;
    Object.assign(rules, restore.midiFlanking);
    delete restore.midiFlanking;
  }
  await game.settings.set("midi-qol", "ConfigSettings", cfg);
  await game.settings.set(MODULE_ID, "restore", restore);
}

export function registerFlanking() {
  Hooks.on("dnd5e.preRollAttackV2", (config, dialog, message) => {
    if ( midiActive() || !enabled("flanking") ) return;
    const activity = config.subject;
    const type = activity?.getActionType?.(config.attackMode) ?? activity?.actionType ?? "";
    if ( !String(type).startsWith("m") ) return;   // melee only
    const attacker = activity.actor?.getActiveTokens?.()[0];
    const targets = [...(game.user.targets ?? [])];
    if ( !attacker || targets.length !== 1 ) return;
    const ally = flankingAlly(attacker, targets[0]);
    if ( !ally ) return;
    const roll = config.rolls?.[0];
    if ( !roll ) return;
    roll.options ??= {};
    if ( String(param("flanking", "bonus") ?? "advantage") === "2" ) (roll.parts ??= []).push("2");
    else roll.options.advantage = true;
    ui.notifications.info(`Flanking with ${ally.name}: ${String(param("flanking", "bonus")) === "2" ? "+2 to hit" : "advantage"}.`);
  });
}
