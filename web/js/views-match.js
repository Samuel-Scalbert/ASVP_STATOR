/* ASVP Stator — accueil, vue d’un match, formulaires. */
(function (root) {
  "use strict";
  const { html, useState } = root.htmPreact;
  const C = root.StatorCore;
  const { store, api, q, lsGet, lsSet } = root.StatorStore;
  const U = root.StatorUI;
  const { Icon, RateChip, Meter, Recap, LevelLegend, DiffBar, cx, pct, signed, plural, fmtDate, fmtTime, TeamLogo } = U;

  const venueLabel = (v) => (v === "dom" ? "Domicile" : v === "ext" ? "Extérieur" : "");
  function ResultChip({ m }) {
    const r = C.matchResult(m);
    if (!r) return html`<span class="res none">Score à saisir</span>`;
    const k = r.a > r.o ? "win" : r.a < r.o ? "loss" : "draw";
    return html`<span class=${"res " + k}>${k === "win" ? "Victoire" : k === "loss" ? "Défaite" : "Nul"} ${r.a}–${r.o}</span>`;
  }
  /* Nombre de sets à afficher : ceux du score, ou le dernier set où quelqu’un a des stats. */
  function playedSets(m, allSets) {
    let n = C.matchSetCount(m);
    allSets.forEach((sets) => sets.forEach((set, i) => { if (C.countActions(set)) n = Math.max(n, i + 1); }));
    return n;
  }
  function completion(matchId) {
    const ps = q.playersOf(matchId);
    return { done: ps.filter((p) => C.isFilled(p.doc)).length, total: ps.length, ps };
  }
  /* Avancement des saisies : complet quand tout le monde a saisi, ou quand le match est marqué terminé. */
  function progressOf(m, comp) {
    const pct = comp.total ? Math.round((100 * comp.done) / comp.total) : 0;
    const complete = !m.noData && (m.closed || (comp.total > 0 && comp.done === comp.total));
    return { pct, complete };
  }
  function ProgressBar({ pr, comp }) {
    return html`<div class=${cx("prog", pr.complete && "complete")} role="progressbar" aria-valuenow=${pr.pct} aria-valuemin="0" aria-valuemax="100" aria-label="Fiches remplies">
      <div class="prog-bar"><i style=${"width:" + (pr.complete ? 100 : pr.pct) + "%"}></i></div>
      <span class="prog-txt">${pr.complete ? html`<${Icon} name="check" size=${14} />Complet` : comp.done + "/" + comp.total + " fiches · " + pr.pct + " %"}</span>
    </div>`;
  }

  /* ---------- Choix du joueur ---------- */
  function WhoGrid({ me, onPick }) {
    const list = q.active();
    if (!list.length) return html`<p class="muted">L’effectif est vide. Ajoute les ${C.g("joueurs", "joueuses")} dans l’onglet Équipe.</p>`;
    return html`<div class="who-grid">
      ${list.map((p) => html`<button key=${p.id} class=${cx("who", p.id === me && "on")} onClick=${() => onPick(p.id)}>${p.name}${q.posteLabel(p.id) ? html`<small>${q.posteLabel(p.id)}</small>` : null}</button>`)}
    </div>`;
  }

  /* ---------- Accueil ---------- */
  function Steps({ onClose }) {
    return html`<section class="steps card">
      <div class="steps-head"><h2 class="h-sec">Comment ça marche</h2>
        <button class="icon-btn" onClick=${onClose} aria-label="Masquer l’explication"><${Icon} name="x" size=${18} /></button></div>
      <ol>
        <li><b>Ouvre le match.</b> Le dernier est en haut. S’il n’existe pas encore, crée-le dans l’onglet « Nouveau match ».</li>
        <li><b>Compte tes actions, set par set.</b> Une touche par action. Chaque case est expliquée.</li>
        <li><b>Écris ton bilan.</b> Deux lignes perso, deux lignes collectif. Totaux et taux se calculent seuls.</li>
      </ol>
    </section>`;
  }
  /* Où en est la fiche du joueur connecté (null s’il n’est pas dans les joueurs du match). */
  function myState(m, me) {
    if (!me || !q.plays(m.id, me)) return null;
    const mine = q.doc(m.id, me);
    return !mine || !C.isFilled(mine) ? "à faire" : mine.lockedAt ? "clôturée" : C.hasBilan(mine) ? "complète" : "bilan à écrire";
  }
  /* La saisie s’ouvre sur sa propre fiche ; pour qui n’est pas du match, sur le premier joueur sans fiche. */
  function entryRoute(m, me) {
    if (!me || q.plays(m.id, me)) return { view: "entry", matchId: m.id };
    const ps = q.playersOf(m.id);
    const p = ps.find((x) => !C.isFilled(x.doc)) || ps[0];
    return p ? { view: "entry", matchId: m.id, playerId: p.id } : { view: "entry", matchId: m.id };
  }
  /* Carte d’un match sur l’accueil, en bandeau sombre ; le dernier joué a le grand score. */
  function MatchCard({ m, me, go, featured, openSheet }) {
    const LG = root.StatorLeague, fdme = LG ? LG.sheetCodeFor(m) : "";
    const comp = completion(m.id);
    const conflicts = q.conflictsOf(m.id);
    const out = !!me && !q.plays(m.id, me);
    const state = myState(m, me);
    // Pas de score dans l’app : on affiche celui du championnat (site FFVolley), sans le recopier.
    const off = !C.matchResult(m) && root.StatorLeague ? root.StatorLeague.officialFor(m) : null;
    const sets = off ? off.sets : C.matchSets(m);
    const r = off ? off.result : C.matchResult(m);
    const where = [venueLabel(m.venue), m.competition].filter(Boolean).join(" · ");
    const pr = progressOf(m, comp);
    const mineDone = state === "complète" || state === "clôturée"; // le joueur connecté a fini sa fiche : carte marquée
    return html`<section class=${cx("hero", pr.complete && "complete", mineDone && "mine-done")}>
      <div class="hero-top">
        <span class="eyebrow on-band">${m.date === C.todayIso() ? "Aujourd’hui · " : featured ? "Dernier match · " : ""}${fmtDate(m.date)}${where ? " · " + where : ""}</span>
        ${r ? html`<${ResultChip} m=${off ? { sets: off.sets } : m} />` : null}
      </div>
      <div class=${cx("board", !featured && "sm")}>
        <span class="board-team"><${TeamLogo} us size=${featured ? 44 : 34} />${q.us()}</span>
        <span class="board-score">${r ? r.a : "–"}<i>–</i>${r ? r.o : "–"}</span>
        <span class="board-team opp">${m.opponent}<${TeamLogo} name=${m.opponent} size=${featured ? 44 : 34} /></span>
      </div>
      <div class="board-sets">${sets.length ? sets.map((s, i) => html`<span key=${i}>${s.a}–${s.o}</span>`) : html`<span class="muted-band">Score des sets non renseigné</span>`}${off ? html`<span class="muted-band">score officiel FFVolley</span>` : null}${fdme ? html`<${LG.SheetPill} code=${fdme} openSheet=${openSheet} band />` : null}</div>
      <div class="hero-foot">
        ${m.noData ? null : html`<${ProgressBar} pr=${pr} comp=${comp} />`}
        <div class="hero-state">
          ${m.noData
            ? html`<span><${NoDataBadge} /> Pas de vidéo : seul le score est enregistré.</span>`
            : m.closed ? html`<span><${ClosedBadge} band /> ${U.plural(comp.done, "fiche remplie", "fiches remplies")}</span>`
            : html`${state ? html`<span class=${cx(mineDone && "mine-state")}>${mineDone ? html`<${Icon} name=${state === "clôturée" ? "lock" : "check"} size=${15} />` : null}Ta fiche : <b>${state}</b></span>` : out ? html`<span>Tu n’es pas dans les ${C.g("joueurs", "joueuses")} de ce match</span>` : null}<span>${comp.done}/${comp.total} ${C.g("joueurs", "joueuses")} ont saisi</span>`}
        </div>
        ${conflicts.length ? html`<div class="hero-alert" role="alert"><span class="alert-badge">ATTENTION</span>${conflicts.length > 1 ? conflicts.length + " fiches diffèrent" : "1 fiche diffère"} de l’Excel du coach : différences non résolues (${conflicts.map((d) => q.name(d.playerId)).join(", ")}).</div>` : null}
        <div class="hero-actions">
          ${!store.readOnly && !m.noData && !m.closed && !out && html`<button class=${cx("btn primary", !featured && "sm")} onClick=${() => go(entryRoute(m, me))}>${state === "à faire" || !state ? "Saisir mes stats" : state === "clôturée" ? "Voir ma fiche" : "Reprendre ma fiche"}</button>`}
          <button class=${cx("btn on-band-ghost", !featured && "sm")} onClick=${() => go({ view: "match", matchId: m.id })}>Voir le match</button>
          ${root.StatorPrep.hasPrep(m) ? html`<button class=${cx("btn on-band-ghost", !featured && "sm")} onClick=${() => go({ view: "match", matchId: m.id, sub: "avant" })}><${Icon} name="flag" size=${16} />Consignes et compo</button>` : null}
        </div>
      </div>
    </section>`;
  }

  /* ---------- Calendrier de l’accueil : matchs joués et à venir ---------- */
  const WEEKDAYS = ["L", "M", "M", "J", "V", "S", "D"];
  const isoDay = (y, mo, d) => y + "-" + String(mo + 1).padStart(2, "0") + "-" + String(d).padStart(2, "0");
  function daysUntil(day) {
    const [y, mo, d] = day.split("-").map(Number), [ty, tmo, td] = C.todayIso().split("-").map(Number);
    return Math.round((new Date(y, mo - 1, d) - new Date(ty, tmo - 1, td)) / 864e5);
  }
  function Calendar({ go, openSheet }) {
    const today = C.todayIso();
    const [cur, setCur] = useState(() => ({ y: Number(today.slice(0, 4)), mo: Number(today.slice(5, 7)) - 1 }));
    const LG = root.StatorLeague;
    // Matchs du championnat (site FFVolley) qui n’ont pas encore de match dans l’app : affichés tels quels, sans copie.
    const fixtures = LG ? LG.calendarFixtures() : [];
    const byDay = {};
    q.matchList().forEach((m) => { if (m.date && !byDay[m.date]) byDay[m.date] = { m }; });
    fixtures.forEach((x) => { if (!byDay[x.f.date]) byDay[x.f.date] = { x }; });
    const next = q.upcoming().map((m) => ({ key: m.id, date: m.date, time: m.time || "", m }))
      .concat(fixtures.filter((x) => x.upcoming).map((x) => ({ key: x.f.code, date: x.f.date, time: x.f.time, x })))
      .sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
    const lead = (new Date(cur.y, cur.mo, 1).getDay() + 6) % 7; // semaines du lundi au dimanche
    const n = new Date(cur.y, cur.mo + 1, 0).getDate();
    const cells = Array.from({ length: lead }, () => null).concat(Array.from({ length: n }, (_, i) => isoDay(cur.y, cur.mo, i + 1)));
    const move = (k) => { const d = new Date(cur.y, cur.mo + k, 1); setCur({ y: d.getFullYear(), mo: d.getMonth() }); };
    const month = new Intl.DateTimeFormat("fr-FR", { month: "long", year: "numeric" }).format(new Date(cur.y, cur.mo, 1));
    const openMatch = (m) => go({ view: "match", matchId: m.id }); // un match à venir a sa page : compo, consignes, infos
    const openEntry = (e) => (e.x ? openSheet({ type: "team", team: e.x.opp }) : openMatch(e.m));
    // Un jour vide : match à venir s’il est dans le futur, sinon match déjà joué à enregistrer.
    const addOn = (day) => openSheet({ type: "match-form", preset: { date: day }, upcoming: !day || day > today });
    const soon = (k) => (k === 0 ? "Aujourd’hui" : k === 1 ? "Demain" : "J-" + k);
    return html`<section class="card cal">
      <div class="cal-head">
        <h2 class="h-sec">Calendrier</h2>
        <div class="cal-nav">
          <button type="button" class="icon-btn" onClick=${() => move(-1)} aria-label="Mois précédent"><${Icon} name="back" size=${18} /></button>
          <span class="cal-month" aria-live="polite">${month}</span>
          <button type="button" class="icon-btn" onClick=${() => move(1)} aria-label="Mois suivant"><${Icon} name="next" size=${18} /></button>
        </div>
      </div>
      <div class="cal-grid">
        ${WEEKDAYS.map((w, i) => html`<span key=${"w" + i} class="cal-wd" aria-hidden="true">${w}</span>`)}
        ${cells.map((day, i) => {
          if (!day) return html`<span key=${"b" + i} class="cal-day blank"></span>`;
          const e = byDay[day];
          const opp = e ? (e.x ? e.x.opp : e.m.opponent) : "";
          const up = !!e && (e.x ? e.x.upcoming : q.isUpcoming(e.m));
          const label = fmtDate(day, { weekday: "long", day: "numeric", month: "long" })
            + (e ? " : " + q.us() + " – " + opp + (up ? ", à venir" : "") : store.readOnly ? "" : ", ajouter un match");
          return html`<button type="button" key=${day} class=${cx("cal-day", day === today && "today", day < today && "past", e && (up ? "up" : "played"))}
            disabled=${!e && store.readOnly} aria-label=${label} title=${e ? q.us() + " – " + opp : ""} onClick=${() => (e ? openEntry(e) : addOn(day))}>${Number(day.slice(8))}</button>`;
        })}
      </div>
      <div class="cal-legend" aria-hidden="true"><span><i class="lg-played"></i>Joué</span><span><i class="lg-up"></i>À venir</span><span><i class="lg-today"></i>Aujourd’hui</span></div>
      <div class="cal-next">
        <h3 class="h-sub">À venir</h3>
        ${next.length ? html`<ul class="next-list">${next.slice(0, 5).map((e) => {
          const k = daysUntil(e.date), m = e.m, x = e.x;
          const detail = x
            ? [fmtDate(e.date, { weekday: "long" }) + (e.time ? " " + fmtTime(e.time) : ""), x.home ? "Domicile" : "Extérieur", x.gym]
            : [fmtDate(e.date, { weekday: "long" }) + (e.time ? " " + fmtTime(e.time) : ""), venueLabel(m.venue), m.competition];
          const fx = x ? x.f : LG ? LG.fixtureFor(m) : null; // SportEasy n’a pas la même date : la page du match demande laquelle garder
          return html`<li key=${e.key}><button type="button" class="next-row" onClick=${() => openEntry(e)}>
            <span class="next-date"><b>${Number(e.date.slice(8))}</b><small>${fmtDate(e.date, { month: "short" })}</small></span>
            <span class="next-main"><b><${TeamLogo} name=${x ? x.opp : m.opponent} size=${20} />${x ? x.opp : m.opponent}${x && x.rank ? html` <span class="rank-chip sm">${LG.ordinal(x.rank)}</span>` : null}</b><small>${detail.filter(Boolean).join(" · ")}</small>${fx && fx.se ? html`<span class="se-chip">Autre date sur SportEasy</span>` : null}</span>
            <span class="next-in">${soon(k)}</span>
          </button></li>`; })}</ul>`
          : html`<p class="muted small">Aucun match prévu. Ajoute le prochain : toute l’équipe verra la date.</p>`}
        ${next.length > 5 ? html`<button type="button" class="linkish small" onClick=${() => go({ view: "league" })}>Tout le calendrier du championnat</button>` : null}
        ${!store.readOnly && html`<button type="button" class="btn primary sm" onClick=${() => addOn("")}><${Icon} name="plus" size=${16} />${fixtures.length ? "Ajouter un autre match (amical…)" : "Ajouter un match à venir"}</button>`}
      </div>
    </section>`;
  }

  /* ---------- Match du jour : en grand, au-dessus des matchs joués, sur un fond animé ---------- */
  function TodayCard({ m, go }) {
    const P = root.StatorPrep;
    const start = C.matchStart(m), opens = C.entryOpensAt(m);
    const mins = start ? Math.round((start.getTime() - Date.now()) / 60000) : null;
    const hhmm = (d) => String(d.getHours()).padStart(2, "0") + ":" + String(d.getMinutes()).padStart(2, "0");
    const until = mins == null ? "" : mins <= 0 ? "Match en cours" : mins < 60 ? "Coup d’envoi dans " + mins + " min"
      : "Coup d’envoi dans " + Math.floor(mins / 60) + " h" + (mins % 60 ? " " + String(mins % 60).padStart(2, "0") : "");
    const warm = P.warmup(m.time), LG = root.StatorLeague, info = LG ? LG.fixtureInfo(m) : null;
    const when = [m.time ? "Match à " + fmtTime(m.time) : "Heure à préciser", info && info.meet ? "rendez-vous " + fmtTime(info.meet) : warm ? "échauffement " + fmtTime(warm) : "",
      info && info.gym ? info.gym.name : venueLabel(m.venue), m.competition].filter(Boolean).join(" · ");
    const open = () => go({ view: "match", matchId: m.id });
    return html`<section class="today-hero" aria-label=${"Match du jour : " + q.us() + " contre " + m.opponent}>
      <${U.ShaderBg} />
      <div class="today-in">
        <div class="today-top"><span class="today-badge">Match du jour</span><span class="today-when">${when}</span></div>
        <div class="board today-board">
          <span class="board-team"><${TeamLogo} us size=${48} />${q.us()}</span>
          <span class="today-vs">VS</span>
          <span class="board-team opp">${m.opponent}<${TeamLogo} name=${m.opponent} size=${48} /></span>
        </div>
        <p class="today-state">${until}${opens ? html`${until ? " · " : ""}saisie des stats dès <b>${fmtTime(hhmm(opens))}</b>` : null}</p>
        <div class="hero-actions">
          <button class="btn primary" onClick=${open}><${Icon} name="flag" size=${18} />${P.hasPrep(m) ? "Consignes et compo du coach" : "Voir le match"}</button>
          <button class="btn on-band-ghost" onClick=${open}><${Icon} name="pin" size=${18} />Infos pratiques</button>
        </div>
      </div>
    </section>`;
  }

  /* ---------- Prochain match (pas aujourd’hui) : en tête de l’accueil, avec ce que le coach a préparé ---------- */
  /* m : match de l’app ; x : match du championnat (site FFVolley) qui n’a pas encore de match dans l’app. */
  function NextCard({ m, x, go, openSheet }) {
    const P = root.StatorPrep, LG = root.StatorLeague;
    const date = m ? m.date : x.f.date, time = m ? m.time : x.f.time, opp = m ? m.opponent : x.opp;
    const k = daysUntil(date);
    const info = m && LG ? LG.fixtureInfo(m) : null;
    const where = m ? (info && info.gym ? info.gym.name : venueLabel(m.venue)) : [x.home ? "Domicile" : "Extérieur", x.gym].filter(Boolean).join(" · ");
    const when = [fmtDate(date, { weekday: "long", day: "numeric", month: "long" }) + (time ? " · " + fmtTime(time) : ""), where, m ? m.competition : ""].filter(Boolean).join(" · ");
    const nc = m ? (m.consignes || []).length : 0, nl = m ? (m.lineups || []).length : 0;
    const prep = m ? [nc ? plural(nc, "consigne", "consignes") : "consignes pas encore écrites", nl ? (nl > 1 ? nl + " compos" : "compo prête") : "compo pas encore faite"]
      : ["Match du championnat" + (x.rank ? " · adversaire " + LG.ordinal(x.rank) : ""), "pas encore préparé dans l’app"];
    const open = () => go({ view: "match", matchId: m.id });
    const prepare = () => go({ view: "match", matchId: LG.createFromFixture(x.f).id }); // crée le match de l’app : compo, consignes, infos
    // Même fond en dégradé animé que le match du jour, en un peu plus compact.
    return html`<section class="today-hero next-hero" aria-label=${"Prochain match : " + q.us() + " contre " + opp}>
      <${U.ShaderBg} />
      <div class="today-in">
        <div class="today-top"><span class="today-badge next">Prochain match · ${k === 0 ? "aujourd’hui" : k === 1 ? "demain" : "J-" + k}</span><span class="today-when">${when}</span></div>
        <div class="board today-board">
          <span class="board-team"><${TeamLogo} us size=${40} />${q.us()}</span>
          <span class="today-vs">VS</span>
          <span class="board-team opp">${opp}<${TeamLogo} name=${opp} size=${40} /></span>
        </div>
        <p class="today-state">${prep.join(" · ")}</p>
        <div class="hero-actions">
          ${m ? html`<button class="btn primary" onClick=${open}><${Icon} name="flag" size=${18} />${P.hasPrep(m) ? "Consignes et compo" : "Voir le match"}</button>
            <button class="btn on-band-ghost" onClick=${open}><${Icon} name="pin" size=${18} />Infos pratiques</button>`
            : html`${!store.readOnly && html`<button class="btn primary" onClick=${prepare}><${Icon} name="grid" size=${18} />Préparer ce match (compo, consignes)</button>`}
            <button class="btn on-band-ghost" onClick=${() => openSheet({ type: "team", team: x.opp })}><${Icon} name="pin" size=${18} />Salle et adversaire</button>`}
        </div>
      </div>
    </section>`;
  }

  function Home({ me, go, openSheet }) {
    const [stepsOff, setStepsOff] = useState(() => lsGet("asvp-stator-steps", false));
    const list = q.played();
    const [first, ...rest] = list;
    // Match du jour en grand ; sinon le prochain match, en tête, pour trouver consignes et compo en un clic.
    const todays = q.upcoming().filter((m) => m.date === C.todayIso());
    // Le plus proche entre les matchs de l’app et ceux du championnat pas encore créés dans l’app.
    const LG = root.StatorLeague, today = C.todayIso();
    const nextUp = q.upcoming().filter((m) => m.date > today).map((m) => ({ key: m.date + (m.time || ""), m }))
      .concat((LG ? LG.calendarFixtures() : []).filter((x) => x.upcoming && x.f.date >= today).map((x) => ({ key: x.f.date + (x.f.time || ""), x })))
      .sort((a, b) => a.key.localeCompare(b.key))[0] || null;
    if (!q.roster().length) {
      return html`<div class="page">
        <section class="card onboard">
          <h1 class="h-page">Bienvenue sur ${C.TEAM.app}</h1>
          <p>Les stats de match de l’équipe, saisies en quelques minutes sur téléphone, sans tableur. Pour commencer, ajoute l’effectif.</p>
          <div class="row-btns">
            <button class="btn primary" onClick=${() => go({ view: "team" })}>Saisir l’effectif</button>
          </div>
        </section>
      </div>`;
    }
    return html`<div class="page wide">
      <div class="page-head">
        <div><h1 class="h-page">Matchs</h1>${list.length ? html`<p class="muted">${plural(list.length, "match joué", "matchs joués")}, du plus récent au plus ancien.</p>` : null}</div>
      </div>
      ${!me && html`<section class="card who-card">
        <h2 class="h-sec">Qui es-tu ?</h2>
        <p class="muted">Ton nom sert à ouvrir ta fiche. Il reste mémorisé sur cet appareil.</p>
        <${WhoGrid} me=${me} onPick=${(id) => openSheet({ type: "who-picked", id })} />
      </section>`}
      ${!stepsOff && html`<${Steps} onClose=${() => { setStepsOff(true); lsSet("asvp-stator-steps", true); }} />`}
      ${todays.map((m) => html`<${TodayCard} key=${m.id} m=${m} go=${go} />`)}
      ${!todays.length && nextUp ? html`<${NextCard} m=${nextUp.m} x=${nextUp.x} go=${go} openSheet=${openSheet} />` : null}
      <div class="home-layout">
        <div class="hl-first">${first ? html`<${MatchCard} m=${first} me=${me} go=${go} openSheet=${openSheet} featured />` : html`<section class="card empty-state">
          <h2 class="h-sec">Aucun match joué pour l’instant</h2>
          <p>Ajoute le prochain match dans le calendrier.</p>
        </section>`}</div>
        <aside class="hl-cal" aria-label="Calendrier des matchs"><${Calendar} go=${go} openSheet=${openSheet} /></aside>
        ${rest.length ? html`<div class="hl-rest">${rest.map((m) => html`<${MatchCard} key=${m.id} m=${m} me=${me} go=${go} openSheet=${openSheet} />`)}</div>` : null}
      </div>
    </div>`;
  }

  /* ---------- Formulaire de match (création et modification) ---------- */
  /* upcoming : match à venir (calendrier) ; on ne demande que la date, l’heure, l’adversaire, le type et le lieu. */
  function MatchForm({ m, preset, upcoming, onDone, onDelete }) {
    const editing = !!m;
    const p = preset || {};
    const roster = q.roster();
    const activeIds = q.active().map((x) => x.id);
    const past = q.played().filter((x) => !m || x.id !== m.id);
    const lastSquad = past.length && Array.isArray(past[0].squad) && past[0].squad.length ? past[0].squad : null;
    const [opp, setOpp] = useState(m ? m.opponent : p.opponent || "");
    const [date, setDate] = useState(m ? m.date || "" : p.date != null ? p.date : upcoming ? "" : C.todayIso());
    const [time, setTime] = useState(m ? m.time || "" : p.time || "");
    const [venue, setVenue] = useState(m ? m.venue || "" : p.venue != null ? p.venue : "dom");
    const [comp, setComp] = useState(m ? m.competition || "" : p.competition || "Départementale");
    const [video, setVideo] = useState(m ? m.video || "" : "");
    const [videoKind, setVideoKind] = useState(m ? m.videoKind || (m.video ? "lien" : "") : "");
    const [videoNote, setVideoNote] = useState(m ? m.videoNote || "" : "");
    const [setVideos, setSetVideos] = useState(() => { const v = (m && m.setVideos) || []; return [0, 1, 2, 3, 4].map((i) => v[i] || ""); });
    const [setLinks, setSetLinks] = useState(() => Math.max(3, ((m && m.setVideos) || []).length, C.matchSetCount(m || {})));
    const [noData, setNoData] = useState(m ? !!m.noData : !!p.noData);
    const [squad, setSquad] = useState(() => (m && Array.isArray(m.squad) && m.squad.length ? m.squad.slice() : activeIds));
    const init = C.matchSets(m || {});
    const [rows, setRows] = useState(() => [0, 1, 2, 3, 4].map((i) => (init[i] ? { a: String(init[i].a), o: String(init[i].o) } : { a: "", o: "" })));
    const r0 = m && m.result ? m.result : null;
    const [ra, setRa] = useState(r0 ? String(r0.a) : "");
    const [ro, setRo] = useState(r0 ? String(r0.o) : "");
    const [err, setErr] = useState("");
    const sets = rows.map((x) => ({ a: parseInt(x.a, 10), o: parseInt(x.o, 10) })).filter((x) => Number.isFinite(x.a) && Number.isFinite(x.o));
    const fromSets = sets.length ? C.matchResult({ sets }) : null;
    // Joueurs proposés : l’effectif actif, plus ceux d’un ancien match qui ont été retirés depuis.
    const choices = roster.filter((x) => x.active !== false || squad.indexOf(x.id) >= 0);
    const uniq = (arr) => arr.filter((v, i) => v && arr.findIndex((w) => C.norm(w) === C.norm(v)) === i);
    const opponents = uniq(past.map((x) => x.opponent));
    // L’équipe ne joue que deux sortes de matchs : départementale (domicile ou extérieur) et amical.
    const TYPES = [["Départementale", "Match départemental", "À domicile ou à l’extérieur"], ["Amical", "Match amical", "Hors championnat"]];
    const isType = (k) => C.norm(comp) === C.norm(k);
    const toggle = (id) => setSquad(squad.indexOf(id) >= 0 ? squad.filter((x) => x !== id) : squad.concat([id]));
    // Joueurs décochés qui ont déjà une fiche remplie : elle reste en base mais ne compte plus.
    const setAside = editing ? roster.filter((x) => squad.indexOf(x.id) < 0 && C.isFilled(q.doc(m.id, x.id))) : [];
    const submit = (e) => {
      e.preventDefault();
      if (!opp.trim()) { setErr("Indique le nom de l’adversaire."); return; }
      if (upcoming && !date) { setErr("Indique la date du match."); return; }
      const res = upcoming || fromSets ? null : (Number.isFinite(parseInt(ra, 10)) && Number.isFinite(parseInt(ro, 10)) ? { a: parseInt(ra, 10), o: parseInt(ro, 10) } : null);
      if (noData && !sets.length && !res) { setErr("Renseigne le score : le détail des sets, ou au moins le résultat en sets."); return; }
      if (!upcoming && !noData && choices.length && !squad.length) { setErr(C.g("Coche au moins un joueur du match.", "Coche au moins une joueuse du match.")); return; }
      if (!noData && videoKind === "lien" && !/^https?:\/\//i.test(video.trim())) { setErr("Colle le lien complet de la vidéo, qui commence par https://"); return; }
      const perSet = setVideos.slice(0, setLinks).map((x) => x.trim());
      if (!noData && videoKind === "sets") {
        if (!video.trim() && !perSet.some(Boolean)) { setErr("Colle la playlist, ou au moins le lien d’un set."); return; }
        if ([video.trim()].concat(perSet).some((x) => x && !/^https?:\/\//i.test(x))) { setErr("Les liens doivent commencer par https://"); return; }
      }
      const order = roster.map((x) => x.id);
      const doc = Object.assign({}, m || { id: C.uid("m-"), createdAt: new Date().toISOString() }, {
        opponent: opp.trim(), date, time, venue, competition: comp.trim(), sets: upcoming ? [] : sets, result: res, noData,
        videoKind: noData ? "" : videoKind,
        video: !noData && (videoKind === "lien" || videoKind === "sets") ? video.trim() : "",
        setVideos: !noData && videoKind === "sets" ? perSet : [],
        videoNote: !noData && videoKind === "discord" ? videoNote.trim() : "",
        squad: noData ? [] : squad.slice().sort((a, b) => order.indexOf(a) - order.indexOf(b)), updatedAt: new Date().toISOString(),
      });
      api.saveMatch(doc);
      // Match du championnat : une nouvelle date ou heure devient aussi la correction du match de la poule.
      const LG = root.StatorLeague, f = editing && LG && LG.canFix() ? LG.fixtureFor(m) : null;
      if (f && !f.sets.length && date && (date !== f.date || time !== f.time)) {
        LG.saveFix(f, { date, time }, false).then((e2) => { if (e2) U.toast("Championnat non corrigé : " + e2); });
      }
      onDone(doc, !editing);
    };
    const setRow = (i, k, v) => setRows(rows.map((x, j) => (j === i ? Object.assign({}, x, { [k]: v.replace(/[^0-9]/g, "").slice(0, 2) }) : x)));
    const scoreFields = html`
      <div class="sets-grid">
        <span></span><span class="sg-h">${q.us()}</span><span class="sg-h">${opp.trim() || "Adv."}</span>
        ${rows.map((x, i) => html`<span class="sg-l" key=${"l" + i}>Set ${i + 1}</span>
          <input key=${"a" + i} id=${"f-s" + i + "a"} inputmode="numeric" aria-label=${"Set " + (i + 1) + " " + q.us()} value=${x.a} onInput=${(e) => setRow(i, "a", e.target.value)} />
          <input key=${"o" + i} id=${"f-s" + i + "o"} inputmode="numeric" aria-label=${"Set " + (i + 1) + " adversaire"} value=${x.o} onInput=${(e) => setRow(i, "o", e.target.value)} />`)}
      </div>
      ${fromSets ? html`<p class="muted">Résultat calculé : ${q.us()} ${fromSets.a}–${fromSets.o}</p>` : html`
        <div class="field"><span class="lbl"><b>Résultat en sets</b><small>Si tu n’as pas le détail des sets</small></span>
          <div class="res-inputs">
            <span>${q.us()}</span><input id="f-ra" inputmode="numeric" aria-label=${"Sets gagnés par " + q.us()} value=${ra} onInput=${(e) => setRa(e.target.value.replace(/[^0-3]/g, "").slice(0, 1))} />
            <span>–</span><input id="f-ro" inputmode="numeric" aria-label="Sets gagnés par l’adversaire" value=${ro} onInput=${(e) => setRo(e.target.value.replace(/[^0-3]/g, "").slice(0, 1))} /><span>${opp.trim() || "Adv."}</span>
          </div></div>`}`;
    const squadFields = choices.length ? html`<fieldset class="field">
        <legend><b>${upcoming ? C.g("Joueurs convoqués", "Joueuses convoquées") : C.g("Joueurs du match", "Joueuses du match")}</b><small>${squad.length} sur ${choices.length} · ${upcoming ? C.g("ils apparaissent", "elles apparaissent") + " dans la compo du coach" : C.g("ce sont eux", "ce sont elles") + " qui remplissent une fiche"}</small></legend>
        <div class="row-btns">
          <button type="button" class="btn ghost sm" onClick=${() => setSquad(activeIds)}>Tout l’effectif</button>
          ${lastSquad && html`<button type="button" class="btn ghost sm" onClick=${() => setSquad(lastSquad.slice())}>Comme au dernier match</button>`}
          <button type="button" class="btn ghost sm" onClick=${() => setSquad([])}>Personne</button>
        </div>
        <div class="squad-grid">
          ${choices.map((x) => { const on = squad.indexOf(x.id) >= 0; return html`<button type="button" key=${x.id} class=${cx("squad-chip", on && "on")} aria-pressed=${on} onClick=${() => { toggle(x.id); setErr(""); }}>
            <span class="squad-box" aria-hidden="true">${on ? html`<${Icon} name="check" size=${14} />` : null}</span>
            <span class="squad-name">${x.name}${q.posteLabel(x.id) ? html`<small>${q.posteLabel(x.id)}</small>` : null}</span></button>`; })}
        </div>
        ${setAside.length ? html`<small class="warn">Fiche mise de côté, plus comptée dans le match : ${setAside.map((x) => x.name).join(", ")}. Recoche pour la retrouver.</small>` : null}
      </fieldset>` : html`<p class="muted small">L’effectif est vide : ajoute les ${C.g("joueurs", "joueuses")} dans l’onglet Équipe pour choisir qui joue ce match.</p>`;
    return html`<form class="form" onSubmit=${submit}>
      <div class="field"><span class="lbl"><b>Type de match</b></span>
        <div class="type-pick" role="radiogroup" aria-label="Type de match">
          ${TYPES.map(([k, l, sub]) => html`<button type="button" key=${k} role="radio" aria-checked=${isType(k)} class=${cx("tpl", isType(k) && "on")} onClick=${() => setComp(k)}><b>${l}</b><small>${sub}</small></button>`)}
        </div>
        ${comp && !TYPES.some(([k]) => isType(k)) ? html`<small class="muted">Type enregistré : ${comp}. Choisis l’un des deux pour le remplacer.</small>` : null}
      </div>
      <div class="field"><label for="f-opp"><b>Adversaire</b></label>
        <input id="f-opp" data-autofocus list="f-opp-list" value=${opp} onInput=${(e) => { setOpp(e.target.value); setErr(""); }} placeholder="Nom du club adverse" autocomplete="off" />
        <datalist id="f-opp-list">${opponents.map((o) => html`<option key=${o} value=${o}></option>`)}</datalist></div>
      <div class="field-row">
        <div class="field"><label for="f-date"><b>Date</b></label><input id="f-date" type="date" value=${date} onInput=${(e) => { setDate(e.target.value); setErr(""); }} /></div>
        <div class="field"><label for="f-time"><b>Heure</b><small>Facultatif</small></label><input id="f-time" type="time" value=${time} onInput=${(e) => setTime(e.target.value)} /></div>
      </div>
      <div class="field"><span class="lbl"><b>Lieu</b></span>
        <div class="seg-ctl" role="group" aria-label="Lieu">
          ${[["dom", "Domicile"], ["ext", "Extérieur"]].map(([k, l]) => html`<button type="button" key=${k} class=${venue === k ? "on" : ""} aria-pressed=${venue === k} onClick=${() => setVenue(venue === k ? "" : k)}>${l}</button>`)}
        </div></div>
      ${upcoming ? html`<p class="muted small">Le match apparaît dans le calendrier et a sa page : compo, consignes et infos pratiques. Il rejoint la liste des matchs, et la saisie des stats ouvre, 3 h après le début du match.</p>${squadFields}` : html`
      <label class=${cx("nodata-toggle", noData && "on")} for="f-nodata">
        <input id="f-nodata" type="checkbox" checked=${noData} onChange=${(e) => { setNoData(e.target.checked); setErr(""); }} />
        <span><b>Pas de vidéo : score seulement</b>
          <small>Le match sera marqué <span class="nodata-badge sm">NO VIDEO / NO DATA</span> : on enregistre le score, sans fiches à remplir. Si la vidéo arrive plus tard, il suffira de décocher.</small></span>
      </label>
      ${noData ? null : squadFields}
      ${!noData && html`<fieldset class="field"><legend><b>Vidéo du match</b><small>Facultatif</small></legend>
        <div class="seg-ctl" role="group" aria-label="Vidéo du match">
          ${[["", "Aucune"], ["lien", "Match entier"], ["sets", "Une vidéo par set"], ["discord", "Fichier sur Discord"]].map(([k, l]) => html`<button type="button" key=${k || "aucune"} class=${videoKind === k ? "on" : ""} aria-pressed=${videoKind === k} onClick=${() => { setVideoKind(k); setErr(""); }}>${l}</button>`)}
        </div>
        ${videoKind === "lien" && html`<input id="f-video" type="url" inputmode="url" aria-label="Lien de la vidéo" value=${video} onInput=${(e) => { setVideo(e.target.value); setErr(""); }} placeholder="https://youtu.be/…" autocomplete="off" />
          ${U.youtubeList(video) && !U.youtubeEmbed(video) ? html`<small class="warn">C’est une playlist : si elle a une vidéo par set, choisis plutôt « Une vidéo par set » (la saisie montrera la vidéo du bon set).</small>`
            : video.trim() && /^https?:\/\//i.test(video.trim()) && !U.youtubeEmbed(video) ? html`<small class="warn">Ce lien n’est pas reconnu comme une vidéo YouTube : il s’ouvrira simplement dans un nouvel onglet.</small>` : null}`}
        ${videoKind === "sets" && html`<div class="set-videos">
          <label for="f-video-pl"><b>Playlist YouTube</b><small>une vidéo par set, dans l’ordre (la vidéo du set 1 en premier)</small></label>
          <input id="f-video-pl" type="url" inputmode="url" value=${video} onInput=${(e) => { setVideo(e.target.value); setErr(""); }} placeholder="https://youtube.com/playlist?list=…" autocomplete="off" />
          ${video.trim() && !U.youtubeList(video) ? html`<small class="warn">Ce lien n’est pas une playlist YouTube : colle plutôt un lien par set ci-dessous.</small>` : null}
          <p class="muted small">Ou un lien par set (il passe avant la playlist pour ce set) :</p>
          ${Array.from({ length: setLinks }, (_, i) => html`<div class="set-video-row" key=${i}><label for=${"f-sv-" + i}>Set ${i + 1}</label>
            <input id=${"f-sv-" + i} type="url" inputmode="url" value=${setVideos[i]} onInput=${(e) => { const v = setVideos.slice(); v[i] = e.target.value; setSetVideos(v); setErr(""); }} placeholder="https://youtu.be/…" autocomplete="off" /></div>`)}
          ${setLinks < 5 ? html`<button type="button" class="btn ghost sm" onClick=${() => setSetLinks(setLinks + 1)}><${Icon} name="plus" size=${14} />Set ${setLinks + 1}</button>` : null}
        </div>`}
        ${videoKind === "discord" && html`<input id="f-video-note" aria-label="Nom du fichier sur Discord" value=${videoNote} onInput=${(e) => setVideoNote(e.target.value)} placeholder=${"Nom du fichier (facultatif), ex. : " + C.slug(q.us()) + "-match.mp4"} autocomplete="off" />
          <small class="muted">La vidéo est un fichier enregistré sur Discord : l’app garde seulement cette mention.</small>`}
      </fieldset>`}
      ${editing || noData || sets.length || ra || ro
        ? html`<fieldset class="field"><legend><b>Score des sets</b><small>${noData ? "Obligatoire : le détail des sets, ou au moins le résultat en sets." : "Facultatif, mais il permet de vérifier les stats saisies."}</small></legend>${scoreFields}</fieldset>`
        : html`<details class="score-later"><summary>Le match est déjà joué ? Renseigner le score</summary>
            <p class="muted small">Sinon, tu pourras l’ajouter après le match avec le bouton « Modifier ».</p>${scoreFields}</details>`}`}
      ${err && html`<p class="form-err" role="alert">${err}</p>`}
      <div class="row-btns end">
        ${upcoming && editing && onDelete && html`<button type="button" class="btn ghost" onClick=${onDelete}><${Icon} name="trash" size=${16} />Supprimer</button>`}
        <button class="btn primary" type="submit">${upcoming ? (editing ? "Enregistrer" : "Ajouter au calendrier") : editing ? "Enregistrer le match" : "Créer le match"}</button>
      </div>
    </form>`;
  }

  /* ---------- Onglet « Nouveau match » ---------- */
  function NewMatch({ go }) {
    if (store.readOnly) {
      return html`<div class="page"><p class="notice ro">Tu consultes l’app en lecture seule : tu ne peux pas créer de match.</p></div>`;
    }
    return html`<div class="page">
      <div class="tuto-head">
        <span class="eyebrow">Nouveau match</span>
        <h1 class="h-page">Créer un match</h1>
        <p class="lead">Match départemental ou amical : complète les infos, coche les ${C.g("joueurs", "joueuses")} du match, puis ${C.g("chacun", "chacune")} remplit sa fiche.</p>
      </div>
      <section class="card">
        <${MatchForm} preset=${{ competition: "Départementale", venue: "dom" }}
          onDone=${(doc) => { U.toast("Match créé : " + q.us() + " – " + doc.opponent + "."); go({ view: "match", matchId: doc.id }); }} />
      </section>
    </div>`;
  }

  /* ---------- Compléter un match avec la feuille Excel du coach ---------- */
  const MERGE_LABELS = {
    new: ["Importée", "Pas de fiche dans l’app : la fiche de l’Excel est ajoutée."],
    same: ["Identique", "Mêmes chiffres dans l’app et dans l’Excel."],
    update: ["Mise à jour", "Fiche venue d’un import précédent : remplacée par cette version de l’Excel."],
    conflict: ["ATTENTION", "Différente de la saisie de l’app : rien n’est écrasé, " + C.g("le joueur choisira.", "la joueuse choisira.")],
    refused: ["Déjà tranchée", C.g("Le joueur", "La joueuse") + " a déjà gardé sa saisie face à cette version de l’Excel."],
    ignore: ["Ignorée", C.g("Pas associée à un joueur de l’effectif.", "Pas associée à une joueuse de l’effectif.")],
  };
  function ExcelMerge({ m, onDone }) {
    const [state, setState] = useState({ step: "pick" });
    const [assign, setAssign] = useState({});
    const [useScore, setUseScore] = useState(true);
    const roster = q.roster();
    const autoId = (p) => { const hit = roster.find((r) => C.norm(r.name) === C.norm(p.name) || C.norm(r.name) === C.norm(p.sheet)); return hit ? hit.id : ""; };
    const onFile = async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      setState({ step: "reading", file: file.name });
      try {
        const res = await root.StatorIO.readWorkbookFile(file);
        if (!res.players.length) { setState({ step: "pick", error: "Aucune feuille " + C.g("joueur", "joueuse") + " reconnue. Le fichier doit suivre le modèle " + q.us() + " (« Services » en B3, « Attaques » en B24)." }); return; }
        setAssign({});
        setState({ step: "preview", file: file.name, res });
      } catch (err) {
        setState({ step: "pick", error: "Lecture impossible : vérifie qu’il s’agit d’un fichier .xlsx et que tu es " + C.g("connecté", "connectée") + " à Internet." });
      }
    };
    if (state.step !== "preview") {
      return html`<div class="import">
        <p>Choisis la feuille de match Excel du coach. ${C.g("Les joueurs qui ont rempli l’Excel sont ajoutés à ce match, et ceux", "Les joueuses qui ont rempli l’Excel sont ajoutées à ce match, et celles")} qui ont saisi dans l’app gardent leur fiche.</p>
        <label class="file-drop" for="merge-file"><${Icon} name="up" /><span>${state.step === "reading" ? "Lecture de " + state.file + "…" : "Choisir le fichier .xlsx"}</span></label>
        <input id="merge-file" type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange=${onFile} class="sr-only" />
        ${state.error && html`<p class="form-err" role="alert">${state.error}</p>`}
      </div>`;
    }
    const res = state.res;
    const rows = res.players.filter((p) => p.filled).map((p) => {
      const pid = assign[p.sheet] !== undefined ? assign[p.sheet] : autoId(p);
      if (!pid) return { p, pid: "", kind: "ignore", unknown: !autoId(p) };
      const doc = q.doc(m.id, pid);
      let kind;
      if (!doc || !C.isFilled(doc)) kind = "new";
      else if (C.sameExcelSets(doc.sets, p.sets)) kind = "same";
      else if (doc.source === "excel") kind = "update";
      else if (doc.excel && doc.excel.status === "refused" && C.sameExcelSets(doc.excel.sets, p.sets)) kind = "refused";
      else kind = "conflict";
      return { p, pid, doc, kind, unknown: !autoId(p) };
    });
    const used = rows.map((r) => r.pid).filter(Boolean);
    const appOnly = q.statsOf(m.id).filter((d) => C.isFilled(d) && used.indexOf(d.playerId) < 0);
    const canScore = !C.matchSets(m).length && res.scores && res.scores.length;
    const count = (k) => rows.filter((r) => r.kind === k).length;
    const apply = () => {
      const now = new Date().toISOString();
      rows.forEach((r) => {
        if (r.kind === "ignore" || r.kind === "refused") return;
        const id = C.statId(m.id, r.pid);
        if (r.kind === "new" || r.kind === "update") {
          api.saveStats({ id, matchId: m.id, playerId: r.pid, sets: C.withAppOnly(r.p.sets, r.doc && r.doc.sets), bilan: C.clone(r.p.bilan), source: "excel", excel: null, updatedAt: now }, true);
        } else if (r.kind === "same") {
          // Mêmes chiffres : on complète seulement les bilans vides.
          const next = C.clone(r.doc);
          next.bilan = Object.assign({ pp: "", pm: "", cp: "", cm: "" }, next.bilan);
          let changed = false;
          ["pp", "pm", "cp", "cm"].forEach((k) => { if (!(next.bilan[k] || "").trim() && (r.p.bilan[k] || "").trim()) { next.bilan[k] = r.p.bilan[k]; changed = true; } });
          if (next.excel && next.excel.status === "pending") { next.excel = null; changed = true; }
          if (changed) { next.updatedAt = now; api.saveStats(next, true); }
        } else if (r.kind === "conflict") {
          const next = C.clone(r.doc);
          next.excel = { status: "pending", sets: C.clone(r.p.sets), bilan: C.clone(r.p.bilan), file: state.file, at: now.slice(0, 10) };
          next.updatedAt = now;
          api.saveStats(next, true);
        }
      });
      // Les joueurs de l’Excel ont joué : on les ajoute aux joueurs du match ; et le score si l’app ne l’a pas.
      const squad = Array.isArray(m.squad) ? m.squad.slice() : [];
      let matchChanged = false;
      if (squad.length) used.forEach((pid) => { if (squad.indexOf(pid) < 0) { squad.push(pid); matchChanged = true; } });
      const patch = { squad };
      if (canScore && useScore) { patch.sets = res.scores.map((s) => ({ a: s.a, o: s.o })); patch.result = null; matchChanged = true; }
      if (matchChanged) api.saveMatch(Object.assign({}, m, patch, { updatedAt: now }));
      onDone({ added: count("new") + count("update"), conflicts: count("conflict") });
    };
    return html`<div class="import merge">
      <p class="muted small">Fichier : ${state.file}. Les fiches remplies dans l’app ne sont jamais écrasées : en cas de différence, ${C.g("le joueur", "la joueuse")} verra un message ATTENTION et choisira.</p>
      <ul class="merge-list">
        ${rows.map((r) => {
          const [label, help] = MERGE_LABELS[r.kind];
          return html`<li key=${r.p.sheet} class=${"merge-row " + r.kind}>
            <div class="merge-who"><b>${r.p.name}</b><small>${U.plural(r.p.actions, "action", "actions")} dans l’Excel${C.hasBilan(r.p) ? " · bilan" : ""}</small></div>
            ${r.unknown ? html`<select aria-label=${C.g("Joueur", "Joueuse") + " correspondant à " + r.p.name} value=${r.pid} onChange=${(e) => setAssign(Object.assign({}, assign, { [r.p.sheet]: e.target.value }))}>
              <option value="">Ignorer</option>${roster.map((x) => html`<option key=${x.id} value=${x.id}>${x.name}</option>`)}</select>` : null}
            <div class="merge-status"><span class=${"merge-chip " + r.kind}>${label}</span><small>${help}</small></div>
          </li>`;
        })}
      </ul>
      ${appOnly.length ? html`<p class="small">Conservées telles quelles (saisies dans l’app, absentes de l’Excel) : ${appOnly.map((d) => q.name(d.playerId)).join(", ")}.</p>` : null}
      ${canScore ? html`<label class="nodata-toggle" for="merge-score"><input id="merge-score" type="checkbox" checked=${useScore} onChange=${(e) => setUseScore(e.target.checked)} />
        <span><b>Remplir aussi le score des sets</b><small>Lu dans l’Excel : ${res.scores.map((s) => s.a + "–" + s.o).join(" · ")}</small></span></label>` : null}
      <div class="row-btns end">
        <button class="btn ghost" onClick=${() => setState({ step: "pick" })}>Choisir un autre fichier</button>
        <button class="btn primary" onClick=${apply}>Appliquer</button>
      </div>
    </div>`;
  }

  /* ---------- Aide d’une compétence ---------- */
  function SkillHelp({ sk }) {
    const s = C.SKILL[sk];
    const order = Object.keys(s.outcomes);
    return html`<div class="help">
      <p class="help-scope"><b>Ce qu’on compte :</b> ${s.scope}</p>
      <ul class="defs">
        ${order.map((o) => { const oc = s.outcomes[o]; return html`<li key=${o} class=${"def l" + oc.lvl}>
          <div class="def-h"><b>${oc.label}</b>${oc.pt ? html`<span class=${cx("tile-pt inline", oc.pt > 0 ? "plus" : "minus")}>${oc.pt > 0 ? "+1 point marqué" : "−1 faute"}</span>` : null}</div>
          <p>${oc.def}</p></li>`; })}
      </ul>
      ${s.situations.length ? html`<p class="help-sit"><b>Situations :</b> on note aussi ce que l’adversaire envoie. ${s.situations.map((x, i) => html`<span key=${x.n}>${i ? " · " : ""}<b>${x.label}</b> : ${x.sub}</span>`)}. Le taux par situation s’affiche dans le bilan.</p>` : null}
      ${s.hasPostes && html`<div class="help-court"><p><b>Postes :</b> on note à quel poste la passe est destinée (4, 3, 2, 6 ou 1) ou d’où part l’attaque (4, 3 ou 2).</p><${U.Court} /></div>`}
      <p class="help-rate"><b>Taux de transformation :</b> ${s.rateText}.</p>
    </div>`;
  }

  /* ---------- Vue d’un match ---------- */
  function Completion({ comp, me, m, go }) {
    const mine = me ? comp.ps.find((p) => p.id === me) : null;
    const pr = progressOf(m, comp);
    if (m.closed) {
      const done = comp.ps.filter((p) => C.isFilled(p.doc));
      return html`<section class="card">
        <div class="block-head"><h2 class="h-sec">Saisies</h2><${ClosedBadge} /></div>
        <${ProgressBar} pr=${pr} comp=${comp} />
        <p>${U.plural(done.length, "fiche remplie", "fiches remplies")} sur ${comp.total} ${C.g("joueurs", "joueuses")} du match. Le match est marqué terminé : les points non notés ne sont pas comptabilisés.</p>
        <div class="chips">${done.map((p) => html`<span key=${p.id} class="chip done"><${Icon} name="check" size=${13} />${p.name}</span>`)}</div>
      </section>`;
    }
    return html`<section class="card">
      <div class="block-head"><h2 class="h-sec">Saisies</h2><span class="muted">${comp.done} sur ${comp.total} ${C.g("joueurs", "joueuses")}</span></div>
      <${ProgressBar} pr=${pr} comp=${comp} />
      <div class="chips">
        ${comp.ps.map((p) => html`<span key=${p.id} class=${cx("chip", C.isFilled(p.doc) ? "done" : "todo", p.doc && p.doc.excel && p.doc.excel.status === "pending" && "alert")}>
          ${C.isFilled(p.doc) && html`<${Icon} name=${p.doc.lockedAt ? "lock" : "check"} size=${13} />`}${p.name}</span>`)}
      </div>
      ${me && !store.readOnly && mine && !C.isFilled(mine.doc) && html`<div class="row-btns"><button class="btn primary" onClick=${() => go({ view: "entry", matchId: m.id })}>Saisir mes stats</button></div>`}
      <p class="muted small">${pr.complete ? "Toutes les fiches sont remplies : le match est complet." : "Si des " + C.g("joueurs", "joueuses") + " ne saisiront pas, « Marquer terminé » (en haut) arrête le suivi : l’écart avec le score sera compté comme points non notés."}</p>
    </section>`;
  }
  function ScoreCheck({ m, perSet, openForm }) {
    const sets = C.matchSets(m);
    if (!sets.length) {
      return html`<section class="card">
        <h2 class="h-sec">Score et stats</h2>
        <p class="muted">Renseigne le score des sets pour comparer le score avec les points notés dans les fiches.</p>
        ${!store.readOnly && html`<button class="btn ghost sm" onClick=${openForm}>Renseigner le score</button>`}
      </section>`;
    }
    const closed = !!m.closed;
    const totA = sets.reduce((t, s) => t + s.a, 0), totO = sets.reduce((t, s) => t + s.o, 0);
    const missing = sets.reduce((t, s, i) => t + Math.max(0, s.a - perSet[i].P) + Math.max(0, s.o - perSet[i].F), 0);
    return html`<section class="card">
      <h2 class="h-sec">${closed ? "Points notés et non notés" : "D’où viennent les points"}</h2>
      <p class="muted small">Comparaison du score avec les points notés dans les fiches (la « vérification avec score final » de l’Excel).</p>
      <div class="score-rows">
        ${sets.map((s, i) => {
          const P = perSet[i].P, F = perSet[i].F;
          return html`<div class="score-row" key=${i}>
            <div class="sr-head"><b>Set ${i + 1}</b><span>${s.a}–${s.o}</span></div>
            <div class="stack" role="img" aria-label=${"Set " + (i + 1) + " : " + P + " points notés, " + Math.max(0, s.a - P) + " non notés"}>
              <span class="stack-a" style=${{ flexGrow: Math.min(P, s.a) }}></span><span class="stack-b" style=${{ flexGrow: Math.max(0, s.a - P) }}></span>
            </div>
            ${closed
              ? html`<div class="sr-txt"><b>${q.us()} ${s.a} pts</b> : ${U.plural(P, "noté", "notés")} · ${U.plural(Math.max(0, s.a - P), "non noté", "non notés")}</div>
                  <div class="sr-txt"><b>${m.opponent} ${s.o} pts</b> : ${F} sur nos fautes notées · ${U.plural(Math.max(0, s.o - F), "non noté", "non notés")}</div>`
              : html`<div class="sr-txt"><b>${q.us()} ${s.a} pts</b> : ${P} sur nos actions saisies, ${s.a - P} sur fautes adverses ou non saisis</div>
                  <div class="sr-txt"><b>${m.opponent} ${s.o} pts</b> : ${F} sur nos fautes saisies, ${s.o - F} sur leurs actions ou non saisis</div>`}
            ${P > s.a || F > s.o ? html`<div class="sr-txt warn">Plus de points saisis que dans le score : une fiche est à vérifier.</div>` : null}
          </div>`;
        })}
        ${sets.length > 1 ? html`<div class="score-total"><b>Total des points</b><span>${q.us()} ${totA} – ${totO} ${m.opponent}</span></div>` : null}
      </div>
      ${closed && html`<p class="closed-note"><b>${missing} ${missing > 1 ? "points non notés" : "point non noté"}</b> sur ${totA + totO} (moments sans vidéo, ou fautes de l’adversaire, que la fiche ne note pas). Ils ne sont pas comptabilisés dans les stats.</p>`}
      <ul class="legend"><li><span class="sw stack-a"></span>${closed ? "Points notés" : "Points sur nos actions saisies"}</li><li><span class="sw stack-b"></span>${closed ? "Points non notés (non comptabilisés)" : "Fautes adverses ou non saisis"}</li></ul>
    </section>`;
  }
  function Opponent({ allSets, nSets }) {
    const o = C.opponentLine(allSets);
    const per = Array.from({ length: nSets }, (_, i) => C.opponentLine(allSets.map((s) => [s[i]])));
    const line = (label, k) => html`<tr><th scope="row" class="left">${label}</th>${per.map((x, i) => html`<td key=${i}>${x[k]}</td>`)}<td><b>${o[k]}</b></td></tr>`;
    const row = (label, rel, att) => {
      const t = rel + att;
      return html`<div class="opp-row">
        <div class="sr-head"><b>${label}</b><span>${t ? pct(att / t) + " lui laissent une attaque" : "Aucune donnée"}</span></div>
        ${t ? html`<div class="stack" role="img" aria-label=${rel + " relances, " + att + " attaques adverses"}>
          <span class="seg l2" style=${{ flexGrow: rel }}></span><span class="seg l3" style=${{ flexGrow: att }}></span></div>` : null}
        <div class="sr-txt">${plural(rel, "relance", "relances")} · ${plural(att, "attaque adverse", "attaques adverses")}</div>
      </div>`;
    };
    return html`<section class="card">
      <h2 class="h-sec">Ce qu’on laisse à l’adversaire</h2>
      <p class="muted small">Quand notre service ou notre attaque passe sans marquer : l’adversaire est-il réduit à relancer, ou peut-il attaquer ?</p>
      ${row("Après nos services", o.srvRel, o.srvAtt)}
      ${row("Après nos attaques", o.attRel, o.attAtt)}
      <ul class="legend"><li><span class="sw l2"></span>Relance adverse (incisif)</li><li><span class="sw l3"></span>Attaque adverse (cadeau)</li></ul>
      ${nSets ? html`<details class="data-view"><summary>Détail set par set</summary>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th scope="col" class="left"></th>${per.map((_, i) => html`<th scope="col" key=${i}>Set ${i + 1}</th>`)}<th scope="col">Total</th></tr></thead>
          <tbody>
            ${line("Après service : relances", "srvRel")}${line("Après service : attaques", "srvAtt")}
            ${line("Après attaque : relances", "attRel")}${line("Après attaque : attaques", "attAtt")}
          </tbody>
        </table></div></details>` : null}
    </section>`;
  }
  function Summary({ m, me, go, openSheet }) {
    const comp = completion(m.id);
    const filled = comp.ps.filter((p) => C.isFilled(p.doc));
    const allSets = filled.map((p) => C.setsArray(p.doc));
    const flat = [].concat.apply([], allSets);
    const sl = C.scoreLine(flat);
    const perSet = [0, 1, 2, 3, 4].map((i) => C.scoreLine(allSets.map((s) => s[i])));
    const conf = q.conflictsOf(m.id);
    return html`<div class="summary-grid"><div class="col">
      ${conf.length ? html`<section class="alert-box" role="alert">
        <div class="alert-head"><span class="alert-badge">ATTENTION</span><b>${conf.length > 1 ? conf.length + " fiches diffèrent" : "1 fiche diffère"} de l’Excel du coach</b></div>
        <p class="small">${C.g("Chaque joueur", "Chaque joueuse")} peut trancher dans sa fiche. Tu peux aussi le faire ici : touche un nom.</p>
        <div class="chips">${conf.map((d) => html`<button key=${d.id} class="chip alert" onClick=${() => openSheet({ type: "player", p: { id: d.playerId, name: q.name(d.playerId) }, m })}>${q.name(d.playerId)}</button>`)}</div>
      </section>` : null}
      <${Completion} comp=${comp} me=${me} m=${m} go=${go} />
      <section class="card">
        <h2 class="h-sec">L’équipe sur ce match</h2>
        <div class="kpis">
          <div class="kpi"><span class="kpi-l">Points marqués</span><span class="kpi-v">${sl.P}</span><span class="kpi-s">Attaque ${sl.pts.attaque} · Service ${sl.pts.service} · Bloc ${sl.pts.bloc}</span></div>
          <div class="kpi"><span class="kpi-l">Fautes</span><span class="kpi-v">${sl.F}</span><span class="kpi-s">Att. ${sl.flt.attaque} · Serv. ${sl.flt.service} · Récep. ${sl.flt.reception} · Passe ${sl.flt.passe}</span></div>
          <div class="kpi"><span class="kpi-l">Différence</span><span class=${cx("kpi-v", sl.diff > 0 && "pos", sl.diff < 0 && "neg")}>${signed(sl.diff)}</span><span class="kpi-s">Sur ${plural(filled.length, "fiche", "fiches")}</span></div>
        </div>
        <div class="meters">
          ${C.SKILLS.map((s) => { const r = C.sumSkill(flat, s.key), sit = s.situations.length ? U.colsText(s.key, flat) : ""; return html`<${Meter} key=${s.key} r=${r} label=${s.label} sub=${r.total ? r.ok + " " + U.agree(s.rateName, r.ok) + " sur " + r.total + (sit ? " · " + sit : "") : "Aucune action saisie"} />`; })}
        </div>
        <p class="muted small">Taux calculés sur l’ensemble des gestes du match (et non en moyenne des sets).</p>
      </section>
      </div><div class="col">
      <${ScoreCheck} m=${m} perSet=${perSet} openForm=${() => openSheet({ type: "match-form", m })} />
      <${Opponent} allSets=${allSets} nSets=${playedSets(m, allSets)} />
    </div></div>`;
  }
  /* Tableau joueurs × sets, comme les feuilles « STATS Points » et « STATS Taux de transformation » de l’Excel. */
  function SetDetail({ m, filled, nSets }) {
    const [k, setK] = useState("P");
    const opts = [{ k: "P", label: "Points marqués" }, { k: "F", label: "Points perdus" }, { k: "diff", label: "Différence" }]
      .concat(C.SKILLS.map((s) => ({ k: s.key, label: "Taux " + s.label.toLowerCase(), rate: true })));
    const d = opts.find((x) => x.k === k) || opts[0];
    const cols = Array.from({ length: nSets }, (_, i) => i);
    const all = filled.map((p) => ({ p, sets: C.setsArray(p.doc) }));
    const teamSet = (i) => all.map((x) => x.sets[i]);
    const cell = (sets) => {
      if (d.rate) {
        const r = C.sumSkill(sets, d.k);
        return r.total ? html`${pct(r.rate)}<small>${r.ok}/${r.total}</small>` : html`<span class="muted">–</span>`;
      }
      const v = C.scoreLine(sets)[d.k];
      return d.k === "diff" ? signed(v) : v;
    };
    const sc = C.matchSets(m);
    const withScore = (d.k === "P" || d.k === "F") && sc.length;
    const scoreOf = (s) => (d.k === "P" ? s.a : s.o);
    return html`<section class="card">
      <div class="block-head"><h2 class="h-sec">Détail set par set</h2><span class="muted small">Les tableaux des feuilles STATS de l’Excel</span></div>
      <div class="filter-row" role="group" aria-label="Statistique affichée">
        ${opts.map((o) => html`<button key=${o.k} class=${cx("pill sm", k === o.k && "on")} aria-pressed=${k === o.k} onClick=${() => setK(o.k)}>${o.label}</button>`)}
      </div>
      <div class="tbl-wrap"><table class="tbl">
        <thead><tr><th scope="col" class="left">${C.g("Joueur", "Joueuse")}</th>${cols.map((i) => html`<th scope="col" key=${i}>Set ${i + 1}</th>`)}<th scope="col">Match</th></tr></thead>
        <tbody>${all.map(({ p, sets }) => html`<tr key=${p.id}><th scope="row" class="left">${p.name}</th>
          ${cols.map((i) => html`<td key=${i}>${C.countActions(sets[i]) ? cell([sets[i]]) : html`<span class="muted" title="Pas de stat sur ce set">–</span>`}</td>`)}
          <td><b>${cell(sets)}</b></td></tr>`)}</tbody>
        <tfoot>
          <tr><th scope="row" class="left">Équipe</th>${cols.map((i) => html`<td key=${i}>${cell(teamSet(i))}</td>`)}<td>${cell([].concat.apply([], all.map((x) => x.sets)))}</td></tr>
          ${withScore ? html`<tr class="sub"><th scope="row" class="left">${d.k === "P" ? "Score " + q.us() : "Score " + m.opponent}</th>
              ${cols.map((i) => html`<td key=${i}>${sc[i] ? scoreOf(sc[i]) : "–"}</td>`)}<td>${sc.reduce((t, s) => t + scoreOf(s), 0)}</td></tr>
            <tr class="sub"><th scope="row" class="left">${m.closed ? "Points non notés (non comptabilisés)" : "Écart avec le score"}</th>
              ${cols.map((i) => html`<td key=${i}>${sc[i] ? scoreOf(sc[i]) - C.scoreLine(teamSet(i))[d.k] : "–"}</td>`)}
              <td>${sc.reduce((t, s) => t + scoreOf(s), 0) - C.scoreLine([].concat.apply([], all.map((x) => x.sets)))[d.k]}</td></tr>` : null}
        </tfoot>
      </table></div>
      <p class="muted small">${withScore
        ? (m.closed ? "Match terminé : les points non notés (moments sans vidéo, ou fautes de l’adversaire) ne sont pas comptabilisés."
          : d.k === "P" ? "Écart = points venus des fautes adverses ou d’actions non saisies." : "Écart = points marqués par l’adversaire sur ses propres actions, ou non saisis.")
        : d.rate ? C.SKILL[d.k].rateText + ", set par set et sur le match." : C.g("« – » : pas de stat sur ce set (joueur pas sur le terrain).", "« – » : pas de stat sur ce set (joueuse pas sur le terrain).")}</p>
    </section>`;
  }
  function Players({ m, openSheet }) {
    const [sel, setSel] = useState(0);
    const comp = completion(m.id);
    const filled = comp.ps.filter((p) => C.isFilled(p.doc));
    const nSets = Math.max(1, playedSets(m, filled.map((p) => C.setsArray(p.doc))));
    const rows = filled.map((p) => {
      const sets = C.setsArray(p.doc);
      const use = sel ? [sets[sel - 1]] : sets;
      return { p, use, sl: C.scoreLine(use) };
    }).filter((r) => !sel || r.sl.actions > 0).sort((a, b) => b.sl.P - a.sl.P || b.sl.diff - a.sl.diff || a.p.name.localeCompare(b.p.name));
    const maxD = Math.max(1, ...rows.map((r) => Math.abs(r.sl.diff)));
    const team = [].concat.apply([], rows.map((r) => r.use));
    const missing = comp.ps.filter((p) => !C.isFilled(p.doc));
    const skillsCols = ["service", "reception", "passe", "attaque", "bloc"];
    return html`
      <div class="filter-row" role="group" aria-label="Période">
        ${[0].concat(Array.from({ length: nSets }, (_, i) => i + 1)).map((n) => html`<button key=${n} class=${cx("pill", sel === n && "on")} aria-pressed=${sel === n} onClick=${() => setSel(n)}>${n ? "Set " + n : "Match entier"}</button>`)}
      </div>
      ${!rows.length ? html`<section class="card empty-state"><p>Personne n’a encore saisi ses stats pour ce match.</p></section>` : html`
      <section class="card">
        <h2 class="h-sec">Points et fautes</h2>
        <div class="tbl-wrap"><table class="tbl">
          <thead><tr><th scope="col" class="left">${C.g("Joueur", "Joueuse")}</th><th scope="col">Points</th><th scope="col">Fautes</th><th scope="col" class="left">+/−</th></tr></thead>
          <tbody>${rows.map(({ p, sl }) => html`<tr key=${p.id}>
            <th scope="row" class="left"><button class="linkish" onClick=${() => openSheet({ type: "player", p, m })}>${p.name}</button>${p.doc && p.doc.excel && p.doc.excel.status === "pending" ? html` <span class="alert-badge sm" title="Différences avec l’Excel à trancher">ATTENTION</span>` : null}
              <small>A ${sl.pts.attaque} · S ${sl.pts.service} · B ${sl.pts.bloc}</small></th>
            <td><b>${sl.P}</b></td><td>${sl.F}<small>A ${sl.flt.attaque} · S ${sl.flt.service} · R ${sl.flt.reception} · P ${sl.flt.passe}</small></td>
            <td class="left diff"><span class=${cx("diff-n", sl.diff > 0 && "pos", sl.diff < 0 && "neg")}>${signed(sl.diff)}</span><${DiffBar} v=${sl.diff} max=${maxD} /></td>
          </tr>`)}</tbody>
          <tfoot><tr><th scope="row" class="left">Équipe</th><td><b>${C.scoreLine(team).P}</b></td><td>${C.scoreLine(team).F}</td><td class="left"><b>${signed(C.scoreLine(team).diff)}</b></td></tr></tfoot>
        </table></div>
        <p class="muted small">A attaque · S service · B bloc · R réception · P passe. Touche un nom pour voir sa fiche.</p>
      </section>
      <section class="card">
        <h2 class="h-sec">Taux de transformation</h2>
        <div class="tbl-wrap"><table class="tbl rates">
          <thead><tr><th scope="col" class="left">${C.g("Joueur", "Joueuse")}</th>${skillsCols.map((k) => html`<th scope="col" key=${k}>${C.SKILL[k].label}</th>`)}</tr></thead>
          <tbody>${rows.map(({ p, use }) => html`<tr key=${p.id}><th scope="row" class="left">${p.name}${q.posteLabel(p.id) ? html`<small>${q.posteLabel(p.id)}</small>` : null}</th>
            ${skillsCols.map((k) => { const r = C.sumSkill(use, k); return html`<td key=${k}>${r.total ? html`<${RateChip} r=${r} compact />` : html`<span class="muted">–</span>`}${r.total ? html`<small>${r.ok}/${r.total}</small>` : null}</td>`; })}
          </tr>`)}</tbody>
          <tfoot><tr><th scope="row" class="left">Équipe</th>${skillsCols.map((k) => { const r = C.sumSkill(team, k); return html`<td key=${k}>${r.total ? html`<${RateChip} r=${r} compact />` : "–"}${r.total ? html`<small>${r.ok}/${r.total}</small>` : null}</td>`; })}</tr></tfoot>
        </table></div>
      </section>
      <${SetDetail} m=${m} filled=${filled} nSets=${nSets} />`}
      ${sel && filled.length > rows.length ? html`<p class="muted small">Aucune stat sur le set ${sel} (pas joué) : ${filled.filter((p) => !C.countActions(C.setsArray(p.doc)[sel - 1])).map((p) => p.name).join(", ")}.</p>` : null}
      ${missing.length ? html`<p class="muted small">${m.closed ? "Sans fiche (match terminé)" : "Pas encore de fiche"} : ${missing.map((p) => p.name).join(", ")}.</p>` : null}`;
  }
  function Bilans({ m }) {
    const ps = q.playersOf(m.id).filter((p) => p.doc && C.hasBilan(p.doc));
    if (!ps.length) return html`<section class="card empty-state"><p>Aucun bilan écrit pour ce match.</p></section>`;
    const quotes = (k) => ps.filter((p) => p.doc.bilan[k] && p.doc.bilan[k].trim()).map((p) => html`<li key=${p.id}><p>${p.doc.bilan[k]}</p><cite>${p.name}</cite></li>`);
    return html`
      <section class="card">
        <h2 class="h-sec">Bilan collectif</h2>
        <div class="two-col">
          <div><h3 class="h-sub plus">Les +</h3><ul class="quotes">${quotes("cp")}</ul></div>
          <div><h3 class="h-sub minus">Les −</h3><ul class="quotes">${quotes("cm")}</ul></div>
        </div>
      </section>
      <section class="card">
        <h2 class="h-sec">Bilans perso</h2>
        <div class="perso-list">
          ${ps.filter((p) => (p.doc.bilan.pp || "").trim() || (p.doc.bilan.pm || "").trim()).map((p) => html`<article class="perso" key=${p.id}>
            <h3>${p.name}</h3>
            ${p.doc.bilan.pp && html`<p><span class="tag plus">+</span>${p.doc.bilan.pp}</p>`}
            ${p.doc.bilan.pm && html`<p><span class="tag minus">−</span>${p.doc.bilan.pm}</p>`}
          </article>`)}
        </div>
      </section>`;
  }
  function MatchView({ matchId, me, go, openSheet, sub, setSub }) {
    const m = store.matches[matchId];
    if (!m) return html`<div class="page"><section class="card empty-state"><p>Ce match n’existe plus.</p><button class="btn ghost" onClick=${() => go({ view: "home" })}>Retour aux matchs</button></section></div>`;
    if (q.isUpcoming(m)) return html`<${root.StatorPrep.Upcoming} m=${m} go=${go} openSheet=${openSheet} />`;
    const off = !C.matchResult(m) && root.StatorLeague ? root.StatorLeague.officialFor(m) : null;
    const sets = off ? off.sets : C.matchSets(m);
    const r = off ? off.result : C.matchResult(m);
    // Le score officiel est enregistré tout seul par le serveur (actualisation du championnat) ; ce bouton sert
    // tant que la page n’a pas encore reçu la mise à jour.
    const adoptOfficial = () => {
      api.saveMatch(Object.assign({}, m, { sets: off.sets, result: null, updatedAt: new Date().toISOString() }));
      U.toast("Score officiel enregistré dans le match.");
    };
    const tabs = m.noData ? [["avant", "Avant-match"], ["synthese", "Score"]]
      : [["avant", "Avant-match"], ["synthese", "Synthèse"], ["joueurs", C.g("Joueurs", "Joueuses")], ["bilans", "Bilans"]];
    const toggleClosed = () => {
      api.saveMatch(Object.assign({}, m, { closed: !m.closed, updatedAt: new Date().toISOString() }));
      U.toast(m.closed ? "Match rouvert : les " + C.g("joueurs", "joueuses") + " peuvent à nouveau remplir leur fiche." : "Match marqué terminé : les points non notés ne sont pas comptabilisés.");
    };
    return html`<div>
      <section class="match-band">
        <div class="match-band-in">
          <button class="icon-btn on-band" onClick=${() => go({ view: "home" })} aria-label="Retour aux matchs"><${Icon} name="back" /></button>
          <div class="mb-main">
            <span class="eyebrow on-band">${fmtDate(m.date)}${m.time ? " · " + fmtTime(m.time) : ""}${venueLabel(m.venue) ? " · " + venueLabel(m.venue) : ""}${m.competition ? " · " + m.competition : ""}</span>
            <div class="board sm"><span class="board-team"><${TeamLogo} us size=${36} />${q.us()}</span><span class="board-score">${r ? r.a : "–"}<i>–</i>${r ? r.o : "–"}</span><span class="board-team opp">${m.opponent}<${TeamLogo} name=${m.opponent} size=${36} /></span></div>
            <div class="board-sets">${sets.length ? sets.map((s, i) => html`<span key=${i}>${s.a}–${s.o}</span>`) : html`<span class="muted-band">Score des sets non renseigné</span>`}${off ? html`<span class="muted-band">score officiel FFVolley</span>` : null}${root.StatorLeague ? html`<${root.StatorLeague.SheetPill} code=${root.StatorLeague.sheetCodeFor(m)} openSheet=${openSheet} band />` : null}</div>
            ${m.noData && html`<div class="board-sets"><${NoDataBadge} /></div>`}
            ${m.closed && !m.noData && html`<div class="board-sets"><${ClosedBadge} band /></div>`}
          </div>
        </div>
        <div class="match-actions">
          ${!store.readOnly && !m.noData && !m.closed && html`<button class="btn primary sm" onClick=${() => go(entryRoute(m, me))}>Saisir les stats</button>`}
          ${off && !store.readOnly ? html`<button class="btn on-band-ghost sm" onClick=${adoptOfficial}><${Icon} name="check" size=${16} />Enregistrer le score officiel</button>` : null}
          ${(m.video || (m.setVideos || []).find(Boolean)) && html`<a class="btn on-band-ghost sm" href=${m.video || (m.setVideos || []).find(Boolean)} target="_blank" rel="noopener noreferrer"><${Icon} name="play" size=${16} />${m.videoKind === "sets" ? "Vidéos YouTube" : "Vidéo YouTube"}</a>`}
          ${m.videoKind === "discord" && html`<span class="video-chip" title=${m.videoNote || ""}><${Icon} name="play" size=${15} />Vidéo : fichier sur Discord${m.videoNote ? " · " + m.videoNote : ""}</span>`}
          ${!store.readOnly && !m.noData && html`<button class="btn on-band-ghost sm" onClick=${toggleClosed}><${Icon} name=${m.closed ? "undo" : "check"} size=${16} />${m.closed ? "Rouvrir la saisie" : "Marquer terminé"}</button>`}
          ${!store.readOnly && html`<button class="btn on-band-ghost sm" onClick=${() => openSheet({ type: "match-form", m })}><${Icon} name="edit" size=${16} />Modifier</button>`}
          ${!store.readOnly && html`<button class="btn on-band-ghost sm" onClick=${() => openSheet({ type: "delete", m })} aria-label="Supprimer le match"><${Icon} name="trash" size=${16} /></button>`}
        </div>
        ${html`<div class="subtabs" role="tablist">
          ${tabs.map(([k, l]) => html`<button key=${k} role="tab" aria-selected=${sub === k} class=${sub === k ? "on" : ""} onClick=${() => setSub(k)}>${l}</button>`)}
        </div>`}
      </section>
      <div class="page wide">
        ${sub === "avant" ? html`<${root.StatorPrep.PrepTab} m=${m} openSheet=${openSheet} />`
          : m.noData ? html`<${NoDataPanel} m=${m} openSheet=${openSheet} />`
          : sub === "joueurs" ? html`<${Players} m=${m} openSheet=${openSheet} />` : sub === "bilans" ? html`<${Bilans} m=${m} />` : html`<${Summary} m=${m} me=${me} go=${go} openSheet=${openSheet} />`}
      </div>
    </div>`;
  }
  /* Match enregistré sans vidéo : le score seulement. */
  function NoDataPanel({ m, openSheet }) {
    const sets = C.matchSets(m);
    const r = C.matchResult(m);
    const hasStats = q.statsOf(m.id).some((d) => C.isFilled(d));
    return html`<section class="card nodata-card">
      <h2 class="h-sec"><${NoDataBadge} /> Match sans vidéo</h2>
      <p>Pas de vidéo pour ce match : seul le score est enregistré, sans fiches de stats. Il compte dans le bilan de la saison (victoires, sets), pas dans les stats des ${C.g("joueurs", "joueuses")}.</p>
      ${r && html`<p class="nodata-score"><b>${q.us()} ${r.a} – ${r.o} ${m.opponent}</b>${sets.length ? html` <span class="muted">(${sets.map((s) => s.a + "–" + s.o).join(", ")})</span>` : null}</p>`}
      ${hasStats && html`<p class="warn small">Des fiches existent quand même pour ce match : elles sont conservées, mais masquées tant que le match est marqué NO VIDEO / NO DATA.</p>`}
      ${!store.readOnly && html`<div class="row-btns"><button class="btn ghost" onClick=${() => openSheet({ type: "match-form", m })}><${Icon} name="edit" size=${18} />La vidéo est arrivée ? Modifier le match</button></div>`}
    </section>`;
  }
  function ClosedBadge({ band }) {
    return html`<span class=${cx("closed-badge", band && "band")}><${Icon} name="check" size=${13} />Terminé</span>`;
  }
  function NoDataBadge({ sm }) {
    return html`<span class=${cx("nodata-badge", sm && "sm")} title="Pas de vidéo : score seulement">NO VIDEO / NO DATA</span>`;
  }
  function PlayerDetail({ p, m }) {
    const doc = q.doc(m.id, p.id);
    const sets = C.setsArray(doc);
    const b = (doc && doc.bilan) || {};
    const resolve = (accept) => {
      if (!doc || store.readOnly) return;
      api.saveStats(U.resolveExcel(doc, accept), true);
      U.toast(accept ? "Version de l’Excel appliquée à la fiche de " + p.name + "." : "Saisie de l’app conservée pour " + p.name + ".");
    };
    return html`<div>
      ${doc && html`<${U.ExcelConflict} excel=${doc.excel} sets=${doc.sets} bilan=${doc.bilan} who=${p.name} disabled=${store.readOnly} onAccept=${() => resolve(true)} onKeep=${() => resolve(false)} />`}
      <${Recap} sets=${sets} />
      ${C.hasBilan(doc) && html`<section class="perso">
        ${b.pp && html`<p><span class="tag plus">+</span>${b.pp}</p>`}${b.pm && html`<p><span class="tag minus">−</span>${b.pm}</p>`}
        ${(b.cp || b.cm) && html`<h3 class="h-sub">Sur l’équipe</h3>`}
        ${b.cp && html`<p><span class="tag plus">+</span>${b.cp}</p>`}${b.cm && html`<p><span class="tag minus">−</span>${b.cm}</p>`}
      </section>`}
    </div>`;
  }
  function DeleteMatch({ m, onDone, onCancel }) {
    const n = q.statsOf(m.id).length;
    return html`<div>
      <p>Supprimer le match contre <b>${m.opponent}</b>${n ? html` et ${plural(n, C.g("fiche joueur", "fiche joueuse"), C.g("fiches joueurs", "fiches joueuses"))}` : null} ? Cette action est définitive pour toute l’équipe.</p>
      <div class="row-btns end"><button class="btn ghost" onClick=${onCancel}>Garder le match</button>
        <button class="btn danger" onClick=${() => { api.deleteMatch(m.id); onDone(); }}>Supprimer</button></div>
    </div>`;
  }

  /* ---------- Rappels : une fiche à faire par match joué de la saison ----------
     Pour le joueur connecté : chaque match de la saison où il est dans les joueurs du match et n’a rien saisi.
     « Plus tard » le masque jusqu’au lendemain ; « Je ne suis pas entré en jeu » le retire des joueurs du match
     (s’il remplit quand même sa fiche, la saisie l’y remet). */
  const LATER_KEY = "asvp-stator-remind-later";
  function missingSheets(me) {
    if (!me || store.readOnly || !store.ready) return [];
    const season = C.seasonOf(C.todayIso()), later = lsGet(LATER_KEY, {}), today = C.todayIso();
    return q.played().filter((m) => m.date && C.seasonOf(m.date) === season && !m.noData && !m.closed
      && q.plays(m.id, me) && !C.isFilled(q.doc(m.id, me)) && later[m.id] !== today)
      .sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  }
  /* Retire un joueur des joueurs du match (il est venu mais n’est pas entré en jeu). Renvoie false si impossible. */
  function leaveMatch(m, me) {
    const order = q.roster().map((p) => p.id);
    const ids = q.playersOf(m.id).map((p) => p.id).filter((id) => id !== me).sort((a, b) => order.indexOf(a) - order.indexOf(b));
    if (!ids.length) return false; // liste vide = tout l’effectif : on ne peut pas retirer le dernier
    api.saveMatch(Object.assign({}, store.matches[m.id] || m, { squad: ids, updatedAt: new Date().toISOString() }));
    return true;
  }
  function SheetReminders({ me, go }) {
    const [, force] = useState(0);
    const [confirm, setConfirm] = useState("");
    const list = missingSheets(me);
    if (!list.length) return null;
    const shown = list.slice(0, 3);
    const later = (m) => { const l = lsGet(LATER_KEY, {}); l[m.id] = C.todayIso(); lsSet(LATER_KEY, l); force((x) => x + 1); };
    const leave = (m) => {
      setConfirm("");
      if (!leaveMatch(m, me)) { U.toast("Impossible : tu es " + C.g("le seul joueur", "la seule joueuse") + " du match."); return; }
      U.toast(C.g("Retiré", "Retirée") + " des " + C.g("joueurs", "joueuses") + " du match contre " + m.opponent + ". Si tu remplis quand même ta fiche, tu y reviens.");
    };
    return html`<div class="page notice-wrap reminders">${shown.map((m) => html`<div key=${m.id} class="notice remind" role="status">
      <${Icon} name="edit" size=${18} />
      <span><b>Ta fiche contre ${m.opponent} n’est pas faite</b> · ${fmtDate(m.date, { weekday: "short", day: "numeric", month: "short" })}</span>
      <div class="remind-btns">
        <button type="button" class="btn primary sm" onClick=${() => go({ view: "entry", matchId: m.id, playerId: me })}><${Icon} name="edit" size=${15} />Remplir ma fiche</button>
        ${confirm === m.id
          ? html`<button type="button" class="btn danger sm" onClick=${() => leave(m)}>Confirmer : me retirer du match</button>
              <button type="button" class="btn ghost sm" onClick=${() => setConfirm("")}>Annuler</button>`
          : html`<button type="button" class="btn ghost sm" title=${C.g("Venu", "Venue") + " au match mais pas sur le terrain : tu n’as pas de fiche à remplir"} onClick=${() => setConfirm(m.id)}>${C.g("Je ne suis pas entré en jeu", "Je ne suis pas entrée en jeu")}</button>`}
      </div>
      <button type="button" class="icon-btn remind-later" aria-label=${"Plus tard : masquer jusqu’à demain le rappel du match contre " + m.opponent} title="Plus tard (jusqu’à demain)" onClick=${() => later(m)}><${Icon} name="x" size=${18} /></button>
    </div>`)}
    ${list.length > shown.length ? html`<p class="remind-more muted small">Et ${U.plural(list.length - shown.length, "autre fiche", "autres fiches")} à faire sur la saison.</p>` : null}</div>`;
  }

  root.StatorMatch = { SheetReminders, missingSheets, Home, MatchView, MatchForm, NewMatch, ExcelMerge, SkillHelp, WhoGrid, PlayerDetail, DeleteMatch, venueLabel, ResultChip };
})(window);
