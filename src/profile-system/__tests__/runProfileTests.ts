import assert from 'node:assert/strict';
import type {
  BatchIntroOutroOption,
  BatchLutOption,
  BatchMusicOption,
  BatchOverlayOption,
} from '../../music-sync/batchRhythmEngine';
import {
  ALL_MIXER_SLOT_KEYS,
  applyBulkAssignmentToVideos,
  buildLockedAssignmentsMap,
  createDefaultBatchResourceMixerConfig,
  createDefaultMixerSlotConfig,
  rerollSingleSlotAssignments,
  resolveBatchResourceAssignmentsForBatch,
  resolveMixerSlotBatchAssignments,
} from '../../super-editor/batchResourceMixer';
import { buildSuperBatchCompositionPlans } from '../../super-editor/superPlannerEngine';
import {
  DEFAULT_SUPER_CONTENT_OPTIONS,
  type SuperAssetRecord,
  type SuperEditorBatchConfig,
} from '../../super-editor/types';
import { DEFAULT_COLOR_ADJUSTMENTS, type RhythmProfileItem } from '../../types/template';
import type { MediaAsset } from '../../types/studio';
import {
  createCrossBatchFootprint,
  createDefaultEditingProfile,
  DEFAULT_EDITING_PROFILES,
  getEnabledAspectRatiosForProfile,
  planMainBodyScenesFromProfile,
} from '../profileEngine';
import {
  migrateLegacyProfilesToEditingProfiles,
  type LegacyMasterProfileRecord,
} from '../profileMigration';
import {
  clearMemoryProfileStoreForTests,
  loadHasProfileMigrationBackup,
  rollbackProfileMigration,
  runIdempotentEditingProfileMigration,
} from '../profileStorage';
import type { ProfileFootageItem } from '../types';

function makeFootagePool(): ProfileFootageItem[] {
  const groups: Array<ProfileFootageItem['group']> = [
    'brand',
    'product',
    'production',
    'broll',
  ];
  const items: ProfileFootageItem[] = [];
  let idx = 1;
  for (const g of groups) {
    for (let k = 0; k < 4; k++) {
      items.push({
        id: `${g}_clip_${idx}`,
        name: `${g.toUpperCase()} Clip ${idx}`,
        group: g,
        duration: 6 + (k % 3) * 2,
      });
      idx += 1;
    }
  }
  return items;
}

function makeDummyMediaAsset(id: string, name: string, type: 'video' | 'audio' | 'image', duration = 3): MediaAsset {
  return {
    id,
    name,
    type,
    mimeType: type === 'audio' ? 'audio/mpeg' : type === 'image' ? 'image/png' : 'video/mp4',
    size: 1024,
    duration,
    objectUrl: `blob:test/${id}`,
    createdAt: Date.now(),
  };
}

