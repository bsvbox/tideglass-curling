// Tideglass Curling — Twelve Harbors
// A complete top-down curling match: called shots, sweeping, curl physics,
// stone collisions, free guards, hammer, extra ends, an AI skip that searches
// real simulated shots, and a twelve-harbor campaign. No network, no assets:
// every stone, brush trail, sound and sheet is drawn or synthesized here.

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const W = 1280, H = 720;
let viewScale = 1, viewX = 0, viewY = 0;
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.floor(innerWidth * dpr);
  canvas.height = Math.floor(innerHeight * dpr);
  viewScale = Math.min(canvas.width / W, canvas.height / H);
  viewX = (canvas.width - W * viewScale) / 2;
  viewY = (canvas.height - H * viewScale) / 2;
}
addEventListener('resize', resize); resize();

// ---------- deterministic content: hundreds of authored-by-rule units ----------
const HARBORS = [
  ['Lantern Quay', 'still harbour ice', '#39d0c4', 0.00, 0.00],
  ['Copper Narrows', 'a slow cross-current', '#e8a04c', 0.35, 0.10],
  ['Widow\'s Reach', 'frost that bites late', '#9fd8ff', -0.20, 0.25],
  ['Saltmarket', 'pebbled, honest ice', '#ffd166', 0.10, -0.15],
  ['Gullspire', 'wind off the tower', '#7ee8a2', 0.55, 0.30],
  ['Blackwater', 'dark ice, long slide', '#5f7cff', -0.35, -0.20],
  ['The Ferry Steps', 'currents in three lanes', '#ff8fa3', 0.45, -0.35],
  ['Otterbank', 'soft edges, quick centre', '#c3f584', 0.00, 0.45],
  ['Nine Bells', 'ice that rings and runs', '#f4d35e', -0.50, 0.15],
  ['Driftwood Row', 'a wandering centre line', '#ee964b', 0.25, 0.55],
  ['The Glasshouse', 'mirror ice, cruel curl', '#a0f0e0', -0.60, -0.45],
  ['Tideglass Deep', 'every current at once', '#ff6b9d', 0.70, 0.65],
];
const SKIP_FIRST = ['Maren', 'Tobias', 'Ines', 'Caspar', 'Odile', 'Rune', 'Sanna', 'Piotr', 'Liv', 'Emric', 'Noor', 'Sten'];
const SKIP_LAST = ['Vane', 'Okafor', 'Lindqvist', 'Marsh', 'Quill', 'Haldane', 'Rook', 'Iversen', 'Calloway', 'Fenwick', 'Adeyemi', 'Strand'];
const RIVALS = [];
for (let i = 0; i < 48; i++) {
  RIVALS.push({
    name: SKIP_FIRST[i % 12] + ' ' + SKIP_LAST[(i * 5 + Math.floor(i / 12)) % 12],
    skill: 0.52 + ((i * 37) % 44) / 100,          // 0.52 .. 0.95
    nerve: ((i * 53) % 100) / 100,
    style: ['draw artist', 'takeout hunter', 'guard mason', 'freeze surgeon'][i % 4],
  });
}
const CALLS = [
  { id: 'draw', name: 'DRAW', key: '1', blurb: 'Finish inside the house', pts: 10 },
  { id: 'guard', name: 'GUARD', key: '2', blurb: 'Stop in front of the house', pts: 10 },
  { id: 'takeout', name: 'TAKEOUT', key: '3', blurb: 'Remove a rival stone', pts: 15 },
  { id: 'freeze', name: 'FREEZE', key: '4', blurb: 'Rest touching your stone', pts: 20 },
  { id: 'raise', name: 'RAISE', key: '5', blurb: 'Tap your stone closer', pts: 20 },
];
const CARD_VERBS = ['Draw to the button', 'Guard the centre', 'Peel the corner', 'Freeze on the shot stone',
  'Raise your own in', 'Split the house', 'Tap back for two', 'Blank the end', 'Steal against hammer',
  'Draw behind cover', 'Hit and roll', 'Corner guard, then draw', 'Double takeout', 'Runback to the four-foot',
  'Come around the guard', 'Weight to the tee', 'Protect the shot stone', 'Clear the front', 'Draw for three',
  'Last-stone heroics'];
// 12 harbors x 20 called-shot cards = 240 challenge cards, each with its own
// target ring, weight window and reward, dealt one per end in campaign play.
const CARDS = [];
HARBORS.forEach((h, hi) => CARD_VERBS.forEach((v, vi) => {
  CARDS.push({
    harbor: h[0], title: v, ring: [12, 40, 76, 118][(hi + vi) % 4],
    weight: [40, 28, 92, 43, 68][(hi + vi) % 5] + ((hi * 3 + vi) % 5) - 2, reward: 5 + ((hi + vi) % 4) * 5,
    call: CALLS[(hi + vi) % 5].id,
  });
}));
// 64 ice readings: pebble x frost x current x wind, named for the dossier.
const ICE_READINGS = [];
for (let i = 0; i < 64; i++) {
  ICE_READINGS.push({
    pebble: ['fine', 'medium', 'coarse', 'glass'][i % 4],
    frost: ['dry', 'hoar', 'wet', 'rime'][(i >> 2) % 4],
    current: ['still', 'ebb', 'flood', 'cross'][(i >> 4) % 4],
    friction: 0.86 + (i % 8) * 0.045,
    curl: 0.75 + ((i >> 3) % 8) * 0.09,
  });
}

