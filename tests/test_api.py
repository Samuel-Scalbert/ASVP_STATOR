from stator.models import StatCount, db

FICHE = {
    "id": "m-exemple__joueur-a", "matchId": "m-exemple", "playerId": "joueur-a",
    "sets": {"1": {"service": {"incisif": 1, "cadeau": 1, "erreur": 1}, "attaque": {"decisive_p3": 3, "erreur": 2}},
             # Réceptions par situation, et une réception comptée avant les situations (toujours acceptée).
             "2": {"bloc": {"present": 5}, "reception": {"reussie_service": 4, "correcte_attaque": 1, "erreur_relance": 1, "reussie": 2}}},
    "bilan": {"pp": "Présent au bloc", "pm": "Service", "cp": "", "cm": ""},
}


def test_page_and_static_files(client):
    page = client.get("/")
    assert page.status_code == 200 and b"<!doctype html>" in page.data and b"ASVP Stator" in page.data
    assert b"js/app.js?v=" in page.data and page.headers["Cache-Control"] == "no-cache"  # pas de vieux scripts en cache
    assert client.get("/js/core.js").status_code == 200
    assert client.get("/referentiel.json").status_code == 200
    assert client.get("/stator/models.py").status_code == 404


def test_state_round_trip(team):
    assert team.put("/api/stats/m-exemple__joueur-a", json=FICHE).status_code == 200
    state = team.get("/api/state").get_json()
    assert state["config"]["roster"][0] == {"id": "joueur-a", "name": "Joueur A", "active": True, "poste": "central"}
    m = state["matches"]["m-exemple"]
    assert m["date"] == "2026-10-18" and m["sets"][0] == {"a": 25, "o": 18} and m["result"] is None
    doc = state["stats"]["m-exemple__joueur-a"]
    assert doc["sets"] == FICHE["sets"] and doc["bilan"]["pp"] == "Présent au bloc"


def test_rewriting_a_sheet_replaces_counts(team, app):
    team.put("/api/stats/m-exemple__joueur-a", json=FICHE)
    lighter = dict(FICHE, sets={"1": {"service": {"incisif": 2}}})
    assert team.put("/api/stats/m-exemple__joueur-a", json=lighter).status_code == 200
    assert team.get("/api/state").get_json()["stats"]["m-exemple__joueur-a"]["sets"] == {"1": {"service": {"incisif": 2}}}
    with app.app_context():
        assert db.session.query(StatCount).count() == 1


def test_rewriting_set_scores(team):
    r = team.put("/api/matches/m-exemple", json={"opponent": "Club Exemple", "sets": [{"a": 25, "o": 23}], "result": None})
    assert r.status_code == 200
    assert team.get("/api/state").get_json()["matches"]["m-exemple"]["sets"] == [{"a": 25, "o": 23}]


def test_deleting_a_match_deletes_its_sheets(team, app):
    team.put("/api/stats/m-exemple__joueur-a", json=FICHE)
    assert team.delete("/api/matches/m-exemple").status_code == 204
    state = team.get("/api/state").get_json()
    assert state["matches"] == {} and state["stats"] == {}
    with app.app_context():
        assert db.session.query(StatCount).count() == 0


def test_invalid_data_is_refused_with_a_message(team):
    bad = dict(FICHE, sets={"1": {"service": {"inconnu": 1}}})
    r = team.put("/api/stats/m-exemple__joueur-a", json=bad)
    assert r.status_code == 400 and "inconnue" in r.get_json()["error"]
    assert team.put("/api/matches/m-x", json={"opponent": ""}).status_code == 400
    assert team.put("/api/stats/m-exemple__joueur-b", json=FICHE).status_code == 400  # id incohérent
    assert team.put("/api/config", json={"roster": [{"id": "a", "name": "A", "poste": "gardien"}]}).status_code == 400


