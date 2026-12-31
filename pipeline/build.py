"""Rift Scout - calcul des notes.

Entrée  : data/raw/<année>_LoL_esports_match_data_from_OraclesElixir.csv (Oracle's Elixir)
Sortie  : rift-scout/app/data.json (lu par build_page.py)

La note d'un joueur (1-100) = niveau de son équipe + écart individuel.
  1. Niveau des équipes : un modèle de victoire (Bradley-Terry) sur tous les matchs de la saison, avec un
     niveau de ligue de départ ; les tournois internationaux recalent les ligues entre elles.
  2. Pour chaque partie, les stats du joueur sont comparées à celles des joueurs du même poste
     (et corrigées du champion joué), regroupées en facettes (lane, teamfight, dégâts...).
  3. On retire ce qui s'explique par l'écart de niveau entre les deux équipes : il reste ce que le joueur
     fait en plus ou en moins de ce qu'on attend à son poste dans ce contexte.
  4. Note = niveau d'équipe + écart individuel, convertie sur une échelle 1-100 commune à toutes les ligues.
"""
import glob, hashlib, json, os, re, subprocess, sys, math
import numpy as np, pandas as pd
import unified

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = sys.argv[1] if len(sys.argv) > 1 else 'data/raw'
OUT = os.path.join(HERE, '..', 'app', 'data.json')
META = json.load(open(os.path.join(HERE, 'leagues.json'), encoding='utf-8'))
# Saisons de la page : 2025, 2026, puis toute année dont le fichier de matchs est dans RAW (la dernière sous réserve de season_ready).
SEASONS = [2025, 2026] + sorted(y for y in (int(m[1]) for m in (re.match(r'(\d{4})_LoL_esports_match_data_from_OraclesElixir\.csv$', os.path.basename(f))
                                                               for f in glob.glob(os.path.join(RAW, '*.csv'))) if m) if y > 2026)
# Une saison qui commence n'entre dans la page qu'avec assez de joueurs notés (MIN_GAMES parties ou plus), au total et en ligue
# majeure : avant, le calcul n'a presque rien à comparer (au 20 janvier 2026 : 260 parties, aucun joueur à 10 parties).
MIN_SEASON_PLAYERS, MIN_SEASON_MAJORS = 300, 100
LINES = os.path.join(HERE, 'proj_lines.json')   # droites « saison suivante » figées, voir projection_lines()

# ----------------------------------------------------------------------------- réglages
PTS_PER_LOGIT = 200      # écart de niveau moyen par joueur qui donne 73 % de victoire
SD_TEAM, SD_LEAGUE = 160.0, 90.0   # a priori : dispersion des équipes dans une ligue, incertitude sur le niveau des ligues
# LCK et LPL : l'écart entre le haut et le bas du classement y était sous-estimé (le haut gagnait contre le bas 3 à 4 points
# de plus qu'annoncé, sur des parties cachées au modèle). Une dispersion plus large y corrige l'essentiel, sans dégrader
# les autres ligues ni les tournois internationaux (validation croisée en 5 parts, saisons 2025 et 2026, novembre 2026).
SD_TEAM_BY_LEAGUE = {'LCK': 250.0, 'LPL': 250.0}
# Poids d'un match entre deux ligues dans le niveau des équipes. Testé à 2, 3 et 5 en novembre 2026 (validation croisée
# 2025-2026) : les prédictions se dégradent, y compris entre ligues. Laissé à 1, comme un match de ligue.
CROSS_WEIGHT = 1.0
# Poids de l'écart d'or de fin de partie dans le niveau des équipes (0 = résultat seul). À 0,5, il améliore la prédiction
# des parties cachées sur les deux saisons, surtout des matchs entre ligues majeures (banc tools/bench_team_levels.py).
# À 1 (décembre 2026, parties cachées par match, 2026, 2025 puis 2024) : -0,0011, -0,0014 et -0,0007 de log-loss sur l'ensemble, mais
# +0,0010, -0,0016 et +0,0005 entre ligues, rien sur les playoffs cachés, et sur les transferts -0,0001 [-0,0004 ; +0,0002] et
# -0,0002 [-0,0005 ; 0,0000] : gain ni net ni régulier là où la note est jugée, laissé à 0,5.
GOLD_WEIGHT = 0.5
WARMUP = 5               # premiers tours du calcul sur les seules victoires : l'or n'entre qu'une fois les niveaux à peu près placés
CG_MIN = 0.5             # borne basse du lien niveau -> or (milliers d'or par logit, 4 à 6 en pratique) : jamais nul ni négatif
MAX_ITER, STEP_MAX = 100, 1e-3   # plafond d'itérations ; au-delà de STEP_MAX au dernier tour, le calcul s'arrête en erreur
# Étalement des niveaux autour de leur moyenne, figé. Il était réglé à chaque calcul sur des parties cachées une par une : les
# autres parties du même Bo3 ou Bo5 aidaient à les prédire, et il sortait trop grand (1,05 à 1,09 en fin de saison, contre 1,00 à
# 1,04 en cachant des matchs entiers ; jusqu'à 1,49 en février 2026, médiane des ligues majeures vers 99). Figé à 1, il prédit
# mieux les 45 jours suivants aux 12 dates essayées (2024 à 2026). Un étalement réglé sur la suite de 2024 et 2025 (0,83, ou 0,75 à
# 0,90 selon la date) donne sur 2026 -0,0018 [-0,0040 ; +0,0003] et -0,0012 [-0,0034 ; +0,0010], moins bien en mars : pas retenu
# (python tools/bench_team_levels.py etalement).
SPREAD_K = 1.0
K_SHRINK = 12            # parties « fictives » au niveau moyen ajoutées à chaque joueur
SIGMA_IND = 85.0         # points : un écart-type d'écart individuel (remesuré avec l'écart d'or : 80 à 85, contre 100 avant)
SIGMA_FACET = 157.0      # points : un écart-type sur une facette (même rapport qu'avant avec SIGMA_IND)
MIN_GAMES = 10
# Période récente, version prudente : l'écart individuel est complété par 15 parties de saison (K_RECENT_IND), contre 5 pour une note
# d'événement (K_EVENT_IND). C'est toute la différence : le niveau de l'équipe y est aussi libre (SD_RECENT = SD_EVENT = 125).
# L'écart d'or y compte aussi, comme pour un événement : -0,0045, -0,0025 et -0,0035 de log-loss par rapport à 125 sans or
# (tools/check_event_levels.py, 2024 à 2026).
SD_RECENT, K_RECENT_IND = 125.0, 15
Z_OPP = 1.0              # note unifiée : part de la correction des statistiques de départ selon la force de l'adversaire (0 = aucune)
ROSTER_MIN_STARTERS = 3  # en dessous de 3 titulaires habituels sur 5 dans une coupe ou un tournoi, l'équipe est traitée à part
REMANIEE = '#remaniee'
# Ligues jouées en groupes de niveau (LPL, fin de saison LCK) : comparer les stats au sein de chaque groupe plutôt qu'à
# toute la ligue. Testé en novembre 2026 et laissé désactivé : comparés à toute la ligue, les groupes faibles n'ont pas
# de stats gonflées de façon régulière (tantôt au-dessus, tantôt en dessous), et l'activer remonte leurs joueurs de 0,2.
GROUP_CONTEXT = False
SCALE_A, SCALE_B = 63.573108970895674, 0.03504312067197828   # note = A + B × points (voir la ligne « échelle fixe » affichée par le calcul)
QUALIF_GAP_DAYS = 21     # jours sans match au-delà desquels un tournoi est coupé en « qualifications » puis tournoi
# Niveau d'équipe sur un événement ou une période : victoire et écart d'or à demi-poids (GOLD_WEIGHT), ramené vers la saison.
# tools/check_event_levels.py (niveaux estimés sur la moitié des matchs, l'autre moitié prédite), écart à l'ancien réglage (250, sans
# or), 2024, 2025 puis 2026 : 125 et or -0,0279, -0,0245 et -0,0296 ; 75 et or -0,0306, -0,0276 et -0,0331. 75 prédit un peu mieux,
# mais une note d'événement raconte aussi ce tournoi-là : 125 garde l'essentiel du gain et plus de réaction.
SD_EVENT = 125.0         # points : à quel point le niveau d'une équipe peut s'écarter de sa saison sur un événement
K_EVENT_IND = 5          # parties de saison ajoutées à l'écart individuel d'un événement
GAP_SAT = 250.0          # points : au-delà, un écart de niveau plus grand ne change presque plus les stats attendues
SLOPE_K = 1500           # parties : poids du niveau supérieur quand on estime le lien stats / écart de niveau d'une compétition
MIN_EVENT = 3
ROLE = {'top': 'Top', 'jng': 'Jungle', 'mid': 'Mid', 'bot': 'ADC', 'sup': 'Support'}
ROLES = ['Top', 'Jungle', 'Mid', 'ADC', 'Support']

# facette -> {stat: poids}; les stats sont des z-scores par poste (signe déjà orienté : plus = mieux)
FACETS = {
    'lane':   {'golddiffat15': .40, 'xpdiffat15': .30, 'csdiffat15': .20, 'golddiffat10': .10},
    'early':  {'ka15': .40, 'nd15': .25, 'fbp': .15, 'plates_diff': .10, 'p15': .10},
    'fight':  {'kp': .30, 'lkda': .30, 'ka_late': .20, 'nd_late': .20},
    'carry':  {'dpm': .40, 'damageshare': .30, 'dmg_per_gold': .15, 'kshare': .15},
    'eco':    {'cspm': .45, 'earned gpm': .40, 'earnedgoldshare': .15},
    'vision': {'vspm': .50, 'wcpm': .25, 'cwpm': .15, 'wpm': .10},
    # nwd_pm (morts inutiles) et obj_part (présence sur les objectifs de l'équipe) viennent des chronologies Leaguepedia.
    # Quand une partie n'en a pas (LPL, saisons non téléchargées), la facette se calcule sur les autres stats, avec
    # exactement les proportions d'avant.
    'safe':   {'nwd_pm': .50, 'nd_pm': .25, 'nd_share': .25},
    'obj':    {'obj_part': .50, 'drag_share': .15, 'grubs_diff': .10, 'firstdragon': .05, 'firstherald': .05, 'baron_share': .15},
}
FACET_ROLE = {  # variantes par poste
    'Support': {'lane': {'duo_gd15': .50, 'xpdiffat15': .30, 'golddiffat15': .20},
                'carry': {'dpm': .6, 'damageshare': .4},
                'eco': {'earned gpm': 1.0}},
    'ADC': {'lane': {'golddiffat15': .35, 'xpdiffat15': .20, 'csdiffat15': .20, 'duo_gd15': .25}},
    'Jungle': {'lane': {'golddiffat15': .40, 'xpdiffat15': .35, 'csdiffat15': .25},
               'early': {'ka15': .40, 'nd15': .15, 'fbp': .20, 'grubs_diff': .15, 'firstdragon': .10}},
}
# poids des facettes dans la note générale, par poste
WEIGHTS = {
    'Top':     {'lane': .28, 'early': .07, 'fight': .21, 'carry': .16, 'eco': .12, 'vision': .03, 'safe': .13, 'obj': 0},
    'Jungle':  {'lane': .10, 'early': .20, 'fight': .24, 'carry': .10, 'eco': .07, 'vision': .09, 'safe': .08, 'obj': .12},
    'Mid':     {'lane': .24, 'early': .08, 'fight': .23, 'carry': .20, 'eco': .11, 'vision': .03, 'safe': .11, 'obj': 0},
    'ADC':     {'lane': .18, 'early': .05, 'fight': .23, 'carry': .27, 'eco': .13, 'vision': .02, 'safe': .12, 'obj': 0},
    'Support': {'lane': .17, 'early': .14, 'fight': .28, 'carry': .02, 'eco': 0, 'vision': .22, 'safe': .12, 'obj': .05},
}
# Novembre 2026 : dégâts (carry) et vision ×2, survie (safe) ×0,5, puis poids ramenés à 1. Jugé sur les transferts
# (notes d'une saison, matchs de la saison suivante des effectifs remaniés, 2024 -> 2025 et 2025 -> 2026) : prédiction
# meilleure sur les deux paires, là où des poids appris librement changeaient d'une saison à l'autre. Revérifié avec
# tools/bench_transfers.py (saison 2024 avec ses propres niveaux de ligue) : les poids d'origine font +0,0015 et +0,0009
# de log-loss. Les poids d'origine, choisis à la main, sont gardés ci-dessus pour mémoire.
WEIGHTS_HAND = {r: dict(w) for r, w in WEIGHTS.items()}
_ADJ = {'carry': 2.0, 'vision': 2.0, 'safe': 0.5}
WEIGHTS = {r: {f: v * _ADJ.get(f, 1.0) for f, v in w.items()} for r, w in WEIGHTS_HAND.items()}
WEIGHTS = {r: {f: round(v / sum(w.values()), 4) for f, v in w.items()} for r, w in WEIGHTS.items()}
# Kills gratuits (chronologies : kill ou assistance que l'équipe adverse ne rend pas dans la foulée, part de ses kills et
# assistances), idée reprise de PandaSkill. Poids dans « Teamfight » ; 0 = non utilisé. Jugé sur les transferts (novembre
# 2026, chronologies 2025 seulement, donc la seule paire 2025 -> 2026) : poids 0,5 -0,00014 [-0,00038 ; +0,00008], poids 1
# -0,00021 [-0,00056 ; +0,00012] : rien de mesurable, laissé à 0.
FREE_KILL_W = 0.0
# Bruit de mesure de la note Rift Scout : NOISE_C_RS / racine(parties), en points (tools/check_margins.py : saison refaite
# sur deux moitiés de matchs, niveaux de départ de la saison précédente, C = 433 en 2025 et 429 en 2026, décembre 2026 ; le C
# d'une saison laisse 69 % des joueurs de l'autre à moins d'une marge, pour 68 % attendus, 94 % et 95 % dans 1,96). Sert au tri prudent du classement (note moins une marge).
NOISE_C_RS = 431.0
# Décalage de la droite « montée » (note attendue en ligue majeure d'un joueur qui monte, onglets Transferts et Cracks), en
# points. Les équipes avec des joueurs montés finissent un peu sous leur niveau attendu (−0,4 point, −1,9 en LEC avec deux
# montés) ; à −1 le power ranking attendu reste aussi bien rangé (tools/bench_rosters.py, corrélation de rang 0,746 contre
# 0,746, erreur 2,791 contre 2,799), au-delà il range moins bien. Revu en décembre 2026 : 0, -1 et -2 dans le bruit, inchangé. Choisi à −1 sur demande (avis général : GIANTX trop haut).
LOW_SHIFT = -1.0
# Poids de la saison d'avant dans la note attendue d'un joueur déjà en ligue majeure dont la saison d'avant (15 parties ou
# plus) s'est aussi jouée en ligue majeure : valeur de la droite + poids × (note d'avant − note). Sans constante : les
# joueurs établis ne sont pas relevés en bloc, les écarts sont redistribués. Une saison d'avant jouée en ligue inférieure ne
# compte pas (trop dur à juger). Par calcul de la note (tools/bench_next_modes.py, novembre 2026, poids réglé sur l'autre
# paire de saisons ; erreur par joueur en points, 2024 -> 2025 puis 2025 -> 2026) : Rift Scout 4,91 -> 4,87 et 5,49 -> 5,15,
# Mixte 4,92 -> 4,91 et 4,85 -> 4,57 ; power ranking attendu à peu près inchangé (corrélation de rang 0,784 -> 0,775 et
# 0,757 -> 0,754, erreur 2,96 -> 2,95 et 2,91 -> 2,90). Unifiée : 5,11 -> 5,19 (moins bien) et 5,27 -> 5,01, power ranking
# 0,738 -> 0,744 et 2,90 -> 2,90 ; appliqué aussi, sur demande (22 novembre 2026), malgré la paire 2024 -> 2025.
# Poids retenu : celui des deux paires réunies (0,245, 0,226 et 0,240 ; réglé sur une seule paire, de 0,09 à 0,43). Remesuré en
# décembre 2026 (étalement figé, statistiques corrigées de l'adversaire) : 0,216, 0,198 et 0,218, dans ce même intervalle, inchangé.
PREV_WEIGHT = {'note': 0.25, 'nm': 0.23, 'nu': 0.24}
# Chances de victoire d'après la moyenne des notes de saison des cinq joueurs, par calcul de la note : log-odds par point de note
# (WIN_NOTE) et par point avant conversion en note (WIN_PTS, x 200 : 0,76, 0,76 et 0,81, contre 1 pour le niveau d'une équipe
# établie : les notes d'une saison annoncent moins bien la suivante). Réglées sur les parties de ligue majeure du test des
# transferts, paires 2024 -> 2025 et 2025 -> 2026 réunies (tools/bench_next_modes.py, décembre 2026 ; de 0,092 à 0,130 selon la
# paire). En ligue inférieure la pente mesurée est la même au bruit près (0,106, 0,104 et 0,105) : c'est la droite « montée » qui
# change le point de note attendue. Pente par point de note attendue = WIN_NOTE / pente de la droite, vérifié sur les deux
# niveaux de ligue (0,180 prévu pour 0,189 mesuré et 0,110 pour 0,112 en majeure, 0,138 pour 0,140 et 0,229 pour 0,223 dessous).
WIN_NOTE = {'note': 0.110, 'nm': 0.111, 'nu': 0.116}
WIN_PTS = {'note': 0.003808, 'nm': 0.003821, 'nu': 0.004038}
if FREE_KILL_W: FACETS['fight'] = {**FACETS['fight'], 'free_kr': FREE_KILL_W}
TL_STATS = {'nwd_pm', 'obj_part', 'free_kr'}
CHAMP_ADJ = ['nwd_pm', 'obj_part', 'free_kr', 'dpm', 'damageshare', 'dmg_per_gold', 'kshare', 'cspm', 'earned gpm', 'earnedgoldshare', 'vspm', 'wcpm', 'cwpm', 'wpm',
             'golddiffat15', 'xpdiffat15', 'csdiffat15', 'golddiffat10', 'duo_gd15', 'kp', 'lkda', 'nd_pm', 'nd_share', 'ka15', 'nd15',
             'ka_late', 'nd_late', 'p15', 'fbp']
