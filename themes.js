(() => {
  const root = document.documentElement;
  const themes = new Set(['slate', 'day', 'winter', 'spring', 'summer', 'autumn', 'auto', 'executive', 'studio']);
  const seasonal = {winter:'#bfdbfe', spring:'#f8a8c2', summer:'#facc78', autumn:'#e69467'};
  const season = () => ['winter','winter','spring','spring','spring','summer','summer','summer','autumn','autumn','autumn','winter'][new Date().getMonth()];
  const read = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
  const write = (key, value) => { try { localStorage.setItem(key, value); } catch {} };
  const themeKey = 'skos_theme', motionKey = 'skos_theme_motion';
  let saved = read(themeKey, 'executive');
  // Default graphite users get the new branded choice once; other preferences stay unchanged.
  if (read('skos_executive_theme_intro','no')!=='yes') { if(saved==='slate'){saved='executive';write(themeKey,saved);} write('skos_executive_theme_intro','yes'); }
  root.dataset.theme = themes.has(saved) ? (saved === 'auto' ? season() : saved) : 'slate';

  document.addEventListener('DOMContentLoaded', () => {
    const select = document.getElementById('skos-theme-select');
    const motion = document.getElementById('skos-theme-motion');
    const canvas = document.getElementById('skos-theme-canvas');
    const context = canvas.getContext('2d');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    const interval = 1000 / 30;
    let frame = 0, particles = [], previous = 0, width = 0, height = 0;
    select.value = themes.has(saved) ? saved : 'slate';
    motion.checked = read(motionKey,'on') === 'on';

    function resize() {
      if (canvas.hidden || !context) return;
      width = canvas.clientWidth;
      height = canvas.clientHeight;
      const scale = Math.min(window.devicePixelRatio || 1, 1.6);
      canvas.width = width * scale;
      canvas.height = height * scale;
      context.setTransform(scale,0,0,scale,0,0);
      const count = Math.max(12, Math.min(45, Math.round(width / 35)));
      particles = Array.from({length:count}, () => ({
        x:Math.random()*width, y:Math.random()*height, size:1+Math.random()*3,
        speed:.25+Math.random()*.75, angle:Math.random()*Math.PI*2
      }));
    }

    function draw(time) {
      frame = requestAnimationFrame(draw);
      if (time - previous < interval) return;
      const elapsed = Math.min(2, (time - previous) / interval);
      previous = time;
      const theme = root.dataset.theme;
      context.clearRect(0,0,width,height);
      context.fillStyle = seasonal[theme];
      for (const point of particles) {
        point.x += (Math.sin(time / 1800 + point.angle) * .6 + (theme==='autumn' ? .8 : 0)) * elapsed;
        point.y += point.speed * (theme==='summer' ? -.35 : 1) * elapsed;
        if (point.y > height + 12) point.y = -12;
        if (point.y < -12) point.y = height + 12;
        if (point.x > width + 12) point.x = -12;
        if (point.x < -12) point.x = width + 12;
        context.globalAlpha = theme==='summer' ? .14 + .1*Math.sin(time / 1400 + point.angle) : .26 + point.speed*.24;
        const radius = point.size * (theme==='summer' ? 2.4 : 1);
        const ellipse = theme==='spring' || theme==='autumn';
        context.beginPath();
        context.ellipse(point.x,point.y,radius,ellipse ? radius*.48 : radius,
          ellipse ? point.angle + time*.001 : 0,0,Math.PI*2);
        context.fill();
      }
    }

    function apply() {
      const theme = select.value === 'auto' ? season() : select.value;
      root.dataset.theme = theme;
      cancelAnimationFrame(frame);
      frame = 0;
      previous = 0;
      canvas.hidden = !context || !seasonal[theme] || !motion.checked || reduced.matches || document.hidden;
      if (!canvas.hidden) {
        resize();
        frame = requestAnimationFrame(draw);
      }
    }
    select.onchange = () => { write(themeKey,select.value); apply(); };
    motion.onchange = () => { write(motionKey,motion.checked ? 'on' : 'off'); apply(); };
    document.addEventListener('visibilitychange', apply);
    window.addEventListener('resize', resize);
    reduced.addEventListener?.('change',apply);
    apply();
  });
})();

