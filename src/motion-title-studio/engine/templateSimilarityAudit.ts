import {
  MotionCompositionLayout,
  MotionDesignLanguage,
  MotionTechnique,
  MotionTitleTemplate,
} from '../types';

export interface SimilarityMatch {
  templateId: string;
  templateName: string;
  category: string;
  score: number; // 0..100
  reasons: string[];
}

export interface TemplateSimilarityAuditResult {
  candidateId: string;
  candidateName: string;
  maxScore: number;
  verdict: 'pass' | 'review' | 'duplicate';
  blocked: boolean;
  matches: SimilarityMatch[];
}

interface StructuralFingerprint {
  category: string;
  designLanguage: MotionDesignLanguage | string;
  layoutType: MotionCompositionLayout | string;
  layerCount: number;
  layerTypeSignature: string;
  spatialZones: string[]; // quantized into 12% buckets so minor pos/size tweaks still match
  techniques: MotionTechnique[];
  maskModes: string[];
  staggerModes: string[];
  entryDirection: string;
  exitDirection: string;
  hasHoldMotion: boolean;
  hasLightSweep: boolean;
  hasMorph: boolean;
  motionRhythm: string;
}

const TECHNIQUE_CANONICAL_MAP: Partial<Record<MotionTechnique, string>> = {
  slide_reveal: 'directional_motion',
  wipe: 'linear_wipe',
  stagger_type: 'stagger',
  line_draw: 'trim_path',
};

function canonicalTech(t: MotionTechnique): string {
  return TECHNIQUE_CANONICAL_MAP[t] ?? t;
}

function jaccardSimilarity(a: Iterable<string>, b: Iterable<string>): number {
  const setA = new Set(a);
  const setB = new Set(b);
  if (setA.size === 0 && setB.size === 0) return 1;
  if (setA.size === 0 || setB.size === 0) return 0;
  let inter = 0;
  for (const item of setA) {
    if (setB.has(item)) inter++;
  }
  const union = setA.size + setB.size - inter;
  return union > 0 ? inter / union : 0;
}

/**
 * Extracts purely structural, compositional, and choreographic properties.
 * Explicitly IGNORES: fill/stroke colors, fontFamily, text copy, and <= 4% size/position nudges.
 */
export function buildStructuralFingerprint(template: MotionTitleTemplate): StructuralFingerprint {
  const sortedByZ = [...template.layers].sort((a, b) => a.zIndex - b.zIndex);
  const layerTypes = sortedByZ.map((l) => l.type).sort();

  // Quantize to 12% spatial buckets so small position/size tweaks collapse to identical zones
  const spatialZones = sortedByZ.map((l) => {
    const qx = Math.round(l.position.x / 12);
    const qy = Math.round(l.position.y / 12);
    const qw = Math.round(l.size.width / 15);
    const qh = Math.round(l.size.height / 15);
    return `${l.type}@${qx},${qy}:${qw}x${qh}`;
  });

  const techniques = Array.from(
    new Set(sortedByZ.map((l) => canonicalTech(l.animation.technique) as MotionTechnique))
  );
  const maskModes = Array.from(
    new Set(
      sortedByZ
        .map((l) => l.animation.maskMode ?? 'none')
        .filter((m) => m !== 'none')
    )
  );
  const staggerModes = Array.from(
    new Set(
      sortedByZ
        .map((l) => l.textStyle?.staggerMode ?? 'none')
        .filter((m) => m !== 'none')
    )
  );

  return {
    category: template.category,
    designLanguage: template.designLanguage ?? template.subCategory,
    layoutType: template.layoutType ?? 'Centered',
    layerCount: sortedByZ.length,
    layerTypeSignature: layerTypes.join('|'),
    spatialZones,
    techniques,
    maskModes,
    staggerModes,
    entryDirection: template.entryDirection ?? 'none',
    exitDirection: template.exitDirection ?? 'none',
    hasHoldMotion: sortedByZ.some(
      (l) => Boolean(l.animation.holdMotion) && l.animation.holdMotion !== 'none'
    ),
    hasLightSweep: sortedByZ.some((l) => Boolean(l.style.lightSweep?.enabled)),
    hasMorph: sortedByZ.some((l) => Boolean(l.style.morphTarget)),
    motionRhythm: template.motionRhythm ?? '',
  };
}

