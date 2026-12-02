// House Rules Engine: table house rules as switches, per world. See "House Rules Engine Spec.md".
// Built: brutal crits, lingering death saves, until dawn (phase 1), save extremes (phase 2), rests (phase 3), massive damage,
// lingering injuries and flanking (phase 4), gritty rests, encumbrance and bonus-action potions (28 Nov).

import { MODULE_ID, registerSettings, enabled, state, RULES, adoptDurability, adoptThreat, threat } from "./rules.mjs";
import { registerUndoButtons } from "./undo.mjs";
import { registerCoreCrits, syncMidiCrits } from "./crits.mjs";
import { registerDeathSaves } from "./death.mjs";
import { registerDawn, dawnsBetween } from "./dawn.mjs";
import { registerSaveExtremes } from "./saves.mjs";
import { registerRests, resolveRestRequest } from "./rests.mjs";
import { registerInjuries } from "./injuries.mjs";
import { registerFlanking, syncMidiFlanking, flankingAlly } from "./flanking.mjs";
import { registerVariants, syncVariants } from "./variants.mjs";
import { registerClassFeatures } from "./classfeatures.mjs";
import { registerMastery } from "./mastery.mjs";
import { RulesWindow, PartyRules } from "./windows.mjs";

function onRulesChanged() {
  syncMidiCrits().catch(err => console.error(`${MODULE_ID} | Midi crits`, err));
  syncMidiFlanking().catch(err => console.error(`${MODULE_ID} | Midi flanking`, err));
  syncVariants().catch(err => console.error(`${MODULE_ID} | variants`, err));
  for ( const app of foundry.applications.instances.values() ) if ( app instanceof RulesWindow || app instanceof PartyRules ) app.render();
  // Other modules follow the spreading threat (Atlas, Professions, Ledger, Hearth, Homebrew).
  Hooks.callAll(`${MODULE_ID}.threat`, threat());
}

/* The shared UI kit (styles/ui-kit.css): any window or dialog with the class "cui-app" gets the kit's frame and root
   on its content, so the player's look (the --ui-* tokens) and the kit's buttons, fields and text apply inside it. */
if ( !globalThis.__cuiFrameHook ) {
  globalThis.__cuiFrameHook = true;
  Hooks.on("renderApplicationV2", (app, element) => {
    const el = element instanceof HTMLElement ? element : app.element;
    if ( !el?.classList?.contains("cui-app") ) return;
    el.querySelector(":scope > .window-content")?.classList.add("cui", "cui-window");
  });
}

Hooks.once("init", () => {
  registerSettings(onRulesChanged);
  game.settings.registerMenu(MODULE_ID, "rules", { name: "House Rules", label: "House Rules", icon: "fa-solid fa-scale-balanced",
    hint: "Switch house rules on or off for this world, set their options, or apply a preset.", type: RulesWindow, restricted: true });
  registerUndoButtons();
  registerDeathSaves();
  registerDawn();
  registerSaveExtremes();
  registerRests();
  registerInjuries();
  registerFlanking();
  registerVariants();
  registerClassFeatures();
  registerMastery();
});

Hooks.once("setup", () => registerCoreCrits());

Hooks.once("ready", () => {
  game.modules.get(MODULE_ID).api = { rules: () => PartyRules.open(), settings: () => RulesWindow.open(), enabled, state, RULES, dawnsBetween, resolveRestRequest, flankingAlly,
    /** The spreading threat: { on, name, adjective, names[6], noun }. Hook "house-rules-engine.threat" when it changes. */
    threat, setThreat: (patch) => import("./rules.mjs").then(m => m.setRule("spreadingThreat", patch)) };
  adoptDurability().catch(err => console.error(`${MODULE_ID} | durability`, err));
  adoptThreat().catch(err => console.error(`${MODULE_ID} | threat`, err));
  if ( game.user === game.users.activeGM ) syncMidiCrits().catch(err => console.error(`${MODULE_ID} | Midi crits`, err));
});

// "House Rules" in the Game Settings sidebar, for everyone.
Hooks.on("renderSettings", (app, html) => {
  const root = html instanceof HTMLElement ? html : html[0];
  if ( root.querySelector(".hre-sidebar") ) return;
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "hre-sidebar";
  btn.innerHTML = `<i class="fa-solid fa-scale-balanced"></i> House Rules`;
  btn.addEventListener("click", () => PartyRules.open());
  const anchor = root.querySelector("section.documentation, #settings-documentation, .settings-sidebar section") ?? root.querySelector("section");
  (anchor ?? root).prepend(btn);
});
