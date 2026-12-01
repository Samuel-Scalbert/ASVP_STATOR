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

  /* Ordre du 5-1 : en P1, de la zone 1 à la zone 6, passeur, R4, central, pointu, R4, central (le passeur suivi d’un
     R4 ; le pointu face au passeur). En Pk le passeur est en zone k, et chacun a tourné avec lui. Le libéro remplace
     le central de la ligne arrière. Un joueur garde la même clé (p1 à p6, sa place dans l’ordre) d’une rotation à
     l’autre et d’un modèle à l’autre. */
  const ORDER = ["passeur", "r4", "central", "pointu", "r4", "central"];
  const isFront = (z) => z >= 2 && z <= 4;
  /* Les six joueurs d’une rotation : clé, poste, zone de rotation. */
  function lineup(r) {
    const rot = r >= 1 && r <= 6 ? r : 1;
    return [4, 3, 2, 5, 6, 1].map((z) => {
      const i = (((z - rot) % 6) + 6) % 6;
      return { k: "p" + (i + 1), role: ORDER[i] === "central" && !isFront(z) ? "libero" : ORDER[i], z };
    });
  }
  /* Au moment de notre service : le joueur de la zone 1 sert derrière la ligne de fond ; les avants se regroupent près
     du filet pour permuter vite (l’ordre gauche-droite reste respecté), les arrières attendent devant la ligne de fond.
     Le serveur n’est pas soumis à la règle de position, les autres oui. */
  const SERVE_AT = { 4: [2.8, 1.0], 3: [4.5, 1.0], 2: [6.2, 1.0], 5: [2.4, 6.8], 6: [4.8, 6.8], 1: [8.0, 9.7] };
  const servePositions = (r) => lineup(r).map((p) => ({ k: p.k, role: p.role, x: SERVE_AT[p.z][0], y: SERVE_AT[p.z][1] }));
  /* Placement théorique quand on sert, en 5-1 : après la permutation, chacun à son poste pour défendre.
     Au filet, le R4 à gauche, le central au centre, le pointu à droite (le passeur quand il est devant). Derrière, le
     libéro en 5, le R4 en 6 un peu reculé, le passeur en 1 (le pointu quand le passeur est devant). Chacun a la case de
     son poste comme zone. En mode avancé, une flèche part de sa place au moment du service. */
  function serviceLayout(r, adv) {
    const at = servePositions(r), players = [], zones = [];
    lineup(r).forEach((p) => {
      const front = isFront(p.z);
      const col = p.role === "r4" || p.role === "libero" ? (front || p.role === "libero" ? 0 : 1) : p.role === "central" ? 1 : 2;
      const x0 = col * 3, base = front ? [x0 + 1.5, 0.9] : [x0 + 1.5, col === 1 ? 7.4 : 6.6];
      const from = at.find((q) => q.k === p.k);
      players.push(Object.assign({ k: p.k, role: p.role, x: base[0], y: base[1] }, adv ? { from: [from.x, from.y] } : {}));
      zones.push({ pts: front ? [[x0, 0], [x0 + 3, 0], [x0 + 3, 3], [x0, 3]] : [[x0, 3], [x0 + 3, 3], [x0 + 3, 9], [x0, 9]], owner: p.k, text: "" });
    });
    return { players, zones };
  }
  /* Passer un schéma en simple : il ne garde que positions, zones et consignes (comme la version 1.22). */
  function toSimple(s) {
    const out = Object.assign({}, s, { adv: false, attacks: [],
      players: s.players.map((p) => ({ k: p.k, role: p.role, x: p.x, y: p.y })),
      zones: s.zones.map((z) => ({ pts: z.pts, owner: z.owner, text: z.text })) });
    delete out.lanes;
    return out;
  }
  const hasAdvanced = (s) => s.players.some((p) => p.from) || s.zones.some((z) => z.level || z.prio) || (s.attacks || []).length > 0;
  /* Réception du service adverse en 5-1 théorique : réception à trois (libéro et les deux R4), le passeur caché près
     du filet d’où il pénètre, le pointu et le central hors réception. Places par zone de rotation (x, y en mètres),
     toutes conformes à la règle de position au service : chaque avant devant son arrière, l’ordre gauche-droite
     respecté dans chaque ligne. Les trois réceptionneurs se partagent le terrain en trois couloirs. */
  const RECEPTION = {
    1: { 1: [8.4, 7.9], 2: [7.0, 5.6], 3: [4.5, 0.8], 4: [1.2, 1.0], 5: [1.6, 6.4], 6: [4.4, 6.6] },
    2: { 2: [8.0, 0.6], 3: [2.4, 5.2], 4: [1.0, 0.8], 5: [1.0, 8.4], 6: [4.8, 6.6], 1: [7.6, 6.6] },
    3: { 3: [5.6, 0.6], 4: [1.5, 5.4], 5: [3.9, 6.6], 6: [5.6, 8.4], 1: [7.3, 6.6], 2: [8.3, 0.8] },
    4: { 4: [2.4, 0.7], 5: [1.6, 6.4], 6: [4.4, 6.6], 1: [8.4, 7.9], 2: [7.3, 5.6], 3: [4.8, 0.8] },
    5: { 5: [1.9, 2.2], 6: [5.2, 6.6], 1: [7.6, 6.6], 2: [8.3, 0.8], 3: [2.8, 5.0], 4: [1.0, 0.8] },
    6: { 6: [5.7, 3.6], 1: [7.3, 6.6], 2: [8.2, 0.8], 3: [5.0, 1.0], 4: [1.5, 5.4], 5: [3.9, 6.6] },
  };
  function receptionLayout(r) {
    const rot = r >= 1 && r <= 6 ? r : 1, players = [];
    [4, 3, 2, 5, 6, 1].forEach((z) => {
      const i = (((z - rot) % 6) + 6) % 6; // mêmes joueurs (mêmes clés) que le placement de la rotation
      const role = ORDER[i] === "central" && !isFront(z) ? "libero" : ORDER[i], [x, y] = RECEPTION[rot][z];
      players.push({ k: "p" + (i + 1), role, x, y });
    });
    const rec = players.filter((p) => p.role === "r4" || p.role === "libero").sort((a, b) => a.x - b.x);
    const cut = [0, r2((rec[0].x + rec[1].x) / 2), r2((rec[1].x + rec[2].x) / 2), 9];
    const names = ["Réception côté gauche", "Réception au centre", "Réception côté droit"];
    const zones = rec.map((p, j) => ({ pts: [[cut[j], 0], [cut[j + 1], 0], [cut[j + 1], 9], [cut[j], 9]], owner: p.k, text: names[j] }));
    return { players, zones };
  }
  /* Nouveau schéma : 1 à 6 = placement théorique quand on sert en Pk ;
     "r1" à "r6" = réception du service adverse en Pk (pas d’attaquant adverse : c’est nous qui attaquons ensuite). */
  function blank(start, adv) {
    const rec = typeof start === "string" && start[0] === "r" ? Number(start.slice(1)) : 0;
    const lay = rec ? receptionLayout(rec) : serviceLayout(start, adv);
    return Object.assign({ id: C.uid("sc-"), name: "", cat: rec ? "reception" : "bloc", rot: rec || start, note: "",
      opp: [], adv: !!adv, attacks: [] }, lay);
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
      players: s.players.map((p) => Object.assign({}, p, { x: r2(9 - p.x) }, p.from ? { from: [r2(9 - p.from[0]), p.from[1]] } : {})),
      zones: s.zones.map((z) => Object.assign({}, z, { pts: z.pts.map(([x, y]) => [r2(9 - x), y]) })),
      opp: s.opp.map(([x, y]) => [r2(9 - x), y]),
      attacks: (s.attacks || []).map((a) => Object.assign({}, a, { to: [r2(9 - a.to[0]), a.to[1]] })),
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
  /* ---------- Couloirs d’attaque et ombre du mur ----------
     Les couloirs ne sont plus dessinés (trop chargé) : ils servent à proposer les attaques (ligne, grande et petite
     diag, ou diags et fond pour un attaquant au centre) et à placer leur ballon.
     L’ombre du mur : ce que nos contreurs (joueurs à moins de 1,2 m du filet) cachent à l’attaquant, de leurs bras
     (45 cm de chaque côté) jusqu’au fond, de plus en plus pâle. */
  function lanesFrom(a) {
    const [ax] = a;
    if (ax > 3 && ax < 6) return [{ name: "Diag vers la gauche", to: [0.5, 8.4] }, { name: "Fond", to: [ax, 8.6] }, { name: "Diag vers la droite", to: [8.5, 8.4] }];
    const near = ax >= 4.5 ? 9 : 0, far = 9 - near, inw = (x, d) => (x === 0 ? x + d : x - d);
    return [{ name: "Ligne", to: [inw(near, 0.4), 8.5] }, { name: "Grande diag", to: [inw(far, 0.6), 8.4] }, { name: "Petite diag", to: [inw(far, 0.35), 3.3] }];
  }
  function shadowOf(s, a) {
    const block = s.players.filter((p) => p.y <= 1.2 && p.y >= -0.5 && p.x >= -0.3 && p.x <= 9.3);
    if (!block.length || a[1] >= -0.05) return null;
    const x0 = Math.min.apply(null, block.map((p) => p.x)) - 0.45, x1 = Math.max.apply(null, block.map((p) => p.x)) + 0.45;
    const at = (bx) => a[0] + (bx - a[0]) * (9 - a[1]) / (0 - a[1]);
    let pts = [[x0, 0], [x1, 0], [at(x1), 9], [at(x0), 9]];
    const PC = root.polygonClipping;
    if (PC) {
      try {
        const cut = PC.intersection([pts.concat([pts[0]])], [[[0, 0], [9, 0], [9, 9], [0, 9], [0, 0]]]);
        if (!cut.length) return null;
        pts = cut[0][0].slice(0, -1);
      } catch (e) { /* on garde l’ombre non découpée */ }
    } else pts = pts.map(([x, y]) => [clamp(x, 0, 9), y]);
    return pts;
  }
  /* Une flèche (trait et pointe) de a vers b, arrêtée à « gap » mètres de b (le bord d’une pastille). */
  function arrow(a, b, gap, head) {
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
    if (l < gap + 0.2) return null;
    const ux = dx / l, uy = dy / l, e = [b[0] - ux * gap, b[1] - uy * gap], h = head || 0.32;
    const left = [e[0] - ux * h - uy * h * 0.6, e[1] - uy * h + ux * h * 0.6], right = [e[0] - ux * h + uy * h * 0.6, e[1] - uy * h - ux * h * 0.6];
    return { line: [a, [e[0] - ux * h * 0.7, e[1] - uy * h * 0.7]], head: [e, left, right] };
  }
  const moved = (p) => !!p.from && Math.hypot(p.from[0] - p.x, p.from[1] - p.y) > 0.3;

  /* Attaques (mode avancé) : d’où part le ballon (un attaquant ✕), où il tombe, et qui doit le prendre. Par défaut,
     c’est le joueur de la zone où tombe le ballon ; le coach peut en désigner un autre. */
  const attacksOf = (s) => (s.adv && Array.isArray(s.attacks) ? s.attacks : []);
  const originOf = (s, a) => s.opp[a.opp || 0] || [4.5, -1.5];
  function ownerAt(s, pt) {
    const z = s.zones.find((x) => inside(pt, x.pts) || edges(x.pts).some(([a, b]) => onSegment(pt, a, b)));
    return (z && z.owner) || "";
  }
  /* Les attaques qu’on propose d’ajouter, calées sur l’attaquant et sur le mur du schéma. */
  function attackPresets(s) {
    const a = s.opp[0] || [4.5, -1.5];
    const block = s.players.filter((p) => p.y <= 1.2 && p.y >= -0.5);
    const bx = block.length ? block.reduce((sum, p) => sum + p.x, 0) / block.length : a[0];
    const far = a[0] >= 4.5 ? 1.2 : 7.8;
    return lanesFrom(a).map((l) => ({ name: l.name, to: l.to }))
      .concat([{ name: "Feinte derrière le mur", to: [clamp(bx, 1, 8), 2.3] }, { name: "Bidouille / balle poussée", to: [4.5, 3.4] },
        { name: "Balle déviée par le mur", to: [clamp(bx, 1, 8), 6.8] }, { name: "Lob au fond", to: [far, 8.6] }]);
  }
  let gradSeq = 0;

  /* Le demi-terrain avec le schéma. edit : on fait glisser joueurs, départs, attaquants, zones et coins de zone ;
     sel = élément choisi ({ t: "player" | "opp" | "zone", i, v }), onSel / onChange remontent les changements.
     phase "start" : chaque joueur qui se déplace est montré à son départ ; repasser à "end" avec animate le fait glisser. */
  function Court({ s, edit, sel, onSel, onChange, small, label, onEdge, phase, animate, attack }) {
    const ref = useRef(null);
    const drag = useRef(null);
    const grad = useRef(null);
    if (!grad.current) grad.current = "sc-shade-" + (++gradSeq);
    const start = (e, target) => {
      if (!edit) return;
      e.stopPropagation();
      e.preventDefault();
      const svg = ref.current;
      try { svg.setPointerCapture(e.pointerId); } catch (err) { /* capture indisponible */ }
      drag.current = { target, p0: svgPoint(svg, e), orig: C.clone(s) };
      // Le départ d’un joueur sélectionne ce joueur, le ballon sélectionne son attaque.
      onSel(target.t === "from" ? { t: "player", i: target.i } : target.t === "ball" ? { t: "attack", i: target.i } : target);
    };
    const move = (e) => {
      const d = drag.current;
      if (!d) return;
      const p = svgPoint(ref.current, e);
      let dx = p.x - d.p0.x, dy = p.y - d.p0.y;
      const o = d.orig, t = d.target, next = C.clone(o);
      if (t.t === "player") { const q0 = o.players[t.i]; const [x, y] = fix(q0.x + dx, q0.y + dy); next.players[t.i].x = x; next.players[t.i].y = y; }
      else if (t.t === "from") { const q0 = o.players[t.i].from; next.players[t.i].from = fix(q0[0] + dx, q0[1] + dy); }
      else if (t.t === "opp") next.opp[t.i] = fix(o.opp[t.i][0] + dx, o.opp[t.i][1] + dy);
      else if (t.t === "ball") {
        // Le ballon d’une attaque : le joueur responsable suit la zone où il tombe.
        const q0 = o.attacks[t.i].to, to = fix(q0[0] + dx, q0[1] + dy), who = ownerAt(next, to);
        next.attacks[t.i] = Object.assign({}, next.attacks[t.i], { to }, who ? { owner: who } : {});
      }
      else if (t.t === "zone" && t.v != null) {
        // Un coin : les coins des autres zones posés au même endroit suivent (la frontière commune bouge d’un bloc).
        const q0 = o.zones[t.i].pts[t.v], to = fix(q0[0] + dx, q0[1] + dy), touched = [];
        next.zones.forEach((z, i) => z.pts.forEach((q, v) => {
          if (Math.abs(q[0] - q0[0]) < 0.01 && Math.abs(q[1] - q0[1]) < 0.01) { z.pts[v] = to.slice(); if (touched.indexOf(i) < 0) touched.push(i); }
        }));
        if (!touched.every((i) => fits(next.zones, i, next.zones[i].pts))) return; // chevauchement : la zone reste où elle était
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
    const pos = (p) => (phase === "start" && p.from ? p.from : [p.x, p.y]);
    const showLanes = !small && !!s.adv && s.lanes !== false && s.opp.length > 0;
    // Attaque mise en avant : celle choisie dans le menu, ou celle qu’on modifie dans l’éditeur.
    const ai = attack != null ? attack : sel && sel.t === "attack" ? sel.i : null;
    const att = ai != null ? attacksOf(s)[ai] : null;
    const hot = att ? att.owner : null;
    const dim = (k) => !!att && k !== hot;
    // Une attaque choisie : on retire l’ombre pour ne garder que le ballon et le joueur qui le prend.
    const lanesOn = showLanes && !att;
    const shadows = lanesOn ? s.opp.map((a) => shadowOf(s, a)).filter(Boolean) : [];


    // Numéros des zones dans un coin bas de chaque case, pour ne pas passer sous les pastilles.
    const zoneNums = [[0.55, 2.5, 4], [3.55, 2.5, 3], [6.55, 2.5, 2], [0.55, 8.45, 5], [3.55, 8.45, 6], [6.55, 8.45, 1]];
    return html`<svg ref=${ref} class=${cx("sc-court", edit && "edit", small && "small", animate && "anim")} viewBox=${VB.x + " " + VB.y + " " + VB.w + " " + VB.h}
        role="img" aria-label=${label || "Terrain"} onPointerMove=${edit ? move : null} onPointerUp=${edit ? end : null} onPointerCancel=${edit ? end : null}
        onPointerDown=${edit ? () => onSel(null) : null}>
      <defs><linearGradient id=${grad.current} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="7">
        <stop offset="0" class="sc-shade-a" /><stop offset="1" class="sc-shade-b" />
      </linearGradient></defs>
      <rect class="sc-free" x=${VB.x} y=${VB.y} width=${VB.w} height=${VB.h} />
      <rect class="sc-opp-side" x=${VB.x} y=${VB.y} width=${VB.w} height=${-VB.y} />
      ${!small && html`<text class="sc-side-txt" x="4.5" y="-2.1">Camp adverse</text>`}
      <rect class="sc-floor" x="0" y="0" width="9" height="9" />
      ${!small && zoneNums.map(([x, y, n]) => html`<text key=${n} class="sc-num" x=${x} y=${y}>${n}</text>`)}
      ${s.zones.map((z, i) => {
        const o = ownerOf(s, z);
        return html`<polygon key=${"z" + i} class=${cx("sc-zone", "pos-" + ((o && o.role) || "none"), isSel("zone", i) && "on", s.adv && z.prio && "prio", dim(z.owner) && "dim")}
          points=${z.pts.map((p) => p.join(",")).join(" ")} onPointerDown=${edit ? (e) => start(e, { t: "zone", i }) : null} />`;
      })}
      ${shadows.map((pts, i) => html`<polygon key=${"sh" + i} class="sc-shadow" fill=${"url(#" + grad.current + ")"} points=${pts.map((p) => p.join(",")).join(" ")}><title>Ombre du mur</title></polygon>`)}
      <rect class="sc-line" x="0" y="0" width="9" height="9" />
      <line class="sc-line" x1="0" y1="3" x2="9" y2="3" />
      <line class="sc-net" x1="-0.6" y1="0" x2="9.6" y2="0" />
      <line class="sc-antenna" x1="0" y1="-0.5" x2="0" y2="0.5" /><line class="sc-antenna" x1="9" y1="-0.5" x2="9" y2="0.5" />
      ${s.adv && s.players.map((p, i) => {
        if (!moved(p) || dim(p.k)) return null;
        const ar = arrow(p.from, [p.x, p.y], 0.6, 0.34);
        return html`<g key=${"m" + p.k} class=${cx("sc-move", "pos-" + (p.role || "none"))}>
          ${ar && html`<line x1=${ar.line[0][0]} y1=${ar.line[0][1]} x2=${ar.line[1][0]} y2=${ar.line[1][1]} /><polygon points=${ar.head.map((q) => q.join(",")).join(" ")} />`}
          <circle class="sc-from" cx=${p.from[0]} cy=${p.from[1]} r="0.34" onPointerDown=${edit ? (e) => start(e, { t: "from", i }) : null} />
        </g>`;
      })}
      ${s.opp.map(([x, y], i) => html`<g key=${"o" + i} class=${cx("sc-opp", isSel("opp", i) && "on")} transform=${"translate(" + x + " " + y + ")"}
          onPointerDown=${edit ? (e) => start(e, { t: "opp", i }) : null}>
        ${edit && html`<circle class="sc-hit" r="0.75" />`}
        <circle r="0.42" /><path d="M-0.2 -0.2L0.2 0.2M0.2 -0.2L-0.2 0.2" />
      </g>`)}
      ${att && (() => {
        // Trajectoire du ballon depuis l’attaquant, et la course du joueur qui doit le prendre.
        const o = originOf(s, att), ball = arrow(o, att.to, 0.3, 0.34), p = s.players.find((x) => x.k === hot);
        const run = p && arrow([p.x, p.y], att.to, 0.36, 0.3);
        return html`<g class="sc-attack">
          ${ball && html`<g class="sc-ball-path"><line x1=${ball.line[0][0]} y1=${ball.line[0][1]} x2=${ball.line[1][0]} y2=${ball.line[1][1]} /><polygon points=${ball.head.map((q) => q.join(",")).join(" ")} /></g>`}
          ${run && html`<g class=${cx("sc-go", "pos-" + (p.role || "none"))}><line x1=${run.line[0][0]} y1=${run.line[0][1]} x2=${run.line[1][0]} y2=${run.line[1][1]} /><polygon points=${run.head.map((q) => q.join(",")).join(" ")} /></g>`}
        </g>`;
      })()}
      ${s.players.map((p, i) => { const [x, y] = pos(p); return html`<g key=${p.k} class=${cx("sc-pl", "pos-" + (p.role || "none"), isSel("player", i) && "on", dim(p.k) && "dim", att && p.k === hot && "hl")}
          style=${"transform:translate(" + x + "px," + y + "px)"} onPointerDown=${edit ? (e) => start(e, { t: "player", i }) : null}>
        ${edit && html`<circle class="sc-hit" r="0.75" />`}
        ${att && p.k === hot && html`<circle class="sc-glow" r="0.8" />`}
        ${isSel("player", i) && html`<circle class="sc-ring" r="0.68" />`}
        <circle class="sc-dot" r="0.52" />
        <text y="0.02">${tagOf(p)}</text>
      </g>`; })}
      ${att && html`<g class="sc-ball" style=${"transform:translate(" + att.to[0] + "px," + att.to[1] + "px)"}
          onPointerDown=${edit ? (e) => start(e, { t: "ball", i: ai }) : null}>
        ${edit && html`<circle class="sc-hit" r="0.7" />`}<circle r="0.3" /><path d="M-0.3 0Q0 -0.18 0.3 0M-0.12 -0.27Q0.1 0 -0.12 0.27M0.14 -0.26Q0.3 0.05 0.12 0.27" />
      </g>`}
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

  /* Le terrain qui rejoue les déplacements : les joueurs partent de leur position d’attente et glissent vers leur place. */
  function useMoves(s, auto) {
    const has = !!s.adv && s.players.some(moved);
    const [phase, setPhase] = useState(auto && has ? "start" : "end");
    const [animate, setAnimate] = useState(false);
    const timers = useRef([]);
    const play = () => {
      timers.current.forEach(clearTimeout);
      setAnimate(false); setPhase("start");
      timers.current = [setTimeout(() => { setAnimate(true); setPhase("end"); }, 450), setTimeout(() => setAnimate(false), 1700)];
    };
    useEffect(() => { if (auto && has) play(); return () => timers.current.forEach(clearTimeout); }, [s.id]);
    return { phase, animate, play, has };
  }

  /* Priorités des consignes de zone, comme les consignes de match (couleurs de l’onglet Consignes). */
  const ZLEVELS = [{ k: 1, label: "Essentiel" }, { k: 2, label: "Important" }, { k: 3, label: "Bon à savoir" }, { k: 0, label: "Sans priorité" }];
  const levelOrder = (z) => (z.level ? z.level : 9);

  /* Les consignes des zones, sous le terrain (pas sur le terrain, qui reste lisible) : couleur du poste, joueur,
     consigne, rangées par priorité. Deux joueurs du même poste (les deux R4) se distinguent en « avant » et « arrière ».
     En dessous, la clé des dessins : déplacements, ombre du mur, zone prioritaire. */
  function Legend({ s }) {
    const zones = s.zones.filter((z) => z.text || z.owner).slice().sort((a, b) => (s.adv ? levelOrder(a) - levelOrder(b) : 0));
    const adv = !!s.adv, lanes = adv && s.lanes !== false && s.opp.length > 0, moves = adv && s.players.some(moved), prio = adv && s.zones.some((z) => z.prio);
    if (!zones.length && !s.note && !lanes && !moves) return null;
    return html`<div class="sc-legend">
      ${zones.length ? html`<ul>${zones.map((z, i) => {
        const o = ownerOf(s, z), where = o ? rank(s, o) : "";
        return html`<li key=${i} class=${"pos-" + ((o && o.role) || "none")}><span class="sc-chip">${o ? tagOf(o) : "—"}${where ? html` <small>${where}</small>` : null}</span>
          <span class="sc-l-txt">${adv && z.level ? html`<b class=${"sc-lvl lvl-" + z.level}>${ZLEVELS.find((l) => l.k === z.level).label}</b>` : null}${z.text || (o && roleLabel(o.role)) || ""}${adv && z.prio ? html`<b class="sc-prio">prioritaire entre deux</b>` : null}</span></li>`;
      })}</ul>` : null}
      ${s.note ? html`<p class="sc-note"><${Icon} name="info" size=${16} /><span>${s.note}</span></p>` : null}
      ${lanes || moves || prio ? html`<p class="sc-keys">
        ${moves ? html`<span><i class="k-move"></i>Déplacement depuis la position d’attente (cercle vide)</span>` : null}
        ${lanes ? html`<span><i class="k-shadow"></i>Ombre du mur</span>` : null}
        ${prio ? html`<span><i class="k-prio"></i>Zone prioritaire sur les balles entre deux</span>` : null}
      </p>` : null}
    </div>`;
  }
  /* Menu des attaques : en choisir une trace le ballon et met en lumière le joueur qui doit le prendre. */
  function AttackMenu({ s, value, onPick, band }) {
    const list = attacksOf(s);
    if (!list.length) return null;
    const cur = value != null ? list[value] : null, p = cur && s.players.find((x) => x.k === cur.owner);
    return html`<div class=${cx("sc-attacks", band && "band")}>
      <div class="cs-filter" role="group" aria-label="Attaques">
        <span class="eyebrow">Attaques</span>
        <button type="button" class=${cx("cs-chip", value == null && "on")} aria-pressed=${value == null} onClick=${() => onPick(null)}>Aucune</button>
        ${list.map((a, i) => { const o = s.players.find((x) => x.k === a.owner); return html`<button type="button" key=${i} class=${cx("cs-chip", value === i && "on")} aria-pressed=${value === i} onClick=${() => onPick(value === i ? null : i)}>
          ${o ? html`<span class=${"cs-dot pos-" + (o.role || "none")}></span>` : null}${a.name}</button>`; })}
      </div>
      ${cur ? html`<p class="sc-att-who" role="status">${cur.name} : ${p ? html`<b>${tagOf(p)}${rank(s, p) ? " " + rank(s, p) : ""}${roleLabel(p.role) && roleLabel(p.role) !== tagOf(p) ? " (" + roleLabel(p.role) + ")" : ""}</b> prend la balle.` : "personne n’est désigné."}</p>` : null}
    </div>`;
  }
  function SchemaView({ s }) {
    const m = useMoves(s, true);
    const [att, setAtt] = useState(null);
    return html`<div class="sc-view">
      <${Court} s=${s} label=${s.name} phase=${att != null ? "end" : m.phase} animate=${m.animate} attack=${att} />
      <${AttackMenu} s=${s} value=${att} onPick=${setAtt} />
      ${m.has ? html`<div class="row-btns sc-replay"><button type="button" class="btn ghost sm" onClick=${() => { setAtt(null); m.play(); }}><${Icon} name="play" size=${16} />Rejouer le déplacement</button></div>` : null}
      <${Legend} s=${s} />
    </div>`;
  }

  /* ---------- Éditeur ---------- */
  function SchemaEditor({ initial, isNew, restored, onDone }) {
    const [s, setS] = useState(() => C.clone(initial));
    const [sel, setSel] = useState(null);
    const [dirty, setDirty] = useState(!!isNew || !!restored);
    const [leaving, setLeaving] = useState(false);
    const [resetting, setResetting] = useState(false);
    const [picking, setPicking] = useState(false); // « Ajouter un coin » : on attend que le coach touche un côté de la zone
    const [simplifying, setSimplifying] = useState(false); // passer en simple retire les éléments avancés : on confirme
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
    /* Replacer : le placement théorique de la rotation du schéma (P1 si « toutes ») : en réception pour un schéma de
       réception, sinon au service. Le nom, la catégorie, le commentaire et l’attaquant adverse restent. */
    const resetRot = s.rot || 1;
    const reset = () => {
      if (!resetting) { setResetting(true); return; }
      change(Object.assign({}, s, s.cat === "reception" ? receptionLayout(resetRot) : serviceLayout(resetRot, s.adv)));
      select(null);
    };
    const patch = (p) => change(Object.assign({}, s, p));
    const setAttack = (i, p) => change(Object.assign({}, s, { attacks: s.attacks.map((x, j) => (j === i ? Object.assign({}, x, p) : x)) }));
    /* Une attaque proposée (couloir, feinte, lob…) : le ballon tombe au point prévu, pris par le joueur de cette zone. */
    const addAttack = (k) => {
      const pre = attackPresets(s)[k];
      if (!pre) return;
      const to = fix(pre.to[0], pre.to[1]);
      change(Object.assign({}, s, { attacks: (s.attacks || []).concat([{ name: pre.name, to, owner: ownerAt(s, to) }]) }));
      select({ t: "attack", i: (s.attacks || []).length });
    };
    /* Simple ou avancé. Repasser en simple retire déplacements, priorités, ombre et attaques : on demande confirmation. */
    const setMode = (adv) => {
      if (adv) { setSimplifying(false); change(Object.assign({}, s, { adv: true, attacks: s.attacks || [] })); return; }
      if (hasAdvanced(s) && !simplifying) { setSimplifying(true); return; }
      setSimplifying(false); select(null); change(toSimple(s));
    };
    /* Déplacements : chaque joueur part de sa place au moment du service en Pk (de sa place en réception pour un schéma
       de réception). Même poste ; pour les deux R4, l’avant part de la place avant et l’arrière de la place arrière. */
    const fromWhat = s.cat === "reception" ? "la réception" : "le service";
    const movesFromRot = () => {
      const base = s.cat === "reception" ? receptionLayout(resetRot).players : servePositions(resetRot);
      let n = 0;
      const players = s.players.map((p) => {
        const same = base.filter((b) => b.role && b.role === p.role).sort((a, b) => a.y - b.y);
        if (!same.length) return p;
        const b = same.length === 2 ? same[rank(s, p) === "arrière" ? 1 : 0] : same[0];
        if (Math.hypot(b.x - p.x, b.y - p.y) < 0.3) return Object.assign({}, p, { from: null });
        n++;
        return Object.assign({}, p, { from: [b.x, b.y] });
      });
      change(Object.assign({}, s, { players }));
      U.toast(n ? plural(n, "déplacement ajouté", "déplacements ajoutés") + " depuis " + fromWhat + " en P" + resetRot + "." : "Tout le monde est déjà à sa place.");
    };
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
        change(Object.assign({}, s, { players: s.players.filter((_, j) => j !== sel.i), zones: s.zones.map((z) => (z.owner === k ? Object.assign({}, z, { owner: "" }) : z)),
          attacks: (s.attacks || []).map((a) => (a.owner === k ? Object.assign({}, a, { owner: "" }) : a)) }));
      } else if (sel.t === "zone") change(Object.assign({}, s, { zones: s.zones.filter((_, j) => j !== sel.i) }));
      else if (sel.t === "attack") change(Object.assign({}, s, { attacks: s.attacks.filter((_, j) => j !== sel.i) }));
      else change(Object.assign({}, s, { opp: s.opp.filter((_, j) => j !== sel.i),
        attacks: (s.attacks || []).map((a) => Object.assign({}, a, { opp: (a.opp || 0) === sel.i ? 0 : (a.opp || 0) > sel.i ? a.opp - 1 : a.opp || 0 })) }));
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
        players: s.players.map((p) => Object.assign({ k: p.k, role: p.role, x: p.x, y: p.y }, s.adv && moved(p) ? { from: p.from } : {})),
        attacks: s.adv ? (s.attacks || []).map((a) => Object.assign({}, a, { name: (a.name || "").trim() || "Attaque" })) : [] });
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
          ${!s.adv ? null : p.from ? html`<button type="button" class="btn ghost sm" onClick=${() => setPlayer(sel.i, { from: null })}><${Icon} name="x" size=${16} />Retirer le déplacement</button>`
            : html`<button type="button" class="btn ghost sm" onClick=${() => setPlayer(sel.i, { from: [p.x, p.y] })}><${Icon} name="next" size=${16} />Ajouter un déplacement</button>`}
          <button type="button" class="btn ghost sm" onClick=${removeSel}><${Icon} name="trash" size=${16} />Retirer le joueur</button>
        </div>
        ${!s.adv ? null : p.from && !moved(p) ? html`<p class="sc-pick" role="status"><${Icon} name="info" size=${16} /><span>Le départ est posé ici (cercle vide) : fais glisser le joueur jusqu’à sa place de défense, la flèche suit.</span></p>`
          : p.from ? html`<p class="muted small">La flèche part de la position d’attente (cercle vide, qu’on peut déplacer) et arrive à la place de défense.</p>` : null}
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
        ${s.adv && html`<div class="field"><span class="lbl"><b>Priorité de la consigne</b></span>
          <div class="cs-levels" role="group" aria-label="Priorité de la consigne">${ZLEVELS.map((l) => html`<button type="button" key=${l.k}
            class=${cx("cs-lvl", "lvl-" + l.k, (z.level || 0) === l.k && "on")} aria-pressed=${(z.level || 0) === l.k} onClick=${() => setZone(sel.i, { level: l.k })}>${l.label}</button>`)}</div></div>
        <label class="sc-check"><input type="checkbox" checked=${!!z.prio} onChange=${(e) => setZone(sel.i, { prio: e.target.checked })} />
          <span><b>Prioritaire sur les balles entre deux</b><small>sur une balle à la frontière avec une zone voisine, c’est ce joueur qui prend</small></span></label>`}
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
    } else if (sel && sel.t === "attack" && s.attacks && s.attacks[sel.i]) {
      const a = s.attacks[sel.i];
      panel = html`<div class="sc-panel">
        <span class="eyebrow">Attaque sélectionnée</span>
        <div class="field"><label for="sc-aname"><b>Nom</b></label>
          <input id="sc-aname" maxlength="40" value=${a.name} list="sc-att-names" onInput=${(e) => setAttack(sel.i, { name: e.target.value })} /></div>
        <datalist id="sc-att-names">${attackPresets(s).map((x) => html`<option key=${x.name} value=${x.name} />`)}</datalist>
        <div class="field"><label for="sc-aowner"><b>Qui prend la balle</b><small>par défaut le joueur de la zone où elle tombe</small></label>
          <select id="sc-aowner" value=${a.owner} onChange=${(e) => setAttack(sel.i, { owner: e.target.value })}>
            <option value="">Personne</option>
            ${s.players.map((x) => html`<option key=${x.k} value=${x.k}>${who(s, x)}</option>`)}
          </select></div>
        ${s.opp.length > 1 ? html`<div class="field"><label for="sc-aopp"><b>Attaquant</b></label>
          <select id="sc-aopp" value=${String(a.opp || 0)} onChange=${(e) => setAttack(sel.i, { opp: Number(e.target.value) })}>
            ${s.opp.map((_, j) => html`<option key=${j} value=${String(j)}>Attaquant ${j + 1}</option>`)}</select></div>` : null}
        <p class="muted small">Fais glisser le ballon là où il tombe : le joueur de cette zone est désigné, il est mis en lumière avec sa course.</p>
        <div class="row-btns"><button type="button" class="btn ghost sm" onClick=${removeSel}><${Icon} name="trash" size=${16} />Retirer l’attaque</button></div>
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
            ${s.adv && html`<button type="button" class="btn ghost sm" onClick=${movesFromRot}
              title=${"Chaque joueur part de sa place au moment de " + fromWhat + " en P" + resetRot + " et une flèche montre où il va"}><${Icon} name="next" size=${16} />Déplacements depuis ${fromWhat} (P${resetRot})</button>`}
            <button type="button" class=${cx("btn sm", resetting ? "danger" : "ghost")} onClick=${reset}
              title=${"Le placement théorique en P" + resetRot + (s.cat === "reception" ? " en réception" : " quand on sert")}><${Icon} name="undo" size=${16} />${resetting ? "Confirmer : tout replacer en P" + resetRot : "Replacer en P" + resetRot}</button>
          </div>
        </section>
        <div class="sc-side">
          <section class="card">${panel}</section>
          ${s.adv && html`<section class="card sc-att-card">
            <div class="sc-att-head"><b>Attaques</b><small class="muted">qui prend la balle, attaque par attaque</small></div>
            ${(s.attacks || []).length ? html`<ul class="sc-att-list">${s.attacks.map((a, i) => { const o = s.players.find((x) => x.k === a.owner); return html`<li key=${i}>
              <button type="button" class=${cx("sc-att-row", sel && sel.t === "attack" && sel.i === i && "on")} onClick=${() => select({ t: "attack", i })}>
                <span>${a.name}</span>${o ? html`<span class=${"sc-chip pos-" + (o.role || "none")}>${tagOf(o)}${rank(s, o) ? html` <small>${rank(s, o)}</small>` : null}</span>` : html`<small class="muted">personne</small>`}
              </button></li>`; })}</ul>` : html`<p class="muted small">Ajoute les attaques à travailler : le ballon part de l’attaquant ✕ et le joueur qui doit le prendre est mis en lumière.</p>`}
            ${(s.attacks || []).length < 12 && html`<select class="sc-att-add" value="" aria-label="Ajouter une attaque" onChange=${(e) => { if (e.target.value !== "") addAttack(Number(e.target.value)); e.target.value = ""; }}>
              <option value="">+ Ajouter une attaque…</option>
              ${attackPresets(s).map((x, k) => html`<option key=${k} value=${String(k)}>${x.name}</option>`)}
            </select>`}
          </section>`}
          <section class="card">
            <div class="field"><span class="lbl"><b>Mode</b></span>
              <div class="sc-seg" role="group" aria-label="Mode du schéma">
                <button type="button" class=${cx(!s.adv && "on")} aria-pressed=${!s.adv} onClick=${() => setMode(false)}><b>Simple</b><small>positions, zones et consignes</small></button>
                <button type="button" class=${cx(s.adv && "on")} aria-pressed=${!!s.adv} onClick=${() => setMode(true)}><b>Avancé</b><small>+ déplacements, ombre du mur, priorités, attaques</small></button>
              </div>
              ${simplifying ? html`<p class="sc-pick warn-pick" role="alert"><${Icon} name="info" size=${16} /><span>Passer en simple retire les déplacements, priorités, ombre du mur et attaques de ce schéma. Touche encore « Simple » pour confirmer.</span></p>` : null}
            </div>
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
            ${s.adv && html`<label class="sc-check"><input type="checkbox" checked=${s.lanes !== false} onChange=${(e) => patch({ lanes: e.target.checked })} />
              <span><b>Ombre du mur</b><small>ce que les joueurs au filet cachent à l’attaquant adverse (✕)</small></span></label>`}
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
  /* Un schéma de la présentation : il rejoue ses déplacements en arrivant, et « Rejouer » les relance. */
  function Slide({ s, n, go }) {
    const m = useMoves(s, true);
    const [att, setAtt] = useState(null);
    return html`<div class="sc-p-body"><${Court} s=${s} label=${s.name} phase=${att != null ? "end" : m.phase} animate=${m.animate} attack=${att} />
        <div class="sc-p-side"><${AttackMenu} s=${s} value=${att} onPick=${setAtt} band /><${Legend} s=${s} /></div></div>
      <nav class="sc-p-nav">
        ${n > 1 ? html`<button type="button" class="btn on-band-ghost" onClick=${() => go(-1)}><${Icon} name="back" size=${20} />Précédent</button>` : html`<span></span>`}
        ${m.has ? html`<button type="button" class="btn on-band-ghost" onClick=${() => { setAtt(null); m.play(); }}><${Icon} name="play" size=${20} />Rejouer</button>` : null}
        ${n > 1 ? html`<button type="button" class="btn on-band-ghost" onClick=${() => go(1)}>Suivant<${Icon} name="next" size=${20} /></button>` : html`<span></span>`}
      </nav>`;
  }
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
      <${Slide} key=${s.id} s=${s} n=${n} go=${go} />
    </div>`;
  }

  /* ---------- Onglet Schémas ---------- */
  /* Les schémas rangés par situation : notre réception, puis le bloc et la défense sur leur attaque, puis le reste.
     Dans chaque section, par rotation (P1 à P6, « toutes » d’abord) puis par nom. */
  const SECTIONS = [
    { k: "reception", title: "Notre réception", test: (s) => s.cat === "reception" },
    { k: "bloc", title: "Bloc et défense sur leur attaque", test: (s) => s.cat === "bloc" },
    { k: "autre", title: "Autres placements", test: (s) => s.cat !== "reception" && s.cat !== "bloc" },
  ];
  const byRot = (a, b) => (a.rot || 0) - (b.rot || 0) || a.name.localeCompare(b.name, "fr");

  /* Export / import des schémas (coach) : un fichier JSON pour passer ses schémas d’un serveur à l’autre, par exemple
     de l’app sur son PC à l’app en ligne. L’import ajoute les nouveaux et remplace ceux qui ont le même identifiant. */
  function exportSchemas(list) {
    const doc = { app: "stator-schemas", version: 1, team: C.TEAM.key, schemas: list };
    const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 1)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url; a.download = "schemas-" + C.TEAM.key + "-" + C.todayIso() + ".json";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function mergeSchemas(list, text) {
    let doc;
    try { doc = JSON.parse(text); } catch (e) { return { error: "ce n’est pas un fichier de schémas (JSON illisible)." }; }
    const incoming = Array.isArray(doc) ? doc : doc && Array.isArray(doc.schemas) ? doc.schemas : null;
    const ok = (s) => s && typeof s.id === "string" && typeof s.name === "string" && Array.isArray(s.players) && Array.isArray(s.zones);
    if (!incoming || !incoming.length || !incoming.every(ok)) return { error: "aucun schéma reconnu dans ce fichier." };
    const out = list.slice();
    let added = 0, replaced = 0;
    incoming.forEach((s) => {
      const clean = Object.assign({ cat: "autre", rot: 0, note: "", opp: [], attacks: [] }, s);
      const i = out.findIndex((x) => x.id === s.id);
      if (i >= 0) { out[i] = clean; replaced++; } else { out.push(clean); added++; }
    });
    if (out.length > MAX.schemas) return { error: "il y aurait plus de " + MAX.schemas + " schémas : supprime-en d’abord." };
    return { list: out, added, replaced };
  }

  function SchemasPage() {
    const [editing, setEditing] = useState(() => {   // { s, isNew, restored } ; un brouillon laissé en cours est rouvert
      const d = lsGet(DRAFT_KEY, null);
      return d && d.s && coachMode() ? { s: d.s, isNew: !!d.isNew, restored: true } : null;
    });
    const [viewing, setViewing] = useState(null);   // id du schéma ouvert
    const [present, setPresent] = useState(null);   // { items, start } : les schémas à faire défiler et le premier
    const [confirmDel, setConfirmDel] = useState(false);
    const [choosing, setChoosing] = useState(false); // choix du départ d’un nouveau schéma : P1 à P6, au service ou en réception
    const [advNew, setAdvNew] = useState(false);     // nouveau schéma simple (par défaut) ou avancé
    const coach = coachMode();
    const list = all();
    const sections = SECTIONS.map((g) => Object.assign({}, g, { items: list.filter(g.test).sort(byRot) })).filter((g) => g.items.length);
    const ordered = [].concat.apply([], sections.map((g) => g.items));
    const fileRef = useRef(null);
    const onImport = (e) => {
      const f = e.target.files && e.target.files[0];
      e.target.value = "";
      if (!f) return;
      const reader = new FileReader();
      reader.onload = () => {
        const r = mergeSchemas(all(), String(reader.result || ""));
        if (r.error) { U.toast("Import impossible : " + r.error); return; }
        saveAll(r.list);
        U.toast((r.added ? plural(r.added, "schéma ajouté", "schémas ajoutés") : "") + (r.added && r.replaced ? ", " : "") + (r.replaced ? plural(r.replaced, "schéma remplacé", "schémas remplacés") : "") + ".");
      };
      reader.readAsText(f);
    };

    if (editing && coach) {
      return html`<${SchemaEditor} key=${editing.s.id} initial=${editing.s} isNew=${editing.isNew} restored=${editing.restored}
        onDone=${(id) => { setEditing(null); setViewing(id); root.scrollTo(0, 0); }} />`;
    }
    const open = list.find((s) => s.id === viewing) || null;
    const edit = (s, isNew) => { setViewing(null); setConfirmDel(false); setEditing({ s, isNew }); root.scrollTo(0, 0); };
    const duplicate = (s) => edit(Object.assign(C.clone(s), { id: C.uid("sc-"), name: short(s.name + " (copie)", 60) }), true);
    const remove = (s) => { saveAll(list.filter((x) => x.id !== s.id)); setViewing(null); setConfirmDel(false); U.toast("Schéma supprimé."); };
    const sectionOf = (s) => (sections.find((g) => g.test(s)) || { items: [s] }).items;

    return html`<div class="page wide">
      <div class="page-head">
        <div><h1 class="h-page">Schémas</h1>
          <p class="muted">${coach ? "Tes positions types : place les joueurs, dessine leurs zones de responsabilité, puis présente-les à l’équipe."
            : "Les positions et zones de responsabilité demandées par le coach."}</p></div>
        <div class="row-btns">
          ${ordered.length ? html`<button type="button" class="btn ghost" onClick=${() => setPresent({ items: ordered, start: 0 })}><${Icon} name="play" size=${18} />Tout présenter${ordered.length > 1 ? " (" + ordered.length + ")" : ""}</button>` : null}
          ${coach && list.length < MAX.schemas && html`<button type="button" class="btn primary" onClick=${() => setChoosing(true)}><${Icon} name="plus" size=${18} />Nouveau schéma</button>`}
        </div>
      </div>
      ${coach ? html`<div class="row-btns sc-io">
        ${list.length ? html`<button type="button" class="btn ghost sm" onClick=${() => exportSchemas(list)} title="Télécharger tous les schémas dans un fichier, pour les importer sur un autre serveur"><${Icon} name="down" size=${16} />Exporter</button>` : null}
        <button type="button" class="btn ghost sm" onClick=${() => fileRef.current && fileRef.current.click()} title="Ajouter les schémas d’un fichier exporté (ceux qui existent déjà sont remplacés)"><${Icon} name="up" size=${16} />Importer</button>
        <input ref=${fileRef} type="file" accept=".json,application/json" hidden onChange=${onImport} />
      </div>` : null}

      ${!list.length ? html`<section class="card empty-state">
          <h2 class="h-sec">Aucun schéma pour l’instant</h2>
          <p class="muted">${coach ? "« Nouveau schéma » place l’équipe dans la rotation de ton choix (P1 à P6), au service ou en réception du service adverse. Ajuste ensuite à ta façon, puis Dupliquer et « Miroir » pour les variantes."
            : "Le coach n’a pas encore dessiné de schéma."}</p>
        </section>`
        : sections.map((g) => html`<section class="sc-section" key=${g.k}>
            <div class="sc-section-head"><h2 class="h-sec">${g.title}</h2>
              <button type="button" class="btn ghost sm" onClick=${() => setPresent({ items: g.items, start: 0 })}><${Icon} name="play" size=${16} />Présenter${g.items.length > 1 ? " (" + g.items.length + ")" : ""}</button></div>
            <ul class="sc-grid">${g.items.map((s) => html`<li key=${s.id}>
              <button type="button" class="sc-card" onClick=${() => { setViewing(s.id); setConfirmDel(false); }}>
                <${Court} s=${s} small label=${s.name} />
                <span class="sc-card-t"><b>${s.name}</b><small>${rotLabel(s.rot)}${s.zones.length ? " · " + plural(s.zones.length, "zone", "zones") : ""}</small></span>
              </button></li>`)}</ul>
          </section>`)}

      ${choosing && html`<${Sheet} title="Nouveau schéma : partir de…" onClose=${() => setChoosing(false)} wide>
        <div class="sc-seg" role="group" aria-label="Mode du schéma">
          <button type="button" class=${cx(!advNew && "on")} aria-pressed=${!advNew} onClick=${() => setAdvNew(false)}><b>Simple</b><small>positions, zones et consignes</small></button>
          <button type="button" class=${cx(advNew && "on")} aria-pressed=${advNew} onClick=${() => setAdvNew(true)}><b>Avancé</b><small>+ déplacements, ombre du mur, priorités, attaques</small></button>
        </div>
        <p class="muted small">Placements théoriques en 5-1 (le passeur suivi d’un R4, le libéro à la place du central arrière). Au service : chacun à son poste après la permutation, avec sa case comme zone ; en avancé, une flèche part de sa place au moment du service. En réception : réception à trois, passeur caché. Le mode se change ensuite dans l’éditeur.</p>
        ${[{ title: "Notre service (5-1) : défense de base après permutation", keys: [1, 2, 3, 4, 5, 6] },
          { title: "Réception du service adverse (5-1)", keys: ["r1", "r2", "r3", "r4", "r5", "r6"] }].map((g) => html`<div class="sc-start-group" key=${g.title}>
          <span class="eyebrow">${g.title}</span>
          <ul class="sc-grid sc-starts">${g.keys.map((k) => {
            const pre = blank(k, advNew), rec = typeof k === "string" && k[0] === "r";
            const title = rec ? "P" + k.slice(1) + " · réception" : "P" + k;
            const sub = rec ? "Réception à 3, passeur caché" : "Passeur en " + k + (k >= 2 && k <= 4 ? ", devant" : ", derrière");
            return html`<li key=${k}><button type="button" class="sc-card" onClick=${() => { setChoosing(false); edit(pre, true); }}>
              <${Court} s=${pre} small label=${title} />
              <span class="sc-card-t"><b>${title}</b><small>${sub}</small></span>
            </button></li>`;
          })}</ul>
        </div>`)}
      <//>`}
      ${open && html`<${Sheet} title=${open.name} onClose=${() => setViewing(null)} wide>
        <p class="muted small">${catLabel(open.cat)} · ${rotLabel(open.rot)}</p>
        <${SchemaView} s=${open} />
        <div class="row-btns sc-actions">
          <button type="button" class="btn ghost sm" onClick=${() => { const items = sectionOf(open), k = items.findIndex((x) => x.id === open.id); setViewing(null); setPresent({ items, start: Math.max(0, k) }); }}><${Icon} name="play" size=${16} />Présenter</button>
          ${coach && html`<button type="button" class="btn ghost sm" onClick=${() => edit(open, false)}><${Icon} name="edit" size=${16} />Modifier</button>
            ${list.length < MAX.schemas && html`<button type="button" class="btn ghost sm" onClick=${() => duplicate(open)}><${Icon} name="grid" size=${16} />Dupliquer</button>`}
            ${confirmDel ? html`<button type="button" class="btn danger sm" onClick=${() => remove(open)}><${Icon} name="trash" size=${16} />Confirmer la suppression</button>`
              : html`<button type="button" class="btn ghost sm" onClick=${() => setConfirmDel(true)}><${Icon} name="trash" size=${16} />Supprimer</button>`}`}
        </div>
      <//>`}
      ${present && present.items.length ? html`<${Present} list=${present.items} start=${present.start} onClose=${() => setPresent(null)} />` : null}
    </div>`;
  }

  root.StatorSchemas = { SchemasPage, Court, SchemaView };
})(window);
