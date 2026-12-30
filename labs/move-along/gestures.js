/* MoveAlongGestures: forgiving toddler gesture rules on MediaPipe pose landmarks.
 * Pure logic, no DOM. Works in the browser (window.MoveAlongGestures) and Node (module.exports).
 * Landmarks: 33 normalized points {x, y, visibility}. x is relative to frame width, y to frame height.
 * Rules are mirror-safe (they never depend on which side is "left") and accept either arm where sensible.
 */
(function (root) {
  'use strict';
  var L = { NOSE: 0, L_EAR: 7, R_EAR: 8, L_SH: 11, R_SH: 12, L_EL: 13, R_EL: 14, L_WR: 15, R_WR: 16,
            L_HIP: 23, R_HIP: 24, L_KNEE: 25, R_KNEE: 26, L_ANK: 27, R_ANK: 28 };

  function vis(p) { return p && (p.visibility == null || p.visibility >= 0.5); }
  function mid(a, b) { return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; }

  // Pick the largest (closest) person: biggest shoulder width + torso length.
  function pickPerson(poses, aspect) {
    if (!poses || !poses.length) return null;
    var best = null, bestSize = -1;
    for (var i = 0; i < poses.length; i++) {
      var f = features(poses[i], aspect);
      if (!f) continue;
      if (f.size > bestSize) { bestSize = f.size; best = poses[i]; }
    }
    return best;
  }

  // Convert one pose to body-scaled features. Returns null if the torso isn't visible.
  function features(lm, aspect) {
    if (!lm || lm.length < 29) return null;
    aspect = aspect || 4 / 3;
    var ls = lm[L.L_SH], rs = lm[L.R_SH], lh = lm[L.L_HIP], rh = lm[L.R_HIP];
    if (!vis(ls) || !vis(rs) || !vis(lh) || !vis(rh)) return null;
    var P = function (p) { return { x: p.x * aspect, y: p.y, v: vis(p) }; };
    var shL = P(ls), shR = P(rs), hipL = P(lh), hipR = P(rh);
    var sh = mid(shL, shR), hip = mid(hipL, hipR);
    var sw = Math.hypot(shL.x - shR.x, shL.y - shR.y);
    var torso = Math.hypot(sh.x - hip.x, sh.y - hip.y);
    var unit = Math.max(sw, torso * 0.8, 1e-4); // side-on bodies have narrow shoulders
    var nose = lm[L.NOSE] ? P(lm[L.NOSE]) : { x: sh.x, y: sh.y - unit * 0.6, v: false };
    function arm(wIdx, eIdx) {
      var w = lm[wIdx], e = lm[eIdx];
      return { wrist: w ? P(w) : null, elbow: e ? P(e) : null, ok: !!w && vis(w) };
    }
    var ankL = lm[L.L_ANK], ankR = lm[L.R_ANK];
    return {
      unit: unit, size: sw + torso, sh: sh, hip: hip, nose: nose,
      shL: shL, shR: shR,
      arms: [arm(L.L_WR, L.L_EL), arm(L.R_WR, L.R_EL)],
      anklesVisible: vis(ankL) && vis(ankR),
      headTop: Math.min(nose.y, lm[L.L_EAR] ? lm[L.L_EAR].y : 1, lm[L.R_EAR] ? lm[L.R_EAR].y : 1),
      ankleY: (ankL && ankR) ? (ankL.y + ankR.y) / 2 : null
    };
  }

  // Framing helper: 'none' | 'close' | 'far' | 'ok'
  function framing(f) {
    if (!f) return 'none';
    if (f.unit > 0.42 || f.headTop < 0.01) return 'close';
    if (f.unit < 0.06) return 'far';
    return 'ok';
  }

  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

  // Static pose checks. Return true when the pose matches this frame.
  var POSES = {
    hands_up: function (f) {
      return f.arms.some(function (a) { return a.ok && a.wrist.y < f.sh.y - 0.55 * f.unit; });
    },
    clap: function (f) {
      var a = f.arms[0], b = f.arms[1];
      if (!a.ok || !b.ok) return false;
      if (dist(a.wrist, b.wrist) > 0.5 * f.unit) return false;
      // hands together in front of the body, not hanging down by the hips
      var wy = (a.wrist.y + b.wrist.y) / 2;
      return wy < f.hip.y + 0.1 * f.unit && wy > f.nose.y - 0.3 * f.unit;
    },
    touch_head: function (f) {
      return f.arms.some(function (a) {
        if (!a.ok) return false;
        var nearHead = dist(a.wrist, f.nose) < 0.75 * f.unit;
        var highEnough = a.wrist.y < f.sh.y - 0.15 * f.unit;
        return nearHead && highEnough;
      });
    },
    airplane: function (f) {
      var a = f.arms[0], b = f.arms[1];
      if (!a.ok || !b.ok) return false;
      if (dist(a.wrist, b.wrist) < 2.1 * f.unit) return false;
      return [a, b].every(function (w) { return Math.abs(w.wrist.y - f.sh.y) < 0.6 * f.unit; });
    }
  };

  var MOVES = [
    { id: 'hands_up', prompt: 'Hands up high!', say: 'Up! Hands up!', hold: 500 },
    { id: 'clap', prompt: 'Clap, clap!', say: 'Clap! Clap, clap!', hold: 350 },
    { id: 'jump', prompt: 'Jump!', say: 'Jump! You jumped!', hold: 0 },
    { id: 'wave', prompt: 'Wave hello!', say: 'Hello! Wave hello!', hold: 0 },
    { id: 'touch_head', prompt: 'Touch your head!', say: 'Head! Touch your head!', hold: 500 },
    { id: 'airplane', prompt: 'Arms out wide, like an airplane!', say: 'Airplane! Arms out wide!', hold: 500 }
  ];

  function Detector(moveId) { this.reset(moveId); }
  Detector.prototype.reset = function (moveId) {
    this.move = moveId || this.move;
    this.holdMs = 0; this.lastT = null; this.done = false;
    this.hist = []; this.baseHip = null; this.airborne = false; this.peak = 0;
    this.progress = 0;
  };
  // Feed one frame: f = features() or null (no person), t = ms timestamp.
  // Returns { matched, progress 0..1, done }.
  Detector.prototype.update = function (f, t) {
    var dt = this.lastT == null ? 0 : Math.min(200, Math.max(0, t - this.lastT));
    this.lastT = t;
    if (this.done) return { matched: true, progress: 1, done: true };
    if (!f) { // no person: pause, slowly lose hold
      this.holdMs = Math.max(0, this.holdMs - dt);
      this.progress = this.holdMs / 500;
      return { matched: false, progress: this.progress, done: false };
    }
    var matched = false, need = 500;
    if (POSES[this.move]) {
      matched = !!POSES[this.move](f);
      var mv = MOVES.filter(function (m) { return m.id === this.move; }, this)[0];
      need = (mv && mv.hold) || 500;
      if (matched) this.holdMs += dt; else this.holdMs = Math.max(0, this.holdMs - dt * 1.5);
      this.progress = Math.min(1, this.holdMs / need);
      if (this.holdMs >= need) this.done = true;
    } else if (this.move === 'jump') {
      matched = this.jump(f, t);
      this.progress = matched ? 1 : Math.min(0.9, this.peak / 0.14);
      if (matched) this.done = true;
    } else if (this.move === 'wave') {
      matched = this.wave(f, t);
      if (matched) this.done = true;
    }
    return { matched: matched, progress: this.progress, done: this.done };
  };
  // Jump: hips rise then fall relative to a slow standing baseline, scaled by body size.
  Detector.prototype.jump = function (f, t) {
    var hip = f.hip.y / f.unit; // in body units
    if (this.baseHip == null) { this.baseHip = hip; return false; }
    var rise = this.baseHip - hip; // positive = hips higher than standing
    if (!this.airborne) {
      if (rise > 0.13) { this.airborne = true; this.peak = rise; this.airT = t; }
      else { this.baseHip += (hip - this.baseHip) * 0.08; this.peak = Math.max(0, rise); }
      return false;
    }
    this.peak = Math.max(this.peak, rise);
    if (rise < this.peak * 0.45) { // came back down
      this.airborne = false; this.baseHip = hip;
      return this.peak >= 0.13 && (t - this.airT) < 1600;
    }
    if (t - this.airT > 1600) { this.airborne = false; this.baseHip = hip; } // stood on something / walked
    return false;
  };
  // Wave: one raised hand (wrist above elbow, around shoulder height or higher) swings side to side.
  Detector.prototype.wave = function (f, t) {
    var best = 0;
    for (var i = 0; i < 2; i++) {
      var a = f.arms[i];
      if (!a.ok) continue;
      var raised = a.wrist.y < f.sh.y + 0.25 * f.unit && (!a.elbow || a.wrist.y < a.elbow.y + 0.1 * f.unit);
      // not a "hands straight up" hold? still fine, waving up high counts too
      this.hist.push({ t: t, arm: i, x: a.wrist.x / f.unit, raised: raised });
    }
    this.hist = this.hist.filter(function (h) { return t - h.t < 1800; });
    for (var arm = 0; arm < 2; arm++) {
      var pts = this.hist.filter(function (h) { return h.arm === arm && h.raised; });
      if (pts.length < 5) continue;
      var turns = 0, dir = 0, ext = pts[0].x, lo = Infinity, hi = -Infinity;
      for (var k = 0; k < pts.length; k++) {
        lo = Math.min(lo, pts[k].x); hi = Math.max(hi, pts[k].x);
        var d = pts[k].x - ext;
        if (dir === 0) { if (Math.abs(d) > 0.18) { dir = d > 0 ? 1 : -1; ext = pts[k].x; } }
        else if (dir === 1) { if (pts[k].x > ext) ext = pts[k].x; else if (ext - pts[k].x > 0.18) { turns++; dir = -1; ext = pts[k].x; } }
        else { if (pts[k].x < ext) ext = pts[k].x; else if (pts[k].x - ext > 0.18) { turns++; dir = 1; ext = pts[k].x; } }
      }
      var score = Math.min(1, turns / 2) * Math.min(1, (hi - lo) / 0.35);
      best = Math.max(best, Math.min(turns >= 2 && hi - lo > 0.35 ? 1 : score * 0.9, 1));
    }
    this.progress = best;
    return best >= 1;
  };

  var api = { L: L, MOVES: MOVES, features: features, pickPerson: pickPerson, framing: framing, Detector: Detector, POSES: POSES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.MoveAlongGestures = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
