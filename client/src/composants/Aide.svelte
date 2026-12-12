<script>
  import { dialogue } from '../lib/dialogue.js';
  import { ui } from '../lib/etat.svelte.js';
  import Icone from './Icone.svelte';

  const GROUPES = [
    {
      titre: 'Partout',
      lignes: [
        ['Palette de commandes', ['Ctrl', 'K']],
        ['Rechercher', ['/']],
        ['Cette aide', ['?']],
        ['Fermer, désélectionner', ['Échap']],
        ['Thème clair / sombre', ['Maj', 'D']],
      ],
    },
    {
      titre: 'Le comptoir',
      lignes: [
        ['Poser la sélection', ['Alt', 'C']],
        ['Créer un lien', ['Alt', 'L']],
        ['Transférer', ['Alt', 'T']],
        ['Vider le comptoir', ['Maj', 'C']],
        ['Retrouver un objet posé', ['Entrée']],
        ['Retirer un objet posé', ['Suppr']],
      ],
    },
    {
      titre: 'Explorateur',
      lignes: [
        ['Se déplacer', ['↑', '↓', '←', '→']],
        ['Aller à un nom, puis au suivant', ['A…Z']],
        ['Ouvrir', ['Entrée']],
        ['Aperçu', ['Espace']],
        ['Tous les détails', ['Alt', 'I']],
        ['Dossier parent', ['Retour']],
        ['Dossier parent', ['Alt', '↑']],
        ['Tout sélectionner', ['Ctrl', 'A']],
        ['Étendre la sélection', ['Maj', '↓']],
        ['Ajouter à la sélection', ['Ctrl', 'Espace']],
        ['Liste / grille', ['Alt', 'G']],
        ['Nouveau dossier', ['Alt', 'N']],
        ['Renommer', ['F2']],
        ['Mettre à la corbeille', ['Suppr']],
        ['Copier en glissant', ['Ctrl', 'glisser']],
        ['Menu contextuel', ['Maj', 'F10']],
      ],
    },
    {
      titre: 'Aperçu',
      lignes: [
        ['Fichier précédent / suivant', ['←', '→']],
        ['Fermer', ['Échap']],
      ],
    },
    {
      titre: 'Lecteur vidéo',
      lignes: [
        ['Lecture / pause', ['K']],
        ['Reculer / avancer de 10 s', ['J', 'L']],
        ['Reculer / avancer de 5 s', ['←', '→']],
        ['Couper le son', ['M']],
        ['Plein écran', ['F']],
        ['Vitesse', ['<', '>']],
      ],
    },
  ];

  const fermer = () => (ui.aide = false);
</script>

<dialog class="aide" aria-labelledby="aide-titre" use:dialogue={{ ouvert: ui.aide, fermer }}>
  {#if ui.aide}
    <div class="carte-dlg">
      <div class="dlg-tete">
        <h2 id="aide-titre">Raccourcis clavier</h2>
        <button class="btn-icone" aria-label="Fermer" onclick={fermer}><Icone nom="croix" /></button>
      </div>
      <div class="aide-grille">
        <div>
          {#each GROUPES.slice(0, 2) as g (g.titre)}
            <h3>{g.titre}</h3>
            {#each g.lignes as [texte, touches], k (k)}
              <div class="aide-ligne"><span>{texte}</span><span>{#each touches as t, j (j)}<kbd>{t}</kbd>{/each}</span></div>
            {/each}
          {/each}
        </div>
        <div>
          {#each GROUPES.slice(2) as g (g.titre)}
            <h3>{g.titre}</h3>
            {#each g.lignes as [texte, touches], k (k)}
              <div class="aide-ligne"><span>{texte}</span><span>{#each touches as t, j (j)}<kbd>{t}</kbd>{/each}</span></div>
            {/each}
          {/each}
        </div>
      </div>
      <div class="dlg-pied"><button class="btn btn-accent" onclick={fermer}>Compris</button></div>
    </div>
  {/if}
</dialog>
