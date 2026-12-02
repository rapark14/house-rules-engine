// Long rests need the GM.
//
// A player's Long Rest click doesn't rest: dnd5e.preLongRest stops it and a request card goes to the GMs (and the
// player). On the card the GM picks how safe the spot is (Town / Safe / Wild / Hostile) and either:
//   Roll and rest  d100 against that rating's interruption chance (rule settings). Interrupted: an encounter is drawn
//                  from the rating's RollTable (or the common one) and the rest gives no benefit; the card's Undo is
//                  "Rest anyway". Not interrupted: the GM's client performs the long rest.
//   Approve        rest without a roll.        Deny   no rest.
// A scene flagged "No long rests here" (Scene config) refuses requests outright. Rests the GM starts, and dnd5e's own
// rest requests sent from the GM (config.request), go through untouched.
// Midi doesn't handle rests; DAE effects that end on a long rest only end when the rest actually happens.

import { MODULE_ID, enabled, param } from "./rules.mjs";
import { changeCard, registerUndo } from "./undo.mjs";

export const RATINGS = [["town", "Town"], ["safe", "Safe"], ["wild", "Wild"], ["hostile", "Hostile"]];
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));

function table(rating) {
  for ( const v of [param("rests", `table_${rating}`), param("rests", "tableAll")] ) {
    const s = String(v ?? "").trim();
    if ( !s ) continue;
    const t = game.tables.getName(s) ?? (s.includes(".") ? fromUuidSync(s) : game.tables.get(s));
    if ( t ) return t;
  }
  return null;
}

/** Perform the rest on the GM's client, marked as approved so the hook lets it through. */
async function rest(actor) {
  return actor.longRest({ dialog: false, chat: true, [MODULE_ID]: { approved: true } });
}

async function requestRest(actor) {
  const scene = canvas?.scene;
  if ( scene?.getFlag(MODULE_ID, "noLongRest") ) {
    ui.notifications.warn(`You can't take a long rest here (${scene.name}).`);
    return;
  }
  const gms = game.users.filter(u => u.isGM).map(u => u.id);
  await ChatMessage.create({
    content: `<div class="hre-card"><h4><i class="fa-solid fa-campground"></i> Long rest requested</h4>
      <p><strong>${esc(actor.name)}</strong> wants to take a long rest${scene ? ` (${esc(scene.name)})` : ""}.</p></div>`,
    speaker: ChatMessage.getSpeaker({ actor }), whisper: [...new Set([...gms, game.user.id])],
    flags: { [MODULE_ID]: { restRequest: { actor: actor.uuid, user: game.user.id, status: "pending" } } }
  });
  ui.notifications.info("Your long rest request went to the GM.");
}

async function resolve(message, action, rating) {
  const req = message.flags[MODULE_ID].restRequest;
  const actor = await fromUuid(req.actor);
  if ( !actor ) return ui.notifications.error("That character no longer exists.");
  const label = RATINGS.find(([k]) => k === rating)?.[1] ?? rating;
  let status = action, outcome = "";
  if ( action === "deny" ) outcome = "The GM said no.";
  else if ( action === "approve" ) { await rest(actor); outcome = "Approved."; status = "done"; }
  else {
    const chance = Math.max(0, Math.min(100, Number(param("rests", `chance_${rating}`)) || 0));
    const roll = await new Roll("1d100").evaluate();
    if ( chance > 0 && roll.total <= chance ) {
      status = "interrupted";
      let encounter = "";
      const t = table(rating);
      if ( t ) {
        const draw = await t.draw({ displayChat: true });
        encounter = draw.results.map(r => r.name || r.description || r.text).filter(Boolean).join(", ");
      }
      outcome = `Interrupted: rolled ${roll.total} against ${chance}% (${label}).`;
      await changeCard({ title: "Rest interrupted", kind: "restAnyway", data: { uuid: actor.uuid }, public: true,
        body: `<p><strong>${esc(actor.name)}</strong>'s long rest is interrupted (${esc(label)}: rolled ${roll.total} against ${chance}%). The rest gives no benefit.</p>
          ${encounter ? `<p><strong>Encounter:</strong> ${esc(encounter)}</p>` : t ? "" : `<p class="hint">No encounter table set for ${esc(label)}.</p>`}` });
    } else {
      await rest(actor);
      status = "done";
      outcome = `Rested: rolled ${roll.total} against ${chance}% (${label}).`;
    }
  }
  await message.update({ [`flags.${MODULE_ID}.restRequest`]: { ...req, status, outcome, rating } });
}

