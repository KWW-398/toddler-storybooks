// Unit tests for labs/move-along/gestures.js on synthetic landmark sequences.
const G = require('./gestures.js');
const assert = require('assert');
const ASPECT = 4 / 3;

// Build a standing person. opts tweak wrists, vertical shift, scale, center.
function person(o = {}) {
  const s = o.scale || 1, cx = o.cx == null ? 0.5 : o.cx, dy = o.dy || 0;
  const lm = Array.from({ length: 33 }, () => ({ x: cx, y: 0.5, visibility: 0.99 }));
  const put = (i, x, y) => { lm[i] = { x: cx + (x - 0.5) * s / ASPECT * ASPECT / 1 , y: 0.5 + (y - 0.5) * s + dy, visibility: 0.99 }; lm[i].x = cx + (x - 0.5) * s; };
  put(0, 0.5, 0.18);
  put(7, 0.46, 0.19); put(8, 0.54, 0.19);
  put(11, 0.42, 0.32); put(12, 0.58, 0.32);
  put(23, 0.45, 0.56); put(24, 0.55, 0.56);
  put(25, 0.45, 0.74); put(26, 0.55, 0.74);
  put(27, 0.45, 0.92); put(28, 0.55, 0.92);
  const arms = o.arms || {};
  const L = arms.l || { e: [0.39, 0.45], w: [0.38, 0.58] };
  const R = arms.r || { e: [0.61, 0.45], w: [0.62, 0.58] };
  put(13, ...L.e); put(15, ...L.w);
  put(14, ...R.e); put(16, ...R.w);
  if (o.mirror) { // swap left/right labels and flip x around center
    const pairs = [[7,8],[11,12],[13,14],[15,16],[23,24],[25,26],[27,28]];
    for (const [a, b] of pairs) { const tmp = lm[a]; lm[a] = lm[b]; lm[b] = tmp; }
    for (const p of lm) p.x = 2 * cx - p.x;
  }
  if (o.lowVis) for (const i of [11, 12, 23, 24]) lm[i].visibility = 0.1;
  return lm;
}
const ARMS = {
  down: {},
  up_both: { l: { e: [0.38, 0.2], w: [0.37, 0.08] }, r: { e: [0.62, 0.2], w: [0.63, 0.08] } },
  up_left: { l: { e: [0.38, 0.2], w: [0.37, 0.08] } },
  up_right: { r: { e: [0.62, 0.2], w: [0.63, 0.08] } },
  clap: { l: { e: [0.38, 0.46], w: [0.485, 0.44] }, r: { e: [0.62, 0.46], w: [0.515, 0.44] } },
  hands_low_together: { l: { e: [0.4, 0.5], w: [0.49, 0.66] }, r: { e: [0.6, 0.5], w: [0.51, 0.66] } },
  head_right: { r: { e: [0.64, 0.26], w: [0.53, 0.17] } },
  head_left: { l: { e: [0.36, 0.26], w: [0.47, 0.17] } },
  airplane: { l: { e: [0.3, 0.32], w: [0.18, 0.32] }, r: { e: [0.7, 0.32], w: [0.82, 0.32] } },
  airplane_left_only: { l: { e: [0.3, 0.32], w: [0.18, 0.32] } },
  t_pose_droopy: { l: { e: [0.32, 0.4], w: [0.24, 0.5] }, r: { e: [0.68, 0.4], w: [0.76, 0.5] } }
};
const F = (o) => G.features(person(o), ASPECT);

function run(move, frames, dt = 50) {
  const d = new G.Detector(move);
  let t = 0, out;
  for (const fr of frames) { out = d.update(fr === null ? null : F(fr), t); t += dt; if (out.done) break; }
  return { done: out.done, t, progress: out.progress };
}
const rep = (o, n) => Array.from({ length: n }, () => o);
let pass = 0;
function check(name, cond) { assert.ok(cond, name); pass++; console.log('ok  ' + name); }

