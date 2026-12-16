import { isMontageTemplateId } from './galleryCatalog';
import { Gallery3DEngine } from './Gallery3DEngine';
import { MontageMotionEngine } from './MontageMotionEngine';
import { AnyGalleryTemplateId, IGalleryRenderEngine } from './types';

export function createGalleryRenderEngine(
  templateId: AnyGalleryTemplateId
): IGalleryRenderEngine {
  if (isMontageTemplateId(templateId)) {
    return new MontageMotionEngine();
  }
  return new Gallery3DEngine();
}
