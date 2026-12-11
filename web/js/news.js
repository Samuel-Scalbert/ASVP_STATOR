/* ASVP Stator — Nouveautés : ce que chaque version apporte, et une pastille tant qu’on ne les a pas lues.
   Pour une nouvelle version : ajouter une entrée en tête de NEWS (même numéro que le fichier VERSION). */
(function (root) {
  "use strict";
  const { html, useEffect, useState } = root.htmPreact;
  const C = root.StatorCore;
  const { lsGet, lsSet } = root.StatorStore;
  const U = root.StatorUI;
  const { Icon, cx } = U;
  const SIX = C.TEAM.format !== 4;
  const J = C.g("joueur", "joueuse");

  /* Du plus récent au plus ancien. six : seulement pour le 6x6 (onglet Schémas). Textes pour toute l’équipe,
     sans jargon technique. shot : capture d’écran d’une grosse mise à jour, en double résolution (affichée à moitié), dans img/news/ (WebP de 60 Ko au plus,
     peu de stockage sur le serveur : voir le test), avec shotAlt pour la décrire. Données fictives : le dépôt est public. */
  const NEWS = [
    { v: "1.29.0", date: "2026-12-11", time: "10:08", six: true, title: "Schémas modifiables par tout le monde", items: [
      "Onglet Schémas : tout le monde peut maintenant créer, modifier, dupliquer et supprimer les schémas, plus seulement le coach.",
      "Exporter et Importer sont aussi ouverts à tous.",
    ] },
    { v: "1.28.1", date: "2026-12-06", time: "17:10", title: "Tableau par poste allégé", items: [
      "Fiche de l’équipe : le tableau « Par poste » ne montre plus les sets joués, seulement les points, les fautes et les +/− par set de chaque poste.",
    ] },
    { v: "1.28.0", date: "2026-12-06", time: "17:05", title: "Fiche de l’équipe, comparaison par poste", items: [
      "Saison : avec « L’équipe », une fiche de l’équipe dans le même style que la fiche perso : points et fautes par set, chaque match set par set (gagnés en vert, perdus en rouge), d’où viennent les points et chaque geste.",
      "La fiche de l’équipe compare aussi les 3 derniers matchs à toute la saison, pour voir si l’équipe progresse.",
      "Elle montre qui est en tête de l’équipe (points, points par set, points − fautes par set, sets joués) et ce que rapporte chaque poste par set.",
      "Un bouton « Stats de l’équipe », à côté de « Voir », revient à l’équipe depuis la fiche d’un " + J + ".",
      "Fiche perso : « Comparer à » permet de se comparer aux autres " + C.g("joueurs", "joueuses") + " du même poste (les autres centraux, les autres passeurs…) au lieu de toute l’équipe, avec le tableau de tous ceux du poste.",
    ] },
    { v: "1.27.0", date: "2026-12-06", time: "15:54", shot: "img/news/1.27.0.webp", shotAlt: "Trois rappels encadrés en bleu : « Ta fiche contre Libéro Libéré n’est pas faite », avec les boutons Remplir ma fiche et Je ne suis pas entré en jeu.", title: "Rappel des fiches à faire", items: [
      "Un encadré bleu en haut des pages rappelle chaque match de la saison où ta fiche n’est pas faite, avec « Remplir ma fiche » qui l’ouvre directement.",
      C.g("Venu", "Venue") + " au match mais pas " + C.g("entré", "entrée") + " en jeu ? « " + C.g("Je ne suis pas entré en jeu", "Je ne suis pas entrée en jeu") + " » te retire des " + C.g("joueurs", "joueuses") + " du match : plus de fiche à remplir, et l’avancement des fiches du match en tient compte. Si tu remplis quand même ta fiche, tu y reviens.",
      "La croix masque un rappel jusqu’au lendemain.",
      "Nouveautés : chaque version indique son jour et son heure, et les grosses mises à jour sont illustrées par une capture (clic pour l’agrandir).",
    ] },
    { v: "1.26.0", date: "2026-12-06", time: "15:26", shot: "img/news/1.26.0.webp", shotAlt: "Fiche perso : tuiles Sets joués 12/17, Points marqués, Fautes et Points − fautes, présence set par set, origine des points et chaque geste comparé à l’équipe.", title: "Fiche perso étoffée, sets joués, bouton retour", items: [
      "Saison : en choisissant un nom (ou « Mes stats »), une fiche perso en couleur : sets joués, présence set par set, points et fautes par set comparés à l’équipe, d’où viennent les points, meilleur match, et chaque geste comparé à l’équipe.",
      "Les sets joués deviennent une stat : un set compte comme joué dès qu’il y a une action dans ta fiche. Les moyennes « par set » ne comptent que ces sets : jouer peu de sets ne fait pas baisser tes chiffres.",
      "Le tableau des " + C.g("joueurs", "joueuses") + " de la saison gagne les colonnes Sets joués et Points par set.",
      "Le bouton retour du téléphone ou du navigateur ne ferme plus l’app : depuis un onglet ou la page d’un match, il ramène à l’accueil ; depuis la saisie, il revient au match.",
      "Le bouton Nouveautés s’encadre en orange quand une nouvelle version est à découvrir.",
      "Réception : le bloc s’appelle simplement « Réception », avec les colonnes Sur service, Sur attaque et Sur relance.",
    ] },
    { v: "1.25.0", date: "2026-12-06", time: "14:54", shot: "img/news/1.25.0.webp", shotAlt: "Grille de réception : lignes Bonne, En l’air, Ratée et colonnes Sur service, Sur attaque, Sur relance.", title: "Réceptions par situation, binômes plus souples", items: [
      "Réception : chaque réception se compte selon ce que l’adversaire envoie, son service, son attaque ou sa relance (balle facile). Trois résultats : Bonne (sur la zone de passe), En l’air (jouable, passe gênée), Ratée (zippette ou ballon perdu).",
      "Le bilan de chaque fiche et la page du match donnent le taux de bonnes réceptions sur service, sur attaque et sur relance.",
      "Les réceptions déjà saisies restent comptées, « sans situation ». L’Excel du coach garde ses lignes de réception : les trois situations y sont additionnées.",
      "Compo du coach : " + C.g("un même remplaçant", "une même remplaçante") + " peut être le binôme de plusieurs titulaires, et un binôme se change directement dans sa liste, sans le retirer d’abord.",
      "Cette page Nouveautés : une pastille la signale quand une version apporte du neuf.",
    ] },
    { v: "1.24.0", date: "2026-12-01", time: "16:51", six: true, title: "Schémas rangés par situation", items: [
      "Les schémas sont rangés en sections : notre réception, bloc et défense sur leur attaque, autres placements. Chaque section se présente en plein écran.",
      "Le coach peut exporter et importer ses schémas.",
    ] },
    { v: "1.23.0", date: "2026-12-01", time: "16:21", six: true, title: "Schémas en mode simple ou avancé", items: [
      "Mode avancé : déplacements depuis la position d’attente (avec « Rejouer »), ombre du bloc, zones prioritaires sur les balles entre deux.",
      "Attaques adverses : la trajectoire du ballon et " + J + " qui doit le prendre.",
      "Modèles en 5-1 prêts à l’emploi : défense de base après permutation, réception à trois, passeur caché.",
    ] },
    { v: "1.22.0", date: "2026-12-01", time: "14:40", six: true, title: "Onglet Schémas", items: [
      "Le coach dessine ses placements types (bloc, réception, service, couverture) : positions, zones de responsabilité et consignes, rotation par rotation de P1 à P6.",
      "Toute l’équipe les consulte et peut les faire défiler en plein écran.",
    ] },
    { v: "1.21.0", date: "2026-11-30", time: "17:36", title: "Onglet Consignes", items: [
      "Le coach écrit une consigne pour chaque " + J + " pour la saison ; chacun ne voit que la sienne.",
    ] },
    { v: "1.20.0", date: "2026-11-30", time: "17:19", title: "Prochain match en tête, fiche clôturable", items: [
      "Accueil : le prochain match en tête, avec l’état des consignes et de la compo.",
      "« Clôturer ma fiche » la verrouille une fois finie ; « Rouvrir la fiche » la débloque.",
      "Compo : cases nommées " + (SIX ? "Poste 4, 3, 2, 5, 6, 1" : "Poste 4, 3, 2, 1") + " comme dans la saisie.",
    ] },
  ].filter((n) => SIX || !n.six);
  const LATEST = NEWS.length ? NEWS[0].v : "";

  /* Comparaison de numéros de version « 1.25.0 ». */
  const cmp = (a, b) => {
    const x = String(a || "0").split(".").map(Number), y = String(b || "0").split(".").map(Number);
    for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); }
    return 0;
  };
  /* Dernière version lue sur cet appareil. Jamais rien lu : seule la dernière version compte comme nouvelle. */
  const SEEN_KEY = "asvp-stator-news-seen";
  const subs = new Set();
  const seen = () => lsGet(SEEN_KEY, null);
  const isNew = (v) => { const s = seen(); return s ? cmp(v, s) > 0 : v === LATEST; };
  const unseen = () => !!LATEST && isNew(LATEST);
  function markSeen() {
    if (!unseen()) return;
    lsSet(SEEN_KEY, LATEST);
    subs.forEach((f) => f());
  }

  /* « 6 décembre 2026 à 15h26 · aujourd’hui » : jour et heure de la mise à jour, et depuis quand. */
  function fmt(n) {
    const day = U.fmtDate(n.date, { day: "numeric", month: "long", year: "numeric" }).replace(/^1 /, "1er ") + (n.time ? " à " + n.time.replace(":", "h") : "");
    const [y, mo, d] = n.date.split("-").map(Number), t = new Date(); t.setHours(0, 0, 0, 0);
    const k = Math.round((t - new Date(y, mo - 1, d)) / 864e5);
    return day + (k === 0 ? " · aujourd’hui" : k === 1 ? " · hier" : k > 1 && k < 30 ? " · il y a " + k + " jours" : "");
  }

  /* La page : une carte par version, les versions pas encore lues marquées « Nouveau ». */
  function NewsPage() {
    // Les marques « Nouveau » restent affichées pendant la visite ; la pastille, elle, disparaît.
    const [fresh] = useState(() => NEWS.filter((n) => isNew(n.v)).map((n) => n.v));
    useEffect(() => { markSeen(); }, []);
    return html`<div class="page news-page">
      <div class="page-head"><div><h1 class="h-page">Nouveautés</h1>
        <p class="muted">Ce que chaque version de l’app apporte, de la plus récente à la plus ancienne.</p></div></div>
      ${NEWS.map((n) => html`<section key=${n.v} class=${cx("card news-card", fresh.indexOf(n.v) >= 0 && "fresh")}>
        <div class="news-head">
          <h2 class="h-sec">${n.title}</h2>
          ${fresh.indexOf(n.v) >= 0 ? html`<span class="news-new">Nouveau</span>` : null}
        </div>
        <p class="news-meta"><${Icon} name="cal" size=${14} />Version ${n.v} · mise à jour le ${fmt(n)}</p>
        ${n.shot ? html`<figure class="news-shot"><a href=${n.shot} target="_blank" rel="noopener" title="Voir en grand">
          <img src=${n.shot} alt=${n.shotAlt || ""} loading="lazy" decoding="async"
            onLoad=${(e) => { e.target.style.width = e.target.naturalWidth / 2 + "px"; }} /></a></figure>` : null}
        <ul class="news-items">${n.items.map((t, i) => html`<li key=${i}>${t}</li>`)}</ul>
      </section>`)}
    </div>`;
  }

  /* Bandeau en haut des pages tant que la dernière version n’a pas été lue. */
  function NewsBanner({ onOpen }) {
    if (!unseen()) return null;
    const n = NEWS[0];
    return html`<div class="page notice-wrap"><div class="notice news-notice" role="status">
      <${Icon} name="bell" size=${18} />
      <span><b>Nouveau dans la version ${n.v}</b> : ${n.title.charAt(0).toLowerCase() + n.title.slice(1)}.</span>
      <button type="button" class="btn primary sm" onClick=${onOpen}>Lire les nouveautés</button>
      <button type="button" class="icon-btn news-close" aria-label="Masquer, je lirai plus tard" title="Masquer" onClick=${markSeen}><${Icon} name="x" size=${18} /></button>
    </div></div>`;
  }

  root.StatorNews = { NEWS, LATEST, NewsPage, NewsBanner, unseen, markSeen, subs };
})(window);
