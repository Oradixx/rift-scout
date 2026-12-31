"""Garde-fou avant publication.

    python pipeline/check.py             # règles propres au fichier, puis comparaison avec la page publiée (mise à jour automatique)
    python pipeline/check.py --no-diff   # règles propres au fichier seulement : après un changement voulu du calcul, avant de
                                         # reconstruire docs/index.html (jamais dans la mise à jour automatique)

1. Règles propres à app/data.json, dans les trois calculs de la note (Rift Scout, Mixte, Unifiée) : aucun NaN ni infini, notes
   de 1 à 99 (saison et toutes les notes partielles), joueurs et équipes aux trois niveaux de ligue, ligues majeures centrées entre
   77 et 83, niveaux inférieurs et niveaux d'équipe à leur place, onglet Transferts complet et tourné vers la bonne saison, droites
   « saison suivante » et pentes de victoire plausibles. Début de saison (avant juillet, ou ligues majeures pas encore toutes à 20 parties) : la
   couverture se mesure à 10 parties, comme l'entrée d'une saison dans la page (season_ready de build.py), et les niveaux à joueurs égaux.
2. Comparaison avec docs/index.html : une mise à jour ne doit ni perdre des parties, des joueurs, des équipes ou des notes, ni déplacer
   en bloc les notes (trois calculs, trois niveaux de ligue), les niveaux d'équipe ou les droites. Seuils plus larges en début de
   saison, où un seul tournoi international déplace des ligues entières ; droites non comparées quand leur paire de saisons change.
"""
import json, math, os, sys
from statistics import median

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'tools'))
from check_modes import CALCS, mode_errors, next_errors, number

NAMES = {'rift': 'Rift Scout', 'mix': 'Mixte', 'uni': 'Unifiée'}
ROLES = ('Top', 'Jungle', 'Mid', 'ADC', 'Support')
MAJ_MEDIAN = (77.0, 83.0)                      # médiane des joueurs de ligue majeure à 20 parties ou plus, chaque calcul
LOW_MEDIAN = {1: (47.0, 70.0), 2: (42.0, 66.0)}   # deuxième et troisième niveau (57 à 60 et 51 à 56 en 2025 et 2026)
TEAM_MEDIAN = (75.0, 86.0)                     # équipes de ligue majeure
MAX_SHIFT_EARLY = 4.0                          # début de saison : décalage médian des joueurs déjà notés la saison d'avant
MIN_TIER = {0: 100, 1: 100, 2: 50}                       # saison mûre : joueurs au moins à chaque niveau (437 à 1 077 en 2025 et 2026)
MIN_KEEP = 0.9                                 # par rapport à la page : part minimale des joueurs, des équipes et des notes
MAX_MEDIAN, MAX_BIG = 2.0, {0: 0.10, 1: 0.15, 2: 0.15}   # par rapport à la page : écart médian, part des joueurs à plus de 5 points
# Même chose en début de saison : sur le calendrier de 2026, la semaine du First Stand déplace la médiane de 1,9 point au plus et 18 %
# des joueurs de ligue majeure de plus de 5 points (2,8 et 17 % quand deux semaines arrivent d'un coup), sans que rien ne soit faux.
EARLY_MEDIAN, EARLY_BIG = 4.0, 0.30


def bad_numbers(x, path=''):
    """Chemins des nombres NaN ou infinis, partout dans le fichier."""
    if isinstance(x, float): return [path] if not math.isfinite(x) else []
    if isinstance(x, dict): return [e for k, v in x.items() for e in bad_numbers(v, f'{path}.{k}')]
    if isinstance(x, list): return [e for i, v in enumerate(x) for e in bad_numbers(v, f'{path}[{i}]')]
    return []