def test_match_video_link(team):
    r = team.put("/api/matches/m-exemple", json={"opponent": "Club Exemple", "video": "https://youtu.be/abc123XYZ_0"})
    assert r.status_code == 200
    assert team.get("/api/state").get_json()["matches"]["m-exemple"]["video"] == "https://youtu.be/abc123XYZ_0"
    assert team.put("/api/matches/m-exemple", json={"opponent": "Club Exemple", "video": "javascript:alert(1)"}).status_code == 400


def test_version_is_exposed(client):
    health = client.get("/api/health").get_json()
    assert health["ok"] is True and health["version"]
    assert client.get("/api/state").get_json()["app"]["version"] == health["version"]


def test_match_squad(team):
    r = team.put("/api/matches/m-exemple", json={"opponent": "Club Exemple", "squad": ["joueur-a", "joueur-b", "joueur-a"]})
    assert r.status_code == 200
    assert team.get("/api/state").get_json()["matches"]["m-exemple"]["squad"] == ["joueur-a", "joueur-b"]
    assert team.put("/api/matches/m-exemple", json={"opponent": "Club Exemple", "squad": "joueur-a"}).status_code == 400


def test_match_without_video(team):
    r = team.put("/api/matches/m-sans-video", json={"opponent": "Club Exemple", "noData": True, "result": {"a": 1, "o": 3}})
    assert r.status_code == 200
    m = team.get("/api/state").get_json()["matches"]["m-sans-video"]
    assert m["noData"] is True and m["result"] == {"a": 1, "o": 3}
    assert team.put("/api/matches/m-sans-score", json={"opponent": "Club Exemple", "noData": True}).status_code == 400
    assert team.get("/api/state").get_json()["matches"]["m-exemple"]["noData"] is False


def test_video_on_discord_and_closed_match(team):
    r = team.put("/api/matches/m-exemple", json={"opponent": "Club Exemple", "videoKind": "discord",
                                                  "videoNote": "match-retour.mp4", "video": "https://ignore.me", "closed": True})
    assert r.status_code == 200
    m = team.get("/api/state").get_json()["matches"]["m-exemple"]
    assert (m["videoKind"], m["videoNote"], m["video"], m["closed"]) == ("discord", "match-retour.mp4", "", True)
    assert team.put("/api/matches/m-exemple", json={"opponent": "Club Exemple", "videoKind": "cassette"}).status_code == 400
    assert team.put("/api/matches/m-exemple", json={"opponent": "Club Exemple", "videoKind": "lien", "video": ""}).status_code == 400


def test_excel_version_pending_on_a_sheet(team):
    excel = {"status": "pending", "sets": {"1": {"attaque": {"decisive_p3": 4}}}, "bilan": {"pp": "Vu dans l'Excel"},
             "file": "ASVP - Club Exemple.xlsx", "at": "2026-10-22"}
    r = team.put("/api/stats/m-exemple__joueur-a", json=dict(FICHE, source="app", excel=excel))
    assert r.status_code == 200
    doc = team.get("/api/state").get_json()["stats"]["m-exemple__joueur-a"]
    assert doc["source"] == "app" and doc["excel"]["status"] == "pending"
    assert doc["excel"]["sets"] == excel["sets"] and doc["excel"]["bilan"]["pp"] == "Vu dans l'Excel"
    assert doc["sets"] == FICHE["sets"]  # la saisie de l'app n'est pas touchée
    bad = dict(excel, sets={"1": {"attaque": {"inconnue": 1}}})
    assert team.put("/api/stats/m-exemple__joueur-a", json=dict(FICHE, excel=bad)).status_code == 400
    assert team.put("/api/stats/m-exemple__joueur-a", json=dict(FICHE, source="papier")).status_code == 400
    team.put("/api/stats/m-exemple__joueur-a", json=dict(FICHE, excel=None))
    assert team.get("/api/state").get_json()["stats"]["m-exemple__joueur-a"]["excel"] is None