// static poses, both arms / either arm / mirrored
for (const mirror of [false, true]) {
  const m = mirror ? ' (mirrored)' : '';
  check('hands up both' + m, run('hands_up', rep({ arms: ARMS.up_both, mirror }, 16)).done);
  check('hands up left only' + m, run('hands_up', rep({ arms: ARMS.up_left, mirror }, 16)).done);
  check('hands up right only' + m, run('hands_up', rep({ arms: ARMS.up_right, mirror }, 16)).done);
  const apart = { arms: ARMS.down, mirror }, together = { arms: ARMS.clap, mirror };
  check('clap' + m, run('clap', [apart, ...rep(together, 3), apart]).done);
  check('holding hands together is not a clap' + m, !run('clap', rep(together, 12)).done);
  check('touch head right' + m, run('touch_head', rep({ arms: ARMS.head_right, mirror }, 16)).done);
  check('touch head left' + m, run('touch_head', rep({ arms: ARMS.head_left, mirror }, 16)).done);
  check('airplane' + m, run('airplane', rep({ arms: ARMS.airplane, mirror }, 16)).done);
}
// small toddler far from camera still detected (normalized by body size)
check('hands up, small body', run('hands_up', rep({ arms: ARMS.up_both, scale: 0.45 }, 16)).done);
check('airplane, small body', run('airplane', rep({ arms: ARMS.airplane, scale: 0.45 }, 16)).done);
// negatives
check('standing is not hands up', !run('hands_up', rep({}, 60)).done);
check('standing is not clap', !run('clap', rep({}, 60)).done);
check('hands together low is not clap', !run('clap', rep({ arms: ARMS.hands_low_together }, 60)).done);
check('standing is not touch head', !run('touch_head', rep({}, 60)).done);
check('one arm out is not airplane', !run('airplane', rep({ arms: ARMS.airplane_left_only }, 60)).done);
check('hands up is not airplane', !run('airplane', rep({ arms: ARMS.up_both }, 60)).done);
check('airplane is not hands up', !run('hands_up', rep({ arms: ARMS.airplane }, 60)).done);
check('clap is not touch head', !run('touch_head', rep({ arms: ARMS.clap }, 60)).done);
const closed = { arms: ARMS.clap };
check('open-close without reopening is not a clap', !run('clap', [{}, closed]).done);
check('open-close below hips is not a clap', !run('clap', [{}, { arms: ARMS.hands_low_together }, {}]).done);
check('long hold then release is not a clap', !run('clap', [{}, ...rep(closed, 20), {}]).done);
check('clap cannot span a tracking outage', !run('clap', [{}, closed, ...rep(null, 10), {}]).done);
check('one-frame contact counts at low frame rate', run('clap', [{}, closed, {}], 125).done);
// hold time: a brief flash (< hold) does not pass
check('brief hands up flash does not pass', !run('hands_up', [...rep({ arms: ARMS.up_both }, 5), ...rep({}, 20)]).done);
check('no person frames ignored', !run('hands_up', rep(null, 60)).done);
check('short dropout keeps hold', run('hands_up', [...rep({ arms: ARMS.up_both }, 8), null, ...rep({ arms: ARMS.up_both }, 8)]).done);

// jump: stand, rise, fall
function jumpSeq(height, scale = 1) {
  const seq = [...rep({ scale }, 20)];
  for (const h of [0.3, 0.7, 1, 0.8, 0.4, 0]) seq.push({ scale, dy: -height * h });
  seq.push(...rep({ scale }, 10));
  return seq;
}
check('jump detected', run('jump', jumpSeq(0.06)).done);
check('jump detected, small body', run('jump', jumpSeq(0.03, 0.5)).done);
check('standing is not jump', !run('jump', rep({}, 80)).done);
check('slow crouch/stand sway is not jump', !run('jump', Array.from({ length: 80 }, (_, i) => ({ dy: 0.01 * Math.sin(i / 6) }))).done);
check('walking up (rise without return) is not jump', !run('jump', [...rep({}, 20), ...rep({ dy: -0.06 }, 60)]).done);
check('arm waving is not jump', !run('jump', rep({ arms: ARMS.up_both }, 60)).done);

