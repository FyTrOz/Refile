// =============================================================================
// Refile : éditeur de texte (CodeMirror 6), chargé à la demande par le panneau
// d'édition. Même éditeur pour consulter (lecture seule) et modifier.
// Couleurs : variables CSS de l'application (thèmes clair et sombre).
// CSP (style-src 'self') : dans un document, CodeMirror poserait ses styles par
// une balise <style>, refusée. Monté dans une racine fantôme (shadow DOM), il
// passe par des feuilles construites (adoptedStyleSheets), que la CSP permet.
// Les variables CSS de l'application traversent la racine fantôme.
// =============================================================================

import { history, defaultKeymap, historyKeymap, indentWithTab, redo, undo } from '@codemirror/commands';
import { json, jsonParseLinter } from '@codemirror/lang-json';
import {
  HighlightStyle,
  StreamLanguage,
  bracketMatching,
  foldAll,
  foldGutter,
  foldKeymap,
  indentOnInput,
  indentUnit,
  syntaxHighlighting,
  unfoldAll,
} from '@codemirror/language';
import { linter, lintGutter } from '@codemirror/lint';
import { MergeView } from '@codemirror/merge';
import { highlightSelectionMatches, openSearchPanel, search, searchKeymap } from '@codemirror/search';
import { Compartment, EditorSelection, EditorState, Prec } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  dropCursor,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

import { extension } from '../../../src/commun/types.js';

const PHRASES = EditorState.phrases.of({
  Find: 'Rechercher',
  Replace: 'Remplacer',
  next: 'suivant',
  previous: 'précédent',
  all: 'tout',
  'match case': 'casse',
  'by word': 'mot entier',
  regexp: 'expression régulière',
  replace: 'remplacer',
  'replace all': 'tout remplacer',
  close: 'fermer',
  'current match': 'résultat actuel',
  'on line': 'à la ligne',
  'replaced match on line $': 'remplacé à la ligne $',
  'replaced $ matches': '$ remplacements',
  'Go to line': 'Aller à la ligne',
  go: 'aller',
  'Fold line': 'Replier',
  'Unfold line': 'Déplier',
  'folded code': 'lignes repliées',
  unfold: 'déplier',
  Diagnostics: 'Problèmes',
  'No diagnostics': 'Aucun problème',
  'Control character': 'Caractère de contrôle',
  'Selection deleted': 'Sélection supprimée',
  '$ unchanged lines': '$ lignes identiques',
  'Revert this chunk': 'Reprendre ce bloc',
  Accept: 'Garder',
  Reject: 'Refuser',
});

const COULEURS = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], color: 'var(--cm-mot)' },
  { tag: [t.string, t.special(t.string), t.regexp, t.inserted, t.attributeValue], color: 'var(--cm-chaine)' },
  { tag: [t.comment, t.lineComment, t.blockComment, t.meta, t.processingInstruction], color: 'var(--cm-commentaire)', fontStyle: 'italic' },
  { tag: [t.number, t.bool, t.null, t.atom, t.deleted, t.unit], color: 'var(--cm-nombre)' },
  { tag: [t.propertyName, t.attributeName, t.labelName, t.definition(t.propertyName)], color: 'var(--cm-cle)' },
  { tag: [t.heading, t.function(t.variableName), t.function(t.propertyName), t.className, t.typeName, t.tagName, t.namespace], color: 'var(--cm-titre)', fontWeight: '650' },
  { tag: [t.link, t.url], color: 'var(--cm-titre)', textDecoration: 'underline' },
  { tag: t.emphasis, fontStyle: 'italic' },
  { tag: t.strong, fontWeight: '700' },
  { tag: t.strikethrough, textDecoration: 'line-through' },
  { tag: [t.invalid], color: 'var(--danger)' },
]);