def test_api_level_is_exposed_for_stale_page_detection(client):
    assert client.get("/api/state").get_json()["app"]["api"] >= 5


def test_upcoming_match_time(team):
    match = {"opponent": "Club Exemple", "date": "2026-11-07", "time": "20:30", "venue": "ext"}
    assert team.put("/api/matches/m-avenir", json=match).status_code == 200
    assert team.get("/api/state").get_json()["matches"]["m-avenir"]["time"] == "20:30"
    # Une ancienne page n'envoie pas l'heure : elle est conservée.
    assert team.put("/api/matches/m-avenir", json={"opponent": "Club Exemple", "date": "2026-11-07"}).status_code == 200
    assert team.get("/api/state").get_json()["matches"]["m-avenir"]["time"] == "20:30"
    assert team.put("/api/matches/m-avenir", json=dict(match, time="")).status_code == 200
    assert team.get("/api/state").get_json()["matches"]["m-avenir"]["time"] == ""
    r = team.put("/api/matches/m-avenir", json=dict(match, time="25:00"))
    assert r.status_code == 400 and "Heure" in r.get_json()["error"]


def test_installable_app_manifest_and_icons(client):
    page = client.get("/").data
    assert b'rel="manifest" href="manifest.webmanifest"' in page and b'rel="apple-touch-icon"' in page
    res = client.get("/manifest.webmanifest")
    assert res.status_code == 200 and res.mimetype == "application/manifest+json"
    manifest = res.get_json(force=True)
    assert manifest["display"] == "standalone" and manifest["short_name"]
    sizes = {i["sizes"] for i in manifest["icons"]}
    assert {"192x192", "512x512"} <= sizes and any(i.get("purpose") == "maskable" for i in manifest["icons"])
    for icon in manifest["icons"] + [i for s in manifest["shortcuts"] for i in s["icons"]]:
        img = client.get("/" + icon["src"])
        assert img.status_code == 200 and img.mimetype == "image/png", icon["src"]


LINEUP = {"label": "Set 1", "positions": {"1": "joueur-a", "2": "joueur-c"}, "libero": "joueur-b",
          "pairs": [["joueur-a", "joueur-c"]], "comment": "Compo de base"}
CONSIGNES = [{"text": "Servir long", "level": 1}, {"text": "Bloc sur le pointu", "level": 2}]


def test_coach_lineups_and_consignes(team):
    match = {"opponent": "Club Exemple", "date": "2026-12-05", "lineups": [LINEUP], "consignes": CONSIGNES}
    assert team.put("/api/matches/m-prepa", json=match).status_code == 200
    m = team.get("/api/state").get_json()["matches"]["m-prepa"]
    assert m["lineups"] == [LINEUP] and m["consignes"] == CONSIGNES
    # Une page plus ancienne n'envoie ni compos ni consignes : elles sont conservées.
    assert team.put("/api/matches/m-prepa", json={"opponent": "Club Exemple", "date": "2026-12-05"}).status_code == 200
    m = team.get("/api/state").get_json()["matches"]["m-prepa"]
    assert m["lineups"] == [LINEUP] and m["consignes"] == CONSIGNES
    assert team.put("/api/matches/m-prepa", json=dict(match, lineups=[], consignes=[])).status_code == 200
    m = team.get("/api/state").get_json()["matches"]["m-prepa"]
    assert m["lineups"] == [] and m["consignes"] == []
    bad = [dict(LINEUP, positions={"1": "joueur-a", "2": "joueur-a"}),      # un joueur à deux positions
           dict(LINEUP, positions={"7": "joueur-a"}),                        # position inconnue
           dict(LINEUP, libero="joueur-a"),                                  # le libéro est aussi en position 1
           dict(LINEUP, pairs=[["joueur-a", "joueur-a"]]),                   # binôme avec soi-même
           dict(LINEUP, pairs=[["joueur-a", "joueur-c"], ["joueur-c", "joueur-a"]]),  # deux fois le même binôme
           dict(LINEUP, comment="x" * 1001)]
    for lineup in bad:
        assert team.put("/api/matches/m-prepa", json=dict(match, lineups=[lineup])).status_code == 400
    assert team.put("/api/matches/m-prepa", json=dict(match, lineups=[LINEUP] * 5)).status_code == 400
    # Un remplaçant peut être le binôme de plusieurs titulaires (un R4 remplaçant pour les deux R4).
    shared = dict(LINEUP, pairs=[["joueur-a", "joueur-d"], ["joueur-c", "joueur-d"]])
    assert team.put("/api/matches/m-prepa", json=dict(match, lineups=[shared])).status_code == 200
    assert team.get("/api/state").get_json()["matches"]["m-prepa"]["lineups"] == [shared]
    for consignes in ([{"text": "x", "level": 4}], [{"text": "x" * 1001, "level": 1}], [{"text": "x"}], [{"text": "x", "level": True}],
                      [{"text": "x", "level": 1, "roles": ["gardien"]}], [{"text": "x", "level": 1, "roles": "passeur"}]):
        assert team.put("/api/matches/m-prepa", json=dict(match, consignes=consignes)).status_code == 400