def all_notes(p):
    """Toutes les notes d'un joueur montrées par la page, saison et partielles, dans les trois calculs : (nom, valeur)."""
    for k in ('note', 'nm', 'nu', 'form', 'weak', 'strong', 'team_lvl'): yield k, p.get(k)
    for i, v in enumerate(p['f']): yield f'f[{i}]', v
    for i, v in enumerate(p.get('fm') or []): yield f'fm[{i}]', v
    for e in p['ev']:
        for k in ('note', 'nm', 'nu'): yield f"événement {e['e']}, {k}", e.get(k)
    rows = [(f'{k} {x}', r, 0, 4) for k in ('tr', 'lg') for x, r in (p.get(k) or {}).items()]
    rows += [('rc', p['rc'], 0, 4)] if p.get('rc') else []
    rows += [(f'tm {t[0]}', t, 3, 7) for t in p.get('tm') or []]
    for nm, r, i, j in rows:
        for x in (i, j, j + 1): yield f'{nm}[{x}]', r[x] if len(r) > x else None


def out_of_range(s):
    """Notes hors de [1 ; 99] : joueurs, équipes, ligues d'une saison."""
    bad = [f"{p['name']} : {k} = {v}" for p in s['players'] for k, v in all_notes(p) if v is not None and not (number(v) and 1 <= v <= 99)]
    T = [(t['name'], v) for t in s['teams'] for v in (t['lvl'], (t.get('rc') or [None])[0])] + list(s['leagues'].items())
    return bad + [f'{n} : niveau {v}' for n, v in T if v is not None and not (number(v) and 1 <= v <= 99)]


def notes(P, col, tier, n):
    return [p[col] for p in P if p['tier'] == tier and p['n'] >= n and p.get(col) is not None]


def mature(s, major):
    """Saison entamée depuis juillet, et toutes les ligues majeures ont assez joué (20 joueurs à 20 parties chacune) ? En début de saison, seules la LCK et la
    LPL ont des joueurs à 20 parties : la médiane des ligues majeures y est haute (89,5 au 10 février 2026) sans que rien
    ne soit faux, et c'est à joueurs égaux qu'il faut juger. À la mi-avril, elle est encore à 83,7 et le troisième niveau n'a que 43 joueurs."""
    P = s['players']
    return s['to'][5:] >= '07' and all(sum(p['league'] == lg and p['n'] >= 20 for p in P) >= 20 for lg in major)


def line_errors(name, L):
    err = []
    if not 0.2 <= L['b'] <= 1.2: err.append(f"{name} : pente {L['b']} (attendue entre 0,2 et 1,2)")
    if not 72 <= L['a'] + 80 * L['b'] <= 88: err.append(f"{name} : une note de 80 vaudrait {L['a'] + 80 * L['b']:.1f} la saison suivante")
    if L['n'] < 40: err.append(f"{name} : réglée sur {L['n']} joueurs seulement")
    if not L['ci80'][0] <= L['a'] + 80 * L['b'] <= L['ci80'][1]: err.append(f'{name} : intervalle incohérent')
    return err


