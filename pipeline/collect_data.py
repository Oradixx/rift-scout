"""Relève les fichiers d'Oracle's Elixir sur Google Drive et garde la dernière copie valide (version « matchs-oe » du dépôt).

    python pipeline/collect_data.py             # workflow « Relevé des matchs », plusieurs fois par jour ; demande gh et GH_TOKEN
    python pipeline/collect_data.py --dry-run   # dit ce qui serait fait, sans rien envoyer

Les identifiants des fichiers sont lus dans le dossier public d'Oracle's Elixir : le fichier d'une nouvelle saison est pris dès qu'il
existe et contient une partie. Un essai refusé (quota) ne coûte rien, le suivant vient quelques heures plus tard ; une fois un fichier
relevé, on le laisse tranquille 20 heures (saison en cours et précédente) ou 30 jours (plus anciennes).
Un fichier n'est gardé que s'il est complet et ne perd rien par rapport à la copie précédente.
Codes de sortie : 0 (relevé fait, rien à faire ou quota : simple avertissement), 1 (fichier invalide, dossier illisible, envoi raté).
"""
import datetime as dt, gzip, html, http.client, os, re, shutil, subprocess, sys, tempfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fetch_data import NAME, REPO, TAG, copies, fetch_copy, open_url, read_games

FOLDER = 'https://drive.google.com/embeddedfolderview?id=1gLSw0RLjBbtaNy0dgnGQDAZOHIgCe-HH'    # lien de oracleselixir.com/tools/downloads
FILE = 'https://drive.usercontent.google.com/download?id={}&export=download&confirm=t'
SINCE = 2023
KEEP = 2                    # copies gardées par saison
UA = {'User-Agent': 'Mozilla/5.0'}


class Refused(Exception): pass


def drive_ids():
    with open_url(FOLDER, UA) as r: page = r.read().decode('utf-8', 'replace')
    ids = {}
    for fid, y in re.findall(r'/file/d/([\w-]+)/(?:(?!/file/d/).)*?>(\d{4})_LoL_esports_match_data_from_OraclesElixir\.csv<', page, re.S): ids[int(y)] = fid
    if SINCE not in ids: raise ValueError("dossier Google Drive d'Oracle's Elixir illisible (sa page a changé ?)")
    return ids


def from_drive(fid, path):
    with open_url(FILE.format(fid), UA) as r:
        if 'text/html' in r.headers.get('Content-Type', ''):
            t = re.search(r'<title>(.*?)</title>', r.read(20000).decode('utf-8', 'replace'), re.S)
            raise Refused(html.unescape(t[1]).strip() if t else 'page web à la place du fichier')
        with open(path, 'wb') as f: shutil.copyfileobj(r, f, 1 << 20)
        size = r.headers.get('Content-Length')
        if size and int(size) != os.path.getsize(path): raise ValueError('téléchargement tronqué')


def compare(new, old):
    """Le nouveau fichier ne doit perdre ni parties (0,5 % de corrections admises, deux parties en début de saison) ni jours."""
    lost = sum(g not in new for g in old)
    if lost > max(2, 0.005 * len(old)): raise ValueError(f'{lost} des {len(old)} parties de la copie précédente absentes')
    if max(new.values())[:10] < max(old.values())[:10]: raise ValueError(f"s'arrête au {max(new.values())[:10]}, la copie précédente va au {max(old.values())[:10]}")


def gh(*a): subprocess.run(['gh', 'release', *a, '-R', REPO], check=True)


def main():
    dry = '--dry-run' in sys.argv[1:]; now = dt.datetime.now(dt.timezone.utc); C = copies(); bad = []
    def due(y):
        if y not in C: return True
        return now - C[y][-1][0] > (dt.timedelta(hours=20) if y >= now.year - 1 else dt.timedelta(days=30))
    if not any(due(y) for y in {*C, now.year, now.year - 1}): print('Copies à jour, rien à relever.'); return
    try: ids = drive_ids()
    except (OSError, ValueError) as e: print(f'::error::{e}'); sys.exit(1)
    for y in sorted((y for y in ids if y >= SINCE and due(y)), reverse=True):
        with tempfile.TemporaryDirectory() as tmp:
            csv_, prev = os.path.join(tmp, 'new.csv'), os.path.join(tmp, 'old.csv')
            try:
                from_drive(ids[y], csv_)
                new = read_games(csv_, y)
                if not new and y not in C: print(f'{y} : fichier présent, encore aucune partie.'); continue
                if y in C: fetch_copy(C[y][-1][2], prev); compare(new or {'': ''}, read_games(prev, y))
                name = NAME.format(y)[:-4] + f'.{now:%Y%m%dT%H%M%SZ}.csv.gz'; out = os.path.join(tmp, name)
                with open(csv_, 'rb') as f, open(out, 'wb') as g, gzip.GzipFile('', 'wb', 9, g, 0) as z: shutil.copyfileobj(f, z, 1 << 20)
                print(f"{y} : {len(new)} parties, jusqu'au {max(new.values())[:10]}{' (essai, non envoyé)' if dry else ''}")
                if dry: continue
                gh('upload', TAG, out)                      # nouveau nom : l'ancienne copie reste en place tant que l'envoi n'a pas réussi
                for _, old, _ in C.get(y, [])[:-(KEEP - 1)]: gh('delete-asset', TAG, old, '--yes')
            except Refused as e: print(f'::warning::{y} : Google Drive refuse le fichier ({e}). Dernière copie : {C[y][-1][0]:%Y-%m-%d %H:%M} UTC.' if y in C else f'::warning::{y} : Google Drive refuse le fichier ({e}). Aucune copie.')
            except (OSError, EOFError, http.client.HTTPException, ValueError, subprocess.CalledProcessError) as e: print(f'::error::{y} : fichier non gardé, {e}'); bad.append(y)
    if bad: sys.exit(1)


if __name__ == '__main__':
    main()