const THEME = EditorView.theme({
  '&': { height: '100%', fontSize: '13px', backgroundColor: 'transparent', color: 'var(--encre)' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--f-mono)', lineHeight: '1.6', overflow: 'auto' },
  '.cm-content': { padding: '10px 0', caretColor: 'var(--accent)' },
  '.cm-gutters': { backgroundColor: 'var(--fond)', color: 'var(--encre-3)', border: 'none', borderRight: '1px solid var(--ligne)' },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 12px', minWidth: '34px' },
  '.cm-activeLine': { backgroundColor: 'var(--cm-ligne)' },
  '.cm-activeLineGutter': { backgroundColor: 'var(--cm-ligne)', color: 'var(--encre)' },
  '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, ::selection': { backgroundColor: 'var(--cm-selection)' },
  '.cm-cursor': { borderLeftColor: 'var(--accent)', borderLeftWidth: '2px' },
  '.cm-matchingBracket': { backgroundColor: 'var(--cm-selection)', outline: '1px solid var(--ligne-forte)' },
  '.cm-selectionMatch': { backgroundColor: 'var(--cm-trouve)' },
  '.cm-searchMatch': { backgroundColor: 'var(--cm-trouve)', outline: '1px solid var(--chaud)' },
  '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: 'var(--chaud-doux)' },
  '.cm-foldPlaceholder': { backgroundColor: 'var(--surface-2)', border: '1px solid var(--ligne)', color: 'var(--encre-2)', padding: '0 6px', borderRadius: '6px' },
  '.cm-foldGutter .cm-gutterElement': { padding: '0 4px', cursor: 'pointer' },
  '.cm-panels': { backgroundColor: 'var(--surface)', color: 'var(--encre)' },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--ligne)' },
  '.cm-panel.cm-search': { padding: '8px 10px', fontFamily: 'var(--f-texte)', fontSize: '12.5px' },
  '.cm-panel.cm-search input, .cm-panel.cm-search button': { fontFamily: 'inherit', fontSize: '12.5px' },
  '.cm-textfield': { border: '1px solid var(--ligne-forte)', borderRadius: '8px', background: 'var(--fond)', color: 'var(--encre)', padding: '4px 8px' },
  '.cm-button': { border: '1px solid var(--ligne)', borderRadius: '8px', backgroundImage: 'none', background: 'var(--surface-2)', color: 'var(--encre)', padding: '3px 9px' },
  '.cm-tooltip': { backgroundColor: 'var(--carte)', color: 'var(--encre)', border: '1px solid var(--ligne)', borderRadius: '10px' },
  '.cm-diagnostic-error': { borderLeftColor: 'var(--danger)' },
  '.cm-lintRange-error': { backgroundImage: 'none', textDecoration: 'underline wavy var(--danger)', textUnderlineOffset: '3px' },
  '.cm-lint-marker-error': { content: 'none' },
  '.cm-repli': { display: 'inline-block', transform: 'rotate(90deg)', color: 'var(--encre-3)', fontWeight: '700' },
  '.cm-repli.ferme': { transform: 'none', color: 'var(--accent)' },
});

const THEME_COMPARAISON = EditorView.theme({
  '.cm-changedLine': { backgroundColor: 'var(--chaud-doux)' },
  '.cm-deletedChunk': { backgroundColor: 'var(--danger-doux)' },
  '.cm-changedText': { background: 'color-mix(in srgb, var(--chaud) 30%, transparent)' },
});

/** Racine fantôme dans `parent`, où l'éditeur se monte (voir CSP plus haut). @param {HTMLElement} parent */
function racineFantome(parent) {
  const hote = document.createElement('div');
  hote.className = 'cm-hote';
  parent.appendChild(hote);
  const ombre = hote.attachShadow({ mode: 'open' });
  return { hote, ombre };
}

