// Chat cards for automated changes, each with a GM-only Undo button that reverts that one change.
//
// A card stores { kind, data } in flags["house-rules-engine"].undo; undoers registered by kind do the reverting.
// The card is whispered to the GMs unless public is set.

import { MODULE_ID } from "./rules.mjs";

const UNDOERS = new Map();

/** Register how to revert one kind of change: fn(data) -> Promise. */
export function registerUndo(kind, fn) { UNDOERS.set(kind, fn); }

/** Post a card for a change. */
export async function changeCard({ title, body, kind, data, public: pub = false }) {
  const content = `<div class="hre-card"><h4><i class="fa-solid fa-scale-balanced"></i> ${title}</h4>${body}</div>`;
  return ChatMessage.create({
    content, speaker: { alias: "House Rules" },
    whisper: pub ? [] : game.users.filter(u => u.isGM).map(u => u.id),
    flags: { [MODULE_ID]: { undo: kind ? { kind, data, done: false } : null } }
  });
}

export function registerUndoButtons() {
  Hooks.on("renderChatMessageHTML", (message, html) => {
    const u = message.flags?.[MODULE_ID]?.undo;
    if ( !u ) return;
    const card = html.querySelector(".hre-card");
    if ( !card ) return;
    if ( u.done ) { card.insertAdjacentHTML("beforeend", `<p class="hre-undone"><i class="fa-solid fa-rotate-left"></i> Undone</p>`); return; }
    if ( !game.user.isGM ) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "hre-undo";
    btn.innerHTML = `<i class="fa-solid fa-rotate-left"></i> Undo`;
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        await UNDOERS.get(u.kind)?.(u.data);
        await message.update({ [`flags.${MODULE_ID}.undo.done`]: true });
      } catch(err) {
        console.error(err);
        ui.notifications.error(`Undo failed: ${err.message}`);
        btn.disabled = false;
      }
    });
    card.append(btn);
  });
}
