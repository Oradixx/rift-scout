"""Garde-fou avant publication.

    python pipeline/check.py             # règles propres au fichier, puis comparaison avec la page publiée (mise à jour automatique)
    python pipeline/check.py --no-diff   # règles propres au fichier seulement : après un changement voulu du calcul, avant de
                                         # reconstruire docs/index.html (jamais dans la mise à jour automatique)

1. Règles propres à app/data.json, dans les trois calculs de la note (Rift Scout, Mixte, Unifiée) : aucun NaN ni infini, notes
   de 1 à 99, ligues majeures centrées entre 77 et 83, niveaux inférieurs et niveaux d'équipe à leur place, droites « saison
   suivante » et pentes de victoire plausibles.
2. Comparaison avec docs/index.html : une mise à jour ne doit ni perdre des parties ou des notes, ni déplacer en bloc les notes
   (trois calculs, trois niveaux de ligue), les niveaux d'équipe ou les droites.
"""
import json, math, os, sys
from statistics import median

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'tools'))
from check_modes import CALCS, mode_errors

NAMES = {'rift': 'Rift Scout', 'mix': 'Mixte', 'uni': 'Unifiée'}
ROLES = ('Top', 'Jungle', 'Mid', 'ADC', 'Support')
MAJ_MEDIAN = (77.0, 83.0)                      # médiane des joueurs de ligue majeure à 20 parties ou plus, chaque calcul
LOW_MEDIAN = {1: (47.0, 70.0), 2: (42.0, 66.0)}   # deuxième et troisième niveau (57 à 60 et 51 à 56 en 2025 et 2026)
TEAM_MEDIAN = (75.0, 86.0)                     # équipes de ligue majeure
MAX_SHIFT_EARLY = 4.0                          # début de saison : décalage médian des joueurs déjà notés la saison d'avant
MAX_MEDIAN, MAX_BIG = 2.0, {0: 0.10, 1: 0.15, 2: 0.15}   # par rapport à la page : écart médian, part des joueurs à plus de 5 points


def bad_numbers(x, path=''):
    """Chemins des nombres NaN ou infinis, partout dans le fichier."""
    if isinstance(x, float): return [path] if not math.isfinite(x) else []
    if isinstance(x, dict): return [e for k, v in x.items() for e in bad_numbers(v, f'{path}.{k}')]
    if isinstance(x, list): return [e for i, v in enumerate(x) for e in bad_numbers(v, f'{path}[{i}]')]
    return []


def notes(P, col, tier, n):
    return [p[col] for p in P if p['tier'] == tier and p['n'] >= n and p.get(col) is not None]


def mature(P, major):
    """Toutes les ligues majeures ont-elles assez joué (20 joueurs à 20 parties chacune) ? En début de saison, seules la LCK et la
    LPL ont des joueurs à 20 parties : la médiane des ligues majeures y est haute (89,5 au 10 février 2026) sans que rien
    ne soit faux, et c'est à joueurs égaux qu'il faut juger."""
    return all(sum(p['league'] == lg and p['n'] >= 20 for p in P) >= 20 for lg in major)


def line_errors(name, L):
    err = []
    if not 0.2 <= L['b'] <= 1.2: err.append(f"{name} : pente {L['b']} (attendue entre 0,2 et 1,2)")
    if not 72 <= L['a'] + 80 * L['b'] <= 88: err.append(f"{name} : une note de 80 vaudrait {L['a'] + 80 * L['b']:.1f} la saison suivante")
    if L['n'] < 40: err.append(f"{name} : réglée sur {L['n']} joueurs seulement")
    if 'ci80' in L and not L['ci80'][0] <= L['a'] + 80 * L['b'] <= L['ci80'][1]: err.append(f'{name} : intervalle incohérent')
    return err


