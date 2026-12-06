import * as THREE from "three";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

/* =========================================================
   QUANDOM — scroll-driven 3D comic site
   ========================================================= */

const TAU = Math.PI * 2;
const SPINS = 4; // one full 360° per story chapter
const canvas = document.getElementById("stage");

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;

const scene = new THREE.Scene();
scene.environmentIntensity = 0.5;
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 100);
camera.position.set(0, 0, 8);

// lights (comic-ish: strong key + colored rims)
scene.add(new THREE.HemisphereLight(0xffffff, 0x4a2bd6, 0.5));
const key = new THREE.DirectionalLight(0xffffff, 1.4);
key.position.set(3, 4, 6);
scene.add(key);
const rimPink = new THREE.PointLight(0xff3d9a, 60, 20);
rimPink.position.set(-4, 1, -2);
scene.add(rimPink);
const rimCyan = new THREE.PointLight(0x28e1ff, 60, 20);
rimCyan.position.set(4, -2, -1);
scene.add(rimCyan);

/* ---------- Rig: everything the scroll controls lives here ---------- */
const rig = new THREE.Group(); // position / scale / tilt
const spinner = new THREE.Group(); // Y spin
rig.add(spinner);
scene.add(rig);

const electrons = [];
const orbit = new THREE.Group();

/* ---------- Sparkle particles ---------- */
const sparkCount = 160;
const sparkGeo = new THREE.BufferGeometry();
const sp = new Float32Array(sparkCount * 3);
for (let i = 0; i < sparkCount; i++) {
  const r = 3 + Math.random() * 5;
  const a = Math.random() * TAU;
  sp[i * 3] = Math.cos(a) * r;
  sp[i * 3 + 1] = (Math.random() - 0.5) * 8;
  sp[i * 3 + 2] = Math.sin(a) * r - 2;
}
sparkGeo.setAttribute("position", new THREE.BufferAttribute(sp, 3));
const sparks = new THREE.Points(
  sparkGeo,
  new THREE.PointsMaterial({ color: 0xffffff, size: 0.06, transparent: true, opacity: 0.8, depthWrite: false })
);
scene.add(sparks);

/* ---------- Load FBX ---------- */
const loaderEl = document.getElementById("loader");
const fillEl = document.getElementById("loader-fill");
const sheenEl = document.getElementById("loader-sheen");
const meniscusEl = document.getElementById("loader-meniscus");
const bubblesEl = document.getElementById("loader-bubbles");
const pctEl = document.getElementById("loader-pct");
let model = null;
let baseScale = 1;

const FLUID_X0 = 30;
const FLUID_SPAN = 340;
let loadTarget = 0;
let loadDisplay = 0;
let fluidT = 0;
let fluidRaf = 0;
let fluidDone = false;

function fluidPath(x, t) {
  // Viscous blob with rippling top/bottom and a sloshy leading meniscus
  const top = 16 + Math.sin(t * 2.1) * 1.6;
  const bot = 84 + Math.cos(t * 1.7) * 1.4;
  const amp = 6 + Math.sin(t * 2.6) * 2.2;
  const tip = x + Math.max(4, Math.min(18, 8 + amp));
  const y1 = 28 + Math.sin(t * 3.3 + 0.4) * amp;
  const y2 = 50 + Math.cos(t * 2.8) * (amp * 0.85);
  const y3 = 72 + Math.sin(t * 3.1 + 1.2) * amp;
  return (
    `M ${FLUID_X0} ${top} ` +
    `L ${x - 10} ${top + Math.sin(t * 2.4) * 2} ` +
    `C ${x + 2} ${y1} ${tip} ${y2} ${x + 2} ${y3} ` +
    `L ${x - 10} ${bot + Math.cos(t * 2.1) * 2} ` +
    `L ${FLUID_X0} ${bot} Z`
  );
}

