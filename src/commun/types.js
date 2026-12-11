// =============================================================================
// Refile : types de fichiers, partagés par le serveur et l'interface.
//
// La catégorie choisit l'icône et l'aperçu. Le type MIME « en ligne » n'est
// donné qu'aux formats que le navigateur affiche sans rien interpréter
// (images matricielles, audio, vidéo, texte brut) : tout le reste part en
// téléchargement (Content-Disposition: attachment). Le SVG, qui peut contenir
// du script, n'est jamais servi tel quel : son aperçu est une miniature.
// =============================================================================

const CATEGORIES = {
  image: ['jpg', 'jpeg', 'jfif', 'png', 'gif', 'webp', 'avif', 'bmp', 'ico', 'svg', 'tif', 'tiff', 'heic', 'heif'],
  video: ['mp4', 'm4v', 'webm', 'ogv', 'mov', 'mkv', 'avi', 'wmv', 'mpg', 'mpeg', 'ts', 'm2ts'],
  audio: ['mp3', 'm4a', 'aac', 'ogg', 'oga', 'opus', 'wav', 'flac', 'wma', 'aiff', 'aif', 'mka', 'ac3', 'eac3', 'dts'],
  pdf: ['pdf'],
  markdown: ['md', 'markdown', 'mdown'],
  code: [
    'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'svelte', 'vue', 'json', 'jsonc', 'html', 'htm', 'css', 'scss', 'less',
    'py', 'rb', 'php', 'java', 'kt', 'go', 'rs', 'c', 'h', 'cpp', 'hpp', 'cs', 'swift', 'sh', 'bash', 'zsh', 'ps1',
    'bat', 'cmd', 'sql', 'yml', 'yaml', 'toml', 'xml', 'ini', 'conf', 'cfg', 'env', 'dockerfile', 'lua', 'r', 'pl',
  ],
  texte: ['txt', 'log', 'csv', 'tsv', 'nfo', 'srt', 'vtt', 'rtf'],
  archive: ['zip', '7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'xz', 'zst', 'iso', 'dmg'],
  document: ['doc', 'docx', 'odt', 'pages', 'epub'],
  tableur: ['xls', 'xlsx', 'ods', 'numbers'],
  presentation: ['ppt', 'pptx', 'odp', 'key'],
};

const PAR_EXTENSION = new Map();
for (const [categorie, extensions] of Object.entries(CATEGORIES)) {
  for (const ext of extensions) if (!PAR_EXTENSION.has(ext)) PAR_EXTENSION.set(ext, categorie);
}
// « ts » désigne plus souvent du TypeScript que du MPEG-TS sur un serveur de fichiers.
PAR_EXTENSION.set('ts', 'code');

// Formats affichables en ligne, avec leur type MIME.
const EN_LIGNE = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', jfif: 'image/jpeg', png: 'image/png', gif: 'image/gif',
  webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', ico: 'image/x-icon',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', ogv: 'video/ogg', mov: 'video/quicktime', mkv: 'video/x-matroska',
  mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg',
  wav: 'audio/wav', flac: 'audio/flac',
};

// Formats dont le serveur sait tirer une miniature (sharp).
const MINIATURES = new Set(['jpg', 'jpeg', 'jfif', 'png', 'gif', 'webp', 'avif', 'tif', 'tiff', 'svg']);

export function extension(nom) {
  const i = nom.lastIndexOf('.');
  if (i <= 0) return nom.toLowerCase() === 'dockerfile' ? 'dockerfile' : '';
  return nom.slice(i + 1).toLowerCase();
}

export function categorie(nom) {
  return PAR_EXTENSION.get(extension(nom)) ?? 'autre';
}

/** Type MIME pour un affichage en ligne, ou null si le fichier doit être téléchargé. */
export function typeEnLigne(nom) {
  const ext = extension(nom);
  if (EN_LIGNE[ext]) return EN_LIGNE[ext];
  const cat = PAR_EXTENSION.get(ext);
  if (cat === 'texte' || cat === 'code' || cat === 'markdown') return 'text/plain; charset=utf-8';
  return null;
}

export function aMiniature(nom) {
  return MINIATURES.has(extension(nom));
}