STYLE = ['earnedgoldshare', 'damageshare', 'kshare', 'ka15', 'p15', 'dth_pm', 'dtshare', 'vspm', 'cspm', 'champ_carry', 'champ_tank',
         'jg_prox', 'roam', 'jg_top', 'jg_mid', 'jg_bot']      # chronologies : temps près de son jungler, support loin de son ADC, lanes visitées par le jungler
PRETTY = {'WLDs': 'Worlds', 'FST': 'First Stand', 'EM': 'EMEA Masters', 'LCKC': 'LCK Challengers', 'LAS': 'LCK Academy Series',
          'AM': 'Asia Masters', 'DCup': 'Demacia Cup', 'NL': 'Nexus League', 'PRM': 'Prime League', 'AL': 'Arabian League',
          'CD': 'Circuito Desafiante', 'HM': 'Hitpoint Masters', 'HC': 'Hitpoint Challengers', 'RL': 'Rift Legends',
          'ROL': 'Road of Legends', 'LTA': 'LTA Championship', 'DCGI': 'Demacia Cup Global Invitational',
          'WSCI': 'World Star Challengers Invitational', 'HW': 'Hitpoint Winter',
          'PRM2': 'Prime League, 2e division', 'BAS': 'Benelux Ascend Series', 'AL2': 'Arabian League, 2e division', 'IEL': 'Icelandic Esports League', 'NXT': 'Nexus Tour'}
TIER_NAMES = ['Ligue majeure', 'Deuxième niveau', 'Troisième niveau']


def tier_of(lg):
    if lg in META['major']: return 0
    if lg in META['tier3']: return 2
    return 1


def ranked(x):
    """Effectifs par valeur, du plus au moins fréquent ; à égalité, ordre alphabétique (value_counts ne garantit rien)."""
    return x.value_counts().sort_index(kind='stable').sort_values(ascending=False, kind='stable')


# ----------------------------------------------------------------------------- chargement
NEIGHBOR = {'PRM2': {'PRM'}, 'NXT': {'NL', 'LFL'}, 'AL2': {'AL'}, 'BAS': {'PRM', 'LFL', 'NL'}, 'IEL': set()}   # ligues voisines (voir add_lp_games)


def add_lp_games(d, year):
    """Parties que seul Leaguepedia a (pipeline/lp_games_<année>.csv.gz, voir fetch_lp_games.py) : petites ligues de clubs,
    et parties trop récentes pour Oracle's Elixir. Une partie présente des deux côtés garde la version d'Oracle's Elixir.
    Joueurs et équipes sont reliés aux identifiants d'Oracle's Elixir par leur nom (même pseudo et même poste, nom unique) ;
    sinon ils gardent un identifiant « lp: »."""
    path = os.path.join(HERE, f'lp_games_{year}.csv.gz')
    if not os.path.exists(path): return d
    L = pd.read_csv(path, low_memory=False)
    L = L[~L.gameid.isin(set(d.gameid))]
    if not len(L): return d
    # Parties récentes d'une ligue qu'Oracle's Elixir couvre : même segment et même indicateur de playoffs que ses dernières parties
    # dans cette ligue, pour qu'elles rejoignent le même événement (la finale des Worlds dans « Worlds », pas « Worlds Main Event »).
    last = d.sort_values(['date', 'gameid'], kind='stable').groupby('league')[['split', 'playoffs']].last()
    known = L.league.isin(last.index)
    L.loc[known, 'split'] = L.loc[known, 'league'].map(last.split)
    L.loc[known, 'playoffs'] = L.loc[known, 'league'].map(last.playoffs)
    # or gagné (hors or de départ et revenu passif), même définition qu'Oracle's Elixir : 500 + 122,42 par minute après 1 min 50
    mins = L.gamelength / 60
    L['earnedgold'] = (L.totalgold - 500 - (122.42 * (mins - 110 / 60)).clip(lower=0)).clip(lower=0)
    L['earned gpm'] = L.earnedgold / mins
    pl_ = L.position != 'team'
    L.loc[pl_, 'earnedgoldshare'] = L[pl_].earnedgold / L[pl_].groupby(['gameid', 'side']).earnedgold.transform('sum')
    low = lambda s: s.astype(str).str.lower().str.strip()
    # Leaguepedia précise parfois le nom d'une équipe (« Crystal Rose (French Team) ») : retiré, pour l'affichage et pour la
    # relier à la même équipe chez Oracle's Elixir ou dans une autre ligue
    L['teamname'] = L.teamname.str.replace(r'\s*\((?:\d{4} )?[^()]* Team\)$', '', regex=True)
    L['teamid'] = np.where(L.teamid.astype(str).str.startswith('lp:'), 'lp:' + L.teamname.astype(str), L.teamid)
    tm = d[d.position == 'team'].assign(k=low(d.teamname)).groupby(['k', 'teamid']).gameid.nunique().reset_index().sort_values(['gameid', 'teamid'], kind='stable').drop_duplicates('k', keep='last')
    L['teamid'] = low(L.teamname).map(dict(zip(tm.k, tm.teamid))).fillna(L.teamid)
    # Joueurs : même pseudo et même poste, pseudo unique chez Oracle's Elixir. Pour une ligue que seul Leaguepedia couvre, il faut
    # en plus que le joueur d'Oracle's Elixir soit passé par une ligue voisine (NEIGHBOR) : sinon deux homonymes de pays
    # différents seraient réunis (« Tent » de LJL et « Tent » du Benelux). Un joueur non relié reste propre à sa ligue.
    pl = d[d.position != 'team'].dropna(subset=['playerid']).assign(k=low(d.playername))
    one = pl.groupby(['k', 'position']).playerid.agg(lambda x: x.iloc[0] if x.nunique() == 1 else None).dropna()
    lgs = pl.groupby('playerid').league.agg(set)
    # Seul autre rapprochement sûr : même équipe, même poste, même pseudo, même saison. Une équipe qu'Oracle's Elixir connaît
    # sans identifiant (« NEO ZEPHYR » en Nexus League 2025, « FUSE » en Road of Legends 2026) garde ici un identifiant « lp: » ;
    # si au moins 3 de ses joueurs ont le même pseudo au même poste dans l'équipe de même nom, c'est la même équipe, et ces
    # joueurs-là sont les mêmes (7 joueurs en 2025-2026). Tout autre pseudo partagé (environ 130 couples pseudo-poste en 2026,
    # dont de vrais homonymes : « Fisher » en LCK et en Prime League 2) reste séparé : rien ne prouve que c'est la même personne.
    noid = pl[pl.teamid.isna()].assign(tk=low(pl.teamname)).groupby(['tk', 'k', 'position']).playerid.agg(lambda x: x.iloc[0] if x.nunique() == 1 else None).dropna()
    lpt = L[pl_ & L.teamid.astype(str).str.startswith('lp:')]
    same = {key: noid[key] for key in sorted(set(zip(low(lpt.teamname), low(lpt.playername), lpt.position))) if key in noid.index}
    n_same = pd.Series([key[0] for key in same], dtype=object).value_counts()
    same = {key: v for key, v in same.items() if n_same[key[0]] >= 3}
    stk = {key[0] for key in same}
    names = {k: v for k, v in zip(low(d.teamname), d.teamname) if k in stk}   # nom exact chez Oracle's Elixir = identifiant de l'équipe (load)

    def link(name, pos, lg, pid, team):
        if (team, name, pos) in same: return same[(team, name, pos)]
        o = one.get((name, pos))
        if o is None: return f'{pid}@{lg}'
        if lg in NEIGHBOR and not (lgs.get(o, set()) & NEIGHBOR[lg]): return f'{pid}@{lg}'
        return o
    L['playerid'] = [link(n, po, lg, pid, tm_) for n, po, lg, pid, tm_ in zip(low(L.playername), L.position, L.league, L.playerid, low(L.teamname))]
    L.loc[L.position == 'team', 'playerid'] = np.nan
    if same:
        m = L.teamid.astype(str).str.startswith('lp:') & low(L.teamname).isin(names); L.loc[m, 'teamid'] = low(L.teamname)[m].map(names)
        print(f'{year} : joueurs reliés par leur équipe (même nom, même poste, même pseudo)', sorted({k[1] for k in same}))
    print(f'{year} : {L.gameid.nunique()} parties ajoutées depuis Leaguepedia', L.drop_duplicates('gameid').league.value_counts().to_dict())
    return pd.concat([d, L[[c for c in L.columns if c in d.columns]]], ignore_index=True)


def load(year):
    f = os.path.join(RAW, f'{year}_LoL_esports_match_data_from_OraclesElixir.csv')
    d = pd.read_csv(f, low_memory=False)
    d = add_lp_games(d, year)
    d['league'] = d['league'].map(lambda x: META['canon'].get(x, x))
    d['date'] = pd.to_datetime(d['date'], errors='coerce')
    d = d.drop_duplicates(['gameid', 'participantid']).dropna(subset=['result', 'date'])
    d = d.sort_values(['date', 'gameid', 'participantid'], kind='stable').reset_index(drop=True)   # ordre des lignes du fichier sans effet sur les notes
    d['tid'] = d.teamid.fillna(d.teamname)
    # Une même équipe enregistrée sous deux identifiants (même nom, même ligue) : on garde le plus fréquent.
    tn = d[d.position == 'team'].groupby(['teamname', 'league', 'tid']).gameid.nunique().reset_index()
    canon = {}
    for (name, lg), q in tn.groupby(['teamname', 'league']):
        if len(q) > 1:
            keep = q.sort_values(['gameid', 'tid'], kind='stable').tid.iloc[-1]
            for x in q.tid:
                if x != keep: canon[x] = keep
    if canon: d['tid'] = d.tid.replace(canon)
    d = d.dropna(subset=['tid'])
    ok = d[d.position == 'team'].groupby('gameid').tid.nunique()
    d = d[d.gameid.isin(ok[ok == 2].index)]
    t = d[d.position == 'team'].copy()
    p = d[d.position != 'team'].copy()
    p['pid'] = p.playerid.fillna(('name:' + p.playername).where(p.playername.notna()))
    p = p.dropna(subset=['pid'])
    # Un même joueur enregistré sous deux identifiants (même pseudo, même équipe, même poste) : on les réunit.
    key = p.assign(low=p.playername.str.lower()).groupby(['low', 'tid', 'position']).pid
    multi = key.nunique(); canon = {}
    for (low, tid, pos) in multi[multi > 1].index:
        ids = p[(p.playername.str.lower() == low) & (p.tid == tid) & (p.position == pos)].pid.pipe(ranked)
        for other in ids.index[1:]: canon[other] = ids.index[0]
    if canon: p['pid'] = p.pid.replace(canon)
    p['role'] = p.position.map(ROLE)
    # mesures tirées des chronologies Leaguepedia, quand elles existent pour cette saison (même partie, même joueur)
    tl_path = os.path.join(HERE, f'lp_timeline_{year}.csv.gz')
    tl_cols = ['worthless', 'obj_ka', 'team_obj', 'ka', 'free_ka', 'jg_prox', 'ejg_prox', 'jg_top', 'jg_mid', 'jg_bot', 'roam', 'gank_d15']
    if os.path.exists(tl_path):
        tl = pd.read_csv(tl_path, usecols=['gameid', 'pid', 'jg_ok'] + tl_cols).rename(columns={'pid': 'participantid'}).drop_duplicates(['gameid', 'participantid'])
        # rares parties où le jungler n'est pas à sa place habituelle dans le fichier : les mesures de position n'y sont pas fiables
        tl.loc[tl.jg_ok == 0, ['jg_prox', 'ejg_prox', 'jg_top', 'jg_mid', 'jg_bot', 'roam', 'gank_d15']] = np.nan
        tl = tl.drop(columns='jg_ok').rename(columns={'ka': 'tl_ka'})
        p = p.merge(tl, on=['gameid', 'participantid'], how='left')
    else:
        for c in tl_cols: p[c] = np.nan
        p = p.rename(columns={'ka': 'tl_ka'})
    return p, t


def team_levels(t, cups, prior):
    """Niveau des équipes : _levels_core, avec un étalement fixe SPREAD_K autour de la moyenne (voir en tête de fichier)."""
    R, home, lvl, side, cov = _levels_core(t, cups, prior)
    if SPREAD_K == 1.0: return R, home, lvl, side, cov
    m0 = R.mean()
    return m0 + SPREAD_K * (R - m0), home, {l: m0 + SPREAD_K * (v - m0) for l, v in lvl.items()}, side, cov * SPREAD_K ** 2


def detect_cups(t, min_teams=3, share=0.5):
    """Compétitions où la plupart des équipes jouent surtout ailleurs (Worlds, MSI, coupes...)."""
    g = t.groupby(['tid', 'league']).gameid.nunique().reset_index()
    home = g.sort_values(['gameid', 'league'], kind='stable').groupby('tid').league.last()
    q = t.drop_duplicates(['tid', 'league']).copy()
    q['foreign'] = q.tid.map(home) != q.league
    s = q.groupby('league').agg(n=('tid', 'size'), f=('foreign', 'mean'))
    return set(s[(s.n >= min_teams) & (s.f >= share)].index) | set(META['intl'])


