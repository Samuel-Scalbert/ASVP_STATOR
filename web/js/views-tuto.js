/* ASVP Stator — tuto : chaque stat, comment la compter et comment elle est calculée. */
(function (root) {
  "use strict";
  const { html, useState, useEffect } = root.htmPreact;
  const C = root.StatorCore;
  const { store, q } = root.StatorStore;
  /* Le tuto suit l’équipe servie : 6x6 ou 4x4, au masculin ou au féminin, avec ou sans championnat FFVolley. */
  const J = C.g("joueur", "joueuse"), JS = C.g("joueurs", "joueuses"), SIX = C.TEAM.format !== 4, LEAGUE = C.TEAM.league;
  const U = root.StatorUI;
  const { Icon, Tile, LevelLegend, cx, pct, signed } = U;

  /* Fiche d'exemple suivie tout au long du tuto (chiffres fictifs, par résultat). */
  const EXEMPLE = {
    service: { decisif: 2, incisif: 5, cadeau: 3, erreur: 2 },
    bloc: { decisif: 1, present: 8, absent: 3 },
    reception: { reussie: 9, correcte: 4, erreur: 2 },
    passe: { reussie: 14, moyenne: 5, erreur: 1 },
    attaque: { decisive: 6, incisive: 4, cadeau: 2, erreur: 3 },
  };
  const ex = (sk, o) => (EXEMPLE[sk] && EXEMPLE[sk][o]) || 0;
  const exRate = (s) => {
    const total = Object.keys(s.outcomes).reduce((t, o) => t + ex(s.key, o), 0);
    const ok = s.success.reduce((t, o) => t + ex(s.key, o), 0);
    return { total, ok, rate: total ? ok / total : null };
  };
  /* Les résultats qui comptent un point (+1) ou une faute (−1), d'après le référentiel. */
  const scoring = (sign) => {
    const out = [];
    C.SKILLS.forEach((s) => Object.keys(s.outcomes).forEach((o) => {
      const pt = s.outcomes[o].pt;
      if ((sign > 0 && pt > 0) || (sign < 0 && pt < 0)) out.push({ s, o, label: s.label + " (" + s.outcomes[o].label.toLowerCase() + ")", n: ex(s.key, o) });
    }));
    return out;
  };

  const SECTIONS = [
    ["principe", "Le principe"],
    ["saisie", "Saisir une fiche"],
    ["gestes", "Les gestes et leurs résultats"],
    ["calculs", "Comment les chiffres sont calculés"],
    ["ecrans", "Lire les écrans"],
    ["excel", "Où retrouver l’Excel"],
    ["coach", "Ajouter sa fiche à l’Excel du coach"],
    ["faq", "Questions fréquentes"],
  ];
  const goTo = (id) => {
    const el = document.getElementById("tuto-" + id);
    if (el) el.scrollIntoView({ behavior: root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
  };

  function Formula({ label, expr, example }) {
    return html`<div class="formula">
      <div class="f-label">${label}</div>
      <div class="f-expr">${expr}</div>
      ${example && html`<div class="f-ex"><span class="f-ex-k">Exemple</span><span>${example}</span></div>`}
    </div>`;
  }

  /* Zone d'essai : les cases du service, sans rien enregistrer. */
  function TryPad() {
    const s = C.SKILL.service;
    const [counts, setCounts] = useState({});
    if (!s) return null;
    const set = { service: counts };
    const r = C.sumSkill([set], "service");
    const sl = C.scoreLine([set]);
    const bump = (k, d) => setCounts((c) => {
      const v = Math.max(0, (c[k] || 0) + d);
      const next = Object.assign({}, c);
      if (v) next[k] = v; else delete next[k];
      return next;
    });
    const succ = s.success.map((o) => s.outcomes[o].label.toLowerCase()).join(" + ");
    return html`<div class="try">
      <div class="try-head"><b>Essaie ici</b><span class="muted small">Ces cases ne comptent pour personne.</span>
        <button class="btn ghost sm" onClick=${() => setCounts({})} disabled=${!r.total}>Remettre à zéro</button></div>
      <div class=${"pad c" + s.fields.length}>
        ${s.fields.map((f) => html`<${Tile} key=${f.k} f=${f} n=${C.setVal(set, "service", f.k)} onTap=${() => bump(f.k, 1)} onMinus=${() => bump(f.k, -1)} aria=${"Essai service " + f.label.toLowerCase()} />`)}
      </div>
      <div class="try-calc" aria-live="polite">
        ${r.total
          ? html`<span>Taux de transformation = ${succ} ÷ total = <b>${r.ok} ÷ ${r.total} = ${pct(r.rate)}</b></span>
              <span>Points marqués : <b>${sl.P}</b> · Fautes : <b>${sl.F}</b> · Différence : <b>${signed(sl.diff)}</b></span>`
          : html`<span class="muted">Touche une case : le calcul s’affiche ici.</span>`}
      </div>
    </div>`;
  }

  /* Schéma de l’onglet d’un joueur : les deux blocs à copier (stats E3:I30, bilans M32:M41). */
  function SheetMap() {
    const cols = [["B", 22, 40], ["C", 62, 30], ["D", 92, 20], ["E", 112, 22], ["F", 134, 22], ["G", 156, 22], ["H", 178, 22], ["I", 200, 22],
      ["J", 222, 10], ["K", 232, 30], ["L", 262, 20], ["M", 282, 74]];
    const y = (row) => 18 + (row - 2) * 4.4;
    return html`<figure class="sheet-map">
      <svg viewBox="0 0 360 206" role="img" aria-label="Onglet du joueur : le bloc des stats va de E3 à I30, le bloc des bilans de M32 à M41">
        <rect x="22" y="18" width="334" height=${y(42) - 18} class="sm-sheet" />
        ${cols.map(([c, x, w]) => html`<g key=${c}><rect x=${x} y="4" width=${w} height="14" class="sm-head" /><text x=${x + w / 2} y="14" text-anchor="middle" class="sm-t">${c}</text></g>`)}
        <rect x="22" y=${y(3)} width="90" height=${y(42) - y(3)} class="sm-lbl" />
        <rect x="232" y=${y(3)} width="50" height=${y(31) - y(3)} class="sm-lbl" />
        <rect x="112" y=${y(3)} width="110" height=${y(31) - y(3)} class="sm-a" />
        <text x="167" y=${y(15)} text-anchor="middle" class="sm-big">1. Stats</text>
        <text x="167" y=${y(19)} text-anchor="middle" class="sm-t">E3 → I30</text>
        <rect x="282" y=${y(32)} width="74" height=${y(42) - y(32)} class="sm-b" />
        <text x="319" y=${y(36)} text-anchor="middle" class="sm-big">2. Bilans</text>
        <text x="319" y=${y(39.5)} text-anchor="middle" class="sm-t">M32 → M41</text>
        <rect x="112" y=${y(32)} width="110" height=${y(42) - y(32)} class="sm-calc" />
        <text x="167" y=${y(37.5)} text-anchor="middle" class="sm-t">totaux (formules)</text>
        <text x="67" y=${y(22)} text-anchor="middle" class="sm-t">libellés</text>
        <text x="257" y=${y(17)} text-anchor="middle" class="sm-t">légende</text>
        ${[[3, "3"], [30, "30"], [32, "32"], [41, "41"]].map(([r, t]) => html`<text key=${t} x="18" y=${y(r) + 3.5} text-anchor="end" class="sm-t">${t}</text>`)}
      </svg>
      <figcaption class="muted small">L’onglet d’${C.g("un joueur", "une joueuse")}, identique dans la fiche téléchargée et dans l’Excel du coach. Seuls les deux blocs colorés sont à copier.</figcaption>
    </figure>`;
  }

  function Tuto({ anchor }) {
    useEffect(() => { if (anchor) { const t = setTimeout(() => goTo(anchor), 80); return () => clearTimeout(t); } return undefined; }, [anchor]);
    const plus = scoring(1), minus = scoring(-1);
    const P = plus.reduce((t, x) => t + x.n, 0), F = minus.reduce((t, x) => t + x.n, 0);
    const srv = { rel: ex("service", "incisif"), att: ex("service", "cadeau") };
    const atk = { rel: ex("attaque", "incisive"), att: ex("attaque", "cadeau") };
    return html`<div class="page wide tuto">
      <div class="tuto-head">
        <span class="eyebrow">Tuto</span>
        <h1 class="h-page">Comprendre les stats</h1>
        <p class="lead">Ce qu’on compte pendant un match, comment le saisir, et comment chaque chiffre de l’app est calculé. Les exemples suivent la même fiche fictive d’${C.g("un joueur", "une joueuse")}, du début à la fin.</p>
      </div>
      <div class="tuto-layout">
        <nav class="toc" aria-label="Sommaire du tuto">
          <span class="toc-t">Sommaire</span>
          ${SECTIONS.map(([id, t], i) => html`<button key=${id} class="toc-link" onClick=${() => goTo(id)}><span class="toc-n">${i + 1}</span>${t}</button>`)}
        </nav>
        <div class="tuto-body">

          <section class="card" id="tuto-principe">
            <h2 class="h-sec"><span class="sec-n">1</span>Le principe</h2>
            <p>Après chaque match, on remplit une <b>fiche par ${J}</b> : ${C.g("ce qu’il a fait", "ce qu’elle a fait")} à chaque geste (service, bloc, réception, passe, attaque), <b>set par set</b>, puis un court bilan. L’app additionne et calcule tout le reste : points marqués, fautes, taux de transformation, tableaux de l’équipe et de la saison.</p>
            <ol class="howto">
              <li><b>Ouvre le match</b> (onglet Matchs), puis « Saisir les stats ». S’il n’existe pas encore, crée-le dans l’onglet « Nouveau match ».</li>
              <li><b>Compte les actions</b> de chaque ${J}, set par set : une touche = une action.</li>
              <li><b>Écris le bilan</b> : les + et les − pour soi, puis pour l’équipe.</li>
            </ol>
          </section>

          <section class="card" id="tuto-saisie">
            <h2 class="h-sec"><span class="sec-n">2</span>Saisir une fiche</h2>
            <ul class="bullets">
              <li><b>${C.g("Le joueur", "La joueuse")}</b> se choisit en haut de l’écran. « ${C.g("Joueur suivant", "Joueuse suivante")} », à la fin du bilan, enchaîne les fiches : une seule personne peut saisir toute l’équipe.</li>
              <li><b>Les sets</b> sont des onglets. Un set sans aucune stat apparaît <span class="pill-demo">grisé</span> : ${C.g("le joueur n’était pas", "la joueuse n’était pas")} sur le terrain. Il reste cliquable en cas d’oubli.</li>
              <li><b>Toucher une case</b> ajoute 1. Le <b>−</b> dans son coin retire 1. « Annuler », en bas, efface la dernière touche.</li>
              <li><b>La vidéo YouTube</b> du match, si son lien est renseigné, s’ouvre dans un nouvel onglet avec le bouton « Vidéo » en haut de la fiche.</li>
              <li><b>Tout s’enregistre seul</b>, à chaque touche. Il n’y a rien à envoyer.</li>
            </ul>
            <${TryPad} />
          </section>

          <section class="card" id="tuto-gestes">
            <h2 class="h-sec"><span class="sec-n">3</span>Les gestes et leurs résultats</h2>
            <p>Chaque geste a 3 ou 4 résultats, classés du meilleur au pire. La couleur d’un résultat est la même partout dans l’app :</p>
            <${LevelLegend} />
            <p class="muted small">Le badge <span class="tile-pt inline plus">+1 pt</span> signale un résultat qui compte comme point marqué, le badge <span class="tile-pt inline minus">−1 pt</span> un résultat qui compte comme faute.</p>
            <div class="guide-skills">
              ${C.SKILLS.map((s) => html`<div class="guide-skill" key=${s.key}>
                <h3>${s.long}</h3>
                <p class="muted"><b>On compte :</b> ${s.scope}</p>
                <ul class="defs">${Object.keys(s.outcomes).map((o) => { const oc = s.outcomes[o]; return html`<li key=${o} class=${"def l" + oc.lvl}>
                  <div class="def-h"><b>${oc.label}</b>${oc.pt ? html`<span class=${cx("tile-pt inline", oc.pt > 0 ? "plus" : "minus")}>${oc.pt > 0 ? "+1 pt" : "−1 pt"}</span>` : null}</div><p>${oc.def}</p></li>`; })}</ul>
              </div>`)}
            </div>
            <div class="help-court"><p><b>Passes et attaques par poste.</b> Pour ces deux gestes, on note aussi le poste : celui que sert la passe (4, 3, 2, ou 6 et 1 pour une attaque de l’arrière), ou celui d’où part l’attaque. Vu de l’arrière du terrain, le poste 4 est à gauche au filet, le 3 au centre, le 2 à droite ; au fond, le 6 au centre et le 1 à droite.</p><${U.Court} /></div>
          </section>

          <section class="card" id="tuto-calculs">
            <h2 class="h-sec"><span class="sec-n">4</span>Comment les chiffres sont calculés</h2>
            <div class="example-sheet">
              <span class="f-ex-k">Fiche d’exemple (${C.g("un joueur", "une joueuse")}, un match)</span>
              <ul>${C.SKILLS.map((s) => html`<li key=${s.key}><b>${s.label}</b> : ${Object.keys(s.outcomes).map((o) => s.outcomes[o].label.toLowerCase() + " " + ex(s.key, o)).join(" · ")}</li>`)}</ul>
            </div>

            <h3 class="h-calc">Points marqués, fautes, différence</h3>
            <${Formula} label="Points marqués" expr=${plus.map((x) => x.label).join(" + ")}
              example=${plus.map((x) => x.label + " : " + x.n).join(" · ") + " → " + P + " points marqués"} />
            <${Formula} label="Fautes (points perdus)" expr=${minus.map((x) => x.label).join(" + ")}
              example=${minus.map((x) => x.label + " : " + x.n).join(" · ") + " → " + F + " fautes"} />
            <${Formula} label="Différence" expr="Points marqués − fautes"
              example=${P + " − " + F + " = " + signed(P - F) + " : positive, " + C.g("le joueur", "la joueuse") + " rapporte plus de points qu’" + C.g("il", "elle") + " n’en donne."} />

            <h3 class="h-calc">Taux de transformation</h3>
            <p>Pour chaque geste : la part des gestes réussis sur tous les gestes tentés.</p>
            <div class="tbl-wrap"><table class="tbl map">
              <thead><tr><th scope="col" class="left">Geste</th><th scope="col" class="left">Calcul</th><th scope="col" class="left">Exemple</th></tr></thead>
              <tbody>${C.SKILLS.map((s) => { const r = exRate(s); return html`<tr key=${s.key}>
                <th scope="row" class="left">${s.label}</th><td class="left">${s.rateText}</td>
                <td class="left">${r.total ? r.ok + " " + U.agree(s.rateName, r.ok) + " ÷ " + r.total + " = " + pct(r.rate) : "—"}</td></tr>`; })}</tbody>
            </table></div>
            <${Formula} label="Sur un match ou une saison" expr="Total des gestes réussis ÷ total des gestes, tous sets confondus"
              example="Réception : set 1 → 1 réussie sur 1 (100 %), set 2 → 6 sur 12 (50 %). Sur le match : 7 ÷ 13 = 54 %. La moyenne des deux sets donnerait 75 %, comme si une seule réception pesait autant que douze." />
            <p class="muted small">Pour les passes (postes 4, 3, 2, 6 et 1) et les attaques (postes 4, 3 et 2), chaque poste est compté séparément mais tous sont additionnés dans le taux. Les passes en 6 et 1 n’ont pas de ligne dans l’Excel du coach : elles restent dans l’app.</p>

            <h3 class="h-calc">Score et stats</h3>
            <${Formula} label="Points venus des fautes adverses (ou non saisis)" expr=${"Score " + (C.TEAM.key === "asvp" ? "de l’ASVP" : "de l’équipe") + " dans le set − points marqués saisis"}
              example="Set gagné 25–20, l’équipe a saisi 15 points marqués : 25 − 15 = 10 points venus des fautes de l’adversaire, ou d’actions oubliées." />
            <${Formula} label="Points gagnés par l’adversaire sur ses actions (ou non saisis)" expr="Score de l’adversaire dans le set − fautes saisies"
              example="20 points adverses, l’équipe a saisi 6 fautes : 20 − 6 = 14 points marqués par l’adversaire lui-même (attaques, aces, contres) ou non saisis." />

            <h3 class="h-calc">Ce qu’on laisse à l’adversaire</h3>
            <p>Quand notre service ou notre attaque passe sans marquer, l’adversaire est soit réduit à une simple relance (résultat « incisif »), soit capable d’attaquer (résultat « cadeau »).</p>
            <${Formula} label="Part qui lui laisse une attaque" expr="Cadeaux ÷ (incisifs + cadeaux)"
              example=${"Après nos services : " + srv.att + " ÷ (" + srv.rel + " + " + srv.att + ") = " + pct(srv.att / (srv.rel + srv.att)) + ". Après nos attaques : " + atk.att + " ÷ (" + atk.rel + " + " + atk.att + ") = " + pct(atk.att / (atk.rel + atk.att)) + "."} />

            <h3 class="h-calc">Équipe et saison</h3>
            <ul class="bullets">
              <li><b>Totaux d’équipe</b> : la somme des fiches de ${C.g("tous les joueurs", "toutes les joueuses")}, set par set et sur le match.</li>
              <li><b>Saisies</b> : « 5 sur 14 » = ${JS} ayant au moins une action ou un bilan, sur l’effectif.</li>
              <li><b>Saison</b> : les totaux additionnent tous les matchs saisis ; les taux sont recalculés sur l’ensemble des gestes de la saison, de la même façon que sur un match.</li>
            </ul>
          </section>

          <section class="card" id="tuto-ecrans">
            <h2 class="h-sec"><span class="sec-n">5</span>Lire les écrans</h2>
            <dl class="calc">
              <dt>Matchs</dt><dd>Tous les matchs joués, du plus récent au plus ancien (le dernier en grand) : score, sets, où en est ta fiche et une barre des fiches remplies. Un match complet s’affiche en vert. « Saisir mes stats » ouvre directement ta fiche de ce match.</dd>
              <dt>Calendrier</dt><dd>À droite de l’accueil (sous le dernier match sur téléphone). En bleu les matchs joués, en orange les matchs à venir. ${LEAGUE ? "Les matchs du championnat y sont tout seuls, avec l’heure et la salle (repris du site de la FFVolley) : un clic ouvre la fiche de l’adversaire. Pour un autre match (amical…), « Ajouter un autre match » ou un clic sur un jour libre." : "Pour ajouter un match à venir, « Ajouter un autre match » ou un clic sur un jour libre."}</dd>
              <dt>Match à venir</dt><dd>Un clic sur un match du calendrier ouvre sa page : quand (match et échauffement, une heure avant), ${LEAGUE ? "où (salle, adresse, itinéraire), maillots, l’adversaire et son classement" : "où (à domicile ou à l’extérieur)"}, les ${C.g("joueurs convoqués", "joueuses convoquées")}, et la préparation du coach : consignes et compo.</dd>
              <dt>Compo du coach</dt><dd>Sur la page d’un match, « Faire la compo » : ${SIX
                ? "le coach place les six joueurs sur le terrain (trois au filet, trois à l’arrière ; les listes sont rangées par poste) et le libéro à côté. Chaque case prend la couleur du poste : passeur bleu, pointu orange, R4 vert, central violet, libéro jaune. Sous chaque joueur, « + binôme » lui associe un remplaçant au profil proche ; il ajoute aussi un commentaire."
                : "le coach place les quatre " + JS + " sur le terrain (en losange : pointe avant au filet au poste 3, ailes aux postes 4 et 2, pointe arrière au poste 1 ; les listes sont rangées par poste), sans libéro. Chaque case prend la couleur du poste : " + C.ROLES.map((r) => r.label.toLowerCase()).join(", ") + ". Sous chaque " + J + ", « + binôme » lui associe " + C.g("un remplaçant", "une remplaçante") + " au profil proche ; il ajoute aussi un commentaire."} Une compo est fixe, sans rotation. Jusqu’à quatre compos par match, par exemple une par set. « Partir d’une compo type » reprend une compo enregistrée dans l’onglet Équipe.</dd>
              <dt>Consignes du coach</dt><dd>En tête de la page du match, « Écrire les consignes » : une consigne par ligne avec sa priorité, rouge (essentiel), orange (important) ou vert (bon à savoir). Elles s’affichent encadrées, du rouge au vert. Elles sont regroupées dans un bloc qu’on touche pour le dérouler. Une consigne peut aussi être sans priorité, et viser un ou plusieurs postes (« Tous » par défaut) : chacun peut alors filtrer, « Pour moi » ou par poste, en gardant les consignes pour tous. Avant le match, elles sont en tête de sa page ; ensuite, avec la compo, elles restent pour toujours dans l’onglet « Avant-match » de la page du match.</dd>
              ${LEAGUE && html`<dt>Classement</dt><dd>Le classement de la poule, recalculé à partir des scores officiels (3 points pour 3-0 ou 3-1, 2 pour 3-2, 1 pour 2-3 ; à égalité : victoires, puis ratio des sets, puis ratio des points), les journées avec leurs résultats et le classement final de la saison dernière. Un clic sur une équipe ouvre sa fiche : son bilan, ses résultats set par set, les adversaires que nous avons en commun, et pour nos prochains matchs contre elle la salle avec son adresse, l’itinéraire et la couleur des maillots.</dd>`}
              <dt>Nouveau match</dt><dd>Choisir « Match départemental » (à domicile ou à l’extérieur) ou « Match amical », remplir l’adversaire, la date et la vidéo (lien YouTube, ou fichier enregistré sur Discord), puis cocher les ${JS} du match : seuls eux comptent dans le suivi des saisies. Sans vidéo, l’option « score seulement » enregistre juste le score et marque le match NO VIDEO / NO DATA.</dd>
              <dt>Marquer terminé</dt><dd>Quand toutes les fiches d’un match sont remplies, la barre passe à 100 % et le match est « complet ». Si des ${JS} ne saisiront pas, le bouton « Marquer terminé » (page du match) arrête le suivi. L’écart restant avec le score devient des « points non notés » : moments sans vidéo, ou fautes de l’adversaire que la fiche ne note pas. Ils ne sont pas comptabilisés dans les stats. « Rouvrir la saisie » permet de corriger une fiche.</dd>
              <dt>Match › Synthèse</dt><dd>Qui a rempli sa fiche, les points et fautes de l’équipe, les taux par geste, d’où viennent les points de chaque set, et ce qu’on laisse à l’adversaire.</dd>
              <dt>Match › ${C.g("Joueurs", "Joueuses")}</dt><dd>Le classement des ${JS} (points, fautes, différence) et leurs taux, pour le match entier ou un set. Plus bas, « Détail set par set » montre un tableau ${JS} × sets, comme les feuilles STATS de l’Excel.</dd>
              <dt>Match › Bilans</dt><dd>Tous les bilans collectifs (les + et les −) regroupés, puis les bilans perso de chaque ${J}.</dd>
              <dt>Saison</dt><dd>Victoires, sets, courbe des taux match par match (pour l’équipe ou ${C.g("un joueur", "une joueuse")}) et totaux de chaque ${J}.</dd>
              <dt>Bouton « Excel »</dt><dd>Sur un match : le fichier au format habituel (BILAN, STATS Points, STATS Taux de transformation, une feuille par ${J}). Sur la saison : un récapitulatif de tous les matchs.</dd>
            </dl>
          </section>

          <section class="card" id="tuto-excel">
            <h2 class="h-sec"><span class="sec-n">6</span>Où retrouver l’Excel</h2>
            <p class="muted small">Tout ce que l’ancien fichier demandait ou calculait est repris.</p>
            <div class="tbl-wrap"><table class="tbl map">
              <thead><tr><th scope="col" class="left">Dans l’Excel</th><th scope="col" class="left">Dans l’app</th></tr></thead>
              <tbody>
                <tr><th scope="row" class="left">Feuille de chaque ${J} (cases à remplir)</th><td class="left">Saisir les stats : une case par ligne de l’Excel, set par set</td></tr>
                <tr><th scope="row" class="left">Taux de transformation, points marqués, erreurs</th><td class="left">Calculés seuls : en haut de chaque geste et dans le bilan de la fiche</td></tr>
                <tr><th scope="row" class="left">Bilan perso et collectif (+ / −)</th><td class="left">Onglet Bilan de la fiche ; tous les bilans dans Match › Bilans</td></tr>
                <tr><th scope="row" class="left">Feuille BILAN</th><td class="left">Match › Bilans</td></tr>
                <tr><th scope="row" class="left">STATS Points (par ${J} et par set, différence)</th><td class="left">Match › ${C.g("Joueurs", "Joueuses")} › Détail set par set</td></tr>
                <tr><th scope="row" class="left">STATS Taux de transformation</th><td class="left">Match › ${C.g("Joueurs", "Joueuses")} › Détail set par set (choisir « Taux … »)</td></tr>
                <tr><th scope="row" class="left">Vérification avec score final</th><td class="left">Match › Synthèse › D’où viennent les points</td></tr>
                <tr><th scope="row" class="left">Statistique équipe adverse</th><td class="left">Match › Synthèse › Ce qu’on laisse à l’adversaire</td></tr>
                <tr><th scope="row" class="left">Légende</th><td class="left">« Comment compter » sur chaque geste, et ce tuto</td></tr>
              </tbody>
            </table></div>
            <p class="muted small">Deux calculs diffèrent volontairement de l’ancien fichier : les totaux d’équipe comptent ${C.g("tous les joueurs", "toutes les joueuses")} (l’Excel en oubliait certains), et le taux d’un match est calculé sur tous les gestes plutôt qu’en moyenne des sets.</p>
          </section>

          <section class="card" id="tuto-coach">
            <h2 class="h-sec"><span class="sec-n">7</span>Ajouter sa fiche à l’Excel du coach</h2>
            <p>Tant que le coach garde son fichier, chaque ${J} peut y recopier sa fiche de l’app en <b>deux copier-coller</b>. La fiche téléchargée reprend exactement l’onglet ${C.g("du joueur", "de la joueuse")} chez le coach : mêmes lignes, mêmes colonnes, mêmes formules. Il suffit de coller au même endroit.</p>
            <${SheetMap} />
            <ol class="howto steps-coach">
              <li><b>Télécharge la fiche.</b> À la fin de la saisie, onglet <i>Bilan</i> › « Télécharger la fiche Excel ». Le coach peut aussi la télécharger depuis <i>Match › ${C.g("Joueurs", "Joueuses")}</i>, en touchant le nom ${C.g("du joueur", "de la joueuse")}. Le fichier s’appelle par exemple « ${q.us()} - Adversaire - Prénom.xlsx ».</li>
              <li><b>Ouvre les deux fichiers</b> : la fiche téléchargée et l’Excel du coach, sur Excel ou sur Google Sheets.</li>
              <li><b>Copie les stats.</b> Dans la fiche, sélectionne les cases <code>E3</code> à <code>I30</code>. Le plus simple : tape <code>E3:I30</code> dans la zone Nom (en haut à gauche, à côté de la barre de formule), puis Entrée. Copie avec Ctrl+C (Cmd+C sur Mac).</li>
              <li><b>Colle chez le coach, sans la mise en forme.</b> Ouvre l’onglet à ton nom, clique sur la case <code>E3</code>, puis :
                <div class="paste-ways">
                  <div class="paste-box"><b>Excel</b><span>Clic droit › Collage spécial… › coche « Formules » › OK.</span></div>
                  <div class="paste-box"><b>Google Sheets</b><span>Clic droit › Collage spécial › « Formule uniquement ».</span></div>
                </div>
              </li>
              <li><b>Fais pareil pour les bilans.</b> Copie <code>M32:M41</code> dans la fiche, puis colle de la même façon sur la case <code>M32</code> de ton onglet.</li>
              <li><b>Vérifie.</b> Dans les onglets <i>BILAN</i> et <i>STATS</i> du coach, ta ligne se remplit toute seule : ses formules lisent ton onglet.</li>
            </ol>
            <div class="warn-box">
              <b>À éviter</b>
              <ul class="bullets">
                <li><b>Un Ctrl+V simple</b> : il remplacerait les couleurs et les bordures du fichier du coach. Utilise toujours le collage spécial.</li>
                <li><b>Coller ailleurs qu’en E3 et M32</b> : les chiffres seraient décalés d’une ligne ou d’un set.</li>
                <li><b>Renommer ou supprimer ton onglet</b> chez le coach : les feuilles BILAN et STATS le retrouvent par son nom.</li>
              </ul>
            </div>
            <p class="muted small">Sur Google Sheets, le plus simple est d’ouvrir aussi la fiche téléchargée dans Google Sheets (Fichier › Importer), puis de copier-coller d’un onglet du navigateur à l’autre. Le mode d’emploi est aussi rappelé dans la fiche elle-même (onglet « Mode d’emploi »). Enfin, le coach peut se passer de ces copier-coller : le bouton « Excel » de la page du match produit en un clic le fichier complet de l’équipe.</p>
          </section>

          <section class="card" id="tuto-faq">
            <h2 class="h-sec"><span class="sec-n">8</span>Questions fréquentes</h2>
            <dl class="faq">
              <dt>À quoi sert la pastille « Feuille de match » ?</dt><dd>Elle apparaît sur les matchs du championnat dont la feuille de match a été lue sur le site FFVolley (chaque matin, après le match). Un clic l’ouvre : effectifs des deux équipes avec numéros, noms, licences et libéros, encadrement, service en premier et horaires de chaque set, temps morts et remplacements s’ils sont notés, et un lien vers la feuille officielle. Si les dispos SportEasy ont déjà rempli ${C.g("les joueurs", "les joueuses")} du match, la feuille n’y touche pas ; sinon, les ${JS} de notre équipe inscrits sur la feuille deviennent ${C.g("les joueurs", "les joueuses")} du match. Un nom non reconnu est signalé : ajoute-le dans l’onglet Équipe, puis « Reprendre les joueurs de la feuille ».</dd>
              <dt>D’où viennent les « Réponses SportEasy » ?</dt><dd>Toutes les 3 heures, l’app lit sur SportEasy les réponses aux convocations des matchs des 30 prochains jours : dispos, sans réponse, absents, non convoqués. Avant le match, les dispos deviennent ${C.g("les joueurs", "les joueuses")} du match (ceux qui ont une fiche à remplir) ; si les réponses changent, la liste suit. Rien n’est repris après le match, ni les compos de SportEasy. Chaque ${C.g("joueur", "joueuse")} de l’effectif est relié à son compte SportEasy dans l’onglet Équipe (liste à droite du nom), une fois pour la saison. Si SportEasy n’a pas la même date ou heure que l’app, la page du match montre les deux et demande laquelle garder. Dès les premières réponses, le match est préparé tout seul dans l’app (plus besoin de « Préparer ce match ») ; un match supprimé à la main n’est pas recréé.</dd>
              <dt>Où mettre les équipes de l’entraînement ?</dt><dd>Dans l’onglet Équipe, « Compos d’entraînement » : elles restent à part des matchs. Ce qui est mis dans la compo d’un match est lu par l’équipe comme la compo de ce match. Dans une compo de match, ${C.g("un joueur qui n’est pas convoqué apparaît barré", "une joueuse qui n’est pas convoquée apparaît barrée")}, avec un avertissement ; une compo type appliquée à un match ne reprend que ${C.g("les joueurs", "les joueuses")} du match.</dd>
              <dt>Le coach annonce un autre horaire ou une autre salle.</dt><dd>Sur la page du match (ou dans la fiche de l’adversaire, onglet Classement), bouton « Horaire ou salle changés ? Corriger » : date, heure du match, rendez-vous, salle avec son adresse et un message pour l’équipe. La correction reste en place à chaque actualisation du championnat, avec un rappel de ce qu’indique encore le site FFVolley ; elle s’efface toute seule quand le site affiche la même chose.</dd>
              <dt>On n’a pas la vidéo d’un match.</dt><dd>À la création (ou avec « Modifier »), coche « Pas de vidéo : score seulement » et renseigne le score. Le match est marqué NO VIDEO / NO DATA : il compte dans les victoires et les sets de la saison, sans fiches à remplir. Si la vidéo arrive plus tard, décoche l’option.</dd>
              <dt>${C.g("Certains joueurs", "Certaines joueuses")} remplissent encore l’Excel du coach.</dt><dd>Sur la page du match, « Compléter avec l’Excel » lit la feuille de match : les fiches présentes seulement dans l’Excel sont ajoutées, celles saisies dans l’app sont conservées. Si ${C.g("un joueur", "une joueuse")} a une fiche dans les deux et que les chiffres diffèrent, rien n’est écrasé : il voit un message ATTENTION dans sa fiche et choisit « Prendre la version de l’Excel » ou « Garder ma saisie ». Tant que ce n’est pas tranché, l’accueil et la page du match l’indiquent en rouge.</dd>
              <dt>Il manque des points par rapport au score final.</dt><dd>Ce n’est pas grave : ce sont des moments sans vidéo, ou des fautes de l’adversaire que la fiche ne note pas. Une fois le match marqué terminé, l’app les affiche comme « points non notés » et ne les comptabilise pas.</dd>
              <dt>Je n’ai pas joué ce match.</dt><dd>Sur la page du match, « Modifier », puis décoche ton nom dans « ${C.g("Joueurs du match", "Joueuses du match")} » : l’app ne te demande plus ta fiche. Si une fiche existait déjà à ton nom, elle est mise de côté et ne compte plus ; recoche ton nom pour la retrouver.</dd>
              <dt>${C.g("Un joueur", "Une joueuse")} n’a pas joué un set.</dt><dd>On laisse le set vide : il apparaît grisé, et seuls les gestes saisis comptent.</dd>
              <dt>J’ai touché la mauvaise case.</dt><dd>Le − dans le coin de la case retire 1 ; « Annuler » en bas efface la dernière touche.</dd>
              <dt>Comment aller plus vite ?</dt><dd>Renseigne le lien YouTube du match (bouton « Modifier » du match) : le bouton « Vidéo » de la fiche l’ouvre dans un nouvel onglet, à mettre à côté des cases. Avec « ${C.g("Joueur suivant", "Joueuse suivante")} », une seule personne saisit toute l’équipe en revoyant le match.</dd>
              <dt>${C.g("Un joueur ne sait pas s’il doit", "Une joueuse ne sait pas si elle doit")} compter une action.</dt><dd>« Comment compter », à côté de chaque geste, donne la définition de chaque résultat.</dd>
              <dt>Une compo type, c’est quoi ?</dt><dd>Une compo enregistrée une fois pour toutes dans l’onglet Équipe (${SIX ? "six de départ, libéro" : "quatre de départ"}, binômes, commentaire). Dans la compo d’un match, « Partir d’une compo type » la recopie ; « Garder cette compo comme compo type » fait l’inverse.</dd>
              <dt>C’est quoi les binômes ?</dt><dd>${C.g("Deux joueurs aux profils proches", "Deux joueuses aux profils proches")} : dans une compo (ou une compo type), le coach associe ${C.g("à un joueur du terrain son remplaçant naturel", "à une joueuse du terrain sa remplaçante naturelle")}, avec « + binôme » dans sa case. Le binôme s’affiche sur le terrain, ${C.g("chez les remplaçants", "chez les remplaçantes")} et dans la liste des convoqués.</dd>
              ${LEAGUE && html`<dt>Comment le classement se met-il à jour ?</dt><dd>Tout seul, chaque matin : GitHub lit la poule sur le site de la FFVolley et l’envoie à l’app. Pour l’avoir tout de suite après un match : sur GitHub, onglet Actions, « Championnat FFVolley », « Run workflow ». Le serveur de l’app ne peut pas lire ce site lui-même (offre gratuite de l’hébergeur).</dd>
              <dt>Le match du championnat est passé mais il n’est pas dans la liste.</dt><dd>Ouvre-le depuis le calendrier ou le Classement (fiche de l’adversaire) : « Créer ce match dans l’app pour la saisie » le crée avec la date, l’heure et le score officiel.</dd>`}
              <dt>Installer l’app sur son téléphone.</dt><dd>Ouvre le lien de l’app, puis : sur Samsung Internet, menu ≡ › « Ajouter la page à » › « Écran d’accueil » ; sur Chrome (Android), menu ⋮ › « Ajouter à l’écran d’accueil » ou « Installer l’application » ; sur iPhone (Safari), bouton Partager › « Sur l’écran d’accueil ». L’app apparaît avec le blason de l’équipe et s’ouvre en plein écran. Un appui long sur l’icône (Android) propose « Classement » et « Nouveau match ».</dd>
              <dt>Où vont les données ?</dt><dd>${store.mode === "local" ? "Sur cet appareil uniquement (mode hors ligne). Exporte l’Excel pour les transmettre." : "Dans la base de l’équipe : tout le monde voit la même chose, sans fichier à s’échanger."}</dd>
              <dt>Le coach veut toujours son fichier Excel.</dt><dd>Bouton « Excel » sur la page du match : il produit le fichier au format habituel. Ou chaque ${J} colle sa fiche dans le fichier du coach (partie 7).</dd>
            </dl>
          </section>
        </div>
      </div>
    </div>`;
  }

  root.StatorTuto = { Tuto };
})(window);