def intrinsic(d, major):
    err = [f'nombre invalide (NaN ou infini) : {e}' for e in bad_numbers(d)[:10]]
    if err: return err                          # le reste n'a pas de sens
    ys = sorted(d['seasons']); last = ys[-1]
    for y, s in d['seasons'].items():
        P = s['players']; ripe = mature(s, major)
        print(y, len(P), 'joueurs,', s['games'], 'parties, jusqu\'au', s['to'], '' if ripe else '(début de saison)')
        if y != last and len(P) < 1000: err.append(f'{y} : seulement {len(P)} joueurs')
        if y != last and not ripe: err.append(f'{y} : ligues majeures incomplètes')
        for ro in ROLES:
            if len(P) > 300 and sum(p['role'] == ro for p in P) < 30: err.append(f'{y} : trop peu de joueurs au poste {ro}')
        bad = out_of_range(s)
        if bad: err.append(f"{y} : {len(bad)} note{'s' * (len(bad) > 1)} hors de 1-99 ({' ; '.join(bad[:5])})")
        for t, lo in MIN_TIER.items():
            np_, nt = sum(p['tier'] == t for p in P), sum(x['tier'] == t for x in s['teams'])
            if ripe and np_ < lo: err.append(f'{y} : {np_} joueurs au niveau {t + 1} ({lo} au moins)')
            if not nt and (ripe or t == 0): err.append(f'{y} : aucune équipe au niveau {t + 1}')
        prev = {p['id']: p for p in d['seasons'].get(str(int(y) - 1), {'players': []})['players'] if p['tier'] == 0 and p['n'] >= 20}
        for calc, col in CALCS.items():
            nm = f'{y}, {NAMES[calc]}'; has = [p for p in P if p.get(col) is not None]
            if col == 'note' and len(has) < len(P): err.append(f'{nm} : joueurs sans note')
            nmin = 20 if ripe or calc == 'mix' else 10      # couverture : à 10 parties en début de saison (LoL Ratings ne note qu'à partir de 20)
            mj = notes(P, col, 0, nmin); cov = len(mj) / max(1, sum(p['tier'] == 0 and p['n'] >= nmin for p in P))
            if cov < (0.6 if calc == 'mix' and not ripe else 0.9):      # une semaine de retard de LoL Ratings compte beaucoup en début de saison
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
    # onglet Transferts complet, bonne saison, droites identiques dans Cracks et Transferts, pentes de victoire présentes et positives
    miss = next_errors(d)
    if miss: return err + miss
    for calc, L in d['next']['lines'].items():
        nm = NAMES[calc]; err += line_errors(f'droite « montée », {nm}', L['low']) + line_errors(f'droite « majeure », {nm}', L['maj'])
        if not 0 <= L['prev'] <= 0.6: err.append(f"poids de la saison d'avant, {nm} : {L['prev']}")
    return err


def moved(name, pairs, big_max, med_max):
    """pairs : (avant, après)."""
    if len(pairs) < 20: return []
    g = [abs(b - a) for a, b in pairs]; med, big = median(g), sum(x > 5 for x in g) / len(g)
    print(f'{name} : écart médian {med:.1f}, {big:.0%} à plus de 5 points ({len(g)})')
    return [f'{name} : déplacement en bloc par rapport à la page publiée (écart médian {med:.1f}, {big:.0%} à plus de 5 points)'] if med > med_max or big > big_max else []