function meniscusPath(x, t) {
  const amp = 6 + Math.sin(t * 2.6) * 2.2;
  const tip = x + Math.max(4, Math.min(18, 8 + amp));
  const y1 = 28 + Math.sin(t * 3.3 + 0.4) * amp;
  const y2 = 50 + Math.cos(t * 2.8) * (amp * 0.85);
  const y3 = 72 + Math.sin(t * 3.1 + 1.2) * amp;
  return `M ${x - 8} 22 C ${x + 2} ${y1} ${tip} ${y2} ${x + 2} ${y3}`;
}

function placeBubbles(x, t) {
  if (!bubblesEl) return;
  const nodes = bubblesEl.querySelectorAll("circle");
  const maxX = Math.max(FLUID_X0 + 8, x - 12);
  nodes.forEach((c, i) => {
    const phase = t * (1.1 + i * 0.17) + i * 1.7;
    const bx = FLUID_X0 + 10 + ((i * 37 + Math.sin(phase) * 10 + t * (8 + i)) % Math.max(12, maxX - FLUID_X0 - 16));
    const by = 42 + Math.sin(phase * 1.4) * 14 + (i % 3) * 4;
    const visible = bx < x - 6 && loadDisplay > 0.03;
    c.setAttribute("cx", bx.toFixed(1));
    c.setAttribute("cy", by.toFixed(1));
    c.style.opacity = visible ? "" : "0";
  });
}

function tickFluid() {
  fluidRaf = 0;
  fluidT += 0.055;
  // Thick-fluid lag: eases toward target instead of snapping
  const catchUp = fluidDone ? 0.14 : 0.07;
  loadDisplay += (loadTarget - loadDisplay) * catchUp;
  if (Math.abs(loadTarget - loadDisplay) < 0.001) loadDisplay = loadTarget;

  const x = FLUID_X0 + loadDisplay * FLUID_SPAN;
  const d = fluidPath(x, fluidT);
  fillEl.setAttribute("d", d);
  if (sheenEl) sheenEl.setAttribute("d", d);
  if (meniscusEl) {
    meniscusEl.setAttribute("d", loadDisplay > 0.02 ? meniscusPath(x, fluidT) : "");
    meniscusEl.style.opacity = loadDisplay > 0.02 ? "1" : "0";
  }
  placeBubbles(x, fluidT);

  const v = Math.round(loadDisplay * 100);
  pctEl.textContent = v + "%";
  const bar = fillEl.closest(".loader-condom");
  if (bar) bar.setAttribute("aria-valuenow", String(v));

  const stillMoving = Math.abs(loadTarget - loadDisplay) > 0.0015 || (!fluidDone && loadDisplay < 0.995);
  if (stillMoving || !loaderEl.classList.contains("done")) {
    fluidRaf = requestAnimationFrame(tickFluid);
  }
}

function setProgress(p) {
  loadTarget = Math.min(1, Math.max(0, p));
  if (!fluidRaf) fluidRaf = requestAnimationFrame(tickFluid);
}

function toStandard(mat) {
  const m = new THREE.MeshStandardMaterial({
    color: mat.color ? mat.color.clone() : new THREE.Color(0x6a5cff),
    map: mat.map || null,
    normalMap: mat.normalMap || null,
    aoMap: mat.aoMap || null,
    emissive: new THREE.Color(0x000000),
        transparent: mat.transparent,
    opacity: mat.opacity,
    side: THREE.DoubleSide,
    vertexColors: !!mat.vertexColors,
    roughness: 0.45,
    metalness: 0.0,
  });
  [m.map].forEach((t) => t && (t.colorSpace = THREE.SRGBColorSpace));
  return m;
}

const asset = (path) => `${import.meta.env.BASE_URL}${path.replace(/^\//, "")}`;

