"""Installe dans data/raw/ les fichiers annuels d'Oracle's Elixir (https://oracleselixir.com/tools/downloads).

    python pipeline/fetch_data.py             # saisons de la page : 2025 et toutes les suivantes déjà relevées
    python pipeline/fetch_data.py 2023 2024   # ces saisons seulement (bancs d'essai)

Les fichiers viennent de la dernière copie valide, gardée dans la version « matchs-oe » du dépôt (GitHub Releases) et rafraîchie
par pipeline/collect_data.py. Google Drive, où Oracle's Elixir les publie, refuse souvent tout le dossier d'un coup
(« Quota exceeded », quel que soit l'ordinateur) : le calcul ne dépend plus de lui.
Tout est téléchargé et contrôlé avant de toucher à data/raw/ : en cas d'échec, code de sortie 1 et rien n'est remplacé.
"""
import csv, datetime as dt, gzip, http.client, json, os, re, shutil, sys, tempfile, time, urllib.request

REPO, TAG = 'Oradixx/rift-scout', 'matchs-oe'
FIRST = 2025                # première saison de la page
ALWAYS = [2025, 2026]       # saisons sans lesquelles la page ne peut pas être calculée
MAX_AGE_DAYS = 8            # au-delà, la copie de la saison la plus récente est trop vieille : la mise à jour le signale
NAME = '{}_LoL_esports_match_data_from_OraclesElixir.csv'
COPY = re.compile(r'^(\d{4})_LoL_esports_match_data_from_OraclesElixir\.(\d{8}T\d{6}Z)\.csv\.gz$')   # année, date du relevé
NEEDED = {'gameid', 'league', 'split', 'playoffs', 'date', 'participantid', 'side', 'position', 'playername', 'playerid', 'teamname', 'teamid',
          'champion', 'gamelength', 'result', 'kills', 'deaths', 'assists', 'totalgold', 'golddiffat15'}


def open_url(url, headers=None, tries=4):
    for i in range(tries):
        try: return urllib.request.urlopen(urllib.request.Request(url, headers=headers or {}), timeout=120)
        except OSError:
            if i == tries - 1: raise
            time.sleep(5 * 3 ** i)


def copies():
    """{année: [(date du relevé, nom, adresse), ...]}, de la plus ancienne copie à la plus récente."""
    tok = os.environ.get('GITHUB_TOKEN') or os.environ.get('GH_TOKEN')
    h = {'Accept': 'application/vnd.github+json', **({'Authorization': f'Bearer {tok}'} if tok else {})}
    with open_url(f'https://api.github.com/repos/{REPO}/releases/tags/{TAG}', h) as r: rel = json.load(r)
    out = {}
    for a in rel['assets']:
        m = COPY.match(a['name'])
        if not m or a.get('state') != 'uploaded': continue
        t = dt.datetime.strptime(m[2], '%Y%m%dT%H%M%SZ').replace(tzinfo=dt.timezone.utc)
        out.setdefault(int(m[1]), []).append((t, a['name'], a['browser_download_url']))
    return {y: sorted(v) for y, v in out.items()}


def fetch_copy(url, path, tries=3):
    """Télécharge et décompresse une copie (gzip vérifie sa propre somme de contrôle : un fichier tronqué lève une erreur)."""
    for i in range(tries):
        try:
            with open_url(url) as r, gzip.open(r) as z, open(path, 'wb') as f: shutil.copyfileobj(z, f, 1 << 20)
            return
        except (OSError, EOFError, http.client.HTTPException):
            if i == tries - 1: raise
            time.sleep(10)


def read_games(path, year):
    """{partie: date} d'un fichier annuel. ValueError s'il est tronqué, incomplet ou d'une autre année (aucune partie : {})."""
    n, date = {}, {}
    with open(path, encoding='utf-8', newline='') as f:
        rd = csv.DictReader(f, strict=True)
        if not rd.fieldnames and not open(path, 'rb').read(1000).strip(): return {}      # fichier créé d'avance, encore vide
        miss = NEEDED - set(rd.fieldnames or [])
        if miss: raise ValueError(f'colonnes absentes : {", ".join(sorted(miss))} ({os.path.getsize(path)} octets, début : {open(path, "rb").read(200)!r})')
        try:
            for r in rd:
                if None in r or None in r.values(): raise ValueError(f'ligne {rd.line_num} incomplète')
                n[r['gameid']] = n.get(r['gameid'], 0) + 1; date[r['gameid']] = r['date']
        except csv.Error as e: raise ValueError(f'CSV illisible : {e}') from None
    bad = [g for g, k in n.items() if k != 12]      # dix joueurs et deux équipes par partie, sans exception de 2023 à 2026
    if bad: raise ValueError(f'{len(bad)} parties sans leurs 12 lignes ({", ".join(bad[:3])})')
    if date and sum(d.startswith(str(year)) for d in date.values()) < 0.5 * len(date): raise ValueError(f"la plupart des parties ne sont pas de {year}")
    return date


def main():
    C = copies(); years = [int(a) for a in sys.argv[1:]] or sorted({*ALWAYS, *(y for y in C if y >= FIRST)})
    miss = [y for y in years if y not in C]
    if miss: print(f'::error::Aucune copie des matchs pour {miss} dans la version « {TAG} ».'); sys.exit(1)
    os.makedirs('data/raw', exist_ok=True)
    with tempfile.TemporaryDirectory(dir='data') as tmp:
        for y in years:
            t, _, url = C[y][-1]; p = os.path.join(tmp, NAME.format(y)); fetch_copy(url, p); d = read_games(p, y)
            if not d: raise ValueError(f'{y} : copie sans aucune partie')
            print(f"{y} : {len(d)} parties, jusqu'au {max(d.values())[:10]} (relevé du {t:%Y-%m-%d %H:%M} UTC)")
        for y in years: os.replace(os.path.join(tmp, NAME.format(y)), os.path.join('data/raw', NAME.format(y)))
    last = max(C); age = (dt.datetime.now(dt.timezone.utc) - C[last][-1][0]).days
    if age > MAX_AGE_DAYS:
        msg = f"Fichier {last} d'Oracle's Elixir relevé il y a {age} jours : Google Drive refuse depuis, voir le workflow « Relevé des matchs »."
        print('::warning::' + msg)
        if os.environ.get('GITHUB_OUTPUT'):
            with open(os.environ['GITHUB_OUTPUT'], 'a', encoding='utf-8') as f: f.write(f'perime={msg}\n')


if __name__ == '__main__':
    main()
