// Lingering death saves: failed death saves stay until a long rest.
//
// dnd5e clears death.failure when a character at 0 HP is healed, stabilizes (three successes) or rolls a natural 20.
// When the rule is on, those updates keep the failures (the successes still reset). A long rest clears them, and so
// does setting the failures by hand (sheet or Ledger Party tab), since that change carries no healing or successes. A
// character who reached three failures died, so if they are brought back the slate is clean.
// Campaign Ledger defers to this rule when it is on (its own "failed death saves last" setting steps aside).

import { MODULE_ID, enabled } from "./rules.mjs";
import { changeCard, registerUndo } from "./undo.mjs";

const LONG_REST = { [MODULE_ID]: { longRest: true } };

export function registerDeathSaves() {
  Hooks.on("preUpdateActor", (actor, changes, options) => {
    if ( !enabled("lingeringDeathSaves") || actor.type !== "character" || options?.[MODULE_ID]?.longRest ) return;
    const next = foundry.utils.getProperty(changes, "system.attributes.death.failure");
    const now = actor.system.attributes?.death?.failure ?? 0;
    if ( next === undefined || next >= now || now >= 3 ) return;
    // Only the system's own clears are kept: they come with healing (hit points) or a stabilize / natural 20 (successes).
    // A deliberate change to the failures alone (the sheet, the Ledger's Party tab) goes through.
    const auto = foundry.utils.hasProperty(changes, "system.attributes.hp.value")
      || foundry.utils.hasProperty(changes, "system.attributes.death.success");
    if ( !auto ) return;
    foundry.utils.setProperty(changes, "system.attributes.death.failure", now);
    options[MODULE_ID] = { ...(options[MODULE_ID] ?? {}), kept: now };
  });
  Hooks.on("updateActor", (actor, changes, options, userId) => {
    const kept = options?.[MODULE_ID]?.kept;
    if ( !kept || userId !== game.user.id ) return;
    changeCard({ title: "Death saves kept", kind: "clearDeathSaves", data: { uuid: actor.uuid, was: kept },
      body: `<p><strong>${foundry.utils.escapeHTML(actor.name)}</strong> keeps ${kept} failed death save${kept > 1 ? "s" : ""} until a long rest (Lingering death saves).</p>` });
  });
  Hooks.on("dnd5e.restCompleted", async (actor, result) => {
    if ( !enabled("lingeringDeathSaves") || !result?.longRest || actor?.type !== "character" || !actor.isOwner ) return;
    if ( (actor.system.attributes?.death?.failure ?? 0) > 0 ) await actor.update({ "system.attributes.death.failure": 0 }, LONG_REST);
  });
  registerUndo("clearDeathSaves", async ({ uuid }) => {
    const actor = await fromUuid(uuid);
    if ( actor ) await actor.update({ "system.attributes.death.failure": 0 }, LONG_REST);
  });
}
