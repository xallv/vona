// Rust Preview only. Keep the React player mounted while rearranging its panels.
(() => {
  const $ = (s, root = document) => root.querySelector(s);
  const html = document.documentElement;
  const key = "vona.layout.1";
  const fresh = () => ({
    columns: ["nav", "article", "aside"],
    dock: [".current", ".transport", ".tools"],
    left: false,
    solo: false,
    centered: false,
    top: false,
    free: {},
  });
  function read() {
    try {
      const v = JSON.parse(localStorage.getItem(key));
      const d = fresh();
      if (
        v &&
        ["columns", "dock"].every(
          (k) =>
            Array.isArray(v[k]) &&
            v[k].length === 3 &&
            d[k].every((x) => v[k].includes(x)),
        ) &&
        v.free
      )
        return v;
    } catch {}
    return fresh();
  }
  let prefs = read(),
    before = null,
    drag = null,
    scene = "",
    selected = null;
  const names = {
    nav: "Плейлисты",
    article: "Треки",
    aside: "Сейчас играет",
    footer: "Плеер",
    ".current": "Трек",
    ".transport": "Управление",
    ".tools": "Инструменты",
    ".focusDeck": "Плеер",
    ".words": "Текст",
    ".bigArt": "Обложка",
    ".deckInfo": "Управление",
  };
  const icon = (path) =>
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    path +
    "</svg>";
  const grid = icon(
    '<rect x="3" y="3" width="18" height="18" rx="4"/><path d="M10 3v18m0-10h11"/>',
  );
  const drop = icon(
    '<path d="M12 2c-2 4-7 8-7 12a7 7 0 0 0 14 0c0-4-5-8-7-12Z"/><path d="M8.5 14a3 3 0 0 0 2 3"/>',
  );
  const grip = icon(
    '<path d="M9 6h.01M9 12h.01M9 18h.01M15 6h.01M15 12h.01M15 18h.01" stroke-width="3"/>',
  );
  function button(label, content, fn, cls = "") {
    const b = document.createElement("button");
    b.type = "button";
    b.title = label;
    b.setAttribute("aria-label", label);
    b.className = cls;
    b.innerHTML = content;
    b.onclick = fn;
    return b;
  }
  // Bend only the backdrop around the rounded edge. Text stays in the foreground.
  const lenses = new Map();
  const resizeLens = new ResizeObserver((entries) => {
    for (const {target: panel} of entries) {
      const svg = lenses.get(panel);
      if (!svg || !panel.offsetWidth || !panel.offsetHeight) continue;
      const canvas = document.createElement("canvas");
      const w = canvas.width = Math.ceil(panel.offsetWidth / 2);
      const h = canvas.height = Math.ceil(panel.offsetHeight / 2);
      const ctx = canvas.getContext("2d");
      const pixels = ctx.createImageData(w, h);
      const radius = Math.min(11, w / 2, h / 2);
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const dx = x + .5 - w / 2, dy = y + .5 - h / 2;
          const nx = Math.max(0, Math.abs(dx) - w / 2 + radius);
          const ny = Math.max(0, Math.abs(dy) - h / 2 + radius);
          const distance = Math.sqrt(nx * nx + ny * ny);
          const bend = distance ? 126 * (distance / radius) ** 3 / distance : 0;
          const i = (y * w + x) * 4;
          pixels.data[i] = 128 - Math.sign(dx) * nx * bend;
          pixels.data[i + 1] = 128 - Math.sign(dy) * ny * bend;
          pixels.data[i + 3] = 255;
        }
      }
      ctx.putImageData(pixels, 0, 0);
      $("feImage", svg).setAttribute("href", canvas.toDataURL());
    }
  });
  let lensId = 0;
  function updateLenses() {
    const enabled = html.classList.contains("liquid") && !before;
    for (const [panel, svg] of lenses) {
      if (enabled && panel.isConnected) continue;
      resizeLens.unobserve(panel);
      panel.style.removeProperty("--lens");
      svg.remove();
      lenses.delete(panel);
    }
    if (!enabled) return;
    for (const panel of document.querySelectorAll(".app :is(nav, footer, aside, .focus .controls)")) {
      if (lenses.has(panel)) continue;
      const id = "lens" + ++lensId;
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.style.cssText = "position:absolute;width:0;height:0;pointer-events:none";
      svg.innerHTML = `<filter id="${id}" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feImage width="100%" height="100%" preserveAspectRatio="none" result="rim"/>
        <feDisplacementMap in="SourceGraphic" in2="rim" scale="30" xChannelSelector="R" yChannelSelector="G"/>
      </filter>`;
      document.body.append(svg);
      panel.style.setProperty("--lens", "url(#" + id + ")");
      lenses.set(panel, svg);
      resizeLens.observe(panel);
    }
  }
  function glass(on) {
    html.classList.toggle("liquid", on);
    updateLenses();
    document
      .querySelectorAll(".materialSwitch")
      .forEach((b) => b.setAttribute("aria-checked", String(on)));
  }
  glass(localStorage.vonaGlass === "on");
  function toggle() {
    const on = !html.classList.contains("liquid");
    glass(on);
    localStorage.vonaGlass = on ? "on" : "off";
  }
  function controls() {
    const settings = $(".appearance");
    const rpc = $(".appearance .discordRow");
    if (rpc)
      rpc.dataset.state =
        localStorage.discordEnabled === "off" ? "Выкл" : "Вкл";
    if (settings && !$(".materialSwitch", settings)) {
      const b = button(
        "HyperGlass",
        drop + "HyperGlass<i></i>",
        toggle,
        "glassSwitch materialSwitch",
      );
      b.setAttribute("role", "switch");
      b.setAttribute("aria-checked", String(html.classList.contains("liquid")));
      $("h2", settings).after(b);
      if ($(".layout"))
        b.after(
          button(
            "Настроить расположение",
            grid + "Расположение панелей",
            () => {
              $("dialog .close").click();
              requestAnimationFrame(start);
            },
            "layoutSettings",
          ),
        );
    }
    for (const parent of [$(".app>header .actions"), $(".focus")]) {
      if (!parent || $(".arrangeBtn", parent)) continue;
      const b = button(
        "Настроить расположение (Ctrl+E)",
        grid,
        start,
        "icon arrangeBtn",
      );
      if (parent.matches(".focus")) parent.append(b);
      else parent.prepend(b);
    }
  }
  const screen = () =>
    $(".focus")
      ? $(".focus.withLyrics .words")
        ? "lyrics"
        : "solo"
      : "library";
  const footprint = () =>
    screen() === "library"
      ? "library" +
        ($("footer") ? "-playing" : "") +
        ($("aside") && $("aside").offsetWidth ? "-side" : "")
      : screen();
  const widths = {
    nav: "var(--side)",
    article: "minmax(0,1fr)",
    aside: "var(--aside)",
  };
  function gridLayout() {
    const layout = $(".layout"),
      dock = $("footer");
    if (layout) {
      const parts = prefs.columns.filter(
        (s) => $(s, layout)?.offsetWidth || s === "article",
      );
      const cols = parts.map((s) => widths[s]).join(" ");
      layout.style.gridTemplateColumns =
        innerWidth > 660 || $(".app.video") ? cols : "";
      prefs.columns.forEach((s, i) => {
        const el = $(s, layout);
        if (el) el.style.order = i;
      });
    }
    html.classList.toggle("dockTop", prefs.top);
    if (dock) {
      dock.style.gridTemplateColumns =
        innerWidth > 660
          ? prefs.dock
              .map((s) =>
                s === ".transport" ? "minmax(310px,38%)" : "minmax(0,1fr)",
              )
              .join(" ")
          : "";
      prefs.dock.forEach(
        (s, i) => ($(s, dock).style.order = innerWidth > 660 ? i : ""),
      );
    }
    const focus = $(".focus");
    if (focus) {
      focus.classList.toggle("lyricsLeft", prefs.left);
      focus.classList.toggle(
        "centeredDeck",
        !!prefs.centered && !focus.matches(".withLyrics") && !freeMode(),
      );
      focus.classList.toggle(
        "artLast",
        !focus.matches(".withLyrics") && prefs.solo,
      );
    }
  }
  const rect = (e) => e.getBoundingClientRect();
  const visible = (e) => e && e.offsetWidth > 0 && e.offsetHeight > 0;
  const clamp = (n, lo, hi) => Math.max(lo, Math.min(n, hi));
  const freeMode = () => !!prefs.free[footprint()];
  const panels = () =>
    screen() === "library"
      ? ["nav", "article", "aside", "footer"]
      : [".bigArt", ".deckInfo", ".words"];
  const area = () => ({
    x: 9,
    y: screen() === "library" ? $(".app>header").offsetHeight : 55,
    w: innerWidth - 18,
    h:
      innerHeight -
      (screen() === "library" ? $(".app>header").offsetHeight : 55) -
      9,
  });
  const normal = (r, a) => [
    (r.x - a.x) / a.w,
    (r.y - a.y) / a.h,
    r.width / a.w,
    r.height / a.h,
  ];
  function limit(s, r, a) {
    const [mw, mh] = {
      nav: [68, 100],
      article: [285, 235],
      aside: [225, 235],
      footer: [Math.min(730, a.w), 85],
      ".words": [190, 135],
      ".bigArt": [140, 140],
      ".deckInfo": [245, 195],
    }[s];
    let w = clamp(r.width, Math.min(mw, a.w), a.w),
      h = clamp(r.height, Math.min(mh, a.h), a.h);
    if (s === ".bigArt") w = h = Math.min(w, a.h);
    if (s === "footer") h = $("footer").offsetHeight;
    if (s === ".deckInfo") h = Math.min($(s).offsetHeight, a.h);
    return {
      x: clamp(r.x, a.x, a.x + a.w - w),
      y: clamp(r.y, a.y, a.y + a.h - h),
      width: w,
      height: h,
    };
  }
  function place(s, el, box, z) {
    el.classList.add("detached");
    for (const [k, v] of Object.entries({
      x: box.x,
      y: box.y,
      w: box.width,
      h: box.height,
    }))
      el.style.setProperty("--p" + k, v + "px");
    el.style.setProperty("--pz", z);
  }
  function normalFlow() {
    for (const el of document.querySelectorAll(".detached"))
      el.classList.remove("detached");
    html.classList.remove("freeLayout");
  }
  function apply() {
    normalFlow();
    gridLayout();
    const boxes = prefs.free[footprint()];
    if (!boxes) return;
    const a = area();
    html.classList.add("freeLayout");
    for (const s of panels()) {
      const el = $(s),
        box = boxes[s];
      if (!el || !box) continue;
      const [x, y, w, h, z] = box;
      place(
        s,
        el,
        limit(
          s,
          {
            x: a.x + x * a.w,
            y: a.y + y * a.h,
            width: w * a.w,
            height: h * a.h,
          },
          a,
        ),
        z,
      );
    }
  }
  function setMode(free) {
    if (free === freeMode()) return;
    if (free) {
      const boxes = {},
        a = area();
      panels().forEach((s, i) => {
        if (visible($(s))) boxes[s] = [...normal(rect($(s)), a), i + 1];
      });
      prefs.free[footprint()] = boxes;
    } else delete prefs.free[footprint()];
    refresh();
  }
  const editor = document.createElement("div");
  editor.id = "layoutEditor";
  editor.hidden = true;
  const bar = document.createElement("div");
  bar.className = "editBar";
  const handles = document.createElement("div");
  const gridBtn = button("По сетке", "По сетке", () => {
    if (scene === "solo") prefs.centered = false;
    if (freeMode()) setMode(false);
    else refresh();
  });
  const centerBtn = button("По центру", "По центру", () => {
    delete prefs.free.solo;
    prefs.centered = true;
    prefs.solo = false;
    refresh();
  });
  const freeBtn = button("Свободно", "Свободно", () => setMode(true));
  const undo = icon('<path d="M3 11a9 9 0 1 1 2.5 7M3 4v7h7"/>');
  const cancel = button("Отмена (Esc)", "Отмена", () => end(false));
  bar.append(
    gridBtn,
    centerBtn,
    freeBtn,
    button(
      "Сбросить расположение",
      undo,
      () => {
        prefs = fresh();
        refresh();
      },
      "resetLayout",
    ),
    cancel,
    button("Готово", "Готово", () => end(true), "finishLayout"),
  );
  editor.append(handles, bar);
  document.body.append(editor);
  function start() {
    if (before || !$(".layout") || $("dialog[open]")) return;
    scene = screen();
    before = structuredClone(prefs);
    updateLenses();
    html.classList.add("arranging");
    editor.hidden = false;
    refresh();
    gridBtn.focus();
  }
  function end(save) {
    if (!before) return;
    if (!save) prefs = before;
    else localStorage.setItem(key, JSON.stringify(prefs));
    drag = null;
    before = null;
    selected = null;
    editor.hidden = true;
    html.classList.remove("arranging");
    handles.replaceChildren();
    apply();
    updateLenses();
  }
  function position(el, r) {
    Object.assign(el.style, {
      left: r.x + "px",
      top: r.y + "px",
      width: r.width + "px",
      height: r.height + "px",
    });
  }
  function items() {
    if (freeMode()) return panels().map((s) => [s, "free"]);
    if (scene === "library")
      return [
        ...prefs.columns.map((s) => [s, "columns"]),
        ...prefs.dock.map((s) => [s, "dock"]),
      ];
    if (scene === "lyrics")
      return [
        [".focusDeck", "focus"],
        [".words", "focus"],
      ];
    return [
      [".bigArt", "solo"],
      [".deckInfo", "solo"],
    ];
  }
  const boxes = () => [...handles.querySelectorAll(".moveBox")];
  function refresh() {
    if (!before) return;
    drag = null;
    selected = null;
    apply();
    const centered = scene === "solo" && prefs.centered && !freeMode();
    centerBtn.hidden = scene !== "solo";
    centerBtn.setAttribute("aria-pressed", String(!!centered));
    gridBtn.setAttribute("aria-pressed", String(!freeMode() && !centered));
    freeBtn.setAttribute("aria-pressed", String(freeMode()));
    handles.replaceChildren();
    for (const [s, group] of items()) {
      const el = group === "dock" ? $("footer " + s) : $(s);
      if (!visible(el)) continue;
      const b = button(
        "Переместить · " + names[s],
        "<span>" + grip + names[s] + "</span>",
        null,
        "moveBox",
      );
      b.dataset.part = s;
      b.dataset.group = group;
      b.ref = el;
      if (freeMode()) {
        b.style.zIndex = el.style.getPropertyValue("--pz");
        if (s !== "footer")
          b.insertAdjacentHTML(
            "beforeend",
            '<i class="resizeGrip" title="Изменить размер"></i>',
          );
      }
      position(b, rect(el));
      handles.append(b);
      b.onpointerdown = (e) => begin(e, b);
      b.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          select(b);
        }
      };
    }
    $(".pinPlayer", bar)?.remove();
    if (scene === "library" && $("footer") && !freeMode()) {
      const b = button(
        "Переместить плеер",
        prefs.top ? "Плеер вниз" : "Плеер наверх",
        () => {
          prefs.top = !prefs.top;
          refresh();
        },
        "pinPlayer",
      );
      bar.insertBefore(b, cancel);
    }
  }

  function swap(a, b) {
    const g = a.dataset.group;
    if (g !== b.dataset.group || a === b || g === "free") return;
    if (g === "focus") prefs.left = !prefs.left;
    else if (g === "solo") prefs.solo = !prefs.solo;
    else {
      const order = prefs[g],
        i = order.indexOf(a.dataset.part),
        j = order.indexOf(b.dataset.part);
      [order[i], order[j]] = [order[j], order[i]];
      // Keep playlists on the chosen edge when the now-playing panel opens.
      if (g === "columns" && !visible($("aside"))) {
        prefs.columns =
          order.indexOf("nav") > order.indexOf("article")
            ? ["article", "aside", "nav"]
            : ["nav", "article", "aside"];
      }
    }
    const previous = boxes().map((b) => [b.ref, rect(b.ref)]);
    refresh();
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      for (const [el, r] of previous) {
        const now = rect(el);
        el.animate(
          [
            { translate: r.x - now.x + "px " + (r.y - now.y) + "px" },
            { translate: "0 0" },
          ],
          { duration: 280, easing: "cubic-bezier(.2,.8,.2,1)" },
        );
      }
    }
  }
  function select(b) {
    if (freeMode()) return;
    if (
      selected &&
      selected !== b &&
      selected.dataset.group === b.dataset.group
    ) {
      swap(selected, b);
      return;
    }
    selected = selected === b ? null : b;
    for (const node of boxes())
      node.classList.toggle("destination", node === selected);
  }
  function begin(e, b) {
    if (e.button !== 0 || drag) return;
    e.preventDefault();
    b.setPointerCapture(e.pointerId);
    drag = {
      b,
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      r: rect(b.ref),
      resize: e.target.matches(".resizeGrip"),
    };
  }
  editor.addEventListener("pointermove", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const { b, x, y, r, resize } = drag,
      dx = e.clientX - x,
      dy = e.clientY - y;
    if (!drag.moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    drag.moved = true;
    b.classList.add("moving");
    if (freeMode()) {
      const a = area(),
        s = b.dataset.part;
      const box = limit(
        s,
        {
          x: r.x + (resize ? 0 : dx),
          y: r.y + (resize ? 0 : dy),
          width: r.width + (resize ? dx : 0),
          height: r.height + (resize ? dy : 0),
        },
        a,
      );
      const positions = prefs.free[footprint()];
      if (!drag.z) {
        const rest = boxes()
          .filter((node) => node !== b)
          .sort(
            (a, b) =>
              positions[a.dataset.part][4] - positions[b.dataset.part][4],
          );
        rest.forEach((node, i) => {
          positions[node.dataset.part][4] = i + 1;
          node.ref.style.setProperty("--pz", i + 1);
          node.style.zIndex = i + 1;
        });
        drag.z = rest.length + 1;
      }
      const z = drag.z;
      positions[s] = [...normal(box, a), z];
      place(s, b.ref, box, z);
      position(b, box);
      b.style.zIndex = z;
      return;
    }
    $("span", b).style.translate = dx + "px " + dy + "px";
    drag.dest = null;
    for (const target of boxes()) {
      const box = rect(target);
      const over =
        b !== target &&
        b.dataset.group === target.dataset.group &&
        e.clientX >= box.left - 4 &&
        e.clientX <= box.right + 4 &&
        e.clientY >= box.top - 4 &&
        e.clientY <= box.bottom + 4;
      target.classList.toggle("destination", over);
      if (over) drag.dest = target;
    }
    if (b.dataset.group === "dock" && !drag.dest) {
      const flip = prefs.top
        ? e.clientY > innerHeight * 0.66
        : e.clientY < innerHeight * 0.33;
      drag.flip = flip;
      $(".pinPlayer", bar)?.classList.toggle("destination", flip);
    } else drag.flip = false;
  });
  editor.addEventListener("pointerup", (e) => {
    if (!drag || drag.id !== e.pointerId) return;
    const { b, moved, dest, flip } = drag;
    drag = null;
    if (!moved) return select(b);
    if (dest) return swap(b, dest);
    if (flip) prefs.top = !prefs.top;
    refresh();
  });
  editor.addEventListener("pointercancel", refresh);
  editor.addEventListener("keydown", (e) => e.stopPropagation());
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.ctrlKey && e.code === "KeyE" && !$("dialog[open]")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (before) end(true);
        else start();
      } else if (before) {
        if (e.key === "Escape") {
          e.stopImmediatePropagation();
          return end(false);
        }
        if (editor.contains(e.target)) return;
        e.stopPropagation();
        if (e.key === "Enter" && e.target === document.body) end(true);
        if (e.code === "Space") e.preventDefault();
      }
    },
    true,
  );
  // Only watch structural changes. Playback ticks and virtualized song rows don't run layout.
  const watcher = new MutationObserver(sync);
  function sync() {
    watcher.disconnect();
    controls();
    updateLenses();
    if (before && screen() !== scene) end(false);
    if (before) refresh();
    else apply();
    for (const selector of ["#root", ".app", ".layout", ".focus", ".inside"]) {
      const el = $(selector);
      if (el) watcher.observe(el, { childList: true });
    }
  }
  window.addEventListener("resize", () => {
    if (before) refresh();
    else apply();
  });
  sync();
  let active = null,
    frame = 0,
    x = 0,
    y = 0;
  document.addEventListener(
    "pointermove",
    (e) => {
      if (
        !html.classList.contains("liquid") ||
        before ||
        matchMedia("(prefers-reduced-motion: reduce)").matches
      )
        return;
      const target = e.target.closest(
        "nav,footer,.search,.add,.focus .controls,.lyricToggle,.collapse,.arrangeBtn,.desc .actions",
      );
      if (target !== active) {
        active?.style.removeProperty("--shine");
        active = target;
      }
      if (!active) return;
      x = e.clientX;
      y = e.clientY;
      if (!frame)
        frame = requestAnimationFrame(() => {
          frame = 0;
          if (!active) return;
          const r = rect(active);
          active.style.setProperty(
            "--shine",
            x - r.left + "px " + (y - r.top) + "px",
          );
        });
    },
    { passive: true },
  );
})();