# ----------------------------------------------------------------------------- niveau des équipes
def gold_link(eta, gd):
    """Écart d'or attendu par unité d'écart de niveau (logit), et sa dispersion autour de cette attente. None quand le lien n'est pas
    mesurable (unified.gold_link) : le calcul se fait alors sur les seules victoires."""
    return unified.gold_link(eta, gd, CG_MIN)


def _levels_core(t, cups, prior):
    dom = t[~t.league.isin(cups)]
    home = dom.groupby(['tid', 'league']).gameid.nunique().reset_index().sort_values(['gameid', 'league'], kind='stable').groupby('tid').league.last()
    teams = sorted(t.tid.unique())
    home = home.reindex(teams)
    # une équipe remaniée est rattachée à la ligue de l'équipe dont elle porte le nom
    home = pd.Series([home.get(x.replace(REMANIEE, '')) if (x.endswith(REMANIEE) and not isinstance(home[x], str)) else home[x] for x in teams], index=teams)
    fallback = np.mean([v for k, v in prior.items() if tier_of(k) == 1])
    lg_list = sorted(set(home.dropna()))
    pri = np.array([prior.get(home[x], fallback) if isinstance(home[x], str) else fallback for x in teams])
    ti = {x: i for i, x in enumerate(teams)}; li = {x: i for i, x in enumerate(lg_list)}
    b = t[t.side == 'Blue'].set_index('gameid'); r = t[t.side == 'Red'].set_index('gameid').reindex(b.index)
    nT, nL = len(teams), len(lg_list); n = len(b)
    X = np.zeros((n, nT + nL + 1))
    rows = np.arange(n)
    for side, sgn in ((b, 1.0), (r, -1.0)):
        idx = side.tid.map(ti).values
        np.add.at(X, (rows, idx), sgn)
        hl = side.tid.map(home).map(li)
        m = hl.notna().values
        np.add.at(X, (rows[m], nT + hl[m].astype(int).values), sgn)
    X[:, -1] = PTS_PER_LOGIT
    X /= PTS_PER_LOGIT
    off = (pri[b.tid.map(ti).values] - pri[r.tid.map(ti).values]) / PTS_PER_LOGIT
    y = b.result.values.astype(float)
    hb, hr = b.tid.map(home), r.tid.map(home)
    gw = np.where(hb.notna().values & hr.notna().values & (hb.values != hr.values), CROSS_WEIGHT, 1.0)   # poids des matchs entre ligues
    # dispersion attendue des équipes autour du niveau de leur ligue : plus large en LCK et en LPL (voir SD_TEAM_BY_LEAGUE)
    sd_t = np.array([SD_TEAM_BY_LEAGUE.get(home[x], SD_TEAM) if isinstance(home[x], str) else SD_TEAM for x in teams])
    pen = np.r_[1 / sd_t ** 2, np.full(nL, 1 / SD_LEAGUE ** 2), 0.0]
    # Écart d'or en fin de partie (en milliers, borné) : une victoire écrasante en dit plus qu'une victoire arrachée.
    # Il entre comme une seconde observation de chaque partie, à côté du résultat, avec le poids GOLD_WEIGHT.
    gd = ((b.totalgold.values - r.totalgold.values) / 1000.0).clip(-25, 25) if GOLD_WEIGHT else None
    okg = ~np.isnan(gd) if gd is not None else None
    if gd is not None and okg.sum() < unified.GOLD_MIN_N: gd = None   # trop peu de parties avec l'or
    beta = np.zeros(X.shape[1])
    for it in range(MAX_ITER):
        gold = gd is not None and it >= WARMUP
        eta = off + X @ beta; mu = 1 / (1 + np.exp(-eta)); w = gw * mu * (1 - mu)
        H = X.T @ (X * w[:, None]) + np.diag(pen); gr = X.T @ (gw * (y - mu)) - pen * beta
        if gold:        # lien entre écart de niveau et écart d'or, réestimé à chaque tour
            link = gold_link(eta[okg], gd[okg])
            if link:
                cg, sg = link; lam = GOLD_WEIGHT * cg ** 2 / sg ** 2
                Xg = X[okg]; H += lam * Xg.T @ Xg; gr += lam * Xg.T @ (gd[okg] / cg - (off[okg] + Xg @ beta))
        step = np.linalg.solve(H, gr); beta += step
        if np.abs(step).max() < 1e-6 and (gold or gd is None): break
    if not np.abs(step).max() <= STEP_MAX:
        raise RuntimeError(f"niveau des équipes : pas de convergence après {it + 1} tours (dernier pas {np.abs(step).max():.3g} points)")
    # incertitude sur le niveau des équipes : covariances entre équipes (points²), écart propre + niveau de la ligue. La marge d'une
    # équipe est la racine de sa variance : plus large pour une équipe qui a peu joué, ou jamais contre une autre ligue (son niveau
    # dépend alors entièrement de celui, incertain, de sa ligue). Les covariances servent au niveau moyen d'un joueur transféré.
    G = np.zeros((nT, nT + nL + 1)); G[np.arange(nT), np.arange(nT)] = 1.0
    for x, i in ti.items():
        if isinstance(home[x], str): G[i, nT + li[home[x]]] = 1.0
    cov = pd.DataFrame(G @ np.linalg.inv(H) @ G.T, index=teams, columns=teams)
    R = pri + beta[:nT]
    for x, i in ti.items():
        if isinstance(home[x], str): R[i] += beta[nT + li[home[x]]]
    lvl = {l: float(prior.get(l, fallback) + beta[nT + i]) for l, i in li.items()}
    return pd.Series(R, index=teams), home, lvl, float(beta[-1]), cov


# ----------------------------------------------------------------------------- stats par partie
def features(p, t):
    p = p.copy()
    mins = p.gamelength / 60
    late = (mins - 15).clip(lower=5)
    p['kp'] = (p.kills + p.assists) / p.teamkills.replace(0, np.nan)
    p['lkda'] = np.log((p.kills + p.assists + 1) / (p.deaths + 1))
    p['dth_pm'] = p.deaths / mins
    p['nd_pm'] = -p['dth_pm']
    p['nd_share'] = -(p.deaths / p.teamdeaths.replace(0, np.nan))
    p['kshare'] = p.kills / p.teamkills.replace(0, np.nan)
    p['ka15'] = p.killsat15 + p.assistsat15
    p['nd15'] = -p.deathsat15
    p['nwd_pm'] = -p.worthless / mins                       # NaN sans chronologie
    p['obj_part'] = (p.obj_ka / p.team_obj.replace(0, np.nan))
    p['free_kr'] = p.free_ka / p.tl_ka.where(p.tl_ka >= 3)          # NaN sans chronologie ou avec moins de 3 kills et assistances
    p['fbp'] = ((p.firstbloodkill.fillna(0) + p.firstbloodassist.fillna(0)) > 0).astype(float).where(p.firstbloodkill.notna())
    p['ka_late'] = (p.kills + p.assists - p.ka15) / late
    p['nd_late'] = -(p.deaths - p.deathsat15) / late
    p['dmg_per_gold'] = p.damagetochampions / p.earnedgold.replace(0, np.nan)
    p['cwpm'] = p.controlwardsbought / mins
    key = ['gameid', 'tid']
    g = p.groupby(key)
    p['dtshare'] = p.damagetakenperminute / g.damagetakenperminute.transform('sum').replace(0, np.nan)
    tk15 = g.killsat15.transform('sum')
    p['teamk15'] = tk15
    p['p15'] = (p.ka15 / tk15.replace(0, np.nan)).where(tk15 >= 2)
    duo = p[p.role.isin(['ADC', 'Support'])].groupby(key).golddiffat15.sum(min_count=2).rename('duo_gd15')
    p = p.merge(duo, left_on=key, right_index=True, how='left')
    tt = t.set_index(key)
    tm = pd.DataFrame({
        'drag_share': (tt.dragons / (tt.dragons + tt.opp_dragons).replace(0, np.nan)),
        'baron_share': (tt.barons / (tt.barons + tt.opp_barons).replace(0, np.nan)).fillna(.5).where(tt.barons.notna()),
        'grubs_diff': tt.void_grubs - tt.opp_void_grubs,
        'firstdragon': tt.firstdragon, 'firstherald': tt.firstherald,
        'plates_diff': tt.turretplates - tt.opp_turretplates,
        'team_gd15': tt.golddiffat15,
    })
    p = p.drop(columns=[c for c in tm.columns if c in p.columns]).merge(tm, left_on=key, right_index=True, how='left')
    return p


def zscores(p):
    """z-score par poste de chaque stat, après correction du champion joué."""
    stats = sorted({s for f in FACETS.values() for s in f} | {s for r in FACET_ROLE.values() for f in r.values() for s in f})
    Z = pd.DataFrame(index=p.index, columns=stats, dtype=float)
    for ro, q in p.groupby('role'):
        for s in stats:
            x = q[s].astype(float)
            if s in CHAMP_ADJ:
                cm = x.groupby(q.champion).agg(['mean', 'count'])
                dev = (cm['mean'] - x.mean()) * cm['count'] / (cm['count'] + 20)
                x = x - q.champion.map(dev).fillna(0)
            # comparé aux joueurs du même poste dans la même compétition (chaque ligue a son rythme : plus de
            # combats en LPL, plus de vision en LCK) ; le niveau de la ligue est compté à part, dans le niveau d'équipe
            lm = x.groupby(q.ctx).agg(['mean', 'count'])
            x = x - q.ctx.map((lm['mean'] - x.mean()) * lm['count'] / (lm['count'] + 30)).fillna(0)
            sd = x.std()
            Z.loc[q.index, s] = ((x - x.mean()) / sd).clip(-3, 3) if sd and sd > 0 else np.nan
    F = pd.DataFrame(index=p.index, columns=list(FACETS), dtype=float)
    for ro, q in p.groupby('role'):
        for f, base in FACETS.items():
            w = FACET_ROLE.get(ro, {}).get(f, base)
            num = sum(Z.loc[q.index, s].fillna(0) * wt for s, wt in w.items())
            den = sum(Z.loc[q.index, s].notna() * wt for s, wt in w.items())
            # il faut au moins la moitié (en poids) des stats de base ; celles des chronologies sont un plus, jamais une condition
            base = {s: wt for s, wt in w.items() if s not in TL_STATS}
            den_b = sum(Z.loc[q.index, s].notna() * wt for s, wt in base.items())
            v = (num / den).where(den_b >= 0.5 * sum(base.values()))
            F.loc[q.index, f] = (v - v.mean()) / v.std()
    return F


def champ_index(p):
    """profil moyen de chaque champion à un poste (indépendant du joueur) : part des dégâts, dégâts subis."""
    out = {}
    for ro, q in p.groupby('role'):
        for col, name in (('damageshare', 'champ_carry'), ('dtshare', 'champ_tank')):
            x = q[col]; cm = x.groupby(q.champion).agg(['mean', 'count'])
            v = x.mean() + (cm['mean'] - x.mean()) * cm['count'] / (cm['count'] + 10)
            out[(ro, name)] = v
    return out


def to_note(pts, a, b):
    """linéaire, puis tassé en douceur au-dessus de 88 pour que 99 reste hors d'atteinte."""
    x = a + b * pts
    if x > 88: x = 88 + 11 * math.tanh((x - 88) / 11)
    return float(np.clip(x, 1, 99))


def half_margin(pts, se, a, b):
    """Marge d'un niveau d'équipe en points de note : demi-écart entre les notes à une marge au-dessus et en dessous, donc tassée
    comme la note au-dessus de 88."""
    return float('nan') if pd.isna(pts) or pd.isna(se) else (to_note(pts + se, a, b) - to_note(pts - se, a, b)) / 2