const changing = new G.Detector('jump');
check('scale changes with fixed hips are not a jump',
  ![0.20, 0.215, 0.215, 0.20].some((unit, i) => changing.update({ hip: { y: 0.56 }, unit }, i * 100).done));
check('single frame pose outlier is not a jump', !run('jump', [{}, { dy: -0.06 }, {}]).done);
check('jump still counts with moderate scale jitter',
  run('jump', jumpSeq(0.06).map((o, i) => ({ ...o, scale: i % 2 ? 1.06 : 0.95 }))).done);
const grounded = new G.Detector('jump');
check('squatting with feet on the ground is not a jump', !jumpSeq(0.06).some((o, i) =>
  grounded.update({ ...F(o), ankleY: 0.92 }, i * 50).done));
const cropped = new G.Detector('jump');
check('jump with ankles out of view', jumpSeq(0.06).some((o, i) =>
  cropped.update({ ...F(o), anklesVisible: false }, i * 50).done));

// wave: raised hand swings side to side
function waveSeq(arm, amp = 0.06, raised = true) {
  const seq = [...rep({}, 5)];
  for (let i = 0; i < 40; i++) {
    const x = amp * Math.sin(i / 2.2);
    const y = raised ? 0.12 : 0.58;
    const a = arm === 'l' ? { e: [0.36, 0.26], w: [0.33 + x, y] } : { e: [0.64, 0.26], w: [0.67 + x, y] };
    seq.push({ arms: arm === 'l' ? { l: a } : { r: a } });
  }
  return seq;
}
check('wave right hand', run('wave', waveSeq('r')).done);
check('wave left hand', run('wave', waveSeq('l')).done);
check('wave small amplitude (toddler)', run('wave', waveSeq('r', 0.04)).done);
check('hand held up still is not wave', !run('wave', rep({ arms: ARMS.up_right }, 60)).done);
check('standing is not wave', !run('wave', rep({}, 60)).done);
check('swinging arm down low is not wave', !run('wave', waveSeq('r', 0.06, false)).done);

// Center the player, then retain that body across brief occlusions or reorderings.
const big = person({ scale: 1 }), small = person({ scale: 0.4, cx: 0.2 });
const pick = G.pickPerson([small, big], ASPECT);
check('centered player picked', pick === big);
const child = person({ scale: 0.55 }), adult = person({ scale: 1.15, cx: 0.68 });
const track = {};
check('small centered child beats a larger adult', G.pickPerson([adult, child], ASPECT, track, 0) === child);
const moving = person({ scale: 0.55, cx: 0.59 });
check('tracked child beats a now-centered adult', G.pickPerson([moving, big], ASPECT, track, 100) === moving);
check('wait instead of switching during occlusion', G.pickPerson([big], ASPECT, track, 250) === null);
check('child returns', G.pickPerson([big, moving], ASPECT, track, 450) === moving && track.id === 1);
check('reacquire after a genuine absence', G.pickPerson([big], ASPECT, track, 1450) === big && track.id === 2);
check('do not lock on a person at the edge first', G.pickPerson([small], ASPECT, {}, 0) === null);
check('no person -> null', G.pickPerson([], ASPECT) === null);
check('invisible torso -> no features', G.features(person({ lowVis: true }), ASPECT) === null);
check('framing ok', G.framing(F({})) === 'ok');
check('framing close', G.framing(F({ scale: 2.2 })) === 'close');
check('framing far', G.framing(F({ scale: 0.25 })) === 'far');
check('framing none', G.framing(null) === 'none');
console.log('\n' + pass + ' checks passed');
