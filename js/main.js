// Стики-шапка и перелёт логотипа 3D ↔ 2D.
//
// Два состояния покоя: HOME (логотип в Hero, 3D) и DOCKED (логотип в шапке, 2D).
// Правило перехода (см. ТЗ «Исправить переход логотипа между 3D и 2D»):
//   • страница ушла с самого верха (scrollY > TOP_EPS) → логотип перелетает
//     в шапку и остаётся там в 2D;
//   • прокрутка вверх, пока верх не достигнут, НИЧЕГО не запускает: логотип
//     остаётся в плашке в состоянии 2D;
//   • только когда достигнут самый верх (scrollY <= TOP_EPS), запускается
//     возврат логотипа на первый экран и переход в 3D.
//
// Переход — один tween в requestAnimationFrame с двумя связанными прогрессами:
//   • shown (0..1) — прогресс морфинга: 1 = DOCKED (2D в шапке), 0 = HOME (3D);
//     он линеен по времени tween и задаёт прозрачности слоёв;
//   • geomK (0..1) — линейный прогресс ГЕОМЕТРИИ текущего tween: всегда растёт
//     от 0 к 1 в обоих направлениях (и при полёте в шапку, и при возврате),
//     а форма пути — ease(geomK) = smoothstep. Поэтому обратный полёт — точное
//     зеркало прямого: геометрия едет от снимка fromGeo к цели (dock или home),
//     а не «от цели к fromGeo», как было бы при интерполяции по ease(shown).
// Геометрия полёта хранится в экранных (viewport) координатах:
//   • fromGeo — снимок положения логотипа в момент старта (или разворота)
//     tween: { x, y, size } — левый верхний угол и сторона квадрата. Снимок
//     делается ДО смены target, из текущего отрисованного положения, поэтому
//     при развороте посреди полёта путь продолжается из той же точки;
//   • цель читается заново на каждом кадре: место в шапке (dockGeo) или
//     домашняя позиция в Hero (homeGeo, едет вместе со скроллом).
// Так резкая смена направления и быстрый скролл не дают скачка:
//   • смена цели на лету не плодит анимаций: tween перезапускается из
//     текущего shown (и снимка геометрии) к новой цели, rAF-цикл один;
//   • длительность пропорциональна оставшемуся пути (FLIGHT_MS * |to - from|);
//   • по окончании tween фиксируется ровно в цели:
//       shown === 0 → слот распиновывается в обычную absolute-раскладку,
//                     CSS-значения по умолчанию: model-alpha 1, logo-2d-alpha 0;
//       shown === 1 → координаты, масштаб и прозрачности ровно по
//                     #head-logo-spot: model-alpha 0, logo-2d-alpha 1, класс
//                     is-docked (только 2D, ссылка «наверх» кликабельна).
//   • длительность обратного полёта из шапки — те же 420 мс; при развороте
//     на лету остаётся доля пути (FLIGHT_MS * |target - shown|);
//   • prefers-reduced-motion: переходы мгновенные.
//
// TOP_EPS = 1px: небольшие дробные значения scrollY (0.33, 0.67 и т.п.) и
// отрицательный rubber-band iOS на верху считаются «мы на верху», а реальный
// уход (scrollY > 1) — уже нет.
//
// Слои (css/styles.css): 3D-канвас .model-canvas лежит внутри самого слота
// .slot-logo и летит/масштабируется вместе с ним (transform слота), 2D-картинка
// .slot-logo__link — поверх канваса внутри слота; шапка .site-head — z-index 50
// (видна всегда), слот в полёте .slot-logo.is-flying — 60 (выше шапки).
//
// Морфинг 3D ↔ 2D (две непересекающиеся кривые от e = smoothstep(shown)):
//   --logo-2d-alpha → плоская картинка img/logo.png (цвет №1) проявляется
//                     поверх ещё непрозрачной 3D-модели (e 0.18..0.62);
//   --model-alpha   → 3D-модель затухает уже под непрозрачной 2D
//                     (e 0.62..0.95) — без серой «ямы» перекрёстного фейда.
(() => {
  const head = document.getElementById('site-head');
  const logo = document.getElementById('slot-logo-3d');
  const spot = document.getElementById('head-logo-spot');
  if (!head || !logo || !spot) return;

  const stage = logo.parentElement;            // .hero-stage: домашняя позиция логотипа
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const TOP_EPS = 1;                           // px: до 1px включительно считаем «самый верх»
  const FLIGHT_MS = 420;                       // длительность полного перелёта, мс
  // Домашние размер и положение логотипа: совпадают с width/left/top у .slot-logo.
  // На десктопе (от 1024px) сцена и плашка шире (до 1016px), а звезда
  // сохраняет прежний физический масштаб: 15.5% вместо 24%.
  const LOGO_WIDE = matchMedia('(min-width: 1024px)');
  const logoGeo = () => (LOGO_WIDE.matches
    ? { share: 0.155, left: 0.04, top: 0.02 }
    : { share: 0.24, left: 0.04, top: 0.02 });

  let pinned = false;                          // слот уже position: fixed (летит или в шапке)
  let shown = 0;                               // прогресс морфинга 0..1 (всегда доезжает до 0 или 1)
  let geomK = 0;                               // линейный прогресс геометрии текущего tween 0..1 (в обоих направлениях)
  let target = 0;                              // цель: 0 = HOME (3D), 1 = DOCKED (2D в шапке)
  let tween = null;                            // { from, to, start, dur } — единственная активная анимация
  let raf = 0;
  let baseSize = 0;                            // сторона fixed-слота, от которой считается scale
  let fromGeo = null;                          // снимок старта полёта: { x, y, size } в координатах окна

  const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const ease = (t) => t * t * (3 - 2 * t);     // smoothstep: мягкий старт и торможение

  // Текущая прокрутка: дробные значения сохраняются как есть; отрицательный
  // rubber-band на iOS остаётся отрицательным и трактуется как «верх».
  function scrollY() {
    const y = window.scrollY;
    if (typeof y === 'number' && isFinite(y)) return y;
    const el = document.documentElement;
    return el.scrollTop || document.body.scrollTop || 0;
  }
  const atTop = () => scrollY() <= TOP_EPS;

  // Домашняя геометрия логотипа в экранных координатах (читается с живой сцены:
  // при скролле едет вместе со страницей).
  function homeGeo() {
    const s = stage.getBoundingClientRect();
    const geo = logoGeo();
    return { x: s.left + s.width * geo.left, y: s.top + s.height * geo.top, size: s.width * geo.share };
  }

  // Посадочное место в шапке (offset-координаты не зависят от translate шапки).
  function dockGeo() {
    return { x: spot.offsetLeft, y: spot.offsetTop, size: spot.offsetWidth };
  }

  const targetGeo = () => (target === 1 ? dockGeo() : homeGeo());

  // Показанная сейчас геометрия: интерполяция от снимка старта к живой цели
  // по прогрессу геометрии geomK (0..1 в обоих направлениях tween, ease — форма
  // пути). shown здесь не используется: он отвечает только за морфинг слоёв.
  function displayedGeo() {
    if (shown <= 0) return homeGeo();
    if (shown >= 1) return dockGeo();
    const a = fromGeo || homeGeo(), b = targetGeo(), k = ease(geomK);
    return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), size: lerp(a.size, b.size, k) };
  }

  function pin(size) {
    logo.classList.add('is-flying');
    baseSize = size;
    logo.style.width = size + 'px';
    logo.style.height = size + 'px';
    pinned = true;
  }

  // HOME: возвращаем слот в обычную absolute-раскладку. Инлайн-стили снимаются
  // целиком, поэтому действуют CSS-значения по умолчанию (--model-alpha: 1,
  // --logo-2d-alpha: 0) — жёстко зафиксирован финальный вид 3D-версии.
  function unpin() {
    logo.style.cssText = '';
    logo.classList.remove('is-flying', 'is-docked');
    pinned = false;
    baseSize = 0;
    fromGeo = null;
    geomK = 0;
  }

  function paint() {
    const t = dockGeo();

    // DOCKED: жёсткая фиксация финальных координат, масштаба и прозрачностей —
    // 3D-версия полностью скрыта (0), 2D-версия полностью видна (1).
    if (shown >= 1) {
      logo.style.transform = `translate3d(${t.x}px, ${t.y}px, 0) scale(${(t.size / baseSize).toFixed(4)})`;
      logo.style.setProperty('--model-alpha', '0');
      logo.style.setProperty('--logo-2d-alpha', '1');
      // обратный масштаб: CSS расширяет зону нажатия ссылки в шапке до 44×44
      logo.style.setProperty('--dock-inv', (baseSize / t.size).toFixed(3));
      logo.classList.add('is-docked');
      return;
    }

    const g = displayedGeo();
    const e = ease(shown);
    logo.style.transform = `translate3d(${g.x.toFixed(2)}px, ${g.y.toFixed(2)}px, 0) scale(${(g.size / baseSize).toFixed(4)})`;
    const a2d = ease(clamp01((e - 0.18) / 0.44));
    const a3d = 1 - ease(clamp01((e - 0.62) / 0.33));
    logo.style.setProperty('--model-alpha', a3d.toFixed(3));
    logo.style.setProperty('--logo-2d-alpha', a2d.toFixed(3));
    logo.classList.remove('is-docked');
  }

  function apply() {
    if (shown <= 0) {
      if (pinned) unpin();
      return;
    }
    if (!pinned) pin(homeGeo().size);
    paint();
  }

  function frame(now) {
    raf = 0;
    if (!tween) return;

    const dur = tween.dur;
    const t = dur > 0 ? clamp01((now - tween.start) / dur) : 1;
    shown = lerp(tween.from, tween.to, t);     // морфинг слоёв: линейно по времени tween
    geomK = t;                                 // геометрия: 0 → 1 в обоих направлениях
    if (t >= 1) {
      shown = tween.to;                        // ровно 0 или ровно 1, без остатка
      geomK = 1;
      tween = null;
    }
    apply();
    if (tween) raf = requestAnimationFrame(frame);
  }

  // Единственная точка смены состояния. Повторный вызов с той же целью —
  // no-op; смена цели посреди полёта перезапускает tween из текущего shown,
  // а точкой старта становится то положение, которое логотип занимает сейчас.
  function goTo(next) {
    if (next === target) return;
    // Снимок текущей отрисованной геометрии — строго ДО смены target:
    // displayedGeo() ещё смотрит на прежнюю цель, поэтому снимок совпадает
    // с последним нарисованным кадром (при развороте в полёте — без скачка).
    const snap = displayedGeo();
    target = next;
    head.classList.toggle('is-visible', target === 1);

    if (reduced.matches) {
      tween = null;
      fromGeo = null;
      geomK = 0;
      shown = target;
      if (shown <= 0) { if (pinned) unpin(); }
      else { if (!pinned) pin(homeGeo().size); paint(); }
      return;
    }
    if (shown === target) {
      tween = null;
      fromGeo = null;
      geomK = 1;
      apply();
      return;
    }
    const from = shown;
    fromGeo = snap;
    geomK = 0;
    tween = {
      from: from,
      to: target,
      start: performance.now(),
      dur: Math.max(1, FLIGHT_MS * Math.abs(target - from)),
    };
    if (!raf) raf = requestAnimationFrame(frame);
  }

  // Цель зависит только от того, на самом ли верху страница.
  function sync() {
    goTo(atTop() ? 0 : 1);
  }

  function onScroll() {
    sync();
  }

  function onResize() {
    sync();
    if (pinned && !tween) paint();             // пересчитать место в шапке / домашнюю сцену
  }

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('orientationchange', onResize, { passive: true });
  window.addEventListener('pageshow', onResize, { passive: true });

  if (reduced.addEventListener) {
    reduced.addEventListener('change', () => {
      if (!reduced.matches) return;
      if (tween) tween = null;
      fromGeo = null;
      geomK = 1;
      shown = target;
      if (shown <= 0) { if (pinned) unpin(); }
      else { if (!pinned) pin(homeGeo().size); paint(); }
    });
  }

  // Начальное состояние без анимации: страница, открытая не с самого верха,
  // сразу получает одно из двух чётких состояний (HOME или DOCKED).
  target = atTop() ? 0 : 1;
  shown = target;
  geomK = 1;
  head.classList.toggle('is-visible', target === 1);
  if (shown > 0) { pin(homeGeo().size); paint(); }
})();

