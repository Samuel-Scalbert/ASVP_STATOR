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
  const { store, api, lsGet, lsSet } = root.StatorStore;
  const U = root.StatorUI;
  const { Icon, Sheet, cx, plural } = U;

  /* ---------- Modèle ---------- */
  const CATS = [
    { k: "bloc", label: "Bloc / défense" }, { k: "reception", label: "Réception" }, { k: "service", label: "Service" },
    { k: "couverture", label: "Couverture" }, { k: "autre", label: "Autre" },
  ];
  const catLabel = (k) => (CATS.find((c) => c.k === k) || CATS[CATS.length - 1]).label;
  // Rotations nommées comme en club : P1 = passeur en position 1, … P6 = passeur en position 6.
  const rotLabel = (r) => (r ? "P" + r : "Toutes rotations");
  const rotOption = (r) => "P" + r + " · passeur en " + r;
  const SHORT = { passeur: "P", pointu: "Pt", r4: "R4", central: "C", libero: "L" };
  const roleLabel = (k) => { const r = C.ROLES.find((x) => x.k === k); return r ? r.label : ""; };
  const tagOf = (p) => (p && SHORT[p.role]) || "?";
  const MAX = { schemas: 60, players: 8, zones: 16, pts: 32, opp: 3 };

  // Cadre du dessin (mètres) : le demi-terrain, une marge autour et une bande de l’autre côté du filet.
  const VB = { x: -1, y: -2.6, w: 11, h: 12.6 };
  const LIM = { x0: VB.x + 0.1, x1: VB.x + VB.w - 0.1, y0: VB.y + 0.1, y1: VB.y + VB.h - 0.1 };
  const snap = (v) => Math.round(v * 20) / 20; // 5 cm
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const fix = (x, y) => [snap(clamp(x, LIM.x0, LIM.x1)), snap(clamp(y, LIM.y0, LIM.y1))];

  /* Un nouveau schéma part d’une défense type, sur une attaque adverse de leur poste 4 (notre côté droit) :
     bloc à deux (pointu et central), le R4 avant descend pour la petite diagonale, le passeur en 1 prend la ligne,
     le libéro en 6 le fond et la feinte derrière le bloc, le R4 arrière la grande diagonale. Les zones couvrent
     tout le terrain sans se chevaucher ; le coach déplace et déforme tout ça à sa façon. */
  const START = [
    { role: "r4", x: 2, y: 3, text: "Petite diagonale et feinte", pts: [[0, 0], [4.5, 0], [4.5, 3.8], [0, 4.8]] },
    { role: "central", x: 6.1, y: 0.5, text: "Bloc : ferme sur l’aile", pts: [[4.5, 0], [6.6, 0], [6.6, 1], [4.5, 1]] },
    { role: "pointu", x: 7.7, y: 0.5, text: "Bloc : pose le bloc", pts: [[6.6, 0], [9, 0], [9, 1], [6.6, 1]] },
    { role: "r4", x: 1.3, y: 7.2, text: "Grande diagonale", pts: [[0, 4.8], [4.5, 3.8], [3.6, 6], [3.4, 9], [0, 9]] },
    { role: "libero", x: 5.1, y: 7.6, text: "Fond et feinte derrière le bloc", pts: [[4.5, 1], [6.6, 1], [6.8, 9], [3.4, 9], [3.6, 6], [4.5, 3.8]] },
    { role: "passeur", x: 8.1, y: 6.8, text: "Ligne", pts: [[6.6, 1], [9, 1], [9, 9], [6.8, 9]] },
  ];
  function defenseLayout() {
    const players = START.map((p, i) => ({ k: "p" + (i + 1), role: p.role, x: p.x, y: p.y }));
    return { players, zones: START.map((p, i) => ({ pts: p.pts.map((q) => q.slice()), owner: players[i].k, text: p.text })) };
  }

  /* Placement réglementaire d’une rotation, en 5-1 : en P1, de la zone 1 à la zone 6, passeur, R4, central, pointu,
     R4, central (le passeur suivi d’un R4 ; le pointu face au passeur). En Pk le passeur est en zone k, et chacun a
     tourné avec lui. Le libéro remplace le central de la ligne arrière. Chaque joueur est au centre de sa zone, et sa
     zone de responsabilité est sa case du terrain : avants de 0 à 3 m, arrières de 3 à 9 m. */
  const ORDER = ["passeur", "r4", "central", "pointu", "r4", "central"];
  const ZONE_COL = { 4: 0, 3: 1, 2: 2, 5: 0, 6: 1, 1: 2 };
  const isFront = (z) => z >= 2 && z <= 4;
  function rotationLayout(r) {
    const rot = r >= 1 && r <= 6 ? r : 1, players = [], zones = [];
    [4, 3, 2, 5, 6, 1].forEach((z) => {
      const i = (((z - rot) % 6) + 6) % 6; // place du joueur dans l’ordre de P1 : il garde la même clé d’une rotation à l’autre
      const role = ORDER[i] === "central" && !isFront(z) ? "libero" : ORDER[i];
      const x0 = ZONE_COL[z] * 3, y0 = isFront(z) ? 0 : 3, y1 = isFront(z) ? 3 : 9;
      players.push({ k: "p" + (i + 1), role, x: x0 + 1.5, y: isFront(z) ? 1.5 : 6 });
      zones.push({ pts: [[x0, y0], [x0 + 3, y0], [x0 + 3, y1], [x0, y1]], owner: "p" + (i + 1), text: "" });
    });
    return { players, zones };
  }
  /* Nouveau schéma : rot de 1 à 6 = placement de la rotation Pk ; "def" = la défense type sur leur poste 4. */
  function blank(start) {
    const lay = start === "def" ? defenseLayout() : rotationLayout(start);
    return Object.assign({ id: C.uid("sc-"), name: "", cat: "bloc", rot: start === "def" ? 0 : start, note: "", opp: [[7.8, -1.2]] }, lay);
  }

  /* ---------- Zones sans chevauchement ----------
     Deux zones peuvent se toucher (bord commun, coin sur un bord) mais pas se recouvrir. */
  // Tolérance de 2 cm : les points sont arrondis au centimètre à l’enregistrement, deux zones qui se touchent le long
  // d’un bord en biais peuvent alors mordre l’une sur l’autre d’un cheveu. Ça ne compte pas comme un chevauchement.
  const EPS = 1e-6, TOL = 0.02;
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const dist = (o, a, p) => cross(o, a, p) / (Math.hypot(a[0] - o[0], a[1] - o[1]) || 1); // distance signée de p à la droite (o, a)
  /* Deux segments se coupent franchement (pas un simple contact par un bout ou le long d’un bord). */
  function properCross(a, b, c, d) {
    const d1 = dist(c, d, a), d2 = dist(c, d, b), d3 = dist(a, b, c), d4 = dist(a, b, d);
    return ((d1 > TOL && d2 < -TOL) || (d1 < -TOL && d2 > TOL)) && ((d3 > TOL && d4 < -TOL) || (d3 < -TOL && d4 > TOL));
  }
  /* Point à moins de 2 cm du segment [a, b]. */
  function onSegment(p, a, b) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    const u = l2 ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2, 0, 1) : 0;
    return Math.hypot(p[0] - a[0] - u * dx, p[1] - a[1] - u * dy) <= TOL;
  }
  const edges = (pts) => pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);
  /* Point strictement à l’intérieur (sur le bord = pas dedans). */
  function inside(p, pts) {
    if (edges(pts).some(([a, b]) => onSegment(p, a, b))) return false;
    let r = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i], b = pts[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) r = !r;
    }
    return r;
  }
  const bbox = (pts) => pts.reduce((b, p) => [Math.min(b[0], p[0]), Math.min(b[1], p[1]), Math.max(b[2], p[0]), Math.max(b[3], p[1])], [Infinity, Infinity, -Infinity, -Infinity]);
  function overlap(A, B) {
    const a = bbox(A), b = bbox(B);
    const x0 = Math.max(a[0], b[0]), y0 = Math.max(a[1], b[1]), x1 = Math.min(a[2], b[2]), y1 = Math.min(a[3], b[3]);
    if (x1 - x0 < TOL || y1 - y0 < TOL) return false;
    if (edges(A).some(([p, q]) => edges(B).some(([r, s]) => properCross(p, q, r, s)))) return true;
    if (A.some((p) => inside(p, B)) || B.some((p) => inside(p, A))) return true;
    // Zones posées l’une sur l’autre avec des bords communs : on sonde l’intérieur (pas de 10 cm, décalé).
    for (let x = x0 + 0.05; x < x1; x += 0.1) for (let y = y0 + 0.05; y < y1; y += 0.1) if (inside([x, y], A) && inside([x, y], B)) return true;
    return false;
  }
  /* Une zone dont deux côtés non voisins se croisent (en nœud papillon) n’a pas de sens. */
  const selfCrossing = (pts) => { const e = edges(pts); return e.some((u, i) => e.some((w, j) => j > i + 1 && !(i === 0 && j === e.length - 1) && properCross(u[0], u[1], w[0], w[1]))); };
  /* La zone i peut-elle prendre ces points sans se croiser ni recouvrir une autre zone ? */
  const fits = (zones, i, pts) => !selfCrossing(pts) && zones.every((z, j) => j === i || !overlap(pts, z.pts));
  const r2 = (v) => Math.round(v * 100) / 100;
  function area(pts) { let a = 0; edges(pts).forEach(([p, q]) => { a += p[0] * q[1] - q[0] * p[1]; }); return Math.abs(a) / 2; }
  /* Retire les coins inutiles : doublons et coins posés sur une ligne droite. */
  function simplify(pts) {
    let out = pts.map((q) => [r2(q[0]), r2(q[1])]), changed = true;
    while (changed && out.length > 3) {
      changed = false;
      for (let i = 0; i < out.length && out.length > 3; i++) {
        const a = out[(i - 1 + out.length) % out.length], b = out[i], c = out[(i + 1) % out.length];
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.01 || Math.abs(dist(a, c, b)) < 0.005) { out.splice(i, 1); changed = true; break; }
      }
    }
    return out;
  }
  /* Un morceau avec des trous (une zone posée au milieu de l’espace libre) devient un seul contour : on relie chaque trou
     au bord extérieur par une fente sans épaisseur, qui ne recouvre rien. */
  function bridge(outer, holes) {
    let ring = outer.slice();
    holes.forEach((h) => {
      let best = null;
      ring.forEach((p, i) => h.forEach((q, j) => { const d = Math.hypot(p[0] - q[0], p[1] - q[1]); if (!best || d < best.d) best = { d, i, j }; }));
      const loop = h.slice(best.j).concat(h.slice(0, best.j)).concat([h[best.j]]);
      ring = ring.slice(0, best.i + 1).concat(loop).concat(ring.slice(best.i));
    });
    return ring;
  }
  /* Nouvelle zone : tout l’espace libre du terrain (9 × 9 m moins les zones existantes). S’il y a plusieurs morceaux
     libres, celui qui contient le point voulu (le joueur choisi), sinon le plus grand. null si tout est déjà couvert. */
  function fillFree(zones, target) {
    const PC = root.polygonClipping;
    if (!PC) return null;
    const ring = (pts) => pts.concat([pts[0]]).map((q) => [q[0], q[1]]);
    let pieces;
    try { pieces = PC.difference([ring([[0, 0], [9, 0], [9, 9], [0, 9]])], ...zones.map((z) => [ring(z.pts)])); } catch (e) { return null; }
    const cands = pieces.map((poly) => {
      const [outer, ...holes] = poly.map((r) => r.slice(0, -1));
      return { pts: simplify(holes.length ? bridge(outer, holes) : outer), a: area(outer) - holes.reduce((s, h) => s + area(h), 0) };
    }).filter((c) => c.a >= 0.25 && c.pts.length <= MAX.pts);
    if (!cands.length) return null;
    const hit = target && cands.find((c) => inside(target, c.pts));
    return (hit || cands.sort((x, y) => y.a - x.a)[0]).pts;
  }
  /* Une place libre pour une nouvelle zone, de notre côté du filet : d’abord près du point voulu, puis ailleurs. */
  function freeRect(zones, cx0, cy0) {
    const sizes = [[3, 2], [2, 1.4], [1.2, 0.9]];
    for (const [w, h] of sizes) {
      const spots = [];
      for (let x = LIM.x0; x + w <= LIM.x1; x += 0.25) for (let y = 0; y + h <= LIM.y1; y += 0.25) spots.push([x, y]);
      spots.sort((p, q) => Math.hypot(p[0] + w / 2 - cx0, p[1] + h / 2 - cy0) - Math.hypot(q[0] + w / 2 - cx0, q[1] + h / 2 - cy0));
      for (const [x, y] of spots) {
        const pts = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([a, b]) => [snap(a), snap(b)]);
        if (fits(zones, -1, pts)) return pts;
      }
    }
    return null;
  }
  const freeKey = (s) => { let n = 1; while (s.players.some((p) => p.k === "p" + n)) n++; return "p" + n; };
  /* Miroir gauche-droite : « bloc sur leur 2 » se tire de « bloc sur leur 4 ». */
  function mirror(s) {
    return Object.assign({}, s, {
      players: s.players.map((p) => Object.assign({}, p, { x: r2(9 - p.x) })),
      zones: s.zones.map((z) => Object.assign({}, z, { pts: z.pts.map(([x, y]) => [r2(9 - x), y]) })),
      opp: s.opp.map(([x, y]) => [r2(9 - x), y]),
    });
  }
  const ownerOf = (s, z) => s.players.find((p) => p.k === z.owner) || null;
  /* Zone du terrain (1 à 6) où se tient un joueur : distingue les deux R4 ou les deux centraux dans les listes. */
  function courtZone(p) {
    if (p.y < 0 || p.y > 9 || p.x < 0 || p.x > 9) return 0;
    const col = p.x < 3 ? 0 : p.x < 6 ? 1 : 2;
    return p.y < 3 ? [4, 3, 2][col] : [5, 6, 1][col];
  }
  /* Deux joueurs du même poste (les deux R4) : « avant » pour le plus près du filet, « arrière » pour l’autre. */
  function rank(s, p) {
    const same = s.players.filter((x) => x.role && x.role === p.role);
    if (same.length !== 2) return "";
    return p.y <= same.find((x) => x !== p).y ? "avant" : "arrière";
  }
  const who = (s, p) => tagOf(p) + (rank(s, p) ? " " + rank(s, p) : "") + (roleLabel(p.role) && roleLabel(p.role) !== tagOf(p) ? " · " + roleLabel(p.role) : "") + (courtZone(p) ? " · en zone " + courtZone(p) : " · hors du terrain");
  // Schéma en cours de dessin, gardé sur l’appareil : changer d’onglet ou recharger la page ne le perd pas.
  const DRAFT_KEY = "asvp-stator-schema-draft";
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
  function Court({ s, edit, sel, onSel, onChange, small, label, onEdge }) {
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
      else if (t.t === "zone" && t.v != null) {
        // Un coin : les coins des autres zones posés au même endroit suivent (la frontière commune bouge d’un bloc).
        const q0 = o.zones[t.i].pts[t.v], to = fix(q0[0] + dx, q0[1] + dy), moved = [];
        next.zones.forEach((z, i) => z.pts.forEach((q, v) => {
          if (Math.abs(q[0] - q0[0]) < 0.01 && Math.abs(q[1] - q0[1]) < 0.01) { z.pts[v] = to.slice(); if (moved.indexOf(i) < 0) moved.push(i); }
        }));
        if (!moved.every((i) => fits(next.zones, i, next.zones[i].pts))) return; // chevauchement : la zone reste où elle était
      }
      else if (t.t === "zone") {
        // La zone entière : on borne le déplacement pour qu’aucun coin ne sorte du cadre (sinon elle se déformerait).
        const xs = o.zones[t.i].pts.map((q0) => q0[0]), ys = o.zones[t.i].pts.map((q0) => q0[1]);
        dx = clamp(dx, LIM.x0 - Math.min.apply(null, xs), LIM.x1 - Math.max.apply(null, xs));
        dy = clamp(dy, LIM.y0 - Math.min.apply(null, ys), LIM.y1 - Math.max.apply(null, ys));
        dx = snap(dx); dy = snap(dy); // même décalage pour tous les coins : la forme ne bouge pas
        next.zones[t.i].pts = o.zones[t.i].pts.map((q0) => [r2(q0[0] + dx), r2(q0[1] + dy)]);
        if (!fits(next.zones, t.i, next.zones[t.i].pts)) return;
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
      ${edit && onEdge && sel && sel.t === "zone" && s.zones[sel.i] && edges(s.zones[sel.i].pts).map(([a, b], v) => html`<g key=${"e" + v} class="sc-edge"
          onPointerDown=${(e) => { e.stopPropagation(); e.preventDefault(); const q = svgPoint(ref.current, e); onEdge(v, [q.x, q.y]); }}>
        <line class="sc-edge-hit" x1=${a[0]} y1=${a[1]} x2=${b[0]} y2=${b[1]} /><line class="sc-edge-line" x1=${a[0]} y1=${a[1]} x2=${b[0]} y2=${b[1]} />
      </g>`)}
      ${edit && sel && sel.t === "zone" && s.zones[sel.i] && s.zones[sel.i].pts.map((p, v) => html`<g key=${"v" + v} class=${cx("sc-vertex", sel.v === v && "on")}
          transform=${"translate(" + p[0] + " " + p[1] + ")"} onPointerDown=${(e) => start(e, { t: "zone", i: sel.i, v })}>
        <circle class="sc-hit" r="0.5" /><circle r="0.2" />
      </g>`)}
    </svg>`;
  }

  /* Les consignes des zones, sous le terrain (pas sur le terrain, qui reste lisible) : couleur du poste, joueur,
     consigne. Deux joueurs du même poste (les deux R4) se distinguent en « avant » et « arrière ». */
  function Legend({ s }) {
    const zones = s.zones.filter((z) => z.text || z.owner);
    if (!zones.length && !s.note) return null;
    return html`<div class="sc-legend">
      ${zones.length ? html`<ul>${zones.map((z, i) => {
        const o = ownerOf(s, z), where = o ? rank(s, o) : "";
        return html`<li key=${i} class=${"pos-" + ((o && o.role) || "none")}><span class="sc-chip">${o ? tagOf(o) : "—"}${where ? html` <small>${where}</small>` : null}</span><span>${z.text || (o && roleLabel(o.role)) || ""}</span></li>`;
      })}</ul>` : null}
      ${s.note ? html`<p class="sc-note"><${Icon} name="info" size=${16} /><span>${s.note}</span></p>` : null}
    </div>`;
  }
  function SchemaView({ s }) {
    return html`<div class="sc-view"><${Court} s=${s} label=${s.name} /><${Legend} s=${s} /></div>`;
  }

  /* ---------- Éditeur ---------- */
  function SchemaEditor({ initial, isNew, restored, onDone }) {
    const [s, setS] = useState(() => C.clone(initial));
    const [sel, setSel] = useState(null);
    const [dirty, setDirty] = useState(!!isNew || !!restored);
    const [leaving, setLeaving] = useState(false);
    const [resetting, setResetting] = useState(false);
    const [picking, setPicking] = useState(false); // « Ajouter un coin » : on attend que le coach touche un côté de la zone
    const select = (x) => { setSel(x); setPicking(false); };
    // Brouillon : chaque modification est gardée sur l’appareil jusqu’à « Enregistrer » ou « Annuler ».
    useEffect(() => { if (dirty) lsSet(DRAFT_KEY, { s, isNew: !!isNew }); }, [s, dirty]);
    useEffect(() => {
      if (!dirty) return undefined;
      const warn = (e) => { e.preventDefault(); e.returnValue = ""; };
      root.addEventListener("beforeunload", warn);
      return () => root.removeEventListener("beforeunload", warn);
    }, [dirty]);
    const finish = (id) => { lsSet(DRAFT_KEY, null); onDone(id); };
    const change = (next) => { setS(next); setDirty(true); setLeaving(false); setResetting(false); };
    /* Replacer : les six joueurs au centre de leur zone selon la rotation du schéma (P1 si « toutes »), chacun avec
       sa case du terrain comme zone. Le nom, la catégorie, le commentaire et l’attaquant adverse restent. */
    const resetRot = s.rot || 1;
    const reset = () => {
      if (!resetting) { setResetting(true); return; }
      change(Object.assign({}, s, rotationLayout(resetRot)));
      select(null);
    };
    const patch = (p) => change(Object.assign({}, s, p));
    const setPlayer = (i, p) => change(Object.assign({}, s, { players: s.players.map((x, j) => (j === i ? Object.assign({}, x, p) : x)) }));
    const setZone = (i, p) => change(Object.assign({}, s, { zones: s.zones.map((x, j) => (j === i ? Object.assign({}, x, p) : x)) }));

    const addZone = () => {
      const owner = sel && sel.t === "player" ? s.players[sel.i].k : "";
      const base = owner ? s.players[sel.i] : { x: 4.5, y: 4.5 };
      // Elle prend tout l’espace libre du terrain ; sans la bibliothèque de découpe (hors ligne), un rectangle libre.
      const pts = root.polygonClipping ? fillFree(s.zones, owner ? [base.x, base.y] : null) : freeRect(s.zones, base.x, base.y + (owner ? 1.2 : 0));
      if (!pts) { U.toast("Le terrain est déjà couvert : réduis d’abord une zone en faisant glisser un de ses coins."); return; }
      change(Object.assign({}, s, { zones: s.zones.concat([{ pts, owner, text: "" }]) }));
      select({ t: "zone", i: s.zones.length });
    };
    const addPlayer = () => {
      change(Object.assign({}, s, { players: s.players.concat([{ k: freeKey(s), role: "", x: 4.5, y: 8 }]) }));
      select({ t: "player", i: s.players.length });
    };
    const addOpp = () => { change(Object.assign({}, s, { opp: s.opp.concat([[4.5, -1.2]]) })); select({ t: "opp", i: s.opp.length }); };
    const removeSel = () => {
      if (!sel) return;
      if (sel.t === "player") {
        const k = s.players[sel.i].k;
        change(Object.assign({}, s, { players: s.players.filter((_, j) => j !== sel.i), zones: s.zones.map((z) => (z.owner === k ? Object.assign({}, z, { owner: "" }) : z)) }));
      } else if (sel.t === "zone") change(Object.assign({}, s, { zones: s.zones.filter((_, j) => j !== sel.i) }));
      else change(Object.assign({}, s, { opp: s.opp.filter((_, j) => j !== sel.i) }));
      select(null);
    };
    /* Ajouter un coin : le coach touche un côté de la zone, le coin se pose à cet endroit du côté. Si ce côté est aussi
       le bord d’une zone voisine, elle reçoit le même coin : les deux restent collées quand on le fait glisser. */
    const addPointOn = (v, q) => {
      const z = s.zones[sel.i], a = z.pts[v], b = z.pts[(v + 1) % z.pts.length];
      const dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy || 1;
      const u = clamp(((q[0] - a[0]) * dx + (q[1] - a[1]) * dy) / l2, 0.05, 0.95);
      const pt = [r2(a[0] + u * dx), r2(a[1] + u * dy)];
      const zones = s.zones.map((x, i) => {
        if (i === sel.i) { const pts = x.pts.slice(); pts.splice(v + 1, 0, pt); return Object.assign({}, x, { pts }); }
        if (x.pts.length >= MAX.pts || x.pts.some((c) => Math.hypot(c[0] - pt[0], c[1] - pt[1]) < 0.01)) return x;
        const w = edges(x.pts).findIndex(([c, d]) => onSegment(pt, c, d));
        if (w < 0) return x;
        const pts = x.pts.slice(); pts.splice(w + 1, 0, pt.slice()); return Object.assign({}, x, { pts });
      });
      change(Object.assign({}, s, { zones }));
      select({ t: "zone", i: sel.i, v: v + 1 });
    };
    const removePoint = () => {
      const pts = s.zones[sel.i].pts.filter((_, j) => j !== sel.v);
      if (!fits(s.zones, sel.i, pts)) { U.toast("Sans ce coin, la zone en recouvrirait une autre."); return; }
      setZone(sel.i, { pts }); select({ t: "zone", i: sel.i });
    };
    const save = () => {
      const clean = Object.assign({}, s, { name: s.name.trim() || "Schéma sans nom", note: (s.note || "").trim(),
        zones: s.zones.map((z) => Object.assign({}, z, { text: (z.text || "").trim() })),
        players: s.players.map((p) => ({ k: p.k, role: p.role, x: p.x, y: p.y })) });
      const list = all();
      saveAll(list.some((x) => x.id === clean.id) ? list.map((x) => (x.id === clean.id ? clean : x)) : list.concat([clean]));
      U.toast(isNew ? "Schéma créé." : "Schéma enregistré.");
      finish(clean.id);
    };
    const cancel = () => { if (dirty && !leaving) { setLeaving(true); return; } finish(isNew ? null : s.id); };

    const p = sel && sel.t === "player" ? s.players[sel.i] : null;
    const z = sel && sel.t === "zone" ? s.zones[sel.i] : null;
    let panel;
    if (p) {
      panel = html`<div class="sc-panel">
        <span class="eyebrow">Joueur sélectionné</span>
        <div class="field"><label for="sc-role"><b>Poste</b></label>
          <select id="sc-role" value=${p.role} onChange=${(e) => setPlayer(sel.i, { role: e.target.value })}>
            <option value="">Sans poste</option>
            ${C.ROLES.map((r) => html`<option key=${r.k} value=${r.k}>${r.label}</option>`)}
          </select></div>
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
            ${s.players.map((x) => html`<option key=${x.k} value=${x.k}>${who(s, x)}</option>`)}
          </select></div>
        <div class="field"><label for="sc-ztext"><b>Consigne</b><small>affichée sur la zone et dans la légende</small></label>
          <input id="sc-ztext" maxlength="120" value=${z.text} placeholder="Petite diagonale et feinte" onInput=${(e) => setZone(sel.i, { text: e.target.value })} /></div>
        ${picking ? html`<p class="sc-pick" role="status"><${Icon} name="info" size=${16} /><span>Touche le côté de la zone où poser le nouveau coin (les côtés sont surlignés), à l’endroit voulu.</span></p>`
          : html`<p class="muted small">Fais glisser un coin pour déformer la zone : les coins communs avec une zone voisine suivent. Les zones ne peuvent pas se recouvrir.</p>`}
        <div class="row-btns">
          ${z.pts.length < MAX.pts && (picking
            ? html`<button type="button" class="btn primary sm" onClick=${() => setPicking(false)}><${Icon} name="x" size=${16} />Annuler l’ajout</button>`
            : html`<button type="button" class="btn ghost sm" onClick=${() => setPicking(true)}><${Icon} name="plus" size=${16} />Ajouter un coin</button>`)}
          ${sel.v != null && z.pts.length > 3 && html`<button type="button" class="btn ghost sm" onClick=${removePoint}><${Icon} name="x" size=${16} />Retirer ce coin</button>`}
          <button type="button" class="btn ghost sm" onClick=${removeSel}><${Icon} name="trash" size=${16} />Retirer la zone</button>
        </div>
      </div>`;
    } else if (sel && sel.t === "opp") {
      panel = html`<div class="sc-panel"><span class="eyebrow">Attaquant adverse</span>
        <p class="muted small">Place-le à l’endroit d’où l’adversaire attaque.</p>
        <div class="row-btns"><button type="button" class="btn ghost sm" onClick=${removeSel}><${Icon} name="trash" size=${16} />Retirer l’attaquant</button></div></div>`;
    } else {
      panel = html`<div class="sc-panel hint"><p class="muted small">Fais glisser un joueur ou l’attaquant adverse (✕) pour le déplacer. Touche une zone pour changer son joueur ou sa consigne, et fais glisser ses coins pour la déformer.</p></div>`;
    }

    return html`<div class="page wide sc-editor">
      <div class="page-head"><div><h1 class="h-page">${isNew ? "Nouveau schéma" : "Modifier le schéma"}</h1>
        ${restored ? html`<p class="muted">Brouillon repris là où tu l’avais laissé.</p>` : null}</div></div>
      <div class="sc-edit-grid">
        <section class="card sc-court-card">
          <${Court} s=${s} edit sel=${sel} onSel=${select} onChange=${change} onEdge=${picking ? addPointOn : null} label=${s.name || "Nouveau schéma"} />
          <${Legend} s=${Object.assign({}, s, { note: "" })} />
          <div class="row-btns sc-tools">
            ${s.zones.length < MAX.zones && html`<button type="button" class="btn ghost sm" onClick=${addZone}><${Icon} name="plus" size=${16} />Zone</button>`}
            ${s.players.length < MAX.players && html`<button type="button" class="btn ghost sm" onClick=${addPlayer}><${Icon} name="plus" size=${16} />Joueur</button>`}
            ${s.opp.length < MAX.opp && html`<button type="button" class="btn ghost sm" onClick=${addOpp}><${Icon} name="plus" size=${16} />Attaquant adverse</button>`}
            <button type="button" class="btn ghost sm" onClick=${() => { change(mirror(s)); }} title="Inverser gauche et droite"><${Icon} name="swap" size=${16} />Miroir</button>
            <button type="button" class=${cx("btn sm", resetting ? "danger" : "ghost")} onClick=${reset}
              title=${"Les six joueurs au centre de leur zone en P" + resetRot + ", chacun avec sa case du terrain"}><${Icon} name="undo" size=${16} />${resetting ? "Confirmer : tout replacer en P" + resetRot : "Replacer en P" + resetRot}</button>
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
                  <option value="0">Toutes</option>${[1, 2, 3, 4, 5, 6].map((r) => html`<option key=${r} value=${String(r)}>${rotOption(r)}</option>`)}</select></div>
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
    const [editing, setEditing] = useState(() => {   // { s, isNew, restored } ; un brouillon laissé en cours est rouvert
      const d = lsGet(DRAFT_KEY, null);
      return d && d.s && coachMode() ? { s: d.s, isNew: !!d.isNew, restored: true } : null;
    });
    const [viewing, setViewing] = useState(null);   // id du schéma ouvert
    const [present, setPresent] = useState(null);   // index de départ dans la liste filtrée
    const [confirmDel, setConfirmDel] = useState(false);
    const [choosing, setChoosing] = useState(false); // choix du départ d’un nouveau schéma : P1 à P6 ou défense type
    const coach = coachMode();
    const list = all();
    const shown = list.filter((s) => (!cat || s.cat === cat) && (!rot || !s.rot || s.rot === rot));

    if (editing && coach) {
      return html`<${SchemaEditor} key=${editing.s.id} initial=${editing.s} isNew=${editing.isNew} restored=${editing.restored}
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
          ${coach && list.length < MAX.schemas && html`<button type="button" class="btn primary" onClick=${() => setChoosing(true)}><${Icon} name="plus" size=${18} />Nouveau schéma</button>`}
        </div>
      </div>

      ${list.length ? html`<div class="sc-filters">
        <div class="cs-filter" role="group" aria-label="Filtrer par catégorie">
          <button type="button" class=${cx("cs-chip", !cat && "on")} aria-pressed=${!cat} onClick=${() => setCat("")}>Tous<small>${list.length}</small></button>
          ${CATS.filter((c) => countBy(c.k)).map((c) => html`<button type="button" key=${c.k} class=${cx("cs-chip", cat === c.k && "on")} aria-pressed=${cat === c.k} onClick=${() => setCat(c.k)}>${c.label}<small>${countBy(c.k)}</small></button>`)}
        </div>
        <select aria-label="Filtrer par rotation" value=${String(rot)} onChange=${(e) => setRot(Number(e.target.value))}>
          <option value="0">Toutes les rotations</option>${[1, 2, 3, 4, 5, 6].map((r) => html`<option key=${r} value=${String(r)}>${rotOption(r)}</option>`)}
        </select>
      </div>` : null}

      ${!list.length ? html`<section class="card empty-state">
          <h2 class="h-sec">Aucun schéma pour l’instant</h2>
          <p class="muted">${coach ? "« Nouveau schéma » place l’équipe dans la rotation de ton choix (P1 à P6), chacun dans sa zone, ou part d’une défense type sur leur poste 4. Ajuste ensuite à ta façon, puis Dupliquer et « Miroir » pour les variantes."
            : "Le coach n’a pas encore dessiné de schéma."}</p>
        </section>`
        : !shown.length ? html`<p class="muted">Aucun schéma pour ce filtre.</p>`
        : html`<ul class="sc-grid">${shown.map((s) => html`<li key=${s.id}>
            <button type="button" class="sc-card" onClick=${() => { setViewing(s.id); setConfirmDel(false); }}>
              <${Court} s=${s} small label=${s.name} />
              <span class="sc-card-t"><b>${s.name}</b><small>${catLabel(s.cat)} · ${rotLabel(s.rot)}${s.zones.length ? " · " + plural(s.zones.length, "zone", "zones") : ""}</small></span>
            </button></li>`)}</ul>`}

      ${choosing && html`<${Sheet} title="Nouveau schéma : partir de…" onClose=${() => setChoosing(false)} wide>
        <p class="muted small">Les six joueurs sont placés au centre de leur zone selon la rotation (le passeur suivi d’un R4, le libéro à la place du central arrière), chacun avec sa case du terrain comme zone.</p>
        <ul class="sc-grid sc-starts">${[1, 2, 3, 4, 5, 6, "def"].map((k) => {
          const pre = blank(k);
          return html`<li key=${k}><button type="button" class="sc-card" onClick=${() => { setChoosing(false); edit(pre, true); }}>
            <${Court} s=${pre} small label=${k === "def" ? "Défense type" : "P" + k} />
            <span class="sc-card-t"><b>${k === "def" ? "Défense type" : "P" + k}</b><small>${k === "def" ? "Bloc sur leur 4, zones de défense" : "Passeur en " + k}</small></span>
          </button></li>`;
        })}</ul>
      <//>`}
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
