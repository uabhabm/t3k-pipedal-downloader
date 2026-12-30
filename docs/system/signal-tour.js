(function () {
  const SIGNAL_STAGES = {
    input: {
      title: 'Ingång',
      body: `<p>Gitarren (eller en DI-clip) kommer in i PiPedal via ditt ljudkort. I presetet <strong>TONE3000 Play</strong> finns en dold <strong>TooB File Player</strong> för sample-läge och testklipp.</p>
        <ul><li>Ingångsväljare och gain i PiPedal och i appen (<strong>Live rig</strong>)</li><li>▶ Rig: <strong>Guitar</strong> eller <strong>Sample</strong> (34 DI-spår från TONE3000)</li><li>Input Gain, Output Gain och Noise Gate på tonvyn</li></ul>`,
      wave: 'flat',
      caption: 'Signalen: ren ingång, nivå satt för kedjan',
    },
    pre: {
      title: 'Före förstärkaren',
      body: `<p>Allt före NAM-förstärkaren: distorsion, kompressor, EQ och NAM <em>pedal</em>-captures. Du bygger kedjan i fliken <strong>Play</strong> eller laddar ett ToneGrid-preset från <strong>Library</strong>.</p>
        <ul><li>LV2 från PiPedal och Ubuntu (<em>calf-plugins</em> m.fl.)</li><li>NAM-pedaler från ToneGrid <code>PLAY/Pedals</code> och TONE3000</li><li>Block läggs till, flyttas och stängs av per preset</li></ul>`,
      wave: 'drive',
      caption: 'Signalen: mer sustain och formning före amp',
    },
    amp: {
      title: 'Förstärkaren',
      body: `<p>Kärnan är <strong>TooB Neural Amp Modeler</strong> med ett capture du valt. ▶ Rig byter capture utan att du rör PiPedals filer; <strong>Install</strong> kopierar till PiPedals NAM-mappar.</p>
        <ul><li>TONE3000: hela katalogen — fler när du (eller communityt) laddar upp</li><li><strong>Curated amps</strong>: ~300 förstärkare från ToneGrid i fem gain-kategorier (om ToneGrid finns)</li><li>Ett aktivt amp-block i kedjan; biblioteket kan växa obegränsat</li></ul>`,
      wave: 'amp',
      caption: 'Signalen: förstärkarens dynamik och karaktär',
    },
    post: {
      title: 'Efter förstärkaren',
      body: `<p>Delay, reverb, chorus och andra effekter <em>efter</em> NAM. ToneGrid-presets mappas till TooB Delay, Freeverb och convolution där det går.</p>
        <ul><li>Post-block i Play-fliken (<code>post</code> i servern)</li><li>Fler LV2 när du installerar dem i Ubuntu — PiPedal plockar upp dem</li><li>Algoritmiska ToneGrid-pedaler utan LV2-motsvarighet listas som otillgängliga</li></ul>`,
      wave: 'space',
      caption: 'Signalen: rum, ekon och modulation efter amp',
    },
    output: {
      title: 'Utgång',
      body: `<p><strong>TooB Cab IR</strong> (valfritt) simulerar högtalare för FRFR eller hörlurar — lämna av när du spelar genom en riktig gitarrhögtalare. Sedan kan <strong>backing</strong>-File Playern mixa in YouTube-komp.</p>
        <ul><li>Ut till FX-return, slutsteg eller FRFR — se <a href="ljudvagar.html">Ljudvägar</a></li><li>VU-mätare IN/OUT i Play</li><li>Inspelning via fliken <strong>Record</strong></li></ul>`,
      wave: 'out',
      caption: 'Signalen: cab, nivå och ut till din förstärkning',
    },
  };

  function wavePath(kind) {
    const paths = {
      flat: 'M0,36 Q40,34 80,36 T160,36 T240,36',
      drive: 'M0,36 Q30,20 60,32 T120,18 T180,30 T240,24',
      amp: 'M0,36 L20,12 L35,40 L50,8 L65,38 L80,14 L240,22',
      space: 'M0,36 Q60,28 120,34 T240,30',
      out: 'M0,36 Q80,32 160,38 T240,34',
    };
    return paths[kind] || paths.flat;
  }

  function mountSignalTour(root) {
    const strip = root.querySelector('.signal-strip');
    const panel = root.querySelector('.signal-panel');
    const wave = root.querySelector('.wave-viz path');
    const caption = root.querySelector('.wave-viz figcaption');
    const tourBtn = root.querySelector('[data-tour="toggle"]');
    let active = 'input';
    let tourTimer = null;
    const order = ['input', 'pre', 'amp', 'post', 'output'];

    function show(stage) {
      active = stage;
      const data = SIGNAL_STAGES[stage];
      if (!data) return;
      strip.querySelectorAll('button').forEach((b) => {
        b.classList.toggle('is-active', b.dataset.stage === stage);
      });
      panel.innerHTML = `<h2>${data.title}</h2>${data.body}`;
      if (wave) wave.setAttribute('d', wavePath(data.wave));
      if (caption) caption.textContent = data.caption;
    }

    strip?.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-stage]');
      if (!btn) return;
      if (tourTimer) {
        clearInterval(tourTimer);
        tourTimer = null;
        if (tourBtn) tourBtn.textContent = 'Starta rundtur';
      }
      show(btn.dataset.stage);
    });

    tourBtn?.addEventListener('click', () => {
      if (tourTimer) {
        clearInterval(tourTimer);
        tourTimer = null;
        tourBtn.textContent = 'Starta rundtur';
        return;
      }
      let i = order.indexOf(active);
      if (i < 0) i = 0;
      tourBtn.textContent = 'Pausa rundtur';
      show(order[i]);
      tourTimer = setInterval(() => {
        i = (i + 1) % order.length;
        show(order[i]);
      }, 4500);
    });

    show(active);
  }

  function boot() {
    document.querySelectorAll('[data-signal-tour]').forEach(mountSignalTour);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();