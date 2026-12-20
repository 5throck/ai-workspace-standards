// Team directory slice (Stage 2): list, grouping, delete confirms, creation modal,
// provisioning poll (ONE timer per tenant via the shared poll manager — never two).

import { el, esc } from "./dom.js";
import { recencyGroupLabel, RECENCY_GROUP_ORDER } from "../app-helpers.js";

export function mountTeams(app, container) {
  const tr = app.tr;
  const state = { groups: [], catalog: [], filter: "" };
  let presetOpener = null;

  async function loadGroups() {
    try {
      const body = await app.api("/auth/me/groups");
      state.groups = body.groups ?? [];
    } catch {
      state.groups = [];
    }
  }
  async function loadCatalog() {
    try {
      const body = await app.api("/v1/models");
      state.catalog = body.data ?? [];
    } catch {
      state.catalog = [];
    }
  }
  const groupNameOf = (id) => state.groups.find((g) => g.groupId === id)?.name ?? id;
  const displayName = (t) => t.name || (t.status === "failed" ? tr("teams.failedTeam") : tr("workspace.newTeam"));
  const turnsLabel = (n) => tr("teams.turns", { count: n ?? 0 });

  // ── provisioning poll: one timer per tenant ───────────────────────────────
  function watchProvisioning(team) {
    if (team.status !== "provisioning") return;
    app.polls.start(`prov:${team.tenantId}`, async () => {
      try {
        const d = await app.api(`/tenants/${encodeURIComponent(team.tenantId)}`);
        if (d.status !== "provisioning") {
          app.polls.stop(`prov:${team.tenantId}`);
          app.say(d.status === "ready" ? tr("workspace.readyNote", { name: displayName(team) }) : tr("workspace.provisionFailed", { error: d.error ?? "unknown" }));
          await app.loadTeams();
        }
      } catch {
        /* transient — keep polling */
      }
    }, 1000);
  }
  app.hooks.teamsLoaded = () => {
    render();
    for (const t of app.state.teams) watchProvisioning(t);
  };
  app.onRerender(render);

  // ── delete confirms ───────────────────────────────────────────────────────
  function confirmVariantDelete(variant, tenants) {
    const list = tenants.map((t) => el("div", { text: tr("workspace.deleteVariantRow", { name: displayName(t), turns: t.sessions ?? 0 }) }));
    const wrap = app.showModal({
      title: tr("workspace.deleteVariantModalTitle", { variant }),
      bodyHtml: `<div class="field">${esc(tr("workspace.deleteVariantModalIntro", { count: tenants.length }))}</div>`,
    });
    const box = wrap.querySelector(".ws-modal");
    box.append(...list);
    const ack = el("input", { type: "checkbox" });
    const err = el("div", { class: "ws-err", role: "status" });
    const go = el("button", { class: "ws-btn danger", type: "button", disabled: "true", text: tr("workspace.deleteVariantGo") });
    const cancel = el("button", { class: "ws-btn", type: "button", text: tr("common.cancel"), onclick: () => wrap.remove() });
    ack.addEventListener("change", () => go.removeAttribute("disabled"));
    go.addEventListener("click", async () => {
      go.setAttribute("disabled", "");
      for (const t of tenants) {
        try {
          await app.api(`/tenants/${encodeURIComponent(t.tenantId)}`, { method: "DELETE" });
        } catch (e2) {
          err.textContent = `⚠ ${e2.message ?? tr("workspace.deleteFailed")}`;
          go.removeAttribute("disabled");
          return;
        }
      }
      if (tenants.some((t) => t.tenantId === app.state.currentTenantId)) app.state.currentTenantId = "";
      wrap.remove();
      await app.loadTeams();
    });
    box.append(el("label", { class: "field", style: "flex-direction:row;align-items:center;gap:6px;" }, ack, " ", tr("workspace.deleteVariantAck")), err, el("div", { class: "row" }, el("span", { class: "grow" }), cancel, go));
  }

  async function confirmSharedDelete(team, name) {
    await loadGroups();
    const g = state.groups.find((x) => x.groupId === team.ownerGroup);
    const members = g?.members ?? [];
    const wrap = app.showModal({
      title: tr("workspace.deleteSharedTitle"),
      bodyHtml: `<div class="field">${esc(tr("workspace.deleteSharedBody", { name, group: g?.name ?? team.ownerGroup ?? "unknown group" }))}</div>
<div class="field">${members.length ? members.map((m) => `• ${esc(m)}`).join("<br>") : esc(tr("workspace.deleteSharedMembersUnavailable"))}</div>
<label class="field" style="flex-direction:row;align-items:center;gap:6px;"><input type="checkbox" id="ws-sd-ack" style="width:auto"> ${esc(tr("workspace.deleteSharedAck"))}</label>
<div class="ws-err" id="ws-sd-err" role="status"></div>
<div class="row"><span class="grow"></span><button id="ws-sd-cancel" class="ws-btn" type="button">${esc(tr("common.cancel"))}</button><button id="ws-sd-go" class="ws-btn danger" type="button" disabled>${esc(tr("workspace.deleteSharedGo"))}</button></div>`,
    });
    const ack = wrap.querySelector("#ws-sd-ack");
    const go = wrap.querySelector("#ws-sd-go");
    ack.addEventListener("change", () => { go.disabled = !ack.checked; });
    wrap.querySelector("#ws-sd-cancel").addEventListener("click", () => wrap.remove());
    go.addEventListener("click", async () => {
      go.disabled = true;
      try {
        await app.api(`/tenants/${encodeURIComponent(team.tenantId)}`, { method: "DELETE" });
        if (team.tenantId === app.state.currentTenantId) app.state.currentTenantId = "";
        wrap.remove();
        await app.loadTeams();
      } catch (e2) {
        wrap.querySelector("#ws-sd-err").textContent = `⚠ ${e2.message ?? tr("workspace.deleteFailed")}`;
        go.disabled = false;
      }
    });
  }

  async function deleteTeam(team) {
    const name = displayName(team);
    if (team.teamKind === "shared") return confirmSharedDelete(team, name);
    if (!confirm(tr("workspace.deleteConfirm", { name }))) return;
    try {
      await app.api(`/tenants/${encodeURIComponent(team.tenantId)}`, { method: "DELETE" });
      if (team.tenantId === app.state.currentTenantId) app.state.currentTenantId = "";
      await app.loadTeams();
    } catch {
      app.say(tr("workspace.deleteFailed"));
    }
  }

  // ── new-team modal ────────────────────────────────────────────────────────
  async function openNewTeamModal(presetMessage = "") {
    await Promise.all([loadGroups(), loadCatalog()]);
    let kind = "personal";
    const wrap = app.showModal({
      title: tr("workspace.newTeamTitle"),
      bodyHtml: `<div class="field" style="flex-direction:row;gap:6px;align-items:center;">
  <button type="button" id="ws-nt-personal" class="ws-btn">${esc(tr("workspace.kindPersonal"))}</button>
  <button type="button" id="ws-nt-shared" class="ws-btn">${esc(tr("workspace.kindShared"))}</button>
  <span class="note grow" id="ws-nt-hint">${esc(tr("workspace.kindPersonalHint"))}</span>
</div>
<div class="field ws-hidden" id="ws-nt-group-row"><label for="ws-nt-group">${esc(tr("workspace.ownerGroup"))}</label><select id="ws-nt-group"></select></div>
<div class="field"><input id="ws-nt-name" placeholder="${esc(tr("workspace.teamNamePlaceholder"))}"></div>
<label class="field" style="flex-direction:row;align-items:center;gap:6px;"><input type="checkbox" id="ws-nt-beta" style="width:auto"> ${esc(tr("workspace.includeBeta"))}</label>
<div id="ws-nt-list" style="display:flex;flex-direction:column;gap:6px;max-height:260px;overflow:auto;"></div>
<div class="ws-err" id="ws-nt-err" role="alert"></div>
<div class="row"><span class="grow"></span><button id="ws-nt-close" class="ws-btn" type="button">${esc(tr("common.close"))}</button></div>`,
    });
    const beta = wrap.querySelector("#ws-nt-beta");
    beta.checked = app.storage.getItem("gw-beta") === "1";
    const groupSel = wrap.querySelector("#ws-nt-group");
    const renderGroups = () => {
      groupSel.innerHTML = state.groups.length
        ? state.groups.map((g) => `<option value="${esc(g.groupId)}">${esc(g.name || g.groupId)} · ${esc(tr("workspace.members", { count: g.members?.length ?? g.memberCount ?? 0 }))}</option>`).join("")
        : `<option value="">${esc(tr("workspace.noGroups"))}</option>`;
    };
    const renderKind = () => {
      wrap.querySelector("#ws-nt-personal").classList.toggle("ws-hidden", false);
      wrap.querySelector("#ws-nt-personal").style.background = kind === "personal" ? "var(--accent)" : "";
      wrap.querySelector("#ws-nt-shared").style.background = kind === "shared" ? "var(--accent)" : "";
      wrap.querySelector("#ws-nt-group-row").classList.toggle("ws-hidden", kind !== "shared");
      wrap.querySelector("#ws-nt-hint").textContent = kind === "shared" ? tr("workspace.kindSharedHint") : tr("workspace.kindPersonalHint");
    };
    const renderList = () => {
      const list = state.catalog.filter((m) => beta.checked || m.meta?.status !== "beta");
      const box = wrap.querySelector("#ws-nt-list");
      box.textContent = "";
      if (list.length === 0) {
        box.append(el("div", { class: "ws-note", text: tr("workspace.noVariants") }));
        return;
      }
      for (const m of list) {
        box.append(el("button", { class: "ws-opt", type: "button", text: m.id + (m.meta?.status === "beta" ? " · beta" : ""), onclick: () => void createTeam(m.id) }));
      }
    };
    const createTeam = async (variant) => {
      const name = wrap.querySelector("#ws-nt-name").value.trim();
      if (kind === "shared" && !groupSel.value) {
        wrap.querySelector("#ws-nt-err").textContent = tr("workspace.pickGroupFirst");
        return;
      }
      try {
        const body = await app.api("/sessions", {
          method: "POST",
          body: { variant, ...(name ? { name } : {}), ...(kind === "shared" ? { group: groupSel.value } : {}) },
        });
        wrap.remove();
        await app.loadTeams();
        const team = app.teamById(body.tenantId);
        if (team) app.selectTeam(team);
        if (presetMessage) app.hooks.presetComposer?.(presetMessage);
      } catch (e2) {
        wrap.querySelector("#ws-nt-err").textContent = `⚠ ${e2.message ?? tr("workspace.teamCreateFailed")}`;
        if (presetMessage) app.hooks.presetComposer?.(presetMessage);
      }
    };
    wrap.querySelector("#ws-nt-personal").addEventListener("click", () => { kind = "personal"; renderKind(); });
    wrap.querySelector("#ws-nt-shared").addEventListener("click", async () => { kind = "shared"; await loadGroups(); renderGroups(); renderKind(); });
    beta.addEventListener("change", () => { app.storage.setItem("gw-beta", beta.checked ? "1" : "0"); renderList(); });
    wrap.querySelector("#ws-nt-close").addEventListener("click", () => wrap.remove());
    renderGroups();
    renderKind();
    renderList();
  }
  presetOpener = openNewTeamModal;
  app.hooks.openNewTeam = (preset = "") => void openNewTeamModal(preset);

  // ── rendering ─────────────────────────────────────────────────────────────
  function render() {
    container.textContent = "";
    const teams = app.state.teams;
    const newBtn = el("button", { class: "ws-btn primary", type: "button", text: tr("workspace.newTeam"), onclick: () => void openNewTeamModal() });
    const grouping = app.storage.getItem("gw-grouping") ?? "variant";
    const groupToggle = el("button", { class: "ws-btn", type: "button", "aria-pressed": String(grouping === "variant"), title: tr("workspace.groupingTitle"), text: grouping === "variant" ? tr("workspace.groupVariant") : tr("workspace.groupRecency") });
    groupToggle.addEventListener("click", () => {
      app.storage.setItem("gw-grouping", grouping === "variant" ? "recency" : "variant");
      render();
    });
    container.append(newBtn, el("div", { style: "display:flex;justify-content:space-between;align-items:center;gap:6px;" }, el("span", { class: "ws-note", text: tr("workspace.sessions") }), groupToggle));

    if (teams.length > 0) {
      const search = el("input", { type: "search", placeholder: tr("atlas.filterPlaceholder"), "aria-label": tr("atlas.filterAria"), class: "ws-input", style: "width:100%;" });
      search.value = state.filter;
      search.addEventListener("input", () => { state.filter = search.value; paintList(listBox); });
      container.append(search);
    }
    const listBox = el("div", { class: "ws-scroll" });
    container.append(listBox);
    paintList(listBox, teams, grouping);
  }

  function paintList(listBox, teamsAll = app.state.teams, groupingAll = app.storage.getItem("gw-grouping") ?? "variant") {
    listBox.textContent = "";
    const needle = state.filter.trim().toLowerCase();
    const teams = needle ? teamsAll.filter((t) => (t.name ?? "").toLowerCase().includes(needle) || t.variant.toLowerCase().includes(needle)) : teamsAll;
    if (teamsAll.length === 0) {
      listBox.append(el("div", { class: "ws-note", text: tr("teams.emptyAccount") }));
      return;
    }
    if (teams.length === 0) {
      listBox.append(el("div", { class: "ws-note", text: tr("teams.noMatches", { query: state.filter.trim() }) }));
      return;
    }
    let collapsed = {};
    try { collapsed = JSON.parse(app.storage.getItem("gw-collapsed-groups") || "{}"); } catch { /* ignore */ }
    const groups = new Map();
    if (groupingAll === "variant") {
      for (const t of teams) (groups.get(t.variant) ?? groups.set(t.variant, []).get(t.variant)).push(t);
    } else {
      for (const t of teams) {
        const label = recencyGroupLabel(t.createdAt);
        (groups.get(label) ?? groups.set(label, []).get(label)).push(t);
      }
    }
    const labels = groupingAll === "variant" ? [...groups.keys()].sort() : RECENCY_GROUP_ORDER.filter((l) => groups.has(l));
    for (const label of labels) {
      const groupTeams = groups.get(label);
      const head = el("div", { class: "ws-grouphead" });
      if (groupingAll === "variant") {
        head.append(el("span", { text: `${collapsed[label] ? "▸" : "▾"} ${label}` }));
        const del = el("button", { class: "gd", type: "button", text: tr("workspace.deleteVariant"), title: tr("workspace.deleteVariantTitle", { variant: label }) });
        del.addEventListener("click", (e) => { e.stopPropagation(); confirmVariantDelete(label, groupTeams); });
        head.append(del);
        head.addEventListener("click", () => {
          const next = { ...collapsed, [label]: !collapsed[label] };
          app.storage.setItem("gw-collapsed-groups", JSON.stringify(next));
          render();
        });
      } else {
        head.append(el("span", { text: tr(`recency.${label}`) }));
      }
      listBox.append(head);
      if (groupingAll === "variant" && collapsed[label]) continue;
      const ul = el("ul", { class: "ws-list" });
      for (const team of groupTeams) {
        const name = displayName(team);
        const row = el("li", {});
        const btn = el("button", { class: `ws-row${team.tenantId === app.state.currentTenantId ? " active" : ""}`, type: "button", title: name, "aria-current": team.tenantId === app.state.currentTenantId ? "true" : "false" });
        btn.append(
          el("span", { class: "name-wrap" }, el("span", { class: "nm", text: name }),
            team.teamKind === "shared" ? el("span", { class: "status-chip ready", style: "margin-left:4px;", text: tr("teams.shared") + " · " + groupNameOf(team.ownerGroup) }) : null,
            team.status === "failed" ? el("span", { class: "status-chip failed", style: "margin-left:4px;", text: tr("switcher.chipFailed") }) : null,
            team.status === "provisioning" ? el("span", { class: "status-chip provisioning", style: "margin-left:4px;", text: tr("switcher.chipProvisioning") }) : null),
          el("span", { class: "meta", text: turnsLabel(team.sessions) }),
        );
        btn.addEventListener("click", () => app.selectTeam(team));
        const del = el("button", { class: "del", type: "button", text: tr("common.delete"), title: tr("workspace.deleteTitle") });
        del.addEventListener("click", (e) => { e.stopPropagation(); void deleteTeam(team); });
        row.append(btn, del);
        row.style.display = "flex";
        ul.append(row);
      }
      listBox.append(ul);
    }
  }
}