export function compareTemplateStructure(
  candidate: MotionTitleTemplate,
  existing: MotionTitleTemplate
): SimilarityMatch {
  const fpA = buildStructuralFingerprint(candidate);
  const fpB = buildStructuralFingerprint(existing);

  const reasons: string[] = [];
  let score = 0;

  // 1. Category & Composition Layout (max 22 pts)
  if (fpA.category === fpB.category) {
    score += 10;
    reasons.push('Cùng nhóm danh mục');
  }
  if (fpA.layoutType === fpB.layoutType) {
    score += 12;
    reasons.push(`Cùng bố cục ${fpA.layoutType}`);
  }

  // 2. Layer Topology & Quantized Spatial Zones (max 32 pts)
  const countDiff = Math.abs(fpA.layerCount - fpB.layerCount);
  if (countDiff === 0) {
    score += 8;
  } else if (countDiff === 1) {
    score += 4;
  }

  const typeJaccard = jaccardSimilarity(
    fpA.layerTypeSignature.split('|').map((t, i) => `${t}#${i}`),
    fpB.layerTypeSignature.split('|').map((t, i) => `${t}#${i}`)
  );
  score += Math.round(typeJaccard * 10);
  if (fpA.layerTypeSignature === fpB.layerTypeSignature) {
    reasons.push(`Cùng cấu trúc ${fpA.layerCount} layer (${fpA.layerTypeSignature})`);
  }

  const spatialJaccard = jaccardSimilarity(fpA.spatialZones, fpB.spatialZones);
  score += Math.round(spatialJaccard * 14);
  if (spatialJaccard >= 0.6) {
    reasons.push('Vị trí vùng hình học tương đồng cao');
  }

  // 3. Choreography & Animation Techniques (max 34 pts)
  const techJaccard = jaccardSimilarity(fpA.techniques, fpB.techniques);
  score += Math.round(techJaccard * 18);
  if (techJaccard >= 0.65) {
    reasons.push(`Trùng bộ kỹ thuật (${fpA.techniques.join(', ')})`);
  }

  const maskJaccard = jaccardSimilarity(fpA.maskModes, fpB.maskModes);
  if (fpA.maskModes.length > 0 || fpB.maskModes.length > 0) {
    score += Math.round(maskJaccard * 6);
  } else {
    score += 3;
  }

  if (fpA.entryDirection === fpB.entryDirection && fpA.exitDirection === fpB.exitDirection) {
    score += 10;
    if (fpA.entryDirection !== 'none') {
      reasons.push(`Cùng hướng vào/ra (${fpA.entryDirection} → ${fpA.exitDirection})`);
    }
  } else if (fpA.entryDirection === fpB.entryDirection) {
    score += 5;
  }

  // 4. Design Language, Stagger & Secondary Effects (max 12 pts)
  if (fpA.designLanguage === fpB.designLanguage) {
    score += 5;
    reasons.push(`Cùng ngôn ngữ ${fpA.designLanguage}`);
  }
  const staggerJaccard = jaccardSimilarity(fpA.staggerModes, fpB.staggerModes);
  score += Math.round(staggerJaccard * 3);
  if (fpA.hasLightSweep === fpB.hasLightSweep && fpA.hasMorph === fpB.hasMorph) {
    score += 4;
  }

  const clampedScore = Math.max(0, Math.min(100, Math.round(score)));
  return {
    templateId: existing.id,
    templateName: existing.name,
    category: existing.category,
    score: clampedScore,
    reasons: reasons.slice(0, 4),
  };
}

export const SIMILARITY_DUPLICATE_THRESHOLD = 78;
export const SIMILARITY_REVIEW_THRESHOLD = 62;

export function auditTemplateSimilarity(
  candidate: MotionTitleTemplate,
  existingList: MotionTitleTemplate[]
): TemplateSimilarityAuditResult {
  const peers = existingList.filter((t) => t.id !== candidate.id);
  const matches = peers
    .map((peer) => compareTemplateStructure(candidate, peer))
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  const maxScore = matches[0]?.score ?? 0;
  const verdict: TemplateSimilarityAuditResult['verdict'] =
    maxScore >= SIMILARITY_DUPLICATE_THRESHOLD
      ? 'duplicate'
      : maxScore >= SIMILARITY_REVIEW_THRESHOLD
        ? 'review'
        : 'pass';

  return {
    candidateId: candidate.id,
    candidateName: candidate.name,
    maxScore,
    verdict,
    blocked: verdict === 'duplicate',
    matches,
  };
}
