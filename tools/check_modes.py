"""Les trois calculs de la note (Rift Scout, Mixte, Unifiée) sans mélange, novembre 2026.

    python tools/check_modes.py              # depuis la racine du dépôt, après pipeline/build.py ; quelques secondes
    python tools/check_modes.py LEC LCK      # power ranking attendu recalculé pour ces ligues (LEC par défaut)

1. Données (app/data.json) : chaque note de joueur existe dans les trois calculs (saison, événements, niveau de ligue,
   ligue, équipe, forme, période récente) et chaque droite réglée sur les notes en a une par calcul (D.next.lines,
   D.proj, D.win). Une note mixte ou unifiée peut manquer (pas de LoL Ratings pour ce joueur, partie incomplète) : la page affiche
   alors la note Rift Scout, comme pour la note de saison ; le contrôle refuse seulement un champ absent ou une couverture
   anormalement basse.
2. Page (app/app.js) : aucun accès à une droite d'un seul calcul (D.next.lines.maj, D.proj.a...).
3. Recalcul hors page du power ranking attendu (et d'une chance de victoire) dans chacun des trois calculs : à comparer à l'onglet Transferts de la page
   dans chaque calcul (mêmes valeurs à 0,1 près).
L'onglet Transferts (D.next) est obligatoire : saison qui suit la dernière saison de la page, équipes, droites complètes dans les trois calculs.
pipeline/check.py appelle les parties 1 et 2 avant chaque publication.
"""
import json, math, os, re, sys
import numpy as np

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
CALCS = {'rift': 'note', 'mix': 'nm', 'uni': 'nu'}
ROLES = ['Top', 'Jungle', 'Mid', 'ADC', 'Support']
# notes partielles : champ, longueur attendue, place de la note mixte (l'unifiée suit)
SUB = {'tr': (6, 4), 'lg': (6, 4), 'rc': (6, 4), 'tm': (9, 7)}


def count(c, p, mix, uni):
    if p.get('nm') is not None: c[0] += 1; c[1] += mix is not None
    if p.get('nu') is not None: c[2] += 1; c[3] += uni is not None


LINE = ('a', 'b', 'n', 'x0', 'se', 'sb', 't', 'sd', 'ci80')      # une droite « saison suivante » (fit_line de build.py)
WIN = ('note', 'pts', 'maj', 'low')


def number(x): return isinstance(x, (int, float)) and not isinstance(x, bool) and math.isfinite(x)


def next_errors(d):
    """Onglet Transferts, Cracks et chances de victoire : tout ce que la page lit doit être là. Un champ absent ne rend pas la page
    muette partout : elle affiche alors une note brute, ou plus d'intervalle, sans le dire."""
    nx, err = d.get('next'), []
    if not isinstance(nx, dict): return ['D.next absent (onglet Transferts)']
    want = max(int(y) for y in d['seasons']) + 1
    if str(nx.get('season')) != str(want): err.append(f"D.next.season = {nx.get('season')}, attendu {want} (la saison qui suit la dernière saison de la page)")
    T = nx.get('teams')
    if not T: err.append('D.next.teams vide')
    elif not any(t.get('tier') == 0 for t in T): err.append('D.next.teams sans aucune équipe de ligue majeure')
    L, proj, win = nx.get('lines') or {}, d.get('proj') or {}, d.get('win') or {}
    for c in CALCS:
        X = L.get(c)
        if not X: err.append(f'D.next.lines.{c} absent'); continue
        for k in ('maj', 'low'):
            x = X.get(k) or {}; bad = [f for f in LINE if f != 'ci80' and not number(x.get(f))]
            ci = x.get('ci80')
            if not (isinstance(ci, list) and len(ci) == 2 and all(map(number, ci))): bad.append('ci80')
            if bad: err.append(f'D.next.lines.{c}.{k} incomplet : {", ".join(bad)}')
        if not number(X.get('prev')): err.append(f'D.next.lines.{c}.prev absent')
        bad = [k for k in WIN if not number((X.get('win') or {}).get(k)) or X['win'][k] <= 0]
        if bad: err.append(f'D.next.lines.{c}.win incomplet : {", ".join(bad)}')
        if proj.get(c) != X.get('low'): err.append(f'droite « montée » {c} : différente entre Cracks (D.proj) et Transferts (D.next.lines)')
        if win.get(c) != X.get('win'): err.append(f'pentes de victoire {c} : différentes entre D.win et D.next.lines')
    return err