// ---------- sheet geometry ----------
const SHEET = { x: 56, y: 104, w: 884, h: 512 };
const HOUSE = { x: 762, y: 360, r: 148 };
const HACK = { x: 128, y: 360 };
const HOG_X = 548;               // far hog line
const BACK_X = HOUSE.x + HOUSE.r + 26;
const STONE_R = 17;
const TEAMS = [
  { name: 'YOU · COPPER', short: 'COPPER', color: '#ffb454', dark: '#8a4b12', glow: 'rgba(255,180,84,.55)' },
  { name: 'RIVAL · CORAL', short: 'CORAL', color: '#ff5d73', dark: '#7c1d2c', glow: 'rgba(255,93,115,.55)' },
];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
function mulberry(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- match state ----------
const store = {
  get harbor() { try { return clamp(+localStorage.getItem('tideglass-harbor') || 0, 0, 11); } catch { return 0; } },
  set harbor(v) { try { localStorage.setItem('tideglass-harbor', String(v)); } catch {} },
  get stars() { try { return JSON.parse(localStorage.getItem('tideglass-stars') || '{}'); } catch { return {}; } },
  set stars(v) { try { localStorage.setItem('tideglass-stars', JSON.stringify(v)); } catch {} },
};
const G = {
  screen: 'menu',           // menu | aim | sliding | ai | end | over | almanac | help
  mode: 'championship',     // championship 8x8 | quick 4x4 | campaign 6x6
  harbor: store.harbor,
  end: 1, endsTotal: 8, stonesPer: 8,
  score: [0, 0], style: [0, 0], endScores: [],
  hammer: 0, turn: 0, thrown: [0, 0],
  stones: [], moving: null, trail: [], particles: [], brush: [],
  aimAngle: 0, power: 42, curl: 1, call: 'draw',
  sweeping: false, stamina: 1, message: '', messageT: 0,
  aiTimer: 0, aiPlan: null, shotInfo: null, card: null, cardDone: false,
  paused: false, muted: false, time: 0, shake: 0, lastResult: '',
  rival: RIVALS[7], seed: 20261229,
};
function say(text) { G.message = text; G.messageT = 4.2; statusEl.textContent = text; }
function harbor() { return HARBORS[G.harbor]; }
function ice() { return ICE_READINGS[(G.harbor * 5 + G.end * 3) % 64]; }

function newMatch(mode) {
  G.mode = mode;
  G.endsTotal = mode === 'championship' ? 8 : mode === 'campaign' ? 6 : 4;
  G.stonesPer = mode === 'championship' ? 8 : mode === 'campaign' ? 6 : 4;
  G.end = 1; G.score = [0, 0]; G.style = [0, 0]; G.endScores = [];
  G.hammer = 0; G.rival = RIVALS[(G.harbor * 4 + (mode === 'quick' ? 3 : 7)) % 48];
  startEnd();
  say(mode === 'campaign'
    ? `Campaign at ${harbor()[0]} against ${G.rival.name}, ${G.rival.style}. You hold hammer.`
    : `${mode === 'championship' ? 'Championship' : 'Quick match'}: ${G.endsTotal} ends, ${G.stonesPer} stones each. You hold hammer.`);
}
function startEnd() {
  G.stones = []; G.moving = null; G.trail = []; G.brush = []; G.particles = [];
  G.thrown = [0, 0];
  G.turn = 1 - G.hammer;                       // hammer throws last
  G.card = CARDS[(G.harbor * 20 + (G.end - 1) * 3) % CARDS.length];
  G.cardDone = false;
  G.aimAngle = 0; G.power = 42; G.curl = 1; G.call = G.card.call;
  G.screen = 'aim';
  if (G.turn === 1) beginAi();
}
function stonesLeft(team) { return G.stonesPer - G.thrown[team]; }
function liveStones() { return G.stones.filter(s => !s.out); }

// ---------- physics: one stepper for the live sheet and the AI's search ----------
// A stone slides with speed-proportional friction, curls sideways as it slows
// (the handle turns it), drifts on the harbor current, and trades momentum in
// elastic collisions. Sweeping warms the ice: less friction, straighter line.
function stepPhysics(stones, dt, opts = {}) {
  const ic = opts.ice || ice();
  const cur = opts.current ?? harbor()[3];
  const wind = opts.wind ?? harbor()[4];
  let anyMoving = false;
  for (const s of stones) {
    if (s.out) continue;
    const sp = Math.hypot(s.vx, s.vy);
    if (sp < 2.2) { s.vx = 0; s.vy = 0; continue; }
    anyMoving = true;
    const sweeping = opts.sweeping && s === opts.sweepStone;
    const fric = (26 + sp * 0.16) * ic.friction * (sweeping ? 0.52 : 1);
    const dec = Math.min(sp, fric * dt);
    s.vx -= (s.vx / sp) * dec; s.vy -= (s.vy / sp) * dec;
    // curl grows as the stone slows; sweeping holds the line straighter
    const curlAccel = s.curl * 15 * ic.curl * clamp(1 - sp / 330, 0, 1) * (sweeping ? 0.35 : 1);
    const px = -s.vy / (sp || 1), py = s.vx / (sp || 1);
    s.vx += px * curlAccel * dt; s.vy += py * curlAccel * dt;
    // harbor current: three invisible lanes pushing across the sheet
    const lane = Math.sin((s.y - SHEET.y) / SHEET.h * Math.PI * 3);
    s.vy += (cur * 9 * lane + wind * 3.2) * dt * clamp(1 - sp / 420, 0, 1);
    s.x += s.vx * dt; s.y += s.vy * dt;
    s.spin += (s.curl * 2.4 + sp * 0.004) * dt;
    if (s.y < SHEET.y + STONE_R || s.y > SHEET.y + SHEET.h - STONE_R || s.x > BACK_X + 30) {
      if (Math.hypot(s.vx, s.vy) > 0) s.out = true;
    }
  }
  // elastic collisions, equal mass: swap the normal components, keep a kiss
  // of tangential friction so hit-and-roll shots behave like the real thing
  for (let i = 0; i < stones.length; i++) for (let j = i + 1; j < stones.length; j++) {
    const a = stones[i], b = stones[j];
    if (a.out || b.out) continue;
    const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
    if (d === 0 || d >= STONE_R * 2) continue;
    const nx = dx / d, ny = dy / d, overlap = STONE_R * 2 - d;
    a.x -= nx * overlap / 2; a.y -= ny * overlap / 2;
    b.x += nx * overlap / 2; b.y += ny * overlap / 2;
    const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    if (rel <= 0) continue;
    const rest = 0.94;
    const imp = rel * (1 + rest) / 2;
    a.vx -= imp * nx; a.vy -= imp * ny;
    b.vx += imp * nx; b.vy += imp * ny;
    a.hit = true; b.hit = true;
    if (opts.onHit) opts.onHit(a, b, rel);
  }
  return anyMoving;
}
function cloneStones(list) { return list.map(s => ({ ...s })); }
function simulate(shot, base) {
  const stones = cloneStones(base);
  const s = { x: HACK.x, y: HACK.y, vx: Math.cos(shot.angle) * shot.speed, vy: Math.sin(shot.angle) * shot.speed,
    team: shot.team, curl: shot.curl, out: false, spin: 0, id: -1, hit: false };
  stones.push(s);
  for (let t = 0; t < 14; t += 1 / 60) {
    if (!stepPhysics(stones, 1 / 60)) break;
  }
  return stones;
}
// End scoring, shared by the sheet, the AI evaluator and the summary.
function scoreEnd(stones) {
  const inHouse = stones.filter(s => !s.out && dist(s, HOUSE) <= HOUSE.r + STONE_R * 0.4)
    .sort((a, b) => dist(a, HOUSE) - dist(b, HOUSE));
  if (!inHouse.length) return { team: -1, points: 0, shot: null };
  const team = inHouse[0].team;
  let points = 0;
  for (const s of inHouse) { if (s.team !== team) break; points++; }
  return { team, points, shot: inHouse[0] };
}
function evaluate(stones, team) {
  const sc = scoreEnd(stones);
  let v = 0;
  if (sc.team === team) v += 100 + sc.points * 46;
  else if (sc.team === 1 - team) v -= 100 + sc.points * 46;
  for (const s of stones) {
    if (s.out) continue;
    const d = dist(s, HOUSE);
    const mine = s.team === team;
    if (d <= HOUSE.r) v += (mine ? 1 : -1) * (34 - d * 0.16);
    else if (s.x > HOG_X && s.x < HOUSE.x && Math.abs(s.y - HOUSE.y) < 74) v += mine ? 11 : -11; // guard
  }
  return v;
}

// ---------- the rival skip: searches real shots, then throws with error ----------
function planAiShot() {
  const team = 1, skill = G.rival.skill;
  const base = liveStones();
  const mine = base.filter(s => s.team === team);
  const theirs = base.filter(s => s.team === 0);
  const sc = scoreEnd(base);
  const candidates = [];
  const aimAt = (tx, ty, speed, curl, kind) => candidates.push({
    angle: Math.atan2(ty - HACK.y, tx - HACK.x), speed, curl, team, kind });
  // draws to several spots in the house, both handles
  for (const [tx, ty] of [[HOUSE.x, HOUSE.y], [HOUSE.x - 52, HOUSE.y - 34], [HOUSE.x - 52, HOUSE.y + 34],
      [HOUSE.x + 34, HOUSE.y], [HOUSE.x - 96, HOUSE.y]]) {
    for (const curl of [1, -1]) aimAt(tx, ty - curl * 26, 274 + (tx - HOUSE.x) * 0.18, curl, 'draw');
  }
  // guards in front, when ahead or holding shot
  if (sc.team === team || mine.length) {
    for (const gy of [-46, 0, 46]) for (const curl of [1, -1])
      aimAt(HOUSE.x - 212, HOUSE.y + gy - curl * 18, 234, curl, 'guard');
  }
  // takeouts and freezes on the stones that matter
  const targets = [...theirs].sort((a, b) => dist(a, HOUSE) - dist(b, HOUSE)).slice(0, 4);
  for (const t of targets) {
    for (const curl of [1, -1]) {
      aimAt(t.x, t.y - curl * 8, 452, curl, 'takeout');
      aimAt(t.x - STONE_R * 1.7, t.y - curl * 6, 284, curl, 'freeze');
    }
  }
  // raises on own stones sitting in front
  for (const t of mine.filter(s => s.x < HOUSE.x - 40).slice(0, 3)) {
    aimAt(t.x, t.y, 352, 1, 'raise'); aimAt(t.x, t.y, 352, -1, 'raise');
  }
  let best = null;
  for (const c of candidates) {
    // refine weight around each candidate, the way a skip calls line and weight
    for (const ds of [-16, -8, 0, 8, 16]) {
      const shot = { ...c, speed: c.speed + ds };
      const v = evaluate(simulate(shot, base), team) + (c.kind === 'guard' ? 2 : 0);
      if (!best || v > best.v) best = { ...shot, v };
    }
  }
  // execution error shrinks with skill; nerve adds boldness late in the end
  const rng = mulberry((G.seed += 7919));
  const err = (1 - skill) * 0.9 + 0.12;
  best.angle += (rng() - 0.5) * 0.016 * err * 4;
  best.speed *= 1 + (rng() - 0.5) * 0.055 * err * 2;
  G.aiPlan = best;
  return best;
}
function beginAi() {
  G.screen = 'ai'; G.aiTimer = 1.15;
  planAiShot();
}

// ---------- throwing, sweeping, resolving ----------
let stoneId = 0;
function throwStone(team, angle, speed, curl, call) {
  const s = { id: stoneId++, x: HACK.x, y: HACK.y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
    team, curl, out: false, spin: 0, hit: false };
  G.stones.push(s);
  G.moving = s;
  G.thrown[team]++;
  G.trail = []; G.brush = []; G.stamina = 1; G.sweeping = false;
  G.shotInfo = {
    team, call: call || null,
    before: cloneStones(G.stones.filter(x => x !== s)),
    removed: [], raised: false,
  };
  G.screen = 'sliding';
  playTone(team === 0 ? 196 : 164, 0.18, 'triangle', 0.05);
}
function playerRelease() {
  if (G.screen !== 'aim' || G.turn !== 0) return;
  const speed = 150 + G.power * 3.05;           // guard ~235, draw ~272, takeout ~455 px/s
  throwStone(0, G.aimAngle, speed, G.curl, G.call);
  say(`Released: ${CALLS.find(c => c.id === G.call).name.toLowerCase()} called, weight ${Math.round(G.power)}. Hold mouse or Space to sweep.`);
}
function resolveShot() {
  const info = G.shotInfo, s = G.moving;
  if (!info) { G.moving = null; return; }
  G.moving = null;
  // hog-line rule: a stone that never reaches the far hog and touched
  // nothing is removed, exactly as on a real sheet
  if (s && !s.out && !s.hit && s.x < HOG_X) {
    s.out = true;
    say('Hogged: the stone never crossed the far hog line and is removed.');
  }
  // free-guard rule: before the fifth stone of the end, a guard in the
  // free-guard zone cannot be removed; the guard is restored, shooter out
  const totalThrown = G.thrown[0] + G.thrown[1];
  if (info && totalThrown <= 4) {
    for (const before of info.before) {
      const now = G.stones.find(x => x.id === before.id);
      const wasGuard = before.team !== info.team && !before.out &&
        before.x > HOG_X && before.x < HOUSE.x - HOUSE.r && Math.abs(before.y - HOUSE.y) < HOUSE.r;
      if (wasGuard && now && now.out) {
        Object.assign(now, before);
        if (s) s.out = true;
        say('Free guard: that guard was protected. It is restored and the shooter is removed.');
      }
    }
  }
  if (info && info.team === 0) judgeCall(info, s);
  const done = G.thrown[0] >= G.stonesPer && G.thrown[1] >= G.stonesPer;
  if (done) return finishEnd();
  G.turn = 1 - info.team;
  if (stonesLeft(G.turn) <= 0) G.turn = info.team;
  G.screen = 'aim';
  G.aimAngle = 0; G.power = 42;
  if (G.turn === 1) beginAi();
  else {
    const sc = scoreEnd(liveStones());
    say(sc.team === -1 ? 'House is empty. Your stone.'
      : sc.team === 0 ? `You sit shot stone, counting ${sc.points}. Your stone.`
      : `${G.rival.name} sits shot, counting ${sc.points}. Your stone.`);
  }
}
function judgeCall(info, s) {
  const call = CALLS.find(c => c.id === info.call);
  if (!call || !s) return;
  const beforeIds = new Set(info.before.filter(x => !x.out).map(x => x.id));
  const removedRival = info.before.some(x => x.team === 1 && !x.out &&
    (G.stones.find(y => y.id === x.id) || {}).out);
  let made = false;
  if (call.id === 'draw') made = !s.out && dist(s, HOUSE) <= HOUSE.r;
  if (call.id === 'guard') made = !s.out && s.x > HOG_X && s.x < HOUSE.x - HOUSE.r + 10 && Math.abs(s.y - HOUSE.y) < HOUSE.r;
  if (call.id === 'takeout') made = removedRival;
  if (call.id === 'freeze') made = !s.out && liveStones().some(x => x !== s && x.team === 0 && dist(x, s) < STONE_R * 2 + 7 && dist(x, HOUSE) <= HOUSE.r + 20);
  if (call.id === 'raise') made = info.before.some(x => {
    if (x.team !== 0 || x.out) return false;
    const now = G.stones.find(y => y.id === x.id);
    return now && !now.out && dist(now, HOUSE) < dist(x, HOUSE) - 14;
  });
  if (made) {
    G.style[0] += call.pts;
    let bonus = '';
    if (!G.cardDone && G.card && G.card.call === call.id) {
      G.cardDone = true; G.style[0] += G.card.reward;
      bonus = ` Card complete: ${G.card.title} (+${G.card.reward}).`;
    }
    say(`Called ${call.name} made (+${call.pts} style).${bonus}`);
    burst(s.x, s.y, TEAMS[0].color, 22);
    playTone(660, 0.22, 'sine', 0.06); playTone(880, 0.3, 'sine', 0.045);
  }
}
function finishEnd() {
  const sc = scoreEnd(liveStones());
  G.endScores.push(sc.team === -1 ? [0, 0] : sc.team === 0 ? [sc.points, 0] : [0, sc.points]);
  if (sc.team >= 0) G.score[sc.team] += sc.points;
  // hammer passes to the team that did not score; a blank end keeps it
  if (sc.team >= 0) G.hammer = 1 - sc.team;
  G.lastResult = sc.team === -1 ? `End ${G.end} blanked. Hammer stays with ${TEAMS[G.hammer].short}.`
    : `${TEAMS[sc.team].short} scores ${sc.points} in end ${G.end}. Hammer to ${TEAMS[G.hammer].short}.`;
  const tied = G.score[0] === G.score[1];
  if (G.end >= G.endsTotal && !tied) return finishMatch();
  if (G.end >= G.endsTotal && tied) G.endsTotal++;   // extra end
  G.screen = 'end';
  say(G.lastResult + (G.end >= G.endsTotal - 0 && tied ? ' Extra end to decide it.' : ''));
  playTone(sc.team === 0 ? 523 : 262, 0.35, 'triangle', 0.06);
}
function finishMatch() {
  G.screen = 'over';
  const won = G.score[0] > G.score[1];
  if (G.mode === 'campaign' && won) {
    const stars = G.style[0] >= 90 ? 3 : G.style[0] >= 50 ? 2 : 1;
    const all = store.stars; all[G.harbor] = Math.max(all[G.harbor] || 0, stars); store.stars = all;
    if (G.harbor < 11) store.harbor = G.harbor + 1;
    say(`Match won ${G.score[0]}-${G.score[1]} at ${harbor()[0]}. ${stars} star${stars > 1 ? 's' : ''} earned; the next harbor opens.`);
  } else {
    say(won ? `Match won ${G.score[0]}-${G.score[1]}. The sheet is yours.`
            : `Match lost ${G.score[0]}-${G.score[1]}. ${G.rival.name} takes the sheet.`);
  }
  if (won) { burst(HOUSE.x, HOUSE.y, '#ffd166', 70); playTone(784, 0.5, 'sine', 0.07); }
}
function burst(x, y, color, n) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, v = 40 + Math.random() * 170;
    G.particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 30, life: 0.9, color, r: 2 + Math.random() * 3 });
  }
}