/** Mode de coloration d'après l'extension (chargé avec l'éditeur). @param {string} nom */
async function langage(nom) {
  const ext = extension(nom);
  /** @param {Promise<any>} module @param {string} cle */
  const ancien = async (module, cle) => StreamLanguage.define((await module)[cle]);
  switch (ext) {
    case 'json':
      return [json(), linter(jsonParseLinter(), { delay: 400 }), lintGutter()];
    case 'jsonc':
      return json();
    case 'md': case 'markdown': case 'mdown':
      return (await import('@codemirror/lang-markdown')).markdown();
    case 'yml': case 'yaml':
      return (await import('@codemirror/lang-yaml')).yaml();
    case 'js': case 'mjs': case 'cjs': case 'jsx': case 'ts': case 'tsx':
      return (await import('@codemirror/lang-javascript')).javascript({ jsx: ext.endsWith('x'), typescript: ext.startsWith('t') });
    case 'py':
      return (await import('@codemirror/lang-python')).python();
    case 'html': case 'htm': case 'svelte': case 'vue':
      return (await import('@codemirror/lang-html')).html();
    case 'css': case 'scss': case 'less':
      return (await import('@codemirror/lang-css')).css();
    case 'xml':
      return (await import('@codemirror/lang-xml')).xml();
    case 'sql':
      return (await import('@codemirror/lang-sql')).sql();
    case 'sh': case 'bash': case 'zsh':
      return ancien(import('@codemirror/legacy-modes/mode/shell'), 'shell');
    case 'env': case 'ini': case 'conf': case 'cfg':
      return ancien(import('@codemirror/legacy-modes/mode/properties'), 'properties');
    case 'toml':
      return ancien(import('@codemirror/legacy-modes/mode/toml'), 'toml');
    case 'dockerfile':
      return ancien(import('@codemirror/legacy-modes/mode/dockerfile'), 'dockerFile');
    case 'ps1':
      return ancien(import('@codemirror/legacy-modes/mode/powershell'), 'powerShell');
    case 'go':
      return ancien(import('@codemirror/legacy-modes/mode/go'), 'go');
    case 'rs':
      return ancien(import('@codemirror/legacy-modes/mode/rust'), 'rust');
    case 'rb':
      return ancien(import('@codemirror/legacy-modes/mode/ruby'), 'ruby');
    case 'swift':
      return ancien(import('@codemirror/legacy-modes/mode/swift'), 'swift');
    case 'lua':
      return ancien(import('@codemirror/legacy-modes/mode/lua'), 'lua');
    case 'pl':
      return ancien(import('@codemirror/legacy-modes/mode/perl'), 'perl');
    case 'r':
      return ancien(import('@codemirror/legacy-modes/mode/r'), 'r');
    case 'c': case 'h':
      return ancien(import('@codemirror/legacy-modes/mode/clike'), 'c');
    case 'cpp': case 'hpp':
      return ancien(import('@codemirror/legacy-modes/mode/clike'), 'cpp');
    case 'java':
      return ancien(import('@codemirror/legacy-modes/mode/clike'), 'java');
    case 'cs':
      return ancien(import('@codemirror/legacy-modes/mode/clike'), 'csharp');
    case 'kt':
      return ancien(import('@codemirror/legacy-modes/mode/clike'), 'kotlin');
    default:
      return [];
  }
}

/** Indentation dominante d'un texte : tabulation, ou 2 ou 4 espaces. @param {string} texte */
export function indentationDe(texte) {
  let tabs = 0;
  let deux = 0;
  let quatre = 0;
  for (const ligne of texte.split('\n', 2000)) {
    if (ligne.startsWith('\t')) tabs += 1;
    else if (/^ {4}\S/.test(ligne)) quatre += 1;
    else if (/^ {2}\S/.test(ligne)) deux += 1;
  }
  if (tabs > deux + quatre) return '\t';
  return quatre > deux * 2 ? '    ' : '  ';
}

/**
 * @typedef {{
 *   texte: string, nom: string, modifiable: boolean, retour?: boolean,
 *   surChangement?: (modifie: boolean) => void,
 *   surCurseur?: (ligne: number, colonne: number) => void,
 *   surEnregistrer?: () => void,
 *   surEchap?: () => boolean,
 * }} OptionsEditeur
 */

/**
 * Crée l'éditeur dans `parent`.
 * @param {HTMLElement} parent
 * @param {OptionsEditeur} o
 */
