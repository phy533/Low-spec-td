/* ============================================================
   저사양 타워 디펜스 — ALPHA v1.1.0
   Three.js WebGL 3D 모던 밀리터리 타워 디펜스
   (Low-spec FPS 자매 프로젝트 · phy533)
   ============================================================ */
(function () {
'use strict';

var VERSION = 'ALPHA v1.1.0';
var CAM_FOV = 42;

/* ================= 0. 맵 상수 & 경로 ================= */
var T = 2, COLS = 13, ROWS = 9, CX = 6, CZ = 4;
var PATH_CELLS = [[0, 6], [1, 6], [2, 6], [3, 6], [3, 5], [3, 4], [3, 3], [3, 2], [4, 2], [5, 2], [6, 2], [7, 2], [8, 2], [8, 3], [8, 4], [8, 5], [8, 6], [9, 6], [10, 6], [11, 6], [12, 6]];
var PATH_SET = {};
PATH_CELLS.forEach(function (c) { PATH_SET[c[0] + ',' + c[1]] = true; });
var SPAWN_X = -15.6, HQ_X = 14.5, GATE_X = -13.7;
var TARGET = { x: 0.9, z: 0.1 };
var BOUNDS = { minX: -16.4, maxX: 18.7, minZ: -10.3, maxZ: 10.3, maxY: 2.6 };

function cellX(c) { return (c - CX) * T; }
function cellZ(r) { return (r - CZ) * T; }
function keyOf(c, r) { return c + ',' + r; }
function inBounds(c, r) { return c >= 0 && c < COLS && r >= 0 && r < ROWS; }
function isPathCell(c, r) { return !!PATH_SET[c + ',' + r]; }
function isBuildable(c, r) { return inBounds(c, r) && !isPathCell(c, r); }
function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function angLerp(a, b, t) {
  var d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

var PATH_PTS = [], PATH_CUM = [0], PATH_LEN = 0;
(function () {
  PATH_PTS.push({ x: SPAWN_X, z: cellZ(6) });
  for (var i = 0; i < PATH_CELLS.length; i++) PATH_PTS.push({ x: cellX(PATH_CELLS[i][0]), z: cellZ(PATH_CELLS[i][1]) });
  PATH_PTS.push({ x: HQ_X, z: cellZ(6) });
  for (var j = 1; j < PATH_PTS.length; j++) {
    var dx = PATH_PTS[j].x - PATH_PTS[j - 1].x, dz = PATH_PTS[j].z - PATH_PTS[j - 1].z;
    PATH_CUM.push(PATH_CUM[j - 1] + Math.sqrt(dx * dx + dz * dz));
  }
  PATH_LEN = PATH_CUM[PATH_CUM.length - 1];
})();
function pathPos(s, out) {
  if (s < 0) s = 0;
  var i = 1;
  while (i < PATH_CUM.length - 1 && PATH_CUM[i] < s) i++;
  var a = PATH_PTS[i - 1], b = PATH_PTS[i];
  var seg = PATH_CUM[i] - PATH_CUM[i - 1];
  var t = seg > 0 ? (s - PATH_CUM[i - 1]) / seg : 0;
  if (t < 0) t = 0; if (t > 1) t = 1;
  out.x = a.x + (b.x - a.x) * t; out.z = a.z + (b.z - a.z) * t;
  out.dx = seg > 0 ? (b.x - a.x) / seg : 1; out.dz = seg > 0 ? (b.z - a.z) / seg : 0;
  return out;
}

var BUILDABLE_CELLS = [];
for (var rr0 = 0; rr0 < ROWS; rr0++) for (var cc0 = 0; cc0 < COLS; cc0++) if (!isPathCell(cc0, rr0)) BUILDABLE_CELLS.push([cc0, rr0]);

/* ================= 1. 타워 / 적 / 웨이브 정의 ================= */
var TOWER_TYPES = {
  mg: {
    key: 'mg', name: 'MG 포탑', icon: '🔫', cost: 100,
    range: [8.0, 8.8, 9.6], dmg: [7, 11, 18], rate: [6.0, 6.5, 7.0],
    upCost: [0, 80, 130], desc: '빠른 연사 · 단일 대상'
  },
  sniper: {
    key: 'sniper', name: '스나이퍼 타워', icon: '🎯', cost: 180,
    range: [18, 19.5, 21], dmg: [70, 108, 174], rate: [0.55, 0.58, 0.62],
    armorPierce: true,
    upCost: [0, 140, 220], desc: '초장거리 · 고위력 저격'
  },
  missile: {
    key: 'missile', name: '미사일 런처', icon: '🚀', cost: 250,
    range: [11, 12, 13], dmg: [55, 85, 136], rate: [0.7, 0.72, 0.75], splash: 3.2,
    upCost: [0, 200, 320], desc: '범위 폭발 피해'
  },
  laser: {
    key: 'laser', name: '레이저 포탑', icon: '🔆', cost: 380,
    range: [9.5, 10.4, 11.4], dps: [45, 70, 112], slow: 0.25,
    upCost: [0, 300, 480], desc: '연속 관통 빔 · 장갑 둔화'
  }
};
var TOWER_KEYS = ['mg', 'sniper', 'missile', 'laser'];
var PRIORITIES = ['first', 'strong', 'close'];
var PRI_LABEL = { first: '🎯 선두 우선', strong: '💪 강적 우선', close: '📍 근접 우선' };

var ENEMY_TYPES = {
  inf: { name: '보병', hp: 65, speed: 2.3, reward: 10, leak: 1, armor: 0, aimY: 0.62, barY: 1.22 },
  scout: { name: '정찰 유닛', hp: 48, speed: 4.4, reward: 12, leak: 1, armor: 0, aimY: 0.45, barY: 1.12 },
  apc: { name: '장갑차', hp: 320, speed: 1.5, reward: 30, leak: 2, armor: 0.25, aimY: 0.72, barY: 1.5 },
  boss: { name: '보스 탱크', hp: 2800, speed: 0.95, reward: 200, leak: 6, armor: 0.20, aimY: 1.0, barY: 2.4, scale: 1.5, isBoss: true, title: '보스 탱크' },
  bossFinal: { name: '타이탄 탱크', hp: 11000, speed: 0.85, reward: 700, leak: 12, armor: 0.25, aimY: 1.0, barY: 3.0, scale: 2.0, isBoss: true, title: '최종 보스 · 타이탄 탱크' }
};

var WAVES = [
  [{ t: 'inf', n: 10, gap: 0.9, at: 0 }],
  [{ t: 'inf', n: 12, gap: 0.75, at: 0 }, { t: 'scout', n: 6, gap: 0.7, at: 6 }],
  [{ t: 'inf', n: 14, gap: 0.65, at: 0 }, { t: 'scout', n: 8, gap: 0.55, at: 5 }, { t: 'apc', n: 2, gap: 2.4, at: 9 }],
  [{ t: 'inf', n: 12, gap: 0.6, at: 0 }, { t: 'scout', n: 10, gap: 0.5, at: 4 }, { t: 'apc', n: 4, gap: 1.8, at: 8 }],
  [{ t: 'inf', n: 12, gap: 0.7, at: 0 }, { t: 'scout', n: 8, gap: 0.5, at: 4 }, { t: 'apc', n: 4, gap: 1.8, at: 7 }, { t: 'boss', n: 1, gap: 0, at: 11 }, { t: 'inf', n: 8, gap: 0.6, at: 13 }],
  [{ t: 'inf', n: 18, gap: 0.55, at: 0 }, { t: 'scout', n: 12, gap: 0.45, at: 5 }, { t: 'apc', n: 6, gap: 1.5, at: 8 }],
  [{ t: 'inf', n: 16, gap: 0.5, at: 0 }, { t: 'scout', n: 14, gap: 0.4, at: 4 }, { t: 'apc', n: 8, gap: 1.4, at: 8 }],
  [{ t: 'inf', n: 20, gap: 0.45, at: 0 }, { t: 'scout', n: 16, gap: 0.38, at: 4 }, { t: 'apc', n: 10, gap: 1.2, at: 8 }],
  [{ t: 'inf', n: 22, gap: 0.42, at: 0 }, { t: 'scout', n: 18, gap: 0.35, at: 4 }, { t: 'apc', n: 12, gap: 1.1, at: 7 }],
  [{ t: 'inf', n: 20, gap: 0.5, at: 0 }, { t: 'scout', n: 14, gap: 0.4, at: 4 }, { t: 'apc', n: 8, gap: 1.4, at: 8 }, { t: 'bossFinal', n: 1, gap: 0, at: 12 }, { t: 'scout', n: 10, gap: 0.35, at: 14 }, { t: 'inf', n: 12, gap: 0.45, at: 16 }, { t: 'apc', n: 4, gap: 1.5, at: 18 }]
];
function waveDef(n) {
  if (n <= 10) return WAVES[n - 1];
  var k = n - 10;
  var g = [
    { t: 'inf', n: 18 + k * 2, gap: 0.4, at: 0 },
    { t: 'scout', n: 12 + k * 2, gap: 0.32, at: 4 },
    { t: 'apc', n: 6 + Math.floor(k / 2), gap: 1.2, at: 8 }
  ];
  if (k % 5 === 0) g.push({ t: 'bossFinal', n: 1 + Math.floor(k / 10), gap: 4, at: 13 });
  else if (k % 5 === 3) g.push({ t: 'boss', n: 2, gap: 3, at: 12 });
  return g;
}
function hpMulFor(n) { return n <= 10 ? 1 + (n - 1) * 0.07 : 1.63 * Math.pow(1.22, n - 10); }
function rewMulFor(n) { return n <= 10 ? 1 : 1 + 0.04 * (n - 10); }
function clearBonusFor(n) { return 50 + Math.min(n, 10) * 15 + (n > 10 ? 60 : 0); }

/* ================= 2. 게임 상태 ================= */
var S = {
  phase: 'title', time: 0, speed: 1, lives: 20, gold: 400,
  wave: 0, waveActive: false, prepNext: 1, prepTime: 20, prepTotal: 20,
  waveTime: 0, spawnQueue: [], endless: false, kills: 0, leaks: 0,
  selectedCard: null, selectedTower: null, selectedTile: null, hoverTile: null,
  best: 0, muted: false, uiT: 0, anyLaser: false,
  runScore: 0, runWon: false, runWinCounted: false, runCounted: true
};

/* ================= 3. 씬/렌더러 (init에서 생성) ================= */
var canvas, renderer, scene, camera;
var el = {}, cardEls = [];
var G = {}, matCache = {}, basicCache = {};
var Z_AXIS, UP, _v1, _v2, _v3, _pv, _m4, _q1, _f1, _f2, _f3, _f4;
var raycaster, rayPlane;

var towers = [], towersByCell = {}, enemies = [], enemyPools = {}, towerIdSeq = 0;
var projectiles = [], bulletPool = [], missilePool = [];
var flashes = [], flashPool = [], tracers = [], tracerPool = [], booms = [], boomPool = [], smokes = [], smokePool = [];
var hlMesh = null, previewTile = null, rangeRing = null, rangeFill = null, radarDish = null, gateLamps = [], hudGlows = [];
var animT = 0;

var cam = { target: null, az: 0, el: 0.62, zoom: 1, fitDist: 30, dist: 30, shake: 0 };
var CAM_DEFAULTS = { landscape: { az: 0, el: 0.62 }, portrait: { az: Math.PI / 2, el: 0.95 } };
var lastPortrait = null, titleT = 0;

/* ================= 4. 유틸 (Three) ================= */
function lam(color, emissive) {
  var k = color + '|' + (emissive || 0);
  if (!matCache[k]) matCache[k] = new THREE.MeshLambertMaterial({ color: color, emissive: emissive || 0x000000 });
  return matCache[k];
}
function basic(color) {
  var k = 'b' + color;
  if (!basicCache[k]) basicCache[k] = new THREE.MeshBasicMaterial({ color: color });
  return basicCache[k];
}
function addBox(parent, w, h, d, x, y, z, color, emissive) {
  var m = new THREE.Mesh(G.box, lam(color, emissive));
  m.scale.set(w, h, d); m.position.set(x, y, z); parent.add(m); return m;
}
function addCyl(parent, r, h, x, y, z, color, emissive, geo) {
  var m = new THREE.Mesh(geo || G.cyl, lam(color, emissive));
  m.scale.set(r, h, r); m.position.set(x, y, z); parent.add(m); return m;
}
function addSph(parent, r, x, y, z, color, sx, sy, sz) {
  var m = new THREE.Mesh(G.sph, lam(color));
  m.scale.set(r * (sx || 1), r * (sy || 1), r * (sz || 1)); m.position.set(x, y, z); parent.add(m); return m;
}
function addGlow(parent, w, h, d, x, y, z, color) {
  var m = new THREE.Mesh(G.box, basic(color));
  m.scale.set(w, h, d); m.position.set(x, y, z); parent.add(m); return m;
}
function glowMesh(parent, geo, color, r, h, x, y, z) {
  var m = new THREE.Mesh(geo, basic(color));
  m.scale.set(r, h, r); m.position.set(x, y, z); parent.add(m); return m;
}

function initGeos() {
  G = {
    box: new THREE.BoxGeometry(1, 1, 1),
    cyl: new THREE.CylinderGeometry(1, 1, 1, 10),
    cyl6: new THREE.CylinderGeometry(1, 1, 1, 6),
    cone: new THREE.CylinderGeometry(0.12, 1, 1, 8),
    sph: new THREE.SphereGeometry(1, 8, 6),
    oct: new THREE.OctahedronGeometry(1, 0),
    torus: new THREE.TorusGeometry(1, 0.09, 6, 20)
  };
  Z_AXIS = new THREE.Vector3(0, 0, 1);
  UP = new THREE.Vector3(0, 1, 0);
  _v1 = new THREE.Vector3(); _v2 = new THREE.Vector3(); _v3 = new THREE.Vector3();
  _pv = new THREE.Vector3();
  _m4 = new THREE.Matrix4();
  _q1 = new THREE.Quaternion();
  _f1 = new THREE.Vector3(); _f2 = new THREE.Vector3(); _f3 = new THREE.Vector3(); _f4 = new THREE.Vector3();
  raycaster = new THREE.Raycaster();
  rayPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.15);
  cam.target = new THREE.Vector3(TARGET.x, 0, TARGET.z);
}

/* ================= 5. 월드 ================= */
function gridTexture() {
  var cellPx = 80, cw = COLS * cellPx, ch = ROWS * cellPx;
  var cv = document.createElement('canvas'); cv.width = cw; cv.height = ch;
  var g = cv.getContext('2d');
  for (var r = 0; r < ROWS; r++) for (var c = 0; c < COLS; c++) {
    var px = c * cellPx, py = r * cellPx;
    g.fillStyle = ((c + r) & 1) ? '#253423' : '#1f2d1e';
    g.fillRect(px, py, cellPx, cellPx);
    g.fillStyle = 'rgba(255,255,255,0.025)'; g.fillRect(px + 9, py + 9, cellPx - 18, cellPx - 18);
  }
  g.strokeStyle = 'rgba(150,215,155,0.15)'; g.lineWidth = 2;
  for (var c2 = 0; c2 <= COLS; c2++) { g.beginPath(); g.moveTo(c2 * cellPx + 0.5, 0); g.lineTo(c2 * cellPx + 0.5, ch); g.stroke(); }
  for (var r2 = 0; r2 <= ROWS; r2++) { g.beginPath(); g.moveTo(0, r2 * cellPx + 0.5); g.lineTo(cw, r2 * cellPx + 0.5); g.stroke(); }
  g.strokeStyle = 'rgba(125,255,154,0.4)'; g.lineWidth = 6; g.strokeRect(3, 3, cw - 6, ch - 6);
  var tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  try { tex.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); } catch (e) {}
  return tex;
}

function buildRoad() {
  var n = PATH_CELLS.length;
  var road = new THREE.InstancedMesh(new THREE.BoxGeometry(T - 0.07, 0.14, T - 0.07), new THREE.MeshLambertMaterial({ color: 0x3b4046 }), n);
  var curb = new THREE.InstancedMesh(new THREE.BoxGeometry(T + 0.04, 0.07, T + 0.04), new THREE.MeshLambertMaterial({ color: 0x1b211f }), n);
  var dash = new THREE.InstancedMesh(new THREE.BoxGeometry(0.11, 0.02, 0.78), new THREE.MeshBasicMaterial({ color: 0xd9b43f }), n);
  var q = new THREE.Quaternion(), sc = new THREE.Vector3(1, 1, 1), pp = new THREE.Vector3(), eu = new THREE.Euler();
  for (var i = 0; i < n; i++) {
    var c = PATH_CELLS[i][0], r = PATH_CELLS[i][1];
    var x = cellX(c), z = cellZ(r);
    q.identity();
    pp.set(x, 0.035, z); _m4.compose(pp, q, sc); curb.setMatrixAt(i, _m4);
    pp.set(x, 0.09, z); _m4.compose(pp, q, sc); road.setMatrixAt(i, _m4);
    var a = PATH_PTS[i], b = PATH_PTS[i + 2];
    var yaw = Math.atan2(b.x - a.x, b.z - a.z);
    eu.set(0, yaw, 0); q.setFromEuler(eu);
    pp.set(x, 0.175, z); _m4.compose(pp, q, sc); dash.setMatrixAt(i, _m4);
  }
  curb.instanceMatrix.needsUpdate = true; road.instanceMatrix.needsUpdate = true; dash.instanceMatrix.needsUpdate = true;
  curb.frustumCulled = false; road.frustumCulled = false; dash.frustumCulled = false;
  scene.add(curb); scene.add(road); scene.add(dash);
}

function buildGate() {
  var g = new THREE.Group();
  g.position.set(GATE_X, 0, cellZ(6));
  for (var s = -1; s <= 1; s += 2) {
    addBox(g, 0.7, 3.0, 0.7, 0, 1.5, s * 2.2, 0x5b646d);
    addBox(g, 0.95, 0.34, 0.95, 0, 0.17, s * 2.2, 0x343b41);
    addBox(g, 0.74, 0.26, 0.74, 0, 1.15, s * 2.2, 0xe6b422);
    addBox(g, 0.74, 0.26, 0.74, 0, 1.55, s * 2.2, 0x1b1e21);
  }
  addBox(g, 0.86, 0.56, 5.25, 0, 3.12, 0, 0x474f57);
  addGlow(g, 0.2, 0.24, 2.0, -0.44, 3.12, 0, 0xff3b30);
  var l1 = new THREE.Mesh(G.sph, new THREE.MeshBasicMaterial({ color: 0xff5a4a }));
  l1.scale.set(0.16, 0.16, 0.16); l1.position.set(0, 3.52, -2.2); g.add(l1);
  var l2 = new THREE.Mesh(G.sph, new THREE.MeshBasicMaterial({ color: 0xff5a4a }));
  l2.scale.set(0.16, 0.16, 0.16); l2.position.set(0, 3.52, 2.2); g.add(l2);
  gateLamps = [l1, l2];
  // 붉은 에너지 장막
  var veil = new THREE.Mesh(new THREE.PlaneGeometry(3.7, 2.8), new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0.10, side: THREE.DoubleSide, depthWrite: false }));
  veil.rotation.y = Math.PI / 2; veil.position.set(0.05, 1.55, 0); g.add(veil);
  scene.add(g);
}

