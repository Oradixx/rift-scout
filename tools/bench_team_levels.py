"""Banc d'essai du niveau d'équipe (novembre 2026, refait en décembre 2026).

    python tools/bench_team_levels.py              # depuis la racine du dépôt, avec data/raw/ et LoL-ratings ; environ 10 minutes
    python tools/bench_team_levels.py etalement    # étalement k selon la date, réglé sur 2024 et 2025, jugé sur 2026

Chaque variante passe par le vrai calcul, `_levels_core` de pipeline/build.py, avec d'autres réglages (dictionnaire V) : le banc
n'a pas de copie du modèle. Jugée en log-loss (plus bas = meilleur), écart à la première variante avec un intervalle à 95 %
(bootstrap par match), sur trois tests :
  - parties cachées : validation croisée en 5 parts, tirées par MATCH (tools/series.py : un match
    qui passe minuit reste entier). Des parts tirées par partie
    laissent les autres parties du même Bo3 ou Bo5 prédire celle qu'on cache : c'était le cas de la première version du banc ;
  - playoffs LCK et LPL cachés, là où les groupes de niveau se rencontrent ;
  - tous les matchs entre ligues majeures cachés.
Niveaux de ligue de départ : ceux de la saison précédente (bench_transfers.prior_before). Ceux de la page sont la moyenne LoL
Ratings de la saison jugée, parties cachées comprises : ils faisaient fuir les résultats (corrigé fin décembre 2026). 2023 n'est
donc plus jugeable ici : il n'y a pas de niveaux 2022.
Les variantes « phase de groupe » et « niveau par trimestre » de la première version, écartées (PRODUCT.md), demandaient une
copie du modèle : elles restent dans l'historique du dépôt.

Étalement k : les niveaux sont-ils trop tranchés, ou pas assez, pour prédire la SUITE de la saison ? À quatre dates, niveaux
estimés sur les parties déjà jouées, k ajusté sur les 45 jours suivants (P(bleu gagne) = sigmoïde(k x écart / 200 + côté)).
"""
import os, sys
import numpy as np, pandas as pd

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import bench_transfers as T, build as B
from series import series_key

LARGE = {'LCK': 250.0, 'LPL': 250.0}
V = {
    'or 0,5 (réglage de référence)': {'GOLD_WEIGHT': 0.5},
    'sans or': {'GOLD_WEIGHT': 0.0},
    'or 1': {'GOLD_WEIGHT': 1.0},
    'or 2': {'GOLD_WEIGHT': 2.0},
    'LCK et LPL comme les autres (160)': {'GOLD_WEIGHT': 0.5, 'SD_TEAM_BY_LEAGUE': {}},
}
DATES = ('02-10', '03-10', '05-01', '07-01')


class settings:
    """Réglages de build.py changés le temps d'un calcul."""
    def __init__(self, **o): self.o = o
    def __enter__(self): self.old = {k: getattr(B, k) for k in self.o}; [setattr(B, k, v) for k, v in self.o.items()]
    def __exit__(self, *a): [setattr(B, k, v) for k, v in self.old.items()]


def prepare(year):
    """Équipes de la saison telles que build.py les voit (équipes remaniées à part), ses coupes, et le match de chaque partie."""
    S = T.season(year); t = S['t']
    b = t[t.side == 'Blue'].set_index('gameid'); r = t[t.side == 'Red'].set_index('gameid').reindex(b.index)
    return t, S['cups'], S['team_home'], b, r, series_key(t).reindex(b.index)


def logits(t, cups, prior, b, r):
    """Logit de victoire du bleu pour des parties cachées (niveaux estimés sur t) ; NaN si une équipe y est inconnue."""
    R, _, _, side, _ = B._levels_core(t, cups, prior)
    return (b.tid.map(R).values - r.tid.map(R).values) / B.PTS_PER_LOGIT, side


