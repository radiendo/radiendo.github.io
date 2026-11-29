/* ============================================================
   ImagiEndo · VETOR-CORE
   Funções comuns ao editor (editor.html) e ao visualizador do
   estudante (radiografias.html): geometria dos objetos vetoriais e
   desenho em SVG. Todas as coordenadas são em pixels da imagem original.
   Formato do projeto:
   { formato:"imagiendo-vetor", versao:1, id, titulo,
     imagem:{ src, nome, w, h, data? },
     camadas:[{ id, nome, cor, visivel, presets:[...] }],
     objetos:[{ id, tipo, camada, nome, cor, espessura, opacidade,
                visivel, explicacao, ...geometria }] }
   tipos: poligono, linha (pts, curva), elipse (cx,cy,rx,ry),
          retangulo (x,y,w,h), ponto (x,y), seta (x1,y1,x2,y2), texto (x,y,texto)
   ============================================================ */
(function () {
  const NS = "http://www.w3.org/2000/svg";
  const VC = {};

  VC.CAMADAS_PADRAO = () => ([
    { id: "L1", nome: "Anatomia dentária", cor: "#b7ff00", visivel: true, presets: ["Coroa", "Raiz", "Canal radicular", "Câmara pulpar", "Ápice radicular"] },
    { id: "L2", nome: "Estruturas periodontais", cor: "#5cc8ff", visivel: true, presets: ["Lâmina dura", "Espaço do ligamento periodontal", "Crista óssea alveolar", "Osso alveolar"] },
    { id: "L3", nome: "Alterações radiográficas", cor: "#ffb020", visivel: true, presets: ["Radiolucidez periapical", "Radiopacidade periapical", "Alargamento do espaço do ligamento periodontal", "Descontinuidade da lâmina dura", "Reabsorção radicular", "Outra alteração"] },
    { id: "L4", nome: "Regiões de interesse", cor: "#c792ff", visivel: true, presets: ["Área delimitada", "Ponto de referência", "Região para investigação diagnóstica"] },
    { id: "L5", nome: "Identificações didáticas", cor: "#f5f7f5", visivel: true, presets: ["Nome da estrutura", "Legenda", "Seta", "Anotação"] }
  ]);

  VC.novoProjeto = function (extra) {
    return Object.assign({ formato: "imagiendo-vetor", versao: 1, id: "proj-" + Date.now().toString(36), titulo: "", imagem: null, camadas: VC.CAMADAS_PADRAO(), objetos: [] }, extra || {});
  };
  VC.uid = () => "o" + Math.random().toString(36).slice(2, 9);
  VC.clone = o => JSON.parse(JSON.stringify(o));
  const esc = s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  VC.esc = esc;

  /* ---------- geometria ---------- */
  VC.bbox = function (o) {
    switch (o.tipo) {
      case "poligono": case "linha": {
        const xs = o.pts.map(p => p[0]), ys = o.pts.map(p => p[1]);
        const x0 = Math.min(...xs), y0 = Math.min(...ys); return { x: x0, y: y0, w: Math.max(...xs) - x0, h: Math.max(...ys) - y0 };
      }
      case "elipse": return { x: o.cx - o.rx, y: o.cy - o.ry, w: 2 * o.rx, h: 2 * o.ry };
      case "retangulo": return { x: o.x, y: o.y, w: o.w, h: o.h };
      case "ponto": return { x: o.x, y: o.y, w: 0, h: 0 };
      case "seta": { const x0 = Math.min(o.x1, o.x2), y0 = Math.min(o.y1, o.y2); return { x: x0, y: y0, w: Math.abs(o.x2 - o.x1), h: Math.abs(o.y2 - o.y1) }; }
      case "texto": return { x: o.x, y: o.y - 14, w: Math.max(20, (o.texto || "").length * 8), h: 18 };
    }
    return { x: 0, y: 0, w: 0, h: 0 };
  };
  VC.mover = function (o, dx, dy) {
    if (o.pts) o.pts = o.pts.map(p => [p[0] + dx, p[1] + dy]);
    if (o.tipo === "elipse") { o.cx += dx; o.cy += dy; }
    if (o.tipo === "retangulo" || o.tipo === "ponto" || o.tipo === "texto") { o.x += dx; o.y += dy; }
    if (o.tipo === "seta") { o.x1 += dx; o.y1 += dy; o.x2 += dx; o.y2 += dy; }
  };
  // escala em torno do ponto (ox, oy)
  VC.escalar = function (o, sx, sy, ox, oy) {
    const fx = x => ox + (x - ox) * sx, fy = y => oy + (y - oy) * sy;
    if (o.pts) o.pts = o.pts.map(p => [fx(p[0]), fy(p[1])]);
    if (o.tipo === "elipse") { o.cx = fx(o.cx); o.cy = fy(o.cy); o.rx = Math.abs(o.rx * sx); o.ry = Math.abs(o.ry * sy); }
    if (o.tipo === "retangulo") { const x2 = fx(o.x + o.w), y2 = fy(o.y + o.h), x1 = fx(o.x), y1 = fy(o.y); o.x = Math.min(x1, x2); o.y = Math.min(y1, y2); o.w = Math.abs(x2 - x1); o.h = Math.abs(y2 - y1); }
    if (o.tipo === "seta") { o.x1 = fx(o.x1); o.y1 = fy(o.y1); o.x2 = fx(o.x2); o.y2 = fy(o.y2); }
  };

  /* curva suave (Catmull-Rom -> Bézier) */
  function caminho(pts, fechado, curva) {
    if (!pts.length) return "";
    const f = n => +n.toFixed(2);
    if (!curva || pts.length < 3) return "M" + pts.map(p => f(p[0]) + " " + f(p[1])).join("L") + (fechado ? "Z" : "");
    const n = pts.length, P = i => fechado ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))];
    let d = "M" + f(pts[0][0]) + " " + f(pts[0][1]);
    const last = fechado ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
      d += "C" + f(p1[0] + (p2[0] - p0[0]) / 6) + " " + f(p1[1] + (p2[1] - p0[1]) / 6) + " " + f(p2[0] - (p3[0] - p1[0]) / 6) + " " + f(p2[1] - (p3[1] - p1[1]) / 6) + " " + f(p2[0]) + " " + f(p2[1]);
    }
    return d + (fechado ? "Z" : "");
  }
  VC.caminho = caminho;

  /* simplificação Ramer-Douglas-Peucker para desenho livre */
  VC.simplificar = function (pts, eps) {
    if (pts.length < 3) return pts;
    const d2 = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy; if (!L) return Math.hypot(p[0] - a[0], p[1] - a[1]); const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
    let md = 0, idx = 0;
    for (let i = 1; i < pts.length - 1; i++) { const d = d2(pts[i], pts[0], pts[pts.length - 1]); if (d > md) { md = d; idx = i; } }
    if (md > eps) { const a = VC.simplificar(pts.slice(0, idx + 1), eps), b = VC.simplificar(pts.slice(idx), eps); return a.slice(0, -1).concat(b); }
    return [pts[0], pts[pts.length - 1]];
  };

  /* ---------- desenho SVG ----------
     escala: pixels da tela por unidade da imagem (traços de espessura constante na tela)
     op: { handlers:{ ... }, rotulos:true, selecionado:id, destaque:id } */
  function mk(tag, attrs) { const e = document.createElementNS(NS, tag); for (const k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]); return e; }
  VC.mk = mk;
  VC.elemento = function (o, escala, op) {
    op = op || {};
    const w = (o.espessura || 2) / escala, cor = o.cor || "#b7ff00", fo = o.opacidade == null ? 0.18 : o.opacidade;
    const g = mk("g", { "data-id": o.id, class: "obj" + (op.selecionado === o.id ? " sel" : "") + (op.destaque === o.id ? " hl" : "") });
    const base = { stroke: cor, "stroke-width": w, "stroke-linejoin": "round", "stroke-linecap": "round" };
    let main, hit = null;
    const fill = { fill: cor, "fill-opacity": fo };
    switch (o.tipo) {
      case "poligono": main = mk("path", Object.assign({ d: caminho(o.pts, true, o.curva) }, base, fill)); break;
      case "linha": main = mk("path", Object.assign({ d: caminho(o.pts, false, o.curva), fill: "none" }, base)); hit = mk("path", { d: caminho(o.pts, false, o.curva), fill: "none", stroke: "transparent", "stroke-width": 16 / escala, "pointer-events": "stroke" }); break;
      case "elipse": main = mk("ellipse", Object.assign({ cx: o.cx, cy: o.cy, rx: o.rx, ry: o.ry }, base, fill)); break;
      case "retangulo": main = mk("rect", Object.assign({ x: o.x, y: o.y, width: o.w, height: o.h }, base, fill)); break;
      case "ponto": {
        main = mk("circle", Object.assign({ cx: o.x, cy: o.y, r: 6 / escala }, base, { fill: cor, "fill-opacity": 0.35 }));
        hit = mk("circle", { cx: o.x, cy: o.y, r: 14 / escala, fill: "transparent" }); break;
      }
      case "seta": {
        const a = Math.atan2(o.y2 - o.y1, o.x2 - o.x1), L = 14 / escala, sp = 0.45;
        const hx = x => x, p1 = [o.x2 - L * Math.cos(a - sp), o.y2 - L * Math.sin(a - sp)], p2 = [o.x2 - L * Math.cos(a + sp), o.y2 - L * Math.sin(a + sp)];
        main = mk("path", Object.assign({ d: "M" + o.x1 + " " + o.y1 + "L" + o.x2 + " " + o.y2 + "M" + p1[0] + " " + p1[1] + "L" + o.x2 + " " + o.y2 + "L" + p2[0] + " " + p2[1], fill: "none" }, base));
        hit = mk("line", { x1: o.x1, y1: o.y1, x2: o.x2, y2: o.y2, stroke: "transparent", "stroke-width": 16 / escala, "pointer-events": "stroke" }); break;
      }
      case "texto": {
        main = mk("text", { x: o.x, y: o.y, fill: cor, "font-size": (o.tam || 16) / escala, "font-family": "Inter, Arial, sans-serif", "font-weight": 600, stroke: "#080d0f", "stroke-width": 3 / escala, "paint-order": "stroke", "pointer-events": "all" });
        main.textContent = o.texto || ""; break;
      }
    }
    if (!main) return g;
    const t = mk("title", {}); t.textContent = o.nome || ""; g.append(t);
    g.append(main); if (hit) g.append(hit);
    if (op.rotulos && o.nome && o.tipo !== "texto") {
      const b = VC.bbox(o);
      const tx = mk("text", { x: b.x + b.w / 2, y: b.y + b.h / 2, "text-anchor": "middle", "font-size": 12 / escala, fill: "#f5f7f5", stroke: "#080d0f", "stroke-width": 3 / escala, "paint-order": "stroke", "pointer-events": "none", "font-family": "Inter, Arial, sans-serif", "font-weight": 600 });
      tx.textContent = o.nome; g.append(tx);
    }
    return g;
  };

  /* ---------- exportação SVG (independente da tela) ---------- */
  VC.exportarSVG = function (P, incluirImagem) {
    const W = P.imagem.w, H = P.imagem.h, k = W / 900; // 1 unidade de "espessura" ~ W/900 px da imagem
    const root = mk("svg", { xmlns: NS, "xmlns:xlink": "http://www.w3.org/1999/xlink", viewBox: "0 0 " + W + " " + H, width: W, height: H });
    const ti = mk("title", {}); ti.textContent = P.titulo || "Radiografia vetorizada"; root.append(ti);
    if (incluirImagem && P.imagem.data) root.append(mk("image", { href: P.imagem.data, x: 0, y: 0, width: W, height: H, id: "radiografia-original" }));
    P.camadas.forEach(c => {
      if (!c.visivel) return;
      const g = mk("g", { id: c.id, "data-nome": c.nome });
      P.objetos.filter(o => o.camada === c.id && o.visivel !== false).forEach(o => { const e = VC.elemento(o, 1 / k, {}); e.setAttribute("id", o.id); e.setAttribute("data-nome", o.nome || ""); g.append(e); });
      root.append(g);
    });
    return new XMLSerializer().serializeToString(root);
  };
  VC.exportarPNG = function (P) {
    return new Promise((res, rej) => {
      const svg = VC.exportarSVG(P, true), img = new Image();
      img.onload = () => { const c = document.createElement("canvas"); c.width = P.imagem.w; c.height = P.imagem.h; c.getContext("2d").drawImage(img, 0, 0); c.toBlob(b => b ? res(b) : rej(new Error("PNG vazio")), "image/png"); };
      img.onerror = () => rej(new Error("Não foi possível gerar o PNG."));
      img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    });
  };

  /* leitura de imagem como dataURL com dimensões */
  VC.lerImagem = function (blob) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => { const im = new Image(); im.onload = () => res({ data: fr.result, w: im.naturalWidth, h: im.naturalHeight }); im.onerror = () => rej(new Error("Imagem inválida")); im.src = fr.result; };
      fr.onerror = () => rej(fr.error); fr.readAsDataURL(blob);
    });
  };
  VC.baixar = function (nome, conteudo, tipo) {
    const b = conteudo instanceof Blob ? conteudo : new Blob([conteudo], { type: tipo || "application/octet-stream" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(b); a.download = nome; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  };

  window.VC = VC;
})();