function buildHQ() {
  var g = new THREE.Group();
  g.position.set(16.35, 0, cellZ(6));
  addBox(g, 4.5, 0.4, 5.4, 0, 0.2, 0, 0x3a434b);                    // 기지 석판
  addBox(g, 2.8, 1.9, 3.2, -0.2, 1.35, 0, 0x59646f);                 // 벙커
  addBox(g, 3.05, 0.25, 3.45, -0.2, 2.42, 0, 0x3d4750);              // 지붕
  addBox(g, 0.08, 1.0, 1.15, -1.63, 1.0, 0, 0x14191d);               // 문
  addGlow(g, 0.1, 1.16, 0.14, -1.63, 1.0, -0.65, 0x49c8ff);          // 문틀 발광
  addGlow(g, 0.1, 1.16, 0.14, -1.63, 1.0, 0.65, 0x49c8ff);
  addGlow(g, 0.1, 0.14, 1.44, -1.63, 1.63, 0, 0x49c8ff);
  addGlow(g, 0.08, 0.22, 2.2, -1.62, 2.05, 0, 0x6fe0ff);             // 창 스트립
  // 관제탑
  addCyl(g, 0.55, 1.7, 0.9, 3.25, 0.95, 0x4b5560);
  addBox(g, 1.15, 0.55, 1.15, 0.9, 4.3, 0.95, 0x5f6b76);
  addGlow(g, 1.19, 0.18, 1.19, 0.9, 4.3, 0.95, 0x49c8ff);
  radarDish = new THREE.Group(); radarDish.position.set(0.9, 4.68, 0.95); g.add(radarDish);
  addCyl(radarDish, 0.07, 0.42, 0, 0.2, 0, 0x9aa4ad);
  var dish = addBox(radarDish, 1.0, 0.5, 0.1, 0.12, 0.52, 0, 0xd3dae0); dish.rotation.x = 0.5;
  // 깃발
  addCyl(g, 0.05, 4.5, -1.5, 2.85, 2.0, 0xb8c0c8);
  addGlow(g, 0.05, 0.55, 0.95, -1.5, 4.78, 2.48, 0x2f8cff);
  // 헬기 착륙장
  addCyl(g, 0.95, 0.08, 1.35, 0.44, -1.65, 0x2b3238);
  addGlow(g, 0.3, 0.035, 0.9, 1.35, 0.49, -1.65, 0x49c8ff);
  addGlow(g, 0.9, 0.035, 0.3, 1.35, 0.49, -1.65, 0x49c8ff);
  // 모서리 바리케이드
  addBox(g, 0.5, 0.5, 0.5, 1.85, 0.65, -2.3, 0x6b5a3a);
  addBox(g, 0.5, 0.5, 0.5, 1.85, 0.65, 2.3, 0x6b5a3a);
  addBox(g, 0.9, 0.22, 0.4, 1.4, 0.55, 2.3, 0x8d8264);
  addBox(g, 0.9, 0.22, 0.4, 1.4, 0.55, -2.3, 0x8d8264);
  scene.add(g);
}

function buildDecor() {
  // 가로등
  var poles = [[-14.6, -10.4], [15.6, -10.4], [-14.6, 10.4], [15.6, 10.4]];
  for (var i = 0; i < poles.length; i++) {
    var p = poles[i];
    addCyl(scene, 0.07, 3.4, p[0], 1.7, p[1], 0x565e66);
    addBox(scene, 0.5, 0.16, 0.26, p[0], 3.4, p[1], 0x2c3238);
    addGlow(scene, 0.36, 0.08, 0.2, p[0], 3.31, p[1], 0xffe9a8);
  }
  // 나무 (침엽수)
  var trees = [[-15.4, -8.4], [-9.6, -11.0], [-3.0, -11.2], [4.2, -11.0], [11.0, -11.1], [17.4, -9.2], [17.8, 9.4], [11.6, 11.1], [3.4, 11.2], [-4.4, 11.1], [-11.0, 11.0], [-16.6, -4.6], [-17.2, 9.0], [17.6, -3.4]];
  for (var j = 0; j < trees.length; j++) {
    var tx = trees[j][0], tz = trees[j][1], s = 0.85 + ((j * 37) % 10) / 22;
    addCyl(scene, 0.09, 0.7, tx, 0.35, tz, 0x4a3b28);
    var c1 = addCyl(scene, 0.62 * s, 1.3 * s, tx, 1.15 * s, tz, 0x1f3a26, 0, G.cone);
    var c2 = addCyl(scene, 0.46 * s, 1.1 * s, tx, 1.95 * s, tz, 0x24452c, 0, G.cone);
  }
  // 바위
  var rocks = [[-14.9, 8.2], [-6.0, -10.3], [8.0, 10.3], [16.6, 7.6], [-15.2, -1.4], [2.0, 10.2]];
  for (var k = 0; k < rocks.length; k++) {
    var rk = rocks[k];
    var rm = new THREE.Mesh(G.oct, lam(0x343b3a)); rm.scale.set(0.5 + (k % 3) * 0.12, 0.32, 0.45); rm.position.set(rk[0], 0.16, rk[1]); rm.rotation.y = k * 1.1; scene.add(rm);
  }
  // 모래주머니 / 상자
  addBox(scene, 0.9, 0.26, 0.42, -14.4, 0.13, -9.4, 0x9c8d66);
  addBox(scene, 0.9, 0.26, 0.42, -14.2, 0.39, -9.4, 0x8f8160);
  addBox(scene, 0.9, 0.26, 0.42, 14.4, 0.13, 9.6, 0x9c8d66);
  addBox(scene, 0.62, 0.62, 0.62, 16.8, 0.31, -9.9, 0x6b5a3a);
  addBox(scene, 0.5, 0.5, 0.5, 16.2, 0.25, 10.2, 0x6b5a3a);
  addBox(scene, 0.5, 0.5, 0.5, -15.6, 0.25, 10.0, 0x6b5a3a);
}

function buildWorld() {
  // 바깥 지면
  var big = new THREE.Mesh(new THREE.PlaneGeometry(240, 180), new THREE.MeshLambertMaterial({ color: 0x0d1612 }));
  big.rotation.x = -Math.PI / 2; big.position.y = -0.06; scene.add(big);

  // 전장 석판
  var plate = new THREE.Mesh(G.box, lam(0x2b3728));
  plate.scale.set(COLS * T + 1.3, 0.5, ROWS * T + 1.3); plate.position.set(0, -0.25, 0); scene.add(plate);

  // 체크무늬 + 그리드
  var field = new THREE.Mesh(new THREE.PlaneGeometry(COLS * T, ROWS * T), new THREE.MeshLambertMaterial({ map: gridTexture() }));
  field.rotation.x = -Math.PI / 2; field.position.y = 0.02; scene.add(field);

  buildRoad();
  buildGate();
  buildHQ();
  buildDecor();

  // 배치 가능 타일 하이라이트 (InstancedMesh 1 드로우콜)
  var hlMat = new THREE.MeshBasicMaterial({ color: 0x35e07a, transparent: true, opacity: 0.22, depthWrite: false });
  hlMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(T - 0.16, 0.03, T - 0.16), hlMat, BUILDABLE_CELLS.length);
  hlMesh.frustumCulled = false; hlMesh.visible = false; hlMesh.renderOrder = 2;
  hlMesh.count = 0;
  scene.add(hlMesh);

  // 미리보기 타일
  previewTile = new THREE.Mesh(new THREE.PlaneGeometry(T - 0.16, T - 0.16), new THREE.MeshBasicMaterial({ color: 0x7dff9a, transparent: true, opacity: 0.4, depthWrite: false }));
  previewTile.rotation.x = -Math.PI / 2; previewTile.position.y = 0.085; previewTile.visible = false; previewTile.renderOrder = 3;
  scene.add(previewTile);

  // 사거리 링
  rangeRing = new THREE.Mesh(new THREE.RingGeometry(0.965, 1, 72), new THREE.MeshBasicMaterial({ color: 0x7dff9a, transparent: true, opacity: 0.65, side: THREE.DoubleSide, depthWrite: false }));
  rangeRing.rotation.x = -Math.PI / 2; rangeRing.position.y = 0.22; rangeRing.visible = false; rangeRing.renderOrder = 4;
  scene.add(rangeRing);
  rangeFill = new THREE.Mesh(new THREE.CircleGeometry(1, 48), new THREE.MeshBasicMaterial({ color: 0x7dff9a, transparent: true, opacity: 0.07, side: THREE.DoubleSide, depthWrite: false }));
  rangeFill.rotation.x = -Math.PI / 2; rangeFill.position.y = 0.21; rangeFill.visible = false; rangeFill.renderOrder = 3;
  scene.add(rangeFill);
}

/* ================= 6. 타워 모델 ================= */
function buildTowerModel(type) {
  var root = new THREE.Group();
  var head = new THREE.Group();
  var muzzle = new THREE.Object3D();
  var extra = {};
  var i, s;

  if (type === 'mg') {
    addCyl(root, 0.8, 0.24, 0, 0.12, 0, 0x5c6944);
    addCyl(root, 0.56, 0.32, 0, 0.36, 0, 0x485234);
    for (i = 0; i < 6; i++) {
      var a = i / 6 * Math.PI * 2 + 0.35;
      var b = addBox(root, 0.38, 0.2, 0.55, Math.cos(a) * 0.74, 0.16, Math.sin(a) * 0.74, 0x9c8d66);
      b.rotation.y = -a + Math.PI / 2;
    }
    head.position.y = 0.6;
    addBox(head, 0.62, 0.34, 0.74, 0, 0.17, 0, 0x353b41);
    addBox(head, 0.32, 0.18, 0.36, 0, 0.42, -0.06, 0x2a2f34);
    addBox(head, 0.16, 0.24, 0.34, 0.4, 0.2, -0.06, 0x9fbf5a);
    for (s = -1; s <= 1; s += 2) {
      var brl = addCyl(head, 0.052, 0.98, s * 0.13, 0.2, 0.72, 0x1e2226);
      brl.rotation.x = Math.PI / 2;
    }
    muzzle.position.set(0, 0.2, 1.22);
    root.add(head); head.add(muzzle);
    extra.ringY = 0.1;
  } else if (type === 'sniper') {
    for (var lx = -1; lx <= 1; lx += 2) for (var lz = -1; lz <= 1; lz += 2) {
      var leg = addBox(root, 0.14, 1.55, 0.14, lx * 0.3, 0.62, lz * 0.3, 0x565c52);
      leg.rotation.z = -lx * 0.2; leg.rotation.x = lz * 0.2;
    }
    addBox(root, 0.96, 0.14, 0.96, 0, 1.3, 0, 0x4a5048);
    addBox(root, 0.84, 0.08, 0.84, 0, 0.55, 0, 0x3c4139);
    head.position.y = 1.4;
    addBox(head, 0.5, 0.3, 0.58, 0, 0.15, 0, 0x39404a);
    addBox(head, 0.24, 0.16, 0.44, 0, 0.4, -0.02, 0x2a2f36);
    addGlow(head, 0.09, 0.09, 0.09, 0, 0.49, 0.2, 0xff4040);
    addBox(head, 0.44, 0.05, 0.14, 0, 0.28, -0.24, 0xd9c18a);
    var brl2 = addCyl(head, 0.05, 1.95, 0, 0.18, 1.12, 0x20252b); brl2.rotation.x = Math.PI / 2;
    var brlTip = addCyl(head, 0.075, 0.22, 0, 0.18, 2.0, 0x20252b); brlTip.rotation.x = Math.PI / 2;
    muzzle.position.set(0, 0.18, 2.16);
    root.add(head); head.add(muzzle);
  } else if (type === 'missile') {
    addBox(root, 1.22, 0.34, 1.22, 0, 0.17, 0, 0x4d5560);
    addBox(root, 0.9, 0.26, 0.9, 0, 0.45, 0, 0x3a414b);
    for (var sx = -1; sx <= 1; sx += 2) for (var sz = -1; sz <= 1; sz += 2) addBox(root, 0.34, 0.24, 0.34, sx * 0.56, 0.12, sz * 0.56, 0x8d8264);
    head.position.y = 0.62;
    addBox(head, 0.5, 0.36, 0.5, 0, 0.18, 0, 0x2f353d);
    var rack = new THREE.Group(); rack.position.set(0, 0.52, 0.05); rack.rotation.x = -0.22; head.add(rack);
    addBox(rack, 0.86, 0.62, 0.86, 0, 0.14, 0, 0x3c434d);
    for (var tx = -1; tx <= 1; tx += 2) for (var ty = 0; ty <= 1; ty++) {
      var tube = addCyl(rack, 0.135, 0.82, tx * 0.22, 0.0 + ty * 0.3, 0.2, 0x262b31); tube.rotation.x = Math.PI / 2;
      var tip = glowMesh(rack, G.cyl, 0xe8482c, 0.12, 0.12, tx * 0.22, 0.0 + ty * 0.3, 0.62); tip.rotation.x = Math.PI / 2;
    }
    var dish2 = addBox(head, 0.42, 0.34, 0.06, 0.1, 1.0, -0.24, 0xcfd6dd); dish2.rotation.x = 0.5;
    muzzle.position.set(0, 0.52, 1.0);
    root.add(head); head.add(muzzle);
  } else if (type === 'laser') {
    addCyl(root, 0.76, 0.4, 0, 0.2, 0, 0x2b3440, 0, G.cyl6);
    glowMesh(root, G.cyl6, 0x35d8ff, 0.62, 0.05, 0, 0.43, 0);
    addCyl(root, 0.3, 0.55, 0, 0.7, 0, 0x3a4552);
    head.position.y = 1.0;
    var ring1 = new THREE.Mesh(G.torus, basic(0x35e0ff)); ring1.rotation.x = Math.PI / 2; ring1.scale.set(0.44, 0.44, 0.44); ring1.position.y = 0.16; head.add(ring1);
    var ring2 = new THREE.Mesh(G.torus, basic(0x8ef4ff)); ring2.rotation.x = Math.PI / 2.7; ring2.scale.set(0.32, 0.32, 0.32); ring2.position.y = 0.16; head.add(ring2);
    var core = new THREE.Mesh(G.oct, basic(0xbff8ff)); core.scale.set(0.24, 0.32, 0.24); core.position.y = 0.16; head.add(core);
    var em = addCyl(head, 0.09, 0.72, 0, 0.16, 0.46, 0x2a333d); em.rotation.x = Math.PI / 2;
    var emTip = new THREE.Mesh(G.sph, basic(0xbff8ff)); emTip.scale.set(0.13, 0.13, 0.13); emTip.position.set(0, 0.16, 0.84); head.add(emTip);
    muzzle.position.set(0, 0.16, 0.92);
    root.add(head); head.add(muzzle);
    extra.rings = [ring1, ring2, core];
  }
  return { root: root, head: head, muzzle: muzzle, extra: extra };
}

