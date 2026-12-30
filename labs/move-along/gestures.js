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

  // Acquire at the horizontal center. Follow the same torso across changes
  // in detection order, briefly waiting for it if another person occludes it.
  // Supply a fresh track object per game. A new id starts a new gesture.
  function pickPerson(poses, aspect, track, t) {
    aspect = aspect || 4 / 3;
    var previous = track && t - track.seen < 900 ? track.body : null;
    var best = null, body = null, bestScore = Infinity;
    for (var i = 0; poses && i < poses.length; i++) {
      var f = features(poses[i], aspect);
      if (!f) continue;
      var x = (f.sh.x + f.hip.x) / (2 * aspect);
      var score = Math.abs(x - 0.5);
      if (!previous && score > 0.22) continue; // wait for a centered player
      if (previous) {
        var dx = Math.abs(x - previous.x), dy = Math.abs(f.hip.y - previous.y);
        var scale = Math.abs(Math.log(f.size / previous.size));
        if (dx > 0.14 || dy > 0.22 || scale > 0.43) continue;
        score = dx + dy * 0.5 + scale * 0.25;
      }
      if (score < bestScore) {
        bestScore = score; best = poses[i];
        body = { x: x, y: f.hip.y, size: f.size };
      }
    }
    if (track && best) {
      if (!previous) track.id = (track.id || 0) + 1;
      track.body = body; track.seen = t;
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
    hands_together: function (f) {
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
    { id: 'clap', prompt: 'Clap, clap!', say: 'Clap! Clap, clap!', hold: 0 },
    { id: 'jump', prompt: 'Jump!', say: 'Jump! You jumped!', hold: 0 },
    { id: 'wave', prompt: 'Wave hello!', say: 'Hello! Wave hello!', hold: 0 },
    { id: 'touch_head', prompt: 'Touch your head!', say: 'Head! Touch your head!', hold: 500 },
    { id: 'airplane', prompt: 'Arms out wide, like an airplane!', say: 'Airplane! Arms out wide!', hold: 500 }
  ];

  function Detector(moveId) { this.reset(moveId); }
  Detector.prototype.reset = function (moveId) {
    this.move = moveId || this.move;
    this.holdMs = 0; this.lastT = null; this.done = false;
    this.hist = []; this.lastSeen = null;
    this.base = null; this.airborne = false; this.peak = 0;
    this.openT = null; this.closedT = null;
    this.progress = 0;
  };
  // Feed one frame: f = features() or null (no person), t = ms timestamp.
  // Returns { matched, progress 0..1, done }.
  Detector.prototype.update = function (f, t) {
    var dt = this.lastT == null ? 0 : Math.min(200, Math.max(0, t - this.lastT));
    this.lastT = t;
    if (this.done) return { matched: true, progress: 1, done: true };
    if (this.lastSeen != null && t - this.lastSeen > 400) { this.reset(); dt = 0; }
    if (!f) { // no person: pause, slowly lose hold
      this.holdMs = Math.max(0, this.holdMs - dt);
      this.progress = this.holdMs / 500;
      return { matched: false, progress: this.progress, done: false };
    }
    this.lastSeen = this.lastT = t;
    var matched = false, need = 500;
    if (POSES[this.move]) {
      matched = !!POSES[this.move](f);
      var mv = MOVES.filter(function (m) { return m.id === this.move; }, this)[0];
      need = (mv && mv.hold) || 500;
      if (matched) this.holdMs += dt; else this.holdMs = Math.max(0, this.holdMs - dt * 1.5);
      this.progress = Math.min(1, this.holdMs / need);
      if (this.holdMs >= need) this.done = true;
    } else if (this.move === 'clap') {
      matched = this.clap(f, t);
      if (matched) { this.progress = 1; this.done = true; }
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
  // Require apart -> together -> apart. Distinct distance thresholds
  // prevent small wrist jitter from turning a static pose into a clap.
  Detector.prototype.clap = function (f, t) {
    var a = f.arms[0], b = f.arms[1];
    if ((this.openT != null && t - this.openT > 1200) ||
        (this.closedT != null && t - this.closedT > 650)) {
      this.openT = this.closedT = null;
      this.progress = 0;
    }
    if (!a.ok || !b.ok) return false;
    if (dist(a.wrist, b.wrist) > 0.8 * f.unit) {
      if (this.closedT != null) return true;
      this.openT = t;
      this.progress = 0.25;
    } else if (this.openT != null && this.closedT == null && POSES.hands_together(f)) {
      this.closedT = t;
      this.progress = 0.7;
    }
    return false;
  };

  // Measure displacement in image coordinates, scaled once by standing
  // size. Require a short rise and landing, with corroborating body motion.
  Detector.prototype.jump = function (f, t) {
    var b = this.base;
    if (!b || (this.airborne && t - this.airT > 900) ||
        f.unit < b.unit * 0.7 || f.unit > b.unit * 1.3) {
      this.base = { hip: f.hip.y, unit: f.unit, shoulder: f.sh && f.sh.y,
        ankle: f.anklesVisible ? f.ankleY : null };
      this.airborne = false; this.peak = 0;
      return false;
    }
    var rise = (b.hip - f.hip.y) / b.unit;
    if (!this.airborne && rise < 0.1) {
      b.hip += (f.hip.y - b.hip) * 0.08;
      if (f.sh) b.shoulder += (f.sh.y - b.shoulder) * 0.08;
      if (f.anklesVisible) {
        if (b.ankle == null) b.ankle = f.ankleY;
        else b.ankle += (f.ankleY - b.ankle) * 0.08;
      }
      this.peak = 0;
      return false;
    }
    if (!this.airborne) {
      this.airborne = true; this.airT = t;
      this.peak = 0; this.risingFrames = 0; this.lift = false;
    }
    this.peak = Math.max(this.peak, rise);
    if (rise > 0.1) {
      this.risingFrames++;
      var torsoUp = !f.sh || b.shoulder - f.sh.y > 0.06 * b.unit;
      var feetUp = b.ankle == null || !f.anklesVisible || b.ankle - f.ankleY > 0.04 * b.unit;
      if (torsoUp && feetUp) this.lift = true;
    }
    if (rise < this.peak * 0.45) {
      this.airborne = false;
      return this.peak >= 0.14 && this.risingFrames >= 2 && this.lift;
    }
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