def evaluate(year, o, n_draws=2):
    t, cups, home, b, r, match = prepare(year); y = b.result.values.astype(float)
    hb, hr = b.tid.map(home), r.tid.map(home); maj = {'LCK', 'LPL', 'LEC', 'LCS'}
    inter = (hb.notna() & hr.notna() & (hb != hr)).values; inter_maj = (hb.isin(maj) & hr.isin(maj) & (hb != hr)).values
    po = (b.league.isin(['LCK', 'LPL']) & (b.playoffs == 1)).values
    prior = T.prior_before(year); T.setup_year(year); L = {}
    try:
        with settings(**o):
            u = match.unique(); cv = np.zeros(len(b))
            for s in range(n_draws):      # plusieurs tirages des parts : le tirage ne décide pas du résultat
                fold = match.map(pd.Series(np.random.default_rng(s).integers(0, 5, len(u)), index=u)).values
                for k in range(5):
                    te = fold == k; x, side = logits(t[~t.gameid.isin(b.index[te])], cups, prior, b[te], r[te])
                    cv[te] += T.ll(y[te], 1 / (1 + np.exp(-(x + side)))) / n_draws
            L['parties cachées'] = pd.Series(cv, index=b.index)
            L['dont entre ligues'] = L['parties cachées'][inter]; L['dont entre majeures'] = L['parties cachées'][inter_maj]
            for nm, m in (('playoffs LCK+LPL cachés', po), ('majeures cachées', inter_maj)):
                x, side = logits(t[~t.gameid.isin(b.index[m])], cups, prior, b[m], r[m])
                L[nm] = pd.Series(T.ll(y[m], 1 / (1 + np.exp(-(x + side)))), index=b.index[m])
    finally: T.setup_year(None)
    return L, match


def variants(years):
    for year in years:
        res = {lab: evaluate(year, o) for lab, o in V.items()}; ref = next(iter(V)); rows = []
        for lab, (L, match) in res.items():
            row = {'variante': lab}
            for nm, l in L.items():
                d = (l - res[ref][0][nm]).dropna(); c, u = pd.factorize(match.reindex(d.index)); per, n = np.bincount(c, d.values), np.bincount(c)
                bs = [per[i].sum() / n[i].sum() for i in np.random.default_rng(0).integers(0, len(u), (1000, len(u)))]
                row[f'{nm} ({len(l)})'] = f'{l.mean():.4f}' if lab == ref else f'{d.mean():+.4f} [{np.percentile(bs, 2.5):+.4f} ; {np.percentile(bs, 97.5):+.4f}]'
            rows.append(row)
        with pd.option_context('display.width', 320, 'display.max_columns', 20):
            print(f'\n======== {year}'); print(pd.DataFrame(rows).set_index('variante').T.to_string(), flush=True)


def spread(fit_years=(2024, 2025), judge=2026):
    X = {}
    for y in (*fit_years, judge):
        t, cups, home, b, r, match = prepare(y); prior = T.prior_before(y); T.setup_year(y)
        try:
            s_start = b.date.groupby(match).transform('min')
            s_end = b.date.groupby(match).transform('max')
            t_end = t.gameid.map(s_end)
            for dt in DATES:
                d0 = pd.Timestamp(f'{y}-{dt} 23:59')
                m = ((s_start > d0) & (s_start <= d0 + pd.Timedelta(days=45))).values
                x, side = logits(t[t_end <= d0], cups, prior, b[m], r[m]); ok = ~np.isnan(x)
                X[(y, dt)] = (x[ok], side, b.result.values[m][ok].astype(float), match.values[m][ok])
        finally: T.setup_year(None)

    def best(keys):
        g = np.arange(0.3, 1.6, 0.01)
        return float(g[np.argmin([sum(T.ll(X[k][2], 1 / (1 + np.exp(-(c * X[k][0] + X[k][1])))).sum() for k in keys) for c in g])])
    for y in (*fit_years, judge): print(y, 'meilleur k par date', {dt: round(best([(y, dt)]), 2) for dt in DATES})
    rules = {'k unique': {dt: best([(y, d) for y in fit_years for d in DATES]) for dt in DATES},
             'k par date': {dt: best([(y, dt) for y in fit_years]) for dt in DATES}}
    for nm, k in rules.items():
        print(f'{nm}, réglé sur {fit_years} :', {d: round(v, 2) for d, v in k.items()}); D, M = [], []
        for dt in DATES:
            x, side, yv, mt = X[(judge, dt)]; f = lambda c: T.ll(yv, 1 / (1 + np.exp(-(c * x + side)))); d = f(k[dt]) - f(1.0)
            print(f'   {judge}-{dt} : {len(yv)} parties, k = 1 {f(1.0).mean():.4f}, écart {d.mean():+.4f}'); D.append(d); M.append(mt)
        D, M = np.concatenate(D), np.concatenate(M); c, u = pd.factorize(M); per, n = np.bincount(c, D), np.bincount(c)
        bs = [per[i].sum() / n[i].sum() for i in np.random.default_rng(0).integers(0, len(u), (2000, len(u)))]
        print(f'   {judge}, quatre dates : écart {D.mean():+.4f} [{np.percentile(bs, 2.5):+.4f} ; {np.percentile(bs, 97.5):+.4f}] (négatif = mieux que k = 1)', flush=True)


if __name__ == '__main__':
    if 'etalement' in sys.argv[1:]: spread()
    else: variants([int(a) for a in sys.argv[1:]] or [2026, 2025, 2024])