function createTower(type, c, r) {
  var def = TOWER_TYPES[type];
  var x = cellX(c), z = cellZ(r);
  var m = buildTowerModel(type);
  var root = m.root;
  root.position.set(x, 0.16, z);
  root.rotation.y = Math.PI;
  scene.add(root);
  var t = {
    id: ++towerIdSeq, type: type, lvl: 0, c: c, r: r, x: x, z: z,
    root: root, head: m.head, muzzle: m.muzzle, extra: m.extra,
    cooldown: 0.15, targetMode: 'first', totalSpent: def.cost, dmgDealt: 0, kills: 0,
    beamCore: null, beamGlow: null, lvlRing: null, firing: false
  };
  if (type === 'laser') {
    t.beamCore = new THREE.Mesh(G.box, new THREE.MeshBasicMaterial({ color: 0x8df4ff, transparent: true, opacity: 0.92, depthWrite: false }));
    t.beamCore.visible = false; t.beamCore.renderOrder = 5; t.beamCore.frustumCulled = false; scene.add(t.beamCore);
    t.beamGlow = new THREE.Mesh(G.box, new THREE.MeshBasicMaterial({ color: 0x2f9dff, transparent: true, opacity: 0.26, depthWrite: false }));
    t.beamGlow.visible = false; t.beamGlow.renderOrder = 4; t.beamGlow.frustumCulled = false; scene.add(t.beamGlow);
  }
  towers.push(t);
  towersByCell[keyOf(c, r)] = t;
  return t;
}

function applyTowerLevelVisual(t) {
  if (t.lvlRing) { t.root.remove(t.lvlRing); t.lvlRing = null; }
  if (t.lvl > 0) {
    var col = t.lvl === 1 ? 0xdfe7ec : 0xffd166;
    var ring = new THREE.Mesh(G.torus, basic(col));
    ring.rotation.x = Math.PI / 2;
    var s = 0.88 + t.lvl * 0.05;
    ring.scale.set(s, s, s * 0.9);
    ring.position.y = 0.09;
    t.root.add(ring); t.lvlRing = ring;
  }
  t.head.scale.setScalar(1 + t.lvl * 0.08);
}

function removeTower(t) {
  scene.remove(t.root);
  if (t.beamCore) { scene.remove(t.beamCore); scene.remove(t.beamGlow); }
  delete towersByCell[keyOf(t.c, t.r)];
  var i = towers.indexOf(t); if (i >= 0) towers.splice(i, 1);
  if (S.selectedTower === t) S.selectedTower = null;
}

function towerStats(t) {
  var def = TOWER_TYPES[t.type], lv = t.lvl;
  return {
    range: def.range[lv],
    dmg: def.dmg ? def.dmg[lv] : 0,
    dps: def.dps ? def.dps[lv] : 0,
    rate: def.rate ? def.rate[lv] : 0,
    splash: def.splash || 0,
    slow: def.slow || 0
  };
}

function statLine(t) {
  var def = TOWER_TYPES[t.type], st = towerStats(t);
  if (t.type === 'mg' || t.type === 'sniper') {
    return '피해 <b>' + st.dmg + '</b> · 연사 <b>' + st.rate + '</b>/초 <br>DPS <b>' + Math.round(st.dmg * st.rate) + '</b> · 사거리 <b>' + st.range.toFixed(1) + '</b>';
  }
  if (t.type === 'missile') {
    return '폭발 피해 <b>' + st.dmg + '</b> (반경 ' + st.splash + ') <br>연사 <b>' + st.rate + '</b>/초 · 사거리 <b>' + st.range.toFixed(1) + '</b>';
  }
  return '빔 초당 피해 <b>' + st.dps + '</b> <br>관통 · 사거리 <b>' + st.range.toFixed(1) + '</b> · 장갑 둔화 <b>' + Math.round(st.slow * 100) + '%</b>';
}

/* ================= 7. 적 모델 ================= */
function buildEnemyModel(type) {
  var g = new THREE.Group();
  if (type === 'inf') {
    var l1 = addBox(g, 0.13, 0.42, 0.15, -0.1, 0.21, 0, 0x39422f);
    var l2 = addBox(g, 0.13, 0.42, 0.15, 0.1, 0.21, 0, 0x39422f);
    addBox(g, 0.36, 0.38, 0.22, 0, 0.59, 0, 0x5a6644);
    addBox(g, 0.32, 0.14, 0.24, 0, 0.65, 0.0, 0xc0392b);
    addSph(g, 0.115, 0, 0.88, 0, 0xd4a585);
    addSph(g, 0.145, 0, 0.94, 0, 0xc0392b, 1, 0.62, 1);
    addBox(g, 0.06, 0.07, 0.62, 0.2, 0.56, 0.2, 0x22262a);
    addBox(g, 0.12, 0.16, 0.12, 0.2, 0.46, 0.02, 0xd4a585);
    return { group: g, legs: [l1, l2] };
  }
  if (type === 'scout') {
    addBox(g, 0.58, 0.2, 1.0, 0, 0.36, 0, 0x767a63);
    addBox(g, 0.46, 0.16, 0.42, 0, 0.53, -0.14, 0x4f5343);
    addBox(g, 0.5, 0.1, 0.16, 0, 0.36, 0.52, 0xd93a26);
    addBox(g, 0.4, 0.1, 0.06, 0, 0.57, 0.1, 0x9fd6ff);
    for (var wx = -1; wx <= 1; wx += 2) for (var wz = -1; wz <= 1; wz += 2) {
      var wh = addCyl(g, 0.19, 0.14, wx * 0.33, 0.19, wz * 0.32, 0x17191b); wh.rotation.z = Math.PI / 2;
    }
    addCyl(g, 0.018, 0.7, -0.18, 0.88, -0.22, 0x2a2d30);
    var tip = new THREE.Mesh(G.sph, basic(0xff4030)); tip.scale.set(0.055, 0.055, 0.055); tip.position.set(-0.18, 1.24, -0.22); g.add(tip);
    return { group: g };
  }
  if (type === 'apc') {
    addBox(g, 0.9, 0.52, 1.56, 0, 0.5, 0, 0x4c5647);
    var front = addBox(g, 0.82, 0.4, 0.55, 0, 0.45, 0.84, 0x434c3f); front.rotation.x = 0.55;
    addBox(g, 0.94, 0.16, 1.1, 0, 0.44, -0.05, 0xb53327);
    for (var wx2 = -1; wx2 <= 1; wx2 += 2) for (var wz2 = -1; wz2 <= 1; wz2++) {
      var wh2 = addCyl(g, 0.23, 0.18, wx2 * 0.5, 0.23, wz2 * 0.52, 0x16181a); wh2.rotation.z = Math.PI / 2;
    }
    addCyl(g, 0.27, 0.2, 0, 0.86, 0.05, 0x39413a, 0, G.cyl6);
    var gun = addCyl(g, 0.055, 0.82, 0, 0.88, 0.6, 0x1f2326); gun.rotation.x = Math.PI / 2;
    addBox(g, 0.1, 0.1, 0.1, 0, 1.0, 0.05, 0xc0392b);
    addCyl(g, 0.02, 0.7, -0.3, 1.1, -0.5, 0x2a2d30);
    return { group: g };
  }
  if (type === 'boss' || type === 'bossFinal') {
    var fin = type === 'bossFinal';
    var hullC = fin ? 0x4a3535 : 0x414c3c;
    var turC = fin ? 0x5c3d3a : 0x4b5745;
    addBox(g, 0.34, 0.42, 2.1, -0.66, 0.24, 0, 0x1c1f1b);
    addBox(g, 0.34, 0.42, 2.1, 0.66, 0.24, 0, 0x1c1f1b);
    addBox(g, 1.26, 0.46, 2.0, 0, 0.55, 0, hullC);
    var glacis = addBox(g, 1.1, 0.3, 0.52, 0, 0.62, 1.06, hullC); glacis.rotation.x = 0.5;
    addBox(g, 1.34, 0.14, 1.7, 0, 0.81, -0.1, 0x2b3329);
    addBox(g, 1.3, 0.1, 0.4, 0, 0.61, -0.55, 0xc02b22);
    addSph(g, 0.58, 0, 0.95, -0.05, turC, 1, 0.62, 1);
    var bb = addCyl(g, 0.09, 1.9, 0, 1.02, 1.05, 0x20252a); bb.rotation.x = Math.PI / 2;
    var bm = addCyl(g, 0.14, 0.3, 0, 1.02, 2.0, 0x20252a); bm.rotation.x = Math.PI / 2;
    var core = new THREE.Mesh(G.oct, basic(fin ? 0xff4030 : 0xff7040)); core.scale.set(0.16, 0.16, 0.16); core.position.set(0, 1.16, -0.25); g.add(core);
    addCyl(g, 0.025, 0.9, -0.45, 1.55, -0.6, 0x2a2d30);
    var lamp = new THREE.Mesh(G.sph, basic(0xff3b30)); lamp.scale.set(0.07, 0.07, 0.07); lamp.position.set(-0.45, 2.02, -0.6); g.add(lamp);
    if (fin) {
      addBox(g, 0.2, 0.36, 1.9, -0.84, 0.5, 0, 0x2b3329);
      addBox(g, 0.2, 0.36, 1.9, 0.84, 0.5, 0, 0x2b3329);
    }
    return { group: g };
  }
  return { group: g };
}

function createEnemyObject(type) {
  var def = ENEMY_TYPES[type];
  var m = buildEnemyModel(type);
  var group = m.group;
  group.visible = false;
  if (def.scale) group.scale.setScalar(def.scale);
  scene.add(group);
  var e = {
    type: type, def: def, group: group, legs: m.legs || null,
    alive: false, x: 0, z: 0, s: 0, hp: 1, maxHp: 1, baseSpeed: 1,
    slowUntil: 0, slowAmt: 0, armor: 0, isBoss: !!def.isBoss, reward: 0, leak: 1,
    aimY: def.aimY * (def.scale || 1), yaw: 0, barBg: null, barFg: null
  };
  if (!def.isBoss) {
    var bg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x000000, transparent: true, opacity: 0.72, depthTest: false, depthWrite: false }));
    var fg = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0x5dff7a, transparent: true, opacity: 1, depthTest: false, depthWrite: false }));
    bg.scale.set(0.92, 0.13, 1); fg.scale.set(0.86, 0.07, 1);
    bg.position.set(0, def.barY, 0); fg.position.set(0, def.barY, 0);
    bg.renderOrder = 30; fg.renderOrder = 31;
    bg.visible = false; fg.visible = false;
    group.add(bg); group.add(fg);
    e.barBg = bg; e.barFg = fg;
  }
  return e;
}

function spawnEnemy(type, hpMul, rewMul) {
  var def = ENEMY_TYPES[type];
  var pool = enemyPools[type] || (enemyPools[type] = []);
  var e = pool.pop();
  if (!e) e = createEnemyObject(type);
  e.alive = true; e.s = 0;
  e.maxHp = Math.round(def.hp * hpMul); e.hp = e.maxHp;
  e.baseSpeed = def.speed; e.armor = def.armor; e.slowUntil = 0; e.slowAmt = 0;
  e.reward = Math.round(def.reward * rewMul); e.leak = def.leak;
  e.x = SPAWN_X; e.z = cellZ(6); e.yaw = Math.PI / 2;
  e.group.visible = true;
  e.group.position.set(e.x, 0.16, e.z);
  e.group.rotation.y = e.yaw;
  if (e.barBg) { e.barBg.visible = false; e.barFg.visible = false; }
  enemies.push(e);
  return e;
}
function retireEnemy(e) {
  e.alive = false; e.group.visible = false;
  if (e.barBg) { e.barBg.visible = false; e.barFg.visible = false; }
  var i = enemies.indexOf(e); if (i >= 0) enemies.splice(i, 1);
  (enemyPools[e.type] || (enemyPools[e.type] = [])).push(e);
}
function countAlive() { return enemies.length; }

function damageEnemy(e, dmg, opts) {
  if (!e.alive) return;
  opts = opts || {};
  var d = dmg;
  if (e.armor > 0) d *= (1 - e.armor * (opts.armorPierce ? 0.5 : 1));
  e.hp -= d;
  if (opts.tower) opts.tower.dmgDealt += d;
  if (e.hp <= 0) killEnemy(e, opts.tower);
}
function killEnemy(e, tower) {
  if (!e.alive) return;
  S.gold += e.reward;
  S.kills++;
  S.runScore += e.reward;
  if (acctSignedIn() && S.runScore > ACC.rec.best_score) {
    ACC.rec.best_score = S.runScore;
    scheduleSync(1500);
  }
  if (tower) tower.kills++;
  spawnBoom(e.x, e.isBoss ? 1.1 * (e.def.scale || 1) : 0.5, e.z, e.isBoss ? 2.2 : 0.45);
  if (e.isBoss) { SFX.boom(); cam.shake = Math.max(cam.shake, 0.4); }
  else SFX.kill();
  addFloater('+' + e.reward, e.x, 1.0, e.z, '#ffd166');
  retireEnemy(e);
  S.uiT = 0; // 패널/카드 갱신 유도
}
function leakEnemy(e) {
  if (!e.alive) return;
  S.lives = Math.max(0, S.lives - e.leak);
  S.leaks++;
  SFX.leak(); cam.shake = Math.max(cam.shake, 0.35);
  addFloater('❤ -' + e.leak, HQ_X - 0.4, 1.6, cellZ(6), '#ff6b6b');
  retireEnemy(e);
  S.uiT = 0;
  if (S.lives <= 0) gameOver();
}

