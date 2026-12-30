// Liquid Glass для главной плашки: узкий контур из двух квадратов (viewBox 360 x 330)
// на мобильных и планшете и широкий контур из двух скруглённых блоков
// (viewBox 1016 x 600) на десктопе от 1024px.
// Библиотека (js/liquid-glass.min.js) строит стекло для скруглённого прямоугольника.
// Здесь её Pane получает свои карту преломления и карту света, посчитанные по
// контуру плашки: поле расстояния до кромки, внутренняя нормаль и закон Снеллиуса
// (те же формулы, что в Дизайн/Liquid-glass/src/optics.js и paint.js). Слой стекла
// обрезается по #plate-clip (тот же контур в долях рамки), поэтому ложится единым
// бесшовным слоем строго по двум квадратам. Без JS или без библиотеки плашка
// остаётся рабочей: SVG-форма и контент лежат выше стекла и ни от него не зависят.
//
// Движок. В Chromium backdrop-filter с SVG-фильтром (url(#…)) не даёт ни
// размытия, ни преломления: live-режим библиотеки там пустой. Поэтому плашка
// создаётся в штатном copy-режиме библиотеки: она кладёт внутрь .lg-view копию
// .bg-blobs (Mirror), ставит на неё SVG-фильтр с нашей картой преломления и
// туда же размытие и контраст. Копия обрезана тем же clip-path, что и слой
// стекла. Её пятна не анимируются CSS: transform им выставляет JS-цикл не чаще
// 30 раз в секунду и только пока плашка пересекает окно. Иначе SVG-фильтр
// перерисовывал бы копию каждый кадр, в том числе за пределами экрана.
// Библиотека 202 КБ грузится лениво (ensureLib) после load; при
// prefers-reduced-transparency она не нужна вовсе.
(() => {
  const host = document.getElementById('plate-glass');
  if (!host) return;

  const bgSource = document.querySelector('.bg-blobs');
  const reduceTransparency = matchMedia('(prefers-reduced-transparency: reduce)');
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  let ctrl = null;

  // --- Геометрия контуров в единицах viewBox ---
  // Узкий контур (мобильные и планшет): viewBox 360 x 330.
  // Квадрат 1 (верхний правый): x 140..360, y 0..220.
  // Квадрат 2 (нижний левый):   x 0..220,   y 110..330.
  // Внешние углы R=32, вогнутые скругления на стыках R=24 в (140,110) и (220,220).
  // Широкий контур (десктоп от 1024px): viewBox 1016 x 600, два скруглённых
  // блока, перестроенных под широкую сцену (совпадает с .plate-shape--wide):
  // верхний правый x 300..1016, y 0..360, R=56;
  // нижний левый x 0..716, y 240..600, R=56;
  // вогнутые стыки R=48 в (300,240) и (716,360).
  const NARROW = {
    vw: 360, vh: 330,
    rects: [
      { cx: 250, cy: 110, hx: 110, hy: 110, r: 32 },
      { cx: 110, cy: 220, hx: 110, hy: 110, r: 32 },
    ],
    // Карманы вогнутых скруглений: квадрат r x r у стыка минус четверть круга.
    // dx, dy направлены от центра круга к стыку (внутрь кармана).
    fillets: [
      { cx: 116, cy: 86, r: 24, dx: 1, dy: 1 },
      { cx: 244, cy: 244, r: 24, dx: -1, dy: -1 },
    ],
    // Отрезок: [x0, y0, x1, y1, nx, ny], где (nx, ny) — единичная нормаль внутрь.
    lines: [
      [172, 0, 328, 0, 0, 1],        // верх квадрата 1
      [360, 32, 360, 188, -1, 0],    // право квадрата 1
      [328, 220, 244, 220, 0, -1],   // низ квадрата 1 до стыка
      [220, 244, 220, 298, -1, 0],   // право квадрата 2 ниже стыка
      [188, 330, 32, 330, 0, -1],    // низ квадрата 2
      [0, 298, 0, 142, 1, 0],        // лево квадрата 2
      [32, 110, 116, 110, 0, 1],     // верх квадрата 2 до стыка
      [140, 86, 140, 32, 1, 0],      // лево квадрата 1 выше стыка
    ],
    // Дуга: [cx, cy, r, a0, sweep, outer]. outer=1 — внешний угол,
    // outer=0 — вогнутый стык (нормаль от центра).
    arcs: [
      [328, 32, 32, -Math.PI / 2, Math.PI / 2, 1],    // (328,0) -> (360,32)
      [328, 188, 32, 0, Math.PI / 2, 1],              // (360,188) -> (328,220)
      [188, 298, 32, 0, Math.PI / 2, 1],              // (220,298) -> (188,330)
      [32, 298, 32, Math.PI / 2, Math.PI / 2, 1],     // (32,330) -> (0,298)
      [32, 142, 32, Math.PI, Math.PI / 2, 1],         // (0,142) -> (32,110)
      [172, 32, 32, Math.PI, Math.PI / 2, 1],         // (140,32) -> (172,0)
      [244, 244, 24, -Math.PI / 2, -Math.PI / 2, 0],  // (244,220) -> (220,244)
      [116, 86, 24, Math.PI / 2, -Math.PI / 2, 0],    // (116,110) -> (140,86)
    ],
  };

  const WIDE = {
    vw: 1016, vh: 600,
    rects: [
      { cx: 658, cy: 180, hx: 358, hy: 180, r: 56 },
      { cx: 358, cy: 420, hx: 358, hy: 180, r: 56 },
    ],
    fillets: [
      { cx: 252, cy: 192, r: 48, dx: 1, dy: 1 },
      { cx: 764, cy: 408, r: 48, dx: -1, dy: -1 },
    ],
    lines: [
      [356, 0, 960, 0, 0, 1],        // верх верхнего блока
      [1016, 56, 1016, 304, -1, 0],  // право верхнего блока
      [960, 360, 764, 360, 0, -1],   // низ верхнего блока до стыка
      [716, 408, 716, 544, -1, 0],   // право нижнего блока ниже стыка
      [660, 600, 56, 600, 0, -1],    // низ нижнего блока
      [0, 544, 0, 296, 1, 0],        // лево нижнего блока
      [56, 240, 252, 240, 0, 1],     // верх нижнего блока до стыка
      [300, 192, 300, 56, 1, 0],     // лево верхнего блока выше стыка
    ],
    arcs: [
      [960, 56, 56, -Math.PI / 2, Math.PI / 2, 1],    // (960,0) -> (1016,56)
      [960, 304, 56, 0, Math.PI / 2, 1],              // (1016,304) -> (960,360)
      [660, 544, 56, 0, Math.PI / 2, 1],              // (716,544) -> (660,600)
      [56, 544, 56, Math.PI / 2, Math.PI / 2, 1],     // (56,600) -> (0,544)
      [56, 296, 56, Math.PI, Math.PI / 2, 1],         // (0,296) -> (56,240)
      [356, 56, 56, Math.PI, Math.PI / 2, 1],         // (300,56) -> (356,0)
      [764, 408, 48, -Math.PI / 2, -Math.PI / 2, 0],  // (764,360) -> (716,408)
      [252, 192, 48, Math.PI / 2, -Math.PI / 2, 0],   // (252,240) -> (300,192)
    ],
  };

  // Профиль выбирается по фактической ширине хоста: до 1024px сцена не
  // шире 448px, на десктопе — 960..1016px, порог 700px разделяет их надёжно.
  const profileFor = (w) => (w >= 700 ? WIDE : NARROW);

  // Приблизительное поле нужно только для знака (внутри/снаружи) и грубого
  // отсева по кромке. Как расстояние до объединения оно не годится: у вогнутых
  // стыков даёт разрыв и ступеньки, от которых на стекле появлялись ложные
  // прямые линии света. Точное расстояние считается ниже по 16 кускам границы.
  const N = { nx: 0, ny: 0 };
  const F = { g: 0 };
  const E = { d: 0, nx: 0, ny: 0 };

  function rectAt(rc, x, y) {
    const px = x - rc.cx, py = y - rc.cy;
    const ax = px < 0 ? -px : px, ay = py < 0 ? -py : py;
    const qx = ax - (rc.hx - rc.r), qy = ay - (rc.hy - rc.r);
    if (qx > 0 && qy > 0) {
      const len = Math.hypot(qx, qy);
      N.nx = (px < 0 ? 1 : -1) * qx / len;
      N.ny = (py < 0 ? 1 : -1) * qy / len;
      return rc.r - len;
    }
    if (qx > qy) {
      N.nx = px < 0 ? 1 : -1; N.ny = 0;
      return rc.r - qx;
    }
    N.nx = 0; N.ny = py < 0 ? 1 : -1;
    return rc.r - qy;
  }

  function filletAt(fl, x, y) {
    const rx = x - fl.cx, ry = y - fl.cy;
    const u = rx * fl.dx, v = ry * fl.dy;
    const r = Math.hypot(rx, ry) || 1;
    if (u >= 0 && u <= fl.r && v >= 0 && v <= fl.r) {
      // Внутри кармана: расстояние до дуги круга R=fl.r, нормаль от центра круга.
      N.nx = rx / r; N.ny = ry / r;
      return r - fl.r;
    }
    // Вне кармана поле отрицательное: до него не дотянуться раньше других примитивов.
    const du = u < 0 ? -u : u > fl.r ? u - fl.r : 0;
    const dv = v < 0 ? -v : v > fl.r ? v - fl.r : 0;
    N.nx = fl.dx; N.ny = fl.dy;
    return -Math.hypot(du, dv);
  }

  function approxAt(x, y, P) {
    let g = rectAt(P.rects[0], x, y);
    const g1 = rectAt(P.rects[1], x, y);
    if (g1 > g) g = g1;
    for (let i = 0; i < P.fillets.length; i++) {
      const g2 = filletAt(P.fillets[i], x, y);
      if (g2 > g) g = g2;
    }
    F.g = g;
    return g;
  }

  // Точное расстояние до границы контура и ближайшая точка на ней.
  // На стыках дуг и отрезков касательные совпадают, поэтому нормаль и
  // расстояние непрерывны по всему периметру: у стекла нет заломов ни на
  // внешних углах, ни на вогнутых скруглениях.
  function exactAt(x, y, P) {
    let best = Infinity, bnx = 0, bny = 0;
    for (let i = 0; i < P.lines.length; i++) {
      const l = P.lines[i];
      const dx = l[2] - l[0], dy = l[3] - l[1];
      let t = ((x - l[0]) * dx + (y - l[1]) * dy) / (dx * dx + dy * dy);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dist = Math.hypot(x - (l[0] + dx * t), y - (l[1] + dy * t));
      if (dist < best) { best = dist; bnx = l[4]; bny = l[5]; }
    }
    for (let i = 0; i < P.arcs.length; i++) {
      const a = P.arcs[i];
      const vx = x - a[0], vy = y - a[1];
      let da = Math.atan2(vy, vx) - a[3];
      da = Math.atan2(Math.sin(da), Math.cos(da));      // в диапазон (-π, π]
      const sw = a[4];
      if (sw > 0) { if (da < 0) da = 0; else if (da > sw) da = sw; }
      else { if (da > 0) da = 0; else if (da < sw) da = sw; }
      const ang = a[3] + da;
      const cs = Math.cos(ang), sn = Math.sin(ang);
      const dist = Math.hypot(x - (a[0] + a[2] * cs), y - (a[1] + a[2] * sn));
      if (dist < best) {
        best = dist;
        if (a[5]) { bnx = -cs; bny = -sn; }
        else { bnx = cs; bny = sn; }
      }
    }
    E.d = F.g > 0 ? best : -best;
    E.nx = bnx; E.ny = bny;
  }

  // --- Оптика: профили кромки и преломление по Снеллиусу (как в optics.js) ---
  const PROFILES = {
    round: (t) => Math.sqrt(1 - (1 - t) ** 2),
    soft: (t) => (1 - (1 - t) ** 4) ** 0.25,
    drop: (t) => 0.55 * Math.sqrt(1 - (1 - t) ** 2) + 0.45 * Math.sin((t * Math.PI) / 2),
    lip: (t) => 1 + 0.15 * (1 + Math.cos(Math.PI * t)),
  };
  const ANSWERS = {
    dome: (t) => 1 - Math.sqrt(1 - (1 - t) ** 2),
    bowl: (t) => (1 - t) ** 2,
    ring: (t) => -(Math.sin((Math.PI / 2) * (t < 0.21 ? t / 0.21 : ((1 - t) / 0.79) ** 1.25)) ** 2),
  };

  function slopeAt(d, o) {
    if (d >= o.bezel) return 0;
    const h = PROFILES[o.profile] || PROFILES.soft;
    const e = 1e-3;
    const t = Math.min(1 - e, Math.max(e, d / o.bezel));
    return ((h(t + e) - h(t - e)) / (2 * e)) * (o.depth / o.bezel);
  }

  function bendAt(d, o) {
    if (d >= o.bezel) return 0;
    if (o.profile in ANSWERS) return o.depth * ANSWERS[o.profile](Math.max(0, d) / o.bezel);
    const h = PROFILES[o.profile] || PROFILES.soft;
    const a = Math.atan(slopeAt(d, o));
    const b = Math.asin(Math.sin(a) / o.ior);
    return (h(Math.max(0, d) / o.bezel) * o.depth + o.gap) * Math.tan(a - b);
  }

  // Таблица отклонений с шагом 0.5px и максимум для кодировки карты (8 бит).
  function bendTable(o) {
    const n = Math.max(2, Math.ceil(o.bezel * 2) + 1), table = new Float32Array(n);
    const most = o.most || Infinity;
    let max = 0;
    for (let i = 0; i < n; i++) {
      table[i] = Math.max(-most, Math.min(most, bendAt(i / 2, o)));
      max = Math.max(max, Math.abs(table[i]));
    }
    return {
      max,
      at(d) {
        const x = d * 2;
        if (x <= 0) return table[0];
        const i = Math.floor(x);
        if (i >= n - 1) return 0;
        return table[i] + (table[i + 1] - table[i]) * (x - i);
      },
    };
  }

  // Дизеринг карты: та же интерлевед-градиентная сетка, что в paint.js библиотеки.
  const grain = (x, y) => {
    const v = 52.9829189 * ((0.06711056 * x + 0.00583715 * y) % 1);
    return v - Math.floor(v);
  };

  // --- Карта преломления: R = сдвиг по x, G = сдвиг по y, 128 = без сдвига ---
  // Сдвиг направлен внутрь по нормали к кромке; за пределами полосы bezel и вне
  // контура пиксели нейтральные.
  // Карта сдвигов гладкая, но feImage растягивает её на весь прямоугольник
  // плашки (preserveAspectRatio none), и дизеринг grain виден как зерно. Поэтому
  // карта рисуется с учётом DPR (как boxBend в библиотеке): один пиксель карты
  // не крупнее CSS-пикселя. На телефоне масштаб ограничен 1.5x (у библиотеки 2x):
  // на DPR 3 это вдвое меньше пикселей (~2 МБ вместо ~4 МБ) и вдвое дешевле по
  // главному потоку, а кромка плашки всё равно мягкая. На десктопе (DPR 1..1.5)
  // без изменений.
  const bendScale = (dpr) => Math.min(1.5, Math.max(1, dpr || 1));

  function bendMap(w, h, o, dpr) {
    const k = bendScale(dpr);
    const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = 'rgb(128,128,0)';
    x.fillRect(0, 0, W, H);
    const img = x.getImageData(0, 0, W, H), p = img.data;
    const bend = bendTable(o), max = bend.max || 1;
    const P = profileFor(w);
    const sx = w / P.vw, sy = h / P.vh, avg = (sx + sy) / 2;
    const bezel = o.bezel;
    for (let j = 0; j < H; j++) {
      const uy = ((j + 0.5) * h) / H / sy;
      for (let i = 0; i < W; i++) {
        const ux = ((i + 0.5) * w) / W / sx;
        // Приблизительное поле внутри не больше точной глубины, поэтому
        // отсев по нему безопасен: всё, что ближе к кромке, дойдёт до exactAt.
        const g = approxAt(ux, uy, P);
        if (g <= 0 || g >= bezel) continue;
        exactAt(ux, uy, P);
        const d = E.d * avg;
        if (d <= 0 || d >= bezel) continue;
        const s = bend.at(d);
        if (s === 0) continue;
        const dx = E.nx * s, dy = E.ny * s;
        const idx = (j * W + i) * 4;
        p[idx] = Math.floor(127.5 + (127.5 * dx) / max + grain(i, j));
        p[idx + 1] = Math.floor(127.5 + (127.5 * dy) / max + grain(i + 47, j + 17));
      }
    }
    x.putImageData(img, 0, 0);
    // m и c: карта целая (ALL = 0), поля вокруг рамки нет.
    return { m: 0, c: 0, parts: [{ x: 0, y: 0, url: c.toDataURL() }], scale: 2 * max };
  }

  // --- Карта света: тонкая линия на кромке, мягкое свечение и тёмная нить ---
  function lightAt(d, nx, ny, o) {
    if (d < -0.5) return 0;
    const a = (o.light * Math.PI) / 180;
    const f = ny * Math.cos(a) - nx * Math.sin(a), e = d / (o.scale || 1);
    const lit = (f > 0 ? 1 : o.back) * Math.abs(f) ** 1.6, cover = Math.min(1, d + 0.5);
    const line = Math.min(1, o.shine) * Math.exp(-(((e / o.rim - 0.75) / 0.62) ** 2)) * (o.side + (1 - o.side) * lit);
    const glow = Math.min(1, o.glow) * Math.exp(-((Math.max(0, e - 0.8) / 2.8) ** 2)) * lit;
    return (line + glow - line * glow) * cover;
  }
  const shadeAt = (d, o) => o.shade * Math.exp(-(((d + 0.2) / 0.55) ** 2));

  // Карта света ставится фоном на .lg-light и растягивается на 100% x 100%.
  // Линия блика на кромке (~1.5 CSS px) и тёмная нить (сигма 0.55 px) в
  // половинном разрешении недосэмплировались и после билинейного растягивания
  // превращались в мыльную полосу в несколько device px. Поэтому карта рисуется
  // с учётом DPR (как boxLight в paint.js библиотеки), но не выше 2x: на DPR 3
  // это 720x660 вместо 1080x990 (~2 МБ вместо ~4.3 МБ) и вдвое дешевле по
  // главному потоку; двукратного запаса на CSS-пиксель для блика достаточно.
  function lightMap(w, h, o, dpr) {
    const k = Math.min(2, Math.max(1, dpr || 1));
    const W = Math.max(1, Math.round(w * k)), H = Math.max(1, Math.round(h * k));
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const x = c.getContext('2d', { willReadFrequently: true });
    const img = x.createImageData(W, H), p = img.data;
    const P = profileFor(w);
    const sx = w / P.vw, sy = h / P.vh, avg = (sx + sy) / 2;
    const edge = 9 * Math.max(1, o.scale || 1);   // дальше света нет (EDGE в paint.js)
    for (let j = 0; j < H; j++) {
      const uy = ((j + 0.5) * h) / H / sy;
      for (let i = 0; i < W; i++) {
        const ux = ((i + 0.5) * w) / W / sx;
        // Снаружи приблизительное поле по модулю не больше точного расстояния,
        // поэтому дальше -1.5 px от кромки считать точное поле не нужно.
        const g = approxAt(ux, uy, P);
        if (g < -1.5 || g > edge) continue;
        exactAt(ux, uy, P);
        const d = E.d * avg;
        if (d < -0.75 || d > edge) continue;
        const white = lightAt(d, E.nx, E.ny, o), black = shadeAt(d, o);
        const a = white + black * (1 - white), v = a > 1e-4 ? Math.round((255 * white) / a) : 255;
        const idx = (j * W + i) * 4;
        p[idx] = p[idx + 1] = p[idx + 2] = v;
        p[idx + 3] = Math.round(a * 255);
      }
    }
    x.putImageData(img, 0, 0);
    return c.toDataURL();
  }

  function init() {
    if (!host.isConnected || ctrl) return;
    // prefers-reduced-transparency: прозрачный слой не нужен, плашка остаётся
    // сплошной заливкой (CSS), карты не считаем и библиотеку не загружаем.
    if (reduceTransparency.matches) return;
    const lib = window.LiquidGlass;
    if (!lib || typeof lib.glass !== 'function') {
      ensureLib((ok) => { if (ok) init(); });
      return;
    }

    // Прячем хост на время конструктора: иначе библиотека успеет посчитать
    // свою прямоугольную карту boxBend, которую мы тут же заменим контурной.
    host.style.display = 'none';
    const engine = lib.config.engine;
    lib.config.engine = 'copy';
    try {
      ctrl = lib.glass(host, { type: 'panel', source: bgSource });
    } catch (err) {
      ctrl = null;
    }
    lib.config.engine = engine;
    host.style.display = '';
    if (!ctrl || ctrl.dead || !ctrl.light || ctrl.way !== 'copy') {
      ctrl = null;
      return;
    }

    // Своя карта преломления по контуру плашки вместо прямоугольной boxBend.
    // dpr приходит в this.glass третьим элементом (Pane.bend кладёт [b, o, dpr]).
    ctrl.grind = function (lens) {
      const [b, o, dpr] = this.glass;
      this.pad = 0;
      this.near = 1;
      lens.set(bendMap(b.w, b.h, o, dpr), b.w, b.h, {
        turn: null,
        pad: 0,
        blur: this.way === 'copy' ? o.blur : null,
        melt: 0.4,
      });
    };

    // Свой свет по контуру вместо рамки-прямоугольника boxLight:
    // одна карта на весь прямоугольник плашки, обрезается тем же clip-path.
    ctrl.shine = function (b, o, dpr) {
      const url = lightMap(b.w, b.h, o, dpr);
      const st = this.light.style;
      st.inset = '0px';
      st.borderWidth = '0px';
      st.borderImage = 'none';
      st.background = `url(${url}) 0 0 / 100% 100% no-repeat`;
    };

    // Первый refresh прошёл с нулевым размером (хост был скрыт); собираем стекло
    // под контур и показываем слой с мягким проявлением (CSS-переход opacity).
    ctrl.refresh(true);
    host.classList.add('is-ready');
    watchCopy();
  }

  // Копия фона внутри .lg-bent это «фотография» под SVG-фильтром. Дрейф
  // оригиналов ведёт js/bg-spots.js inline-трансформом; transform пятен копии
  // переписываем из оригиналов через JS: не чаще 30 раз в секунду и только
  // пока плашка в окне. Движение под стеклом остаётся синхронным фону, вне
  // экрана работа не тратится.
  const COPY_FRAME_MS = 1000 / 30 - 1;
  let copyRaf = 0;
  let copyLast = 0;
  let copyVisible = true;      // плашка пересекает окно (IntersectionObserver)
  let copySrc = null;
  let copyDst = null;

  // Телефоны (грубый указатель): цикл синхронизации копии не запускаем.
  // Переписывание transform пятен копии каждый кадр меняет содержимое
  // фильтрованного слоя .lg-bent, и браузер заново растеризует его целиком
  // 30 раз в секунду. На Android это вытесняло плитки героя и фона (пропадали
  // стекло, заголовок, подписи, логотип). На телефоне копия статична: один
  // кадр при сборке, при смене палитры/стиля, ресайзе и при возврате плашки в
  // окно. Дрейф самих пятен фона идёт как прежде.
  const coarsePointer = window.matchMedia
    ? window.matchMedia('(any-pointer: coarse)')
    : { matches: false };

  // Телефоны: линзы круглых кнопок и CTA (.round__lens) не инициализируем.
  // Живой backdrop-filter этих пяти линз был последней нагрузкой на
  // композитор: при нехватке его памяти вытеснялись плитки героя, шапки и
  // фона. Снимаем атрибут data-glass до загрузки библиотеки (она ищет хосты
  // по нему), а цвет линзы на телефоне задаёт статическая заливка в
  // css/styles.css. На десктопе линзы работают как прежде.
  if (coarsePointer.matches) {
    const lensHosts = document.querySelectorAll('.round__lens[data-glass]');
    for (const el of lensHosts) el.removeAttribute('data-glass');
  }

  function bindCopy() {
    const bent = host.querySelector('.lg-bent');
    if (!bent || !bgSource) return false;
    copySrc = bgSource.querySelectorAll('.bg-blobs__spot');
    copyDst = bent.querySelectorAll('.bg-blobs__spot');
    if (!copyDst.length) return false;
    for (let i = 0; i < copyDst.length; i++) {
      // Собственной анимации у копии нет: transform её пятен переписывает paintCopy.
      copyDst[i].style.setProperty('animation', 'none', 'important');
    }
    return true;
  }

  function paintCopy() {
    if (!copySrc || !copyDst) return;
    for (let i = 0; i < copyDst.length && i < copySrc.length; i++) {
      const t = getComputedStyle(copySrc[i]).transform;
      copyDst[i].style.transform = t && t !== 'none' ? t : '';
    }
  }

  function copyTick(now) {
    copyRaf = 0;
    if (document.hidden || !copyVisible || !host.isConnected) return;
    if (coarsePointer.matches) { paintCopy(); return; }
    if (!reduceMotion.matches && now - copyLast < COPY_FRAME_MS) {
      copyRaf = requestAnimationFrame(copyTick);
      return;
    }
    copyLast = now;
    paintCopy();
    if (!reduceMotion.matches) copyRaf = requestAnimationFrame(copyTick);
  }

  function startCopy() {
    // При reduce-motion пятна фона стоят: достаточно одного кадра.
    // На телефоне тоже: один кадр без цикла (см. coarsePointer выше).
    if (reduceMotion.matches || coarsePointer.matches) { paintCopy(); return; }
    if (copyRaf || document.hidden || !copyVisible || !host.isConnected) return;
    copyLast = 0;
    copyRaf = requestAnimationFrame(copyTick);
  }

  function syncCopy() {
    if (!host.isConnected) return;
    if (!bindCopy()) return;
    if (copyVisible) {
      paintCopy();
      startCopy();
    }
  }

  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      for (const e of entries) {
        copyVisible = e.isIntersecting;
        if (copyVisible) syncCopy();
      }
    }, { rootMargin: '64px' }).observe(host);
  }

  if (reduceMotion.addEventListener) {
    reduceMotion.addEventListener('change', () => {
      if (reduceMotion.matches) paintCopy();
      else startCopy();
    });
  }

  function watchCopy() {
    const view = host.querySelector('.lg-view');
    if (!view) return;
    let raf = 0;
    const soon = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => { raf = 0; syncCopy(); });
    };
    // Новый или заменённый .lg-bent / его содержимое (Mirror.copy()).
    new MutationObserver(soon).observe(view, { childList: true, subtree: true });
    // a'Nova Lab меняет data-style/data-palette на <html>; библиотека следит
    // только за data-theme/class/style, поэтому пересобираем копию сами.
    new MutationObserver(() => {
      requestAnimationFrame(() => {
        if (!ctrl || ctrl.dead) return;
        if (ctrl.mirror) ctrl.mirror.o.copy = null;
        ctrl.refresh();
        if (ctrl.mirror) { ctrl.mirror.o.copy = null; ctrl.mirror.copy(); }
        soon();
      });
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-style', 'data-palette'] });
    soon();
  }

  // Ленивая загрузка библиотеки Liquid Glass: 202 КБ JS не нужны до того, как
  // главный поток освободится после load; при reduced-transparency не грузим
  // вовсе. После выполнения скрипт сам инициализирует линзы [data-glass].
  let libState = 0;            // 0 — не запрашивали, 1 — грузится, 2 — загружен или ошибка
  const libWaiters = [];
  function ensureLib(cb) {
    if (window.LiquidGlass) { cb(true); return; }
    if (libState === 2) { cb(false); return; }
    libWaiters.push(cb);
    if (libState === 1) return;
    libState = 1;
    const s = document.createElement('script');
    s.src = 'js/liquid-glass.min.js';
    s.async = true;
    s.onload = () => {
      libState = 2;
      const w = libWaiters.splice(0);
      for (const f of w) f(!!window.LiquidGlass);
    };
    s.onerror = () => {
      libState = 2;
      const w = libWaiters.splice(0);
      for (const f of w) f(false);
    };
    document.head.appendChild(s);
  }

  // Стекло собирается после загрузки, когда главный поток свободен: расчёт карт
  // не задерживает первую отрисовку. До этого плашка уже видна (SVG-заливка).
  function schedule() {
    const idle = window.requestIdleCallback || ((fn) => setTimeout(fn, 80));
    idle(init, { timeout: 900 });
  }

  if (reduceTransparency.addEventListener) {
    reduceTransparency.addEventListener('change', () => {
      if (reduceTransparency.matches) {
        if (ctrl) {
          const lib = window.LiquidGlass;
          if (lib && typeof lib.glass.remove === 'function') lib.glass.remove(host);
          host.innerHTML = '';
          host.classList.remove('is-ready');
          ctrl = null;
        }
      } else {
        schedule();
      }
    });
  }

  if (document.readyState === 'complete') schedule();
  else window.addEventListener('load', schedule, { once: true });
})();