export function registerRests() {
  Hooks.on("dnd5e.preLongRest", (actor, config) => {
    if ( !enabled("rests") || game.user.isGM || config?.request || config?.[MODULE_ID]?.approved ) return;
    requestRest(actor).catch(err => console.error(`${MODULE_ID} | rest request`, err));
    return false;
  });

  Hooks.on("renderChatMessageHTML", (message, html) => {
    const req = message.flags?.[MODULE_ID]?.restRequest;
    if ( !req ) return;
    const card = html.querySelector(".hre-card");
    if ( !card ) return;
    if ( req.status !== "pending" ) {
      const icon = { done: "fa-moon", interrupted: "fa-triangle-exclamation", deny: "fa-xmark" }[req.status] ?? "fa-circle-info";
      card.insertAdjacentHTML("beforeend", `<p class="hre-status"><i class="fa-solid ${icon}"></i> ${esc(req.outcome ?? req.status)}</p>`);
      return;
    }
    if ( !game.user.isGM ) { card.insertAdjacentHTML("beforeend", `<p class="hre-status"><i class="fa-solid fa-hourglass-half"></i> Waiting for the GM.</p>`); return; }
    const opts = RATINGS.map(([k, l]) => `<option value="${k}" ${k === "safe" ? "selected" : ""}>${l} (${Number(param("rests", `chance_${k}`)) || 0}%)</option>`).join("");
    card.insertAdjacentHTML("beforeend", `<div class="hre-rest-controls">
      <label>Spot <select data-rating>${opts}</select></label>
      <div class="hre-rest-buttons"><button type="button" data-rest="roll"><i class="fa-solid fa-dice-d20"></i> Roll and rest</button>
      <button type="button" data-rest="approve"><i class="fa-solid fa-check"></i> Approve</button>
      <button type="button" data-rest="deny"><i class="fa-solid fa-xmark"></i> Deny</button></div></div>`);
    card.querySelectorAll("[data-rest]").forEach(b => b.addEventListener("click", async ev => {
      card.querySelectorAll("[data-rest]").forEach(x => x.disabled = true);
      try { await resolve(message, ev.currentTarget.dataset.rest, card.querySelector("[data-rating]").value); }
      catch(err) { console.error(err); ui.notifications.error(`Rest failed: ${err.message}`); card.querySelectorAll("[data-rest]").forEach(x => x.disabled = false); }
    }));
  });

  // "No long rests here" on the scene sheet.
  Hooks.on("renderSceneConfig", (app, html) => {
    if ( !enabled("rests") ) return;
    const root = html instanceof HTMLElement ? html : html[0];
    if ( root.querySelector(".hre-norest") ) return;
    const tab = root.querySelector('.tab[data-tab="basics"], section[data-tab="basics"], .tab[data-tab="basic"]') ?? root.querySelector(".tab");
    if ( !tab ) return;
    const on = !!app.document.getFlag(MODULE_ID, "noLongRest");
    tab.insertAdjacentHTML("beforeend", `<div class="form-group hre-norest"><label>No long rests here</label>
      <div class="form-fields"><input type="checkbox" name="flags.${MODULE_ID}.noLongRest" ${on ? "checked" : ""}></div>
      <p class="hint">House Rules: players' long rest requests are refused on this scene.</p></div>`);
  });

  registerUndo("restAnyway", async ({ uuid }) => {
    const actor = await fromUuid(uuid);
    if ( actor ) await rest(actor);
  });
}

export { resolve as resolveRestRequest };