/* ================= 8. 발사체 · 이펙트 ================= */
function spawnFlash(x, y, z, size, color) {
  if (flashes.length > 26) return;
  var s = flashPool.pop();
  if (!s) {
    s = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xffe08a, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending }));
    s.renderOrder = 25;
    scene.add(s);
  }
  s.visible = true; s.position.set(x, y, z);
  s.material.color.setHex(color || 0xffe08a);
  s.material.opacity = 0.95;
  s.scale.set(size, size, 1);
  flashes.push({ sprite: s, life: 0.07, max: 0.07, size: size });
}
function spawnTracer(x0, y0, z0, x1, y1, z1, width) {
  if (tracers.length > 14) return;
  var m = tracerPool.pop();
  if (!m) {
    m = new THREE.Mesh(G.box, new THREE.MeshBasicMaterial({ color: 0xfff1b0, transparent: true, opacity: 0.9, depthWrite: false }));
    m.renderOrder = 6; m.frustumCulled = false; scene.add(m);
  }
  m.visible = true;
  var dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
  var len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.01;
  _v2.set(dx / len, dy / len, dz / len);
  m.quaternion.setFromUnitVectors(Z_AXIS, _v2);
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  m.scale.set(width || 0.05, width || 0.05, len);
  m.material.opacity = 0.9;
  tracers.push({ mesh: m, life: 0.14, max: 0.14 });
}
function spawnBoom(x, y, z, size) {
  if (booms.length > 16) return;
  var m = boomPool.pop();
  if (!m) {
    m = new THREE.Mesh(G.sph, new THREE.MeshBasicMaterial({ color: 0xffb040, transparent: true, opacity: 0.85, depthWrite: false }));
    m.renderOrder = 8; scene.add(m);
  }
  m.visible = true; m.position.set(x, y, z);
  m.scale.set(size * 0.3, size * 0.3, size * 0.3);
  m.material.color.setHex(0xffd070); m.material.opacity = 0.9;
  booms.push({ mesh: m, life: 0.38, max: 0.38, size: size });
}
function spawnSmoke(x, y, z, size) {
  if (smokes.length > 26) return;
  var m = smokePool.pop();
  if (!m) {
    m = new THREE.Mesh(G.sph, new THREE.MeshBasicMaterial({ color: 0xb9c0c4, transparent: true, opacity: 0.5, depthWrite: false }));
    scene.add(m);
  }
  m.visible = true;
  m.position.set(x + (Math.random() - 0.5) * 0.16, y + (Math.random() - 0.5) * 0.16, z + (Math.random() - 0.5) * 0.16);
  m.scale.set(size, size, size);
  m.material.opacity = 0.5;
  smokes.push({ mesh: m, life: 0.42, max: 0.42, size: size });
}
function updateEffects(dt) {
  var i, f, k, sc;
  for (i = flashes.length - 1; i >= 0; i--) {
    f = flashes[i]; f.life -= dt;
    if (f.life <= 0) { f.sprite.visible = false; flashPool.push(f.sprite); flashes.splice(i, 1); continue; }
    k = f.life / f.max;
    f.sprite.material.opacity = 0.95 * k;
    sc = f.size * (1.25 - 0.45 * k); f.sprite.scale.set(sc, sc, 1);
  }
  for (i = tracers.length - 1; i >= 0; i--) {
    var tr = tracers[i]; tr.life -= dt;
    if (tr.life <= 0) { tr.mesh.visible = false; tracerPool.push(tr.mesh); tracers.splice(i, 1); continue; }
    tr.mesh.material.opacity = 0.9 * (tr.life / tr.max);
  }
  for (i = booms.length - 1; i >= 0; i--) {
    var b = booms[i]; b.life -= dt;
    if (b.life <= 0) { b.mesh.visible = false; boomPool.push(b.mesh); booms.splice(i, 1); continue; }
    var bk = b.life / b.max, p = 1 - bk;
    var bs = b.size * (0.3 + 0.7 * Math.sqrt(p));
    b.mesh.scale.set(bs, bs, bs);
    b.mesh.material.opacity = 0.9 * bk * bk;
  }
  for (i = smokes.length - 1; i >= 0; i--) {
    var sm = smokes[i]; sm.life -= dt;
    if (sm.life <= 0) { sm.mesh.visible = false; smokePool.push(sm.mesh); smokes.splice(i, 1); continue; }
    var sk = sm.life / sm.max;
    var ss = sm.size * (1 + (1 - sk) * 1.8);
    sm.mesh.scale.set(ss, ss, ss);
    sm.mesh.material.opacity = 0.42 * sk;
    sm.mesh.position.y += dt * 0.7;
  }
}

function fireBullet(t, mw, target, dmg) {
  var m = bulletPool.pop();
  if (!m) {
    m = new THREE.Mesh(G.box, basic(0xffe36a));
    m.frustumCulled = false;
    scene.add(m);
  }
  m.visible = true; m.scale.set(0.07, 0.07, 0.62); m.position.copy(mw);
  projectiles.push({ kind: 'bullet', mesh: m, x: mw.x, y: mw.y, z: mw.z, target: target, owner: t, speed: 62, dmg: dmg, armorPierce: false });
}
function fireMissile(t, mw, target, dmg, splash) {
  var m = missilePool.pop();
  if (!m) {
    m = new THREE.Group();
    var body = new THREE.Mesh(G.cyl, lam(0xd9dee3)); body.scale.set(0.075, 0.44, 0.075); body.rotation.x = Math.PI / 2; m.add(body);
    var nose = new THREE.Mesh(G.cone, lam(0xe0482c)); nose.scale.set(0.075, 0.22, 0.075); nose.rotation.x = Math.PI / 2; nose.position.z = 0.3; m.add(nose);
    var ex = new THREE.Mesh(G.sph, basic(0xffb040)); ex.scale.set(0.1, 0.1, 0.16); ex.position.z = -0.3; m.add(ex);
    scene.add(m);
  }
  m.visible = true; m.position.copy(mw);
  var dx = target.x - mw.x, dz = target.z - mw.z, dy = target.aimY - mw.y;
  var d0 = Math.max(0.6, Math.sqrt(dx * dx + dz * dz + dy * dy));
  projectiles.push({
    kind: 'missile', mesh: m, x: mw.x, y: mw.y, z: mw.z, px: mw.x, py: mw.y, pz: mw.z,
    target: target, owner: t, speed: 15, dmg: dmg, splash: splash,
    tx: target.x, ty: target.aimY, tz: target.z, d0: d0, prog: 0, smokeT: 0, startY: mw.y
  });
}
function killProjectileAt(i) {
  var p = projectiles[i];
  p.mesh.visible = false;
  if (p.kind === 'bullet') bulletPool.push(p.mesh); else missilePool.push(p.mesh);
  projectiles.splice(i, 1);
}
function explodeMissile(p) {
  var x = p.tx, z = p.tz;
  spawnBoom(x, 0.85, z, p.splash * 0.62);
  SFX.boom(); cam.shake = Math.max(cam.shake, 0.16);
  var hits = [], i, e, d;
  for (i = 0; i < enemies.length; i++) {
    e = enemies[i]; if (!e.alive) continue;
    d = Math.sqrt((e.x - x) * (e.x - x) + (e.z - z) * (e.z - z));
    if (d <= p.splash) hits.push({ e: e, k: 1 - 0.45 * (d / p.splash) });
  }
  for (i = 0; i < hits.length; i++) {
    if (hits[i].e.alive) damageEnemy(hits[i].e, p.dmg * hits[i].k, { tower: p.owner });
  }
}
function updateProjectiles(dt) {
  for (var i = projectiles.length - 1; i >= 0; i--) {
    var p = projectiles[i];
    if (p.kind === 'bullet') {
      var e = p.target;
      if (!e || !e.alive) { killProjectileAt(i); continue; }
      var tx = e.x, ty = e.aimY, tz = e.z;
      var dx = tx - p.x, dy = ty - p.y, dz = tz - p.z;
      var dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      var step = p.speed * dt;
      if (dist <= step + 0.2) {
        spawnFlash(tx, ty, tz, 0.38, 0xfff2b0);
        damageEnemy(e, p.dmg, { tower: p.owner, armorPierce: p.armorPierce });
        killProjectileAt(i); continue;
      }
      var nx = p.x + dx / dist * step, ny = p.y + dy / dist * step, nz = p.z + dz / dist * step;
      _v2.set(dx / dist, dy / dist, dz / dist);
      p.mesh.quaternion.setFromUnitVectors(Z_AXIS, _v2);
      p.mesh.position.set(nx, ny, nz);
      p.x = nx; p.y = ny; p.z = nz;
    } else if (p.kind === 'missile') {
      var e2 = p.target;
      if (e2 && e2.alive) { p.tx = e2.x; p.ty = e2.aimY; p.tz = e2.z; }
      var dx2 = p.tx - p.x, dz2 = p.tz - p.z, dy2 = p.ty - p.y;
      var dist2 = Math.sqrt(dx2 * dx2 + dy2 * dy2 + dz2 * dz2);
      var step2 = p.speed * dt;
      if (dist2 <= step2 + 0.25) { explodeMissile(p); killProjectileAt(i); continue; }
      p.px = p.x; p.py = p.y; p.pz = p.z;
      p.prog = Math.min(1, p.prog + step2 / p.d0);
      p.x += dx2 / dist2 * step2; p.z += dz2 / dist2 * step2;
      var baseY = p.startY + (p.ty - p.startY) * p.prog;
      p.y = baseY + Math.sin(p.prog * Math.PI) * 2.2;
      p.mesh.position.set(p.x, p.y, p.z);
      _v2.set(p.x - p.px, p.y - p.py + 0.0001, p.z - p.pz).normalize();
      p.mesh.quaternion.setFromUnitVectors(Z_AXIS, _v2);
      p.smokeT -= dt;
      if (p.smokeT <= 0) { p.smokeT = 0.055; spawnSmoke(p.x, p.y, p.z, 0.15); }
    }
  }
}

/* ================= 9. 사운드 ================= */
var SFX = {
  ctx: null, master: null, muted: false, last: {}, noiseBuf: null,
  ensure: function () {
    if (this.ctx) { if (this.ctx.state === 'suspended') { try { this.ctx.resume(); } catch (e) {} } return; }
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain(); this.master.gain.value = this.muted ? 0 : 0.5; this.master.connect(this.ctx.destination);
      var len = Math.floor(this.ctx.sampleRate * 0.7);
      var buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      var d = buf.getChannelData(0);
      for (var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    } catch (e) { this.ctx = null; }
  },
  setMuted: function (m) { this.muted = m; if (this.master) { try { this.master.gain.value = m ? 0 : 0.5; } catch (e) {} } },
  throttle: function (key, ms) { var t = performance.now(); if ((this.last[key] || 0) + ms > t) return true; this.last[key] = t; return false; },
  tone: function (f0, f1, dur, type, vol, delay) {
    if (!this.ctx || this.muted) return;
    try {
      var c = this.ctx, t = c.currentTime + (delay || 0);
      var o = c.createOscillator(), g = c.createGain();
      o.type = type || 'sine';
      o.frequency.setValueAtTime(Math.max(1, f0), t);
      if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, vol || 0.2), t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(this.master); o.start(t); o.stop(t + dur + 0.04);
    } catch (e) {}
  },
  noise: function (dur, f0, f1, vol, q, delay, type) {
    if (!this.ctx || this.muted || !this.noiseBuf) return;
    try {
      var c = this.ctx, t = c.currentTime + (delay || 0);
      var s = c.createBufferSource(); s.buffer = this.noiseBuf; s.loop = true;
      var flt = c.createBiquadFilter(); flt.type = type || 'lowpass';
      flt.frequency.setValueAtTime(f0, t);
      if (f1) flt.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      flt.Q.value = q || 0.8;
      var g = c.createGain();
      g.gain.setValueAtTime(Math.max(0.0002, vol || 0.2), t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(flt); flt.connect(g); g.connect(this.master);
      s.start(t, Math.random() * 0.3); s.stop(t + dur + 0.04);
    } catch (e) {}
  },
  mg: function () { if (this.throttle('mg', 68)) return; this.noise(0.06, 2600, 800, 0.11, 1.2, 0, 'bandpass'); this.tone(180, 70, 0.05, 'square', 0.05); },
  sniper: function () { if (this.throttle('sniper', 50)) return; this.noise(0.16, 5200, 500, 0.24, 0.9); this.tone(320, 40, 0.16, 'sawtooth', 0.1); },
  missile: function () { if (this.throttle('msl', 60)) return; this.noise(0.45, 500, 2400, 0.16, 0.7, 0, 'bandpass'); this.tone(160, 520, 0.35, 'sawtooth', 0.05); },
  boom: function () { if (this.throttle('boom', 55)) return; this.noise(0.5, 380, 60, 0.36, 0.6); this.tone(120, 30, 0.4, 'sine', 0.24); },
  laser: function () { if (this.throttle('laser', 110)) return; this.tone(1400, 1080, 0.09, 'sawtooth', 0.035); },
  kill: function () { if (this.throttle('kill', 55)) return; this.noise(0.18, 900, 150, 0.14, 0.7); this.tone(240, 90, 0.12, 'triangle', 0.08); },
  build: function () { this.tone(440, 440, 0.07, 'triangle', 0.16); this.tone(660, 660, 0.09, 'triangle', 0.16, 0.08); this.noise(0.12, 900, 300, 0.1); },
  upgrade: function () { var f = [523, 659, 784, 1046]; for (var i = 0; i < f.length; i++) this.tone(f[i], f[i], 0.09, 'triangle', 0.14, i * 0.06); },
  sell: function () { this.tone(880, 660, 0.08, 'square', 0.08); this.tone(1320, 990, 0.1, 'square', 0.06, 0.07); },
  err: function () { this.tone(140, 110, 0.14, 'square', 0.1); },
  click: function () { this.tone(700, 700, 0.03, 'square', 0.05); },
  waveStart: function () { this.tone(330, 330, 0.16, 'sawtooth', 0.1); this.tone(440, 440, 0.18, 'sawtooth', 0.1, 0.17); },
  alarm: function () { for (var i = 0; i < 3; i++) { this.tone(620, 620, 0.18, 'sawtooth', 0.1, i * 0.3); this.tone(440, 440, 0.18, 'sawtooth', 0.1, i * 0.3 + 0.15); } },
  waveClear: function () { var f = [660, 880, 1100]; for (var i = 0; i < f.length; i++) this.tone(f[i], f[i], 0.12, 'triangle', 0.13, i * 0.08); },
  leak: function () { this.tone(220, 110, 0.25, 'sawtooth', 0.16); },
  victory: function () { var f = [523, 659, 784, 1046, 1318]; for (var i = 0; i < f.length; i++) this.tone(f[i], f[i], 0.18, 'triangle', 0.14, i * 0.1); },
  defeat: function () { var f = [392, 330, 262, 196]; for (var i = 0; i < f.length; i++) this.tone(f[i], f[i] * 0.9, 0.28, 'sawtooth', 0.13, i * 0.18); }
};

/* ================= 10. 게임 로직 ================= */
function findTarget(t, range) {
  var best = null, bestScore = -Infinity, r2 = range * range;
  for (var i = 0; i < enemies.length; i++) {
    var e = enemies[i]; if (!e.alive) continue;
    var dx = e.x - t.x, dz = e.z - t.z, d2 = dx * dx + dz * dz;
    if (d2 > r2) continue;
    var score;
    if (t.targetMode === 'strong') score = e.hp;
    else if (t.targetMode === 'close') score = -d2;
    else score = e.s;
    if (score > bestScore) { bestScore = score; best = e; }
  }
  return best;
}

function setBeam(t, fx, fy, fz, ex, ez, on, lv) {
  if (!t.beamCore) return;
  if (!on) { if (t.firing) { t.firing = false; t.beamCore.visible = false; t.beamGlow.visible = false; } return; }
  t.firing = true;
  var dx = ex - fx, dz = ez - fz;
  var len = Math.sqrt(dx * dx + dz * dz) || 0.1;
  _v2.set(dx / len, 0, dz / len);
  _q1.setFromUnitVectors(Z_AXIS, _v2);
  var coreW = 0.1 + lv * 0.035, glowW = 0.3 + lv * 0.06;
  t.beamCore.visible = true; t.beamGlow.visible = true;
  t.beamCore.quaternion.copy(_q1); t.beamGlow.quaternion.copy(_q1);
  t.beamCore.position.set((fx + ex) / 2, fy, (fz + ez) / 2);
  t.beamGlow.position.set((fx + ex) / 2, fy, (fz + ez) / 2);
  t.beamCore.scale.set(coreW, coreW, len);
  t.beamGlow.scale.set(glowW, glowW, len);
  t.beamCore.material.opacity = 0.78 + 0.18 * Math.random();
}