def mode_errors(d, js=None):
    err = next_errors(d)
    for name, obj in (('D.proj', d.get('proj')), ('D.win', d.get('win'))):
        if obj is None: continue
        miss = [c for c in CALCS if c not in obj]
        if miss: err.append(f'{name} sans les calculs {miss}')
    for c, w in (d.get('win') or {}).items():
        if not all(w.get(k) for k in ('pts', 'maj', 'low')): err.append(f'D.win.{c} incomplet (pts, maj, low)')
    if d.get('win') is None: err.append('D.win absent')
    for y, s in d['seasons'].items():
        P = s['players']; cnt = {k: [0, 0, 0, 0] for k in list(SUB) + ['fm', 'ev']}
        # entrées des joueurs qui ont une note mixte (unifiée) de saison, et parmi elles celles qui ont leur note mixte (unifiée) :
        # à joueurs égaux, sinon un joueur sans LoL Ratings mais à plusieurs équipes ferait croire à un oubli
        for p in P:
            for k, (n, j) in SUB.items():
                v = p.get(k)
                rows = [] if v is None else list(v.values()) if isinstance(v, dict) else v if k == 'tm' else [v]
                for r in rows:
                    if len(r) != n: err.append(f'{y} {p["name"]} : {k} sans ses notes mixte et unifiée'); break
                    count(cnt[k], p, r[j], r[j + 1])
            if 'fm' not in p or len(p['fm']) != 2: err.append(f'{y} {p["name"]} : forme sans ses notes mixte et unifiée')
            else: count(cnt['fm'], p, *p['fm'])
            for e in p['ev']:
                count(cnt['ev'], p, e.get('nm'), e.get('nu'))
        if len(err) > 20: break
        # au plus 10 % d'oublis, et jamais moins de 10 entrées : en début de saison, une équipe opposée à des joueurs inconnus d'Oracle's
        # Elixir suffirait (quatre passages sur trente au 1er avril)
        few = lambda n, k: n - k > 0.1 * max(n, 100)
        for k, (nm_, m_, nu_, u_) in cnt.items():
            if few(nu_, u_): err.append(f'{y} : {k}, note unifiée pour {u_ / nu_:.0%} des entrées seulement')
            if few(nm_, m_): err.append(f'{y} : {k}, note mixte pour {m_ / nm_:.0%} des entrées seulement')
    if js is not None:
        for pat in (r'D\.next\.lines\s*\[\s*p\.tier', r'D\.next\.lines\.(maj|low)\b', r"D\.next\.lines\[\s*'(maj|low)'", r'D\.proj\.(a|b)\b', r'\bWIN_B\b'):
            for m in re.finditer(pat, js): err.append(f'app.js : droite d\'un seul calcul ({m.group(0)}), à prendre dans le calcul choisi')
    return err


def expected(d, lg, calc):
    """Même règle que tvalue() et transferModel() d'app.js, dans le calcul donné."""
    N = d['next']; L = N['lines'][calc]; col = CALCS[calc]; last = sorted(d['seasons'])[-1]
    P1 = {p['id']: p for p in d['seasons'][last]['players']}; P0 = {p['id']: p for p in d['seasons'].get(str(int(last) - 1), {'players': []})['players']}
    note = lambda p: p[col] if p.get(col) is not None else p['note']

    def tv(p):
        if p['tier'] > 0: return L['low']['a'] + L['low']['b'] * note(p)
        q = P0.get(p['id']); v = L['maj']['a'] + L['maj']['b'] * note(p)
        return v + (L['prev'] * (note(q) - note(p)) if L['prev'] and q and q['tier'] == 0 and q['n'] >= 15 else 0)
    T = [t for t in N['teams'] if t['league'] == lg]
    known = [tv(P1[t['cur'][r]]) for t in T for r in ROLES if t['cur'].get(r) in P1]   # équipe nouvelle : cur vide
    dflt = float(np.quantile(known, 0.25)) if known else 0.0
    slot = lambda x: tv(P1[x]) if isinstance(x, str) and x in P1 else dflt
    return sorted(((float(np.mean([slot((t['nxt'] or t['cur'])[r]) for r in ROLES])), t['name']) for t in T), reverse=True)


def win_prob(d, calc, tier, a, b):
    """Même règle que winProb() d'app.js : pente du calcul, ligues majeures (tier 0) ou inférieures."""
    return 1 / (1 + math.exp(-d['win'][calc]['low' if tier > 0 else 'maj'] * (a - b)))


def main():
    d = json.load(open(os.path.join(ROOT, 'app', 'data.json'), encoding='utf-8'))
    js = open(os.path.join(ROOT, 'app', 'app.js'), encoding='utf-8').read()
    err = mode_errors(d, js)
    print('\n'.join('ERREUR ' + e for e in err) if err else 'trois calculs : données et page sans mélange')
    if next_errors(d): sys.exit(1)      # pas de droites complètes : rien à recalculer
    for lg in sys.argv[1:] or ['LEC']:
        for calc in CALCS:
            X = expected(d, lg, calc)
            print(f'{lg} {calc:4s} :', ', '.join(f'{n} {v:.1f}' for v, n in X))
            tier = next(t['tier'] for t in d['next']['teams'] if t['league'] == lg)
            if len(X) > 1 and d.get('win'):   # à comparer à la fiche d'équipe du premier : effectif annoncé contre le deuxième
                print(f'{lg} {calc:4s} : {X[0][1]} bat {X[1][1]} (effectifs attendus) à {100 * win_prob(d, calc, tier, X[0][0], X[1][0]):.1f} %')
    sys.exit(1 if err else 0)


if __name__ == '__main__':
    main()
