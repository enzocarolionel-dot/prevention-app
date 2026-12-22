/*
 * QR code — dessin d'un texte court (lien vers l'application du téléphone), sans bibliothèque extérieure.
 * Norme ISO/IEC 18004 : octets, correction d'erreurs M (15 %), versions 1 à 20 (666 octets au plus). Vérifié avec des lecteurs indépendants.
 */
(function (PR) {
  'use strict';

  // Version → [octets de correction par bloc, blocs du groupe 1, octets par bloc, blocs du groupe 2 (un octet de plus)]
  const BLOCS = [null, [10, 1, 16, 0], [16, 1, 28, 0], [26, 1, 44, 0], [18, 2, 32, 0], [24, 2, 43, 0], [16, 4, 27, 0], [18, 4, 31, 0], [22, 2, 38, 2], [22, 3, 36, 2], [26, 4, 43, 1],
    [30, 1, 50, 4], [22, 6, 36, 2], [22, 8, 37, 1], [24, 4, 40, 5], [24, 5, 41, 5], [28, 7, 45, 3], [28, 10, 46, 1], [26, 9, 43, 4], [26, 3, 44, 11], [26, 3, 41, 13]];
  const REPERES = [null, [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34], [6, 22, 38], [6, 24, 42], [6, 26, 46], [6, 28, 50], [6, 30, 54], [6, 32, 58], [6, 34, 62],
    [6, 26, 46, 66], [6, 26, 48, 70], [6, 26, 50, 74], [6, 30, 54, 78], [6, 30, 56, 82], [6, 30, 58, 86], [6, 34, 62, 90]];
  const capacite = v => BLOCS[v][1] * BLOCS[v][2] + BLOCS[v][3] * (BLOCS[v][2] + 1);

  // ----- Correction d'erreurs (Reed-Solomon, corps à 256 éléments) -----
  const EXP = new Uint8Array(512), LOG = new Uint8Array(256);
  for (let i = 0, x = 1; i < 255; i++) { EXP[i] = EXP[i + 255] = x; LOG[x] = i; x = x << 1 ^ (x & 128 ? 0x11d : 0); }
  const mul = (a, b) => (a && b ? EXP[LOG[a] + LOG[b]] : 0);
  function correction(donnees, n) {
    let g = [1];
    for (let i = 0; i < n; i++) { const h = g.concat(0); g.forEach((c, k) => { h[k + 1] ^= mul(c, EXP[i]); }); g = h; }
    const r = donnees.concat(new Array(n).fill(0));
    donnees.forEach((_, i) => { const c = r[i]; if (c) g.forEach((x, k) => { r[i + k] ^= mul(x, c); }); });
    return r.slice(donnees.length);
  }

  /** Suite d'octets à dessiner : données complétées, découpées en blocs, entrelacées avec leur correction. */
  function mots(octets, v) {
    const bits = [], ajouter = (x, n) => { for (let i = n - 1; i >= 0; i--) bits.push(x >> i & 1); }, total = capacite(v);
    ajouter(4, 4); ajouter(octets.length, v < 10 ? 8 : 16); octets.forEach(o => ajouter(o, 8));
    ajouter(0, Math.min(4, total * 8 - bits.length));
    while (bits.length % 8) bits.push(0);
    const d = [];
    for (let i = 0; i < bits.length; i += 8) d.push(parseInt(bits.slice(i, i + 8).join(''), 2));
    for (let i = 0; d.length < total; i++) d.push(i % 2 ? 17 : 236);
    const [ec, n1, taille, n2] = BLOCS[v], blocs = [];
    for (let i = 0, p = 0; i < n1 + n2; i++) { const t = taille + (i >= n1 ? 1 : 0); blocs.push(d.slice(p, p + t)); p += t; }
    const corr = blocs.map(b => correction(b, ec)), r = [];
    for (let i = 0; i <= taille; i++) blocs.forEach(b => { if (i < b.length) r.push(b[i]); });
    for (let i = 0; i < ec; i++) corr.forEach(c => r.push(c[i]));
    return r;
  }

  const MASQUES = [(y, x) => (y + x) % 2 === 0, y => y % 2 === 0, (y, x) => x % 3 === 0, (y, x) => (y + x) % 3 === 0, (y, x) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
    (y, x) => y * x % 2 + y * x % 3 === 0, (y, x) => (y * x % 2 + y * x % 3) % 2 === 0, (y, x) => ((y + x) % 2 + y * x % 3) % 2 === 0];
  const reste = (x, g, n) => { let r = x << n; for (let i = 31 - Math.clz32(r); i >= n; i--) if (r >> i & 1) r ^= g << i - n; return r; };

  /** Tableau carré de booléens (vrai = noir), sans marge. */
  function dessiner(texte) {
    const octets = Array.from(new TextEncoder().encode(texte));
    let v = 1;
    while (v <= 20 && octets.length + (v < 10 ? 2 : 3) > capacite(v)) v++;
    if (v > 20) throw new Error('Texte trop long pour un QR code');
    const n = 17 + 4 * v, base = Array.from({ length: n }, () => new Array(n).fill(null));
    const poser = (y, x, b) => { if (y >= 0 && x >= 0 && y < n && x < n) base[y][x] = b; };
    [[0, 0], [0, n - 7], [n - 7, 0]].forEach(([y, x]) => { for (let i = -1; i < 8; i++) for (let j = -1; j < 8; j++) { const d = Math.max(Math.abs(i - 3), Math.abs(j - 3)); poser(y + i, x + j, d !== 2 && d !== 4); } });
    for (let i = 8; i < n - 8; i++) base[6][i] = base[i][6] = i % 2 === 0;
    const angle = (y, x) => (y === 6 && (x === 6 || x === n - 7)) || (y === n - 7 && x === 6); // déjà pris par les grands repères
    REPERES[v].forEach(y => REPERES[v].forEach(x => { if (!angle(y, x)) for (let i = -2; i < 3; i++) for (let j = -2; j < 3; j++) base[y + i][x + j] = Math.max(Math.abs(i), Math.abs(j)) !== 1; }));
    const format = (m, mettre) => {
      const f = (m << 10 | reste(m, 0x537, 10)) ^ 0x5412; // niveau M : 00
      for (let i = 0; i < 15; i++) {
        const b = !!(f >> i & 1);
        mettre(i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, 8, b);
        mettre(8, i < 8 ? n - 1 - i : i < 9 ? 7 : 14 - i, b);
      }
      mettre(n - 8, 8, true);
    };
    format(0, poser);
    if (v > 6) { const f = v << 12 | reste(v, 0x1f25, 12); for (let i = 0; i < 18; i++) { const b = !!(f >> i & 1), a = Math.floor(i / 3), c = n - 11 + i % 3; base[a][c] = base[c][a] = b; } }
    // Données : colonnes par deux, de droite à gauche, en montant puis en descendant
    const suite = [], libres = [];
    mots(octets, v).forEach(m => { for (let i = 7; i >= 0; i--) suite.push(m >> i & 1); });
    for (let x = n - 1, monte = true; x > 0; x -= 2, monte = !monte) {
      if (x === 6) x--;
      for (let i = 0; i < n; i++) { const y = monte ? n - 1 - i : i; [x, x - 1].forEach(c => { if (base[y][c] === null) libres.push([y, c]); }); }
    }
    let meilleur = null;
    MASQUES.forEach((masque, m) => {
      const g = base.map(l => l.slice());
      libres.forEach(([y, x], i) => { g[y][x] = !!((suite[i] || 0) ^ (masque(y, x) ? 1 : 0)); });
      format(m, (y, x, b) => { g[y][x] = b; });
      const p = penalite(g, n);
      if (!meilleur || p < meilleur.p) meilleur = { p, g };
    });
    return meilleur.g;
  }

  /** Note de lisibilité de la norme : longues lignes, carrés, faux repères, déséquilibre. Le masque le moins pénalisé est retenu. */
  function penalite(g, n) {
    let p = 0, noirs = 0;
    const FAUX = [[1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0], [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1]].map(f => f.map(Boolean));
    const lignes = g.concat(g.map((_, x) => g.map(l => l[x])));
    lignes.forEach(l => {
      let suite = 1;
      for (let i = 1; i <= n; i++) { if (i < n && l[i] === l[i - 1]) suite++; else { if (suite > 4) p += suite - 2; suite = 1; } }
      for (let i = 0; i + 11 <= n; i++) if (FAUX.some(f => f.every((b, k) => l[i + k] === b))) p += 40;
    });
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (g[y][x]) noirs++; if (y && x && g[y][x] === g[y - 1][x] && g[y][x] === g[y][x - 1] && g[y][x] === g[y - 1][x - 1]) p += 3; }
    return p + 10 * Math.floor(Math.abs(noirs * 20 - n * n * 10) / (n * n));
  }

  /** Image SVG, avec la marge blanche de 4 modules exigée par les lecteurs. */
  function svg(texte, titre) {
    const g = dessiner(texte), n = g.length + 8;
    const d = g.map((l, y) => l.map((b, x) => (b ? `M${x + 4} ${y + 4}h1v1h-1z` : '')).join('')).join('');
    return `<svg class="qr" viewBox="0 0 ${n} ${n}" role="img" aria-label="${titre}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n}v${n}H0z"/><path fill="#000" d="${d}"/></svg>`;
  }

  PR.qr = { dessiner, svg };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
