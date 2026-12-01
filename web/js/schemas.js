/* ASVP Stator — schémas du coach : positions des joueurs et zones de responsabilité au sol (bloc, réception…).
   Le coach dessine ses schémas types : il déplace les pastilles des joueurs, pose des zones qu’il déforme par leurs
   coins, place l’attaquant adverse. Les joueurs les consultent, et tout le monde peut les faire défiler en plein écran
   (mode présentation : vestiaire, temps mort).
   Coordonnées en mètres sur notre demi-terrain vu de notre fond : x de 0 (gauche) à 9 (droite), y de 0 (filet) à 9
   (fond) ; y négatif = de l’autre côté du filet (attaquant adverse). Enregistrés dans la config (« schemas »),
   modifiables par le coach connecté seulement (voir _schemas dans stator/services.py). */
(function (root) {
  "use strict";
  const { html, useState, useEffect, useRef } = root.htmPreact;
  const C = root.StatorCore;
  const { store, api } = root.StatorStore;
  const U = root.StatorUI;
  const { Icon, Sheet, cx, plural } = U;

  /* ---------- Modèle ---------- */
  const CATS = [
    { k: "bloc", label: "Bloc / défense" }, { k: "reception", label: "Réception" }, { k: "service", label: "Service" },
    { k: "couverture", label: "Couverture" }, { k: "autre", label: "Autre" },
  ];
  const catLabel = (k) => (CATS.find((c) => c.k === k) || CATS[CATS.length - 1]).label;
  const rotLabel = (r) => (r ? "Rotation " + r : "Toutes rotations");
  const SHORT = { passeur: "P", pointu: "Pt", r4: "R4", central: "C", libero: "L" };
  const roleLabel = (k) => { const r = C.ROLES.find((x) => x.k === k); return r ? r.label : ""; };
  const tagOf = (p) => (p && (p.label || SHORT[p.role])) || "?";
  const MAX = { schemas: 60, players: 8, zones: 16, pts: 16, opp: 3 };

  // Cadre du dessin (mètres) : le demi-terrain, une marge autour et une bande de l’autre côté du filet.
  const VB = { x: -1, y: -2.6, w: 11, h: 12.6 };
  const LIM = { x0: VB.x + 0.1, x1: VB.x + VB.w - 0.1, y0: VB.y + 0.1, y1: VB.y + VB.h - 0.1 };
  const snap = (v) => Math.round(v * 20) / 20; // 5 cm
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const fix = (x, y) => [snap(clamp(x, LIM.x0, LIM.x1)), snap(clamp(y, LIM.y0, LIM.y1))];

  // Les six places de départ d’un nouveau schéma : avants au filet, arrières au fond (le coach les déplace).
  const START = [
    { role: "r4", x: 1.5, y: 1.2 }, { role: "central", x: 4.5, y: 1.2 }, { role: "pointu", x: 7.5, y: 1.2 },
    { role: "r4", x: 1.5, y: 6.5 }, { role: "libero", x: 4.5, y: 7.5 }, { role: "passeur", x: 7.5, y: 6.5 },
  ];
  function blank() {
    return { id: C.uid("sc-"), name: "", cat: "bloc", rot: 0, note: "", zones: [], opp: [[7.5, -1.2]],
      players: START.map((p, i) => ({ k: "p" + (i + 1), role: p.role, label: "", x: p.x, y: p.y })) };
  }
  const freeKey = (s) => { let n = 1; while (s.players.some((p) => p.k === "p" + n)) n++; return "p" + n; };
  /* Miroir gauche-droite : « bloc sur leur 2 » se tire de « bloc sur leur 4 ». */
  function mirror(s) {
    return Object.assign({}, s, {
      players: s.players.map((p) => Object.assign({}, p, { x: snap(9 - p.x) })),
      zones: s.zones.map((z) => Object.assign({}, z, { pts: z.pts.map(([x, y]) => [snap(9 - x), y]) })),
      opp: s.opp.map(([x, y]) => [snap(9 - x), y]),
    });
  }
  function centroid(pts) {
    let x = 0, y = 0;
    pts.forEach((p) => { x += p[0]; y += p[1]; });
    return [x / pts.length, y / pts.length];
  }
  const ownerOf = (s, z) => s.players.find((p) => p.k === z.owner) || null;
  const short = (t, n) => (t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t);

  /* Le coach connecté modifie ; sans profil coach sur ce serveur (ou hors serveur), tout le monde (comme les consignes). */
  const coachMode = () => root.StatorPrep.coachMode();
  const all = () => (store.config && Array.isArray(store.config.schemas) ? store.config.schemas : []);
  const saveAll = (list) => api.saveConfig(Object.assign({}, store.config || {}, { schemas: list }));

  /* ---------- Terrain ---------- */
  function svgPoint(svg, e) {
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const m = svg.getScreenCTM();
    return m ? pt.matrixTransform(m.inverse()) : { x: 0, y: 0 };
  }
  /* Le demi-terrain avec le schéma. edit : on fait glisser joueurs, attaquants, zones et coins de zone ;
     sel = élément choisi ({ t: "player" | "opp" | "zone", i, v }), onSel / onChange remontent les changements. */
  function Court({ s, edit, sel, onSel, onChange, small, label }) {
    const ref = useRef(null);
    const drag = useRef(null);
    const start = (e, target) => {
      if (!edit) return;
      e.stopPropagation();
      e.preventDefault();
      const svg = ref.current;
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* capture indisponible */ }
      drag.current = { target, p0: svgPoint(svg, e), orig: C.clone(s) };
      onSel(target);
    };
    const move = (e) => {
      const d = drag.current;
      if (!d) return;
      const p = svgPoint(ref.current, e);
      let dx = p.x - d.p0.x, dy = p.y - d.p0.y;
      const o = d.orig, t = d.target, next = C.clone(o);
      if (t.t === "player") { const q0 = o.players[t.i]; const [x, y] = fix(q0.x + dx, q0.y + dy); next.players[t.i].x = x; next.players[t.i].y = y; }
      else if (t.t === "opp") next.opp[t.i] = fix(o.opp[t.i][0] + dx, o.opp[t.i][1] + dy);
      else if (t.t === "zone" && t.v != null) { const q0 = o.zones[t.i].pts[t.v]; next.zones[t.i].pts[t.v] = fix(q0[0] + dx, q0[1] + dy); }
      else if (t.t === "zone") {
        // La zone entière : on borne le déplacement pour qu’aucun coin ne sorte du cadre (sinon elle se déformerait).
        const xs = o.zones[t.i].pts.map((q0) => q0[0]), ys = o.zones[t.i].pts.map((q0) => q0[1]);
        dx = clamp(dx, LIM.x0 - Math.min.apply(null, xs), LIM.x1 - Math.max.apply(null, xs));
        dy = clamp(dy, LIM.y0 - Math.min.apply(null, ys), LIM.y1 - Math.max.apply(null, ys));
        next.zones[t.i].pts = o.zones[t.i].pts.map((q0) => [snap(q0[0] + dx), snap(q0[1] + dy)]);
      }
      onChange(next);
    };
    const end = () => { drag.current = null; };
    const isSel = (t, i) => !!sel && sel.t === t && sel.i === i;

    // Numéros des zones dans un coin bas de chaque case, pour ne pas passer sous les pastilles.
    const zoneNums = [[0.55, 2.5, 4], [3.55, 2.5, 3], [6.55, 2.5, 2], [0.55, 8.45, 5], [3.55, 8.45, 6], [6.55, 8.45, 1]];
    return html`<svg ref=${ref} class=${cx("sc-court", edit && "edit", small && "small")} viewBox=${VB.x + " " + VB.y + " " + VB.w + " " + VB.h}
        role="img" aria-label=${label || "Terrain"} onPointerMove=${edit ? move : null} onPointerUp=${edit ? end : null} onPointerCancel=${edit ? end : null}
        onPointerDown=${edit ? () => onSel(null) : null}>
      <rect class="sc-free" x=${VB.x} y=${VB.y} width=${VB.w} height=${VB.h} />
      <rect class="sc-opp-side" x=${VB.x} y=${VB.y} width=${VB.w} height=${-VB.y} />
      ${!small && html`<text class="sc-side-txt" x="4.5" y="-2.1">Camp adverse</text>`}
      <rect class="sc-floor" x="0" y="0" width="9" height="9" />
      ${!small && zoneNums.map(([x, y, n]) => html`<text key=${n} class="sc-num" x=${x} y=${y}>${n}</text>`)}
      ${s.zones.map((z, i) => {
        const o = ownerOf(s, z);
        return html`<polygon key=${"z" + i} class=${cx("sc-zone", "pos-" + ((o && o.role) || "none"), isSel("zone", i) && "on")}
          points=${z.pts.map((p) => p.join(",")).join(" ")} onPointerDown=${edit ? (e) => start(e, { t: "zone", i }) : null} />`;
      })}
      <rect class="sc-line" x="0" y="0" width="9" height="9" />
      <line class="sc-line" x1="0" y1="3" x2="9" y2="3" />
      <line class="sc-net" x1="-0.6" y1="0" x2="9.6" y2="0" />
      <line class="sc-antenna" x1="0" y1="-0.5" x2="0" y2="0.5" /><line class="sc-antenna" x1="9" y1="-0.5" x2="9" y2="0.5" />
      ${!small && s.zones.map((z, i) => {
        if (!z.text) return null;
        const [x, y] = centroid(z.pts);
        // Le texte reste dans le terrain même si la zone touche une ligne de côté.
        return html`<text key=${"t" + i} class="sc-zone-txt" x=${clamp(x, 2, 7)} y=${y}>${short(z.text, 30)}</text>`;
      })}
      ${s.opp.map(([x, y], i) => html`<g key=${"o" + i} class=${cx("sc-opp", isSel("opp", i) && "on")} transform=${"translate(" + x + " " + y + ")"}
          onPointerDown=${edit ? (e) => start(e, { t: "opp", i }) : null}>
        ${edit && html`<circle class="sc-hit" r="0.75" />`}
        <circle r="0.42" /><path d="M-0.2 -0.2L0.2 0.2M0.2 -0.2L-0.2 0.2" />
      </g>`)}
      ${s.players.map((p, i) => html`<g key=${p.k} class=${cx("sc-pl", "pos-" + (p.role || "none"), isSel("player", i) && "on")} transform=${"translate(" + p.x + " " + p.y + ")"}
          onPointerDown=${edit ? (e) => start(e, { t: "player", i }) : null}>
        ${edit && html`<circle class="sc-hit" r="0.75" />`}
        ${isSel("player", i) && html`<circle class="sc-ring" r="0.68" />`}
        <circle class="sc-dot" r="0.52" />
        <text y="0.02">${tagOf(p)}</text>
      </g>`)}
      ${edit && sel && sel.t === "zone" && s.zones[sel.i] && s.zones[sel.i].pts.map((p, v) => html`<g key=${"v" + v} class=${cx("sc-vertex", sel.v === v && "on")}
          transform=${"translate(" + p[0] + " " + p[1] + ")"} onPointerDown=${(e) => start(e, { t: "zone", i: sel.i, v })}>
        <circle class="sc-hit" r="0.5" /><circle r="0.2" />
      </g>`)}
    </svg>`;
  }

  /* Les consignes des zones, sous le terrain : couleur du poste, joueur, consigne. */
  function Legend({ s }) {
    const zones = s.zones.filter((z) => z.text || z.owner);
    if (!zones.length && !s.note) return null;
    return html`<div class="sc-legend">
      ${zones.length ? html`<ul>${zones.map((z, i) => {
        const o = ownerOf(s, z);
        return html`<li key=${i} class=${"pos-" + ((o && o.role) || "none")}><span class="sc-chip">${o ? tagOf(o) : "—"}</span><span>${z.text || (o && roleLabel(o.role)) || ""}</span></li>`;
      })}</ul>` : null}
      ${s.note ? html`<p class="sc-note"><${Icon} name="info" size=${16} /><span>${s.note}</span></p>` : null}
    </div>`;
  }
  function SchemaView({ s }) {
    return html`<div class="sc-view"><${Court} s=${s} label=${s.name} /><${Legend} s=${s} /></div>`;
  }

  /* ---------- Éditeur ---------- */
  function SchemaEditor({ initial, isNew, onDone }) {
    const [s, setS] = useState(() => C.clone(initial));
    const [sel, setSel] = useState(null);
    const [dirty, setDirty] = useState(!!isNew);
    const [leaving, setLeaving] = useState(false);
    const change = (next) => { setS(next); setDirty(true); setLeaving(false); };
    const patch = (p) => change(Object.assign({}, s, p));
    const setPlayer = (i, p) => change(Object.assign({}, s, { players: s.players.map((x, j) => (j === i ? Object.assign({}, x, p) : x)) }));
    const setZone = (i, p) => change(Object.assign({}, s, { zones: s.zones.map((x, j) => (j === i ? Object.assign({}, x, p) : x)) }));

    const addZone = () => {
      const owner = sel && sel.t === "player" ? s.players[sel.i].k : "";
      const base = owner ? s.players[sel.i] : { x: 4.5, y: 4.5 };
      const cx0 = clamp(base.x, 1.5, 7.5), cy0 = clamp(base.y + (owner ? 1.6 : 0), 1, 8);
      const pts = [[cx0 - 1.5, cy0 - 1], [cx0 + 1.5, cy0 - 1], [cx0 + 1.5, cy0 + 1], [cx0 - 1.5, cy0 + 1]].map(([x, y]) => fix(x, y));
      change(Object.assign({}, s, { zones: s.zones.concat([{ pts, owner, text: "" }]) }));
      setSel({ t: "zone", i: s.zones.length });
    };
    const addPlayer = () => {
      change(Object.assign({}, s, { players: s.players.concat([{ k: freeKey(s), role: "", label: "", x: 4.5, y: 8 }]) }));
      setSel({ t: "player", i: s.players.length });
    };
    const addOpp = () => { change(Object.assign({}, s, { opp: s.opp.concat([[4.5, -1.2]]) })); setSel({ t: "opp", i: s.opp.length }); };
    const removeSel = () => {
      if (!sel) return;
      if (sel.t === "player") {
        const k = s.players[sel.i].k;
        change(Object.assign({}, s, { players: s.players.filter((_, j) => j !== sel.i), zones: s.zones.map((z) => (z.owner === k ? Object.assign({}, z, { owner: "" }) : z)) }));
      } else if (sel.t === "zone") change(Object.assign({}, s, { zones: s.zones.filter((_, j) => j !== sel.i) }));
      else change(Object.assign({}, s, { opp: s.opp.filter((_, j) => j !== sel.i) }));
      setSel(null);
    };
    /* Coins d’une zone : on en ajoute un au milieu du côté qui suit le coin choisi (ou le dernier), on retire le coin choisi. */
    const addPoint = () => {
      const z = s.zones[sel.i], v = sel.v != null ? sel.v : z.pts.length - 1, a = z.pts[v], b = z.pts[(v + 1) % z.pts.length];
      const pts = z.pts.slice(); pts.splice(v + 1, 0, [snap((a[0] + b[0]) / 2), snap((a[1] + b[1]) / 2)]);
      setZone(sel.i, { pts }); setSel({ t: "zone", i: sel.i, v: v + 1 });
    };
    const removePoint = () => {
      const z = s.zones[sel.i];
      setZone(sel.i, { pts: z.pts.filter((_, j) => j !== sel.v) }); setSel({ t: "zone", i: sel.i });
    };
    const save = () => {
      const clean = Object.assign({}, s, { name: s.name.trim() || "Schéma sans nom", note: (s.note || "").trim(),
        zones: s.zones.map((z) => Object.assign({}, z, { text: (z.text || "").trim() })),
        players: s.players.map((p) => Object.assign({}, p, { label: (p.label || "").trim() })) });
      const list = all();
      saveAll(list.some((x) => x.id === clean.id) ? list.map((x) => (x.id === clean.id ? clean : x)) : list.concat([clean]));
      U.toast(isNew ? "Schéma créé." : "Schéma enregistré.");
      onDone(clean.id);
    };
    const cancel = () => { if (dirty && !leaving) { setLeaving(true); return; } onDone(isNew ? null : s.id); };

    const p = sel && sel.t === "player" ? s.players[sel.i] : null;
    const z = sel && sel.t === "zone" ? s.zones[sel.i] : null;
    let panel;
    if (p) {
      panel = html`<div class="sc-panel">
        <span class="eyebrow">Joueur sélectionné</span>
        <div class="field-row">
          <div class="field"><label for="sc-role"><b>Poste</b></label>
            <select id="sc-role" value=${p.role} onChange=${(e) => setPlayer(sel.i, { role: e.target.value })}>
              <option value="">Sans poste</option>
              ${C.ROLES.map((r) => html`<option key=${r.k} value=${r.k}>${r.label}</option>`)}
            </select></div>
          <div class="field"><label for="sc-tag"><b>Étiquette</b><small>6 car.</small></label>
            <input id="sc-tag" maxlength="6" value=${p.label} placeholder=${SHORT[p.role] || "?"} onInput=${(e) => setPlayer(sel.i, { label: e.target.value })} /></div>
        </div>
        <div class="row-btns">
          ${s.zones.length < MAX.zones && html`<button type="button" class="btn ghost sm" onClick=${addZone}><${Icon} name="plus" size=${16} />Zone pour ce joueur</button>`}
          <button type="button" class="btn ghost sm" onClick=${removeSel}><${Icon} name="trash" size=${16} />Retirer le joueur</button>
        </div>
      </div>`;
    } else if (z) {
      panel = html`<div class="sc-panel">
        <span class="eyebrow">Zone sélectionnée</span>
        <div class="field"><label for="sc-owner"><b>Joueur responsable</b></label>
          <select id="sc-owner" value=${z.owner} onChange=${(e) => setZone(sel.i, { owner: e.target.value })}>
            <option value="">Personne (zone neutre)</option>
            ${s.players.map((x) => html`<option key=${x.k} value=${x.k}>${tagOf(x)}${x.role && roleLabel(x.role) !== tagOf(x) ? " · " + roleLabel(x.role) : ""}</option>`)}
          </select></div>
        <div class="field"><label for="sc-ztext"><b>Consigne</b><small>affichée sur la zone et dans la légende</small></label>
          <input id="sc-ztext" maxlength="120" value=${z.text} placeholder="Petite diagonale et feinte" onInput=${(e) => setZone(sel.i, { text: e.target.value })} /></div>
        <p class="muted small">Fais glisser la zone pour la déplacer, ou un coin pour la déformer. Touche un coin pour le choisir.</p>
        <div class="row-btns">
          ${z.pts.length < MAX.pts && html`<button type="button" class="btn ghost sm" onClick=${addPoint}><${Icon} name="plus" size=${16} />Ajouter un coin</button>`}
          ${sel.v != null && z.pts.length > 3 && html`<button type="button" class="btn ghost sm" onClick=${removePoint}><${Icon} name="x" size=${16} />Retirer ce coin</button>`}
          <button type="button" class="btn ghost sm" onClick=${removeSel}><${Icon} name="trash" size=${16} />Retirer la zone</button>
        </div>
      </div>`;
    } else if (sel && sel.t === "opp") {
      panel = html`<div class="sc-panel"><span class="eyebrow">Attaquant adverse</span>
        <p class="muted small">Place-le à l’endroit d’où l’adversaire attaque.</p>
        <div class="row-btns"><button type="button" class="btn ghost sm" onClick=${removeSel}><${Icon} name="trash" size=${16} />Retirer l’attaquant</button></div></div>`;
    } else {
      panel = html`<div class="sc-panel hint"><p class="muted small">Fais glisser un joueur, une zone ou l’attaquant adverse (✕) pour le déplacer. Touche-le pour le modifier. Pour une zone d’un joueur : touche le joueur, puis « Zone pour ce joueur ».</p></div>`;
    }

    return html`<div class="page wide sc-editor">
      <div class="page-head"><div><h1 class="h-page">${isNew ? "Nouveau schéma" : "Modifier le schéma"}</h1></div></div>
      <div class="sc-edit-grid">
        <section class="card sc-court-card">
          <${Court} s=${s} edit sel=${sel} onSel=${setSel} onChange=${change} label=${s.name || "Nouveau schéma"} />
          <div class="row-btns sc-tools">
            ${s.zones.length < MAX.zones && html`<button type="button" class="btn ghost sm" onClick=${addZone}><${Icon} name="plus" size=${16} />Zone</button>`}
            ${s.players.length < MAX.players && html`<button type="button" class="btn ghost sm" onClick=${addPlayer}><${Icon} name="plus" size=${16} />Joueur</button>`}
            ${s.opp.length < MAX.opp && html`<button type="button" class="btn ghost sm" onClick=${addOpp}><${Icon} name="plus" size=${16} />Attaquant adverse</button>`}
            <button type="button" class="btn ghost sm" onClick=${() => { change(mirror(s)); }} title="Inverser gauche et droite"><${Icon} name="swap" size=${16} />Miroir</button>
          </div>
        </section>
        <div class="sc-side">
          <section class="card">${panel}</section>
          <section class="card">
            <div class="field"><label for="sc-name"><b>Nom</b></label>
              <input id="sc-name" maxlength="60" value=${s.name} placeholder="Bloc sur leur 4 – ligne fermée" onInput=${(e) => patch({ name: e.target.value })} /></div>
            <div class="field-row">
              <div class="field"><label for="sc-cat"><b>Catégorie</b></label>
                <select id="sc-cat" value=${s.cat} onChange=${(e) => patch({ cat: e.target.value })}>${CATS.map((c) => html`<option key=${c.k} value=${c.k}>${c.label}</option>`)}</select></div>
              <div class="field"><label for="sc-rot"><b>Rotation</b></label>
                <select id="sc-rot" value=${String(s.rot)} onChange=${(e) => patch({ rot: Number(e.target.value) })}>
                  <option value="0">Toutes</option>${[1, 2, 3, 4, 5, 6].map((r) => html`<option key=${r} value=${String(r)}>Rotation ${r}</option>`)}</select></div>
            </div>
            <div class="field"><label for="sc-note"><b>Commentaire</b><small>facultatif</small></label>
              <textarea id="sc-note" rows="2" maxlength="1000" value=${s.note} placeholder="Le central ferme sur l’aile, on défend la grande diagonale." onInput=${(e) => patch({ note: e.target.value })}></textarea></div>
          </section>
        </div>
      </div>
      <div class="cp-save sc-save">
        <span class=${cx("small", leaving ? "warn" : "muted")}>${leaving ? "Les modifications seront perdues. Touche encore « Annuler » pour quitter." : dirty ? "Modifications non enregistrées" : "Tout est enregistré"}</span>
        <button type="button" class="btn ghost" onClick=${cancel}>Annuler</button>
        <button type="button" class="btn primary" onClick=${save}><${Icon} name="check" size=${18} />Enregistrer</button>
      </div>
    </div>`;
  }

  /* ---------- Présentation plein écran ---------- */
  function Present({ list, start, onClose }) {
    const [i, setI] = useState(start || 0);
    const swipe = useRef(null);
    const n = list.length;
    const go = (d) => setI((x) => (x + d + n) % n);
    useEffect(() => {
      const el = document.documentElement;
      try { if (el.requestFullscreen && !document.fullscreenElement) el.requestFullscreen().catch(() => {}); } catch (e) { /* plein écran refusé */ }
      const onKey = (e) => {
        if (e.key === "ArrowRight" || e.key === " " || e.key === "PageDown") { e.preventDefault(); go(1); }
        else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); go(-1); }
        else if (e.key === "Escape") onClose();
      };
      const onFs = () => { if (!document.fullscreenElement) onClose(); };
      document.addEventListener("keydown", onKey);
      document.addEventListener("fullscreenchange", onFs);
      return () => {
        document.removeEventListener("keydown", onKey);
        document.removeEventListener("fullscreenchange", onFs);
        try { if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {}); } catch (e) { /* déjà sorti */ }
      };
    }, []);
    const s = list[Math.min(i, n - 1)];
    if (!s) return null;
    return html`<div class="sc-present" role="dialog" aria-modal="true" aria-label=${"Présentation : " + s.name}
        onPointerDown=${(e) => { swipe.current = e.clientX; }}
        onPointerUp=${(e) => { const x0 = swipe.current; swipe.current = null; if (x0 != null && Math.abs(e.clientX - x0) > 60) go(e.clientX < x0 ? 1 : -1); }}>
      <header class="sc-p-head">
        <div><h2>${s.name}</h2><span>${catLabel(s.cat)} · ${rotLabel(s.rot)}</span></div>
        <span class="sc-p-count">${i + 1} / ${n}</span>
        <button type="button" class="icon-btn on-band" aria-label="Quitter la présentation" onClick=${onClose}><${Icon} name="x" size=${24} /></button>
      </header>
      <div class="sc-p-body"><${Court} s=${s} label=${s.name} /><${Legend} s=${s} /></div>
      ${n > 1 && html`<nav class="sc-p-nav">
        <button type="button" class="btn on-band-ghost" onClick=${() => go(-1)}><${Icon} name="back" size=${20} />Précédent</button>
        <button type="button" class="btn on-band-ghost" onClick=${() => go(1)}>Suivant<${Icon} name="next" size=${20} /></button>
      </nav>`}
    </div>`;
  }

  /* ---------- Onglet Schémas ---------- */
  function SchemasPage() {
    const [cat, setCat] = useState("");
    const [rot, setRot] = useState(0);
    const [editing, setEditing] = useState(null);   // { s, isNew }
    const [viewing, setViewing] = useState(null);   // id du schéma ouvert
    const [present, setPresent] = useState(null);   // index de départ dans la liste filtrée
    const [confirmDel, setConfirmDel] = useState(false);
    const coach = coachMode();
    const list = all();
    const shown = list.filter((s) => (!cat || s.cat === cat) && (!rot || !s.rot || s.rot === rot));

    if (editing && coach) {
      return html`<${SchemaEditor} key=${editing.s.id} initial=${editing.s} isNew=${editing.isNew}
        onDone=${(id) => { setEditing(null); setViewing(id); root.scrollTo(0, 0); }} />`;
    }
    const open = list.find((s) => s.id === viewing) || null;
    const edit = (s, isNew) => { setViewing(null); setConfirmDel(false); setEditing({ s, isNew }); root.scrollTo(0, 0); };
    const duplicate = (s) => edit(Object.assign(C.clone(s), { id: C.uid("sc-"), name: short(s.name + " (copie)", 60) }), true);
    const remove = (s) => { saveAll(list.filter((x) => x.id !== s.id)); setViewing(null); setConfirmDel(false); U.toast("Schéma supprimé."); };
    const countBy = (k) => list.filter((s) => s.cat === k).length;

    return html`<div class="page wide">
      <div class="page-head">
        <div><h1 class="h-page">Schémas</h1>
          <p class="muted">${coach ? "Tes positions types : place les joueurs, dessine leurs zones de responsabilité, puis présente-les à l’équipe."
            : "Les positions et zones de responsabilité demandées par le coach."}</p></div>
        <div class="row-btns">
          ${shown.length ? html`<button type="button" class="btn ghost" onClick=${() => setPresent(0)}><${Icon} name="play" size=${18} />Présenter${shown.length > 1 ? " (" + shown.length + ")" : ""}</button>` : null}
          ${coach && list.length < MAX.schemas && html`<button type="button" class="btn primary" onClick=${() => edit(blank(), true)}><${Icon} name="plus" size=${18} />Nouveau schéma</button>`}
        </div>
      </div>

      ${list.length ? html`<div class="sc-filters">
        <div class="cs-filter" role="group" aria-label="Filtrer par catégorie">
          <button type="button" class=${cx("cs-chip", !cat && "on")} aria-pressed=${!cat} onClick=${() => setCat("")}>Tous<small>${list.length}</small></button>
          ${CATS.filter((c) => countBy(c.k)).map((c) => html`<button type="button" key=${c.k} class=${cx("cs-chip", cat === c.k && "on")} aria-pressed=${cat === c.k} onClick=${() => setCat(c.k)}>${c.label}<small>${countBy(c.k)}</small></button>`)}
        </div>
        <select aria-label="Filtrer par rotation" value=${String(rot)} onChange=${(e) => setRot(Number(e.target.value))}>
          <option value="0">Toutes les rotations</option>${[1, 2, 3, 4, 5, 6].map((r) => html`<option key=${r} value=${String(r)}>Rotation ${r}</option>`)}
        </select>
      </div>` : null}

      ${!list.length ? html`<section class="card empty-state">
          <h2 class="h-sec">Aucun schéma pour l’instant</h2>
          <p class="muted">${coach ? "Commence par ton bloc sur leur attaquant de poste 4 : place tes six joueurs, ajoute une zone pour chacun, puis « Miroir » et Dupliquer pour le bloc sur leur 2."
            : "Le coach n’a pas encore dessiné de schéma."}</p>
        </section>`
        : !shown.length ? html`<p class="muted">Aucun schéma pour ce filtre.</p>`
        : html`<ul class="sc-grid">${shown.map((s) => html`<li key=${s.id}>
            <button type="button" class="sc-card" onClick=${() => { setViewing(s.id); setConfirmDel(false); }}>
              <${Court} s=${s} small label=${s.name} />
              <span class="sc-card-t"><b>${s.name}</b><small>${catLabel(s.cat)} · ${rotLabel(s.rot)}${s.zones.length ? " · " + plural(s.zones.length, "zone", "zones") : ""}</small></span>
            </button></li>`)}</ul>`}

      ${open && html`<${Sheet} title=${open.name} onClose=${() => setViewing(null)} wide>
        <p class="muted small">${catLabel(open.cat)} · ${rotLabel(open.rot)}</p>
        <${SchemaView} s=${open} />
        <div class="row-btns sc-actions">
          <button type="button" class="btn ghost sm" onClick=${() => { const k = shown.findIndex((x) => x.id === open.id); setViewing(null); setPresent(k >= 0 ? k : 0); }}><${Icon} name="play" size=${16} />Présenter</button>
          ${coach && html`<button type="button" class="btn ghost sm" onClick=${() => edit(open, false)}><${Icon} name="edit" size=${16} />Modifier</button>
            ${list.length < MAX.schemas && html`<button type="button" class="btn ghost sm" onClick=${() => duplicate(open)}><${Icon} name="grid" size=${16} />Dupliquer</button>`}
            ${confirmDel ? html`<button type="button" class="btn danger sm" onClick=${() => remove(open)}><${Icon} name="trash" size=${16} />Confirmer la suppression</button>`
              : html`<button type="button" class="btn ghost sm" onClick=${() => setConfirmDel(true)}><${Icon} name="trash" size=${16} />Supprimer</button>`}`}
        </div>
      <//>`}
      ${present != null && shown.length ? html`<${Present} list=${shown} start=${present} onClose=${() => setPresent(null)} />` : null}
    </div>`;
  }

  root.StatorSchemas = { SchemasPage, Court, SchemaView };
})(window);
