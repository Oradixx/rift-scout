"""Matchs (Bo1, Bo3, Bo5) retrouvés depuis les parties, pour tous les bancs qui cachent ou rééchantillonnent des matchs entiers.

    python tools/series.py       # contrôle : matchs qui passent minuit, 2023 à 2026 (quelques secondes par saison)

Une clé « mêmes équipes, même jour » coupait les matchs qui passent minuit (une centaine de transitions en 2026) : les premières parties
d'un Bo3 servaient à prédire la dernière. Ici, les parties d'une même compétition entre deux mêmes équipes sont lues dans
l'ordre, et un nouveau match commence quand :
  - le numéro de partie recommence (déjà vu dans le match en cours : le retour à 1, ou un 2 après un 2 si la partie 1 manque) ;
  - ou plus de GAP_H heures séparent deux débuts de partie, sauf si le numéro suit exactement et que l'écart reste sous RESUME_H
    (Bo5 interrompu et repris le lendemain : Disguised contre Estral, LCS, 7 octobre 2025).
Le numéro manque aux parties reprises de Leaguepedia : l'écart horaire décide seul. Deux parties consécutives d'un match commencent à moins de
4 h 20 d'écart dans toutes les saisons (0,9 h en médiane).
"""
import os, sys
import pandas as pd

GAP_H, RESUME_H = 6.0, 24.0


def series_key(t):
    """t : lignes de partie avec gameid, league, date, tid (deux équipes par partie ou plus de lignes) et game s'il existe.
    Renvoie la clé du match de chaque partie, indexée par gameid."""
    t = t.assign(game=t['game'] if 'game' in t.columns else float('nan'), _tid=t.tid.astype(str).str.replace('#remaniee', '', regex=False))
    g = t.groupby('gameid').agg(league=('league', 'first'), date=('date', 'first'), game=('game', 'first'),
                                pair=('_tid', lambda x: '|'.join(sorted(set(x)))))
    g = g.reset_index().sort_values(['league', 'pair', 'date', 'game', 'gameid'], kind='stable')
    keys, cur, last, seen = [], None, None, set()
    for r in g.itertuples():
        same = cur is not None and (r.league, r.pair) == cur[:2]
        if same:
            h = (r.date - last.date).total_seconds() / 3600
            same = not (r.game in seen) and h <= (RESUME_H if r.game == last.game + 1 else GAP_H)
        if not same: cur, seen = (r.league, r.pair, r.date), set()
        if pd.notna(r.game): seen.add(r.game)
        keys.append(f'{cur[0]}|{cur[2]}|{cur[1]}'); last = r
    return pd.Series(keys, index=g.gameid.values).reindex(pd.unique(t.gameid))


def midnight(t):
    """Transitions d'une partie à la suivante (numéro + 1, ou moins de GAP_H heures) qui changent de date : (toutes, coupées par la clé)."""
    g = t.groupby('gameid').agg(league=('league', 'first'), date=('date', 'first'), game=('game', 'first'), pair=('tid', lambda x: '|'.join(sorted(set(map(str, x))))))
    g['match'] = series_key(t); g = g.sort_values(['league', 'pair', 'date', 'game'], kind='stable'); k = g.groupby(['league', 'pair'])
    h = k.date.diff().dt.total_seconds() / 3600; prev = k.date.shift()
    m = (h <= GAP_H) & (g.date.dt.date != prev.dt.date) & (g.game.isna() | (g.game > 1))
    return int(m.sum()), int((m & (g.match != k.match.shift())).sum()), g


if __name__ == '__main__':
    ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); sys.path.insert(0, os.path.join(ROOT, 'pipeline'))
    import build as B
    B.RAW = os.path.join(ROOT, 'data', 'raw')
    for y in (2023, 2024, 2025, 2026):
        _, t = B.load(y); n, cut, g = midnight(t); size = g.match.value_counts()
        print(f'{y} : {len(g)} parties, {len(size)} matchs, {n} transitions passent minuit, {cut} coupées ; plus long match {size.max()} parties ({int((size > 5).sum())} à plus de 5)')
        if y == 2026:
            nm = t.groupby('gameid').teamname.agg(set); x = g[(g.league == 'LCS') & [{'Disguised', 'Sentinels'} == nm[i] for i in g.index]]
            print(x[['date', 'game', 'match']].to_string())