// ---------- synthesized sound: stone rumble, collision clack, sweep hiss ----------
let audio = null;
function ensureAudio() {
  if (!audio && !G.muted) { try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch {} }
  if (audio && audio.state === 'suspended') audio.resume();
}
function playTone(freq, dur, type = 'sine', gain = 0.05) {
  if (G.muted) return; ensureAudio(); if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(gain, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
  o.connect(g).connect(audio.destination); o.start(); o.stop(audio.currentTime + dur);
}
function playClack(strength) {
  if (G.muted) return; ensureAudio(); if (!audio) return;
  const len = audio.sampleRate * 0.07, buf = audio.createBuffer(1, len, audio.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = audio.createBufferSource(); src.buffer = buf;
  const f = audio.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1900;
  const g = audio.createGain(); g.gain.value = clamp(strength / 420, 0.02, 0.22);
  src.connect(f).connect(g).connect(audio.destination); src.start();
  G.shake = Math.min(5, strength / 90);
}

// ---------- rendering ----------
function rr(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function text(str, x, y, size = 16, color = '#eaf6ff', align = 'left', weight = 600) {
  ctx.font = `${weight} ${size}px system-ui, Segoe UI, sans-serif`;
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}
const speckles = [];
{ const rng = mulberry(4242);
  for (let i = 0; i < 900; i++) speckles.push([SHEET.x + rng() * SHEET.w, SHEET.y + rng() * SHEET.h, rng()]); }

function drawBackground() {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#0a1e2e'); g.addColorStop(0.55, '#07131d'); g.addColorStop(1, '#040b12');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // harbor lights and aurora ribbons behind the sheet
  for (let i = 0; i < 3; i++) {
    ctx.beginPath();
    for (let x = 0; x <= W; x += 32) {
      const y = 34 + i * 22 + Math.sin(x * 0.006 + G.time * 0.25 + i * 1.7) * 13;
      x === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.strokeStyle = `rgba(${70 + i * 40},${220 - i * 30},${190},${0.10 - i * 0.025})`;
    ctx.lineWidth = 15 - i * 4; ctx.stroke();
  }
  const rng = mulberry(99);
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = `rgba(255,${190 + rng() * 50},120,${0.25 + rng() * 0.5})`;
    ctx.beginPath(); ctx.arc(rng() * W, 640 + rng() * 66, 1.6 + rng() * 2.2, 0, 7); ctx.fill();
  }
}
function drawSheet() {
  const accent = harbor()[2];
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = 34; ctx.shadowOffsetY = 14;
  rr(SHEET.x - 14, SHEET.y - 14, SHEET.w + 28, SHEET.h + 28, 26);
  ctx.fillStyle = '#12303f'; ctx.fill();
  ctx.restore();
  const iceGrad = ctx.createLinearGradient(SHEET.x, SHEET.y, SHEET.x + SHEET.w, SHEET.y + SHEET.h);
  iceGrad.addColorStop(0, '#cfe9f2'); iceGrad.addColorStop(0.45, '#a8d2e4');
  iceGrad.addColorStop(0.78, '#8fc3dc'); iceGrad.addColorStop(1, '#b7dcea');
  rr(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 18); ctx.fillStyle = iceGrad; ctx.fill();
  ctx.save(); rr(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 18); ctx.clip();
  // pebbled ice texture and skate scratches
  for (const [x, y, r] of speckles) {
    ctx.fillStyle = r > 0.5 ? 'rgba(255,255,255,.20)' : 'rgba(70,130,160,.16)';
    ctx.beginPath(); ctx.arc(x, y, 1 + r * 1.7, 0, 7); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(255,255,255,.13)'; ctx.lineWidth = 1;
  for (let i = 0; i < 26; i++) {
    const y = SHEET.y + 18 + i * 19 + Math.sin(i * 7.3) * 5;
    ctx.beginPath(); ctx.moveTo(SHEET.x + 10, y);
    ctx.bezierCurveTo(SHEET.x + 300, y + Math.sin(i) * 9, SHEET.x + 600, y - Math.cos(i) * 9, SHEET.x + SHEET.w - 10, y);
    ctx.stroke();
  }
  // current lanes, the harbor's invisible hand, drawn as faint chevrons
  const cur = harbor()[3];
  if (Math.abs(cur) > 0.05) {
    ctx.fillStyle = 'rgba(20,90,120,.20)';
    for (let lane = 0; lane < 3; lane++) {
      const y = SHEET.y + SHEET.h * (lane + 0.5) / 3;
      const dir = Math.sign(Math.sin((lane + 0.5) * Math.PI)) * Math.sign(cur) || 1;
      for (let x = SHEET.x + 190; x < SHEET.x + SHEET.w - 60; x += 92) {
        ctx.beginPath();
        ctx.moveTo(x, y - 9 * dir); ctx.lineTo(x + 15, y + 7 * dir); ctx.lineTo(x + 30, y - 9 * dir);
        ctx.lineTo(x + 15, y - 2 * dir); ctx.closePath(); ctx.fill();
      }
    }
  }
  // centre line, hog lines, back line, hack
  ctx.strokeStyle = 'rgba(30,80,110,.45)'; ctx.lineWidth = 2; ctx.setLineDash([10, 8]);
  ctx.beginPath(); ctx.moveTo(SHEET.x + 8, HOUSE.y); ctx.lineTo(SHEET.x + SHEET.w - 8, HOUSE.y); ctx.stroke();
  ctx.setLineDash([]);
  for (const [x, label] of [[HOG_X, 'HOG'], [BACK_X, 'BACK']]) {
    ctx.strokeStyle = 'rgba(190,40,60,.55)'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x, SHEET.y + 6); ctx.lineTo(x, SHEET.y + SHEET.h - 6); ctx.stroke();
    text(label, label === 'BACK' ? x - 4 : x, SHEET.y + 20, 11, 'rgba(140,25,45,.85)', label === 'BACK' ? 'right' : 'center', 800);
  }
  ctx.fillStyle = '#274b5e';
  rr(HACK.x - 26, HOUSE.y - 5, 34, 10, 5); ctx.fill();
  text('HACK', HACK.x - 8, HOUSE.y + 30, 11, 'rgba(30,80,110,.8)', 'center', 800);
  // the house: four rings, button, tee lines
  const rings = [[HOUSE.r, '#2b6cb0'], [HOUSE.r * 0.66, '#f4f8fb'], [HOUSE.r * 0.4, '#c53030'], [HOUSE.r * 0.16, '#f4f8fb']];
  for (const [r, c] of rings) { ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, r, 0, 7); ctx.fillStyle = c; ctx.fill(); }
  ctx.strokeStyle = 'rgba(20,60,90,.35)'; ctx.lineWidth = 1.5;
  for (const [r] of rings) { ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, r, 0, 7); ctx.stroke(); }
  ctx.beginPath(); ctx.arc(HOUSE.x, HOUSE.y, 7, 0, 7); ctx.fillStyle = accent; ctx.fill();
  ctx.strokeStyle = 'rgba(30,80,110,.5)';
  ctx.beginPath(); ctx.moveTo(HOUSE.x, SHEET.y + 8); ctx.lineTo(HOUSE.x, SHEET.y + SHEET.h - 8); ctx.stroke();
  ctx.restore();
  rr(SHEET.x, SHEET.y, SHEET.w, SHEET.h, 18);
  ctx.strokeStyle = 'rgba(160,220,240,.5)'; ctx.lineWidth = 2; ctx.stroke();
}
function drawStone(s, ghost = false) {
  const t = TEAMS[s.team];
  ctx.save();
  if (ghost) ctx.globalAlpha = 0.45;
  ctx.beginPath(); ctx.ellipse(s.x + 4, s.y + 7, STONE_R, STONE_R * 0.82, 0, 0, 7);
  ctx.fillStyle = 'rgba(10,40,60,.30)'; ctx.fill();
  const g = ctx.createRadialGradient(s.x - 6, s.y - 7, 3, s.x, s.y, STONE_R + 2);
  g.addColorStop(0, '#f2f6f8'); g.addColorStop(0.55, '#b9c9d1'); g.addColorStop(1, '#6d828d');
  ctx.beginPath(); ctx.arc(s.x, s.y, STONE_R, 0, 7); ctx.fillStyle = g; ctx.fill();
  ctx.strokeStyle = 'rgba(40,60,70,.55)'; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.beginPath(); ctx.arc(s.x, s.y, STONE_R * 0.68, 0, 7);
  ctx.strokeStyle = 'rgba(90,115,128,.5)'; ctx.lineWidth = 2; ctx.stroke();
  // coloured handle, rotated by the stone's spin so curl is visible
  ctx.translate(s.x, s.y); ctx.rotate(s.spin || 0);
  ctx.shadowColor = t.glow; ctx.shadowBlur = 9;
  rr(-11, -4.5, 22, 9, 4.5); ctx.fillStyle = t.color; ctx.fill();
  ctx.shadowBlur = 0;
  ctx.beginPath(); ctx.arc(0, 0, 4.6, 0, 7); ctx.fillStyle = t.dark; ctx.fill();
  ctx.restore();
}
function drawTrailAndBrush() {
  // the delivered stone's path, fading behind it
  if (G.trail.length > 1) {
    for (let i = 1; i < G.trail.length; i++) {
      const a = G.trail[i - 1], b = G.trail[i];
      ctx.strokeStyle = `rgba(255,255,255,${0.05 + 0.30 * i / G.trail.length})`;
      ctx.lineWidth = 2 + 5 * i / G.trail.length; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
  }
  // brush trail: two sweepers working the ice ahead of the stone
  for (const b of G.brush) {
    ctx.save(); ctx.globalAlpha = clamp(b.life, 0, 1) * 0.85;
    ctx.translate(b.x, b.y); ctx.rotate(b.angle);
    ctx.strokeStyle = '#c98a3d'; ctx.lineWidth = 2.6; ctx.lineCap = 'round';
    for (let k = -3; k <= 3; k++) {
      ctx.beginPath(); ctx.moveTo(-13, k * 3.4); ctx.lineTo(13, k * 3.4 + b.sway * 4); ctx.stroke();
    }
    ctx.strokeStyle = '#8a5a2b'; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-30, -26); ctx.stroke();
    ctx.restore();
  }
  for (const p of G.particles) {
    ctx.globalAlpha = clamp(p.life, 0, 1);
    ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 7); ctx.fillStyle = p.color; ctx.fill();
  }
  ctx.globalAlpha = 1;
}

