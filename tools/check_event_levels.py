"""Niveau d'équipe par événement et par période : de combien le laisser s'éloigner de la saison ? (décembre 2026)

    python tools/check_event_levels.py       # depuis la racine du dépôt, avec data/raw/ et LoL-ratings ; environ 3 minutes

Même protocole que tools/check_event_unified.py : dans chaque événement, les matchs (mêmes équipes, même jour) sont partagés
au hasard en deux moitiés A et B ; niveaux de saison, lien niveau -> or et niveaux d'événement sont estimés sur A seulement,
puis on prédit les parties de B (log-loss, plus bas = meilleur). Écart à l'ancien réglage (SD_EVENT 250, sans or) avec un
intervalle à 95 % (bootstrap par match). Trois lectures :
  - événement : event_levels, le niveau de l'équipe dans l'événement de la partie (notes d'événement) ;
  - période récente et forme : window_deltas, moyenne des écarts des joueurs alignés dont la partie est dans leur période
    (période récente : dernier split de ligue et la suite ; forme : 15 dernières parties), jugée sur ces seules parties.
"""
import os, sys
import numpy as np, pandas as pd

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')
sys.path.insert(0, os.path.join(ROOT, 'tools'))
import bench_transfers as T, build as B

GRID = ((250, 0), (125, 0), (75, 0), (250, .5), (160, .5), (125, .5), (100, .5), (75, .5), (125, 1))


def match_key(p):
    """Match = événement, jour et équipes : les parties d'un Bo3 ou Bo5 restent ensemble."""
    g = p.drop_duplicates('gameid').set_index('gameid')
    lo, hi = np.minimum(g.tid.astype(str), g.opp.astype(str)), np.maximum(g.tid.astype(str), g.opp.astype(str))
    return g.event + '|' + g.date.dt.date.astype(str) + '|' + lo + '|' + hi


def prob(x): return 1 / (1 + np.exp(-x))


def report(name, y, base, options, yv, match, ref):
    L0 = T.ll(yv, prob(base)); Lr = T.ll(yv, prob(base + options[ref]))
    codes, uniq = pd.factorize(match); n = np.bincount(codes); boot = np.random.default_rng(0).integers(0, len(uniq), (1000, len(uniq)))
    print(f'{y}, {name} : {len(yv)} parties B ; niveau de saison seul {L0.mean():.4f}')
    for k, d in options.items():
        L = T.ll(yv, prob(base + d)); per = np.bincount(codes, L - Lr); bs = [per[i].sum() / n[i].sum() for i in boot]
        print(f'   écart-type {k[0]:3d}, or {k[1]:3.1f} : {L.mean():.4f}, écart {(L - Lr).mean():+.4f} [{np.percentile(bs, 2.5):+.4f} ; {np.percentile(bs, 97.5):+.4f}]', flush=True)


def main():
    for y in (2024, 2025, 2026):
        S = T.season(y); p, t = S['p'], S['t']
        mk = match_key(p); pick = pd.Series(np.random.default_rng(1).integers(0, 2, mk.nunique()), index=mk.unique()); half = mk.map(pick)
        A_ids, B_ids = set(half.index[half == 0]), set(half.index[half == 1])
        T.setup_year(y)
        try: RA, _, _, side, _ = B.team_levels(t[t.gameid.isin(A_ids)], S['cups'], T.prior_for(y))
        finally: T.setup_year(None)
        q = p.assign(R_own=p.tid.map(RA), R_opp=p.opp.map(RA)); q = q[q.R_own.notna() & q.R_opp.notna()]
        pA, pB = q[q.gameid.isin(A_ids)], q[q.gameid.isin(B_ids)]
        gold = B.season_gold(pA, RA, side)
        b = pB[pB.side == 'Blue'].drop_duplicates('gameid').set_index('gameid')
        base = ((b.R_own - b.R_opp) / B.PTS_PER_LOGIT + side).values; yv = b.result.values.astype(float)
        opt = {}
        for sd, gw in GRID:
            lv = B.event_levels(pA, RA, side, gold, sd=float(sd), gw=gw); dl = lambda e, x: lv[(e, x)] - RA[x] if (e, x) in lv else 0.0
            opt[(sd, gw)] = np.array([dl(e, a) - dl(e, c) for e, a, c in zip(b.event, b.tid, b.opp)]) / B.PTS_PER_LOGIT
        report('événements', y, base, opt, yv, mk.reindex(b.index).values, (250, 0))
        for kind, nm in (('recent', 'période récente'), ('form', 'forme')):
            w = B.subset_rows(S, kind)[['gameid', 'pid']].assign(win=1)
            wa, wb = pA.merge(w, on=['gameid', 'pid']), pB.merge(w, on=['gameid', 'pid'])
            gB = b.loc[b.index.isin(set(wb.gameid))]; ix = b.index.get_indexer(gB.index); opt = {}
            sgn = np.where(wb.side == 'Blue', 1.0, -1.0) / (5 * B.PTS_PER_LOGIT)
            for sd, gw in GRID:
                D = B.window_deltas(wa, side, float(sd), gold, gw)
                opt[(sd, gw)] = pd.Series(sgn * wb.pid.map(D).fillna(0.0).values).groupby(wb.gameid.values).sum().reindex(gB.index).values
            report(nm, y, base[ix], opt, yv[ix], mk.reindex(gB.index).values, (250, 0))


if __name__ == '__main__':
    main()