// Ленивая загрузка 3D-модуля: Three.js и три GLB вшиты в один бандл ~1.3 МБ
// (js/models-3d.min.js). Подключаем его после load, когда страница уже
// отрисована и главный поток свободен. До этого и при недоступности WebGL
// видны плоские силуэты слотов (img/logo.png, rocket/stars-fallback.png),
// затем модели плавно проявляются (переход .slot-fallback).
(() => {
  // Без WebGL бандл не нужен вовсе: силуэты остаются, 1.3 МБ не скачиваются.
  // Пробный контекст сразу освобождается, чтобы не занимать лимит контекстов.
  const hasWebGL = () => {
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      if (!gl) return false;
      const lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return true;
    } catch (e) { return false; }
  };
  const load = () => {
    if (document.querySelector('script[data-models-3d]')) return;
    if (!hasWebGL()) return;
    const s = document.createElement('script');
    s.src = 'js/models-3d.min.js';
    s.async = true;
    s.setAttribute('data-models-3d', '');
    document.head.appendChild(s);
  };
  const idle = () => {
    const go = window.requestIdleCallback || ((fn) => setTimeout(fn, 200));
    go(load, { timeout: 1200 });
  };
  if (document.readyState === 'complete') idle();
  else window.addEventListener('load', idle, { once: true });
})();