def test_old_free_text_note_becomes_consignes(team, app):
    from stator.models import Match, db
    with app.app_context():
        db.session.get(Match, "m-exemple").coach_note = "- Servir long\n- Bloc fermé"
        db.session.commit()
    assert team.get("/api/state").get_json()["matches"]["m-exemple"]["consignes"] == [
        {"text": "Servir long", "level": 2}, {"text": "Bloc fermé", "level": 2}]


def test_lineup_templates(team):
    roster = [{"id": "joueur-a", "name": "Joueur A", "active": True, "poste": "central"},
              {"id": "joueur-b", "name": "Joueur B", "active": True, "poste": "libero"},
              {"id": "joueur-c", "name": "Joueur C", "active": True}]
    tpl = {"id": "t-base", "name": "Compo de base", "positions": {"3": "joueur-a"}, "libero": "joueur-b",
           "pairs": [["joueur-a", "joueur-c"]], "comment": ""}
    assert team.put("/api/config", json={"roster": roster, "templates": [tpl]}).status_code == 200
    assert team.get("/api/state").get_json()["config"]["templates"] == [dict(tpl, label="")]
    assert team.put("/api/config", json={"roster": roster}).status_code == 200            # sans le champ : conservées
    assert len(team.get("/api/state").get_json()["config"]["templates"]) == 1
    for templates in ([dict(tpl, name="")], [dict(tpl, pairs=[["joueur-a", "joueur-z"]])], [tpl] * 25):
        assert team.put("/api/config", json={"roster": roster, "templates": templates}).status_code == 400
    assert team.put("/api/config", json={"roster": roster, "templates": []}).status_code == 200
    assert team.get("/api/state").get_json()["config"]["templates"] == []


def test_club_logos_are_small_webp_files(client):
    from pathlib import Path
    logos = sorted(Path(__file__).resolve().parent.parent.joinpath("web", "img", "clubs").glob("*.webp"))
    assert logos, "aucun logo de club"
    for logo in logos:
        assert logo.stat().st_size < 8 * 1024, logo.name           # petits fichiers : peu de stockage sur le serveur
        res = client.get("/img/clubs/" + logo.name)
        assert res.status_code == 200 and res.mimetype == "image/webp", logo.name


def test_news_screenshots_are_small_webp_files(client):
    """Captures des Nouveautés : WebP légers, toutes présentes (peu de stockage sur PythonAnywhere)."""
    import re
    from pathlib import Path
    web = Path(__file__).resolve().parent.parent / "web"
    shots = sorted((web / "img" / "news").glob("*"))
    used = set(re.findall(r'shot: "(img/news/[^"]+)"', (web / "js" / "news.js").read_text(encoding="utf-8")))
    assert used == {"img/news/" + p.name for p in shots}      # chaque capture sert, chaque capture citée existe
    for shot in shots:
        assert shot.suffix == ".webp" and shot.stat().st_size <= 60 * 1024, shot.name
        assert client.get("/img/news/" + shot.name).mimetype == "image/webp", shot.name
    assert sum(p.stat().st_size for p in shots) <= 600 * 1024  # au-delà : retirer les plus anciennes