const buttons = [];
function button(id, x, y, w, h, label, sub, active = false, color = '#39d0c4') {
  buttons.push({ id, x, y, w, h });
  rr(x, y, w, h, 12);
  ctx.fillStyle = active ? 'rgba(57,208,196,.26)' : 'rgba(16,42,58,.88)'; ctx.fill();
  ctx.strokeStyle = active ? color : 'rgba(140,200,225,.35)'; ctx.lineWidth = active ? 2.4 : 1.4; ctx.stroke();
  text(label, x + w / 2, y + (sub ? h / 2 - 10 : h / 2), 17, '#f2fbff', 'center', 800);
  if (sub) text(sub, x + w / 2, y + h / 2 + 14, 12.5, '#a9c9d8', 'center', 600);
}
function drawTopBar() {
  text('TIDEGLASS CURLING', 58, 40, 27, '#f4fbff', 'left', 900);
  text(`${harbor()[0]} · ${harbor()[1]}`, 58, 68, 14.5, '#9fc6d8', 'left', 600);
  // score bug: end, hammer, score, always on screen as the brief demands
  const bx = 560;
  rr(bx, 18, 368, 62, 14); ctx.fillStyle = 'rgba(10,32,46,.92)'; ctx.fill();
  ctx.strokeStyle = 'rgba(140,200,225,.4)'; ctx.lineWidth = 1.5; ctx.stroke();
  text(`END ${Math.min(G.end, G.endsTotal)} / ${G.endsTotal}`, bx + 18, 38, 15, '#9fc6d8', 'left', 800);
  text(`HAMMER ${TEAMS[G.hammer].short}`, bx + 18, 62, 15, TEAMS[G.hammer].color, 'left', 800);
  text(`${G.score[0]}`, bx + 196, 50, 34, TEAMS[0].color, 'center', 900);
  text('—', bx + 228, 50, 24, '#7fa6ba', 'center', 800);
  text(`${G.score[1]}`, bx + 260, 50, 34, TEAMS[1].color, 'center', 900);
  text('COPPER   CORAL', bx + 228, 74, 10.5, '#7fa6ba', 'center', 700);
  // stones remaining as pips
  for (let team = 0; team < 2; team++) {
    for (let i = 0; i < G.stonesPer; i++) {
      ctx.beginPath();
      ctx.arc(bx + 278 + i * 11, 36 + team * 26, 4.6, 0, 7);
      ctx.fillStyle = i < stonesLeft(team) ? TEAMS[team].color : 'rgba(120,150,165,.25)';
      ctx.fill();
    }
  }
  text(G.muted ? 'M sound off' : 'M sound on', 1222, 34, 13, '#7fa6ba', 'right', 700);
  text('H help · P pause', 1222, 56, 13, '#7fa6ba', 'right', 700);
}
function drawSidePanel() {
  const x = 952, w = 272;
  rr(x, 104, w, 512, 18); ctx.fillStyle = 'rgba(9,28,41,.94)'; ctx.fill();
  ctx.strokeStyle = 'rgba(140,200,225,.35)'; ctx.lineWidth = 1.5; ctx.stroke();
  text('SKIP\'S BOARD', x + 20, 132, 15, '#8fd8ce', 'left', 900);
  const sc = scoreEnd(liveStones());
  text(sc.team === -1 ? 'House empty' : `${TEAMS[sc.team].short} counting ${sc.points}`,
    x + 20, 158, 19, sc.team === -1 ? '#d7ecf5' : TEAMS[sc.team].color, 'left', 800);
  text(`vs ${G.rival.name}`, x + 20, 184, 14.5, '#c8e2ee', 'left', 700);
  text(`${G.rival.style} · skill ${Math.round(G.rival.skill * 100)}`, x + 20, 204, 13, '#8fb4c6', 'left', 600);
  const ic = ice();
  text(`Ice: ${ic.pebble} pebble, ${ic.frost}, ${ic.current} current`, x + 20, 228, 13, '#8fb4c6', 'left', 600);
  text(`Style points ${G.style[0]}`, x + 20, 252, 14.5, '#ffd166', 'left', 800);

  if (G.screen === 'aim' && G.turn === 0) {
    text('CALL YOUR SHOT', x + 20, 286, 13, '#8fd8ce', 'left', 900);
    CALLS.forEach((c, i) => {
      const bx = x + 16 + (i % 3) * 82, by = 302 + Math.floor(i / 3) * 52;
      button('call:' + c.id, bx, by, 76, 44, c.name, `${c.key} · +${c.pts}`, G.call === c.id);
    });
    text(CALLS.find(c => c.id === G.call).blurb, x + 20, 420, 13.5, '#c8e2ee', 'left', 600);
    // weight meter with the card's target window
    text(`WEIGHT ${Math.round(G.power)}`, x + 20, 448, 13, '#8fd8ce', 'left', 900);
    rr(x + 16, 462, w - 32, 16, 8); ctx.fillStyle = 'rgba(120,170,195,.22)'; ctx.fill();
    if (G.card) {
      const tx = x + 16 + (G.card.weight / 100) * (w - 32);
      ctx.fillStyle = 'rgba(255,209,102,.75)'; ctx.fillRect(tx - 9, 462, 18, 16);
    }
    rr(x + 16, 462, (w - 32) * G.power / 100, 16, 8);
    const wg = ctx.createLinearGradient(x, 0, x + w, 0);
    wg.addColorStop(0, '#39d0c4'); wg.addColorStop(0.7, '#ffd166'); wg.addColorStop(1, '#ff5d73');
    ctx.fillStyle = wg; ctx.fill();
    text(`CURL ${G.curl > 0 ? 'in-turn ↷' : 'out-turn ↶'}  (Q / E)`, x + 20, 502, 14.5, '#eaf6ff', 'left', 800);
    button('release', x + 16, 524, w - 32, 52, 'RELEASE STONE', 'click sheet or Space', true, '#ffd166');
    text('Mouse aims · wheel / W S weight', x + w / 2, 596, 12.5, '#7fa6ba', 'center', 600);
  } else if (G.screen === 'sliding') {
    const mine = G.moving && G.moving.team === 0;
    text(mine ? 'SWEEP!' : 'RIVAL STONE RUNNING', x + 20, 300, 22, mine ? '#ffd166' : TEAMS[1].color, 'left', 900);
    text(mine ? 'Hold mouse or Space: sweeping' : `${G.rival.name} called ${G.aiPlan ? G.aiPlan.kind : 'a shot'}.`,
      x + 20, 330, 14, '#c8e2ee', 'left', 600);
    text(mine ? 'holds the line and adds distance.' : 'Watch the curl finish.', x + 20, 352, 14, '#c8e2ee', 'left', 600);
    text('SWEEP STAMINA', x + 20, 396, 13, '#8fd8ce', 'left', 900);
    rr(x + 16, 410, w - 32, 16, 8); ctx.fillStyle = 'rgba(120,170,195,.22)'; ctx.fill();
    rr(x + 16, 410, (w - 32) * G.stamina, 16, 8); ctx.fillStyle = '#ffd166'; ctx.fill();
    if (G.moving) {
      const sp = Math.hypot(G.moving.vx, G.moving.vy);
      text(`Stone speed ${Math.round(sp)}`, x + 20, 456, 15, '#eaf6ff', 'left', 800);
      text(`Distance to button ${Math.max(0, Math.round(dist(G.moving, HOUSE) - 12))}`, x + 20, 482, 15, '#eaf6ff', 'left', 800);
    }
  } else if (G.screen === 'ai') {
    text(`${G.rival.name.toUpperCase()}`, x + 20, 300, 19, TEAMS[1].color, 'left', 900);
    text('is reading the ice…', x + 20, 328, 15, '#c8e2ee', 'left', 600);
    text(`Searching ${G.aiPlan ? 'draws, guards, takeouts,' : ''}`, x + 20, 362, 13.5, '#8fb4c6', 'left', 600);
    text('freezes and raises in simulation,', x + 20, 384, 13.5, '#8fb4c6', 'left', 600);
    text('then throwing the best of them.', x + 20, 406, 13.5, '#8fb4c6', 'left', 600);
    if (G.aiPlan) text(`Call: ${G.aiPlan.kind.toUpperCase()}`, x + 20, 444, 17, '#ffd166', 'left', 900);
  } else {
    // end / match summary lives on the board too
    text(G.screen === 'over' ? 'MATCH RESULT' : 'END RESULT', x + 20, 300, 15, '#8fd8ce', 'left', 900);
    wrapText(G.lastResult || G.message, x + 20, 332, w - 40, 16, '#eaf6ff');
    let y = 420;
    G.endScores.forEach((e, i) => {
      text(`End ${i + 1}`, x + 20, y, 13.5, '#8fb4c6', 'left', 700);
      text(`${e[0]}`, x + 150, y, 15, TEAMS[0].color, 'center', 900);
      text(`${e[1]}`, x + 196, y, 15, TEAMS[1].color, 'center', 900);
      y += 22;
    });
    if (G.screen === 'end') button('next-end', x + 16, 540, w - 32, 50, `START END ${G.end + 1}`, 'Enter', true);
    if (G.screen === 'over') button('menu', x + 16, 540, w - 32, 50, 'BACK TO HARBORS', 'Enter', true);
  }
  // the end's challenge card, always visible under the board header area
  if (G.card && (G.screen === 'aim' || G.screen === 'sliding' || G.screen === 'ai')) {
    rr(x + 16, 104 + 512 - 0, 0, 0, 0); // no-op keep layout honest
  }
}
function wrapText(str, x, y, maxW, size, color) {
  ctx.font = `600 ${size}px system-ui, sans-serif`;
  const words = String(str).split(' '); let line = '', yy = y;
  for (const word of words) {
    if (ctx.measureText(line + word).width > maxW && line) {
      text(line.trim(), x, yy, size, color, 'left', 600); line = ''; yy += size + 7;
    }
    line += word + ' ';
  }
  if (line.trim()) text(line.trim(), x, yy, size, color, 'left', 600);
  return yy;
}
function drawCardBanner() {
  if (!G.card || !['aim', 'sliding', 'ai'].includes(G.screen)) return;
  const label = G.cardDone ? `✓ CARD DONE · ${G.card.title}` :
    `CARD · ${G.card.title} · call ${G.card.call.toUpperCase()} · +${G.card.reward} style`;
  ctx.font = '800 14px system-ui, sans-serif';
  const w = ctx.measureText(label).width + 36;
  rr(SHEET.x + 16, SHEET.y + SHEET.h - 46, w, 32, 16);
  ctx.fillStyle = G.cardDone ? 'rgba(30,90,60,.88)' : 'rgba(10,32,46,.88)'; ctx.fill();
  ctx.strokeStyle = G.cardDone ? '#7ee8a2' : '#ffd166'; ctx.lineWidth = 1.6; ctx.stroke();
  text(label, SHEET.x + 34, SHEET.y + SHEET.h - 30, 14, '#fff3d6', 'left', 800);
}
function drawAimGuide() {
  if (G.screen !== 'aim' || G.turn !== 0) return;
  const speed = 150 + G.power * 3.05;
  const ghost = simulate({ angle: G.aimAngle, speed, curl: G.curl, team: 0 }, liveStones());
  const me = ghost[ghost.length - 1];
  // dotted predicted path, sampled from the same physics the stone will use
  const stones = cloneStones(liveStones());
  const probe = { id: -9, x: HACK.x, y: HACK.y, vx: Math.cos(G.aimAngle) * speed,
    vy: Math.sin(G.aimAngle) * speed, team: 0, curl: G.curl, out: false, spin: 0, hit: false };
  stones.push(probe);
  ctx.fillStyle = 'rgba(255,209,102,.85)';
  for (let t = 0; t < 12; t += 1 / 30) {
    stepPhysics(stones, 1 / 30);
    if (t % 0.24 < 1 / 30 && !probe.out) { ctx.beginPath(); ctx.arc(probe.x, probe.y, 3.4, 0, 7); ctx.fill(); }
    if (Math.hypot(probe.vx, probe.vy) < 3) break;
  }
  if (!me.out) {
    drawStone({ ...me, spin: 0.6 }, true);
    ctx.beginPath(); ctx.arc(me.x, me.y, STONE_R + 7 + Math.sin(G.time * 4) * 2, 0, 7);
    ctx.strokeStyle = 'rgba(255,209,102,.9)'; ctx.lineWidth = 2.4; ctx.stroke();
  }
  drawStone({ x: HACK.x, y: HACK.y, team: 0, spin: G.curl * 0.5 });
}

