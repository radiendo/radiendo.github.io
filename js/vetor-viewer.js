/* ============================================================
   ImagiEndo · VISUALIZADOR DO ESTUDANTE (somente leitura)
   Lê assets/radiografias/catalogo.json e assets/vetor/<id>.json.
   O estudante não altera os desenhos originais: nada é gravado.
   ============================================================ */
(function () {
  const VC = window.VC, $ = id => document.getElementById(id), stage = $("stage"), palco = $("palco");
  let cat = [], P = null, view = { x: 0, y: 0, k: 1 }, vp, gObjs, sel = null, modo = "explorar", mostra = true, rot = true, alvo = null, placar = { ok: 0, n: 0 }, feito = new Set();
  const ptrs = new Map();
  function h(tag, attrs, ...kids) {
    const e = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => { if (k === "class") e.className = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else if (v !== false && v != null) e.setAttribute(k, v === true ? "" : v); });
    kids.flat(Infinity).forEach(k => { if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k)); }); return e;
  }
  const getJSON = async u => { try { const r = await fetch(u, { cache: "no-store" }); return r.ok ? await r.json() : null; } catch (_) { return null; } };
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  async function init() {
    const c = await getJSON("assets/radiografias/catalogo.json"); cat = (c && c.radiografias) || [];
    $("lista").replaceChildren(...(cat.length ? cat.map(it => h("button", { class: "rad", "data-id": it.id, onclick: () => abrir(it.id) }, it.titulo, h("small", {}, it.descricao || ""))) : [h("p", { class: "small muted" }, "Catálogo indisponível. Abra o site pelo endereço publicado.")]));
    const q = new URLSearchParams(location.search).get("id"); if (q && cat.find(x => x.id === q)) abrir(q);
  }
  async function abrir(id) {
    const it = cat.find(x => x.id === id), pub = await getJSON("assets/vetor/" + id + ".json");
    const im = new Image(); await new Promise(r => { im.onload = r; im.onerror = r; im.src = it.arquivo; });
    P = pub || { camadas: [], objetos: [] }; P.titulo = P.titulo || it.titulo; P.imagem = { src: it.arquivo, w: im.naturalWidth || (pub && pub.imagem.w), h: im.naturalHeight || (pub && pub.imagem.h) };
    P.camadas = P.camadas || []; P.objetos = (P.objetos || []).filter(o => o.visivel !== false); sel = null; alvo = null; placar = { ok: 0, n: 0 }; modo = "explorar"; mostra = true;
    P.camadas.forEach(c => c.visivel = true); P._tem = P.objetos.length > 0;
    document.querySelectorAll(".rad").forEach(b => b.classList.toggle("on", b.dataset.id === id)); $("vazio").hidden = true;
    stage.replaceChildren(); vp = VC.mk("g", {}); stage.append(vp);
    vp.append(VC.mk("image", { x: 0, y: 0, width: P.imagem.w, height: P.imagem.h, href: it.arquivo, "pointer-events": "none" })); gObjs = VC.mk("g", {}); vp.append(gObjs);
    ajustar(); painel();
  }
  const ptT = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function aplica() { if (vp) { vp.setAttribute("transform", "translate(" + view.x + " " + view.y + ") scale(" + view.k + ")"); $("zInfo").textContent = Math.round(view.k * 100) + "%"; } }
  function ajustar() { if (!P) return; const r = stage.getBoundingClientRect(), k = Math.min((r.width - 30) / P.imagem.w, (r.height - 30) / P.imagem.h); view = { k, x: (r.width - P.imagem.w * k) / 2, y: (r.height - P.imagem.h * k) / 2 }; render(); }
  function zoom(f, cx, cy) { const nk = clamp(view.k * f, 0.03, 30); view.x = cx - (cx - view.x) * nk / view.k; view.y = cy - (cy - view.y) * nk / view.k; view.k = nk; render(); }
  const ctr = () => { const r = stage.getBoundingClientRect(); return [r.width / 2, r.height / 2]; };
  $("zMais").onclick = () => zoom(1.25, ...ctr()); $("zMenos").onclick = () => zoom(.8, ...ctr()); $("zAjusta").onclick = ajustar;
  stage.addEventListener("wheel", e => { if (!P) return; e.preventDefault(); const [x, y] = ptT(e); zoom(e.deltaY < 0 ? 1.12 : 1 / 1.12, x, y); }, { passive: false });
  new ResizeObserver(() => { if (P) ajustar(); }).observe(palco);

  function render() {
    if (!P) return; aplica(); gObjs.replaceChildren();
    const oculto = modo === "identificar"; // no exercício, as formas ficam invisíveis, mas clicáveis
    P.camadas.forEach(c => {
      if (!c.visivel) return; const g = VC.mk("g", { "data-camada": c.id });
      if (!mostra || oculto) g.setAttribute("style", "opacity:.012");
      P.objetos.filter(o => o.camada === c.id).forEach(o => g.append(VC.elemento(o, view.k, { selecionado: null, rotulos: rot && mostra && !oculto })));
      gObjs.append(g);
    });
    if (sel) { const e = gObjs.querySelector('[data-id="' + sel + '"]'); if (e) { e.classList.add("sel"); e.parentNode.style.opacity = 1; } }
  }
  /* arraste/zoom por toque */
  let dr = null, gest = null;
  stage.addEventListener("pointerdown", e => {
    if (!P) return; try { stage.setPointerCapture(e.pointerId); } catch (_) { } ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()], r = stage.getBoundingClientRect(); gest = { d0: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, c0: [(a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top], v0: { ...view } }; dr = null; return; }
    dr = { sx: e.clientX, sy: e.clientY, vx: view.x, vy: view.y, moveu: false, alvo: e.target.closest && e.target.closest("[data-id]") };
  });
  stage.addEventListener("pointermove", e => {
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (gest && ptrs.size >= 2) { const [a, b] = [...ptrs.values()], r = stage.getBoundingClientRect(), d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, c = [(a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top], nk = clamp(gest.v0.k * d / gest.d0, 0.03, 30); view.k = nk; view.x = c[0] - (gest.c0[0] - gest.v0.x) * nk / gest.v0.k; view.y = c[1] - (gest.c0[1] - gest.v0.y) * nk / gest.v0.k; render(); return; }
    if (!dr) return; const dx = e.clientX - dr.sx, dy = e.clientY - dr.sy; if (Math.hypot(dx, dy) > 5) dr.moveu = true; if (dr.moveu) { view.x = dr.vx + dx; view.y = dr.vy + dy; aplica(); }
  });
  const fim = e => { ptrs.delete(e.pointerId); if (gest) { if (ptrs.size < 2) gest = null; dr = null; return; } const d = dr; dr = null; if (d && !d.moveu) clicou(d.alvo); };
  stage.addEventListener("pointerup", fim); stage.addEventListener("pointercancel", e => { ptrs.delete(e.pointerId); gest = null; dr = null; });

  const estruturas = () => P.objetos.filter(o => o.tipo !== "texto" && o.tipo !== "seta" && o.nome);
  function clicou(g) {
    const id = g && g.dataset.id, o = id && P.objetos.find(x => x.id === id);
    if (modo === "identificar" && alvo) {
      const cl = o; if (!cl) { return feedback(false, null); }
      const ok = cl.nome === alvo.nome; placar.n++; if (ok) placar.ok++; feedback(ok, cl); return;
    }
    sel = o ? o.id : null; if (o) feito.add(o.id); render(); painel();
  }
  function sorteia() { const l = estruturas(); if (!l.length) return; let n; do { n = l[Math.floor(Math.random() * l.length)]; } while (l.length > 1 && alvo && n.nome === alvo.nome); alvo = n; fb = null; painel(); }
  let fb = null;
  function feedback(ok, cl) { fb = { ok, cl, alvoNome: alvo.nome, expl: alvo.explicacao }; sel = alvo.id; mostra = true; const m = modo; modo = "explorar"; render(); modo = m; render(); painel(); gObjs.querySelector('[data-id="' + alvo.id + '"]') && (gObjs.querySelector('[data-id="' + alvo.id + '"]').parentNode.style.opacity = 1); }

  function painel() {
    const d = $("dir"); if (!P) { d.replaceChildren(); return; }
    const kids = [h("h1", {}, P.titulo)];
    if (!P._tem) { kids.push(h("div", { class: "notice" }, "Esta radiografia ainda não tem identificações publicadas. Você pode ampliar e mover a imagem para observá-la."), ); d.replaceChildren(...kids); return; }
    kids.push(h("div", { class: "modo" }, h("button", { class: "b" + (modo === "explorar" ? " on" : ""), onclick: () => { modo = "explorar"; alvo = null; fb = null; render(); painel(); } }, "Explorar"), h("button", { class: "b" + (modo === "identificar" ? " on" : ""), onclick: () => { modo = "identificar"; sel = null; placar = { ok: 0, n: 0 }; sorteia(); render(); } }, "Identificar")));
    if (modo === "explorar") {
      kids.push(h("label", { class: "chk" }, h("input", { type: "checkbox", checked: mostra, onchange: e => { mostra = e.target.checked; render(); } }), "Mostrar identificações"),
        h("label", { class: "chk" }, h("input", { type: "checkbox", checked: rot, onchange: e => { rot = e.target.checked; render(); } }), "Mostrar nomes"), h("h3", {}, "Camadas"));
      P.camadas.filter(c => P.objetos.some(o => o.camada === c.id)).forEach(c => kids.push(h("label", { class: "chk" }, h("input", { type: "checkbox", checked: c.visivel, onchange: e => { c.visivel = e.target.checked; render(); } }), h("i", { style: "background:" + c.cor }), c.nome)));
      const o = P.objetos.find(x => x.id === sel);
      kids.push(h("h3", {}, "Estrutura selecionada"), o ? h("div", { class: "info" }, h("h2", {}, o.nome), h("p", {}, o.explicacao || "Sem explicação cadastrada para esta estrutura.")) : h("div", { class: "notice" }, "Clique em uma marcação da imagem ou escolha na lista abaixo."));
      kids.push(h("h3", {}, "Estruturas (" + estruturas().length + ")"), h("div", { class: "sel-list" }, estruturas().map(o => h("button", { onclick: () => { sel = o.id; feito.add(o.id); const c = P.camadas.find(c => c.id === o.camada); if (c) c.visivel = true; mostra = true; render(); painel(); } }, (feito.has(o.id) ? "✓ " : "") + o.nome))));
    } else {
      kids.push(h("div", { class: "info" }, h("h2", {}, alvo ? "Clique em: " + alvo.nome : "Sem estruturas"), h("p", {}, "As marcações estão ocultas. Toque ou clique na região da radiografia correspondente.")),
        h("p", { class: "small muted" }, "Acertos: " + placar.ok + " de " + placar.n));
      if (fb) { kids.push(h("div", { class: "info", style: "margin-top:10px" }, h("h2", { class: fb.ok ? "ok" : "no" }, fb.ok ? "Correto!" : "Ainda não." + (fb.cl ? " Você clicou em “" + fb.cl.nome + "”." : " Nada foi marcado ali.")), h("p", {}, (fb.ok ? "" : "A estrutura pedida (" + fb.alvoNome + ") está destacada. ") + (fb.expl || ""))), h("button", { class: "b pri", style: "margin-top:10px", onclick: () => { sorteia(); render(); } }, "Próxima")); }
    }
    d.replaceChildren(...kids);
  }
  init();
  window.ImagiViewer = { abrir, get P() { return P; } };
})();
