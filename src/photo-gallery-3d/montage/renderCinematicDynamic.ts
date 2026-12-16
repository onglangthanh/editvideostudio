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
} from '../montageTimeline';
import {
  drawPhotoInBox,
  MontageRenderCtx,
  seededRand,
  traceRoundedRect,
} from './montagePrimitives';

export function renderCinematicAndDynamic(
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
    // 01. CINEMATIC FLOW — Flowing parallax ribbon + foreground silk float
    // -----------------------------------------------------------------------
    case 'cinematic_flow': {
      const isTransparentBg = config.backgroundMode === 'transparent';
      // Soft blurred ambient plate of active photo (skip when background is transparent)
      if (!isTransparentBg) {
        const activeEntry = rc.media.getDrawableSource(active.photo.id);
        if (activeEntry.blurred) {
          ctx.save();
          ctx.globalAlpha = 0.28;
          ctx.drawImage(activeEntry.blurred, -w * 0.05, -h * 0.05, w * 1.1, h * 1.1);
          ctx.restore();
        }
      }

      // Flowing background ribbon of adjacent photos drifting horizontally
      const isWide = w / Math.max(1, h) >= 2.0;
      const ribbonY = h * (isWide ? 0.1 : 0.14);
      const ribbonH = h * (isWide ? 0.8 : 0.72);
      const cardW = w * (isWide ? 0.28 : 0.44);
      for (let k = -2; k <= 2; k += 1) {
        const pIdx = (idx + k + n) % n;
        const p = scenes[pIdx].photo;
        const offsetSlot = k - ev.sceneLocalT * 0.85;
        const x = w * 0.5 - cardW * 0.5 + offsetSlot * (cardW + w * 0.06);
        const distCenter = Math.abs(offsetSlot);
        if (distCenter > 1.8) continue;
        const alpha = clamp01(1 - distCenter * 0.58) * (k === 0 ? 1 : 0.42);
        const scale = 1 - distCenter * 0.14;
        const cw = cardW * scale;
        const ch = ribbonH * scale;
        const cx = x + (cardW - cw) * 0.5;
        const cy = ribbonY + (ribbonH - ch) * 0.5 + Math.sin(timeSec * 0.8 + k) * h * 0.015;
        drawPhotoInBox(rc, p.id, cx, cy, cw, ch, {
          zoom: 1.04 + ev.holdT * 0.06 * camAmp,
          panX: (offsetSlot * 0.18) * camAmp,
          alpha,
          radiusPx: Math.min(w, h) * 0.016,
          shadowBlur: k === 0 ? 32 : 14,
          shadowOffsetY: 12,
          borderColor: k === 0 ? `${accent}88` : 'rgba(255,255,255,0.12)',
          borderWidth: k === 0 ? 2 : 1,
        });
      }

      // Subtle glowing silk arc line connecting flow
      ctx.save();
      ctx.strokeStyle = `${accent}44`;
      ctx.lineWidth = Math.max(1.5, w * 0.002);
      ctx.beginPath();
      ctx.moveTo(0, h * 0.89);
      ctx.bezierCurveTo(
        w * 0.3,
        h * (0.85 + Math.sin(timeSec) * 0.03),
        w * 0.7,
        h * (0.93 - Math.cos(timeSec) * 0.03),
        w,
        h * 0.88
      );
      ctx.stroke();
      ctx.restore();
      return true;
    }

    // -----------------------------------------------------------------------
    // 02. DRAMATIC IMPACT — Shutter-slam zoom punch + radial light flash
    // -----------------------------------------------------------------------
    case 'dramatic_impact': {
      const punch = easeOutExpo(clamp01(ev.sceneLocalT / 0.28));
      const scale = lerp(1.36, 1.0, punch) + ev.holdT * 0.05 * camAmp;
      const rot = (1 - punch) * (idx % 2 === 0 ? -0.045 : 0.045) * camAmp;
      const pad = Math.min(w, h) * 0.045;
      const boxW = (w - pad * 2) * (0.92 + 0.08 * punch);
      const boxH = (h - pad * 2) * (0.92 + 0.08 * punch);
      const boxX = (w - boxW) * 0.5;
      const boxY = (h - boxH) * 0.5;

      drawPhotoInBox(rc, active.photo.id, boxX, boxY, boxW, boxH, {
        zoom: clamp(scale, 1, 1.65),
        rotationRad: rot,
        shadowBlur: 36,
        shadowColor: 'rgba(0,0,0,0.8)',
        borderColor: `${accent}AA`,
        borderWidth: 2.5,
      });

      // Dramatic shutter letterbox slam on transition out/in
      const barFrac = 0.075 + (1 - punch) * 0.09 + ev.exitT * 0.1;
      const barH = h * barFrac;
      ctx.fillStyle = '#030305';
      ctx.fillRect(0, 0, w, barH);
      ctx.fillRect(0, h - barH, w, barH);

      // Corner optical targeting reticles
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.lineWidth = Math.max(2, w * 0.0025);
      const tk = Math.min(w, h) * 0.035;
      const m = pad * 0.8;
      // Top-left & Bottom-right brackets
      ctx.beginPath();
      ctx.moveTo(m, barH + m + tk);
      ctx.lineTo(m, barH + m);
      ctx.lineTo(m + tk, barH + m);
      ctx.moveTo(w - m, h - barH - m - tk);
      ctx.lineTo(w - m, h - barH - m);
      ctx.lineTo(w - m - tk, h - barH - m);
      ctx.stroke();
      ctx.restore();

      // Impact optical flash at cut boundary
      const flash = Math.max(0, 1 - ev.sceneLocalT / 0.12) * 0.55;
      if (flash > 0.02) {
        ctx.save();
        ctx.fillStyle = `rgba(255, 244, 214, ${flash.toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
      return true;
    }

    // -----------------------------------------------------------------------
    // 03. LAYERED CINEMA — 3-depth parallax planes (blurred BG + side card + raised hero)
    // -----------------------------------------------------------------------
    case 'layered_cinema': {
      const enter = easeOutCubic(ev.enterT);
      const isTransparentBg = config.backgroundMode === 'transparent';
      const activeEntry = rc.media.getDrawableSource(active.photo.id);

      // Plane 1: Blurred drifting full-bleed background plate
      if (!isTransparentBg && activeEntry.blurred) {
        ctx.save();
        ctx.globalAlpha = 0.42;
        const bgShiftX = (ev.sceneLocalT - 0.5) * -w * 0.04 * camAmp;
        ctx.drawImage(activeEntry.blurred, -w * 0.06 + bgShiftX, -h * 0.06, w * 1.12, h * 1.12);
        ctx.restore();
      }

      // Plane 2: Secondary context photo card offset behind right/left
      const prevW = w * 0.34;
      const prevH = h * 0.56;
      const prevX = w * (idx % 2 === 0 ? 0.06 : 0.6) + (ev.sceneLocalT - 0.5) * w * 0.05 * camAmp;
      const prevY = h * 0.22;
      drawPhotoInBox(rc, prev.photo.id, prevX, prevY, prevW, prevH, {
        alpha: 0.58 * enter,
        zoom: 1.05,
        radiusPx: Math.min(w, h) * 0.015,
        shadowBlur: 24,
        shadowOffsetY: 10,
        borderColor: 'rgba(255,255,255,0.16)',
        borderWidth: 1,
      });

      // Plane 3: Raised focal midground frame moving faster in opposite parallax
      const fgW = w * 0.62;
      const fgH = h * 0.72;
      const slideX = (1 - enter) * (idx % 2 === 0 ? w * 0.14 : -w * 0.14);
      const fgX = w * (idx % 2 === 0 ? 0.3 : 0.08) + slideX - (ev.holdT - 0.5) * w * 0.03 * camAmp;
      const fgY = h * 0.14;
      drawPhotoInBox(rc, active.photo.id, fgX, fgY, fgW, fgH, {
        alpha: lerp(0.4, 1, enter),
        zoom: 1.02 + ev.holdT * 0.08 * camAmp,
        radiusPx: Math.min(w, h) * 0.02,
        shadowBlur: 44,
        shadowOffsetX: 0,
        shadowOffsetY: 18,
        shadowColor: 'rgba(0,0,0,0.78)',
        borderColor: `${accent}88`,
        borderWidth: 2,
      });

      // Foreground floating matte glass accent rail
      ctx.save();
      ctx.fillStyle = `${accent}AA`;
      const barY = h * 0.11;
      ctx.fillRect(fgX + fgW * 0.08, barY, fgW * 0.35 * enter, Math.max(2, h * 0.004));
      ctx.restore();
      return true;
    }

    // -----------------------------------------------------------------------
    // 04. WIDE SCREEN SEQUENCE — 2.39:1 Anamorphic scrolling panoramic strip
    // -----------------------------------------------------------------------
    case 'widescreen_sequence': {
      const isWide = w / Math.max(1, h) >= 2.0;
      const scopeH = isWide ? h * 0.88 : Math.min(h * 0.66, w / 2.35);
      const scopeY = (h - scopeH) * 0.5;
      const barTopH = scopeY;

      // Continuous horizontal rail of panoramic photo panels inside 2.39:1 aperture
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, scopeY, w, scopeH);
      ctx.clip();

      const panelW = w * (isWide ? 0.32 : 0.58);
      const gap = w * 0.022;
      const stepPx = panelW + gap;
      const railPos = (idx + easeInOutCubic(ev.sceneLocalT)) * stepPx;

      for (let k = -2; k <= 4; k += 1) {
        const pIdx = (idx + k + n * 10) % n;
        const worldX = (idx + k) * stepPx - railPos + w * (isWide ? 0.34 : 0.21);
        if (worldX + panelW < -20 || worldX > w + 20) continue;
        const isMain = k === 0;
        drawPhotoInBox(rc, scenes[pIdx].photo.id, worldX, scopeY, panelW, scopeH, {
          zoom: 1.03 + (isMain ? ev.holdT * 0.06 : 0),
          panX: isMain ? (ev.holdT - 0.5) * 0.2 : 0,
          alpha: isMain ? 1 : 0.62,
          borderColor: isMain ? `${accent}CC` : 'rgba(255,255,255,0.18)',
          borderWidth: isMain ? 2 : 1,
        });
      }
      ctx.restore();

      if (config.backgroundMode !== 'transparent') {
        // Top & bottom cinema matte bars + reel metadata
        ctx.fillStyle = '#040406';
        ctx.fillRect(0, 0, w, barTopH);
        ctx.fillRect(0, scopeY + scopeH, w, h - (scopeY + scopeH));
      }

      ctx.save();
      ctx.fillStyle = accent;
      ctx.font = `600 ${Math.max(10, Math.round(h * 0.018))}px monospace`;
      ctx.fillText(
        `ANAMORPHIC 2.39:1 · REEL ${String(idx + 1).padStart(2, '0')}/${String(n).padStart(2, '0')}`,
        w * 0.05,
        Math.max(18, barTopH * 0.58)
      );
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.textAlign = 'right';
      ctx.fillText(
        `TC ${timeSec.toFixed(2)}s`,
        w * 0.95,
        Math.max(18, barTopH * 0.58)
      );
      ctx.restore();
      return true;
    }

    // -----------------------------------------------------------------------
    // 05. CINEMATIC RHYTHM — Triplet beat bursts + sustained hero flare streak
    // -----------------------------------------------------------------------
    case 'cinematic_rhythm': {
      const pulse = ev.beatPulse;
      const isBurst = active.isBurstStep;
      const margin = isBurst ? w * 0.12 : w * 0.055;
      const boxW = w - margin * 2;
      const boxH = h - margin * 2;

      if (isBurst) {
        // Show 3 staggered rhythmic beat-cards stepping diagonally across frame
        const sub = idx % 3;
        const smallW = w * 0.38;
        const smallH = h * 0.58;
        for (let b = 0; b <= sub; b += 1) {
          const pIdx = (idx - sub + b + n) % n;
          const bx = w * 0.1 + b * w * 0.21;
          const by = h * 0.2 + (b === 1 ? -h * 0.05 : h * 0.03);
          const isTop = b === sub;
          drawPhotoInBox(rc, scenes[pIdx].photo.id, bx, by, smallW, smallH, {
            zoom: 1.05 + (isTop ? pulse * 0.12 : 0),
            alpha: isTop ? 1 : 0.45,
            radiusPx: 8,
            shadowBlur: 28,
            borderColor: isTop ? accent : 'rgba(255,255,255,0.2)',
            borderWidth: isTop ? 2.5 : 1,
          });
        }
      } else {
        // Expressive long beat hold with scale breath & horizontal lens flare
        drawPhotoInBox(rc, active.photo.id, margin, margin, boxW, boxH, {
          zoom: 1.03 + pulse * 0.07 + ev.holdT * 0.06 * camAmp,
          radiusPx: 6,
          shadowBlur: 32,
          borderColor: `${accent}88`,
          borderWidth: 1.5,
        });
      }

      // Anamorphic horizontal lens flare streak pulsing on beat
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const flareAlpha = 0.22 + pulse * 0.55;
      const flareY = h * (0.48 + Math.sin(timeSec * 1.4) * 0.05);
      const fg = ctx.createLinearGradient(0, flareY, w, flareY);
      fg.addColorStop(0, 'rgba(0,0,0,0)');
      fg.addColorStop(0.5, `${accent}${Math.round(flareAlpha * 255).toString(16).padStart(2, '0')}`);
      fg.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = fg;
      ctx.fillRect(0, flareY - h * 0.012, w, h * 0.024);
      ctx.restore();
      return true;
    }

    // -----------------------------------------------------------------------
    // 06. SPLIT SCREEN RUSH — Independent 2-way / 3-way / 4-way animated splits
    // -----------------------------------------------------------------------
    case 'split_screen_rush': {
      const t = easeInOutCubic(ev.sceneLocalT);
      const gap = Math.max(4, Math.min(w, h) * 0.008);
      const mode = idx % 3;

      if (mode === 0) {
        // Dynamic sliding vertical 2-split (ratio shifts 65/35 -> 40/60)
        const ratio = lerp(0.64, 0.38, t);
        const leftW = w * ratio - gap * 1.5;
        const rightW = w - leftW - gap * 3;
        const slideOffset = (1 - easeOutExpo(ev.enterT)) * h * 0.14;
        drawPhotoInBox(rc, active.photo.id, gap, gap - slideOffset, leftW, h - gap * 2, {
          zoom: 1.06,
          panX: -0.15,
          borderColor: `${accent}99`,
          borderWidth: 2,
        });
        drawPhotoInBox(
          rc,
          next.photo.id,
          leftW + gap * 2,
          gap + slideOffset,
          rightW,
          h - gap * 2,
          { zoom: 1.08, panX: 0.15 }
        );
      } else if (mode === 1) {
        // 3-panel asymmetric rush (1 tall left + 2 stacked right)
        const leftW = w * lerp(0.45, 0.56, t) - gap * 1.5;
        const rightW = w - leftW - gap * 3;
        const halfH = (h - gap * 3) * 0.5;
        drawPhotoInBox(rc, active.photo.id, gap, gap, leftW, h - gap * 2, {
          zoom: 1.05 + t * 0.08,
          borderColor: `${accent}AA`,
          borderWidth: 2,
        });
        drawPhotoInBox(
          rc,
          next.photo.id,
          leftW + gap * 2,
          gap + (1 - easeOutCubic(ev.enterT)) * -h * 0.1,
          rightW,
          halfH,
          { zoom: 1.05 }
        );
        drawPhotoInBox(
          rc,
          scenes[(idx + 2) % n].photo.id,
          leftW + gap * 2,
          halfH + gap * 2 + (1 - easeOutCubic(ev.enterT)) * h * 0.1,
          rightW,
          halfH,
          { zoom: 1.05 }
        );
      } else {
        // 4-quadrant split rush with opposing horizontal slides
        const quadW = (w - gap * 3) * 0.5;
        const quadH = (h - gap * 3) * 0.5;
        const slide = (1 - easeOutBack(clamp01(ev.enterT * 1.3))) * w * 0.12;
        for (let q = 0; q < 4; q += 1) {
          const qCol = q % 2;
          const qRow = Math.floor(q / 2);
          const px = gap + qCol * (quadW + gap) + (qRow === 0 ? -slide : slide);
          const py = gap + qRow * (quadH + gap);
          drawPhotoInBox(rc, scenes[(idx + q) % n].photo.id, px, py, quadW, quadH, {
            zoom: 1.06,
            borderColor: q === 0 ? accent : 'rgba(255,255,255,0.16)',
            borderWidth: q === 0 ? 2.5 : 1,
          });
        }
      }
      return true;
    }

    // -----------------------------------------------------------------------
    // 07. MULTI PANEL FLOW — Counter-directional vertical/horizontal lanes
    // -----------------------------------------------------------------------
    case 'multi_panel_flow': {
      const aspect = w / Math.max(1, h);
      const lanes = aspect >= 2.2 ? 5 : aspect >= 1.0 ? 3 : 2;
      const gap = Math.max(8, Math.min(w, h) * 0.015);
      const laneW = (w - gap * (lanes + 1)) / lanes;
      const cardH = aspect >= 2.2 ? h * 0.72 : h * 0.44;
      const pitch = cardH + gap;

      for (let lane = 0; lane < lanes; lane += 1) {
        const dir = lane % 2 === 0 ? -1 : 1;
        const speedPx = (h * 0.24) * (1 + lane * 0.15) * (config.motionSpeed || 1);
        const scroll = (timeSec * speedPx * dir) % (pitch * n);
        const lx = gap + lane * (laneW + gap);

        for (let j = -2; j <= Math.ceil(h / pitch) + 2; j += 1) {
          const slotIdx = ((j + lane * 3) % n + n) % n;
          let cy = j * pitch + (scroll % pitch);
          if (cy < -cardH - 20) cy += Math.ceil(h / pitch + 4) * pitch;
          if (cy > h + 20) cy -= Math.ceil(h / pitch + 4) * pitch;
          const isFocus = slotIdx === idx;
          drawPhotoInBox(rc, scenes[slotIdx].photo.id, lx, cy, laneW, cardH, {
            zoom: isFocus ? 1.08 : 1.02,
            alpha: isFocus ? 1 : 0.72,
            radiusPx: Math.min(w, h) * 0.018,
            shadowBlur: isFocus ? 26 : 10,
            borderColor: isFocus ? accent : 'rgba(255,255,255,0.14)',
            borderWidth: isFocus ? 2.5 : 1,
          });
        }
      }
      return true;
    }

    // -----------------------------------------------------------------------
    // 08. GRID EXPLOSION — Packed photo wall explodes radially to reveal spotlight
    // -----------------------------------------------------------------------
    case 'grid_explosion': {
      const aspect = w / Math.max(1, h);
      const cols = aspect >= 2.2 ? Math.min(6, Math.max(4, Math.ceil(n / 2))) : w >= h ? (n <= 9 ? 3 : 4) : (n <= 8 ? 2 : 3);
      const rows = aspect >= 2.6 ? 1 : Math.max(2, Math.ceil(Math.min(n, 16) / cols));
      const pad = Math.min(w, h) * 0.03;
      const cellW = (w - pad * (cols + 1)) / cols;
      const cellH = (h - pad * (rows + 1)) / rows;

      // Explosion peaks mid-scene when focal photo bursts forward
      const explodeEnv = Math.sin(clamp01(ev.sceneLocalT) * Math.PI);
      const burst = easeOutExpo(explodeEnv);

      let focalRect = { x: w * 0.15, y: h * 0.15, w: w * 0.7, h: h * 0.7 };
      const totalCells = cols * rows;

      for (let c = 0; c < totalCells; c += 1) {
        const pIdx = c % n;
        const col = c % cols;
        const row = Math.floor(c / cols);
        const bx = pad + col * (cellW + pad);
        const by = pad + row * (cellH + pad);
        const isFocal = pIdx === idx && c < Math.max(n, totalCells);

        if (isFocal && c === idx % totalCells) {
          focalRect = { x: bx, y: by, w: cellW, h: cellH };
          continue;
        }

        const dirX = bx + cellW * 0.5 - w * 0.5;
        const dirY = by + cellH * 0.5 - h * 0.5;
        const len = Math.max(1, Math.hypot(dirX, dirY));
        const push = burst * Math.max(w, h) * 0.28;
        const px = bx + (dirX / len) * push;
        const py = by + (dirY / len) * push;
        const rot = burst * (seededRand(c * 7.3) - 0.5) * 0.25;

        drawPhotoInBox(rc, scenes[pIdx].photo.id, px, py, cellW, cellH, {
          alpha: lerp(0.88, 0.28, burst),
          rotationRad: rot,
          radiusPx: 8,
          borderColor: 'rgba(255,255,255,0.12)',
          borderWidth: 1,
        });
      }

      // Spotlight photo bursts forward from its grid slot to center stage
      const targetW = w * 0.68;
      const targetH = h * 0.72;
      const fx = lerp(focalRect.x, (w - targetW) * 0.5, burst);
      const fy = lerp(focalRect.y, (h - targetH) * 0.5, burst);
      const fw = lerp(focalRect.w, targetW, burst);
      const fh = lerp(focalRect.h, targetH, burst);
      drawPhotoInBox(rc, active.photo.id, fx, fy, fw, fh, {
        zoom: 1.03 + burst * 0.08,
        radiusPx: 12,
        shadowBlur: 40,
        shadowOffsetY: 14,
        borderColor: accent,
        borderWidth: 2.5,
      });
      return true;
    }

    // -----------------------------------------------------------------------
    // 09. KINETIC MOSAIC — Mondrian live-repartitioning cells smoothly morphing
    // -----------------------------------------------------------------------
    case 'kinetic_mosaic': {
      const m = Math.min(w, h) * 0.032;
      const gap = Math.max(6, Math.min(w, h) * 0.012);
      const innerW = w - m * 2;
      const innerH = h - m * 2;
      const phase = easeInOutCubic(ev.sceneLocalT);

      // Smoothly interpolate vertical & horizontal Mondrian split dividers
      const splitXFrac =
        idx % 2 === 0 ? lerp(0.62, 0.36, phase) : lerp(0.36, 0.64, phase);
      const splitYLeftFrac = lerp(0.58, 0.38, (Math.sin(timeSec * 1.1) + 1) * 0.5);
      const splitYRightFrac = lerp(0.38, 0.62, (Math.cos(timeSec * 1.1) + 1) * 0.5);

      const leftW = innerW * splitXFrac - gap * 0.5;
      const rightW = innerW - leftW - gap;

      const tlH = innerH * splitYLeftFrac - gap * 0.5;
      const blH = innerH - tlH - gap;
      const trH = innerH * splitYRightFrac - gap * 0.5;
      const brH = innerH - trH - gap;

      const cells = [
        { x: m, y: m, w: leftW, h: tlH, p: scenes[idx % n].photo, focus: idx % 4 === 0 },
        {
          x: m,
          y: m + tlH + gap,
          w: leftW,
          h: blH,
          p: scenes[(idx + 1) % n].photo,
          focus: idx % 4 === 1,
        },
        {
          x: m + leftW + gap,
          y: m,
          w: rightW,
          h: trH,
          p: scenes[(idx + 2) % n].photo,
          focus: idx % 4 === 2,
        },
        {
          x: m + leftW + gap,
          y: m + trH + gap,
          w: rightW,
          h: brH,
          p: scenes[(idx + 3) % n].photo,
          focus: idx % 4 === 3,
        },
      ];

      for (const cell of cells) {
        drawPhotoInBox(rc, cell.p.id, cell.x, cell.y, cell.w, cell.h, {
          zoom: cell.focus ? 1.06 + phase * 0.06 : 1.02,
          radiusPx: Math.min(w, h) * 0.012,
          borderColor: cell.focus ? accent : 'rgba(255,255,255,0.12)',
          borderWidth: cell.focus ? 2.5 : 1,
        });
      }
      return true;
    }

    // -----------------------------------------------------------------------
    // 10. RAPID PHOTO SEQUENCE — High-tempo staccato frames + freeze-frame anchor
    // -----------------------------------------------------------------------
    case 'rapid_photo_sequence': {
      const m = Math.min(w, h) * 0.035;
      const isBurst = active.isBurstStep;
      const boxW = w - m * 2;
      const boxH = h - m * 2;
      const snapScale = isBurst ? 1.08 + seededRand(idx * 5.3) * 0.14 : 1.03;
      const jitterRot = isBurst ? (seededRand(idx * 9.7) - 0.5) * 0.03 : 0;

      drawPhotoInBox(rc, active.photo.id, m, m, boxW, boxH, {
        zoom: snapScale,
        rotationRad: jitterRot,
        borderColor: isBurst ? `${accent}BB` : '#FFFFFF',
        borderWidth: isBurst ? 2 : 4,
      });

      // Staccato flash counter badge top-left
      ctx.save();
      ctx.fillStyle = accent;
      ctx.font = `800 ${Math.max(12, Math.round(h * 0.03))}px monospace`;
      ctx.fillText(
        `${String(idx + 1).padStart(2, '0')} // ${String(n).padStart(2, '0')}`,
        m + 14,
        m + Math.max(24, h * 0.05)
      );
      if (!isBurst) {
        ctx.fillStyle = ink;
        ctx.font = `700 ${Math.max(10, Math.round(h * 0.019))}px sans-serif`;
        ctx.fillText('FREEZE ANCHOR', m + 14, m + Math.max(44, h * 0.085));
      }
      ctx.restore();

      // Crisp 2-frame strobe flash on burst entry
      if (ev.sceneLocalT < 0.09) {
        ctx.save();
        ctx.fillStyle = 'rgba(255,255,255,0.22)';
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
      }
      return true;
    }

    default:
      return false;
  }
}
