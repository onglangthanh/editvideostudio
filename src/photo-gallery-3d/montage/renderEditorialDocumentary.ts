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
  drawFilmSprocketsBand,
  drawPhotoInBox,
  MontageRenderCtx,
  traceRoundedRect,
} from './montagePrimitives';

export function renderEditorialAndDocumentary(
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
    // 11. MAGAZINE FLIP — Real 2-page spread with hinged 3D-shaded page curl
    // -----------------------------------------------------------------------
    case 'magazine_flip': {
      const mX = w * 0.06;
      const mY = h * 0.095;
      const spreadW = w - mX * 2;
      const spreadH = h - mY * 2;
      const halfW = spreadW * 0.5;
      const spineX = mX + halfW;

      // Book spread board & soft drop shadow
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 28;
      ctx.shadowOffsetY = 12;
      ctx.fillStyle = '#FAF7F0';
      ctx.fillRect(mX, mY, spreadW, spreadH);
      ctx.restore();

      const flipStart = 0.62;
      const flipT =
        ev.sceneLocalT > flipStart
          ? easeInOutCubic((ev.sceneLocalT - flipStart) / (1 - flipStart))
          : 0;

      // Left static page (active photo + editorial masthead column)
      const pagePad = Math.min(spreadW, spreadH) * 0.045;
      drawPhotoInBox(
        rc,
        active.photo.id,
        mX + pagePad,
        mY + pagePad * 1.4,
        halfW - pagePad * 1.6,
        spreadH - pagePad * 2.8,
        { zoom: 1.02 + ev.holdT * 0.04 }
      );

      // Right underlying page (during flip reveals next spread; before flip shows companion photo)
      const rightUnderPhoto = flipT > 0.02 ? scenes[(idx + 2) % n].photo : next.photo;
      drawPhotoInBox(
        rc,
        rightUnderPhoto.id,
        spineX + pagePad * 0.7,
        mY + pagePad * 1.4,
        halfW - pagePad * 1.7,
        spreadH * 0.66,
        { zoom: 1.02 }
      );

      // Magazine footer caption on right page
      ctx.save();
      ctx.fillStyle = '#27272A';
      ctx.font = `italic 600 ${Math.max(10, Math.round(h * 0.022))}px "Playfair Display", serif`;
      ctx.fillText(
        `EDITION ${String(idx + 1).padStart(2, '0')} — ${config.textTitle || 'EDITORIAL MONOGRAPH'}`,
        spineX + pagePad * 0.7,
        mY + spreadH * 0.76,
        halfW - pagePad * 2
      );
      ctx.fillStyle = '#71717A';
      ctx.font = `500 ${Math.max(9, Math.round(h * 0.016))}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(
        `${active.photo.orientation.toUpperCase()} · FOLIO ${idx + 1}/${n}`,
        spineX + pagePad * 0.7,
        mY + spreadH * 0.81
      );
      ctx.restore();

      // Center spine crease shadow
      const spineGrad = ctx.createLinearGradient(spineX - 24, 0, spineX + 24, 0);
      spineGrad.addColorStop(0, 'rgba(0,0,0,0)');
      spineGrad.addColorStop(0.48, 'rgba(0,0,0,0.2)');
      spineGrad.addColorStop(0.5, 'rgba(0,0,0,0.34)');
      spineGrad.addColorStop(0.54, 'rgba(0,0,0,0.14)');
      spineGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = spineGrad;
      ctx.fillRect(spineX - 24, mY, 48, spreadH);

      // Active hinged turning page sweeping across the spine!
      if (flipT > 0.005) {
        const cosA = Math.cos(flipT * Math.PI); // +1 -> -1
        const leafW = Math.max(2, Math.abs(cosA) * halfW);
        const leafX = cosA >= 0 ? spineX : spineX - leafW;
        const leafPhoto = cosA >= 0 ? next.photo : next.photo;

        // Cast shadow under turning leaf
        ctx.save();
        ctx.fillStyle = `rgba(0,0,0,${(0.24 * Math.sin(flipT * Math.PI)).toFixed(3)})`;
        ctx.fillRect(
          cosA >= 0 ? spineX : spineX - leafW - 18,
          mY,
          leafW + 18,
          spreadH
        );

        // Page sheet
        ctx.fillStyle = '#F5F1E8';
        ctx.fillRect(leafX, mY, leafW, spreadH);
        if (leafW > 14) {
          drawPhotoInBox(
            rc,
            leafPhoto.id,
            leafX + pagePad * 0.4 * Math.abs(cosA),
            mY + pagePad * 1.4,
            Math.max(4, leafW - pagePad * 1.1 * Math.abs(cosA)),
            spreadH * 0.66,
            { zoom: 1.03 }
          );
        }
        // Specular fold highlight along page edge
        const foldGrad = ctx.createLinearGradient(leafX, 0, leafX + leafW, 0);
        foldGrad.addColorStop(0, cosA >= 0 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.22)');
        foldGrad.addColorStop(1, cosA >= 0 ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.22)');
        ctx.fillStyle = foldGrad;
        ctx.fillRect(leafX, mY, leafW, spreadH);
        ctx.restore();
      }
      return true;
    }

    // -----------------------------------------------------------------------
    // 12. EDITORIAL LAYERS — Layered gallery plates + hairline grids + folio stamp
    // -----------------------------------------------------------------------
    case 'editorial_layers': {
      const enter = easeOutCubic(ev.enterT);
      // Background muted monochrome cropped layer
      drawPhotoInBox(rc, prev.photo.id, w * 0.06, h * 0.1, w * 0.56, h * 0.8, {
        alpha: 0.32,
        desaturateAmount: 0.85,
        zoom: 1.08,
        borderColor: 'rgba(255,255,255,0.1)',
        borderWidth: 1,
      });

      // Midground secondary overlap
      drawPhotoInBox(
        rc,
        next.photo.id,
        w * 0.56,
        h * 0.14 + (1 - enter) * h * 0.08,
        w * 0.36,
        h * 0.44,
        {
          alpha: 0.72 * enter,
          shadowBlur: 24,
          borderColor: 'rgba(255,255,255,0.18)',
          borderWidth: 1,
        }
      );

      // Foreground sharp focal plate
      const fgX = w * 0.22 - (1 - enter) * w * 0.06;
      const fgY = h * 0.16;
      const fgW = w * 0.54;
      const fgH = h * 0.68;
      drawPhotoInBox(rc, active.photo.id, fgX, fgY, fgW, fgH, {
        alpha: lerp(0.5, 1, enter),
        zoom: 1.02 + ev.holdT * 0.05 * camAmp,
        shadowBlur: 38,
        shadowOffsetY: 16,
        borderColor: accent,
        borderWidth: 1.5,
      });

      // Architectural hairlines + large issue number
      ctx.save();
      ctx.strokeStyle = `${accent}66`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(w * 0.05, h * 0.07);
      ctx.lineTo(w * 0.95, h * 0.07);
      ctx.stroke();

      ctx.fillStyle = ink;
      ctx.font = `700 ${Math.max(18, Math.round(h * 0.065))}px "Playfair Display", serif`;
      ctx.fillText(String(idx + 1).padStart(2, '0'), w * 0.065, h * 0.17);
      ctx.restore();
      return true;
    }

    // -----------------------------------------------------------------------
    // 13. TYPOGRAPHY DOMINANCE — Bold architectural type anchoring framed windows
    // -----------------------------------------------------------------------
    case 'typography_dominance': {
      const enter = easeOutExpo(ev.enterT);
      const displayTitle = (config.textTitle || 'EDITORIAL').toUpperCase();
      const bigSize = Math.max(36, Math.round(h * 0.22));

      // Giant architectural display text across background
      ctx.save();
      ctx.fillStyle = '#141414';
      ctx.font = `800 ${bigSize}px "Oswald", "Montserrat", sans-serif`;
      ctx.textBaseline = 'top';
      ctx.fillText(displayTitle.slice(0, 14), w * 0.04, h * 0.03, w * 0.92);

      // Massive index counter lower right
      ctx.fillStyle = accent;
      ctx.font = `800 ${Math.round(h * 0.24)}px "Oswald", sans-serif`;
      ctx.textAlign = 'right';
      ctx.fillText(String(idx + 1).padStart(2, '0'), w * 0.96, h * 0.66);
      ctx.restore();

      // Primary architectural photo window intersecting cleanly below display header
      drawPhotoInBox(
        rc,
        active.photo.id,
        w * 0.045,
        h * 0.28 + (1 - enter) * h * 0.06,
        w * 0.58,
        h * 0.64,
        {
          zoom: 1.03 + ev.holdT * 0.05,
          shadowBlur: 22,
          borderColor: '#121212',
          borderWidth: 3,
        }
      );

      // Secondary upper-right detail inset frame
      drawPhotoInBox(rc, next.photo.id, w * 0.66, h * 0.28, w * 0.295, h * 0.34, {
        alpha: 0.92 * enter,
        zoom: 1.06,
        borderColor: accent,
        borderWidth: 2,
      });
      return true;
    }

    // -----------------------------------------------------------------------
    // 14. ASYMMETRIC EDITORIAL — Swiss 64/36 layout + counter-weighted column
    // -----------------------------------------------------------------------
    case 'asymmetric_editorial': {
      const enter = easeOutCubic(ev.enterT);
      const pad = Math.min(w, h) * 0.055;
      const isFlipped = idx % 2 === 1;
      const mainW = (w - pad * 3) * 0.63;
      const sideW = w - pad * 3 - mainW;
      const mainX = isFlipped ? pad + sideW + pad : pad;
      const sideX = isFlipped ? pad : pad + mainW + pad;

      // Towering primary feature photo
      drawPhotoInBox(rc, active.photo.id, mainX, pad, mainW, h - pad * 2, {
        alpha: lerp(0.3, 1, enter),
        zoom: 1.02 + ev.holdT * 0.05 * camAmp,
        borderColor: 'rgba(255,255,255,0.16)',
        borderWidth: 1,
      });

      // Opposite Swiss column: typographic folio block + secondary inset photo
      ctx.save();
      ctx.strokeStyle = `${accent}66`;
      ctx.lineWidth = 1;
      ctx.strokeRect(sideX, pad, sideW, h * 0.34);

      ctx.fillStyle = accent;
      ctx.font = `700 ${Math.max(10, Math.round(h * 0.02))}px monospace`;
      ctx.fillText(`FOLIO // ${String(idx + 1).padStart(2, '0')} OF ${n}`, sideX + 14, pad + 26);

      ctx.fillStyle = ink;
      ctx.font = `700 ${Math.max(13, Math.round(h * 0.03))}px "Plus Jakarta Sans", sans-serif`;
      ctx.fillText(config.textTitle || 'CURATED ARCHIVE', sideX + 14, pad + 56, sideW - 28);
      ctx.restore();

      const insetY = pad + h * 0.38;
      const insetH = h - pad - insetY;
      drawPhotoInBox(rc, next.photo.id, sideX, insetY, sideW, insetH, {
        alpha: 0.9 * enter,
        zoom: 1.06,
        borderColor: 'rgba(255,255,255,0.15)',
        borderWidth: 1,
      });
      return true;
    }

    // -----------------------------------------------------------------------
    // 15. LUXURY EDITORIAL — Museum passe-partout + champagne hairline + calm breath
    // -----------------------------------------------------------------------
    case 'luxury_editorial': {
      const enter = easeInOutCubic(clamp01(ev.enterT));
      const exitFade = 1 - easeInOutCubic(ev.exitT);
      const alpha = Math.min(enter, exitFade);

      const frameW = w * 0.68;
      const frameH = h * 0.7;
      const fx = (w - frameW) * 0.5;
      const fy = (h - frameH) * 0.5 - h * 0.02;

      // Outer gold hairline box
      ctx.save();
      ctx.globalAlpha = clamp01(alpha * 0.85);
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.2;
      ctx.strokeRect(fx - 12, fy - 12, frameW + 24, frameH + 24);
      ctx.restore();

      // Museum passe-partout frame
      drawPhotoInBox(rc, active.photo.id, fx, fy, frameW, frameH, {
        alpha,
        zoom: 1.0 + ev.sceneLocalT * 0.05 * camAmp,
        matteColor: '#1B1713',
        shadowBlur: 36,
        shadowOffsetY: 16,
        borderColor: `${accent}88`,
        borderWidth: 1,
      });

      // Serene serif plate marker
      ctx.save();
      ctx.globalAlpha = clamp01(alpha);
      ctx.fillStyle = accent;
      ctx.textAlign = 'center';
      ctx.font = `italic 500 ${Math.max(11, Math.round(h * 0.024))}px "Playfair Display", serif`;
      ctx.fillText(
        `Plate No. ${String(idx + 1).padStart(2, '0')} · ${active.isHero ? 'Signature Piece' : 'Exhibition Series'}`,
        w * 0.5,
        fy + frameH + Math.max(24, h * 0.045)
      );
      ctx.restore();
      return true;
    }

    // -----------------------------------------------------------------------
    // 16. FILM STRIP JOURNEY — Continuous 35mm perforated filmstrip reel
    // -----------------------------------------------------------------------
    case 'film_strip_journey': {
      const stripH = h * 0.76;
      const stripY = (h - stripH) * 0.5;
      const sprockH = stripH * 0.11;
      const innerY = stripY + sprockH + 4;
      const innerH = stripH - sprockH * 2 - 8;

      // Darkroom film base
      ctx.fillStyle = '#0D0C0B';
      ctx.fillRect(0, stripY, w, stripH);

      const frameW = Math.min(w * 0.52, innerH * 1.45);
      const gap = Math.max(12, w * 0.022);
      const pitch = frameW + gap;
      const railPos = (idx + easeInOutCubic(ev.sceneLocalT)) * pitch;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, innerY, w, innerH);
      ctx.clip();

      for (let k = -2; k <= 3; k += 1) {
        const pIdx = (idx + k + n * 10) % n;
        const fx = (idx + k) * pitch - railPos + (w - frameW) * 0.5;
        if (fx + frameW < -20 || fx > w + 20) continue;
        const isMain = k === 0;
        drawPhotoInBox(rc, scenes[pIdx].photo.id, fx, innerY, frameW, innerH, {
          zoom: isMain ? 1.03 : 1.0,
          alpha: isMain ? 1 : 0.72,
          radiusPx: 4,
          borderColor: isMain ? accent : 'rgba(255,255,255,0.16)',
          borderWidth: isMain ? 2 : 1,
        });

        // Frame edge number
        ctx.fillStyle = accent;
        ctx.font = `700 ${Math.max(9, Math.round(h * 0.017))}px monospace`;
        ctx.fillText(`${pIdx + 1}A`, fx + 8, innerY + innerH - 8);
      }
      ctx.restore();

      // Perforated sprocket hole strips top & bottom
      drawFilmSprocketsBand(ctx, 0, stripY, w, sprockH, railPos, accent);
      drawFilmSprocketsBand(
        ctx,
        0,
        stripY + stripH - sprockH,
        w,
        sprockH,
        railPos,
        accent
      );
      return true;
    }

    // -----------------------------------------------------------------------
    // 17. CONTACT SHEET — Full proof grid + grease-pencil marks + gliding loupe zoom
    // -----------------------------------------------------------------------
    case 'contact_sheet': {
      const cols = w >= h ? (n <= 6 ? 3 : 4) : (n <= 6 ? 2 : 3);
      const rows = Math.max(2, Math.ceil(Math.min(n, 16) / cols));
      const pad = Math.min(w, h) * 0.04;
      const cellW = (w - pad * (cols + 1)) / cols;
      const cellH = (h - pad * (rows + 1)) / rows;

      let activeBox = { x: pad, y: pad, w: cellW, h: cellH };
      const total = cols * rows;

      for (let c = 0; c < total; c += 1) {
        const pIdx = c % n;
        const col = c % cols;
        const row = Math.floor(c / cols);
        const cx = pad + col * (cellW + pad);
        const cy = pad + row * (cellH + pad);
        const isCur = c === idx % total;
        if (isCur) activeBox = { x: cx, y: cy, w: cellW, h: cellH };

        drawPhotoInBox(rc, scenes[pIdx].photo.id, cx, cy, cellW, cellH, {
          alpha: isCur ? 1 : 0.65,
          borderColor: isCur ? accent : 'rgba(255,255,255,0.16)',
          borderWidth: isCur ? 2 : 1,
        });

        // Grease pencil frame number below cell
        ctx.fillStyle = isCur ? accent : 'rgba(255,255,255,0.5)';
        ctx.font = `600 ${Math.max(8, Math.round(h * 0.015))}px monospace`;
        ctx.fillText(`#${String(pIdx + 1).padStart(2, '0')}`, cx + 4, cy + cellH + 12);
      }

      // Magnifying loupe enlargement smoothly lifting & inspecting the selected frame
      const zoomEnv = Math.sin(clamp01(ev.sceneLocalT) * Math.PI);
      const zoom = easeOutCubic(clamp01(zoomEnv * 1.35));
      if (zoom > 0.05) {
        ctx.save();
        ctx.fillStyle = `rgba(0,0,0,${(zoom * 0.55).toFixed(3)})`;
        ctx.fillRect(0, 0, w, h);
        ctx.restore();

        const targetW = w * 0.66;
        const targetH = h * 0.72;
        const lx = lerp(activeBox.x, (w - targetW) * 0.5, zoom);
        const ly = lerp(activeBox.y, (h - targetH) * 0.5, zoom);
        const lw = lerp(activeBox.w, targetW, zoom);
        const lh = lerp(activeBox.h, targetH, zoom);

        drawPhotoInBox(rc, active.photo.id, lx, ly, lw, lh, {
          zoom: 1.02 + zoom * 0.04,
          shadowBlur: 40,
          shadowOffsetY: 16,
          borderColor: accent,
          borderWidth: 3,
        });

        // Grease-pencil red/amber selection tick
        ctx.save();
        ctx.strokeStyle = accent;
        ctx.lineWidth = 3;
        traceRoundedRect(ctx, lx - 6, ly - 6, lw + 12, lh + 12, 8);
        ctx.stroke();
        ctx.restore();
      }
      return true;
    }

    // -----------------------------------------------------------------------
    // 18. DOCUMENTARY CHAPTERS — Chapter slate cards + archival observation
    // -----------------------------------------------------------------------
    case 'documentary_chapters': {
      const enter = easeOutCubic(ev.enterT);
      const pad = Math.min(w, h) * 0.075;
      const boxW = w - pad * 2;
      const boxH = h * 0.68;

      drawPhotoInBox(rc, active.photo.id, pad, pad * 0.9, boxW, boxH, {
        alpha: enter,
        zoom: 1.01 + ev.sceneLocalT * 0.05 * camAmp,
        borderColor: 'rgba(255,255,255,0.14)',
        borderWidth: 1,
      });

      // Archival chapter bar at top
      ctx.save();
      ctx.fillStyle = accent;
      ctx.fillRect(pad, pad * 0.52, Math.max(4, w * 0.005), h * 0.032);
      ctx.fillStyle = ink;
      ctx.font = `700 ${Math.max(11, Math.round(h * 0.022))}px "Be Vietnam Pro", sans-serif`;
      ctx.fillText(
        `CHƯƠNG ${String(active.chapterIndex).padStart(2, '0')} · TƯ LIỆU ${String(idx + 1).padStart(2, '0')}/${n}`,
        pad + 14,
        pad * 0.52 + h * 0.025
      );
      ctx.restore();
      return true;
    }

    // -----------------------------------------------------------------------
    // 19. ANALOG MEMORIES — Kodachrome rounded cardboard slide mounts + projector click
    // -----------------------------------------------------------------------
    case 'analog_memories': {
      const enter = easeOutBack(clamp01(ev.enterT * 1.2));
      const slideW = w * 0.66;
      const slideH = h * 0.74;
      const sx = (w - slideW) * 0.5 + (1 - enter) * w * 0.25;
      const sy = (h - slideH) * 0.5;
      const tilt = ((idx % 2 === 0 ? -1 : 1) * 1.4 * Math.PI) / 180;

      ctx.save();
      ctx.translate(sx + slideW * 0.5, sy + slideH * 0.5);
      ctx.rotate(tilt);
      ctx.translate(-(sx + slideW * 0.5), -(sy + slideH * 0.5));

      // Cardboard Kodachrome slide mount
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 30;
      ctx.fillStyle = '#EFE9DD';
      traceRoundedRect(ctx, sx, sy, slideW, slideH, 16);
      ctx.fill();
      ctx.restore();

      const rim = Math.min(slideW, slideH) * 0.085;
      drawPhotoInBox(
        rc,
        active.photo.id,
        sx + rim,
        sy + rim,
        slideW - rim * 2,
        slideH - rim * 2.1,
        {
          rotationRad: tilt,
          radiusPx: 10,
          zoom: 1.02 + ev.holdT * 0.04,
          borderColor: '#C8BFA8',
          borderWidth: 1.5,
        }
      );

      // Stamped slide code on bottom cardboard rim
      ctx.save();
      ctx.translate(sx + slideW * 0.5, sy + slideH * 0.5);
      ctx.rotate(tilt);
      ctx.translate(-(sx + slideW * 0.5), -(sy + slideH * 0.5));
      ctx.fillStyle = '#78350F';
      ctx.font = `700 ${Math.max(10, Math.round(h * 0.018))}px monospace`;
      ctx.fillText(
        `KODACHROME SLIDE · ${String(idx + 1).padStart(2, '0')} · PROCESSING`,
        sx + rim,
        sy + slideH - rim * 0.45
      );
      ctx.restore();
      return true;
    }

    // -----------------------------------------------------------------------
    // 20. STORYBOARD FLOW — Numbered director scene panels with vector connectors
    // -----------------------------------------------------------------------
    case 'storyboard_flow': {
      const cols = w >= h ? 3 : 2;
      const pad = Math.min(w, h) * 0.05;
      const boxW = (w - pad * (cols + 1)) / cols;
      const boxH = h * 0.36;
      const topY = h * 0.14;
      const botY = topY + boxH + pad * 1.4;

      // Connecting directional lines between panels
      ctx.save();
      ctx.strokeStyle = `${accent}66`;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(pad + boxW * 0.5, topY + boxH * 0.5);
      ctx.lineTo(w - pad - boxW * 0.5, topY + boxH * 0.5);
      ctx.lineTo(pad + boxW * 0.5, botY + boxH * 0.5);
      ctx.lineTo(w - pad - boxW * 0.5, botY + boxH * 0.5);
      ctx.stroke();
      ctx.restore();

      const perBoard = cols * 2;
      const boardBase = Math.floor(idx / perBoard) * perBoard;
      for (let slot = 0; slot < perBoard; slot += 1) {
        const pIdx = (boardBase + slot) % n;
        const c = slot % cols;
        const r = Math.floor(slot / cols);
        const px = pad + c * (boxW + pad);
        const py = r === 0 ? topY : botY;
        const isCurrent = slot === idx % perBoard;
        const boost = isCurrent ? 1 + 0.07 * easeOutCubic(ev.enterT) : 1;
        const bw = boxW * boost;
        const bh = boxH * boost;

        drawPhotoInBox(
          rc,
          scenes[pIdx].photo.id,
          px - (bw - boxW) * 0.5,
          py - (bh - boxH) * 0.5,
          bw,
          bh,
          {
            alpha: isCurrent ? 1 : 0.62,
            radiusPx: 6,
            shadowBlur: isCurrent ? 28 : 8,
            borderColor: isCurrent ? accent : 'rgba(255,255,255,0.18)',
            borderWidth: isCurrent ? 2.5 : 1,
          }
        );

        ctx.fillStyle = isCurrent ? accent : '#9CA3AF';
        ctx.font = `700 ${Math.max(9, Math.round(h * 0.017))}px monospace`;
        ctx.fillText(`SC-${String(pIdx + 1).padStart(2, '0')}`, px, py - 8);
      }
      return true;
    }

    default:
      return false;
  }
}
