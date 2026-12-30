(function () {
  const FAQ = [
    {
      id: 'what',
      q: 'Vad är T3K-appen jämfört med PiPedal?',
      a: `<p><strong>PiPedal</strong> är ljudmotorn på datorn: presets, LV2, NAM, ljudkort. <strong>t3k-downloader</strong> är en webbapp som kör bredvid den och kopplar dig till <strong>TONE3000</strong>: sök, ▶ Rig, Install och Play/Library från mobil eller PC.</p><p>Ljudet går aldrig genom molnet — bara metadata och nedladdade filer.</p>`,
    },
    {
      id: 'safe',
      q: 'Är det säkert för mina presets?',
      a: `<p>▶ Rig skapar eller uppdaterar presetet <strong>TONE3000 Play</strong> och byter capture i NAM-blocket. Dina andra presets och banker rörs inte.</p><p><strong>Install</strong> skriver bara in i PiPedals TONE3000-mappar med PiPedals filnamnskonvention.</p>`,
    },
    {
      id: 'more',
      q: 'Kan jag få fler pedaler och amps?',
      a: `<p>Ja. <strong>TONE3000</strong> växer kontinuerligt — bläddra och installera när du hittar något nytt. <strong>ToneGrid</strong> ger curated factory-captures och Library-presets om du installerat det. <strong>LV2</strong> från apt eller egna byggen dyker upp i PiPedal när de är installerade på maskinen.</p>`,
    },
    {
      id: 'back',
      q: 'Kan jag köra utan T3K-appen?',
      a: `<p>Ja. PiPedal fungerar som vanligt. Appen behövs för TONE3000-integrationen, Play-vyn synkad mot presetet, backing/record-flikarna och systemdokumentationen du läser nu.</p>`,
    },
    {
      id: 'remote',
      q: 'Spela från soffan eller utanför hemmet?',
      a: `<p>Appen är en PWA — lägg till på hemskärmen. Med <strong>Cloudflare Tunnel</strong> (valfritt) når du samma HTTPS-adress utifrån. ▶ Rig kräver fortfarande att PiPedal-datorn och ljudkedjan är på.</p>`,
    },
    {
      id: 'midi',
      q: 'MIDI och fotpedaler?',
      a: `<p>Fotswitchar och MIDI konfigureras i <strong>PiPedal</strong> (scener, bank byte, tap tempo). T3K-appen styr riggen och captures från webben; djupare MIDI-editor i appen är något vi kan utöka framöver <span class="badge badge-soon">planeras</span>.</p>`,
    },
    {
      id: 'find',
      q: 'Appen hittar inte PiPedal / certifikatvarning?',
      a: `<p>Öppna <code>https://pipedal.local:8095</code> (eller din tunnels URL). Acceptera det självsignerade certifikatet en gång. Kontrollera att tjänsten <code>t3k-downloader</code> kör och att du är på samma nät.</p>`,
    },
    {
      id: 'files',
      q: 'Var hamnar captures och IR?',
      a: `<p>Efter <strong>Install</strong> i PiPedals konfigurerade mappar (samma layout som PiPedals egen TONE3000-nedladdare). Tillfälliga ▶ Rig-filer kan ligga under <code>/var/lib/t3k-downloader</code>.</p>`,
    },
  ];

  const layout = document.querySelector('[data-faq]');
  if (!layout) return;
  const nav = layout.querySelector('.faq-nav');
  const answer = layout.querySelector('.faq-answer');
  let current = FAQ[0].id;

  function render(id) {
    current = id;
    const item = FAQ.find((f) => f.id === id) || FAQ[0];
    nav.querySelectorAll('button').forEach((b) => b.classList.toggle('is-active', b.dataset.faq === id));
    answer.innerHTML = `<h2>${item.q}</h2>${item.a}`;
  }

  nav.innerHTML = FAQ.map((f) => `<button type="button" data-faq="${f.id}">${f.q}</button>`).join('');
  nav.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-faq]');
    if (b) render(b.dataset.faq);
  });
  render(current);
})();