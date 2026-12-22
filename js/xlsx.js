/*
 * Lecture et écriture de classeurs Excel (.xlsx) et de CSV, sans dépendance.
 * Un .xlsx est une archive ZIP de fichiers XML ; la décompression utilise DecompressionStream (navigateurs récents, Node).
 * Seules les valeurs sont lues : ni macro, ni formule, ni lien ne sont exécutés.
 */
(function (PR) {
  'use strict';

  const MAX_FICHIER = 20 * 1024 * 1024, MAX_XML = 80 * 1024 * 1024; // garde-fous contre les archives piégées
  const utf8 = new TextDecoder('utf-8');

  // ----- ZIP : lecture --------------------------------------------------------
  async function degonfler(octets, limite) {
    const lecteur = new Blob([octets]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    const morceaux = []; let total = 0;
    for (;;) {
      const { done, value } = await lecteur.read();
      if (done) break;
      total += value.length;
      if (total > limite) { lecteur.cancel().catch(() => {}); throw new Error('Classeur trop volumineux'); }
      morceaux.push(value);
    }
    const r = new Uint8Array(total); let p = 0;
    morceaux.forEach(m => { r.set(m, p); p += m.length; });
    return r;
  }

  /** Table des fichiers de l'archive : { nom: () => Promise<texte> }. */
  function ouvrirZip(buffer) {
    const o = new Uint8Array(buffer), v = new DataView(o.buffer, o.byteOffset, o.byteLength);
    if (o.length > MAX_FICHIER) throw new Error('Fichier trop volumineux (20 Mo maximum)');
    if (o.length > 8 && v.getUint32(0, true) === 0xe011cfd0) throw new Error('classeur protégé par un mot de passe, ou ancien format .xls : l\'enregistrer en .xlsx sans mot de passe');
    if (o.length < 22 || v.getUint32(0, true) !== 0x04034b50) throw new Error('Ce fichier n\'est pas un classeur Excel .xlsx');
    if (typeof DecompressionStream === 'undefined') throw new Error('navigateur trop ancien pour lire un classeur Excel : mettre à jour Edge ou Chrome');
    let fin = o.length - 22;
    while (fin >= 0 && v.getUint32(fin, true) !== 0x06054b50) fin--;
    if (fin < 0) throw new Error('Classeur Excel endommagé');
    const nb = v.getUint16(fin + 10, true); let p = v.getUint32(fin + 16, true);
    const table = {}; let reste = MAX_XML;
    for (let i = 0; i < nb; i++) {
      if (p + 46 > o.length || v.getUint32(p, true) !== 0x02014b50) throw new Error('Classeur Excel endommagé');
      const methode = v.getUint16(p + 10, true), taille = v.getUint32(p + 20, true);
      const ln = v.getUint16(p + 28, true), le = v.getUint16(p + 30, true), lc = v.getUint16(p + 32, true), debut = v.getUint32(p + 42, true);
      const nom = utf8.decode(o.subarray(p + 46, p + 46 + ln));
      table[nom] = async () => {
        const d = debut + 30 + v.getUint16(debut + 26, true) + v.getUint16(debut + 28, true);
        const brut = o.subarray(d, d + taille);
        if (methode !== 0 && methode !== 8) throw new Error('Compression non prise en charge');
        const clair = methode === 0 ? brut : await degonfler(brut, reste);
        reste -= clair.length;
        if (reste < 0) throw new Error('Classeur trop volumineux');
        return utf8.decode(clair);
      };
      p += 46 + ln + le + lc;
    }
    return table;
  }

  // ----- XML : lecture minimale (structure Excel, préfixes d'espace de noms tolérés) -------
  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: '\'' };
  const decoder = t => t.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] !== '#') return e in ENT ? ENT[e] : m;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
  }).replace(/_x([0-9a-f]{4})_/gi, (m, h) => String.fromCharCode(parseInt(h, 16)));
  const attr = (balise, nom) => { const m = new RegExp('(?:^|\\s)' + nom + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')').exec(balise); return m ? decoder(m[1] === undefined ? m[2] : m[1]) : ''; };
  const textes = xml => { let r = ''; xml.replace(/<(?:\w+:)?rPh\b[\s\S]*?<\/(?:\w+:)?rPh>/g, '').replace(/<(?:\w+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?t>/g, (m, t) => { r += decoder(t); return ''; }); return r; };

  const colonne = ref => { let n = 0; for (const c of ref) { const k = c.charCodeAt(0) - 64; if (k < 1 || k > 26) break; n = n * 26 + k; } return n - 1; };
  const lettres = i => { let r = ''; for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) r = String.fromCharCode(65 + (n - 1) % 26) + r; return r; };

  /** Numéro de série Excel → 'AAAA-MM-JJ' ('' si hors limites). */
  function dateDeSerie(n, d1904) {
    const j = Math.floor(Number(n)) + (d1904 ? 1462 : 0);
    if (!(j >= 61 && j < 73051)) return '';
    return new Date(Date.UTC(1899, 11, 30) + j * 86400000).toISOString().slice(0, 10);
  }
  const serieDeDate = iso => Math.round((Date.parse(iso + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 86400000);
  /** Fraction de jour Excel → 'HH:MM'. */
  function heureDeSerie(n) {
    const m = Math.round((Number(n) % 1) * 1440) % 1440;
    return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  }

  /** Classeur → { feuilles: [{ nom, masquee, lignes: [[valeur]] }], d1904 } ; valeurs : texte, nombre ou ''. */
  async function lire(buffer) {
    const zip = ouvrirZip(buffer);
    const lireXml = async nom => (zip[nom] ? zip[nom]() : '');
    const classeur = await lireXml('xl/workbook.xml');
    if (!classeur) throw new Error('Ce fichier n\'est pas un classeur Excel .xlsx');
    const cibles = {};
    (await lireXml('xl/_rels/workbook.xml.rels')).replace(/<(?:\w+:)?Relationship\s([^>]*)>/g, (m, a) => { const c = attr(a, 'Target'); cibles[attr(a, 'Id')] = c[0] === '/' ? c.slice(1) : 'xl/' + c; return ''; });
    const partagees = [];
    (await lireXml('xl/sharedStrings.xml')).replace(/<(?:\w+:)?si(?:\s[^>]*)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?si>)/g, (m, c) => { partagees.push(textes(c || '')); return ''; });
    const d1904 = /date1904\s*=\s*["'](1|true)["']/.test(classeur);
    const feuilles = [];
    const defs = [];
    classeur.replace(/<(?:\w+:)?sheet\s([^>]*)>/g, (m, a) => { defs.push(a); return ''; });
    for (const a of defs) {
      const xml = await lireXml(cibles[attr(a, 'r:id') || attr(a, '\\w+:id')] || '');
      const lignes = []; let il = -1;
      const reL = /<(?:\w+:)?row(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?row>)/g; let l;
      while ((l = reL.exec(xml))) {
        il = Number(attr(l[1] || '', 'r')) - 1 || il + 1;
        if (il > 20000) break;
        const cases = []; let ic = -1;
        const reC = /<(?:\w+:)?c(\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/(?:\w+:)?c>)/g; let c;
        while ((c = reC.exec(l[2] || ''))) {
          const at = c[1] || '', ref = attr(at, 'r');
          ic = ref ? colonne(ref) : ic + 1;
          if (ic > 500) break;
          const t = attr(at, 't'), corps = c[2] || '';
          const vm = /<(?:\w+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:\w+:)?v>/.exec(corps);
          let val = '';
          if (t === 'inlineStr') val = textes(corps);
          else if (vm) val = t === 's' ? (partagees[Number(vm[1])] || '') : t === 'str' ? decoder(vm[1]) : t === 'e' ? '' : t === 'd' ? vm[1].slice(0, 10) : Number(vm[1]);
          cases[ic] = val;
        }
        lignes[il] = Array.from(cases, x => (x === undefined ? '' : x));
      }
      feuilles.push({ nom: attr(a, 'name'), masquee: /hidden/i.test(attr(a, 'state')), lignes: Array.from(lignes, x => x || []) });
    }
    return { feuilles, d1904 };
  }

  // ----- Écriture -------------------------------------------------------------
  const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1; return n >>> 0; });
  const crc32 = o => { let c = 0xffffffff; for (let i = 0; i < o.length; i++) c = CRC[(c ^ o[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  // Caractères interdits en XML retirés
  const x = s => String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  function zipper(fichiers) {
    const enc = new TextEncoder(), parts = [], central = []; let pos = 0;
    Object.entries(fichiers).forEach(([nom, texte]) => {
      const n = enc.encode(nom), d = enc.encode(texte), crc = crc32(d);
      const h = new DataView(new ArrayBuffer(30)), c = new DataView(new ArrayBuffer(46));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x800, true); h.setUint16(12, 0x21, true);
      h.setUint32(14, crc, true); h.setUint32(18, d.length, true); h.setUint32(22, d.length, true); h.setUint16(26, n.length, true);
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x800, true); c.setUint16(14, 0x21, true);
      c.setUint32(16, crc, true); c.setUint32(20, d.length, true); c.setUint32(24, d.length, true); c.setUint16(28, n.length, true); c.setUint32(42, pos, true);
      parts.push(new Uint8Array(h.buffer), n, d); central.push(new Uint8Array(c.buffer), n);
      pos += 30 + n.length + d.length;
    });
    const tc = central.reduce((s, a) => s + a.length, 0), nb = Object.keys(fichiers).length;
    const f = new DataView(new ArrayBuffer(22));
    f.setUint32(0, 0x06054b50, true); f.setUint16(8, nb, true); f.setUint16(10, nb, true); f.setUint32(12, tc, true); f.setUint32(16, pos, true);
    const tout = parts.concat(central, [new Uint8Array(f.buffer)]);
    const r = new Uint8Array(tout.reduce((s, a) => s + a.length, 0)); let p = 0;
    tout.forEach(a => { r.set(a, p); p += a.length; });
    return r;
  }

  const ISO = /^\d{4}-\d{2}-\d{2}$/;
  // Style : { gras, italique, taille, texte (couleur), fond (couleur), filet (trait dessous), cadre (4 côtés), h, v, retour, format }
  const TITRE = { gras: true, taille: 14, texte: '0B2A5B' };
  const ENTETE = { gras: true, texte: 'FFFFFF', fond: '0B2A5B', v: 'center', retour: true };
  const CELLULE = { filet: 'D5DCE8', v: 'top', retour: true };

  /** Registre des styles : chaque combinaison utilisée reçoit un numéro, comme le veut le format Excel. */
  function registreStyles() {
    const formats = [], caracteres = [], fonds = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], bords = [], xfs = [], dxfs = [];
    const rang = (liste, xml) => { const i = liste.indexOf(xml); return i < 0 ? liste.push(xml) - 1 : i; };
    const couleur = c => `<color rgb="FF${c}"/>`;
    const cote = (nom, c) => (c ? `<${nom} style="thin">${couleur(c)}</${nom}>` : `<${nom}/>`);
    const bloc = (nom, liste) => (liste.length ? `<${nom} count="${liste.length}">${liste.join('')}</${nom}>` : '');
    const numero = (s = {}) => {
      const format = s.format ? 164 + rang(formats, s.format) : 0;
      const caractere = rang(caracteres, `<font>${s.gras ? '<b/>' : ''}${s.italique ? '<i/>' : ''}<sz val="${s.taille || 11}"/>${s.texte ? couleur(s.texte) : ''}<name val="Calibri"/></font>`);
      const fond = s.fond ? rang(fonds, `<fill><patternFill patternType="solid"><fgColor rgb="FF${s.fond}"/></patternFill></fill>`) : 0;
      const bord = rang(bords, `<border>${['left', 'right', 'top'].map(n => cote(n, s.cadre)).join('')}${cote('bottom', s.cadre || s.filet)}<diagonal/></border>`);
      const alignement = (s.h ? ` horizontal="${s.h}"` : '') + (s.v ? ` vertical="${s.v}"` : '') + (s.retour ? ' wrapText="1"' : '');
      return rang(xfs, `<xf numFmtId="${format}" fontId="${caractere}" fillId="${fond}" borderId="${bord}" xfId="0"${format ? ' applyNumberFormat="1"' : ''} applyFont="1" applyFill="1" applyBorder="1"${alignement ? ` applyAlignment="1"><alignment${alignement}/></xf>` : '/>'}`);
    };
    numero(); // le style 0 est celui des cellules vides du classeur
    return {
      numero,
      selonValeur: ([fond, texte]) => rang(dxfs, `<dxf><font>${couleur(texte)}</font><fill><patternFill><bgColor rgb="FF${fond}"/></patternFill></fill></dxf>`),
      xml: () => bloc('numFmts', formats.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${x(f)}"/>`)) + bloc('fonts', caracteres) + bloc('fills', fonds) + bloc('borders', bords)
        + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' + bloc('cellXfs', xfs) + '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' + bloc('dxfs', dxfs)
    };
  }

  /**
   * feuilles → octets .xlsx. Une feuille : { nom, colonnes: [{ titre, largeur?, style?, liste?, couleurs? }], lignes: [[valeur]] } et, au besoin :
   *   titre (une ligne au-dessus du tableau) ou haut (lignes libres) ; fusions ['A1:C2'] ; onglet (couleur) ; entete (style) ;
   *   figees (colonnes toujours visibles) ; imprimees (nombre de colonnes imprimées) ; pages (hauteur maximale à l'impression) ;
   *   fin (dernière ligne prévue pour la saisie) ; choix { B3: [valeurs] } ; noms { ECOLES: n° de colonne } (listes déroulantes du classeur).
   * Valeur : texte, nombre, date ISO, ou { v, f?, s? } : valeur, formule écrite par l'application, style particulier.
   * Un texte venant des données n'est jamais une formule. Une formule visant une feuille absente du classeur est remplacée par sa valeur.
   */
  function ecrire(feuilles) {
    const pris = new Set(), st = registreStyles();
    const nomFeuille = n => { const b = String(n).replace(/[[\]:*?/\\]/g, ' ').trim().slice(0, 28) || 'Feuille'; let r = b, i = 2; while (pris.has(r.toLowerCase())) r = b + ' ' + i++; pris.add(r.toLowerCase()); return r; };
    const defs = feuilles.map(f => { const haut = f.haut || (f.titre ? [[{ v: f.titre, s: TITRE }], []] : []); return { ...f, haut, nom: nomFeuille(f.nom), tete: haut.length + 1, der: haut.length + 1 + f.lignes.length }; });
    const cible = f => '\'' + f.nom.replace(/'/g, '\'\'') + '\'!', presentes = new Set(defs.map(cible));
    const calculable = f => (f.match(/(?<![A-Za-z])'[^']+'!/g) || []) /* « l'alerte » n'est pas un nom de feuille */.every(r => presentes.has(r));
    const noms = {}; // listes déroulantes : nom → plage de cellules
    defs.forEach(f => Object.entries(f.noms || {}).forEach(([nom, c]) => { const n = f.lignes.filter(l => l[c] !== '' && l[c] !== undefined).length; if (n) noms[nom] = `${cible(f)}$${lettres(c)}$${f.tete + 1}:$${lettres(c)}$${f.tete + n}`; }));

    const cellule = (brut, l, c, style) => {
      const o = brut && typeof brut === 'object' ? brut : { v: brut }, v = o.v === null || o.v === undefined ? '' : o.v, date = ISO.test(v);
      const debut = `<c r="${lettres(c)}${l}" s="${st.numero(Object.assign({}, style, date ? { format: 'dd/mm/yyyy' } : null, o.s))}"`, f = o.f && calculable(o.f) ? `<f>${x(o.f)}</f>` : '';
      if (typeof v === 'number' && isFinite(v)) return `${debut}>${f}<v>${v}</v></c>`;
      if (date) return `${debut}>${f}<v>${serieDeDate(v)}</v></c>`;
      if (f) return `${debut} t="str">${f}<v>${x(v)}</v></c>`;
      return v === '' ? debut + '/>' : `${debut} t="inlineStr"><is><t${/^\s|\s$|\n/.test(v) ? ' xml:space="preserve"' : ''}>${x(v)}</t></is></c>`;
    };
    const rang = (l, cases, style) => `<row r="${l}">${cases.map((v, c) => cellule(v, l, c, style(c))).join('')}</row>`;
    const choix = (ref, formule) => `<dataValidation type="list" errorStyle="warning" allowBlank="1" showErrorMessage="1" errorTitle="Valeur hors liste" error="Cette valeur ne figure pas dans la liste. Vérifier l'orthographe." sqref="${ref}"><formula1>${x(formule)}</formula1></dataValidation>`;

    const T = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', PAQUET = 'http://schemas.openxmlformats.org/package/2006', MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.';
    const fichiers = {};
    defs.forEach((f, i) => {
      const nc = f.colonnes.length, fin = Math.max(f.fin || 0, f.der), plage = c => `${lettres(c)}${f.tete + 1}:${lettres(c)}${fin}`, figees = f.figees || 0;
      const rows = f.haut.map((l, k) => rang(k + 1, l, () => ({}))).join('') + rang(f.tete, f.colonnes.map(c => c.titre), () => f.entete || ENTETE) + f.lignes.map((l, k) => rang(f.tete + 1 + k, l, c => (f.colonnes[c] || {}).style || CELLULE)).join('');
      const couleurs = f.colonnes.map((c, k) => (c.couleurs ? `<conditionalFormatting sqref="${plage(k)}">${Object.entries(c.couleurs).map(([v, ton], n) => `<cfRule type="cellIs" dxfId="${st.selonValeur(ton)}" priority="${n + 1}" operator="equal"><formula>"${x(v)}"</formula></cfRule>`).join('')}</conditionalFormatting>` : '')).join('');
      const listes = f.colonnes.map((c, k) => (c.liste && noms[c.liste] ? choix(plage(k), c.liste) : '')).concat(Object.entries(f.choix || {}).map(([ref, valeurs]) => choix(ref, '"' + valeurs.join(',') + '"'))).filter(Boolean);
      fichiers[`xl/worksheets/sheet${i + 1}.xml`] = T + `<worksheet xmlns="${NS}"><sheetPr>${f.onglet ? `<tabColor rgb="FF${f.onglet}"/>` : ''}<pageSetUpPr fitToPage="1"/></sheetPr>`
        + `<sheetViews><sheetView${i ? '' : ' tabSelected="1"'} workbookViewId="0"><pane${figees ? ` xSplit="${figees}"` : ''} ySplit="${f.tete}" topLeftCell="${lettres(figees)}${f.tete + 1}" activePane="bottom${figees ? 'Right' : 'Left'}" state="frozen"/></sheetView></sheetViews>`
        + `<cols>${f.colonnes.map((c, k) => `<col min="${k + 1}" max="${k + 1}" width="${c.largeur || 16}" customWidth="1"/>`).join('')}</cols><sheetData>${rows}</sheetData>`
        + (f.lignes.length ? `<autoFilter ref="A${f.tete}:${lettres(nc - 1)}${f.der}"/>` : '')
        + (f.fusions ? `<mergeCells count="${f.fusions.length}">${f.fusions.map(r => `<mergeCell ref="${r}"/>`).join('')}</mergeCells>` : '') + couleurs
        + (listes.length ? `<dataValidations count="${listes.length}">${listes.join('')}</dataValidations>` : '')
        + `<pageMargins left="0.3" right="0.3" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="${f.pages || 0}"/></worksheet>`;
    });
    const definis = Object.entries(noms).map(([nom, ref]) => `<definedName name="${nom}">${x(ref)}</definedName>`).concat(defs.map((f, i) => (f.imprimees ? `<definedName name="_xlnm.Print_Area" localSheetId="${i}">${x(cible(f))}$A$1:$${lettres(f.imprimees - 1)}$${f.der}</definedName>` : '')
      + `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">${x(cible(f))}$${f.tete}:$${f.tete}</definedName>`));
    Object.assign(fichiers, {
      'xl/workbook.xml': T + `<workbook xmlns="${NS}" xmlns:r="${REL}"><bookViews><workbookView/></bookViews><sheets>${defs.map((f, i) => `<sheet name="${x(f.nom)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><definedNames>${definis.join('')}</definedNames></workbook>`,
      'xl/_rels/workbook.xml.rels': T + `<Relationships xmlns="${PAQUET}/relationships">${defs.map((f, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${defs.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>`,
      'xl/styles.xml': T + `<styleSheet xmlns="${NS}">${st.xml()}</styleSheet>`
    });
    return zipper(Object.assign({
      '[Content_Types].xml': T + `<Types xmlns="${PAQUET}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="${MIME}sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="${MIME}styles+xml"/>${defs.map((f, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="${MIME}worksheet+xml"/>`).join('')}</Types>`,
      '_rels/.rels': T + `<Relationships xmlns="${PAQUET}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`
    }, fichiers));
  }

  /** CSV pour Excel français : séparateur « ; », accents conservés, texte ne pouvant pas devenir une formule. */
  function csv(f) {
    const c = brut => {
      const v = brut && typeof brut === 'object' ? brut.v : brut;
      if (v === null || v === undefined) return '';
      let t = typeof v === 'number' ? String(v).replace('.', ',') : ISO.test(v) ? v.split('-').reverse().join('/') : String(v);
      if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(t)) t = '\'' + t;
      return /[";\r\n]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
    };
    return '\ufeff' + [f.colonnes.map(k => k.titre)].concat(f.lignes).map(l => l.map(c).join(';')).join('\r\n') + '\r\n';
  }

  PR.xlsx = { lire, ecrire, csv, dateDeSerie, serieDeDate, heureDeSerie, colonne, lettres };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
