// Three small rules:
//  - restVariant:  gritty (short rest 8 hours, long rest 7 days) or epic rests. dnd5e has this as a setting; the rule
//                  sets it and puts the world's own value back when switched off.
//  - encumbrance:  dnd5e's encumbrance option (variant: encumbered and heavily encumbered by weight), set the same way.
//  - potionsBonus: drinking a potion is a bonus action. Potions on actors whose activities take an action are switched
//                  to a bonus action (each item remembers what it was), and potions added later are switched as they
//                  arrive. Switching the rule off changes them back. 2024 potions already take a bonus action.

import { MODULE_ID, enabled, param } from "./rules.mjs";

const leadGM = () => game.user.isGM && game.users.activeGM?.id === game.user.id;

/** Set (or restore) a dnd5e setting for a rule. Keeps the world's own value in the "restore" setting. */
async function syncSetting(ruleId, key, value) {
  const restore = foundry.utils.deepClone(game.settings.get(MODULE_ID, "restore") ?? {});
  const slot = `dnd5e.${key}`;
  const current = game.settings.get("dnd5e", key);
  if ( enabled(ruleId) ) {
    if ( current === value ) return;
    if ( !(slot in restore) ) restore[slot] = current;
    await game.settings.set("dnd5e", key, value);
  } else {
    if ( !(slot in restore) ) return;
    // Put it back only if it is still the rule's value; a GM who changed it by hand since keeps their choice.
    const rule = { restVariant: param("restVariant", "variant"), encumbrance: param("encumbrance", "variant") }[ruleId];
    if ( current === rule || current === value ) await game.settings.set("dnd5e", key, restore[slot]);
    delete restore[slot];
  }
  await game.settings.set(MODULE_ID, "restore", restore);
}

export async function syncVariants() {
  if ( !leadGM() ) return;
  await syncSetting("restVariant", "restVariant", param("restVariant", "variant") || "gritty");
  await syncSetting("encumbrance", "encumbrance", param("encumbrance", "variant") || "variant");
  await syncPotions();
}

/* ---------- potions ---------- */

const isPotion = item => item?.type === "consumable" && item.system?.type?.value === "potion";

/** The activity changes that make a potion a bonus action, and what to remember. */
function toBonus(item) {
  const updates = {}, was = {};
  for ( const a of item.system.activities ?? [] ) {
    if ( a.activation?.type !== "action" ) continue;
    updates[`system.activities.${a.id}.activation.type`] = "bonus";
    was[a.id] = "action";
  }
  return Object.keys(was).length ? { ...updates, [`flags.${MODULE_ID}.potionWas`]: was } : null;
}

function fromBonus(item) {
  const was = item.getFlag(MODULE_ID, "potionWas");
  if ( !was ) return null;
  const updates = { [`flags.${MODULE_ID}.-=potionWas`]: null };
  for ( const [id, type] of Object.entries(was) ) {
    if ( item.system.activities?.get(id)?.activation?.type === "bonus" ) updates[`system.activities.${id}.activation.type`] = type;
  }
  return updates;
}

function actorsToSweep() {
  const out = [...game.actors];
  for ( const scene of game.scenes ) for ( const t of scene.tokens ) if ( !t.actorLink && t.actor ) out.push(t.actor);
  return out;
}

async function syncPotions() {
  const on = enabled("potionsBonus");
  for ( const actor of actorsToSweep() ) {
    const updates = [];
    for ( const item of actor.items ) {
      if ( !isPotion(item) ) continue;
      const u = on ? (item.getFlag(MODULE_ID, "potionWas") ? null : toBonus(item)) : fromBonus(item);
      if ( u ) updates.push({ _id: item.id, ...u });
    }
    if ( updates.length ) await actor.updateEmbeddedDocuments("Item", updates).catch(err => console.warn(`${MODULE_ID} | potions on ${actor.name}`, err));
  }
}

export function registerVariants() {
  // A potion arriving on an actor while the rule is on takes a bonus action.
  Hooks.on("preCreateItem", (item, data, options, userId) => {
    if ( userId !== game.user.id || !enabled("potionsBonus") || !(item.parent instanceof Actor) || !isPotion(item) ) return;
    const u = toBonus(item);
    if ( u ) item.updateSource(u);
  });
}