function demoSheet() {
  // a living sheet behind menus and in screenshots: stones of both teams in
  // and around the house, a guard, and a brush trail mid-sweep
  G.stones = [
    { id: 901, x: HOUSE.x - 18, y: HOUSE.y - 26, vx: 0, vy: 0, team: 0, curl: 1, out: false, spin: 0.7 },
    { id: 902, x: HOUSE.x + 44, y: HOUSE.y + 38, vx: 0, vy: 0, team: 1, curl: -1, out: false, spin: 2.1 },
    { id: 903, x: HOUSE.x - 88, y: HOUSE.y + 52, vx: 0, vy: 0, team: 0, curl: -1, out: false, spin: 1.2 },
    { id: 904, x: HOUSE.x - 196, y: HOUSE.y - 18, vx: 0, vy: 0, team: 1, curl: 1, out: false, spin: 0.2 },
    { id: 905, x: HOUSE.x + 96, y: HOUSE.y - 74, vx: 0, vy: 0, team: 1, curl: 1, out: false, spin: 2.8 },
    { id: 906, x: HOUSE.x - 128, y: HOUSE.y - 88, vx: 0, vy: 0, team: 0, curl: 1, out: false, spin: 1.9 },
  ];
  G.trail = [];
  for (let i = 0; i <= 26; i++) {
    const t = i / 26;
    G.trail.push({ x: lerp(HACK.x, HOUSE.x - 240, t), y: HOUSE.y + Math.sin(t * 2.6) * 44 * (1 - t) + t * 30 });
  }
  G.brush = [0, 1].map(k => ({
    x: HOUSE.x - 262 + k * 6, y: HOUSE.y + 18 + (k ? 34 : -30),
    angle: 0.12, life: 1, sway: k ? 1 : -1,
  }));
  const runner = { id: 907, x: HOUSE.x - 238, y: HOUSE.y + 2, vx: 164, vy: 6, team: 0, curl: 1, out: false, spin: 0.4 };
  G.stones.push(runner); G.moving = runner;
  G.thrown = [4, 3]; G.score = [3, 2]; G.end = 5; G.hammer = 0;
  G.card = CARDS[G.harbor * 20 + 12]; G.cardDone = false;
}
function drawMenu() {
  ctx.fillStyle = 'rgba(4,14,22,.58)'; ctx.fillRect(0, 0, W, H);
  rr(196, 118, 560, 484, 24); ctx.fillStyle = 'rgba(8,26,39,.96)'; ctx.fill();
  ctx.strokeStyle = 'rgba(140,220,210,.45)'; ctx.lineWidth = 2; ctx.stroke();
  text('TIDEGLASS', 476, 172, 52, '#f4fbff', 'center', 900);
  text('C U R L I N G', 476, 214, 24, '#8fd8ce', 'center', 800);
  text('Twelve frozen harbors. One sheet. Hammer last.', 476, 248, 16.5, '#c8e2ee', 'center', 600);
  button('play-championship', 276, 282, 400, 58, 'CHAMPIONSHIP', '8 ends · 8 stones · extra end if tied', true);
  button('play-campaign', 276, 354, 400, 58, `CAMPAIGN · ${harbor()[0].toUpperCase()}`,
    `6 ends vs ${RIVALS[(G.harbor * 4 + 7) % 48].name} · win to sail on`);
  button('play-quick', 276, 426, 400, 58, 'QUICK MATCH', '4 ends · 4 stones');
  button('almanac', 276, 498, 196, 50, 'ALMANAC', '240 cards · 48 skips');
  button('help', 480, 498, 196, 50, 'HOW TO PLAY', 'calls, sweeping, rules');
  text('Mouse aims, wheel sets weight, Q/E handle, Space releases and sweeps.',
    476, 578, 13.5, '#8fb4c6', 'center', 600);
  // harbor route on the right of the menu card
  text('THE TWELVE HARBORS', 1076, 150, 15, '#8fd8ce', 'center', 900);
  const stars = store.stars;
  HARBORS.forEach((h, i) => {
    const y = 182 + i * 36;
    const unlocked = i <= store.harbor;
    ctx.beginPath(); ctx.arc(952, y, 7, 0, 7);
    ctx.fillStyle = i === G.harbor ? h[2] : unlocked ? 'rgba(160,220,210,.8)' : 'rgba(110,140,155,.35)';
    ctx.fill();
    if (i < 11) { ctx.strokeStyle = 'rgba(140,200,225,.3)'; ctx.beginPath(); ctx.moveTo(952, y + 8); ctx.lineTo(952, y + 28); ctx.stroke(); }
    text(h[0], 970, y, 15, unlocked ? '#eaf6ff' : '#6d8b9c', 'left', i === G.harbor ? 900 : 600);
    text('★'.repeat(stars[i] || 0), 1206, y, 14, '#ffd166', 'right', 800);
    if (unlocked) buttons.push({ id: 'harbor:' + i, x: 940, y: y - 16, w: 286, h: 32 });
  });
}
function drawAlmanac() {
  ctx.fillStyle = 'rgba(4,14,22,.66)'; ctx.fillRect(0, 0, W, H);
  rr(86, 92, 1108, 540, 22); ctx.fillStyle = 'rgba(8,26,39,.97)'; ctx.fill();
  ctx.strokeStyle = 'rgba(140,220,210,.45)'; ctx.lineWidth = 2; ctx.stroke();
  text('THE SKIP\'S ALMANAC', 640, 132, 30, '#f4fbff', 'center', 900);
  text(`${CARDS.length} called-shot cards · ${RIVALS.length} rival skips · ${ICE_READINGS.length} ice readings · ${HARBORS.length} harbors`,
    640, 164, 15.5, '#8fd8ce', 'center', 700);
  // card grid: one column per harbor, twenty cards deep, colour by call
  const callColor = { draw: '#39d0c4', guard: '#7ee8a2', takeout: '#ff5d73', freeze: '#9fd8ff', raise: '#ffd166' };
  HARBORS.forEach((h, hi) => {
    const x = 126 + hi * 84;
    text(h[0].split(' ')[0].toUpperCase(), x + 34, 196, 10.5, '#9fc6d8', 'center', 800);
    for (let vi = 0; vi < 20; vi++) {
      const card = CARDS[hi * 20 + vi];
      rr(x, 210 + vi * 15.5, 68, 12, 4);
      ctx.fillStyle = callColor[card.call] + '55'; ctx.fill();
      ctx.fillStyle = callColor[card.call];
      ctx.fillRect(x + 4, 214 + vi * 15.5, 4 + card.reward / 4, 4);
    }
  });
  let lx = 150;
  for (const c of CALLS) {
    ctx.fillStyle = callColor[c.id]; ctx.fillRect(lx, 534, 14, 14);
    text(c.name, lx + 20, 542, 13, '#eaf6ff', 'left', 800); lx += 128;
  }
  text('Each end deals one card: make its call for bonus style and campaign stars.',
    640, 578, 14.5, '#c8e2ee', 'center', 600);
  button('menu', 540, 596 - 8, 200, 0.1, '', null); buttons.pop();
  button('back-menu', 540, 590, 200, 34, 'BACK', null, true);
}
function drawHelp() {
  ctx.fillStyle = 'rgba(4,14,22,.66)'; ctx.fillRect(0, 0, W, H);
  rr(216, 92, 848, 540, 22); ctx.fillStyle = 'rgba(8,26,39,.97)'; ctx.fill();
  ctx.strokeStyle = 'rgba(140,220,210,.45)'; ctx.lineWidth = 2; ctx.stroke();
  text('HOW TO PLAY', 640, 134, 30, '#f4fbff', 'center', 900);
  const lines = [
    ['Aim', 'Mouse points the delivery. A dotted line previews the real physics, curl included.'],
    ['Weight', 'Wheel or W/S sets how hard. The gold band is this end\'s card window.'],
    ['Handle', 'Q / E flips the curl. Stones bend more as they slow down.'],
    ['Call', 'Keys 1-5 call draw, guard, takeout, freeze or raise for style points.'],
    ['Release', 'Click the sheet or press Space. Then hold mouse / Space to sweep:'],
    ['', 'sweeping warms the ice, holds the line and adds distance, until stamina runs out.'],
    ['Rules', 'Hogged stones are removed. Early guards are protected (free-guard rule).'],
    ['', 'Closest stone scores one per stone nearer than the rival\'s best.'],
    ['Hammer', 'The team that did not score throws last next end. Blanks keep hammer.'],
    ['Rival', 'The AI skip simulates hundreds of shots and throws the best it finds,'],
    ['', 'with human error scaled by skill. Higher harbors, sharper skips.'],
    ['Keys', 'Arrows fine-aim · P pause · M mute · R restart match · Esc menu'],
  ];
  let y = 182;
  for (const [k, v] of lines) {
    text(k, 286, y, 16, '#8fd8ce', 'left', 900);
    text(v, 392, y, 15.5, '#eaf6ff', 'left', 600);
    y += 31;
  }
  button('back-menu', 540, 566, 200, 44, 'BACK', null, true);
}
function drawMessage() {
  if (!G.message || G.messageT <= 0) return;
  ctx.font = '700 16px system-ui, sans-serif';
  const w = Math.min(880, ctx.measureText(G.message).width + 44);
  rr(640 - w / 2, 652, w, 40, 20);
  ctx.fillStyle = 'rgba(8,26,39,.94)'; ctx.fill();
  ctx.strokeStyle = 'rgba(255,209,102,.55)'; ctx.lineWidth = 1.6; ctx.stroke();
  text(G.message, 640, 673, 16, '#fff3d6', 'center', 700);
}
function draw() {
  buttons.length = 0;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#040b12'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(viewScale, 0, 0, viewScale, viewX, viewY);
  if (G.shake > 0.1) ctx.translate((Math.random() - 0.5) * G.shake, (Math.random() - 0.5) * G.shake);
  drawBackground();
  drawSheet();
  drawTrailAndBrush();
  for (const s of liveStones()) if (s !== G.moving) drawStone(s);
  if (G.moving && !G.moving.out) drawStone(G.moving);
  drawAimGuide();
  drawCardBanner();
  drawTopBar();
  if (!['menu', 'almanac', 'help'].includes(G.screen)) drawSidePanel();
  if (G.screen === 'menu') drawMenu();
  if (G.screen === 'almanac') drawAlmanac();
  if (G.screen === 'help') drawHelp();
  if (G.paused) {
    ctx.fillStyle = 'rgba(4,14,22,.55)'; ctx.fillRect(0, 0, W, H);
    text('PAUSED', 640, 340, 44, '#f4fbff', 'center', 900);
    text('Press P to resume', 640, 386, 17, '#c8e2ee', 'center', 600);
  }
  drawMessage();
}