def intrinsic(d, major):
    err = [f'nombre invalide (NaN ou infini) : {e}' for e in bad_numbers(d)[:10]]
    if err: return err                          # le reste n'a pas de sens
    ys = sorted(d['seasons']); last = ys[-1]
    for y, s in d['seasons'].items():
        P = s['players']; ripe = mature(P, major)
        print(y, len(P), 'joueurs,', s['games'], 'parties, jusqu\'au', s['to'], '' if ripe else '(début de saison)')
        if y != last and len(P) < 1000: err.append(f'{y} : seulement {len(P)} joueurs')
        if y != last and not ripe: err.append(f'{y} : ligues majeures incomplètes')
        for ro in ROLES:
            if len(P) > 300 and sum(p['role'] == ro for p in P) < 30: err.append(f'{y} : trop peu de joueurs au poste {ro}')
        prev = {p['id']: p for p in d['seasons'].get(str(int(y) - 1), {'players': []})['players'] if p['tier'] == 0 and p['n'] >= 20}
        for calc, col in CALCS.items():
            nm = f'{y}, {NAMES[calc]}'; has = [p for p in P if p.get(col) is not None]
            if col == 'note' and len(has) < len(P): err.append(f'{nm} : joueurs sans note')
            if any(not 1 <= p[col] <= 99 for p in has): err.append(f'{nm} : note hors de 1-99')
            mj = notes(P, col, 0, 20); cov = len(mj) / max(1, sum(p['tier'] == 0 and p['n'] >= 20 for p in P))
            if cov < 0.9:
                if calc == 'mix' and not ripe and not mj: print(f'{nm} : pas encore de notes LoL Ratings pour cette saison')
                else: err.append(f'{nm} : note pour {cov:.0%} des joueurs de ligue majeure seulement')
            if not mj: continue
            if ripe:
                med = median(mj); print(f'   {NAMES[calc]} : médiane des ligues majeures {med:.1f}')
                if not MAJ_MEDIAN[0] <= med <= MAJ_MEDIAN[1]: err.append(f'{nm} : médiane des ligues majeures à {med:.1f} (attendue entre 77 et 83)')
                if max(mj) < 90: err.append(f'{nm} : aucun joueur de ligue majeure au-dessus de 90')
                for t, (lo, hi) in LOW_MEDIAN.items():
                    v = notes(P, col, t, 20)
                    if len(v) >= 50 and not lo <= median(v) <= hi: err.append(f'{nm} : médiane des ligues de niveau {t + 1} à {median(v):.1f} (attendue entre {lo:.0f} et {hi:.0f})')
            else:
                g = [p[col] - prev[p['id']][col] for p in P if p['tier'] == 0 and p['id'] in prev and p.get(col) is not None and prev[p['id']].get(col) is not None]
                if len(g) < 50: err.append(f"{nm} : {len(g)} joueurs de ligue majeure communs avec la saison d'avant, trop peu pour juger le niveau")
                else:
                    print(f"   {NAMES[calc]} : {median(g):+.1f} en médiane sur {len(g)} joueurs déjà en ligue majeure la saison d'avant")
                    if abs(median(g)) > MAX_SHIFT_EARLY: err.append(f"{nm} : joueurs déjà en ligue majeure décalés de {median(g):+.1f} en médiane par rapport à la saison d'avant (au plus {MAX_SHIFT_EARLY:.0f})")
        tl = {t['tid']: t['lvl'] for t in s['teams']}; mt = [t['lvl'] for t in s['teams'] if t['tier'] == 0]
        if ripe and mt and not TEAM_MEDIAN[0] <= median(mt) <= TEAM_MEDIAN[1]: err.append(f"{y} : médiane des équipes de ligue majeure à {median(mt):.1f} (attendue entre 75 et 86)")
        gap = [tl[p['tid']] - p['team_lvl'] for p in P if p['tid'] in tl and p['tier'] == 0]
        if gap and abs(median(gap)) > 2: err.append(f"{y} : niveaux d'équipe décalés de {median(gap):+.1f} par rapport à ceux des fiches joueurs")
    proj, win, lines = d.get('proj'), d.get('win'), (d.get('next') or {}).get('lines')
    if len(ys) > 1 and not proj: err.append('droites « saison suivante » absentes')
    for calc in CALCS:
        nm = NAMES[calc]
        if proj: err += line_errors(f'droite « montée », {nm}', proj[calc])
        if lines:
            err += line_errors(f'droite « majeure », {nm}', lines[calc]['maj'])
            if proj and any(lines[calc]['low'][k] != proj[calc][k] for k in ('a', 'b')): err.append(f'droite « montée », {nm} : différente entre Cracks et Transferts')
            if not 0 <= lines[calc]['prev'] <= 0.6: err.append(f"poids de la saison d'avant, {nm} : {lines[calc]['prev']}")
        if proj and (not win or calc not in win): err.append(f'pentes de victoire absentes, {nm}'); continue
        if win and not all(win[calc][k] > 0 for k in ('note', 'pts', 'maj', 'low')): err.append(f'pente de victoire nulle ou négative, {nm}')
    return err


