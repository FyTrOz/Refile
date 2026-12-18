<script>
  import { onMount, tick, untrack } from 'svelte';

  import { api, urlContenu, urlFlux, urlImageMedia } from '../lib/api.js';
  import { capacites } from '../lib/capacites.svelte.js';
  import { lireFlux, mseDisponible, typeFlux } from '../lib/flux-mse.js';
  import Icone from './Icone.svelte';

  /**
   * Lecteur vidéo et audio aux couleurs de Re:File.
   *
   * Lecture directe quand le navigateur sait décoder le fichier ; sinon flux
   * converti par le serveur (image copiée, son en AAC). En flux, la vidéo
   * commence à `decalage` : on cherche plus loin en relançant le flux.
   * @type {{ fichier: { racine: string, chemin: string, nom: string, modifie?: number | null }, audio?: boolean, debut?: number | null }}
   */
  let { fichier, audio = false, debut = null } = $props();

  const VITESSES = [0.5, 0.75, 1, 1.25, 1.5, 2];
  const CLE_VOLUME = 'refile-volume';
  const CLE_REPRISE = 'refile-reprise';

  /** @type {HTMLVideoElement | undefined} */
  let video = $state();
  /** @type {HTMLDivElement | undefined} */
  let cadre = $state();
  /** @type {HTMLDivElement | undefined} */
  let barre = $state();

  /** @type {any} */
  let analyse = $state(null);
  /** @type {'attente' | 'direct' | 'flux'} */
  let mode = $state('attente');
  let decalage = $state(0);
  /** @type {number | null} */
  let piste = $state(null);
  /** Image réencodée par le serveur : le navigateur ne décode pas l'original (HEVC). */
  let convertirImage = $state(false);
  let source = $state('');
  /** Flux lu par MediaSource (voir lib/flux-mse.js) ; sinon donné tel quel à la vidéo. */
  /** @type {{ arreter: () => void } | null} */
  let fluxMse = null;
  let sansMse = false;
  let reprisesFlux = 0;

  let enLecture = $state(false);
  let attente = $state(true);
  let actuel = $state(0);
  let dureeVideo = $state(0);
  let tampon = $state(0);
  let volume = $state(1);
  let muet = $state(false);
  let vitesse = $state(1);
  let pleinEcran = $state(false);
  let actif = $state(true);
  let reglages = $state(false);
  /** @type {string | null} */
  let erreur = $state(null);
  /** @type {string | null} */
  let annonce = $state(null);

  /** Survol de la barre : instant visé (s) et position (0-1). */
  /** @type {{ t: number, x: number } | null} */
  let survol = $state(null);
  let imageSurvol = $state('');
  let glisse = $state(false);

  const duree = $derived(analyse?.duree || (Number.isFinite(dureeVideo) ? dureeVideo : 0));
  const temps = $derived(decalage + actuel);
  const sansSon = $derived(analyse !== null && analyse.pistes.length === 0);
  const pip = typeof document !== 'undefined' && 'pictureInPictureEnabled' in document && document.pictureInPictureEnabled;

  /** 4:07, 1:02:03 */
  function horloge(s) {
    if (!Number.isFinite(s) || s < 0) s = 0;
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = Math.floor(s % 60);
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
  }

  function lire(cle) {
    try {
      return localStorage.getItem(cle);
    } catch {
      return null;
    }
  }
  function ecrire(cle, valeur) {
    try {
      localStorage.setItem(cle, valeur);
    } catch {
      // Préférence non mémorisée.
    }
  }

  const cleReprise = $derived(`${fichier.racine}:${fichier.chemin}`);

  function reprises() {
    try {
      return JSON.parse(lire(CLE_REPRISE) ?? '{}') ?? {};
    } catch {
      return {};
    }
  }

  let derniereSauvegarde = 0;
  function memoriser(force = false) {
    const maintenant = Date.now();
    if (!force && maintenant - derniereSauvegarde < 5000) return;
    derniereSauvegarde = maintenant;
    if (!duree || duree < 120) return;
    const r = reprises();
    delete r[cleReprise];
    if (temps > 30 && temps < duree - 30) r[cleReprise] = Math.round(temps);
    const cles = Object.keys(r);
    for (const c of cles.slice(0, Math.max(0, cles.length - 60))) delete r[c];
    ecrire(CLE_REPRISE, JSON.stringify(r));
  }

  /** Libellé d'une piste son : « Français · E-AC3 5.1 ». */
  function nomPiste(p) {
    let langue = p.langue;
    try {
      if (langue) langue = new Intl.DisplayNames(['fr'], { type: 'language' }).of(langue.length === 3 ? langue.slice(0, 2) : langue) ?? langue;
    } catch {
      // Code de langue inconnu : affiché tel quel.
    }
    const canaux = p.canaux === 6 ? '5.1' : p.canaux === 8 ? '7.1' : p.canaux === 2 ? 'stéréo' : p.canaux === 1 ? 'mono' : '';
    return [p.titre ?? (langue ? langue.charAt(0).toUpperCase() + langue.slice(1) : `Piste ${p.index + 1}`), `${p.codec.toUpperCase()} ${canaux}`.trim()].join(' · ');
  }

  /**
   * Le navigateur décode-t-il du HEVC en MP4 ? (Chrome et Edge : selon la carte
   * graphique ; Safari : oui ; Firefox : rarement.)
   * @param {{ profil?: string | null, hauteur?: number | null }} v
   */
  function decodeHevc(v) {
    const profil = /10/.test(String(v.profil ?? '')) ? '2.4' : '1.6';
    const niveau = (v.hauteur ?? 0) > 1080 ? 153 : 123;
    try {
      return document.createElement('video').canPlayType(`video/mp4; codecs="hvc1.${profil}.L${niveau}.B0"`) !== '';
    } catch {
      return false;
    }
  }

  /** Démarre la lecture en flux converti à l'instant `t`. */
  function versFlux(t, { annoncer = true } = {}) {
    if (!capacites.medias) return;
    const reprendre = mode === 'attente' || enLecture || !video || !video.paused;
    mode = 'flux';
    decalage = Math.max(0, Math.floor(t));
    actuel = 0;
    tampon = 0;
    attente = true;
    erreur = null;
    const url = urlFlux(fichier.racine, fichier.chemin, { debut: decalage, piste, convertir: convertirImage });
    fluxMse?.arreter();
    fluxMse = null;
    const type = analyse ? typeFlux(analyse, { convertir: convertirImage }) : '';
    if (video && analyse && !sansMse && mseDisponible(type)) {
      const lecture = lireFlux(video, url, { type, duree: analyse.duree ? analyse.duree - decalage : null, surEchec: echecFlux });
      fluxMse = lecture;
      source = lecture.adresse;
    } else {
      source = url;
    }
    if (annoncer && analyse) {
      const p = analyse.pistes[piste ?? analyse.piste ?? 0];
      if (convertirImage) annonce = `Image ${analyse.video?.codec?.toUpperCase() ?? ''} convertie pour ce navigateur`;
      else if (p && !p.directe) annonce = `Son ${p.codec.toUpperCase()} converti pour le navigateur`;
      else if (analyse.video && !analyse.video.copiable) annonce = 'Vidéo convertie pour le navigateur';
    }
    tick().then(() => {
      if (reprendre) video?.play().catch(() => {});
    });
  }

  /** Le flux lu par MediaSource a échoué. @param {Error & { statut?: number | null }} e */
  function echecFlux(e) {
    // Erreur de la vidéo elle-même (décodage) : surErreur s'en charge.
    if (video?.error) return;
    if (e.name === 'NotSupportedError') {
      // Type refusé par la MediaSource : image réencodée, sinon flux donné tel quel.
      if (peutConvertirImage()) convertirImage = true;
      else sansMse = true;
      versFlux(temps, { annoncer: false });
      return;
    }
    if (e.name !== 'ErreurFlux' && reprisesFlux < 3) {
      // Coupure réseau (proxy, veille) : on reprend où on en était.
      reprisesFlux += 1;
      versFlux(temps, { annoncer: false });
      return;
    }
    attente = false;
    erreur = e.statut === 503 ? e.message : 'La conversion a échoué ou le serveur est occupé.';
  }

  function versDirect(t) {
    fluxMse?.arreter();
    fluxMse = null;
    mode = 'direct';
    decalage = 0;
    source = urlContenu(fichier.racine, fichier.chemin);
    attente = true;
    tick().then(() => {
      if (video && t > 0) video.currentTime = t;
      video?.play().catch(() => {});
    });
  }

  onMount(() => {
    const v = Number(lire(`${CLE_VOLUME}`));
    if (Number.isFinite(v) && v >= 0 && v <= 1 && lire(CLE_VOLUME) !== null) volume = v;
    muet = lire(`${CLE_VOLUME}-muet`) === '1';

    const depart = debut ?? reprises()[`${fichier.racine}:${fichier.chemin}`] ?? 0;
    if (depart > 0 && debut === null) annonce = `Reprise à ${horloge(depart)}`;

    const controleur = new AbortController();
    if (capacites.medias) {
      const q = `racine=${encodeURIComponent(fichier.racine)}&chemin=${encodeURIComponent(fichier.chemin)}`;
      api(`/media/analyse?${q}`, { signal: controleur.signal })
        .then((a) => {
          analyse = a;
          piste = a.piste;
          convertirImage = !audio && a.video?.codec === 'hevc' && !decodeHevc(a.video);
          if (a.direct) versDirect(depart);
          else versFlux(depart);
        })
        .catch((e) => {
          if (e.name !== 'AbortError') versDirect(depart);
        });
    } else {
      versDirect(depart);
    }

    const surPlein = () => (pleinEcran = document.fullscreenElement === cadre);
    document.addEventListener('fullscreenchange', surPlein);
    return () => {
      controleur.abort();
      fluxMse?.arreter();
      memoriser(true);
      document.removeEventListener('fullscreenchange', surPlein);
      clearTimeout(minuteurActif);
      clearTimeout(minuteurSurvol);
    };
  });

  // Volume et vitesse appliqués à l'élément (et retenus).
  $effect(() => {
    if (!video) return;
    video.volume = volume;
    video.muted = muet;
    untrack(() => {
      ecrire(CLE_VOLUME, String(volume));
      ecrire(`${CLE_VOLUME}-muet`, muet ? '1' : '0');
    });
  });
  $effect(() => {
    if (video) video.playbackRate = vitesse;
  });

  $effect(() => {
    if (!annonce) return;
    const m = setTimeout(() => (annonce = null), 4000);
    return () => clearTimeout(m);
  });

  /* ---------- Commandes ---------- */

  function basculerLecture() {
    if (!video) return;
    if (video.paused || video.ended) video.play().catch(() => {});
    else video.pause();
  }

  /** Va à l'instant `t` (s), en relançant le flux converti au besoin. */
  function aller(t) {
    if (!video) return;
    const cible = Math.max(0, duree ? Math.min(t, duree - 0.5) : t);
    if (mode === 'flux') {
      const local = cible - decalage;
      // Déjà chargé (le début peut avoir été libéré) : on s'y place ; sinon le flux repart de là.
      const b = video.buffered;
      let charge = false;
      for (let i = 0; i < b.length; i++) if (local >= b.start(i) && local <= b.end(i)) charge = true;
      if (charge) video.currentTime = local;
      else versFlux(cible, { annoncer: false });
    } else {
      video.currentTime = cible;
    }
    actuel = cible - decalage;
    memoriser(true);
  }

  const sauter = (/** @type {number} */ d) => aller(temps + d);

  function basculerMuet() {
    if (muet || volume === 0) {
      muet = false;
      if (volume === 0) volume = 0.6;
    } else {
      muet = true;
    }
  }

  function basculerPleinEcran() {
    if (!cadre) return;
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    else cadre.requestFullscreen().catch(() => {});
  }

  async function basculerPip() {
    if (!video) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else await video.requestPictureInPicture();
    } catch {
      // Refusé par le navigateur.
    }
  }

  /** @param {number} i */
  function choisirPiste(i) {
    reglages = false;
    if (i === piste) return;
    piste = i;
    versFlux(temps);
    annonce = nomPiste(analyse.pistes[i]);
  }

  /** @param {number} d */
  function changerVitesse(d) {
    const i = VITESSES.indexOf(vitesse);
    vitesse = VITESSES[Math.max(0, Math.min(VITESSES.length - 1, (i < 0 ? 2 : i) + d))];
    annonce = `Vitesse ${String(vitesse).replace('.', ',')}×`;
  }

  /* ---------- Événements de l'élément vidéo ---------- */

  function surTemps() {
    if (!video || glisse) return;
    actuel = video.currentTime;
    if (video.buffered.length > 0) tampon = decalage + video.buffered.end(video.buffered.length - 1);
    memoriser();
  }

  let essaiSon = 0;
  /** Filet de sécurité : la vidéo joue, mais Chrome ne décode aucun son. */
  function verifierSon() {
    if (mode !== 'direct' || audio || !capacites.medias || !video || sansSon) return;
    const v = /** @type {any} */ (video);
    if (typeof v.webkitAudioDecodedByteCount !== 'number') return;
    clearTimeout(essaiSon);
    essaiSon = window.setTimeout(() => {
      if (mode === 'direct' && video && !video.paused && v.webkitAudioDecodedByteCount === 0 && video.currentTime > 1) {
        versFlux(video.currentTime);
      }
    }, 2500);
  }

  /** L'image copiée telle quelle peut encore être réencodée par le serveur. */
  const peutConvertirImage = () => mode === 'flux' && !audio && !convertirImage && Boolean(analyse?.video?.copiable);

  /** Filet de sécurité : le son joue mais l'image copiée n'est pas décodée (écran noir). */
  function verifierImage() {
    if (!video || !peutConvertirImage() || video.videoWidth > 0) return;
    convertirImage = true;
    versFlux(decalage + (video.currentTime || 0));
  }

  function surErreur() {
    if (!video?.error) return;
    if (mode === 'direct' && capacites.medias) {
      versFlux(video.currentTime || 0);
      return;
    }
    if (peutConvertirImage()) {
      convertirImage = true;
      versFlux(decalage + (video.currentTime || 0));
      return;
    }
    attente = false;
    erreur = mode === 'flux' ? 'La conversion a échoué ou le serveur est occupé.' : 'Ce navigateur ne sait pas lire ce fichier.';
  }

  /* ---------- Barre de temps ---------- */

  /** @param {PointerEvent} e */
  function position(e) {
    if (!barre) return { t: 0, x: 0 };
    const r = barre.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
    return { t: x * duree, x };
  }

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let minuteurSurvol;
  /** @param {PointerEvent} e */
  function surSurvol(e) {
    if (!duree) return;
    survol = position(e);
    if (glisse) actuel = survol.t - decalage;
    if (audio || !capacites.medias) return;
    // Image du film, au pas d'un centième de la durée (au moins 5 s).
    const pas = Math.max(5, Math.round(duree / 100));
    const t = Math.min(duree - 1, Math.round(survol.t / pas) * pas);
    clearTimeout(minuteurSurvol);
    minuteurSurvol = setTimeout(() => {
      imageSurvol = urlImageMedia(fichier.racine, fichier.chemin, fichier.modifie, { t, taille: 256 });
    }, 90);
  }

  /** @param {PointerEvent} e */
  function surAppui(e) {
    if (!barre || !duree) return;
    barre.setPointerCapture(e.pointerId);
    glisse = true;
    surSurvol(e);
  }

  /** @param {PointerEvent} e */
  function surRelache(e) {
    if (!glisse) return;
    glisse = false;
    aller(position(e).t);
    if (e.pointerType !== 'mouse') survol = null;
  }

  /** @param {KeyboardEvent} e */
  function toucheBarre(e) {
    if (e.key === 'Home') aller(0);
    else if (e.key === 'End') aller(duree - 1);
    else if (e.key === 'PageUp') sauter(60);
    else if (e.key === 'PageDown') sauter(-60);
    else return;
    e.preventDefault();
  }

  /* ---------- Commandes visibles ou masquées ---------- */

  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let minuteurActif;
  function reveiller() {
    actif = true;
    clearTimeout(minuteurActif);
    minuteurActif = setTimeout(() => {
      if (enLecture && !reglages && !glisse) actif = false;
    }, 2600);
  }

  /** Raccourcis : dans tout l'aperçu, sauf dans un champ ou sur un bouton (Espace). @param {KeyboardEvent} e */
  function surTouche(e) {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || !cadre) return;
    const cible = /** @type {HTMLElement} */ (e.target);
    if (!cible.closest?.('dialog.apercu') && cible !== document.body) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(cible.tagName)) return;
    const dans = cadre.contains(cible) || document.fullscreenElement === cadre;
    const k = e.key;
    if ((k === ' ' && cible.tagName !== 'BUTTON') || k === 'k' || k === 'K') basculerLecture();
    else if (k === 'j' || k === 'J') sauter(-10);
    else if (k === 'l' || k === 'L') sauter(10);
    else if (k === 'ArrowLeft' && dans) sauter(-5);
    else if (k === 'ArrowRight' && dans) sauter(5);
    else if (k === 'ArrowUp' && dans) volume = Math.min(1, Math.round((volume + 0.1) * 10) / 10);
    else if (k === 'ArrowDown' && dans) volume = Math.max(0, Math.round((volume - 0.1) * 10) / 10);
    else if (k === 'm' || k === 'M') basculerMuet();
    else if ((k === 'f' || k === 'F') && !audio) basculerPleinEcran();
    else if (k === '<') changerVitesse(-1);
    else if (k === '>') changerVitesse(1);
    else if (/^[0-9]$/.test(k) && duree) aller((Number(k) / 10) * duree);
    else return;
    e.preventDefault();
    reveiller();
  }

  /** @param {MouseEvent} e */
  function dehorsReglages(e) {
    if (reglages && !(/** @type {HTMLElement} */ (e.target).closest('.lecteur-reglages, .lecteur-btn-reglages'))) reglages = false;
  }

  const progression = $derived(duree ? Math.min(100, (temps / duree) * 100) : 0);
  const charge = $derived(duree ? Math.min(100, (tampon / duree) * 100) : 0);
  const iconeSon = $derived(muet || volume === 0 ? 'muet' : volume < 0.5 ? 'son-bas' : 'son');
