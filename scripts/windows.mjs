// Two windows:
//  - RulesWindow (GM): every rule with its switch, parameters and how it's carried out (Midi-QOL setting, engine via
//    Midi, engine via dnd5e), plus the presets. Module Settings -> House Rules.
//  - PartyRules (everyone): the rules in effect, explained for players; the GM sees the parameters too.
//    Opened from the Game Settings sidebar ("House Rules") or game.modules.get("house-rules-engine").api.rules().

import { MODULE_ID, RULES, PRESETS, state, setRule, applyPreset, pathOf, midiActive } from "./rules.mjs";
import { midiCritsDrifted } from "./crits.mjs";

const { ApplicationV2 } = foundry.applications.api;
const esc = s => foundry.utils.escapeHTML(String(s ?? ""));
const PATH_ICON = { midi: "fa-plug", "engine-midi": "fa-gears", engine: "fa-dice-d20" };

export class RulesWindow extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "hre-rules-window", classes: ["hre", "hre-rules", "cui-app"],
    window: { title: "House Rules", icon: "fa-solid fa-scale-balanced", resizable: true },
    position: { width: 680, height: 760 }
  };

  static open() { return new RulesWindow().render({ force: true }); }

  #bound = false;

  async _renderHTML() {
    const presets = Object.entries(PRESETS).map(([k, p]) => `<button type="button" class="cui-btn hre-btn" data-preset="${k}" data-tooltip="${esc(p.hint)}">${esc(p.label)}</button>`).join("");
    const cards = RULES.map(r => {
      const st = state(r.id);
      const path = pathOf(r.id);
      const field = (k, p) => {
        const v = st.params[k], dis = !r.built ? "disabled" : "";
        if ( p.type === "boolean" ) return `<input type="checkbox" data-rule="${r.id}" data-param="${k}" data-kind="boolean" ${Number(v) === 1 || v === true ? "checked" : ""} ${dis}>`;
        if ( p.type === "select" ) return `<select data-rule="${r.id}" data-param="${k}" ${dis}>${Object.entries(p.choices).map(([cv, cl]) => `<option value="${esc(cv)}" ${String(v) === String(cv) ? "selected" : ""}>${esc(cl)}</option>`).join("")}</select>`;
        return `<input type="${p.type === "number" ? "number" : "text"}" data-rule="${r.id}" data-param="${k}" value="${esc(v)}"
          ${p.min != null ? `min="${p.min}"` : ""} ${p.max != null ? `max="${p.max}"` : ""} ${p.step != null ? `step="${p.step}"` : ""} ${dis}>`;
      };
      const params = Object.entries(r.params ?? {}).map(([k, p]) => `<label class="cui-field hre-param"><span>${esc(p.label)}</span>${field(k, p)}
        ${p.hint ? `<em>${esc(p.hint)}</em>` : ""}</label>`).join("");
      const warn = r.id === "brutalCrits" && midiCritsDrifted()
        ? `<p class="cui-notice warn hre-warn"><i class="fa-solid fa-triangle-exclamation"></i> Midi-QOL's critical damage option was changed away from "Max Base Roll Crit". Switch the rule off and on to set it again.</p>` : "";
      return `<div class="cui-card hre-rule ${st.enabled ? "on" : ""} ${r.built ? "" : "planned"}">
        <label class="hre-switch"><input type="checkbox" data-toggle="${r.id}" ${st.enabled ? "checked" : ""} ${r.built ? "" : "disabled"}><span></span></label>
        <div class="hre-body"><div class="hre-head"><strong>${esc(r.name)}</strong>${r.built ? "" : `<span class="cui-pill hre-tag">Coming</span>`}</div>
          <p>${esc(r.summary)}</p>
          ${r.built ? `<p class="cui-sub hre-path"><i class="fa-solid ${PATH_ICON[path.kind]}"></i> ${esc(path.label)}</p>` : ""}
          ${params}${warn}</div></div>`;
    }).join("");
    return `<div class="hre-wrap">
      <p class="cui-sub hre-lead">Switch house rules on for this world. Every automated change posts a chat card with an Undo for the GM.
        ${midiActive() ? "Midi-QOL is active: where Midi already does a rule, the engine sets Midi's option instead of doing it twice." : "Midi-QOL isn't active: rules run on dnd5e's own hooks."}</p>
      <div class="hre-presets"><span>Presets</span>${presets}<span class="hre-spacer"></span>
        <button type="button" class="cui-btn hre-btn" data-act="party"><i class="fa-solid fa-users"></i> Party rules page</button></div>
      <div class="hre-list">${cards}</div></div>`;
  }

  _replaceHTML(html, content) {
    content.innerHTML = html;
    if ( this.#bound ) return;
    this.#bound = true;
    content.addEventListener("change", async ev => {
      const el = ev.target;
      if ( el.dataset.toggle ) await setRule(el.dataset.toggle, { enabled: el.checked });
      else if ( el.dataset.param ) await setRule(el.dataset.rule, { params: { [el.dataset.param]:
        el.dataset.kind === "boolean" ? (el.checked ? 1 : 0) : el.type === "number" ? Number(el.value) : el.value } });
      this.render();
    });
    content.addEventListener("click", async ev => {
      const el = ev.target.closest("[data-preset], [data-act]");
      if ( !el ) return;
      if ( el.dataset.preset ) { await applyPreset(el.dataset.preset); return this.render(); }
      if ( el.dataset.act === "party" ) PartyRules.open();
    });
  }
}

export class PartyRules extends ApplicationV2 {
  static DEFAULT_OPTIONS = {
    id: "hre-party-rules", classes: ["hre", "hre-party", "cui-app"],
    window: { title: "House Rules in This Game", icon: "fa-solid fa-scale-balanced", resizable: true },
    position: { width: 560, height: 600 }
  };

  static open() { return new PartyRules().render({ force: true }); }

  async _renderHTML() {
    const gm = game.user.isGM;
    const on = RULES.filter(r => state(r.id).enabled);
    const items = on.map(r => {
      const st = state(r.id);
      const show = (p, v) => p.type === "boolean" ? (Number(v) === 1 ? "yes" : "no") : p.type === "select" ? (p.choices[v] ?? v) : (v === "" ? "(starter)" : v);
      const params = gm ? Object.entries(r.params ?? {}).map(([k, p]) => `<span class="cui-pill hre-chip">${esc(p.label)}: ${esc(show(p, st.params[k]))}</span>`).join("") : "";
      return `<li><strong>${esc(r.name)}</strong><p>${esc(r.party)}</p>${gm ? `<p class="cui-sub hre-path">${esc(pathOf(r.id).label)}</p>` : ""}${params ? `<div>${params}</div>` : ""}</li>`;
    }).join("");
    return `<div class="hre-wrap">${on.length ? `<p class="cui-sub hre-lead">Your GM uses these house rules. Everything else is the rules as written.</p><ul class="hre-party-list">${items}</ul>`
      : `<p class="cui-sub hre-lead">No house rules are switched on: this game uses the rules as written.</p>`}
      ${gm ? `<p class="cui-sub hre-gm-note"><i class="fa-solid fa-eye"></i> You see the settings and how each rule runs; players see the explanations only.</p>` : ""}</div>`;
  }

  _replaceHTML(html, content) { content.innerHTML = html; }
}
