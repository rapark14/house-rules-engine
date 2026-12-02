// Weapon mastery (2024 rules), automated without Midi-QOL. dnd5e records the mastery the attacker chose on the attack
// roll (only when the character has mastery of that weapon) and, with one target, the target's AC. After the roll:
//   Vex (hit)     the attacker's next attack against that creature has advantage (then it's spent)
//   Sap (hit)     the target's next attack roll has disadvantage
//   Slow (hit)    the target's speed drops by 10 ft until the start of the attacker's next turn (an effect)
//   Topple (hit)  the target makes a Constitution save (DC 8 + the attack's ability modifier + proficiency); prone on a fail
//   Push (hit)    a GM button pushes it 10 ft straight away (Large or smaller)
//   Graze (miss)  a GM button deals the attack's ability modifier as damage of the weapon's type
//   Cleave, Nick  a reminder of what they allow
// A card on the attack posts what happened; changes to creatures the attacker doesn't own are made by the lead GM's client.

import { MODULE_ID, enabled } from "./rules.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const leadGM = () => game.user.isGM && game.users.activeGM?.id === game.user.id;
const LABEL = { vex: "Vex", sap: "Sap", slow: "Slow", topple: "Topple", push: "Push", graze: "Graze", cleave: "Cleave", nick: "Nick" };

function combatStamp() {
  const c = game.combat;
  return c?.started ? { round: c.round, turn: c.turn } : null;
}
/** Lasts until the end of the owner's next turn: still good in the same round or the next one. */
const fresh = stamp => !stamp || !game.combat?.started || (game.combat.round - stamp.round) <= 1;

function onAttack(rolls, { subject: activity }) {
  if ( !enabled("weaponMastery") || !activity?.actor ) return;
  const roll = rolls?.[0];
  const kind = roll?.options?.mastery;
  if ( !kind || !LABEL[kind] ) return;
  const attacker = activity.actor;
  const targets = [...game.user.targets];
  const target = targets.length === 1 ? targets[0].actor : null;
  const ac = roll.options?.target;
  const hit = target && Number.isFinite(ac) ? (roll.isCritical || (!roll.isFumble && roll.total >= ac)) : null;
  const ability = activity.ability ?? (attacker.system.abilities.dex.mod > attacker.system.abilities.str.mod ? "dex" : "str");
  const mod = attacker.system.abilities[ability]?.mod ?? 0;
  const dc = 8 + mod + (attacker.system.attributes.prof ?? 0);
  const dtype = activity.item.system.damage?.base?.types?.first?.() ?? [...(activity.item.system.damage?.base?.types ?? [])][0] ?? "";
  const data = { kind, attacker: attacker.uuid, attackerName: attacker.name, target: target?.uuid ?? null, targetName: target?.name ?? "", hit, dc, mod, dtype,
    attackerToken: attacker.getActiveTokens()[0]?.document.uuid ?? null, targetToken: targets[0]?.document.uuid ?? null, stamp: combatStamp() };

  let text = "";
  if ( kind === "cleave" ) text = hit === false ? "" : "Cleave: you can make one more attack with this weapon against a different creature within 5 ft of the first and within reach (no ability modifier to its damage unless negative). Once per turn.";
  else if ( kind === "nick" ) text = "Nick: the extra Light-weapon attack is part of the Attack action, not a bonus action. Once per turn.";
  else if ( !target ) text = `${LABEL[kind]}: target exactly one creature to have it applied.`;
  else if ( hit === null ) text = `${LABEL[kind]}: the target's AC isn't known, so it wasn't applied.`;
  else if ( kind === "graze" ) text = hit ? "" : (mod > 0 ? `Graze: the miss still deals ${mod} ${dtype} damage.` : "");
  else if ( !hit ) text = "";
  else text = { vex: `Vex: your next attack against ${esc(target.name)} before the end of your next turn has advantage.`,
    sap: `Sap: ${esc(target.name)} has disadvantage on its next attack roll before the start of your next turn.`,
    slow: `Slow: ${esc(target.name)}'s speed drops by 10 ft until the start of your next turn.`,
    topple: `Topple: ${esc(target.name)} makes a DC ${dc} Constitution save or falls prone.`,
    push: `Push: you can push ${esc(target.name)} up to 10 ft straight away from you (Large or smaller).` }[kind];
  if ( !text ) return;
  if ( kind === "vex" ) attacker.setFlag(MODULE_ID, "vex", { target: target.uuid, stamp: data.stamp });
  ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: attacker }), flags: { [MODULE_ID]: { mastery: data } },
    content: `<div class="hre-card hre-mastery"><p><strong>${LABEL[kind]}</strong> (${esc(activity.item.name)}). ${text}</p></div>` });
}