def test_passes_to_back_row_positions(team):
    """Les passes se notent aussi vers les postes 6 et 1 (attaque de l'arrière)."""
    ref = team.get("/referentiel.json").get_json()
    assert [p["n"] for p in ref["court_positions"]] == [4, 3, 2, 6, 1]
    fiche = dict(FICHE, sets={"1": {"passe": {"reussie_p6": 2, "reussie_p1": 1, "moyenne_p1": 1, "reussie_p3": 4}}})
    assert team.put("/api/stats/m-exemple__joueur-a", json=fiche).status_code == 200
    assert team.get("/api/state").get_json()["stats"]["m-exemple__joueur-a"]["sets"] == fiche["sets"]


def test_consignes_without_priority_and_long_text(team):
    """Une consigne peut n'avoir aucune priorité (0) et tenir sur plusieurs lignes, jusqu'à 1000 caractères."""
    long_rule = ("Tout joueur qui commet 3 fautes directes est remplacé. " * 8).strip() + "\nPour le reste, les schémas parlent d'eux-mêmes."
    consignes = [{"text": long_rule, "level": 0}, {"text": "Servir long", "level": 1}]
    assert len(long_rule) > 300
    r = team.put("/api/matches/m-prepa", json={"opponent": "Club Exemple", "date": "2026-12-05", "consignes": consignes})
    assert r.status_code == 200 and r.get_json()["consignes"] == consignes


def test_consignes_for_some_roles(team):
    """Une consigne peut viser des postes (pour le filtre « Pour moi ») ; sans poste, elle vaut pour tous."""
    consignes = [{"text": "Bloc ligne sur leur 4", "level": 1, "roles": ["libero", "central"]}, {"text": "Enjoy", "level": 0, "roles": []}]
    r = team.put("/api/matches/m-prepa", json={"opponent": "Club Exemple", "date": "2026-12-05", "consignes": consignes})
    assert r.status_code == 200
    # Rangés dans l'ordre du référentiel ; une liste vide n'est pas enregistrée.
    assert r.get_json()["consignes"] == [{"text": "Bloc ligne sur leur 4", "level": 1, "roles": ["central", "libero"]},
                                         {"text": "Enjoy", "level": 0}]


def test_match_video_per_set(team):
    base = {"opponent": "EUX", "date": "2026-11-21", "squad": []}
    pl = "https://www.youtube.com/playlist?list=PLabc"
    # Une vidéo par set : playlist et/ou un lien par set (les vides de la fin sont retirés).
    r = team.put("/api/matches/m-v", json=dict(base, videoKind="sets", video=pl, setVideos=["", "https://youtu.be/abcdefghijk", ""]))
    assert r.status_code == 200
    m = r.get_json()
    assert (m["videoKind"], m["video"], m["setVideos"]) == ("sets", pl, ["", "https://youtu.be/abcdefghijk"])
    # Match entier : pas de vidéos par set gardées.
    m = team.put("/api/matches/m-v", json=dict(base, videoKind="lien", video="https://youtu.be/zzzzzzzzzzz", setVideos=["https://x.example"])).get_json()
    assert (m["videoKind"], m["setVideos"]) == ("lien", [])
    for bad in (dict(videoKind="sets", video="", setVideos=["", ""]), dict(videoKind="sets", video="", setVideos=["ftp://x"]),
                dict(videoKind="sets", video="", setVideos=["https://a"] * 6)):
        assert team.put("/api/matches/m-v", json=dict(base, **bad)).status_code == 400


