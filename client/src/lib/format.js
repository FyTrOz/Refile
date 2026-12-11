// Formats d'affichage, repris de la maquette.

const MIN = 60_000;
const H = 60 * MIN;
const J = 24 * H;

/** @param {number | null | undefined} octets */
export function taille(octets) {
  if (octets === null || octets === undefined) return '';
  if (octets < 1024) return `${octets} o`;
  const unites = ['Ko', 'Mo', 'Go', 'To'];
  let valeur = octets;
  let i = -1;
  do {
    valeur /= 1024;
    i += 1;
  } while (valeur >= 1024 && i < unites.length - 1);
  return `${valeur >= 100 ? Math.round(valeur) : valeur.toFixed(1).replace('.', ',')} ${unites[i]}`;
}

/** Date relative : « il y a 5 min », « hier », « 21 nov. », « 3 mars 2025 ». */
export function date(ms, maintenant = Date.now()) {
  if (!ms) return '';
  const d = maintenant - ms;
  const a = Math.abs(d);
  const futur = d < 0;
  if (a < MIN) return futur ? 'dans un instant' : "à l'instant";
  if (a < H) return `${futur ? 'dans ' : 'il y a '}${Math.round(a / MIN)} min`;
  if (a < J) return `${futur ? 'dans ' : 'il y a '}${Math.round(a / H)} h`;
  if (a < 2 * J) return futur ? 'demain' : 'hier';
  if (a < 7 * J) return `${futur ? 'dans ' : 'il y a '}${Math.round(a / J)} jours`;
  const memeAnnee = new Date(ms).getFullYear() === new Date(maintenant).getFullYear();
  return new Date(ms).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: memeAnnee ? undefined : 'numeric' });
}

/** @param {number} ms */
export function dateLongue(ms) {
  return new Date(ms).toLocaleString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

/** @param {number} n @param {string} singulier @param {string} [pluriel] */
export function compte(n, singulier, pluriel = `${singulier}s`) {
  return `${n.toLocaleString('fr-FR')} ${n > 1 ? pluriel : singulier}`;
}

/** Teinte stable (0-359) tirée d'un texte : couleur des vignettes et avatars. */
export function teinte(texte) {
  let h = 0;
  for (let i = 0; i < texte.length; i += 1) h = (h * 31 + texte.charCodeAt(i)) % 360;
  return h;
}

/** Initiales d'un nom : « Camille Laurent » → « CL ». */
export function initiales(nom) {
  const mots = String(nom ?? '').trim().split(/\s+/).filter(Boolean);
  if (mots.length === 0) return '?';
  if (mots.length === 1) return mots[0].slice(0, 2).toUpperCase();
  return (mots[0][0] + mots[mots.length - 1][0]).toUpperCase();
}