/** The lead GM applies what changes the target: Sap, Slow, Topple. */
async function applyOnTarget(message) {
  const m = message.getFlag(MODULE_ID, "mastery");
  if ( !m || !m.hit || !m.target || !leadGM() ) return;
  const target = await fromUuid(m.target);
  if ( !target ) return;
  if ( m.kind === "sap" ) await target.setFlag(MODULE_ID, "sapped", { by: m.attackerName, stamp: m.stamp });
  if ( m.kind === "slow" ) {
    const change = k => ({ key: `system.attributes.movement.${k}`, mode: CONST.ACTIVE_EFFECT_MODES.ADD, value: "-10" });
    await target.createEmbeddedDocuments("ActiveEffect", [{ name: `Slowed (${m.attackerName}'s weapon)`, img: "icons/svg/downgrade.svg",
      changes: ["walk", "fly", "swim", "climb", "burrow"].map(change), duration: m.stamp ? { rounds: 1, startRound: m.stamp.round, startTurn: m.stamp.turn } : { seconds: 6 },
      flags: { [MODULE_ID]: { masterySlow: true } } }]);
  }
  if ( m.kind === "topple" ) {
    const rolls = await target.rollSavingThrow({ ability: "con", target: m.dc }, { configure: false }, { data: { flavor: `Topple (DC ${m.dc})` } });
    const r = Array.isArray(rolls) ? rolls[0] : rolls;
    if ( r && r.total < m.dc ) {
      await target.toggleStatusEffect("prone", { active: true });
      await ChatMessage.create({ content: `<div class="hre-card"><p><strong>${esc(target.name)}</strong> fails (${r.total} vs DC ${m.dc}) and falls prone.</p></div>` });
    }
  }
}

/** GM buttons on the card: Push and Graze. */
function decorate(message, html) {
  const m = message.getFlag(MODULE_ID, "mastery");
  if ( !m || !game.user.isGM || html.querySelector(".hre-mastery-btn") ) return;
  let label = null;
  if ( m.kind === "push" && m.hit && m.targetToken && m.attackerToken ) label = "Push it 10 ft";
  if ( m.kind === "graze" && m.hit === false && m.mod > 0 && m.target ) label = `Apply ${m.mod} ${m.dtype} damage`;
  if ( !label ) return;
  const btn = document.createElement("button");
  btn.type = "button"; btn.className = "hre-mastery-btn"; btn.textContent = label;
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    if ( m.kind === "graze" ) {
      const t = await fromUuid(m.target);
      await t?.applyDamage([{ value: m.mod, type: m.dtype || undefined }]);
    } else {
      const a = await fromUuid(m.attackerToken), t = await fromUuid(m.targetToken);
      if ( !a || !t ) return;
      if ( Math.max(t.width, t.height) > 2 ) return ui.notifications.warn(`${t.name} is too big to push.`);
      const gs = t.parent.grid.size, dist = t.parent.grid.distance || 5, steps = 10 / dist;
      const dx = Math.sign(t.x - a.x), dy = Math.sign(t.y - a.y);
      await t.update({ x: t.x + dx * gs * steps, y: t.y + dy * gs * steps });
    }
    btn.textContent = "Done";
  });
  (html.querySelector(".hre-mastery") ?? html).append(btn);
}

/** Vex: advantage on the attacker's next attack vs that target. Sap: disadvantage on the sapped creature's next attack. */
function preAttack(config) {
  if ( !enabled("weaponMastery") ) return;
  const actor = config.subject?.actor;
  const roll = config.rolls?.[0];
  if ( !actor || !roll ) return;
  roll.options ??= {};
  const target = [...game.user.targets][0]?.actor;
  const vex = actor.getFlag(MODULE_ID, "vex");
  if ( vex && fresh(vex.stamp) && target?.uuid === vex.target ) {
    roll.options.advantage = true;
    actor.unsetFlag(MODULE_ID, "vex");
    ui.notifications.info(`Vex: advantage against ${target.name}.`);
  } else if ( vex && !fresh(vex.stamp) ) actor.unsetFlag(MODULE_ID, "vex");
  const sap = actor.getFlag(MODULE_ID, "sapped");
  if ( sap ) {
    if ( fresh(sap.stamp) ) { roll.options.disadvantage = true; ui.notifications.info(`Sapped by ${sap.by}: disadvantage on this attack.`); }
    if ( actor.isOwner ) actor.unsetFlag(MODULE_ID, "sapped");
  }
}

export function registerMastery() {
  Hooks.on("dnd5e.rollAttackV2", (rolls, data) => { try { onAttack(rolls, data); } catch(err) { console.error(`${MODULE_ID} | weapon mastery`, err); } });
  Hooks.on("dnd5e.preRollAttackV2", (config) => { try { preAttack(config); } catch(err) { console.error(`${MODULE_ID} | weapon mastery`, err); } });
  Hooks.on("createChatMessage", m => { applyOnTarget(m).catch(err => console.error(`${MODULE_ID} | weapon mastery`, err)); });
  Hooks.on("renderChatMessageHTML", (m, html) => { try { decorate(m, html); } catch(err) { console.error(`${MODULE_ID} | weapon mastery`, err); } });
}
