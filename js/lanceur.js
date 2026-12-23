/*
 * Icône du Bureau : une petite page qui ouvre l'application (un navigateur n'a pas le droit de créer un vrai raccourci Windows).
 * Sert à la page Aide et à la page d'installation. Elle ne contient que l'adresse de l'application sur cet ordinateur.
 */
(function (PR) {
  'use strict';
  const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }[c]));

  /** Une apostrophe dans le nom d'un dossier couperait l'adresse : elle est écrite %27. */
  const page = (chemin, titre, adresse = String(chemin).replace(/'/g, '%27')) => `<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
<meta http-equiv="refresh" content="0; url='${esc(adresse)}'">
<title>${esc(titre)}</title>
<style>body { font: 18px/1.5 Arial, sans-serif; color: #14213d; max-width: 34em; margin: 14vh auto; padding: 0 20px; } a { color: #1f5bb5; font-weight: 700; }</style>
</head>
<body>
<p>Ouverture de l'application…</p>
<p><a href="${esc(adresse)}">Ouvrir « ${esc(titre)} »</a></p>
<p>Si le navigateur ne trouve pas le fichier, le dossier de l'application a été déplacé : ouvrez-la depuis ce dossier, puis créez une nouvelle icône dans la page Aide.</p>
</body>
</html>
`;

  const possible = () => location.protocol === 'file:' && !!window.showSaveFilePicker;

  /** Demande où la ranger (le Bureau est proposé) et l'écrit. false si la fenêtre est refermée sans enregistrer. */
  async function creer(adresse, titre) {
    let f;
    try { f = await window.showSaveFilePicker({ id: 'bureau', startIn: 'desktop', suggestedName: titre + '.html', types: [{ description: 'Page web', accept: { 'text/html': ['.html'] } }] }); }
    catch (e) { if (e.name === 'AbortError') return false; throw e; }
    const w = await f.createWritable(); await w.write(page(adresse, titre)); await w.close();
    return true;
  }

  PR.lanceur = { page, possible, creer };
})(typeof window !== 'undefined' ? (window.PR = window.PR || {}) : (globalThis.PR = globalThis.PR || {}));
