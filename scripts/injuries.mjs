// Massive damage and lingering injuries: both trigger on a single hit (one damage application, dnd5e.applyDamage,
// which Midi-QOL also goes through), measured against the target's maximum HP. Massive damage is checked first.
//
//  Massive damage      amount >= threshold% of max HP (default 50): a Constitution save (default DC 15). On a failure
//                      a result is drawn from the system shock table and applied.
//  Lingering injuries  amount >= threshold% of max HP (default 30): a result is drawn from the injury table and added
//                      to the creature as an Active Effect.
// Each posts a card with Undo (removes the effect; restores HP a "drop to 0" result took).
// Tables: a RollTable name or UUID in the rule's settings; left blank, the engine makes a starter table in the world on
// first use (written for this module: edit it or point the setting at your own). A result can carry
// flags["house-rules-engine"].apply = { status, rounds, hpZero, changes: [{ key, mode, value }] } for its mechanics;
// results without it become a descriptive effect.

import { MODULE_ID, enabled, param } from "./rules.mjs";
import { changeCard, registerUndo } from "./undo.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const ADD = CONST.ACTIVE_EFFECT_MODES.ADD;

const STARTERS = {
  injury: { name: "House Rules: Lingering Injuries", img: "icons/svg/blood.svg", results: [
    ["Lost eye", "You can't see out of one eye: disadvantage on sight-based Wisdom (Perception) checks and on ranged attack rolls. Magic such as regenerate restores it."],
    ["Lost hand", "You can't hold anything in one hand. Magic such as regenerate restores it."],
    ["Lost foot or leg", "Your walking speed is halved and you need a cane or crutch. You fall prone after the Dash action. Magic such as regenerate restores it.",
      { changes: [{ key: "system.attributes.movement.walk", mode: CONST.ACTIVE_EFFECT_MODES.MULTIPLY, value: "0.5" }] }],
    ["Limp", "Your walking speed drops by 5 feet. Magical healing of 6th level or higher removes it.",
      { changes: [{ key: "system.attributes.movement.walk", mode: ADD, value: "-5" }] }],
    ["Internal injury", "Whenever you take an action in combat, roll a d20; on a 1 you lose that action and can't take reactions until your next turn. Ends after ten days of rest or magical healing of 6th level or higher."],
    ["Broken ribs", "As internal injury, but it ends after three days of rest or magical healing of 6th level or higher."],
    ["Horrible scar", "A scar you can't hide: disadvantage on Charisma (Persuasion) checks and advantage on Charisma (Intimidation) checks. Magical healing of 6th level or higher removes it."],
    ["Festering wound", "Your hit point maximum drops by 1 each day the wound persists. A DC 15 Wisdom (Medicine) check each day it's tended, or magical healing of 6th level or higher, cures it."],
    ["Minor scar", "A lasting reminder of the blow, with no further effect."],
    ["Shaken", "Until you finish a long rest you have disadvantage on Wisdom saving throws against being frightened."],
  ] },
  shock: { name: "House Rules: System Shock", img: "icons/svg/lightning.svg", formula: "1d10", results: [
    [1, 1, "Collapse", "You drop to 0 hit points.", { hpZero: true }],
    [2, 4, "Stunned", "You are stunned until the end of your next turn.", { status: "stunned", rounds: 1 }],
    [5, 7, "Reeling", "Until the end of your next turn you can't take reactions and have disadvantage on attack rolls and ability checks.", { rounds: 1 }],
    [8, 10, "Winded", "You can't take reactions until the end of your next turn.", { rounds: 1 }],
  ] },
};

async function tableFor(kind) {
  const key = kind === "injury" ? "lingeringInjuries" : "massiveDamage";
  const s = String(param(key, "table") ?? "").trim();
  if ( s ) {
    const t = game.tables.getName(s) ?? (s.includes(".") ? await fromUuid(s) : game.tables.get(s));
    if ( t ) return t;
  }
  const st = STARTERS[kind];
  const existing = game.tables.getName(st.name);
  if ( existing || !game.user.isGM ) return existing ?? null;
  const results = kind === "injury"
    ? st.results.map(([name, text, apply], i) => ({ type: "text", name, description: text, range: [i + 1, i + 1], weight: 1, flags: apply ? { [MODULE_ID]: { apply } } : {} }))
    : st.results.map(([lo, hi, name, text, apply]) => ({ type: "text", name, description: text, range: [lo, hi], weight: hi - lo + 1, flags: { [MODULE_ID]: { apply } } }));
  return RollTable.create({ name: st.name, img: st.img, formula: st.formula ?? `1d${results.length}`, replacement: true, displayRoll: true, results });
}

