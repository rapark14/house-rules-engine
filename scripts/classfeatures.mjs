// Class features dnd5e can't finish on its own (without Midi-QOL):
//  - bardicInspiration: a bard's Bardic Inspiration goes to a creature (the target, or picked from the party). That
//    creature's d20 rolls then show "Add Bardic Inspiration (1d8)" on the chat card, so it can be added after seeing
//    the result, as the rules allow. Using it rolls the die, posts the new total and spends the inspiration.
//    The grant goes through a chat card that the lead GM's client applies, because players can't write other actors.
//  - markDamage: casting Hunter's Mark or Hex on a target marks it. The caster's attacks against the marked creature add
//    1d6 (force for Hunter's Mark in 2024 rules, the weapon's type in 2014; necrotic for Hex) automatically. The mark ends
//    when the caster stops concentrating on the spell.

import { MODULE_ID, enabled } from "./rules.mjs";

const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const leadGM = () => game.user.isGM && game.users.activeGM?.id === game.user.id;
const MARK_RE = /^(hunter['’]s mark|hex)$/i;

/* ---------- Bardic Inspiration ---------- */

/** The bard's die from their class scale ("bardic-die" when ported, "inspiration" in the SRD), else by level. */
function bardDie(actor) {
  const sc = actor.system.scale?.bard ?? {};
  const v = sc["bardic-die"] ?? sc.inspiration;
  if ( v?.faces ) return `1d${v.faces}`;
  const lvl = actor.classes?.bard?.system.levels ?? 1;
  return `1d${lvl >= 15 ? 12 : lvl >= 10 ? 10 : lvl >= 5 ? 8 : 6}`;
}

async function pickCreatures(bard, early = []) {
  const fromEarly = (await Promise.all(early.map(u => fromUuid(u)))).filter(Boolean);
  const targets = (fromEarly.length ? fromEarly : [...game.user.targets].map(t => t.actor)).filter(a => a && a.id !== bard.id);
  if ( targets.length ) return targets;
  const party = game.actors.filter(a => a.type === "character" && a.id !== bard.id && a.hasPlayerOwner);
  if ( !party.length ) return [];
  const { DialogV2 } = foundry.applications.api;
  const pick = await DialogV2.prompt({ classes: ["cui-app", "cui-dialog"], window: { title: "Bardic Inspiration" }, rejectClose: false,
    content: `<div class="form-group"><label>Inspire</label><select name="who">${party.map(a => `<option value="${a.uuid}">${esc(a.name)}</option>`).join("")}</select></div>
      <p class="hint">Or target the creature before using Bardic Inspiration.</p>`,
    ok: { label: "Inspire", callback: (ev, button) => button.form.elements.who.value } });
  const a = pick ? await fromUuid(pick) : null;
  return a ? [a] : [];
}

async function onBardicInspiration(activity) {
  const bard = activity.actor;
  const early = pendingTargets.get(activity.uuid) ?? [];
  pendingTargets.delete(activity.uuid);
  const who = await pickCreatures(bard, early);
  if ( !who.length ) return;
  const die = bardDie(bard);
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor: bard }),
    flags: { [MODULE_ID]: { inspire: { targets: who.map(a => a.uuid), die, from: bard.name } } },
    content: `<div class="hre-card"><p><strong>${esc(bard.name)}</strong> inspires <strong>${who.map(a => esc(a.name)).join(", ")}</strong>:
      a <strong>${die}</strong> to add to one ability check, attack roll or saving throw, after seeing the roll.</p></div>` });
}

const inspirationOf = actor => actor?.getFlag(MODULE_ID, "inspiration") ?? null;

/** A d20 roll card from an inspired creature gets the button (for whoever owns the creature). */
function decorateRoll(message, html) {
  if ( !enabled("bardicInspiration") ) return;
  const roll = message.rolls?.[0];
  if ( !roll || !(roll instanceof CONFIG.Dice.D20Roll) ) return;
  const actor = ChatMessage.getSpeakerActor(message.speaker);
  const insp = inspirationOf(actor);
  if ( !insp || !actor.isOwner || message.getFlag(MODULE_ID, "inspired") ) return;
  if ( html.querySelector(".hre-inspire") ) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "hre-inspire";
  btn.innerHTML = `<i class="fa-solid fa-music"></i> Add Bardic Inspiration (${esc(insp.die)})`;
  btn.dataset.tooltip = `From ${insp.from}. Rolls the die and adds it to this roll's total.`;
  btn.addEventListener("click", async () => {
    btn.disabled = true;
    const r = await new Roll(insp.die).evaluate();
    const total = Number(roll.total) + r.total;
    await r.toMessage({ speaker: ChatMessage.getSpeaker({ actor }),
      flavor: `Bardic Inspiration (from ${esc(insp.from)}): ${roll.total} + ${r.total} = <strong>${total}</strong>` });
    await actor.unsetFlag(MODULE_ID, "inspiration");
    // dnd5e 2024's "Inspired" effect, if it was applied too.
    const fx = actor.effects.filter(e => /^inspired$/i.test(e.name)).map(e => e.id);
    if ( fx.length ) await actor.deleteEmbeddedDocuments("ActiveEffect", fx);
    try { if ( message.isOwner ) await message.setFlag(MODULE_ID, "inspired", total); } catch { /* not ours to mark */ }
    btn.remove();
  });
  (html.querySelector(".dice-roll") ?? html.querySelector(".message-content") ?? html).after?.(btn) ?? html.append(btn);
}

/* ---------- Hunter's Mark and Hex ---------- */

