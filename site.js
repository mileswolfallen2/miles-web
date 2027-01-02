/* The small things every page needs. Copied from index.html, which carries its own copy. */
{
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  /* ---- Konami code: pancake rain ---- */
  const CODE = 'ArrowUp ArrowUp ArrowDown ArrowDown ArrowLeft ArrowRight ArrowLeft ArrowRight KeyB KeyA'.split(' ');
  let typed = [];
  addEventListener('keydown', e => {
    typed = [...typed, e.code].slice(-CODE.length);
    if (typed.join() !== CODE.join() || still.matches) return;
    for (let i = 0; i < 40; i++) {
      const c = document.createElement('div'); c.className = 'cake';
      c.style.cssText = `position:fixed;z-index:9;top:-40px;left:${Math.random() * 92}vw;width:110px;height:28px;pointer-events:none`;
      document.body.append(c);
      c.animate([{ transform: 'none' }, { transform: `translateY(110vh) rotate(${Math.random() * 360 - 180}deg)` }], { duration: 1300 + Math.random() * 900, delay: Math.random() * 1200, easing: 'ease-in' }).onfinish = () => c.remove();
    }
  });

  /* ---- Two older secret codes ---- */
  const SECRETS = { 'a b ArrowLeft ArrowRight ArrowLeft ArrowRight ArrowDown ArrowDown ArrowUp ArrowUp': 'music.html', 'g a m e s': 'moon-vault.html' };
  let keys = [];
  addEventListener('keydown', e => {
    if (e.target.closest?.('input,textarea')) return;
    keys = [...keys, e.key.length === 1 ? e.key.toLowerCase() : e.key].slice(-10);
    for (const [code, page] of Object.entries(SECRETS)) if ((' ' + keys.join(' ')).endsWith(' ' + code)) location.href = '/' + page;
  });

  /* ---- Footer year (pages without site.js load year.js instead) ---- */
  document.querySelectorAll('time[data-year]').forEach(el => { el.textContent = new Date().getFullYear(); });

  /* ---- Privacy-friendly page counter, only on the real site ---- */
  if (/(^|\.)milesallen\.site$/.test(location.hostname)) { const s = document.createElement('script'); s.src = '/analytics.js'; s.defer = true; document.head.append(s); }
}
