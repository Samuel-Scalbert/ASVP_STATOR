/* ASVP Stator — application : navigation, en-tête, fenêtres, démarrage. */
(function (root) {
  "use strict";
  const { html, render, useState, useEffect, useRef, Component } = root.htmPreact;
  const C = root.StatorCore;
  const { store, q, api, init, lsGet, lsSet } = root.StatorStore;
  const U = root.StatorUI;
  const M = root.StatorMatch;
  const S = root.StatorSeason;
  const LG = root.StatorLeague;
  const P = root.StatorPrep;
  const N = root.StatorNews;
  const { Icon, Sheet, Toasts, cx } = U;

  const NAV = [
    { view: "home", label: "Matchs", icon: "cal", hash: "matchs" },
    { view: "newmatch", label: "Nouveau match", short: "Nouveau", icon: "plus", hash: "nouveau" },
    { view: "league", label: "Classement", icon: "trophy", hash: "classement" },
    { view: "season", label: "Saison", icon: "chart", hash: "saison" },
    { view: "consignes", label: "Consignes", icon: "flag", hash: "consignes" },
    { view: "schemas", label: "Schémas", icon: "board", hash: "schemas" },
    { view: "tuto", label: "Tuto", icon: "book", hash: "tuto" },
    { view: "team", label: "Équipe", icon: "users", hash: "equipe" },
  ].filter((n) => n.view !== "league" || C.TEAM.league) // pas de classement sans championnat suivi (voir stator/teams.py)
    .filter((n) => n.view !== "schemas" || C.TEAM.format !== 4); // schémas : terrain du 6x6 seulement pour l’instant
  const ROUTE_KEY = "asvp-stator-route";
  function routeFromHash() {
    const raw = decodeURIComponent((root.location.hash || "").replace("#", ""));
    const h = raw === "guide" ? "tuto" : raw; // ancien nom de l’onglet
    if (h === "nouveautes") return { view: "news" }; // page hors des onglets, ouverte par la pastille
    const parts = h.split("/");
    if (parts[0] === "match" && parts[1]) return { view: "match", matchId: parts[1] };
    if (parts[0] === "saisie" && parts[1]) return Object.assign({ view: "entry", matchId: parts[1] }, parts[2] ? { playerId: parts[2] } : {});
    const n = NAV.find((x) => x.hash === h);
    return n ? { view: n.view } : null;
  }
  /* Adresse d’un écran (#matchs, #match/<id>, #saisie/<match>/<joueur>…) : le bouton retour du navigateur
     revient à l’écran précédent au lieu de quitter l’app, et un rechargement rouvre le même écran. */
  function hashFor(r) {
    if (r.view === "news") return "#nouveautes";
    if (r.view === "match") return "#match/" + encodeURIComponent(r.matchId);
    if (r.view === "entry") return "#saisie/" + encodeURIComponent(r.matchId) + (r.playerId ? "/" + encodeURIComponent(r.playerId) : "");
    const n = NAV.find((x) => x.view === r.view);
    return "#" + (n ? n.hash : "matchs");
  }
  /* Écrans de premier niveau (onglets, Nouveautés) : ils ne s’empilent pas dans l’historique. */
  const isTop = (r) => r.view !== "match" && r.view !== "entry";
  const sameRoute = (a, b) => !!a && !!b && a.view === b.view && (a.matchId || "") === (b.matchId || "") && (a.playerId || "") === (b.playerId || "");

  /* Si un écran plante, on affiche une sortie au lieu de figer l’app. */
  class Boundary extends Component {
    constructor(props) { super(props); this.state = { err: null }; }
    componentDidCatch(err) { console.error(err); this.setState({ err }); }
    render() {
      if (!this.state.err) return this.props.children;
      return html`<div class="page"><section class="card empty-state">
        <h2 class="h-sec">Cet écran a rencontré un problème</h2>
        <p class="muted">Les saisies déjà faites sont enregistrées. Reviens aux matchs pour continuer.</p>
        <button class="btn primary" onClick=${() => { this.setState({ err: null }); this.props.onReset(); }}>Revenir aux matchs</button>
      </section></div>`;
    }
  }

  function SyncBadge() {
    if (store.mode === "loading") return html`<span class="sync">Connexion…</span>`;
    if (store.mode === "local") return html`<span class="sync local" title="Les saisies restent sur cet appareil">Hors ligne</span>`;
    if (store.readOnly) return html`<span class="sync ro">Lecture seule</span>`;
    const t = store.sync === "saving" ? "Enregistrement…" : store.sync === "error" ? "Non enregistré"
      : store.mode === "api" ? "Base de l’équipe" : "Équipe en direct";
    return html`<span class=${cx("sync", store.sync === "error" && "err", store.sync === "saving" && "busy")}>${t}</span>`;
  }
  /* Thème : suit l’appareil tant que la personne n’a rien choisi, puis garde son choix. */
  const THEME_KEY = "asvp-stator-theme";
  const applyTheme = (t) => { if (t === "dark" || t === "light") document.documentElement.setAttribute("data-theme", t); };
  applyTheme(lsGet(THEME_KEY, null));
  function ThemeToggle({ compact }) {
    const [, force] = useState(0);
    const attr = document.documentElement.getAttribute("data-theme");
    let dark = attr === "dark";
    if (!attr) { try { dark = root.matchMedia("(prefers-color-scheme: dark)").matches; } catch (e) { dark = false; } }
    const flip = () => { const t = dark ? "light" : "dark"; applyTheme(t); lsSet(THEME_KEY, t); force((x) => x + 1); };
    return html`<button type="button" class=${cx("theme-toggle", compact && "compact")} role="switch" aria-checked=${dark} aria-label="Mode sombre" onClick=${flip}>
      <${Icon} name=${dark ? "moon" : "sun"} size=${18} />
      ${!compact && html`<span class="theme-t">Mode sombre</span><span class="switch" aria-hidden="true"><span></span></span>`}
    </button>`;
  }
  function Logo({ size }) {
    return html`<img class="logo" src=${C.TEAM.logo} alt="" width=${size} height=${Math.round(size * 1.2)} />`;
  }

  /* ---------- Profil coach : connexion, puis passage d’une de ses équipes à l’autre ---------- */
  const coachOf = () => (store.coach && store.coach.coach) || null;
  function CoachLogin({ onDone }) {
    const [pw, setPw] = useState("");
    const [err, setErr] = useState("");
    const [busy, setBusy] = useState(false);
    const submit = async (e) => {
      e.preventDefault();
      if (!pw || busy) return;
      setBusy(true);
      const msg = await api.coachLogin(pw);
      setBusy(false);
      if (msg) { setErr(msg); return; }
      onDone();
    };
    return html`<form class="coach-login" onSubmit=${submit}>
      <p class="muted">Réservé au coach : son mot de passe lui ouvre toutes ses équipes, avec un sélecteur pour passer de l’une à l’autre.</p>
      <div class="field"><label for="coach-pw"><b>Mot de passe du coach</b></label>
        <input id="coach-pw" type="password" autocomplete="current-password" value=${pw} onInput=${(e) => { setPw(e.target.value); setErr(""); }} data-autofocus /></div>
      ${err && html`<p class="form-err" role="alert">${err}</p>`}
      <div class="row-btns end"><button class="btn primary" type="submit" disabled=${!pw || busy}><${Icon} name="lock" size=${18} />${busy ? "Connexion…" : "Se connecter"}</button></div>
    </form>`;
  }
  /* Les équipes du coach : l’équipe affichée est cochée, les autres s’ouvrent à leur adresse. */
  function CoachTeams({ onLogout }) {
    const c = coachOf();
    if (!c) return null;
    return html`<div class="coach-teams">
      <span class="me-k">Coach · ${c.name}</span>
      <ul>${c.teams.map((t) => html`<li key=${t.key}>${t.current
        ? html`<span class="coach-team on" aria-current="true"><img src=${t.logo} alt="" width="22" height="26" /><span>${t.name}</span><${Icon} name="check" size=${16} /></span>`
        : html`<a class="coach-team" href=${t.url}><img src=${t.logo} alt="" width="22" height="26" /><span>${t.name}</span><${Icon} name="swap" size=${16} /></a>`}</li>`)}</ul>
      <button type="button" class="coach-out" onClick=${onLogout}>Se déconnecter</button>
    </div>`;
  }

  function App({ boot }) {
    const [, force] = useState(0);
    useEffect(() => {
      const f = () => force((x) => x + 1);
      store.subs.add(f);
      N.subs.add(f); // nouveautés lues : la pastille disparaît
      f(); // rattrape un chargement terminé avant l’abonnement
      return () => { store.subs.delete(f); N.subs.delete(f); };
    }, []);
    const [route, setRoute] = useState(() => boot.route || routeFromHash() || lsGet(ROUTE_KEY, null) || { view: "home" });
    const [sub, setSub] = useState("synthese");
    const [me, setMeState] = useState(() => lsGet("asvp-stator-me", null));
    const [sheet, setSheet] = useState(null);

    useEffect(() => {
      lsSet(ROUTE_KEY, route);
      try { if (root.claude && root.claude.hot && root.claude.hot.snapshot) root.claude.hot.snapshot(() => ({ route })); } catch (e) { /* pas de rechargement à chaud */ }
    }, [route]);
    /* Historique du navigateur : une entrée par écran. On ouvre toujours l’app avec l’accueil en dessous :
       « retour » depuis un match ouvert directement (lien, app rouverte) ramène à l’accueil, pas hors de l’app. */
    const hist = useRef(null);
    const pending = useRef(null); // saut dans l’historique en cours : écran à poser à l’arrivée
    useEffect(() => {
      const home = { view: "home" };
      const cur = root.history.state;
      try {
        if (cur && typeof cur.stator === "number" && sameRoute(cur.route, route)) {
          // Rechargement de la page : l’historique est déjà en place, on le reprend tel quel.
          hist.current = { stack: [], pos: cur.stator };
          hist.current.stack[cur.stator] = route;
        } else if (sameRoute(route, home)) {
          root.history.replaceState({ stator: 0, route: home }, "", hashFor(home));
          hist.current = { stack: [home], pos: 0 };
        } else {
          root.history.replaceState({ stator: 0, route: home }, "", hashFor(home));
          root.history.pushState({ stator: 1, route }, "", hashFor(route));
          hist.current = { stack: [home, route], pos: 1 };
        }
      } catch (e) { hist.current = null; /* historique indisponible (page intégrée) : navigation sans retour */ }
      const onPop = (e) => {
        const st = e.state;
        let r = st && st.route ? st.route : routeFromHash() || { view: "home" }; // adresse tapée à la main
        const p = pending.current;
        if (p && st && st.stator === p.index) {
          // Arrivée d’un saut (vers l’accueil ou vers un onglet) : on remplace l’entrée par l’écran voulu.
          pending.current = null;
          r = p.route;
          try { root.history.replaceState({ stator: p.index, route: r }, "", hashFor(r)); } catch (err) { /* sans historique */ }
        }
        if (hist.current) {
          if (st && typeof st.stator === "number") { hist.current.pos = st.stator; hist.current.stack[st.stator] = r; }
          else { hist.current.stack = hist.current.stack.slice(0, hist.current.pos + 1).concat([r]); hist.current.pos++; }
        }
        setSheet(null); // retour avec une fenêtre ouverte : on la ferme avec l’écran
        if (r.view === "match") setSub(r.sub || "synthese");
        setRoute(r);
        root.scrollTo(0, 0);
      };
      root.addEventListener("popstate", onPop);
      return () => root.removeEventListener("popstate", onPop);
    }, []);

    const go = (r, picked) => {
      if (r.view === "entry" && !me && !picked) { setSheet({ type: "who", then: r }); return; }
      if (r.view === "match" && r.sub) setSub(r.sub);
      else if (r.view === "match" && (!route.matchId || route.matchId !== r.matchId)) setSub("synthese");
      const h = hist.current;
      if (h && sameRoute(h.stack[h.pos], r)) { setRoute(r); root.scrollTo(0, 0); return; } // déjà sur cet écran
      /* Règle de toute l’app : l’accueil est toujours la première entrée, un onglet la deuxième, et seuls
         les matchs et la saisie s’empilent au-dessus. « Retour » ramène donc toujours vers l’accueil :
         onglet → accueil ; match → onglet ou accueil d’où on l’a ouvert ; saisie → match → … */
      if (h && isTop(r) && h.pos > 0) {
        const index = r.view === "home" ? 0 : 1;
        if (h.pos === index) {
          h.stack[index] = r;
          try { root.history.replaceState({ stator: index, route: r }, "", hashFor(r)); } catch (e) { /* sans historique */ }
          setRoute(r); root.scrollTo(0, 0); return;
        }
        if (h.pos > index) { pending.current = { index, route: r }; root.history.go(index - h.pos); return; }
      }
      // Les boutons « retour » de l’app (vers l’écran d’où on vient) reculent dans l’historique au lieu d’empiler.
      if (h && h.pos > 0 && sameRoute(h.stack[h.pos - 1], r)) { root.history.back(); return; }
      if (h) {
        h.stack = h.stack.slice(0, h.pos + 1).concat([r]);
        h.pos++;
        try { root.history.pushState({ stator: h.pos, route: r }, "", hashFor(r)); } catch (e) { /* sans historique */ }
      }
      setRoute(r);
      root.scrollTo(0, 0);
    };
    const setMe = (id) => { setMeState(id); lsSet("asvp-stator-me", id); };
    const openSheet = (s) => {
      if (s.type === "who-picked") { setMe(s.id); return; }
      setSheet(s);
    };
    const close = () => setSheet(null);
    const meValid = me && q.roster().some((p) => p.id === me) ? me : null;

    let view = route.view;
    if (view === "league" && !C.TEAM.league) view = "home";
    if (view === "schemas" && C.TEAM.format === 4) view = "home";
    if ((view === "entry" || view === "match") && store.ready && !store.matches[route.matchId]) view = "home";
    if (view === "entry" && (!meValid || store.readOnly)) view = store.ready ? "match" : view;
    const em = store.ready && store.matches[route.matchId];
    if (view === "entry" && em && (em.noData || em.closed || q.isUpcoming(em))) view = "match"; // pas de saisie : sans vidéo, saisie close, ou match à venir
    const active = view === "entry" || view === "match" ? "home" : view === "guide" ? "tuto" : view;
    const loading = !store.ready;
    if (loading && view === "entry") view = "loading";

    let body;
    if (loading) {
      body = html`<div class="page"><section class="card empty-state loading-card">
        <${Logo} size=${56} /><h2 class="h-sec">Chargement des stats de l’équipe…</h2>
        <p class="muted">Les matchs, l’effectif et les fiches arrivent dans un instant.</p></section></div>`;
    } else if (view === "entry") {
      const pid = route.playerId && q.roster().some((p) => p.id === route.playerId) ? route.playerId : meValid;
      body = html`<${root.StatorEntry.Entry} key=${route.matchId} matchId=${route.matchId} playerId=${pid} go=${go} onHelp=${(sk) => setSheet({ type: "help", sk })} />`;
    } else if (view === "match") {
      body = html`<${M.MatchView} matchId=${route.matchId} me=${meValid} go=${go} openSheet=${openSheet} sub=${sub} setSub=${setSub} />`;
    } else if (view === "newmatch") body = html`<${M.NewMatch} go=${go} />`;
    else if (view === "season") body = html`<${S.Season} go=${go} me=${meValid} />`;
    else if (view === "league") body = html`<${LG.Standings} openSheet=${openSheet} />`;
    else if (view === "tuto" || view === "guide") body = html`<${root.StatorTuto.Tuto} anchor=${route.anchor} />`;
    else if (view === "consignes") body = html`<${P.ConsignesPage} key=${store.coach && store.coach.coach ? "coach" : "joueur"} me=${meValid} openSheet=${openSheet} />`;
    else if (view === "schemas") body = html`<${root.StatorSchemas.SchemasPage} key=${store.coach && store.coach.coach ? "coach" : "joueur"} />`;
    else if (view === "news") body = html`<${N.NewsPage} />`;
    else if (view === "team") body = html`<${S.Team} go=${go} openSheet=${openSheet} me=${meValid} />`;
    else body = html`<${M.Home} me=${meValid} go=${go} openSheet=${openSheet} />`;

    let sheetEl = null;
    if (sheet) {
      if (sheet.type === "help") sheetEl = html`<${Sheet} title=${"Comment compter : " + C.SKILL[sheet.sk].long} onClose=${close}><${M.SkillHelp} sk=${sheet.sk} /><//>`;
      else if (sheet.type === "who") sheetEl = html`<${Sheet} title="Qui es-tu ?" onClose=${close}>
        <p class="muted">Choisis ton nom : il reste mémorisé sur cet appareil. Tu peux aussi remplir la fiche d’${C.g("un coéquipier", "une coéquipière")}.</p>
        <${M.WhoGrid} me=${meValid} onPick=${(id) => { setMe(id); close(); if (sheet.then) go(sheet.then, true); }} /><//>`;
      else if (sheet.type === "match-form") {
        const upcoming = sheet.m ? q.isUpcoming(sheet.m) : !!sheet.upcoming;
        const title = upcoming ? (sheet.m ? "Match à venir" : "Ajouter un match à venir") : sheet.m ? "Modifier le match" : "Nouveau match";
        sheetEl = html`<${Sheet} title=${title} onClose=${close}>
        <${M.MatchForm} m=${sheet.m} preset=${sheet.preset} upcoming=${upcoming} onDelete=${sheet.m ? () => setSheet({ type: "delete", m: sheet.m }) : null}
          onDone=${(m, created) => {
            close();
            // Un match à venir reste dans le calendrier de l’accueil ; un match joué s’ouvre pour la saisie.
            if (q.isUpcoming(m)) { U.toast(created ? "Match ajouté au calendrier." : "Match enregistré."); return; }
            U.toast(created ? "Match créé." : "Match enregistré.");
            if (created) go({ view: "match", matchId: m.id });
          }} /><//>`;
      }
      else if (sheet.type === "import") sheetEl = html`<${Sheet} title="Importer un Excel de match" onClose=${close}>
        <${S.ImportSheet} onDone=${(m) => { close(); U.toast("Match importé."); go({ view: "match", matchId: m.id }); }} /><//>`;
      else if (sheet.type === "player") sheetEl = html`<${Sheet} title=${sheet.p.name + " · " + q.us() + " – " + sheet.m.opponent} onClose=${close} wide><${M.PlayerDetail} p=${sheet.p} m=${sheet.m} /><//>`;
      else if (sheet.type === "excel-merge") sheetEl = html`<${Sheet} title=${"Compléter avec l’Excel · " + q.us() + " – " + sheet.m.opponent} onClose=${close} wide>
        <${M.ExcelMerge} m=${sheet.m} onDone=${(r) => { close(); U.toast(U.plural(r.added, "fiche ajoutée", "fiches ajoutées") + (r.conflicts ? " · " + U.plural(r.conflicts, "différence", "différences") + " à trancher (ATTENTION)" : "") + "."); }} /><//>`;
      else if (sheet.type === "lineup") {
        const training = sheet.template ? sheet.template.kind === "training" : sheet.kind === "training";
        const what = training ? "Compo d’entraînement" : "Compo type";
        sheetEl = html`<${Sheet} title=${sheet.m ? "Compo du coach · " + q.us() + " – " + sheet.m.opponent : sheet.template ? what + " · " + sheet.template.name : training ? "Nouvelle compo d’entraînement" : "Nouvelle compo type"} onClose=${close} wide keep>
        <${P.LineupEditor} m=${sheet.m} template=${sheet.template} kind=${sheet.kind} start=${sheet.index} onDone=${(n) => { close(); U.toast(sheet.m ? (n ? "Compo enregistrée." : "Compo effacée.") : what + " enregistrée."); }} /><//>`;
      }
      else if (sheet.type === "lineup-view") sheetEl = html`<${Sheet} title=${(sheet.template.kind === "training" ? "Compo d’entraînement · " : "Compo type · ") + sheet.template.name} onClose=${close} wide>
        <${P.LineupView} lu=${sheet.template} players=${q.active()} /><//>`;
      else if (sheet.type === "consignes") sheetEl = html`<${Sheet} title=${"Consignes du coach · " + q.us() + " – " + sheet.m.opponent} onClose=${close} keep>
        <${P.ConsignesEditor} m=${sheet.m} onDone=${(n) => { close(); U.toast(n ? "Consignes enregistrées." : "Consignes effacées."); }} /><//>`;

      else if (sheet.type === "team") sheetEl = html`<${Sheet} title=${sheet.team} onClose=${close} wide>
        <${LG.TeamSheet} team=${sheet.team} go=${(r) => { close(); go(r); }} openSheet=${openSheet} /><//>`;
      else if (sheet.type === "fdme") {
        const f = store.league && store.league.matches.find((x) => x.code === sheet.code);
        sheetEl = html`<${Sheet} title=${"Feuille de match" + (f ? " · " + f.home + " – " + f.away : "")} onClose=${close} wide><${LG.MatchSheet} code=${sheet.code} /><//>`;
      }
      else if (sheet.type === "fixture-fix") {
        const f = store.league && store.league.matches.find((x) => x.code === sheet.code);
        sheetEl = f ? html`<${Sheet} title=${"Corriger les infos · " + f.home + " – " + f.away} onClose=${close}>
          <${LG.FixtureFix} f=${f} onDone=${(ch) => { close(); U.toast(ch ? "Infos du match corrigées." : "Infos du site FFVolley rétablies."); }} /><//>` : null;
      }
      else if (sheet.type === "coach-login") sheetEl = html`<${Sheet} title="Espace coach" onClose=${close}>
        <${CoachLogin} onDone=${() => { close(); U.toast("Connecté : le sélecteur d’équipe est dans le menu."); }} /><//>`;
      else if (sheet.type === "coach") sheetEl = html`<${Sheet} title="Mes équipes" onClose=${close}>
        <${CoachTeams} onLogout=${() => { close(); api.coachLogout(); }} /><//>`;
      else if (sheet.type === "delete") sheetEl = html`<${Sheet} title="Supprimer le match" onClose=${close}>
        <${M.DeleteMatch} m=${sheet.m} onCancel=${close} onDone=${() => { close(); U.toast("Match supprimé."); go({ view: "home" }); }} /><//>`;
    }

    const team = (store.config && store.config.team) || (C.TEAM.key === "asvp" ? "ASVP" : C.TEAM.name);
    const coach = coachOf();
    return html`<div class=${cx("app", view === "entry" && "in-entry")}>
      <aside class="side" aria-label="Navigation">
        <button class="side-brand" onClick=${() => go({ view: "home" })} aria-label=${C.TEAM.app + ", accueil"}>
          <${Logo} size=${112} />
          <span class="side-team">${team === "ASVP" ? html`ASVP <b>Alsa Team</b>` : team}</span>
          <span class="side-app">Stator · stats de match</span>
        </button>
        <nav class="side-nav">
          ${NAV.map((n) => html`<button key=${n.view} class=${cx("side-link", active === n.view && "on")} aria-current=${active === n.view ? "page" : null} onClick=${() => go({ view: n.view })}><${Icon} name=${n.icon} size=${20} /><span>${n.label}</span></button>`)}
        </nav>
        <div class="side-foot">
          ${coach ? html`<${CoachTeams} onLogout=${() => api.coachLogout()} />`
            : store.coach && store.coach.available ? html`<button type="button" class="coach-in" onClick=${() => setSheet({ type: "coach-login" })}><${Icon} name="lock" size=${15} />Espace coach</button>` : null}
          <button type="button" class=${cx("news-link", view === "news" && "on", N.unseen() && "has-new")} onClick=${() => go({ view: "news" })} aria-current=${view === "news" ? "page" : null}
            aria-label=${N.unseen() ? "Nouveautés : une nouvelle version à découvrir" : "Nouveautés"}>
            <${Icon} name="bell" size=${16} /><span>Nouveautés</span>${N.unseen() ? html`<span class="news-pill">Nouveau</span>` : null}</button>
          <${ThemeToggle} />
          <button class="me-chip" onClick=${() => setSheet({ type: "who" })} aria-label=${C.g("Changer de joueur", "Changer de joueuse")}>
            <span class="me-k">${meValid ? C.g("Connecté en tant que", "Connectée en tant que") : "Pour saisir"}</span><span class="me-v">${meValid ? q.name(meValid) : "Qui es-tu ?"}</span></button>
          <${SyncBadge} />
          ${store.app && store.app.version && html`<span class="app-version" title="Version de l’app sur ce serveur (comparer avec le dernier commit sur GitHub)">
            Version ${store.app.version}${store.app.commit ? " · " + store.app.commit : ""}</span>`}
        </div>
      </aside>
      ${view !== "entry" && html`<header class="topbar">
        <div class="topbar-in">
          <button class="brand" onClick=${() => go({ view: "home" })} aria-label=${C.TEAM.app + ", accueil"}><${Logo} size=${30} /><span>${q.us()} <b>Stator</b></span></button>
          <${SyncBadge} />
          ${coach && html`<button type="button" class="icon-btn on-band coach-switch" onClick=${() => setSheet({ type: "coach" })} aria-label="Changer d’équipe (coach)" title="Changer d’équipe"><${Icon} name="swap" size=${20} /></button>`}
          <button type="button" class=${cx("icon-btn on-band news-btn", N.unseen() && "has-new")} onClick=${() => go({ view: "news" })} aria-label=${N.unseen() ? "Nouveautés : une nouvelle version à découvrir" : "Nouveautés"} title="Nouveautés">
            <${Icon} name="bell" size=${20} />${N.unseen() ? html`<span class="news-pill">Nouveau</span>` : null}</button>
          <${ThemeToggle} compact />
          <button class="me-chip" onClick=${() => setSheet({ type: "who" })} aria-label=${C.g("Changer de joueur", "Changer de joueuse")}>${meValid ? q.name(meValid) : "Qui es-tu ?"}</button>
        </div>
      </header>`}
      <main class="main">
        ${store.notice && (view !== "entry" || store.notice.kind === "stale") && html`<div class="page notice-wrap"><p class=${cx("notice", store.notice.kind)}>${store.notice.text}</p></div>`}
        ${view !== "entry" && view !== "news" && !loading ? html`<${N.NewsBanner} onOpen=${() => go({ view: "news" })} />` : null}
        ${view !== "entry" && !loading ? html`<${M.SheetReminders} me=${meValid} go=${go} />` : null}
        <${Boundary} key=${view + (route.matchId || "")} onReset=${() => go({ view: "home" })}>${body}<//>
      </main>
      ${view !== "entry" && html`<nav class="tabbar" aria-label="Sections">
        ${NAV.map((n) => html`<button key=${n.view} class=${cx("tab", active === n.view && "on")} aria-current=${active === n.view ? "page" : null} onClick=${() => go({ view: n.view })}><${Icon} name=${n.icon} size=${22} /><span>${n.short || n.label}</span></button>`)}
      </nav>`}
      ${sheetEl}
      <${Toasts} />
    </div>`;
  }

  async function start(data) {
    const mount = document.getElementById("app");
    try {
      const res = await fetch("referentiel.json", { cache: "no-store" });
      if (!res.ok) throw new Error("referentiel " + res.status);
      C.setReferential(await res.json());
    } catch (e) {
      mount.querySelector("p").textContent = "Impossible de charger le référentiel des stats (referentiel.json). Recharge la page ; si le problème continue, vérifie que le serveur tourne.";
      return;
    }
    mount.textContent = "";
    render(html`<${App} boot=${data || {}} />`, mount);
    init();
  }
  const hot = root.claude && root.claude.hot;
  if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
})(window);