# ----------------------------------------------------------------------------- une saison
def season(year, prior):
    p, t = load(year)
    cups = detect_cups(t)
    # Équipes remaniées. Dans les coupes et les tournois, une équipe de ligue aligne parfois surtout des remplaçants
    # (KeSPA Cup 2026 : T1 avec un tiers de ses titulaires, Dplus Kia avec aucun ; Demacia Cup 2025 : la plupart des
    # équipes chinoises sans titulaire). Battre ces effectifs ne vaut pas battre l'équipe titulaire : quand une équipe
    # aligne au plus ROSTER_MIN_STARTERS - 1 de ses 5 titulaires habituels, elle est traitée comme une équipe à part
    # (identifiant suffixé par REMANIEE), avec son propre niveau, rattachée à la même ligue.
    dom_ = p[~p.league.isin(cups)]
    st_ = dom_.groupby(['tid', 'pid']).gameid.nunique().reset_index().sort_values(['gameid', 'pid'], ascending=[False, True], kind='stable')
    st_ = st_[st_.groupby('tid').gameid.transform('max') >= 10].groupby('tid').head(5).groupby('tid').pid.agg(set)
    p['_st'] = [pid in st_.get(tid, ()) for pid, tid in zip(p.pid, p.tid)]
    n_st = p.groupby(['gameid', 'tid'])._st.transform('sum')
    rem = p.league.isin(cups) & p.tid.isin(st_.index) & (n_st < ROSTER_MIN_STARTERS)
    rem_keys = set(zip(p.loc[rem, 'gameid'], p.loc[rem, 'tid']))
    p.loc[rem, 'tid'] = p.loc[rem, 'tid'] + REMANIEE
    tm_ = [(g, x) in rem_keys for g, x in zip(t.gameid, t.tid)]
    t.loc[tm_, 'tid'] = t.loc[tm_, 'tid'] + REMANIEE
    p = p.drop(columns='_st')
    if rem_keys: print(f'{year} : {len(rem_keys)} matchs d\'équipes remaniées traités à part')
    R, team_home, lg_lvl, side_adv, R_cov = team_levels(t, cups, prior)
    R_se = pd.Series(np.sqrt(np.clip(np.diag(R_cov), 0, None)), index=R_cov.index)
    p = features(p, t)
    opp = t[['gameid', 'tid']].rename(columns={'tid': 'opp'})
    p = p.merge(opp, on='gameid'); p = p[p.tid != p.opp].reset_index(drop=True)
    # écart d'or de l'équipe en fin de partie (milliers, borné comme dans _levels_core), du point de vue du joueur
    gold = t.set_index(['gameid', 'tid']).totalgold; at = lambda c: gold.reindex(pd.MultiIndex.from_arrays([p.gameid, p[c]])).values
    p['team_gd'] = ((at('tid') - at('opp')) / 1000.0).clip(-25, 25)
    p['R_own'] = p.tid.map(R); p['R_opp'] = p.opp.map(R); p['dR'] = p.R_own - p.R_opp
    # poste principal
    main = p.groupby(['pid', 'role']).size().reset_index(name='n').sort_values(['n', 'role'], kind='stable').groupby('pid').role.last()
    off_role = p[p.role != p.pid.map(main)].groupby('pid').size()
    # Les parties jouées à un autre poste comptent aussi : leurs stats sont comparées aux joueurs de CE poste (z-scores et
    # poids par poste), donc elles se mélangent sans biais à celles du poste principal. Le style de jeu et les stats
    # affichées, eux, restent calculés sur le seul poste principal.
    p['main'] = p.role == p.pid.map(main)
    pretty = p.league.map(lambda x: PRETTY.get(x, x))
    # Ligues dont une partie seulement des parties a un segment (LJL, Circuito Desafiante, NACL...) : les parties sans
    # segment (qualifications, phases d'ouverture, barrages) sont rattachées au segment de la même ligue le plus proche
    # dans le temps, pour éviter d'avoir à la fois « LJL Spring » et « LJL, avril » dans le menu.
    unnamed = ~p.league.isin(cups) & (p.split.isna() | p.split.astype(str).isin(['Season', 'nan']))
    named = ~p.league.isin(cups) & ~unnamed
    for lg in set(p.loc[unnamed, 'league']) & set(p.loc[named, 'league']):
        rng_ = p[named & (p.league == lg)].groupby('split').date.agg(['min', 'max'])
        m = unnamed & (p.league == lg)
        d = p.loc[m, 'date']
        dist = pd.DataFrame({sp: np.maximum((r['min'] - d).dt.days.clip(lower=0), (d - r['max']).dt.days.clip(lower=0)) for sp, r in rng_.iterrows()})
        p.loc[m, 'split'] = dist.idxmin(axis=1)
    # le segment fait partie du nom, y compris pour les tournois qui ont plusieurs éditions par an (EMEA Masters Winter...)
    p['event'] = np.where(p.split.isna() | p.split.astype(str).isin(['Season', 'nan']), pretty, pretty + ' ' + p.split.fillna('').astype(str))
    p['event'] = p.event.str.strip()
    # Ligues sans segment dans les données (LFL, Nexus League, LJL...) : on les découpe aux pauses de plus de 3 semaines
    # et on nomme chaque période par ses mois (« LFL, avril à juin »). En LFL, la période de janvier-mars est le tournoi
    # d'ouverture, où jouent aussi les équipes de Nexus League.
    MOIS_ = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
    nosplit = ~p.league.isin(cups) & (p.split.isna() | p.split.astype(str).isin(['Season', 'nan']))
    for lg in p.loc[nosplit, 'league'].unique():
        m = nosplit & (p.league == lg)
        days = np.sort(p.loc[m, 'date'].dt.normalize().unique())
        cuts = [days[i + 1] for i in np.where(np.diff(days) > np.timedelta64(QUALIF_GAP_DAYS, 'D'))[0]]
        if not cuts: continue
        bounds = [days[0]] + cuts + [days[-1] + np.timedelta64(1, 'D')]
        for lo, hi in zip(bounds[:-1], bounds[1:]):
            mm = m & (p.date >= lo) & (p.date < hi)
            if not mm.any(): continue
            a_, b_ = p.loc[mm, 'date'].min().month, p.loc[mm, 'date'].max().month
            p.loc[mm, 'event'] = p.loc[mm, 'event'] + ', ' + (MOIS_[a_ - 1] if a_ == b_ else f'{MOIS_[a_ - 1]} à {MOIS_[b_ - 1]}')
    # chaque partie : entre deux équipes de la même ligue, ou de ligues différentes ?
    # (une équipe sans ligue connue, invitée ou vue seulement en coupe, ne suffit pas à rendre un match « entre ligues »)
    h_own, h_opp = p.tid.map(team_home), p.opp.map(team_home)
    p['inter'] = h_own.notna() & h_opp.notna() & (h_own != h_opp)
    r_own, r_opp = h_own.map(META['region']), h_opp.map(META['region'])
    p['inter_reg'] = r_own.notna() & r_opp.notna() & (r_own != r_opp)      # entre deux régions (Corée, Chine, EMEA...)
    p['game_reg'] = r_own.fillna(r_opp).map(lambda x: {'Brésil & Amérique latine': 'Brésil'}.get(x, x))
    p['own_reg'] = r_own; p['own_home'] = h_own

    def scope_of(q):
        """portée d'un ensemble de parties d'après les équipes présentes : 'monde' (plusieurs régions), 'region' (plusieurs
        ligues d'une région) ou 'coupe' (une seule ligue ; une équipe invitée isolée ne change rien)."""
        def spread(col):
            v = q[col].dropna().value_counts(normalize=True); v = v[v >= 0.05]
            return len(v) >= 3 or (len(v) == 2 and v.min() >= 0.25)
        return 'monde' if spread('own_reg') else 'region' if spread('own_home') else 'coupe'
    MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre']
    # Un tournoi joué en deux temps séparés de plusieurs semaines. Deux cas seulement justifient de le couper :
    #  - d'abord des matchs entre équipes d'une même ligue, puis le tournoi entre ligues : ce sont des qualifications régionales ;
    #  - deux phases entre ligues : ce sont deux éditions, on nomme la première par son mois.
    for ev in p.loc[p.league.isin(cups), 'event'].unique():
        m = p.event == ev
        days = np.sort(p.loc[m, 'date'].dt.normalize().unique())
        gaps = np.where(np.diff(days) > np.timedelta64(QUALIF_GAP_DAYS, 'D'))[0]
        if not len(gaps): continue
        cut = days[gaps[-1] + 1]
        early, late = m & (p.date < cut), m & (p.date >= cut)
        if scope_of(p[late]) != 'monde': continue                          # la fin n'est pas un tournoi entre régions : on ne coupe pas
        if p.loc[early, 'inter_reg'].mean() < 0.1: p.loc[early, 'event'] = ev + ', qualifications ' + p.loc[early, 'game_reg'].fillna('régionales')
        else: p.loc[early, 'event'] = ev + ', ' + MOIS[p.loc[early, 'date'].min().month - 1]
    # portée de chaque événement : international (entre régions), entre ligues d'une même région, coupe ou qualification
    # d'une seule ligue ou région, ou ligue
    is_cup = p.groupby('event').league.first().isin(cups)
    scope = pd.Series({ev: (scope_of(q) if is_cup[ev] else 'ligue') for ev, q in p.groupby('event')})
    p['scope'] = p.event.map(scope)
    p['big'] = (p.playoffs == 1) | p.scope.isin(['monde', 'region'])

    # Contexte de comparaison des stats. Des qualifications régionales se jouent entre équipes d'une même ligue, dans
    # les conditions de cette ligue : on les compare donc aux joueurs de cette ligue (qualifications EMEA de l'EWC = LEC),
    # pas à ceux du tournoi final.
    p['ctx'] = p.league
    p['group'] = np.nan
    # Groupes de niveau : on repère les phases où des équipes d'une ligue ne se rencontrent qu'entre elles (colonne
    # « group », 1 = groupe le plus fort). Voir GROUP_CONTEXT en tête de fichier.
    reg = p[(p.scope == 'ligue') & (p.playoffs != 1)]
    for ev, q in reg.groupby('event'):
        adj = {}
        for x, y in set(zip(q.tid, q.opp)): adj.setdefault(x, set()).add(y)
        comps, seen = [], set()
        for t0 in adj:
            if t0 in seen: continue
            comp, stack = set(), [t0]
            while stack:
                x = stack.pop()
                if x not in comp: comp.add(x); stack += list(adj[x] - comp)
            seen |= comp; comps.append(comp)
        if len(comps) < 2 or min(len(c) for c in comps) < 3: continue
        comps.sort(key=lambda c: -np.mean([R[x] for x in c]))
        for k, comp in enumerate(comps):
            m = (p.event == ev) & (p.playoffs != 1) & p.tid.isin(comp)
            if GROUP_CONTEXT: p.loc[m, 'ctx'] = p.loc[m, 'league'] + f' groupe {k + 1} ({ev})'
            p.loc[m, 'group'] = k + 1
    for ev in [e for e in p.event.unique() if ', qualifications ' in e]:
        m = p.event == ev
        homes = p.loc[m, 'own_home'].dropna()
        if len(homes): p.loc[m, 'ctx'] = ranked(homes).index[0]

    F = zscores(p)
    facets = list(FACETS)
    resid = pd.DataFrame(index=p.index, columns=facets, dtype=float)
    # Ce qu'on attend d'un joueur selon l'écart de niveau entre les deux équipes. Le lien n'est pas le même partout
    # (plus fort dans les petites ligues, plus faible en LEC ou à l'international) et il plafonne pour les gros écarts :
    # on l'estime donc par niveau de ligue, affiné par compétition, sur un écart de niveau tassé (tanh).
    p['xR'] = GAP_SAT * np.tanh(p.dR / GAP_SAT)
    p['grp'] = np.where(p.ctx.isin(cups), -1, p.ctx.str.replace(r' groupe \d+ \(.*\)$', '', regex=True).map(tier_of))
    slopes = {}

    def fit(x, yv):
        m = yv.notna()
        return (float(np.cov(x[m], yv[m])[0, 1] / x[m].var()), int(m.sum())) if m.sum() > 50 and x[m].var() > 0 else (None, int(m.sum()))
    for ro, q in p.groupby('role'):
        for f in facets:
            b0, _ = fit(q.xR, F.loc[q.index, f]); b0 = b0 or 0.0
            slopes[(ro, f)] = b0
            b_row = pd.Series(b0, index=q.index)
            for g_, qg in q.groupby('grp'):
                bt, nt = fit(qg.xR, F.loc[qg.index, f])
                bt = b0 if bt is None else (nt * bt + SLOPE_K * b0) / (nt + SLOPE_K)
                slopes[(ro, f, int(g_))] = bt
                b_row.loc[qg.index] = bt
                for lg_, ql in qg.groupby('ctx'):
                    bl, nl = fit(ql.xR, F.loc[ql.index, f])
                    if bl is not None: b_row.loc[ql.index] = (nl * bl + SLOPE_K * bt) / (nl + SLOPE_K)
            resid.loc[q.index, f] = F.loc[q.index, f] - b_row * q.xR
    for f in facets: p['r_' + f] = resid[f]; p['z_' + f] = F[f]
    W = pd.DataFrame(WEIGHTS).T
    wmat = W.loc[p.role, facets].values
    rv = resid[facets].values
    ok = ~np.isnan(rv)
    p['c'] = np.where(ok, rv * wmat, 0).sum(1) / np.where(ok, wmat, 0).sum(1).clip(min=1e-9)
    p.loc[(np.where(ok, wmat, 0).sum(1) < 0.5), 'c'] = np.nan
    # Même indice sur les facettes avant retrait de l'écart de niveau entre les équipes : point de départ de la note
    # unifiée (pipeline/unified.py), où ce sont les résultats des parties qui font la part du niveau d'équipe.
    zv = F[facets].values.astype(float); okz = ~np.isnan(zv); dz = np.where(okz, wmat, 0).sum(1)
    p['c_raw'] = np.where(dz >= 0.5, np.where(okz, zv * wmat, 0).sum(1) / dz.clip(min=1e-9), np.nan)
    # L'indice compare le joueur à la moyenne de la compétition sans dire qui il affronte : dans une coupe, un joueur d'une
    # ligue faible paraît moins bon que dans sa ligue, un joueur de LCK meilleur. On lui rend s_poste x (niveau de l'adversaire
    # - niveau de sa ligue), s_poste étant la pente de l'indice selon l'écart de niveau entre les deux équipes.
    if Z_OPP:
        x_ = (p.R_opp - p.tid.str.replace(REMANIEE, '', regex=False).map(team_home).map(lg_lvl)).fillna(0.0)
        for ro, q in p.groupby('role'):
            b_, _ = fit(q.dR, q.c_raw)
            if b_ is not None: p.loc[q.index, 'c_raw'] = q.c_raw + Z_OPP * b_ * x_.loc[q.index]
    # ligue et équipe actuelles du joueur
    # Équipe et ligue affichées = celles de ses dernières parties de LIGUE de la saison. Un joueur passé d'une ligue à une
    # autre en cours d'année est rangé avec sa dernière équipe de ligue. S'il a ensuite joué un tournoi ou une coupe avec
    # une autre équipe (équipe de tournoi, transfert d'intersaison), on le signale à part (team_last) sans changer sa ligue.
    mode = lambda x: x.mode().iloc[0]
    dom = p[~p.league.isin(cups)].sort_values(['date', 'gameid'], kind='stable')
    last = p.sort_values(['date', 'gameid'], kind='stable').groupby('pid').agg(name=('playername', 'last'), tid_last=('tid', 'last'), team_last=('teamname', 'last'),
                                                    last_date=('date', 'max'), role=('role', 'last'))
    dl = dom.groupby('pid').agg(tid=('tid', 'last'), team=('teamname', 'last'))
    last = last.join(dl)
    with_team = dom[dom.tid == dom.pid.map(last.tid)]
    team_recent = dom.drop_duplicates(['gameid', 'tid']).groupby('tid').tail(20).groupby('tid').league.agg(mode)   # ligue récente de chaque équipe
    last['league'] = with_team.groupby('pid').tail(20).groupby('pid').league.agg(mode).reindex(last.index)
    # aucun match de ligue cette saison (joueur vu seulement en tournoi) : équipe du tournoi, ligue de cette équipe si elle en a une
    last['role'] = main.reindex(last.index)           # poste principal, pas celui de la dernière partie
    last['noleague'] = last.tid.isna()
    last['tid'] = last.tid.fillna(last.tid_last); last['team'] = last.team.fillna(last.team_last)
    last['league'] = last.league.fillna(last.tid.map(team_recent)).fillna(last.tid.map(team_home))
    last = last.dropna(subset=['league'])
    p = p[p.pid.isin(last.index)]

    # agrégats saison
    g = p.groupby('pid')
    n = g.size()
    A = pd.DataFrame({'n': n, 'T': g.R_own.mean(), 'Ropp': g.R_opp.mean(), 'c': g.c.mean(), 'c_raw': g.c_raw.mean()})
    A['T_se'] = level_margin(p, R_cov).reindex(A.index)
    shr = A.n / (A.n + K_SHRINK)
    A['nl'] = (p.z_lane.isna() | p.z_early.isna()).groupby(p.pid).mean()   # part des parties sans stats de lane (LPL 2025 entière ; en 2026, 133 des 675 parties de LPL, 32 des 71 du Demacia Cup Global Invitational, 3 des 9 de la Demacia Cup)
    A['c_s'] = A.c * shr
    for f in facets: A['r_' + f] = g['r_' + f].mean() * (g['r_' + f].count() / (g['r_' + f].count() + K_SHRINK))
    A['role'] = last.role; A = A.dropna(subset=['role'])
    q15 = A[A.n >= 15]
    sd_c = q15.groupby('role').c_s.std()
    A['I'] = A.c_s / A.role.map(sd_c)
    A['Z'] = A.c_raw * shr / A.role.map((q15.c_raw * shr[q15.index]).groupby(q15.role).std())   # note unifiée
    for f in facets:
        sd_f = q15.groupby('role')['r_' + f].std()
        A['i_' + f] = A['r_' + f] / A.role.map(sd_f)
    A['pts'] = A['T'] + SIGMA_IND * A.I
    for f in facets: A['p_' + f] = A['T'] + SIGMA_FACET * A['i_' + f]

    # ---- contexte : weakside / strongside (top, mid, adc), grands matchs, régularité, pool
    # Weakside / strongside : la partie est « weakside » quand le jungler passe peu de temps près du joueur entre la 3e et
    # la 14e minute (chronologies), « strongside » quand il en passe beaucoup. Sans chronologie (LPL), on retombe sur
    # la participation aux kills de l'équipe avant 15 minutes.
    side = p[p.role.isin(['Top', 'Mid', 'ADC']) & (p.jg_prox.notna() | p.p15.notna())].copy()
    side['weak'] = False; side['strong'] = False
    for col, m in (('jg_prox', side.jg_prox.notna()), ('p15', side.jg_prox.isna() & side.p15.notna())):
        q = side[m]
        lo = q.groupby('role')[col].transform(lambda x: x.quantile(.35)); hi = q.groupby('role')[col].transform(lambda x: x.quantile(.65))
        side.loc[m, 'weak'] = q[col] <= lo; side.loc[m, 'strong'] = (q[col] >= hi) & (q[col] > lo)
    side['wk_score'] = 0.6 * side.r_lane + 0.4 * side.r_safe
    side['st_score'] = 0.4 * side.r_lane + 0.4 * side.r_carry + 0.2 * side.r_fight
    wk = side[side.weak].groupby('pid').wk_score.agg(['mean', 'count']); st = side[side.strong].groupby('pid').st_score.agg(['mean', 'count'])
    for nm, d_ in (('weak', wk), ('strong', st)):
        v = (d_['mean'] * d_['count'] / (d_['count'] + 8)).where(d_['count'] >= 6)
        A[nm + '_n'] = d_['count'].reindex(A.index)
        A[nm] = v.reindex(A.index)
        ref = A[A[nm + '_n'] >= 8].groupby('role')[nm].std()
        A['p_' + nm] = A['T'] + SIGMA_FACET * A[nm] / A.role.map(ref)
    bg = p[p.big].groupby('pid').c.agg(['mean', 'count']); rg = p[~p.big].groupby('pid').c.agg(['mean', 'count'])
    cl = ((bg['mean'] - rg['mean']) * bg['count'] / (bg['count'] + 10)).where((bg['count'] >= 8) & (rg['count'] >= 8))
    A['clutch'] = (cl / cl.std()).reindex(A.index); A['big_n'] = bg['count'].reindex(A.index).fillna(0)
    A['c_sd'] = g.c.std()
    cnt = p.groupby(['pid', 'champion']).size()
    sh = cnt / cnt.groupby(level=0).transform('sum')
    A['pool_eff'] = np.exp(-(sh * np.log(sh)).groupby(level=0).sum()); A['pool_n'] = cnt.groupby(level=0).size()

    # ---- style de jeu (stats brutes, pas de jugement de niveau)
    ci = champ_index(p)
    for name in ('champ_carry', 'champ_tank'):
        p[name] = np.nan
        for ro in ROLES:
            m = p.role == ro
            p.loc[m, name] = p.loc[m, 'champion'].map(ci[(ro, name)])
    # centré par compétition et par poste : le style d'un joueur se lit par rapport à ceux qui jouent dans le même environnement
    sty = p[STYLE] - p.groupby(['role', 'ctx'])[STYLE].transform('mean') + p.groupby('role')[STYLE].transform('mean')
    S = sty[p.main].groupby(p.pid[p.main]).mean()
    S = S.mul(shr.reindex(S.index), axis=0) + S.groupby(A.role.reindex(S.index)).transform('mean').mul(1 - shr.reindex(S.index), axis=0)
    rs = A.role.reindex(S.index)
    ref = S[A.n.reindex(S.index) >= 15]
    Sz = (S - ref.groupby(rs.reindex(ref.index)).mean().reindex(rs.values).values) / ref.groupby(rs.reindex(ref.index)).std().reindex(rs.values).values
    Sz = Sz.clip(-3, 3).fillna(0)

    # ---- lignes de stats affichées
    st_ = p[p.main].groupby('pid').agg(win=('result', 'mean'), k=('kills', 'sum'), d=('deaths', 'sum'), a=('assists', 'sum'), kp=('kp', 'mean'), dpm=('dpm', 'mean'),
                dsh=('damageshare', 'mean'), gsh=('earnedgoldshare', 'mean'), gd15=('golddiffat15', 'mean'), cd15=('csdiffat15', 'mean'),
                xd15=('xpdiffat15', 'mean'), cspm=('cspm', 'mean'), vspm=('vspm', 'mean'), dpg=('deaths', 'mean'), fb=('fbp', 'mean'),
                wd=('worthless', 'sum'), wdn=('worthless', 'count'), jgp=('jg_prox', 'mean'), objp=('obj_part', 'mean'))
    st_['wd_share'] = (st_.wd / p[p.main & p.worthless.notna()].groupby('pid').deaths.sum().reindex(st_.index).replace(0, np.nan)).where(st_.wdn >= 10)
    A = A.join(st_)
    A = A.join(last[['name', 'team', 'tid', 'league', 'last_date', 'noleague', 'team_last', 'tid_last']])
    A['off_role'] = off_role.reindex(A.index).fillna(0).astype(int)
    A = A.dropna(subset=['league', 'pts'])
    A['tier'] = A.league.map(tier_of)
    return dict(p=p, A=A, R=R, lvl=lg_lvl, cups=cups, Sz=Sz, team_home=team_home, team_recent=team_recent, R_se=R_se, sd_c=sd_c, t=t, slopes=slopes, side=side_adv,
                gold=season_gold(p, R, side_adv))