new FBXLoader().load(
  asset("model.fbx"),
  (obj) => {
    obj.traverse((c) => {
      if (c.isMesh) {
        c.material = Array.isArray(c.material) ? c.material.map(toStandard) : toStandard(c.material);
        c.frustumCulled = false;
      }
    });
    // center + fit to a consistent height
    const box = new THREE.Box3().setFromObject(obj);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    obj.position.sub(center);
    const holder = new THREE.Group();
    holder.add(obj);
    const maxDim = Math.max(size.x, size.y, size.z);
    baseScale = 3.0 / maxDim;
    holder.scale.setScalar(baseScale);
    spinner.add(holder);
    model = holder;
    console.log("[Quandom] model loaded, size:", size.toArray().map((n) => +n.toFixed(2)));
    finishLoading();
  },
  (e) => e.lengthComputable && setProgress(e.loaded / e.total),
  (err) => {
    console.error("FBX failed, using fallback sprite", err);
    const tex = new THREE.TextureLoader().load(asset("quandom.png"));
    tex.colorSpace = THREE.SRGBColorSpace;
    const plane = new THREE.Mesh(
      new THREE.PlaneGeometry(3, 3),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide })
    );
    spinner.add(plane);
    model = plane;
    finishLoading();
  }
);

function finishLoading() {
  fluidDone = true;
  setProgress(1);
  // Let the viscous fill catch up + slosh before dismissing
  setTimeout(() => loaderEl.classList.add("done"), 700);
}

/* ---------- Scroll state ---------- */
const chapters = [...document.querySelectorAll(".chapter")];
const hero = document.getElementById("hero");
const heroInner = hero.querySelector(".hero-inner");
const progressEl = document.querySelector("#progress span");
const hudChapter = document.getElementById("hud-chapter");
const hudDeg = document.getElementById("hud-deg");
const sfxLayer = document.getElementById("sfx-layer");

let targetRot = 0;
let rot = 0;
let scrollFrac = 0;
let currentTheme = -1;
let finaleActive = false;
let lastQuarter = 0;
const mouse = { x: 0, y: 0, sx: 0, sy: 0 };

window.addEventListener("pointermove", (e) => {
  mouse.x = (e.clientX / innerWidth - 0.5) * 2;
  mouse.y = (e.clientY / innerHeight - 0.5) * 2;
});

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const SFX_WORDS = ["WHOOSH!", "SPIN!", "ZOOM!", "BOING!", "QUBIT!", "WOW!", "KAPOW!", "SPOOKY!"];
function spawnSfx(text, x, y) {
  const el = document.createElement("div");
  el.className = "float-sfx";
  el.textContent = text;
  el.style.left = x + "px";
  el.style.top = y + "px";
  el.style.fontSize = 28 + Math.random() * 30 + "px";
  el.style.setProperty("--r", (Math.random() * 30 - 15).toFixed(1) + "deg");
  sfxLayer.appendChild(el);
  setTimeout(() => el.remove(), 1500);
}

