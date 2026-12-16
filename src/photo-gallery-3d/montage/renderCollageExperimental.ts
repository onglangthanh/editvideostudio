import { resolvePhotoFraming } from '../framingMath';
import {
  clamp,
  clamp01,
  easeInOutCubic,
  easeOutBack,
  easeOutCubic,
  easeOutExpo,
  lerp,
  MontagePlaybackEval,
  MontageTimelinePlan,
  resolveSafeMediaRect,
} from '../montageTimeline';
import {
  drawPhotoInBox,
  drawWashiTape,
  MontageRenderCtx,
  seededRand,
  traceRoundedRect,
  traceTornPaperPath,
} from './montagePrimitives';

export function renderCollageAndExperimental(
  rc: MontageRenderCtx,
  plan: MontageTimelinePlan,
  ev: MontagePlaybackEval
): boolean {
  const { ctx, w, h, blueprint, config, timeSec } = rc;
  const accent = config.lightColor || blueprint.backgroundConfig.accentColor;
  const ink = blueprint.backgroundConfig.inkColor;
  const scenes = plan.scenes;
  const n = scenes.length;
  const active = ev.activeScene;
  const next = ev.nextScene;
  const prev = ev.prevScene;
  const idx = active.sceneIndex;
  const camAmp = clamp(config.cameraMotionLevel ?? 1, 0.2, 1.8);

  switch (blueprint.composition) {
    // -----------------------------------------------------------------------
    // 21. PAPER COLLAGE — Deckled torn-paper serrated edges + kraft backing
    // -----------------------------------------------------------------------
    case 'paper_collage': {
      const enter = easeOutBack(clamp01(ev.enterT * 1.2));

      // Background torn kraft paper card slightly rotated
      ctx.save();
      ctx.translate(w * 0.48, h * 0.52);
      ctx.rotate(-0.04);
      ctx.fillStyle = '#D6C7B2';
      traceTornPaperPath(ctx, -w * 0.34, -h * 0.36, w * 0.68, h * 0.72, idx + 7, 10);
      ctx.fill();
      ctx.restore();

      // Secondary torn photo peeking underneath
      drawPhotoInBox(rc, prev.photo.id, w * 0.08, h * 0.14, w * 0.42, h * 0.56, {
        clipMode: 'torn',
        clipSeed: idx + 11,
        rotationRad: -0.055,
        shadowBlur: 22,
        shadowOffsetY: 10,
        alpha: 0.78,
      });

      // Primary torn-paper foreground cutout dropping in
      const fgW = w * 0.58;
      const fgH = h * 0.68;
      const fgX = w * 0.27 + (1 - enter) * w * 0.12;
      const fgY = h * 0.15;
      drawPhotoInBox(rc, active.photo.id, fgX, fgY, fgW, fgH, {
        clipMode: 'torn',
        clipSeed: idx + 31,
        rotationRad: ((idx % 2 === 0 ? 1 : -1) * 2.2 * Math.PI) / 180,
        shadowBlur: 34,
        shadowOffsetY: 14,
        zoom: 1.03 + ev.holdT * 0.04,
      });

      // Kraft paper corner scrap tag
      drawWashiTape(ctx, fgX + fgW * 0.12, fgY + 6, w * 0.11, h * 0.042, -0.35);
      return true;
    }

    // -----------------------------------------------------------------------
    // 22. CUTOUT MOTION — Pop-art shapes (arch/pill/octagon) + solid backing badges
    // -----------------------------------------------------------------------
    case 'cutout_motion': {
      const pop = easeOutBack(clamp01(ev.enterT * 1.35));
      const shapeA = idx % 5;
      const shapeB = (idx + 2) % 5;

      // Solid accent graphic backdrop silhouette behind main cutout
      ctx.save();
      ctx.fillStyle = accent;
      traceRoundedRect(ctx, w * 0.2, h * 0.14, w * 0.46, h * 0.72, 32);
      ctx.fill();
      ctx.restore();

      // Secondary sticker cutout on right
      drawPhotoInBox(
        rc,
        next.photo.id,
        w * 0.62,
        h * 0.26 + Math.sin(timeSec * 2.2) * h * 0.015,
        w * 0.28,
        h * 0.48,
        {
          clipMode: 'cutout',
          cutoutShape: shapeB,
          alpha: 0.88,
          shadowBlur: 24,
          borderColor: '#FAF7F0',
          borderWidth: 5,
        }
      );

      // Main popping cutout with thick sticker border
      const mw = w * 0.46 * lerp(0.75, 1, pop);
      const mh = h * 0.72 * lerp(0.75, 1, pop);
      drawPhotoInBox(
        rc,
        active.photo.id,
        w * 0.16 + (w * 0.46 - mw) * 0.5,
        h * 0.12 + (h * 0.72 - mh) * 0.5,
        mw,
        mh,
        {
          clipMode: 'cutout',
          cutoutShape: shapeA,
          rotationRad: (1 - pop) * -0.12,
          shadowBlur: 32,
          shadowOffsetY: 14,
          borderColor: '#FAF7F0',
          borderWidth: 7,
          zoom: 1.05,
        }
      );
      return true;
    }

    // -----------------------------------------------------------------------
    // 23. GEOMETRIC ASSEMBLY — Sliced triangular shards flying in to form sharp photo
    // -----------------------------------------------------------------------
    case 'geometric_assembly': {
      const m = Math.min(w, h) * 0.07;
      const boxW = w - m * 2;
      const boxH = h - m * 2;
      const boxX = m;
      const boxY = m;

      // Subtle previous frame fading underneath during assembly
      const assembleT = easeOutExpo(clamp01(ev.sceneLocalT / 0.42));
      if (assembleT < 0.98) {
        drawPhotoInBox(rc, prev.photo.id, boxX, boxY, boxW, boxH, {
          alpha: (1 - assembleT) * 0.45,
          desaturateAmount: 0.5,
        });
      }

      const entry = rc.media.getDrawableSource(active.photo.id);
      if (entry.source) {
        const rect = resolveSafeMediaRect(
          entry.width,
          entry.height,
          boxX,
          boxY,
          boxW,
          boxH,
          config.fitMode ?? 'crop',
          1.02 + ev.holdT * 0.05 * camAmp,
          0,
          0,
          resolvePhotoFraming(active.photo, config.photoFramings, config.activeTemplateId)
        );

        const cols = 4;
        const rows = 2;
        const cw = boxW / cols;
        const ch = boxH / rows;

        for (let r = 0; r < rows; r += 1) {
          for (let c = 0; c < cols; c += 1) {
            const x0 = boxX + c * cw;
            const y0 = boxY + r * ch;
            const x1 = x0 + cw;
            const y1 = y0 + ch;

            // Two interlocking triangles per grid quad
            const tris = [
              [
                [x0, y0],
                [x1, y0],
                [x0, y1],
              ],
              [
                [x1, y0],
                [x1, y1],
                [x0, y1],
              ],
            ];

            for (let tIdx = 0; tIdx < 2; tIdx += 1) {
              const shardId = (r * cols + c) * 2 + tIdx;
              const localProg = clamp01((assembleT - shardId * 0.018) / 0.72);
              const e = easeOutCubic(localProg);
              const scatterX = (seededRand(shardId * 13.7 + idx) - 0.5) * w * 0.42 * (1 - e);
              const scatterY = (seededRand(shardId * 29.1 + idx) - 0.5) * h * 0.42 * (1 - e);
              const rot = (seededRand(shardId * 7.3 + idx) - 0.5) * 0.65 * (1 - e);
              const cx = (tris[tIdx][0][0] + tris[tIdx][1][0] + tris[tIdx][2][0]) / 3;
              const cy = (tris[tIdx][0][1] + tris[tIdx][1][1] + tris[tIdx][2][1]) / 3;

              ctx.save();
              ctx.globalAlpha = clamp01(0.2 + e * 0.8);
              ctx.translate(cx + scatterX, cy + scatterY);
              ctx.rotate(rot);
              ctx.translate(-cx, -cy);

              ctx.beginPath();
              ctx.moveTo(tris[tIdx][0][0], tris[tIdx][0][1]);
              ctx.lineTo(tris[tIdx][1][0], tris[tIdx][1][1]);
              ctx.lineTo(tris[tIdx][2][0], tris[tIdx][2][1]);
              ctx.closePath();
              ctx.clip();

              ctx.drawImage(
                entry.source,
                rect.sx,
                rect.sy,
                rect.sw,
                rect.sh,
                rect.dx,
                rect.dy,
                rect.dw,
                rect.dh
              );

              if (e < 0.99) {
                ctx.strokeStyle = accent;
                ctx.lineWidth = 1.5;
                ctx.stroke();
              }
              ctx.restore();
            }
          }
        }
      }
      return true;
    }

    // -----------------------------------------------------------------------
    // 24. BRUTALIST CHAOS — Heavy borders + hard offset blocks + tilted raw zine
    // -----------------------------------------------------------------------
    case 'brutalist_chaos': {
      const m = Math.min(w, h) * 0.07;
      // Secondary raw block tilted behind
      const tilt1 = ((idx % 2 === 0 ? -1 : 1) * 4.5 * Math.PI) / 180;
      drawPhotoInBox(rc, prev.photo.id, w * 0.52, h * 0.1, w * 0.4, h * 0.5, {
        rotationRad: tilt1,
        borderColor: '#000000',
        borderWidth: 5,
        shadowColor: accent,
        shadowOffsetX: 10,
        shadowOffsetY: 10,
        shadowBlur: 0,
      });

      // Main brutalist frame with hard offset yellow shadow
      const tilt2 = ((idx % 2 === 0 ? 1 : -1) * 1.8 * Math.PI) / 180;
      drawPhotoInBox(rc, active.photo.id, m, h * 0.14, w * 0.62, h * 0.7, {
        rotationRad: tilt2,
        zoom: 1.04,
        borderColor: '#000000',
        borderWidth: 6,
        shadowColor: accent,
        shadowOffsetX: 14,
        shadowOffsetY: 14,
        shadowBlur: 0,
      });

      // Raw industrial stamp banner
      ctx.save();
      ctx.fillStyle = accent;
      ctx.fillRect(m * 1.2, h * 0.06, w * 0.32, Math.max(24, h * 0.055));
      ctx.fillStyle = '#09090B';
      ctx.font = `900 ${Math.max(12, Math.round(h * 0.026))}px monospace`;
      ctx.fillText(`RAW // ARCHIVE #${String(idx + 1).padStart(2, '0')}`, m * 1.35, h * 0.097);
      ctx.restore();
      return true;
    }

    // -----------------------------------------------------------------------
    // 25. SCRAPBOOK MOTION — Polaroid instant frames pinned with washi tape
    // -----------------------------------------------------------------------
    case 'scrapbook_motion': {
      const enter = easeOutBack(clamp01(ev.enterT * 1.2));
      const pW = Math.min(w * 0.44, h * 0.62);
      const pH = pW * 1.15;

      // Left / background Polaroid memory
      const prevAngle = -0.11;
      const p1X = w * 0.11;
      const p1Y = h * 0.16;
      ctx.save();
      ctx.translate(p1X + pW * 0.5, p1Y + pH * 0.5);
      ctx.rotate(prevAngle);
      ctx.shadowColor = 'rgba(0,0,0,0.48)';
      ctx.shadowBlur = 22;
      ctx.fillStyle = '#F7F3EA';
      ctx.fillRect(-pW * 0.5, -pH * 0.5, pW, pH);
      ctx.restore();

      drawPhotoInBox(
        rc,
        prev.photo.id,
        p1X + pW * 0.07,
        p1Y + pW * 0.07,
        pW * 0.86,
        pW * 0.82,
        { rotationRad: prevAngle, zoom: 1.02 }
      );
      drawWashiTape(ctx, p1X + pW * 0.5, p1Y + 4, pW * 0.28, 18, prevAngle + 0.06);

      // Foreground featured Polaroid dropping onto page
      const curAngle = ((idx % 2 === 0 ? 1 : -1) * 3.5 * Math.PI) / 180;
      const p2W = pW * 1.08;
      const p2H = p2W * 1.15;
      const p2X = w * 0.44 + (1 - enter) * w * 0.1;
      const p2Y = h * 0.12 - (1 - enter) * h * 0.06;

      ctx.save();
      ctx.translate(p2X + p2W * 0.5, p2Y + p2H * 0.5);
      ctx.rotate(curAngle);
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 32;
      ctx.shadowOffsetY = 12;
      ctx.fillStyle = '#FAF6EE';
      ctx.fillRect(-p2W * 0.5, -p2H * 0.5, p2W, p2H);
      ctx.fillStyle = '#44403C';
      ctx.font = `italic 600 ${Math.max(11, Math.round(h * 0.024))}px "Lora", serif`;
      ctx.textAlign = 'center';
      ctx.fillText(`Memory #${String(idx + 1).padStart(2, '0')}`, 0, p2H * 0.43);
      ctx.restore();

      drawPhotoInBox(
        rc,
        active.photo.id,
        p2X + p2W * 0.07,
        p2Y + p2W * 0.07,
        p2W * 0.86,
        p2W * 0.82,
        { rotationRad: curAngle, zoom: 1.02 + ev.holdT * 0.04 }
      );
      drawWashiTape(
        ctx,
        p2X + p2W * 0.25,
        p2Y + 8,
        p2W * 0.26,
        20,
        curAngle - 0.3,
        'rgba(212,163,89,0.68)'
      );
      return true;
    }

    // -----------------------------------------------------------------------
    // 26. GLITCH SEQUENCE — RGB split + digital slice displacement bursts
    // -----------------------------------------------------------------------
    case 'glitch_sequence': {
      const m = Math.min(w, h) * 0.05;
      const boxW = w - m * 2;
      const boxH = h - m * 2;

      const glitchWindow =
        ev.sceneLocalT < 0.26
          ? 1 - ev.sceneLocalT / 0.26
          : ev.exitT > 0.2
          ? ev.exitT
          : 0;

      // Render crisp photo into offscreen tempCanvasA
      const tCanvas = rc.tempCanvasA;
      if (tCanvas.width !== w || tCanvas.height !== h) {
        tCanvas.width = w;
        tCanvas.height = h;
      }
      const tCtx = tCanvas.getContext('2d');
      if (tCtx) {
        tCtx.clearRect(0, 0, w, h);
        const origCtx = rc.ctx;
        rc.ctx = tCtx;
        drawPhotoInBox(rc, active.photo.id, m, m, boxW, boxH, {
          zoom: 1.03 + ev.holdT * 0.05,
        });
        rc.ctx = origCtx;

        if (glitchWindow > 0.04) {
          // Chromatic RGB split horizontal offset
          const shift = Math.round(w * 0.025 * glitchWindow * (config.effectIntensity ?? 1));
          ctx.save();
          ctx.globalCompositeOperation = 'screen';
          ctx.globalAlpha = 0.65 * glitchWindow;
          ctx.drawImage(tCanvas, -shift, 0);
          ctx.drawImage(tCanvas, shift, 0);
          ctx.restore();

          // Horizontal displaced scanline slices
          const slices = 12;
          const sliceH = h / slices;
          for (let s = 0; s < slices; s += 1) {
            const dx =
              (seededRand(s * 17.3 + Math.floor(timeSec * 24)) - 0.5) *
              w *
              0.12 *
              glitchWindow;
            ctx.drawImage(
              tCanvas,
              0,
              s * sliceH,
              w,
              sliceH,
              dx,
              s * sliceH,
              w,
              sliceH
            );
          }
        } else {
          ctx.drawImage(tCanvas, 0, 0);
        }
      }

      // Glitch signal HUD border
      ctx.save();
      ctx.strokeStyle = glitchWindow > 0.05 ? '#22D3EE' : `${accent}66`;
      ctx.lineWidth = 2;
      ctx.strokeRect(m, m, boxW, boxH);
      ctx.restore();
      return true;
    }

    // -----------------------------------------------------------------------
    // 27. DOUBLE EXPOSURE — Genuine optical screen & luminance double-exposure blend
    // -----------------------------------------------------------------------
    case 'double_exposure': {
      const m = Math.min(w, h) * 0.06;
      const boxW = w - m * 2;
      const boxH = h - m * 2;

      // Primary base exposure
      drawPhotoInBox(rc, active.photo.id, m, m, boxW, boxH, {
        alpha: 0.94,
        zoom: 1.02 + ev.sceneLocalT * 0.08 * camAmp,
        radiusPx: 10,
      });

      // Secondary overlapping double-exposure layer composited via 'screen' + feathered drift
      const blendStrength = 0.42 + 0.35 * Math.sin(clamp01(ev.sceneLocalT) * Math.PI);
      const tCanvas = rc.tempCanvasB;
      if (tCanvas.width !== w || tCanvas.height !== h) {
        tCanvas.width = w;
        tCanvas.height = h;
      }
      const bCtx = tCanvas.getContext('2d');
      if (bCtx) {
        bCtx.clearRect(0, 0, w, h);
        const origCtx = rc.ctx;
        rc.ctx = bCtx;
        drawPhotoInBox(rc, next.photo.id, m, m, boxW, boxH, {
          zoom: 1.12 - ev.sceneLocalT * 0.06,
          panX: (ev.sceneLocalT - 0.5) * 0.18,
          desaturateAmount: 0.35,
          radiusPx: 10,
        });
        rc.ctx = origCtx;

        // Soft radial mask feathering the second exposure into highlights
        bCtx.save();
        bCtx.globalCompositeOperation = 'destination-in';
        const mask = bCtx.createRadialGradient(
          w * 0.5,
          h * 0.48,
          Math.min(w, h) * 0.08,
          w * 0.5,
          h * 0.5,
          Math.max(w, h) * 0.55
        );
        mask.addColorStop(0, 'rgba(255,255,255,1)');
        mask.addColorStop(1, 'rgba(255,255,255,0.18)');
        bCtx.fillStyle = mask;
        bCtx.fillRect(0, 0, w, h);
        bCtx.restore();

        ctx.save();
        ctx.globalCompositeOperation = 'screen';
        ctx.globalAlpha = clamp01(blendStrength * (config.effectIntensity ?? 1));
        ctx.drawImage(tCanvas, 0, 0);
        ctx.restore();
      }
      return true;
    }

    // -----------------------------------------------------------------------
    // 28. LIQUID MORPH — Sinusoidal fluid wave-strip distortion morph
    // -----------------------------------------------------------------------
    case 'liquid_morph': {
      const m = Math.min(w, h) * 0.055;
      const boxW = w - m * 2;
      const boxH = h - m * 2;
      const transWave = Math.max(
        ev.sceneLocalT < 0.3 ? 1 - ev.sceneLocalT / 0.3 : 0,
        ev.exitT
      );

      const tCanvas = rc.tempCanvasA;
      if (tCanvas.width !== w || tCanvas.height !== h) {
        tCanvas.width = w;
        tCanvas.height = h;
      }
      const tCtx = tCanvas.getContext('2d');
      if (tCtx) {
        tCtx.clearRect(0, 0, w, h);
        const origCtx = rc.ctx;
        rc.ctx = tCtx;
        drawPhotoInBox(rc, active.photo.id, m, m, boxW, boxH, {
          zoom: 1.04 + ev.holdT * 0.05,
          radiusPx: 14,
        });
        rc.ctx = origCtx;

        if (transWave > 0.02) {
          // Cross-fade underlying next photo + horizontal liquid sine ripples
          drawPhotoInBox(rc, next.photo.id, m, m, boxW, boxH, {
            alpha: transWave * 0.55,
            radiusPx: 14,
          });
          const strips = 48;
          const stripH = h / strips;
          const amp = w * 0.045 * transWave * (config.effectIntensity ?? 1);
          for (let s = 0; s < strips; s += 1) {
            const wave = Math.sin(s * 0.28 + timeSec * 8.5) * amp;
            ctx.save();
            ctx.globalAlpha = clamp01(1 - transWave * 0.35);
            ctx.drawImage(
              tCanvas,
              0,
              s * stripH,
              w,
              stripH + 1,
              wave,
              s * stripH,
              w,
              stripH + 1
            );
            ctx.restore();
          }
        } else {
          ctx.drawImage(tCanvas, 0, 0);
        }
      }
      return true;
    }

    // -----------------------------------------------------------------------
    // 29. FRAGMENTED REALITY — Multi-facet crystal prism refraction panels
    // -----------------------------------------------------------------------
    case 'fragmented_reality': {
      const m = Math.min(w, h) * 0.06;
      const boxW = w - m * 2;
      const boxH = h - m * 2;

      // Ambient refracted outer wings (zoomed + rotated prism reflection slices)
      const shift = Math.sin(timeSec * 1.1) * 0.14 * camAmp;
      drawPhotoInBox(rc, active.photo.id, 0, 0, w * 0.36, h, {
        alpha: 0.45,
        zoom: 1.28,
        panX: -0.25 + shift,
        borderColor: `${accent}44`,
        borderWidth: 1,
      });
      drawPhotoInBox(rc, active.photo.id, w * 0.64, 0, w * 0.36, h, {
        alpha: 0.45,
        zoom: 1.28,
        panX: 0.25 - shift,
        borderColor: `${accent}44`,
        borderWidth: 1,
      });

      // Center diamond / octagonal crystal facet carrying the crisp primary image
      ctx.save();
      const cw = boxW * 0.72;
      const ch = boxH * 0.86;
      const cx = (w - cw) * 0.5;
      const cy = (h - ch) * 0.5;
      const bevel = Math.min(cw, ch) * 0.18;
      ctx.beginPath();
      ctx.moveTo(cx + bevel, cy);
      ctx.lineTo(cx + cw - bevel, cy);
      ctx.lineTo(cx + cw, cy + bevel);
      ctx.lineTo(cx + cw, cy + ch - bevel);
      ctx.lineTo(cx + cw - bevel, cy + ch);
      ctx.lineTo(cx + bevel, cy + ch);
      ctx.lineTo(cx, cy + ch - bevel);
      ctx.lineTo(cx, cy + bevel);
      ctx.closePath();
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = 32;
      ctx.fillStyle = '#090A10';
      ctx.fill();
      ctx.clip();

      const entry = rc.media.getDrawableSource(active.photo.id);
      if (entry.source) {
        const rect = resolveSafeMediaRect(
          entry.width,
          entry.height,
          cx,
          cy,
          cw,
          ch,
          config.fitMode ?? 'crop',
          1.03 + ev.holdT * 0.06,
          0,
          0,
          resolvePhotoFraming(active.photo, config.photoFramings, config.activeTemplateId)
        );
        ctx.drawImage(
          entry.source,
          rect.sx,
          rect.sy,
          rect.sw,
          rect.sh,
          rect.dx,
          rect.dy,
          rect.dw,
          rect.dh
        );
      }
      ctx.restore();

      // Specular prism edge highlight
      ctx.save();
      ctx.strokeStyle = `${accent}CC`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(cx + bevel, cy);
      ctx.lineTo(cx + cw - bevel, cy);
      ctx.lineTo(cx + cw, cy + bevel);
      ctx.lineTo(cx + cw, cy + ch - bevel);
      ctx.lineTo(cx + cw - bevel, cy + ch);
      ctx.lineTo(cx + bevel, cy + ch);
      ctx.lineTo(cx, cy + ch - bevel);
      ctx.lineTo(cx, cy + bevel);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
      return true;
    }

    // -----------------------------------------------------------------------
    // 30. DREAM SEQUENCE — Ghostly floating echo trails + ethereal mist glow
    // -----------------------------------------------------------------------
    case 'dream_sequence': {
      const enter = easeInOutCubic(ev.enterT);
      const floatY = Math.sin(timeSec * 0.9) * h * 0.02 * camAmp;

      // Ethereal afterimage echo of previous photo floating lazily behind
      drawPhotoInBox(
        rc,
        prev.photo.id,
        w * 0.08 + Math.cos(timeSec * 0.5) * w * 0.03,
        h * 0.14 - floatY,
        w * 0.56,
        h * 0.66,
        {
          alpha: 0.22 * (1 - ev.holdT * 0.4),
          zoom: 1.08,
          radiusPx: Math.min(w, h) * 0.04,
        }
      );

      // Echo of upcoming photo softly emerging
      drawPhotoInBox(
        rc,
        next.photo.id,
        w * 0.36 - Math.cos(timeSec * 0.5) * w * 0.03,
        h * 0.2 + floatY,
        w * 0.56,
        h * 0.66,
        {
          alpha: 0.18 + ev.exitT * 0.35,
          zoom: 1.06,
          radiusPx: Math.min(w, h) * 0.04,
        }
      );

      // Luminous soft-halo primary dream frame
      const fw = w * 0.66;
      const fh = h * 0.72;
      const fx = (w - fw) * 0.5;
      const fy = (h - fh) * 0.5 + floatY;
      drawPhotoInBox(rc, active.photo.id, fx, fy, fw, fh, {
        alpha: lerp(0.45, 0.98, enter),
        zoom: 1.01 + ev.sceneLocalT * 0.05 * camAmp,
        radiusPx: Math.min(w, h) * 0.035,
        shadowBlur: 44,
        shadowColor: `${accent}44`,
        borderColor: 'rgba(255,255,255,0.22)',
        borderWidth: 1.2,
      });

      // Soft dreamy mist gradient overlay
      const mist = ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        Math.min(w, h) * 0.25,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.7
      );
      mist.addColorStop(0, 'rgba(255,255,255,0)');
      mist.addColorStop(1, 'rgba(243,208,138,0.12)');
      ctx.fillStyle = mist;
      ctx.fillRect(0, 0, w, h);
      return true;
    }

    default:
      return false;
  }
}