def test_locked_sheet_refuses_changes_until_reopened(team):
    url = "/api/stats/m-exemple__joueur-a"
    assert team.get("/api/state").get_json()["stats"] == {}
    team.put(url, json=FICHE)
    locked = team.put(url, json=dict(FICHE, lockedAt="2026-11-30T20:00:00Z")).get_json()
    assert locked["lockedAt"]
    # Plus de changement, ni par la page (lockedAt envoyé) ni par une page plus ancienne (sans lockedAt).
    other = dict(FICHE, bilan={"pp": "Changé", "pm": "", "cp": "", "cm": ""})
    for doc in (dict(other, lockedAt=locked["lockedAt"]), other):
        r = team.put(url, json=doc)
        assert r.status_code == 400 and "clôturée" in r.get_json()["error"]
    state = team.get("/api/state").get_json()["stats"]["m-exemple__joueur-a"]
    assert state["bilan"]["pp"] == "Présent au bloc" and state["lockedAt"]
    # Rouvrir (lockedAt vide) : la fiche se modifie de nouveau.
    assert team.put(url, json=dict(FICHE, lockedAt=None)).get_json()["lockedAt"] is None
    assert team.put(url, json=dict(other, lockedAt=None)).status_code == 200



def test_personal_consignes_written_by_the_coach_only(app, team):
    from tests.test_teams import make_coach
    roster = team.get("/api/state").get_json()["config"]["roster"]
    perso = lambda: team.get("/api/state").get_json()["config"]["consignes"]
    assert perso() == {}
    # Sans profil coach (app locale), tout le monde les écrit ; textes vides retirés.
    team.put("/api/config", json={"roster": roster, "consignes": {"joueur-a": "  Bloc sur le pointu ", "joueur-b": "  "}})
    assert perso() == {"joueur-a": "Bloc sur le pointu"}
    # Avec un profil coach : un joueur ne les change pas (son envoi de l'effectif passe quand même).
    make_coach(app)
    r = team.put("/api/config", json={"roster": roster, "consignes": {"joueur-a": "Changé par un joueur"}})
    assert r.status_code == 200 and perso() == {"joueur-a": "Bloc sur le pointu"}
    team.post("/api/coach/login", json={"password": "mot-de-passe-coach"})
    team.put("/api/config", json={"roster": roster, "consignes": {"joueur-b": "Parle en défense"}})
    assert perso() == {"joueur-b": "Parle en défense"}
    assert team.put("/api/config", json={"roster": roster, "consignes": {"joueur-a": "x" * 1001}}).status_code == 400
    # Une page plus ancienne, qui n'envoie pas « consignes », ne les efface pas.
    team.put("/api/config", json={"roster": roster})
    assert perso() == {"joueur-b": "Parle en défense"}


SCHEMA = {"id": "sc-bloc-4", "name": "Bloc sur leur 4", "cat": "bloc", "rot": 0, "note": "Le central ferme",
          "players": [{"k": "a", "role": "r4", "x": 1.5, "y": 1.2}, {"k": "b", "role": "central", "x": 6.9, "y": 0.4}],
          "zones": [{"pts": [[0, 1.5], [3, 1.5], [3, 4], [0, 4]], "owner": "a", "text": "Petite diagonale"}],
          "opp": [[8, -1]]}