def level_margin(p, R_cov):
    """Marge (points) du niveau d'équipe d'un joueur, moyenne des niveaux de ses équipes au prorata des parties : w' C w, avec les
    covariances entre équipes. Une seule équipe : la marge de cette équipe. Pour un joueur transféré, surtout pas la marge de sa
    dernière équipe, qui n'est pas celle du niveau moyen affiché (Gakgos 2025)."""
    ix = {x: i for i, x in enumerate(R_cov.index)}; C = R_cov.values; out = {}
    for pid, w in p.groupby(['pid', 'tid']).size().groupby(level=0):
        i = [ix[x] for x in w.index.get_level_values(1)]; v = w.values / w.values.sum()
        out[pid] = math.sqrt(max(0.0, float(v @ C[np.ix_(i, i)] @ v)))
    return pd.Series(out, dtype=float)


def season_gold(p, R, side_adv):
    """Lien écart de niveau -> écart d'or mesuré sur toute la saison (gold_link), pour les niveaux d'événement et de période :
    sur les seules parties d'un tournoi il serait trop incertain."""
    b = p[p.side == 'Blue'].drop_duplicates('gameid')
    eta = (b.tid.map(R).values - b.opp.map(R).values) / PTS_PER_LOGIT + side_adv; gd = b.team_gd.values.astype(float)
    ok = ~np.isnan(eta) & ~np.isnan(gd)
    return gold_link(eta[ok], gd[ok]) if ok.sum() > 50 else None


def event_levels(p, R, side_adv, gold=None, sd=None, gw=None):
    """Niveau de chaque équipe sur chaque événement. Même modèle que sur la saison (victoire, et écart d'or à demi-poids),
    relancé sur les seules parties de l'événement : toutes les équipes sont estimées ensemble, donc battre une équipe compte
    selon ce que cette équipe a fait dans ce même événement. Le niveau de saison sert de point de départ, et le niveau de
    l'événement s'en écarte de SD_EVENT points environ. gold : lien niveau -> or de la saison (season_gold)."""
    sd = SD_EVENT if sd is None else sd; gw = GOLD_WEIGHT if gw is None else gw
    out = {}
    g = p.drop_duplicates(['gameid', 'tid'])
    for ev, q in g.groupby('event'):
        b = q[q.side == 'Blue'].set_index('gameid'); r = q[q.side == 'Red'].set_index('gameid').reindex(b.index)
        ok = r.tid.notna().values; b, r = b[ok], r[ok]
        teams = sorted(set(b.tid) | set(r.tid)); ti = {t: i for i, t in enumerate(teams)}
        if not len(b): continue
        X = np.zeros((len(b), len(teams))); rows = np.arange(len(b))
        X[rows, b.tid.map(ti).values] = 1 / PTS_PER_LOGIT; X[rows, r.tid.map(ti).values] = -1 / PTS_PER_LOGIT
        off = (b.tid.map(R).values - r.tid.map(R).values) / PTS_PER_LOGIT + side_adv
        y = b.result.values.astype(float); d = np.zeros(len(teams))
        gd = b.team_gd.values.astype(float); okg = ~np.isnan(gd); Xg = X[okg]
        cg, lam = (gold[0], gw * gold[0] ** 2 / gold[1] ** 2) if gold and gw else (1.0, 0.0)
        for _ in range(50):
            eta = off + X @ d; mu = 1 / (1 + np.exp(-eta)); w = mu * (1 - mu)
            H = X.T @ (X * w[:, None]) + np.eye(len(teams)) / sd ** 2 + lam * Xg.T @ Xg
            step = np.linalg.solve(H, X.T @ (y - mu) - d / sd ** 2 + lam * Xg.T @ (gd[okg] / cg - eta[okg])); d += step
            if np.abs(step).max() < 1e-6: break
        for t, i in ti.items(): out[(ev, t)] = R[t] + d[i]
    return out


def event_table(S):
    p, A, R = S['p'], S['A'], S['R']
    lv = event_levels(p, R, S['side'], S['gold'])
    p = p.assign(R_ev=[lv.get(k, r) for k, r in zip(zip(p.event, p.tid), p.R_own)])
    g = p.groupby(['pid', 'event'])
    E = g.agg(n=('c', 'size'), csum=('c', 'sum'), cn=('c', 'count'), win=('result', 'mean'), wins=('result', 'sum'), Ropp=('R_opp', 'mean'),
              Rown=('R_own', 'mean'), T=('R_ev', 'mean'), k=('kills', 'sum'), d=('deaths', 'sum'), a=('assists', 'sum'), start=('date', 'min'),
              end=('date', 'max'), team=('teamname', 'last'), league=('league', 'last'), scope=('scope', 'last')).reset_index()
    E = E[E.n >= MIN_EVENT]
    E = E[E.pid.isin(A.index)]
    cs = A.c_s.reindex(E.pid).values; role = A.role.reindex(E.pid).values
    E['I'] = ((E.csum + K_EVENT_IND * cs) / (E.cn + K_EVENT_IND)) / S['sd_c'].reindex(role).values
    E['pts'] = E['T'] + SIGMA_IND * E.I
    return E


def subset_rows(S, kind):
    """Parties de chaque note partielle d'un joueur, colonne `key` = le sous-ensemble : 'tier' (niveau de ligue, saison
    régulière et playoffs), 'league' (ligue), 'stint' (équipe, toutes compétitions, version remaniée comprise), 'form' (15
    dernières parties), 'recent' (dernier split de ligue et ce qui a suivi, 8 parties au moins). Seule définition de ces
    sous-ensembles : les notes Rift Scout (tier_table, league_table, stint_table, form_table, recent_table) et leurs
    versions mixte et unifiée (mode_subnotes) en partent toutes."""
    p = S['p']
    if kind == 'tier': return p[p.scope == 'ligue'].assign(tier=lambda d: d.league.map(tier_of), key=lambda d: d.league.map(tier_of))
    if kind == 'league': return p[p.scope == 'ligue'].assign(key=lambda d: d.league)
    if kind == 'stint':
        p = p.assign(tid=p.tid.str.replace(REMANIEE, '', regex=False)); return p.assign(key=p.tid)
    if kind == 'form': return p.sort_values(['date', 'gameid'], kind='stable').groupby('pid').tail(15).assign(key='form')
    if kind == 'recent':
        lg = p[p.scope == 'ligue']
        last_ev = lg.sort_values(['date', 'gameid'], kind='stable').groupby('pid').event.last()
        start = lg[lg.event == lg.pid.map(last_ev)].groupby('pid').date.min()
        q = p[p.date >= p.pid.map(start)]; n = q.groupby('pid').size()
        return q[q.pid.isin(n[n >= 8].index)].assign(key='recent')
    raise ValueError(kind)


def tier_table(S):
    """note d'un joueur sur ses seules parties de ligue d'un niveau donné (majeur, deuxième, troisième) : pour ceux qui
    font des allers-retours entre une équipe première et une équipe réserve, ou qui changent de niveau en cours d'année."""
    A = S['A']
    q = subset_rows(S, 'tier')
    g = q.groupby(['pid', 'tier'])
    T = g.agg(n=('c', 'size'), csum=('c', 'sum'), cn=('c', 'count'), T=('R_own', 'mean')).reset_index()
    # équipe et ligue affichées : le couple le plus joué à ce niveau (pas l'équipe de la dernière partie avec la ligue la plus fréquente)
    main = q.groupby(['pid', 'tier', 'teamname', 'league']).size().rename('k').reset_index().sort_values(['k', 'teamname', 'league'], kind='stable').drop_duplicates(['pid', 'tier'], keep='last')
    T = T.merge(main.rename(columns={'teamname': 'team'})[['pid', 'tier', 'team', 'league']], on=['pid', 'tier'])
    T = T[(T.n >= 5) & T.pid.isin(A.index)]
    T['I'] = (T.csum / (T.cn + K_SHRINK)) / S['sd_c'].reindex(A.role.reindex(T.pid).values).values
    T['pts'] = T['T'] + SIGMA_IND * T.I
    return T


def league_table(S):
    """note d'un joueur sur les seules parties d'une ligue (saison régulière et playoffs, hors tournois et coupes) :
    même calcul que la note de saison, restreint à ces parties."""
    A = S['A']
    q = subset_rows(S, 'league')
    g = q.groupby(['pid', 'league'])
    L = g.agg(n=('c', 'size'), csum=('c', 'sum'), cn=('c', 'count'), T=('R_own', 'mean'), win=('result', 'mean'), team=('teamname', 'last')).reset_index()
    L = L[(L.n >= 5) & L.pid.isin(A.index)]
    L['I'] = (L.csum / (L.cn + K_SHRINK)) / S['sd_c'].reindex(A.role.reindex(L.pid).values).values
    L['pts'] = L['T'] + SIGMA_IND * L.I
    return L


def stint_table(S):
    """note d'un joueur avec chacune de ses équipes de la saison (toutes compétitions) : même calcul que la note de saison."""
    A = S['A']
    p = subset_rows(S, 'stint'); dom = p[p.scope == 'ligue']   # une équipe et sa version remaniée = un seul passage
    lg = dom.groupby(['pid', 'tid']).league.agg(lambda x: ', '.join(ranked(x).index)).rename('lg')   # ses ligues avec cette équipe, la principale d'abord
    g = p.groupby(['pid', 'tid'])
    T = g.agg(n=('c', 'size'), csum=('c', 'sum'), cn=('c', 'count'), T=('R_own', 'mean'), win=('result', 'mean'), team=('teamname', 'last'),
              start=('date', 'min'), end=('date', 'max')).join(lg).reset_index()
    T = T[(T.n >= 3) & T.pid.isin(A.index)]
    T['I'] = (T.csum / (T.cn + K_SHRINK)) / S['sd_c'].reindex(A.role.reindex(T.pid).values).values
    T['pts'] = T['T'] + SIGMA_IND * T.I
    return T.sort_values(['start', 'tid'], kind='stable')


def window_deltas(q, side_adv, sd, gold=None, gw=None):
    """Écart du niveau de l'équipe à sa saison sur les seules parties q de chaque joueur (adversaires à leur niveau de saison),
    ramené vers 0 avec l'écart-type sd : victoire, et écart d'or à demi-poids, comme event_levels."""
    gw = GOLD_WEIGHT if gw is None else gw
    cg, lam = (gold[0], gw * gold[0] ** 2 / gold[1] ** 2) if gold and gw else (1.0, 0.0)
    out = {}
    for pid, g in q.groupby('pid'):
        off = (g.R_own.values - g.R_opp.values) / PTS_PER_LOGIT + np.where(g.side.values == 'Blue', side_adv, -side_adv)
        y = g.result.values.astype(float); gd = g.team_gd.values.astype(float); okg = ~np.isnan(gd); d = 0.0
        for _ in range(50):
            eta = off + d / PTS_PER_LOGIT; mu = 1 / (1 + np.exp(-eta))
            grad = ((y - mu).sum() + lam * (gd[okg] / cg - eta[okg]).sum()) / PTS_PER_LOGIT - d / sd ** 2
            hess = ((mu * (1 - mu)).sum() + lam * okg.sum()) / PTS_PER_LOGIT ** 2 + 1 / sd ** 2
            step = grad / hess; d += step
            if abs(step) < 1e-6: break
        out[pid] = d
    return out


