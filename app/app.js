/* Rift Scout V5 — page statique, sans dépendance. Données : window.DATA (voir pipeline/build.py).
   Plan du fichier : 1. données et calculs · 2. relief et composants · 3. classement · 4. fiches · 5. adresse et historique ·
   6. scouting · 7. cracks · 8. équipes · 9. transferts · 10. cartes image · 11. méthode · 12. recherche rapide · 13. événements */
(function () {
  'use strict';
  /* ============================================================ 1. données et calculs */
  const D = window.DATA;
  const ROLES = ['Top', 'Jungle', 'Mid', 'ADC', 'Support'];
  const FAC = D.facets;
  const FLABEL = { lane: 'Phase de lane', early: 'Début de partie', fight: 'Teamfight', carry: 'Dégâts', eco: 'Farm et or', vision: 'Vision', safe: 'Survie', obj: 'Objectifs' };
  /* un jungler n'a pas de lane : pour lui, la même mesure (or, XP et camps face à son vis-à-vis) porte un autre nom */
  const JG = { label: 'Avance à 15 min', say: 'prend l\'avance sur le jungler adverse (or, XP et camps à 15 min)', low: 'en retard sur le jungler adverse à 15 min' };
  const fLabel = (f, role) => (f === 'lane' && role === 'Jungle' ? JG.label : FLABEL[f]);
  const fSay = (f, role) => (f === 'lane' && role === 'Jungle' ? JG.say : FSAY[f]);
  const fLow = (f, role) => (f === 'lane' && role === 'Jungle' ? JG.low : FLOW[f]);
  const FSHORT = { lane: 'Lane', early: 'Début', fight: 'TF', carry: 'Dég.', eco: 'Or', vision: 'Vis.', safe: 'Surv.', obj: 'Obj.' };
  const FSAY = {
    lane: 'gagne sa lane (or, XP et sbires à 15 min)', early: 'pèse dans les 15 premières minutes', fight: 'présent et efficace dans les combats',
    carry: 'gros dégâts pour son poste', eco: 'farm et revenus élevés', vision: 'contrôle de la vision', safe: 'meurt peu', obj: 'son équipe prend les objectifs neutres'
  };
  const FLOW = {
    lane: 'souvent en retard à 15 min', early: 'peu d\'impact en début de partie', fight: 'moins présent dans les combats', carry: 'peu de dégâts pour son poste',
    eco: 'farm et revenus en retrait', vision: 'vision en retrait', safe: 'meurt beaucoup', obj: 'son équipe cède les objectifs neutres'
  };
  const TIERS = D.tiers;
  const ROLE_PL = { Top: 'tops', Jungle: 'junglers', Mid: 'mids', ADC: 'ADC', Support: 'supports' };
  const TIER_OF = ['de ligue majeure', 'de deuxième niveau', 'de troisième niveau'];
  const TIER_ALL = ['ligues majeures', 'deuxième niveau', 'troisième niveau'];
  const CALC_NAME = { rift: 'Rift Scout', mix: 'Mixte', uni: 'Unifiée' };
  const LAST = Object.keys(D.seasons).sort().pop();
  const $ = (s, el) => (el || document).querySelector(s);
  const h = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmt = (x, d) => (x == null ? '–' : Number(x).toLocaleString('fr-FR', { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }));
  const pctTxt = (x) => (x == null ? '–' : fmt(x * 100, 0) + ' %');
  const lgName = (l) => D.pretty[l] || l;
  const tn = (s) => String(s == null ? '' : s).replace(/\s*#?remaniee/ig, '');   // équipe remaniée : le suffixe interne ne s'affiche jamais
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const plain = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const nInt = (x) => Math.round(x);
  /* contrats : seulement pour la saison à laquelle la base de Riot correspond */
  const CT = D.contracts || null;
  const hasCT = () => !!CT && state.season === CT.season;
  const isFree = (p) => !!p.c && p.c <= CT.free_until;
  const cDate = (d, long) => new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', long ? { day: 'numeric', month: 'long', year: 'numeric' } : { month: 'short', year: 'numeric' });
  const cShort = (p) => (!hasCT() || !p.c ? '' : isFree(p) ? `<em class="free">fin de contrat ${cDate(p.c)}</em>` : `<em class="signed">contrat ${cDate(p.c)}</em>`);
  /* âge, pays, résidence (Leaguepedia) : même règle, seulement pour la saison correspondante */
  const hasMeta = () => !!D.meta && state.season === D.meta.season;
  const PAYS = { 'South Korea': 'Corée du Sud', 'China': 'Chine', 'Brazil': 'Brésil', 'United States': 'États-Unis', 'Poland': 'Pologne', 'Germany': 'Allemagne', 'France': 'France', 'Vietnam': 'Vietnam', 'Turkey': 'Turquie', 'Spain': 'Espagne',
    'Czech Republic': 'Tchéquie', 'Taiwan': 'Taïwan', 'Argentina': 'Argentine', 'Greece': 'Grèce', 'Netherlands': 'Pays-Bas', 'Canada': 'Canada', 'Italy': 'Italie', 'Mexico': 'Mexique', 'Portugal': 'Portugal', 'Sweden': 'Suède', 'Denmark': 'Danemark',
    'Japan': 'Japon', 'Chile': 'Chili', 'United Kingdom': 'Royaume-Uni', 'Belgium': 'Belgique', 'Colombia': 'Colombie', 'Finland': 'Finlande', 'Peru': 'Pérou', 'Romania': 'Roumanie', 'Serbia': 'Serbie', 'Australia': 'Australie', 'Bulgaria': 'Bulgarie',
    'Egypt': 'Égypte', 'Slovakia': 'Slovaquie', 'Norway': 'Norvège', 'Russia': 'Russie', 'Tunisia': 'Tunisie', 'Hungary': 'Hongrie', 'Hong Kong': 'Hong Kong', 'Venezuela': 'Venezuela', 'Austria': 'Autriche', 'Croatia': 'Croatie',
    'Philippines': 'Philippines', 'Switzerland': 'Suisse', 'Thailand': 'Thaïlande', 'Slovenia': 'Slovénie', 'Ukraine': 'Ukraine', 'Lithuania': 'Lituanie', 'Morocco': 'Maroc', 'Algeria': 'Algérie', 'Saudi Arabia': 'Arabie saoudite', 'Ireland': 'Irlande', 'Israel': 'Israël', 'Latvia': 'Lettonie', 'Estonia': 'Estonie', 'New Zealand': 'Nouvelle-Zélande', 'Uruguay': 'Uruguay', 'Ecuador': 'Équateur', 'Iceland': 'Islande', 'Lebanon': 'Liban', 'Jordan': 'Jordanie', 'Malaysia': 'Malaisie', 'Singapore': 'Singapour', 'Indonesia': 'Indonésie' };
  Object.assign(PAYS, { 'Mongolia': 'Mongolie', 'North Macedonia': 'Macédoine du Nord', 'Albania': 'Albanie', 'Syria': 'Syrie', 'Montenegro': 'Monténégro', 'Moldova': 'Moldavie', 'Palestine': 'Palestine', 'Cambodia': 'Cambodge', 'Georgia': 'Géorgie', 'Bosnia and Herzegovina': 'Bosnie-Herzégovine', 'Mauritius': 'Maurice', 'Faroe Islands': 'Îles Féroé', 'Republic of Ireland': 'Irlande', 'Costa Rica': 'Costa Rica', 'Dominican Republic': 'République dominicaine', 'Guatemala': 'Guatemala', 'Kuwait': 'Koweït', 'United Arab Emirates': 'Émirats arabes unis', 'Andorra': 'Andorre', 'Honduras': 'Honduras' });
  /* drapeaux : code du pays, écrit en lettres régionales Unicode (sous Windows, le navigateur montre le code à deux lettres) */
  const ISO = { 'South Korea': 'KR', 'China': 'CN', 'Brazil': 'BR', 'United States': 'US', 'Poland': 'PL', 'Germany': 'DE', 'France': 'FR', 'Vietnam': 'VN', 'Turkey': 'TR', 'Spain': 'ES', 'Czech Republic': 'CZ', 'Taiwan': 'TW', 'Argentina': 'AR', 'Greece': 'GR', 'Netherlands': 'NL', 'Canada': 'CA', 'Italy': 'IT', 'Mexico': 'MX', 'Portugal': 'PT', 'Sweden': 'SE', 'Denmark': 'DK', 'Japan': 'JP', 'Chile': 'CL', 'United Kingdom': 'GB', 'Belgium': 'BE', 'Colombia': 'CO', 'Finland': 'FI', 'Peru': 'PE', 'Romania': 'RO', 'Serbia': 'RS', 'Australia': 'AU', 'Bulgaria': 'BG', 'Egypt': 'EG', 'Slovakia': 'SK', 'Norway': 'NO', 'Russia': 'RU', 'Tunisia': 'TN', 'Hungary': 'HU', 'Hong Kong': 'HK', 'Venezuela': 'VE', 'Austria': 'AT', 'Croatia': 'HR', 'Philippines': 'PH', 'Switzerland': 'CH', 'Thailand': 'TH', 'Slovenia': 'SI', 'Ukraine': 'UA', 'Lithuania': 'LT', 'Morocco': 'MA', 'Algeria': 'DZ', 'Saudi Arabia': 'SA', 'Ireland': 'IE', 'Republic of Ireland': 'IE', 'Israel': 'IL', 'Latvia': 'LV', 'Estonia': 'EE', 'New Zealand': 'NZ', 'Uruguay': 'UY', 'Ecuador': 'EC', 'Iceland': 'IS', 'Lebanon': 'LB', 'Jordan': 'JO', 'Malaysia': 'MY', 'Singapore': 'SG', 'Indonesia': 'ID', 'Mongolia': 'MN', 'North Macedonia': 'MK', 'Albania': 'AL', 'Syria': 'SY', 'Montenegro': 'ME', 'Moldova': 'MD', 'Palestine': 'PS', 'Cambodia': 'KH', 'Georgia': 'GE', 'Bosnia and Herzegovina': 'BA', 'Mauritius': 'MU', 'Faroe Islands': 'FO', 'Costa Rica': 'CR', 'Dominican Republic': 'DO', 'Guatemala': 'GT', 'Kuwait': 'KW', 'United Arab Emirates': 'AE', 'Andorra': 'AD', 'Honduras': 'HN' };
  const RESID = { 'EMEA': 'EMEA', 'North America': 'Amérique du Nord', 'Brazil': 'Brésil', 'Asia Pacific': 'Asie-Pacifique', 'Korea': 'Corée', 'China': 'Chine', 'Vietnam': 'Vietnam', 'Latin America': 'Amérique latine' };
  const pays = (c) => PAYS[c] || c, resid = (r) => RESID[r] || r;
  const hasAge = () => S.players.some((p) => p.age);
  const ageTxt = (p) => (p.age ? `, ${p.age} ans` : '');
  const cMatch = (p, v) => !v || !hasCT() || (v === 'free' ? isFree(p) : v === 'signed' ? !!p.c && !isFree(p) : !p.c);

  const TIER_IN = ['ligue majeure', 'deuxième niveau', 'troisième niveau'];
  const state = {
    view: 'rank', calc: 'rift', season: LAST,
    role: '', tier: '0', region: '', league: '', event: '', contract: '', basis: 'season', sortBy: 'note', minG: 15, q: '', shown: 100,
    pw: { tier: '0', region: '', league: '', basis: 'season', shown: 100 },
    tr: { league: '' },
    sc: { tid: null, role: 'Mid', plan: {}, tryTier: {}, ref: null, wait: null, q: '', sort: 'score', reach: true, contract: '', maxAge: 0, res: '', tier: '', region: '', league: '', minNote: 0, minG: 20, shown: 60,
      cr: { role: '', maxAge: 22, region: '', deep: false, minG: 15, contract: '', fresh: false, all: false, noAge: false, shown: 60 } }
  };
  let S, byId, med, lgCache = {};

  /* note affichée : Rift Scout, mixte (moitié Rift Scout, moitié LoL Ratings) ou unifiée (un seul modèle, champ nu). Toutes les
     notes de joueur suivent le bouton : saison, événements, niveau de ligue (tr), ligue (lg), équipe (tm), forme, période
     récente (rc) ; la note Rift Scout reste dans note0, pour le profil par facette (facettes, weakside, strongside : des
     notes Rift Scout, qui ne se comparent qu'à note0). Sans note du calcul choisi, la note Rift Scout est affichée. */
  function invNote(n) { const x = n <= 88 ? n : 88 + 11 * Math.atanh(Math.min((n - 88) / 11, 0.999)); return (x - D.scale.a) / D.scale.b; }
  function applyCalc() {
    const mix = state.calc === 'mix', uni = state.calc === 'uni';
    const pick = (rs, m, u) => (mix && m != null ? m : uni && u != null ? u : rs);
    for (const y in D.seasons) {
      const P = D.seasons[y].players;
      for (const p of P) {
        if (p.note0 === undefined) { p.note0 = p.note; p.pts0 = p.pts; }
        const m = mix && p.nm != null, u = uni && p.nu != null;
        const alt = m ? p.nm : u ? p.nu : null;
        p.note = alt != null ? alt : p.note0; p.pts = alt != null ? invNote(alt) : p.pts0;
        for (const e of p.ev) {   // notes par événement : même calcul que la note de saison quand il existe pour cet événement
          if (e.note0 === undefined) e.note0 = e.note;
          const ea = mix && e.nm != null ? e.nm : uni && e.nu != null ? e.nu : null;
          e.note = ea != null ? ea : e.note0;
        }
        // notes partielles : [note, …, mixte, unifiée] ; i = place de la note, j = place de la mixte (unifiée juste après)
        const sw = (v, i, j) => { if (!v) return; if (v._rs === undefined) v._rs = v[i]; v[i] = pick(v._rs, v[j], v[j + 1]); };
        for (const k in p.tr) sw(p.tr[k], 0, 4);
        for (const k in p.lg) sw(p.lg[k], 0, 4);
        sw(p.rc, 0, 4);
        if (p.tm) for (const t of p.tm) sw(t, 3, 7);
        if (p.form0 === undefined) p.form0 = p.form;
        p.form = pick(p.form0, p.fm && p.fm[0], p.fm && p.fm[1]);
      }
      // égalités départagées par l'ordre des données (points Rift Scout) : l'ordre ne dépend pas des calculs affichés avant
      if (P[0] && P[0]._i === undefined) P.forEach((p, i) => { p._i = i; });
      P.sort((a, b) => b.note - a.note || a._i - b._i);
    }
    document.documentElement.dataset.calc = state.calc;
  }
  function load() {
    S = D.seasons[state.season]; lgCache = {};   // références de ligue : propres à une saison et à un calcul
    byId = new Map(S.players.map((p) => [p.id, p]));
    med = {};
    for (const p of S.players) { const k = p.role + p.tier; (med[k] = med[k] || []).push(p); }
    for (const k in med) {
      const arr = med[k]; const m = FAC.map((_, i) => median(arr.map((p) => p.f[i]).filter((v) => v != null)));
      med[k] = { f: m, note: median(arr.map((p) => p.note)) };
    }
  }
  /* signe de l'écart à son équipe : part individuelle exacte en Rift Scout, note du calcul choisi moins niveau d'équipe sinon */
  const gapInd = (p) => (state.calc === 'rift' ? p.ind : p.note - p.team_lvl);
  function median(a) { if (!a.length) return null; a = a.slice().sort((x, y) => x - y); const m = a.length >> 1; return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2; }

  /* couleur d'une note : l'or est réservé aux notes de 90 et plus, le reste se lit en trois tons d'encre */
  const noteCls = (n) => (n >= 90 ? 't-gold' : n >= 80 ? 't-hi' : n >= 60 ? 't-mid' : 't-low');
  function evNote(p, ev) { const e = p.ev.find((x) => x.e === ev); return e || null; }

  /* ------------------------------------------------------------ style de jeu */
  // indices du vecteur s : 0 or, 1 dégâts, 2 part des kills, 3 kills+assists à 15, 4 participation à 15, 5 morts, 6 dégâts subis, 7 vision, 8 farm, 9 champions carry, 10 champions tank
  const ARCH = {
    Top: [['Carry de side lane', [0, 1, 9], []], ['Tank de première ligne', [6, 10], [1]], ['Weakside solide', [], [0, 5, 4]], ['Bagarreur de début de partie', [3, 4, 2], []]],
    Jungle: [['Jungler carry', [0, 1, 8], []], ['Facilitateur', [7, 4], [0]], ['Agresseur précoce', [3, 2], []], ['Jungler de première ligne', [6, 10], [1]]],
    Mid: [['Carry principal', [0, 1, 2], []], ['Contrôle et farm', [8], [5, 3]], ['Faiseur de jeu', [3, 4], [8]], ['Mid utilitaire', [7], [0, 1]]],
    ADC: [['Hypercarry', [0, 1, 8], []], ['Agressif en lane', [3, 2, 4], []], ['Sûr, tourné vers la fin de partie', [8], [5, 3]], ['ADC utilitaire', [7], [0, 1]]],
    Support: [['Engage, première ligne', [6, 10], []], ['Protecteur', [], [6, 10, 5]], ['Faiseur de jeu', [3, 4], []], ['Contrôle de vision', [7], [3]]]
  };
  function archetype(p) {
    if (!p.s) return null;
    let best = null, bv = 0.45;
    for (const [name, plus, minus] of ARCH[p.role]) {
      const v = (plus.reduce((a, i) => a + p.s[i], 0) - minus.reduce((a, i) => a + p.s[i], 0)) / (plus.length + minus.length);
      if (v > bv) { bv = v; best = name; }
    }
    return best || 'Profil équilibré';
  }
  function styleDist2(a, b) { let d = 0; for (let i = 0; i < a.s.length; i++) { const x = a.s[i] - b.s[i]; d += x * x; } return d; }
  function similarity(a, b) { if (!a.s || !b.s) return null; return 100 * Math.exp(-styleDist2(a, b) / 18); }

  /* ------------------------------------------------------------ forces / faiblesses */
  function insights(p) {
    const plus = [], minus = [], w = D.weights[p.role];
    const grp = ROLE_PL[p.role] + ' ' + TIER_OF[p.tier];
    // Forces et points faibles : lus sur la seule part individuelle de chaque facette (fi), à niveau d'équipe égal.
    // Les notes de facette, elles, contiennent le niveau de l'équipe : chez Gen.G, toutes seraient des forces.
    const fi = p.fi || p.fp;
    const idx = FAC.map((f, i) => i).filter((i) => fi[i] != null && (w[FAC[i]] > 0 || FAC[i] === 'obj'));
    idx.slice().sort((a, b) => fi[b] - fi[a]).slice(0, 3).forEach((i) => {
      if (fi[i] >= 0.7) plus.push(`<b>${fLabel(FAC[i], p.role)}</b> : ${fSay(FAC[i], p.role)} (${topTxt(fi[i])} des ${grp}, à niveau d'équipe égal)`);
    });
    idx.slice().sort((a, b) => fi[a] - fi[b]).slice(0, 2).forEach((i) => {
      if (fi[i] <= 0.3) minus.push(`<b>${fLabel(FAC[i], p.role)}</b> : ${fLow(FAC[i], p.role)} (${Math.max(1, Math.round(fi[i] * 100))}e centile des ${grp}, à niveau d'équipe égal)`);
    });
    // weakside / strongside : seulement avec les chronologies (sans elles, en LPL, la mesure ne se retrouve pas d'une saison à l'autre)
    if (p.wi != null && p.si != null && p.st && p.st.tl >= 10) {
      if (p.wi >= 0.8 && p.wi >= p.si) plus.push(`<b>Weakside</b> : tient sa lane quand son jungler joue ailleurs (${topTxt(p.wi)}, à niveau d'équipe égal)`);
      if (p.si >= 0.8 && p.si > p.wi) plus.push(`<b>Strongside</b> : convertit l'aide reçue en avance et en dégâts (${topTxt(p.si)}, à niveau d'équipe égal)`);
      if (p.wi <= 0.2) minus.push('<b>Weakside</b> : souffre quand son jungler joue ailleurs');
      if (p.si <= 0.2) minus.push('<b>Strongside</b> : convertit peu l\'aide reçue');
    }
    // « grands matchs » (playoffs et international contre saison régulière) n'est plus présenté comme une force ou un point
    // faible : l'écart ne se retrouve pas d'une saison à l'autre (corrélation -0,01 et -0,08), c'est du bruit.
    if (p.reg != null && p.reg >= 0.8) plus.push('<b>Régularité</b> : niveau très stable d\'une partie à l\'autre');
    if (p.reg != null && p.reg <= 0.15) minus.push('<b>Régularité</b> : niveau très variable d\'une partie à l\'autre');
    if (p.pool != null && p.pool >= 0.85) plus.push(`<b>Pool de champions</b> : large (${p.pool_n} champions joués)`);
    if (p.pool != null && p.pool <= 0.12) minus.push(`<b>Pool de champions</b> : étroit (${p.pool_n} champions joués)`);
    return { plus, minus };
  }
  function topTxt(pc) { const t = Math.max(1, Math.round((1 - pc) * 100)); return t <= 50 ? `top ${t} %` : `${t}e centile`; }

  /* Trois façons de noter, jamais mélangées :
       - par défaut, la note de toute la saison ; les filtres (niveau, région, ligue) ne font que choisir les joueurs,
         d'après leur ligue actuelle, sans rien changer à leur note ;
       - ligue choisie + « parties de la ligue seulement » : la note sur ces seules parties, pour tous ceux qui y ont joué ;
       - événement choisi : la note de l'événement, pour les joueurs retenus par les autres filtres. */
  function filtered(ignoreRole) {
    const q = state.q.trim().toLowerCase();
    const only = state.basis === 'only';
    const lgOnly = !!state.league && !state.event && only;
    // niveau de ligue choisi : on ajoute ceux qui y ont joué sans que ce soit leur niveau principal, notés sur ces seules parties
    const pass = !q && state.tier !== '' && !state.league && !state.event && state.basis === 'season';
    const trOf = (p) => { const v = pass && p.tier !== +state.tier && p.tr && p.tr[state.tier]; return v && v[1] >= state.minG && (!state.region || D.region[v[3]] === state.region) ? v : null; };
    let L = S.players.filter((p) =>
      (ignoreRole || !state.role || p.role === state.role) && (trOf(p) ? cMatch(p, state.contract) :
      (q || state.tier === '' || p.tier === +state.tier) &&
      (!state.region || p.region === state.region) &&
      (!state.league || p.league === state.league || !!p.lg[state.league]) && cMatch(p, state.contract) &&
      (q || (lgOnly ? (p.lg[state.league] || [0, 0])[1] : p.n) >= state.minG) &&
      (!q || p.name.toLowerCase().includes(q) || p.team.toLowerCase().includes(q))));
    if (pass && L.some(trOf)) L = L.map((p) => { const v = trOf(p); return v ? Object.assign({ _e: { note: v[0], n: v[1], team: v[2], lg: v[3], tierOnly: true } }, p) : p; }).sort((a, b) => (b._e ? b._e.note : b.note) - (a._e ? a._e.note : a.note));
    if (state.event) {
      L = L.map((p) => ({ p, e: evNote(p, state.event) })).filter((x) => x.e);
      if (only) return L.sort((a, b) => b.e.note - a.e.note).map((x) => Object.assign({ _e: x.e }, x.p));
      L = L.map((x) => x.p);                 // les participants, avec leur note de saison ou de période récente
    }
    if (lgOnly) {
      L = L.filter((p) => p.lg[state.league]).map((p) => { const v = p.lg[state.league]; return Object.assign({ _e: { note: v[0], n: v[1], team: v[2], w: v[3] } }, p); });
      return L.sort((a, b) => b._e.note - a._e.note);
    }
    // période récente : dernier split de ligue de chaque joueur et tout ce qu'il a joué ensuite
    if (state.basis === 'recent') return L.filter((p) => p.rc).map((p) => Object.assign({ _e: { note: p.rc[0], n: p.rc[1], recent: true } }, p)).sort((a, b) => b._e.note - a._e.note);
    return L;
  }

  /* ============================================================ 2. relief et composants
     Le relief d'un joueur est tiré de ses huit facettes : chaque facette est une direction, son écart à la moyenne des huit
     donne la portée du terrain dans cette direction. La note donne l'altitude du sommet, donc le nombre de courbes. */
  const RM = window.matchMedia('(prefers-reduced-motion:reduce)');
  const cssv = (k) => getComputedStyle(document.documentElement).getPropertyValue(k).trim();
  const rgb = (c) => { const x = c.replace('#', ''); return [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16)); };
  function radii(f, ref, gain) {
    const v = f.filter((x) => x != null), m = ref == null ? mean(v) : ref;
    return f.map((x) => (x == null || m == null ? 0.8 : clamp(0.8 + (x - m) * (gain || 0.04), 0.36, 1.06)));
  }
  /* courbe fermée passant par les huit facettes ; b la rapproche du cercle, près du sommet */
  function ring(r, R0, b) {
    const m = mean(r), n = r.length, z = (x) => Math.round(x * 10) / 10;
    const pt = r.map((v, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n, q = R0 * (v * (1 - b) + m * b); return [Math.cos(a) * q, Math.sin(a) * q]; });
    const g = (i) => pt[(i + n) % n], k = 0.18;
    let d = `M${z(pt[0][0])} ${z(pt[0][1])}`;
    for (let i = 0; i < n; i++) { const a = g(i - 1), p = g(i), q = g(i + 1), c = g(i + 2); d += `C${z(p[0] + (q[0] - a[0]) * k)} ${z(p[1] + (q[1] - a[1]) * k)} ${z(q[0] - (c[0] - p[0]) * k)} ${z(q[1] - (c[1] - p[1]) * k)} ${z(q[0])} ${z(q[1])}`; }
    return d + 'z';
  }
  /* mini-relief des listes : de deux à cinq courbes selon la note */
  function mini(p, note) {
    const r = radii(p.f), K = clamp(Math.round(note / 20), 2, 5); let s = '';
    for (let k = 0; k < K; k++) { const t = k / (K - 1); s += `<path d="${ring(r, 94 * (1 - t * 0.7), t * 0.7)}"/>`; }
    return `<svg class="mini" viewBox="-100 -100 200 200" aria-hidden="true">${s}</svg>`;
  }
  /* Terrain éclairé, dessiné dans un canvas : altitude = réunion des sommets, courbes de niveau, ombrage venant du nord-ouest.
     peaks : [{ x, y, R, h (0 à 1), r (portées), c (couleur) }], en pixels CSS. */
  function terrainField(W, H, peaks) {
    const st = clamp(Math.min(...peaks.map((p) => p.R)) / 14, 2, 5), nx = Math.ceil(W / st) + 2, ny = Math.ceil(H / st) + 2, N = nx * ny;
    const h = new Float32Array(N), gx = new Float32Array(N), gy = new Float32Array(N), cr = new Float32Array(N), cg = new Float32Array(N), cb = new Float32Array(N);
    const Q = peaks.map((p) => Object.assign({ m: mean(p.r) }, p));
    for (let j = 0, o = 0; j < ny; j++) for (let i = 0; i < nx; i++, o++) {
      const x = i * st, y = j * st; let s = 0, w = 0, R = 0, G = 0, B = 0;
      for (const p of Q) {
        const dx = x - p.x, dy = y - p.y, q = Math.hypot(dx, dy) / p.R; if (q > 9) continue;
        const t = ((Math.atan2(dy, dx) / (2 * Math.PI) + 0.25) * 8 + 8) % 8, k = Math.floor(t), u = t - k, a = p.r[(k + 7) % 8], b = p.r[k % 8], c = p.r[(k + 1) % 8], d = p.r[(k + 2) % 8];
        let rr = b + 0.5 * u * (c - a + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)));
        const e = q < 1 ? (1 - q) * 0.75 : Math.min(0.85, (q - 1) * 0.3); rr = rr * (1 - e) + p.m * e;
        const v = p.h / (1 + 1.1 * Math.pow(q / rr, 1.8)), v3 = v * v * v, v6 = v3 * v3;
        s += v3; w += v6; R += v6 * p.c[0]; G += v6 * p.c[1]; B += v6 * p.c[2];
      }
      h[o] = Math.cbrt(s); if (w) { cr[o] = R / w; cg[o] = G / w; cb[o] = B / w; }
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const o = j * nx + i, l = i ? o - 1 : o, r = i < nx - 1 ? o + 1 : o, t = j ? o - nx : o, b = j < ny - 1 ? o + nx : o;
      gx[o] = (h[r] - h[l]) / ((r - l) * st); gy[o] = (h[b] - h[t]) / ((b - t) / nx * st);
    }
    return { st, nx, W, H, h, gx, gy, cr, cg, cb, Z: Math.min(...peaks.map((p) => p.R)) * 1.5 };
  }
  function paintField(cv, F, scale, k, sty) {
    const w = Math.round(F.W * scale), hh = Math.round(F.H * scale), ctx = cv.getContext('2d');
    if (cv.width !== w || cv.height !== hh) { cv.width = w; cv.height = hh; }
    const im = ctx.createImageData(w, hh), D8 = im.data, { st, nx, h, gx, gy, cr, cg, cb } = F, NL = 18, base = sty.base, ln = sty.line, dark = sty.dark;
    const A = dark ? 0.8 : 0.5, UP = dark ? 1.05 : 0.3, DOWN = dark ? 0.8 : 0.12, TINT = dark ? 0 : 0.95, Z = F.Z * k;
    for (let y = 0, o = 0; y < hh; y++) {
      const fy = (y + 0.5) / scale / st, j = fy | 0, v = fy - j;
      for (let x = 0; x < w; x++, o += 4) {
        const fx = (x + 0.5) / scale / st, i = fx | 0, u = fx - i, q = j * nx + i, a = (1 - u) * (1 - v), b = u * (1 - v), c = (1 - u) * v, d = u * v, q1 = q + 1, q2 = q + nx, q3 = q2 + 1;
        const H = (h[q] * a + h[q1] * b + h[q2] * c + h[q3] * d) * k, X = gx[q] * a + gx[q1] * b + gx[q2] * c + gx[q3] * d, Y = gy[q] * a + gy[q1] * b + gy[q2] * c + gy[q3] * d;
        const g = Math.hypot(X, Y) * k * NL, L = H * NL, n = Math.round(L), dist = Math.abs(L - n) / (g + 1e-6), big = n % 4 === 0;
        const nX = X * Z, nY = Y * Z, sh = (nX * 0.5 + nY * 0.6 + 0.62) / Math.sqrt(1 + nX * nX + nY * nY) - 0.62;
        let t = clamp((H - 0.1) / 0.85, 0, 1); t = t * t * (3 - 2 * t) * A;
        const la = clamp(((big ? 1.25 : 0.7) * 0.5 - dist) * scale + 0.5, 0, 1) * (n > 0 ? (big ? 0.55 : 0.34) * clamp(0.3 + H, 0, 1) : 0) * (dark ? 0.8 : 1.15), lum = 1 + sh * (sh > 0 ? UP : DOWN);
        for (let z = 0; z < 3; z++) {
          const col = z === 0 ? cr : z === 1 ? cg : cb, C = col[q] * a + col[q1] * b + col[q2] * c + col[q3] * d;
          let p = (base[z] * (1 - t) + C * t) * lum; if (sh < 0) p += (C * 0.72 - p) * -sh * TINT * Math.min(1, t * 3);   // en clair, l'ombre prend la couleur du poste plutôt que du gris
          const l = dark ? ln[z] * 0.55 + C * 0.45 : C * 0.6;
          D8[o + z] = p * (1 - la) + l * la;
        }
        D8[o + 3] = 255;
      }
    }
    ctx.putImageData(im, 0, 0);
  }
  const terrainStyle = () => ({ base: rgb(cssv('--s1')), line: rgb(cssv('--ink')), dark: document.documentElement.dataset.theme !== 'light' });
  const DPR = () => Math.min(2, window.devicePixelRatio || 1);
  const roleRgb = (r) => rgb(cssv('--' + r.toLowerCase()));
  const peakH = (n) => clamp((n - 30) / 66, 0.3, 1.02);
  /* une seule animation d'arrivée : le terrain se lève au premier affichage */
  let risen = false;
  function terrain(cv, W, H, peaks, rise) {
    if (W < 10 || H < 10 || !peaks.length) return;
    const F = terrainField(W, H, peaks), sty = terrainStyle(), end = () => paintField(cv, F, DPR(), 1, sty), id = (cv._run = (cv._run || 0) + 1);
    if (!rise || RM.matches || document.hidden) return end();
    const t0 = performance.now(), step = (t) => {
      if (cv._run !== id) return;
      const x = clamp((t - t0) / 850, 0, 1); if (x >= 1) return end();
      paintField(cv, F, 1, 0.08 + 0.92 * (1 - Math.pow(1 - x, 3)), sty); requestAnimationFrame(step);
    };
    paintField(cv, F, 1, 0.08, sty); requestAnimationFrame(step);
  }

  /* icônes de poste : la carte de la Faille, avec la zone du poste en plein */
  const GL = {
    Top: '<path class="on" d="M4 20V4h16"/>', Mid: '<path class="on" d="M4 20 20 4"/>', ADC: '<path class="on" d="M4 20h16V4"/>',
    Jungle: '<path class="fi" d="M7 6.500v7l7-7zM17 17.500v-7l-7 7z"/>', Support: '<path class="on" d="M4 20h7"/><circle class="fi" cx="17" cy="17" r="4.200"/>'
  };
  const roleIc = (r) => `<svg class="ri r-${r}" viewBox="0 0 24 24" aria-hidden="true"><rect class="off" x="4" y="4" width="16" height="16"/>${GL[r]}</svg>`;
  const IC = {
    search: '<circle cx="11" cy="11" r="6.500"/><path d="m16 16 4.500 4.500"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>', link: '<path d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.500 1.500M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.500-1.500"/>',
    image: '<path d="M12 4v11m-4-4 4 4 4-4M5 19.500h14"/>', go: '<path d="m9.500 6 6 6-6 6"/>', filter: '<path d="M4 7h10m4 0h2M4 17h2m4 0h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
    sheet: '<path d="M7 4h10v16H7zM10 9h4M10 13h4"/>'
  };
  const ic = (k) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${IC[k]}</svg>`;
  const flag = (p) => { const c = ISO[p.cty]; return c ? `<span class="flag" role="img" title="${h(pays(p.cty))}" aria-label="${h(pays(p.cty))}">${String.fromCodePoint(...[...c].map((x) => 127397 + x.charCodeAt(0)))}</span>` : ''; };
  const num = (n, cls) => `<span class="num ${cls || ''} ${noteCls(n)}">${nInt(n)}</span>`;
  const sgn = (d) => (d > 0.05 ? '+' : d < -0.05 ? '−' : '') + fmt(Math.abs(d), 1);
  const dCls = (d) => (d > 0.05 ? 'up' : d < -0.05 ? 'down' : 'flat');
  const X30 = (n) => clamp((n - 30) / 69 * 100, 0, 100);   // échelle commune de toutes les barres de note : 30 à 99
  /* barre de niveau, avec la zone de marge autour de la note */
  const lvBar = (n, m) => `<span class="lvb" aria-hidden="true"><i style="width:${X30(n)}%"></i>${m ? `<u style="left:${X30(n - m)}%;width:${X30(n + m) - X30(n - m)}%"></u>` : ''}</span>`;
  /* profil : huit barres. Hauteur = écart de la facette à la note Rift Scout du joueur, en couleur quand elle la dépasse */
  function strip(p) {
    return '<span class="strip" aria-hidden="true">' + p.f.map((v, i) => (v == null ? '<i class="nul"></i>' :
      `<i class="${v >= p.note0 ? 'hi' : ''}" title="${fLabel(FAC[i], p.role)} : ${nInt(v)}" style="height:${clamp(58 + (v - p.note0) * 5.5, 14, 100)}%"></i>`)).join('') + '</span>';
  }
  /* notes par événement, dans l'ordre de la saison et dans le calcul choisi */
  function spark(p) {
    const E = p.ev.slice().sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0)); if (E.length < 2) return '<span class="spark"></span>';
    const v = E.map((e) => e.note), lo = Math.min(...v), hi = Math.max(...v), sp = Math.max(6, hi - lo), pt = v.map((x, i) => [2 + i * 52 / (v.length - 1), 17 - (x - lo) / sp * 14].map((z) => z.toFixed(1)));
    return `<svg class="spark" viewBox="0 0 58 20" aria-hidden="true"><polyline points="${pt.map((x) => x.join(',')).join(' ')}"/><circle cx="${pt[pt.length - 1][0]}" cy="${pt[pt.length - 1][1]}" r="2.400"/></svg>`;
  }
  const opt = (v, txt, sel) => `<option value="${h(v)}"${v === sel ? ' selected' : ''}>${h(txt)}</option>`;

  /* ============================================================ 3. classement */
  /* équipe à montrer sur une ligne de la liste, et mention d'un changement d'équipe en cours de saison */
  function teamLine(p) {
    if (p._e && p._e.tierOnly) return `${h(tn(p._e.team))}, ${h(lgName(p._e.lg))}<span class="moved">, noté sur ses seules parties de ${TIER_IN[+state.tier]} ; aussi ${h(tn(p.team))} (${h(lgName(p.league))})</span>`;
    if (p._e && p._e.team && !p._e.recent) return h(tn(p._e.team)) + ', ' + h(state.event || lgName(state.league));
    const inLg = state.league && p.lg[state.league];
    if (inLg && p.league !== state.league) return `${h(tn(inLg[2]))}, ${h(lgName(state.league))}<span class="moved">, puis ${h(tn(p.team))} (${h(lgName(p.league))})</span>`;
    let txt = `${h(tn(p.team))}, ${h(lgName(p.league))}`;
    if (p.tm && p.tm.length > 1) { const i = p.tm.findIndex((t) => t[0] === p.team); if (i > 0) txt = `${txt}<span class="moved">, avant ${h(tn(p.tm[i - 1][0]))}</span>`; }   // parcours trié par date de début
    if (p.now) txt += `<span class="moved">, puis ${h(tn(p.now))}</span>`;
    return txt;
  }
  function scopeLabel() {
    const parts = [];
    if (state.basis === 'recent') parts.push((state.event ? `joueurs de ${state.event}` : state.league ? lgName(state.league) : '') + (state.event || state.league ? ', ' : '') + recentLbl().toLowerCase());
    else if (state.event) parts.push(state.basis === 'only' ? state.event : `joueurs de ${state.event}, sur toute la saison`);
    else if (state.league) parts.push(state.basis === 'only' ? `${lgName(state.league)}, parties de ${lgName(state.league)} seulement` : lgName(state.league));
    else if (state.region) parts.push(state.region);
    else if (state.tier !== '') parts.push(['ligues majeures', 'deuxième niveau', 'troisième niveau'][+state.tier]);
    else parts.push('toutes ligues');
    return parts.join(', ');
  }
  function frDate(d) { return new Date(d + 'T12:00:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' }); }
  /* « Période récente » pour la saison en cours, « Fin de saison » pour une saison terminée (même calcul) */
  const recentLbl = () => (state.season === Object.keys(D.seasons).sort().pop() ? 'Période récente' : 'Fin de saison');
  /* Tri par note prudente : la note moins sa marge due au nombre de parties (ne, ou nue en mode unifié). Seulement pour la note de
     saison ; une ligne notée sur les seules parties d'un niveau de ligue a la marge de saison du même calcul, élargie en proportion
     de 1/racine(parties). Le meilleur cinq ne change pas. */
  const prudentOn = () => state.sortBy === 'prudent' && state.basis === 'season';
  function margeOf(p) {
    const m = state.calc === 'uni' && p.nue != null ? p.nue : p.ne;
    return m != null && p._e && p._e.tierOnly ? m * Math.sqrt(p.n / p._e.n) : m;
  }
  const prudentVal = (p) => { const m = margeOf(p); return (p._e ? p._e.note : p.note) - (m == null ? 0 : m); };
  /* bouton « Filtres (N) » : N critères du panneau qui s'écartent du réglage de départ */
  function badge(ctl, tests) {
    const n = tests.filter(Boolean).length, b = document.querySelector(`[aria-controls=${ctl}]`);
    b.innerHTML = ic('filter') + `<span>Filtres${n ? ` (${n})` : ''}</span>`; b.classList.toggle('on', n > 0);
  }
  const press = (box, test) => $(box).querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', test(b)));

  /* Le meilleur cinq : cinq sommets d'une même carte. Le terrain est redessiné seulement si les joueurs, les notes, le thème ou la
     taille changent. */
  let fiveNow = [], fiveKey = '';
  function renderFive() {
    const L = filtered(true), el = $('#five');
    el.hidden = $('#five-head').hidden = !!state.q.trim() || !L.length;   // recherche d'un nom : le meilleur cinq n'a pas de sens
    fiveNow = ROLES.map((r) => { const p = L.find((x) => x.role === r); return p ? { p, r, n: p._e ? p._e.note : p.note } : { r }; });
    $('#five-in').innerHTML = fiveNow.map(({ p, r, n }) => {
      if (!p) return `<button class="pk" disabled><span class="pk-role">${roleIc(r)}<span>${r}</span></span><span class="pk-none">Aucun joueur</span></button>`;
      const e = p._e, m = e ? null : margeOf(p), d = e ? e.note - p.note : p.rc ? p.rc[0] - p.note : null;
      return `<button class="pk r-${r}" data-p="${p.id}"><span class="pk-role">${roleIc(r)}<span>${r}</span></span>${num(n, 'pk-note')}
        <span class="pk-id"><b style="--len:${Math.max(5, p.name.length)}">${h(p.name)}</b><span class="pk-team">${flag(p)} ${h(tn((e && e.team) || p.team))}, ${h(lgName((e && e.lg) || p.league))}</span>
        <span class="pk-meta">${e ? e.n : p.n} parties${m ? ` <span>± ${fmt(m, 1)}</span>` : ''}${d == null ? '' : ` <span class="${tCls(d)}" title="${e ? 'Écart avec sa note de saison' : recentLbl() + ' par rapport à la saison'}">${sgn(d)}</span>`}</span></span></button>`;
    }).join('');
    $('#five-title').textContent = 'Le meilleur cinq';
    $('#five-scope').textContent = scopeLabel() + (state.basis === 'season' && !state.event ? ', saison ' + state.season : '');
    $('#five-sub').textContent = `${fmt(S.games)} parties, du ${frDate(S.from)} au ${frDate(S.to)} ${S.to.slice(0, 4)}. Chaque direction du relief est une facette du joueur ; plus il monte, plus la note est haute.`;
    drawFive();
  }
  function drawFive(force) {
    const el = $('#five'), W = el.clientWidth, H = el.clientHeight; if (el.hidden || !W) return;
    const key = [W, H, DPR(), document.documentElement.dataset.theme, ...fiveNow.map((x) => (x.p ? x.p.id + x.n : '-'))].join(); if (key === fiveKey && !force) return;
    fiveKey = key;
    const cw = W / 5, on = fiveNow.map((x, i) => [x, i]).filter(([x]) => x.p), small = W < 700;
    terrain($('#five-map'), W, H, on.map(([x, i]) => ({ x: (i + 0.5) * cw, y: H * (small ? 0.47 : 0.43), R: Math.min(cw * (small ? 0.46 : 0.39), H * 0.36), h: peakH(x.n), r: radii(x.p.f), c: roleRgb(x.r) })), !risen);
    risen = true;
  }
  const tCls = (d) => (d >= 1.5 ? 'up' : d <= -1.5 ? 'down' : 'flat');
  /* tendance d'une ligne : période récente (dernier split et la suite) face à la saison, ou écart de la note partielle à la saison */
  const trendOf = (p) => (p._e ? p._e.note - p.note : p.rc ? p.rc[0] - p.note : null);
  function sortRows(L) {
    const by = (f) => L.map((p, i) => [f(p), i, p]).sort((x, y) => y[0] - x[0] || x[1] - y[1]).map((x) => x[2]);
    if (prudentOn()) return by(prudentVal);
    if (state.sortBy === 'trend') return by((p) => { const d = trendOf(p); return d == null ? -99 : d; });
    if (state.sortBy === 'end' && hasCT()) return by((p) => (p.c ? -Date.parse(p.c) / 864e5 : -1e9));
    return L;
  }
  const RESET_LINK = '<button class="link" data-reset>Réinitialiser</button>';   // dans la ligne de compte, dès qu'un filtre s'écarte du départ
  function syncRankControls() {
    $('#f-contract').disabled = !hasCT(); $('#f-contract').value = hasCT() ? state.contract : '';
    $('#f-region').value = state.region; $('#f-league').value = state.league; $('#f-event').value = state.event; $('#f-min').value = state.minG;
    if ($('#f-q').value !== state.q) $('#f-q').value = state.q;
    press('#f-roles', (b) => b.dataset.role === state.role); press('#f-tiers', (b) => b.dataset.tier === state.tier && !state.league && !state.event);
    const partial = state.event || state.league ? [['only', (state.event || lgName(state.league)) + ' seulement']] : [];
    $('#f-basis').innerHTML = [['season', 'Toute la saison'], ['recent', recentLbl()], ...partial].map(([v, t]) => opt(v, t, state.basis)).join('');
    $('#f-sort').innerHTML = [['note', 'Note'], ...(state.basis === 'season' ? [['prudent', 'Note prudente']] : []), ['trend', state.basis === 'season' ? 'Forme récente' : 'Écart avec la saison'], ...(hasCT() ? [['end', 'Fin de contrat']] : [])].map(([v, t]) => opt(v, t, state.sortBy)).join('');
    if (!$('#f-sort').value) $('#f-sort').value = 'note';
    $('#th-trend').textContent = state.basis === 'season' ? (recentLbl() === 'Période récente' ? 'Récent' : 'Fin de saison') : 'Écart saison';
    badge('f-adv', [state.region, state.league, state.event, hasCT() && state.contract, state.minG !== (state.event ? 0 : 15)]);
  }
  function renderRank() {
    syncRankControls(); renderFive();
    const pru = prudentOn(), q = state.q.trim(), L = sortRows(filtered(false)), el = $('#rows');
    $('#rank-legend').hidden = !pru;
    const nPass = L.filter((p) => p._e && p._e.tierOnly).length, cap = (t) => t[0].toUpperCase() + t.slice(1);
    const who = state.event ? 'Participants de ' + state.event : state.league ? 'Passés par ' + lgName(state.league) : q ? 'Tous les niveaux de ligue' : state.region || cap(state.tier === '' ? 'toutes ligues' : TIER_ALL[+state.tier]);
    const on = state.basis === 'recent' ? recentLbl() + ' ' + state.season : state.basis === 'only' && (state.event || state.league) ? (state.event || lgName(state.league)) + ' seulement' : 'Saison ' + state.season;
    $('#count').innerHTML = `<b>${L.length ? `${fmt(L.length)} joueur${L.length > 1 ? 's' : ''}` : 'Aucun joueur'}</b><span>${h(who)}</span><span class="xs">${h(on)}</span><span class="calc-tag xs">Calcul ${CALC_NAME[state.calc]}</span>${nPass ? `<span title="Noté${nPass > 1 ? 's' : ''} sur ${nPass > 1 ? 'leurs' : 'ses'} seules parties de ce niveau">dont ${nPass} de passage</span>` : ''}`;
    if (state.role || state.tier !== '0' || state.region || state.league || state.event || (hasCT() && state.contract) || state.basis !== 'season' || state.sortBy !== 'note' || state.minG !== 15 || q) $('#count').insertAdjacentHTML('beforeend', RESET_LINK);
    $('#count-more').textContent = q ? 'La recherche porte sur tous les niveaux, sans minimum de parties.' : '';
    if (!L.length) {
      el.innerHTML = q ? `<div class="none"><p>Aucun joueur ni équipe ne correspond à « ${h(q)} » avec ces filtres.</p><p class="acts"><button class="btn solid" data-clearq>Effacer la recherche</button><button class="btn" data-reset>Réinitialiser les filtres</button></p></div>`
        : '<div class="none"><p>Aucun joueur ne correspond à ces filtres. Élargissez le niveau de ligue ou baissez le nombre minimum de parties.</p><p class="acts"><button class="btn solid" data-reset>Réinitialiser les filtres</button></p></div>';
      return;
    }
    const mT = state.calc === 'mix' ? 'Marge due au nombre de parties, mesurée sur la note Rift Scout' : 'Marge due au nombre de parties : un écart-type, en points de note';
    el.innerHTML = L.slice(0, state.shown).map((p, i) => {
      const e = p._e, n = e ? e.note : p.note, g = e ? e.n : p.n, d = trendOf(p), mg = !e || e.tierOnly ? margeOf(p) : null;
      const dTxt = d == null ? '–' : sgn(d), dT = e ? 'Écart avec sa note sur toute la saison' : recentLbl() + ' (dernier split et ce qui a suivi) par rapport à la saison';
      return `<button class="row r-${p.role}" data-p="${p.id}"><span class="rank">${i + 1}</span>${mini(p, n)}
        <span class="who"><b>${flag(p)}<span>${h(p.name)}</span></b><small class="m-meta">${roleIc(p.role)}${p.role}, ${g} parties</small><small class="w-team">${teamLine(p)}${ageTxt(p)} ${cShort(p)}</small></span>
        <span class="pos">${roleIc(p.role)}<span>${p.role}</span></span>
        <span class="nt">${num(n)}${lvBar(n, mg)}<small title="${mT}">${mg == null ? '' : '± ' + fmt(mg, 1)}</small></span>
        ${strip(p)}<span class="trend ${d == null ? 'flat' : tCls(d)}" title="${dT}">${spark(p)}<b>${dTxt}</b></span><span class="games">${g}</span>
        <span class="m-ind">${pru ? `<b>${fmt(prudentVal(p), 1)}</b><small>prudente</small>` : `<b class="${d == null ? 'flat' : tCls(d)}">${dTxt}</b><small>${e ? 'écart' : 'récent'}</small>`}</span>${ic('go')}</button>`;
    }).join('') + (L.length > state.shown ? '<button class="more" id="more">Afficher 100 joueurs de plus</button>' : '');
  }
  function fillSelects() {
    const leagues = {}, regions = new Set(), events = {};
    for (const p of S.players) {
      leagues[p.league] = p.tier; regions.add(p.region);
      for (const e of p.ev) events[e.e] = (events[e.e] || { n: 0, sc: e.sc, d: e.d }), events[e.e].n++, events[e.e].d = e.d > events[e.e].d ? e.d : events[e.e].d;
    }
    const lgOpts = (sel) => '<option value="">Toutes</option>' + [0, 1, 2].map((t) => `<optgroup label="${TIERS[t]}">` +
      Object.keys(leagues).filter((l) => leagues[l] === t).sort((a, b) => (S.leagues[b] || 0) - (S.leagues[a] || 0))
        .map((l) => `<option value="${h(l)}"${l === sel ? ' selected' : ''}>${h(lgName(l))}${D.desc[l] && lgName(l) === l ? ' (' + h(D.desc[l]) + ')' : ''}</option>`).join('') + '</optgroup>').join('');
    const rgOpts = (sel) => '<option value="">Toutes</option>' + [...regions].sort().map((r) => `<option${r === sel ? ' selected' : ''}>${h(r)}</option>`).join('');
    $('#f-league').innerHTML = lgOpts(state.league); $('#f-region').innerHTML = rgOpts(state.region);
    $('#p-league').innerHTML = lgOpts(state.pw.league); $('#p-region').innerHTML = rgOpts(state.pw.region);
    $('#s-league').innerHTML = lgOpts(state.sc.league); $('#s-region').innerHTML = rgOpts(state.sc.region);
    const rs = {}; for (const p of S.players) if (p.res) rs[p.res] = (rs[p.res] || 0) + 1;
    $('#s-res').innerHTML = '<option value="">Toutes</option>' + Object.keys(rs).sort((a, b) => rs[b] - rs[a]).map((r) => `<option value="${h(r)}"${r === state.sc.res ? ' selected' : ''}>${h(resid(r))}</option>`).join('');
    const evs = Object.keys(events).filter((e) => events[e].n >= 20);
    const grp = (sc) => evs.filter((e) => events[e].sc === sc).sort((a, b) => (sc === 'monde' ? events[b].n - events[a].n : sc === 'ligue' ? (a.split(',')[0].split(' ')[0].localeCompare(b.split(',')[0].split(' ')[0]) || events[a].d.localeCompare(events[b].d)) : a.localeCompare(b)));
    const og = (label, sc) => { const L = grp(sc); return L.length ? `<optgroup label="${label}">` + L.map((e) => `<option${e === state.event ? ' selected' : ''}>${h(e)}</option>`).join('') + '</optgroup>' : ''; };
    $('#f-event').innerHTML = '<option value="">Saison entière</option>' + og('Tournois internationaux', 'monde') + og('Tournois entre ligues d\'une même région', 'region') + og('Coupes et qualifications régionales', 'coupe') + og('Ligues, par segment', 'ligue');
    if (state.event && !events[state.event]) state.event = '';
  }

  /* ============================================================ 4. fiches
     Contexte d'ouverture : la ligne cliquée montre une note partielle (événement, ligue, niveau, période récente), la fiche
     celle de la saison. Les deux sont rappelées en tête de fiche. alt : note partielle dans le calcul choisi, si elle existe. */
  function ctxMake(kind, key) {
    const cap = (t) => t[0].toUpperCase() + t.slice(1);
    const label = kind === 'ev' ? key : kind === 'rc' ? recentLbl() : kind === 'lg' ? lgName(key) + ' seulement' : cap(TIER_IN[+key] || '');
    return { kind, key, label, season: state.season };
  }
  function ctxOf(id) {
    const p = byId.get(id), sc = state.sc; if (!p) return null;
    if (state.view === 'rank') {
      if (state.event && state.basis === 'only') return evNote(p, state.event) ? ctxMake('ev', state.event) : null;
      if (state.basis === 'recent') return p.rc ? ctxMake('rc', null) : null;
      if (state.league) return state.basis === 'only' && p.lg[state.league] ? ctxMake('lg', state.league) : null;
      return !state.q.trim() && state.tier !== '' && p.tier !== +state.tier && p.tr && p.tr[state.tier] ? ctxMake('tr', state.tier) : null;
    }
    if (state.view === 'scout') return sc.tier !== '' && !sc.league && p.tier !== +sc.tier && p.tr && p.tr[sc.tier] ? ctxMake('tr', sc.tier) : null;
    if (state.view !== 'cracks') return null;
    const x = cracks().find((y) => y.p === p);
    return x && x.n !== p.n ? ctxMake('tr', String(x.tier)) : null;
  }
  function ctxResolve(p, c) {
    if (!c || c.season !== state.season) return null;
    const of = (v) => (v ? { label: c.label, n: v[1], note: v[0], rs: v._rs, alt: state.calc === 'mix' ? v[4] : v[5] } : null);
    if (c.kind === 'ev') { const e = evNote(p, c.key); return e ? { label: c.label, n: e.n, note: e.note, rs: e.note0, alt: state.calc === 'mix' ? e.nm : e.nu } : null; }
    if (c.kind === 'rc') return of(p.rc);
    if (c.kind === 'lg') return of(p.lg && p.lg[c.key]);
    if (c.kind === 'tr') return of(p.tr && p.tr[c.key]);
    return null;
  }
  /* jamais deux calculs côte à côte : si l'une des deux notes manque dans le calcul choisi, les deux sont données en Rift Scout */
  function ctxHtml(p, c) {
    c = ctxResolve(p, c);
    if (!c) return '';
    const s = state.calc === 'mix' ? p.nm : p.nu, same = state.calc !== 'rift' && s != null && c.alt != null;
    const a = same || state.calc === 'rift' ? c.note : c.rs, b = same || state.calc === 'rift' ? p.note : p.note0;
    const cell = (l, n, g) => `<span>${l} : <b class="num ${noteCls(n)}">${nInt(n)}</b> sur ${g} partie${g > 1 ? 's' : ''}</span>`;
    return `<p class="ctx">${cell(h(c.label), a, c.n)}${cell('Saison ' + state.season, b, p.n)}<small>Deux périmètres, un même calcul : ${CALC_NAME[same ? state.calc : 'rift']}.</small></p>`;
  }
  const sheetBar = (name) => `<div class="sheet-bar"><b class="sb-name" aria-hidden="true">${h(name)}</b><button class="btn" data-copy aria-label="Copier le lien">${ic('link')}<span>Copier le lien</span></button><button class="btn" data-card aria-label="Exporter en PNG">${ic('image')}<span>Exporter en PNG</span></button><button class="btn" data-close aria-label="Fermer la fiche">${ic('close')}<span>Fermer</span></button></div>`;
  /* barre d'une note : remplissage, repère vertical (médiane ou note de saison), et joueur comparé */
  const railBar = (v, ref, cmp, hi) => `<span class="bar${hi ? ' hi' : ''}"><i style="width:${X30(v)}%"></i>${ref != null ? `<u style="left:${X30(ref)}%"></u>` : ''}${cmp != null ? `<s style="left:${X30(cmp)}%"></s>` : ''}</span>`;

  /* L'instrument de la fiche : relief du joueur, octagramme des huit facettes et arc de la note dans une même figure.
     viewBox 400 × 340, centre (200, 168), rayon du relief 92 : le terrain du canvas dessous utilise les mêmes valeurs. */
  const INS = { w: 400, h: 340, x: 200, y: 168, R: 92 };
  function instrument(p) {
    const r = radii(p.f), w = D.weights[p.role], pt = (a, q) => [INS.x + Math.cos(a) * q, INS.y + Math.sin(a) * q].map((z) => +z.toFixed(1)), ang = (i) => -Math.PI / 2 + i * Math.PI / 4;
    const deg = (n) => (138 + 264 * clamp((n - 40) / 60, 0, 1)) * Math.PI / 180, arc = (a, b, q) => { const [x1, y1] = pt(a, q), [x2, y2] = pt(b, q); return `M${x1} ${y1}A${q} ${q} 0 ${b - a > Math.PI ? 1 : 0} 1 ${x2} ${y2}`; };
    const m = margeOf(p), A = 124;
    const ticks = [50, 60, 70, 80, 90].map((t) => { const [x1, y1] = pt(deg(t), A - 7), [x2, y2] = pt(deg(t), A - 13); return `<path class="tk${t === 90 ? ' au' : ''}" d="M${x1} ${y1}L${x2} ${y2}"/>`; }).join('');
    const nodes = p.f.map((v, i) => {
      if (v == null) return '';
      const a = ang(i), [nx, ny] = pt(a, INS.R * r[i]), [lx, ly] = pt(a, A + 15), c = Math.cos(a), an = Math.abs(c) < 0.1 ? 'middle' : c > 0 ? 'start' : 'end', wt = w[FAC[i]] || 0, sn = Math.sin(a), dy = sn < -0.9 ? -13 : sn > 0.9 ? 10 : 0;
      return `<g class="fx" data-fac="${i}"><path class="sp" d="M${INS.x} ${INS.y}L${nx} ${ny}"/><circle class="nd" cx="${nx}" cy="${ny}" r="${(2.6 + wt * 13).toFixed(1)}"/><circle class="hit" cx="${nx}" cy="${ny}" r="16"/>
        <text x="${lx}" y="${ly + dy}" text-anchor="${an}">${i === 0 && p.role === 'Jungle' ? 'À 15 min' : FMID[FAC[i]]}</text><text class="v${v >= 90 ? ' au' : ''}" x="${lx}" y="${ly + dy + 16.5}" text-anchor="${an}">${nInt(v)}</text></g>`;
    }).join('');
    return `<svg class="ins" viewBox="0 0 ${INS.w} ${INS.h}" role="img" aria-label="Note ${nInt(p.note)} sur 100. Facettes : ${FAC.map((f, i) => fLabel(f, p.role) + ' ' + nInt(p.f[i])).join(', ')}">
      <path class="arc0" d="${arc(deg(40), deg(100), A)}"/><path class="arc1${p.note >= 90 ? ' au' : ''}" d="${arc(deg(40), deg(p.note), A)}"/>${m ? `<path class="arcm" d="${arc(deg(p.note - m), deg(p.note + m), A + 7)}"/>` : ''}${ticks}${nodes}</svg>`;
  }
  const FMID = { lane: 'Lane', early: 'Début', fight: 'Teamfight', carry: 'Dégâts', eco: 'Farm et or', vision: 'Vision', safe: 'Survie', obj: 'Objectifs' };
  function drawSheetMap() {
    const cv = $('#sheet-map'), fig = cv && $('.figure'), p = cur && cur.p && byId.get(cur.p); if (!cv || !p) return;
    const box = cv.parentElement.getBoundingClientRect(), f = fig.getBoundingClientRect(), k = f.width / INS.w;
    terrain(cv, Math.round(box.width), Math.round(box.height), [{ x: f.left - box.left + INS.x * k, y: f.top - box.top + INS.y * k, R: INS.R * k, h: peakH(p.note), r: radii(p.f), c: roleRgb(p.role) }]);
  }
  function origin(p, m) {
    const g = p.note - p.team_lvl, se = p.tse || 0, pts = [p.team_lvl - se, p.team_lvl + se, p.note, m.note], lo = Math.floor(Math.min(...pts) - 3), hi = Math.min(100, Math.ceil(Math.max(...pts) + 3)), x = (v) => clamp((v - lo) / (hi - lo) * 100, 0, 100);
    const near = Math.abs(x(m.note) - x(p.team_lvl)) < 16;
    return `<p class="eq"><span><small>Niveau de son équipe</small>${fmt(p.team_lvl, 1)}${se ? ` <em>± ${fmt(se, 1)}</em>` : ''}</span><i aria-hidden="true">${g >= 0 ? '+' : '−'}</i><span class="${gapInd(p) >= 0 ? 'up' : 'down'}"><small>Écart individuel</small>${fmt(Math.abs(g), 1)}</span><i aria-hidden="true">=</i><span><small>Note ${CALC_NAME[state.calc]}</small><b class="${noteCls(p.note)}">${fmt(p.note, 1)}</b></span></p>
      <div class="ori" aria-hidden="true"><span class="ori-t"><i class="se" style="left:${x(p.team_lvl - se)}%;width:${x(p.team_lvl + se) - x(p.team_lvl - se)}%"></i><i class="gap ${g >= 0 ? 'g' : 'l'}" style="left:${x(Math.min(p.note, p.team_lvl))}%;width:${Math.abs(x(p.note) - x(p.team_lvl))}%"></i><u style="left:${x(m.note)}%"></u><i class="tm" style="left:${x(p.team_lvl)}%"></i><i class="me" style="left:${x(p.note)}%"></i></span>
      <span class="ori-l"><small>${lo}</small><small>${hi}</small></span></div>
      <p class="legend">Trait clair : son équipe${se ? ' et sa marge' : ''}. Losange : sa note. Trait fin : la médiane des ${ROLE_PL[p.role]} ${TIER_OF[p.tier]} (${nInt(m.note)}).</p>`;
  }
  /* weakside et strongside : notes Rift Scout, comparées entre elles */
  function sides(p) {
    if (p.weak == null || p.strong == null) return '';
    const d = p.strong - p.weak, c = (t, v, pc, a) => `<div class="${a}"><small>${t}</small>${num(v)}<small>${topTxt(pc)}</small></div>`;
    return `<div class="sides">${c('Weakside', p.weak, p.weak_pc, 'l')}<div class="ax"><span><i style="left:${clamp(50 + d * 7, 6, 94)}%"></i></span><small>${Math.abs(d) < 1.2 ? 'Aussi bon avec ou sans son jungler' : d > 0 ? 'Meilleur quand son jungler joue pour lui' : 'Meilleur quand son jungler joue ailleurs'}</small></div>${c('Strongside', p.strong, p.strong_pc, 'r')}</div>`;
  }
  /* part des parties sans statistiques de lane (p.nl) : la facette lane et le début de partie reposent alors sur le reste */
  const laneTxt = (p) => (!p.nl ? '' : `<p class="nolane">${p.nl >= 0.99 ? 'Sans données de lane sur cette saison (facette lane et début de partie absentes des sources).' : `Données de lane absentes sur ${Math.max(1, Math.round(p.nl * 100))} % des parties.`}</p>`);
  let cur = null;   // fiche ouverte : { p, cmp, ctx, season } pour un joueur, { tm, season } pour une équipe
  function openSheet(id, cmpId, ctx) {
    const p = byId.get(id); if (!p) return false;
    const cmp0 = cmpId && cmpId !== id ? byId.get(cmpId) : null, cmp = cmp0 && cmp0.role === p.role ? cmp0 : null;
    const m = med[p.role + p.tier], ins = insights(p), arch = archetype(p), w = D.weights[p.role];
    const grp = ROLE_PL[p.role] + ' ' + TIER_OF[p.tier];
    const peers = S.players.filter((x) => x.role === p.role && x.tier === p.tier && x.n >= 15 && x !== p), rankIn = peers.filter((x) => x.note > p.note).length + 1, share = rankIn / (peers.length + 1);
    const d = p.rc ? p.rc[0] - p.note : 0, mg = margeOf(p), st = p.st;
    const fact = (t, v) => (v ? `<div><dt>${t}</dt><dd>${v}</dd></div>` : '');
    const calcs = [['rift', p.note0, p.ne], ['mix', p.nm, null], ['uni', p.nu, p.nue]].map(([k, v, e]) => `<button data-calc="${k}" aria-pressed="${state.calc === k}" ${v == null ? 'disabled' : ''}><span>${CALC_NAME[k]}</span><b class="num ${v == null ? 't-low' : noteCls(v)}">${v == null ? '–' : fmt(v, 1)}</b><small>${v == null ? 'pas de note dans ce calcul' : e != null ? '± ' + fmt(e, 1) : 'marge non mesurée'}</small></button>`).join('');
    const list = (L, cls, none) => (L.length ? `<ul class="say ${cls}">${L.map((x) => `<li>${x}</li>`).join('')}</ul>` : `<p class="legend">${none}</p>`);
    let html = `${sheetBar(p.name)}${ctxHtml(p, ctx)}<div class="sh"><aside class="sh-id r-${p.role}"><div class="sh-top"><canvas id="sheet-map" aria-hidden="true"></canvas>
        <div class="sh-head"><p class="sh-role">${roleIc(p.role)}<span>${p.role}</span><span class="sh-tier">${TIERS[p.tier]}</span></p><h2 id="sheet-name">${h(p.name)}</h2><p class="sh-team">${flag(p)} <b>${h(tn(p.team))}</b>, ${h(lgName(p.league))} (${h(p.region)})</p></div>
        <div class="figure">${instrument(p)}<div class="fig-n">${num(p.note)}<small>${mg != null ? '± ' + fmt(mg, 1) : ''}</small></div></div>
        <p class="fig-cap" id="fig-cap" data-def="${rankIn}${rankIn === 1 ? 'er' : 'e'} sur ${peers.length + 1} ${grp}, top ${Math.max(1, Math.round(share * 100))} %">${ord(rankIn)} sur ${peers.length + 1} ${grp}, top ${Math.max(1, Math.round(share * 100))} %</p></div>
      <div class="acts">${tryBtn(p)}${p.s ? `<button class="btn" data-scout="${p.id}">Chercher un remplaçant</button>` : ''}</div>
      <dl class="facts">${fact('Âge', p.age ? p.age + ' ans' : '')}${fact('Pays', p.cty ? h(pays(p.cty)) : '')}${fact('Résidence', p.res ? h(resid(p.res)) : '')}${fact('Contrat', hasCT() ? (p.c ? (isFree(p) ? `Se termine le ${cDate(p.c, true)}` : `Jusqu'au ${cDate(p.c, true)}`) : 'Non renseigné') : '')}${fact('Ensuite', p.now ? h(tn(p.now)) + ' (tournoi ou intersaison)' : '')}</dl></aside>
      <div class="sh-main"><section><h3>Sa note dans les trois calculs</h3><div class="calcs">${calcs}</div></section>
      <section><h3>D'où vient sa note</h3>${origin(p, m)}
        <dl class="kpi4"><div><dt>${recentLbl()}</dt><dd>${p.rc ? `${num(p.rc[0])} <em class="${tCls(d)}">${sgn(d)}</em>` : '<span class="num">–</span>'}</dd></div><div><dt>15 dernières parties</dt><dd>${num(p.form)} <em class="${tCls(p.form - p.note)}">${sgn(p.form - p.note)}</em></dd></div><div><dt>Parties jouées</dt><dd><span class="num">${p.n}</span></dd></div><div><dt>Victoires</dt><dd><span class="num">${pctTxt(st.win)}</span></dd></div></dl>
        <p class="legend">${p.rc ? `${recentLbl()} : ${h(p.rc[3])} et ce qui a suivi, ${p.rc[1]} parties depuis le ${frDate(p.rc[2])}. ` : ''}Sur 15 parties, la note varie beaucoup : elle prédit la suite moins bien que la note de saison.</p>
        ${p.tr && Object.keys(p.tr).length > 1 ? `<p class="legend">Par niveau de ligue : ${Object.keys(p.tr).sort().map((k) => `${TIER_IN[k]} <b class="${noteCls(p.tr[k][0])}">${nInt(p.tr[k][0])}</b> (${p.tr[k][1]} parties, ${h(tn(p.tr[k][2]))})`).join(' ; ')}</p>` : ''}</section>
      <section><div class="tags">${arch ? `<span class="tag strong">${arch}</span>` : ''}${styleTags(p).map((t) => `<span class="tag">${t}</span>`).join('')}</div>
        <div class="two"><div><h3>Forces</h3>${list(ins.plus, '', 'Rien qui ressorte nettement par rapport à son poste.')}</div><div><h3>Points faibles</h3>${list(ins.minus, 'minus', 'Aucun point faible marqué par rapport à son poste.')}</div></div></section>
      <section class="r-${p.role}"><h3>Les huit facettes</h3>${laneTxt(p)}<div class="rail rail-h"><span>Facette et poids au poste</span><span></span><span class="r">Note</span><span class="r">Écart</span><span class="r">Centile</span></div>${FAC.map((f, i) => (p.f[i] == null ? '' : `<div class="rail" data-rail="${i}"><span>${fLabel(f, p.role)} <small>${w[f] ? fmt(w[f] * 100) + ' %' : 'hors note'}</small></span>${railBar(p.f[i], m.f[i], cmp && cmp.f[i], p.f[i] >= p.note0)}<b class="num ${noteCls(p.f[i])}">${nInt(p.f[i])}</b><em class="${dCls(p.f[i] - p.note0)}">${sgn(p.f[i] - p.note0)}</em><small>${topTxt(p.fp[i])}</small></div>`)).join('')}
        <p class="legend">Trait vertical : médiane des ${grp}. ${cmp ? `Cadre : ${h(cmp.name)} (${nInt(cmp.note0)}). ` : ''}Écart : avec sa note Rift Scout (${nInt(p.note0)}), dont viennent les facettes dans les trois calculs.</p>${sides(p)}</section>`;
    const evRow = (a, b, n, g) => `<div class="ev"><span>${a}</span>${railBar(n, p.note, null, n >= p.note)}<b class="num ${noteCls(n)}">${nInt(n)}</b><small>${b}</small></div>`;
    if (p.tm) html += `<section><h3>Parcours cette saison</h3>${p.tm.map((t) => evRow(`${h(tn(t[0]))} <small>${t[1] ? h(t[1].split(', ').map(lgName).join(', et quelques parties de ')) : 'tournois seulement'}</small>`, `${t[2]} parties, ${frDate(t[4])} au ${frDate(t[5])}`, t[3])).join('')}<p class="legend">Note du joueur avec chaque équipe, toutes compétitions confondues. Trait vertical : sa note sur la saison.</p></section>`;
    if (p.ev.length) html += `<section><h3>Note par événement</h3>${p.ev.map((e) => evRow(h(e.e), `${e.n} parties, ${pctTxt(e.w)} vict.`, e.note)).join('')}<p class="legend">Trait vertical : sa note sur la saison. Avec peu de parties, la note d'un événement reste incertaine.</p></section>`;
    const sv = (t, v) => `<div><dt>${t}</dt><dd>${v}</dd></div>`, pl = (v, k) => (v > 0 ? '+' : v < 0 ? '−' : '') + fmt(Math.abs(v), k);
    html += `<section><h3>Statistiques moyennes</h3><dl class="stats">${sv('KDA', fmt(st.kda, 2))}${sv('Participation aux kills', pctTxt(st.kp))}${sv('Dégâts par minute', fmt(st.dpm))}${sv('Part des dégâts', pctTxt(st.dsh))}${sv("Écart d'or à 15 min", pl(st.gd15))}${sv('Écart de sbires à 15 min', pl(st.cd15, 1))}${sv("Écart d'XP à 15 min", pl(st.xd15))}${sv("Part de l'or", pctTxt(st.gsh))}${sv('Sbires par minute', fmt(st.cspm, 1))}${sv('Vision par minute', fmt(st.vspm, 2))}${sv('Morts par partie', fmt(st.dpg, 1))}${sv('Premier sang (kill ou assist)', pctTxt(st.fb))}${st.wd != null ? sv('Morts inutiles', pctTxt(st.wd)) : ''}${st.objp != null ? sv('Présence sur les objectifs', pctTxt(st.objp)) : ''}${st.jgp != null && p.role !== 'Jungle' ? sv('Temps près de son jungler', pctTxt(st.jgp)) : ''}</dl>
      ${p.off ? `<p class="legend">Dont ${p.off} partie${p.off > 1 ? 's' : ''} jouée${p.off > 1 ? 's' : ''} à un autre poste : ${p.off > 1 ? 'elles comptent' : 'elle compte'} dans la note, comparée${p.off > 1 ? 's' : ''} aux joueurs de ce poste. Les statistiques ci-dessus ne portent que sur son poste principal.</p>` : ''}
      ${st.wd == null ? '<p class="legend">Morts inutiles, présence sur les objectifs et proximité du jungler ne sont pas disponibles pour ce joueur (parties de LPL, ou saison sans chronologie).</p>' : ''}</section>`;
    if (p.ch.length) html += `<section><h3>Champions les plus joués</h3><div class="champs">${p.ch.map((c) => `<span><b>${h(c[0])}</b> <small>${c[1]} parties, ${pctTxt(c[2])}</small></span>`).join('')}</div></section>`;
    if (p.s) {
      const sims = S.players.filter((x) => x.role === p.role && x.id !== p.id && x.s && x.n >= 15 && x.note >= p.note - 20).map((x) => [similarity(p, x), x]).sort((a, b) => b[0] - a[0]).slice(0, 6);
      html += `<section><h3>Joueurs au style le plus proche</h3><div class="simlist">${sims.map(([s, x]) => `<button class="r-${x.role}" data-p="${x.id}">${mini(x, x.note)}<span><b>${h(x.name)}</b> <small>${h(tn(x.team))}, ${h(lgName(x.league))}</small></span><small>${fmt(s)} % de similarité</small>${num(x.note)}</button>`).join('')}</div></section>`;
    }
    showSheet(html + '</div></div>', { kind: 'player', p, rankIn, grp, m, season: state.season, file: cardFile(p.name, state.season) }, { p: id, cmp: cmpId, ctx, season: state.season });
    return true;
  }
  let card = null;     // données de la carte image de la fiche ouverte
  let opener = null;   // d'où la fiche a été ouverte, pour y rendre le focus : { el, sel }
  let replay = 0;      // fiche rouverte par le bouton retour ou refaite sur place : sa profondeur dans l'historique
  const BEHIND = ['.top', 'main', '#trybar', '#dock'];   // tout ce que la fiche recouvre
  const sheetOpen = () => $('#sheet-wrap').classList.contains('open');
  function showSheet(html, c, nav) {
    const sh = $('#sheet');
    card = c || null; cur = nav;
    if (replay) depth = replay; else if (pushNav({ sheet: Object.assign({ sel: opener ? opener.sel : null }, nav), depth: depth + 1 })) depth++;
    sh.innerHTML = html; sh.scrollTop = 0; sh.classList.remove('scrolled');
    $('#sheet-wrap').classList.add('open'); document.body.classList.add('locked'); BEHIND.forEach((q) => { $(q).inert = true; });
    $('[data-close]', sh).focus({ preventScroll: true });
    drawSheetMap();
  }
  function hideSheet() {
    if (!sheetOpen()) return;
    $('#sheet-wrap').classList.remove('open'); document.body.classList.remove('locked'); BEHIND.forEach((q) => { $(q).inert = false; });
    cur = null;
    if (savedSeason) { state.season = savedSeason; savedSeason = null; load(); render(true); }
    const o = opener; opener = null;
    const el = o && ((o.el && o.el.isConnected) ? o.el : o.sel && $(o.sel));
    if (el) el.focus({ preventScroll: true });
  }
  /* refait la fiche ouverte sur place (changement de calcul ou de thème), sans nouvelle entrée d'historique */
  function redoSheet() {
    if (!cur) return;
    const y = $('#sheet').scrollTop, c = cur, f = document.activeElement, k = f && f.dataset && f.dataset.calc;
    replay = depth || 1;
    try { if (c.tm != null) openTeamSheet(c.tm); else openSheet(c.p, c.cmp, c.ctx); } finally { replay = 0; }
    $('#sheet').scrollTop = y; if (k) $(`#sheet [data-calc=${k}]`).focus({ preventScroll: true });
  }
  /* « Essayer » : dans l'équipe déjà choisie dans Scouting, sinon l'équipe est demandée d'abord */
  function tryBtn(p) {
    const t = state.sc.tid && state.season === (savedSeason || state.season) ? team(state.sc.tid) : null, on = t && state.sc.plan[p.role] === p.id;
    if (t && p.tid !== t.tid) return `<button class="btn solid" data-try="${p.id}">${on ? 'Retirer de' : 'Essayer dans'} ${h(tn(t.name))}</button>`;
    return `<button class="btn solid" data-trywait="${p.id}">Essayer dans une équipe</button>`;
  }
  function styleTags(p) {
    if (!p.s) return [];
    const T = [[0, 'Beaucoup de ressources', 'Peu de ressources'], [3, 'Actif avant 15 min', 'Discret avant 15 min'], [5, 'Prend des risques', 'Joue la sécurité'],
      [7, 'Investit dans la vision', null], [8, 'Gros farmeur', null], [6, 'Encaisse pour l\'équipe', null]];
    const out = [];
    for (const [i, hi, lo] of T) { if (p.s[i] >= 1 && hi) out.push(hi); else if (p.s[i] <= -1 && lo) out.push(lo); }
    // mesures tirées des chronologies (indices 11 à 15 du vecteur de style) : absentes pour la LPL, où elles valent 0
    if (p.s.length > 15) {
      if (p.role === 'Jungle') { const k = [13, 14, 15].reduce((a, i) => (p.s[i] > p.s[a] ? i : a), 13); if (p.s[k] >= 0.8) out.unshift('Joue autour du ' + { 13: 'top', 14: 'mid', 15: 'bot' }[k]); }
      else if (p.role === 'Support') { if (p.s[12] >= 1) out.unshift('Quitte souvent son ADC'); else if (p.s[12] <= -1) out.unshift('Reste avec son ADC'); }
      else if (p.s[11] >= 1) out.unshift('Souvent accompagné de son jungler'); else if (p.s[11] <= -1) out.unshift('Joue seul sur sa lane');
    }
    return out.slice(0, 4);
  }
  /* Transferts : les joueurs sont ceux de la dernière saison. Si une saison plus ancienne est choisie, la fiche s'ouvre sur la dernière,
     puis la saison choisie est rétablie à la fermeture. */
  let savedSeason = null;
  function openAt(season, id, cmpId, ctx) {
    if (state.season !== season) { if (!savedSeason) savedSeason = state.season; else if (savedSeason === season) savedSeason = null; state.season = season; load(); }
    if (!openSheet(id, cmpId, ctx) && savedSeason && !cur) { state.season = savedSeason; savedSeason = null; load(); }
  }

  /* ============================================================ 5. adresse et historique
     Tout ce qui se partage est dans l'adresse (après le #) : vue, filtres, calcul, saison, essais, fiche ouverte. Une entrée
     d'historique par vue et par fiche ; un filtre remplace l'adresse sans créer d'entrée. depth : nombre de fiches empilées. */
  const SLUG = { rank: 'classement', scout: 'scouting', cracks: 'cracks', power: 'equipes', transfers: 'transferts', method: 'methode' };
  const sc_ = state.sc, cr_ = state.sc.cr, pw_ = state.pw;
  const PARAMS = {   // nom dans l'adresse, objet, clé, valeur par défaut
    rank: [['poste', state, 'role', ''], ['niveau', state, 'tier', '0'], ['region', state, 'region', ''], ['ligue', state, 'league', ''], ['evenement', state, 'event', ''], ['contrat', state, 'contract', ''], ['sur', state, 'basis', 'season'], ['tri', state, 'sortBy', 'note'], ['min', state, 'minG', 15], ['q', state, 'q', '']],
    scout: [['poste', sc_, 'role', 'Mid'], ['tri', sc_, 'sort', 'score'], ['atteignables', sc_, 'reach', true], ['contrat', sc_, 'contract', ''], ['age', sc_, 'maxAge', 0], ['residence', sc_, 'res', ''], ['niveau', sc_, 'tier', ''], ['region', sc_, 'region', ''], ['ligue', sc_, 'league', ''], ['note', sc_, 'minNote', 0], ['min', sc_, 'minG', 20], ['q', sc_, 'q', '']],
    cracks: [['poste', cr_, 'role', ''], ['age', cr_, 'maxAge', 22], ['region', cr_, 'region', ''], ['niveau3', cr_, 'deep', false], ['min', cr_, 'minG', 15], ['contrat', cr_, 'contract', ''], ['jamais', cr_, 'fresh', false], ['tous', cr_, 'all', false], ['sansage', cr_, 'noAge', false]],
    power: [['niveau', pw_, 'tier', '0'], ['region', pw_, 'region', ''], ['ligue', pw_, 'league', ''], ['sur', pw_, 'basis', 'season']],
    transfers: [['ligue', state.tr, 'league', '']], method: []
  };
  const nextKey = (t) => t.league + ':' + tn(t.name);
  function pageHash(sheet) {
    const q = new URLSearchParams(), se = savedSeason || state.season, sc = state.sc;
    if (state.calc !== 'rift') q.set('calcul', state.calc);
    if (se !== LAST) q.set('saison', se);
    if (state.view === 'scout') {
      if (sc.tid) q.set('equipe', sc.tid.replace('#', '~'));
      const e = Object.entries(sc.plan).map(([r, id]) => r + ':' + id + (sc.tryTier[r] ? ':' + sc.tryTier[r] : '')).join(','); if (sc.tid && e) q.set('essai', e);
      if (sc.ref) q.set('proche', sc.ref);
      if (sc.wait) q.set('attente', sc.wait + (sc.waitTier ? ':' + sc.waitTier : ''));
    }
    for (const [k, o, f, d] of PARAMS[state.view]) if (o[f] !== d) q.set(k, o[f] === '' ? 'tous' : typeof d === 'boolean' ? (o[f] ? 'oui' : 'non') : o[f]);
    if (sheet && sheet.tm != null) q.set('fiche', nextKey(D.next.teams[sheet.tm]));
    else if (sheet) {
      q.set('joueur', sheet.p); if (sheet.cmp) q.set('face', sheet.cmp);
      if (sheet.season !== se) q.set('de', sheet.season);
      if (sheet.ctx) q.set('vu', sheet.ctx.kind + (sheet.ctx.key != null ? ':' + sheet.ctx.key : ''));
    }
    const s = q.toString().replace(/%3A/g, ':').replace(/%2C/g, ',');
    return '#/' + SLUG[state.view] + (s ? '?' + s : '');
  }
  /* lit l'adresse ; full : lien ouvert ou collé, qui fixe aussi le calcul et la saison. Rend la fiche demandée. */
  function readHash(full) {
    const m = location.hash.match(/^#\/([a-z]+)\??(.*)$/); if (!m) return null;
    const view = Object.keys(SLUG).find((k) => SLUG[k] === m[1]); if (!view) return null;
    const q = new URLSearchParams(m[2]), sc = state.sc;
    state.view = view;
    if (full) {
      const y = q.get('saison') || LAST, c = q.get('calcul');
      if (c || q.size) state.calc = CALC_NAME[c] ? c : 'rift';
      if (D.seasons[y]) state.season = y;
      applyCalc(); load();
    }
    for (const [k, o, f, d] of PARAMS[view]) {
      const v = q.get(k);
      o[f] = v == null ? d : v === 'tous' ? '' : typeof d === 'boolean' ? v === 'oui' : typeof d === 'number' ? +v || 0 : v;
    }
    if (view === 'scout') {
      const tid = (q.get('equipe') || '').replace('~', '#'); sc.tid = team(tid) ? tid : null; sc.plan = {}; sc.tryTier = {};
      if (sc.tid) for (const x of (q.get('essai') || '').split(',')) { const [r, id, tr] = x.split(':'), p = byId.get(id); if (p && p.role === r) { sc.plan[r] = id; if (tr) sc.tryTier[r] = tr; } }
      sc.ref = byId.has(q.get('proche')) ? q.get('proche') : null;
      const [w, wt] = (q.get('attente') || '').split(':'); sc.wait = byId.has(w) ? w : null; sc.waitTier = sc.wait && wt ? wt : '';
    }
    sanitize();
    if (q.get('fiche')) { const i = D.next.teams.findIndex((t) => nextKey(t) === q.get('fiche')); return i < 0 ? null : { tm: i }; }
    if (!q.get('joueur')) return null;
    const v = q.get('vu'), i = v ? v.indexOf(':') : -1, se = D.seasons[q.get('de')] ? q.get('de') : state.season;
    return { p: q.get('joueur'), cmp: q.get('face') || undefined, season: se, ctx: v ? Object.assign(ctxMake(i < 0 ? v : v.slice(0, i), i < 0 ? null : v.slice(i + 1)), { season: se }) : null };
  }
  /* une valeur inconnue (lien d'une autre saison, faute de frappe) revient au réglage par défaut */
  function sanitize() {
    const LG = new Set(S.players.flatMap((p) => [p.league, ...Object.keys(p.lg)])), RG = new Set(S.players.map((p) => p.region)), EV = new Set(S.players.flatMap((p) => p.ev.map((e) => e.e)));
    for (const o of [state, state.sc, state.pw]) { if (o.league && !LG.has(o.league)) o.league = ''; if (o.region && !RG.has(o.region)) o.region = ''; if (!['', '0', '1', '2'].includes(o.tier)) o.tier = '0'; }
    if (state.event && !EV.has(state.event)) state.event = '';
    if (!['season', 'recent', 'only'].includes(state.basis) || (state.basis === 'only' && !state.league && !state.event)) state.basis = 'season';
    if (state.role && !ROLES.includes(state.role)) state.role = ''; if (!ROLES.includes(state.sc.role)) state.sc.role = 'Mid'; if (state.sc.cr.role && !ROLES.includes(state.sc.cr.role)) state.sc.cr.role = '';
    if (state.pw.basis !== 'end') state.pw.basis = 'season';
  }
  let depth = 0, closing = false;
  const histDo = (fn, s, hash) => { try { history[fn](s, '', hash); return true; } catch (e) { return false; } };
  const navNow = () => ({ rs: 1, y: window.scrollY });
  function pushNav(extra) {
    histDo('replaceState', Object.assign({}, history.state, { y: window.scrollY }));
    return histDo('pushState', Object.assign(navNow(), extra), pageHash(extra && extra.sheet));
  }
  const syncUrl = () => histDo('replaceState', Object.assign(navNow(), history.state), pageHash(cur));
  function goView(view) {
    if (view === state.view) return window.scrollTo(0, 0);
    state.view = view; pushNav(); render(); window.scrollTo(0, 0);
  }
  /* quitte la fiche pour une autre vue : l'entrée de la fiche devient celle de la vue, le retour ramène donc d'où l'on vient */
  function leaveSheetTo(view) {
    const was = depth; hideSheet(); state.view = view; depth = 0;
    if (was) histDo('replaceState', navNow(), pageHash()); else pushNav();
  }
  function closeSheet() {
    if (!sheetOpen()) return;
    hideSheet();
    if (depth) { const n = depth; depth = 0; closing = true; history.go(-n); }
  }
  function openNav(s, live) {
    if (s.sel) opener = { el: null, sel: s.sel };
    if (s.tm != null) openTeamSheet(s.tm);
    else {
      const se = live && state.view !== 'transfers' ? state.season : (s.season || state.season);
      const ctx = s.ctx && live && state.view !== 'transfers' ? ctxMake(s.ctx.kind, s.ctx.key) : s.ctx;
      openAt(se, s.p, s.cmp, ctx);
    }
  }
  function onPop(e) {
    if (closing) { closing = false; syncUrl(); return; }   // fiche fermée par la page : ses réglages actuels priment sur l'adresse de départ
    const s = e.state, mine = s && s.rs, before = pageHash(), beforeWait = state.sc.wait;
    if (!mine || !s.sheet) hideSheet();
    const want = readHash(!mine); depth = mine && s.sheet ? s.depth : 0;
    if (!mine || pageHash() !== before || state.sc.wait !== beforeWait) { fillSelects(); render(true); window.scrollTo(0, (s && s.y) || 0); }
    if (mine && s.sheet) { replay = s.depth; try { openNav(s.sheet, true); } finally { replay = 0; } }
    syncUrl();
    if (!mine && want) openNav(want, false);
  }

  /* ============================================================ 6. scouting : poste de commande et candidats */
  function team(tid) { return tid ? S.teams.find((t) => t.tid === tid) : undefined; }
  function setTeam(tid) {
    const sc = state.sc, w = sc.wait && byId.get(sc.wait), wt = sc.waitTier; sc.tid = tid; sc.ref = null; sc.plan = {}; sc.tryTier = {}; sc.wait = null; sc.waitTier = ''; sc.shown = 60;
    const t = team(tid);
    if (w && t && w.tid !== tid) { sc.plan[w.role] = w.id; sc.role = w.role; if (wt) sc.tryTier[w.role] = wt; }
    else if (t && !t.roster[sc.role]) sc.role = ROLES.find((r) => t.roster[r]) || 'Mid';
    renderScout();
  }
  /* effectif simulé : l'effectif réel, avec les joueurs essayés à la place des titulaires */
  function lineupOf(t, plan) { const o = {}; ROLES.forEach((r) => { const id = (plan && plan[r]) || t.roster[r]; if (id && byId.get(id)) o[r] = id; }); return o; }
  function toNote(pts) { let x = D.scale.a + D.scale.b * pts; if (x > 88) x = 88 + 11 * Math.tanh((x - 88) / 11); return Math.max(1, Math.min(99, x)); }
  /* note sans le tassement au-dessus de 88 : la même sous 88, prolongée en ligne droite au-dessus (écarts entre facettes) */
  const linNote = (n) => (n <= 88 ? n : D.scale.a + D.scale.b * invNote(n));
  /* pentes de victoire du calcul choisi (D.win), en log-odds : pts par point d'échelle avant conversion, maj et low par point
     d'écart entre les moyennes de note attendue de cinq joueurs (ligues majeures, ligues inférieures) */
  const winK = () => (D.win && (D.win[state.calc] || D.win.rift)) || { pts: 1 / 200, maj: 0.15, low: 0.17 };
  const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
  function squad(ros) {
    const P = ROLES.map((r) => byId.get(ros[r])).filter(Boolean);
    if (P.length < 3) return null;
    return { P, pts: mean(P.map((p) => p.pts)), fac: FAC.map((_, i) => mean(P.map((p) => p.f[i]).filter((v) => v != null))),
      gold: P.reduce((a, p) => a + (p.s ? p.s[0] : 0), 0), early: mean(P.map((p) => (p.s ? p.s[3] : 0))), risk: mean(P.map((p) => (p.s ? p.s[5] : 0))), vision: mean(P.map((p) => (p.s ? p.s[7] : 0))) };
  }
  function leagueRef(lg) {
    if (lgCache[lg]) return lgCache[lg];
    const T = S.teams.filter((t) => t.league === lg).map((t) => ({ t, q: squad(lineupOf(t)) })).filter((x) => x.q);
    return (lgCache[lg] = { T, pts: mean(T.map((x) => x.q.pts)), fac: FAC.map((_, i) => median(T.map((x) => x.q.fac[i]).filter((v) => v != null))) });
  }
  const ord = (n) => (n === 1 ? '1<sup>er</sup>' : n + '<sup>e</sup>');
  /* effectif actuel (A) et effectif simulé (B), avec niveau, chances de victoire et rang : lus par la comparaison et par la barre d'essai */
  function simOf(t) {
    const plan = state.sc.plan, changes = Object.keys(plan).filter((r) => plan[r] && plan[r] !== t.roster[r]);   // dans l'ordre des essais
    const A = squad(lineupOf(t)), B = changes.length ? squad(lineupOf(t, plan)) : null, ref = leagueRef(t.league);
    if (!A) return null;
    const k = winK().pts, win = (q) => 1 / (1 + Math.exp(-k * (q.pts - ref.pts)));
    const rank = (q) => ref.T.filter((x) => x.t.tid !== t.tid && x.q.pts > q.pts).length + 1;
    return { changes, A, B, ref, win, rank, nA: toNote(A.pts), nB: B ? toNote(B.pts) : null };
  }
  const dl = (d, unit) => (d == null ? '' : `<em class="${d > 0.05 ? 'up' : d < -0.05 ? 'down' : 'flat'}">${d > 0 ? '+' : ''}${fmt(d, 1)}${unit}</em>`);
  /* barre du bas (tablette et téléphone, où le poste de commande n'est pas toujours à l'écran) : le résultat de l'essai */
  function renderTryBar() {
    const sc = state.sc, bar = $('#trybar'), t = state.view === 'scout' ? team(sc.tid) : null;
    const m = t && simOf(t), on = !!(m && m.B);
    bar.hidden = !on; document.body.classList.toggle('trying', on);
    if (!on) { bar.innerHTML = ''; return; }
    const { A, B, win, rank, nA, nB, changes } = m, last = changes[changes.length - 1], p = byId.get(sc.plan[last]);
    const rA = rank(A), rB = rank(B), g = levelGap(p);
    bar.innerHTML = `<p class="tb-who"><b>${h(p.name)}</b> essayé au poste de ${last}${changes.length > 1 ? `, ${changes.length} postes changés` : ''}<small>${g || h(tn(t.name))}</small></p>
      <dl><div><dt>Niveau</dt><dd><b class="num">${fmt(nB, 1)}</b> ${dl(nB - nA, '')}</dd></div>
      <div><dt>Victoire</dt><dd><b class="num">${fmt(win(B) * 100)} %</b> ${dl((win(B) - win(A)) * 100, ' pts')}</dd></div>
      <div><dt>Rang</dt><dd><b class="num">${ord(rB)}</b> <em class="${rB < rA ? 'up' : rB > rA ? 'down' : 'flat'}">${rB === rA ? 'inchangé' : 'était ' + ord(rA)}</em></dd></div></dl>
      <p class="acts"><button class="btn solid" data-tocmp>Voir la comparaison</button><button class="btn" data-untry="${last}" aria-label="Annuler l'essai de ${h(p.name)}">Annuler${changes.length > 1 ? ' le dernier' : ''}</button></p>`;
  }
  /* niveau de ligue choisi dans la liste ou onglet Cracks : note de ce niveau, si elle diffère de sa note de saison (celle de l'essai) */
  function levelNote(p) {
    const sc = state.sc, tk = (sc.tryTier && sc.tryTier[p.role]) || (sc.tier !== '' && !sc.league && p.tier !== +sc.tier ? sc.tier : '');
    const v = tk !== '' && p.tr && p.tr[tk];
    return v && nInt(v[0]) !== nInt(p.note) ? { v, tier: +tk } : null;
  }
  const levelGap = (p) => { const v = levelNote(p); return v ? `Calcul avec sa note de saison (${nInt(p.note)}), pas sa note de ${TIER_IN[v.tier]} (${nInt(v.v[0])}).` : ''; };
  /* refait la liste sans que le candidat bouge à l'écran, même si la comparaison change de hauteur au-dessus */
  function keepPlace(id, fn) {
    const q = () => $(`#scout-rows [data-p="${id}"]`), a = q(), y = a && a.getBoundingClientRect().top;
    fn();
    const b = q(); if (a && b) window.scrollBy(0, b.getBoundingClientRect().top - y);
    const f = b && $('[data-try]', b); if (f) f.focus({ preventScroll: true });
  }
  function teamNeeds(ros, role) {
    const others = ROLES.filter((r) => r !== role).map((r) => byId.get(ros[r])).filter(Boolean);
    if (!others.length) return null;
    const avgNote = others.reduce((a, p) => a + p.note0, 0) / others.length;   // facettes : notes Rift Scout, comparées à note0
    const avgLin = mean(others.map((p) => linNote(p.note0)));   // écarts mesurés avant le tassement au-dessus de 88
    const fac = FAC.map((f, i) => { const v = others.map((p) => p.f[i]).filter((x) => x != null); return v.length ? mean(v) : avgNote; });
    const gap = FAC.map((f, i) => { const v = others.map((p) => p.f[i]).filter((x) => x != null); return f === 'obj' || !v.length ? 0 : Math.max(0, avgLin - mean(v.map(linNote))); });
    const gold = others.reduce((a, p) => a + (p.s ? p.s[0] : 0), 0);
    return { others, avgNote, fac, gap, gold };
  }
  function complement(c, needs, role) {
    if (!needs || !c.s) return null;
    const w = D.weights[role];
    let num = 0, den = 0;
    FAC.forEach((f, i) => { if (c.f[i] == null) return; const k = needs.gap[i] + 0.5 * (w[f] > 0 ? 1 : 0); num += k * (linNote(c.f[i]) - linNote(c.note0)); den += k; });
    const gain = den ? num / den : 0;                       // forces relatives du candidat là où l'équipe est en retrait
    const res = Math.exp(-Math.pow(c.s[0] + needs.gold, 2) / (2 * 1.6 * 1.6)); // équilibre des ressources (or)
    return 100 * (0.5 * res + 0.5 / (1 + Math.exp(-gain / 1.8)));
  }
  /* choix de l'équipe : les équipes des ligues majeures, de la mieux à la moins bien classée ; la recherche trouve toutes les autres */
  function pickTeam(el) {
    const by = {}; for (const t of S.teams) if (t.tier === 0 && t.end !== false) (by[t.league] = by[t.league] || []).push(t);
    const w = state.sc.wait && byId.get(state.sc.wait);
    el.innerHTML = `<p class="desk-say">${w ? `Dans quelle équipe essayer <b>${h(w.name)}</b> (${w.role}) ?` : 'Choisissez une équipe : son niveau, ses chances de victoire et son profil sont recalculés à chaque essai.'}</p>` +
      Object.keys(by).sort((a, b) => (S.leagues[b] || 0) - (S.leagues[a] || 0)).map((l) => `<div class="pick-l"><h3>${h(lgName(l))}</h3><div>${by[l].sort((a, b) => b.lvl - a.lvl).map((t) => `<button data-tid="${h(t.tid)}">${h(tn(t.name))}</button>`).join('')}</div></div>`).join('');
  }
  let winWas = null;
  function renderDesk(t) {
    const el = $('#desk-body'), sc = state.sc; $('#clear-team').hidden = !t && !sc.wait;
    if (!t) { winWas = null; return pickTeam(el); }
    const m = simOf(t), eff = lineupOf(t, sc.plan), LG = h(lgName(t.league));
    const ch = m ? ROLES.filter((r) => m.changes.includes(r)) : [];
    const pair = (a, b, f) => (b == null ? `<b class="num">${f(a)}</b>` : `<s>${f(a)}</s><b class="num">${f(b)}</b>`);
    let html = '';
    if (m) {
      const { A, B, ref, win, rank, nA, nB } = m, wa = win(A) * 100, wb = B ? win(B) * 100 : null, rA = rank(A), rB = B ? rank(B) : null;
      html += `<div class="kpis"><div><small>Niveau d'effectif</small><p>${pair(nA, nB, (v) => fmt(v, 1))}</p>${B ? dl(nB - nA, '') : '<em class="flat">effectif actuel</em>'}</div>
        <div><small>Victoire en ${LG}</small><p>${pair(wa, wb, (v) => fmt(v) + ' %')}</p>${B ? dl(wb - wa, ' pts') : '<em class="flat">contre la moyenne</em>'}</div>
        <div><small>Rang en ${LG}</small><p>${pair(rA, rB === rA ? null : rB, ord)}</p><em class="${rB != null && rB < rA ? 'up' : rB > rA && rB != null ? 'down' : 'flat'}">${rB == null ? `sur ${ref.T.length} équipes` : rB === rA ? `inchangé, sur ${ref.T.length}` : rB < rA ? `${rA - rB} place${rA - rB > 1 ? 's' : ''} de mieux` : `${rB - rA} place${rB - rA > 1 ? 's' : ''} de moins`}</em></div></div>
        <div class="winbar" role="img" aria-label="Chances de battre une équipe moyenne de ${LG} : ${fmt(wa)} %${B ? `, puis ${fmt(wb)} % avec les essais` : ''}"><i style="width:${winWas == null ? (wb == null ? wa : wb) : winWas}%"></i>${B ? `<u style="left:${wa}%"></u>` : ''}<span style="left:50%"></span></div>
        <p class="legend winleg"><span>0 %</span><span>50 %</span><span>100 %</span></p>`;
    }
    html += `<div class="slots" id="lineup">${ROLES.map((r) => {
      const p = byId.get(eff[r]), o = byId.get(t.roster[r]), sw = p && eff[r] !== t.roster[r], on = r === sc.role, g = sw ? levelGap(p) : '';
      return `<div class="slot r-${r}${on ? ' on' : ''}${sw ? ' sw' : ''}"><button class="slot-b" data-role="${r}" aria-pressed="${on}">${roleIc(r)}<span class="slot-n"><small>${r}${on ? ' <b>Poste ciblé</b>' : ''}</small><span>${sw ? `<s>${o ? h(o.name) : 'Poste vacant'}</s> ` : ''}<b>${p ? h(p.name) : 'Poste vacant'}</b></span></span>${sw && o ? dl(p.note - o.note, '') : ''}${p ? num(p.note) : '<span class="num t-low">–</span>'}</button>
        ${sw ? `<button class="slot-x" data-untry="${r}" aria-label="Retirer ${h(p.name)}">${ic('close')}</button>` : p ? `<button class="slot-x" data-p="${p.id}" aria-label="Fiche de ${h(p.name)}" title="Ouvrir sa fiche">${ic('sheet')}</button>` : '<span></span>'}
        ${g ? `<small class="slot-g">${g}</small>` : ''}</div>`;
    }).join('')}</div>${ch.length ? `<button class="link" data-untry="all">Tout annuler</button>` : ''}`;
    if (m) html += compareHtml(t, m, ch);
    el.innerHTML = html;
    if (m) { const v = m.win(m.B || m.A) * 100, i = $('.winbar i', el); winWas = v; requestAnimationFrame(() => requestAnimationFrame(() => { i.style.width = v + '%'; })); }
  }
  /* profil de l'équipe : reliefs superposés (avant en pointillé, après en plein), puis une ligne par facette sur le même axe.
     Replié par défaut quand le poste de commande passe au-dessus de la liste, pour garder les candidats à portée. */
  const WIDE = window.matchMedia('(min-width:1181px)');
  let cmpOpen = null;
  function compareHtml(t, m, ch) {
    const { A, B, ref } = m, LG = h(lgName(t.league)), base = mean(A.fac), F = B ? B.fac : A.fac;
    const rA = radii(A.fac, base, 0.06), rB = radii(F, base, 0.06);
    const lab = FAC.map((f, i) => { const a = -Math.PI / 2 + i * Math.PI / 4, c = Math.cos(a), s = Math.sin(a); return `<text x="${(c * 114).toFixed(1)}" y="${(s * 114 + (s < -0.9 ? 0 : s > 0.9 ? 8 : 4)).toFixed(1)}" text-anchor="${Math.abs(c) < 0.1 ? 'middle' : c > 0 ? 'start' : 'end'}">${FSHORT[f]}</text>`; }).join('');
    const map = `<svg class="over" viewBox="-168 -132 336 266" role="img" aria-label="Relief de l'équipe${B ? ', avant et après les essais' : ''}">${[0, 1, 2, 3].map((k) => `<path class="af" d="${ring(rB, 100 * (1 - k * 0.22), k * 0.22)}"/>`).join('')}${B ? `<path class="be" d="${ring(rA, 100, 0)}"/>` : ''}${lab}</svg>`;
    const vals = [].concat(A.fac, B ? B.fac : [], ref.fac).filter((v) => v != null), lo = Math.floor(Math.min(...vals) - 1), hi = Math.ceil(Math.max(...vals) + 1), x = (v) => (v - lo) / (hi - lo) * 100;
    const rows = FAC.map((f, i) => {
      const a = A.fac[i], b = B ? B.fac[i] : null, q = ref.fac[i]; if (a == null) return '';
      const d = b != null ? b - a : null;
      return `<div class="cmp-row"><span>${FLABEL[f]}</span><span class="track">${q != null ? `<u style="left:${x(q)}%" title="Équipe médiane : ${fmt(q, 1)}"></u>` : ''}${b != null ? `<i class="lk ${d >= 0 ? 'g' : 'l'}" style="left:${x(Math.min(a, b))}%;width:${Math.abs(x(b) - x(a))}%"></i><i class="dot ho" style="left:${x(a)}%"></i><i class="dot" style="left:${x(b)}%"></i>` : `<i class="dot" style="left:${x(a)}%"></i>`}</span><b>${fmt(b != null ? b : a, 1)}</b>${b != null ? dl(d, '') : '<em></em>'}</div>`;
    }).join('');
    return `<details class="cmp" id="compare"${cmpOpen == null ? WIDE.matches ? ' open' : '' : cmpOpen ? ' open' : ''}><summary>Profil de l'équipe${B ? ', avant et après' : ''}</summary><p class="cmp-leg">${B ? '<span><i class="dot ho"></i>Avant</span><span><i class="dot"></i>Après</span>' : '<span><i class="dot"></i>Effectif actuel</span>'}<span><i class="tick"></i>Médiane de ${LG}</span></p>
      <div class="cmp-top">${map}${B ? changesHtml(t, m, ch) : '<p class="legend">Cliquez sur « Essayer » à côté d\'un candidat : le relief, le niveau et les chances de victoire sont recalculés avec lui. Plusieurs postes peuvent changer.</p>'}</div>${rows}</details>`;
  }
  function changesHtml(t, { A, B }, ch) {
    const say = [];
    const word = (d, more, less) => (d >= 0.15 ? more : d <= -0.15 ? less : null);
    [[B.early - A.early, 'Plus d\'activité avant 15 minutes.', 'Moins d\'activité avant 15 minutes.'], [B.risk - A.risk, 'Un effectif qui prend plus de risques (plus de morts).', 'Un effectif plus prudent (moins de morts).'],
      [B.vision - A.vision, 'Plus d\'investissement dans la vision.', 'Moins d\'investissement dans la vision.']].forEach(([d, a, b]) => { const w = word(d, a, b); if (w) say.push(w); });
    const hungry = (q) => q.P.filter((p) => p.s && p.s[0] >= 0.7).length;
    if (hungry(B) >= 3 && hungry(B) > hungry(A)) say.push(`${hungry(B)} joueurs demandent beaucoup d'or : il faudra choisir qui est servi.`);
    else if (B.gold - A.gold <= -1) say.push('Moins de joueurs gourmands en or : plus de ressources pour les carrys en place.');
    const best = FAC.map((f, i) => [B.fac[i] - A.fac[i], f]).filter((v) => FAC.indexOf(v[1]) >= 0 && !isNaN(v[0])).sort((a, b) => b[0] - a[0]);
    if (best.length && best[0][0] >= 0.5) say.unshift(`Gain le plus net : ${FLABEL[best[0][1]].toLowerCase()} (${dl(best[0][0], '').replace(/<[^>]+>/g, '')}).`);
    const worst = best[best.length - 1]; if (worst && worst[0] <= -0.5) say.push(`Recul le plus net : ${FLABEL[worst[1]].toLowerCase()} (${fmt(worst[0], 1)}).`);
    const deal = ch.map((r) => { const n = byId.get(state.sc.plan[r]); return `<li><b>${h(n.name)}</b> (${h(tn(n.team))}, ${h(lgName(n.league))}${ageTxt(n)})${hasCT() ? (n.c ? (isFree(n) ? ` : en fin de contrat, ${cDate(n.c)}` : ` : sous contrat jusqu'en ${cDate(n.c)}, transfert à négocier`) : ' : contrat non renseigné') : ''}</li>`; });
    return `<div><h4>Ce que ça change</h4><ul class="say plain">${say.map((x) => `<li>${x}</li>`).join('') || '<li>Aucune facette ne bouge nettement.</li>'}${deal.join('')}</ul><p class="legend">Entente, langue et adaptation à une nouvelle ligue ne sont pas mesurées.</p></div>`;
  }
  function renderScout() { drawScout(); renderTryBar(); syncUrl(); }
  function drawScout() {
    const sc = state.sc, t = team(sc.tid) || null, rows = $('#scout-rows');
    press('#s-roles', (b) => b.dataset.role === sc.role);
    if (document.activeElement !== $('#team-input') || t) $('#team-input').value = t ? tn(t.name) : '';
    renderDesk(t);
    const eff = t && lineupOf(t, sc.plan), needs = t ? teamNeeds(eff, sc.role) : null, inc = byId.get(sc.ref) || (t && byId.get(t.roster[sc.role])) || null;
    // diagnostic
    let txt;
    if (t && needs) {
      const weakest = needs.gap.map((g, i) => [g, i]).filter((x) => x[0] >= 1.5).sort((a, b) => b[0] - a[0]).slice(0, 2).map((x) => FLABEL[FAC[x[1]]].toLowerCase());
      const res = needs.gold >= 1 ? 'Les quatre autres joueurs consomment beaucoup d\'or : un profil peu gourmand s\'intègre mieux.' : needs.gold <= -1 ? 'Les quatre autres joueurs consomment peu d\'or : il y a de la place pour un carry.' : 'L\'or est réparti de façon classique entre les quatre autres joueurs.';
      txt = `<b>${h(tn(t.name))}</b> (${h(lgName(t.league))}, niveau ${nInt(t.lvl)}${t.se ? ' ± ' + fmt(t.se, 1) : ''}) cherche un <b>${sc.role}</b>${inc ? ` à la place de <button class="inl" data-p="${inc.id}">${h(inc.name)}</button> (${nInt(inc.note)}, ${(archetype(inc) || '').toLowerCase()})` : ''}. ` +
        (weakest.length ? `Le reste de l'équipe est en retrait sur : <b>${weakest.join('</b> et <b>')}</b>. ` : 'Le reste de l\'équipe n\'a pas de facette nettement en retrait. ') + res;
    } else if (inc) txt = `Joueurs au poste de <b>${sc.role}</b>, comparés à <button class="inl" data-p="${inc.id}">${h(inc.name)}</button> (${nInt(inc.note)}, ${(archetype(inc) || '').toLowerCase()}).`;
    else txt = `Les meilleurs <b>${ROLE_PL[sc.role]}</b>, sans équipe choisie. Avec une équipe, la liste tient compte du style du titulaire et de ce qui manque aux quatre autres.`;
    $('#brief').innerHTML = (sc.ref && inc ? `Recherche de profils proches de <b>${h(inc.name)}</b>. ` : '') + txt;
    if (!hasCT() && sc.sort === 'end') sc.sort = 'score';
    badge('s-adv', [hasCT() && sc.contract, sc.tier !== '', sc.region, sc.league, sc.maxAge, hasMeta() && sc.res, sc.minNote, sc.minG !== 20]);
    // candidats. Niveau de ligue choisi : un joueur qui y a joué sans que ce soit son niveau principal est proposé avec sa note sur ces seules parties
    const stint = (p) => { if (sc.tier === '' || sc.league || p.tier === +sc.tier) return p; const v = p.tr && p.tr[sc.tier]; return v ? Object.assign({}, p, { note: v[0], n: v[1], team: v[2], league: v[3], region: D.region[v[3]] || p.region, tier: +sc.tier, _tr: true }) : p; };   // note0 reste la note Rift Scout de SAISON : les facettes sont celles de la saison, l'apport les compare à elle
    const q = plain(sc.q.trim());
    let C = S.players.map(stint).filter((p) => p.role === sc.role && p.n >= sc.minG && p.note >= sc.minNote && (!t || p.tid !== t.tid) && (!inc || p.id !== inc.id) && (!t || !sc.reach || p.team_lvl <= t.lvl + 1) && cMatch(p, sc.contract) &&
      (!sc.maxAge || !hasAge() || (p.age && p.age <= sc.maxAge)) && (!hasMeta() || !sc.res || p.res === sc.res) &&
      (sc.tier === '' || p.tier === +sc.tier) && (!sc.region || p.region === sc.region) && (!sc.league || p.league === sc.league) && (!q || plain(p.name + ' ' + p.team).includes(q)));
    C = C.map((p) => {
      const sim = inc ? similarity(p, inc) : null, comp = complement(p, needs, sc.role);
      const score = p.note + (comp != null ? (comp - 50) / 10 : 0) + (sim != null ? (sim - 40) / 25 : 0);
      return { p, sim, comp, score, delta: inc ? p.note - inc.note : null };
    });
    const key = { end: (x) => (x.p.c ? -Date.parse(x.p.c) / 864e5 : -1e9) + x.p.note / 1000, score: (x) => x.score, note: (x) => x.p.note, sim: (x) => x.sim || 0, comp: (x) => x.comp || 0 }[sc.sort];
    C.sort((a, b) => key(b) - key(a));
    [['contract', hasCT() ? sc.contract : ''], ['age', sc.maxAge || ''], ['res', hasMeta() ? sc.res : ''], ['tier', sc.tier], ['region', sc.region], ['league', sc.league], ['note', sc.minNote], ['min', sc.minG], ['sort', sc.sort]].forEach(([k, v]) => { const x = $('#s-' + k); if (x !== document.activeElement) x.value = v; });
    $('#s-contract').disabled = !hasCT(); $('#s-sort').querySelector('[value=end]').disabled = !hasCT(); $('#s-age').disabled = !hasAge(); $('#s-res').disabled = !hasMeta();
    if ($('#s-q').value !== sc.q) $('#s-q').value = sc.q;
    $('#s-reach').checked = sc.reach; $('#s-reach').disabled = !t;
    $('#scout-count').innerHTML = `<b>${fmt(C.length)} candidat${C.length > 1 ? 's' : ''}</b><span>${sc.role}</span><span>Saison ${state.season}</span><span class="calc-tag">Calcul ${CALC_NAME[state.calc]}</span>`;
    if (!C.length) { rows.innerHTML = '<div class="none"><p>Aucun candidat avec ces critères. Baissez la note minimale ou élargissez les ligues.</p><p class="acts"><button class="btn solid" data-screset>Réinitialiser les critères</button></p></div>'; return; }
    const meter = (v, u, l) => `<span class="meter" title="${l}"><small>${l}</small>${v == null ? '<b>–</b>' : `<span class="mb"><i style="width:${v}%"></i></span><b>${fmt(v)}${u}</b>`}</span>`;
    rows.innerHTML = C.slice(0, sc.shown).map((x, i) => {
      const p = x.p, own = byId.get(p.id), arch = archetype(p) || '', tried = t && sc.plan[sc.role] === p.id;
      const why = [x.sim != null ? `Style ${fmt(x.sim)} %` : '', x.comp != null ? `Apport ${fmt(x.comp)}` : ''].filter(Boolean).join(' · ') || arch;
      const ins = insights(p).plus.slice(0, 2).map((s) => s.replace(/<b>(.*?)<\/b>.*/, '$1').toLowerCase());
      return `<div class="row r-${p.role}${tried ? ' tried' : ''}" role="button" tabindex="0" data-p="${p.id}"${inc ? ` data-cmp="${inc.id}"` : ''}><span class="rank">${i + 1}</span>${mini(p, p.note)}
        <span class="who"><b>${flag(p)}<span>${h(p.name)}</span></b><small>${h(tn(p.team))}, ${h(lgName(p.league))}${ageTxt(p)}${p._tr ? `<span class="moved">, noté sur ses seules parties de ${TIER_IN[p.tier]}</span>` : ''} ${cShort(p)}</small><small class="m-just">${why}</small><small class="m-prof">${[arch, ...ins].filter(Boolean).join(', ')}</small>${t && p._tr && nInt(own.note) !== nInt(p.note) ? `<small class="gapnote">Essai calculé avec sa note de saison : ${nInt(own.note)}</small>` : ''}</span>
        <span class="nd">${num(p.note)}${x.delta == null ? '' : `<em class="${x.delta >= 1 ? 'up' : x.delta <= -1 ? 'down' : 'flat'}" title="Écart avec ${h(inc.name)}">${sgn(x.delta)}</em>`}</span>
        ${meter(x.sim, ' %', 'Style')}${meter(x.comp, '', 'Apport')}<span class="sco" title="Note corrigée du style et de l'apport"><small>Score</small><b>${fmt(x.score, 1)}</b></span>
        ${t ? `<button class="btn try${tried ? ' solid' : ''}" data-try="${p.id}" aria-pressed="${!!tried}">${tried ? 'Retirer' : 'Essayer'}</button>` : `<button class="btn try" data-trywait="${p.id}">Essayer</button>`}</div>`;
    }).join('') + (C.length > sc.shown ? '<button class="more" id="scout-more">Afficher 60 candidats de plus</button>' : '');
  }
  function suggest(q) {
    const box = $('#suggest'); q = plain(q.trim());
    if (!q) { box.hidden = true; return; }
    const T = S.teams.filter((t) => plain(t.name).includes(q)).sort((a, b) => b.lvl - a.lvl).slice(0, 12);
    box.innerHTML = T.length ? T.map((t) => `<button data-tid="${h(t.tid)}"><span>${h(tn(t.name))}</span><small>${h(lgName(t.league))}</small></button>`).join('') : '<p class="legend">Aucune équipe à ce nom cette saison.</p>';
    box.hidden = false;
  }

  /* ============================================================ 7. cracks : jeunes joueurs des ligues inférieures, notés sur leurs
     seules parties de ce niveau, comparés aux titulaires de la ligue majeure de leur région */
  /* titulaires : effectifs des équipes présentes au dernier segment de leur ligue (comme l'onglet Équipes), chaque joueur une fois,
     même s'il est titulaire dans deux équipes de la saison (transfert, équipe qui change de structure) */
  function majorRef(region, role) {
    const cnt = {}, now = S.teams.filter((t) => t.tier === 0 && t.end !== false); for (const t of now) if (D.region[t.league] === region) cnt[t.league] = (cnt[t.league] || 0) + 1;
    const lg = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
    const of = (T) => [...new Set(T.map((t) => t.roster[role]))].map((id) => byId.get(id)).filter(Boolean);
    return { lg, own: lg ? of(now.filter((t) => t.league === lg)) : [], all: of(now) };
  }
  function cracks(over) {
    const c = Object.assign({}, state.sc.cr, over), refs = {};
    const out = [];
    for (const p of S.players) {
      if ((p.age ? p.age > c.maxAge : !c.noAge) || (c.role && p.role !== c.role) || !p.tr || !cMatch(p, c.contract)) continue;
      const cand = ['1', '2'].filter((k) => (k === '1' || c.deep) && p.tr[k] && p.tr[k][1] >= c.minG).map((k) => [k, p.tr[k]]).sort((a, b) => b[1][1] - a[1][1])[0];
      if (!cand) continue;
      const v = cand[1], region = D.region[v[3]] || p.region, maj = p.tr['0'];
      if ((c.region && region !== c.region) || (c.fresh && maj)) continue;
      const key = region + p.role, ref = refs[key] || (refs[key] = majorRef(region, p.role));
      // titulaires de la ligue majeure de sa région, puis de toutes les ligues majeures (lui-même exclu s'il y est devenu titulaire)
      // note estimée en ligue majeure la saison suivante (droite « montée » de l'onglet Transferts du calcul choisi, D.proj) ;
      // note de niveau, parties en ligue majeure et titulaires de comparaison dans ce même calcul ; pas de projection au troisième niveau
      const pj = D.proj && (D.proj[state.calc] || D.proj.rift);
      let est = cand[0] === '1' && pj ? pj.a + pj.b * v[0] : v[0];
      // incertitude à 95 % de la droite, pour la part de l'estimation qui en vient
      const lh = cand[0] === '1' ? lineHalf(pj, v[0]) : null, ci = lh == null ? null : maj ? lh * v[1] / (v[1] + maj[1]) : lh;
      // parties déjà jouées en ligue majeure cette saison : mélangées à l'estimation, partie pour partie (le meilleur poids sur la saison suivante)
      if (maj) est = (est * v[1] + maj[0] * maj[1]) / (v[1] + maj[1]);
      const cmp = (L) => { L = L.filter((x) => x.id !== p.id); const a = L.filter((x) => x.note < est).length; return { a, N: L.length, share: L.length ? a / L.length : 0, notes: L.map((x) => x.note) }; };
      const own = cmp(ref.own), all = cmp(ref.all);
      const verdict = own.share >= 0.5 ? 2 : own.share >= 0.25 || all.share >= 0.4 ? 1 : 0;
      if (!c.all && !verdict) continue;
      out.push({ p, note: v[0], est, ci, n: v[1], team: v[2], lg: v[3], tier: +cand[0], region, maj, lgRef: ref.lg, own, all, verdict });
    }
    return out.sort((a, b) => b.est - a.est);
  }
  function renderCracks() {
    const c = state.sc.cr, rows = $('#crack-rows');
    press('#c-roles', (b) => b.dataset.role === c.role);
    const pj80 = D.proj && (D.proj[state.calc] || D.proj.rift);
    $('#c-ci').textContent = pj80 && pj80.ci80 ? `En calcul ${CALC_NAME[state.calc]}, pour un joueur noté 80 en deuxième niveau, la valeur moyenne attendue se situe entre ${fmt(pj80.ci80[0], 1)} et ${fmt(pj80.ci80[1], 1)} (intervalle à 95 %, droite réglée sur ${pj80.n} montées). C'est l'incertitude de la droite : un joueur donné s'en écarte bien davantage.` : '';
    $('#c-age').value = c.maxAge; if ($('#c-min') !== document.activeElement) $('#c-min').value = c.minG; $('#c-deep').checked = c.deep; $('#c-fresh').checked = c.fresh; $('#c-all').checked = c.all; $('#c-noage').checked = c.noAge;
    $('#c-contract').disabled = !hasCT(); $('#c-contract').value = hasCT() ? c.contract : '';
    const regions = [...new Set(S.players.filter((p) => p.tier > 0).map((p) => p.region))].sort();
    $('#c-region').innerHTML = '<option value="">Toutes</option>' + regions.map((r) => opt(r, r, c.region)).join('');
    badge('c-adv', [c.minG !== 15, c.region, hasCT() && c.contract, c.deep, c.fresh, c.noAge]);
    if (!hasAge()) { $('#crack-count').textContent = ''; rows.innerHTML = '<p class="none">Les âges ne sont pas disponibles pour cette saison : la recherche de jeunes joueurs ne peut pas se faire.</p>'; return; }
    const L = cracks(), hidden = c.noAge ? 0 : cracks({ noAge: true }).filter((x) => !x.p.age).length;
    $('#crack-count').innerHTML = `<b>${fmt(L.length)} joueur${L.length > 1 ? 's' : ''}</b><span>${c.maxAge} ans ou moins${c.noAge ? ' ou âge inconnu' : ''}</span><span>Saison ${state.season}</span><span class="calc-tag">Calcul ${CALC_NAME[state.calc]}</span>${hidden ? `<button class="link" data-crnoage>+ ${hidden} d'âge inconnu</button>` : ''}`;
    if (c.role || c.maxAge !== 22 || c.region || (hasCT() && c.contract) || c.deep || c.minG !== 15 || c.fresh || c.all || c.noAge) $('#crack-count').insertAdjacentHTML('beforeend', RESET_LINK);
    if (!L.length) {
      const extra = c.all ? 0 : cracks({ all: true }).length;
      rows.innerHTML = `<div class="none"><p>${extra ? `Aucun joueur ne passe les seuils avec ces critères, mais ${fmt(extra)} autre${extra > 1 ? 's' : ''} joueur${extra > 1 ? 's' : ''} « À suivre » correspondent.` : 'Aucun joueur avec ces critères. Relevez l\'âge maximum ou élargissez les filtres.'}</p><div class="acts">${extra ? `<button class="btn solid" data-crall>Afficher les ${fmt(extra)} « À suivre »</button>` : ''}<button class="btn" data-reset>Réinitialiser les filtres</button></div></div>`;
      return;
    }
    const lo = 60, hi = 98, X = (v) => clamp((v - lo) / (hi - lo) * 100, 0, 100);
    rows.innerHTML = L.slice(0, c.shown).map((x, i) => {
      const p = x.p, N = x.own.N, where = h(lgName(x.lgRef || '')), ins = insights(p).plus.slice(0, 2).map((s) => s.replace(/<b>(.*?)<\/b>.*/, '$1').toLowerCase());
      const face = (!N ? '' : x.own.a === 0 ? `Derrière les ${N} titulaires de ${where}` : x.own.a === N ? `Devant les ${N} titulaires de ${where}` : `Devant ${x.own.a} des ${N} titulaires de ${where}`) + (x.all.N ? `${N ? (x.own.a === 0 && x.all.a > 0 ? ', mais devant ' : ', et ') : 'Devant '}${x.all.a} des ${x.all.N} de toutes les ligues majeures` : '');
      const tag = ['<span class="vd v0">À suivre</span>', '<span class="vd v1">Mérite un essai</span>', '<span class="vd v2">Niveau titulaire</span>'][x.verdict];
      return `<button class="row r-${p.role}" data-p="${p.id}"><span class="rank">${i + 1}</span>${mini(p, x.note)}
        <span class="who"><b>${flag(p)}<span>${h(p.name)}</span></b><small class="m-meta">${roleIc(p.role)}${p.role}, ${x.n} parties</small><small>${h(tn(x.team))}, ${h(lgName(x.lg))}, ${p.age ? p.age + ' ans' : 'âge inconnu'} ${cShort(p)}</small>${x.maj ? `<small class="moved">Déjà ${x.maj[1]} parties en ${h(lgName(x.maj[3]))}, note ${nInt(x.maj[0])}</small>` : ''}<small class="m-prof">${[archetype(p), ...ins].filter(Boolean).join(', ')}</small></span>
        <span class="pos">${roleIc(p.role)}<span>${p.role}</span></span><span class="nd">${num(x.note)}<small>${TIERS[x.tier].replace('Deuxième', '2e').replace('Troisième', '3e')}</small></span>
        <span class="face"><span class="est"><small>${x.tier === 1 ? 'Estimé en majeure' : 'Sans estimation'}</small><b class="num ${noteCls(x.est)}">${x.tier === 1 ? nInt(x.est) : '–'}</b>${x.ci == null ? '' : `<small class="ci" title="Incertitude à 95 % de la droite « montée »${x.maj ? ' (part de l\'estimation qui en vient)' : ''}. Un joueur donné s'en écarte bien davantage.">± ${fmt(x.ci, 1)}</small>`}</span><span class="piste" aria-hidden="true">${x.own.notes.map((v) => `<u style="left:${X(v)}%"></u>`).join('')}<i style="left:${X(x.est)}%"></i></span><small class="face-t">${face}</small></span>${tag}<span class="games">${x.n}</span></button>`;
    }).join('') + (L.length > c.shown ? '<button class="more" id="crack-more">Afficher 60 joueurs de plus</button>' : '');
  }

  /* ============================================================ 8. équipes : power ranking
     Niveau d'équipe de la saison choisie (modèle de victoire, le même que « niveau de son équipe » de la fiche) : il ne dépend
     pas du bouton Rift Scout / Mixte / Unifiée. */
  function renderPower() {
    const f = state.pw, endB = f.basis === 'end';
    $('#p-region').value = f.region; $('#p-league').value = f.league;
    press('#p-tiers', (b) => b.dataset.ptier === f.tier && !f.league); press('#p-basis', (b) => b.dataset.pbasis === f.basis);
    const lvOf = (t) => (endB ? (t.rc ? t.rc[0] : null) : t.lvl);
    const Lall = S.teams.filter((t) => (f.tier === '' || t.tier === +f.tier) && (!f.region || t.region === f.region) && (!f.league || t.league === f.league));
    const L = Lall.filter((t) => t.end !== false && lvOf(t) != null).sort((a, b) => lvOf(b) - lvOf(a));   // présentes au dernier segment de leur ligue
    const gone = Lall.filter((t) => t.end === false).length, few = Lall.filter((t) => t.end !== false && lvOf(t) == null).length;
    const inLg = {}; for (const t of S.teams) if (t.end !== false && lvOf(t) != null) (inLg[t.league] = inLg[t.league] || []).push(lvOf(t));
    $('#p-sub').textContent = endB ? 'les équipes telles qu\'elles ont fini l\'année' : `toutes les ligues sur une même échelle, saison ${state.season}`;
    $('#p-how').textContent = (endB
      ? 'Niveau réestimé sur les parties jouées depuis le début du dernier split de chaque ligue (playoffs, qualifications et tournois qui ont suivi compris), le niveau de saison ne servant que de point de départ. Il porte sur moins de parties et ne prédit pas mieux la suite que le niveau de saison.'
      : 'Le niveau d\'une équipe vient du modèle de victoire de la saison, le même que le « niveau de l\'équipe » de la fiche d\'un joueur.') +
      ' Il ne dépend pas du choix Rift Scout, Mixte ou Unifiée. « Situé par sa ligue » : aucun match contre une équipe d\'une autre ligue cette saison, son niveau face au reste du monde passe par celui de sa ligue.';
    $('#p-count').innerHTML = `<b>${fmt(L.length)} équipe${L.length > 1 ? 's' : ''}</b><span>Saison ${state.season}</span><span>${endB ? 'Fin de saison' : 'Saison complète'}</span><span>Même classement dans les trois calculs</span>`;
    $('#p-out').textContent = [gone ? `${fmt(gone)} équipe${gone > 1 ? 's' : ''} absente${gone > 1 ? 's' : ''} du dernier segment de ${gone > 1 ? 'leur' : 'sa'} ligue (invitée${gone > 1 ? 's' : ''} ou partie${gone > 1 ? 's' : ''} en cours d'année), non classée${gone > 1 ? 's' : ''}.` : '', few ? `${fmt(few)} avec moins de 8 parties en fin de saison, non classée${few > 1 ? 's' : ''}.` : ''].filter(Boolean).join(' ');
    const el = $('#p-rows');
    if (!L.length) { el.innerHTML = '<p class="none">Aucune équipe ne correspond à ces filtres.</p>'; return; }
    const late = Date.parse(S.to) - 180 * 864e5, vis = L.slice(0, f.shown), seOf = (t) => (endB ? 0 : t.se || 0);
    const lo = Math.floor(Math.min(...vis.map((t) => lvOf(t) - seOf(t))) - 1), hi = Math.ceil(Math.max(...vis.map((t) => lvOf(t) + seOf(t))) + 1), X = (v) => (v - lo) / (hi - lo) * 100;
    el.innerHTML = `<div class="prow axis" aria-hidden="true"><span>Rang</span><span>Niveau</span><span class="wh"><small>${lo}</small><small>${hi}</small></span><span>Équipe</span><span>Titulaires</span></div>` + vis.map((t, i) => {
      const lu = ROLES.map((r) => { const p = byId.get(t.roster[r]); return p ? `<button class="pl r-${r}" data-p="${p.id}" title="${r}, note ${nInt(p.note)}">${roleIc(r)}<span>${h(p.name)}</span><small>${nInt(p.note)}</small></button>` : `<span class="pl r-${r}">${roleIc(r)}<span>–</span></span>`; }).join('');
      const v = lvOf(t), rk = inLg[t.league].filter((x) => x > v).length + 1, se = seOf(t);
      const extra = endB ? `${fmt(t.rc[1])} parties depuis le ${frDate(t.rc[2])}, saison ${nInt(t.lvl)}` : `${fmt(t.n)} parties, ${pctTxt(t.win)} de victoires${Date.parse(t.last) < late ? `, dernière partie le ${frDate(t.last)}` : ''}`;
      return `<div class="prow"><span class="rank">${i + 1}</span><span class="lvl">${num(v)}${se ? `<small>± ${fmt(se, 1)}</small>` : ''}</span>
        <span class="wh" aria-hidden="true">${se ? `<i style="left:${X(v - se)}%;width:${X(v + se) - X(v - se)}%"></i>` : ''}<b class="${v >= 90 ? 'au' : ''}" style="left:${X(v)}%"></b></span>
        <span class="who"><b><span>${h(tn(t.name))}</span></b><small>${ord(rk)} en ${h(lgName(t.league))}${t.nx === 0 ? ', <span class="tag-lg" title="Aucun match contre une équipe d\'une autre ligue cette saison">situé par sa ligue</span>' : ''}</small><small>${extra}</small></span>
        <span class="lu">${lu}</span></div>`;
    }).join('') + (L.length > f.shown ? '<button class="more" id="p-more">Afficher 100 équipes de plus</button>' : '');
  }

  /* ============================================================ 9. transferts */
  /* note attendue en ligue majeure la saison suivante (droites D.next.lines du calcul choisi par le bouton, réglées sur ses
     propres notes : déjà en ligue majeure, ou montée d'un niveau inférieur ; elles tiennent compte du retour vers la moyenne).
     Joueur déjà en ligue majeure dont la saison d'avant (15 parties ou plus) s'est aussi jouée en ligue majeure : la valeur
     bouge de prev × l'écart entre les deux saisons, dans le même calcul (prev = 0,25, 0,23 et 0,24 en Rift Scout, Mixte et Unifiée). */
  const PREVS = D.seasons[String(+LAST - 1)] ? new Map(D.seasons[String(+LAST - 1)].players.map((p) => [p.id, p])) : new Map();
  const tlines = () => (D.next.lines ? D.next.lines[state.calc] || D.next.lines.rift : null);
  const tprev = (p) => { const L = tlines(), q = L && L.prev && p.tier === 0 ? PREVS.get(p.id) : null; return q && q.tier === 0 && q.n >= 15 ? q : null; };
  const tvalue = (p) => {
    const L = tlines(); if (!L) return p.note;
    if (p.tier > 0) return L.low.a + L.low.b * p.note;
    const q = tprev(p); return L.maj.a + L.maj.b * p.note + (q ? L.prev * (q.note - p.note) : 0);
  };
  /* erreur de la note attendue (un écart-type) : 5,3 points, mesurée sur les joueurs de 2023 à 2025 jugés sur leur saison suivante,
     droite réglée sur les autres paires ; aussi grande pour un joueur qui monte que pour un joueur déjà en ligue majeure, quel que
     soit son nombre de parties ; 67 % des joueurs à moins de 5,3 points */
  const TV_ERR = 5;
  function quantile(a, q) { a = a.slice().sort((x, y) => x - y); const i = (a.length - 1) * q, lo = Math.floor(i); return a[lo] + (a[Math.min(lo + 1, a.length - 1)] - a[lo]) * (i - lo); }
  const rankOf = (v, all) => all.filter((x) => x > v).length + 1;
  /* demi-largeur de l'intervalle à 95 % de la droite L pour une note x : incertitude de la droite (la valeur moyenne attendue),
     pas la dispersion d'un joueur autour d'elle (TV_ERR) */
  const lineHalf = (L, x) => (L && L.se != null ? L.t * Math.hypot(L.se, L.sb * (x - L.x0)) : null);
  const lowHalf = (p) => { const L = tlines(); return p.tier > 0 && L ? lineHalf(L.low, p.note) : null; };
  function nextLeagues() {
    const tier = {}, cnt = {};
    for (const t of D.next.teams) { tier[t.league] = t.tier; cnt[t.league] = (cnt[t.league] || 0) + 1; }
    return Object.keys(tier).sort((a, b) => tier[a] - tier[b] || cnt[b] - cnt[a] || lgName(a).localeCompare(lgName(b)));
  }
  /* Calcul d'une ligue de l'onglet, partagé avec la fiche d'équipe : mêmes valeurs, même valeur par défaut, mêmes rangs. */
  function transferModel(lg) {
    const N = D.next, LP = new Map(D.seasons[LAST].players.map((p) => [p.id, p]));
    const T = N.teams.filter((t) => t.league === lg);
    // titulaires actuels de la ligue, par poste, avec leur valeur
    const starters = {}; for (const r of ROLES) starters[r] = T.map((t) => ({ t, p: LP.get(t.cur[r]) })).filter((s) => s.p).map((s) => ({ t: s.t, id: s.p.id, v: tvalue(s.p) }));
    // valeur par défaut : 25e centile des valeurs des titulaires actuels de la ligue
    const known = ROLES.flatMap((r) => starters[r].map((s) => s.v));
    const def = known.length ? quantile(known, 0.25) : 0;
    const slot = (x) => { const p = typeof x === 'string' ? LP.get(x) : null; return p ? tvalue(p) : def; };
    const level = (ros) => mean(ROLES.map((r) => slot(ros[r])));
    const X = T.map((t) => {
      const cur = t.tid ? level(t.cur) : null, nAnn = t.nxt ? ROLES.filter((r) => t.nxt[r]).length : 0;
      return { t, cur, exp: t.nxt ? level(t.nxt) : cur, nAnn, state: !t.nxt || !nAnn ? 'pas annoncé' : nAnn === 5 ? 'annoncé' : `partiel (${nAnn} poste${nAnn > 1 ? 's' : ''})` };
    }).sort((a, b) => b.exp - a.exp);
    const curs = X.filter((x) => x.cur != null).map((x) => x.cur), exps = X.map((x) => x.exp);
    X.forEach((x) => { x.rc = x.cur != null ? rankOf(x.cur, curs) : null; x.re = rankOf(x.exp, exps); x.d = x.cur != null ? x.exp - x.cur : null; });
    return { LP, T, X, def, slot, level, starters };
  }
  const ANNOUNCED = () => new Set(D.next.teams.filter((t) => t.nxt).map((t) => t.league));
  function renderTransfers() {
    const N = D.next, lgs = nextLeagues();
    if (!lgs.includes(state.tr.league)) state.tr.league = lgs.includes('LEC') ? 'LEC' : lgs[0];
    const lg = state.tr.league, tierOf = {}, ann = ANNOUNCED(); N.teams.forEach((t) => { tierOf[t.league] = t.tier; });
    $('#t-league').innerHTML = [0, 1, 2].map((k) => { const ls = lgs.filter((l) => tierOf[l] === k); return ls.length ? `<optgroup label="${TIERS[k]}">` + ls.map((l) => opt(l, lgName(l) + (D.desc[l] && lgName(l) === l ? ` (${D.desc[l]})` : '') + (ann.has(l) ? ', annonces' : ''), lg)).join('') + '</optgroup>' : ''; }).join('');
    $('#t-quick').innerHTML = lgs.filter((l) => tierOf[l] === 0).map((l) => `<button data-tlg="${h(l)}" aria-pressed="${l === lg}">${h(lgName(l))}</button>`).join('');
    const warn = $('#t-warn'); warn.hidden = state.season === LAST;
    warn.textContent = `Cette vue porte toujours sur la dernière saison (${LAST}), quelle que soit la saison choisie en haut de la page : ${LAST} pour l'effectif actuel, ${N.season} pour l'effectif annoncé.`;
    const { LP, X, def } = transferModel(lg), n = X.length;
    $('#t-sub').textContent = `${lgName(lg)}, de ${LAST} à ${N.season}`;
    $('#t-how').innerHTML = `Le niveau d'un effectif est la moyenne des valeurs de ses cinq joueurs. La valeur d'un joueur est sa note attendue en ligue majeure la saison suivante : une estimation, juste à ± ${TV_ERR} points près deux fois sur trois. Un joueur qui monte d'un niveau inférieur ne garde qu'un peu plus de la moitié de l'écart à la moyenne${tlines() && lineHalf(tlines().low, 80) != null ? ` ; la droite elle-même est incertaine (pour une note de 80, entre ${fmt(tlines().low.ci80[0], 1)} et ${fmt(tlines().low.ci80[1], 1)} à 95 %)` : ''}. ${tlines() && tlines().prev ? `La saison d'avant compte pour un joueur déjà en ligue majeure qui y jouait aussi (15 parties ou plus) : sa valeur bouge de ${fmt(tlines().prev * 100, 0)} % de l'écart entre les deux saisons. ` : ''}Joueur sans note ou poste pas encore annoncé : ${fmt(def, 1)}, le 25<sup>e</sup> centile des titulaires actuels de ${h(lgName(lg))}. Effectifs annoncés : ${h(N.source)}. Effectif actuel : 12 dernières parties de chaque équipe.`;
    const mv = X.filter((x) => x.d != null && x.t.nxt).sort((a, b) => b.d - a.d), up = mv[0], dn = mv[mv.length - 1];
    $('#t-say').innerHTML = !mv.length ? 'Aucun effectif annoncé dans cette ligue pour l\'instant : l\'ordre reprend les effectifs actuels.' : [up.d > 0.05 ? `<b>${h(tn(up.t.name))}</b> progresse le plus (<span class="up">${sgn(up.d)}</span>)` : '', dn !== up && dn.d < -0.05 ? `<b>${h(tn(dn.t.name))}</b> recule le plus (<span class="down">${sgn(dn.d)}</span>)` : ''].filter(Boolean).join(', ') + '.';
    $('#t-count').innerHTML = `<b>${n} équipes</b><span>${h(lgName(lg))}</span><span>Niveau attendu en ${N.season}</span><span class="calc-tag">Calcul ${CALC_NAME[state.calc]}</span>`;
    // croisement des rangs : rang actuel à gauche, rang attendu à droite
    const H = 46, L0 = X.filter((x) => x.rc != null).sort((a, b) => a.cur < b.cur ? 1 : a.cur > b.cur ? -1 : 0), y0 = new Map(L0.map((x, i) => [x, (i + 0.5) * H])), name = (x) => h(tn(x.t.name)), idx = (x) => N.teams.indexOf(x.t);
    const way = (x) => (x.rc == null ? 'eq' : x.re < x.rc ? 'up' : x.re > x.rc ? 'down' : 'eq');
    $('#t-slope').innerHTML = `<p class="sl-h"><span>Effectif ${LAST}</span><span>Attendu en ${N.season}</span></p><div class="sl" style="height:${n * H}px"><ol>${L0.map((x) => `<li data-sl="${idx(x)}"><span>${name(x)}</span><b>${x.rc}</b></li>`).join('')}</ol>
      <svg viewBox="0 0 100 ${n * H}" preserveAspectRatio="none" aria-hidden="true">${X.map((x, i) => { if (!y0.has(x)) return ''; const a = y0.get(x), b = (i + 0.5) * H; return `<path class="${way(x)}" data-sl="${idx(x)}" d="M0 ${a}C42 ${a} 58 ${b} 100 ${b}"/>`; }).join('')}</svg>
      <ol>${X.map((x) => `<li data-sl="${idx(x)}"><b class="${way(x)}">${x.re}</b><button data-tm="${idx(x)}">${name(x)}</button></li>`).join('')}</ol></div>`;
    const dMax = Math.max(1, ...X.map((x) => Math.abs(x.d || 0)));
    $('#t-rank').innerHTML = X.map((x) => {
      const t = x.t, rk = x.rc == null ? '<span class="flat">nouvelle dans la ligue</span>' : `<span class="${way(x) === 'eq' ? 'flat' : way(x)}">${ord(x.rc)} vers ${ord(x.re)}</span>`, w = x.d == null ? 0 : Math.abs(x.d) / dMax * 50;
      return `<button class="trow" data-tm="${idx(x)}"><span class="rank">${x.re}</span><span class="who"><b><span>${name(x)}</span></b><small class="st st-${!t.nxt || !x.nAnn ? 0 : x.nAnn === 5 ? 2 : 1}">${x.state}${t.nxt ? '' : ', effectif actuel conservé'}</small></span>
        <span class="cell"><small class="m-lbl">Prévision</small>${`<span class="num ${noteCls(x.exp)}">${fmt(x.exp, 1)}</span>`}</span>
        <span class="dv" aria-hidden="true">${x.d == null ? '' : `<i class="${dCls(x.d)}" style="${x.d >= 0 ? 'left' : 'right'}:50%;width:${w}%"></i>`}</span><span class="cell r"><small class="m-lbl">Écart</small><b class="${x.d == null ? 'flat' : dCls(x.d)}">${x.d == null ? '–' : sgn(x.d)}</b></span><span class="mv">${rk}</span>${ic('go')}</button>`;
    }).join('');
    const PY = String(+LAST - 1), PP = D.seasons[PY] ? new Map(D.seasons[PY].players.map((p) => [p.id, p])) : null;
    const who = (x, same) => {
      const p = typeof x === 'string' ? LP.get(x) : null, strong = !same && x ? ' in' : '';
      if (p) {
        const v = tvalue(p), q = PP && PP.get(p.id), mh = lowHalf(p);
        return `<span class="tp"><button class="pl2${strong}" data-p="${p.id}">${h(p.name)}</button> <b class="pn ${noteCls(v)}" title="Valeur comptée dans le niveau de l'effectif, à ± ${TV_ERR} points près deux fois sur trois${mh != null ? `. Montée : la droite elle-même est à ± ${fmt(mh, 1)} près (95 %)` : ''}">${fmt(v, 1)}</b><small>note ${nInt(p.note)}${p.tier > 0 ? ', ' + TIER_IN[p.tier] : ''}${mh != null ? ` <span title="Incertitude à 95 % de la droite « montée »">(droite ± ${fmt(mh, 1)})</span>` : ''}${q ? ` ; ${PY} : ${nInt(q.note)}` : ''}</small></span>`;
      }
      if (x && x.name) return `<span class="tp"><span class="${strong.trim()}">${h(x.name)}</span><small>sans note</small></span>`;
      return `<span class="tp tbd">${typeof x === 'string' ? 'joueur introuvable' : 'pas encore annoncé'}</span>`;
    };
    $('#t-cards').innerHTML = X.map((x) => {
      const t = x.t;
      return `<section class="tcard"><header><h3><button data-tm="${idx(x)}">${name(x)}</button></h3><span class="tlvl">${x.cur != null ? fmt(x.cur, 1) + ' vers ' : ''}<b class="${noteCls(x.exp)}">${fmt(x.exp, 1)}</b>${x.d != null ? ` <em class="${dCls(x.d)}">${sgn(x.d)}</em>` : ''}</span></header>
        ${ROLES.map((r) => { const c = t.cur[r], nx = t.nxt ? t.nxt[r] : c, same = !t.nxt || (typeof nx === 'string' && nx === c); return `<div class="tline r-${r}${same ? '' : ' new'}">${roleIc(r)}${c ? who(c, true) : '<span class="tp tbd">–</span>'}${same ? `<span class="tp keep">${t.nxt ? 'reste' : 'pas annoncé'}</span>` : who(nx, false)}</div>`; }).join('')}</section>`;
    }).join('');
  }
  /* ------------------------------------------------------------ fiche d'équipe (onglet Transferts) */
  const winProb = (a, b, tier) => { const k = tier > 0 ? winK().low : winK().maj; return 1 / (1 + Math.exp(-k * (a - b))); };
  const de = (n) => (/^[AEIOUYÉ]/.test(n) ? "d'" : 'de ') + n;
  const places = (from, to) => {   // from : rang actuel, to : rang attendu
    const n = from - to;
    return n === 0 ? ['même rang', 'flat'] : n > 0 ? [`${n} place${n > 1 ? 's' : ''} de mieux`, 'up'] : [`${-n} place${n < -1 ? 's' : ''} de moins`, 'down'];
  };
  const ordTxt = (n) => (n === 1 ? '1er' : n + 'e');
  const pctPt = (x) => fmt(x * 100, 1) + ' %';
  const pts = (d) => (d > 0.0005 ? '+' : d < -0.0005 ? '−' : '') + fmt(Math.abs(d) * 100, 1) + (Math.abs(d) * 100 >= 1.95 ? ' points' : ' point');
  function openTeamSheet(i) {
    const N = D.next, t = N.teams[i]; if (!t) return;
    const m = transferModel(t.league), x = m.X.find((y) => y.t === t), LG = lgName(t.league);
    const pseudo = (v) => { const p = typeof v === 'string' ? m.LP.get(v) : null; return p ? p.name : v && v.name ? v.name : '?'; };
    // fiche d'un poste : valeur, et rang parmi les titulaires actuels du poste
    const info = (r, v, rank) => {
      const p = typeof v === 'string' ? m.LP.get(v) : null, val = m.slot(v);
      const mh = p ? lowHalf(p) : null, up = mh == null ? '' : `montée, droite ± ${fmt(mh, 1)} (95 %)`;
      if (p) return { id: p.id, p, val, nm: p.name, html: `<button class="pl2" data-p="${p.id}">${h(p.name)}</button>`, sub: [rank != null ? `${ord(rank)} des ${ROLE_PL[r]} ${de(h(LG))}` : '', up].filter(Boolean).join(' ; '), subTxt: rank != null ? `${ordTxt(rank)} des ${ROLE_PL[r]} ${de(LG)}` : '' };
      if (v && v.name) return { val, nm: v.name, html: h(v.name), sub: 'sans note', subTxt: 'sans note' };
      if (typeof v === 'string') return { val, nm: 'joueur introuvable', gone: true, html: '<span class="tbd">joueur introuvable</span>', sub: '', subTxt: '' };
      return null;
    };
    const cardRows = [];
    const rows = ROLES.map((r) => {
      const c = t.cur[r], keep = !t.nxt, n = keep ? c : t.nxt[r];
      const cv = typeof c === 'string' ? m.LP.get(c) : null;
      const cInfo = c ? info(r, c, cv ? rankOf(tvalue(cv), m.starters[r].map((s) => s.v)) : null) : null;
      const np = typeof n === 'string' ? m.LP.get(n) : null;
      const others = np ? m.starters[r].filter((s) => s.t !== t && s.id !== np.id).map((s) => s.v) : null;
      const nInfo = n ? info(r, n, np ? rankOf(tvalue(np), others) : null) : null;
      const same = typeof n === 'string' && n === c;
      const cell = (o, empty, extra) => o ? `<span class="pc${extra || ''}">${o.html}<small>${o.sub}</small></span><b class="pn pv ${noteCls(o.val)}">${fmt(o.val, 1)}</b>` : `<span class="pc tbd">${empty}</span><b class="pv tbd">${empty === '–' ? '' : fmt(m.def, 1)}</b>`;
      const dv = !cInfo || !nInfo || same ? null : nInfo.val - cInfo.val;
      const chg = dv == null ? '<span class="flat">—</span>' : `<span class="${dCls(dv)}">${sgn(dv)}</span>`;
      cardRows.push({ r, cInfo, nInfo, same, dv });
      return `<div class="chg r-${r}"><span class="role">${roleIc(r)}${r}</span>${cell(cInfo, '–')}${cell(nInfo, 'pas encore annoncé', same ? '' : ' in')}<span class="cg">${chg}</span></div>`;
    }).join('');
    // rang parmi les équipes des ligues majeures : niveaux actuels pour le rang actuel, niveaux attendus pour le rang attendu
    const tierOf = (l) => N.teams.find((y) => y.league === l).tier;
    const maj = nextLeagues().filter((l) => tierOf(l) === 0).flatMap((l) => transferModel(l).X);
    const mc = maj.filter((y) => y.cur != null).map((y) => y.cur), me = maj.map((y) => y.exp);
    const inMaj = t.tier === 0, gc = x.cur != null ? rankOf(x.cur, mc) : null, ge = rankOf(x.exp, me);
    const pair = (l1, a, l2, b, cls) => `<div class="tk-pair"><div><small>${l1}</small><span class="num">${a}</span></div><span class="arrow" aria-hidden="true">→</span><div><small>${l2}</small><span class="num ${cls || ''}">${b}</span></div></div>`;
    const mv = (from, to) => { if (from == null) return '<p class="tk-d flat">nouvelle dans la ligue</p>'; const [txt, cls] = places(from, to); return `<p class="tk-d ${cls}">${txt}</p>`; };
    // adversaires : les trois meilleures autres équipes de la ligue en niveau attendu (les trois suivantes si elle est dans le top 3)
    const opp = m.X.filter((y) => y !== x).slice(0, 3);
    const wins = opp.map((o) => ({ o, p26: x.cur != null ? winProb(x.cur, o.exp, t.tier) : null, p27: winProb(x.exp, o.exp, t.tier) }));
    const chances = wins.map(({ o, p26, p27 }) => {
      return `<div class="win"><span class="pc"><b>${h(tn(o.t.name))}</b><small>niveau attendu ${fmt(o.exp, 1)}</small></span><span class="wv">${p26 != null ? pctPt(p26) : '–'}</span><span class="wv"><b>${pctPt(p27)}</b></span><span class="wv ${p26 != null ? dCls((p27 - p26) * 100) : 'flat'}">${p26 != null ? pts(p27 - p26) : '–'}</span></div>`;
    }).join('');
    const [pl, pc] = gc != null ? places(gc, ge) : [null, 'flat'];
    const stateTxt = !t.tid ? 'nouvelle dans la ligue' : 'effectif ' + x.state;
    const mention = `Une partie, côté neutre, force des effectifs seulement : ni forme, ni entente, ni draft. Adversaires avec leur effectif ${N.season} annoncé (actuel s'il ne l'est pas). Rangs par poste parmi les titulaires actuels de la ligue.`;
    showSheet(`${sheetBar(tn(t.name))}<header class="tm-head"><div><h2 id="sheet-name">${h(tn(t.name))}</h2>
      <p class="meta">${h(LG)} (${h(t.region)}), ${stateTxt}<br>Effectif ${N.season} : ${ROLES.map((r) => h(t.nxt ? pseudo(t.nxt[r]) : '?')).join(' · ')}</p></div></header>
      <section><div class="split tk">
        <div>${pair(`Rang en ${h(LG)} ${LAST}`, x.rc != null ? ord(x.rc) : '–', `Rang attendu en ${N.season}`, ord(x.re))}${mv(x.rc, x.re)}</div>
        <div>${pair('Niveau actuel', x.cur != null ? fmt(x.cur, 1) : '–', 'Niveau attendu', fmt(x.exp, 1), noteCls(x.exp))}${x.d != null ? `<p class="tk-d ${dCls(x.d)}">${sgn(x.d)} point${Math.abs(x.d) >= 1.95 ? 's' : ''}</p>` : '<p class="tk-d flat">–</p>'}</div></div></section>
      <section><h3>Changements de joueurs</h3>
        <div class="chg chg-h"><span class="role">Poste</span><span class="pc">Joueur actuel</span><span class="pv">Valeur</span><span class="pc">Joueur attendu</span><span class="pv">Valeur</span><span class="cg">Changement</span></div>${rows}
        <p class="legend">La valeur est la note attendue en ligue majeure la saison suivante, celle qui entre dans le niveau de l'effectif. Joueur sans note ou poste pas annoncé : ${fmt(m.def, 1)}, le 25<sup>e</sup> centile des titulaires actuels de ${h(LG)}.${t.nxt ? '' : ' Effectif ' + N.season + ' pas annoncé : l\'effectif actuel est conservé pour le calcul.'}</p></section>
      <section><h3>Rang parmi les équipes des ligues majeures</h3>
        <div class="split tk tk1"><div>${pair('Rang actuel', gc != null ? ord(gc) : '–', `Rang attendu en ${N.season}`, ord(ge))}${gc != null ? mv(gc, ge) : mv(null)}</div></div>
        <p class="legend">${inMaj ? '' : `${h(LG)} n'est pas une ligue majeure : le rang est celui qu'aurait l'équipe parmi les ${fmt(maj.length)} équipes de ligue majeure. `}Parmi ${fmt(maj.length)} équipes de ligue majeure : niveaux actuels pour le rang actuel, niveaux attendus pour le rang attendu, chaque ligue avec sa propre valeur par défaut. Les niveaux sont sur l'échelle commune à toutes les ligues.</p></section>
      <section><h3>Chances de gagner une partie</h3>
        <div class="win win-h"><span class="pc">Contre</span><span class="wv">Effectif ${LAST}</span><span class="wv">Effectif ${N.season}</span><span class="wv">Écart</span></div>${chances}
        <p class="legend">Contre les trois meilleures autres équipes de ${h(LG)} en niveau attendu ${N.season}${x.re <= 3 ? ' (l\'équipe est dans le top 3 : la quatrième équipe complète la liste)' : ''}. « Effectif ${LAST} » : niveau actuel de l'équipe contre le niveau attendu de l'adversaire ; « effectif ${N.season} » : niveau attendu contre niveau attendu.</p></section>
      <section><p class="legend" style="margin-top:0">${mention} Effectifs annoncés : ${h(N.source)}.</p></section>`,
      { kind: 'team', t, x, N, LG, LAST, stateTxt, cardRows, def: m.def, wins, gc, ge, nMaj: maj.length, inMaj, mention, pseudo, file: cardFile(t.name, N.season) }, { tm: i, season: state.season });
  }

  /* ============================================================ 10. cartes image (bouton « Exporter en PNG » des fiches)
     La carte est dessinée à la main dans un <canvas> (API Canvas 2D), jamais copiée depuis la page : pas de capture, pas de SVG
     foreignObject (canvas souillé sous Safari). Chaque fiche passe ses valeurs à showSheet : la carte reprend les mêmes nombres. */
  const CARD_W = 1080, CARD_PAD = 56, CARD_SCALE = 2;
  const SITE = 'Rift Scout · oradixx.github.io/rift-scout';
  const cardFile = (who, season) => 'rift-scout-' + (who + '-' + season).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') + '.png';
  const cardNoteC = (n) => ({ 't-gold': 'gold', 't-hi': 'ink', 't-mid': 'ink', 't-low': 'ink-3' }[noteCls(n)]);
  const cardDeltaC = (cls) => ({ up: 'up', down: 'down', flat: 'ink-3' }[cls]);
  /* couleurs lues au moment du clic : thème clair ou sombre et teinte du calcul actif */
  function cardPalette() {
    const C = {};
    ['bg', 's1', 's3', 'ink', 'ink-2', 'ink-3', 'line', 'line-2', 'accent', 'gold', 'up', 'down', 'display', 'text', 'mono', 'serif', 'top', 'jungle', 'mid', 'adc', 'support'].forEach((k) => { C[k] = cssv('--' + k); });
    return C;
  }
  async function cardFonts() {
    try {
      await document.fonts.ready;
      await Promise.all(['900 40px "Big Shoulders Display"', '800 40px "Big Shoulders Display"', '400 40px "Instrument Serif"', '400 20px "Plus Jakarta Sans"', '600 20px "Plus Jakarta Sans"', '700 20px "Plus Jakarta Sans"', '500 20px "JetBrains Mono"'].map((f) => document.fonts.load(f)));
    } catch (e) { /* polices indisponibles : les piles de repli prennent le relais */ }
  }
  function fitText(ctx, s, max) {   // texte tronqué à une largeur, avec « … »
    s = String(s);
    if (ctx.measureText(s).width <= max) return s;
    while (s.length > 1 && ctx.measureText(s + '…').width > max) s = s.slice(0, -1);
    return s.trimEnd() + '…';
  }
  function wrapLines(ctx, s, max, maxLines) {   // retour à la ligne aux espaces ; la dernière ligne permise est tronquée
    const lines = []; let cur = '';
    for (const w of String(s).split(' ')) {
      const t = cur ? cur + ' ' + w : w;
      if (cur && ctx.measureText(t).width > max) { lines.push(cur); cur = w; } else cur = t;
    }
    if (cur) lines.push(cur);
    return maxLines && lines.length > maxLines ? lines.slice(0, maxLines - 1).concat(fitText(ctx, lines.slice(maxLines - 1).join(' '), max)) : lines;
  }
  /* o : { px, w (graisse), disp (police des chiffres), c (clé de couleur ou couleur CSS), align, max (largeur de troncature) } */
  function cardPen(ctx, C, H) {
    const set = (o) => { ctx.font = `${o.w || 400} ${o.px || 24}px ${o.disp ? C.display : o.serif ? C.serif : o.mono ? C.mono : C.text}`; ctx.fillStyle = C[o.c || 'ink'] || o.c; ctx.textAlign = o.align || 'left'; ctx.textBaseline = 'alphabetic'; };
    const P = {
      ctx, C,
      rect(x, y, w, h, c) { ctx.fillStyle = C[c] || c; ctx.fillRect(x, y, w, h); },
      panel(x, y, w, h) {   // rectangle arrondi, fond papier, filet
        const r = 10; ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
        ctx.fillStyle = C.s1; ctx.fill(); ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.stroke();
      },
      text(s, x, y, o) { set(o); const t = o.max ? fitText(ctx, s, o.max) : String(s); ctx.fillText(t, x, y); return ctx.measureText(t).width; },
      lines(s, max, o, n) { set(o); return wrapLines(ctx, s, max, n); },
      para(s, x, y, max, o, lh, n) { const L = P.lines(s, max, o, n); L.forEach((l, i) => P.text(l, x, y + i * lh, o)); return y + L.length * lh; },   // rend la ligne suivante
      width(s, o) { set(o); return ctx.measureText(s).width; },
      /* grand chiffre en police d'affichage, réduit pour tenir dans max ; suf : exposant (er, e) */
      big(s, x, y, max, px, c, suf) {
        let size = px; const o = () => ({ px: size, w: 800, disp: 1, c });
        while (size > 36 && P.width(s, o()) + (suf ? size * 0.5 : 0) > max) size -= 4;
        const w = P.text(s, x, y, o());
        if (suf) P.text(suf, x + w + 2, y - size * 0.4, { px: size * 0.42, w: 800, disp: 1, c });
        return size;
      },
      arrow(x, y, w, c) { ctx.strokeStyle = C[c]; ctx.lineWidth = 3; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + w, y); ctx.moveTo(x + w - 9, y - 9); ctx.lineTo(x + w, y); ctx.lineTo(x + w - 9, y + 9); ctx.stroke(); },
      /* barre horizontale de note (échelle 30 à 99 comme la page), avec un repère vertical facultatif */
      bar(x, y, w, n, ref, c) {
        const f = (v) => Math.max(0, Math.min(1, (v - 30) / 69));
        P.rect(x, y, w, 16, 's3'); P.rect(x, y, Math.max(2, w * f(n)), 16, c);
        if (ref != null) P.rect(x + w * f(ref) - 1.5, y - 5, 3, 26, 'ink');
      },
      fill() { P.rect(0, 0, CARD_W, H || 0, 'bg'); }
    };
    return P;
  }
  /* deux valeurs reliées par une flèche, dans un cadre ; a et b : { label, num, suf, c }, foot : { txt, c } */
  function cardPair(P, x, y, w, a, b, foot) {
    const col = (w - 48 - 52) / 2, BIG = 96;
    P.panel(x, y, w, 236);
    [[a, x + 24], [b, x + 24 + col + 52]].forEach(([v, vx]) => {
      P.lines(v.label, col, { px: 19, c: 'ink-3' }, 2).forEach((l, i) => P.text(l, vx, y + 40 + i * 24, { px: 19, c: 'ink-3' }));
      P.big(v.num, vx, y + 160, col - 4, BIG, v.c, v.suf);
    });
    P.arrow(x + 24 + col + 12, y + 160 - BIG * 0.35, 28, 'ink-3');
    P.text(foot.txt, x + 24, y + 208, { px: 26, w: 700, c: foot.c, max: w - 48 });
  }
  const cardMove = (from, to) => { if (from == null) return { txt: 'nouvelle dans la ligue', c: 'ink-3' }; const [txt, cls] = places(from, to); return { txt, c: cardDeltaC(cls) }; };
  /* bas de carte : mention, source, calcul utilisé et signature ; rend la hauteur totale de la carte */
  function cardFoot(P, y, texts, calcTxt) {
    const L = CARD_PAD, IW = CARD_W - 2 * L;
    P.rect(L, y, IW, 1, 'line'); y += 36;
    texts.forEach((t) => { y = P.para(t, L, y, IW, { px: 20, c: 'ink-2' }, 28) + 4; });
    y += 14;
    const sw = P.text(SITE, CARD_W - L, y, { px: 22, w: 700, c: 'accent', align: 'right' });
    P.text(calcTxt, L, y, { px: 22, w: 600, c: 'ink-2', max: IW - sw - 24 });
    return y + 48;
  }
  const cardStripe = (P) => P.rect(0, 0, CARD_W, 10, 'accent');

  function drawTeamCard(P, M) {
    const L = CARD_PAD, IW = CARD_W - 2 * L, { t, x, N, LG } = M, to = D.seasons[M.LAST].to;
    P.fill();
    // en-tête : nom, ligue, effectif annoncé, date des données
    const MET = { px: 26, c: 'ink-2' };
    const eff = P.lines(`Effectif ${N.season} : ${ROLES.map((r) => (t.nxt ? M.pseudo(t.nxt[r]) : '?')).join(' · ')}`, IW, MET, 2);
    const head = [`${LG} (${t.region}), ${M.stateTxt}`, ...eff, `Données au ${cDate(to, true)}`];
    const bandH = 10 + 36 + 70 + 18 + head.length * 36 + 26;
    P.rect(0, 0, CARD_W, bandH, 's1'); P.rect(0, bandH - 1, CARD_W, 1, 'line'); cardStripe(P);
    P.text(tn(t.name), L, 10 + 36 + 66, { px: 84, w: 900, disp: 1, max: IW });
    head.forEach((l, i) => P.text(l, L, 10 + 36 + 70 + 18 + 26 + i * 36, i === head.length - 1 ? { px: 22, c: 'ink-3' } : MET));
    let y = bandH;
    const title = (s) => { y += 60; P.text(s, L, y, { px: 30, w: 700 }); y += 34; };
    // rangs et niveaux
    y += 32;
    const pw = (IW - 24) / 2, mv = cardMove(x.rc, x.re), gap = x.d == null ? { txt: '–', c: 'ink-3' } : { txt: `${sgn(x.d)} point${Math.abs(x.d) >= 1.95 ? 's' : ''}`, c: cardDeltaC(dCls(x.d)) };
    cardPair(P, L, y, pw, { label: `Rang en ${LG} ${M.LAST}`, num: x.rc != null ? String(x.rc) : '–', suf: x.rc != null ? (x.rc === 1 ? 'er' : 'e') : '', c: 'ink' },
      { label: `Rang attendu en ${N.season}`, num: String(x.re), suf: x.re === 1 ? 'er' : 'e', c: 'ink' }, mv);
    cardPair(P, L + pw + 24, y, pw, { label: 'Niveau actuel', num: x.cur != null ? fmt(x.cur, 1) : '–', c: 'ink' },
      { label: 'Niveau attendu', num: fmt(x.exp, 1), c: cardNoteC(x.exp) }, gap);
    y += 236;
    // changements par poste
    title('Changements de joueurs');
    const W = [84, 262, 64, 262, 64, 116], gp = (IW - W.reduce((a, b) => a + b, 0)) / 5, cx = [];
    W.reduce((px, w, i) => { cx[i] = px; return px + w + gp; }, L);
    const H3 = { px: 19, w: 600, c: 'ink-3' }, right = (i) => cx[i] + W[i];
    [['Poste', 0], ['Joueur actuel', 1], ['Valeur', 2, 1], ['Joueur attendu', 3], ['Valeur', 4, 1], ['Changement', 5, 1]].forEach(([s, i, r]) => P.text(s, r ? right(i) : cx[i], y + 4, r ? { ...H3, align: 'right' } : H3));
    y += 22;
    const cell = (o, i, yy, isNew, empty) => {
      if (o) {
        P.text(o.nm, cx[i], yy + 34, { px: 27, w: isNew ? 700 : 400, c: o.gone ? 'ink-3' : 'ink', max: W[i] });
        if (o.subTxt) P.text(o.subTxt, cx[i], yy + 62, { px: 20, c: 'ink-3', max: W[i] });
        P.text(fmt(o.val, 1), right(i + 1), yy + 36, { px: 34, w: 800, disp: 1, c: cardNoteC(o.val), align: 'right' });
      } else {
        P.text(empty, cx[i], yy + 34, { px: 27, c: 'ink-3', max: W[i] });
        if (empty !== '–') P.text(fmt(M.def, 1), right(i + 1), yy + 36, { px: 34, w: 800, disp: 1, c: 'ink-3', align: 'right' });
      }
    };
    M.cardRows.forEach((r) => {
      P.rect(L, y, IW, 1, 'line-2');
      P.text(r.r, cx[0], y + 34, { px: 21, w: 600, c: 'ink-3' });
      cell(r.cInfo, 1, y, false, '–'); cell(r.nInfo, 3, y, !r.same, 'pas encore annoncé');
      P.text(r.dv == null ? '—' : sgn(r.dv), right(5), y + 36, { px: 28, w: 700, c: r.dv == null ? 'ink-3' : cardDeltaC(dCls(r.dv)), align: 'right' });
      y += 84;
    });
    // rang parmi les équipes des ligues majeures
    title('Rang parmi les équipes des ligues majeures');
    cardPair(P, L, y, pw, { label: 'Rang actuel', num: M.gc != null ? String(M.gc) : '–', suf: M.gc != null ? (M.gc === 1 ? 'er' : 'e') : '', c: 'ink' },
      { label: `Rang attendu en ${N.season}`, num: String(M.ge), suf: M.ge === 1 ? 'er' : 'e', c: 'ink' }, cardMove(M.gc, M.ge));
    P.para(`${M.inMaj ? '' : `${LG} n'est pas une ligue majeure : le rang est celui qu'aurait l'équipe parmi les ${fmt(M.nMaj)} équipes de ligue majeure. `}Parmi ${fmt(M.nMaj)} équipes de ligue majeure : niveaux actuels pour le rang actuel, niveaux attendus pour le rang attendu.`, L + pw + 24, y + 34, pw, { px: 20, c: 'ink-2' }, 28, 6);
    y += 236;
    // chances de gagner une partie
    if (M.wins.length) {
      title('Chances de gagner une partie');
      const VR = [CARD_W - L - 340, CARD_W - L - 190, CARD_W - L], vr = (k) => VR[k];   // bords droits des trois colonnes de chiffres
      P.text('Contre', L, y + 4, H3);
      [`Effectif ${M.LAST}`, `Effectif ${N.season}`, 'Écart'].forEach((s, k) => P.text(s, vr(k), y + 4, { ...H3, align: 'right' }));
      y += 22;
      M.wins.forEach(({ o, p26, p27 }) => {
        P.rect(L, y, IW, 1, 'line-2');
        P.text(tn(o.t.name), L, y + 34, { px: 27, w: 700, max: VR[0] - 120 - L });
        P.text(`niveau attendu ${fmt(o.exp, 1)}`, L, y + 60, { px: 20, c: 'ink-3' });
        P.text(p26 != null ? pctPt(p26) : '–', vr(0), y + 38, { px: 28, c: 'ink-2', align: 'right' });
        P.text(pctPt(p27), vr(1), y + 38, { px: 28, w: 700, align: 'right' });
        P.text(p26 != null ? pts(p27 - p26) : '–', vr(2), y + 38, { px: 28, w: 700, c: p26 != null ? cardDeltaC(dCls((p27 - p26) * 100)) : 'ink-3', align: 'right' });
        y += 76;
      });
      y += 4;
      P.para(`Contre les trois meilleures autres équipes de ${LG} en niveau attendu ${N.season}${x.re <= 3 ? ' (l\'équipe est dans le top 3 : la quatrième équipe complète la liste)' : ''}.`, L, y + 26, IW, { px: 20, c: 'ink-3' }, 28);
      y += 54;
    }
    y += 24;
    return cardFoot(P, y, [M.mention, `Effectifs annoncés : ${N.source}.`], `Calcul : ${CALC_NAME[state.calc]}`);
  }

  /* carte joueur, 1200 × 675 : le relief à gauche, l'essentiel de la fiche à droite */
  const PCARD = { w: 1200, h: 675 };
  function drawPlayerCard(P, M) {
    const { p, m } = M, ctx = P.ctx, W = PCARD.w, H = PCARD.h, LW = 460, L = LW + 44, IW = W - L - 44, rc = P.C[p.role.toLowerCase()], to = D.seasons[M.season].to;
    P.rect(0, 0, W, H, 'bg');
    const cv = document.createElement('canvas'), pk = { x: LW / 2, y: 300, R: 128, h: peakH(p.note), r: radii(p.f), c: roleRgb(p.role) };
    paintField(cv, terrainField(LW, H, [pk]), CARD_SCALE, 1, terrainStyle()); ctx.drawImage(cv, 0, 0, LW, H);
    P.text(p.role, 40, 58, { px: 24, w: 700 });
    P.text(nInt(p.note) + '', LW / 2, 366, { px: 190, w: 900, disp: 1, c: cardNoteC(p.note), align: 'center' });
    const mg = margeOf(p); if (mg != null) P.text('± ' + fmt(mg, 1), LW / 2, 404, { px: 20, w: 500, mono: 1, c: 'ink', align: 'center' });
    P.text(`${ordTxt(M.rankIn)} des ${M.grp}`, 40, H - 62, { px: 21, w: 700, max: LW - 80 });
    P.text(`Saison ${M.season}, ${p.n} parties, au ${cDate(to, true)}`, 40, H - 32, { px: 18, c: 'ink-2', max: LW - 80 });
    // nom, équipe
    let size = 92; while (size > 44 && P.width(p.name, { px: size, serif: 1 }) > IW) size -= 4;
    P.text(p.name, L, 98, { px: size, serif: 1 });
    P.text([tn(p.team), `${lgName(p.league)} (${p.region})`, p.age ? p.age + ' ans' : ''].filter(Boolean).join(', '), L, 146, { px: 21, c: 'ink-2', max: IW });
    // quatre chiffres
    const cells = [['Niveau d\'équipe', nInt(p.team_lvl) + '', 'ink'], ['Écart individuel', sgn(p.note - p.team_lvl), gapInd(p) >= 0 ? 'up' : 'down'], [recentLbl(), p.rc ? nInt(p.rc[0]) + '' : '–', p.rc ? cardNoteC(p.rc[0]) : 'ink-3'], ['Victoires', pctTxt(p.st.win), 'ink']];
    cells.forEach(([l, v, c], i) => { const x = L + i * IW / 4; P.rect(x, 172, 1, 76, 'line'); P.text(l, x + 14, 190, { px: 14.5, c: 'ink-3', max: IW / 4 - 20 }); P.text(v, x + 14, 242, { px: 50, w: 800, disp: 1, c }); });
    // huit facettes, en deux colonnes
    const cw = (IW - 40) / 2;
    FAC.forEach((f, i) => {
      const v = p.f[i]; if (v == null) return;
      const x = L + (i >> 2) * (cw + 40), y = 300 + (i % 4) * 66, X = (n) => clamp((n - 30) / 69, 0, 1) * cw;
      P.text(fLabel(f, p.role), x, y, { px: 18, w: 600, max: cw - 50 }); P.text(nInt(v) + '', x + cw, y + 3, { px: 32, w: 800, disp: 1, c: cardNoteC(v), align: 'right' });
      P.rect(x, y + 14, cw, 8, 's3'); ctx.globalAlpha = v >= p.note0 ? 1 : 0.5; P.rect(x, y + 14, X(v), 8, rc); ctx.globalAlpha = 1; P.rect(x + X(m.f[i]) - 1, y + 10, 2, 16, 'ink');
    });
    P.text(`Trait : médiane des ${M.grp}.`, L, 566, { px: 15, c: 'ink-3', max: IW });
    P.rect(L, 592, IW, 1, 'line');
    const sw = P.text(SITE, W - 44, H - 38, { px: 17, w: 700, c: 'accent', align: 'right' });
    P.text(`Calcul ${CALC_NAME[state.calc]}`, L, H - 38, { px: 17, w: 600, c: 'ink-2', max: IW - sw - 16 });
    return H;
  }

  function saveCanvas(cv, file) {
    const fallback = () => {   // pas de toBlob, ou échec : l'image s'ouvre dans un nouvel onglet
      const w = window.open('', '_blank'); if (!w) return;
      const im = w.document.createElement('img'); im.src = cv.toDataURL('image/png'); im.alt = file; im.style.maxWidth = '100%';
      w.document.title = file; w.document.body.style.margin = '0'; w.document.body.appendChild(im);
    };
    if (!cv.toBlob) return fallback();
    try {
      cv.toBlob((blob) => {
        if (!blob) return fallback();
        const url = URL.createObjectURL(blob), a = document.createElement('a');
        a.href = url; a.download = file; document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
      }, 'image/png');
    } catch (e) { fallback(); }
  }
  async function downloadCard(btn) {
    const c = card; if (!c || btn.disabled) return;
    btn.disabled = true;
    try {
      await cardFonts();
      const C = cardPalette(), team = c.kind === 'team', draw = team ? drawTeamCard : drawPlayerCard, W = team ? CARD_W : PCARD.w;
      const H = team ? Math.ceil(draw(cardPen(document.createElement('canvas').getContext('2d'), C), c)) : PCARD.h;   // équipe : première passe, pour mesurer la hauteur
      const cv = document.createElement('canvas'); cv.width = W * CARD_SCALE; cv.height = H * CARD_SCALE;
      const ctx = cv.getContext('2d'); ctx.scale(CARD_SCALE, CARD_SCALE);
      draw(cardPen(ctx, C, H), c);
      saveCanvas(cv, c.file); toast('Image enregistrée');
    } finally { btn.disabled = false; }
  }
  let toastT = 0;
  function toast(txt) { const t = $('#toast'); t.textContent = txt; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2200); }
  async function copyLink() {
    try { await navigator.clipboard.writeText(location.href); } catch (e) {
      const t = document.createElement('textarea'); t.value = location.href; t.style.cssText = 'position:fixed;opacity:0'; $('#sheet').append(t); t.select(); try { document.execCommand('copy'); } catch (x) { /* copie refusée */ } t.remove();
    }
    toast('Lien copié');
  }

  /* ============================================================ 11. méthode */
  function renderMethod() {
    if (!$('#toc').firstChild) {   // sommaire tiré des titres de la page
      $('#toc').innerHTML = '<ul>' + [...document.querySelectorAll('.prose h2')].map((x, i) => { x.id = 'methode-' + (i + 1); x.tabIndex = -1; return `<li><a href="#${x.id}">${x.innerHTML}</a></li>`; }).join('') + '</ul>';
    }
    const w = D.weights;
    $('#wtable').innerHTML = '<thead><tr><th>Facette</th>' + ROLES.map((r) => `<th><span class="r-${r}">${roleIc(r)}</span>${r}</th>`).join('') + '</tr></thead><tbody>' +
      FAC.map((f) => `<tr><td>${FLABEL[f]}${f === 'lane' ? ' (jungle : avance à 15 min)' : ''}</td>${ROLES.map((r) => `<td class="r-${r}"><span class="heat" style="--a:${Math.round(Math.min(1, w[r][f] / 0.3) * 48)}%">${w[r][f] ? fmt(w[r][f] * 100) + ' %' : '–'}</span></td>`).join('')}</tr>`).join('') + '</tbody>';
    const L = Object.entries(S.leagues).filter(([l]) => S.players.some((p) => p.league === l)).sort((a, b) => b[1] - a[1]);
    $('#lgs').innerHTML = L.map(([l, v]) => `<div class="lg"><span title="${h(D.desc[l] || lgName(l))}">${h(lgName(l))}</span>${railBar(v)}<b>${nInt(v)}</b></div>`).join('');
    $('#m-season').textContent = state.season;
    const pj = D.proj && (D.proj[state.calc] || D.proj.rift);
    $('#m-up').textContent = pj && pj.ci80 ? `En calcul ${CALC_NAME[state.calc]}, un joueur de deuxième niveau noté 80 est estimé à ${fmt(pj.a + pj.b * 80, 1)}, et la droite elle-même est incertaine : entre ${fmt(pj.ci80[0], 1)} et ${fmt(pj.ci80[1], 1)} à 95 %.` : '';
    $('#m-up-n').textContent = pj && pj.n ? `repose sur ${pj.n} montées` : 'repose sur les montées de cette paire de saisons';
    $('#m-meta').textContent = D.meta ? `${D.meta.matched} joueurs de la saison ${D.meta.season} y sont reliés.` : '';
    $('#m-contracts').textContent = CT ? `${CT.matched} joueurs de la saison ${CT.season} y sont reliés (relevé du ${cDate(CT.fetched, true)}). Un contrat qui se termine avant le ${cDate(CT.free_until, true)} est compté comme une fin de contrat.` : '';
  }

  /* ============================================================ 12. recherche rapide (Cmd ou Ctrl + K, ou /) */
  const VIEWS = [['rank', 'Classement'], ['scout', 'Scouting'], ['cracks', 'Cracks'], ['power', 'Équipes'], ['transfers', 'Transferts'], ['method', 'Méthode']];
  let palAt = 0;
  function openPal() {
    const d = $('#pal'); if (d.open) return;
    $('#pal-q').value = ''; drawPal(); d.showModal(); $('#pal-q').focus();
  }
  function drawPal() {
    const q = plain($('#pal-q').value.trim()), rk = (s) => { s = plain(s); return s === q ? 0 : s.startsWith(q) ? 1 : 2; };
    const hit = (a, name, val) => a.filter((x) => plain(name(x)).includes(q)).sort((x, y) => (q ? rk(name(x)) - rk(name(y)) : 0) || val(y) - val(x));
    const P = q ? hit(S.players, (p) => p.name, (p) => p.note).slice(0, 7) : S.players.slice(0, 5), T = q ? hit(S.teams, (t) => tn(t.name), (t) => t.lvl).slice(0, 5) : [], V = VIEWS.filter(([, t]) => !q || plain(t).includes(q));
    const o = [];
    const item = (attr, html) => { o.push(1); return `<div class="pal-i" role="option" id="pal-${o.length - 1}" aria-selected="${o.length === 1}" ${attr}>${html}</div>`; };
    const grp = (t, L) => (L.length ? `<div role="group" aria-label="${t}"><p>${t}</p>${L.join('')}</div>` : '');
    $('#pal-list').innerHTML = grp(q ? 'Joueurs' : 'Mieux notés', P.map((p) => item(`data-pal-p="${p.id}"`, `<span class="r-${p.role}">${mini(p, p.note)}</span><span><b>${h(p.name)}</b> <small>${p.role}, ${h(tn(p.team))}, ${h(lgName(p.league))}</small></span>${num(p.note)}`))) +
      grp('Équipes, à ouvrir dans Scouting', T.map((t) => item(`data-pal-t="${h(t.tid)}"`, `<span></span><span><b>${h(tn(t.name))}</b> <small>${h(lgName(t.league))}</small></span>${num(t.lvl)}`))) +
      grp('Vues', V.map(([k, t]) => item(`data-pal-v="${k}"`, `<span></span><span><b>${t}</b></span>${ic('go')}`))) || `<p class="none">Rien ne correspond à « ${h($('#pal-q').value)} » en ${state.season}.</p>`;
    palAt = 0; $('#pal-q').setAttribute('aria-activedescendant', o.length ? 'pal-0' : '');
  }
  function movePal(d) {
    const I = [...document.querySelectorAll('.pal-i')]; if (!I.length) return;
    I[palAt].setAttribute('aria-selected', 'false'); palAt = (palAt + d + I.length) % I.length;
    I[palAt].setAttribute('aria-selected', 'true'); I[palAt].scrollIntoView({ block: 'nearest' }); $('#pal-q').setAttribute('aria-activedescendant', I[palAt].id);
  }
  function runPal(el) {
    if (!el) return;
    $('#pal').close();
    if (el.dataset.palP) { if (!sheetOpen()) opener = { el: document.activeElement, sel: `[data-p="${el.dataset.palP}"]` }; openSheet(el.dataset.palP); return; }
    const v = el.dataset.palV || 'scout';
    if (sheetOpen()) leaveSheetTo(v); else if (v !== state.view) { state.view = v; pushNav(); }
    if (el.dataset.palT) { fillSelects(); render(true); setTeam(el.dataset.palT); } else render();
    window.scrollTo(0, 0);
  }

  /* ============================================================ 13. événements d'interface */
  const RENDER = { rank: renderRank, scout: renderScout, cracks: renderCracks, power: renderPower, transfers: renderTransfers, method: renderMethod };
  function render(quiet) {
    document.querySelectorAll('[data-view]').forEach((b) => { if (b.dataset.view === state.view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
    document.querySelectorAll('.view').forEach((v) => (v.hidden = v.id !== 'view-' + state.view));
    document.querySelectorAll('.set-calc [data-calc]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.calc === state.calc));
    document.querySelectorAll('.set-season [data-season]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.season === (savedSeason || state.season)));
    $('#calc-m').value = state.calc; $('#season-m').value = savedSeason || state.season;
    RENDER[state.view](); if (state.view !== 'scout') renderTryBar();
    document.title = VIEWS.find((v) => v[0] === state.view)[1] + ' · Rift Scout';
    if (!quiet) syncUrl();
  }
  function setCalc(c) {
    state.calc = c; try { localStorage.setItem('rs-calc', c); } catch (e) { /* stockage indisponible */ }
    applyCalc(); load(); render(); redoSheet();
  }
  function setSeason(y) {
    state.season = y; savedSeason = null; Object.assign(state.sc, { plan: {}, tryTier: {}, tid: null, ref: null, wait: null, waitTier: '' });
    load(); sanitize(); fillSelects(); render();
  }
  function setTheme(t) {
    document.documentElement.dataset.theme = t; try { localStorage.setItem('rs-theme', t); } catch (e) { /* stockage indisponible */ }
    $('meta[name=theme-color]').content = t === 'light' ? '#F5F3EE' : '#080A0F';
    $('#theme').setAttribute('aria-label', t === 'light' ? 'Passer au thème sombre' : 'Passer au thème clair');
    drawFive(); drawSheetMap();
  }
  const smooth = () => (RM.matches ? 'auto' : 'smooth');
  function closeHints(but) { document.querySelectorAll('[data-hint][aria-expanded=true]').forEach((x) => { if (x !== but) { x.setAttribute('aria-expanded', 'false'); x.nextElementSibling.hidden = true; } }); }
  function openFrom(el) {   // ouvre la fiche de l'élément cliqué
    const id = el.dataset.p, listed = el.closest('#rows,#five,#scout-rows,#crack-rows');
    if (!el.closest('#sheet')) opener = { el, sel: `#${el.parentElement.closest('[id]').id} [data-p="${id}"]` };
    openAt(state.view === 'transfers' ? LAST : state.season, id, el.dataset.cmp, listed ? ctxOf(id) : null);
  }
  function keepSeason() { if (savedSeason) { savedSeason = null; lgCache = {}; state.sc.tid = null; state.sc.plan = {}; state.sc.tryTier = {}; sanitize(); fillSelects(); } }
  function tryPlayer(id) {
    const p = byId.get(id), sc = state.sc, had = sc.plan[p.role] === id, from = state.view;
    delete sc.plan[p.role]; delete sc.tryTier[p.role];
    if (!had) {
      sc.plan[p.role] = id;   // retiré puis remis : le dernier essai est toujours le dernier de la liste
      if (from === 'cracks') { const x = cracks().find((y) => y.p === p); if (x) sc.tryTier[p.role] = String(x.tier); }
      else if (from === 'scout' && sc.tier !== '' && !sc.league && p.tier !== +sc.tier) sc.tryTier[p.role] = sc.tier;
    }
    if (from !== 'scout' || p.role !== sc.role) sc.ref = null;
    sc.role = p.role;
    if (from !== 'scout') { leaveSheetTo('scout'); render(); window.scrollTo(0, 0); return; }
    closeSheet(); keepPlace(id, renderScout);
  }
  /* essai sans équipe choisie : on passe à Scouting, qui demande l'équipe puis place le joueur */
  function tryWait(id) {
    keepSeason();
    const p = byId.get(id), sc = state.sc, tier = state.view === 'cracks' ? cracks().find((y) => y.p === p) : null;
    Object.assign(sc, { tid: null, plan: {}, tryTier: {}, ref: null, wait: id, waitTier: tier ? String(tier.tier) : '', role: p.role }); $('#team-input').value = '';
    if (sheetOpen()) leaveSheetTo('scout'); else if (state.view !== 'scout') { state.view = 'scout'; pushNav(); }
    render(); window.scrollTo(0, 0); $('#team-input').focus({ preventScroll: true });
  }
  function replaceOf(id) {
    keepSeason();
    const p = byId.get(id), t = S.teams.find((x) => x.roster[p.role] === id);
    Object.assign(state.sc, { plan: {}, tryTier: {}, wait: null, waitTier: '', role: p.role, ref: id, tid: t ? t.tid : null }); $('#team-input').value = '';
    leaveSheetTo('scout'); render(); window.scrollTo(0, 0);
  }
  const RESET = {
    rank: () => { Object.assign(state, { role: '', tier: '0', region: '', league: '', event: '', contract: '', basis: 'season', sortBy: 'note', minG: 15, q: '', shown: 100 }); fillSelects(); render(); },
    scout: () => { Object.assign(state.sc, { contract: '', maxAge: 0, res: '', tier: '', region: '', league: '', minNote: 0, minG: 20, reach: true, q: '', shown: 60 }); renderScout(); },
    cracks: () => { Object.assign(state.sc.cr, { role: '', maxAge: 22, region: '', deep: false, minG: 15, contract: '', fresh: false, all: false, noAge: false, shown: 60 }); render(); }
  };
  /* boutons : attribut data-*, action */
  const ACT = {
    hint: (b) => { const open = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', open); b.nextElementSibling.hidden = !open; },
    ftoggle: (b) => { const x = $('#' + b.getAttribute('aria-controls')), open = x.hidden; x.hidden = !open; b.setAttribute('aria-expanded', open); },
    try: (b) => tryPlayer(b.dataset.try), trywait: (b) => tryWait(b.dataset.trywait), scout: (b) => replaceOf(b.dataset.scout),
    untry: (b) => {
      const sc = state.sc, r = b.dataset.untry, id = sc.plan[r], go = () => { if (r === 'all') { sc.plan = {}; sc.tryTier = {}; } else { delete sc.plan[r]; delete sc.tryTier[r]; } renderScout(); };
      if (b.closest('#trybar')) keepPlace(id, go); else { go(); const x = $(`#lineup [data-role="${r === 'all' ? sc.role : r}"]`); if (x) x.focus({ preventScroll: true }); }
    },
    tocmp: () => { const x = $('#compare'); x.open = true; x.scrollIntoView({ behavior: smooth(), block: 'start' }); $('summary', x).focus({ preventScroll: true }); },
    clearq: () => { state.q = ''; render(); $('#f-q').focus(); }, crall: () => { state.sc.cr.all = true; state.sc.cr.shown = 60; render(); }, crnoage: () => { state.sc.cr.noAge = true; state.sc.cr.shown = 60; render(); }, reset: (b) => { const line = b.closest('.count'); RESET[state.view](); if (line) $(`#view-${state.view} .f-btn`).focus({ preventScroll: true }); }, screset: () => RESET.scout(),
    view: (b) => goView(b.dataset.view), calc: (b) => setCalc(b.dataset.calc), season: (b) => setSeason(b.dataset.season),
    card: downloadCard, copy: copyLink, close: closeSheet, pal: openPal,
    theme: () => setTheme(document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'),
    tm: (b) => { if (!b.closest('#sheet')) opener = { el: b, sel: `#${b.parentElement.closest('[id]').id} [data-tm="${b.dataset.tm}"]` }; openTeamSheet(+b.dataset.tm); },
    p: openFrom, tid: (b) => { $('#suggest').hidden = true; setTeam(b.dataset.tid); },
    tier: (b) => { state.tier = b.dataset.tier; state.league = ''; if (state.event) { state.event = ''; state.minG = 15; } if (state.basis === 'only') state.basis = 'season'; state.shown = 100; render(); },
    ptier: (b) => { Object.assign(state.pw, { tier: b.dataset.ptier, league: '', shown: 100 }); render(); }, pbasis: (b) => { Object.assign(state.pw, { basis: b.dataset.pbasis, shown: 100 }); render(); },
    tlg: (b) => { state.tr.league = b.dataset.tlg; render(); },
    role: (b) => {
      if (b.closest('#f-roles')) { state.role = b.dataset.role; state.shown = 100; } else if (b.closest('#c-roles')) { state.sc.cr.role = b.dataset.role; state.sc.cr.shown = 60; } else { state.sc.role = b.dataset.role; state.sc.ref = null; state.sc.shown = 60; }
      render(); if (b.closest('#lineup') || !b.isConnected) { const x = $(`#lineup [data-role="${state.sc.role}"]`); if (x) x.focus({ preventScroll: true }); }
    }
  };
  const ORDER = ['hint', 'ftoggle', 'trywait', 'try', 'untry', 'tocmp', 'clearq', 'crall', 'crnoage', 'screset', 'reset', 'view', 'calc', 'season', 'scout', 'card', 'copy', 'close', 'pal', 'theme', 'tm', 'p', 'tid', 'tier', 'ptier', 'pbasis', 'tlg', 'role'];
  const MORE = { more: () => { state.shown += 100; }, 'scout-more': () => { state.sc.shown += 60; }, 'crack-more': () => { state.sc.cr.shown += 60; }, 'p-more': () => { state.pw.shown += 100; } };
  function onClick(e) {
    const a = e.target.closest('.toc a'); if (a) { e.preventDefault(); const x = $(a.getAttribute('href')); x.scrollIntoView({ behavior: smooth() }); x.focus({ preventScroll: true }); return; }
    if (!e.target.closest('.hint')) closeHints();
    if (!e.target.closest('.pick')) $('#suggest').hidden = true;
    const pi = e.target.closest('.pal-i'); if (pi) return runPal(pi);
    if (e.target === $('#pal')) return $('#pal').close();
    const fx = e.target.closest('.fx'); if (fx) { const r = $(`[data-rail="${fx.dataset.fac}"]`); if (r) { r.scrollIntoView({ behavior: smooth(), block: 'center' }); } return; }
    const b = e.target.closest('button,[data-p]');
    if (!b) { if (e.target.classList.contains('scrim')) closeSheet(); return; }
    if (b.id === 'clear-team') { Object.assign(state.sc, { plan: {}, tryTier: {}, tid: null, ref: null, wait: null, waitTier: '' }); $('#team-input').value = ''; return renderScout(); }
    if (MORE[b.id]) { MORE[b.id](); return render(); }
    const k = ORDER.find((x) => b.dataset[x] !== undefined); if (k) ACT[k](b);
  }
  function hoverFac(e) {   // facette survolée dans l'instrument : sa lecture remplace la légende, sa ligne s'allume
    const g = e.target.closest && e.target.closest('.fx'), cap = $('#fig-cap'); if (!cap) return;
    const i = g ? +g.dataset.fac : -1, p = cur && byId.get(cur.p); if (cap.dataset.on === String(i)) return; cap.dataset.on = i;
    document.querySelectorAll('[data-rail]').forEach((x) => x.classList.toggle('lit', +x.dataset.rail === i)); document.querySelectorAll('.fx').forEach((x) => x.classList.toggle('lit', x === g));
    cap.textContent = i < 0 || !p ? cap.dataset.def : `${fLabel(FAC[i], p.role)} : ${nInt(p.f[i])}, ${topTxt(p.fp[i])} des ${ROLE_PL[p.role]}, ${D.weights[p.role][FAC[i]] ? fmt(D.weights[p.role][FAC[i]] * 100) + ' % de la note' : 'hors note'}`;
  }
  function init() {
    const years = Object.keys(D.seasons).sort();
    $('.set-season').innerHTML = years.map((y) => `<button data-season="${y}">${y}</button>`).join(''); $('#season-m').innerHTML = years.map((y) => opt(y, y)).join('');
    document.querySelectorAll('[data-ri]').forEach((x) => { x.innerHTML = roleIc(x.dataset.ri); }); document.querySelectorAll('[data-ic]').forEach((x) => { x.innerHTML = ic(x.dataset.ic); });
    try { const c = localStorage.getItem('rs-calc'); if (CALC_NAME[c]) state.calc = c; } catch (e) { /* stockage indisponible */ }
    applyCalc(); load();
    const want = readHash(true); fillSelects();
    // hauteur du bandeau : tout ce qui se fixe dessous s'y cale
    const top = $('.top'), setTop = () => document.documentElement.style.setProperty('--top-h', top.offsetHeight + 'px');
    setTop(); new ResizeObserver(setTop).observe(top);
    new ResizeObserver(() => drawFive()).observe($('#five')); window.addEventListener('resize', () => { if (cur) drawSheetMap(); });
    try { history.scrollRestoration = 'manual'; } catch (e) { /* sans historique */ }
    $('#sheet').addEventListener('scroll', (e) => { e.currentTarget.classList.toggle('scrolled', e.currentTarget.scrollTop > 90); }, { passive: true });
    $('#sheet').addEventListener('pointerover', hoverFac);
    document.addEventListener('click', onClick);
    $('#t-slope').addEventListener('pointerover', (e) => { const x = e.target.closest('[data-sl]'), id = x && x.dataset.sl; $('#t-slope').classList.toggle('foc', !!x); document.querySelectorAll('#t-slope [data-sl]').forEach((y) => y.classList.toggle('lit', y.dataset.sl === id)); });
    $('#t-slope').addEventListener('pointerleave', () => $('#t-slope').classList.remove('foc'));
    const on = (id, fn) => $(id).addEventListener('input', (e) => { fn(e.target.type === 'checkbox' ? e.target.checked : e.target.value); state.shown = 100; state.sc.shown = 60; state.sc.cr.shown = 60; state.pw.shown = 100; RENDER[state.view](); syncUrl(); });
    const set = (o, k, f) => (v) => { o[k] = f ? f(v) : v; }, n0 = (v) => +v || 0, sc = state.sc, cr = sc.cr, pw = state.pw;
    on('#f-q', set(state, 'q')); on('#f-min', set(state, 'minG', n0)); on('#f-contract', set(state, 'contract')); on('#f-basis', set(state, 'basis')); on('#f-sort', set(state, 'sortBy'));
    on('#f-region', (v) => { state.region = v; if (v) { state.league = ''; if (state.basis === 'only' && !state.event) state.basis = 'season'; } });
    on('#f-league', (v) => { state.league = v; if (!state.event && state.basis === 'only') state.basis = 'season'; if (v) { state.tier = ''; state.region = ''; } });
    on('#f-event', (v) => { state.event = v; if (state.basis !== 'recent' || !v) state.basis = v ? 'only' : (state.basis === 'recent' ? 'recent' : 'season'); if (v) { state.tier = ''; state.minG = 0; } else { state.minG = 15; state.tier = '0'; } });
    on('#s-q', set(sc, 'q')); on('#s-sort', set(sc, 'sort')); on('#s-reach', set(sc, 'reach')); on('#s-contract', set(sc, 'contract')); on('#s-age', set(sc, 'maxAge', n0)); on('#s-res', set(sc, 'res')); on('#s-tier', set(sc, 'tier')); on('#s-region', set(sc, 'region')); on('#s-league', set(sc, 'league')); on('#s-note', set(sc, 'minNote', n0)); on('#s-min', set(sc, 'minG', n0));
    on('#c-age', set(cr, 'maxAge', (v) => +v || 22)); on('#c-region', set(cr, 'region')); on('#c-min', set(cr, 'minG', n0)); on('#c-contract', set(cr, 'contract')); on('#c-deep', set(cr, 'deep')); on('#c-fresh', set(cr, 'fresh')); on('#c-all', set(cr, 'all')); on('#c-noage', set(cr, 'noAge'));
    on('#p-region', (v) => { pw.region = v; pw.league = ''; }); on('#p-league', (v) => { pw.league = v; if (v) { pw.tier = ''; pw.region = ''; } });
    on('#t-league', set(state.tr, 'league'));
    $('#calc-m').addEventListener('input', (e) => setCalc(e.target.value)); $('#season-m').addEventListener('input', (e) => setSeason(e.target.value));
    $('#team-input').addEventListener('input', (e) => suggest(e.target.value)); $('#team-input').addEventListener('focus', (e) => e.target.select());
    $('#pal-q').addEventListener('input', drawPal);
    $('#desk-body').addEventListener('click', (e) => { if (e.target.closest('#compare>summary')) cmpOpen = !$('#compare').open; });
    $('#pal-q').addEventListener('keydown', (e) => { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); movePal(e.key === 'ArrowDown' ? 1 : -1); } if (e.key === 'Enter') { e.preventDefault(); runPal($('.pal-i[aria-selected=true]')); } });
    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName || '');
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if ($('#pal').open) $('#pal').close(); else openPal(); return; }
      if (e.key === '/' && !typing && !$('#pal').open) { e.preventDefault(); openPal(); return; }
      if ($('#pal').open) return;   // la boîte native gère Échap et la tabulation
      if (e.target.id === 'team-input' && e.key === 'Enter') { const x = $('#suggest [data-tid]'); if (x && !$('#suggest').hidden) { $('#suggest').hidden = true; setTeam(x.dataset.tid); } return; }
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('div.row[data-p]')) { e.preventDefault(); openFrom(e.target); }
      if (e.key === 'Escape') { closeSheet(); closeHints(); $('#suggest').hidden = true; }
      if (e.key === 'Tab' && sheetOpen()) {   // la tabulation tourne dans la fiche
        const F = [...$('#sheet').querySelectorAll('button:not(:disabled),a[href],summary')].filter((x) => x.offsetParent), i = F.indexOf(document.activeElement);
        if (e.shiftKey ? i <= 0 : i < 0 || i === F.length - 1) { e.preventDefault(); F[e.shiftKey ? F.length - 1 : 0].focus(); }
      }
    });
    setTheme(document.documentElement.dataset.theme || 'dark');
    render(true); histDo('replaceState', navNow(), pageHash()); window.addEventListener('popstate', onPop);
    if (want) openNav(want);
  }
  init();
})();