def test_schemas_written_by_everyone(app, team):
    from tests.test_teams import make_coach
    roster = team.get("/api/state").get_json()["config"]["roster"]
    schemas = lambda: team.get("/api/state").get_json()["config"]["schemas"]
    assert schemas() == []
    # Sans profil coach (app locale), tout le monde les écrit ; textes nettoyés.
    r = team.put("/api/config", json={"roster": roster, "schemas": [dict(SCHEMA, name="  Bloc sur leur 4 ")]})
    assert r.status_code == 200 and schemas() == [SCHEMA]
    # Une page plus ancienne, qui n'envoie pas « schemas », ne les efface pas.
    team.put("/api/config", json={"roster": roster})
    assert schemas() == [SCHEMA]
    # L'étiquette d'un joueur (première version) n'est plus gardée : la pastille affiche son poste.
    old = dict(SCHEMA, players=[dict(SCHEMA["players"][0], label="R4a"), SCHEMA["players"][1]])
    assert team.put("/api/config", json={"roster": roster, "schemas": [old]}).status_code == 200
    assert schemas() == [SCHEMA]
    # Avec un profil coach : un joueur les change aussi, et le coach connecté de même.
    make_coach(app)
    assert team.put("/api/config", json={"roster": roster, "schemas": []}).status_code == 200
    assert schemas() == []
    team.post("/api/coach/login", json={"password": "mot-de-passe-coach"})
    assert team.put("/api/config", json={"roster": roster, "schemas": [SCHEMA]}).status_code == 200
    assert schemas() == [SCHEMA]


def test_schemas_rejected(team):
    roster = team.get("/api/state").get_json()["config"]["roster"]
    bad = [
        dict(SCHEMA, name=""), dict(SCHEMA, cat="attaque"), dict(SCHEMA, rot=7),
        dict(SCHEMA, players=[{"k": "a", "role": "ailier", "x": 1, "y": 1}]),
        dict(SCHEMA, players=[{"k": "a", "role": "r4", "x": 30, "y": 1}]),
        dict(SCHEMA, zones=[{"pts": [[0, 0], [1, 1]], "owner": "a"}]),
        dict(SCHEMA, zones=[{"pts": [[0, 0], [1, 1], [2, 0]], "owner": "zz"}]),
        dict(SCHEMA, opp=[[1, 1]] * 4),
    ]
    for s in bad:
        assert team.put("/api/config", json={"roster": roster, "schemas": [s]}).status_code == 400, s
    assert team.put("/api/config", json={"roster": roster, "schemas": [SCHEMA, SCHEMA]}).status_code == 400


def test_schemas_moves_priorities_and_lanes(team):
    roster = team.get("/api/state").get_json()["config"]["roster"]
    s = dict(SCHEMA, lanes=False,
             players=[dict(SCHEMA["players"][0], **{"from": [1.5, 0.5]}), SCHEMA["players"][1]],
             zones=[dict(SCHEMA["zones"][0], level=1, prio=True)])
    assert team.put("/api/config", json={"roster": roster, "schemas": [s]}).status_code == 200
    got = team.get("/api/state").get_json()["config"]["schemas"][0]
    assert got["lanes"] is False and got["players"][0]["from"] == [1.5, 0.5]
    assert got["zones"][0]["level"] == 1 and got["zones"][0]["prio"] is True
    for bad in (dict(s, zones=[dict(SCHEMA["zones"][0], level=4)]),
                dict(s, players=[dict(SCHEMA["players"][0], **{"from": [40, 0]})])):
        assert team.put("/api/config", json={"roster": roster, "schemas": [bad]}).status_code == 400


def test_schemas_advanced_mode_and_attacks(team):
    roster = team.get("/api/state").get_json()["config"]["roster"]
    attack = {"name": "Grande diag", "to": [0.6, 8.4], "owner": "a"}
    s = dict(SCHEMA, adv=True, attacks=[attack])
    assert team.put("/api/config", json={"roster": roster, "schemas": [s]}).status_code == 200
    got = team.get("/api/state").get_json()["config"]["schemas"][0]
    assert got["adv"] is True and got["attacks"] == [attack]
    for bad in (dict(s, attacks=[dict(attack, owner="zz")]), dict(s, attacks=[dict(attack, name="")]),
                dict(s, attacks=[dict(attack, opp=1)]), dict(s, attacks=[attack] * 13)):
        assert team.put("/api/config", json={"roster": roster, "schemas": [bad]}).status_code == 400