def window_notes(S, q, sd=None, k_ind=None):
    """Note sur un sous-ensemble de parties de chaque joueur, avec la même logique que les notes d'événement : niveau de
    l'équipe réestimé sur ces parties (window_deltas), écart individuel complété par K_EVENT_IND parties de saison."""
    A = S['A']; k_ind = K_EVENT_IND if k_ind is None else k_ind
    q = q[q.pid.isin(A.index)]; D = window_deltas(q, S['side'], sd or SD_EVENT, S['gold'])
    out = {}
    for pid, g in q.groupby('pid'):
        ind = (g.c.sum() + k_ind * A.c_s[pid]) / (g.c.count() + k_ind) / S['sd_c'][A.role[pid]]
        out[pid] = g.R_own.mean() + D[pid] + SIGMA_IND * ind
    return pd.Series(out, dtype=float)


def form_table(S):
    """Forme : note sur les 15 dernières parties."""
    return window_notes(S, subset_rows(S, 'form'))


def recent_table(S):
    """Période récente : pour chaque joueur, son dernier split de ligue (saison régulière et playoffs) et tout ce qu'il a
    joué ensuite (tournois, coupes). Une seule valeur par joueur : la note sur ces parties, leur nombre, la date de départ
    et le nom du split."""
    p = S['p']
    lg = p[p.scope == 'ligue']
    last_ev = lg.sort_values(['date', 'gameid'], kind='stable').groupby('pid').event.last()
    start = lg[lg.event == lg.pid.map(last_ev)].groupby('pid').date.min()
    q = subset_rows(S, 'recent'); n = q.groupby('pid').size()
    pts = window_notes(S, q, sd=SD_RECENT, k_ind=K_RECENT_IND)
    return pd.DataFrame({'pts': pts, 'n': n.reindex(pts.index), 'start': start.reindex(pts.index), 'ev': last_ev.reindex(pts.index)})


def norm(x):
    return ''.join(ch for ch in str(x).lower() if ch.isalnum())


TEAM_STOP = {'team', 'esports', 'esport', 'gaming', 'club', 'the', 'academy', 'challengers', 'youth'}
LEAGUE_ALIAS = {'Circuito Desafiante': 'CD'}


def team_tokens(x):
    return {w for w in ''.join(ch if ch.isalnum() else ' ' for ch in str(x).lower()).split() if len(w) >= 2 and w not in TEAM_STOP}


def match_contracts(A):
    """date de fin de contrat par joueur, depuis la base publique de Riot (pipeline/contracts.json).
    On exige le même pseudo et la même équipe ; à défaut, le même pseudo dans la même ligue s'il y est unique."""
    path = os.path.join(HERE, 'contracts.json')
    if not os.path.exists(path): return {}, None
    C = json.load(open(path, encoding='utf-8'))
    by = {}
    for c in C['contracts']: by.setdefault(norm(c['name']), []).append(c)
    out = {}
    for pid, r in A.iterrows():
        cand = by.get(norm(r['name']), [])
        if not cand: continue
        same_team = [c for c in cand for tm in {r.team, r.team_last} if team_tokens(tm) & team_tokens(c['team']) or norm(c['team']) in norm(tm) or norm(tm) in norm(c['team'])]
        same_lg = [c for c in cand if LEAGUE_ALIAS.get(c['league'], c['league']) == r.league or (c['league'] == 'LCK' and r.league in ('LCKC', 'LAS'))]
        pick = same_team[0] if same_team else (same_lg[0] if len(same_lg) == 1 and len(cand) == 1 else None)
        if pick: out[pid] = pick['end']
    return out, C


LP_ROLE = {'Top': 'Top', 'Jungle': 'Jungle', 'Mid': 'Mid', 'Bot': 'ADC', 'Support': 'Support'}
LP_REGION = {'Korea': 'Corée', 'China': 'Chine', 'EMEA': 'EMEA', 'North America': 'Amérique du Nord',
             'Brazil': 'Brésil & Amérique latine', 'Latin America': 'Brésil & Amérique latine',
             'Asia Pacific': 'Asie-Pacifique', 'Vietnam': 'Asie-Pacifique'}


def match_leaguepedia(A, today):
    """âge, pays, résidence et fin de contrat depuis Leaguepedia (pipeline/lp_players.json).
    Même pseudo et même équipe ; à défaut, même pseudo et même poste (unique globalement, en ligue majeure ou dans la même région).
    Une même fiche choisie pour plusieurs joueurs de la saison : chacun ne la garde que si son équipe la confirme, ou sa région quand
    c'est la seule fiche de ce pseudo (le plus souvent la même personne sous deux identifiants, en ligue nationale et en Prime League 2).
    Sinon c'est un homonyme possible, laissé sans fiche : « FisheR » en Prime League 2 2025 n'est pas Fisher de LCK Challengers."""
    path = os.path.join(HERE, 'lp_players.json')
    if not os.path.exists(path): return {}, None
    L = json.load(open(path, encoding='utf-8'))
    by = {}
    for c in L['players']:
        if LP_ROLE.get(c['role']): by.setdefault(norm(c['name']), []).append(c)
    out, picks = {}, {}
    for pid, r in A.iterrows():
        cand = by.get(norm(r['name']), [])
        if not cand: continue
        same_team = [c for c in cand if c['team'] for tm in {r.team, r.team_last} if team_tokens(tm) & team_tokens(c['team']) or norm(c['team']) in norm(tm) or norm(tm) in norm(c['team'])]
        same_role = [c for c in cand if LP_ROLE[c['role']] == r.role]
        reg = META['region'].get(r.league)
        same_reg = [c for c in same_role if LP_REGION.get(c['residency']) == reg or (r.league == 'LRN' and c['residency'] == 'North America')]
        pick = (([c for c in same_team if LP_ROLE[c['role']] == r.role] or same_team)[0] if same_team
                else same_role[0] if len(same_role) == 1 and (len(cand) == 1 or same_reg or r.tier == 0)
                else same_reg[0] if len(same_reg) == 1 else None)
        if pick: picks[pid] = (pick, bool(same_team) or (len(cand) == 1 and bool(same_reg)))
    used = pd.Series([id(c) for c, _ in picks.values()], dtype=object).value_counts()
    refused = [pid for pid, (c, sure) in picks.items() if used[id(c)] > 1 and not sure]
    if refused: print('fiches Leaguepedia refusées (même fiche pour plusieurs joueurs, ni équipe ni région pour confirmer) :', sorted(f"{A.at[x, 'name']} ({A.at[x, 'league']})" for x in refused))
    for pid, (pick, _) in picks.items():
        if pid in refused: continue
        age = None
        if pick['birth']:
            b = pd.Timestamp(pick['birth']); age = int(today.year - b.year - ((today.month, today.day) < (b.month, b.day)))
            if not 14 <= age <= 45: age = None
        out[pid] = {'age': age, 'cty': pick['country'], 'res': pick['residency'], 'contract': pick['contract']}
    return out, L


LR_ALIAS = {'Esports World Cup': 'EWC'}


def lr_event_notes(y, A, p, lr_note, lr_k):
    """Note LoL Ratings par compétition, à l'échelle de la note : note LoL Ratings de saison + écart de la compétition
    (competition_points - season_points) × même facteur d'échelle. Compétitions de LoL Ratings (\"LEC Versus · saison
    régulière\", \"LEC Versus · playoffs\") réunies par nom et reliées à un événement Rift Scout par sa ligue et son segment ;
    joueurs reliés par le pseudo et le poste (un seul joueur de ce pseudo à ce poste)."""
    f = os.path.join(HERE, f'lr_competitions_{y}.csv')      # versionné : même résultat en local et en mise à jour automatique
    if not os.path.exists(f):
        f = os.path.join(os.environ.get('LOL_RATINGS', os.path.join(HERE, '..', '..', 'LoL-ratings')), 'results', f'competitions_{y}.csv')
        if not os.path.exists(f): return {}
        print(f'{y} : pipeline/lr_competitions_{y}.csv absent, notes par compétition lues dans {f}')
    C = pd.read_csv(f)
    C['base'] = C.competition.str.split(' · ').str[0].map(lambda x: LR_ALIAS.get(x, x))
    C['dw'] = (C.competition_points - C.season_points) * C.games
    C = C.groupby(['player', 'role', 'base']).agg(dw=('dw', 'sum'), n=('games', 'sum')).reset_index()
    C['delta'] = C.dw / C.n
    # événement Rift Scout -> clé « ligue segment » (ou ligue seule)
    k = p.drop_duplicates('event').set_index('event')
    # nom exact de l'événement d'abord ; « ligue segment » ensuite ; « ligue » seule seulement si la ligue n'a qu'un événement
    # (sinon une compétition annuelle, la LFL par exemple, serait collée sur son premier segment)
    keys = {ev: ev for ev in k.index}
    n_ev = k.groupby('league').size()
    for ev, r in k.iterrows():
        sp = str(r.split) if isinstance(r.split, str) and r.split not in ('nan', 'Season') else ''
        if sp: keys.setdefault((r.league + ' ' + sp).strip(), ev)
        if n_ev[r.league] == 1: keys.setdefault(r.league, ev)
        keys.setdefault(PRETTY.get(r.league, r.league) + (' ' + sp if sp else ''), ev)
    who = {}
    for pid, r in A.iterrows(): who.setdefault((norm(r['name']), r.role), []).append(pid)
    out = {}
    for r in C.itertuples():
        ev = keys.get(r.base); ids = who.get((norm(r.player), r.role), [])
        if ev and len(ids) == 1 and ids[0] in lr_note.index and not pd.isna(lr_note[ids[0]]):
            out[(ev, ids[0])] = float(lr_note[ids[0]] + r.delta * lr_k)
    print(f'{y} : notes LoL Ratings par compétition reliées pour {len(out)} couples joueur-événement')
    return out


def mode_subnotes(S, kind, rs_note, theta, side, to_uni, lr_note, lr_ev, d_all=None):
    """Versions mixte et unifiée d'une note partielle (sous-ensembles de subset_rows), pour que chaque note de la page suive
    le calcul choisi. rs_note : {(clé, joueur) : note Rift Scout du sous-ensemble} ; to_uni : niveau unifié en points -> note.
    Mixte : moitié note Rift Scout du sous-ensemble, moitié note LoL Ratings de ses compétitions (au prorata des parties ;
    note LoL Ratings de saison pour une compétition non reliée), comme les notes d'événement. Unifiée : niveau unifié de
    saison + écart propre à ces parties (unified.subset_deltas, ramené vers 0 avec unified.TAU_EVENT, comme les événements).
    Niveau de ligue, ligue et équipe : écart compté par rapport au même écart mesuré sur toutes les parties du joueur (d_all),
    comme leur note Rift Scout, qui refait le calcul de saison sur ces parties : sur toutes ses parties, on retombe sur la
    note de saison (sans ce recentrage, jusqu'à 6 points d'écart en unifiée). Forme et période récente : comme les événements.
    Renvoie {(clé, joueur) : (mixte, unifiée)}, None quand ce calcul n'a pas de note pour le joueur (la page affiche alors la
    note Rift Scout, comme pour la note de saison)."""
    q = subset_rows(S, kind)
    q = q[pd.MultiIndex.from_arrays([q.key, q.pid]).isin(list(rs_note))]
    d = unified.subset_deltas(S, theta, side, unified.TAU_EVENT, q[['gameid', 'pid', 'key']])
    if d_all is not None: d = {kp: v - d_all.get(('all', kp[1]), 0.0) for kp, v in d.items()}
    lr = {}
    if lr_note is not None:
        c = q.groupby(['key', 'pid', 'event']).size().rename('k').reset_index()
        c['lr'] = [lr_ev.get((e, x), lr_note.get(x, np.nan)) for e, x in zip(c.event, c.pid)]
        c = c.dropna(subset=['lr']); c['w'] = c.lr * c.k
        g = c.groupby(['key', 'pid'])[['w', 'k']].sum(); lr = (g.w / g.k).to_dict()
    out = {}
    for kp, v in rs_note.items():
        nm = min(99.0, max(1.0, (v + lr[kp]) / 2)) if kp in lr else None
        nu = to_uni(theta[kp[1]] + d[kp]) if kp in d and kp[1] in theta.index and not pd.isna(theta[kp[1]]) else None
        out[kp] = (nm, nu)
    return out


def next_rosters(S, A, teams, last):
    """Effectifs de la saison suivante (onglet Transferts). Équipes de la saison en cours : celles qui ont joué le dernier
    segment de leur ligue (une équipe invitée sur un seul segment, comme Los Ratones et Karmine Corp Blue en LEC Winter
    2026, n'en fait pas partie). Effectif annoncé : pipeline/rosters_next.json (Sheep Esports, relevé à la main), pseudo
    relié au joueur noté de même pseudo (au même poste s'il y en a plusieurs, sinon le plus joué). Pseudo inconnu : gardé
    tel quel, sans note. Poste à null : pas encore annoncé. Équipe absente du fichier : effectif actuel, non annoncé.
    La saison suivante est toujours last + 1 : quand la saison du fichier commence (last = 2027 avec un fichier resté sur 2027), le
    relevé est périmé et ignoré, toutes les équipes sont « non annoncées » jusqu'au relevé suivant."""
    path = os.path.join(HERE, 'rosters_next.json'); nxt = str(last + 1)
    F = json.load(open(path, encoding='utf-8')) if os.path.exists(path) else {}
    if str(F.get('season')) != nxt:
        print(f"effectifs {nxt} : pas de relevé (rosters_next.json : saison {F.get('season')}), toutes les équipes comptées comme non annoncées")
        F = {'source': f'aucun relevé pour {nxt} pour l\'instant'}
    p = S['p']
    by_name = {}
    for pid, r in A.iterrows(): by_name.setdefault(norm(r['name']), []).append((pid, r.role, r.n))

    def link(name, role):
        c = by_name.get(norm(name), [])
        if not c: return {'name': name}
        same = [x for x in c if x[1] == role] or c
        return max(same, key=lambda x: x[2])[0].replace('oe:player:', '')
    out = []
    file_lg = {lg: {norm(k): (k, v) for k, v in tm.items()} for lg, tm in F.get('leagues', {}).items()}
    seen = set()
    for t in teams:
        if not t['end']: continue
        ann = file_lg.get(t['league'], {}).get(norm(t['name']))
        seen.add((t['league'], norm(t['name'])))
        row = {'tid': t['tid'], 'name': t['name'], 'league': t['league'], 'tier': t['tier'], 'region': t['region'], 'cur': t['roster'], 'nxt': None}
        if ann: row['nxt'] = {ro: (link(nm, ro) if nm else None) for ro, nm in ann[1].items()}
        out.append(row)
    for lg, tm in file_lg.items():        # équipe annoncée qui n'a pas joué la saison en cours dans cette ligue
        for k, (name, ros) in tm.items():
            if (lg, k) in seen: continue
            out.append({'tid': None, 'name': name, 'league': lg, 'tier': tier_of(lg), 'region': META['region'].get(lg, 'Autre'), 'cur': {},
                        'nxt': {ro: (link(nm, ro) if nm else None) for ro, nm in ros.items()}})
    print('effectifs de la saison suivante :', sum(r['nxt'] is not None for r in out), 'équipes annoncées sur', len(out))
    return {'season': nxt, 'source': F.get('source'), 'teams': out}


def r1(x, k=1):
    return None if x is None or (isinstance(x, float) and (math.isnan(x) or math.isinf(x))) else round(float(x), k)


CALCS = {'rift': 'note', 'mix': 'nm', 'uni': 'nu'}


def start_levels(y):
    """Niveaux de ligue de départ d'une saison (leagues.json). Saison sans niveaux à elle : ceux de la dernière saison connue, reconduits
    tels quels (les parties les corrigent ; ligue inconnue : moyenne du deuxième niveau, voir _levels_core)."""
    P = META['prior']
    if str(y) in P: return P[str(y)]
    k = max(x for x in P if int(x) < y); print(f'{y} : pas de niveaux de ligue de départ dans leagues.json, ceux de {k} reconduits')
    return P[k]