export async function creerEditeur(parent, o) {
  const lecture = new Compartment();
  const retour = new Compartment();
  const extLangage = await langage(o.nom);
  let reference = EditorState.create({ doc: o.texte }).doc;

  const raccourcis = Prec.high(
    keymap.of([
      { key: 'Mod-s', preventDefault: true, run: () => (o.surEnregistrer?.(), true) },
      { key: 'Escape', run: () => o.surEchap?.() ?? false },
    ]),
  );

  const etat = EditorState.create({
    doc: o.texte,
    extensions: [
      PHRASES,
      lineNumbers(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      foldGutter({ markerDOM: (ouvert) => marqueRepli(ouvert) }),
      drawSelection(),
      dropCursor(),
      indentOnInput(),
      bracketMatching(),
      highlightSelectionMatches(),
      search({ top: true }),
      syntaxHighlighting(COULEURS),
      indentUnit.of(indentationDe(o.texte)),
      EditorState.tabSize.of(4),
      raccourcis,
      keymap.of([...defaultKeymap, ...historyKeymap, ...foldKeymap, ...searchKeymap, indentWithTab]),
      lecture.of(modeLecture(!o.modifiable)),
      retour.of(o.retour ? EditorView.lineWrapping : []),
      extLangage,
      THEME,
      EditorView.contentAttributes.of({ spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' }),
      EditorView.updateListener.of((maj) => {
        if (maj.docChanged) o.surChangement?.(!maj.state.doc.eq(reference));
        if (maj.selectionSet || maj.docChanged) {
          const tete = maj.state.selection.main.head;
          const ligne = maj.state.doc.lineAt(tete);
          o.surCurseur?.(ligne.number, tete - ligne.from + 1);
        }
      }),
    ],
  });

  const { hote, ombre } = racineFantome(parent);
  const vue = new EditorView({ state: etat, parent: ombre, root: ombre });

  return {
    vue,
    texte: () => vue.state.doc.toString(),
    lignes: () => vue.state.doc.lines,
    estModifie: () => !vue.state.doc.eq(reference),
    /** Le texte enregistré devient la référence (plus rien de modifié). */
    marquerEnregistre() {
      reference = vue.state.doc;
      o.surChangement?.(false);
    },
    /**
     * Remplace tout le texte. `reference` : il devient aussi la version de
     * référence (texte rechargé), sinon il compte comme une modification.
     * @param {string} texte @param {{ reference?: boolean }} [options]
     */
    remplacer(texte, { reference: estReference = false } = {}) {
      vue.dispatch({ changes: { from: 0, to: vue.state.doc.length, insert: texte } });
      if (estReference) {
        reference = vue.state.doc;
        o.surChangement?.(false);
      }
    },
    /** @param {boolean} modifiable */
    modifiable(modifiable) {
      vue.dispatch({ effects: lecture.reconfigure(modeLecture(!modifiable)) });
    },
    /** @param {number} ligne @param {number} [colonne] */
    allerA(ligne, colonne = 1) {
      const l = vue.state.doc.line(Math.min(Math.max(1, ligne), vue.state.doc.lines));
      const pos = Math.min(l.to, l.from + Math.max(0, colonne - 1));
      vue.dispatch({ selection: EditorSelection.cursor(pos), effects: EditorView.scrollIntoView(pos, { y: 'center' }) });
      vue.focus();
    },
    finDuTexte() {
      vue.dispatch({ effects: EditorView.scrollIntoView(vue.state.doc.length, { y: 'end' }) });
    },
    toutReplier: () => foldAll(vue),
    toutDeplier: () => unfoldAll(vue),
    annuler: () => undo(vue),
    retablir: () => redo(vue),
    chercher: () => openSearchPanel(vue),
    focus: () => vue.focus(),
    detruire: () => {
      vue.destroy();
      hote.remove();
    },
  };
}

/** @param {boolean} lectureSeule */
function modeLecture(lectureSeule) {
  return lectureSeule ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : [highlightActiveLine()];
}

/** @param {boolean} ouvert */
function marqueRepli(ouvert) {
  const s = document.createElement('span');
  s.className = `cm-repli${ouvert ? '' : ' ferme'}`;
  s.textContent = '›';
  return s;
}

/**
 * Comparaison côte à côte : `gauche` (la version enregistrée, en lecture
 * seule) et `droite` (la vôtre, modifiable). Les flèches reprennent un bloc
 * de gauche dans la vôtre.
 * @param {HTMLElement} parent
 * @param {{ gauche: string, droite: string, nom: string }} o
 */
export async function creerComparaison(parent, o) {
  const extLangage = await langage(o.nom);
  const commun = [PHRASES, lineNumbers(), syntaxHighlighting(COULEURS), extLangage, THEME, THEME_COMPARAISON, EditorView.lineWrapping];
  const { hote, ombre } = racineFantome(parent);
  const vue = new MergeView({
    a: { doc: o.gauche, extensions: [...commun, EditorState.readOnly.of(true), EditorView.editable.of(false)] },
    b: { doc: o.droite, extensions: [...commun, history(), keymap.of([...defaultKeymap, ...historyKeymap])] },
    parent: ombre,
    root: ombre,
    revertControls: 'a-to-b',
    collapseUnchanged: { margin: 3, minSize: 6 },
  });
  return {
    texte: () => vue.b.state.doc.toString(),
    detruire: () => {
      vue.destroy();
      hote.remove();
    },
  };
}
