/* ASVP Stator — préparation d’un match par le coach : compo sur le terrain, compos types, binômes, consignes,
   page du match à venir. Une compo = six joueurs sur le terrain et un libéro (6x6), ou quatre joueuses sans libéro
   (4x4 : en losange) ; c’est une compo fixe, sans rotation. */
(function (root) {
  "use strict";
  const { html, useState } = root.htmPreact;
  const C = root.StatorCore;
  const { store, api, q, lsGet } = root.StatorStore;
  const U = root.StatorUI;
  const { Icon, cx, plural, fmtDate, fmtTime, TeamLogo } = U;

  /* ---------- Modèle ---------- */
  // Les places du terrain, vues de notre fond, nommées par leur numéro de poste (comme dans la saisie).
  // 6x6 : 4, 3, 2 au filet, 5, 6, 1 à l’arrière, le libéro à côté.
  // 4x4 : en losange, sans libéro. Pointe avant au filet (poste 3), deux ailes (4 à gauche, 2 à droite),
  // pointe arrière (poste 1). col : colonne de la case dans la grille de trois.
  const SIX = C.TEAM.format !== 4;
  const SLOTS = (SIX ? [
    { p: 4, row: "front" }, { p: 3, row: "front" }, { p: 2, row: "front" },
    { p: 5, row: "back" }, { p: 6, row: "back" }, { p: 1, row: "back" },
  ] : [
    { p: 3, row: "front", col: 2 },
    { p: 4, row: "mid", col: 1 }, { p: 2, row: "mid", col: 3 },
    { p: 1, row: "back", col: 2 },
  ]).map((s) => Object.assign(s, { label: "Poste " + s.p }));
  const POS = SLOTS.map((s) => s.p).sort();
  const STARTERS = (SIX ? "les six de départ" : "les quatre de départ") + (SIX ? " et le libéro" : "");
  const ROLE_ORDER = ["passeur", "pointu", "r4", "central", "libero"];
  const roleLabel = (k) => { const r = C.ROLES.find((x) => x.k === k); return r ? r.label : ""; };
  const posteOf = (id) => { const p = q.roster().find((x) => x.id === id); return (p && p.poste) || ""; };
  const emptyLineup = (label) => ({ label, positions: {}, libero: "", pairs: [], comment: "" });
  const onCourt = (lu) => POS.map((p) => lu.positions[p]).concat([lu.libero]).filter(Boolean);
  /* Joueurs à placer, groupés par poste dans l’ordre du jeu. */
  function grouped(players) {
    const ps = players.map((p) => ({ id: p.id, name: p.name, poste: posteOf(p.id) }));
    return ROLE_ORDER.concat([""]).map((k) => ({ k, label: k ? roleLabel(k) : "Sans poste", players: ps.filter((p) => p.poste === k) })).filter((g) => g.players.length);
  }
  /* Binômes : un joueur du terrain a au plus un binôme ; un remplaçant peut être le binôme de plusieurs titulaires
     (un R4 remplaçant pour les deux R4, par exemple). */
  const partnersIn = (lu, id) => (lu.pairs || []).filter((x) => x.includes(id)).map((pr) => pr.find((x) => x !== id));
  const partnerIn = (lu, id) => partnersIn(lu, id)[0] || "";
  /* Binômes encore utiles : au moins un des deux joue ; deux fois le même binôme n’en fait qu’un. */
  function livePairs(pairs, positions, libero) {
    const on = new Set(Object.values(positions || {}).concat([libero]).filter(Boolean)), seen = new Set();
    return (pairs || []).filter((pr) => {
      const k = pr.slice().sort().join("|");
      if (pr.length !== 2 || pr[0] === pr[1] || seen.has(k) || !pr.some((x) => on.has(x))) return false;
      seen.add(k);
      return true;
    });
  }
  /* Remplaçants : les joueurs qui ne sont ni sur le terrain ni libéro, avec les titulaires dont ils sont le binôme. */
  function bench(lu, players) {
    const on = new Set(onCourt(lu));
    return players.filter((p) => !on.has(p.id)).map((p) => ({ id: p.id, name: p.name, poste: posteOf(p.id), partners: partnersIn(lu, p.id).filter((x) => on.has(x)) }));
  }
  /* Échauffement : une heure avant le match. */
  function warmup(time) {
    const m = /^(\d{2}):(\d{2})$/.exec(time || "");
    if (!m) return "";
    const h = (Number(m[1]) + 23) % 24;
    return String(h).padStart(2, "0") + ":" + m[2];
  }
  /* Joueurs d’une compo qui ne sont pas dans la liste donnée (joueurs du match) : places, libéro et binômes. */
  function outIds(lu, players) {
    const ok = new Set(players.map((p) => p.id));
    return [...new Set(onCourt(lu).concat([].concat.apply([], lu.pairs || [])))].filter((id) => !ok.has(id));
  }
  /* Garde d’une compo type seulement les joueurs de la liste ; renvoie la compo et les joueurs écartés. */
  function keepOnly(tpl, players) {
    const ok = new Set(players.map((p) => p.id)), positions = {};
    Object.keys(tpl.positions || {}).forEach((k) => { if (ok.has(tpl.positions[k])) positions[k] = tpl.positions[k]; });
    const libero = ok.has(tpl.libero) ? tpl.libero : "";
    return { positions, libero, pairs: livePairs((tpl.pairs || []).filter((pr) => pr.every((id) => ok.has(id))).map((x) => x.slice()), positions, libero),
      dropped: outIds(cloneLineup(tpl), players) };
  }
  const cloneLineup = (x) => ({ label: x.label || "", positions: Object.assign({}, x.positions || {}), libero: x.libero || "", pairs: (x.pairs || []).map((p) => p.slice()), comment: x.comment || "" });

  /* ---------- Terrain ---------- */
  /* Une case du terrain : le poste en en-tête (couleur du poste), le nom du joueur et son binôme. */
  function Tile({ id, slot, libero, editor, players, lu, onPick, onPair, check }) {
    const poste = libero ? "libero" : posteOf(id);
    const head = libero ? "Libéro" : id ? slot.p + " · " + (roleLabel(poste) || "poste ?") : slot.label;
    const partners = id ? partnersIn(lu, id) : [];
    const partner = partners[0] || "";
    const isOut = (x) => !!check && !!x && !!players && !players.some((p) => p.id === x); // pas dans les joueurs du match
    const OUT = C.g(" (pas convoqué)", " (pas convoquée)");
    if (editor) {
      const on = onCourt(lu), taken = new Set(on.filter((x) => x !== id));
      const opts = libero ? [{ k: "", label: "", players: players.filter((p) => !taken.has(p.id)).map((p) => ({ id: p.id, name: p.name, poste: posteOf(p.id) })) }] : grouped(players);
      // Binôme : un remplaçant, même s’il est déjà le binôme d’un autre titulaire ; ceux du même poste en premier.
      const candidates = players.filter((p) => !on.includes(p.id))
        .sort((x, y) => (posteOf(x.id) === poste ? 0 : 1) - (posteOf(y.id) === poste ? 0 : 1));
      const alsoOf = (x) => partnersIn(lu, x).filter((y) => y !== id && on.includes(y)); // titulaires dont il est déjà le binôme
      return html`<div class=${cx("vb-pos edit", "pos-" + (poste || "none"), id && "set", libero && "lib", slot.col && "col-" + slot.col)}>
        <span class="vb-head">${head}</span>
        <select value=${id || ""} aria-label=${libero ? "Libéro" : C.g("Joueur ", "Joueuse ") + slot.label.toLowerCase()} onChange=${(e) => onPick(e.target.value)}>
          <option value="">— libre —</option>
          ${isOut(id) ? html`<option value=${id}>${q.name(id) + OUT}</option>` : null}
          ${libero
            ? opts[0].players.map((x) => html`<option key=${x.id} value=${x.id}>${x.name}</option>`)
            : opts.map((g) => html`<optgroup key=${g.k} label=${g.label}>${g.players.map((x) => html`<option key=${x.id} value=${x.id} disabled=${taken.has(x.id)}>${x.name}${taken.has(x.id) ? " (déjà placé)" : ""}</option>`)}</optgroup>`)}
        </select>
        ${!id ? null : partner || candidates.length
          ? html`<label class=${cx("vb-pair-pick", partner && "set", isOut(partner) && "out")} title="Binôme">
              ${partner ? html`<${Icon} name="swap" size=${13} />` : null}
              <select class="vb-pair-sel" value=${partner} aria-label=${"Binôme de " + q.name(id)} onChange=${(e) => onPair(id, e.target.value, partner)}>
                <option value="">${partner ? "Retirer le binôme" : "+ binôme"}</option>
                ${partner && !candidates.some((x) => x.id === partner) ? html`<option value=${partner}>${q.name(partner) + (isOut(partner) ? OUT : "")}</option>` : null}
                ${candidates.map((x) => { const also = x.id === partner ? [] : alsoOf(x.id); return html`<option key=${x.id} value=${x.id}>${x.name}${isOut(x.id) ? OUT : ""}${posteOf(x.id) ? " · " + roleLabel(posteOf(x.id)) : ""}${also.length ? " (déjà binôme : " + also.map(q.name).join(", ") + ")" : ""}</option>`; })}
              </select></label>`
          : null}
        ${partners.length > 1 ? html`<small class="vb-pair">Aussi binôme de ${partners.slice(1).map(q.name).join(", ")}</small>` : null}
      </div>`;
    }
    return html`<div class=${cx("vb-pos", "pos-" + (id ? poste || "none" : "empty"), libero && "lib", slot && slot.col && "col-" + slot.col, isOut(id) && "out")} title=${isOut(id) ? q.name(id) + OUT : ""}>
      <span class="vb-head">${head}</span>
      <b class="vb-name">${id ? q.name(id) : "—"}</b>
      ${partners.map((x) => html`<small key=${x} class=${cx("vb-pair", isOut(x) && "out")} title=${isOut(x) ? "Binôme" + OUT : "Binôme"}><${Icon} name="swap" size=${12} />${q.name(x)}</small>`)}
    </div>`;
  }
  /* Le terrain vu de notre fond, filet en haut ; le libéro à côté, à la hauteur de la rangée arrière. */
  function Court({ lu, editor, onPick, onPair, players, check }) {
    const tile = (s) => html`<${Tile} key=${s.p} slot=${s} id=${lu.positions[s.p] || ""} editor=${editor} players=${players} lu=${lu} onPick=${(id) => onPick(s.p, id)} onPair=${onPair} check=${check} />`;
    return html`<div class=${cx("vb-wrap", !SIX && "four")}>
      <div class="vb-court" role="group" aria-label="Terrain">
        <div class="vb-net"><span>Filet</span></div>
        <div class="vb-row">${SLOTS.filter((s) => s.row === "front").map(tile)}</div>
        <div class="vb-attack"><span>3 m</span></div>
        ${!SIX && html`<div class="vb-row mid">${SLOTS.filter((s) => s.row === "mid").map(tile)}</div>`}
        <div class="vb-row back">${SLOTS.filter((s) => s.row === "back").map(tile)}
          ${SIX && html`<div class="vb-libero"><${Tile} slot=${{ label: "Libéro" }} id=${lu.libero || ""} libero editor=${editor} players=${players} lu=${lu} onPick=${(id) => onPick("libero", id)} onPair=${onPair} check=${check} /></div>`}
        </div>
      </div>
    </div>`;
  }
  function Bench({ lu, players }) {
    const list = bench(lu, players);
    if (!list.length) return null;
    return html`<div class="vb-bench">
      <span class="eyebrow">${C.g("Remplaçants", "Remplaçantes")}</span>
      <ul>${list.map((p) => html`<li key=${p.id} class=${"pos-" + (p.poste || "none")}><span class="vb-dot"></span><b>${p.name}</b><small>${roleLabel(p.poste) || ""}</small>${p.partners.length ? html`<span class="vb-pair" title="Binôme"><${Icon} name="swap" size=${13} />${p.partners.map(q.name).join(", ")}</span>` : null}</li>`)}</ul>
    </div>`;
  }
  /* Une compo en lecture : terrain (avec les binômes), commentaire, remplaçants. */
  function LineupView({ lu, players, squadNote }) {
    const out = squadNote ? outIds(lu, players) : [];
    return html`<div class="vb-view">
      ${out.length ? html`<p class="vb-out-note" role="note"><${Icon} name="info" size=${16} /><span>${out.map(q.name).join(", ")} : pas dans ${C.g("les joueurs", "les joueuses")} du match (barré sur le terrain).</span></p>` : null}
      <${Court} lu=${lu} players=${players} check=${squadNote} />
      ${lu.comment ? html`<p class="vb-comment"><${Icon} name="info" size=${16} /><span>${lu.comment}</span></p>` : null}
      <${Bench} lu=${lu} players=${players} />
    </div>`;
  }

  /* ---------- Éditeur : compo d’un match (m) ou compo type (template, null = nouvelle) ---------- */
  function LineupEditor({ m, template, kind, start, onDone }) {
    const isTemplate = m === undefined;
    const training = isTemplate && ((template && template.kind === "training") || (!template && kind === "training"));
    const players = isTemplate ? q.active() : q.playersOf(m.id);
    const [lineups, setLineups] = useState(() => (isTemplate ? [cloneLineup(template || emptyLineup(""))] : (m.lineups && m.lineups.length ? m.lineups.map(cloneLineup) : [emptyLineup("Set 1")])));
    const [cur, setCur] = useState(() => Math.max(0, Math.min(start || 0, lineups.length - 1))); // compo ouverte depuis la page du match
    const [name, setName] = useState(template ? template.name : "");
    const [tplChoice, setTplChoice] = useState("");
    const [saveAs, setSaveAs] = useState("");
    const lu = lineups[cur];
    // Mises à jour fonctionnelles : deux changements dans la même seconde ne s’écrasent pas.
    const update = (patch) => setLineups((prev) => prev.map((x, i) => (i === cur ? Object.assign({}, x, patch) : x)));
    const pick = (p, id) => {
      if (p === "libero") { update({ libero: id, pairs: livePairs(lu.pairs, lu.positions, id) }); return; }
      const positions = Object.assign({}, lu.positions);
      if (id) positions[p] = id; else delete positions[p];
      // Le binôme d’un joueur qui quitte le terrain disparaît avec lui (sinon le remplaçant resterait lié, sans qu’on le voie).
      update({ positions, pairs: livePairs(lu.pairs, positions, lu.libero) });
    };
    /* Binôme d’un joueur du terrain : on remplace son binôme actuel (prev) par other, ou on le retire (other vide).
       Les autres binômes de other restent : un remplaçant peut couvrir plusieurs titulaires. */
    const pair = (id, other, prev) => setLineups((prev2) => prev2.map((x, i) => {
      if (i !== cur) return x;
      const same = (pr, a, b) => pr.includes(a) && pr.includes(b);
      const pairs = (x.pairs || []).filter((pr) => !(prev && same(pr, id, prev)) && !(other && same(pr, id, other)));
      return Object.assign({}, x, { pairs: other ? pairs.concat([[id, other]]) : pairs });
    }));
    // Compo type appliquée à un match : seuls les joueurs du match sont repris.
    const apply = (tpl) => {
      if (!tpl) return;
      const k = keepOnly(tpl, players);
      update({ positions: k.positions, libero: k.libero, pairs: k.pairs, comment: lu.comment || tpl.comment || "" });
      U.toast(k.dropped.length ? "Compo type appliquée, sans " + k.dropped.map(q.name).join(", ") + " (pas dans " + C.g("les joueurs", "les joueuses") + " du match)." : "Compo type appliquée.");
    };
    const add = () => { if (lineups.length < 4) { setLineups(lineups.concat([emptyLineup("Set " + (lineups.length + 1))])); setCur(lineups.length); } };
    const remove = () => { const next = lineups.filter((_, i) => i !== cur); setLineups(next.length ? next : [emptyLineup("Set 1")]); setCur(0); };
    const clean = (x) => ({ label: (x.label || "").trim(), positions: x.positions, libero: x.libero || "", pairs: livePairs(x.pairs, x.positions, x.libero), comment: (x.comment || "").trim() });
    const saveTemplate = (tplName) => {
      const list = q.templates().slice();
      const id = template ? template.id : C.uid("t-");
      const doc = Object.assign({ id, name: tplName.trim() }, training ? { kind: "training" } : {}, clean(lu));
      const i = list.findIndex((t) => t.id === id);
      if (i >= 0) list[i] = doc; else list.push(doc);
      api.saveConfig(Object.assign({}, store.config, { templates: list }));
      return doc;
    };
    const save = () => {
      if (isTemplate) {
        if (!name.trim()) { U.toast(training ? "Donne un nom à la compo d’entraînement." : "Donne un nom à la compo type."); return; }
        saveTemplate(name);
        onDone(1);
        return;
      }
      const list = lineups.map(clean).filter((x) => Object.keys(x.positions).length || x.libero);
      api.saveMatch(Object.assign({}, store.matches[m.id] || m, { lineups: list, updatedAt: new Date().toISOString() }));
      onDone(list.length);
    };
    const templates = q.templates().filter((t) => t.kind !== "training"); // les compos d’entraînement restent à part
    const outNow = isTemplate ? [] : outIds(lu, players);
    return html`<div class="lineup-editor">
      ${isTemplate
        ? html`<div class="field"><label for="tpl-name"><b>${training ? "Nom de la compo d’entraînement" : "Nom de la compo type"}</b><small>${training ? "ex. Équipe A, Équipe B, Atelier réception" : SIX ? "ex. Équipe type, Sans Kévin, 6 avec 2 passeurs" : "ex. Équipe type, Sans la passeuse titulaire"}</small></label><input id="tpl-name" value=${name} maxlength="40" onInput=${(e) => setName(e.target.value)} data-autofocus /></div>`
        : html`
        <div class="lu-tabs" role="tablist">
          ${lineups.map((x, i) => html`<button type="button" key=${i} role="tab" aria-selected=${i === cur} class=${cx("lu-tab", i === cur && "on")} onClick=${() => setCur(i)}>${x.label || "Compo " + (i + 1)}</button>`)}
          ${lineups.length < 4 && html`<button type="button" class="lu-tab add" onClick=${add} aria-label="Ajouter une compo"><${Icon} name="plus" size=${14} />Compo</button>`}
        </div>
        <div class="field-row">
          <div class="field"><label for="lu-label"><b>Nom de la compo</b><small>${SIX ? "ex. Set 1, Si Kévin absent" : "ex. Set 1, Si une titulaire est absente"}</small></label><input id="lu-label" value=${lu.label || ""} maxlength="40" onInput=${(e) => update({ label: e.target.value })} /></div>
          <div class="field"><label for="lu-tpl"><b>Partir d’une compo type</b><small>${templates.length ? "réglées dans l’onglet Équipe" : "aucune pour l’instant (onglet Équipe)"}</small></label>
            <div class="add-row">
              <select id="lu-tpl" value=${tplChoice} disabled=${!templates.length} onChange=${(e) => setTplChoice(e.target.value)}><option value="">${templates.length ? "Choisir…" : "—"}</option>${templates.map((t) => html`<option key=${t.id} value=${t.id}>${t.name}</option>`)}</select>
              <button type="button" class="btn ghost sm" disabled=${!tplChoice} onClick=${() => apply(templates.find((t) => t.id === tplChoice))}>Appliquer</button>
            </div></div>
        </div>`}
      <p class="muted small">${SIX
        ? "Place les six joueurs sur le terrain et le libéro à côté (les listes sont rangées par poste). « + binôme » sous un joueur lui associe un remplaçant au profil proche ; un même remplaçant peut être le binôme de plusieurs titulaires."
        : C.g("Place les quatre joueurs sur le terrain, en losange : poste 3 au filet, postes 4 et 2 sur les ailes, poste 1 à l’arrière (les listes sont rangées par poste). « + binôme » sous un joueur lui associe un remplaçant au profil proche ; un même remplaçant peut être le binôme de plusieurs titulaires.",
          "Place les quatre joueuses sur le terrain, en losange : poste 3 au filet, postes 4 et 2 sur les ailes, poste 1 à l’arrière (les listes sont rangées par poste). « + binôme » sous une joueuse lui associe une remplaçante au profil proche ; une même remplaçante peut être le binôme de plusieurs titulaires.")}</p>
      ${!isTemplate ? html`<p class="muted small">Les compos d’un match sont lues par l’équipe comme celles du match. Pour un entraînement, utilise plutôt « Compos d’entraînement » dans l’onglet Équipe.</p>` : null}
      ${outNow.length ? html`<p class="vb-out-note" role="alert"><${Icon} name="info" size=${16} /><span>${outNow.map(q.name).join(", ")} : pas dans ${C.g("les joueurs", "les joueuses")} du match. Remplace-les, ou ajoute-les au match avec « Date, lieu, ${C.g("joueurs", "joueuses")} ».</span></p>` : null}
      ${onCourt(lu).length && !bench(lu, players).length ? html`<p class="muted small">${C.g("Aucun remplaçant", "Aucune remplaçante")} : ${C.g("tous les joueurs", "toutes les joueuses")} ${isTemplate ? "de l’effectif" : "du match"} sont sur le terrain, il n’y a personne à mettre en binôme.</p>` : null}
      <${Court} lu=${lu} editor players=${players} onPick=${pick} onPair=${pair} check=${!isTemplate} />
      <div class="field"><label for="lu-comment"><b>Commentaire du coach</b><small>sur cette compo</small></label>
        <textarea id="lu-comment" rows="3" maxlength="1000" value=${lu.comment || ""} onInput=${(e) => update({ comment: e.target.value })} placeholder=${SIX ? "ex. Kévin et Lucas permutent si la réception souffre" : "ex. On permute à l’arrière si la réception souffre"}></textarea></div>
      ${!isTemplate && html`<div class="field lu-saveas"><span class="lbl"><b>Garder cette compo comme compo type</b><small>pour la réutiliser sur d’autres matchs</small></span>
        <div class="add-row"><input value=${saveAs} maxlength="40" placeholder="Nom de la compo type" aria-label="Nom de la compo type" onInput=${(e) => setSaveAs(e.target.value)} />
          <button type="button" class="btn ghost sm" disabled=${!saveAs.trim() || !onCourt(lu).length} onClick=${() => { saveTemplate(saveAs); setSaveAs(""); U.toast("Compo type « " + saveAs.trim() + " » enregistrée."); }}>Enregistrer la compo type</button></div></div>`}
      <div class="row-btns end">
        ${!isTemplate && (lineups.length > 1 || onCourt(lu).length) ? html`<button type="button" class="btn ghost" onClick=${remove}><${Icon} name="trash" size=${16} />Supprimer cette compo</button>` : null}
        <button type="button" class="btn primary" onClick=${save}><${Icon} name="check" size=${18} />Enregistrer</button>
      </div>
    </div>`;
  }

  /* ---------- Consignes du coach : une liste à priorités, du rouge au vert, ou sans priorité ---------- */
  const LEVELS = [{ k: 1, label: "Essentiel", name: "Rouge" }, { k: 2, label: "Important", name: "Orange" },
    { k: 3, label: "Bon à savoir", name: "Vert" }, { k: 0, label: "Sans priorité", name: "Sans priorité" }];
  const levelOf = (k) => LEVELS.find((l) => l.k === k) || LEVELS[3];
  // Du rouge au vert, puis les consignes sans priorité ; à priorité égale, l’ordre du coach est gardé.
  const byLevel = (items) => items.slice().sort((a, b) => (a.level || 4) - (b.level || 4));
  const CONSIGNE_MAX = 1000;
  /* Postes visés par une consigne : aucun = toute l’équipe. Filtrer sur un poste garde aussi les consignes pour tous. */
  const rolesOf = (c) => (Array.isArray(c.roles) ? c.roles : []);
  const forRole = (c, role) => !role || !rolesOf(c).length || rolesOf(c).indexOf(role) >= 0;
  function RoleTag({ k }) {
    return html`<span class=${"cs-tag pos-" + k}><span class=${"cs-dot pos-" + k}></span>${roleLabel(k)}</span>`;
  }
  function ConsignesView({ items, role }) {
    const shown = byLevel(items).filter((c) => forRole(c, role));
    if (!shown.length) return html`<p class="muted">Aucune consigne pour ce poste.</p>`;
    return html`<ol class="consignes">${shown.map((c, i) => html`<li key=${i} class=${"lvl-" + (c.level || 0)}>
      ${c.level ? html`<span class="cs-badge">${levelOf(c.level).label}</span>` : null}
      <div class="cs-main"><span class="cs-text">${c.text}</span>
        ${rolesOf(c).length ? html`<span class="cs-tags">${rolesOf(c).map((k) => html`<${RoleTag} key=${k} k=${k} />`)}</span>` : null}</div>
    </li>`)}</ol>`;
  }
  /* Filtre des consignes : toutes, « pour moi » (le poste du joueur connecté), ou un poste. */
  const meOnRoster = () => q.roster().find((p) => p.id === lsGet("asvp-stator-me", null)) || null;
  function ConsignesFilter({ items, role, setRole }) {
    const me = meOnRoster();
    const used = C.ROLES.filter((r) => items.some((c) => rolesOf(c).indexOf(r.k) >= 0));
    if (!used.length) return null; // aucune consigne ciblée : pas de filtre
    const count = (k) => items.filter((c) => forRole(c, k)).length;
    const chip = (k, label, extra) => html`<button type="button" key=${k || "all"} class=${cx("cs-chip", k && "pos-" + k, role === k && "on")} aria-pressed=${role === k} onClick=${() => setRole(k)}>
      ${k ? html`<span class=${"cs-dot pos-" + k}></span>` : null}${label}<small>${count(k)}</small>${extra || null}</button>`;
    return html`<div class="cs-filter" role="group" aria-label="Filtrer les consignes par poste">
      ${chip(null, "Toutes")}
      ${me && me.poste && roleLabel(me.poste) ? html`<button type="button" class=${cx("cs-chip me", role === me.poste && "on")} aria-pressed=${role === me.poste} onClick=${() => setRole(me.poste)}><${Icon} name="users" size=${14} />Pour moi · ${roleLabel(me.poste)}<small>${count(me.poste)}</small></button>` : null}
      ${used.map((r) => chip(r.k, r.label))}
    </div>`;
  }
  function ConsignesEditor({ m, onDone }) {
    const [items, setItems] = useState(() => (m.consignes && m.consignes.length ? m.consignes.map((c) => Object.assign({}, c)) : [{ text: "", level: 1 }]));
    const set = (i, patch) => setItems((prev) => prev.map((c, j) => (j === i ? Object.assign({}, c, patch) : c)));
    const toggleRole = (i, k) => set(i, { roles: k ? (rolesOf(items[i]).indexOf(k) >= 0 ? rolesOf(items[i]).filter((x) => x !== k) : rolesOf(items[i]).concat([k])) : [] });
    const save = () => {
      const list = items.map((c) => Object.assign({ text: (c.text || "").trim(), level: c.level }, rolesOf(c).length ? { roles: C.ROLES.map((r) => r.k).filter((k) => rolesOf(c).indexOf(k) >= 0) } : {})).filter((c) => c.text);
      api.saveMatch(Object.assign({}, store.matches[m.id] || m, { consignes: list, updatedAt: new Date().toISOString() }));
      onDone(list.length);
    };
    return html`<div class="note-editor">
      <p class="muted small">Une consigne par case (elle peut tenir sur plusieurs lignes), avec sa priorité au-dessus : <b class="cs-ink-1">Essentiel</b>, <b class="cs-ink-2">Important</b>, <b class="cs-ink-3">Bon à savoir</b> ou Sans priorité. Sous chaque consigne, les postes concernés (« Tous » par défaut) : ${C.g("chaque joueur", "chaque joueuse")} peut alors filtrer les consignes de son poste.</p>
      <ul class="cs-rows">${items.map((c, i) => html`<li key=${i} class=${"lvl-" + c.level}>
        <div class="cs-body">
          <div class="cs-levels" role="group" aria-label="Priorité">${LEVELS.map((l) => html`<button type="button" key=${l.k} class=${cx("cs-lvl", "lvl-" + l.k, (c.level || 0) === l.k && "on")} aria-pressed=${(c.level || 0) === l.k} title=${l.name} onClick=${() => set(i, { level: l.k })}>${l.label}</button>`)}</div>
          <textarea rows="1" value=${c.text} maxlength=${CONSIGNE_MAX} placeholder=${["Service long sur leur passeur", "Bloc fermé sur le pointu", "On parle en défense"][i % 3]} aria-label=${"Consigne " + (i + 1)} onInput=${(e) => set(i, { text: e.target.value })}></textarea>
          <div class="cs-roles" role="group" aria-label=${"Postes concernés par la consigne " + (i + 1)}>
            <button type="button" class=${cx("cs-chip", !rolesOf(c).length && "on")} aria-pressed=${!rolesOf(c).length} onClick=${() => toggleRole(i, null)}>Tous</button>
            ${C.ROLES.map((r) => html`<button type="button" key=${r.k} class=${cx("cs-chip", "pos-" + r.k, rolesOf(c).indexOf(r.k) >= 0 && "on")} aria-pressed=${rolesOf(c).indexOf(r.k) >= 0} onClick=${() => toggleRole(i, r.k)}><span class=${"cs-dot pos-" + r.k}></span>${r.label}</button>`)}
          </div>
        </div>
        <button type="button" class="icon-btn" aria-label="Retirer cette consigne" onClick=${() => setItems((prev) => prev.filter((_, j) => j !== i))}><${Icon} name="x" size=${16} /></button>
      </li>`)}</ul>
      <div class="row-btns">
        ${items.length < 30 && html`<button type="button" class="btn ghost sm" onClick=${() => setItems((prev) => prev.concat([{ text: "", level: 2 }]))}><${Icon} name="plus" size=${16} />Ajouter une consigne</button>`}
      </div>
      ${items.some((c) => c.text.trim()) ? html`<div class="note-preview"><span class="eyebrow">Aperçu, du rouge au vert puis sans priorité</span><${ConsignesView} items=${items.filter((c) => c.text.trim())} /></div>` : null}
      <div class="row-btns end"><button type="button" class="btn primary" onClick=${save}><${Icon} name="check" size=${18} />Enregistrer</button></div>
    </div>`;
  }

  /* ---------- Onglet Consignes : une consigne du coach pour chaque joueur, valable toute la saison ---------- */
  // Le coach connecté les écrit et les voit toutes ; sans profil coach sur ce serveur (ou hors serveur), tout le monde.
  // Dans l’app, chaque joueur ne voit que la sienne (ce n’est pas un secret : il n’y a pas de mot de passe joueur).
  const coachMode = () => !store.readOnly && (store.mode !== "api" || !store.coach || !store.coach.available || !!store.coach.coach);
  const persoAll = () => (store.config && store.config.consignes) || {};
  function ConsignesPage({ me, openSheet }) {
    const perso = persoAll();
    const [items, setItems] = useState(() => Object.assign({}, perso));
    const [dirty, setDirty] = useState(false);
    const PL = C.g("joueur", "joueuse");
    if (!coachMode()) {
      const mine = me ? perso[me] || "" : "";
      return html`<div class="page">
        <div class="page-head"><div><h1 class="h-page">Consignes</h1><p class="muted">Ce que le coach te demande de travailler cette saison.</p></div></div>
        ${!me ? html`<section class="card">
            <p>Choisis ton nom pour voir ta consigne.</p>
            <div class="row-btns"><button class="btn primary" onClick=${() => openSheet({ type: "who" })}>Qui es-tu ?</button></div>
          </section>`
          : mine ? html`<section class="card cp-card mine"><h2 class="h-sec"><${Icon} name="flag" size=${20} />Ta consigne, ${q.name(me)}</h2><p class="cp-text">${mine}</p></section>`
          : html`<section class="card"><p class="muted">Le coach n’a pas encore écrit de consigne pour toi.</p></section>`}
      </div>`;
    }
    const active = q.active();
    const others = Object.keys(items).filter((id) => (items[id] || "").trim() && !active.some((p) => p.id === id)); // plus dans l’effectif
    const set = (id, v) => { setItems((prev) => Object.assign({}, prev, { [id]: v })); setDirty(true); };
    const row = (id, name, sub) => html`<div class="field cp-row" key=${id}>
      <label for=${"cp-" + id}><b>${name}</b>${sub ? html`<small>${sub}</small>` : null}</label>
      <textarea id=${"cp-" + id} rows="2" maxlength=${CONSIGNE_MAX} value=${items[id] || ""} placeholder="Rien pour l’instant" onInput=${(e) => set(id, e.target.value)}></textarea>
    </div>`;
    const save = () => {
      const clean = {};
      Object.keys(items).forEach((id) => { const t = (items[id] || "").trim(); if (t) clean[id] = t; });
      api.saveConfig(Object.assign({}, store.config, { consignes: clean }));
      setDirty(false);
      U.toast(Object.keys(clean).length ? plural(Object.keys(clean).length, "consigne enregistrée", "consignes enregistrées") + "." : "Consignes effacées.");
    };
    const n = active.filter((p) => (items[p.id] || "").trim()).length;
    return html`<div class="page">
      <div class="page-head"><div><h1 class="h-page">Consignes</h1>
        <p class="muted">Une consigne pour chaque ${PL}, valable toute la saison (${n} sur ${active.length}). Dans l’app, ${C.g("chacun ne voit que la sienne", "chacune ne voit que la sienne")}, dans cet onglet ; toi, tu les vois toutes.</p></div></div>
      <section class="card cp-editor">
        ${grouped(active).map((g) => html`<div class="cp-group" key=${g.k || "none"}>
          <span class=${"eyebrow pos-" + (g.k || "none")}><span class="vb-dot"></span>${g.label}</span>
          ${g.players.map((p) => row(p.id, p.name))}
        </div>`)}
        ${others.length ? html`<div class="cp-group"><span class="eyebrow">Plus dans l’effectif</span>${others.map((id) => row(id, q.name(id), "efface le texte pour retirer sa consigne"))}</div>` : null}
      </section>
      <div class="cp-save">
        <span class="muted small">${dirty ? "Modifications non enregistrées" : "Tout est enregistré"}</span>
        <button type="button" class="btn primary" disabled=${!dirty} onClick=${save}><${Icon} name="check" size=${18} />Enregistrer</button>
      </div>
    </div>`;
  }

  /* ---------- Cartes « Préparation » (consignes + compo), sur la page d’un match ---------- */
  function ConsignesCard({ m, openSheet, prominent }) {
    const items = m.consignes || [];
    const [role, setRole] = useState(null);
    // preventDefault : le bouton est dans l’en-tête du bloc repliable, le toucher ne doit pas le déplier.
    const edit = !store.readOnly && html`<button class="btn ghost sm" onClick=${(e) => { e.preventDefault(); openSheet({ type: "consignes", m }); }}><${Icon} name="edit" size=${16} />${items.length ? "Modifier" : "Écrire les consignes"}</button>`;
    const title = html`<h2 class="h-sec"><${Icon} name="flag" size=${20} />Consignes du coach</h2>`;
    if (!items.length) {
      return html`<section class=${cx("card prep-card consignes-card", prominent && "prominent")}>
        <div class="block-head">${title}${edit}</div>
        <p class="muted">Pas encore de consignes. Le coach note ici le plan de jeu, par priorité (rouge, orange, vert) ou sans priorité.</p>
      </section>`;
    }
    // Bloc repliable, fermé au départ : l’en-tête dit combien il y a de consignes, et combien concernent le joueur connecté.
    const me = meOnRoster();
    const mine = me && me.poste && items.some((c) => rolesOf(c).length) ? items.filter((c) => forRole(c, me.poste)).length : null;
    return html`<details class=${cx("card prep-card consignes-card cs-fold", prominent && "prominent")}>
      <summary class="block-head">
        <span class="cs-fold-title"><span class="cs-chev" aria-hidden="true"><${Icon} name="next" size=${18} /></span>${title}
          <span class="cs-count">${plural(items.length, "consigne", "consignes")}${mine != null ? " · " + mine + " pour toi" : ""}</span></span>
        ${edit}
      </summary>
      <div class="cs-fold-body">
        <${ConsignesFilter} items=${items} role=${role} setRole=${setRole} />
        <${ConsignesView} items=${items} role=${role} />
      </div>
    </details>`;
  }
  function LineupCard({ m, openSheet, compact }) {
    const lineups = m.lineups || [];
    const [cur, setCur] = useState(0);
    const lu = lineups[Math.min(cur, lineups.length - 1)];
    const players = q.playersOf(m.id);
    // « Modifier » ouvre la compo affichée (Training 2 reste Training 2), pas la première.
    const edit = !store.readOnly && html`<button class="btn ghost sm" onClick=${() => openSheet({ type: "lineup", m, index: lineups.length ? Math.min(cur, lineups.length - 1) : 0 })}><${Icon} name="edit" size=${16} />${lineups.length ? "Modifier" : "Faire la compo"}</button>`;
    return html`<section class="card prep-card">
      <div class="block-head"><h2 class="h-sec">Compo du coach</h2>${edit}</div>
      ${lineups.length ? html`
        ${lineups.length > 1 && html`<div class="lu-tabs" role="tablist">${lineups.map((x, i) => html`<button type="button" key=${i} role="tab" aria-selected=${i === cur} class=${cx("lu-tab", i === cur && "on")} onClick=${() => setCur(i)}>${x.label || "Compo " + (i + 1)}</button>`)}</div>`}
        ${lineups.length === 1 && lu.label ? html`<span class="eyebrow">${lu.label}</span>` : null}
        <${LineupView} lu=${lu} players=${players} key=${cur} squadNote />`
        : html`<p class="muted">${compact ? "Pas de compo enregistrée pour ce match." : "Le coach n’a pas encore annoncé sa compo. " + STARTERS.charAt(0).toUpperCase() + STARTERS.slice(1) + " s’afficheront ici, sur le terrain, avec " + C.g("les remplaçants", "les remplaçantes") + " et les binômes."}</p>`}
    </section>`;
  }
  const hasPrep = (m) => !!((m.lineups && m.lineups.length) || (m.consignes && m.consignes.length));
  /* Onglet « Avant-match » de la page d’un match joué : les consignes et la compo du coach, gardées pour toujours. */
  function PrepTab({ m, openSheet }) {
    return html`<div class="prep-tab">
      <${ConsignesCard} m=${m} openSheet=${openSheet} prominent />
      <${LineupCard} m=${m} openSheet=${openSheet} compact />
    </div>`;
  }
  /* Binômes d’un joueur dans les compos d’un match (pour la liste des convoqués). */
  function partnerOf(m, id) {
    const all = [];
    (m.lineups || []).forEach((lu) => partnersIn(lu, id).forEach((p) => { if (all.indexOf(p) < 0) all.push(p); }));
    return all;
  }

  /* ---------- Page d’un match à venir ---------- */
  function daysUntil(day) {
    const [y, mo, d] = day.split("-").map(Number), [ty, tmo, td] = C.todayIso().split("-").map(Number);
    return Math.round((new Date(y, mo - 1, d) - new Date(ty, tmo - 1, td)) / 864e5);
  }
  /* Réponses SportEasy d’un match de la poule : dispos, sans réponse, absents, non convoqués. */
  const SE_GROUPS = [["available", "Dispos"], ["rsvp", "Sans réponse"], ["unavailable", "Absents"], ["not_selected", "Non convoqués"]];
  function SeAnswers({ code }) {
    const se = store.sporteasy, ev = se && code ? se.events[code] : null;
    if (!ev) return null;
    const who = (x) => (x.player ? q.name(x.player) : x.name);
    const url = se.team && se.team.url ? se.team.url + "event/" + ev.id + "/" : "";
    const n = (g) => ev.groups[g].length;
    return html`<section class="card se-card">
      <div class="block-head"><h2 class="h-sec">Réponses SportEasy</h2>${url ? html`<a class="btn ghost sm" href=${url} target="_blank" rel="noopener noreferrer">SportEasy<${Icon} name="next" size=${14} /></a>` : null}</div>
      <p class="se-counts">${SE_GROUPS.filter(([g]) => g === "available" || n(g)).map(([g, label]) => html`<span key=${g} class=${"se-n se-" + g}><b>${n(g)}</b> ${label.toLowerCase()}</span>`)}</p>
      ${SE_GROUPS.filter(([g]) => n(g)).map(([g, label]) => html`<div key=${g} class=${"se-group se-" + g}><span class="eyebrow">${label}</span>
        <ul>${ev.groups[g].map((x, i) => html`<li key=${i} class=${x.player ? "" : "se-out"} title=${x.player ? "" : "Pas relié à un joueur de l’effectif (onglet Équipe)"}>${who(x)}</li>`)}</ul></div>`)}
      ${!n("available") && !n("rsvp") && !n("unavailable") ? html`<p class="muted small">Personne n’a encore répondu (convocations pas encore envoyées ?).</p>` : null}
      <p class="muted small">Lu sur SportEasy ${se.updatedAt ? "le " + new Date(se.updatedAt).toLocaleString("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : ""}, toutes les 3 heures.</p>
    </section>`;
  }
  const venueLabel = (v) => (v === "dom" ? "À domicile" : v === "ext" ? "À l’extérieur" : "");
  function Upcoming({ m, go, openSheet }) {
    const LG = root.StatorLeague;
    const info = LG ? LG.fixtureInfo(m) : null; // salle, adresse, maillots, classement de l’adversaire (site FFVolley)
    const k = daysUntil(m.date);
    const players = q.playersOf(m.id);
    const groups = grouped(players);
    const gym = info && info.gym;
    const warm = warmup(m.time);
    const meet = info ? info.meet : ""; // rendez-vous donné par le coach (correction du match)
    const start = C.matchStart(m), opens = C.entryOpensAt(m);
    const started = !!start && Date.now() >= start.getTime();
    const hhmm = (d) => String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    return html`<div>
      <section class="match-band upcoming-band">
        <div class="match-band-in">
          <button class="icon-btn on-band" onClick=${() => go({ view: "home" })} aria-label="Retour aux matchs"><${Icon} name="back" /></button>
          <div class="mb-main">
            <span class="eyebrow on-band">${started ? "Match en cours" : "Match à venir · " + (k === 0 ? "aujourd’hui" : k === 1 ? "demain" : "J-" + k)}${m.competition ? " · " + m.competition : ""}${k <= 0 && opens ? " · saisie des stats dès " + fmtTime(hhmm(opens)) : ""}</span>
            <div class="board sm"><span class="board-team"><${TeamLogo} us size=${36} />${q.us()}</span><span class="board-vs">vs</span><span class="board-team opp">${m.opponent}<${TeamLogo} name=${m.opponent} size=${36} /></span></div>
            <div class="up-when">
              <span class="up-date"><${Icon} name="cal" size=${18} />${fmtDate(m.date, { weekday: "long", day: "numeric", month: "long" })}${m.time ? html` · <b>${fmtTime(m.time)}</b>` : html` · <i>heure à préciser</i>`}</span>
              <span class="up-warm"><${Icon} name="ball" size=${18} />${meet ? html`Rendez-vous à <b>${fmtTime(meet)}</b>` : html`Échauffement ${warm ? html`à <b>${fmtTime(warm)}</b>` : html`<b>1 h avant</b>`}`}</span>
              <span class="up-place"><${Icon} name="pin" size=${18} />${venueLabel(m.venue) || "Lieu à préciser"}${gym ? html` · <b>${gym.name}</b>` : null}</span>
            </div>
          </div>
        </div>
        <div class="match-actions">
          ${!store.readOnly && html`<button class="btn on-band-ghost sm" onClick=${() => openSheet({ type: "match-form", m })}><${Icon} name="edit" size=${16} />Date, lieu, ${C.g("joueurs", "joueuses")}</button>`}
          ${!store.readOnly && html`<button class="btn on-band-ghost sm" onClick=${() => openSheet({ type: "delete", m })} aria-label="Supprimer le match"><${Icon} name="trash" size=${16} /></button>`}
        </div>
      </section>
      <div class="page wide">
        ${info && LG.SeDateAsk ? html`<${LG.SeDateAsk} f=${info.fixture} />` : null}
        <${ConsignesCard} m=${m} openSheet=${openSheet} prominent />
        <div class="summary-grid">
        <div class="col">
          <${LineupCard} m=${m} openSheet=${openSheet} />
        </div>
        <div class="col">
          <section class="card up-info">
            <h2 class="h-sec">Infos pratiques</h2>
            ${info && info.fixture.fix ? html`<${LG.FixNote} f=${info.fixture} />` : null}
            <dl class="up-facts">
              <div><dt>Quand</dt><dd><b>${fmtDate(m.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</b>${m.time ? html`, match à ${fmtTime(m.time)}` : html`, <span class="warn">heure à préciser</span>`}</dd></div>
              ${meet ? html`<div><dt>Rendez-vous</dt><dd><b>${fmtTime(meet)}</b> à la salle.</dd></div>`
                : html`<div><dt>Chauffe</dt><dd>${warm ? html`<b>${fmtTime(warm)}</b>, ` : ""}une heure avant le match : on arrive en tenue.</dd></div>`}
              <div><dt>Où</dt><dd>${gym ? html`<b>${gym.name}</b>${gym.address ? html`<br />${gym.address}` : null}<br /><a class="btn ghost sm up-maps" href=${gym.maps} target="_blank" rel="noopener noreferrer"><${Icon} name="pin" size=${15} />Itinéraire</a>` : html`${venueLabel(m.venue) || html`<span class="warn">Lieu à préciser</span>`}${m.venue === "ext" ? html` <span class="muted">· salle à confirmer</span>` : null}`}</dd></div>
              ${info && (info.ourColors || info.theirColors) ? html`<div><dt>Maillots</dt><dd>${q.us()} <b>${(info.ourColors || "?").toLowerCase()}</b> · ${m.opponent} <b>${(info.theirColors || "?").toLowerCase()}</b>${info.ourColors && info.theirColors && /bleu/i.test(info.ourColors) && /bleu/i.test(info.theirColors) ? html` <span class="warn">— couleurs proches, prévoir le second jeu</span>` : null}</dd></div>` : null}
              ${info && info.code ? html`<div><dt>Championnat</dt><dd>${info.title} · match ${info.code}${info.round ? ", journée " + info.round : ""}</dd></div>` : null}
            </dl>
            ${info && LG.canFix() ? html`<div class="row-btns"><button class="btn ghost sm" onClick=${() => openSheet({ type: "fixture-fix", code: info.code })}><${Icon} name="edit" size=${15} />Horaire ou salle changés ? Corriger</button></div>` : null}
          </section>
          ${info && info.rank ? html`<section class="card up-opp">
            <div class="block-head"><h2 class="h-sec"><${TeamLogo} name=${m.opponent} size=${30} />L’adversaire</h2><span class="rank-chip">${LG.ordinal(info.rank)} sur ${info.teams}</span></div>
            <div class="tm-kpis">
              <div class="tm-kpi"><b>${info.pts}</b><small>${info.pts > 1 ? "points" : "point"} au classement</small></div>
              <div class="tm-kpi"><b>${info.v}–${info.d}</b><small>victoires – défaites</small></div>
              <div class="tm-kpi"><b>${info.sw}–${info.sl}</b><small>sets</small></div>
            </div>
            ${info.last ? html`<p class="small">Dernier match : <b>${info.last}</b></p>` : null}
            ${info.h2h ? html`<p class="small">Contre nous : ${info.h2h}</p>` : null}
            <button class="btn ghost sm" onClick=${() => openSheet({ type: "team", team: info.team })}>Fiche complète de ${m.opponent}</button>
          </section>` : null}
          <${SeAnswers} code=${info && info.code} />
          <section class="card">
            <div class="block-head"><h2 class="h-sec">${C.g("Joueurs convoqués", "Joueuses convoquées")}</h2><span class="muted">${plural(players.length, C.g("joueur", "joueuse"), C.g("joueurs", "joueuses"))}</span></div>
            ${q.squadOf(m.id) && info && store.sporteasy && store.sporteasy.applied.includes(info.code) ? html`<p class="muted small">D’après les dispos SportEasy, reprises à chaque nouvelle réponse. Le coach peut ajuster avec « Date, lieu, ${C.g("joueurs", "joueuses")} ».</p>` : null}
            ${q.squadOf(m.id) ? null : html`<p class="muted small">Tout l’effectif, tant que le coach n’a pas fait sa sélection (« Date, lieu, ${C.g("joueurs", "joueuses")} »).</p>`}
            <div class="up-squad">${groups.map((g) => html`<div key=${g.k} class=${"pos-" + (g.k || "none")}><span class="eyebrow"><span class="vb-dot"></span>${g.label}</span><ul>${g.players.map((p) => { const partners = partnerOf(m, p.id); return html`<li key=${p.id}>${p.name}${partners.length ? html`<small class="vb-pair"><${Icon} name="swap" size=${12} />${partners.map(q.name).join(", ")}</small>` : null}</li>`; })}</ul></div>`)}</div>
          </section>
        </div>
        </div>
      </div>
    </div>`;
  }

  root.StatorPrep = { Court, LineupView, LineupEditor, LineupCard, ConsignesCard, ConsignesEditor, ConsignesView, ConsignesPage, PrepTab, Upcoming, hasPrep, warmup, roleLabel, coachMode };
})(window);