function updateTowers(dt) {
  var anyLaser = false;
  for (var i = 0; i < towers.length; i++) {
    var t = towers[i];
    var def = TOWER_TYPES[t.type];
    var lv = t.lvl;
    var range = def.range[lv];
    t.cooldown -= dt;
    if (t.type === 'laser') {
      var target = findTarget(t, range);
      if (target) {
        anyLaser = true;
        var yaw = Math.atan2(target.x - t.x, target.z - t.z);
        t.head.rotation.y = angLerp(t.head.rotation.y, yaw, Math.min(1, dt * 9));
        t.muzzle.getWorldPosition(_v1);
        var bdx = target.x - _v1.x, bdz = target.z - _v1.z;
        var bv = Math.sqrt(bdx * bdx + bdz * bdz) || 1; bdx /= bv; bdz /= bv;
        var endX = _v1.x + bdx * range, endZ = _v1.z + bdz * range;
        setBeam(t, _v1.x, _v1.y, _v1.z, endX, endZ, true, lv);
        var hits = [], j, e, ex, ez, proj, perp;
        for (j = 0; j < enemies.length; j++) {
          e = enemies[j]; if (!e.alive) continue;
          ex = e.x - _v1.x; ez = e.z - _v1.z;
          proj = ex * bdx + ez * bdz;
          if (proj < -0.5 || proj > range + 0.5) continue;
          perp = Math.abs(ex * bdz - ez * bdx);
          if (perp > 0.8 + (e.def.scale ? 0.5 : 0)) continue;
          hits.push(e);
        }
        for (var h = 0; h < hits.length; h++) {
          var he = hits[h]; if (!he.alive) continue;
          var mult = (he === target) ? 1 : 0.6;
          if (he.armor > 0 || he.isBoss) { he.slowUntil = S.time + 0.75; he.slowAmt = def.slow; }
          damageEnemy(he, def.dps[lv] * dt * mult, { tower: t });
          if (!he.alive) anyLaser = anyLaser;
        }
      } else {
        setBeam(t, 0, 0, 0, 0, 0, false, lv);
      }
      continue;
    }
    var tgt = findTarget(t, range);
    if (!tgt) continue;
    var yaw2 = Math.atan2(tgt.x - t.x, tgt.z - t.z);
    t.head.rotation.y = angLerp(t.head.rotation.y, yaw2, Math.min(1, dt * 14));
    if (t.cooldown > 0) continue;
    if (t.type === 'mg') {
      t.cooldown = 1 / def.rate[lv];
      t.muzzle.getWorldPosition(_v1);
      fireBullet(t, _v1, tgt, def.dmg[lv]);
      spawnFlash(_v1.x, _v1.y, _v1.z, 0.5, 0xffe08a);
      SFX.mg();
    } else if (t.type === 'sniper') {
      t.cooldown = 1 / def.rate[lv];
      t.muzzle.getWorldPosition(_v1);
      var tx0 = tgt.x, ty0 = tgt.aimY, tz0 = tgt.z;
      damageEnemy(tgt, def.dmg[lv], { tower: t, armorPierce: true });
      spawnFlash(_v1.x, _v1.y, _v1.z, 0.85, 0xfff0b0);
      spawnTracer(_v1.x, _v1.y, _v1.z, tx0, ty0, tz0, 0.055);
      SFX.sniper();
    } else if (t.type === 'missile') {
      t.cooldown = 1 / def.rate[lv];
      t.muzzle.getWorldPosition(_v1);
      fireMissile(t, _v1, tgt, def.dmg[lv], def.splash);
      spawnFlash(_v1.x, _v1.y, _v1.z, 0.7, 0xffc070);
      SFX.missile();
    }
  }
  if (anyLaser) SFX.laser();
  S.anyLaser = anyLaser;
}

var _pp = { x: 0, z: 0, dx: 1, dz: 0 };
function updateEnemies(dt) {
  for (var i = enemies.length - 1; i >= 0; i--) {
    var e = enemies[i];
    if (!e.alive) continue;
    var sp = e.baseSpeed;
    if (e.slowUntil > S.time) sp *= (1 - e.slowAmt);
    e.s += sp * dt;
    if (e.s >= PATH_LEN) { leakEnemy(e); continue; }
    pathPos(e.s, _pp);
    e.x = _pp.x; e.z = _pp.z;
    var bob = 0;
    if (e.type === 'inf') bob = Math.abs(Math.sin(S.time * 9 + e.s * 1.7)) * 0.045;
    else if (e.type === 'scout') bob = Math.sin(S.time * 20 + e.s) * 0.012;
    e.group.position.set(e.x, 0.16 + bob, e.z);
    var yaw = Math.atan2(_pp.dx, _pp.dz);
    e.yaw = angLerp(e.yaw, yaw, Math.min(1, dt * 9));
    e.group.rotation.y = e.yaw;
    if (e.legs) {
      var sw = Math.sin(S.time * 10 + e.s * 2.2) * 0.5;
      e.legs[0].rotation.x = sw; e.legs[1].rotation.x = -sw;
    }
    if (e.barFg) {
      var frac = Math.max(0, e.hp / e.maxHp);
      var show = frac < 0.999;
      if (e.barBg.visible !== show) { e.barBg.visible = show; e.barFg.visible = show; }
      if (show) {
        e.barFg.scale.x = 0.86 * Math.max(0.001, frac);
        e.barFg.material.color.setHSL(0.33 * frac, 0.9, 0.55);
      }
    }
  }
}

function startWave(n) {
  S.wave = n; S.waveActive = true; S.waveTime = 0;
  var groups = waveDef(n);
  var hpMul = hpMulFor(n), rewMul = rewMulFor(n);
  var q = [];
  for (var i = 0; i < groups.length; i++) {
    var g = groups[i];
    for (var k = 0; k < g.n; k++) q.push({ t: g.at + k * g.gap, type: g.t, hpMul: hpMul, rewMul: rewMul });
  }
  q.sort(function (a, b) { return a.t - b.t; });
  S.spawnQueue = q;
  toast('WAVE ' + n + (n > 10 ? ' · ENDLESS' : '') + ' 시작!', 1500);
  if (n === 10 || n % 5 === 0) SFX.alarm(); else SFX.waveStart();
  S.uiT = 0;
  updateHUD(true);
  acctOnWaveStart();
}

function onWaveClear() {
  var n = S.wave;
  S.waveActive = false;
  var bonus = clearBonusFor(n);
  S.gold += bonus;
  S.runScore += bonus;
  S.prepNext = n + 1;
  S.prepTime = 12; S.prepTotal = 12;
  SFX.waveClear();
  if (n === 10 && !S.endless) {
    S.endless = true; SFX.victory();
    toast('🏆 WAVE 10 클리어! +' + bonus + 'G — 엔드리스 모드 돌입!', 2800);
  } else {
    toast('WAVE ' + n + ' 클리어! +' + bonus + 'G', 1600);
  }
  if (n > S.best) { S.best = n; saveBest(); }
  acctOnWaveClear(n);
  S.uiT = 0;
  updateHUD(true);
}
function saveBest() { try { localStorage.setItem('lowtd_best', String(S.best)); } catch (e) {} }

function updateGame(dt) {
  S.time += dt;
  animT += dt;
  if (radarDish) radarDish.rotation.y += dt * 1.4;
  if (gateLamps.length) {
    var blink = (Math.floor(animT * 2.4) & 1) === 0;
    gateLamps[0].visible = blink; gateLamps[1].visible = blink;
  }
  // 레이저 링 회전
  for (var ti = 0; ti < towers.length; ti++) {
    var tw = towers[ti];
    if (tw.extra && tw.extra.rings) {
      tw.extra.rings[0].rotation.z += dt * 2.2;
      tw.extra.rings[1].rotation.z -= dt * 3.1;
      tw.extra.rings[2].rotation.y += dt * 1.6;
    }
  }
  if (!S.waveActive) {
    S.prepTime -= dt;
    if (S.prepTime <= 0) startWave(S.prepNext);
  } else {
    S.waveTime += dt;
    var q = S.spawnQueue;
    while (q.length && q[0].t <= S.waveTime) {
      var ev = q.shift();
      spawnEnemy(ev.type, ev.hpMul, ev.rewMul);
    }
  }
  updateEnemies(dt);
  updateTowers(dt);
  updateProjectiles(dt);
  updateEffects(dt);
  if (S.waveActive && S.spawnQueue.length === 0 && countAlive() === 0) onWaveClear();
}

function gameOver() {
  if (S.phase === 'over') return;
  S.phase = 'over';
  S.waveActive = false; S.spawnQueue = [];
  S.selectedCard = null; S.selectedTower = null; S.selectedTile = null;
  if (S.wave > S.best) { S.best = S.wave; saveBest(); }
  finalizeRun();
  el.endTitle.textContent = '☠ 기지 함락!';
  el.endStats.textContent = '도달: WAVE ' + S.wave + (S.wave > 10 ? ' (ENDLESS)' : '') + ' · 처치 ' + S.kills + ' · 점수 ' + fmtNum(S.runScore) + ' · 남은 골드 ' + Math.floor(S.gold) + 'G';
  showScreen('endScreen');
  SFX.defeat();
  S.uiT = 0;
  updateSelectionVisuals(); refreshPanel();
}

function clearField() {
  var i;
  for (i = towers.length - 1; i >= 0; i--) { var t = towers[i]; scene.remove(t.root); if (t.beamCore) { scene.remove(t.beamCore); scene.remove(t.beamGlow); } }
  towers.length = 0; towersByCell = {};
  for (i = 0; i < enemies.length; i++) {
    var e = enemies[i]; e.alive = false; e.group.visible = false;
    if (e.barBg) { e.barBg.visible = false; e.barFg.visible = false; }
    (enemyPools[e.type] || (enemyPools[e.type] = [])).push(e);
  }
  enemies.length = 0;
  for (i = 0; i < projectiles.length; i++) { var p = projectiles[i]; p.mesh.visible = false; (p.kind === 'bullet' ? bulletPool : missilePool).push(p.mesh); }
  projectiles.length = 0;
  for (i = 0; i < flashes.length; i++) { flashes[i].sprite.visible = false; flashPool.push(flashes[i].sprite); } flashes.length = 0;
  for (i = 0; i < tracers.length; i++) { tracers[i].mesh.visible = false; tracerPool.push(tracers[i].mesh); } tracers.length = 0;
  for (i = 0; i < booms.length; i++) { booms[i].mesh.visible = false; boomPool.push(booms[i].mesh); } booms.length = 0;
  for (i = 0; i < smokes.length; i++) { smokes[i].mesh.visible = false; smokePool.push(smokes[i].mesh); } smokes.length = 0;
}

function resetGame() {
  clearField();
  S.phase = 'playing';
  S.time = 0; S.speed = 1;
  S.lives = 20; S.gold = 400;
  S.wave = 0; S.endless = false; S.waveActive = false;
  S.prepNext = 1; S.prepTime = 20; S.prepTotal = 20;
  S.spawnQueue = []; S.waveTime = 0;
  S.kills = 0; S.leaks = 0;
  S.runScore = 0; S.runWon = false; S.runWinCounted = false; S.runCounted = false;
  S.selectedCard = null; S.selectedTower = null; S.selectedTile = null; S.hoverTile = null;
  S.uiT = 0; cam.shake = 0;
  el.btnSpeed.textContent = '1×'; el.btnSpeed.classList.remove('act');
  updateSelectionVisuals(); refreshPanel();
  updateHUD(true);
}

function startGame() {
  SFX.ensure(); SFX.click();
  finalizeRun();
  resetGame();
  showScreen(null);
  resetCamera();
  toast('전장 준비! 타워를 배치하세요', 1800);
}

function toTitle() {
  finalizeRun();
  clearField();
  S.phase = 'title';
  S.selectedCard = null; S.selectedTower = null; S.selectedTile = null; S.hoverTile = null;
  S.waveActive = false; S.spawnQueue = [];
  S.runCounted = true;
  renderAccountUI();
  showScreen('titleScreen');
  updateSelectionVisuals(); refreshPanel(); updateHUD(true);
}

function togglePause() {
  if (S.phase === 'playing') { S.phase = 'paused'; el.btnPause.textContent = '▶'; showScreen('pauseScreen'); }
  else if (S.phase === 'paused') { S.phase = 'playing'; el.btnPause.textContent = '⏸'; showScreen(null); }
}
function toggleSpeed() {
  if (S.phase !== 'playing' && S.phase !== 'paused') return;
  S.speed = S.speed === 1 ? 2 : 1;
  el.btnSpeed.textContent = S.speed + '×';
  el.btnSpeed.classList.toggle('act', S.speed === 2);
  SFX.click();
  S.uiT = 0;
}
function toggleMute() {
  S.muted = !S.muted; SFX.setMuted(S.muted);
  el.btnMute.textContent = S.muted ? '🔇' : '🔊';
  el.btnMute.classList.toggle('act', S.muted);
  try { localStorage.setItem('lowtd_mute', S.muted ? '1' : '0'); } catch (e) {}
}

function nextWaveClick() {
  if (S.phase !== 'playing' || S.waveActive) return;
  SFX.ensure();
  var bonus = 10 + Math.ceil(Math.max(0, S.prepTime)) * 2;
  S.gold += bonus;
  toast('⚡ 웨이브 ' + S.prepNext + ' 조기 호출! +' + bonus + 'G', 1500);
  var sx = window.innerWidth / 2, sy = 60;
  addFloater('+' + bonus + 'G', cellX(6), 1.5, cellZ(4) + 1, '#7dff9a');
  startWave(S.prepNext);
}

/* ================= 11. 빌드 / 업그레이드 / 판매 ================= */
function tryBuild(type, c, r) {
  var def = TOWER_TYPES[type];
  if (!isBuildable(c, r) || towersByCell[keyOf(c, r)]) return false;
  if (S.gold < def.cost) { SFX.err(); toast('골드가 부족해요 (' + def.cost + 'G 필요)', 1200); return false; }
  S.gold -= def.cost;
  var t = createTower(type, c, r);
  S.selectedCard = null; S.selectedTile = null; S.selectedTower = null;
  SFX.build();
  spawnFlash(t.x, 1.0, t.z, 1.2, 0x9dffb0);
  S.uiT = 0;
  updateSelectionVisuals(); refreshPanel();
  updateHUD(true);
  return true;
}
function upgradeSelected() {
  var t = S.selectedTower; if (!t) return;
  var def = TOWER_TYPES[t.type];
  if (t.lvl >= 2) return;
  var cost = def.upCost[t.lvl + 1];
  if (S.gold < cost) { SFX.err(); toast('골드가 부족해요 (' + cost + 'G 필요)', 1200); return; }
  S.gold -= cost; t.totalSpent += cost; t.lvl++;
  applyTowerLevelVisual(t);
  SFX.upgrade();
  addFloater('Lv.' + (t.lvl + 1) + ' ▲', t.x, 1.8, t.z, '#7dff9a');
  S.uiT = 0;
  refreshPanel(); updateHUD(true);
}
function sellSelected() {
  var t = S.selectedTower; if (!t) return;
  var refund = Math.round(t.totalSpent * 0.7);
  S.gold += refund;
  addFloater('+' + refund + 'G', t.x, 1.2, t.z, '#ffd166');
  removeTower(t);
  SFX.sell();
  S.uiT = 0;
  updateSelectionVisuals(); refreshPanel(); updateHUD(true);
}
function cyclePriority() {
  var t = S.selectedTower; if (!t) return;
  var i = PRIORITIES.indexOf(t.targetMode);
  t.targetMode = PRIORITIES[(i + 1) % PRIORITIES.length];
  SFX.click();
  refreshPanel();
}