def season_ready(y):
    """La saison a-t-elle assez de joueurs notés pour entrer dans la page ? (MIN_SEASON_PLAYERS, MIN_SEASON_MAJORS)"""
    if not os.path.exists(os.path.join(RAW, f'{y}_LoL_esports_match_data_from_OraclesElixir.csv')):
        print(f'{y} : pas encore de fichier de matchs, saison laissée de côté'); return False
    p, _ = load(y); g = p.groupby('pid').gameid.nunique(); g = g[g >= MIN_GAMES]
    maj = p[p.pid.isin(g.index) & (p.league.map(tier_of) == 0)].pid.nunique()
    ok = len(g) >= MIN_SEASON_PLAYERS and maj >= MIN_SEASON_MAJORS
    if not ok: print(f'{y} : {len(g)} joueurs à {MIN_GAMES} parties ou plus dont {maj} en ligue majeure ({MIN_SEASON_PLAYERS} et {MIN_SEASON_MAJORS} demandés), saison laissée de côté')
    return ok


def finished(S, y):
    """Saison terminée : Worlds joués (60 parties ou plus ; 96 à 137 de 2023 à 2026) et parties connues jusqu'en décembre."""
    t = S['t']; return t[t.league == 'WLDs'].gameid.nunique() >= 60 and t.date.max() >= pd.Timestamp(year=y, month=12, day=1)


def fit_line(x, z, shift=0.0):
    """Droite z = a + b x et de quoi en afficher l'incertitude. Intervalle à 95 % de la valeur attendue pour une note x :
    a + b x ± t x racine(se² + (sb x (x - x0))²) (x0 : note moyenne des joueurs de réglage, se : erreur type en x0, sb : erreur type de
    la pente, t : quantile de Student) ; ci80 : cet intervalle pour une note de 80. sd : écart-type d'un joueur autour de la droite."""
    from scipy.stats import t as student
    x, z = np.asarray(x, float), np.asarray(z, float); n = len(x); b_, a_ = np.polyfit(x, z, 1)
    sd = float(np.sqrt(np.sum((z - a_ - b_ * x) ** 2) / (n - 2))); x0 = float(x.mean()); se = sd / math.sqrt(n); sb = sd / math.sqrt(np.sum((x - x0) ** 2))
    q = float(student.ppf(0.975, n - 2)); v80 = a_ + shift + 80 * b_; h = q * math.sqrt(se ** 2 + (sb * (80 - x0)) ** 2)
    return {'a': r1(a_ + shift, 2), 'b': r1(b_, 3), 'n': n, 'x0': r1(x0, 2), 'se': r1(se, 3), 'sb': r1(sb, 4), 't': r1(q, 3), 'sd': r1(sd, 2), 'ci80': [r1(v80 - h), r1(v80 + h)]}


def projection_lines(runs, finals):
    """Note attendue en ligue majeure la saison suivante, d'après la note de saison. Une droite pour les joueurs déjà en ligue
    majeure, une pour ceux qui montent (au moins 15 parties de chaque côté), réglées sur la dernière paire de saisons terminées,
    pour chacun des trois calculs de la note (Rift Scout, mixte, unifiée : chacun sur ses propres notes ; droites propres à
    chaque calcul contre droites Rift Scout appliquées aux autres notes, tools/bench_next_modes.py : corrélation de rang
    0,754 -> 0,757 en mixte, 0,729 -> 0,738 en unifiée, erreur 2,93 -> 2,91 et 2,90 -> 2,90). Droite des montées abaissée de
    LOW_SHIFT, poids de la saison d'avant PREV_WEIGHT.
    Onglet Transferts (tools/bench_rosters.py : power ranking attendu mieux ordonné qu'avec les notes brutes ou l'ancienne
    conversion des Cracks, sur 2024 -> 2025 et 2025 -> 2026, droites réglées sur l'autre paire). La droite « montée » Rift
    Scout sert aussi à l'onglet Cracks (`proj`, une droite par calcul, comme ici) : jugée sur les joueurs montés de 2023 -> 2024,
    2024 -> 2025 et 2025 -> 2026 (droite réglée sur les deux autres paires), elle se trompe moins sur les trois paires (écart
    quadratique 4,5, 6,1 et 4,8 points) que l'ancienne droite des joueurs ayant joué aux deux niveaux la même saison (5,9,
    6,3 et 5,1). Cette dernière surestimait les mieux notés : +4,5, +1,9 et +3,0 points de trop à partir de 75.
    Réglées seulement sur des saisons terminées (finished) : quand la dernière saison de la page l'est, la droite est réglée et
    écrite dans proj_lines.json (versionné) ; dès qu'une nouvelle saison est en cours, c'est ce fichier qui sert, inchangé (sauf
    échelle recalée entre-temps : droite refaite sur la même paire, si elle est encore dans SEASONS). Au 10
    février 2026, un réglage sur la saison commencée (18 joueurs montés) aurait fait passer un joueur noté 75 de 76,9 à 87,7."""
    F = json.load(open(LINES, encoding='utf-8')) if os.path.exists(LINES) else None
    done = [y for y in runs if finished(runs[y], y)]; pairs = [(y - 1, y) for y in done if y - 1 in done]
    if pairs and (pairs[-1][1] == max(runs) or F is None or F['scale'] != [SCALE_A, SCALE_B]):
        y0, y1 = pairs[-1]
        A0, A1 = finals[y0], finals[y1]
        j = A0[A0.n >= 15].join(A1[A1.n >= 15][['note', 'nm', 'nu', 'league']], rsuffix='_1', how='inner')
        j = j[j.league_1.map(tier_of) == 0]; maj = j.league.map(tier_of) == 0
        lines = {}
        for calc, col in CALCS.items():
            x, z = j[col].fillna(j.note), j[col + '_1'].fillna(j.note_1)   # sans note mixte ou unifiée, la page affiche la note
            lines[calc] = {'maj': fit_line(x[maj], z[maj]), 'low': fit_line(x[~maj], z[~maj], LOW_SHIFT)}
        with open(LINES, 'w', encoding='utf-8') as f: json.dump({'pair': [y0, y1], 'to': str(runs[y1]['t'].date.max().date()), 'scale': [SCALE_A, SCALE_B], 'lines': lines}, f, ensure_ascii=False, indent=1); f.write('\n')
        print(f'droites réglées sur {y0} -> {y1}, écrites dans {os.path.basename(LINES)}')
        return lines
    if F is None: print('pas de droites « saison suivante » : aucune paire de saisons terminées'); return None
    if F['scale'] != [SCALE_A, SCALE_B]: raise RuntimeError(f"{os.path.basename(LINES)} a été réglé avec une autre échelle : remettre les saisons {F['pair']} dans SEASONS pour refaire les droites")
    print(f"droites figées ({F['pair'][0]} -> {F['pair'][1]}, données au {F['to']}) : saison {max(runs)} en cours")
    return F['lines']


def provenance(ys):
    """De quoi refaire exactement cette page : empreinte de chaque fichier lu, version du code, versions des bibliothèques."""
    names = [os.path.join(RAW, f'{y}_LoL_esports_match_data_from_OraclesElixir.csv') for y in ys]
    names += [os.path.join(HERE, f'{k}_{y}.{e}') for y in ys for k, e in (('lp_games', 'csv.gz'), ('lp_timeline', 'csv.gz'), ('lr_ratings', 'csv'), ('lr_competitions', 'csv'))]
    names += [os.path.join(HERE, f) for f in ('leagues.json', 'lp_players.json', 'contracts.json', 'rosters_next.json', 'proj_lines.json')]
    sha = {}
    for f in names:
        if os.path.exists(f):
            with open(f, 'rb') as fh: sha[os.path.basename(f)] = hashlib.file_digest(fh, 'sha256').hexdigest()

    def git(*c):
        try: return subprocess.run(['git', '-C', HERE, *c], capture_output=True, text=True, check=True).stdout.strip()
        except (OSError, subprocess.CalledProcessError): return None
    # code modifié depuis le commit : les données du dépôt (json, csv), elles, sont décrites par leur empreinte
    dirty = git('status', '--porcelain', '--', '*.py')
    return {'commit': git('rev-parse', 'HEAD'), 'dirty': bool(dirty), 'pandas': pd.__version__, 'numpy': np.__version__, 'sources': sha}