/** Draw from the table and put the result on the actor as an effect. Returns { name, text, effectId, hpWas }. */
async function drawOnto(actor, kind, label) {
  const table = await tableFor(kind);
  if ( !table ) return null;
  const draw = await table.draw({ displayChat: true });
  const r = draw.results[0];
  if ( !r ) return null;
  const name = r.name || r.text || "Result";
  const text = r.description || r.text || "";
  const apply = r.flags?.[MODULE_ID]?.apply ?? {};
  const out = { name, text };
  if ( apply.hpZero ) { out.hpWas = actor.system.attributes.hp.value; await actor.update({ "system.attributes.hp.value": 0 }); }
  const [eff] = await actor.createEmbeddedDocuments("ActiveEffect", [{
    name: `${label}: ${name}`, img: table.img || "icons/svg/aura.svg", description: `<p>${esc(text)}</p>`,
    statuses: apply.status ? [apply.status] : [], changes: apply.changes ?? [],
    duration: apply.rounds ? { rounds: apply.rounds, startRound: game.combat?.round ?? 0, startTurn: game.combat?.turn ?? 0 } : {},
    flags: { [MODULE_ID]: { kind } }
  }]);
  out.effectId = eff?.id;
  return out;
}

const applies = (actor, key) => actor?.system?.attributes?.hp && (actor.type === "character" || Number(param(key, "npcs")) === 1);

export function registerInjuries() {
  Hooks.on("dnd5e.applyDamage", async (actor, amount) => {
    if ( !(amount > 0) || !game.user.isGM ) return;
    const max = actor.system?.attributes?.hp?.max ?? 0;
    if ( !(max > 0) ) return;
    try {
      // Massive damage first.
      if ( enabled("massiveDamage") && applies(actor, "massiveDamage") && amount >= Math.ceil(max * (Number(param("massiveDamage", "threshold")) || 50) / 100) ) {
        const dc = Number(param("massiveDamage", "dc")) || 15;
        const [roll] = await actor.rollSavingThrow({ ability: "con", target: dc }, { configure: false }) ?? [];
        const ok = roll ? roll.total >= dc : false;
        let res = null;
        if ( !ok ) res = await drawOnto(actor, "shock", "System shock");
        await changeCard({ title: "Massive damage", kind: res ? "removeResult" : null, data: res ? { uuid: actor.uuid, effectId: res.effectId, hpWas: res.hpWas } : null, public: true,
          body: `<p><strong>${esc(actor.name)}</strong> took ${amount} damage in one hit (max HP ${max}): DC ${dc} Constitution save, rolled ${roll?.total ?? "?"}.</p>
            ${ok ? "<p>They hold on.</p>" : res ? `<p><strong>System shock: ${esc(res.name)}.</strong> ${esc(res.text)}</p>` : "<p>No system shock table.</p>"}` });
      }
      if ( enabled("lingeringInjuries") && applies(actor, "lingeringInjuries") && amount >= Math.ceil(max * (Number(param("lingeringInjuries", "threshold")) || 30) / 100) ) {
        const res = await drawOnto(actor, "injury", "Injury");
        if ( res ) await changeCard({ title: "Lingering injury", kind: "removeResult", data: { uuid: actor.uuid, effectId: res.effectId }, public: true,
          body: `<p><strong>${esc(actor.name)}</strong> took ${amount} damage in one hit (max HP ${max}) and is injured: <strong>${esc(res.name)}</strong>.</p><p>${esc(res.text)}</p>` });
      }
    } catch(err) { console.error(`${MODULE_ID} | injuries`, err); }
  });

  registerUndo("removeResult", async ({ uuid, effectId, hpWas }) => {
    const actor = await fromUuid(uuid);
    if ( !actor ) return;
    if ( effectId && actor.effects.get(effectId) ) await actor.deleteEmbeddedDocuments("ActiveEffect", [effectId]);
    if ( hpWas != null ) await actor.update({ "system.attributes.hp.value": hpWas });
  });
}
