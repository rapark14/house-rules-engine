// Until dawn: an "Until dawn" box on every Active Effect; tagged effects end when the world clock passes the dawn hour.
//
// The flag is flags["house-rules-engine"].untilDawn. Whenever world time moves forward (on the GM's client), the engine
// counts how many dawns it crossed; if any, every tagged effect on actors (world actors, unlinked tokens on scenes) is
// deleted and a card lists them, with Undo to put them back. With DAE, a tagged effect can't also carry a DAE special
// duration that ends it on a rest: that duration is removed when the effect is saved, with a warning.

import { MODULE_ID, enabled, param, daeActive } from "./rules.mjs";
import { changeCard, registerUndo } from "./undo.mjs";

const FLAG = "untilDawn";
const REST_DURATIONS = ["longRest", "shortRest", "newDay"];

function calendar() {
  const c = game.time.calendar;
  const hours = c?.days?.hoursPerDay ?? 24, minutes = c?.days?.minutesPerHour ?? 60, seconds = c?.days?.secondsPerMinute ?? 60;
  return { secondsPerHour: minutes * seconds, secondsPerDay: hours * minutes * seconds, hours };
}

/** How many dawns lie in (from, to]. */
export function dawnsBetween(from, to) {
  if ( !(to > from) ) return 0;
  const { secondsPerHour, secondsPerDay, hours } = calendar();
  const hour = Math.min(Math.max(0, Number(param("dawnDurations", "dawnHour")) || 0), hours - 1);
  const offset = hour * secondsPerHour;
  return Math.floor((to - offset) / secondsPerDay) - Math.floor((from - offset) / secondsPerDay);
}

function taggedEffects() {
  const actors = [...game.actors];
  for ( const s of game.scenes ) for ( const t of s.tokens ) if ( !t.actorLink && t.actor ) actors.push(t.actor);
  const out = [];
  for ( const a of actors ) for ( const e of a.allApplicableEffects?.() ?? a.effects ) if ( e.getFlag(MODULE_ID, FLAG) ) out.push(e);
  return out;
}

async function expire() {
  const effects = taggedEffects();
  if ( !effects.length ) return;
  const saved = effects.map(e => ({ parent: e.parent.uuid, data: e.toObject() }));
  const lines = effects.map(e => `<li>${foundry.utils.escapeHTML(e.parent?.name ?? "")}: ${foundry.utils.escapeHTML(e.name)}</li>`).join("");
  // One delete per actor or item, not one per effect.
  const byParent = new Map();
  for ( const e of effects ) (byParent.get(e.parent) ?? byParent.set(e.parent, []).get(e.parent)).push(e.id);
  for ( const [parent, ids] of byParent ) await parent.deleteEmbeddedDocuments("ActiveEffect", ids);
  await changeCard({ title: "Dawn", kind: "restoreDawnEffects", data: saved, public: true,
    body: `<p>The sun rises. These effects end at dawn:</p><ul>${lines}</ul>` });
}

/** Remove DAE rest durations from an effect tagged "Until dawn" (they would end it at a rest instead). */
function stripDaeRest(effect, data) {
  if ( !daeActive() ) return;
  const tagged = foundry.utils.getProperty(data, `flags.${MODULE_ID}.${FLAG}`) ?? effect.getFlag?.(MODULE_ID, FLAG);
  const special = foundry.utils.getProperty(data, "flags.dae.specialDuration") ?? effect.flags?.dae?.specialDuration ?? [];
  if ( !tagged || !Array.isArray(special) ) return;
  const keep = special.filter(s => !REST_DURATIONS.includes(s));
  if ( keep.length === special.length ) return;
  foundry.utils.setProperty(data, "flags.dae.specialDuration", keep);
  ui.notifications.warn(`${effect.name ?? "Effect"}: "Until dawn" replaces DAE's rest duration (${special.filter(s => REST_DURATIONS.includes(s)).join(", ")}).`);
}

export function registerDawn() {
  Hooks.on("updateWorldTime", (worldTime, delta) => {
    if ( !enabled("dawnDurations") || game.user !== game.users.activeGM || !(delta > 0) ) return;
    if ( dawnsBetween(worldTime - delta, worldTime) > 0 ) expire().catch(err => console.error(`${MODULE_ID} | dawn`, err));
  });
  Hooks.on("preCreateActiveEffect", (effect, data) => { if ( enabled("dawnDurations") ) stripDaeRest(effect, data); });
  Hooks.on("preUpdateActiveEffect", (effect, changes) => { if ( enabled("dawnDurations") ) stripDaeRest(effect, changes); });

  // The box, on the effect sheet's Duration tab.
  Hooks.on("renderActiveEffectConfig", (app, html) => {
    if ( !enabled("dawnDurations") ) return;
    const root = html instanceof HTMLElement ? html : html[0];
    const tab = root.querySelector('section[data-tab="duration"], .tab[data-tab="duration"]');
    if ( !tab || tab.querySelector(".hre-dawn") ) return;
    const doc = app.document;
    const on = !!doc.getFlag(MODULE_ID, FLAG);
    const group = document.createElement("div");
    group.className = "form-group hre-dawn";
    group.innerHTML = `<label>Until dawn</label><div class="form-fields"><input type="checkbox" name="flags.${MODULE_ID}.${FLAG}" ${on ? "checked" : ""}></div>
      <p class="hint">Ends when the world clock passes dawn (${String(param("dawnDurations", "dawnHour")).padStart(2, "0")}:00), whatever else the duration says.</p>`;
    tab.prepend(group);
  });

  registerUndo("restoreDawnEffects", async saved => {
    const byParent = new Map();
    for ( const { parent, data } of saved ) (byParent.get(parent) ?? byParent.set(parent, []).get(parent)).push(data);
    for ( const [parent, list] of byParent ) {
      const p = await fromUuid(parent);
      if ( p ) await p.createEmbeddedDocuments("ActiveEffect", list, { keepId: true });
    }
  });
}