/* ================= 12. 카메라 ================= */
function computeFitDist(az, el, L) {
  var tanV = Math.tan(CAM_FOV * Math.PI / 360);
  var dir = _f1.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
  var fwd = _f2.copy(dir).negate();
  var right = _f3.crossVectors(fwd, UP).normalize();
  var upv = _f4.crossVectors(right, fwd).normalize();
  var dW = 0, dH = 0;
  for (var ix = 0; ix < 2; ix++) for (var iy = 0; iy < 2; iy++) for (var iz = 0; iz < 2; iz++) {
    var px = (ix ? BOUNDS.maxX : BOUNDS.minX) - TARGET.x;
    var py = iy ? BOUNDS.maxY : 0;
    var pz = (iz ? BOUNDS.maxZ : BOUNDS.minZ) - TARGET.z;
    var ro = Math.abs(px * right.x + py * right.y + pz * right.z);
    var uo = Math.abs(px * upv.x + py * upv.y + pz * upv.z);
    var along = px * dir.x + py * dir.y + pz * dir.z; // 카메라 쪽(+는 가까움)
    var needH = along + uo / (tanV * L.usableH * 0.95);
    var needW = along + ro / (tanV * L.aspect * 0.94);
    if (needH > dH) dH = needH;
    if (needW > dW) dW = needW;
  }
  return Math.max(dW, dH) * 1.015;
}
function layoutInfo() {
  var w = window.innerWidth, h = window.innerHeight;
  var aspect = w / h;
  var portrait = aspect < 0.9;
  var topB = 0, botInset = 0;
  if (el.topbar) topB = el.topbar.getBoundingClientRect().bottom;
  if (el.towerbar) { var r = el.towerbar.getBoundingClientRect(); botInset = h - r.top; }
  topB = clamp(topB, 0, h * 0.42);
  botInset = clamp(botInset, 0, h * 0.42);
  var usableH = Math.max(0.35, (h - topB - botInset) / h);
  var freeCenterY = (topB + (h - botInset)) / 2;
  return { w: w, h: h, aspect: aspect, portrait: portrait, topInset: topB, botInset: botInset, usableH: usableH, offY: h / 2 - freeCenterY };
}
function resetCamera() {
  var L = layoutInfo();
  var def = L.portrait ? CAM_DEFAULTS.portrait : CAM_DEFAULTS.landscape;
  cam.az = def.az; cam.el = def.el; cam.zoom = 1;
  cam.fitDist = computeFitDist(cam.az, cam.el, L);
}
function rotateCamera() {
  cam.az += Math.PI / 2;
  cam.fitDist = computeFitDist(cam.az, cam.el, layoutInfo());
  SFX.click();
}
function onResize() {
  if (!renderer) return;
  var w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  var L = layoutInfo();
  camera.setViewOffset(w, h, 0, L.offY, w, h);
  if (lastPortrait === null) lastPortrait = L.portrait;
  if (L.portrait !== lastPortrait) { lastPortrait = L.portrait; resetCamera(); }
  else { cam.fitDist = computeFitDist(cam.az, cam.el, L); }
}
function updateCamera(raw) {
  if (S.phase === 'title') {
    titleT += raw;
    var L = layoutInfo();
    var def = L.portrait ? CAM_DEFAULTS.portrait : CAM_DEFAULTS.landscape;
    cam.az = def.az + Math.sin(titleT * 0.24) * 0.26;
    cam.el = def.el + 0.03;
    cam.fitDist = computeFitDist(cam.az, cam.el, L);
    cam.zoom = 0.96;
  }
  var targetDist = cam.fitDist * cam.zoom;
  cam.dist += (targetDist - cam.dist) * Math.min(1, raw * 9);
  if (cam.shake > 0.0005) cam.shake = Math.max(0, cam.shake - raw * 1.15); else cam.shake = 0;
  var elv = cam.el, az = cam.az, d = cam.dist;
  var px = cam.target.x + Math.cos(elv) * Math.sin(az) * d;
  var py = cam.target.y + Math.sin(elv) * d;
  var pz = cam.target.z + Math.cos(elv) * Math.cos(az) * d;
  camera.position.set(px, py, pz);
  if (cam.shake > 0) {
    camera.position.x += (Math.random() - 0.5) * cam.shake;
    camera.position.y += (Math.random() - 0.5) * cam.shake;
    camera.position.z += (Math.random() - 0.5) * cam.shake;
  }
  camera.lookAt(cam.target);
}
function project(x, y, z) {
  _pv.set(x, y, z).project(camera);
  return { x: (_pv.x * 0.5 + 0.5) * window.innerWidth, y: (-_pv.y * 0.5 + 0.5) * window.innerHeight, z: _pv.z };
}

/* ================= 13. 입력 ================= */
var pointers = {}, dragInfo = null, pinchInfo = null;
function pickTowerAt(cx, cy) {
  var best = null, bestD = 1e9;
  var L = layoutInfo();
  var ppu = L.h / (2 * cam.dist * Math.tan(CAM_FOV * Math.PI / 360));
  var radius = Math.max(26, ppu * 1.3);
  for (var i = 0; i < towers.length; i++) {
    var t = towers[i];
    var p = project(t.x, 1.0, t.z);
    if (p.z < -1 || p.z > 1) continue;
    var d = Math.sqrt((p.x - cx) * (p.x - cx) + (p.y - cy) * (p.y - cy));
    if (d < radius && d < bestD) { bestD = d; best = t; }
  }
  return best;
}
function tileFromScreen(cx, cy) {
  var ndcX = (cx / window.innerWidth) * 2 - 1;
  var ndcY = -(cy / window.innerHeight) * 2 + 1;
  _v3.set(ndcX, ndcY, 0.5);
  raycaster.setFromCamera({ x: ndcX, y: ndcY }, camera);
  var hit = raycaster.ray.intersectPlane(rayPlane, _v1);
  if (!hit) return null;
  var c = Math.round(hit.x / T + CX), r = Math.round(hit.z / T + CZ);
  if (c < 0 || c >= COLS || r < 0 || r >= ROWS) return null;
  return { c: c, r: r };
}

function selectTower(t) {
  S.selectedTower = t; S.selectedCard = null; S.selectedTile = null;
  S.uiT = 0;
  updateSelectionVisuals(); refreshPanel();
}
function deselectAll() {
  S.selectedCard = null; S.selectedTower = null; S.selectedTile = null;
  updateSelectionVisuals(); refreshPanel();
}
function selectCard(type) {
  SFX.ensure();
  if (S.phase !== 'playing') return;
  if (S.selectedCard === type) { S.selectedCard = null; SFX.click(); updateSelectionVisuals(); return; }
  SFX.click();
  S.selectedCard = type; S.selectedTower = null;
  if (S.selectedTile) {
    var tile = S.selectedTile;
    tryBuild(type, tile.c, tile.r);
    refreshPanel();
    return;
  }
  refreshPanel(); updateSelectionVisuals();
  toast(TOWER_TYPES[type].name + ' — 초록 타일에 터치해 배치하세요', 1300);
}

function handleTap(cx, cy) {
  if (S.phase !== 'playing') return;
  var tile = tileFromScreen(cx, cy);
  // 1) 배치 모드: 타일 그리드 우선 (타워 옆 타일을 탭했을 때 타워 선택으로 새는 것 방지)
  if (S.selectedCard) {
    if (!tile) { deselectAll(); return; }
    var occ0 = towersByCell[keyOf(tile.c, tile.r)];
    if (occ0) { SFX.click(); selectTower(occ0); return; }
    if (!isBuildable(tile.c, tile.r)) { SFX.err(); toast('여기엔 지을 수 없어요 — 도로 타일', 1200); return; }
    tryBuild(S.selectedCard, tile.c, tile.r);
    return;
  }
  // 2) 탭한 타일에 타워가 있으면 그 타워
  if (tile) {
    var occ = towersByCell[keyOf(tile.c, tile.r)];
    if (occ) { SFX.click(); selectTower(occ); return; }
  }
  // 3) 타워 몸체 근접 탭 (높은 타워 윗부분을 탭했을 때)
  var picked = pickTowerAt(cx, cy);
  if (picked) { SFX.click(); selectTower(picked); return; }
  if (!tile) { if (S.selectedTower || S.selectedTile) deselectAll(); return; }
  // 4) 빈 buildable 타일 → 타일 선택 (후에 카드 선택으로 배치)
  if (isBuildable(tile.c, tile.r)) {
    SFX.click();
    S.selectedTower = null; S.selectedTile = { c: tile.c, r: tile.r };
    S.uiT = 0;
    refreshPanel(); updateSelectionVisuals();
    toast('아래 타워 카드를 눌러 이 타일에 배치하세요', 1500);
  } else {
    if (S.selectedTower || S.selectedTile) deselectAll();
  }
}

function bindInput() {
  canvas.addEventListener('pointerdown', function (ev) {
    ev.preventDefault();
    if (S.phase !== 'playing') return;
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
    pointers[ev.pointerId] = { x: ev.clientX, y: ev.clientY, sx: ev.clientX, sy: ev.clientY, t: performance.now(), moved: false };
    var ids = Object.keys(pointers);
    if (ids.length === 1) {
      dragInfo = { id: ev.pointerId };
    } else if (ids.length === 2) {
      var a = pointers[ids[0]], b = pointers[ids[1]];
      pinchInfo = { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)) };
      dragInfo = null;
      a.moved = true; b.moved = true;
    }
  });
  canvas.addEventListener('pointermove', function (ev) {
    var p = pointers[ev.pointerId];
    if (!p) {
      if (ev.pointerType === 'mouse' && (S.selectedCard || S.selectedTile)) {
        S.hoverTile = tileFromScreen(ev.clientX, ev.clientY);
      }
      return;
    }
    var dx = ev.clientX - p.x, dy = ev.clientY - p.y;
    p.x = ev.clientX; p.y = ev.clientY;
    if (!p.moved && Math.hypot(ev.clientX - p.sx, ev.clientY - p.sy) > 9) p.moved = true;
    var ids = Object.keys(pointers);
    if (ids.length >= 2 && pinchInfo) {
      var a = pointers[ids[0]], b = pointers[ids[1]];
      var d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      var ratio = d / pinchInfo.d; pinchInfo.d = d;
      cam.zoom = clamp(cam.zoom / ratio, 0.55, 1.55);
      return;
    }
    if (dragInfo && dragInfo.id === ev.pointerId && p.moved) {
      cam.az -= dx * 0.0065;
      cam.el = clamp(cam.el + dy * 0.0045, 0.32, 1.28);
      cam.fitDist = computeFitDist(cam.az, cam.el, layoutInfo());
    }
  });
  function endPointer(ev) {
    var p = pointers[ev.pointerId]; if (!p) return;
    var moved = p.moved, dur = performance.now() - p.t;
    delete pointers[ev.pointerId];
    var left = Object.keys(pointers).length;
    if (left < 2) pinchInfo = null;
    if (left === 0) {
      dragInfo = null;
      if (ev.type === 'pointerup' && !moved && dur < 650) handleTap(ev.clientX, ev.clientY);
    }
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', function (ev) { delete pointers[ev.pointerId]; pinchInfo = null; dragInfo = null; });
  canvas.addEventListener('pointerleave', function (ev) { if (ev.pointerType === 'mouse') S.hoverTile = null; });
  canvas.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
  canvas.addEventListener('wheel', function (ev) {
    if (S.phase !== 'playing') return;
    ev.preventDefault();
    var f = ev.deltaY > 0 ? 1.1 : 0.9;
    cam.zoom = clamp(cam.zoom * f, 0.55, 1.55);
  }, { passive: false });

  window.addEventListener('resize', function () { setTimeout(onResize, 40); });
  window.addEventListener('orientationchange', function () { setTimeout(onResize, 180); });
  document.addEventListener('keydown', function (ev) {
    var tg = ev.target;
    if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA' || tg.isContentEditable)) return;
    if (ACC.open) { if (ev.key === 'Escape') { ev.preventDefault(); closeAcctModal(); } return; }
    if (S.phase === 'title') { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); startGame(); } return; }
    if (S.phase === 'over') { if (ev.key === 'Enter') startGame(); return; }
    if (ev.key === 'Escape') { if (S.phase === 'paused') togglePause(); else if (S.selectedCard || S.selectedTower || S.selectedTile) deselectAll(); else togglePause(); return; }
    if (S.phase === 'paused') { if (ev.key === 'p' || ev.key === 'P' || ev.key === ' ') { ev.preventDefault(); togglePause(); } return; }
    if (ev.key >= '1' && ev.key <= '4') { selectCard(TOWER_KEYS[+ev.key - 1]); return; }
    if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); nextWaveClick(); return; }
    if (ev.key === 'p' || ev.key === 'P') togglePause();
    if (ev.key === 'm' || ev.key === 'M') toggleMute();
    if (ev.key === 's' || ev.key === 'S') toggleSpeed();
    if (ev.key === 'r' || ev.key === 'R') resetCamera();
  });

  // 버튼
  el.btnStart.addEventListener('click', startGame);
  el.btnAgain.addEventListener('click', startGame);
  el.btnEndTitle.addEventListener('click', function () { SFX.click(); toTitle(); });
  el.btnNextWave.addEventListener('click', nextWaveClick);
  el.btnSpeed.addEventListener('click', toggleSpeed);
  el.btnPause.addEventListener('click', function () { SFX.ensure(); togglePause(); });
  el.btnResume.addEventListener('click', togglePause);
  el.btnPauseRestart.addEventListener('click', startGame);
  el.btnMute.addEventListener('click', function () { SFX.ensure(); toggleMute(); });
  el.btnRot.addEventListener('click', rotateCamera);
  el.btnCam.addEventListener('click', function () { resetCamera(); SFX.click(); });
  el.btnRestart.addEventListener('click', function () { SFX.click(); toTitle(); });
  el.tpClose.addEventListener('click', function () { SFX.click(); deselectAll(); });
  el.tpUpgrade.addEventListener('click', upgradeSelected);
  el.tpSell.addEventListener('click', sellSelected);
  el.tpPriority.addEventListener('click', cyclePriority);

  /* 계정 UI */
  function wireAcct() {
    if (el.btnAcctOpen) el.btnAcctOpen.addEventListener('click', function () { SFX.click(); openAcctModal('login'); });
    if (el.btnTitleAcct) el.btnTitleAcct.addEventListener('click', function () { SFX.click(); openAcctModal(); });
    if (el.btnHudAcct) el.btnHudAcct.addEventListener('click', function () { SFX.ensure(); SFX.click(); openAcctModal(); });
    if (el.btnTitleLogout) el.btnTitleLogout.addEventListener('click', function () { SFX.click(); doAcctLogout(); });
    if (el.pfLogout) el.pfLogout.addEventListener('click', function () { SFX.click(); doAcctLogout(); });
    if (el.pfClose) el.pfClose.addEventListener('click', function () { SFX.click(); closeAcctModal(); });
    if (el.acctClose) el.acctClose.addEventListener('click', function () { SFX.click(); closeAcctModal(); });
    if (el.acctModal) el.acctModal.addEventListener('click', function (ev) { if (ev.target === el.acctModal) closeAcctModal(); });
    if (el.tabLogin) el.tabLogin.addEventListener('click', function () { setAcctTab('login'); });
    if (el.tabRegister) el.tabRegister.addEventListener('click', function () { setAcctTab('register'); });
    if (el.acctForm) el.acctForm.addEventListener('submit', function (ev) { ev.preventDefault(); doAcctAuth(ACC.tab); });
  }
  wireAcct();
  for (var i = 0; i < cardEls.length; i++) {
    (function (btn) {
      btn.addEventListener('click', function () { selectCard(btn.getAttribute('data-type')); });
    })(cardEls[i]);
  }
}

