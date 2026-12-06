/* ASVP Stator — saison, équipe, import. */
(function (root) {
  "use strict";
  const { html, useState } = root.htmPreact;
  const C = root.StatorCore;
  const { store, api, q } = root.StatorStore;
  const U = root.StatorUI;
  const { Icon, RateChip, RateChart, LevelLegend, cx, pct, signed, plural, fmtDate, shortDate } = U;

  /* ---------- Sets joués et moyennes par set ---------- */
  const nf = (x) => (x == null || !Number.isFinite(x) ? "–" : x.toLocaleString("fr-FR", { maximumFractionDigits: 1 }));
  /* Nombre de sets d’un match : le score, sinon le dernier set où quelqu’un a saisi. */
  function setCountOf(m) {
    let n = C.matchSetCount(m);
    q.statsOf(m.id).forEach((d) => C.setsArray(d).forEach((set, i) => { if (C.countActions(set)) n = Math.max(n, i + 1); }));
    return n;
  }
  /* Saison d’un joueur sur les matchs où sa fiche est remplie : un set compte comme joué s’il y a au moins
     une action saisie dedans (c’est ce que dit la saisie : « Aucune stat sur ce set : pas joué ? »). */
  function playerSeason(pid, withData) {
    const per = withData.filter((m) => C.isFilled(q.doc(m.id, pid))).map((m) => {
      const sets = C.setsArray(q.doc(m.id, pid));
      const n = setCountOf(m);
      const flags = Array.from({ length: n }, (_, i) => C.countActions(sets[i]) > 0);
      return { m, sets, flags, played: flags.filter(Boolean).length, sl: C.scoreLine(sets) };
    });
    const all = [].concat.apply([], per.map((x) => x.sets));
    const sl = C.scoreLine(all);
    const played = per.reduce((t, x) => t + x.played, 0), total = per.reduce((t, x) => t + x.flags.length, 0);
    return { per, all, sl, n: per.length, played, total, pps: played ? sl.P / played : null, fps: played ? sl.F / played : null };
  }

  /* ---------- Fiche perso : sets joués, moyennes par set, gestes comparés à l’équipe ---------- */
  function PersoCard({ pid, withData, rows }) {
    const me = playerSeason(pid, withData);
    if (!me.n) return html`<section class="card perso-card"><h2 class="h-sec">Fiche de ${q.name(pid)}</h2><p class="muted">Aucune fiche remplie pour l’instant.</p></section>`;
    // L’équipe : toutes les fiches de ces matchs, pour comparer les taux et les moyennes par set.
    const team = rows.reduce((t, r) => ({ P: t.P + r.P, F: t.F + r.F, played: t.played + r.played }), { P: 0, F: 0, played: 0 });
    const teamSets = [].concat.apply([], withData.map((m) => [].concat.apply([], q.statsOf(m.id).filter((d) => C.isFilled(d)).map((d) => C.setsArray(d)))));
    const tPps = team.played ? team.P / team.played : null, tFps = team.played ? team.F / team.played : null;
    const share = me.total ? me.played / me.total : 0;
    const ranked = rows.filter((r) => r.played).slice().sort((a, b) => b.played - a.played);
    const rank = ranked.findIndex((r) => r.p.id === pid) + 1;
    const poste = (q.roster().find((p) => p.id === pid) || {}).poste || "none";
    const pts = me.sl.pts, ptsTotal = pts.attaque + pts.service + pts.bloc;
    const best = me.per.slice().sort((a, b) => b.sl.P - a.sl.P || b.sl.diff - a.sl.diff)[0];
    const per = (v) => (me.played ? nf(v / me.played) + " par set" : "");
    const cmpTxt = (mine, ref) => (mine == null || ref == null ? "" : mine > ref ? "au-dessus" : mine < ref ? "en dessous" : "comme");
    return html`<section class=${"card perso-card pos-" + poste}>
      <div class="perso-head"><span class="vb-dot"></span><h2 class="h-sec">Fiche de ${q.name(pid)}</h2>
        ${q.posteLabel(pid) ? html`<span class="perso-poste">${q.posteLabel(pid)}</span>` : null}
        <small class="muted">${plural(me.n, "match avec une fiche", "matchs avec une fiche")}</small></div>

      <div class="perso-kpis">
        <div class="pk pk-sets"><span class="pk-l">Sets joués</span><span class="pk-v">${me.played}<small> / ${me.total}</small></span>
          <span class="pk-bar" role="img" aria-label=${pct(share) + " des sets joués"}><span style=${{ width: Math.round(share * 100) + "%" }}></span></span>
          <span class="pk-s">${pct(share)} des sets${rank ? " · " + rank + (rank === 1 ? "er" : "e") + " de l’équipe" : ""}</span></div>
        <div class="pk pk-pts"><span class="pk-l">Points marqués</span><span class="pk-v">${me.sl.P}</span>
          <span class="pk-s"><b>${per(me.sl.P)}</b>${tPps != null ? " · équipe " + nf(tPps) : ""}</span></div>
        <div class="pk pk-flt"><span class="pk-l">Fautes</span><span class="pk-v">${me.sl.F}</span>
          <span class="pk-s"><b>${per(me.sl.F)}</b>${tFps != null ? " · équipe " + nf(tFps) : ""}</span></div>
        <div class=${cx("pk pk-diff", me.sl.diff > 0 && "pos", me.sl.diff < 0 && "neg")}><span class="pk-l">Points − fautes</span><span class="pk-v">${signed(me.sl.diff)}</span>
          <span class="pk-s">${me.played ? html`<b>${(me.sl.diff > 0 ? "+" : "") + nf(me.sl.diff / me.played)} par set</b>` : ""}${me.played && tPps != null ? " · " + cmpTxt(me.sl.diff / me.played, tPps - tFps) + " de l’équipe" : ""}</span></div>
      </div>
      <p class="muted small">Les moyennes « par set » comptent seulement les sets joués : peu de sets joués ne fait pas baisser les chiffres.</p>

      <div class="perso-grid">
        <div>
          <h3 class="h-sub">Présence set par set</h3>
          <ul class="presence">${me.per.slice().reverse().map((x) => html`<li key=${x.m.id}>
            <span class="pr-opp">${x.m.opponent}<small>${shortDate(x.m.date)}</small></span>
            <span class="pr-sets" role="img" aria-label=${x.played + " sets joués sur " + x.flags.length}>${x.flags.map((f, i) => html`<span key=${i} class=${cx("pr-set", f && "on")} title=${"Set " + (i + 1) + (f ? " : joué" : " : pas joué")}>${i + 1}</span>`)}</span>
            <span class="pr-n">${x.played}/${x.flags.length}</span>
            <span class=${cx("pr-pts", x.sl.diff > 0 && "pos", x.sl.diff < 0 && "neg")} title="Points marqués − fautes sur le match">${signed(x.sl.diff)}</span></li>`)}</ul>
          ${best && best.sl.P ? html`<p class="perso-best"><${Icon} name="trophy" size=${16} /><span>Meilleur match : <b>${plural(best.sl.P, "point", "points")}</b> contre ${best.m.opponent} (${shortDate(best.m.date)}${best.played ? ", " + plural(best.played, "set joué", "sets joués") : ""})</span></p>` : null}

          <h3 class="h-sub">D’où viennent les points</h3>
          ${ptsTotal ? html`<div class="pts-bar" role="img" aria-label=${"Attaque " + pts.attaque + ", service " + pts.service + ", bloc " + pts.bloc}>
              ${[["attaque", "Attaque"], ["service", "Service"], ["bloc", "Bloc"]].filter(([k]) => pts[k]).map(([k, l]) => html`<span key=${k} class=${"pb-" + k} style=${{ flexGrow: pts[k] }} title=${l + " : " + pts[k]}>${pts[k]}</span>`)}</div>
            <ul class="pts-legend">${[["attaque", "Attaque"], ["service", "Service"], ["bloc", "Bloc"]].map(([k, l]) => html`<li key=${k}><span class=${"sw pb-" + k}></span>${l} ${pts[k]}</li>`)}</ul>`
            : html`<p class="muted small">Pas encore de point marqué.</p>`}
        </div>

        <div>
          <h3 class="h-sub">Geste par geste, comparé à l’équipe</h3>
          <div class="perso-skills">${C.SKILLS.map((s) => {
            const r = C.sumSkill(me.all, s.key), t = C.sumSkill(teamSets, s.key);
            const gap = r.total && t.total ? Math.round((r.rate - t.rate) * 100) : null;
            const sit = s.situations.length ? U.colsText(s.key, me.all) : "";
            return html`<div class="ps-row" key=${s.key}>
              <div class="ps-head"><b>${s.label}</b><${RateChip} r=${r} />
                ${gap != null ? html`<span class=${cx("ps-gap", gap > 0 && "pos", gap < 0 && "neg")} title=${"Équipe : " + pct(t.rate) + " (" + t.ok + "/" + t.total + ")"}>${gap > 0 ? "▲ +" + gap : gap < 0 ? "▼ " + gap : "="} · équipe ${pct(t.rate)}</span>` : null}</div>
              <${U.DistBar} skill=${s.key} r=${r} />
              <div class="dist-txt">${r.total ? U.distText(s.key, r) + (me.played ? " · " + nf(r.total / me.played) + " par set" : "") : "Aucune action saisie"}</div>
              ${sit ? html`<div class="dist-txt dist-sit">${s.outcomes[s.success[0]].label} ${sit}</div>` : null}
            </div>`;
          })}</div>
          <${LevelLegend} />
        </div>
      </div>
    </section>`;
  }

  /* ---------- Saison ---------- */
  function Season({ go, me: meId }) {
    const [who, setWho] = useState("team");
    const [sort, setSort] = useState({ k: "P", dir: -1 });
    const matches = q.played().slice().reverse();
    const withData = matches.filter((m) => !m.noData && q.statsOf(m.id).some((d) => C.isFilled(d)));
    const res = matches.map((m) => C.matchResult(m)).filter(Boolean);
    const wins = res.filter((r) => r.a > r.o).length, losses = res.filter((r) => r.a < r.o).length;
    const setsW = res.reduce((s, r) => s + r.a, 0), setsL = res.reduce((s, r) => s + r.o, 0);
    const setsFor = (m) => {
      const ps = q.playersOf(m.id).filter((p) => C.isFilled(p.doc) && (who === "team" || p.id === who));
      return [].concat.apply([], ps.map((p) => C.setsArray(p.doc)));
    };
    const series = withData.filter((m) => who === "team" || C.isFilled(q.doc(m.id, who)));
    const chartSkills = ["service", "reception", "passe", "attaque"];
    const rows = q.roster().map((p) => {
      const ps = playerSeason(p.id, withData);
      const rates = {};
      ["service", "reception", "passe", "attaque", "bloc"].forEach((k) => { rates[k] = C.sumSkill(ps.all, k); });
      return { p, n: ps.n, sl: ps.sl, rates, P: ps.sl.P, F: ps.sl.F, diff: ps.sl.diff, played: ps.played, total: ps.total, pps: ps.pps == null ? -1 : ps.pps };
    }).filter((r) => r.n > 0);
    const val = (r, k) => (k in r ? r[k] : r.rates[k] && r.rates[k].rate == null ? -1 : r.rates[k].rate);
    if (sort.dir === -1) rows.sort((a, b) => val(b, sort.k) - val(a, sort.k) || a.p.name.localeCompare(b.p.name));
    else rows.sort((a, b) => val(a, sort.k) - val(b, sort.k) || a.p.name.localeCompare(b.p.name));
    const th = (k, label, sub) => html`<th scope="col" aria-sort=${sort.k === k ? (sort.dir < 0 ? "descending" : "ascending") : "none"}>
      <button class="sort" onClick=${() => setSort({ k, dir: sort.k === k ? -sort.dir : -1 })}>${label}${sort.k === k ? (sort.dir < 0 ? " ↓" : " ↑") : ""}</button>${sub ? html`<small>${sub}</small>` : null}</th>`;
    const whoName = who === "team" ? "l’équipe" : q.name(who);
    const perso = who !== "team" ? withData.map((m) => ({ m, d: q.doc(m.id, who) })).filter((x) => x.d && C.hasBilan(x.d)).reverse() : [];

    return html`<div class="page wide">
      <div class="page-head">
        <div><span class="eyebrow">Saison ${(store.config && store.config.season) || C.seasonOf((matches.find((m) => m.date) || {}).date) || C.seasonOf(new Date().toISOString().slice(0, 10))}</span><h1 class="h-page">La saison en chiffres</h1></div>
      </div>
      <div class="kpis season-kpis">
        <div class="kpi"><span class="kpi-l">Matchs</span><span class="kpi-v">${matches.length}</span><span class="kpi-s">${plural(withData.length, "avec des stats", "avec des stats")}</span></div>
        <div class="kpi"><span class="kpi-l">Victoires</span><span class="kpi-v">${wins}</span><span class="kpi-s">${plural(losses, "défaite", "défaites")}</span></div>
        <div class="kpi"><span class="kpi-l">Sets</span><span class="kpi-v">${setsW}–${setsL}</span><span class="kpi-s">gagnés – perdus</span></div>
      </div>

      <div class="filter-row">
        <label for="who-sel" class="lbl-inline">Voir</label>
        <select id="who-sel" value=${who} onChange=${(e) => setWho(e.target.value)}>
          <option value="team">L’équipe</option>
          ${q.roster().map((p) => html`<option key=${p.id} value=${p.id}>${p.name}</option>`)}
        </select>
        ${meId && who !== meId ? html`<button type="button" class="btn ghost sm" onClick=${() => setWho(meId)}><${Icon} name="chart" size=${16} />Mes stats</button>` : null}
      </div>

      ${who !== "team" ? html`<${PersoCard} key=${who} pid=${who} withData=${withData} rows=${rows} />` : null}

      <section class="card">
        <h2 class="h-sec">Taux de transformation, match par match · ${whoName}</h2>
        ${series.length < 2 ? html`
          <p class="muted small">${series.length ? "Un seul match saisi pour l’instant : la courbe apparaîtra dès le deuxième." : "Aucune stat saisie pour l’instant."}</p>
          ${series.length ? html`<div class="meters">${chartSkills.map((k) => { const r = C.sumSkill(setsFor(series[0]), k); return html`<${U.Meter} key=${k} r=${r} label=${C.SKILL[k].label} sub=${r.total ? r.ok + "/" + r.total + " · " + series[0].opponent : "Aucune action"} />`; })}</div>` : null}
        ` : html`<div class="charts">
          ${chartSkills.map((k) => html`<${RateChart} key=${k} title=${C.SKILL[k].label}
            pts=${series.map((m) => { const r = C.sumSkill(setsFor(m), k); return { label: m.opponent.slice(0, 9), full: m.opponent + " · " + shortDate(m.date), rate: r.rate, ok: r.ok, total: r.total }; })} />`)}
        </div>
        <details class="data-view"><summary>Voir les données</summary>
          <div class="tbl-wrap"><table class="tbl">
            <thead><tr><th scope="col" class="left">Match</th>${chartSkills.map((k) => html`<th scope="col" key=${k}>${C.SKILL[k].label}</th>`)}</tr></thead>
            <tbody>${series.map((m) => html`<tr key=${m.id}><th scope="row" class="left">${m.opponent}<small>${shortDate(m.date)}</small></th>
              ${chartSkills.map((k) => { const r = C.sumSkill(setsFor(m), k); return html`<td key=${k}>${pct(r.rate)}<small>${r.ok}/${r.total}</small></td>`; })}</tr>`)}</tbody>
          </table></div></details>`}
      </section>

      <section class="card">
        <h2 class="h-sec">${C.g("Joueurs", "Joueuses")} sur la saison</h2>
        ${!rows.length ? html`<p class="muted">Les totaux apparaîtront après les premières saisies.</p>` : html`
        <div class="tbl-wrap"><table class="tbl rates">
          <thead><tr><th scope="col" class="left">${C.g("Joueur", "Joueuse")}</th>${th("n", "Matchs")}${th("played", "Sets", "joués")}${th("P", "Points")}${th("pps", "Pts/set")}${th("F", "Fautes")}${th("diff", "+/−")}
            ${["service", "reception", "passe", "attaque"].map((k) => th(k, C.SKILL[k].label))}</tr></thead>
          <tbody>${rows.map((r) => html`<tr key=${r.p.id} class=${who === r.p.id ? "hl" : ""}>
            <th scope="row" class="left"><button class="linkish" onClick=${() => { setWho(r.p.id); root.scrollTo({ top: 0, behavior: "smooth" }); }}>${r.p.name}</button>${q.posteLabel(r.p.id) ? html`<small>${q.posteLabel(r.p.id)}</small>` : null}</th>
            <td>${r.n}</td><td>${r.played}<small>/${r.total}</small></td><td><b>${r.P}</b></td><td>${r.pps >= 0 ? nf(r.pps) : "–"}</td><td>${r.F}</td><td><span class=${cx("diff-n", r.diff > 0 && "pos", r.diff < 0 && "neg")}>${signed(r.diff)}</span></td>
            ${["service", "reception", "passe", "attaque"].map((k) => html`<td key=${k}>${r.rates[k].total ? html`<${RateChip} r=${r.rates[k]} compact /><small>${r.rates[k].ok}/${r.rates[k].total}</small>` : html`<span class="muted">–</span>`}</td>`)}
          </tr>`)}</tbody>
        </table></div>
        <p class="muted small">Taux pondérés par le nombre de gestes sur toute la saison. Un set compte comme joué s’il y a au moins une action dans la fiche ; « Pts/set » divise les points par ces sets joués. Touche un nom pour voir sa fiche perso.</p>`}
      </section>

      ${who !== "team" && html`<section class="card">
        <h2 class="h-sec">Bilans de ${q.name(who)} au fil des matchs</h2>
        ${!perso.length ? html`<p class="muted">Aucun bilan écrit pour l’instant.</p>` : html`<ol class="timeline">
          ${perso.map(({ m, d }) => html`<li key=${m.id}><h3>${m.opponent} <small>${fmtDate(m.date)}</small></h3>
            ${d.bilan.pp && html`<p><span class="tag plus">+</span>${d.bilan.pp}</p>`}${d.bilan.pm && html`<p><span class="tag minus">−</span>${d.bilan.pm}</p>`}</li>`)}
        </ol>`}
      </section>`}
    </div>`;
  }

  /* ---------- Import d’un Excel ---------- */
  function ImportSheet({ onDone }) {
    const [state, setState] = useState({ step: "pick" });
    const [opp, setOpp] = useState("");
    const [date, setDate] = useState("");
    const [ra, setRa] = useState("");
    const [ro, setRo] = useState("");
    const onFile = async (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      setState({ step: "reading", file: file.name });
      try {
        const res = await root.StatorIO.readWorkbookFile(file);
        if (!res.players.length) { setState({ step: "pick", error: "Aucune feuille " + C.g("joueur", "joueuse") + " reconnue. Le fichier doit suivre le modèle " + q.us() + " (« Services » en B3, « Attaques » en B24)." }); return; }
        setOpp(res.opponent); setState({ step: "preview", file: file.name, res });
      } catch (err) {
        setState({ step: "pick", error: "Lecture impossible : vérifie qu’il s’agit d’un fichier .xlsx et que tu es connecté à Internet." });
      }
    };
    const doImport = () => {
      const res = state.res;
      const roster = q.roster().slice();
      const idOf = (name) => {
        const hit = roster.find((p) => C.norm(p.name) === C.norm(name));
        if (hit) return hit.id;
        let id = C.slug(name), k = 2;
        while (roster.some((p) => p.id === id)) id = C.slug(name) + "-" + k++;
        roster.push({ id, name: String(name).trim(), active: true });
        return id;
      };
      const ids = res.players.map((p) => idOf(p.name));
      const cfg = Object.assign({ team: q.us() }, store.config || {}, { roster });
      if (!cfg.season && date) cfg.season = C.seasonOf(date);
      api.saveConfig(cfg);
      const a = parseInt(ra, 10), o = parseInt(ro, 10);
      const m = { id: C.uid("m-"), opponent: opp.trim() || "Adversaire", date, venue: "", competition: "", sets: [],
        result: Number.isFinite(a) && Number.isFinite(o) ? { a, o } : null, createdAt: new Date().toISOString(), source: "Import " + state.file };
      api.saveMatch(m);
      res.players.forEach((p, i) => {
        if (!p.filled) return;
        api.saveStats({ id: C.statId(m.id, ids[i]), matchId: m.id, playerId: ids[i], sets: p.sets, bilan: p.bilan, updatedAt: new Date().toISOString() }, true);
      });
      onDone(m);
    };
    if (state.step !== "preview") {
      return html`<div class="import">
        <p>Choisis un fichier Excel de match au format de l’équipe (une feuille par ${C.g("joueur", "joueuse")}). Les stats et les bilans sont repris, y compris ceux écrits directement dans la feuille BILAN.</p>
        <label class="file-drop" for="imp-file"><${Icon} name="up" /><span>${state.step === "reading" ? "Lecture de " + state.file + "…" : "Choisir un fichier .xlsx"}</span></label>
        <input id="imp-file" type="file" accept=".xlsx,.xls,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange=${onFile} class="sr-only" />
        ${state.error && html`<p class="form-err" role="alert">${state.error}</p>`}
      </div>`;
    }
    const res = state.res;
    const filled = res.players.filter((p) => p.filled);
    const known = q.roster();
    const fresh = res.players.filter((p) => !known.some((k) => C.norm(k.name) === C.norm(p.name)));
    const dup = q.matchList().find((m) => C.norm(m.opponent) === C.norm(opp));
    return html`<div class="import">
      <p class="muted small">Fichier : ${state.file}</p>
      <div class="field"><label for="imp-opp"><b>Adversaire</b></label><input id="imp-opp" value=${opp} onInput=${(e) => setOpp(e.target.value)} /></div>
      <div class="field-row">
        <div class="field"><label for="imp-date"><b>Date du match</b><small>Absente du fichier</small></label><input id="imp-date" type="date" value=${date} onInput=${(e) => setDate(e.target.value)} /></div>
        <div class="field"><span class="lbl"><b>Résultat en sets</b><small>Facultatif</small></span>
          <div class="res-inputs"><span>${q.us()}</span><input id="imp-ra" inputmode="numeric" aria-label=${"Sets gagnés par " + q.us()} value=${ra} onInput=${(e) => setRa(e.target.value.replace(/[^0-3]/g, "").slice(0, 1))} /><span>–</span><input id="imp-ro" inputmode="numeric" aria-label="Sets gagnés par l’adversaire" value=${ro} onInput=${(e) => setRo(e.target.value.replace(/[^0-3]/g, "").slice(0, 1))} /></div></div>
      </div>
      <h3 class="h-sub">${plural(filled.length, C.g("joueur", "joueuse") + " avec des stats", C.g("joueurs", "joueuses") + " avec des stats")} sur ${res.players.length}</h3>
      <ul class="imp-list">${filled.map((p) => html`<li key=${p.sheet}><b>${p.name}</b><span>${plural(p.actions, "action", "actions")}${C.hasBilan(p) ? " · bilan" : ""}</span></li>`)}</ul>
      ${fresh.length ? html`<p class="muted small">Ajoutés à l’effectif : ${fresh.map((p) => p.name).join(", ")}.</p>` : null}
      ${dup ? html`<p class="warn small">Un match contre ${dup.opponent} existe déjà (${fmtDate(dup.date)}). L’import en créera un second.</p>` : null}
      <div class="row-btns end"><button class="btn primary" onClick=${doImport}>Importer le match</button></div>
    </div>`;
  }

  /* ---------- Équipe : effectif, postes, données ---------- */
  function Team({ go, openSheet, me }) {
    const [newName, setNewName] = useState("");
    const cfg = store.config || { team: q.us(), roster: [] };
    const roster = q.roster();
    const ro = store.readOnly;
    const save = (patch) => api.saveConfig(Object.assign({}, cfg, patch));
    const rename = (id, name) => { if (!name.trim()) return; save({ roster: roster.map((p) => (p.id === id ? Object.assign({}, p, { name: name.trim() }) : p)) }); };
    const toggle = (id) => save({ roster: roster.map((p) => (p.id === id ? Object.assign({}, p, { active: p.active === false }) : p)) });
    const add = (e) => {
      e.preventDefault();
      const name = newName.trim();
      if (!name) return;
      let id = C.slug(name), k = 2;
      while (roster.some((p) => p.id === id)) id = C.slug(name) + "-" + k++;
      save({ roster: roster.concat([{ id, name, active: true }]) });
      setNewName("");
    };
    const setPoste = (id, poste) => save({ roster: roster.map((p) => (p.id === id ? Object.assign({}, p, { poste }) : p)) });
    // SportEasy : chaque joueur de l’effectif relié à son membre SportEasy (réglé une fois pour la saison).
    const se = store.sporteasy;
    const seMembers = se ? se.members.slice().sort((a, b) => a.name.localeCompare(b.name)) : [];
    const seTaken = new Set(roster.map((p) => p.sporteasy).filter(Boolean));
    const seFree = seMembers.filter((x) => !seTaken.has(x.id));
    const setSe = (id, seId) => save({ roster: roster.map((p) => (p.id === id ? Object.assign({}, p, { sporteasy: seId }) : p)) });
    // Compos types du coach : réutilisées d’un match à l’autre (éditeur de compo, « Partir d’une compo type »).
    const templates = q.templates();
    const removeTemplate = (id) => save({ templates: templates.filter((t) => t.id !== id) });
    return html`<div class="page">
      <span class="eyebrow">Équipe</span>
      <h1 class="h-page">Effectif et réglages</h1>
      <div class="team-grid">
      <section class=${cx("card", se && "roster-wide")}>
        <h2 class="h-sec">Effectif · ${plural(q.active().length, C.g("joueur", "joueuse"), C.g("joueurs", "joueuses"))}</h2>
        <ul class="roster">
          ${roster.map((p) => html`<li key=${p.id} class=${p.active === false ? "off" : ""}>
            <div class="r-pair">
              <input id=${"r-" + p.id} aria-label=${"Nom de " + p.name} value=${p.name} disabled=${ro} onChange=${(e) => rename(p.id, e.target.value)} />
              ${se ? html`<select id=${"rs-" + p.id} class=${cx("se-sel", !p.sporteasy && "none")} aria-label=${"Membre SportEasy de " + p.name} title="Membre SportEasy" value=${p.sporteasy || ""} disabled=${ro} onChange=${(e) => setSe(p.id, e.target.value)}>
                <option value="">SportEasy…</option>
                ${p.sporteasy && !seMembers.some((x) => x.id === p.sporteasy) ? html`<option value=${p.sporteasy}>Membre n° ${p.sporteasy} (pas dans la dernière lecture)</option>` : null}
                ${seMembers.map((x) => html`<option key=${x.id} value=${x.id} disabled=${seTaken.has(x.id) && x.id !== p.sporteasy}>${x.name}</option>`)}
              </select>` : null}
            </div>
            <select id=${"rp-" + p.id} class="poste-sel" aria-label=${"Poste de " + p.name} value=${p.poste || ""} disabled=${ro} onChange=${(e) => setPoste(p.id, e.target.value)}>
              <option value="">Poste…</option>
              ${C.ROLES.map((r) => html`<option key=${r.k} value=${r.k}>${r.label}</option>`)}
            </select>
            ${p.id === me && html`<span class="chip done">toi</span>`}
            <button class="btn ghost sm" disabled=${ro} onClick=${() => toggle(p.id)}>${p.active === false ? "Réintégrer" : "Retirer"}</button>
          </li>`)}
        </ul>
        ${!ro && html`<form class="add-row" onSubmit=${add}>
          <input id="r-new" value=${newName} onInput=${(e) => setNewName(e.target.value)} placeholder=${C.g("Nom du joueur", "Nom de la joueuse")} aria-label=${C.g("Nom du nouveau joueur", "Nom de la nouvelle joueuse")} />
          <button class="btn dark sm" type="submit"><${Icon} name="plus" size=${16} />Ajouter</button>
        </form>`}
        <p class="muted small">${C.g("Un joueur retiré garde ses stats passées ; il n’apparaît", "Une joueuse retirée garde ses stats passées ; elle n’apparaît")} plus dans les nouveaux matchs.</p>
        ${se ? html`<div class="se-links">
          <p class="small"><b class="se-ink">SportEasy</b> : la liste à droite de chaque nom, en vert, relie ${C.g("le joueur", "la joueuse")} à son compte SportEasy. Ses réponses aux convocations (dispo, absent…) remplissent alors ${C.g("les joueurs", "les joueuses")} du match avant le match. À régler une fois pour la saison.</p>
          ${seFree.length ? html`<p class="muted small">Sur SportEasy sans ${C.g("joueur", "joueuse")} dans l’effectif : ${seFree.map((x) => x.name).join(", ")}.</p>` : null}
        </div>` : null}
      </section>
      ${[["match", "Compos types de match", "Nouvelle compo type", "le coach les réutilise d’un match à l’autre (« Partir d’une compo type » dans la compo d’un match).", "Aucune compo type pour l’instant."],
        ["training", "Compos d’entraînement", "Nouvelle compo d’entraînement", "les équipes ou ateliers de l’entraînement. Elles restent ici, à part des matchs : ce qui est mis dans la compo d’un match est lu par l’équipe comme la compo du match.", "Aucune compo d’entraînement pour l’instant."]].map(([kind, title, addLabel, help, none]) => {
        const list = templates.filter((t) => (t.kind === "training") === (kind === "training"));
        return html`<section class="card" key=${kind}>
        <div class="block-head"><h2 class="h-sec">${title}</h2>${!ro && html`<button class="btn dark sm" onClick=${() => openSheet({ type: "lineup", template: null, kind })}><${Icon} name="plus" size=${16} />${addLabel}</button>`}</div>
        <p class="muted small">${C.TEAM.format === 4 ? "Quatre de départ" : "Six de départ, libéro"}, binômes et commentaire : ${help}</p>
        ${list.length ? html`<ul class="tpl-rows">${list.map((t) => html`<li key=${t.id}>
          <button type="button" class="tpl-main linkish" onClick=${() => openSheet({ type: "lineup-view", template: t })}><b>${t.name}</b><small>${Object.keys(t.positions || {}).length} sur le terrain${t.libero ? " + libéro" : ""}${(t.pairs || []).length ? " · " + plural(t.pairs.length, "binôme", "binômes") : ""} · voir</small></button>
          ${!ro && html`<div class="row-btns"><button class="btn ghost sm" onClick=${() => openSheet({ type: "lineup", template: t })}><${Icon} name="edit" size=${15} />Modifier</button>
            <button class="icon-btn" aria-label=${"Supprimer " + t.name} onClick=${() => removeTemplate(t.id)}><${Icon} name="trash" size=${16} /></button></div>`}
        </li>`)}</ul>` : html`<p class="muted small">${none}</p>`}
      </section>`;
      })}

      <div class="col">
      ${C.TEAM.key !== "asvp" && html`<section class="card">
        <h2 class="h-sec">Nom de l’équipe</h2>
        <div class="field"><label for="team-name"><b>Nom court</b><small>tableaux de score, « ${q.us()} – adversaire », fichiers Excel</small></label>
          <input id="team-name" value=${q.us()} maxlength="20" disabled=${ro} onChange=${(e) => { const v = e.target.value.trim(); if (v) save({ team: v }); }} /></div>
      </section>`}
      ${store.mode === "api" && store.coach && html`<section class="card">
        <h2 class="h-sec"><${Icon} name="lock" size=${20} />Profil coach</h2>
        ${store.coach.coach
          ? html`<p>Connecté : <b>${store.coach.coach.name}</b>. Le sélecteur d’équipe est dans le menu (en haut sur téléphone).</p>
              <div class="row-btns">${store.coach.coach.teams.filter((t) => !t.current).map((t) => html`<a key=${t.key} class="btn ghost" href=${t.url}><${Icon} name="swap" size=${18} />Aller à ${t.name}</a>`)}
              <button class="btn ghost" onClick=${() => api.coachLogout()}>Se déconnecter</button></div>`
          : store.coach.available
          ? html`<p class="muted small">Le coach se connecte avec son mot de passe pour passer d’une de ses équipes à l’autre.</p>
              <div class="row-btns"><button class="btn ghost" onClick=${() => openSheet({ type: "coach-login" })}><${Icon} name="lock" size=${18} />Espace coach</button></div>`
          : html`<p class="muted small">Pas encore de profil coach sur ce serveur. Pour le créer : <code>python -m stator.coach</code> (voir DEPLOIEMENT.md).</p>`}
      </section>`}
      <section class=${cx("card", "mode-card", store.mode)}>
        <h2 class="h-sec">${store.mode === "local" ? "Mode hors ligne" : "Base de l’équipe"}</h2>
        <p>${store.mode === "local"
          ? "Les saisies restent sur cet appareil : elles ne sont pas partagées avec l’équipe."
          : ro ? "Tu consultes les stats en lecture seule. Pour saisir, le propriétaire de l’app doit t’inviter comme éditeur."
          : "Chaque saisie est enregistrée tout de suite et visible par toute l’équipe. Rien à envoyer, rien à fusionner."}</p>
      </section>
      ${store.app && store.app.version && html`<section class="card">
        <h2 class="h-sec">Version de l’app</h2>
        <p><b>${store.app.version}</b>${store.app.commit ? html` · commit <code>${store.app.commit}</code>` : null}${store.app.date ? " du " + store.app.date.split("-").reverse().join("/") : ""}</p>
        <p class="muted small">C’est la version qui tourne sur ce serveur. Si le code de commit diffère du dernier commit sur GitHub, le serveur n’est pas à jour : lance la mise à jour (voir DEPLOIEMENT.md).</p>
      </section>`}
      </div>
      </div>
    </div>`;
  }

  root.StatorSeason = { Season, Team, ImportSheet };
})(window);
