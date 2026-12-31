// "adjust form" lab: which parts of an exercise can be changed, and an estimate of how that moves the work
// between muscles. classic script (like data.js) so index.html also works from file://
//
// how the estimate works (inverse statics, one still picture at a time through the rep):
//  1. index.html poses the skeleton; the joint positions and the outside forces (weight, cable, floor, body
//     weight of each segment) give the turning force every joint has to hold.
//  2. each muscle can only pull along its line, with a known maximum strength. the needed turning force is shared
//     so that the sum of squared effort is smallest (the usual assumption in biomechanics models).
//  3. a muscle's load = its tension as a share of its own maximum, averaged over the rep.
// limits: slow reps, no momentum, same weight for every form, generic body, textbook muscle positions.
// it is a mechanical estimate, not a measured muscle activation and not a growth prediction.
//
// units: positions in body units (1 = 10 cm), forces in newton, moments in newton metre, angles in radians.
(() => {
  // ---------- small vector helpers on [x, y, z] ----------
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const len = a => Math.hypot(...a), unit = a => mul(a, 1 / (len(a) || 1)), mix = (a, b, t) => add(mul(a, 1 - t), mul(b, t));
  const step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

  // ---------- body ----------
  const BW = 735;   // body weight (75 kg); segment shares from winter's anthropometric table
  const SEG = { head: 0.081, chest: 0.216, belly: 0.139, pelvis: 0.142, arm: 0.028, fore: 0.022, thigh: 0.1, shin: 0.061 };
  const DOWN = [0, -1, 0];

  // shoulder muscles as straight lines: o = where they come from, i = where they pull on the upper arm
  // (left side, standing pose, read off the anatomy model). f = maximum force in newton. elbow = lever arm at the
  // elbow (m, + bends it) as a function of the elbow angle. biceps / triceps / brachialis strengths checked against
  // the opensim arm26 model; the shoulder ones follow holzbaur et al. 2005, but the deltoid is split by muscle
  // size (front / side / rear about 33 / 40 / 27 %), because that model's rear part is unrealistically weak. side: share of the forward / backward leverage that is real: the side
  // delt runs over the top of the joint, a straight line would wrongly let it row. lever: the biceps tendon lies in a
  // groove close to the joint, so it helps little at the shoulder
  const ARM = [
    // chest and lats wrap round the ribs, so they pull from the front / side of the rib cage, not from the breastbone or spine
    { id: 'pec_upper', f: 364, on: 'thorax', o: [1.15, 14.5, 0.5], i: [2.0, 13.75, -0.1] },
    { id: 'pec', f: 515, on: 'thorax', o: [1.15, 14.05, 0.72], i: [2.0, 13.7, -0.1] },
    { id: 'pec', f: 390, on: 'thorax', o: [1.25, 13.3, 0.85], i: [2.0, 13.8, -0.1] },
    { id: 'delt_front', f: 660, on: 'scap', o: [1.5, 14.97, 0.05], i: [2.15, 13.4, -0.28] },
    { id: 'delt_side', f: 800, on: 'scap', o: [1.9, 14.93, -0.4], i: [2.2, 13.4, -0.33], side: 0.15 },
    { id: 'delt_rear', f: 530, on: 'scap', o: [1.35, 14.75, -0.95], i: [2.15, 13.4, -0.4] },
    { id: 'lats', f: 389, on: 'thorax', o: [1.0, 13.0, -1.15], i: [1.95, 13.65, -0.2] },
    { id: 'lats', f: 670, on: 'thorax', o: [1.2, 11.9, -0.95], i: [1.95, 13.6, -0.2] },
    { id: 'teres_major', f: 425, on: 'scap', o: [1.1, 13.3, -1.1], i: [1.95, 13.5, -0.25] },
    { id: 'rotator_cuff', f: 1565, on: 'scap', o: [0.9, 14.0, -1.2], i: [2.03, 14.6, -0.5] },   // infraspinatus + teres minor
    { id: 'rotator_cuff', f: 1378, on: 'scap', o: [0.9, 14.0, -0.9], i: [1.75, 14.5, -0.03] },  // subscapularis
    { id: 'rotator_cuff', f: 488, on: 'scap', o: [0.9, 14.82, -0.95], i: [1.98, 14.82, -0.3] }, // supraspinatus
    { id: 'biceps', f: 1060, on: 'scap', o: [1.6, 14.75, 0.05], i: [2.02, 13.4, -0.05], lever: 0.4, elbow: k => 0.018 + 0.024 * Math.sin(k), grip: true },
    { id: 'triceps', f: 799, on: 'scap', o: [1.62, 14.2, -0.5], i: [2.05, 13.2, -0.65], elbow: () => -0.022 },
    { id: 'triceps', f: 1249, elbow: () => -0.022 },
    { id: 'brachialis', f: 987, elbow: k => 0.01 + 0.014 * Math.sin(k) },
    { id: 'brachioradialis', f: 261, elbow: k => 0.025 + 0.045 * Math.sin(k) },
    // shoulder blade: pull = direction the blade is moved (chest frame: x out, y up, z forwards)
    { id: 'traps', f: 600, pull: [0, 1, 0] },
    { id: 'traps_mid', f: 900, pull: [0, 0.1, -1] },    // middle traps + rhomboids
    { id: 'traps_mid', f: 450, pull: [0, -0.85, -0.5] },  // lower traps
    { id: 'serratus', f: 900, pull: [0, -0.1, 1] },
  ];

  // legs: lever arms (m) for hip bending (hf), hip opening sideways (ha), knee bending (kf); negative = the opposite
  // way. h, k = hip / knee bend, p = toes-down angle of the foot. strengths from the rajagopal 2016 opensim model.
  // l = length relative to its best working length (only for muscles over two joints, where it matters most)
  const LEG = [
    { id: 'glute_max', f: 3338, hf: h => -(0.07 - 0.018 * Math.max(0, h)), ha: () => 0.005 },
    { id: 'glute_med', f: 2730, hf: () => 0, ha: () => 0.045 },
    { id: 'glute_med', f: 1626, hf: () => 0.02, ha: () => 0.05 },      // gluteus minimus + tensor fasciae latae
    { id: 'adductors', f: 2389, hf: h => -(0.015 + 0.04 * Math.sin(Math.max(0, h))), ha: () => -0.045 },   // adductor magnus
    { id: 'adductors', f: 1542, hf: () => 0.02, ha: () => -0.06 },
    { id: 'hip_flexors', f: 2448, hf: () => 0.045, l: h => 1.05 - 0.045 * h / 0.11 },
    { id: 'hamstrings', f: 4105, hf: () => -0.065, kf: k => 0.024 + 0.022 * Math.sin(k), l: (h, k) => 1.08 + (0.065 * h - 0.04 * k) / 0.13 },
    { id: 'hamstrings', f: 557, kf: k => 0.02 + 0.02 * Math.sin(k) },  // short head of biceps femoris
    { id: 'quads_rf', f: 2192, hf: () => 0.045, kf: () => -0.045, l: (h, k) => 1 + (0.042 * k - 0.045 * h) / 0.1 },
    // only shown, not used for the strength: long = length from the knee bend
    { id: 'quads_vl', f: 5149, kf: () => -0.045, long: k => 0.75 + 0.42 * k },
    { id: 'quads_vm', f: 2748, kf: () => -0.045, long: k => 0.75 + 0.42 * k },
    { id: 'sartorius', f: 249, hf: () => 0.05, ha: () => 0.015, kf: () => 0.02 },
    { id: 'calves', f: 4691, kf: () => 0.02, l: (h, k, p) => 1 - (0.02 * k + 0.045 * p) / 0.075 },
  ];

  // trunk at the lower back (l3): lever arms for bending forwards, leaning left, turning left. estimated strengths
  const TRUNK = [
    { id: 'abs', f: 1200, m: [0.1, 0, 0] },
    ...[1, -1].flatMap(s => [
      { id: 'obliques', f: 900, m: [0.05, s * 0.11, s * 0.07] },
      { id: 'obliques', f: 900, m: [0.05, s * 0.11, -s * 0.07] },
      { id: 'erectors', f: 2200, m: [-0.06, s * 0.04, 0] },
    ]),
  ];

  // least total effort: min sum a^2 + w |M a - b|^2 with a >= 0. rows = joint demands, cols[i][r] = what muscle i
  // gives at full effort. solved exactly through its dual (one unknown y per joint demand, a = max(0, M'y)) with
  // newton steps, because simple step-by-step sharing stops far from the real minimum when muscles are strong
  function share(cols, b, w = 0.5) {
    const n = b.length, pull = y => cols.map(c => { let x = 0; for (let r = 0; r < n; r++) x += c[r] * y[r]; return Math.max(0, x); });
    const cost = (y, a) => a.reduce((t, x) => t + x * x, 0) / 2 + y.reduce((t, x, r) => t + x * x / (2 * w) - b[r] * x, 0);
    let y = new Array(n).fill(0), a = pull(y), first = true;
    for (let it = 0; it < 60; it++) {
      const g = b.map((x, r) => y[r] / w - x + cols.reduce((t, c, i) => t + c[r] * a[i], 0));
      if (Math.max(...g.map(Math.abs)) < 1e-7) break;
      // hessian over the muscles that pull now (all of them in the first step, when none does yet)
      const H = b.map((_, r) => b.map((_, q) => (r === q ? 1 / w : 0) + cols.reduce((t, c, i) => t + (first || a[i] > 0 ? c[r] * c[q] : 0), 0)));
      first = false;
      const d = linsolve(H, g.map(x => -x)), slope = d.reduce((t, x, r) => t + x * g[r], 0), c0 = cost(y, a);
      let t = 1, y1, a1;
      do { y1 = y.map((x, r) => x + t * d[r]); a1 = pull(y1); t /= 2; } while (cost(y1, a1) > c0 + 1e-4 * t * slope && t > 1e-8);
      y = y1; a = a1;
    }
    return a;
  }
  // small linear system (gauss elimination with pivoting)
  function linsolve(A, b) {
    const n = b.length, M = A.map((row, i) => [...row, b[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
      [M[c], M[p]] = [M[p], M[c]];
      for (let r = 0; r < n; r++) if (r !== c) { const k = M[r][c] / M[c][c]; for (let q = c; q <= n; q++) M[r][q] -= k * M[c][q]; }
    }
    return M.map((row, i) => row[n] / row[i]);
  }
  // how much of its force a muscle still has when it is short or long
  const byLength = l => Math.max(0.08, Math.exp(-(((l - 1) / 0.5) ** 2)));
  const moment = (p, c, F) => mul(cross(sub(p, c), F), 0.1);   // force F at p about c

  // the shoulder blade also rests on the ribs and hangs on the collarbone, so up / down balance is only a soft wish
  const GIRDLE_UP = 0.004, GIRDLE_FRONT = 0.02;

  // ---------- one arm ----------
  // f = frame (see index.html formFrame), forces = [{ at, F, seg: 'hand' | 'upper' }], o.girdle: the shoulder blade is
  // free (false when a bench holds it), o.bar: the hands hold one stiff bar, so they may also push or pull sideways
  // along it (the model picks what is easiest, more costs effort: 1 = 30 % of the load), o.sup: how well the biceps can pull with this grip (1 = palms up)
  function solveArm(f, j, forces, o, out) {
    const { S, E, W } = f.joints[j], all = [
      { at: mix(S, E, 0.436), F: mul(DOWN, SEG.arm * BW), seg: 'upper' }, { at: mix(E, W, 0.68), F: mul(DOWN, SEG.fore * BW), seg: 'hand' }, ...forces];
    let Ms = [0, 0, 0], Me = [0, 0, 0], Fx = [0, 0, 0];
    for (const x of all) { Ms = add(Ms, moment(x.at, S, x.F)); if (x.seg === 'hand') Me = add(Me, moment(x.at, E, x.F)); }
    for (const x of forces) Fx = add(Fx, x.F);
    const hinge = unit(cross(f.dir('hum', j, [0, -1, 0]), f.dir('hum', j, [0, 0, 1])));   // elbow bends about this axis
    const bend = Math.acos(Math.max(-1, Math.min(1, dot(unit(sub(E, S)), unit(sub(W, E))))));
    const up = f.dir('thorax', j, [0, 1, 0]), front = f.dir('thorax', j, [0, 0, 1]);
    const need = [...mul(Ms, -1), -dot(Me, hinge), ...(o.girdle ? [-GIRDLE_UP * dot(Fx, up), -GIRDLE_FRONT * dot(Fx, front)] : [])];
    const cols = ARM.map(m => {
      const c = new Array(need.length).fill(0);
      const F = m.f * (m.grip ? o.sup ?? 1 : 1);
      if (m.o) {
        const from = f.at(m.on, j, m.o), to = f.at('hum', j, m.i), d = unit(sub(from, to));
        let mm = moment(to, S, mul(d, F));
        if (m.lever) mm = mul(mm, m.lever);
        if (m.side !== undefined) { const ax = f.dir('thorax', j, [1, 0, 0]); mm = sub(mm, mul(ax, (1 - m.side) * dot(mm, ax))); }
        c[0] = mm[0]; c[1] = mm[1]; c[2] = mm[2];
        if (o.girdle && m.on === 'thorax') { c[4] = GIRDLE_UP * F * dot(d, up); c[5] = GIRDLE_FRONT * 0.5 * F * dot(d, front); }
        // muscles on the back of the shoulder blade pull it round the ribs when they pull the arm back: the middle
        // traps have to hold it
        if (o.girdle && m.on === 'scap' && m.o[2] < -0.45) c[5] = GIRDLE_FRONT * 0.35 * F;
        out.long(j, m.id, len(sub(from, to)) / len(sub(m.o, m.i)), F);
      }
      if (m.elbow) c[3] = m.elbow(bend) * F;
      if (m.pull && o.girdle) { c[4] = GIRDLE_UP * F * m.pull[1]; c[5] = GIRDLE_FRONT * F * m.pull[2]; }
      return c;
    });
    // an arm kept close to the body rests against the ribs, which stops the lats from pulling it in further
    const close = 1 - step(0.45, 0.9, Math.acos(Math.max(-1, Math.min(1, -dot(unit(sub(E, S)), up)))));
    cols.push([...moment(E, S, mul(f.dir('thorax', j, [1, 0, 0]), 200 * close)), 0, ...(o.girdle ? [0, 0] : [])]);
    if (o.bar) {
      const other = f.joints[1 - j].G, mine = f.joints[j].G, d = unit(sub(mine, other)), F = 0.3 * len(Fx);
      for (const s of [1, -1]) cols.push([...moment(mine, S, mul(d, s * F)), dot(moment(mine, E, mul(d, s * F)), hinge), ...(o.girdle ? [0, 0] : [])]);
    }
    share(cols, need).slice(0, ARM.length).forEach((a, i) => out.load(j, ARM[i].id, a * (ARM[i].grip ? o.sup ?? 1 : 1), ARM[i].f));
    out.joint('Shoulder', len(Ms)); out.joint('Elbow', Math.abs(dot(Me, hinge)));
  }

  // ---------- one leg ----------
  // forces = [{ at, F, seg: 'shin' | 'thigh' }]. o.hip: false when a seat or bench holds the thigh; o.w: share of the
  // leg's own weight it carries (0 = resting on something)
  function legAngles(f, j) {
    const { H, K, A } = f.joints[j], t = unit(sub(K, H)), s = unit(sub(A, K));
    const h = Math.atan2(dot(t, f.dir('pelvis', j, [0, 0, 1])), dot(t, f.dir('pelvis', j, [0, -1, 0])));
    const k = Math.acos(Math.max(-1, Math.min(1, dot(t, s))));
    const p = Math.PI / 2 - Math.acos(Math.max(-1, Math.min(1, dot(f.dir('foot', j, [0, 0, 1]), s))));
    return { h, k, p };
  }
  function solveLeg(f, j, forces, o, out) {
    const { H, K, A } = f.joints[j], { h, k, p } = legAngles(f, j), own = o.w ?? 1;
    const all = [{ at: mix(H, K, 0.433), F: mul(DOWN, own * SEG.thigh * BW), seg: 'thigh' }, { at: mix(K, A, 0.606), F: mul(DOWN, own * SEG.shin * BW), seg: 'shin' }, ...forces];
    let Mh = [0, 0, 0], Mk = [0, 0, 0];
    for (const x of all) { Mh = add(Mh, moment(x.at, H, x.F)); if (x.seg === 'shin') Mk = add(Mk, moment(x.at, K, x.F)); }
    const dn = f.dir('pelvis', j, [0, -1, 0]);
    const flexAx = cross(dn, f.dir('pelvis', j, [0, 0, 1])), abdAx = cross(dn, f.dir('pelvis', j, [1, 0, 0]));
    const kneeAx = cross(f.dir('thigh', j, [0, -1, 0]), f.dir('thigh', j, [0, 0, -1]));
    const hip = o.hip !== false, need = [-dot(Mk, kneeAx), ...(hip ? [-dot(Mh, flexAx), -dot(Mh, abdAx)] : [])];
    const fl = LEG.map(m => { const l = m.l ? Math.max(0.2, m.l(h, k, p)) : 1; if (m.l || m.long) out.long(j, m.id, m.l ? l : m.long(k), m.f); return byLength(l); });
    const cols = LEG.map((m, i) => {
      const F = m.f * fl[i], c = [m.kf ? m.kf(k) * F : 0];
      if (hip) c.push(m.hf ? m.hf(h) * F : 0, m.ha ? m.ha(h) * F : 0);
      return c;
    });
    share(cols, need).forEach((a, i) => out.load(j, LEG[i].id, a * fl[i], LEG[i].f));
    if (hip) out.joint('Hip', Math.hypot(need[1], need[2]));
    out.joint('Knee', Math.abs(need[0]));
    return need;
  }

  // ---------- trunk ----------
  // upper body (chest, head, arms) as one piece above the lower back; forces = outside forces on it
  function upperWeights(f) {
    const w = [{ at: f.at('thorax', 0, [0, 13.4, -0.05]), F: SEG.chest }, { at: f.at('lumbar', 0, [0, 11.8, 0]), F: SEG.belly * 0.5 },
      { at: f.at('head', 0, [0, 16.7, 0]), F: SEG.head }];
    for (const { S, E, W } of f.joints) w.push({ at: mix(S, E, 0.436), F: SEG.arm }, { at: mix(E, W, 0.68), F: SEG.fore });
    return w.map(x => ({ at: x.at, F: mul(DOWN, x.F * BW) }));
  }
  function lowerWeights(f) {
    const w = [{ at: f.at('pelvis', 0, [0, 9.8, -0.1]), F: SEG.pelvis + SEG.belly * 0.5 }];
    for (const { H, K, A } of f.joints) w.push({ at: mix(H, K, 0.433), F: SEG.thigh }, { at: mix(K, A, 0.606), F: SEG.shin });
    return w.map(x => ({ at: x.at, F: mul(DOWN, x.F * BW) }));
  }
  function trunkNeed(f, forces) {
    const c = f.at('lumbar', 0, [0, 10.97, -0.08]);
    let M = [0, 0, 0];
    for (const x of [...upperWeights(f), ...forces]) M = add(M, moment(x.at, c, x.F));
    const up = f.dir('lumbar', 0, [0, 1, 0]), front = f.dir('lumbar', 0, [0, 0, 1]), left = f.dir('lumbar', 0, [1, 0, 0]);
    return [-dot(M, cross(up, front)), -dot(M, cross(up, left)), -dot(M, cross(front, left))];
  }
  function solveTrunk(need, out) {
    share(TRUNK.map(m => m.m.map(x => x * m.f)), need).forEach((a, i) => out.load(0, TRUNK[i].id, a, TRUNK[i].f, true));
    out.joint('Lower back', len(need));
  }
  // vertical floor reactions of a body resting on two places (x along the body): share of the weight on `a`
  function twoSupports(f, xa, xb) {
    let m = 0, w = 0;
    for (const x of [...upperWeights(f), ...lowerWeights(f)]) { m += x.F[1] * x.at[0]; w += x.F[1]; }
    const total = -w, c = m / w, ra = total * (c - xb) / (xa - xb);
    return [ra, total - ra];
  }

  // face pull rope: the two ends are 28 cm long and meet in a knot on the way to the pulley
  function ropeKnot(a, b, pulley) {
    const mid = mix(a, b, 0.5), half = len(sub(a, b)) / 2;
    return add(mid, mul(unit(sub([0, pulley, 8.4], mid)), Math.sqrt(Math.max(0.3, 2.8 ** 2 - half ** 2))));
  }

  // ---------- the exercises ----------
  // params: what can be adjusted. def = the app's standard form. lo / hi = what the ends of the slider mean.
  // gear: the equipment depends on it (it is rebuilt). guide: shoulder lines are drawn while it changes.
  // handles: dots on the body. at = joint, side 0 = left / 1 = right, ph = moment of the rep to look at while dragging
  // forces(f, out, v): one moment of the rep. alt: left and right take turns
  // show(m, v) = [what the slider is set to, optional second line]. everything is read from the posed body and given
  // relative to it (shoulder widths, hand widths, foot lengths, landmarks, angles), so it fits a person of any size.
  // m: f = the joints at the moment that shows this setting, pose(ph) = another moment, b = sizes of the model's body
  // (see formTexts in index.html). ph: the moment to measure, if it is not the one of the dot
  const deg = a => Math.round(a * 180 / Math.PI), d180 = a => `${deg(a)}°`;
  const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b)))));
  const both = (f, k) => mix(f.joints[0][k], f.joints[1][k], 0.5);
  // quarters: 0.5 -> ½, 1.25 -> 1¼
  const quarters = x => { const q = Math.round(Math.abs(x) * 4), n = Math.floor(q / 4); return (n || !q ? n : '') + ['', '¼', '½', '¾'][q % 4]; };
  const count = (x, one) => `${quarters(x)} ${one}${Math.round(Math.abs(x) * 4) > 4 ? 's' : ''}`;
  // distance between the middles of the hands (not of what they hold: a rope runs through the palms) against the outer edges of the shoulders
  function apart(m) {
    const half = len(sub(m.f.at('hand', 0, m.b.knuckles), m.f.at('hand', 1, m.b.knuckles))) / 2, out = (half - m.b.shoulder / 2) / m.b.hand;
    return [`${(2 * half / m.b.shoulder).toFixed(2)}× shoulder width`,
      Math.abs(out) < 0.125 ? 'Hand centres in line with the shoulder edges' : `Hand centres ${count(out, 'hand width')} ${out > 0 ? 'outside' : 'inside'} the shoulder`];
  }
  // landmarks of the standing body from the hips up
  const MARKS = [[9.1, 'hips'], [10.6, 'belly button'], [11.6, 'upper belly'], [12.4, 'lower ribs'], [13.1, 'lower chest'], [13.6, 'middle of the chest'],
    [14.2, 'upper chest'], [14.85, 'collarbones'], [15.75, 'chin'], [16.15, 'mouth'], [16.6, 'nose'], [16.95, 'eyes'], [17.5, 'forehead'], [18, 'top of the head']];
  const nearest = (y, at) => MARKS.reduce((a, b) => (Math.abs(at(b) - y) < Math.abs(at(a) - y) ? b : a))[1];
  // which part of the body a point is level with (seen from the side, in the pose), or how far above the head it is
  function level(m, y) {
    const h = ([k]) => m.f.at(k > 15.5 ? 'head' : k > 12 ? 'thorax' : 'pelvis', 0, [0, k, k > 15.5 ? 0.6 : 0.8])[1], over = (y - h([18])) / m.b.hand;
    return over > 0.5 ? `${count(over, 'hand width')} above the head` : `level with the ${nearest(y, h)}`;
  }
  // which part of the trunk a point is in front of (along the spine, also when lying down)
  const touches = (m, p) => nearest(13 + dot(sub(p, m.f.at('thorax', 0, [0, 13, 0])), m.f.dir('thorax', 0, [0, 1, 0])), ([k]) => k);
  const elbow = (m, j) => `${deg(angle(sub(m.f.joints[j].E, m.f.joints[j].S), m.f.dir('thorax', j, [0, -1, 0])))}° from the body`;
  const lean = f => { const u = f.dir('pelvis', 0, [0, 1, 0]); return Math.atan2(u[2], u[1]); };   // of the hips and lower back, + = forwards (standing, seated)
  const leaning = a => Math.abs(deg(a)) < 3 ? 'Upright' : `${d180(Math.abs(a))} ${a > 0 ? 'forwards' : 'back'}`;
  const kneeBend = (f, j) => { const { H, K, A } = f.joints[j]; return angle(sub(K, H), sub(A, K)); };
  const bent = a => deg(a) < 15 ? 'Straight' : `Bent ${d180(a)}`;
  const slope = (a, b) => Math.atan2(b[1] - a[1], Math.hypot(b[0] - a[0], b[2] - a[2]));   // of a limb against the floor
  const upDown = a => Math.abs(deg(a)) < 3 ? 'Level with the floor' : `${d180(Math.abs(a))} ${a > 0 ? 'above' : 'below'} level`;
  const cap = s => s[0].toUpperCase() + s.slice(1);
  const EX = {
    'Incline barbell bench press': {
      weight: '40 kg bar', view: 1,
      params: [
        { k: 'grip', label: 'Grip width', min: 1.8, max: 3.9, def: 2.75, guide: true, show: apart, lo: 'Narrow', hi: 'Wide' },
        { k: 'flare', label: 'Elbows', min: 0.8, max: 1.42, def: 1.212, show: m => [elbow(m, 1), `Bar comes down to the ${touches(m, both(m.f, 'G'))}`], lo: 'Tucked, bar lower', hi: 'Flared, bar higher' },
        { k: 'bench', label: 'Bench angle', min: 0.17, max: 1.05, def: 0.6, show: m => [`${d180(Math.asin(m.f.dir('pelvis', 0, [0, 1, 0])[1]))} from flat`], lo: 'Flat', hi: 'Upright', gear: true },
      ],
      handles: [{ at: 'hand', side: 1, ph: 0.5, k: ['grip'] }, { at: 'elbow', side: 1, ph: 0.5, k: ['flare'] }, { at: 'head', side: 0, ph: 0.25, k: ['bench'] }],
      forces(f, out) {
        for (const j of [0, 1]) solveArm(f, j, [{ at: f.joints[j].G, F: [0, -392 / 2, 0], seg: 'hand' }], { girdle: false, bar: true }, out);
      },
    },
    'Lat pulldown': {
      weight: '45 kg',
      params: [
        { k: 'grip', label: 'Grip width', min: 2.0, max: 4.6, def: 3.2, guide: true, show: apart, lo: 'Narrow', hi: 'Wide' },
        { k: 'depth', label: 'Pull depth', min: 0, max: 3, def: 0, show: m => [`Bar ${level(m, both(m.f, 'G')[1])}`], lo: 'Full', hi: 'Short' },
        { k: 'lean', label: 'Lean back', min: -0.05, max: 0.6, def: 0.12, show: m => [leaning(lean(m.f))], lo: 'Upright', hi: 'Leaning back' },
        { k: 'palm', label: 'Palms', options: ['Facing away', 'Facing you'], def: 0 },
      ],
      handles: [{ at: 'hand', side: 0, ph: 0.5, k: ['grip', 'depth'] }, { at: 'head', side: 0, ph: 0.5, k: ['lean'] }],
      forces(f, out, v) {
        const hands = f.joints.map(x => ({ at: x.G, F: [0, 441 / 2, 0], seg: 'hand' }));
        for (const j of [0, 1]) solveArm(f, j, [hands[j]], { girdle: true, bar: true, sup: v.palm ? 1 : 0.65 }, out);
        solveTrunk(trunkNeed(f, hands), out);
      },
    },
    'Seated cable row': {
      weight: '45 kg',
      params: [
        { k: 'pull', label: 'Elbows', min: -0.4, max: 2.2, def: 0, show: m => [elbow(m, 0), `Handle to the ${touches(m, both(m.f, 'G'))}`], lo: 'Close, pull to belly', hi: 'Out, pull to chest' },
        { k: 'grip', label: 'Grip width', min: 0.3, max: 3.2, def: 0.3, guide: true, show: (m, v) => v < 0.5 ? ['V-handle, hands together'] : apart(m), lo: 'V-handle', hi: 'Wide bar', gear: true },
        { k: 'sway', label: 'Body swing', min: 0, max: 0.5, def: 0.25, show: m => { const a = lean(m.pose(0)), b = lean(m.pose(0.5)); return [`${d180(Math.abs(a - b))} swing`, `Start: ${leaning(a).toLowerCase()}, end: ${leaning(b).toLowerCase()}`]; }, lo: 'Still', hi: 'Big swing' },
      ],
      handles: [{ at: 'hand', side: 0, ph: 0.5, k: ['grip', 'pull'] }, { at: 'elbow', side: 0, ph: 0.5, k: ['pull'] }, { at: 'head', side: 0, ph: 0.02, k: ['sway'] }],
      forces(f, out) {
        const hands = f.joints.map(x => ({ at: x.G, F: [0, 0, 441 / 2], seg: 'hand' }));
        for (const j of [0, 1]) solveArm(f, j, [hands[j]], { girdle: true, bar: true, sup: 0.85 }, out);
        solveTrunk(trunkNeed(f, hands), out);
      },
    },
    'Face pull': {
      weight: '20 kg',
      params: [
        { k: 'pulley', label: 'Pulley height', min: 9.5, max: 19.5, def: 16.3, show: (m, v) => [cap(level(m, v))], lo: 'Hips', hi: 'Above head', gear: true },
        { k: 'elbow', label: 'Elbow height', min: -1.2, max: 0.7, def: -0.2, show: m => { const { S, E } = m.f.joints[0], a = slope(S, E); return [elbow(m, 0), Math.abs(deg(a)) < 10 ? 'Elbows level with the shoulders' : `Elbows ${a > 0 ? 'above' : 'below'} the shoulders`]; }, lo: 'Low', hi: 'High' },
        { k: 'end', label: 'Pull to', min: -0.6, max: 2.2, def: 1.2, show: m => [`Hands ${level(m, both(m.f, 'G')[1])}`], lo: 'Chest', hi: 'Nose' },
        { k: 'apart', label: 'Hands apart', min: 1.0, max: 2.5, def: 2.1, guide: true, show: apart, lo: 'Together', hi: 'Rope pulled apart' },
      ],
      handles: [{ at: 'pulley', side: 0, ph: 0.5, k: ['pulley'] }, { at: 'elbow', side: 0, ph: 0.5, k: ['elbow'] }, { at: 'hand', side: 0, ph: 0.5, k: ['end', 'apart'] }],
      forces(f, out, v) {
        const knot = ropeKnot(f.joints[0].G, f.joints[1].G, v.pulley), pull = unit(sub([0, v.pulley, 8.4], knot));
        const hands = f.joints.map(x => { const d = unit(sub(knot, x.G)); return { at: x.G, F: mul(d, 196 / 2 / Math.max(0.3, dot(d, pull))), seg: 'hand' }; });
        for (const j of [0, 1]) solveArm(f, j, [hands[j]], { girdle: true, sup: 0.85 }, out);
        solveTrunk(trunkNeed(f, hands), out);
      },
    },
    'Lying leg curl': {
      weight: '30 kg',
      params: [
        { k: 'hip', label: 'Hip bend (bent bench)', min: 0, max: 0.6, def: 0, show: (m, v) => [deg(v) < 2 ? 'Flat' : d180(v)], lo: 'Flat bench', hi: 'Bent bench', gear: true },
        { k: 'depth', label: 'Curl height', min: 1.0, max: 2.2, def: 1.85, show: m => [`Knees bent ${d180(kneeBend(m.f, 1))}`], lo: 'Short', hi: 'To the glutes' },
        { k: 'ankle', label: 'Feet', min: -0.35, max: 0.7, def: 0.3, show: (m, v) => [v < 0 ? 'Toes pulled up' : v < 0.45 ? 'Relaxed' : 'Toes pointed'], lo: 'Toes up', hi: 'Pointed' },
      ],
      handles: [{ at: 'head', side: 0, ph: 0.25, k: ['hip'] }, { at: 'foot', side: 1, ph: 0.5, k: ['depth'] }, { at: 'toe', side: 1, ph: 0.25, k: ['ankle'] }],
      forces(f, out) {
        for (const j of [0, 1]) solveLeg(f, j, [{ at: f.joints[j].A, F: mul(f.dir('shin', j, [0, 0, 1]), 294 / 2), seg: 'shin' }], { hip: false }, out);
      },
    },
    'Leg extension': {
      weight: '40 kg',
      params: [
        { k: 'lean', label: 'Lean back', min: 0, max: 0.75, def: 0, show: m => [leaning(lean(m.f))], lo: 'Upright', hi: 'Leaning back', gear: true },
        { k: 'start', label: 'Knee bend at the start', min: 1.0, max: 2.0, def: 1.55, ph: 0, show: m => [d180(kneeBend(m.f, 0))], lo: 'Short', hi: 'Deep' },
        { k: 'end', label: 'Knee bend at the top', min: 0.05, max: 0.8, def: 0.08, ph: 0.5, show: m => [bent(kneeBend(m.f, 0))], lo: 'Straight', hi: 'Stops early' },
      ],
      handles: [{ at: 'head', side: 0, ph: 0.25, k: ['lean'] }, { at: 'foot', side: 0, ph: 0.5, k: ['end'] }, { at: 'foot', side: 0, ph: 0, k: ['start'] }],
      forces(f, out) {
        for (const j of [0, 1]) solveLeg(f, j, [{ at: f.joints[j].A, F: mul(f.dir('shin', j, [0, 0, -1]), 392 / 2), seg: 'shin' }], { hip: false }, out);
      },
    },
    'Glute bridge': {
      weight: 'Body weight',
      params: [
        { k: 'feet', label: 'Feet from hips', min: 3.6, max: 6.8, def: 5.2, show: m => {
          // gap between the heels and the glutes while the hips are down
          const f = m.pose(0), gap = f.at('foot', 1, [0.8, 0.1, m.b.heelZ])[0] - f.at('pelvis', 1, [0.8, m.b.seat, 0])[0];
          return [`Heels ${count(gap / m.b.foot, 'foot length')} from the glutes`, `Knees bent ${d180(kneeBend(m.f, 1))} at the top`];
        }, lo: 'Close', hi: 'Far' },
        { k: 'top', label: 'Hip height', min: 0.2, max: 0.5, def: 0.32, show: m => {
          // hips against the straight line from shoulder to knee
          const { S, H, K } = m.f.joints[1], a = slope(S, H) - slope(H, K);
          return [Math.abs(deg(a)) < 6 ? 'Straight from shoulders to knees' : `Hips ${d180(Math.abs(a))} ${a > 0 ? 'above' : 'below'} the straight line`];
        }, lo: 'Low', hi: 'High' },
      ],
      handles: [{ at: 'foot', side: 1, ph: 0.5, k: ['feet'] }, { at: 'hip', side: 1, ph: 0.5, k: ['top'] }],
      forces(f, out, v, u) {
        // the floor carries the hips at the very start
        const lift = step(0, 0.25, u), back = f.at('thorax', 0, [0, 13.3, -1.2]);
        const cop = f.joints.map(x => add(x.A, [0.5, -0.6, 0])), [r] = twoSupports(f, (cop[0][0] + cop[1][0]) / 2, back[0]);
        const part = out.scaled(lift);
        for (const j of [0, 1]) solveLeg(f, j, [{ at: cop[j], F: [0, r / 2, 0], seg: 'shin' }], {}, part);
        const total = [...upperWeights(f), ...lowerWeights(f)].reduce((s, x) => s - x.F[1], 0);
        solveTrunk(trunkNeed(f, [{ at: back, F: [0, total - r, 0] }]), part);
      },
    },
    'Dead bug': {
      weight: 'Body weight', alt: true,
      params: [
        { k: 'leg', label: 'Leg reach', min: 0.12, max: 1.3, def: 0.25, show: m => { const { H, K, A } = m.f.joints[1], up = (A[1] - m.b.heel) / m.b.hand; return [up < 0.2 ? 'Heel just above the floor' : `Heel ${count(up, 'hand width')} up`, `Thigh ${upDown(slope(H, K)).toLowerCase()}`]; }, lo: 'Low', hi: 'High' },
        { k: 'knee', label: 'Knee at the reach', min: 0.05, max: 1.57, def: 0.1, show: m => [bent(kneeBend(m.f, 1))], lo: 'Straight', hi: 'Bent' },
        { k: 'arm', label: 'Arm reach', min: 0, max: 1.5, def: 1.35, show: m => { const { S, W } = m.f.joints[0], a = angle(sub(W, S), [0, 1, 0]); return [deg(a) < 5 ? 'Pointing at the ceiling' : `${d180(a)} back from the ceiling`]; }, lo: 'Arms stay up', hi: 'Overhead' },
      ],
      handles: [{ at: 'foot', side: 1, ph: 0.25, k: ['leg', 'knee'] }, { at: 'hand', side: 0, ph: 0.25, k: ['arm'] }],
      forces(f, out) {
        // the hip flexors that hold the legs also tip the pelvis forwards, and an arm overhead lifts the ribs: the
        // abs must hold against both to keep the back on the floor
        let hold = 0;
        for (const j of [0, 1]) {
          hold += Math.max(0, solveLeg(f, j, [], {}, out)[1]);
          const { S, E, W } = f.joints[j];
          hold += 0.5 * Math.abs(moment(mix(S, E, 0.436), S, mul(DOWN, SEG.arm * BW))[2] + moment(mix(E, W, 0.68), S, mul(DOWN, SEG.fore * BW))[2]);
        }
        solveTrunk([hold, 0, 0], out);
      },
    },
    'Lying leg raise': {
      weight: 'Body weight',
      params: [
        { k: 'low', label: 'Lowest point', min: 0, max: 1.1, def: 0, ph: 0, show: m => { const { H, K, A } = m.f.joints[1], up = (A[1] - m.b.heel) / m.b.hand; return [up < 0.6 ? 'Heels just above the floor' : `Heels ${count(up, 'hand width')} up`, `Thighs ${upDown(slope(H, K)).toLowerCase()}`]; }, lo: 'Near the floor', hi: 'Stops high' },
        { k: 'knee', label: 'Knee bend', min: 0.04, max: 1.5, def: 0.04, ph: 0, show: m => [bent(kneeBend(m.f, 1))], lo: 'Straight', hi: 'Bent' },
        { k: 'top', label: 'Highest point', min: 1.2, max: 1.8, def: 1.5, ph: 0.5, show: m => { const { H, K } = m.f.joints[1], a = Math.atan2(H[0] - K[0], K[1] - H[1]); return [Math.abs(deg(a)) < 6 ? 'Thighs straight up' : `Thighs ${d180(Math.abs(a))} ${a > 0 ? 'past' : 'before'} straight up`]; }, lo: 'Stops early', hi: 'Past vertical' },
      ],
      handles: [{ at: 'foot', side: 1, ph: 0, k: ['low', 'knee'] }, { at: 'knee', side: 1, ph: 0.5, k: ['top'] }],
      forces(f, out) {
        // the legs never rest on the floor. the hip flexors that hold them also tip the pelvis forwards: the abs must
        // hold against that to keep the back flat
        let hold = 0;
        for (const j of [0, 1]) hold += Math.max(0, solveLeg(f, j, [], {}, out)[1]);
        solveTrunk([hold, 0, 0], out);
      },
    },
    'Side plank hip lifts (side crunch)': {
      weight: 'Body weight',
      params: [
        { k: 'low', label: 'Lowest point', min: 1.45, max: 2.2, def: 1.45, ph: 0, show: (m, v) => { const up = (v - 1.45) / m.b.hand; return [up < 0.125 ? 'Hip touches the floor' : `Hip ${count(up, 'hand width')} above the floor`]; }, lo: 'To the floor', hi: 'Stays up' },
        { k: 'top', label: 'Highest point', min: 2.8, max: 3.8, def: 3.5, ph: 0.5, show: m => {
          // middle of the hips against the straight line from the middle of the shoulders to the feet
          const S = both(m.f, 'S'), H = both(m.f, 'H'), a = slope(S, H) - slope(H, both(m.f, 'A'));
          return [Math.abs(deg(a)) < 4 ? 'Straight from shoulders to feet' : `Hips bent ${d180(Math.abs(a))} ${a > 0 ? 'above' : 'below'} the straight line`];
        }, lo: 'Straight line', hi: 'High' },
        { k: 'elbow', label: 'Elbow position', min: 0, max: 1.6, def: 0, ph: 0.25, show: m => { const { S, E } = m.f.joints[1], out = S[0] - E[0]; return out < 0.125 * m.b.hand ? ['Under the shoulder'] : [`${count(out / m.b.hand, 'hand width')} past the shoulder`, `Upper arm tilted ${d180(angle(sub(S, E), [0, 1, 0]))}`]; }, lo: 'Under shoulder', hi: 'Further out' },
      ],
      handles: [{ at: 'hip', side: 1, ph: 0, k: ['low'] }, { at: 'hip', side: 0, ph: 0.5, k: ['top'] }, { at: 'elbow', side: 1, ph: 0.25, k: ['elbow'] }],
      forces(f, out) {
        // like the side plank with the top leg resting on the lower one; the hip only touches the floor, it does not rest
        const [L, R] = f.joints, [re, rf] = twoSupports(f, R.E[0], R.A[0]);
        solveArm(f, 1, [{ at: R.E, F: [0, re, 0], seg: 'upper' }], { girdle: true }, out);
        solveLeg(f, 1, [{ at: R.A, F: [0, rf, 0], seg: 'shin' }, { at: L.K, F: mul(DOWN, (SEG.thigh + SEG.shin) * BW), seg: 'thigh' }], {}, out);
        solveLeg(f, 0, [], { w: 0 }, out);
        solveTrunk(trunkNeed(f, [{ at: R.E, F: [0, re, 0] }]), out);
      },
    },
    'Bird dog': {
      weight: 'Body weight', alt: true,
      params: [
        { k: 'leg', label: 'Leg height', min: -2.2, max: 1.4, def: 0.1, show: m => [upDown(slope(m.f.joints[1].H, m.f.joints[1].A))], lo: 'Low', hi: 'High' },
        { k: 'arm', label: 'Arm height', min: -2.5, max: 1.4, def: 0.15, show: m => [upDown(slope(m.f.joints[0].S, m.f.joints[0].W))], lo: 'Low', hi: 'High' },
        { k: 'reach', label: 'Leg reach', min: 0.6, max: 1, def: 1, show: m => [bent(kneeBend(m.f, 1))], lo: 'Knee bent', hi: 'Straight' },
      ],
      handles: [{ at: 'foot', side: 1, ph: 0.25, k: ['reach', 'leg'] }, { at: 'hand', side: 0, ph: 0.25, k: ['arm'] }],
      forces(f, out, v, u, e) {
        // e = how far each limb is lifted: [left arm + right leg, right arm + left leg]
        const hand = [1 - step(0, 0.2, e[0]), 1 - step(0, 0.2, e[1])], knee = [hand[1], hand[0]];
        const mean = (p, w) => (p[0][0] * w[0] + p[1][0] * w[1]) / (w[0] + w[1]);
        const [rh, rk] = twoSupports(f, mean(f.joints.map(x => x.W), hand), mean(f.joints.map(x => x.K), knee));
        const hands = [0, 1].map(j => ({ at: f.joints[j].W, F: [0, rh * hand[j] / (hand[0] + hand[1]), 0], seg: 'hand' }));
        for (const j of [0, 1]) {
          solveArm(f, j, [hands[j]], { girdle: hand[j] > 0.5 }, out);
          solveLeg(f, j, [{ at: f.joints[j].K, F: [0, rk * knee[j] / (knee[0] + knee[1]), 0], seg: 'thigh' }], { w: 1 - 0.5 * knee[j] }, out);
        }
        solveTrunk(trunkNeed(f, hands), out);
      },
    },
    'Side plank': {
      weight: 'Body weight',
      params: [
        { k: 'elbow', label: 'Elbow position', min: 0, max: 1.6, def: 0, show: m => { const { S, E } = m.f.joints[1], out = S[0] - E[0]; return out < 0.125 * m.b.hand ? ['Under the shoulder'] : [`${count(out / m.b.hand, 'hand width')} past the shoulder`, `Upper arm tilted ${d180(angle(sub(S, E), [0, 1, 0]))}`]; }, lo: 'Under shoulder', hi: 'Further out' },
        { k: 'lift', label: 'Top leg', min: -0.09, max: 0.6, def: -0.09, show: (m, v) => [v < -0.05 ? 'Resting on the lower leg' : `Lifted ${d180(v + 0.09)}`], lo: 'Resting', hi: 'Lifted' },
      ],
      handles: [{ at: 'elbow', side: 1, ph: 0.25, k: ['elbow'] }, { at: 'foot', side: 0, ph: 0.25, k: ['lift'] }],
      forces(f, out, v) {
        const [L, R] = f.joints, [re, rf] = twoSupports(f, R.E[0], R.A[0]), own = step(-0.09, 0.05, v.lift);
        solveArm(f, 1, [{ at: R.E, F: [0, re, 0], seg: 'upper' }], { girdle: true }, out);
        // a resting top leg lies on the lower one
        const rest = [{ at: L.K, F: mul(DOWN, (1 - own) * (SEG.thigh + SEG.shin) * BW), seg: 'thigh' }];
        solveLeg(f, 1, [{ at: R.A, F: [0, rf, 0], seg: 'shin' }, ...rest], {}, out);
        solveLeg(f, 0, [], { w: own }, out);
        solveTrunk(trunkNeed(f, [{ at: R.E, F: [0, re, 0] }]), out);
      },
    },
    // stretches: no load, only how long the muscles get
    'Doorway chest stretch': {
      stretch: true,
      params: [
        { k: 'arm', label: 'Hand height', min: 13.2, max: 20, def: 17.3, show: m => [`Hands ${level(m, m.f.joints[0].G[1])}`, `Upper arms ${elbow(m, 0)}`], lo: 'Low', hi: 'High' },
        { k: 'step', label: 'Lean through the door', min: 0, max: 1.5, def: 0.8, show: m => { const z = (both(m.f, 'H')[2] - 0.35) / m.b.foot; return [Math.abs(z) < 0.125 ? 'Hips level with the door frame' : `Hips ${count(z, 'foot length')} ${z > 0 ? 'past' : 'behind'} the door frame`]; }, lo: 'Little', hi: 'Far' },
      ],
      handles: [{ at: 'hand', side: 0, ph: 0.5, k: ['arm'] }, { at: 'hip', side: 0, ph: 0.5, k: ['step'] }],
      forces(f, out) { for (const j of [0, 1]) solveArm(f, j, [], { girdle: false }, out); },
    },
    'Kneeling lean-back quad stretch': {
      stretch: true,
      params: [
        { k: 'lean', label: 'Lean back', min: 0.05, max: 0.5, def: 0.3, show: m => { const u = m.f.dir('thorax', 0, [0, 1, 0]); return [leaning(Math.atan2(u[2], u[1]))]; }, lo: 'Little', hi: 'Far' },
        { k: 'lift', label: 'Hips', min: 0, max: 1.4, def: 0, show: (m, v) => { const { H, K } = m.f.joints[1], up = v / m.b.hand; return [up < 0.125 ? 'Sitting on the heels' : `Lifted ${count(up, 'hand width')} off the heels`, `Thighs ${upDown(slope(K, H)).toLowerCase()}`]; }, lo: 'On the heels', hi: 'Lifted' },
        { k: 'tuck', label: 'Lower back', min: -0.35, max: 0.35, def: 0, show: (m, v) => [Math.abs(deg(v)) < 3 ? 'Straight' : `${v > 0 ? 'Pelvis tucked' : 'Arched'} ${d180(Math.abs(v))}`], lo: 'Arched', hi: 'Tucked' },
      ],
      handles: [{ at: 'head', side: 0, ph: 0.5, k: ['lean'] }, { at: 'hip', side: 0, ph: 0.5, k: ['lift'] }],
      forces(f, out) { for (const j of [0, 1]) solveLeg(f, j, [], {}, out); },
    },
    'Couch stretch': {
      stretch: true, side: 1,
      params: [
        { k: 'hip', label: 'Hips forwards', min: 0, max: 1.3, def: 0.55, show: m => { const { H, K } = m.f.joints[1], a = Math.atan2(H[2] - K[2], H[1] - K[1]); return [Math.abs(deg(a)) < 3 ? 'Hips straight above the back knee' : `Hips ${d180(Math.abs(a))} ${a > 0 ? 'in front of' : 'behind'} the back knee`]; }, lo: 'Back', hi: 'Forwards' },
        { k: 'torso', label: 'Upper body', min: -0.3, max: 0.5, def: -0.1, show: m => [leaning(lean(m.f))], lo: 'Leaning back', hi: 'Leaning forwards' },
      ],
      handles: [{ at: 'hip', side: 1, ph: 0.5, k: ['hip'] }, { at: 'head', side: 0, ph: 0.5, k: ['torso'] }],
      forces(f, out) { solveLeg(f, 1, [], {}, out); },
    },
  };

  // ---------- the whole rep ----------
  // frameAt(ph) gives { f, u, e } for a phase of the period. returns load (0..1 of a muscle's own maximum, average of
  // the rep), length (longest point, relative) per muscle, and the biggest turning force per joint (newton metre)
  function analyse(name, v, frameAt) {
    const ex = EX[name], n = 8, phases = [];
    // a normal rep is the same up and down, so half a period is enough; alternating ones need all of it
    // a stretch is held at its end position
    if (ex.stretch) phases.push(0.5);
    else for (let i = 0; i < n; i++) phases.push(ex.alt ? (i + 0.5) / n : 0.5 * i / (n - 1));
    const T = [{}, {}], long = {}, joints = {};
    const collect = k => {
      let sum = {};   // several parts of one muscle: average weighted by strength, closed per phase
      return {
        load(j, id, a, f, both) { for (const s of both ? [0, 1] : [j]) { const o = (sum[s + id] ||= { s, id, a: 0, f: 0 }); o.a += a * f; o.f += f; } },
        long(j, id, l, f) { const o = (sum['l' + j + id] ||= { l: 0, f: 0, id }); o.l += l * f; o.f += f; },
        joint(id, m) { joints[id] = Math.max(joints[id] || 0, k * m); },
        scaled(s) { const o = this; return { ...o, load: (j, id, a, f, b) => o.load(j, id, a * s, f, b), joint: (id, m) => o.joint(id, m * s) }; },
        close() {
          for (const o of Object.values(sum)) {
            if (o.s !== undefined) T[o.s][o.id] = (T[o.s][o.id] || 0) + o.a / o.f / phases.length;
            else long[o.id] = Math.max(long[o.id] || 0, o.l / o.f);
          }
          sum = {};
        },
      };
    };
    const out = collect(1);
    for (const ph of phases) { const { f, u, e } = frameAt(ph); ex.forces(f, out, v, u, e); out.close(); }
    const load = {};
    for (const id of new Set([...Object.keys(T[0]), ...Object.keys(T[1])])) load[id] = Math.max(T[0][id] || 0, T[1][id] || 0);   // the harder working side
    return { load, long, joints };
  }

  window.FORM = { EX, analyse, ropeKnot };
})();
