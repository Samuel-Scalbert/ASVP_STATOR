/* ASVP Stator — saisie d’une fiche joueur : comptage set par set puis bilan, vidéo du match à côté. */
(function (root) {
  "use strict";
  const { html, useState, useEffect, useRef } = root.htmPreact;
  const C = root.StatorCore;
  const { store, api, q, lsGet, lsSet } = root.StatorStore;
  const U = root.StatorUI;
  const { Icon, Tile, RateChip, Recap, cx } = U;

  function newDoc(matchId, playerId) {
    return { id: C.statId(matchId, playerId), matchId, playerId, sets: {}, bilan: { pp: "", pm: "", cp: "", cm: "" }, updatedAt: "" };
  }
  function cleanSets(doc) {
    Object.keys(doc.sets).forEach((n) => {
      const set = doc.sets[n];
      Object.keys(set).forEach((sk) => { if (!Object.keys(set[sk]).length) delete set[sk]; });
      if (!Object.keys(set).length) delete doc.sets[n];
    });
  }
  const fmtDay = (iso) => new Date(iso).toLocaleString("fr-FR", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
  const fieldAria = (s, f) => (f.p ? s.label + " " + f.label.toLowerCase() + " poste " + f.p : C.fieldLabel(s, f));

  /* Une compétence (service, bloc…) : une case par résultat, + au toucher, − dans le coin. Les gestes comptés par
     poste (passe, attaque) ou par situation (réception) ont une grille : un résultat par ligne, une colonne chacun. */
  function TapPad({ s, set, onBump, onMinus }) {
    const val = (f) => C.setVal(set, s.key, f.k);
    const tile = (f, cell) => html`<${Tile} key=${f.k} f=${f} cell=${cell} n=${val(f)}
      onTap=${() => onBump(s.key, f.k)} onMinus=${() => onMinus(s.key, f.k)} aria=${fieldAria(s, f)} />`;
    // Stats d’avant les situations : visibles seulement dans un set qui en a, pour pouvoir les corriger.
    const shown = s.fields.filter((f) => !f.legacy || val(f) > 0);
    if (!s.hasCols) return html`<div class=${"pad c" + shown.length}>${shown.map((f) => tile(f, false))}</div>`;
    const rows = [];
    shown.forEach((f) => { if (f.c && rows.indexOf(f.o) < 0) rows.push(f.o); });
    const extras = shown.filter((f) => !f.c);
    const old = extras.some((f) => f.legacy);
    return html`<div class=${cx("matrix", s.cols.length > 3 && "wide")} style=${"--mx-cols:" + s.cols.length}>
      <div class="mx-head"><span></span>${s.cols.map((p) => html`<span key=${p.n}><b>${p.label}</b><small>${p.sub}</small></span>`)}</div>
      ${rows.map((o) => {
        const oc = s.outcomes[o];
        return html`<div class="mx-row" key=${o}>
          <div class=${"mx-lbl l" + oc.lvl}><b>${oc.label}${oc.pt ? html` <span class=${cx("tile-pt inline", oc.pt > 0 ? "plus" : "minus")}>${oc.pt > 0 ? "+1 pt" : "−1 pt"}</span>` : null}</b><small>${oc.hint}</small></div>
          ${s.cols.map((p) => tile(s.fields.find((x) => x.o === o && x.c === p.n), true))}
        </div>`;
      })}
      ${old ? html`<p class="mx-old muted small">Comptées sans situation, avant qu’on les distingue : − pour corriger.</p>` : null}
      ${extras.length ? html`<div class=${"pad c" + extras.length}>${extras.map((f) => tile(f, false))}</div>` : null}
    </div>`;
  }

  function SkillBlock({ s, set, onBump, onMinus, onHelp }) {
    const r = C.sumSkill([set], s.key);
    return html`<section class="skill" aria-labelledby=${"sk-" + s.key}>
      <header class="skill-head">
        <h3 id=${"sk-" + s.key}>${s.long}</h3>
        <button type="button" class="help-btn" onClick=${() => onHelp(s.key)} aria-label=${"Comment compter : " + s.label}><${Icon} name="info" size=${18} /><span>Comment compter</span></button>
        <span class="skill-rate"><${RateChip} r=${r} /></span>
      </header>
      <${TapPad} s=${s} set=${set} onBump=${onBump} onMinus=${onMinus} />
    </section>`;
  }

  function TextField({ id, label, hint, value, onInput, placeholder, readOnly }) {
    return html`<div class="field">
      <label for=${id}><b>${label}</b><small>${hint}</small></label>
      <textarea id=${id} rows="3" value=${value} placeholder=${placeholder} readonly=${readOnly} onInput=${(e) => onInput(e.target.value)}></textarea>
    </div>`;
  }

  /* La fiche d’un joueur (remontée à chaque changement de joueur). */
  function SheetEditor({ m, playerId, go, onHelp, onSwitch, videoCtl, onTab }) {
    const matchId = m.id;
    const docId = C.statId(matchId, playerId);
    const [doc, setDoc] = useState(() => C.clone(store.stats[docId]) || newDoc(matchId, playerId));
    const docRef = useRef(doc);
    const touched = useRef(false);
    // Nombre de sets : celui du match, sinon celui du score officiel (championnat), sinon 3 et « + Set ».
    const official = !C.matchResult(m) && root.StatorLeague ? root.StatorLeague.officialFor(m) : null;
    const known = C.matchSetCount(m) || (official ? official.sets.length : 0);
    const highest = Math.max(0, ...Object.keys(doc.sets).map(Number).filter((n) => C.countActions(doc.sets[n]) > 0));
    const [added, setAdded] = useState(0);
    const nSets = Math.min(C.MAX_SETS, Math.max(known || 3, highest, added));
    const [tabRaw, setTab] = useState(() => lsGet("asvp-stator-tab-" + docId, 1));
    const tab = tabRaw === "bilan" || (Number.isInteger(tabRaw) && tabRaw >= 1 && tabRaw <= nSets) ? tabRaw : 1;
    const [undo, setUndo] = useState([]);
    const [tipOff, setTipOff] = useState(() => lsGet("asvp-stator-tip2", false));

    // Si la fiche arrive de la base après l’ouverture et qu’on n’a encore rien touché, on la reprend.
    useEffect(() => {
      const remote = store.stats[docId];
      if (!touched.current && remote && JSON.stringify(remote) !== JSON.stringify(docRef.current)) {
        const c = C.clone(remote);
        docRef.current = c; setDoc(c);
      }
    }, [store.v]);
    useEffect(() => { lsSet("asvp-stator-tab-" + docId, tab); if (onTab) onTab(tab); }, [tab]);
    useEffect(() => () => api.flush(), []);

    // Fiche clôturée par le joueur : en lecture seule tant qu’elle n’est pas rouverte.
    const locked = !!doc.lockedAt;
    const readOnly = store.readOnly || locked;
    const [reopenAsk, setReopenAsk] = useState(false);
    function setLock(on) {
      if (store.readOnly) return;
      const next = C.clone(docRef.current);
      next.lockedAt = on ? new Date().toISOString() : null; // le serveur note sa propre heure
      next.updatedAt = new Date().toISOString();
      touched.current = true;
      docRef.current = next;
      setDoc(next);
      api.saveStats(next, true);
      setReopenAsk(false);
    }
    function commit(next) {
      next.updatedAt = new Date().toISOString();
      cleanSets(next);
      touched.current = true;
      docRef.current = next;
      setDoc(next);
      api.saveStats(next);
      if (C.isFilled(next)) joinSquad();
    }
    // Fiche d’un joueur oublié dans la liste du match : on l’y ajoute, sinon elle ne compterait pas.
    function joinSquad() {
      const squad = q.squadOf(matchId);
      if (!squad || squad.indexOf(playerId) >= 0) return;
      const order = q.roster().map((p) => p.id);
      const next = squad.concat([playerId]).sort((a, b) => order.indexOf(a) - order.indexOf(b));
      api.saveMatch(Object.assign({}, store.matches[matchId] || m, { squad: next, updatedAt: new Date().toISOString() }));
    }
    function change(setNo, sk, k, delta) {
      if (readOnly) return false;
      const next = C.clone(docRef.current);
      const set = (next.sets[setNo] = next.sets[setNo] || {});
      const g = (set[sk] = set[sk] || {});
      const before = g[k] || 0;
      const v = Math.max(0, before + delta);
      if (v === before) return false;
      if (v) g[k] = v; else delete g[k];
      next.source = "app"; // la fiche est désormais saisie dans l’app
      commit(next);
      return true;
    }
    const bump = (sk, k) => {
      if (!change(tab, sk, k, 1)) return;
      setUndo((u) => u.concat([{ set: tab, sk, k }]).slice(-60));
      try { navigator.vibrate && navigator.vibrate(8); } catch (e) { /* pas de vibreur */ }
    };
    const minus = (sk, k) => {
      if (!change(tab, sk, k, -1)) return;
      // La touche retirée ne doit plus pouvoir être « annulée » une seconde fois.
      setUndo((u) => {
        for (let i = u.length - 1; i >= 0; i--) if (u[i].set === tab && u[i].sk === sk && u[i].k === k) return u.slice(0, i).concat(u.slice(i + 1));
        return u;
      });
    };
    const undoLast = () => {
      const last = undo[undo.length - 1];
      if (!last) return;
      change(last.set, last.sk, last.k, -1);
      setUndo(undo.slice(0, -1));
      if (last.set !== tab) setTab(last.set);
    };
    const setBilan = (k, v) => {
      if (readOnly) return;
      const next = C.clone(docRef.current);
      next.bilan = Object.assign({ pp: "", pm: "", cp: "", cm: "" }, next.bilan, { [k]: v });
      next.source = "app";
      commit(next);
    };

    // Version Excel en attente : le joueur prend la version de l’Excel ou garde sa saisie.
    const resolve = (accept) => {
      if (readOnly) return;
      const next = U.resolveExcel(docRef.current, accept);
      touched.current = true;
      docRef.current = next;
      setDoc(next);
      api.saveStats(next, true);
      U.toast(accept ? "Version de l’Excel appliquée à ta fiche." : "Ta saisie est conservée.");
    };

    const sets = C.setsArray(doc);
    const onSet = tab !== "bilan";
    const cur = onSet ? sets[tab - 1] : null;
    const sl = onSet ? C.scoreLine([cur]) : null;
    const last = undo[undo.length - 1];
    const lastLabel = last ? (() => { const s = C.SKILL[last.sk]; const f = s.fields.find((x) => x.k === last.k); return C.fieldLabel(s, f) + (last.set !== tab ? " (set " + last.set + ")" : ""); })() : "";
    const tabs = [];
    for (let i = 1; i <= nSets; i++) tabs.push(i);
    const nextTab = !onSet ? null : tab < nSets ? tab + 1 : "bilan";
    // Joueurs du match d’abord ; les autres restent accessibles en cas d’oubli dans la liste.
    const squadIds = q.squadOf(matchId);
    const inMatch = squadIds ? q.roster().filter((p) => squadIds.indexOf(p.id) >= 0) : q.active();
    const others = squadIds ? q.active().filter((p) => squadIds.indexOf(p.id) < 0) : [];
    const players = inMatch.concat(others);
    const idx = inMatch.findIndex((p) => p.id === playerId);
    const nextPlayer = idx >= 0 && idx < inMatch.length - 1 ? inMatch[idx + 1] : null;
    const opt = (p) => html`<option key=${p.id} value=${p.id}>${p.name}${q.posteLabel(p.id) ? " · " + q.posteLabel(p.id) : ""}</option>`;
    const poste = q.posteLabel(playerId);

    return html`<div class="entry-inner">
      <div class="entry-band">
        <div class="entry-band-in">
          <button class="icon-btn on-band" onClick=${() => go({ view: "match", matchId })} aria-label="Retour au match"><${Icon} name="back" /></button>
          <div class="entry-title">
            <span class="eyebrow on-band">${q.us()} – ${m.opponent}</span>
            <label class="player-pick">
              <span class="sr-only">${C.g("Joueur", "Joueuse")}</span>
              <select id="entry-player" value=${playerId} onChange=${(e) => onSwitch(e.target.value)}>
                ${players.some((p) => p.id === playerId) ? null : html`<option value=${playerId}>${q.name(playerId)}</option>`}
                ${others.length
                  ? html`<optgroup label=${C.g("Joueurs du match", "Joueuses du match")}>${inMatch.map(opt)}</optgroup><optgroup label=${C.g("Autres joueurs", "Autres joueuses")}>${others.map(opt)}</optgroup>`
                  : inMatch.map(opt)}
              </select>
            </label>
          </div>
          ${videoCtl}
        </div>
        <div class="set-tabs" role="tablist" aria-label="Sets">
          ${tabs.map((n) => {
            const idle = !C.countActions(sets[n - 1]);
            return html`<button key=${n} role="tab" aria-selected=${tab === n} class=${cx("set-tab", tab === n && "on", idle && "idle")}
              title=${idle ? "Aucune stat sur ce set : pas joué ?" : null} onClick=${() => setTab(n)}><span>Set ${n}</span></button>`;
          })}
          ${!known && nSets < C.MAX_SETS && html`<button class="set-tab add" onClick=${() => { setAdded(nSets + 1); setTab(nSets + 1); }} aria-label="Ajouter un set"><span>+ Set</span></button>`}
          <button role="tab" aria-selected=${tab === "bilan"} class=${cx("set-tab", "bilan", tab === "bilan" && "on")} onClick=${() => setTab("bilan")}><span>Bilan</span></button>
        </div>
      </div>

      <div class=${cx("page wide entry-page", locked && "locked")}>
        ${locked && !store.readOnly ? html`<div class="notice lock-note" role="status"><${Icon} name="lock" size=${18} />
            <span><b>Fiche clôturée${doc.lockedAt ? " le " + fmtDay(doc.lockedAt) : ""}.</b> Elle ne peut plus être modifiée par erreur.</span>
            ${reopenAsk
              ? html`<span class="row-btns"><button class="btn ghost sm" onClick=${() => setReopenAsk(false)}>Garder clôturée</button><button class="btn primary sm" onClick=${() => setLock(false)}>Oui, rouvrir</button></span>`
              : html`<button class="btn ghost sm" onClick=${() => setReopenAsk(true)}>Rouvrir la fiche</button>`}
          </div>`
          : readOnly && html`<p class="notice ro">Lecture seule : tu peux consulter cette fiche mais pas la modifier.</p>`}
        <${U.ExcelConflict} excel=${doc.excel} sets=${doc.sets} bilan=${doc.bilan} who=${playerId === lsGet("asvp-stator-me", null) ? null : q.name(playerId)}
          disabled=${readOnly} onAccept=${() => resolve(true)} onKeep=${() => resolve(false)} />
        ${onSet ? html`
          <div class="set-sum" aria-live="polite">
            <span class="set-sum-t">Set ${tab}</span>
            <span><b>${sl.P}</b> ${sl.P > 1 ? "points marqués" : "point marqué"}</span>
            <span><b>${sl.F}</b> ${sl.F > 1 ? "fautes" : "faute"}</span>
            ${!sl.actions && html`<span class="set-idle">Aucune stat sur ce set : si ${q.name(playerId)} n’a pas joué, laisse-le vide.</span>`}
          </div>
          ${!tipOff && html`<div class="tip-card">
            <div><b>Une touche = +1.</b> Le <b>−</b> dans le coin d’une case retire 1, « Annuler » efface la dernière touche. « Comment compter » explique chaque case.</div>
            <button class="icon-btn" aria-label="Masquer l’astuce" onClick=${() => { setTipOff(true); lsSet("asvp-stator-tip2", true); }}><${Icon} name="x" size=${18} /></button>
          </div>`}
          <div class="skills-grid">
            ${[C.SKILLS.filter((s) => !s.hasPostes), C.SKILLS.filter((s) => s.hasPostes)].map((col, i) => html`<div class="skills-col" key=${i}>
              ${col.map((s) => html`<${SkillBlock} key=${s.key + tab} s=${s} set=${cur} onBump=${bump} onMinus=${minus} onHelp=${onHelp} />`)}
            </div>`)}
          </div>
        ` : html`
          <div class="bilan-grid">
          <${Recap} sets=${sets} title=${"Le match de " + q.name(playerId) + " en chiffres"} />
          <div class="bilan-col">
          <section class="card bilan-card">
            <h3 class="h-sec">Bilan perso</h3>
            <${TextField} id="b-pp" label="Les +" hint="Ce qui a bien marché" value=${doc.bilan.pp || ""} readOnly=${readOnly} onInput=${(v) => setBilan("pp", v)} placeholder="Ex. : présent au bloc, bonnes relances au filet" />
            <${TextField} id="b-pm" label="Les −" hint="Ce qu’il faut travailler" value=${doc.bilan.pm || ""} readOnly=${readOnly} onInput=${(v) => setBilan("pm", v)} placeholder="Ex. : service trop risqué, appuis au bloc" />
          </section>
          <section class="card bilan-card">
            <h3 class="h-sec">Bilan collectif</h3>
            <${TextField} id="b-cp" label="Les +" hint="Ce que l’équipe a bien fait" value=${doc.bilan.cp || ""} readOnly=${readOnly} onInput=${(v) => setBilan("cp", v)} placeholder="Ex. : nos services les ont mis en difficulté" />
            <${TextField} id="b-cm" label="Les −" hint="Ce que l’équipe doit corriger" value=${doc.bilan.cm || ""} readOnly=${readOnly} onInput=${(v) => setBilan("cm", v)} placeholder="Ex. : réception brouillonne sur les séries adverses" />
          </section>
          </div>
          </div>
        `}
      </div>

      <div class="entry-bar">
        <div class="entry-bar-in">
          ${onSet
            ? html`<button class="btn ghost undo" onClick=${undoLast} disabled=${!last || readOnly}>
                <${Icon} name="undo" size=${18} /><span class="undo-t">${last ? "Annuler : " + lastLabel : "Annuler"}</span></button>`
            : html`<span class="save-state">${locked ? "Fiche clôturée" : store.sync === "saving" ? "Enregistrement…" : store.sync === "error" ? "Non enregistré" : "Enregistré automatiquement"}</span>`}
          ${nextTab
            ? html`<button class="btn primary" onClick=${() => { setTab(nextTab); root.scrollTo(0, 0); }}>${nextTab === "bilan" ? "Bilan" : "Set " + nextTab}<${Icon} name="next" size=${18} /></button>`
            : html`<div class="row-btns">
                ${nextPlayer && html`<button class="btn ghost" onClick=${() => { api.flush(); onSwitch(nextPlayer.id); root.scrollTo(0, 0); }}>${C.g("Joueur suivant", "Joueuse suivante")} : ${nextPlayer.name}<${Icon} name="next" size=${18} /></button>`}
                ${!readOnly && C.isFilled(doc) && html`<button class="btn ghost" title="Plus aucun changement possible, sauf en rouvrant la fiche" onClick=${() => { api.flush(); setLock(true); U.toast("Fiche de " + q.name(playerId) + " clôturée."); go({ view: "match", matchId }); }}><${Icon} name="lock" size=${18} />${playerId === lsGet("asvp-stator-me", null) ? "Clôturer ma fiche" : "Clôturer la fiche"}</button>`}
                <button class="btn primary" onClick=${() => { api.flush(); if (!locked) U.toast("Fiche de " + q.name(playerId) + " enregistrée."); go({ view: "match", matchId }); }}><${Icon} name="check" size=${18} />Terminer</button>
              </div>`}
        </div>
      </div>
    </div>`;
  }

  /* ---------- Vidéo dans la saisie ---------- */
  // Playlist (une vidéo par set) : le lecteur YouTube officiel sait se placer sur la n-ième vidéo
  // (le paramètre « index » d’un lien intégré est ignoré par YouTube).
  let ytApi = null;
  function loadYouTubeApi() {
    if (ytApi) return ytApi;
    ytApi = new Promise((resolve, reject) => {
      if (root.YT && root.YT.Player) { resolve(root.YT); return; }
      const prev = root.onYouTubeIframeAPIReady;
      root.onYouTubeIframeAPIReady = () => { try { if (prev) prev(); } catch (e) { /* autre lecteur */ } resolve(root.YT); };
      const s = document.createElement("script");
      s.src = "https://www.youtube.com/iframe_api";
      s.async = true;
      s.onerror = () => { ytApi = null; reject(new Error("YouTube injoignable")); };
      document.head.appendChild(s);
    });
    return ytApi;
  }
  function PlaylistPlayer({ list, index }) {
    const box = useRef(null), player = useRef(null), ready = useRef(false), idx = useRef(index);
    const [failed, setFailed] = useState(false);
    idx.current = index;
    useEffect(() => {
      let dead = false;
      loadYouTubeApi().then((YT) => {
        if (dead || !box.current) return;
        const el = document.createElement("div");
        box.current.appendChild(el);
        player.current = new YT.Player(el, {
          host: "https://www.youtube-nocookie.com", width: "100%", height: "100%",
          playerVars: { listType: "playlist", list, rel: 0, playsinline: 1 },
          events: { onReady: (e) => { ready.current = true; e.target.cuePlaylist({ listType: "playlist", list, index: idx.current }); } },
        });
      }).catch(() => { if (!dead) setFailed(true); });
      return () => {
        dead = true;
        try { if (player.current) player.current.destroy(); } catch (e) { /* déjà détruit */ }
        player.current = null; ready.current = false;
        if (box.current) box.current.textContent = "";
      };
    }, [list]);
    useEffect(() => { if (ready.current && player.current) player.current.cuePlaylist({ listType: "playlist", list, index }); }, [index]);
    if (failed) return html`<p class="vp-msg">Lecteur YouTube indisponible : ouvre la vidéo dans un nouvel onglet.</p>`;
    return html`<div class="vp-frame" ref=${box}></div>`;
  }
  function VideoPanel({ src, n }) {
    if (!src) return html`<div class="video-panel"><p class="vp-msg">Pas de vidéo pour le set ${n}.</p></div>`;
    return html`<div class="video-panel"><div class="vp-in">
      ${src.kind === "playlist" ? html`<${PlaylistPlayer} list=${src.list} index=${src.index} />`
        : src.embed ? html`<iframe class="vp-frame" key=${src.embed} src=${src.embed} title="Vidéo du match" allow="encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`
        : html`<p class="vp-msg">Ce lien n’est pas une vidéo YouTube : ouvre-le dans un nouvel onglet.</p>`}
      <p class="vp-hint">↔ Glisse la barre à droite de la vidéo pour l’agrandir ou la réduire (double-clic : taille par défaut).</p>
    </div></div>`;
  }

  /* Écran de saisie : choix du joueur, et vidéo du set (dans l’app ou masquée), qui reste quand on change de joueur. */
  function Entry({ matchId, playerId, go, onHelp }) {
    const m = store.matches[matchId];
    const [videoOn, setVideoOn] = useState(() => lsGet("asvp-stator-video", false));
    const [tab, setTabNow] = useState(1);
    const [vidW, setVidW] = useState(() => lsGet("asvp-stator-video-w", 0)); // largeur de la vidéo sur ordinateur (0 : par défaut)
    const wrap = useRef(null);
    // La vidéo reste visible sous le bandeau pendant qu’on fait défiler les cases.
    useEffect(() => {
      const band = wrap.current && wrap.current.querySelector(".entry-band");
      if (band) wrap.current.style.setProperty("--band-h", band.offsetHeight + "px");
    });
    useEffect(() => { // écran allumé pendant le comptage
      let lock = null;
      try { if (navigator.wakeLock) navigator.wakeLock.request("screen").then((l) => { lock = l; }).catch(() => {}); } catch (e) { /* refusé */ }
      return () => { try { lock && lock.release(); } catch (e) { /* déjà libéré */ } };
    }, []);
    if (!m) return html`<div class="page"><p class="empty-state">Ce match n’existe plus.</p></div>`;

    const hasVideo = m.videoKind === "lien" || m.videoKind === "sets";
    const n = Number.isInteger(tab) ? tab : 1; // onglet Bilan : la vidéo du set 1 (ou du match)
    const src = hasVideo ? U.videoForSet(m, n) : null;
    const anySet = hasVideo && (m.videoKind === "sets" || (src && src.perSet));
    const pick = (on) => { setVideoOn(on); lsSet("asvp-stator-video", on); };
    const videoCtl = hasVideo
      ? html`<div class=${cx("video-ctl", videoOn && "on")}>
          <label class="video-pick"><${Icon} name="play" size=${18} />
            <select class="video-sel" aria-label="Vidéo du match" value=${videoOn ? "on" : "off"} onChange=${(e) => pick(e.target.value === "on")}>
              <option value="off">${videoOn ? "Masquer la vidéo" : "Afficher la vidéo"}</option>
              <option value="on">${anySet ? "Vidéo du set " + n : "Vidéo du match"}</option>
            </select>
          </label>
          ${src && src.open ? html`<a class="icon-btn on-band" href=${src.open} target="_blank" rel="noopener noreferrer" aria-label="Ouvrir la vidéo sur YouTube" title="Ouvrir sur YouTube"><${Icon} name="play" size=${16} /></a>` : null}
        </div>`
      : m.videoKind === "discord"
        ? html`<span class="video-chip video-btn" title=${m.videoNote || "Fichier vidéo enregistré sur Discord"}><${Icon} name="play" size=${15} /><span>Vidéo sur Discord</span></span>`
        : null;
    const onSwitch = (id) => go({ view: "entry", matchId, playerId: id });
    const showVideo = hasVideo && videoOn;
    // Ordinateur : vidéo à gauche, cases à droite. La barre entre les deux se glisse (ou flèches du clavier)
    // pour agrandir la vidéo ; double-clic : taille par défaut.
    const clampW = (w) => { const box = wrap.current ? wrap.current.getBoundingClientRect().width : 1200; return Math.round(Math.max(280, Math.min(w, box - 480))); };
    const resizeTo = (w, save) => { const v = w ? clampW(w) : 0; setVidW(v); if (save) lsSet("asvp-stator-video-w", v); };
    const startDrag = (e) => {
      e.preventDefault();
      const left = wrap.current.getBoundingClientRect().left;
      const move = (ev) => resizeTo(ev.clientX - left - 6, false);
      const up = (ev) => { root.removeEventListener("pointermove", move); root.removeEventListener("pointerup", up); resizeTo(ev.clientX - left - 6, true); document.body.classList.remove("resizing"); };
      document.body.classList.add("resizing");
      root.addEventListener("pointermove", move);
      root.addEventListener("pointerup", up);
    };
    const onKey = (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      const cur = wrap.current.querySelector(".video-panel").getBoundingClientRect().width;
      resizeTo(cur + (e.key === "ArrowRight" ? 40 : -40), true);
    };

    return html`<div class=${cx("entry", showVideo && "with-video")} ref=${wrap} style=${showVideo && vidW ? "--vid-w:" + vidW + "px" : ""}>
      ${showVideo ? html`<${VideoPanel} src=${src} n=${n} />` : null}
      ${showVideo ? html`<div class="vp-handle" role="separator" aria-orientation="vertical" aria-label="Taille de la vidéo (flèches gauche et droite)" tabindex="0"
        title="Glisse pour agrandir ou réduire la vidéo · double-clic : taille par défaut" onPointerDown=${startDrag} onKeyDown=${onKey} onDblClick=${() => resizeTo(0, true)}><span></span></div>` : null}
      <${SheetEditor} key=${playerId} m=${m} playerId=${playerId} go=${go} onHelp=${onHelp} onSwitch=${onSwitch} videoCtl=${videoCtl} onTab=${setTabNow} />
    </div>`;
  }

  root.StatorEntry = { Entry, newDoc };
})(window);
