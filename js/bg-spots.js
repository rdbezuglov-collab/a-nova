// Дрейф пятен фона (.bg-blobs__spot в css/styles.css).
//
// Почему не CSS-анимация @keyframes: у слоя с will-change: transform и
// анимированным CSS-трансформом Chromium поднимает масштаб растеризации до
// максимального масштаба анимации (здесь 2.2–2.5x сверх DPR, с ограничением
// по площади вьюпорта) и держит текстуру слоя в максимальном размере. На
// телефоне (DPR 3–3.5) каждое пятно получало текстуру ~viewport x viewport
// в device px: ~30 МБ на пятно и ~150 МБ на пять. Лимит памяти плиток на
// Android 128–256 МБ, лимит превышался, плитки не догружались и фон со
// стеклом превращались в чёрные прямоугольники. Transform, который меняет
// скрипт (без CSS-анимации и без CSS-transition), растеризацию так не
// масштабирует: текстура остаётся в нативном DPR. Поэтому боксы пятен вдвое
// меньше (см. .spot--* в styles.css), а растр вчетверо легче.
//
// Траектории (translate в vh), тайминги (7 / 6.5 / 8 / 6 / 7.5 с, alternate,
// ease-in-out) и визуальные размеры повторяют прежние @keyframes
// blob-drift-1..5; масштабы удвоены из-за вдвое меньшего бокса.
// Цикл идёт с частотой ~30 кадров/с и останавливается в стилях без пятен
// (data-style="neumorph"/"bento"), на скрытой вкладке и при
// prefers-reduced-motion / prefers-reduced-transparency: пятна замирают
// в начальном кадре, как раньше при animation: none.
// Копию фона под стеклом плашки (.lg-bent) синхронизирует plate-glass.js
// (paintCopy читает computed transform оригиналов).
(() => {
  const root = document.documentElement;
  const spots = document.querySelectorAll('.bg-blobs__spot');
  if (!spots.length) return;

  // Кадры 0% / 50% / 100%: [смещение X в vh, смещение Y в vh, масштаб].
  // Масштабы = прежние ключевые значения x2 (бокс пятна стал вдвое меньше).
  const DRIFT = [
    { el: spots[0], dur: 7000, keys: [[0, 0, 4], [12, -10, 4.72], [5, 14, 3.52]] },
    { el: spots[1], dur: 6500, keys: [[0, 0, 4.2], [-12, 12, 3.6], [-4, 20, 4.8]] },
    { el: spots[2], dur: 8000, keys: [[0, 0, 4], [14, -10, 4.56], [17, 2, 3.6]] },
    { el: spots[3], dur: 6000, keys: [[0, 0, 4], [-12, 14, 4.96], [10, -8, 3.28]] },
    { el: spots[4], dur: 7500, keys: [[0, 0, 3.8], [-10, -12, 5.04], [9, 4, 4]] },
  ].filter((d) => d.el);

  // На телефонах (any-pointer: coarse) бокс пятна вдвое меньше (--k: 0.5 в
  // css/styles.css), поэтому масштаб дрейфа вдвое больше: визуальные размеры
  // и траектория те же, а растр каждого из пяти слоёв вчетверо легче.
  const coarse = window.matchMedia ? window.matchMedia('(any-pointer: coarse)') : { matches: false };
  const boxK = () => (coarse.matches ? 2 : 1);

  // cubic-bezier(0.42, 0, 0.58, 1), то же ease-in-out, что было в CSS
  function ease(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    let lo = 0, hi = 1;
    for (let i = 0; i < 16; i++) {
      const s = (lo + hi) / 2, u = 1 - s;
      const x = 3 * u * u * s * 0.42 + 3 * u * s * s * 0.58 + s * s * s;
      if (x < t) lo = s; else hi = s;
    }
    const s = (lo + hi) / 2;
    return s * s * (3 - 2 * s);
  }

  function paint(ms) {
    for (const d of DRIFT) {
      const u = (ms / d.dur) % 2;
      const p = u < 1 ? u : 2 - u;                     // alternate
      const first = p < 0.5;
      const a = d.keys[first ? 0 : 1], b = d.keys[first ? 1 : 2];
      const k = ease(first ? p * 2 : p * 2 - 1);
      const tx = a[0] + (b[0] - a[0]) * k;
      const ty = a[1] + (b[1] - a[1]) * k;
      const sc = (a[2] + (b[2] - a[2]) * k) * boxK();
      d.el.style.transform = 'translate3d(' + tx.toFixed(3) + 'vh,' + ty.toFixed(3) + 'vh,0) scale(' + sc.toFixed(4) + ')';
    }
  }

  const FRAME_MS = 1000 / 30 - 1;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const reduceTransparency = matchMedia('(prefers-reduced-transparency: reduce)');
  let raf = 0, last = 0, elapsed = 0;

  function active() {
    if (document.hidden) return false;
    if (reduceMotion.matches || reduceTransparency.matches) return false;
    const st = root.getAttribute('data-style');
    return st !== 'neumorph' && st !== 'bento';
  }

  function tick(now) {
    raf = 0;
    if (!active()) return;
    if (!last) last = now;
    const dt = now - last;
    if (dt < FRAME_MS) { raf = requestAnimationFrame(tick); return; }
    last = now;
    elapsed += dt;
    paint(elapsed);
    raf = requestAnimationFrame(tick);
  }

  function stop() {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    last = 0;
  }

  function sync() {
    if (active()) {
      if (!raf) raf = requestAnimationFrame(tick);
      return;
    }
    stop();
    if (document.hidden) return;                       // продолжим с того же места
    elapsed = 0;
    paint(0);                                          // статичный начальный кадр
  }

  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['data-style'] });
  document.addEventListener('visibilitychange', sync);
  const onMedia = (m) => {
    if (m.addEventListener) m.addEventListener('change', sync);
    else if (m.addListener) m.addListener(sync);
  };
  onMedia(reduceMotion);
  onMedia(reduceTransparency);
  onMedia(coarse);

  paint(0);
  sync();
})();