</script>

<svelte:window onkeydown={surTouche} onclick={dehorsReglages} />

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class="lecteur"
  class:lecteur-audio={audio}
  class:inactif={!actif && enLecture && !reglages}
  class:plein={pleinEcran}
  bind:this={cadre}
  onpointermove={reveiller}
  onpointerleave={() => enLecture && (actif = false)}
>
  <!-- svelte-ignore a11y_media_has_caption -->
  <video
    bind:this={video}
    class="lecteur-video"
    src={source || undefined}
    preload="auto"
    playsinline
    onplay={() => {
      enLecture = true;
      reveiller();
      verifierSon();
    }}
    onpause={() => {
      enLecture = false;
      actif = true;
      memoriser(true);
    }}
    onended={() => {
      enLecture = false;
      actif = true;
    }}
    onwaiting={() => (attente = true)}
    onplaying={() => {
      attente = false;
      reprisesFlux = 0;
    }}
    oncanplay={() => (attente = false)}
    ontimeupdate={surTemps}
    onprogress={surTemps}
    ondurationchange={() => video && (dureeVideo = video.duration)}
    onloadedmetadata={() => {
      if (!video) return;
      dureeVideo = video.duration;
      verifierImage();
    }}
    onerror={surErreur}
    onclick={() => !audio && basculerLecture()}
    ondblclick={() => !audio && basculerPleinEcran()}
  ></video>

  {#if audio}
    <div class="lecteur-pochette" aria-hidden="true">
      <span class="audio-pochette" class:joue={enLecture}><Icone nom="audio" /></span>
      <p class="audio-nom">{fichier.nom.replace(/\.[^.]+$/, '')}</p>
    </div>
  {/if}

  {#if (attente && !erreur) || mode === 'attente'}
    <span class="lecteur-attente" aria-hidden="true"><i></i></span>
  {/if}
  {#if !enLecture && !attente && !erreur && !audio}
    <button class="lecteur-grand" aria-label="Lire" onclick={basculerLecture}><Icone nom="lecture" /></button>
  {/if}
  {#if erreur}
    <p class="lecteur-erreur"><Icone nom="alerte" />{erreur}</p>
  {/if}
  {#if annonce}
    <p class="lecteur-annonce" role="status"><Icone nom="son" classe="ico-s" />{annonce}</p>
  {/if}

  <div class="lecteur-commandes">
    <div
      class="lecteur-barre"
      class:glisse
      bind:this={barre}
      role="slider"
      tabindex="0"
      aria-label="Position dans la lecture"
      aria-valuemin={0}
      aria-valuemax={Math.round(duree)}
      aria-valuenow={Math.round(temps)}
      aria-valuetext={`${horloge(temps)} sur ${horloge(duree)}`}
      onpointerdown={surAppui}
      onpointermove={surSurvol}
      onpointerup={surRelache}
      onpointercancel={() => (glisse = false)}
      onpointerleave={() => !glisse && (survol = null)}
      onkeydown={toucheBarre}
    >
      <span class="rail"></span>
      <span class="charge" style:width="{charge}%"></span>
      <span class="lu" style:width="{progression}%"></span>
      <span class="pouce" style:left="{progression}%"></span>
      {#if survol}
        <span class="bulle" style:left="clamp(70px, {survol.x * 100}%, calc(100% - 70px))">
          {#if imageSurvol && !audio && capacites.medias}<img src={imageSurvol} alt="" />{/if}
          <b>{horloge(survol.t)}</b>
        </span>
      {/if}
    </div>

    <div class="lecteur-rangee">
      <button class="lb" aria-label={enLecture ? 'Pause (K)' : 'Lire (K)'} title={enLecture ? 'Pause (K)' : 'Lire (K)'} onclick={basculerLecture}
        ><Icone nom={enLecture ? 'pause' : 'lecture'} classe={enLecture ? '' : 'plein'} /></button
      >
      <button class="lb" aria-label="Reculer de 10 secondes (J)" title="Reculer de 10 s (J)" onclick={() => sauter(-10)}><Icone nom="recul" /></button>
      <button class="lb" aria-label="Avancer de 10 secondes (L)" title="Avancer de 10 s (L)" onclick={() => sauter(10)}><Icone nom="avance" /></button>
      <span class="lecteur-volume">
        <button class="lb" aria-label={muet ? 'Rétablir le son (M)' : 'Couper le son (M)'} title={muet ? 'Rétablir le son (M)' : 'Couper le son (M)'} aria-pressed={muet} disabled={sansSon} onclick={basculerMuet}
          ><Icone nom={iconeSon} /></button
        >
        <input
          type="range"
          min="0"
          max="1"
          step="0.05"
          aria-label="Volume"
          value={muet ? 0 : volume}
          style:--niveau="{(muet ? 0 : volume) * 100}%"
          disabled={sansSon}
          oninput={(e) => {
            volume = Number(e.currentTarget.value);
            muet = volume === 0;
          }}
        />
      </span>
      <span class="lecteur-heure">{horloge(temps)} <span>/ {horloge(duree)}</span></span>
      <span class="esp"></span>
      {#if mode === 'flux'}<span class="lecteur-puce" title={convertirImage ? 'Image et son convertis par le serveur pour ce navigateur' : 'Son converti par le serveur pour ce navigateur'}>converti</span>{/if}
      <span class="lecteur-menu">
        <button class="lb lecteur-btn-reglages" class:on={reglages} aria-label="Vitesse et pistes son" aria-expanded={reglages} title="Vitesse et pistes son" onclick={() => (reglages = !reglages)}
          >{#if vitesse !== 1}<b class="lecteur-vitesse">{String(vitesse).replace('.', ',')}×</b>{:else}<Icone nom="reglages" />{/if}</button
        >
        {#if reglages}
          <div class="lecteur-reglages" role="menu">
            <p>Vitesse</p>
            <div class="lecteur-vitesses">
              {#each VITESSES as v (v)}
                <button role="menuitemradio" aria-checked={vitesse === v} onclick={() => (vitesse = v)}>{String(v).replace('.', ',')}×</button>
              {/each}
            </div>
            {#if analyse && analyse.pistes.length > 0}
              <p>Son</p>
              {#each analyse.pistes as p (p.index)}
                <button class="lecteur-piste" role="menuitemradio" aria-checked={piste === p.index} onclick={() => choisirPiste(p.index)}>
                  <Icone nom="coche" classe="ico-s" />{nomPiste(p)}{#if !p.directe}<small>converti</small>{/if}
                </button>
              {/each}
            {/if}
            {#if analyse?.sousTitres?.length}
              <p class="lecteur-note"><Icone nom="sous-titres" classe="ico-s" />{analyse.sousTitres.length} piste{analyse.sousTitres.length > 1 ? 's' : ''} de sous-titres (non affichées)</p>
            {/if}
          </div>
        {/if}
      </span>
      {#if pip && !audio}
        <button class="lb" aria-label="Image dans l'image" title="Image dans l'image" onclick={basculerPip}><Icone nom="pip" /></button>
      {/if}
      {#if !audio}
        <button class="lb" aria-label={pleinEcran ? 'Quitter le plein écran (F)' : 'Plein écran (F)'} title={pleinEcran ? 'Quitter le plein écran (F)' : 'Plein écran (F)'} onclick={basculerPleinEcran}
          ><Icone nom={pleinEcran ? 'quitter-plein' : 'plein-ecran'} /></button
        >
      {/if}
    </div>
  </div>
</div>