function updateScroll() {
  const max = document.documentElement.scrollHeight - innerHeight;
  const y = window.scrollY;
  scrollFrac = max > 0 ? y / max : 0;
  targetRot = scrollFrac * SPINS * TAU;
  progressEl.style.width = scrollFrac * 100 + "%";

  // hero fade
  const heroFade = 1 - smooth(innerHeight * 0.35, innerHeight * 0.85, y);
  heroInner.style.opacity = heroFade;
  heroInner.style.transform = `translateY(${(1 - heroFade) * -60}px)`;
  document.querySelectorAll(".b-hero").forEach((b) => (b.style.opacity = heroFade));

  // chapters
  let theme = 0;
  const mobile = innerWidth < 900;
  chapters.forEach((ch, i) => {
    const rect = ch.getBoundingClientRect();
    const total = rect.height - innerHeight;
    const t = Math.min(1, Math.max(0, -rect.top / total)); // 0..1 inside chapter
    const inView = rect.top < innerHeight * 0.6 && rect.bottom > innerHeight * 0.4;
    const vis = smooth(0.02, 0.22, t) * (1 - smooth(0.82, 0.98, t));
    const side = ch.dataset.side === "left" ? -1 : 1;
    const text = ch.querySelector(".text-col");
    const art = ch.querySelector(".art-col");
    if (mobile) {
      // Slide up from below → stay docked at bottom while sticky → slide out down
      const enterT = smooth(0.0, 0.09, t);
      const enterA = smooth(0.015, 0.11, t);
      const exitT = smooth(0.84, 0.97, t);
      const exitA = smooth(0.82, 0.96, t);
      const rise = Math.min(innerHeight * 0.28, 160);
      const drop = Math.min(innerHeight * 0.34, 190);
      text.style.opacity = enterT < 0.02 ? 0 : 1 - exitT * 0.2;
      art.style.opacity = enterA < 0.02 ? 0 : 1 - exitA * 0.2;
      text.style.transform = `translate3d(0, ${(1 - enterT) * rise + exitT * drop}px, 0)`;
      art.style.transform = `translate3d(0, ${(1 - enterA) * (rise + 18) + exitA * (drop + 16)}px, 0)`;
    } else {
      const vt = smooth(0.0, 0.1, t) * (1 - smooth(0.9, 0.995, t));
      const va = smooth(0.02, 0.14, t) * (1 - smooth(0.88, 0.99, t));
      text.style.opacity = vt;
      art.style.opacity = va;
      text.style.transform = `translate(${side * (1 - vt) * 160}px, ${(t > 0.5 ? -1 : 1) * (1 - vt) * 30}px) rotate(${side * (1 - vt) * -6}deg)`;
      art.style.transform = `translate(${-side * (1 - va) * 200}px, ${(1 - va) * 40}px) rotate(${-side * (1 - va) * 8}deg) scale(${0.8 + va * 0.2})`;
    }
    if (inView && rect.top < innerHeight * 0.5) theme = i + 1;
    ch.dataset.vis = vis.toFixed(2);
  });
  if (rect(hero).bottom < 0 && theme === 0) theme = 1;
  if (theme !== currentTheme) {
    currentTheme = theme;
    document.body.dataset.theme = theme;
    hudChapter.textContent = theme === 0 ? "PROLOGUE" : "CHAPTER " + theme;
    if (theme > 0) spawnSfx(["ZAP!", "PFFFFT!", "KRAKOOM!", "BLOCKED!"][theme - 1], innerWidth * 0.5, innerHeight * 0.35);
  }

  // finale zone
  const finale = document.getElementById("buy").getBoundingClientRect();
  if (finale.top < innerHeight * 0.5) {
    hudChapter.textContent = "FINALE";
    finaleActive = true;
  } else finaleActive = false;
}
function rect(el) { return el.getBoundingClientRect(); }

window.addEventListener("scroll", updateScroll, { passive: true });

/* ---------- Resize ---------- */
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener("resize", () => { resize(); updateScroll(); });
resize();
updateScroll();

/* ---------- Main loop ---------- */
let lastT = performance.now();
const t0 = lastT;
let chapterPose = { x: 0, y: 0, s: 1.15, tiltX: 0 };