async function onMark(activity, results) {
  const caster = activity.actor;
  // dnd5e records the targets on the spell's card (the user's targets may already be cleared when this runs).
  const onCard = results?.message?.getFlag?.("dnd5e", "targets") ?? [];
  let target = null;
  for ( const t of onCard ) { const doc = await fromUuid(t.uuid); target = doc?.actor ?? doc; if ( target ) break; }
  // Targets noted when the cast began (they can be gone by now: the caster's token redraws for concentration).
  const early = pendingTargets.get(activity.uuid);
  pendingTargets.delete(activity.uuid);
  if ( !target && early?.length ) target = await fromUuid(early[0]);
  target ??= [...game.user.targets][0]?.actor;
  if ( !target ) return ui.notifications.info(`${activity.item.name}: target the creature to mark it, then cast again (or let the GM add the damage by hand).`);
  const hex = /^hex$/i.test(activity.item.name);
  const rules = activity.item.system.source?.rules === "2024" ? "2024" : "2014";
  const type = hex ? "necrotic" : rules === "2024" ? "force" : "";
  await caster.setFlag(MODULE_ID, "mark", { target: target.uuid, name: target.name, item: activity.item.name, itemId: activity.item.id, type, die: "1d6", any: hex });
  ui.notifications.info(`${activity.item.name}: ${target.name} is marked. Your attacks against it add 1d6${type ? ` ${type}` : ""}.`);
}

/** The mark lasts while the caster concentrates on that spell. */
function markOf(actor) {
  const m = actor?.getFlag(MODULE_ID, "mark");
  if ( !m ) return null;
  const conc = actor.effects.filter(e => e.statuses?.has("concentrating"));
  const ok = conc.some(e => e.getFlag("dnd5e", "item")?.id === m.itemId || String(e.origin ?? "").includes(m.itemId) || e.name.includes(m.item));
  return ok ? m : null;
}

function onDamage(config) {
  if ( !enabled("markDamage") ) return;
  const activity = config.subject;
  const actor = activity?.actor;
  const m = markOf(actor);
  if ( !m ) { if ( actor?.getFlag?.(MODULE_ID, "mark") && actor.isOwner ) actor.unsetFlag(MODULE_ID, "mark"); return; }
  const isAttack = activity.type === "attack";
  if ( !isAttack || (!m.any && activity.item.type !== "weapon") ) return;
  const live = [...game.user.targets].map(t => t.actor?.uuid);
  if ( !(live.length ? live : recentTargets()).includes(m.target) ) return;
  const type = m.type || config.rolls?.[0]?.options?.types?.[0] || config.rolls?.[0]?.options?.type || "";
  const base = config.rolls?.[0];
  if ( !base ) return;
  // A copy of the weapon's own roll setup (dnd5e expects its fields), with the mark's die and damage type.
  const extra = foundry.utils.deepClone(base);
  extra.parts = [m.die];
  extra.options = { ...(extra.options ?? {}), type, types: type ? [type] : (extra.options?.types ?? []), flavor: m.item };
  config.rolls.push(extra);
}

/* ---------- wiring ---------- */

const pendingTargets = new Map();   // activity uuid -> target actor uuids, noted as the activity starts
// The user's last non-empty targets and when they were picked: a redraw can empty game.user.targets mid-cast.
// If the targets were emptied a moment ago (a redraw does that as the cast starts), the cast still uses them; a target
// the player cleared on purpose earlier than that is not reused.
let lastTargets = { uuids: [], clearedAt: 0 };
const recentTargets = () => (lastTargets.uuids.length && Date.now() - lastTargets.clearedAt < 1500 ? lastTargets.uuids : []);

export function registerClassFeatures() {
  Hooks.on("targetToken", (user, token, targeted) => {
    if ( user !== game.user ) return;
    const now = [...game.user.targets].map(t => t.actor?.uuid).filter(Boolean);
    if ( now.length ) lastTargets = { uuids: now, clearedAt: 0 };
    else if ( !lastTargets.clearedAt ) lastTargets.clearedAt = Date.now();
  });
  Hooks.on("dnd5e.preUseActivity", (activity) => {
    if ( activity?.item && (MARK_RE.test(activity.item.name) || /^bardic inspiration$/i.test(activity.item.name)) ) {
      const now = [...game.user.targets].map(t => t.actor?.uuid).filter(Boolean);
      pendingTargets.set(activity.uuid, now.length ? now : recentTargets());
    }
  });
  Hooks.on("dnd5e.postUseActivity", (activity, usageConfig, results) => {
    try {
      const name = activity?.item?.name ?? "";
      if ( enabled("bardicInspiration") && /^bardic inspiration$/i.test(name) ) onBardicInspiration(activity);
      if ( enabled("markDamage") && activity.item?.type === "spell" && MARK_RE.test(name) ) onMark(activity, results);
    } catch(err) { console.error(`${MODULE_ID} | class features`, err); }
  });
  Hooks.on("dnd5e.preRollDamageV2", (config) => { try { onDamage(config); } catch(err) { console.error(`${MODULE_ID} | mark damage`, err); } });
  Hooks.on("renderChatMessageHTML", (message, html) => { try { decorateRoll(message, html); } catch(err) { console.error(`${MODULE_ID} | inspiration`, err); } });
  // The lead GM applies inspiration to the creatures named on the card.
  Hooks.on("createChatMessage", async (message) => {
    const insp = message.getFlag(MODULE_ID, "inspire");
    if ( !insp || !leadGM() ) return;
    for ( const uuid of insp.targets ?? [] ) {
      const a = await fromUuid(uuid);
      if ( a ) await a.setFlag(MODULE_ID, "inspiration", { die: insp.die, from: insp.from, ts: Date.now() });
    }
  });
}