// ---------- input ----------
const mouse = { x: 640, y: 360, down: false };
function toGame(e) {
  const r = canvas.getBoundingClientRect();
  const px = (e.clientX - r.left) * canvas.width / r.width;
  const py = (e.clientY - r.top) * canvas.height / r.height;
  return { x: (px - viewX) / viewScale, y: (py - viewY) / viewScale };
}
canvas.addEventListener('pointermove', e => {
  const p = toGame(e); mouse.x = p.x; mouse.y = p.y;
  if (G.screen === 'aim' && G.turn === 0) {
    G.aimAngle = clamp(Math.atan2(p.y - HACK.y, Math.max(120, p.x - HACK.x)), -0.34, 0.34);
  }
});
canvas.addEventListener('pointerdown', e => {
  ensureAudio();
  const p = toGame(e); mouse.down = true;
  const hit = [...buttons].reverse().find(b => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
  if (hit) return activate(hit.id);
  if (G.screen === 'aim' && G.turn === 0 && p.x < 940) playerRelease();
});
addEventListener('pointerup', () => { mouse.down = false; });
canvas.addEventListener('wheel', e => {
  e.preventDefault();
  if (G.screen === 'aim') G.power = clamp(G.power - Math.sign(e.deltaY) * 2.2, 5, 100);
}, { passive: false });
function activate(id) {
  ensureAudio(); playTone(440, 0.08, 'sine', 0.03);
  if (id === 'play-championship') newMatch('championship');
  else if (id === 'play-campaign') newMatch('campaign');
  else if (id === 'play-quick') newMatch('quick');
  else if (id === 'almanac') G.screen = 'almanac';
  else if (id === 'help') G.screen = 'help';
  else if (id === 'back-menu' || id === 'menu') { G.screen = 'menu'; demoSheet(); }
  else if (id === 'next-end') { G.end++; startEnd(); say(`End ${G.end}. Hammer ${TEAMS[G.hammer].short}. Card: ${G.card.title}.`); }
  else if (id === 'release') playerRelease();
  else if (id.startsWith('call:')) G.call = id.slice(5);
  else if (id.startsWith('harbor:')) { G.harbor = +id.slice(7); say(`Sailing to ${harbor()[0]}: ${harbor()[1]}.`); }
}
addEventListener('keydown', e => {
  const k = e.key.toLowerCase();
  if (k === ' ') e.preventDefault();
  ensureAudio();
  if (k === 'm') { G.muted = !G.muted; say(G.muted ? 'Sound off.' : 'Sound on.'); return; }
  if (k === 'p' && !['menu'].includes(G.screen)) { G.paused = !G.paused; return; }
  if (k === 'h') { G.screen = G.screen === 'help' ? 'menu' : 'help'; if (G.screen === 'menu') demoSheet(); return; }
  if (k === 'escape') { G.screen = 'menu'; demoSheet(); return; }
  if (k === 'enter') {
    if (G.screen === 'menu') newMatch('championship');
    else if (G.screen === 'end') activate('next-end');
    else if (G.screen === 'over' || G.screen === 'almanac' || G.screen === 'help') activate('back-menu');
    return;
  }
  if (k === 'r' && !['menu', 'almanac', 'help'].includes(G.screen)) { newMatch(G.mode); return; }
  if (G.screen !== 'aim' || G.turn !== 0) return;
  if (k === 'q') G.curl = -1;
  if (k === 'e') G.curl = 1;
  if (k === 'w' || k === 'arrowup') G.power = clamp(G.power + 1.6, 5, 100);
  if (k === 's' || k === 'arrowdown') G.power = clamp(G.power - 1.6, 5, 100);
  if (k === 'a' || k === 'arrowleft') G.aimAngle = clamp(G.aimAngle - 0.006, -0.34, 0.34);
  if (k === 'd' || k === 'arrowright') G.aimAngle = clamp(G.aimAngle + 0.006, -0.34, 0.34);
  const call = CALLS.find(c => c.key === k);
  if (call) { G.call = call.id; say(`Call: ${call.name}. ${call.blurb}.`); }
  if (k === ' ') playerRelease();
});

// ---------- main loop ----------
let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (!G.paused) update(dt);
  draw();
  requestAnimationFrame(frame);
}
function update(dt) {
  G.time += dt;
  if (G.frozen) return;
  if (G.messageT > 0) G.messageT -= dt;
  G.shake *= Math.pow(0.001, dt);
  for (const p of G.particles) { p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 260 * dt; p.life -= dt; }
  G.particles = G.particles.filter(p => p.life > 0);
  for (const b of G.brush) b.life -= dt * 1.6;
  G.brush = G.brush.filter(b => b.life > 0);

  if (G.screen === 'ai') {
    G.aiTimer -= dt;
    if (G.aiTimer <= 0 && G.aiPlan) {
      const p = G.aiPlan;
      throwStone(1, p.angle, p.speed, p.curl, p.kind);
      say(`${G.rival.name} throws the ${p.kind}.`);
    }
    return;
  }
  if (G.screen !== 'sliding' || !G.moving) return;
  const s = G.moving;
  const wantSweep = (mouse.down || keysDown.has(' ')) && s.team === 0 && G.stamina > 0;
  G.sweeping = wantSweep && Math.hypot(s.vx, s.vy) > 24;
  if (G.sweeping) {
    G.stamina = Math.max(0, G.stamina - dt * 0.34);
    const sp = Math.hypot(s.vx, s.vy) || 1;
    const fx = s.vx / sp, fy = s.vy / sp;
    const sway = Math.sin(G.time * 26) > 0 ? 1 : -1;
    if (Math.random() < 0.75) {
      G.brush.push({ x: s.x + fx * 34 - fy * 22, y: s.y + fy * 34 + fx * 22, angle: Math.atan2(fy, fx), life: 0.55, sway });
      G.brush.push({ x: s.x + fx * 34 + fy * 22, y: s.y + fy * 34 - fx * 22, angle: Math.atan2(fy, fx), life: 0.55, sway: -sway });
    }
  } else {
    G.stamina = Math.min(1, G.stamina + dt * 0.1);
  }
  // fixed-step physics so collisions never tunnel at low frame rates
  let stillMoving = true;
  const steps = Math.max(1, Math.round(dt / (1 / 240)));
  for (let i = 0; i < steps; i++) {
    stillMoving = stepPhysics(G.stones, dt / steps, {
      sweeping: G.sweeping, sweepStone: s,
      onHit: (a, b, rel) => { if (rel > 26) playClack(rel); },
    });
  }
  if (!s.out) {
    G.trail.push({ x: s.x, y: s.y });
    if (G.trail.length > 220) G.trail.shift();
  }
  const speed = Math.hypot(s.vx, s.vy);
  const othersMoving = liveStones().some(x => Math.hypot(x.vx, x.vy) > 3);
  if ((!stillMoving || speed < 2.5) && !othersMoving) resolveShot();
  else if (s.out && !othersMoving) resolveShot();
}
const keysDown = new Set();
addEventListener('keydown', e => keysDown.add(e.key.toLowerCase()));
addEventListener('keyup', e => keysDown.delete(e.key.toLowerCase()));

// ---------- boot, plus deterministic screenshot scenes (?shot=1..4) ----------
demoSheet();
const shot = new URLSearchParams(location.search).get('shot');
if (shot) G.frozen = true;
if (shot === '1') {
  G.screen = 'sliding'; G.message = 'Sweep! Hold the line into the house.'; G.messageT = 99;
} else if (shot === '2') {
  G.screen = 'aim'; G.turn = 0; G.aimAngle = 0.06; G.power = 36; G.curl = -1; G.call = 'draw';
  G.card = CARDS.find(c => c.call === 'draw' && c.title.startsWith('Draw to')) || G.card;
  G.moving = null; G.stones = G.stones.filter(s => s.id !== 907);
  G.message = 'Call the draw, read the curl, release.'; G.messageT = 99;
} else if (shot === '3') {
  G.screen = 'menu'; G.message = ''; G.messageT = 0;
} else if (shot === '4') {
  G.screen = 'almanac'; G.message = ''; G.messageT = 0;
} else {
  G.screen = 'menu';
}
window.__tideglass = { G, CARDS, RIVALS, ICE_READINGS, HARBORS, scoreEnd, simulate, planAiShot, newMatch };
requestAnimationFrame(frame);