def main():
    out = {'seasons': {}, 'facets': list(FACETS), 'style': STYLE, 'weights': WEIGHTS, 'tiers': TIER_NAMES,
           'region': META['region'], 'desc': META['desc'], 'pretty': PRETTY, 'source_note': META['source']}
    ys = [y for y in SEASONS if y != SEASONS[-1] or season_ready(y)]; LAST = ys[-1]
    runs = {y: season(y, start_levels(y)) for y in ys}
    # Échelle fixe : la conversion des points en note ne bouge pas d'une mise à jour à l'autre, sinon toutes les notes
    # glisseraient dès qu'un joueur change de ligue ou qu'un tournoi s'ajoute. On affiche ce que donne chaque saison : médiane
    # des ligues majeures (cible 80) et sommet (99,9e centile, cible 97,5 ; avant tassement). À recaler à la main (SCALE_A, SCALE_B) sur
    # la dernière saison entièrement jouée si le modèle change ou si l'écart dépasse 1 point. Recalée en décembre 2026
    # (étalement figé à 1) sur 2025 : médiane 80,0 et sommet 97,5.
    a, b = SCALE_A, SCALE_B
    for y, S in runs.items():
        ref = S['A'][S['A'].n >= 20]; maj = ref[ref.tier == 0].pts
        if not len(maj): continue
        med, top = maj.median(), ref.pts.quantile(0.999); b_ = 17.5 / (top - med)
        print(f'{y} : échelle fixe, médiane des ligues majeures {a + b * med:.1f} (cible 80), écart-type {b * maj.std():.1f}, sommet {a + b * top:.1f} (cible 97,5) ; recalée sur cette saison : SCALE_A {80 - b_ * med:.4f}, SCALE_B {b_:.6f}')
    out['scale'] = {'a': a, 'b': b}
    finals = {}   # notes finales de chaque saison (Rift Scout, mixte, unifiée), pour les droites de la saison suivante
    for y, S in runs.items():
        A, p = S['A'], S['p']
        E = event_table(S); form = form_table(S); recent = recent_table(S)
        LT, TT, ST = league_table(S), tier_table(S), stint_table(S)
        lg_by = {k: v for k, v in LT.groupby('pid')}
        tr_by = {k: v for k, v in TT.groupby('pid')}
        st_by = {k: v for k, v in ST.groupby('pid') if len(v) > 1}
        A = A[A.n >= MIN_GAMES].copy()
        A['note'] = [to_note(v, a, b) for v in A.pts]
        A['ne'] = [to_note(v + NOISE_C_RS / math.sqrt(k), a, b) - to_note(v, a, b) for v, k in zip(A.pts, A.n)]
        # Note mixte (bouton « Mixte » de la page) : moitié note Rift Scout, moitié note de LoL Ratings (régression sur l'écart d'or
        # joueur par joueur, pipeline/lr_ratings_<année>.csv, repris de results/ratings_<année>.csv du dépôt LoL-ratings). Les
        # points de LoL Ratings sont ramenés à l'échelle de la note (même moyenne et même écart-type sur les joueurs communs,
        # 15 parties ou plus). Jugé sur les transferts (tools/bench_transfers.py, novembre 2026, saison 2024 avec ses propres
        # niveaux de ligue) : log-loss +0,0024 en 2024 -> 2025, +0,0003 en 2025 -> 2026, -0,0001 en 2023 -> 2024 : pas mieux
        # que la note seule. Sans note LoL Ratings (petites ligues, peu de parties), la note mixte = la note.
        lr_path = os.path.join(HERE, f'lr_ratings_{y}.csv')
        A['nm'] = np.nan; lr_note = None; lr_k = None
        if os.path.exists(lr_path):
            lr = pd.read_csv(lr_path).set_index('pid').points
            pts_lr = lr.reindex(A.index)
            com = pts_lr.notna() & (A.n >= 15)
            if com.sum() > 200:
                lr_k = A.note[com].std() / pts_lr[com].std()
                lr_note = A.note[com].mean() + (pts_lr - pts_lr[com].mean()) * lr_k
                A['nm'] = ((A.note + lr_note) / 2).clip(1, 99)
                print(f'{y} : note mixte pour {int(A.nm.notna().sum())} joueurs')
        # Note unifiée (troisième calcul du bouton, pipeline/unified.py) : un seul modèle, joueur par joueur, où les
        # statistiques donnent le point de départ et les résultats des parties le corrigent. Son niveau en points est ramené
        # à l'échelle des points Rift Scout (même moyenne et même écart-type, joueurs à 15 parties ou plus), puis converti
        # en note comme eux. Marge (`nue`) : bruit de mesure, de combien la note bougerait avec un autre tirage des parties de
        # la saison (un écart-type, unified.NOISE_C / racine(parties), vérifié par tools/check_margins.py), convertie en
        # points de note au niveau du joueur (la conversion tasse le haut de l'échelle). Elle ne couvre pas l'erreur du modèle.
        U_ = unified.fit(S, start_levels(y), tier_of, {'with_se': False}, S['A'].Z)
        th = U_['theta'].reindex(A.index); ref_ = th.notna() & (A.n >= 15)
        if ref_.sum() < 20: ref_ = th.notna()      # tout début de saison : presque personne n'a encore 15 parties
        k_ = A.pts[ref_].std() / th[ref_].std(); m_ = A.pts[ref_].mean() - k_ * th[ref_].mean()
        A['nu'] = [to_note(m_ + k_ * v, a, b) if not pd.isna(v) else np.nan for v in th]
        sig_ = unified.NOISE_C / np.sqrt(A.n)
        A['nue'] = [to_note(m_ + k_ * (v + s), a, b) - to_note(m_ + k_ * v, a, b) if not pd.isna(v) else np.nan for v, s in zip(th, sig_)]
        finals[y] = A
        print(f'{y} : note unifiée pour {int(A.nu.notna().sum())} joueurs ({U_["games"]} parties), marge médiane {A.nue.median():.1f}')
        # Notes unifiée et mixte par événement (bouton de calcul, onglet classement filtré sur un événement, fiche).
        # Unifiée : niveau de saison + écart propre à l'événement, ramené vers 0 (unified.TAU_EVENT, réglé par
        # tools/check_event_unified.py : l'écart estimé sur une moitié des parties d'un événement prédit mieux l'autre moitié). Mixte : moitié note Rift Scout de l'événement, moitié note LoL
        # Ratings de la même compétition (results/competitions_<année>.csv, saison régulière et playoffs réunis), ou de saison.
        ev_d = unified.event_deltas(S, U_['theta'], U_['side'], unified.TAU_EVENT)
        lr_ev = lr_event_notes(y, A, p, lr_note, lr_k) if lr_note is not None else {}
        ev_by = {k: v for k, v in E.groupby('pid')}
        # Notes partielles (niveau de ligue, ligue, équipe, forme, période récente) dans les trois calculs : la page n'affiche
        # ni ne compare jamais une note Rift Scout avec une note mixte ou unifiée (tools/check_modes.py, pipeline/check.py).
        tn_ = lambda v: to_note(v, a, b)
        rs_sub = {'tier': {(x.tier, x.pid): tn_(x.pts) for x in TT.itertuples()}, 'league': {(x.league, x.pid): tn_(x.pts) for x in LT.itertuples()},
                  'stint': {(x.tid, x.pid): tn_(x.pts) for x in ST.itertuples()}, 'form': {('form', k): tn_(v) for k, v in form.items() if k in A.index},
                  'recent': {('recent', k): tn_(v) for k, v in recent.pts.items()}}
        to_uni = lambda v: to_note(m_ + k_ * v, a, b)
        d_all = unified.subset_deltas(S, U_['theta'], U_['side'], unified.TAU_EVENT, p.assign(key='all'))
        sub = {kd: mode_subnotes(S, kd, rs_sub[kd], U_['theta'], U_['side'], to_uni, lr_note, lr_ev, d_all if kd in ('tier', 'league', 'stint') else None)
               for kd in rs_sub}
        M = lambda kd, key, pid: [r1(v) if v is not None else None for v in sub[kd].get((key, pid), (None, None))]
        print(f'{y} : notes partielles mixte et unifiée', {kd: sum(v[1] is not None for v in d_.values()) for kd, d_ in sub.items()})
        champs = p.groupby(['pid', 'champion']).agg(n=('result', 'size'), w=('result', 'mean')).reset_index()
        ch_by = {k: v.sort_values(['n', 'champion'], ascending=[False, True], kind='stable').head(6) for k, v in champs.groupby('pid')}
        fac = list(FACETS)
        # centiles par poste et par niveau de ligue
        for f in fac + ['weak', 'strong']:
            A['pc_' + f] = A.groupby(['role', 'tier'])['p_' + f].rank(pct=True)
        A['pc_note'] = A.groupby(['role', 'tier']).pts.rank(pct=True)
        # Centiles de la seule part individuelle (sans le niveau de l'équipe) : ce qui distingue le joueur, à niveau
        # d'équipe égal. Les centiles des notes de facette (pc_*) répètent surtout le niveau de l'équipe (chez Gen.G, les
        # 8 facettes au-dessus du 70e centile ; dans une équipe faible, 5 sous le 30e) : les forces et points faibles de la
        # fiche se lisent donc sur ceux-ci.
        for f in fac: A['pi_' + f] = A.groupby(['role', 'tier'])['i_' + f].rank(pct=True)
        for nm in ('weak', 'strong'): A['pi_' + nm] = A.groupby(['role', 'tier'])[nm].rank(pct=True)
        A['pc_sd'] = 1 - A[A.n >= 15].groupby(['role', 'tier']).c_sd.rank(pct=True).reindex(A.index)
        A['pc_pool'] = A[A.n >= 15].groupby(['role', 'tier']).pool_eff.rank(pct=True).reindex(A.index)
        contracts, cmeta = match_contracts(A) if y == LAST else ({}, None)
        if cmeta:
            out['contracts'] = {'source': cmeta['source'], 'fetched': cmeta['fetched'], 'season': str(y), 'matched': len(contracts),
                                'free_until': str((p.date.max() + pd.Timedelta(days=75)).date())}
            print('contrats reliés :', len(contracts), 'sur', len(cmeta['contracts']))
        # âge : pour toutes les saisons (âge à la fin de la saison) ; pays, résidence et contrat seulement pour la saison en cours
        meta, lmeta = match_leaguepedia(A, pd.Timestamp.today() if y == LAST else p.date.max())
        ages = {k: v['age'] for k, v in meta.items()}
        if y != LAST: meta, lmeta = {}, None
        if lmeta:
            out['meta'] = {'season': str(y), 'fetched': lmeta['fetched'], 'matched': len(meta)}
            extra = {k: v['contract'] for k, v in meta.items() if v['contract'] and k not in contracts}
            contracts.update(extra)
            if 'contracts' in out: out['contracts']['matched'] = len(contracts); out['contracts']['from_leaguepedia'] = len(extra)
            print('fiches Leaguepedia reliées :', len(meta), '| contrats ajoutés :', len(extra))
        players = []
        for pid, r in A.rename_axis('pid').sort_values(['pts', 'pid'], ascending=[False, True], kind='stable').iterrows():
            evs = []
            if pid in ev_by:
                for _, e in ev_by[pid].sort_values(['start', 'event'], kind='stable').iterrows():
                    evs.append({'e': e.event, 'n': int(e.n), 'w': r1(e.win, 3), 'kda': r1((e.k + e.a) / max(e.d, 1), 2),
                                'note': r1(to_note(e.pts, a, b)), 'team': e.team, 'd': str(e.end.date()),
                                'sc': e.scope})
                    th_p = U_['theta'].get(pid)
                    if th_p is not None and not pd.isna(th_p):
                        evs[-1]['nu'] = r1(to_note(m_ + k_ * (th_p + ev_d.get((e.event, pid), 0.0)), a, b))
                    if lr_note is not None and not pd.isna(lr_note.get(pid, np.nan)):
                        evs[-1]['nm'] = r1(min(99, max(1, (to_note(e.pts, a, b) + lr_ev.get((e.event, pid), lr_note[pid])) / 2)))
            sz = S['Sz'].loc[pid] if pid in S['Sz'].index else None
            nl = r1(r.nl, 2)
            players.append({
                'id': pid.replace('oe:player:', ''), 'name': r['name'], 'team': r.team, 'tid': str(r.tid).replace('oe:team:', ''), 'league': r.league,
                'region': META['region'].get(r.league, 'Autre'), 'tier': int(r.tier), 'role': r.role, 'n': int(r.n),
                'note': r1(r.note), 'ne': r1(r['ne']), 'nm': r1(r.nm), 'nu': r1(r.nu), 'nue': r1(r.nue), 'pts': r1(r.pts, 0), 'team_lvl': r1(to_note(r['T'], a, b)), 'ind': r1(r.I, 2),
                'form': r1(to_note(form.get(pid, r.pts), a, b)), 'fm': M('form', 'form', pid), 'last': str(r.last_date.date()),
                'rc': [r1(to_note(recent.pts[pid], a, b)), int(recent.n[pid]), str(recent.start[pid].date()), recent.ev[pid], *M('recent', 'recent', pid)] if pid in recent.index else None,
                'f': [r1(to_note(r['p_' + f], a, b)) if not pd.isna(r['p_' + f]) else None for f in fac],
                'fp': [r1(r['pc_' + f], 3) for f in fac], 'fi': [r1(r['pi_' + f], 2) for f in fac], 'pc': r1(r.pc_note, 3),
                'wi': r1(r.pi_weak, 2), 'si': r1(r.pi_strong, 2),
                'weak': r1(to_note(r.p_weak, a, b)) if not pd.isna(r.p_weak) else None, 'weak_pc': r1(r.pc_weak, 3),
                'strong': r1(to_note(r.p_strong, a, b)) if not pd.isna(r.p_strong) else None, 'strong_pc': r1(r.pc_strong, 3),
                'clutch': r1(r.clutch, 2), 'big_n': int(r.big_n), 'reg': r1(r.pc_sd, 3), 'pool': r1(r.pc_pool, 3),
                'pool_n': int(r.pool_n), 'pool_eff': r1(r.pool_eff),
                's': [r1(v, 2) for v in sz.values] if sz is not None else None,
                'st': {'win': r1(r.win, 3), 'kda': r1((r.k + r.a) / max(r.d, 1), 2), 'kp': r1(r.kp, 3), 'dpm': r1(r.dpm, 0), 'dsh': r1(r.dsh, 3),
                       'gsh': r1(r.gsh, 3), 'gd15': r1(r.gd15, 0), 'cd15': r1(r.cd15), 'xd15': r1(r.xd15, 0), 'cspm': r1(r.cspm, 2),
                       'vspm': r1(r.vspm, 2), 'dpg': r1(r.dpg, 2), 'fb': r1(r.fb, 3),
                       'wd': r1(r.wd_share, 3), 'jgp': r1(r.jgp, 3) if r.wdn >= 10 else None, 'objp': r1(r.objp, 3) if r.wdn >= 10 else None, 'tl': int(r.wdn)},
                'now': r.team_last if str(r.tid_last).replace(REMANIEE, '') != str(r.tid).replace(REMANIEE, '') else None, 'off': int(r.off_role),
                'tm': [[t_.team, t_.lg if isinstance(t_.lg, str) else None, int(t_.n), r1(to_note(t_.pts, a, b)), str(t_.start.date()), str(t_.end.date()), r1(t_.win, 3), *M('stint', t_.tid, pid)]
                       for t_ in st_by[pid].itertuples()] if pid in st_by else None,
                'tr': {str(int(x.tier)): [r1(to_note(x.pts, a, b)), int(x.n), x.team, x.league, *M('tier', x.tier, pid)] for x in tr_by[pid].itertuples()} if pid in tr_by else {},
                'tse': r1(half_margin(r['T'], r.T_se, a, b)),
                'lg': {l.league: [r1(to_note(l.pts, a, b)), int(l.n), l.team, r1(l.win, 3), *M('league', l.league, pid)] for l in lg_by[pid].itertuples()} if pid in lg_by else {},
                'c': contracts.get(pid), 'age': ages.get(pid), 'cty': meta.get(pid, {}).get('cty'), 'res': meta.get(pid, {}).get('res'), 'ev': evs,
                'ch': [[c.champion, int(c.n), r1(c.w, 2)] for _, c in ch_by.get(pid, pd.DataFrame()).iterrows()],
                **({'nl': nl} if nl else {}),
            })
        # équipes : effectif des 12 dernières parties
        t = S['t']; teams = []
        tl = t.sort_values(['date', 'gameid'], kind='stable').groupby('tid').agg(name=('teamname', 'last'), last=('date', 'max'), n=('gameid', 'nunique'), win=('result', 'mean'))
        for tid, tr in tl.iterrows():
            if str(tid).endswith(REMANIEE): continue
            lg = S['team_recent'].get(tid, S['team_home'].get(tid))
            if not isinstance(lg, str) or tr.n < 8: continue
            gids = t[t.tid == tid].sort_values(['date', 'gameid'], kind='stable').gameid.tail(12)
            q = p[(p.tid == tid) & p.gameid.isin(gids)]
            ros = q.groupby(['role', 'pid']).size().reset_index(name='k').sort_values(['k', 'pid'], kind='stable').groupby('role').pid.last()
            teams.append({'tid': str(tid).replace('oe:team:', ''), 'name': tr['name'], 'league': lg, 'tier': tier_of(lg),
                          'region': META['region'].get(lg, 'Autre'), 'lvl': r1(to_note(S['R'][tid], a, b)), 'se': r1(half_margin(S['R'][tid], S['R_se'][tid], a, b)), 'n': int(tr.n), 'win': r1(tr.win, 3),
                          'last': str(tr['last'].date()),
                          'roster': {ro: ros[ro].replace('oe:player:', '') for ro in ROLES if ro in ros.index and ros[ro] in A.index}})
        # équipe présente au dernier segment de sa ligue (sinon : invitée sur un seul segment ou reléguée en cours d'année,
        # comme Los Ratones et Karmine Corp Blue en LEC Winter 2026) ; le power ranking ne montre que celles-là
        # dernier segment = l'événement de ligue qui commence le plus tard parmi ceux qui réunissent au moins la moitié des
        # équipes de la ligue (une finale à quatre, « VCS Finals », n'en est pas un)
        lg_q = p[p.scope == 'ligue']
        evs_ = lg_q.groupby(['league', 'event']).agg(start=('date', 'min'), teams=('tid', 'nunique')).reset_index()
        evs_['all'] = evs_.league.map(lg_q.groupby('league').tid.nunique())
        last_ev = evs_[evs_.teams >= 0.5 * evs_['all']].sort_values(['start', 'event'], kind='stable').groupby('league').event.last()
        fin = lg_q[lg_q.event == lg_q.league.map(last_ev)].groupby('league').tid.agg(lambda x: {str(v).replace('oe:team:', '') for v in x})
        for t_ in teams: t_['end'] = t_['tid'] in fin.get(t_['league'], set())
        # Power ranking « fin de saison » : niveau réestimé sur les parties jouées depuis le début du dernier segment de sa
        # ligue (playoffs, qualifications et tournois qui suivent compris), même modèle que les notes d'événement (le niveau
        # de saison ne sert que de point de départ, SD_EVENT). Une lecture de l'état en fin d'année, pas une meilleure
        # prédiction : un niveau par trimestre ou la période récente des joueurs ne prédisent pas mieux la suite (PRODUCT.md).
        # Et nombre de parties contre une équipe d'une autre ligue (0 : niveau situé par sa ligue seulement).
        cut = evs_[evs_.event.isin(set(last_ev.values))].set_index('league').start
        g_ = p.drop_duplicates(['gameid', 'tid'])[['gameid', 'tid', 'opp', 'date', 'side', 'result', 'team_gd']].copy()
        team_home = S["team_home"]; c_own = g_.tid.map(team_home).map(cut); c_opp = g_.opp.map(team_home).map(cut)
        lim = pd.concat([c_own, c_opp], axis=1).max(axis=1)
        g_['event'] = np.where(lim.notna() & (g_.date >= lim), 'fin', 'avant')
        lv_ = event_levels(g_, R_full := S['R'], S['side'], S['gold'])
        n_fin = g_[g_.event == 'fin'].groupby('tid').gameid.nunique()
        h_ = g_.tid.map(team_home); ho_ = g_.opp.map(team_home)
        n_x = g_[h_.notna() & ho_.notna() & (h_ != ho_)].groupby('tid').gameid.nunique()
        for t_ in teams:
            k_ = next((x for x in R_full.index if str(x).replace('oe:team:', '') == t_['tid']), None)
            t_['nx'] = int(n_x.get(k_, 0)) if k_ is not None else 0
            if k_ is not None and n_fin.get(k_, 0) >= 8 and ('fin', k_) in lv_:
                t_['rc'] = [r1(to_note(lv_[('fin', k_)], a, b)), int(n_fin[k_]), str(cut.get(team_home.get(k_)).date()) if pd.notna(cut.get(team_home.get(k_))) else None]
        out['seasons'][str(y)] = {
            'players': players, 'teams': teams,
            'leagues': {l: r1(to_note(v, a, b)) for l, v in S['lvl'].items()},
            'games': int(p.gameid.nunique()), 'from': str(p.date.min().date()), 'to': str(p.date.max().date()),
        }
        print(y, 'joueurs', len(players), 'équipes', len(teams), 'parties', p.gameid.nunique(), 'avantage côté bleu', round(S['side'], 3))
        if y == LAST:
            out['next'] = next_rosters(S, A, teams, y)
    lines = projection_lines(runs, finals)
    if lines:
        for calc, L in lines.items():
            col = CALCS[calc]; L['prev'] = PREV_WEIGHT[col]
            L['win'] = {'note': WIN_NOTE[col], 'pts': WIN_PTS[col], 'maj': r1(WIN_NOTE[col] / L['maj']['b'], 4), 'low': r1(WIN_NOTE[col] / L['low']['b'], 4)}
            print(f'note attendue la saison suivante ({calc}) : majeure', L['maj'], '| montée', L['low'], '| saison d\'avant', L['prev'], '| victoire', L['win'])
        out['proj'] = {calc: L['low'] for calc, L in lines.items()}   # onglet Cracks : droite « montée » de chaque calcul
        out['win'] = {calc: L['win'] for calc, L in lines.items()}    # pentes de victoire, aussi pour le Scouting (sans effectifs annoncés)
        out['next']['lines'] = lines
        with open(LINES, encoding='utf-8') as f: out['next']['pair'] = json.load(f)['pair']   # saisons de réglage des droites (check.py)
    out.setdefault('meta', {}).update(provenance(ys))
    txt = json.dumps(out, ensure_ascii=False, separators=(',', ':'), allow_nan=False)   # un NaN arrête le calcul ici
    with open(OUT, 'w', encoding='utf-8') as f: f.write(txt)
    print('écrit', OUT, os.path.getsize(OUT) // 1000, 'Ko')
    return runs, out


if __name__ == '__main__':
    main()
