/*
 * The Perpetual Aqueduct's structure painted back to front, in iso units under one transform. Every part is
 * drawn at its true place; the order follows depth leg by leg: the start half of a span lies behind the leg
 * before it, its end half in front of the storey under the floor it lands on. The lake mirrors the walls that
 * face it, fainter band by band away from the waterline.
 */

// -- Local Imports --
import { LD, P, RD, clamp, col, mix, mul } from "./iso";
import { G, HEAD, HT, IMPACT, K, NS, POOL_HIT, QA0, WC, WL, WR, wheelPt } from "./structure";

// -- Type Imports --
import type { Look } from "./iso";
import type { Parts } from "./parts";
import type { Sim } from "./reactions";
import type { Structure } from "./structure";

type Ctx = OffscreenCanvasRenderingContext2D;

export function createHero(x: Ctx, st: Structure, sim: Sim, parts: Parts) {
  const { drawBox, faceFill, blobs, drawWall, drawSpan, drawLeg, drawFloat, drawTower, drawWindow, drawStorey } = parts;
  const { drawCrown, drawStar, drawFigure, drawLantern, lanternGlow, lanternStreak } = parts;
  const { LEGS, TL, TR, QUAY, TER, WHEEL } = st;

  function drawReflection(S: Look) {
    const R = st.REFL[S.terrace ? 1 : 0];
    for (const bd of R.bands) {
      x.save();
      x.clip(bd.clip);
      x.globalAlpha = bd.al * (1 - 0.3 * S.L);
      x.save();
      x.transform(...st.mirrorA(-K));
      drawWall(LEGS[0].arc, true, S, 0.25, true);
      x.fillStyle = col(S.fog(S.sL, 0.25));
      x.fill(LEGS[0].A.band);
      x.fill(LEGS[0].B.band);
      x.restore();
      x.save();
      x.transform(...st.mirrorA(-HT));
      x.fillStyle = col(S.fog(S.sL, 0.25));
      x.fill(st.TLS.body.left);
      x.fill(TL[0].L.w, "evenodd");
      x.restore();
      x.save();
      x.transform(...st.mirrorB(HEAD));
      x.fillStyle = col(S.fog(S.sR, 0.25));
      x.fill(st.ENDW.wall);
      x.fillStyle = col(mul(S.sR, 0.6));
      x.fill(QUAY.body.right);
      x.restore();
      x.save();
      x.transform(...st.mirrorA(QA0));
      x.fillStyle = col(mul(S.sL, 0.6));
      x.fill(QUAY.body.left);
      if (S.terrace) x.fill(TER.body.left);
      x.restore();
      x.restore();
    }
    x.globalAlpha = 1;
    // Ripples break the image.
    x.strokeStyle = col(S.lakeHi, 0.22 + 0.1 * S.L);
    x.lineWidth = 0.014;
    x.lineCap = "round";
    for (let i = 0; i < 14; i++) {
      const u = (i * 0.618) % 1;
      const v = (i * 0.37 + S.t * 0.02) % 1;
      const xx = R.x0 + (R.x1 - R.x0) * u;
      const yy = R.y0 - 0.9 + 2.1 * v;
      const w = 0.12 + 0.2 * ((i * 0.29) % 1) + 0.03 * Math.sin(S.t * 0.9 + i);
      x.beginPath();
      x.moveTo(xx - w, yy);
      x.lineTo(xx + w, yy);
      x.stroke();
    }
  }

  /** The first leg: its arcade, the end wall with the water gate, the trough. */
  function drawFront(S: Look) {
    const g = LEGS[0];
    const E = st.ENDW;
    drawWall(g.arc, true, S, 0);
    faceFill(E.wall, E.y0, E.y1, S.sR, S.fogC, 0.35);
    x.save();
    x.clip(E.wall);
    x.strokeStyle = S.lineC;
    x.lineWidth = 0.011;
    x.stroke(E.courses);
    x.restore();
    x.strokeStyle = S.lineD;
    x.lineWidth = 0.014;
    x.stroke(E.vous);
    x.fillStyle = col(S.sIn);
    x.fill(E.gate);
    drawWindow(E.wi, S, 0);
    drawLeg(g, S, 0);
  }

  function cypress(px: number, py: number, h: number, S: Look) {
    x.fillStyle = col(S.cypC);
    x.beginPath();
    x.moveTo(px - 0.07, py);
    x.quadraticCurveTo(px - 0.1, py - h * 0.6, px, py - h);
    x.quadraticCurveTo(px + 0.1, py - h * 0.6, px + 0.07, py);
    x.closePath();
    x.fill();
    x.strokeStyle = col([0, 0, 0], 0.15);
    x.lineWidth = 0.008;
    for (let k = 1; k < 5; k++) {
      x.beginPath();
      x.moveTo(px - 0.05, py - (h * k) / 5.5);
      x.lineTo(px + 0.04, py - (h * k) / 5.5 - 0.03);
      x.stroke();
    }
  }
  function paving(bx: typeof QUAY.body, courses: Path2D, flags: Path2D, S: Look) {
    drawBox(bx, S.sTop, mul(S.sL, 0.9), mul(S.sR, 0.9), S.wet, 0.5);
    for (const fp of [bx.left, bx.right]) {
      x.save();
      x.clip(fp);
      x.strokeStyle = S.lineC;
      x.lineWidth = 0.01;
      x.stroke(courses);
      x.restore();
    }
    x.save();
    x.clip(bx.top);
    x.strokeStyle = S.lineC;
    x.lineWidth = 0.01;
    x.stroke(flags);
    x.restore();
  }
  function drawQuay(S: Look) {
    const Q = QUAY;
    paving(Q.body, Q.courses, Q.flags, S);
    for (const stp of Q.steps) drawBox(stp, mix(S.sTop, S.sL, 0.2), S.sL, S.sR, S.wet, 0.4);
    // Spout, its stream and the pool.
    drawBox(Q.spout, S.sTop, S.sL, S.sR, S.fogC, 0);
    drawBox(Q.pool, S.sTop, S.sL, S.sR, S.fogC, 0.15);
    x.fillStyle = col(mix(S.wDeep, S.wCol, 0.55));
    x.fill(Q.poolWater);
    x.save();
    x.clip(Q.poolWater);
    for (const rg of sim.ripples) {
      const k = rg.age / rg.life;
      const rr = 0.05 + rg.r * k;
      x.strokeStyle = col(S.foam, (1 - k) * 0.6 * rg.amp);
      x.lineWidth = 0.02;
      x.beginPath();
      for (let i = 0; i <= 28; i++) {
        const q = P(POOL_HIT[0] + rr * Math.cos((i * Math.PI) / 14), POOL_HIT[1] + rr * Math.sin((i * Math.PI) / 14), G - 0.1);
        if (i) x.lineTo(q[0], q[1]);
        else x.moveTo(q[0], q[1]);
      }
      x.stroke();
    }
    x.restore();
    const s0 = P(-K - 0.16, -0.13, G - 1.07);
    const s1 = P(POOL_HIT[0], POOL_HIT[1], G - 0.1);
    x.lineCap = "round";
    x.strokeStyle = col(mix(S.wCol, S.foam, 0.4), 0.9);
    x.lineWidth = 0.045 + 0.025 * S.loud;
    x.beginPath();
    x.moveTo(s0[0], s0[1]);
    x.quadraticCurveTo(s1[0] + 0.02, s0[1] + 0.04, s1[0], s1[1]);
    x.stroke();
    x.strokeStyle = col(S.foam, 0.6);
    x.lineWidth = 0.014;
    x.setLineDash([0.08, 0.12]);
    x.lineDashOffset = -S.fallPh * 0.6;
    x.beginPath();
    x.moveTo(s0[0], s0[1]);
    x.quadraticCurveTo(s1[0] + 0.02, s0[1] + 0.04, s1[0], s1[1]);
    x.stroke();
    x.setLineDash([]);
    for (const b of Q.bench) drawBox(b, S.wood, S.woodD, mix(S.woodD, S.wood, 0.4), S.fogC, 0);
    for (const pt of Q.pots) {
      drawBox(pt.bx, mix(S.brick, S.sTop, 0.3), S.brick, mul(S.brick, 0.7), S.fogC, 0);
      cypress(pt.p[0], pt.p[1], pt.h, S);
    }
    for (const fg of st.FIG) drawFigure(fg, S);
    x.strokeStyle = col(mix(S.sL, S.sTop, 0.5));
    x.lineWidth = 0.022;
    x.lineCap = "butt";
    x.stroke(Q.posts);
    x.strokeStyle = col(S.sTop);
    x.lineWidth = 0.035;
    x.stroke(Q.rail);
    // The moored boat.
    const B = Q.boat;
    x.fillStyle = col(S.woodD);
    x.fill(B.side);
    x.fillStyle = col(S.wood);
    x.fill(B.hull);
    x.fillStyle = col(mul(S.woodD, 0.7));
    x.fill(B.well);
    x.strokeStyle = col(S.iron);
    x.lineWidth = 0.018;
    x.beginPath();
    x.moveTo(B.foot[0], B.foot[1]);
    x.lineTo(B.lamp[0], B.lamp[1]);
    x.stroke();
    x.fillStyle = col(S.warm, 0.9);
    x.fillRect(B.lamp[0] - 0.03, B.lamp[1] - 0.07, 0.06, 0.08);
  }
  function drawGarden(S: Look) {
    const T = TER;
    drawBox(T.back, S.sTop, S.sL, S.sR, S.fogC, 0.1);
    paving(T.body, T.courses, T.flags, S);
    x.save();
    x.clip(T.body.left);
    blobs(T.moss, S.mossC, S.mossK);
    x.restore();
    for (const t of T.trees) cypress(t.p[0], t.p[1], t.h, S);
    for (const b of T.bench) drawBox(b, S.wood, S.woodD, mix(S.woodD, S.wood, 0.4), S.fogC, 0);
    drawFigure(st.TER_FIG, S);
    drawBox(T.front, S.sTop, S.sL, S.sR, S.fogC, 0.1);
    drawLantern(st.TER_LANT, S);
  }

  function drawWheel(S: Look) {
    const wAng = S.wAng;
    // The submerged part shows faintly through the water.
    x.save();
    x.clip(LEGS[0].A.water);
    x.globalAlpha = 0.25;
    x.fillStyle = col(S.woodD);
    x.fill(WHEEL.rimF, "evenodd");
    x.globalAlpha = 1;
    x.restore();
    x.save();
    x.clip(WHEEL.aboveWater);
    x.strokeStyle = col(S.woodD);
    x.lineWidth = 0.06;
    x.lineCap = "butt";
    x.beginPath();
    x.moveTo(WC[0], WC[1]);
    x.lineTo(WC[0] + RD[0] * K, WC[1] + RD[1] * K);
    x.stroke();
    x.fillStyle = col(S.woodD);
    x.fill(WHEEL.rimB, "evenodd");
    x.lineWidth = 0.034;
    x.strokeStyle = col(S.woodD);
    for (let i = 0; i < 10; i++) {
      const th = wAng + (i * Math.PI) / 5;
      const p0 = wheelPt(th, 0.06, 1);
      const p1 = wheelPt(th, WR * 0.85, 1);
      x.beginPath();
      x.moveTo(p0[0], p0[1]);
      x.lineTo(p1[0], p1[1]);
      x.stroke();
    }
    for (let i = 0; i < 12; i++) {
      const th = wAng + (i * Math.PI) / 6;
      const sh = 0.5 + 0.5 * Math.abs(Math.sin(th + 0.6));
      const q = [wheelPt(th, WR * 0.74, -1), wheelPt(th, WR * 1.08, -1), wheelPt(th, WR * 1.08, 1), wheelPt(th, WR * 0.74, 1)];
      x.beginPath();
      x.moveTo(q[0][0], q[0][1]);
      x.lineTo(q[1][0], q[1][1]);
      x.lineTo(q[2][0], q[2][1]);
      x.lineTo(q[3][0], q[3][1]);
      x.closePath();
      x.fillStyle = col(mix(S.woodD, S.wood, sh));
      x.fill();
      const up = Math.sin(th);
      if (up > 0.6 && S.splash > 0.02) {
        x.fillStyle = col(S.foam, clamp((S.splash * 0.7 * (up - 0.6)) / 0.4));
        x.fill();
      }
    }
    x.fillStyle = col(S.wood);
    x.fill(WHEEL.rimF, "evenodd");
    x.strokeStyle = col(mix(S.wood, [255, 255, 255], 0.25), 0.6);
    x.lineWidth = 0.012;
    x.stroke(WHEEL.rimF);
    x.lineWidth = 0.038;
    x.strokeStyle = col(S.wood);
    for (let i = 0; i < 10; i++) {
      const th = wAng + (i * Math.PI) / 5;
      const p0 = wheelPt(th, 0.06, -1);
      const p1 = wheelPt(th, WR * 0.85, -1);
      x.beginPath();
      x.moveTo(p0[0], p0[1]);
      x.lineTo(p1[0], p1[1]);
      x.stroke();
    }
    const hub = wheelPt(0, 0, -1);
    x.fillStyle = col(S.iron);
    x.beginPath();
    x.arc(hub[0], hub[1], 0.08, 0, 7);
    x.fill();
    x.strokeStyle = col(S.woodD);
    x.lineWidth = 0.06;
    x.beginPath();
    x.moveTo(hub[0], hub[1]);
    x.lineTo(WC[0] - RD[0] * K, WC[1] - RD[1] * K);
    x.stroke();
    x.restore();
    // Foam line where the wheel cuts the water.
    x.strokeStyle = col(S.foam, 0.5 + 0.3 * S.splash);
    x.lineWidth = 0.03;
    const wh = Math.sqrt(Math.max(0, WR * WR - 0.19 * 0.19)) * 1.05;
    x.beginPath();
    x.moveTo(WL[0] + LD[0] * wh, WL[1] + LD[1] * wh);
    x.lineTo(WL[0] - LD[0] * wh, WL[1] - LD[1] * wh);
    x.stroke();
  }

  function drawFall(S: Look) {
    let g: CanvasGradient;
    const hl = 0.1 + 0.03 * S.loud + 0.07 * S.floodE + 0.04 * S.fallBoost;
    const t0 = P(st.LIPA + 0.04, st.LIPB - hl, st.LIPZ);
    const t1 = P(st.LIPA + 0.04, st.LIPB + hl, st.LIPZ);
    const yb = IMPACT[1];
    g = x.createLinearGradient(0, t1[1], 0, yb);
    g.addColorStop(0, col(mix(S.wCol, S.foam, 0.35), 0.95));
    g.addColorStop(0.6, col(mix(S.wCol, S.foam, 0.2), 0.82));
    g.addColorStop(1, col(S.foam, 0.92));
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(t0[0], t0[1]);
    x.lineTo(t1[0], t1[1]);
    x.lineTo(t1[0] - 0.02, yb);
    x.lineTo(t0[0] + 0.02, yb);
    x.closePath();
    x.fill();
    if (S.L < 0.98) {
      x.globalCompositeOperation = "lighter";
      x.strokeStyle = col(S.wBase, (0.05 + 0.16 * S.loud + 0.1 * S.floodE) * (1 - S.L));
      x.lineWidth = 0.34 + 0.5 * hl;
      x.beginPath();
      x.moveTo(0, t1[1] + 0.2);
      x.lineTo(0, yb - 0.1);
      x.stroke();
      x.globalCompositeOperation = "source-over";
    }
    x.strokeStyle = col(S.foam, 0.55);
    x.lineWidth = 0.018;
    x.lineCap = "round";
    for (let i = 0; i < 5; i++) {
      const u = (i + 0.5) / 5;
      const sx = t0[0] + (t1[0] - t0[0]) * u;
      x.setLineDash([0.16 + 0.06 * ((i * 2) % 5), 0.3 + 0.1 * ((i * 3) % 5)]);
      x.lineDashOffset = -(S.fallPh * (0.9 + 0.07 * i) + i * 0.41);
      x.beginPath();
      x.moveTo(sx, t0[1] + (t1[1] - t0[1]) * u);
      x.lineTo(sx, yb);
      x.stroke();
    }
    x.setLineDash([]);
    // Paper boats going over.
    for (const fl of sim.floats) if (fl.fall >= 0) drawFloat(fl, S);
    let mr = 0.4 + 0.3 * S.floodE;
    g = x.createRadialGradient(IMPACT[0], IMPACT[1], 0, IMPACT[0], IMPACT[1], mr);
    g.addColorStop(0, col(S.foam, 0.26 + 0.14 * S.loud + 0.2 * S.floodE));
    g.addColorStop(1, col(S.foam, 0));
    x.fillStyle = g;
    x.beginPath();
    x.arc(IMPACT[0], IMPACT[1], mr, 0, 7);
    x.fill();
    if (S.splash > 0.01) {
      const k = clamp(S.beatAge / 0.3);
      mr = 0.16 + 0.2 * S.splashPeak;
      g = x.createRadialGradient(IMPACT[0], IMPACT[1], 0, IMPACT[0], IMPACT[1], mr);
      g.addColorStop(0, col([255, 255, 255], clamp(S.splash * 0.95)));
      g.addColorStop(1, col(S.foam, 0));
      x.fillStyle = g;
      x.beginPath();
      x.arc(IMPACT[0], IMPACT[1], mr, 0, 7);
      x.fill();
      x.strokeStyle = col([255, 255, 255], clamp(S.splash * 0.9));
      x.lineWidth = 0.028;
      x.beginPath();
      x.ellipse(IMPACT[0], IMPACT[1] + 0.03, 0.12 + 0.45 * k * S.splashPeak, 0.05 + 0.2 * k * S.splashPeak, 0, Math.PI, 2 * Math.PI);
      x.stroke();
    }
  }

  /** The whole structure, its lights, spray and sparkles. */
  function drawHero(S: Look) {
    drawReflection(S);
    drawTower(st.TRS, S, 0.05);
    drawTower(st.TLS, S, 0.0);
    if (S.terrace) drawGarden(S);
    for (let k = 0; k < NS; k++) {
      const last = k === NS - 1;
      const a = LEGS[2 * k + 1];
      const b = last ? null : LEGS[2 * k + 2];
      const an = last ? null : LEGS[2 * k + 3];
      if (k === 0) drawSpan(a, false, S);
      if (b) drawSpan(b, false, S);
      drawSpan(a, true, S);
      drawLeg(a, S, 0.06);
      if (k === 0) drawFront(S);
      drawStorey(TL[k], S, 0.02, 2 * k);
      if (b && an) {
        drawSpan(an, false, S);
        drawSpan(b, true, S);
        drawLeg(b, S, 0.06);
      }
      drawStorey(TR[k], S, 0.04, 2 * k + 1);
    }
    drawCrown(st.TL_C, S, 0.02);
    drawCrown(st.TR_C, S, 0.04);
    drawStar(st.STAR.a, st.STAR.b, st.STAR.h, st.STAR.r, S.polyAng, S);

    // Wheel in the head of the first leg, between its two bearings.
    drawBox(WHEEL.bear[0], S.sTop, S.sL, S.sR, S.fogC, 0);
    if (S.beatAge < 0.6 && S.splashPeak > 0) {
      x.save();
      x.clip(LEGS[0].A.water);
      const k = S.beatAge / 0.6;
      const rr = 0.15 + 0.6 * k;
      x.strokeStyle = col(S.foam, (1 - k) * 0.55 * S.splashPeak);
      x.lineWidth = 0.026;
      x.beginPath();
      for (let i = 0; i <= 32; i++) {
        const q = P(rr * Math.cos((i * Math.PI) / 16), rr * Math.sin((i * Math.PI) / 16), 0.0);
        if (i) x.lineTo(q[0], q[1]);
        else x.moveTo(q[0], q[1]);
      }
      x.stroke();
      x.restore();
    }
    drawWheel(S);
    drawBox(WHEEL.bear[1], S.sTop, S.sL, S.sR, S.fogC, 0);

    drawQuay(S);
    for (const rk of st.ROCKS) {
      x.fillStyle = col(mix(S.sR, S.sIn, 0.3));
      x.fill(rk.body);
      x.fillStyle = col(mix(S.sL, S.sR, 0.35));
      x.fill(rk.top);
      x.fillStyle = S.mossC;
      x.save();
      x.clip(rk.top);
      x.globalAlpha = 0.6;
      x.fill(rk.top);
      x.restore();
    }
    x.strokeStyle = col(S.foam, 0.3);
    x.lineWidth = 0.02;
    x.lineJoin = "round";
    x.stroke(st.REFL[S.terrace ? 1 : 0].line);

    drawFall(S);
    for (const l of st.LANT) drawLantern(l, S);
    x.globalCompositeOperation = S.L > 0.5 ? "source-over" : "lighter";
    for (const l of st.LANT) {
      lanternGlow(l.p, l.flare, S);
      lanternStreak(l, S);
    }
    if (S.terrace) {
      lanternGlow(st.TER_LANT.p, st.TER_LANT.flare, S);
      lanternStreak(st.TER_LANT, S);
    }
    lanternGlow(QUAY.boat.lamp, 0.3 + 0.5 * S.bassE, S);
    for (const w of st.windows) {
      if (w.glow < 0.05 || S.L > 0.6) continue;
      const r = 0.28 * w.glow;
      const gg = x.createRadialGradient(w.c[0], w.c[1], 0, w.c[0], w.c[1], r);
      gg.addColorStop(0, col(S.warm, 0.35 * w.glow));
      gg.addColorStop(1, col(S.warm, 0));
      x.fillStyle = gg;
      x.beginPath();
      x.arc(w.c[0], w.c[1], r, 0, 7);
      x.fill();
    }
    x.globalCompositeOperation = "source-over";

    // Droplets and sparkles.
    x.fillStyle = col(S.foam, 0.9);
    for (const d of sim.drops) {
      x.globalAlpha = clamp((d.life / d.max) * 1.6);
      x.beginPath();
      x.arc(d.x, d.y, d.r, 0, 7);
      x.fill();
    }
    x.strokeStyle = col([255, 255, 255], 1);
    x.lineWidth = 0.014;
    x.lineCap = "round";
    for (const p of sim.sparks) {
      const k = p.life / p.max;
      const r = p.r * Math.sin(k * Math.PI);
      x.globalAlpha = clamp(k * 1.5);
      x.beginPath();
      x.moveTo(p.x - r, p.y);
      x.lineTo(p.x + r, p.y);
      x.moveTo(p.x, p.y - r);
      x.lineTo(p.x, p.y + r);
      x.stroke();
    }
    x.globalAlpha = 1;
  }

  return { drawHero };
}