function tick() {
  const now = performance.now();
  const dt = Math.min((now - lastT) / 1000, 0.05);
  lastT = now;
  const time = (now - t0) / 1000;
  const mobile = innerWidth < 900;

  // smooth scroll-driven rotation
  rot += (targetRot - rot) * Math.min(1, dt * 6);

  // pose depending on stage
  const th = Math.max(0, currentTheme);
  const poses = mobile
    ? [
        { x: 0, y: -0.1, s: 0.8, tiltX: 0.1 },
        { x: 0, y: 1.25, s: 0.45, tiltX: 0.2 },
        { x: 0, y: 1.25, s: 0.45, tiltX: -0.2 },
        { x: 0, y: 1.25, s: 0.45, tiltX: 0.25 },
        { x: 0, y: 1.25, s: 0.45, tiltX: -0.1 },
      ]
    : [
        { x: 0, y: 0.05, s: 1.0, tiltX: 0.1 },
        { x: 0, y: -0.1, s: 1.0, tiltX: 0.25 },
        { x: 0, y: -0.1, s: 1.05, tiltX: -0.25 },
        { x: 0, y: -0.1, s: 1.0, tiltX: 0.3 },
        { x: 0, y: -0.1, s: 1.1, tiltX: -0.15 },
      ];
  let target = poses[Math.min(th, poses.length - 1)];
  if (finaleActive) target = mobile ? { x: 0, y: 1.9, s: 0.5, tiltX: 0.1 } : { x: 0, y: 1.25, s: 0.62, tiltX: 0.1 };
  const k = Math.min(1, dt * 3);
  chapterPose.x += (target.x - chapterPose.x) * k;
  chapterPose.y += (target.y - chapterPose.y) * k;
  chapterPose.s += (target.s - chapterPose.s) * k;
  chapterPose.tiltX += (target.tiltX - chapterPose.tiltX) * k;

  // finale: bring him closer & bigger
  const finaleT = 0;

  mouse.sx += (mouse.x - mouse.sx) * 0.06;
  mouse.sy += (mouse.y - mouse.sy) * 0.06;
  const mouseAmp = mobile ? 0 : 1;

  rig.position.set(
    chapterPose.x + mouse.sx * 0.15 * mouseAmp,
    chapterPose.y + Math.sin(time * 1.4) * 0.12 - finaleT * 0.4,
    0
  );
  rig.scale.setScalar(chapterPose.s * (1 + finaleT * 0.1));
  rig.rotation.x = chapterPose.tiltX + mouse.sy * 0.15 * mouseAmp + Math.sin(time * 0.9) * 0.04;
  rig.rotation.z = Math.sin(time * 0.7) * 0.04 + Math.sin(rot * 2) * 0.12;
  spinner.rotation.y = rot;

  // scroll "twist" squash & stretch from scroll velocity
  const vel = targetRot - rot;
  const stretch = Math.min(0.12, Math.abs(vel) * 0.02);
  spinner.scale.set(1 - stretch * 0.5, 1 + stretch, 1 - stretch * 0.5);

  // electrons
  electrons.forEach((e, i) => {
    const a = time * e.speed + e.phase + rot * 0.35 * (i % 2 ? -1 : 1);
    e.mesh.position.set(Math.cos(a) * e.r, Math.sin(a) * e.r, 0);
  });
  orbit.rotation.y = rot * 0.25;
  sparks.rotation.y = time * 0.03 + rot * 0.1;

  // HUD degrees + quarter-turn SFX
  const deg = Math.round(((rot % TAU) / TAU) * 360 + 360) % 360;
  hudDeg.textContent = deg + "°";
  const quarter = Math.floor(rot / (TAU / 4));
  if (quarter !== lastQuarter && Math.abs(targetRot - rot) > 0.01) {
    lastQuarter = quarter;
    spawnSfx(
      SFX_WORDS[Math.floor(Math.random() * SFX_WORDS.length)],
      innerWidth * (0.3 + Math.random() * 0.4),
      innerHeight * (0.3 + Math.random() * 0.4)
    );
  }

  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
tick();

/* ---------- Easter egg: click the 3D area → quantum observation ---------- */
window.addEventListener("click", (e) => {
  if (e.target.closest("a, button, .art-frame")) return;
  spawnSfx(["OBSERVED!", "COLLAPSED!", "STOP LOOKING!", "ONLY A TEST!"][Math.floor(Math.random() * 4)], e.clientX, e.clientY);
  targetRot += TAU * 0.25;
});

/* ---------- AI image drop-in helper ----------
   Later: window.setPanelImage(1, "/images/panel1.png")  (1..4)
   or drop files into /public/images and edit IMAGE_SLOTS below. */
const IMAGE_SLOTS = {
  // 1: "/images/panel1.png",
  // 2: "/images/panel2.png",
  // 3: "/images/panel3.png",
  // 4: "/images/panel4.png",
};
window.setPanelImage = (n, src) => {
  const blank = document.querySelectorAll(".art-blank")[n - 1];
  if (!blank) return;
  blank.querySelectorAll("img.filled").forEach((i) => i.remove());
  const img = document.createElement("img");
  img.className = "filled";
  img.src = src;
  blank.appendChild(img);
};
Object.entries(IMAGE_SLOTS).forEach(([n, src]) => window.setPanelImage(+n, src));