/* ================= 14. HUD ================= */
var hudCache = {}, floatPool = [], floatActive = 0, bossShown = false, bossPct = -1, bossNameCache = '';
function setText(id, val) {
  if (hudCache[id] === val) return;
  hudCache[id] = val;
  var e = el[id]; if (e) e.textContent = val;
}
function addFloater(text, wx, wy, wz, color) {
  if (floatActive > 16) return;
  var p = project(wx, wy, wz);
  if (p.z < -1 || p.z > 1) return;
  var d = floatPool.pop();
  if (!d) { d = document.createElement('div'); d.className = 'fl'; el.floaters.appendChild(d); }
  d.textContent = text; d.style.color = color || '#ffd166';
  d.style.left = p.x.toFixed(1) + 'px'; d.style.top = p.y.toFixed(1) + 'px';
  d.style.display = 'block';
  d.style.animation = 'none'; void d.offsetWidth; d.style.animation = '';
  floatActive++;
  setTimeout(function () { d.style.display = 'none'; floatPool.push(d); floatActive = Math.max(0, floatActive - 1); }, 820);
}
var toastTimer = 0;
function toast(msg, ms) {
  el.toast.textContent = msg; el.toast.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(function () { el.toast.classList.remove('on'); }, ms || 1600);
}
function showScreen(id) {
  var ids = ['titleScreen', 'pauseScreen', 'endScreen'];
  for (var i = 0; i < ids.length; i++) el[ids[i]].classList.toggle('on', ids[i] === id);
  el.hud.classList.toggle('off', id === 'titleScreen' || id === 'endScreen');
}
function rebuildHighlight() {
  var n = 0;
  for (var i = 0; i < BUILDABLE_CELLS.length; i++) {
    var c = BUILDABLE_CELLS[i];
    if (towersByCell[keyOf(c[0], c[1])]) continue;
    _m4.makeTranslation(cellX(c[0]), 0.055, cellZ(c[1]));
    hlMesh.setMatrixAt(n++, _m4);
  }
  hlMesh.count = n;
  hlMesh.instanceMatrix.needsUpdate = true;
}
function updateSelectionVisuals() {
  for (var i = 0; i < cardEls.length; i++) {
    var c = cardEls[i];
    c.classList.toggle('sel', S.selectedCard === c.getAttribute('data-type'));
  }
  var placing = !!(S.selectedCard || S.selectedTile);
  if (hlMesh) { hlMesh.visible = placing; if (placing) rebuildHighlight(); }
}
var _pvVis = { c: -1 };
function updatePreview() {
  if (!previewTile) return;
  var showRing = false, rx = 0, rz = 0, rr = 1, col = 0x7dff9a;
  if (S.selectedTower) {
    var t = S.selectedTower;
    showRing = true; rx = t.x; rz = t.z; rr = towerStats(t).range; col = 0x42e6ff;
    previewTile.visible = false;
  } else if (S.selectedCard || S.selectedTile) {
    var tile = S.selectedTile ? { c: S.selectedTile.c, r: S.selectedTile.r } : S.hoverTile;
    if (tile && inBounds(tile.c, tile.r)) {
      var valid = isBuildable(tile.c, tile.r) && !towersByCell[keyOf(tile.c, tile.r)];
      rx = cellX(tile.c); rz = cellZ(tile.r);
      col = valid ? 0x7dff9a : 0xff5252;
      if (S.selectedCard) { showRing = true; rr = TOWER_TYPES[S.selectedCard].range[0]; }
      previewTile.visible = true;
      previewTile.position.set(rx, 0.085, rz);
      previewTile.material.color.setHex(col);
      previewTile.material.opacity = valid ? 0.42 : 0.28;
    } else {
      previewTile.visible = false;
    }
  } else {
    previewTile.visible = false;
  }
  if (showRing) {
    rangeRing.visible = true; rangeFill.visible = true;
    rangeRing.position.set(rx, 0.22, rz); rangeRing.scale.set(rr, rr, 1);
    rangeFill.position.set(rx, 0.21, rz); rangeFill.scale.set(rr, rr, 1);
    rangeRing.material.color.setHex(col); rangeFill.material.color.setHex(col);
  } else {
    rangeRing.visible = false; rangeFill.visible = false;
  }
}
function refreshPanel() {
  var t = S.selectedTower;
  if (!t) { el.towerPanel.classList.add('hidden'); return; }
  el.towerPanel.classList.remove('hidden');
  var def = TOWER_TYPES[t.type];
  el.tpName.textContent = def.icon + ' ' + def.name;
  el.tpLvl.textContent = 'Lv.' + (t.lvl + 1) + (t.lvl === 2 ? ' MAX' : '');
  var statsHtml = statLine(t) + '<div class="tp-meta">처치 ' + t.kills + ' · 누적 피해 ' + Math.round(t.dmgDealt) + '</div>';
  if (el.tpStats._h !== statsHtml) { el.tpStats._h = statsHtml; el.tpStats.innerHTML = statsHtml; }
  var up = el.tpUpgrade;
  if (t.lvl >= 2) { up.textContent = '★ 최고 레벨'; up.disabled = true; up.classList.add('dis'); }
  else {
    var cost = def.upCost[t.lvl + 1];
    up.textContent = '▲ 업그레이드 ' + cost + 'G';
    var poor = S.gold < cost;
    up.disabled = poor; up.classList.toggle('dis', poor);
  }
  el.tpSell.textContent = '↩ 회수 +' + Math.round(t.totalSpent * 0.7) + 'G';
  el.tpPriority.textContent = '타깃: ' + PRI_LABEL[t.targetMode];
}
function updateBossBar() {
  var best = null;
  for (var i = 0; i < enemies.length; i++) {
    var e = enemies[i];
    if (e.alive && e.isBoss && (!best || e.hp > best.hp)) best = e;
  }
  if (!best) {
    if (bossShown) { bossShown = false; el.bossBar.classList.remove('on'); }
    return;
  }
  if (!bossShown) { bossShown = true; el.bossBar.classList.add('on'); }
  var nm = '☠ ' + (best.def.title || best.def.name);
  if (bossNameCache !== nm) { bossNameCache = nm; el.bossName.textContent = nm; }
  var pct = Math.max(0, Math.min(100, best.hp / best.maxHp * 100));
  if (Math.abs(pct - bossPct) > 0.25) { bossPct = pct; el.bossFill.style.width = pct.toFixed(1) + '%'; }
}
function updateHUD(force) {
  if (force) { S.uiT = 0; }
  setText('livesVal', String(S.lives));
  setText('goldVal', String(Math.floor(S.gold)));
  var label;
  if (S.wave === 0) label = 'WAVE 0/10';
  else if (S.wave <= 10 && !S.endless) label = 'WAVE ' + S.wave + '/10';
  else label = 'ENDLESS ' + S.wave;
  setText('waveVal', label);
  var sub = '';
  if (S.phase === 'playing' || S.phase === 'paused') {
    if (!S.waveActive) sub = '다음 웨이브까지 ' + Math.max(0, Math.ceil(S.prepTime)) + '초';
    else sub = '남은 적 ' + countAlive();
  }
  setText('waveSub', sub);
  el.btnNextWave.classList.toggle('dis', S.waveActive || S.phase !== 'playing');
  if (S.waveActive) setText('nextWaveTxt', '웨이브 ' + S.wave + ' 진행 중');
  else {
    var bonus = 10 + Math.ceil(Math.max(0, S.prepTime)) * 2;
    setText('nextWaveTxt', '▶ 웨이브 ' + S.prepNext + ' 시작 +' + bonus + 'G');
  }
  for (var i = 0; i < cardEls.length; i++) {
    var c = cardEls[i];
    var poor = S.gold < TOWER_TYPES[c.getAttribute('data-type')].cost;
    if (c._poor !== poor) { c._poor = poor; c.classList.toggle('poor', poor); }
  }
  el.livesVal.parentNode.classList.toggle('low', S.lives <= 5);
  updateBossBar();
  if (S.selectedTower) refreshPanel();
}

/* ================= 15. 계정 · TD 기록 (저사양 FPS 계정 연동) ================= */
var ACC = {
  open: false, tab: 'login', busy: false, autoPaused: false,
  rec: null, syncing: false, pendingSync: false, lastSyncOk: null, lastSyncText: '', timer: 0
};
function zeroRec() { return { best_wave: 0, best_score: 0, wins: 0, games: 0, total_kills: 0 }; }
function acctSignedIn() { return !!(window.TDDB && TDDB.signedIn()); }
function fmtNum(n) {
  n = Math.floor(Number(n) || 0);
  return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}
function fmtTime(ts) {
  try {
    var d = ts ? new Date(ts) : new Date();
    if (isNaN(d.getTime())) return '';
    function p(n) { return (n < 10 ? '0' : '') + n; }
    return p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
  } catch (e) { return ''; }
}
function mergeRec(p) {
  if (!p) return;
  if (!ACC.rec) ACC.rec = zeroRec();
  ACC.rec.best_wave = Math.max(ACC.rec.best_wave, Number(p.best_wave) || 0);
  ACC.rec.best_score = Math.max(ACC.rec.best_score, Number(p.best_score) || 0);
  ACC.rec.wins = Math.max(ACC.rec.wins, Number(p.wins) || 0);
  ACC.rec.games = Math.max(ACC.rec.games, Number(p.games) || 0);
  ACC.rec.total_kills = Math.max(ACC.rec.total_kills, Number(p.total_kills) || 0);
}
function setAcctMsg(text, ok) {
  if (!el.acctMsg) return;
  el.acctMsg.textContent = text || '';
  el.acctMsg.classList.toggle('ok', !!ok);
}
function renderAccountUI() {
  if (!ACC.rec) ACC.rec = zeroRec();
  var signed = acctSignedIn();
  if (signed) {
    var uname = TDDB.username(), nick = TDDB.displayName();
    if (el.acctGuest) el.acctGuest.classList.add('hidden');
    if (el.acctUser) el.acctUser.classList.remove('hidden');
    if (el.titleAt) el.titleAt.textContent = '@' + uname;
    if (el.titleNick) el.titleNick.textContent = (nick && nick !== uname) ? nick : '';
    if (el.tsStatWave) el.tsStatWave.textContent = String(ACC.rec.best_wave);
    if (el.tsStatScore) el.tsStatScore.textContent = fmtNum(ACC.rec.best_score);
    if (el.tsStatWins) el.tsStatWins.textContent = String(ACC.rec.wins);
    if (el.tsStatGames) el.tsStatGames.textContent = String(ACC.rec.games);
    if (el.hudAcctTxt) el.hudAcctTxt.textContent = '@' + uname;
  } else {
    if (el.acctGuest) el.acctGuest.classList.remove('hidden');
    if (el.acctUser) el.acctUser.classList.add('hidden');
    if (el.hudAcctTxt) el.hudAcctTxt.textContent = '게스트';
  }
  if (el.btnHudAcct) el.btnHudAcct.classList.toggle('ok', signed);
  if (el.bestRecord) {
    if (signed) {
      el.bestRecord.textContent = ACC.rec.best_wave > 0
        ? ('내 최고 기록: WAVE ' + ACC.rec.best_wave + ' 🏆 · 점수 ' + fmtNum(ACC.rec.best_score))
        : '내 기록: 아직 없음 — 첫 웨이브를 막아 보세요!';
    } else {
      el.bestRecord.textContent = S.best > 0 ? ('최고 기록: WAVE ' + S.best + ' 🏆') : '최고 기록: 아직 없음';
    }
  }
  if (el.acctFormWrap) el.acctFormWrap.classList.toggle('hidden', signed);
  if (el.acctProfileWrap) el.acctProfileWrap.classList.toggle('hidden', !signed);
  if (el.acctModalTitle) el.acctModalTitle.textContent = signed ? '👤 내 TD 기록' : (ACC.tab === 'register' ? '📝 회원가입' : '🔑 로그인');
  if (el.acctModalNote) el.acctModalNote.textContent = signed
    ? '저사양 FPS 와 같은 계정이에요. TD 기록은 따로 저장·동기화됩니다.'
    : '저사양 FPS(@denput 등) 계정으로 바로 로그인 — TD 기록은 따로 저장돼요.';
  if (el.tabLogin) {
    el.tabLogin.classList.toggle('on', ACC.tab === 'login');
    el.tabLogin.setAttribute('aria-selected', ACC.tab === 'login' ? 'true' : 'false');
    el.tabRegister.classList.toggle('on', ACC.tab === 'register');
    el.tabRegister.setAttribute('aria-selected', ACC.tab === 'register' ? 'true' : 'false');
  }
  if (el.acctNick) el.acctNick.classList.toggle('hidden', ACC.tab !== 'register');
  if (el.acctSubmit) { el.acctSubmit.textContent = ACC.tab === 'register' ? '회원가입' : '로그인'; el.acctSubmit.disabled = !!ACC.busy; }
  if (signed) {
    if (el.pfAt) el.pfAt.textContent = '@' + TDDB.username();
    if (el.pfNick) el.pfNick.textContent = (TDDB.displayName() !== TDDB.username()) ? TDDB.displayName() : '';
    if (el.pfWave) el.pfWave.textContent = String(ACC.rec.best_wave);
    if (el.pfScore) el.pfScore.textContent = fmtNum(ACC.rec.best_score);
    if (el.pfWins) el.pfWins.textContent = String(ACC.rec.wins);
    if (el.pfGames) el.pfGames.textContent = String(ACC.rec.games);
    if (el.pfKills) el.pfKills.textContent = fmtNum(ACC.rec.total_kills);
    if (el.pfSynced) el.pfSynced.textContent = ACC.syncing ? '☁ 동기화 중…' : (ACC.lastSyncText || '');
  }
}
function refreshAccountProfile() {
  if (!acctSignedIn()) { renderAccountUI(); return Promise.resolve(null); }
  return TDDB.profile().then(function (res) {
    if (res && res.ok) {
      mergeRec(res.profile);
      ACC.lastSyncOk = true;
      ACC.lastSyncText = '☁ 기록 불러옴 · 업데이트 ' + fmtTime(res.profile && res.profile.updated_at);
      renderAccountUI();
    } else {
      if (res && res.needLogin) {
        ACC.rec = zeroRec();
        ACC.lastSyncText = '';
        setAcctMsg((res && res.error) || '로그인이 만료됐어요. 다시 로그인해 주세요.', false);
      } else if (res && res.error) {
        setAcctMsg(res.error, false);
      }
      renderAccountUI();
    }
    return res;
  });
}
function syncNow() {
  if (!acctSignedIn() || !window.TDDB) return Promise.resolve(null);
  if (ACC.syncing) { ACC.pendingSync = true; return Promise.resolve(null); }
  ACC.syncing = true; ACC.pendingSync = false;
  if (el.pfSynced) el.pfSynced.textContent = '☁ 동기화 중…';
  var payload = {
    best_wave: ACC.rec.best_wave, best_score: ACC.rec.best_score,
    wins: ACC.rec.wins, games: ACC.rec.games, total_kills: ACC.rec.total_kills
  };
  return TDDB.sync(payload).then(function (res) {
    ACC.syncing = false;
    if (res && res.ok) {
      mergeRec(res.profile);
      ACC.lastSyncOk = true;
      ACC.lastSyncText = '☁ 동기화됨 · ' + fmtTime();
    } else {
      ACC.lastSyncOk = false;
      if (res && res.needLogin) {
        ACC.rec = zeroRec();
        ACC.lastSyncText = '';
        setAcctMsg('로그인이 만료됐어요. 다시 로그인해 주세요.', false);
      } else {
        ACC.lastSyncText = '동기화 실패 — ' + ((res && res.error) || '잠시 뒤 다시 시도');
      }
    }
    renderAccountUI();
    if (ACC.pendingSync && acctSignedIn()) { ACC.pendingSync = false; return syncNow(); }
    return res;
  });
}
function scheduleSync(delay) {
  if (!acctSignedIn()) return;
  if (ACC.timer) clearTimeout(ACC.timer);
  ACC.timer = setTimeout(function () { ACC.timer = 0; syncNow(); }, delay == null ? 900 : delay);
}
function openAcctModal(tab) {
  if (!el.acctModal) return;
  if (tab === 'login' || tab === 'register') ACC.tab = tab;
  if (S.phase === 'playing') {
    S.phase = 'paused'; ACC.autoPaused = true;
    el.btnPause.textContent = '▶'; S.uiT = 0;
  }
  ACC.open = true;
  el.acctModal.classList.add('on');
  setAcctMsg('', false);
  renderAccountUI();
  if (acctSignedIn()) refreshAccountProfile();
}
function closeAcctModal() {
  if (!ACC.open) return;
  ACC.open = false;
  if (el.acctModal) el.acctModal.classList.remove('on');
  if (ACC.autoPaused && S.phase === 'paused') {
    S.phase = 'playing'; S.uiT = 0;
    if (el.btnPause) el.btnPause.textContent = '⏸';
  }
  ACC.autoPaused = false;
  try { if (el.acctId) el.acctId.blur(); if (el.acctPw) el.acctPw.blur(); } catch (e) {}
  renderAccountUI();
}
function setAcctTab(tab) {
  ACC.tab = tab === 'register' ? 'register' : 'login';
  try { SFX.click(); } catch (e) {}
  setAcctMsg('', false);
  if (el.acctPw) el.acctPw.setAttribute('autocomplete', ACC.tab === 'register' ? 'new-password' : 'current-password');
  renderAccountUI();
}
function doAcctLogout() {
  if (ACC.timer) { clearTimeout(ACC.timer); ACC.timer = 0; }
  if (window.TDDB) TDDB.logout();
  ACC.rec = zeroRec();
  ACC.lastSyncText = ''; ACC.lastSyncOk = null; ACC.syncing = false; ACC.pendingSync = false;
  ACC.tab = 'login';
  if (el.acctPw) el.acctPw.value = '';
  setAcctMsg('로그아웃했어요. 게스트로 계속 플레이할 수 있어요.', true);
  renderAccountUI();
}
function doAcctAuth(mode) {
  if (ACC.busy) return Promise.resolve(null);
  if (!window.TDDB) { setAcctMsg('계정 모듈을 불러오지 못했어요', false); return Promise.resolve(null); }
  var id = (el.acctId && el.acctId.value || '').trim().toLowerCase();
  var pw = (el.acctPw && el.acctPw.value) || '';
  var nick = (el.acctNick && el.acctNick.value || '').trim();
  if (id.length < 2) { setAcctMsg('아이디는 2자 이상 입력해 주세요', false); try { el.acctId.focus(); } catch (e) {} return Promise.resolve(null); }
  if (!/^[a-z0-9_.-]+$/.test(id)) { setAcctMsg('아이디는 영문 소문자·숫자·_ . - 만 쓸 수 있어요', false); try { el.acctId.focus(); } catch (e) {} return Promise.resolve(null); }
  if (pw.length < 4) { setAcctMsg('비밀번호는 4자 이상 입력해 주세요', false); try { el.acctPw.focus(); } catch (e) {} return Promise.resolve(null); }
  ACC.busy = true;
  if (el.acctSubmit) el.acctSubmit.disabled = true;
  setAcctMsg(mode === 'register' ? '가입 중…' : '로그인 중…', true);
  renderAccountUI();
  var call = mode === 'register' ? TDDB.register(id, pw, nick) : TDDB.login(id, pw);
  return call.then(function (res) {
    ACC.busy = false;
    if (el.acctSubmit) el.acctSubmit.disabled = false;
    if (!res || !res.ok) {
      setAcctMsg((res && res.error) || '로그인에 실패했어요', false);
      renderAccountUI();
      return res;
    }
    ACC.rec = zeroRec();
    if (mode === 'register' && S.best > 0) ACC.rec.best_wave = S.best;
    if (el.acctPw) el.acctPw.value = '';
    setAcctMsg('', false);
    ACC.lastSyncText = ''; ACC.lastSyncOk = null;
    renderAccountUI();
    return refreshAccountProfile().then(function () {
      if (!acctSignedIn()) return res;
      setAcctMsg(mode === 'register' ? '회원가입 완료! TD 기록이 계정에 저장돼요 🎉' : '로그인 완료!', true);
      if (mode === 'register' && ACC.rec.best_wave > 0) return syncNow();
      return res;
    });
  });
}
function acctOnWaveStart() {
  if (!acctSignedIn()) return;
  var changed = false;
  if (S.wave > ACC.rec.best_wave) { ACC.rec.best_wave = S.wave; changed = true; }
  if (S.runScore > ACC.rec.best_score) { ACC.rec.best_score = S.runScore; changed = true; }
  if (changed) { renderAccountUI(); scheduleSync(700); }
}
function acctOnWaveClear(n) {
  if (n >= 10) S.runWon = true;
  if (!acctSignedIn()) return;
  if (S.runWon && !S.runWinCounted) { S.runWinCounted = true; ACC.rec.wins += 1; }
  if (n > ACC.rec.best_wave) ACC.rec.best_wave = n;
  if (S.runScore > ACC.rec.best_score) ACC.rec.best_score = S.runScore;
  renderAccountUI();
  scheduleSync(400);
}
/* 한 판이 끝났을 때(게임오버 · 다시 시작 · 타이틀 복귀) 딱 한 번 누적 기록에 반영 */
function finalizeRun() {
  if (S.runCounted) return;
  S.runCounted = true;
  if (S.wave <= 0 && S.kills <= 0 && S.runScore <= 0) return;
  if (!acctSignedIn()) return;
  if (S.runWon && !S.runWinCounted) { S.runWinCounted = true; ACC.rec.wins += 1; }
  ACC.rec.games += 1;
  ACC.rec.total_kills += S.kills;
  if (S.wave > ACC.rec.best_wave) ACC.rec.best_wave = S.wave;
  if (S.runScore > ACC.rec.best_score) ACC.rec.best_score = S.runScore;
  renderAccountUI();
  scheduleSync(150);
}
function initAccount() {
  ACC.rec = zeroRec();
  renderAccountUI();
  if (acctSignedIn()) refreshAccountProfile();
}

