/* ============================================================
   ImagiEndo · EDITOR DE VETORIZAÇÃO RADIOGRÁFICA (modo autoria)
   Tudo roda no navegador. A radiografia original nunca é alterada:
   os desenhos ficam num projeto vetorial separado (coordenadas em
   pixels da imagem). Nada é enviado a servidores.
   ============================================================ */
(function () {
  const VC = window.VC, $ = id => document.getElementById(id);
  const stage = $("stage"), palco = $("palco");
  const COARSE = matchMedia("(pointer:coarse)").matches;
  let P = null, view = { x: 0, y: 0, k: 1 }, tool = "select", sel = null, ativa = null;
  let undo = [], redo = [], dirty = false, draft = null, drag = null, gest = null, espaco = false, pend = false;
  let rotulos = true, vp, imgEl, gObjs, gUi, lastT = 0, lastS = [0, 0], lastNode = { t: 0, h: "" }, cacheData = null, catalogo = null, pubs = {};
  const ptrs = new Map();

  /* ---------- utilidades ---------- */
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
      else if (k === "value") e.value = v; else if (v === true) e.setAttribute(k, ""); else if (v !== false && v != null) e.setAttribute(k, v);
    });
    kids.flat(Infinity).forEach(k => { if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k)); });
    return e;
  }
  const slug = s => (s || "radiografia").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "radiografia";
  function toast(t) { const e = h("div", { class: "toast", role: "status" }, t); document.body.append(e); setTimeout(() => e.remove(), 2600); }
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const cam = id => P.camadas.find(c => c.id === id);
  const obj = id => P.objetos.find(o => o.id === id);

  /* ---------- armazenamento local (IndexedDB) ---------- */
  const DB = {
    abre() { return new Promise((res, rej) => { const r = indexedDB.open("imagiendo-vetor", 1); r.onupgradeneeded = () => r.result.createObjectStore("projetos", { keyPath: "id" }); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); },
    async op(modo, fn) { const db = await this.abre(); return new Promise((res, rej) => { const t = db.transaction("projetos", modo), q = fn(t.objectStore("projetos")); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); }); },
    put(p) { return this.op("readwrite", s => s.put(p)); }, get(id) { return this.op("readonly", s => s.get(id)); },
    todos() { return this.op("readonly", s => s.getAll()); }, del(id) { return this.op("readwrite", s => s.delete(id)); }
  };

  /* ---------- histórico ---------- */
  const estado = () => JSON.stringify({ c: P.camadas, o: P.objetos });
  function snap() { undo.push(estado()); if (undo.length > 120) undo.shift(); redo = []; dirty = true; botoes(); }
  function restaura(s) { const d = JSON.parse(s); P.camadas = d.c; P.objetos = d.o; if (!obj(sel)) sel = null; if (!cam(ativa)) ativa = P.camadas[0].id; dirty = true; painelTudo(); render(); botoes(); }
  function desfazer() { if (draft && draft.pts && draft.pts.length) { draft.pts.pop(); if (!draft.pts.length) draft = null; render(); return; } if (!P || !undo.length) return; redo.push(estado()); restaura(undo.pop()); }
  function refazer() { if (!P || !redo.length) return; undo.push(estado()); restaura(redo.pop()); }
  function botoes() { $("bUndo").disabled = !undo.length; $("bRedo").disabled = !redo.length; $("bUndo").style.opacity = undo.length ? 1 : .4; $("bRedo").style.opacity = redo.length ? 1 : .4; }

  /* ---------- ferramentas ---------- */
  const IC = {
    select: '<path d="M5 3l14 8-6 2-3 6z"/>', mao: '<path d="M8 12V6a1.5 1.5 0 013 0v5m0-6a1.5 1.5 0 013 0v6m0-5a1.5 1.5 0 013 0v8a6 6 0 01-6 6h-1a6 6 0 01-5-3l-3-5a1.5 1.5 0 012-2l2 2"/>',
    livre: '<path d="M3 17c3-8 5 2 8-4s4-6 6-2 2 6 4 1"/>', linha: '<path d="M4 18l5-9 5 6 6-10"/><circle cx="4" cy="18" r="1.4"/><circle cx="9" cy="9" r="1.4"/><circle cx="14" cy="15" r="1.4"/><circle cx="20" cy="5" r="1.4"/>',
    curva: '<path d="M3 18C7 4 12 4 13 12s5 6 8-6"/>', poligono: '<path d="M12 3l8 6-3 11H7L4 9z"/>', elipse: '<ellipse cx="12" cy="12" rx="9" ry="6"/>',
    retangulo: '<rect x="4" y="6" width="16" height="12" rx="1"/>', ponto: '<circle cx="12" cy="12" r="3"/><path d="M12 3v4M12 17v4M3 12h4M17 12h4"/>',
    seta: '<path d="M4 20L19 5M19 5h-7M19 5v7"/>', texto: '<path d="M5 6V4h14v2M12 4v16M9 20h6"/>'
  };
  const FERR = [["select", "Selecionar / mover (V)", "v"], ["mao", "Mover a imagem (H)", "h"], ["livre", "Desenho livre (L)", "l", 1], ["linha", "Linha com vértices (N)", "n"], ["curva", "Curva suave (C)", "c"], ["poligono", "Polígono (P)", "p"], ["elipse", "Círculo / elipse (E)", "e"], ["retangulo", "Retângulo (R)", "r"], ["ponto", "Ponto anatômico (O)", "o"], ["seta", "Seta (A)", "a"], ["texto", "Texto / legenda (T)", "t"]];
  const DICAS = {
    select: "Clique num desenho para selecioná-lo; arraste para mover; use as alças para redimensionar ou editar os vértices (duplo clique num vértice o remove; arraste um ponto intermediário para criar vértice). Arraste o fundo para deslocar a imagem.",
    mao: "Arraste para deslocar a imagem. Roda do mouse ou gesto de pinça: zoom.", livre: "Mantenha pressionado e desenhe o contorno; ao soltar ele é suavizado. Terminar perto do início fecha a forma.",
    linha: "Clique para marcar vértices; duplo clique, Enter ou “Concluir” finaliza.", curva: "Clique para marcar pontos; a curva passa suavemente por eles. Duplo clique, Enter ou “Concluir” finaliza.",
    poligono: "Clique para marcar vértices; clique no primeiro ponto, duplo clique ou Enter para fechar.", elipse: "Arraste para definir a elipse (Shift = círculo).", retangulo: "Arraste para definir o retângulo.",
    ponto: "Clique para marcar um ponto anatômico.", seta: "Arraste do início até a ponta da seta.", texto: "Clique onde a legenda deve ficar."
  };
  const tb = $("tools");
  FERR.forEach(([id, tit, , sep]) => { const b = h("button", { class: "tool", "data-t": id, title: tit, "aria-label": tit, onclick: () => setTool(id) }); b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + IC[id] + "</svg>"; if (sep) b.setAttribute("data-sep", ""); tb.append(b); });
  function setTool(t) { tool = t; draft = null; drag = null; tb.querySelectorAll(".tool").forEach(b => b.classList.toggle("on", b.dataset.t === t)); stage.className = t === "select" ? "t-select" : t === "mao" ? "t-mao" : "t-draw"; $("dica").textContent = DICAS[t]; if (P) render(); }
  const bFin = h("button", { class: "b pri ed-fin", hidden: true, onclick: () => finalizaDraft() }, "Concluir ✓");
  const bTgl = h("button", { class: "b", id: "tglSide", onclick: () => $("lateral").classList.toggle("open") }, "Painel");
  palco.append(bFin, bTgl);

  /* ---------- vista (zoom/pan) ---------- */
  const ptTela = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const pt = e => { const [x, y] = ptTela(e); return [(x - view.x) / view.k, (y - view.y) / view.k]; };
  function aplicaView() { if (!vp) return; vp.setAttribute("transform", "translate(" + view.x + " " + view.y + ") scale(" + view.k + ")"); $("zInfo").textContent = Math.round(view.k * 100) + "%"; }
  function ajustar() { if (!P) return; const r = stage.getBoundingClientRect(), W = P.imagem.w, H = P.imagem.h, k = Math.min((r.width - 40) / W, (r.height - 40) / H); view = { k, x: (r.width - W * k) / 2, y: (r.height - H * k) / 2 }; render(); }
  function zoomEm(f, cx, cy) { const nk = clamp(view.k * f, 0.03, 30); view.x = cx - (cx - view.x) * nk / view.k; view.y = cy - (cy - view.y) * nk / view.k; view.k = nk; render(); }
  const centro = () => { const r = stage.getBoundingClientRect(); return [r.width / 2, r.height / 2]; };
  $("zMais").onclick = () => zoomEm(1.25, ...centro()); $("zMenos").onclick = () => zoomEm(0.8, ...centro()); $("zAjusta").onclick = ajustar; $("z100").onclick = () => { const [cx, cy] = centro(); zoomEm(1 / view.k, cx, cy); };
  stage.addEventListener("wheel", e => { if (!P) return; e.preventDefault(); const [x, y] = ptTela(e); zoomEm(e.deltaY < 0 ? 1.12 : 1 / 1.12, x, y); }, { passive: false });
  new ResizeObserver(() => { if (P && !userMoved) ajustar(); }).observe(palco);
  let userMoved = false;

  /* ---------- montagem do SVG ---------- */
  function montar() {
    stage.replaceChildren(); vp = VC.mk("g", {}); stage.append(vp);
    imgEl = VC.mk("image", { x: 0, y: 0, width: P.imagem.w, height: P.imagem.h, href: P.imagem.data || P.imagem.src, "pointer-events": "none" });
    vp.append(VC.mk("rect", { x: -2, y: -2, width: P.imagem.w + 4, height: P.imagem.h + 4, fill: "#000", "pointer-events": "none" }), imgEl);
    gObjs = VC.mk("g", {}); gUi = VC.mk("g", {}); vp.append(gObjs, gUi); filtro();
  }
  function filtro() { if (!imgEl) return; imgEl.style.filter = "brightness(" + $("fBril").value + "%) contrast(" + $("fCont").value + "%)" + ($("fInv").checked ? " invert(1)" : ""); }

  function render() {
    if (!P) return; aplicaView(); gObjs.replaceChildren();
    const op = { selecionado: sel, rotulos };
    P.camadas.forEach(c => { if (!c.visivel) return; const g = VC.mk("g", { "data-camada": c.id }); P.objetos.filter(o => o.camada === c.id && o.visivel !== false).forEach(o => g.append(VC.elemento(o, view.k, op))); gObjs.append(g); });
    renderUi();
  }
  function hdl(x, y, cls, id) { return VC.mk("circle", { cx: x, cy: y, r: (COARSE ? 11 : 6) / view.k, class: "hdl " + cls, "stroke-width": 1.5 / view.k, "data-h": id }); }
  function renderUi() {
    gUi.replaceChildren(); const k = view.k;
    const o = tool === "select" && sel ? obj(sel) : null;
    if (o && cam(o.camada).visivel && o.visivel !== false) {
      const b = VC.bbox(o), pad = 4 / k;
      if (o.tipo !== "ponto") gUi.append(VC.mk("rect", { x: b.x - pad, y: b.y - pad, width: b.w + 2 * pad, height: b.h + 2 * pad, fill: "none", stroke: "#b7ff00", "stroke-width": 1 / k, "stroke-dasharray": (5 / k) + " " + (4 / k), "pointer-events": "none" }));
      if (["poligono", "linha", "elipse", "retangulo"].includes(o.tipo)) [["tl", b.x, b.y], ["tr", b.x + b.w, b.y], ["bl", b.x, b.y + b.h], ["br", b.x + b.w, b.y + b.h]].forEach(([n, x, y]) => gUi.append(hdl(x, y, "", "c:" + n)));
      if (o.pts) {
        const n = o.pts.length, fim = o.tipo === "poligono" ? n : n - 1;
        for (let i = 0; i < fim; i++) { const a = o.pts[i], c = o.pts[(i + 1) % n]; gUi.append(hdl((a[0] + c[0]) / 2, (a[1] + c[1]) / 2, "mid", "m:" + i)); }
        o.pts.forEach((p, i) => gUi.append(hdl(p[0], p[1], "node", "n:" + i)));
      }
      if (o.tipo === "seta") { gUi.append(hdl(o.x1, o.y1, "node", "a1"), hdl(o.x2, o.y2, "node", "a2")); }
    }
    // rascunho
    if (draft) {
      const base = { id: "draft", camada: ativa, cor: $("corNova").value, espessura: 2, opacidade: .18 };
      let tmp = null;
      if (draft.pts) {
        const pts = draft.pts.concat(draft.cur && !draft.livre ? [draft.cur] : []);
        if (pts.length > 1) tmp = Object.assign(base, { tipo: draft.tipo === "poligono" && pts.length > 2 ? "poligono" : "linha", pts, curva: draft.tipo === "curva" || draft.livre });
        draft.pts.forEach((p, i) => gUi.append(VC.mk("circle", { cx: p[0], cy: p[1], r: 4 / k, fill: i === 0 ? "#b7ff00" : "#fff", stroke: "#080d0f", "stroke-width": 1 / k, "pointer-events": "none" })));
      } else if (draft.a) {
        const a = draft.a, b = draft.b, w = b[0] - a[0], hh = b[1] - a[1];
        if (draft.tipo === "elipse") tmp = Object.assign(base, { tipo: "elipse", cx: a[0] + w / 2, cy: a[1] + hh / 2, rx: Math.abs(w / 2), ry: Math.abs(hh / 2) });
        else if (draft.tipo === "retangulo") tmp = Object.assign(base, { tipo: "retangulo", x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(w), h: Math.abs(hh) });
        else tmp = Object.assign(base, { tipo: "seta", x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
      }
      if (tmp) { const e = VC.elemento(tmp, k, {}); e.setAttribute("pointer-events", "none"); e.style.opacity = .85; gUi.append(e); }
    }
    bFin.hidden = !(draft && draft.pts && !draft.livre && draft.pts.length >= (draft.tipo === "poligono" ? 3 : 2));
  }

  /* ---------- criação de objetos ---------- */
  function novoObj(tipo, geo) {
    const c = cam(ativa) || P.camadas[0]; c.visivel = true;
    const nome = $("nomeNovo").value.trim() || (tipo === "texto" ? geo.texto : c.nome + " " + (P.objetos.filter(o => o.camada === c.id).length + 1));
    const o = Object.assign({ id: VC.uid(), tipo, camada: c.id, nome, cor: $("corNova").value, espessura: tipo === "seta" || tipo === "linha" ? 2.5 : 2, opacidade: .18, visivel: true, explicacao: "" }, geo);
    if (tipo === "texto") o.espessura = 1;
    snap(); P.objetos.push(o); sel = o.id; $("nomeNovo").value = ""; render(); painelTudo(); return o;
  }
  function finalizaDraft() {
    if (!draft) return; const d = draft; draft = null;
    if (d.pts) {
      let pts = d.pts.filter((p, i, a) => !i || Math.hypot(p[0] - a[i - 1][0], p[1] - a[i - 1][1]) > 0.5 / view.k);
      if (d.livre) {
        pts = VC.simplificar(pts, 1.6 / view.k); const fecha = pts.length > 5 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < 14 / view.k;
        if (fecha) pts.pop(); if (pts.length >= (fecha ? 3 : 2)) novoObj(fecha ? "poligono" : "linha", { pts, curva: true });
      } else if (d.tipo === "poligono") { if (pts.length >= 3) novoObj("poligono", { pts, curva: false }); }
      else if (pts.length >= 2) novoObj("linha", { pts, curva: d.tipo === "curva" });
    } else if (d.a) {
      const a = d.a, b = d.b, tam = Math.hypot(b[0] - a[0], b[1] - a[1]) * view.k; if (tam < 6) { render(); return; }
      if (d.tipo === "elipse") novoObj("elipse", { cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2, rx: Math.abs(b[0] - a[0]) / 2, ry: Math.abs(b[1] - a[1]) / 2 });
      else if (d.tipo === "retangulo") novoObj("retangulo", { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]) });
      else novoObj("seta", { x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
    }
    render();
  }

  /* ---------- ponteiro ---------- */
  stage.addEventListener("pointerdown", e => {
    if (!P) return; try { stage.setPointerCapture(e.pointerId); } catch (_) { }
    ptrs.set(e.pointerId, [e.clientX, e.clientY]); $("menuExp").hidden = true;
    if (ptrs.size === 2) { drag = null; const [a, b] = [...ptrs.values()], r = stage.getBoundingClientRect(); gest = { d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, c0: [(a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top], v0: { ...view } }; if (draft && !draft.livre && draft.pts) { } else draft = null; return; }
    if (ptrs.size > 2 || gest) return;
    if (e.button === 1 || tool === "mao" || espaco) { iniciaPan(e); return; }
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const p = pt(e); tool === "select" ? downSel(e, p) : downDraw(e, p);
  });
  function iniciaPan(e) { drag = { tipo: "pan", sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y }; stage.classList.add("pan"); }
  function downSel(e, p) {
    const hd = e.target.closest && e.target.closest("[data-h]");
    if (hd) {
      const o = obj(sel), id = hd.dataset.h, agora = Date.now();
      if (id.startsWith("n:") && lastNode.h === id && agora - lastNode.t < 380 && o.pts.length > (o.tipo === "poligono" ? 3 : 2)) { snap(); o.pts.splice(+id.slice(2), 1); lastNode = { t: 0, h: "" }; render(); painelProps(); return; }
      lastNode = { t: agora, h: id }; let hid = id;
      drag = { tipo: "handle", h: hid, orig: VC.clone(o), bb: VC.bbox(o), snapped: false };
      if (id.startsWith("m:")) { snap(); drag.snapped = true; const i = +id.slice(2), n = o.pts.length, a = o.pts[i], c = o.pts[(i + 1) % n]; o.pts.splice(i + 1, 0, [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2]); drag.h = "n:" + (i + 1); }
      return;
    }
    const g = e.target.closest && e.target.closest("[data-id]");
    if (g) { sel = g.dataset.id; const o = obj(sel); ativa = o.camada; drag = { tipo: "move", last: p, snapped: false }; painelTudo(); render(); return; }
    if (sel) { sel = null; painelTudo(); render(); } iniciaPan(e);
  }
  function downDraw(e, p) {
    const t = tool, agora = Date.now(), s = ptTela(e);
    if (t === "ponto") return void novoObj("ponto", { x: p[0], y: p[1] });
    if (t === "texto") { pergunta("Texto da legenda", "").then(v => { if (v) novoObj("texto", { x: p[0], y: p[1], texto: v, tam: 16 }); }); return; }
    if (t === "livre") { draft = { tipo: "livre", livre: true, pts: [p] }; drag = { tipo: "livre" }; return; }
    if (["elipse", "retangulo", "seta"].includes(t)) { draft = { tipo: t, a: p, b: p }; drag = { tipo: "forma" }; return; }
    // linha / curva / polígono
    if (!draft) { draft = { tipo: t, pts: [p], cur: p }; lastT = agora; lastS = s; render(); return; }
    if (agora - lastT < 380 && Math.hypot(s[0] - lastS[0], s[1] - lastS[1]) < 12) { finalizaDraft(); return; }
    if (t === "poligono" && draft.pts.length >= 3) { const f = draft.pts[0]; if (Math.hypot((f[0] - p[0]) * view.k, (f[1] - p[1]) * view.k) < 14) { finalizaDraft(); return; } }
    draft.pts.push(p); lastT = agora; lastS = s; render();
  }
  stage.addEventListener("pointermove", e => {
    if (!P) return; if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (gest && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()], r = stage.getBoundingClientRect(), d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, c = [(a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top];
      const nk = clamp(gest.v0.k * d / gest.d0, 0.03, 30); view.k = nk; view.x = c[0] - (gest.c0[0] - gest.v0.x) * nk / gest.v0.k; view.y = c[1] - (gest.c0[1] - gest.v0.y) * nk / gest.v0.k; userMoved = true; render(); return;
    }
    const p = pt(e);
    if (!drag) { if (draft && draft.pts && !draft.livre) { draft.cur = p; renderUi(); } return; }
    const D = drag;
    if (D.tipo === "pan") { view.x = D.vx + e.clientX - D.sx; view.y = D.vy + e.clientY - D.sy; userMoved = true; aplicaView(); return; }
    if (D.tipo === "livre") { const u = draft.pts[draft.pts.length - 1]; if (Math.hypot((p[0] - u[0]) * view.k, (p[1] - u[1]) * view.k) > 2) { draft.pts.push(p); renderUi(); } return; }
    if (D.tipo === "forma") { let b = p; if (e.shiftKey && draft.tipo === "elipse") { const w = p[0] - draft.a[0], hh = p[1] - draft.a[1], m = Math.max(Math.abs(w), Math.abs(hh)); b = [draft.a[0] + Math.sign(w || 1) * m, draft.a[1] + Math.sign(hh || 1) * m]; } draft.b = b; renderUi(); return; }
    const o = obj(sel); if (!o) return;
    if (D.tipo === "move") { const dx = p[0] - D.last[0], dy = p[1] - D.last[1]; if (!D.snapped) { if (Math.hypot(dx, dy) * view.k < 2) return; snap(); D.snapped = true; } VC.mover(o, dx, dy); D.last = p; render(); return; }
    if (D.tipo === "handle") {
      if (!D.snapped) { snap(); D.snapped = true; }
      const id = D.h;
      if (id.startsWith("n:")) o.pts[+id.slice(2)] = p;
      else if (id === "a1") { o.x1 = p[0]; o.y1 = p[1]; } else if (id === "a2") { o.x2 = p[0]; o.y2 = p[1]; }
      else if (id.startsWith("c:")) {
        const c = id.slice(2), b = D.bb, cx = c[1] === "l" ? b.x : b.x + b.w, cy = c[0] === "t" ? b.y : b.y + b.h, ox = c[1] === "l" ? b.x + b.w : b.x, oy = c[0] === "t" ? b.y + b.h : b.y;
        const sx = b.w ? Math.max(0.02, (p[0] - ox) / (cx - ox)) : 1, sy = b.h ? Math.max(0.02, (p[1] - oy) / (cy - oy)) : 1, o2 = VC.clone(D.orig);
        VC.escalar(o2, sx, sy, ox, oy); Object.assign(o, o2);
      }
      render();
    }
  });
  function fimPonteiro(e) {
    ptrs.delete(e.pointerId); if (gest) { if (ptrs.size < 2) gest = null; return; }
    const D = drag; drag = null; stage.classList.remove("pan"); if (!D) return;
    if (D.tipo === "livre" || D.tipo === "forma") { finalizaDraft(); return; }
    if (D.snapped) { dirty = true; painelProps(); painelCamadas(); }
  }
  stage.addEventListener("pointerup", fimPonteiro); stage.addEventListener("pointercancel", e => { ptrs.delete(e.pointerId); gest = null; drag = null; });

  /* ---------- teclado ---------- */
  addEventListener("keydown", e => {
    const t = e.target, digitando = t && (/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
    if (e.key === "Escape") { if (!$("modal").hidden) return fecha(null); $("menuExp").hidden = true; if (draft) { draft = null; render(); } else if (sel) { sel = null; painelTudo(); render(); } return; }
    if (digitando || !$("modal").hidden) return;
    const c = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (c && k === "z") { e.preventDefault(); e.shiftKey ? refazer() : desfazer(); return; }
    if (c && k === "y") { e.preventDefault(); refazer(); return; }
    if (c && k === "s") { e.preventDefault(); salvar(); return; }
    if (c && k === "d") { e.preventDefault(); duplicar(); return; }
    if (c) return;
    if (e.key === " ") { espaco = true; e.preventDefault(); stage.classList.add("t-mao"); return; }
    if (e.key === "Enter" && draft) { finalizaDraft(); return; }
    if ((e.key === "Delete" || e.key === "Backspace") && sel) { e.preventDefault(); excluir(); return; }
    if (e.key.startsWith("Arrow") && sel) { e.preventDefault(); const o = obj(sel), s = (e.shiftKey ? 10 : 1) / view.k; snap(); VC.mover(o, e.key === "ArrowLeft" ? -s : e.key === "ArrowRight" ? s : 0, e.key === "ArrowUp" ? -s : e.key === "ArrowDown" ? s : 0); render(); return; }
    const f = FERR.find(x => x[2] === k); if (f) setTool(f[0]);
  });
  addEventListener("keyup", e => { if (e.key === " ") { espaco = false; stage.classList.toggle("t-mao", tool === "mao"); } });
  addEventListener("beforeunload", e => { if (dirty && P) { e.preventDefault(); e.returnValue = ""; } });

  /* ---------- ações sobre o objeto ---------- */
  function excluir() { const o = obj(sel); if (!o) return; snap(); P.objetos = P.objetos.filter(x => x.id !== sel); sel = null; render(); painelTudo(); }
  function duplicar() { const o = obj(sel); if (!o) return; snap(); const c = VC.clone(o); c.id = VC.uid(); c.nome = (o.nome || "") + " (cópia)"; VC.mover(c, 20 / view.k, 20 / view.k); P.objetos.push(c); sel = c.id; render(); painelTudo(); }

  /* ---------- modais ---------- */
  let modalRes = null;
  function modal(el) { $("dlg").replaceChildren(el); $("modal").hidden = false; }
  function fecha(v) { $("modal").hidden = true; const r = modalRes; modalRes = null; if (r) r(v); }
  $("modal").addEventListener("pointerdown", e => { if (e.target === $("modal")) fecha(null); });
  function pergunta(titulo, valor, extra) {
    return new Promise(res => {
      modalRes = res; const inp = h("input", { value: valor || "", maxlength: 120, "aria-label": titulo });
      const f = h("form", { onsubmit: ev => { ev.preventDefault(); fecha(inp.value.trim()); } }, h("h2", {}, titulo), extra || null, inp, h("div", { class: "dlg-act" }, h("button", { class: "b", type: "button", onclick: () => fecha(null) }, "Cancelar"), h("button", { class: "b pri", type: "submit" }, "OK")));
      modal(f); inp.focus(); inp.select();
    });
  }

  /* ---------- painéis ---------- */
  function painelTudo() { painelDesenho(); painelCamadas(); painelProps(); }
  function painelDesenho() {
    const s = $("camAtiva"); s.replaceChildren(...P.camadas.map(c => h("option", { value: c.id }, c.nome))); s.value = ativa;
    const c = cam(ativa); $("presets").replaceChildren(...(c.presets || []).map(x => h("option", { value: x }))); $("corNova").value = c.cor;
  }
  $("camAtiva").onchange = e => { ativa = e.target.value; painelDesenho(); painelCamadas(); };
  function painelCamadas() {
    const box = $("camadas"); box.replaceChildren();
    P.camadas.forEach(c => {
      const lis = P.objetos.filter(o => o.camada === c.id);
      const head = h("div", { class: "cam-h" }, h("span", { class: "dot", style: "background:" + c.cor }),
        h("span", { class: "nm", title: "Tornar camada ativa", onclick: () => { ativa = c.id; painelDesenho(); painelCamadas(); } }, c.nome), h("span", { class: "cnt" }, String(lis.length)),
        h("button", { class: "ic" + (c.visivel ? "" : " off"), title: c.visivel ? "Ocultar camada" : "Mostrar camada", "aria-label": "Ocultar/mostrar camada " + c.nome, onclick: () => { c.visivel = !c.visivel; dirty = true; render(); painelCamadas(); } }, "👁"),
        h("button", { class: "ic", title: "Renomear camada", onclick: async () => { const v = await pergunta("Nome da camada", c.nome); if (v) { snap(); c.nome = v; painelTudo(); } } }, "✎"),
        h("button", { class: "ic", title: "Excluir camada", onclick: () => { if (P.camadas.length < 2) return toast("Mantenha pelo menos uma camada."); if (lis.length && !confirm("Excluir a camada “" + c.nome + "” e seus " + lis.length + " desenhos?")) return; snap(); P.camadas = P.camadas.filter(x => x !== c); P.objetos = P.objetos.filter(o => o.camada !== c.id); if (ativa === c.id) ativa = P.camadas[0].id; if (!obj(sel)) sel = null; render(); painelTudo(); } }, "🗑"));
      const el = h("div", { class: "cam" + (c.id === ativa ? " ativa" : "") }, head);
      lis.forEach(o => el.append(h("div", { class: "obj-li" + (o.id === sel ? " sel" : ""), onclick: () => { sel = o.id; ativa = o.camada; if (tool !== "select") setTool("select"); painelTudo(); render(); } },
        h("span", { class: "sw", style: "background:" + o.cor }), h("span", { class: "t" }, o.nome || "(sem nome)"),
        h("button", { class: "ic" + (o.visivel === false ? " off" : ""), title: "Ocultar/mostrar", onclick: ev => { ev.stopPropagation(); o.visivel = o.visivel === false; dirty = true; render(); painelCamadas(); } }, "👁"))));
      box.append(el);
    });
  }
  $("bNovaCam").onclick = async () => {
    const v = await pergunta("Nome da nova camada / categoria", ""); if (!v) return; snap();
    const cores = ["#ff6b9d", "#ffd166", "#06d6a0", "#8ecae6", "#f78c6b"], c = { id: "L" + (Date.now() % 100000), nome: v, cor: cores[P.camadas.length % cores.length], visivel: true, presets: [] };
    P.camadas.push(c); ativa = c.id; painelTudo();
  };
  const bindar = (el, fn) => { ["focus", "pointerdown"].forEach(ev => el.addEventListener(ev, () => { pend = true; })); el.addEventListener("input", () => { if (pend) { snap(); pend = false; } fn(el.type === "checkbox" ? el.checked : el.value); dirty = true; render(); }); };
  function campo(l, el) { return h("div", {}, h("label", {}, l), el); }
  function painelProps() {
    const box = $("props"), o = obj(sel);
    if (!o) { box.replaceChildren(h("h3", {}, "Propriedades"), h("p", { class: "small muted" }, "Selecione um desenho (ferramenta Selecionar) para editar nome, cor, espessura, transparência e a explicação didática."), h("p", { class: "small muted" }, "As cores são apenas organizacionais e não indicam diagnóstico.")); return; }
    const nome = h("input", { value: o.nome || "", list: "presets" }); bindar(nome, v => { o.nome = v; if (o.tipo === "texto") { } painelCamadasSoft(); });
    const camSel = h("select", {}, P.camadas.map(c => h("option", { value: c.id }, c.nome))); camSel.value = o.camada; camSel.onchange = () => { snap(); o.camada = camSel.value; ativa = o.camada; painelTudo(); render(); };
    const cor = h("input", { type: "color", value: o.cor }); bindar(cor, v => { o.cor = v; painelCamadasSoft(); });
    const esp = h("input", { type: "range", min: 1, max: 10, step: .5, value: o.espessura }); bindar(esp, v => { o.espessura = +v; });
    const fechado = ["poligono", "elipse", "retangulo"].includes(o.tipo);
    const opa = h("input", { type: "range", min: 0, max: .8, step: .02, value: o.opacidade == null ? .18 : o.opacidade }); bindar(opa, v => { o.opacidade = +v; });
    const exp = h("textarea", { placeholder: "Texto que o estudante verá ao clicar nesta estrutura." }); exp.value = o.explicacao || ""; bindar(exp, v => { o.explicacao = v; });
    const kids = [h("h3", {}, "Propriedades · " + ({ poligono: "polígono", linha: "linha", elipse: "elipse", retangulo: "retângulo", ponto: "ponto", seta: "seta", texto: "texto" })[o.tipo]), campo("Nome da estrutura", nome), campo("Camada / categoria", camSel), campo("Cor (organizacional)", cor), campo("Espessura do traço", esp)];
    if (fechado) kids.push(campo("Transparência do preenchimento", opa));
    if (o.tipo === "texto") { const tx = h("input", { value: o.texto }); bindar(tx, v => { o.texto = v; }); const tm = h("input", { type: "range", min: 10, max: 48, value: o.tam || 16 }); bindar(tm, v => { o.tam = +v; }); kids.push(campo("Texto", tx), campo("Tamanho", tm)); }
    if (o.pts) { const cv = h("input", { type: "checkbox" }); cv.checked = !!o.curva; bindar(cv, v => { o.curva = v; }); kids.push(h("label", {}, cv, " Contorno em curva suave")); }
    kids.push(campo("Explicação didática", exp));
    const act = h("div", { class: "props-act" }, h("button", { class: "b sm", onclick: duplicar }, "Duplicar"));
    if (o.pts) {
      act.append(h("button", { class: "b sm", title: "Reduz o número de vértices e suaviza", onclick: () => { snap(); o.pts = VC.simplificar(o.pts, 2 / view.k); if (o.tipo === "poligono" && o.pts.length < 3) o.pts = VC.clone(obj(sel).pts); o.curva = true; render(); painelProps(); } }, "Simplificar/suavizar"));
      if (o.tipo === "linha" && o.pts.length > 2) act.append(h("button", { class: "b sm", onclick: () => { snap(); o.tipo = "poligono"; render(); painelProps(); } }, "Fechar contorno"));
      if (o.tipo === "poligono") act.append(h("button", { class: "b sm", onclick: () => { snap(); o.tipo = "linha"; render(); painelProps(); } }, "Abrir contorno"));
    }
    act.append(h("button", { class: "b sm danger", onclick: excluir }, "Excluir"));
    box.replaceChildren(...kids, act);
  }
  function painelCamadasSoft() { painelCamadas(); }

  /* ---------- projetos ---------- */
  async function dimensoes(src) { return new Promise((res, rej) => { const im = new Image(); im.onload = () => res({ w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => rej(new Error("Imagem não encontrada: " + src)); im.src = src; }); }
  async function carregar(proj) {
    if (dirty && P && !confirm("Há alterações não salvas. Abrir outro projeto mesmo assim?")) return;
    proj.camadas = proj.camadas && proj.camadas.length ? proj.camadas : VC.CAMADAS_PADRAO(); proj.objetos = (proj.objetos || []).map(o => Object.assign({ visivel: true, espessura: 2, opacidade: .18, explicacao: "" }, o));
    if (proj.imagem && !proj.imagem.data && proj.imagem.src && !(proj.imagem.w && proj.imagem.h)) Object.assign(proj.imagem, await dimensoes(proj.imagem.src));
    if (proj.imagem && !proj.imagem.data && proj.imagem.src) { try { await dimensoes(proj.imagem.src); } catch (e) { toast("A imagem do projeto não foi encontrada. Selecione o arquivo da radiografia."); pendenteImagem = proj; $("fArq").click(); return; } }
    P = proj; cacheData = null; undo = []; redo = []; sel = null; ativa = P.camadas[0].id; dirty = false; userMoved = false; draft = null;
    $("titulo").value = P.titulo || ""; $("vazio").hidden = true; montar(); painelTudo(); ajustar(); botoes(); setTool("select");
  }
  let pendenteImagem = null;
  async function fetchJSON(url) { try { const r = await fetch(url, { cache: "no-store" }); if (!r.ok) return null; return await r.json(); } catch (_) { return null; } }
  async function abrirCatalogo(it, versao) {
    fecha(null); const loc = await DB.get(it.id).catch(() => null), pub = pubs[it.id];
    if (versao === "pub" && pub) return carregar(VC.clone(Object.assign(pub, { id: it.id })));
    if (loc) return carregar(loc);
    if (pub) return carregar(VC.clone(pub));
    try { const d = await dimensoes(it.arquivo); await carregar(VC.novoProjeto({ id: it.id, titulo: it.titulo, imagem: { src: it.arquivo, nome: it.titulo, w: d.w, h: d.h } })); } catch (e) { toast(e.message); }
  }
  async function dialogoAbrir() {
    if (!catalogo) catalogo = await fetchJSON("assets/radiografias/catalogo.json");
    const locais = await DB.todos().catch(() => []);
    const cat = (catalogo && catalogo.radiografias) || [];
    await Promise.all(cat.map(async it => { if (!(it.id in pubs)) pubs[it.id] = await fetchJSON("assets/vetor/" + it.id + ".json"); }));
    const idsCat = new Set(cat.map(x => x.id)), outros = locais.filter(l => !idsCat.has(l.id));
    const linhaCat = it => { const l = locais.find(x => x.id === it.id), pub = pubs[it.id], tags = [l ? "rascunho salvo neste navegador" : null, pub ? "versão publicada no site" : null].filter(Boolean).join(" · ") || "ainda sem vetorização";
      return h("div", { class: "it" }, h("div", {}, h("strong", {}, it.titulo), h("small", {}, tags)), h("div", {}, l && pub ? h("button", { class: "b sm", onclick: () => abrirCatalogo(it, "pub"), style: "margin-right:6px" }, "Publicada") : null, h("button", { class: "b sm pri", onclick: () => abrirCatalogo(it) }, l && pub ? "Rascunho" : "Abrir"))); };
    const linhaLoc = l => h("div", { class: "it" }, h("div", {}, h("strong", {}, l.titulo || l.id), h("small", {}, "projeto salvo neste navegador")), h("div", {}, h("button", { class: "b sm", onclick: async () => { if (confirm("Excluir este projeto salvo?")) { await DB.del(l.id); dialogoAbrir(); } }, style: "margin-right:6px" }, "Excluir"), h("button", { class: "b sm pri", onclick: () => { fecha(null); carregar(l); } }, "Abrir")));
    const f = h("div", {}, h("h2", {}, "Abrir"), h("p", { class: "small muted" }, "Radiografias do site"),
      h("div", { class: "lst" }, cat.length ? cat.map(linhaCat) : h("p", { class: "small muted" }, "Catálogo não carregado (abra o editor pelo endereço do site/GitHub Pages, não como arquivo). Você ainda pode importar do computador.")),
      outros.length ? [h("p", { class: "small muted" }, "Outros projetos neste navegador"), h("div", { class: "lst" }, outros.map(linhaLoc))] : null,
      h("p", { class: "small muted" }, "Importar do computador: imagem (JPG/PNG) ou projeto (.json). Use somente radiografias desidentificadas; o arquivo é lido localmente e não é enviado a nenhum servidor."),
      h("div", { class: "dlg-act" }, h("button", { class: "b", onclick: () => fecha(null) }, "Fechar"), h("button", { class: "b pri", onclick: () => $("fArq").click() }, "Importar do computador…")));
    modal(f);
  }
  $("fArq").onchange = async e => {
    const f = e.target.files[0]; e.target.value = ""; if (!f) return; fecha(null);
    try {
      if (/\.json$/i.test(f.name) || f.type === "application/json") { const j = JSON.parse(await f.text()); if (j.formato !== "imagiendo-vetor") return toast("Arquivo JSON não reconhecido."); await carregar(j); return; }
      const im = await VC.lerImagem(f);
      if (pendenteImagem) { const p = pendenteImagem; pendenteImagem = null; p.imagem = Object.assign({}, p.imagem, { data: im.data, w: im.w, h: im.h }); await carregar(p); return; }
      const nome = f.name.replace(/\.[^.]+$/, ""); await carregar(VC.novoProjeto({ id: slug(nome), titulo: nome, imagem: { src: null, nome: f.name, w: im.w, h: im.h, data: im.data } }));
      toast("Imagem importada. Ela permanece intacta; os desenhos ficam em camadas separadas.");
    } catch (err) { toast("Não foi possível abrir o arquivo."); }
  };
  async function salvar() {
    if (!P) return; try { const c = VC.clone(P); c.atualizado = Date.now(); if (c.imagem.src) delete c.imagem.data; await DB.put(c); dirty = false; toast("Salvo neste navegador."); } catch (e) { toast("Não foi possível salvar neste navegador. Exporte o JSON."); }
  }
  $("titulo").addEventListener("input", e => { if (P) { P.titulo = e.target.value; dirty = true; } });
  $("bAbrir").onclick = $("bAbrir2").onclick = dialogoAbrir; $("bSalvar").onclick = salvar; $("bUndo").onclick = desfazer; $("bRedo").onclick = refazer;
  $("bExp").onclick = e => { e.stopPropagation(); $("menuExp").hidden = !$("menuExp").hidden; };
  document.addEventListener("pointerdown", e => { if (!e.target.closest("#menuExp") && e.target.id !== "bExp") $("menuExp").hidden = true; });
  ["fBril", "fCont", "fInv"].forEach(i => $(i).addEventListener("input", filtro));
  $("fRes").onclick = () => { $("fBril").value = 100; $("fCont").value = 100; $("fInv").checked = false; filtro(); };
  $("vRot").onchange = e => { rotulos = e.target.checked; render(); };

  /* ---------- exportação ---------- */
  async function comImagem() {
    let data = P.imagem.data || cacheData;
    if (!data && P.imagem.src) { try { const b = await (await fetch(P.imagem.src)).blob(); data = (await VC.lerImagem(b)).data; cacheData = data; } catch (_) { throw new Error("Não foi possível ler a radiografia (abra o editor pelo endereço do site)."); } }
    return Object.assign({}, P, { imagem: Object.assign({}, P.imagem, { data }) });
  }
  $("menuExp").addEventListener("click", async e => {
    const b = e.target.closest("button"); if (!b || !P) return; $("menuExp").hidden = true; const x = b.dataset.x, nm = slug(P.titulo || P.id);
    try {
      if (x === "svg-img") VC.baixar(nm + ".svg", VC.exportarSVG(await comImagem(), true), "image/svg+xml");
      else if (x === "svg") VC.baixar(nm + "-vetores.svg", VC.exportarSVG(P, false), "image/svg+xml");
      else if (x === "png") VC.baixar(nm + ".png", await VC.exportarPNG(await comImagem()));
      else if (x === "json") { const c = VC.clone(P); if (c.imagem.src) delete c.imagem.data; VC.baixar(nm + ".projeto.json", JSON.stringify(c, null, 1), "application/json"); }
      else if (x === "site") return pacoteSite();
      toast("Arquivo gerado.");
    } catch (err) { toast(err.message || "Falha ao exportar."); }
  });
  function pacoteSite() {
    const idI = h("input", { value: P.id.replace(/^proj-.*/, "") || slug(P.titulo) }), srcI = h("input", { value: P.imagem.src || "assets/radiografias/" + slug(P.titulo || P.id) + ".jpg" });
    const f = h("form", { onsubmit: ev => { ev.preventDefault(); const id = slug(idI.value); if (!id) return; const c = VC.clone(P); c.id = id; c.imagem = { src: srcI.value.trim(), nome: P.imagem.nome, w: P.imagem.w, h: P.imagem.h }; VC.baixar(id + ".json", JSON.stringify(c), "application/json"); fecha(null);
      modal(h("div", {}, h("h2", {}, "Arquivo gerado: " + id + ".json"), h("ol", { class: "small" }, h("li", {}, "No GitHub, abra a pasta ", h("b", {}, "assets/vetor"), " → Add file → Upload files e envie ", h("b", {}, id + ".json"), "."), h("li", {}, "A radiografia deve estar em ", h("b", {}, c.imagem.src), " e listada em ", h("b", {}, "assets/radiografias/catalogo.json"), " (com o mesmo id)."), h("li", {}, "Aguarde alguns minutos e abra a página Radiografias do site para conferir.")), h("div", { class: "dlg-act" }, h("button", { class: "b pri", onclick: () => fecha(null) }, "Entendi")))); } },
      h("h2", {}, "Pacote para o site"), h("p", { class: "small muted" }, "Gera um JSON leve (sem a imagem) que o visualizador do estudante lê em assets/vetor/. O estudante não consegue alterá-lo."),
      h("label", {}, "Identificador (mesmo id do catálogo)"), idI, h("label", {}, "Caminho da radiografia no site"), srcI, h("div", { class: "dlg-act" }, h("button", { class: "b", type: "button", onclick: () => fecha(null) }, "Cancelar"), h("button", { class: "b pri", type: "submit" }, "Gerar JSON")));
    modal(f);
  }

  /* ---------- início ---------- */
  setTool("select"); botoes();
  const q = new URLSearchParams(location.search).get("abrir");
  if (q) (async () => { catalogo = await fetchJSON("assets/radiografias/catalogo.json"); const it = catalogo && catalogo.radiografias.find(x => x.id === q); if (it) { pubs[it.id] = await fetchJSON("assets/vetor/" + it.id + ".json"); abrirCatalogo(it); } })();
  window.ImagiEditor = { get P() { return P; }, get view() { return view; }, render, setTool, carregar };
})();