def compare(d, old, major):
    err = []
    for y in old['seasons']:
        if y not in d['seasons'] and y >= min(d['seasons']): err.append(f'{y} : saison de la page publiée absente')
    for y, s in d['seasons'].items():
        o = old['seasons'].get(y)
        if not o: print(f'{y} : saison absente de la page publiée, jugée sur les règles propres au fichier'); continue
        if s['games'] < 0.98 * o['games']: err.append(f"{y} : {s['games']} parties contre {o['games']} dans la page publiée")
        prev = {p['id']: p for p in o['players']}
        ripe = mature(o, major); med_max, big_max = (MAX_MEDIAN, MAX_BIG) if ripe else (EARLY_MEDIAN, dict.fromkeys(MAX_BIG, EARLY_BIG))
        # effectifs par niveau et identifiants : un niveau ou des équipes qui disparaissent ne déplacent aucune médiane
        ids, tids = {p['id'] for p in s['players']}, {t['tid'] for t in s['teams']}
        for t in (0, 1, 2):
            for what, a, b in [(f'joueurs notés en {NAMES[c]}', *(sum(p['tier'] == t and p.get(col) is not None for p in x['players']) for x in (o, s))) for c, col in CALCS.items()] \
                    + [('équipes', *(sum(x['tier'] == t for x in z['teams']) for z in (o, s)))]:
                if b < MIN_KEEP * a: err.append(f'{y}, niveau {t + 1} : {b} {what} contre {a} dans la page publiée')
            for what, old_ids, now in (('joueurs', [p['id'] for p in o['players'] if p['tier'] == t], ids), ('équipes', [x['tid'] for x in o['teams'] if x['tier'] == t], tids)):
                k = sum(i in now for i in old_ids)
                if k < MIN_KEEP * len(old_ids): err.append(f'{y}, niveau {t + 1} : {k} des {len(old_ids)} {what} de la page publiée retrouvés seulement')
        for calc, col in CALCS.items():
            had = sum(p.get(col) is not None for p in o['players']) / len(o['players']); has = sum(p.get(col) is not None for p in s['players']) / len(s['players'])
            if has < MIN_KEEP * had: err.append(f'{y}, {NAMES[calc]} : note pour {has:.0%} des joueurs contre {had:.0%} dans la page publiée')
            for t in (0, 1, 2):
                pr = [(prev[p['id']][col], p[col]) for p in s['players'] if p['tier'] == t and p.get(col) is not None and p['id'] in prev
                      and prev[p['id']]['tier'] == t and prev[p['id']]['n'] >= (30 if t == 0 else 20) and prev[p['id']].get(col) is not None]
                err += moved(f'{y}, {NAMES[calc]}, niveau {t + 1}', pr, big_max[t], med_max)
        pt = {t['tid']: t for t in o['teams']}
        for t in (0, 1, 2): err += moved(f"{y}, niveaux d'équipe, niveau {t + 1}", [(pt[x['tid']]['lvl'], x['lvl']) for x in s['teams'] if x['tier'] == t and x['tid'] in pt and pt[x['tid']]['n'] >= 20], big_max[t], med_max)
    ol, nl = (old.get('next') or {}).get('lines') or {}, (d.get('next') or {}).get('lines') or {}
    pairs = [(f'droite « {"majeure" if k == "maj" else "montée"} », {NAMES[c]}', ol[c][k], nl[c][k]) for c in CALCS for k in ('maj', 'low') if c in ol and c in nl]
    pairs += [(f'droite des Cracks, {NAMES[c]}', old['proj'][c], d['proj'][c]) for c in CALCS if c in (old.get('proj') or {}) and c in (d.get('proj') or {})]
    same = (old.get('next') or {}).get('pair', [2025, 2026]) == (d.get('next') or {}).get('pair')     # page d'avant 2027 : paire non écrite
    if not same: print(f"droites réglées sur une nouvelle paire de saisons ({d['next'].get('pair')}) : non comparées à la page publiée")
    for nm, a, b in pairs if same else []:
        for x in (65, 85):
            u, v = a['a'] + a['b'] * x, b['a'] + b['b'] * x
            if abs(v - u) > MAX_MEDIAN: err.append(f'{nm} : une note de {x} passe de {u:.1f} à {v:.1f}')
    for c in CALCS:
        a, b = (old.get('win') or {}).get(c), (d.get('win') or {}).get(c)
        if a and b and same: err += [f'pente de victoire ({k}), {NAMES[c]} : {a[k]} -> {b[k]}' for k in a if k in b and not 0.8 <= b[k] / a[k] <= 1.25]
    return err


def main():
    d = json.load(open(os.path.join(HERE, '..', 'app', 'data.json'), encoding='utf-8'))
    major = json.load(open(os.path.join(HERE, 'leagues.json'), encoding='utf-8'))['major']
    err = intrinsic(d, major)
    if not any('nombre invalide' in e for e in err):
        # trois calculs de la note : chaque note existe dans les trois, aucune droite d'un seul calcul dans la page (tools/check_modes.py)
        err += [e for e in mode_errors(d, open(os.path.join(HERE, '..', 'app', 'app.js'), encoding='utf-8').read()) if e not in err]
        if '--no-diff' in sys.argv[1:]: print('comparaison avec la page publiée non faite (--no-diff)')
        else:
            old = None
            try:
                page = open(os.path.join(HERE, '..', 'docs', 'index.html'), encoding='utf-8').read()
                i = page.index('window.DATA=') + len('window.DATA='); j = page.index(';</script>', i)
                old = json.loads(page[i:j].replace('<\\/', '</'))
            except FileNotFoundError: print('pas de page publiée, comparaison non faite')
            except ValueError as e: err.append(f'page publiée illisible, comparaison impossible ({e})')
            if old: err += compare(d, old, major)
    if err:
        print('\n'.join('ERREUR ' + e for e in err)); sys.exit(1)
    print('vérification passée')


if __name__ == '__main__':
    main()