async function runAllTests(): Promise<void> {
  // Test 1: EditingProfile strictly governs main body scenes ONLY (4 groups, cut rhythm, sequence, duplicate control)
  {
    const pool = makeFootagePool();
    const prof = createDefaultEditingProfile({
      id: 'prof_test_body',
      name: 'Test Body Only',
      duration: { mode: 'fixed', fixedSec: 20, minSec: 20, maxSec: 20 },
      cutRhythm: { minCutSec: 1.0, maxCutSec: 2.5, pattern: 'slow_to_fast', muteOriginalAudio: true },
      sceneSequence: { mode: 'product_first', openingFocus: 'product', endingFocus: 'brand' },
      aspectRatios: { '9:16': true, '16:9': false, '4:5': false },
    });

    const footprint = createCrossBatchFootprint(pool);
    const plan = planMainBodyScenesFromProfile({
      profile: prof,
      footagePool: pool,
      aspectRatio: '9:16',
      seed: 42,
      crossBatchState: footprint,
    });

    assert.ok(plan.scenes.length >= 4, 'Body scenes should contain multiple cuts');
    assert.ok(
      Math.abs(plan.bodyDurationSec - 20) <= 0.2,
      `Expected body duration ~20s, got ${plan.bodyDurationSec}`
    );
    assert.equal(plan.scenes[0].resolvedGroup, 'product', 'Opening focus should prefer product');
    assert.equal(
      plan.scenes[plan.scenes.length - 1].resolvedGroup,
      'brand',
      'Ending focus should prefer brand'
    );
    console.log('✓ Test 1 passed: EditingProfile rulebook plans body scenes & group sequencing cleanly.');
  }

  // Test 2: Runtime aspectRatio override must NOT mutate source EditingProfile
  {
    const prof = createDefaultEditingProfile({
      aspectRatios: { '9:16': true, '16:9': false, '4:5': false },
    });
    const beforeSnapshot = JSON.stringify(prof.aspectRatios);
    const runtimeRatios = getEnabledAspectRatiosForProfile(prof, {
      '9:16': false,
      '16:9': true,
      '4:5': true,
    });
    assert.deepEqual(runtimeRatios, ['16:9', '4:5']);
    assert.equal(
      JSON.stringify(prof.aspectRatios),
      beforeSnapshot,
      'Source profile aspectRatios must remain untouched'
    );
    console.log('✓ Test 2 passed: Runtime aspect ratio overrides do not mutate source Profile.');
  }

  // Test 3: All 8 Resource Mixer channels are defined & independently toggleable
  {
    const mixer = createDefaultBatchResourceMixerConfig();
    assert.deepEqual(ALL_MIXER_SLOT_KEYS, [
      'intro',
      'outro',
      'lut',
      'music',
      'title',
      'motionTitle',
      'overlay',
      'voice',
    ]);
    assert.equal(mixer.intro.enabled, true);
    assert.equal(mixer.overlay.enabled, false);
    assert.equal(mixer.voice.enabled, false);
    console.log('✓ Test 3 passed: Batch Resource Mixer exposes all 8 independent resource channels.');
  }

  // Test 4: Random (no_immediate_repeat) & Rotation (round_robin) rules
  {
    const randRes = resolveMixerSlotBatchAssignments({
      slot: 'music',
      slotConfig: {
        ...createDefaultMixerSlotConfig(true, 'no_immediate_repeat', ''),
        poolChoiceIds: ['m1', 'm2', 'm3'],
      },
      availableChoiceIds: ['m1', 'm2', 'm3'],
      batchCount: 10,
      seed: 9,
    });
    assert.equal(randRes.assignments.length, 10);
    for (let i = 1; i < randRes.assignments.length; i++) {
      assert.notEqual(
        randRes.assignments[i],
        randRes.assignments[i - 1],
        'no_immediate_repeat must avoid consecutive identical resources when pool > 1'
      );
    }

    const rotRes = resolveMixerSlotBatchAssignments({
      slot: 'lut',
      slotConfig: {
        ...createDefaultMixerSlotConfig(true, 'round_robin', ''),
        poolChoiceIds: ['l1', 'l2', 'l3'],
      },
      availableChoiceIds: ['l1', 'l2', 'l3'],
      batchCount: 6,
      seed: 1,
    });
    assert.equal(rotRes.assignments.length, 6);
    const l1Count = rotRes.assignments.filter((x) => x === 'l1').length;
    const l2Count = rotRes.assignments.filter((x) => x === 'l2').length;
    const l3Count = rotRes.assignments.filter((x) => x === 'l3').length;
    assert.equal(l1Count, 2);
    assert.equal(l2Count, 2);
    assert.equal(l3Count, 2);
    console.log('✓ Test 4 passed: Random minimizes consecutive repeats and Rotation distributes evenly.');
  }

  // Test 5: Manual Distribution exact counts (15 videos: Brand 8, Sale1 4, Sale2 3) & strict mismatch blocking (NO auto-rescale)
  {
    const exactRes = resolveMixerSlotBatchAssignments({
      slot: 'overlay',
      slotConfig: {
        ...createDefaultMixerSlotConfig(true, 'weighted_distribution', ''),
        poolChoiceIds: ['ov_brand', 'ov_sale1', 'ov_sale2'],
        weightedItems: [
          { choiceId: 'ov_brand', label: 'Overlay Brand', count: 8 },
          { choiceId: 'ov_sale1', label: 'Overlay Sale 1', count: 4 },
          { choiceId: 'ov_sale2', label: 'Overlay Sale 2', count: 3 },
        ],
      },
      availableChoiceIds: ['ov_brand', 'ov_sale1', 'ov_sale2'],
      batchCount: 15,
      seed: 3,
    });
    assert.equal(exactRes.mismatch, undefined);
    assert.equal(exactRes.assignments.filter((x) => x === 'ov_brand').length, 8);
    assert.equal(exactRes.assignments.filter((x) => x === 'ov_sale1').length, 4);
    assert.equal(exactRes.assignments.filter((x) => x === 'ov_sale2').length, 3);

    // Mismatch case: sum = 12 vs batchCount = 15 -> must emit mismatch & NOT scale up!
    const badRes = resolveMixerSlotBatchAssignments({
      slot: 'overlay',
      slotConfig: {
        ...createDefaultMixerSlotConfig(true, 'weighted_distribution', ''),
        poolChoiceIds: ['ov_brand', 'ov_sale1'],
        weightedItems: [
          { choiceId: 'ov_brand', label: 'Overlay Brand', count: 8 },
          { choiceId: 'ov_sale1', label: 'Overlay Sale 1', count: 4 },
        ],
      },
      availableChoiceIds: ['ov_brand', 'ov_sale1'],
      batchCount: 15,
      seed: 3,
    });
    assert.ok(badRes.mismatch, 'Must report exact mismatch when weighted sum != batchCount');
    assert.equal(badRes.mismatch?.expected, 15);
    assert.equal(badRes.mismatch?.assigned, 12);
    assert.equal(badRes.mismatch?.delta, -3);
    console.log('✓ Test 5 passed: Manual Distribution enforces exact counts and blocks mismatches without auto-rescaling.');
  }

  // Test 6: Missing resource ID must NOT silently substitute another resource
  {
    const missingRes = resolveMixerSlotBatchAssignments({
      slot: 'overlay',
      slotConfig: {
        ...createDefaultMixerSlotConfig(true, 'manual', 'ov_deleted_id'),
        poolChoiceIds: ['ov_deleted_id'],
      },
      availableChoiceIds: ['ov_real_1'],
      batchCount: 3,
      seed: 1,
    });
    assert.deepEqual(missingRes.assignments, ['', '', '']);
    assert.ok(missingRes.warnings.length > 0, 'Should emit missing resource warning');
    console.log('✓ Test 6 passed: Missing resource never silently substitutes another asset.');
  }

  // Test 7: Frozen locked assignments persistence, single-slot reroll, and bulk apply
  {
    const mixer = createDefaultBatchResourceMixerConfig();
    mixer.intro = { ...createDefaultMixerSlotConfig(true, 'round_robin', ''), poolChoiceIds: ['i1', 'i2'] };
    mixer.lut = { ...createDefaultMixerSlotConfig(true, 'no_immediate_repeat', ''), poolChoiceIds: ['l1', 'l2', 'l3'] };
    mixer.overlay = { ...createDefaultMixerSlotConfig(true, 'round_robin', ''), poolChoiceIds: ['mv1', 'mv2'] };

    const pools = {
      introIds: ['i1', 'i2'],
      outroIds: [],
      lutIds: ['l1', 'l2', 'l3'],
      musicIds: ['m1'],
      titleIds: [],
      motionTitleIds: [],
      overlayIds: ['mv1', 'mv2'],
      voiceIds: [],
    };

    const locked1 = buildLockedAssignmentsMap({
      mixer,
      batchCount: 5,
      seed: 1,
      pools,
    });

    // Reloading with preserveExisting keeps exact values even if seed changes
    const reloaded = buildLockedAssignmentsMap({
      mixer,
      batchCount: 5,
      seed: 999,
      pools,
      existingLocked: locked1.lockedAssignments,
      preserveExisting: true,
    });
    assert.deepEqual(reloaded.lockedAssignments, locked1.lockedAssignments);

    // Reroll single slot 'lut' leaves 'intro' and 'overlay' completely unchanged
    const afterLutReroll = rerollSingleSlotAssignments({
      slot: 'lut',
      mixer,
      batchCount: 5,
      seed: 77,
      pools,
      currentLocked: locked1.lockedAssignments,
    });
    for (let i = 0; i < 5; i++) {
      assert.equal(afterLutReroll.lockedAssignments[i].intro, locked1.lockedAssignments[i].intro);
      assert.equal(afterLutReroll.lockedAssignments[i].overlay, locked1.lockedAssignments[i].overlay);
    }

    // Bulk apply only updates selected indices
    const afterBulk = applyBulkAssignmentToVideos({
      currentLocked: afterLutReroll.lockedAssignments,
      videoIndices: [1, 3],
      slot: 'overlay',
      choiceId: 'mv2',
    });
    assert.equal(afterBulk[1].overlay, 'mv2');
    assert.equal(afterBulk[3].overlay, 'mv2');
    assert.equal(afterBulk[0].overlay, afterLutReroll.lockedAssignments[0].overlay);
    console.log('✓ Test 7 passed: Locked assignments remain stable, slot reroll is isolated, and bulk apply works.');
  }

  // Test 8: Idempotent legacy MasterProfile + RhythmProfile migration & safe rollback
  {
    clearMemoryProfileStoreForTests();
    const now = Date.now();
    const legacyMaster: LegacyMasterProfileRecord = {
      id: 'legacy_master_1',
      name: 'Brand Master Old',
      groups: {
        cutRhythm: { cutMode: 'random_cuts', targetDurationSec: 32, minCutSec: 0.8, maxCutSec: 2.2 },
        colorLut: { enabled: true, choiceId: 'lut_warm', intensity: 0.8 },
        audio: { enabled: true, choiceId: 'bgm_1', volume: 0.7 },
        intro: { enabled: true, choiceId: 'intro_1' },
      } as LegacyMasterProfileRecord['groups'],
      variants: [
        { id: 'v1', aspectRatio: '9:16', enabled: true },
        { id: 'v2', aspectRatio: '16:9', enabled: true },
      ],
    };
    const legacyRhythm: RhythmProfileItem[] = [
      {
        id: 'rhy_1',
        name: 'Rhythm Old',
        pattern: '1-1.5-2-2.5',
        totalDuration: 7,
        createdAt: now,
        updatedAt: now,
      },
    ];

    const directMig = migrateLegacyProfilesToEditingProfiles({
      legacyMasters: [legacyMaster],
      legacyRhythms: legacyRhythm,
    });
    assert.ok(directMig.profiles.length >= 2);
    assert.equal(directMig.extractedResourcePresets.length, 1);
    assert.equal(directMig.extractedResourcePresets[0].colorLut?.choiceId, 'lut_warm');

    const run1 = await runIdempotentEditingProfileMigration(legacyRhythm, [legacyMaster]);
    const hasBackup = await loadHasProfileMigrationBackup();
    assert.equal(hasBackup, true);
    const run2 = await runIdempotentEditingProfileMigration(legacyRhythm, [legacyMaster]);
    assert.equal(run1.profiles.length, run2.profiles.length, 'Idempotent migration must not duplicate');

    const rollback = await rollbackProfileMigration();
    assert.equal(rollback.restoredLegacy.length, 1);
    assert.ok(DEFAULT_EDITING_PROFILES.length >= 3);
    console.log('✓ Test 8 passed: Legacy MasterProfile + RhythmProfile migration & rollback work cleanly.');
  }

  // Test 9: End-to-end buildSuperBatchCompositionPlans with 4-group assets + EditingProfile + 9-channel Mixer
  {
    const now = Date.now();
    const pool = makeFootagePool();
    const superAssets: SuperAssetRecord[] = pool.map((p) => ({
      id: p.id,
      group: p.group,
      name: p.name,
      mimeType: 'video/mp4',
      size: 2048,
      duration: p.duration,
      objectUrl: `blob:test/${p.id}`,
      tags: [],
      note: '',
      markedRanges: [],
      sourceOrigin: 'local',
      createdAt: now,
      updatedAt: now,
    }));

    const ep = createDefaultEditingProfile({
      id: 'ep_e2e_1',
      name: 'E2E Profile',
      duration: { mode: 'fixed', fixedSec: 12, minSec: 12, maxSec: 12 },
      cutRhythm: { minCutSec: 1.5, maxCutSec: 3.0, pattern: 'steady_rhythm', muteOriginalAudio: true },
      aspectRatios: { '9:16': true, '16:9': false, '4:5': false },
    });

    const introPool: BatchIntroOutroOption[] = [
      {
        choiceId: 'intro_a',
        kind: 'intro',
        label: 'Intro A',
        duration: 2.0,
        sourceType: 'brand_asset',
        mediaAsset: makeDummyMediaAsset('intro_a', 'Intro A', 'video', 2.0),
      },
    ];
    const outroPool: BatchIntroOutroOption[] = [
      {
        choiceId: 'outro_a',
        kind: 'outro',
        label: 'Outro A',
        duration: 2.5,
        sourceType: 'brand_asset',
        mediaAsset: makeDummyMediaAsset('outro_a', 'Outro A', 'video', 2.5),
      },
    ];
    const musicPool: BatchMusicOption[] = [
      {
        choiceId: 'bgm_a',
        label: 'BGM A',
        sourceType: 'brand_asset',
        mediaAsset: makeDummyMediaAsset('bgm_a', 'BGM A', 'audio', 45),
      },
    ];
    const voicePool: BatchMusicOption[] = [
      {
        choiceId: 'voice_a',
        label: 'Voice A',
        sourceType: 'project_media',
        mediaAsset: makeDummyMediaAsset('voice_a', 'Voice A', 'audio', 10),
      },
    ];
    const overlayPool: BatchOverlayOption[] = [
      {
        choiceId: 'ovl_png_1',
        label: 'Overlay PNG 1',
        sourceType: 'brand_asset',
        duration: 5,
        isVideo: false,
        mediaAsset: makeDummyMediaAsset('ovl_png_1', 'ovl_png_1.png', 'image', 5),
      },
      {
        choiceId: 'mov_fx_1',
        label: 'Light Leak MOV',
        sourceType: 'brand_asset',
        duration: 4,
        isVideo: true,
        mediaAsset: makeDummyMediaAsset('mov_fx_1', 'light_leak.mov', 'video', 4),
      },
    ];
    const lutPool: BatchLutOption[] = [
      {
        choiceId: 'lut_1',
        label: 'LUT Warm',
        description: 'Warm cinematic test LUT',
        sourceType: 'builtin',
        lut: {
          id: 'lut_1',
          name: 'LUT Warm',
          title: 'LUT Warm',
          size: 17,
          domainMin: [0, 0, 0],
          domainMax: [1, 1, 1],
          data: new Float32Array(0),
          fileSize: 0,
          createdAt: now,
        },
      },
    ];

    const mixer = createDefaultBatchResourceMixerConfig();
    mixer.intro = { ...createDefaultMixerSlotConfig(true, 'manual', 'intro_a') };
    mixer.outro = { ...createDefaultMixerSlotConfig(true, 'manual', 'outro_a') };
    mixer.lut = { ...createDefaultMixerSlotConfig(true, 'manual', 'lut_1') };
    mixer.music = { ...createDefaultMixerSlotConfig(true, 'manual', 'bgm_a') };
    mixer.title = { ...createDefaultMixerSlotConfig(true, 'manual', 'tpl_1') };
    mixer.motionTitle = { ...createDefaultMixerSlotConfig(true, 'manual', 'mt_1') };
    mixer.overlay = { ...createDefaultMixerSlotConfig(true, 'manual', 'ovl_png_1') };
    mixer.voice = { ...createDefaultMixerSlotConfig(true, 'manual', 'voice_a') };

    const e2eConfig: SuperEditorBatchConfig = {
      aspectRatio: '9:16',
      exportResolution: '1080p',
      batchNamePrefix: 'E2E_Batch',
      videoCount: 3,
      autoDownloadEach: false,
      profileMode: 'manual',
      prefer25to45Profiles: true,
      selectedProfileIds: [ep.id],
      selectedEditingProfileIds: [ep.id],
      customRhythmProfiles: [],
      allocationPresetId: 'balanced_showcase',
      customWeights: { brand: 25, broll: 20, product: 30, production: 25 },
      muteOriginalAudio: true,
      avoidDuplicateAcrossBatch: true,
      resourceMixer: mixer,
      introMode: 'manual',
      introChoiceId: 'intro_a',
      introSourceScope: 'library',
      outroMode: 'manual',
      outroChoiceId: 'outro_a',
      outroSourceScope: 'library',
      musicMode: 'manual',
      musicChoiceId: 'bgm_a',
      musicSourceScope: 'library',
      musicTimelineMode: 'full_video',
      musicCustomStartAnchor: 'from_0',
      musicStartSec: 0,
      musicEndMode: 'to_end',
      musicEndSec: 30,
      musicFadeInSec: 0.2,
      musicFadeOutSec: 0.4,
      musicVolume: 0.75,
      autoSmartTrimMusic: true,
      titleEnabled: true,
      titleMode: 'single',
      titleLine1: 'SẢN PHẨM MỚI',
      titleLine2: 'CHẤT LƯỢNG CAO',
      titleContentBank: [],
      titleTemplateId: 'tpl_1',
      titleRandomTemplateIds: [],
      titleStartMode: 'after_intro',
      titleOffsetSec: 0.4,
      titleDurationSec: 3.5,
      titleX: 50,
      titleY: 75,
      titleMaxWidthPercent: 80,
      titleAnimationPreset: 'fade_up',
      overlayEnabled: true,
      overlayMode: 'single',
      overlayChoiceId: 'ovl_png_1',
      overlayRandomChoiceIds: [],
      overlaySourceScope: 'library',
      overlayTimingMode: 'after_intro',
      overlayOffsetSec: 0,
      overlayEndMode: 'before_outro',
      overlayDurationSec: 4,
      overlayRepeatMode: 'once',
      overlayRepeatIntervalSec: 5,
      overlayX: 50,
      overlayY: 50,
      overlayScale: 100,
      overlayOpacity: 0.85,
      overlayBlendMode: 'source-over',
      overlayRotation: 0,
      lutEnabled: true,
      lutMode: 'single',
      lutChoiceId: 'lut_1',
      lutRandomChoiceIds: [],
      lutSourceScope: 'library',
      lutIntensity: 0.7,
      lutApplyScope: 'body_only',
      lutStartSec: 0,
      lutEndMode: 'to_end',
      lutEndSec: 30,
      lutAdjustments: { ...DEFAULT_COLOR_ADJUSTMENTS },
      introOverridesByIndex: {},
      outroOverridesByIndex: {},
      musicOverridesByIndex: {},
      titleOverridesByIndex: {},
      overlayOverridesByIndex: {},
      lutOverridesByIndex: {},
      videoMetaOverridesByIndex: {},
      selectedPlatforms: ['tiktok'],
      contentOptions: { ...DEFAULT_SUPER_CONTENT_OPTIONS },
    };

    const result = buildSuperBatchCompositionPlans({
      assets: superAssets,
      editingProfiles: [ep],
      config: e2eConfig,
      introPool,
      outroPool,
      musicPool,
      overlayPool,
      lutPool,
      voicePool,
      titleTemplateIds: ['tpl_1'],
      titleTemplateNamesById: { tpl_1: 'Title One' },
      motionTitleTemplateIds: ['mt_1'],
      motionTitleNamesById: { mt_1: 'Motion Title One' },
      planSeed: 5,
      overrideCount: 3,
    });

    assert.equal(result.errors.length, 0);
    assert.equal(result.plans.length, 3);
    for (const p of result.plans) {
      assert.equal(p.introChoiceId, 'intro_a');
      assert.equal(p.outroChoiceId, 'outro_a');
      assert.equal(p.lutChoiceId, 'lut_1');
      assert.equal(p.musicChoiceId, 'bgm_a');
      assert.equal(p.titleTemplateId, 'tpl_1');
      assert.equal(p.motionTitleTemplateId, 'mt_1');
      assert.equal(p.overlayChoiceId, 'ovl_png_1');
      assert.equal(p.voiceChoiceId, 'voice_a');
      assert.ok(p.bodyDuration >= 11.5 && p.bodyDuration <= 12.5);
    }
    console.log('✓ Test 9 passed: End-to-end Super Batch planning resolves EditingProfile body + all 8 Mixer channels.');

    // Test 10: Random Profile selection from entire active library (random_all) avoids consecutive duplicates & responds to planSeed
    const ep2 = createDefaultEditingProfile({
      id: 'ep_e2e_2',
      name: 'E2E Profile 2',
      duration: { mode: 'fixed', fixedSec: 15, minSec: 15, maxSec: 15 },
      aspectRatios: { '9:16': true, '16:9': false, '4:5': false },
    });
    const ep3 = createDefaultEditingProfile({
      id: 'ep_e2e_3',
      name: 'E2E Profile 3',
      duration: { mode: 'fixed', fixedSec: 10, minSec: 10, maxSec: 10 },
      aspectRatios: { '9:16': true, '16:9': false, '4:5': false },
    });
    const randomAllCfg: SuperEditorBatchConfig = {
      ...e2eConfig,
      videoCount: 8,
      profileMode: 'auto',
      editingProfilePickMode: 'random_all',
      selectedEditingProfileIds: [],
    };
    const resRandA = buildSuperBatchCompositionPlans({
      assets: superAssets,
      editingProfiles: [ep, ep2, ep3],
      config: randomAllCfg,
      introPool,
      outroPool,
      musicPool,
      overlayPool,
      lutPool,
      voicePool,
      titleTemplateIds: ['tpl_1'],
      titleTemplateNamesById: { tpl_1: 'Title One' },
      motionTitleTemplateIds: ['mt_1'],
      motionTitleNamesById: { mt_1: 'Motion Title One' },
      planSeed: 11,
      overrideCount: 8,
    });
    assert.equal(resRandA.plans.length, 8);
    const usedIds = new Set(resRandA.plans.map((p) => p.editingProfileId));
    assert.ok(usedIds.size >= 2, 'random_all should sample multiple profiles across the active library');
    for (let i = 1; i < resRandA.plans.length; i++) {
      assert.notEqual(
        resRandA.plans[i].editingProfileId,
        resRandA.plans[i - 1].editingProfileId,
        'random_all should avoid identical consecutive profiles when pool >= 2'
      );
    }
    const resRandB = buildSuperBatchCompositionPlans({
      assets: superAssets,
      editingProfiles: [ep, ep2, ep3],
      config: randomAllCfg,
      introPool,
      outroPool,
      musicPool,
      overlayPool,
      lutPool,
      voicePool,
      titleTemplateIds: ['tpl_1'],
      titleTemplateNamesById: { tpl_1: 'Title One' },
      motionTitleTemplateIds: ['mt_1'],
      motionTitleNamesById: { mt_1: 'Motion Title One' },
      planSeed: 99,
      overrideCount: 8,
    });
    const seqA = resRandA.plans.map((p) => p.editingProfileId).join(',');
    const seqB = resRandB.plans.map((p) => p.editingProfileId).join(',');
    assert.notEqual(seqA, seqB, 'Changing planSeed should yield a new random profile sequence');
    console.log('✓ Test 10 passed: Random Profile from library distributes across pool without consecutive repeats.');
  }

  // Silence unused import lint check by calling resolveBatchResourceAssignmentsForBatch quickly
  const batchAssign = resolveBatchResourceAssignmentsForBatch({
    mixer: createDefaultBatchResourceMixerConfig(),
    batchCount: 2,
    seed: 1,
    pools: {
      introIds: ['shared_default'],
      outroIds: ['shared_default'],
      lutIds: [],
      musicIds: [],
      titleIds: [],
      motionTitleIds: [],
      overlayIds: [],
      voiceIds: [],
    },
  });
  assert.equal(batchAssign.perVideo.length, 2);

  console.log('\nALL PROFILE & MIXER ENGINE TESTS PASSED!');
}

runAllTests().catch((err) => {
  console.error('Test failed:', err);
  process.exit(1);
});