def moved(name, pairs, big_max):
    """pairs : (avant, après)."""
    if len(pairs) < 20: return []
    g = [abs(b - a) for a, b in pairs]; med, big = median(g), sum(x > 5 for x in g) / len(g)
    print(f'{name} : écart médian {med:.1f}, {big:.0%} à plus de 5 points ({len(g)})')
    return [f'{name} : déplacement en bloc par rapport à la page publiée (écart médian {med:.1f}, {big:.0%} à plus de 5 points)'] if med > MAX_MEDIAN or big > big_max else []


def compare(d, old):
    err = []
    for y in old['seasons']:
        if y not in d['seasons'] and y >= min(d['seasons']): err.append(f'{y} : saison de la page publiée absente')
    for y, s in d['seasons'].items():
        o = old['seasons'].get(y)
        if not o: print(f'{y} : saison absente de la page publiée, jugée sur les règles propres au fichier'); continue
        if s['games'] < 0.98 * o['games']: err.append(f"{y} : {s['games']} parties contre {o['games']} dans la page publiée")
        prev = {p['id']: p for p in o['players']}
        for calc, col in CALCS.items():
            had = sum(p.get(col) is not None for p in o['players']) / len(o['players']); has = sum(p.get(col) is not None for p in s['players']) / len(s['players'])
            if has < 0.9 * had: err.append(f'{y}, {NAMES[calc]} : note pour {has:.0%} des joueurs contre {had:.0%} dans la page publiée')
            for t in (0, 1, 2):
                pr = [(prev[p['id']][col], p[col]) for p in s['players'] if p['tier'] == t and p.get(col) is not None and p['id'] in prev
                      and prev[p['id']]['tier'] == t and prev[p['id']]['n'] >= (30 if t == 0 else 20) and prev[p['id']].get(col) is not None]
                err += moved(f'{y}, {NAMES[calc]}, niveau {t + 1}', pr, MAX_BIG[t])
        pt = {t['tid']: t for t in o['teams']}
        for t in (0, 1, 2): err += moved(f"{y}, niveaux d'équipe, niveau {t + 1}", [(pt[x['tid']]['lvl'], x['lvl']) for x in s['teams'] if x['tier'] == t and x['tid'] in pt and pt[x['tid']]['n'] >= 20], MAX_BIG[t])
    ol, nl = (old.get('next') or {}).get('lines') or {}, (d.get('next') or {}).get('lines') or {}
    pairs = [(f'droite « {"majeure" if k == "maj" else "montée"} », {NAMES[c]}', ol[c][k], nl[c][k]) for c in CALCS for k in ('maj', 'low') if c in ol and c in nl]
    pairs += [(f'droite des Cracks, {NAMES[c]}', old['proj'][c], d['proj'][c]) for c in CALCS if c in (old.get('proj') or {}) and c in (d.get('proj') or {})]
    for nm, a, b in pairs:
        for x in (65, 85):
            u, v = a['a'] + a['b'] * x, b['a'] + b['b'] * x
            if abs(v - u) > MAX_MEDIAN: err.append(f'{nm} : une note de {x} passe de {u:.1f} à {v:.1f}')
    for c in CALCS:
        a, b = (old.get('win') or {}).get(c), (d.get('win') or {}).get(c)
        if a and b: err += [f'pente de victoire ({k}), {NAMES[c]} : {a[k]} -> {b[k]}' for k in a if k in b and not 0.8 <= b[k] / a[k] <= 1.25]
    return err


def main():
    d = json.load(open(os.path.join(HERE, '..', 'app', 'data.json'), encoding='utf-8'))
    major = json.load(open(os.path.join(HERE, 'leagues.json'), encoding='utf-8'))['major']
    err = intrinsic(d, major)
    if not any('nombre invalide' in e for e in err):
        # trois calculs de la note : chaque note existe dans les trois, aucune droite d'un seul calcul dans la page (tools/check_modes.py)
        err += mode_errors(d, open(os.path.join(HERE, '..', 'app', 'app.js'), encoding='utf-8').read())
        if '--no-diff' in sys.argv[1:]: print('comparaison avec la page publiée non faite (--no-diff)')
        else:
            old = None
            try:
                page = open(os.path.join(HERE, '..', 'docs', 'index.html'), encoding='utf-8').read()
                i = page.index('window.DATA=') + len('window.DATA='); j = page.index(';</script>', i)
                old = json.loads(page[i:j].replace('<\\/', '</'))
            except FileNotFoundError: print('pas de page publiée, comparaison non faite')
            except ValueError as e: err.append(f'page publiée illisible, comparaison impossible ({e})')
            if old: err += compare(d, old)
    if err:
        print('\n'.join('ERREUR ' + e for e in err)); sys.exit(1)
    print('vérification passée')


if __name__ == '__main__':
    main()
