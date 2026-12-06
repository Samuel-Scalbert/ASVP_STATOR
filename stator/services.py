"""Lecture et écriture des données au format échangé avec l'interface (mêmes documents
que la version artefact : config, matches, stats)."""
from __future__ import annotations

import json
import re
import unicodedata
from datetime import date, datetime

from flask import current_app

from .models import Match, Player, SetScore, Setting, StatCount, StatSheet, db, utcnow
from . import coach, referentiel
from .referentiel import field_ids

ID_RE = re.compile(r"^[A-Za-z0-9_\-.~:@+]{1,170}$")
VENUES = {"", "dom", "ext"}
VIDEO_KINDS = {"", "lien", "sets", "discord"}  # lien : le match entier (ou une playlist) ; sets : une vidéo par set
TIME_RE = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")
SOURCES = {"app", "excel"}


class InvalidData(ValueError):
    """Données refusées : le message est renvoyé tel quel à l'interface."""


def slug(text: str) -> str:
    s = unicodedata.normalize("NFD", str(text or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-") or "joueur"


def norm(text: str) -> str:
    s = unicodedata.normalize("NFD", str(text or "")).encode("ascii", "ignore").decode().lower()
    return re.sub(r"\s+", " ", s).strip()


def _iso(dt: datetime | None) -> str:
    return dt.isoformat(timespec="seconds") + "Z" if dt else ""


def _check_id(value: str, what: str) -> str:
    if not isinstance(value, str) or not ID_RE.match(value):
        raise InvalidData(f"Identifiant de {what} invalide.")
    return value


def _int(value, what: str, lo: int = 0, hi: int = 99) -> int:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or int(value) != value or not lo <= value <= hi:
        raise InvalidData(f"{what} : nombre entier attendu entre {lo} et {hi}.")
    return int(value)


# ---------------------------------------------------------------- lecture
def get_setting(key: str, default: str = "") -> str:
    s = db.session.get(Setting, key)
    return s.value if s else default


def config_doc() -> dict | None:
    players = db.session.scalars(db.select(Player).order_by(Player.sort_order, Player.name)).all()
    if not players and not db.session.get(Setting, "team"):
        return None
    links = se_links()
    return {
        "team": get_setting("team", "ASVP"),
        "season": get_setting("season"),
        "roster": [{"id": p.id, "name": p.name, "active": p.active, **({"poste": p.poste} if p.poste else {}),
                    **({"sporteasy": links[p.id]} if p.id in links else {})}
                   for p in players],
        "templates": json.loads(get_setting("lineup_templates") or "[]"),
        "consignes": json.loads(get_setting("player_consignes") or "{}"),  # consignes perso de la saison
        "schemas": json.loads(get_setting("schemas") or "[]"),  # schémas du coach : positions et zones
    }


def match_doc(m: Match) -> dict:
    result = None if m.result_asvp is None or m.result_opp is None else {"a": m.result_asvp, "o": m.result_opp}
    return {
        "id": m.id, "opponent": m.opponent,
        "date": m.match_date.isoformat() if m.match_date else "",
        "time": m.match_time or "",
        "venue": m.venue or "", "competition": m.competition or "", "video": m.video_url or "",
        "squad": [p for p in (m.squad or "").split(",") if p],
        "noData": bool(m.no_data),
        "videoKind": m.video_kind or ("lien" if m.video_url else ""),
        "videoNote": m.video_note or "",
        "setVideos": json.loads(m.set_videos) if m.set_videos else [],
        "closed": bool(m.closed),
        "sets": [{"a": s.asvp, "o": s.opp} for s in m.set_scores],
        "result": result, "source": m.source or "",
        "lineups": json.loads(m.lineup_json) if m.lineup_json else [],
        "consignes": consignes_doc(m.coach_note or ""),
        "createdAt": _iso(m.created_at), "updatedAt": _iso(m.updated_at),
    }


def sheet_doc(s: StatSheet, field_by_id: dict[str, tuple[str, str]]) -> dict:
    sets: dict[str, dict] = {}
    for c in s.counts:
        skill, key = field_by_id.get(c.field_id, (None, None))
        if skill is None:
            continue
        sets.setdefault(str(c.set_no), {}).setdefault(skill, {})[key] = c.count
    return {
        "id": s.id, "matchId": s.match_id, "playerId": s.player_id, "sets": sets,
        "bilan": {"pp": s.bilan_perso_plus, "pm": s.bilan_perso_moins,
                  "cp": s.bilan_collectif_plus, "cm": s.bilan_collectif_moins},
        "source": s.source or "app",
        "excel": json.loads(s.excel_json) if s.excel_json else None,
        "lockedAt": _iso(s.locked_at) or None,
        "updatedAt": _iso(s.updated_at),
    }


def league_doc() -> dict | None:
    """Championnat tel que lu sur le site FFVolley, avec les corrections de l'équipe par-dessus.

    Un match corrigé garde les valeurs du site dans « ffvb » (seulement celles qui diffèrent) et porte
    les infos ajoutées par l'équipe dans « fix » (rendez-vous, message, date de la correction)."""
    raw = get_setting("league")
    if not raw:
        return None
    league = json.loads(raw)
    fixes = _league_fixes()
    for m in league.get("matches", []):
        f = fixes.get(m["code"])
        if not f:
            continue
        before = {}
        for key in ("date", "time", "gym"):
            if f.get(key) and f[key] != m.get(key, ""):
                before[key] = m.get(key, "")
                m[key] = f[key]
        if f.get("gym") and f.get("address"):
            league.setdefault("gyms", {})[f["gym"]] = f["address"]
        if before:
            m["ffvb"] = before
        m["fix"] = {k: f[k] for k in ("meet", "note", "updatedAt") if f.get(k)}
    _se_dates(league)
    codes = {m["code"] for m in league.get("matches", [])}
    league["sheets"] = sorted(c for c in _league_sheets() if c in codes)  # feuilles de match lues (détail : GET)
    return league


def state() -> dict:
    by_id = {v: k for k, v in field_ids().items()}
    matches = db.session.scalars(db.select(Match)).all()
    sheets = db.session.scalars(db.select(StatSheet)).all()
    return {
        "config": config_doc(),
        "matches": {m.id: match_doc(m) for m in matches},
        "stats": {s.id: sheet_doc(s, by_id) for s in sheets},
        "league": league_doc(),
        "sporteasy": sporteasy_doc(),
    }


# ---------------------------------------------------------------- écriture
def ensure_player(player_id: str, name: str | None = None) -> Player:
    p = db.session.get(Player, player_id)
    if p is None:
        order = (db.session.scalar(db.select(db.func.max(Player.sort_order))) or 0) + 1
        p = Player(id=player_id, name=(name or player_id).strip() or player_id, active=True, sort_order=order)
        db.session.add(p)
    return p


def save_config(doc: dict, roles: set[str]) -> None:
    if not isinstance(doc, dict) or not isinstance(doc.get("roster", []), list):
        raise InvalidData("Configuration d'équipe invalide.")
    for key in ("team", "season"):
        if key in doc:
            s = db.session.get(Setting, key) or Setting(key=key)
            s.value = str(doc.get(key) or "")[:100]
            db.session.add(s)
    for i, item in enumerate(doc.get("roster", [])):
        pid = _check_id(item.get("id"), "joueur")
        name = str(item.get("name") or "").strip()
        if not name:
            raise InvalidData("Chaque joueur doit avoir un nom.")
        poste = item.get("poste") or None
        if poste is not None and poste not in roles:
            raise InvalidData(f"Poste inconnu : {poste}.")
        p = ensure_player(pid, name)
        p.name, p.poste, p.active, p.sort_order = name[:120], poste, item.get("active", True) is not False, i
    _save_links(doc.get("roster", []))
    if "templates" in doc:  # compos types du coach (une page plus ancienne ne les envoie pas : on les garde)
        ids = {item.get("id") for item in doc.get("roster", [])}
        templates = doc.get("templates") or []
        if not isinstance(templates, list) or len(templates) > 24:
            raise InvalidData("Compos types : 24 au plus.")
        clean = []
        for t in templates:
            if not isinstance(t, dict) or not t.get("name") or not isinstance(t["name"], str) or len(t["name"]) > 40:
                raise InvalidData("Compo type : un nom de 40 caractères au plus.")
            kind = {"kind": "training"} if t.get("kind") == "training" else {}  # compo d'entraînement, à part des matchs
            clean.append({"id": _check_id(t.get("id"), "compo type"), "name": t["name"].strip(), **kind, **_lineup(t, ids)})
        s = db.session.get(Setting, "lineup_templates") or Setting(key="lineup_templates")
        s.value = json.dumps(clean, ensure_ascii=False, separators=(",", ":"))
        db.session.add(s)
    # Consignes perso de la saison (onglet Consignes) : écrites par le coach connecté seulement, s'il a un profil.
    # Les autres envois de la config (effectif, compos types…) les renvoient telles quelles et ne les changent pas.
    if "consignes" in doc and (coach.profile() is None or coach.is_coach()):
        s = db.session.get(Setting, "player_consignes") or Setting(key="player_consignes")
        s.value = json.dumps(_consignes_perso(doc.get("consignes") or {}), ensure_ascii=False, separators=(",", ":"))
        db.session.add(s)
    # Schémas (onglet Schémas) : même règle que les consignes perso, seul le coach connecté les change.
    if "schemas" in doc and (coach.profile() is None or coach.is_coach()):
        s = db.session.get(Setting, "schemas") or Setting(key="schemas")
        s.value = json.dumps(_schemas(doc.get("schemas") or [], roles), ensure_ascii=False, separators=(",", ":"))
        db.session.add(s)
    db.session.commit()


def _pairs(items, ids: set[str]) -> list[list[str]]:
    """Binômes d'une compo : deux joueurs différents, pas deux fois le même binôme. Un remplaçant peut être le
    binôme de plusieurs titulaires (un R4 remplaçant pour les deux R4)."""
    if not isinstance(items, list) or len(items) > 20:
        raise InvalidData("Binômes : 20 au plus.")
    seen: set[frozenset] = set()
    for pair in items:
        if not isinstance(pair, list) or len(pair) != 2 or pair[0] == pair[1] or frozenset(pair) in seen:
            raise InvalidData("Un binôme réunit deux joueurs différents, et n'est donné qu'une fois.")
        for pid in pair:
            _check_id(pid, "joueur")
            if ids and pid not in ids:
                raise InvalidData("Binôme : joueur inconnu de l'effectif.")
        seen.add(frozenset(pair))
    return [list(p) for p in items]


def _format() -> int:
    """Nombre de joueurs sur le terrain pour l'équipe servie : 6 (6x6, avec libéro) ou 4 (4x4, sans libéro)."""
    return int((current_app.config.get("STATOR_TEAM") or {}).get("format") or 6)


def _lineup(item, ids: set[str] | None = None) -> dict:
    """Une compo : libellé, joueurs en positions 1 à 6 (1 à 4 en 4x4), libéro en 6x6, binômes, commentaire."""
    if not isinstance(item, dict):
        raise InvalidData("Compo invalide.")
    label = item.get("label") or ""
    comment = item.get("comment") or ""
    if not isinstance(label, str) or len(label) > 40 or not isinstance(comment, str) or len(comment) > 1000:
        raise InvalidData("Compo : libellé de 40 caractères et commentaire de 1000 caractères au plus.")
    n = _format()
    positions = item.get("positions") or {}
    if not isinstance(positions, dict) or not set(positions) <= {str(i) for i in range(1, n + 1)}:
        raise InvalidData(f"Compo : positions 1 à {n} attendues.")
    placed = {k: _check_id(v, "joueur") for k, v in positions.items() if v}
    if len(set(placed.values())) != len(placed):
        raise InvalidData("Compo : un joueur ne peut occuper qu'une position.")
    libero = item.get("libero") or ""
    if libero and n != 6:
        raise InvalidData("Compo : pas de libéro en 4x4.")
    if libero:
        _check_id(libero, "joueur")
        if libero in placed.values():
            raise InvalidData("Compo : le libéro n'occupe pas une des six positions.")
    return {"label": label.strip(), "positions": placed, "libero": libero,
            "pairs": _pairs(item.get("pairs") or [], ids or set()), "comment": comment.strip()}


def _lineups(items) -> list[dict]:
    """Compos du coach sur un match : 4 au plus."""
    if not isinstance(items, list) or len(items) > 4:
        raise InvalidData("Compos : 4 au plus.")
    return [_lineup(item) for item in items]


LEVELS = {0, 1, 2, 3}  # consignes : 1 essentiel (rouge), 2 important (orange), 3 bon à savoir (vert), 0 sans priorité
CONSIGNE_MAX = 1000  # une consigne peut tenir sur plusieurs lignes (règle des remplacements, etc.)


def _consigne_roles(value, allowed: list[str]) -> list[str]:
    """Postes visés par une consigne (clés du référentiel de l'équipe), dans l'ordre du référentiel ; aucun = pour tous."""
    if value is None:
        return []
    if not isinstance(value, list) or any(not isinstance(r, str) or r not in allowed for r in value):
        raise InvalidData("Consigne : postes inconnus.")
    return [r for r in allowed if r in value]


def _consignes(items) -> list[dict]:
    if not isinstance(items, list) or len(items) > 30:
        raise InvalidData("Consignes : 30 au plus.")
    allowed = [r["key"] for r in referentiel.load()["roles"]]
    out = []
    for item in items:
        text = item.get("text") if isinstance(item, dict) else None
        level = item.get("level") if isinstance(item, dict) else None
        if not isinstance(text, str) or len(text) > CONSIGNE_MAX or isinstance(level, bool) or level not in LEVELS:
            raise InvalidData(f"Consigne : un texte de {CONSIGNE_MAX} caractères au plus, et une priorité de 1 à 3 ou aucune (0).")
        roles = _consigne_roles(item.get("roles"), allowed)
        if text.strip():
            # Les postes ne sont écrits que s'il y en a : une consigne sans poste vaut pour toute l'équipe.
            out.append(dict({"text": text.strip(), "level": level}, **({"roles": roles} if roles else {})))
    return out


# Schémas du coach (onglet Schémas) : pastilles des joueurs, zones de responsabilité au sol et attaquants adverses,
# en mètres sur notre demi-terrain vu de notre fond : x de 0 (gauche) à 9 (droite), y de 0 (filet) à 9 (fond).
# Un peu de marge autour : un serveur derrière la ligne, un attaquant adverse de l'autre côté du filet (y < 0).
SCHEMA_CATS = ("bloc", "reception", "service", "couverture", "autre")
SCHEMAS_MAX = 60
SCHEMA_X, SCHEMA_Y = (-2.0, 11.0), (-4.0, 11.0)
SCHEMA_KEY_RE = re.compile(r"^[a-z0-9-]{1,16}$")


def _coord(value, lo: float, hi: float) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value or not lo <= value <= hi:
        raise InvalidData("Schéma : position hors du terrain.")
    return round(float(value), 2)


def _point(value) -> list[float]:
    if not isinstance(value, (list, tuple)) or len(value) != 2:
        raise InvalidData("Schéma : point invalide.")
    return [_coord(value[0], *SCHEMA_X), _coord(value[1], *SCHEMA_Y)]


def _schema_text(value, n: int, what: str) -> str:
    if value is None:
        return ""
    if not isinstance(value, str) or len(value) > n:
        raise InvalidData(f"{what} : {n} caractères au plus.")
    return value.strip()


def _schema_attacks(value, keys: set[str], n_opp: int) -> list[dict]:
    """Attaques d'un schéma avancé : nom, point de chute du ballon, joueur qui doit le prendre, attaquant d'origine."""
    if not isinstance(value, list) or len(value) > 12:
        raise InvalidData("Schéma : 12 attaques au plus.")
    out = []
    for a in value:
        if not isinstance(a, dict):
            raise InvalidData("Attaque invalide.")
        name = _schema_text(a.get("name"), 40, "Nom d'une attaque")
        if not name:
            raise InvalidData("Chaque attaque doit avoir un nom.")
        owner = a.get("owner") or ""
        if owner and owner not in keys:
            raise InvalidData("Attaque : joueur absent du schéma.")
        opp = _int(a.get("opp") or 0, "Attaquant d'une attaque", 0, max(0, n_opp - 1))
        out.append({"name": name, "to": _point(a.get("to")), "owner": owner, **({"opp": opp} if opp else {})})
    return out


def _schemas(value, roles: set[str]) -> list[dict]:
    """Schémas types du coach : nom, catégorie, rotation (0 = toutes), commentaire, joueurs, zones, attaquants adverses."""
    if not isinstance(value, list) or len(value) > SCHEMAS_MAX:
        raise InvalidData(f"Schémas : {SCHEMAS_MAX} au plus.")
    out, ids = [], set()
    for s in value:
        if not isinstance(s, dict):
            raise InvalidData("Schéma invalide.")
        sid = _check_id(s.get("id"), "schéma")
        if sid in ids:
            raise InvalidData("Deux schémas ont le même identifiant.")
        ids.add(sid)
        name = _schema_text(s.get("name"), 60, "Nom du schéma")
        if not name:
            raise InvalidData("Chaque schéma doit avoir un nom.")
        cat = s.get("cat") or "autre"
        if cat not in SCHEMA_CATS:
            raise InvalidData("Schéma : catégorie inconnue.")
        players = s.get("players") or []
        if not isinstance(players, list) or len(players) > 8:
            raise InvalidData("Schéma : 8 joueurs au plus.")
        keys, clean_players = set(), []
        for p in players:
            if not isinstance(p, dict) or not isinstance(p.get("k"), str) or not SCHEMA_KEY_RE.match(p["k"]) or p["k"] in keys:
                raise InvalidData("Schéma : joueur invalide.")
            role = p.get("role") or ""
            if role and role not in roles:
                raise InvalidData(f"Schéma : poste inconnu ({role}).")
            keys.add(p["k"])
            item = {"k": p["k"], "role": role, "x": _coord(p.get("x"), *SCHEMA_X), "y": _coord(p.get("y"), *SCHEMA_Y)}
            if p.get("from") is not None:  # déplacement : d'où part le joueur (position d'attente) vers sa place
                item["from"] = _point(p["from"])
            clean_players.append(item)
        zones = s.get("zones") or []
        if not isinstance(zones, list) or len(zones) > 16:
            raise InvalidData("Schéma : 16 zones au plus.")
        clean_zones = []
        for z in zones:
            pts = z.get("pts") if isinstance(z, dict) else None
            if not isinstance(pts, list) or not 3 <= len(pts) <= 32:
                raise InvalidData("Zone : de 3 à 32 points.")
            owner = z.get("owner") or ""
            if owner and owner not in keys:
                raise InvalidData("Zone : rattachée à un joueur absent du schéma.")
            level = z.get("level") or 0  # priorité de la consigne, comme les consignes de match : 1 essentiel … 3 bon à savoir
            if isinstance(level, bool) or level not in LEVELS:
                raise InvalidData("Zone : priorité de 1 à 3, ou aucune (0).")
            item = {"pts": [_point(pt) for pt in pts], "owner": owner, "text": _schema_text(z.get("text"), 120, "Consigne d'une zone")}
            if level:
                item["level"] = level
            if z.get("prio") is True:  # prioritaire sur les balles entre deux zones
                item["prio"] = True
            clean_zones.append(item)
        opp = s.get("opp") or []
        if not isinstance(opp, list) or len(opp) > 3:
            raise InvalidData("Schéma : 3 attaquants adverses au plus.")
        out.append({"id": sid, "name": name, "cat": cat, "rot": _int(s.get("rot") or 0, "Rotation", 0, 6),
                    "note": _schema_text(s.get("note"), CONSIGNE_MAX, "Commentaire du schéma"),
                    "players": clean_players, "zones": clean_zones, "opp": [_point(pt) for pt in opp],
                    # Couloirs d'attaque et ombre du mur dessinés depuis l'attaquant adverse : affichés sauf si le coach les retire.
                    **({"lanes": False} if s.get("lanes") is False else {}),
                    # Mode avancé : déplacements, couloirs, priorités, attaques. Un schéma simple n'a que positions et zones.
                    **({"adv": True} if s.get("adv") is True else {}),
                    **({"attacks": _schema_attacks(s.get("attacks"), keys, len(opp))} if s.get("attacks") else {})})
    return out


def _consignes_perso(value) -> dict[str, str]:
    """Consignes perso de la saison : un texte par joueur ({id du joueur: texte}) ; les textes vides sont retirés."""
    if not isinstance(value, dict) or len(value) > 60:
        raise InvalidData("Consignes perso invalides.")
    out = {}
    for pid, text in value.items():
        _check_id(pid, "joueur")
        if not isinstance(text, str) or len(text) > CONSIGNE_MAX:
            raise InvalidData(f"Consigne perso : un texte de {CONSIGNE_MAX} caractères au plus.")
        if text.strip():
            out[pid] = text.strip()
    return out


def consignes_doc(raw: str) -> list[dict]:
    """Consignes stockées en JSON ; un ancien texte libre devient une consigne par ligne."""
    if not raw:
        return []
    try:
        items = json.loads(raw)
        if isinstance(items, list):
            return items
    except ValueError:
        pass
    return [{"text": line.strip().lstrip("-•* ").strip(), "level": 2} for line in raw.split("\n") if line.strip()]


def _parse_date(value) -> date | None:
    if not value:
        return None
    try:
        return date.fromisoformat(str(value))
    except ValueError as exc:
        raise InvalidData("Date invalide (format attendu AAAA-MM-JJ).") from exc


def save_match(match_id: str, doc: dict) -> Match:
    _check_id(match_id, "match")
    opponent = str(doc.get("opponent") or "").strip()
    if not opponent:
        raise InvalidData("Le nom de l'adversaire est obligatoire.")
    venue = doc.get("venue") or ""
    if venue not in VENUES:
        raise InvalidData("Lieu invalide.")
    sets = doc.get("sets") or []
    if not isinstance(sets, list) or len(sets) > 5:
        raise InvalidData("Score des sets invalide.")
    result = doc.get("result")
    if not sets and not isinstance(result, dict):
        # Pas de score dans ce qui est envoyé : celui du championnat (site FFVolley) s'il est connu.
        sets = [{"a": a, "o": o} for a, o in _official_sets(match_id, _parse_date(doc.get("date")))]
    existing = db.session.get(Match, match_id)
    m = existing or Match(id=match_id, created_at=utcnow())
    m.opponent = opponent[:120]
    m.match_date = _parse_date(doc.get("date"))
    if "time" in doc:  # une page d'avant l'heure n'envoie pas ce champ : on garde l'heure déjà enregistrée
        time = str(doc.get("time") or "").strip()
        if time and not TIME_RE.match(time):
            raise InvalidData("Heure du match invalide (format 20:30).")
        m.match_time = time
    m.venue = venue
    m.competition = str(doc.get("competition") or "")[:120]
    video = str(doc.get("video") or "").strip()
    kind = doc.get("videoKind")
    if kind is None:  # anciens clients : un lien suffit à dire qu'il y a une vidéo
        kind = "lien" if video else ""
    if kind not in VIDEO_KINDS:
        raise InvalidData("Type de vidéo invalide.")
    if kind == "lien" and not re.match(r"^https?://", video):
        raise InvalidData("Le lien de la vidéo doit commencer par http:// ou https://.")
    set_videos = (doc.get("setVideos") or []) if kind == "sets" else []
    if kind == "sets":
        # Une vidéo par set : un lien par set, et/ou une playlist YouTube (une vidéo par set, dans l'ordre).
        if not isinstance(set_videos, list) or len(set_videos) > 5:
            raise InvalidData("Vidéos des sets : 5 au plus.")
        set_videos = [str(v or "").strip()[:300] for v in set_videos]
        if any(v and not re.match(r"^https?://", v) for v in set_videos + [video]):
            raise InvalidData("Les liens des vidéos doivent commencer par http:// ou https://.")
        while set_videos and not set_videos[-1]:
            set_videos.pop()
        if not video and not set_videos:
            raise InvalidData("Donne la playlist ou au moins le lien d'un set.")
    m.video_kind = kind
    m.video_url = video[:300] if kind in ("lien", "sets") else ""
    m.set_videos = json.dumps(set_videos) if set_videos else ""
    m.video_note = str(doc.get("videoNote") or "").strip()[:200] if kind == "discord" else ""
    m.closed = doc.get("closed") is True
    squad = doc.get("squad") or []
    if not isinstance(squad, list):
        raise InvalidData("Liste des joueurs du match invalide.")
    m.squad = ",".join(dict.fromkeys(_check_id(p, "joueur") for p in squad))
    m.no_data = doc.get("noData") is True
    if m.no_data and not sets and not isinstance(result, dict):
        raise InvalidData("Un match NO VIDEO / NO DATA doit avoir son score : le détail des sets ou le résultat en sets.")
    m.source = str(doc.get("source") or m.source or "")[:200]
    if "lineups" in doc:  # compos du coach (absentes des envois d'une page plus ancienne : on les garde)
        m.lineup_json = json.dumps(_lineups(doc.get("lineups")), ensure_ascii=False, separators=(",", ":"))
    if "consignes" in doc:
        m.coach_note = json.dumps(_consignes(doc.get("consignes") or []), ensure_ascii=False, separators=(",", ":"))
    if isinstance(result, dict):
        m.result_asvp = _int(result.get("a"), "Sets gagnés", 0, 3)
        m.result_opp = _int(result.get("o"), "Sets perdus", 0, 3)
    else:
        m.result_asvp = m.result_opp = None
    scores = [SetScore(set_no=i + 1, asvp=_int(s.get("a"), "Score de set"), opp=_int(s.get("o"), "Score de set"))
              for i, s in enumerate(sets)]
    db.session.add(m)
    if m.set_scores:
        m.set_scores.clear()
        db.session.flush()  # libère les clés (match, set) avant de réinsérer
    m.set_scores.extend(scores)
    if existing is None:  # match tout juste créé : la feuille de match, si elle est déjà lue, donne ses joueurs
        _auto_squad(m)
    db.session.commit()
    return m


def delete_match(match_id: str) -> bool:
    m = db.session.get(Match, match_id)
    if m is None:
        return False
    db.session.delete(m)
    db.session.commit()
    return True


def _parse_sets(sets) -> list[tuple[int, str, int]]:
    """Valide des comptages {"1": {"service": {"decisif": 2}}} et renvoie [(set, id de stat, nombre)]."""
    if sets is None:
        return []
    if not isinstance(sets, dict):
        raise InvalidData("Format des sets invalide.")
    fields = field_ids()
    out = []
    for set_key, per_skill in sets.items():
        set_no = _int(int(set_key) if str(set_key).isdigit() else -1, "Numéro de set", 1, 5)
        for skill, per_field in (per_skill or {}).items():
            for key, n in (per_field or {}).items():
                fid = fields.get((skill, key))
                if fid is None:
                    raise InvalidData(f"Stat inconnue du référentiel : {skill}.{key}.")
                n = _int(n, f"{skill}.{key}", 0, 999)
                if n:
                    out.append((set_no, fid, n))
    return out


def _excel_version(excel) -> str:
    """Version Excel en attente (ou refusée) d'une fiche, validée puis stockée en JSON."""
    if not excel:
        return ""
    if not isinstance(excel, dict) or excel.get("status") not in ("pending", "refused"):
        raise InvalidData("Version Excel invalide.")
    _parse_sets(excel.get("sets"))
    bilan = excel.get("bilan") or {}
    clean = {
        "status": excel["status"],
        "sets": excel.get("sets") or {},
        "bilan": {k: str(bilan.get(k) or "") for k in ("pp", "pm", "cp", "cm")},
        "file": str(excel.get("file") or "")[:200],
        "at": str(excel.get("at") or "")[:40],
    }
    return json.dumps(clean, ensure_ascii=False)


def save_sheet(sheet_id: str, doc: dict) -> StatSheet:
    match_id = _check_id(doc.get("matchId"), "match")
    player_id = _check_id(doc.get("playerId"), "joueur")
    if sheet_id != f"{match_id}__{player_id}":
        raise InvalidData("L'identifiant de la fiche ne correspond pas au match et au joueur.")
    if db.session.get(Match, match_id) is None:
        raise InvalidData("Ce match n'existe pas (il a peut-être été supprimé).")
    ensure_player(player_id)
    counts = [StatCount(set_no=n, field_id=fid, count=c) for n, fid, c in _parse_sets(doc.get("sets"))]
    bilan = doc.get("bilan") or {}
    sheet = db.session.get(StatSheet, sheet_id)
    # Fiche clôturée : seul un envoi qui la rouvre (« lockedAt » vide) passe. Une page plus ancienne,
    # qui n'envoie pas « lockedAt », ne peut pas la modifier.
    if sheet is not None and sheet.locked_at is not None and (doc.get("lockedAt") or "lockedAt" not in doc):
        raise InvalidData("Fiche clôturée : rouvre-la pour la modifier.")
    if sheet is None:
        sheet = StatSheet(id=sheet_id, match_id=match_id, player_id=player_id)
        db.session.add(sheet)
    else:
        sheet.counts.clear()
        db.session.flush()  # supprime les anciens comptages avant d'insérer les nouveaux (même clé primaire)
    sheet.bilan_perso_plus = str(bilan.get("pp") or "")
    sheet.bilan_perso_moins = str(bilan.get("pm") or "")
    sheet.bilan_collectif_plus = str(bilan.get("cp") or "")
    sheet.bilan_collectif_moins = str(bilan.get("cm") or "")
    source = doc.get("source") or "app"
    if source not in SOURCES:
        raise InvalidData("Origine de la fiche invalide.")
    sheet.source = source
    sheet.excel_json = _excel_version(doc.get("excel"))
    if "lockedAt" in doc:  # clôture à l'heure du serveur ; absent (page plus ancienne) : inchangé
        sheet.locked_at = utcnow() if doc.get("lockedAt") else None
    sheet.updated_at = utcnow()
    sheet.counts.extend(counts)
    db.session.commit()
    return sheet


def delete_sheet(sheet_id: str) -> bool:
    s = db.session.get(StatSheet, sheet_id)
    if s is None:
        return False
    db.session.delete(s)
    db.session.commit()
    return True


# ---------------------------------------------------------------- championnat FFVolley
# Une seule ligne (réglage « league »), remplacée à chaque actualisation par stator/ffvb.py : les matchs
# de la poule avec leurs scores. Le classement et les statistiques sont recalculés par la page.
SEASON_RE = re.compile(r"^\d{4}/\d{4}$")
CODE_RE = re.compile(r"^[A-Za-z0-9]{1,12}$")
LEAGUE_CODE_RE = re.compile(r"^[A-Z0-9]{2,8}\d{3}$")


def _text(value, what: str, limit: int, required: bool = False) -> str:
    if value is None:
        value = ""
    if not isinstance(value, str) or len(value) > limit or (required and not value.strip()):
        raise InvalidData(f"Championnat : {what} invalide.")
    return value.strip()


def _league_matches(items, what: str) -> list[dict]:
    if not isinstance(items, list) or len(items) > 400:
        raise InvalidData(f"Championnat : liste des matchs ({what}) invalide.")
    out = []
    for m in items:
        if not isinstance(m, dict) or not LEAGUE_CODE_RE.match(str(m.get("code") or "")):
            raise InvalidData(f"Championnat : match invalide ({what}).")
        day, hour = m.get("date") or "", m.get("time") or ""
        if day:
            _parse_date(day)
        if hour and not TIME_RE.match(hour):
            raise InvalidData(f"Championnat : heure invalide ({m['code']}).")
        sets = m.get("sets") or []
        if not isinstance(sets, list) or len(sets) > 5 or not all(isinstance(s, list) and len(s) == 2 for s in sets):
            raise InvalidData(f"Championnat : score des sets invalide ({m['code']}).")
        doc = {"code": m["code"], "round": _int(m.get("round") or 0, "Journée", 0, 99), "date": day, "time": hour,
               "home": _text(m.get("home"), "équipe", 60, True), "away": _text(m.get("away"), "équipe", 60, True),
               "sets": [[_int(a, "Score de set"), _int(b, "Score de set")] for a, b in sets]}
        gym = _text(m.get("gym"), "salle", 80)
        if gym:
            doc["gym"] = gym
        out.append(doc)
    return out


def _adjust(value) -> dict:
    if not isinstance(value, dict) or len(value) > 40:
        raise InvalidData("Championnat : écarts de points invalides.")
    return {_text(t, "équipe", 60, True): _int(p, "Écart de points", -50, 50) for t, p in value.items()}


def save_league(doc: dict) -> dict:
    src = doc.get("source") or {}
    if not (isinstance(src, dict) and SEASON_RE.match(str(src.get("season") or ""))
            and CODE_RE.match(str(src.get("codent") or "")) and CODE_RE.match(str(src.get("poule") or ""))):
        raise InvalidData("Championnat : source FFVolley invalide (saison, codent, poule).")
    teams = doc.get("teams") or {}
    gyms = doc.get("gyms") or {}
    if not isinstance(teams, dict) or len(teams) > 40 or not isinstance(gyms, dict) or len(gyms) > 80:
        raise InvalidData("Championnat : équipes ou salles invalides.")
    clean = {
        "source": {"season": src["season"], "codent": src["codent"], "poule": src["poule"]},
        "title": _text(doc.get("title"), "titre", 160),
        "team": _text(doc.get("team"), "équipe", 60, True),
        "updatedAt": _text(doc.get("updatedAt"), "date de mise à jour", 40),
        "matches": _league_matches(doc.get("matches"), "saison en cours"),
        "adjust": _adjust(doc.get("adjust") or {}),
        "teams": {},
        "gyms": {_text(g, "salle", 80, True): _text(a, "adresse", 160) for g, a in gyms.items()},
        "previous": None,
    }
    for name, info in teams.items():
        if not isinstance(info, dict):
            raise InvalidData("Championnat : équipe invalide.")
        site = _text(info.get("site"), "site du club", 200)
        if site and not re.match(r"^https?://", site):
            raise InvalidData("Championnat : site du club invalide.")
        t = {k: v for k, v in {"club": _text(info.get("club"), "club", 80), "colors": _text(info.get("colors"), "couleurs", 60),
                               "site": site}.items() if v}
        if t:
            clean["teams"][_text(name, "équipe", 60, True)] = t
    prev = doc.get("previous")
    if prev:
        if not isinstance(prev, dict) or not SEASON_RE.match(str(prev.get("season") or "")):
            raise InvalidData("Championnat : saison précédente invalide.")
        clean["previous"] = {"season": prev["season"], "title": _text(prev.get("title"), "titre", 160),
                             "matches": _league_matches(prev.get("matches"), "saison précédente"),
                             "adjust": _adjust(prev.get("adjust") or {})}
    s = db.session.get(Setting, "league") or Setting(key="league")
    s.value = json.dumps(clean, ensure_ascii=False, separators=(",", ":"))
    db.session.add(s)
    confirmed = _prune_fixes(clean["matches"])
    _prune_sheets({m["code"] for m in clean["matches"]})
    _fill_official_scores(clean)
    db.session.commit()
    return dict(clean, confirmed=confirmed)


# ---------------------------------------------------------------- corrections de l'équipe
# Quand le site FFVolley tarde (changement d'horaire ou de salle annoncé par le coach), l'équipe corrige
# un match de la poule. Les corrections sont rangées à part (réglage « league_fixes ») : l'actualisation
# quotidienne remplace les données du site sans y toucher. Une correction que le site finit par reprendre
# est retirée toute seule ; le rendez-vous et le message, que le site ne donne pas, restent.
FIX_FIELDS = ("date", "time", "meet", "gym", "address", "note")


def _league_fixes() -> dict:
    raw = get_setting("league_fixes")
    return json.loads(raw) if raw else {}


def _store_fixes(fixes: dict) -> None:
    s = db.session.get(Setting, "league_fixes") or Setting(key="league_fixes")
    s.value = json.dumps(fixes, ensure_ascii=False, separators=(",", ":"))
    db.session.add(s)


def _same_gym(ffvb: str, ours: str) -> bool:
    """« BIANCOTTO » (site FFVolley) et « Centre sportif Léon Biancotto » (saisi) : même salle."""
    a, b = norm(ffvb), norm(ours)
    return bool(a and b) and (a in b or b in a)


def _prune_fixes(matches: list[dict]) -> list[str]:
    """Après une actualisation : retire ce que le site FFVolley dit désormais pareil, et les corrections
    de matchs qui ne sont plus dans la poule. Renvoie les codes des matchs dont la correction est reprise."""
    fixes, by_code, confirmed = _league_fixes(), {m["code"]: m for m in matches}, []
    if not fixes:
        return confirmed
    for code in list(fixes):
        f, m = fixes[code], by_code.get(code)
        if m is None:
            del fixes[code]
            continue
        had = any(f.get(k) for k in ("date", "time", "gym"))
        for key in ("date", "time"):
            if f.get(key) and f[key] == m.get(key):
                del f[key]
        if f.get("gym") and _same_gym(m.get("gym", ""), f["gym"]):
            f.pop("gym", None)
            f.pop("address", None)
        if had and not any(f.get(k) for k in ("date", "time", "gym")):
            confirmed.append(code)
        if not any(f.get(k) for k in FIX_FIELDS):
            del fixes[code]
    _store_fixes(fixes)
    return confirmed


def save_league_fix(code: str, doc: dict) -> dict:
    """Corrige un match de la poule (tous les champs vides : la correction est effacée)."""
    raw = get_setting("league")
    site = next((m for m in json.loads(raw)["matches"] if m["code"] == code), None) if raw else None
    if site is None:
        raise InvalidData("Ce match n'est pas dans le championnat.")
    day, hour, meet = (_text(doc.get(k), what, 10) for k, what in (("date", "date"), ("time", "heure"), ("meet", "heure du rendez-vous")))
    if day:
        _parse_date(day)
    for value in (hour, meet):
        if value and not TIME_RE.match(value):
            raise InvalidData("Heure invalide : format HH:MM attendu.")
    fix = {"date": day, "time": hour, "meet": meet, "gym": _text(doc.get("gym"), "salle", 80),
           "address": _text(doc.get("address"), "adresse", 160), "note": _text(doc.get("note"), "message", 300)}
    if fix["address"] and not fix["gym"]:
        raise InvalidData("Indique le nom de la salle avec son adresse.")
    fixes = _league_fixes()
    fix = {k: v for k, v in fix.items() if v and not (k in ("date", "time") and v == site.get(k))}  # pareil que le site : rien à corriger
    if fix:
        fixes[code] = dict(fix, updatedAt=utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"))
    else:
        fixes.pop(code, None)
    _store_fixes(fixes)
    db.session.commit()
    return league_doc()


# ---------------------------------------------------------------- feuilles de match (après le match)
# Lues sur le site FFVolley par stator/ffvb.py, une fois par match joué de l'équipe, et rangées à part
# (réglage « league_sheets ») : l'état envoyé à la page ne contient que la liste des codes, le détail
# est demandé à l'ouverture (GET /api/league/sheets/<code>).
NUM_RE = re.compile(r"^\d{1,2}$")
LIC_RE = re.compile(r"^\d{0,10}$")


def _league_sheets() -> dict:
    raw = get_setting("league_sheets")
    return json.loads(raw) if raw else {}


def _store_sheets(sheets: dict) -> None:
    s = db.session.get(Setting, "league_sheets") or Setting(key="league_sheets")
    s.value = json.dumps(sheets, ensure_ascii=False, separators=(",", ":"))
    db.session.add(s)


def _prune_sheets(codes: set) -> None:
    sheets = _league_sheets()
    if any(c not in codes for c in sheets):
        _store_sheets({c: v for c, v in sheets.items() if c in codes})


def _hhmm(value, what: str) -> str:
    value = _text(value, what, 5)
    if value and not TIME_RE.match(value):
        raise InvalidData(f"Feuille de match : {what} invalide.")
    return value


def _person(p, what: str, role: bool = False) -> dict:
    if not isinstance(p, dict):
        raise InvalidData(f"Feuille de match : {what} invalide.")
    key = str(p.get("role") if role else p.get("num") or "")
    if not (re.match(r"^[A-Z]{1,3}$", key) if role else NUM_RE.match(key)) or not LIC_RE.match(str(p.get("lic") or "")):
        raise InvalidData(f"Feuille de match : {what} invalide.")
    out = {"role" if role else "num": key, "name": _text(p.get("name"), what, 60, True), "lic": str(p.get("lic") or "")}
    if not role and p.get("libero") is True:
        out["libero"] = True
    return out


def save_league_sheet(code: str, doc: dict) -> dict:
    raw = get_setting("league")
    if not raw or code not in {m["code"] for m in json.loads(raw)["matches"]}:
        raise InvalidData("Ce match n'est pas dans le championnat.")
    sets = doc.get("sets") or []
    rosters = doc.get("rosters") or {}
    if not isinstance(sets, list) or len(sets) > 5 or not isinstance(rosters, dict):
        raise InvalidData("Feuille de match : sets ou effectifs invalides.")
    clean = {"a": _text(doc.get("a"), "équipe", 60, True), "b": _text(doc.get("b"), "équipe", 60, True),
             "start": _hhmm(doc.get("start"), "heure de début"), "end": _hhmm(doc.get("end"), "heure de fin"),
             "min": _int(doc.get("min") or 0, "Durée du match", 0, 600), "sets": [], "rosters": {}}
    for st in sets:
        if not isinstance(st, dict) or st.get("serve", "") not in ("", "a", "b"):
            raise InvalidData("Feuille de match : set invalide.")
        side = lambda t: {"pts": _int((st.get(t) or {}).get("pts") or 0, "Points", 0, 99),
                          "to": _int((st.get(t) or {}).get("to") or 0, "Temps morts", 0, 9),
                          "subs": _int((st.get(t) or {}).get("subs") or 0, "Remplacements", 0, 30)}
        clean["sets"].append({"n": _int(st.get("n"), "Numéro de set", 1, 5), "min": _int(st.get("min") or 0, "Durée du set", 0, 180),
                              "start": _hhmm(st.get("start"), "début du set"), "end": _hhmm(st.get("end"), "fin du set"),
                              "serve": st.get("serve", ""), "a": side("a"), "b": side("b")})
    for t in ("a", "b"):
        r = rosters.get(t) or {}
        players, staff = r.get("players") or [], r.get("staff") or []
        if not isinstance(players, list) or len(players) > 30 or not isinstance(staff, list) or len(staff) > 6:
            raise InvalidData("Feuille de match : effectif invalide.")
        clean["rosters"][t] = {"players": [_person(p, "joueur") for p in players],
                               "staff": [_person(p, "encadrement", role=True) for p in staff]}
    sheets = _league_sheets()
    first = code not in sheets
    sheets[code] = dict(clean, readAt=utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"))
    _store_sheets(sheets)
    if first and code not in _json_setting("sporteasy_applied"):
        # feuille toute neuve : les joueurs du match de l'app deviennent ceux de la feuille,
        # sauf si le coach les a déjà eus avant le match par les dispos SportEasy
        m = match_for_code(code)
        if m is not None:
            apply_sheet_squad(code, m, commit=False)
    db.session.commit()
    return _league_sheets()[code]


def league_sheet(code: str) -> dict | None:
    return _league_sheets().get(code)


# ---------------------------------------------------------------- joueurs du match d'après la feuille
# La feuille donne « NYSSEN NICOLAS » ; l'effectif de l'app « Nico N ». Un nom de l'app correspond quand son
# premier mot est un prénom de la feuille (ou son début : « Nico » pour « Nicolas ») et que ses autres mots
# (initiale ou nom) se retrouvent dans les autres mots de la feuille. Un nom qui correspond à plusieurs
# joueurs n'est pas choisi au hasard : il est signalé, comme un joueur absent de l'effectif.
def _words(text: str) -> list[str]:
    return [w for w in re.split(r"[^a-z]+", norm(text)) if w]


def _fits(app_name: str, words: list[str]) -> bool:
    toks = _words(app_name)
    if not toks:
        return False
    first, rest = toks[0], toks[1:]
    for i, w in enumerate(words):
        if w == first or (len(first) >= 3 and w.startswith(first)):
            others = words[:i] + words[i + 1:]
            if all(any(o.startswith(r) for o in others) for r in rest):
                return True
    return False


def match_names(names: list[str], roster: list[Player]) -> list[str | None]:
    """Noms d'ailleurs (feuille de match, SportEasy) -> id du joueur de l'effectif, ou None (inconnu ou ambigu)."""
    picks: list[list[Player]] = []
    for name in names:
        cands = [r for r in roster if _fits(r.name, _words(name))]
        if len(cands) > 1:  # « Antoine » et « Antoine D » : le nom le plus précis l'emporte
            best = max(len(_words(r.name)) for r in cands)
            cands = [r for r in cands if len(_words(r.name)) == best]
        picks.append(cands)
    taken: dict[str, int] = {}
    for cands in picks:
        if len(cands) == 1:
            taken[cands[0].id] = taken.get(cands[0].id, 0) + 1
    return [c[0].id if len(c) == 1 and taken[c[0].id] == 1 else None for c in picks]


def squad_from_sheet(players: list[dict], roster: list[Player]) -> tuple[list[str], list[dict]]:
    """Joueurs de la feuille -> (ids de l'effectif, joueurs de la feuille non reconnus)."""
    ids, unknown = [], []
    for p, pid in zip(players, match_names([p["name"] for p in players], roster)):
        if pid:
            ids.append(pid)
        else:
            unknown.append({"num": p["num"], "name": p["name"]})
    return ids, unknown


def match_for_code(code: str) -> Match | None:
    """Le match de l'app pour un match de la poule : créé depuis celui-ci, ou le seul du même jour."""
    m = db.session.get(Match, "m-" + code.lower())
    if m is not None:
        return m
    raw = get_setting("league")
    f = next((x for x in json.loads(raw)["matches"] if x["code"] == code), None) if raw else None
    if not f or not f.get("date"):
        return None
    same = db.session.scalars(db.select(Match).where(Match.match_date == date.fromisoformat(f["date"]))).all()
    return same[0] if len(same) == 1 else None


def apply_sheet_squad(code: str, m: Match, commit: bool = True) -> dict:
    """Met dans le match les joueurs de notre équipe présents sur la feuille. Ceux qui ont déjà rempli
    une fiche pour ce match restent, même s'ils n'y sont pas (rien de saisi ne disparaît)."""
    sheets = _league_sheets()
    sheet, league = sheets.get(code), league_doc() or {}
    side = next((t for t in ("a", "b") if sheet and sheet[t] == league.get("team")), None)
    if side is None:
        raise InvalidData("Notre équipe n'est pas sur cette feuille de match.")
    roster = db.session.scalars(db.select(Player).order_by(Player.sort_order, Player.name)).all()
    ids, unknown = squad_from_sheet(sheet["rosters"][side]["players"], roster)
    if not ids:
        raise InvalidData("Aucun joueur de la feuille n'a été reconnu dans l'effectif.")
    filled = set(db.session.scalars(db.select(StatSheet.player_id).where(StatSheet.match_id == m.id)).all())
    keep = set(ids) | filled
    m.squad = ",".join(r.id for r in roster if r.id in keep)
    db.session.add(m)
    sheet["squad"] = {"match": m.id, "players": len(ids), "unknown": unknown, "at": utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")}
    _store_sheets(sheets)
    if commit:
        db.session.commit()
    return sheet["squad"]


def _auto_squad(m: Match) -> None:
    """Pour un match qu'on vient de créer : les dispos SportEasy s'il y en a, sinon la feuille de match lue."""
    if _se_squad_new_match(m):
        return
    sheets = _league_sheets()
    if not sheets:
        return
    raw = get_setting("league")
    league = json.loads(raw) if raw else {}
    us = league.get("team")
    for f in league.get("matches", []):
        if f["code"] in sheets and us in (f["home"], f["away"]) and (
                m.id == "m-" + f["code"].lower() or (m.match_date and f.get("date") == m.match_date.isoformat())):
            try:
                apply_sheet_squad(f["code"], m, commit=False)
            except InvalidData:
                pass  # personne de reconnu : le match garde tout l'effectif
            return


# ---------------------------------------------------------------- SportEasy : dispos avant le match
# Les joueurs répondent aux convocations sur SportEasy. stator/sporteasy.py lit les prochains matchs de
# l'équipe (GitHub Actions, avec le compte SportEasy rangé dans les secrets du dépôt) et envoie ici les
# membres (id et nom, rien d'autre) et, pour chaque match, qui est dispo, sans réponse, absent ou non convoqué.
# - La correspondance membre SportEasy -> joueur de l'effectif est proposée une fois (mêmes règles de noms
#   que la feuille de match), puis réglée à la main dans l'Effectif : elle ne bouge plus de la saison.
# - Avant le match, les joueurs dispos deviennent les joueurs du match de l'app (ceux qui ont déjà une fiche
#   restent). On ne réapplique que si les dispos ont changé : un choix fait dans l'app n'est pas écrasé pour rien.
#   Après le match, rien n'est repris de SportEasy (ni présences ni compos).
# - Si SportEasy n'a pas la même date ou heure que l'app, la page affiche les deux et demande laquelle garder.
SE_GROUPS = ("available", "rsvp", "unavailable", "not_selected")
SE_ID_RE = re.compile(r"^\d{1,12}$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _json_setting(key: str) -> dict:
    raw = get_setting(key)
    return json.loads(raw) if raw else {}


def _store_json(key: str, value) -> None:
    s = db.session.get(Setting, key) or Setting(key=key)
    s.value = json.dumps(value, ensure_ascii=False, separators=(",", ":"))
    db.session.add(s)


def se_links() -> dict:
    """Joueur de l'effectif -> id du membre SportEasy."""
    return _json_setting("sporteasy_map")


def _save_links(items: list) -> None:
    """Correspondances choisies dans l'Effectif. Un joueur envoyé sans le champ garde la sienne."""
    links = se_links()
    changed = False
    for item in items:
        if not isinstance(item, dict) or "sporteasy" not in item:
            continue
        value = str(item.get("sporteasy") or "")
        if value and not SE_ID_RE.match(value):
            raise InvalidData("Membre SportEasy invalide.")
        if value:
            links[item["id"]] = value
        else:
            links.pop(item["id"], None)
        changed = True
    if not changed:
        return
    owners: dict[str, str] = {}
    for pid, se in links.items():
        if se in owners:
            raise InvalidData("Deux joueurs de l'effectif ne peuvent pas avoir le même membre SportEasy.")
        owners[se] = pid
    _store_json("sporteasy_map", links)


def _team_key(name: str) -> str:
    return re.sub(r"[^a-z0-9]", "", norm(name))


def _se_code(ev: dict, league: dict) -> str:
    """Match de la poule pour un match SportEasy : même adversaire et même côté (domicile ou extérieur),
    sinon le seul match de l'équipe le même jour."""
    us = league.get("team")
    ours = [m for m in league.get("matches", []) if us in (m["home"], m["away"])]
    home = ev["us"] == "home"
    opp = _team_key(ev["away"] if home else ev["home"])
    hits = [m for m in ours if (m["home"] == us) == home and _team_key(m["away"] if home else m["home"]) == opp]
    if len(hits) == 1:
        return hits[0]["code"]
    same = [m for m in ours if ev.get("date") and m.get("date") == ev["date"]]
    return same[0]["code"] if len(same) == 1 else ""


def _site_league() -> dict:
    raw = get_setting("league")
    return json.loads(raw) if raw else {}


def _se_available(ev: dict, owner: dict) -> list[str]:
    """Joueurs de l'effectif dispos pour ce match, dans l'ordre de l'effectif."""
    ids = {owner[i] for i in (ev.get("groups") or {}).get("available", []) if i in owner}
    roster = db.session.scalars(db.select(Player).order_by(Player.sort_order, Player.name)).all()
    return [p.id for p in roster if p.id in ids]


def _set_squad(m: Match, ids: list[str]) -> None:
    filled = set(db.session.scalars(db.select(StatSheet.player_id).where(StatSheet.match_id == m.id)).all())
    keep = set(ids) | filled
    roster = db.session.scalars(db.select(Player).order_by(Player.sort_order, Player.name)).all()
    m.squad = ",".join(p.id for p in roster if p.id in keep)
    db.session.add(m)


def _apply_se_squads(doc: dict) -> list[str]:
    """Dispos SportEasy -> joueurs des matchs de l'app à venir. Renvoie les codes des matchs mis à jour."""
    league = _site_league()
    if not league:
        return []
    owner = {v: k for k, v in se_links().items()}
    applied, done = _json_setting("sporteasy_applied"), []
    for ev in doc["events"]:
        if ev["cancelled"] or ev.get("groups") is None:
            continue
        code = _se_code(ev, league)
        f = next((x for x in league["matches"] if x["code"] == code), None)
        if f is None or f["sets"]:
            continue
        ids = _se_available(ev, owner)
        if not ids or applied.get(code) == ids:  # personne de dispo, ou rien de neuf depuis la dernière fois
            continue
        m = match_for_code(code)
        if m is None and code not in applied:
            m = _create_from_fixture(f, league)  # premières réponses : le match est préparé dans l'app
        if m is None or m.set_scores:
            continue  # match supprimé dans l'app après sa création : on ne le recrée pas
        _set_squad(m, ids)
        applied[code] = ids
        done.append(code)
    _store_json("sporteasy_applied", applied)
    return done


def _create_from_fixture(f: dict, league: dict) -> Match | None:
    """Crée le match de l'app d'un match de la poule à venir (comme « Préparer ce match » dans la page)."""
    us = league.get("team")
    if us not in (f["home"], f["away"]):
        return None
    fix = _league_fixes().get(f["code"]) or {}
    day = fix.get("date") or f.get("date")
    if not day or day < date.today().isoformat():
        return None
    m = Match(id="m-" + f["code"].lower(), opponent=f["away"] if f["home"] == us else f["home"],
              match_date=date.fromisoformat(day), match_time=fix.get("time") or f.get("time") or "",
              venue="dom" if f["home"] == us else "ext", competition="Départementale",
              source="FFVolley " + f["code"], created_at=utcnow())
    db.session.add(m)
    return m


def _se_squad_new_match(m: Match) -> bool:
    """Match qu'on vient de créer : prend les dispos SportEasy du match de la poule correspondant."""
    doc, league = _json_setting("sporteasy"), _site_league()
    if not doc or not league:
        return False
    owner = {v: k for k, v in se_links().items()}
    for ev in doc.get("events", []):
        if ev["cancelled"] or ev.get("groups") is None:
            continue
        code = _se_code(ev, league)
        f = next((x for x in league["matches"] if x["code"] == code), None)
        if f is None or f["sets"] or not (m.id == "m-" + code.lower() or (m.match_date and f.get("date") == m.match_date.isoformat())):
            continue
        ids = _se_available(ev, owner)
        if not ids:
            return False
        _set_squad(m, ids)
        applied = _json_setting("sporteasy_applied")
        applied[code] = ids
        _store_json("sporteasy_applied", applied)
        return True
    return False


def _seed_links(members: list[dict]) -> int:
    """Première lecture de SportEasy : propose la correspondance d'après les noms (à vérifier dans l'Effectif)."""
    roster = db.session.scalars(db.select(Player).where(Player.active.is_(True)).order_by(Player.sort_order, Player.name)).all()
    ids = match_names([x["name"] for x in members], roster)
    links = {pid: x["id"] for x, pid in zip(members, ids) if pid}
    if links:
        _store_json("sporteasy_map", links)
    return len(links)


def save_sporteasy(doc: dict) -> dict:
    team, members, events = doc.get("team"), doc.get("members"), doc.get("events")
    if not isinstance(team, dict) or not SE_ID_RE.match(str(team.get("id") or "")):
        raise InvalidData("SportEasy : équipe invalide.")
    url = _text(team.get("url"), "adresse de l'équipe", 120)
    if url and not re.match(r"^https://[a-z0-9-]+\.sporteasy\.net/$", url):
        raise InvalidData("SportEasy : adresse de l'équipe invalide.")
    if not isinstance(members, list) or len(members) > 100 or not isinstance(events, list) or len(events) > 80:
        raise InvalidData("SportEasy : membres ou matchs invalides.")
    clean_members = []
    for x in members:
        if not isinstance(x, dict) or not SE_ID_RE.match(str(x.get("id") or "")):
            raise InvalidData("SportEasy : membre invalide.")
        clean_members.append({"id": str(x["id"]), "name": _text(x.get("name"), "nom", 80, True)})
    clean_events = []
    for ev in events:
        if not isinstance(ev, dict) or not SE_ID_RE.match(str(ev.get("id") or "")) or ev.get("us") not in ("home", "away"):
            raise InvalidData("SportEasy : match invalide.")
        day, hour = str(ev.get("date") or ""), str(ev.get("time") or "")
        if (day and not DATE_RE.match(day)) or (hour and not TIME_RE.match(hour)):
            raise InvalidData("SportEasy : date ou heure invalide.")
        groups = ev.get("groups")
        if groups is not None:
            if not isinstance(groups, dict) or any(g not in SE_GROUPS for g in groups):
                raise InvalidData("SportEasy : réponses invalides.")
            groups = {g: [str(i) for i in ids if SE_ID_RE.match(str(i))][:100] for g, ids in groups.items() if isinstance(ids, list)}
        clean_events.append({"id": str(ev["id"]), "date": day, "time": hour, "us": ev["us"],
                             "home": _text(ev.get("home"), "équipe", 60, True), "away": _text(ev.get("away"), "équipe", 60, True),
                             "cancelled": ev.get("cancelled") is True, "groups": groups})
    clean = {"team": {"id": str(team["id"]), "name": _text(team.get("name"), "équipe", 60), "url": url},
             "members": clean_members, "events": clean_events, "updatedAt": utcnow().strftime("%Y-%m-%dT%H:%M:%SZ")}
    _store_json("sporteasy", clean)
    seeded = 0 if se_links() else _seed_links(clean_members)
    squads = _apply_se_squads(clean)
    db.session.commit()
    league = league_doc() or {}
    return {"members": len(clean_members), "events": len(clean_events), "linked": len(se_links()), "seeded": seeded,
            "squads": squads, "dates": [m["code"] for m in league.get("matches", []) if m.get("se")]}


def _se_dates(league: dict) -> None:
    """Dans le championnat envoyé à la page : « se » sur les matchs à venir dont SportEasy donne une autre
    date ou heure, tant que l'équipe n'a pas choisi de garder celle de l'app."""
    doc = _json_setting("sporteasy")
    if not doc:
        return
    kept = _json_setting("sporteasy_dates")
    by_code = {m["code"]: m for m in league.get("matches", [])}
    for ev in doc.get("events", []):
        if ev["cancelled"] or not ev["date"]:
            continue
        code = _se_code(ev, league)
        m = by_code.get(code)
        if m is None or m["sets"]:
            continue
        if (ev["date"], ev["time"]) != (m.get("date", ""), m.get("time", "")) and kept.get(code) != f"{ev['date']} {ev['time']}":
            m["se"] = {"date": ev["date"], "time": ev["time"]}


def choose_se_date(code: str, keep: str) -> dict:
    """Date différente sur SportEasy : « sporteasy » corrige le match avec celle de SportEasy, « app » garde
    celle de l'app (la question revient si SportEasy change encore)."""
    league = league_doc() or {}
    f = next((m for m in league.get("matches", []) if m["code"] == code), None)
    if f is None or not f.get("se"):
        raise InvalidData("Pas de date différente sur SportEasy pour ce match.")
    se, m = f["se"], None
    if keep == "sporteasy":
        site = next(x for x in _site_league()["matches"] if x["code"] == code)
        fixes = _league_fixes()
        fix = dict(fixes.get(code) or {})
        for k in ("date", "time"):
            if se[k] and se[k] != site.get(k):
                fix[k] = se[k]
            else:
                fix.pop(k, None)
        if any(fix.get(k) for k in FIX_FIELDS):
            fixes[code] = dict(fix, updatedAt=utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"))
        else:
            fixes.pop(code, None)
        _store_fixes(fixes)
        m = match_for_code(code)
        if m is not None and not m.set_scores:
            m.match_date, m.match_time = date.fromisoformat(se["date"]), se["time"] or m.match_time
            db.session.add(m)
    elif keep == "app":
        kept = _json_setting("sporteasy_dates")
        kept[code] = f"{se['date']} {se['time']}"
        _store_json("sporteasy_dates", kept)
    else:
        raise InvalidData("Choix invalide : « sporteasy » ou « app ».")
    db.session.commit()
    return {"league": league_doc(), "match": match_doc(m) if m is not None else None}


def sporteasy_doc() -> dict | None:
    """Pour la page : membres SportEasy (correspondance dans l'Effectif) et réponses de chaque match à venir."""
    doc = _json_setting("sporteasy")
    if not doc:
        return None
    league, owner = _site_league(), {v: k for k, v in se_links().items()}
    names = {x["id"]: x["name"] for x in doc["members"]}
    events = {}
    for ev in doc["events"]:
        code = _se_code(ev, league) if league and ev.get("groups") is not None else ""
        if code:
            events[code] = {"id": ev["id"], "groups": {g: [{"player": owner[i]} if i in owner else {"name": names.get(i, "?")}
                                                         for i in ev["groups"].get(g, [])] for g in SE_GROUPS}}
    return {"team": doc["team"], "members": doc["members"], "events": events,
            "applied": sorted(_json_setting("sporteasy_applied")), "updatedAt": doc["updatedAt"]}



# ---------------------------------------------------------------- score officiel dans les matchs de l'app
# Le score des sets est connu par le site FFVolley : un match de l'app sans score le prend tout seul,
# ce qui donne aussi le nombre de sets de la saisie des stats. Un score saisi dans l'app n'est jamais remplacé.
def _our_sets(f: dict, us: str) -> list[tuple[int, int]]:
    home = f["home"] == us
    return [(h, a) if home else (a, h) for h, a in f.get("sets") or []]


def _official_sets(match_id: str, day: date | None) -> list[tuple[int, int]]:
    league = _site_league()
    us = league.get("team")
    if not us:
        return []
    ours = [f for f in league.get("matches", []) if f.get("sets") and us in (f["home"], f["away"])]
    f = next((x for x in ours if match_id == "m-" + x["code"].lower()), None)
    if f is None and day is not None:
        same = [x for x in ours if x.get("date") == day.isoformat()]
        f = same[0] if len(same) == 1 else None
    return _our_sets(f, us) if f else []


def _fill_official_scores(league: dict) -> list[str]:
    us, done = league.get("team"), []
    for f in league.get("matches", []):
        if not f.get("sets") or us not in (f["home"], f["away"]):
            continue
        m = match_for_code(f["code"])
        if m is None or m.set_scores or m.result_asvp is not None:
            continue
        m.set_scores.extend(SetScore(set_no=i + 1, asvp=a, opp=o) for i, (a, o) in enumerate(_our_sets(f, us)))
        db.session.add(m)
        done.append(f["code"])
    return done
