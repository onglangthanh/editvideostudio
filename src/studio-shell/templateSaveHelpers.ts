import { cloneMotionTitleTemplate } from '../motion-title-studio/catalog/catalogIndex';
import { saveMotionTitleTemplate } from '../motion-title-studio/motionTitleRepository';
import { MotionEditableField, MotionTitleLayer } from '../motion-title-studio/types';
import { repoSaveTitleTemplate } from '../template-studio/templateRepository';
import { TextClip } from '../types/studio';
import { TitleDesignTemplate } from '../types/template';
import { cloneLowerThirdConfig } from '../template-admin/lowerThirdPresets';
import { cloneTextShadow, cloneTextStrokes } from '../utils/textEffectRenderer';
import { generateId } from '../utils/timecode';

export interface SaveClipAsTemplateResult {
  kind: 'title' | 'motion_title';
  name: string;
}

/**
 * Saves an edited Title or Motion Title clip directly back into the app's canonical
 * TitleDesignTemplate or MotionTitleTemplate repository (Admin-only operation).
 */
export async function saveClipBackToCanonicalTemplateRepo(
  clip: TextClip,
  customName?: string
): Promise<SaveClipAsTemplateResult> {
  const cleanName = (customName || clip.name || 'Mẫu Studio').replace(/^(Title|Motion):\s*/i, '').trim();

  if (clip.motionTitle) {
    const payload = clip.motionTitle;
    const baseTpl = payload.templateSnapshot;
    const nextTpl = cloneMotionTitleTemplate(baseTpl);
    const nowIso = new Date().toISOString();
    nextTpl.id = `mt-custom-${Date.now().toString(36)}`;
    nextTpl.name = cleanName || `${baseTpl.name} (Biến thể)`;
    nextTpl.isBuiltIn = false;
    nextTpl.status = 'published';
    nextTpl.version = 1;
    nextTpl.duration = Math.max(0.6, clip.duration || baseTpl.duration || 4.5);
    nextTpl.createdAt = nowIso;
    nextTpl.updatedAt = nowIso;

    // Bake user-edited values and colors back into template fields + matching layers
    nextTpl.userEditableFields = nextTpl.userEditableFields.map((field: MotionEditableField) => {
      if (field.type === 'color' && payload.userColors?.[field.key]) {
        return { ...field, defaultValue: payload.userColors[field.key] };
      }
      if ((field.type === 'text' || field.type === 'textarea') && payload.userValues?.[field.key] !== undefined) {
        return { ...field, defaultValue: payload.userValues[field.key] };
      }
      return field;
    });

    nextTpl.layers = nextTpl.layers.map((layer: MotionTitleLayer) => {
      const textField = nextTpl.userEditableFields.find(
        (f: MotionEditableField) => (f.type === 'text' || f.type === 'textarea') && f.layerId === layer.id
      );
      const colorField = nextTpl.userEditableFields.find(
        (f: MotionEditableField) => f.type === 'color' && f.layerId === layer.id
      );
      let nextLayer = layer;
      if (textField && payload.userValues?.[textField.key] !== undefined && layer.textStyle) {
        nextLayer = {
          ...nextLayer,
          textStyle: {
            ...layer.textStyle,
            text: payload.userValues[textField.key],
          },
        };
      }
      if (colorField && payload.userColors?.[colorField.key]) {
        const col = payload.userColors[colorField.key];
        nextLayer = {
          ...nextLayer,
          style: {
            ...nextLayer.style,
            fill: col,
          },
        };
      }
      return nextLayer;
    });

    await saveMotionTitleTemplate(nextTpl, 'Lưu biến thể từ Studio', {
      allowSimilarityOverride: true,
    });
    return { kind: 'motion_title', name: nextTpl.name };
  }

  const now = Date.now();
  const titleTpl: TitleDesignTemplate = {
    id: generateId('title_tpl'),
    name: cleanName || 'Title Template Mới',
    category: clip.lowerThird ? 'lower_third' : 'title',
    description: 'Lưu trực tiếp từ Studio Editor',
    tier: 'free',
    enabled: true,
    duration: Math.max(0.5, clip.duration || 4.5),
    textConfig: {
      text: clip.text,
      fontFamily: clip.fontFamily || 'Be Vietnam Pro',
      fontSize: clip.fontSize || 38,
      fontWeight: clip.fontWeight || '700',
      color: clip.color || '#F5F5F7',
      backgroundColor: clip.backgroundColor || '#0B0C0E',
      backgroundOpacity: clip.backgroundOpacity ?? 0,
      textAlign: clip.textAlign || 'center',
      x: clip.x,
      y: clip.y,
      maxWidthPercent: clip.maxWidthPercent ?? 82,
      opacity: clip.opacity ?? 1,
      rotation: clip.rotation ?? 0,
      strokes: clip.lowerThird ? undefined : cloneTextStrokes(clip.strokes),
      textShadow: clip.lowerThird ? undefined : cloneTextShadow(clip.textShadow),
      lowerThird: clip.lowerThird ? cloneLowerThirdConfig(clip.lowerThird) : undefined,
      textRole: clip.textRole || 'main_title',
      titleAnimation: clip.titleAnimation ? { ...clip.titleAnimation } : undefined,
    },
    createdAt: now,
    updatedAt: now,
  };

  await repoSaveTitleTemplate(titleTpl);
  return { kind: 'title', name: titleTpl.name };
}
