// magnetic-smear.js
// A card that behaves like a soft object in a magnetic field: it bulges toward the pointer,
// smears outward in streaks, leans with motion and settles back with inertia.
// Plain WebGL2 + hand-written springs. No dependencies.
//
//   import { magneticSmear } from "./magnetic-smear.js";
//   const fx = magneticSmear(document.querySelector(".card"), { fonts: [{ family: "Inter", src: "assets/inter.woff2", weight: "100 900" }] });
//
// The element's parent must be positioned (position: relative/absolute), and the page needs:
//   canvas.fx { position: absolute; pointer-events: none; visibility: hidden; }

const VS = `#version 300 es
in vec2 aPos; uniform vec2 uSize; uniform float uPad; out vec2 vPx;
void main(){ vec2 full = uSize + 2.0 * uPad; vPx = aPos * full - uPad; gl_Position = vec4(aPos * 2.0 - 1.0, 0.0, 1.0); gl_Position.y = -gl_Position.y; }`;
const FS = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D uTex;      // the card, premultiplied alpha
uniform vec2 uSize;          // card size, CSS px
uniform vec2 uCursor;        // eased cursor, CSS px in card space
uniform vec2 uVel;           // smoothed cursor velocity, px/s
uniform float uPull;         // eased field strength, signed: + attract (bulge), - repel (pinch)
uniform float uRadius, uBulge, uSmear, uFringe, uJitter;
in vec2 vPx; out vec4 o;
const int TAPS = 10;
vec4 card(vec2 p){
  vec2 uv = p / uSize, px = 1.5 / uSize;
  vec2 e = smoothstep(vec2(0.0), px, uv) * smoothstep(vec2(0.0), px, 1.0 - uv);   // 1.5px soft edge, transparent outside
  return texture(uTex, clamp(uv, 0.0, 1.0)) * e.x * e.y;
}
void main(){
  vec2 d = vPx - uCursor; float r = length(d); vec2 dir = d / max(r, 1e-3);
  float fall = 1.0 / (1.0 + r * r / (uRadius * uRadius));          // softened inverse-square: finite at the cursor
  float k = abs(uPull);
  vec2 p = uCursor + d * (1.0 - uBulge * uPull * fall);             // bulge: look closer to the cursor (magnify); pinch when repelling
  float len = uSmear * k * (1.0 - fall) * r;                        // smear grows with distance from the cursor
  vec2 lean = uVel * 0.012 * k * (1.0 - fall);                      // and leans with the cursor's travel
  float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));   // interleaved gradient noise
  vec4 acc = vec4(0.0); float sum = 0.0;
  for (int i = 0; i < TAPS; i++) {
    float t = (float(i) + uJitter * n) / float(TAPS), w = 1.0 - 0.85 * t;
    vec2 q = p - (dir * len + lean) * t;                            // sample inward, so content streaks outward
    vec2 f = dir * uFringe * len * t;
    vec4 cr = card(q - f), cg = card(q), cb = card(q + f);          // red and blue pulled apart along the ray
    acc += vec4(cr.r, cg.g, cb.b, (cr.a + cg.a + cb.a) / 3.0) * w; sum += w;
  }
  o = acc / sum;
}`;

// A damped spring, stepped in small slices so 60 Hz and 120 Hz look the same.
// response: seconds for one cycle. ratio: 1 = no overshoot, lower = bouncier.
export function spring(s, target, response, ratio, dt) {
  const w = 6.283185 / response, n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
  for (let i = 0; i < n; i++) { s.v += (w * w * (target - s.x) - 2 * ratio * w * s.v) * h; s.x += s.v * h; }
  return s;
}

export function magneticSmear(el, options = {}) {
  let settled = null;                                   // resolver for settle()
  const o = { pad: 72, bleed: 40, radius: 110, reach: 140, bulge: 0.2, smear: 0.13, fringe: 0.05, jitter: 0, polarity: 1,
    response: 0.34, ratio: 0.72, release: 0.52, releaseRatio: 0.8, fontCss: "", fonts: [],   // fonts: [{ family, src, weight, style }] web fonts the card uses; fontCss: ready-made @font-face rules with data: URLs
    ...options };
  const canvas = document.createElement("canvas"); canvas.className = "fx"; canvas.setAttribute("aria-hidden", "true");
  el.parentElement.append(canvas);
  const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, alpha: true });
  if (!gl) { canvas.remove(); return null; }
  const prog = gl.createProgram();
  for (const [t, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, FS]]) { const sh = gl.createShader(t); gl.shaderSource(sh, src); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh)); gl.attachShader(prog, sh); }
  gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const U = (n) => gl.getUniformLocation(prog, n);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(prog, 0, "aPos"); gl.vertexAttribPointer(gl.getAttribLocation(prog, "aPos"), 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture();
  let w = 0, h = 0, dpr = 1, ready = false, frame = 0, last = 0, shown = false;
  const cx = { x: 0, v: 0 }, cy = { x: 0, v: 0 }, pull = { x: 0, v: 0 };
  let aim = null, vel = [0, 0], prev = null, client = null, awake = 0, calm = matchMedia("(prefers-reduced-motion: reduce)");

  // The snapshot is a sealed picture: it cannot load files, so images and fonts go in as data: URLs.
  const cache = new Map();
  const dataUrl = (src) => { if (!cache.has(src)) cache.set(src, fetch(src).then((r) => r.blob()).then((b) => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(b); }))); return cache.get(src); };
  let fontCss = null;
  async function fontsCss() {
    if (fontCss === null) fontCss = o.fontCss + (await Promise.all(o.fonts.map(async (f) => `@font-face{font-family:"${f.family}";font-style:${f.style || "normal"};font-weight:${f.weight || "400"};src:url(${await dataUrl(f.src)});}`))).join("");
    return fontCss;
  }
  // Snapshot the card: its HTML, with computed styles written inline, inside an SVG image.
  async function capture() {
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const box = el.getBoundingClientRect(); w = el.offsetWidth; h = el.offsetHeight;      // layout size, before any scaling by a parent
    const zoom = box.width / w, scaled = Math.abs(zoom - 1) > 0.001;                       // a parent may scale the element (a gallery fitted to a small window)
    dpr = Math.min(2, devicePixelRatio || 1) * (scaled ? zoom : 1);
    const copy = el.cloneNode(true);
    const paint = (from, to) => { const cs = getComputedStyle(from); let css = ""; for (const p of cs) css += `${p}:${cs.getPropertyValue(p)};`; to.setAttribute("style", css); [...from.children].forEach((c, i) => paint(c, to.children[i])); };
    const css = await fontsCss().catch(() => o.fontCss);
    const from = [...el.querySelectorAll("img")], to = [...copy.querySelectorAll("img")];
    await Promise.all(to.map(async (img, i) => { const src = from[i].currentSrc || from[i].src; img.removeAttribute("srcset"); if (src && !src.startsWith("data:")) try { img.setAttribute("src", await dataUrl(src)); } catch {} }));
    paint(el, copy); copy.style.margin = "0"; copy.style.opacity = "1"; Object.assign(copy.style, { position: "relative", inset: "auto", transform: "none", transition: "none" });   // never snapshot the hidden state
    const sx = Math.floor(box.left * dpr) / dpr, sy = Math.floor(box.top * dpr) / dpr, fx = scaled ? 0 : box.left - sx, fy = scaled ? 0 : box.top - sy;   // keep the card's sub-pixel phase, so text lands where the page draws it
    const b = o.bleed, tw = w + 2 * b, th = h + 2 * b;                                // room around the card so its shadow comes along
    const xml = new XMLSerializer().serializeToString(copy);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tw * dpr}" height="${th * dpr}" viewBox="0 0 ${tw} ${th}"><foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" style="padding:${b + fy}px ${b}px ${b}px ${b + fx}px;width:${w}px;height:${h}px">${css ? `<style>${css}</style>` : ""}${xml}</div></foreignObject></svg>`;
    const img = new Image(); img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); await img.decode();
    const full = [w + 2 * o.pad, h + 2 * o.pad];   // the canvas is larger again, so the smear can spill
    const host = el.parentElement.getBoundingClientRect();                     // exact, sub-pixel offset, so the copy lands on the card
    Object.assign(canvas.style, scaled ? { left: el.offsetLeft - o.pad + "px", top: el.offsetTop - o.pad + "px" }
      : { left: sx - host.left - el.parentElement.clientLeft - o.pad + "px", top: sy - host.top - el.parentElement.clientTop - o.pad + "px" });
    Object.assign(canvas.style, { width: full[0] + "px", height: full[1] + "px" });
    canvas.width = Math.round(full[0] * dpr); canvas.height = Math.round(full[1] * dpr);
    gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    ready = true;
    if (shown) draw();                         // resizing cleared the canvas: repaint at once, so a refresh never blinks
  }
  function show(on) {                       // the real card is hidden only while its warped copy is on screen
    if (on === shown) return; shown = on;
    el.style.opacity = on ? "0" : ""; canvas.style.visibility = on ? "visible" : "hidden";
  }
  function draw() {
    gl.viewport(0, 0, canvas.width, canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const b = o.bleed;
    gl.uniform2f(U("uSize"), w + 2 * b, h + 2 * b); gl.uniform1f(U("uPad"), o.pad - b); gl.uniform2f(U("uCursor"), cx.x + b, cy.x + b); gl.uniform2f(U("uVel"), vel[0], vel[1]);
    gl.uniform1f(U("uPull"), pull.x); gl.uniform1f(U("uRadius"), o.radius); gl.uniform1f(U("uBulge"), o.bulge); gl.uniform1f(U("uSmear"), o.smear);
    gl.uniform1f(U("uFringe"), o.fringe); gl.uniform1f(U("uJitter"), o.jitter);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function tick(now) {
    frame = 0; if (!ready) return;
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); last = now;
    // Where the pointer is in the card's own units, measured every frame: the card may be sliding or scaling under a still pointer.
    if (client) {
      const box = el.getBoundingClientRect(), z = box.width / el.offsetWidth || 1, p = [(client[0] - box.left) / z, (client[1] - box.top) / z];
      if (prev) { const k = 1 - Math.exp(-dt / 0.07); vel = [vel[0] + ((p[0] - prev[0]) / dt - vel[0]) * k, vel[1] + ((p[1] - prev[1]) / dt - vel[1]) * k]; }   // speed of pointer relative to card
      if (!shown) { cx.x = p[0]; cy.x = p[1]; cx.v = cy.v = 0; }                    // not showing yet: start at the pointer, no fly-in
      prev = aim = p;
    }
    // Field strength from distance to the card: zero beyond `reach`, rising smoothly inside it.
    let field = 0;
    if (aim && !calm.matches && !o.paused) {
      const dx = Math.max(-aim[0], 0, aim[0] - w), dy = Math.max(-aim[1], 0, aim[1] - h), dist = Math.hypot(dx, dy);
      const t = Math.max(0, 1 - dist / o.reach); field = t * t * (3 - 2 * t);
    }
    const near = field > 0, rel = o.paused ? 0.16 : o.release;                       // a paused card lets go quickly
    spring(pull, field * o.polarity, near ? o.response : rel, 1, dt);            // strength never overshoots
    if (aim) { spring(cx, aim[0], near ? o.response : o.release, near ? o.ratio : o.releaseRatio, dt); spring(cy, aim[1], near ? o.response : o.release, near ? o.ratio : o.releaseRatio, dt); }
    const moving = Math.abs(pull.x) > 0.002 || Math.abs(pull.v) > 0.01;                // no pull, no copy: the real card shows
    show(moving);
    if (!moving && settled) { settled(); settled = null; }
    if (moving) { draw(); frame = requestAnimationFrame(tick); }
    else if (performance.now() < awake) frame = requestAnimationFrame(tick);          // asked to keep watching, e.g. while the card slides
    else prev = null;
  }
  const run = () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(tick); } };
  // Keep checking for this many ms even if nothing is showing (call it when the element starts moving on its own).
  function watch(ms = 1000) { awake = Math.max(awake, performance.now() + ms); run(); }
  function onMove(e) { if (e.pointerType !== "mouse") return; client = [e.clientX, e.clientY]; run(); }
  addEventListener("pointermove", onMove, { passive: true });
  capture().then(run);
  // Let go of the card and resolve once the real card is back on screen.
  function settle() { o.paused = true; if (!shown) return Promise.resolve(); return new Promise((r) => { settled = r; run(); }); }
  // Move the effect to another element (same parent), e.g. the new front card of a gallery.
  async function target(next) { show(false); pull.x = pull.v = 0; ready = false; el = next; await capture(); o.paused = false; run(); }
  return { capture, settle, target, watch, state: () => ({ pull: pull.x, cursor: [cx.x, cy.x], shown, ready }), options: o,
    stop() { cancelAnimationFrame(frame); removeEventListener("pointermove", onMove); show(false); canvas.remove(); } };
}