/* ================= 15.5 화면 한 번 누르면 전체화면 ================= */
var fsTry = { pending: false, last: 0 };
function fsNow() {
  return document.fullscreenElement || document.webkitFullscreenElement || document.mozFullScreenElement || document.msFullscreenElement || null;
}
function tryFullscreenOnce() {
  try {
    if (fsNow() || fsTry.pending) return false;
    var t = performance.now();
    if (t - fsTry.last < 350) return false;
    fsTry.last = t;
    var root = document.getElementById('app') || document.documentElement;
    var fn = root.requestFullscreen || root.webkitRequestFullscreen || root.webkitRequestFullScreen || root.mozRequestFullScreen || root.msRequestFullscreen;
    if (!fn && document.documentElement) {
      root = document.documentElement;
      fn = root.requestFullscreen || root.webkitRequestFullscreen || root.webkitRequestFullScreen || root.mozRequestFullScreen || root.msRequestFullscreen;
    }
    if (!fn) return false;
    fsTry.pending = true;
    var ret = fn.call(root);
    if (ret && typeof ret.then === 'function') {
      ret.then(function () { fsTry.pending = false; }, function () { fsTry.pending = false; });
    } else {
      setTimeout(function () { fsTry.pending = false; }, 600);
    }
    return true;
  } catch (e) { fsTry.pending = false; return false; }
}
function bindFullscreenGesture() {
  /* 캡처 단계에서 조용히 호출 — stopPropagation/preventDefault 하지 않아 버튼·타워 탭·드래그에 영향 없음 */
  var opts = { capture: true, passive: true };
  var fire = function () { tryFullscreenOnce(); };
  if (window.PointerEvent) document.addEventListener('pointerdown', fire, opts);
  else {
    document.addEventListener('touchstart', fire, opts);
    document.addEventListener('click', fire, opts);
  }
  document.addEventListener('fullscreenchange', function () { fsTry.pending = false; });
  document.addEventListener('webkitfullscreenchange', function () { fsTry.pending = false; });
}

/* ================= 15. 초기화 & 루프 ================= */
function initScene() {
  canvas = el.game;
  renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.setClearColor(0x0a100d, 1);
  scene = new THREE.Scene();
  scene.fog = new THREE.Fog(0x0a100d, 80, 170);
  camera = new THREE.PerspectiveCamera(CAM_FOV, window.innerWidth / window.innerHeight, 0.5, 420);
  camera.position.set(0, 20, 30);

  var hemi = new THREE.HemisphereLight(0xcfe2ff, 0x263320, 1.15); scene.add(hemi);
  var sun = new THREE.DirectionalLight(0xfff0d2, 2.3); sun.position.set(-18, 32, 16); scene.add(sun);
  var fill = new THREE.DirectionalLight(0x6fa8ff, 0.55); fill.position.set(20, 14, -16); scene.add(fill);
}

var lastNow = 0;
function frame(now) {
  requestAnimationFrame(frame);
  if (!lastNow) lastNow = now;
  var raw = Math.min((now - lastNow) / 1000, 0.08); lastNow = now;
  if (raw < 0) raw = 0;
  var dt = S.phase === 'playing' ? raw * S.speed : 0;
  if (dt > 0) updateGame(dt);
  updateCamera(raw);
  updatePreview();
  S.uiT += raw;
  if (S.uiT > 0.12) { S.uiT = 0; updateHUD(); }
  if (S.phase === 'title') updateHUD();
  renderer.render(scene, camera);
}

function cacheEls() {
  var ids = ['verTag', 'livesVal', 'goldVal', 'waveVal', 'waveSub', 'btnNextWave', 'nextWaveTxt', 'btnSpeed', 'btnPause', 'btnMute', 'btnRot', 'btnCam', 'btnRestart', 'bossBar', 'bossName', 'bossFill', 'towerPanel', 'tpName', 'tpLvl', 'tpStats', 'tpPriority', 'tpUpgrade', 'tpSell', 'tpClose', 'toast', 'floaters', 'titleScreen', 'btnStart', 'tsVer', 'bestRecord', 'pauseScreen', 'btnResume', 'btnPauseRestart', 'endScreen', 'endTitle', 'endStats', 'btnAgain', 'btnEndTitle', 'hud', 'game', 'topbar', 'towerbar',
    'app', 'btnHudAcct', 'hudAcctTxt', 'titleAcct', 'acctGuest', 'acctUser', 'btnAcctOpen', 'titleAt', 'titleNick', 'btnTitleAcct', 'btnTitleLogout', 'tsStatWave', 'tsStatScore', 'tsStatWins', 'tsStatGames',
    'acctModal', 'acctModalTitle', 'acctModalNote', 'acctFormWrap', 'tabLogin', 'tabRegister', 'acctForm', 'acctId', 'acctPw', 'acctNick', 'acctMsg', 'acctSubmit', 'acctClose',
    'acctProfileWrap', 'pfAt', 'pfNick', 'pfWave', 'pfScore', 'pfWins', 'pfGames', 'pfKills', 'pfSynced', 'pfLogout', 'pfClose'];
  for (var i = 0; i < ids.length; i++) el[ids[i]] = document.getElementById(ids[i]);
  var cs = document.querySelectorAll('#towerbar .card');
  for (var j = 0; j < cs.length; j++) cardEls.push(cs[j]);
}

function init() {
  if (window.__TD_INITED) return;
  window.__TD_INITED = true;
  cacheEls();
  try { S.best = parseInt(localStorage.getItem('lowtd_best') || '0', 10) || 0; } catch (e) { S.best = 0; }
  try { S.muted = localStorage.getItem('lowtd_mute') === '1'; } catch (e) {}
  if (S.muted) { el.btnMute.textContent = '🔇'; el.btnMute.classList.add('act'); }
  SFX.muted = S.muted;
  el.verTag.textContent = VERSION; el.tsVer.textContent = VERSION;
  initGeos();
  initScene();
  buildWorld();
  bindInput();
  bindFullscreenGesture();
  onResize();
  resetCamera();
  initAccount();
  toTitle();
  updateHUD(true);
  window.__TD_READY = true;
  requestAnimationFrame(frame);
}

/* ================= 16. 디버그/검증 API ================= */
function snapshot() {
  for (var i = 0; i < enemies.length; i++) {}
  return {
    version: VERSION, phase: S.phase, lives: S.lives, gold: Math.floor(S.gold), wave: S.wave,
    waveActive: S.waveActive, prepNext: S.prepNext, prepTime: Math.round(S.prepTime * 10) / 10,
    waveTime: Math.round(S.waveTime * 10) / 10, endless: S.endless, kills: S.kills, leaks: S.leaks,
    speed: S.speed, muted: S.muted, selectedCard: S.selectedCard,
    selectedTower: S.selectedTower ? S.selectedTower.id : null,
    selectedTile: S.selectedTile ? (S.selectedTile.c + ',' + S.selectedTile.r) : null,
    towers: towers.map(function (t) {
      return { id: t.id, type: t.type, lvl: t.lvl, c: t.c, r: t.r, x: t.x, z: t.z, targetMode: t.targetMode, totalSpent: t.totalSpent, kills: t.kills, dmgDealt: Math.round(t.dmgDealt) };
    }),
    enemies: enemies.map(function (e) {
      return { type: e.type, hp: Math.round(e.hp * 10) / 10, maxHp: e.maxHp, s: Math.round(e.s * 10) / 10, x: Math.round(e.x * 100) / 100, z: Math.round(e.z * 100) / 100, slow: e.slowUntil > S.time, isBoss: e.isBoss };
    }),
    enemyCount: enemies.length,
    projectiles: projectiles.length,
    cam: { az: Math.round(cam.az * 1000) / 1000, el: Math.round(cam.el * 1000) / 1000, dist: Math.round(cam.dist * 10) / 10, zoom: Math.round(cam.zoom * 100) / 100 },
    viewport: { w: window.innerWidth, h: window.innerHeight },
    render: { calls: renderer.info.render.calls, tris: renderer.info.render.triangles },
    bossBarOn: bossShown
  };
}

window.__TD = {
  version: VERSION,
  init: init,
  state: snapshot,
  tileToScreen: function (c, r) { var p = project(cellX(c), 0.2, cellZ(r)); return { x: Math.round(p.x), y: Math.round(p.y), z: p.z }; },
  towerScreen: function (id) {
    for (var i = 0; i < towers.length; i++) if (towers[i].id === id) { var p = project(towers[i].x, 1.0, towers[i].z); return { x: Math.round(p.x), y: Math.round(p.y) }; }
    return null;
  },
  enemyScreen: function (i) {
    var e = enemies[i]; if (!e) return null;
    var p = project(e.x, 0.5, e.z); return { x: Math.round(p.x), y: Math.round(p.y) };
  },
  isBuildable: isBuildable,
  pathLen: PATH_LEN,
  account: {
    status: function () {
      return {
        available: !!window.TDDB,
        signedIn: acctSignedIn(),
        username: window.TDDB ? TDDB.username() : '',
        displayName: window.TDDB ? TDDB.displayName() : '',
        rec: { best_wave: ACC.rec.best_wave, best_score: ACC.rec.best_score, wins: ACC.rec.wins, games: ACC.rec.games, total_kills: ACC.rec.total_kills },
        syncing: ACC.syncing, pendingSync: ACC.pendingSync, lastSyncOk: ACC.lastSyncOk, lastSyncText: ACC.lastSyncText,
        modalOpen: ACC.open, tab: ACC.tab, busy: ACC.busy
      };
    },
    open: function (tab) { openAcctModal(tab); return ACC.open; },
    close: closeAcctModal,
    refresh: function () { return refreshAccountProfile(); },
    sync: function () { return syncNow(); },
    logout: function () { doAcctLogout(); return true; }
  },
  fullscreen: {
    active: function () { return !!fsNow(); },
    element: function () { var f = fsNow(); return f ? (f.id || f.tagName) : null; },
    request: tryFullscreenOnce
  },
  debug: {
    addGold: function (n) { S.gold += n; updateHUD(true); return S.gold; },
    startWave: function (n) { if (S.phase === 'playing' && !S.waveActive) { S.prepNext = n; startWave(n); } return S.wave; },
    setPrep: function (sec) { S.prepTime = sec; return S.prepTime; },
    setLives: function (n) { S.lives = n; updateHUD(true); return S.lives; },
    endGame: function () { if (S.phase === 'playing' || S.phase === 'paused') { S.lives = 0; gameOver(); } return S.phase; },
    killAll: function () { var es = enemies.slice(); for (var i = 0; i < es.length; i++) damageEnemy(es[i], 1e9, {}); return es.length; }
  }
};

})();
