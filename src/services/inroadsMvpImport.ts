import {
  readAnticipateDefinition,
  writeAnticipateDefinition,
} from '@/activities/anticipateDefinition'
import {
  readInroadsMvpDefinition,
  writeInroadsMvpDefinition,
  writeInroadsMvpEnglishTextReference,
} from '@/activities/inroadsMvpDefinition'
import { readProcessDefinition, writeProcessDefinition } from '@/activities/processDefinition'
import { readSeeDefinition, writeSeeDefinition } from '@/activities/seeDefinition'
import { services } from '@/app/container'
import { mergeResultsChrome } from '@/lib/lesson/resultsChrome'
import {
  INROADS_MVP_CHILD_TAG,
  createDefaultInroadsMvpDefinition,
  type InroadsMvpDefinition,
} from '@/types/inroadsMvp'
import {
  AUDIO_SLOT_IDS,
  IMAGE_SLOT_IDS,
  LIBRARY_ONLY_SLOTS,
  SLOT_FOLDER_LABELS,
  TEMPLATE_FOLDER_SLOT_IDS,
  WORKBOOK_REPLACE_ID,
  fileMatchesSlot,
  isLandscapeVideoSlot,
  isVttName,
  landscapeSlotFor,
  mediaKindForSlot,
  portraitSlotId,
  slotSupportsCaptions,
  type CopyField,
  type ReplaceSlotId,
  type SlotMediaKind,
  type VideoSlotId,
} from '@/lib/inroadsMvp/packageSpec'
import {
  parseImportWorkbook,
  type ImportedQuestionRow,
  type ParsedImportPackage,
} from '@/lib/inroadsMvp/parseImportPackage'
import { loadActivityOrThrow } from '@/services/createInroadsMvp'
import type { ActivityDefinition } from '@/types/activity'
import {
  buildPersistableAnticipateDefinition,
  createDefaultAnticipateDefinition,
  createEmptyAnticipateSegment,
  type AnticipateDefinition,
} from '@/types/anticipate'
import type { MediaClipMetadata, MediaRef } from '@/types/media'
import { mediaAssetDisplayName, mediaClipMetadataHasContent } from '@/types/media'
import {
  buildPersistableProcessDefinition,
  createDefaultProcessDefinition,
  createEmptyProcessSegment,
  type ProcessDefinition,
  type ProcessSegment,
} from '@/types/process'
import {
  answersWithFixedPoints,
  createAnswerOption,
  emptyQuestionBank,
  explanationWhenFromUnknown,
  type ProcessQuestionBank,
  type ProcessSurveyQuestion,
} from '@/types/questions'
import { createDefaultSeeDefinition, createEmptySeeHazard, DEFAULT_OBSERVE_RESULT_COPY, type SeeDefinition } from '@/types/see'
import {
  readIntroductionDefinition,
  writeIntroductionDefinition,
} from '@/activities/introductionDefinition'

export type InroadsMvpOccupancy = {
  introMedia: boolean
  observeMedia: boolean
  observeQuestions: boolean
  processMedia: boolean
  processQuestions: boolean
  anticipateMedia: boolean
  anticipateQuestions: boolean
}

export function occupancyHasContent(occupancy: InroadsMvpOccupancy): boolean {
  return Object.values(occupancy).some(Boolean)
}

export async function inspectInroadsMvpOccupancy(
  parentId: string,
): Promise<InroadsMvpOccupancy> {
  const parent = await loadActivityOrThrow(parentId)
  const mvp = readInroadsMvpDefinition(parent)
  if (!mvp) throw new Error('Inroads MVP definition was not found')

  const see = readSeeDefinition(await loadActivityOrThrow(mvp.seeActivityId))
  const process = readProcessDefinition(await loadActivityOrThrow(mvp.processActivityId))
  const anticipate = readAnticipateDefinition(
    await loadActivityOrThrow(mvp.anticipateActivityId),
  )

  return {
    introMedia: Boolean(mvp.introMedia?.media_asset_id),
    observeMedia: Boolean(see.media?.media_asset_id),
    observeQuestions: see.hazards.some(
      (hazard) => hazard.questions.questions.length > 0,
    ),
    processMedia: process.segments.some((segment) => Boolean(segment.media?.media_asset_id)),
    processQuestions: process.segments.some((segment) => segment.questions.questions.length > 0),
    anticipateMedia: anticipate.segments.some((segment) =>
      Boolean(segment.media?.media_asset_id),
    ),
    anticipateQuestions: anticipate.segments.some(
      (segment) => segment.questions.questions.length > 0,
    ),
  }
}

export type ImportProgressFn = (message: string) => void

export type ImportPackageReport = {
  uploadedSlots: VideoSlotId[]
  libraryOnlySlots: VideoSlotId[]
  metadataSaved: number
  warnings: string[]
  unusedFiles: string[]
}

function toQuestion(row: ImportedQuestionRow): ProcessSurveyQuestion {
  const answerOptions = row.answers.map((answer) => createAnswerOption(answer.text, 0))
  if (row.kind === 'theory') {
    while (answerOptions.length < 3) answerOptions.push(createAnswerOption('', 0))
  }
  const answers = answersWithFixedPoints(answerOptions, row.correctIndex)
  const explanationWhen = explanationWhenFromUnknown(
    row.explanationWhen,
    row.kind,
    row.showExplanation ?? undefined,
  )
  return {
    id: crypto.randomUUID(),
    kind: row.kind,
    questionText: row.questionText,
    answers,
    correctIndex: row.correctIndex,
    explanation: row.explanation,
    correctExplanation: row.correctExplanation,
    explanationWhen,
    showExplanation: explanationWhen !== 'never',
  }
}

function bankFor(
  rows: ImportedQuestionRow[],
  section: 'observe' | 'process' | 'anticipate',
  segment: 1 | 2,
  fallback: ProcessQuestionBank = emptyQuestionBank(),
): ProcessQuestionBank {
  const questions = rows
    .filter((row) => row.section === section && row.segment === segment)
    .map(toQuestion)
  return questions.length > 0 ? { version: 2, questions } : fallback
}

async function uploadSlot(
  activityId: string,
  slot: VideoSlotId,
  file: File,
  onProgress: ImportProgressFn | undefined,
  metadata?: MediaClipMetadata,
): Promise<{ media: MediaRef; durationMs: number }> {
  onProgress?.(`Uploading ${slot}…`)
  const asset = IMAGE_SLOT_IDS.includes(slot)
    ? await services.media.uploadImage(activityId, file, metadata)
    : AUDIO_SLOT_IDS.includes(slot)
      ? await services.media.uploadAudio(activityId, file, metadata)
      : await services.media.uploadVideo(activityId, file, metadata)
  return {
    media: { media_asset_id: asset.id },
    durationMs: asset.durationMs && asset.durationMs > 0 ? asset.durationMs : 0,
  }
}

async function uploadCaptionsSlot(
  activityId: string,
  slot: VideoSlotId,
  file: File,
  onProgress: ImportProgressFn | undefined,
): Promise<MediaRef> {
  onProgress?.(`Uploading captions for ${SLOT_FOLDER_LABELS[slot]}…`)
  const asset = await services.media.uploadCaptions(activityId, file)
  return { media_asset_id: asset.id }
}

function captionsFor(
  uploadedCaptions: Partial<Record<VideoSlotId, MediaRef>>,
  slot: VideoSlotId,
  fallback: MediaRef | null | undefined,
): MediaRef | null {
  return uploadedCaptions[slot] ?? fallback ?? null
}

function patchProcess(
  current: ProcessDefinition,
  payload: ParsedImportPackage,
  uploaded: Partial<Record<VideoSlotId, { media: MediaRef; durationMs: number }>>,
  uploadedCaptions: Partial<Record<VideoSlotId, MediaRef>> = {},
): ProcessDefinition {
  const copy = payload.copy.process ?? {}
  const enableThird = Boolean(uploaded['process-3'])
  const segment1: ProcessSegment = {
    ...(current.segments[0] ?? createEmptyProcessSegment()),
    media: uploaded['process-1']?.media ?? current.segments[0]?.media ?? null,
    captions: null,
    landscapeMedia:
      uploaded['process-1-landscape']?.media ?? current.segments[0]?.landscapeMedia ?? null,
    durationMs: uploaded['process-1']?.durationMs ?? current.segments[0]?.durationMs ?? 0,
    questions: bankFor(
      payload.questions,
      'process',
      1,
      current.segments[0]?.questions ?? emptyQuestionBank(),
    ),
  }
  const working: ProcessDefinition = {
    ...current,
    instructionText: importedCopyField(copy, 'instruction', current.instructionText),
    instructionPill: importedCopyField(
      copy,
      'instruction_pill',
      current.instructionPill,
    ),
    instructionDesktopText: importedCopyField(
      copy,
      'instruction_desktop',
      current.instructionDesktopText,
    ),
    secondInstructionText: importedCopyField(
      copy,
      'second_instruction',
      current.secondInstructionText,
    ),
    secondInstructionPill: importedCopyField(
      copy,
      'second_instruction_pill',
      current.secondInstructionPill,
    ),
    secondSegmentScoreThreshold: 100,
    segments: [
      segment1,
      {
        ...(current.segments[1] ?? createEmptyProcessSegment()),
        media: uploaded['process-2']?.media ?? current.segments[1]?.media ?? null,
        captions: captionsFor(uploadedCaptions, 'process-2', current.segments[1]?.captions),
        landscapeMedia:
          uploaded['process-2-landscape']?.media ?? current.segments[1]?.landscapeMedia ?? null,
        durationMs: uploaded['process-2']?.durationMs ?? current.segments[1]?.durationMs ?? 0,
        questions: bankFor(
          payload.questions,
          'process',
          2,
          current.segments[1]?.questions ?? emptyQuestionBank(),
        ),
      },
      {
        ...(current.segments[2] ?? createEmptyProcessSegment()),
        media: uploaded['process-3']?.media ?? current.segments[2]?.media ?? null,
        captions: null,
        landscapeMedia: current.segments[2]?.landscapeMedia ?? null,
        durationMs: uploaded['process-3']?.durationMs ?? current.segments[2]?.durationMs ?? 0,
        questions: emptyQuestionBank(),
      },
    ],
  }
  return buildPersistableProcessDefinition(working, true, enableThird)
}

function patchAnticipate(
  current: AnticipateDefinition,
  payload: ParsedImportPackage,
  uploaded: Partial<Record<VideoSlotId, { media: MediaRef; durationMs: number }>>,
  uploadedCaptions: Partial<Record<VideoSlotId, MediaRef>> = {},
): AnticipateDefinition {
  const copy = payload.copy.anticipate ?? {}
  const enableThird = Boolean(uploaded['anticipate-3'])
  const working: AnticipateDefinition = {
    ...current,
    instructionText: importedCopyField(copy, 'instruction', current.instructionText),
    instructionPill: importedCopyField(
      copy,
      'instruction_pill',
      current.instructionPill,
    ),
    instructionDesktopText: importedCopyField(
      copy,
      'instruction_desktop',
      current.instructionDesktopText,
    ),
    secondInstructionText: importedCopyField(
      copy,
      'second_instruction',
      current.secondInstructionText,
    ),
    secondInstructionPill: importedCopyField(
      copy,
      'second_instruction_pill',
      current.secondInstructionPill,
    ),
    secondSegmentScoreThreshold: 100,
    segments: [
      {
        ...(current.segments[0] ?? createEmptyAnticipateSegment()),
        media: uploaded['anticipate-1']?.media ?? current.segments[0]?.media ?? null,
        captions: null,
        landscapeMedia:
          uploaded['anticipate-1-landscape']?.media ?? current.segments[0]?.landscapeMedia ?? null,
        durationMs: uploaded['anticipate-1']?.durationMs ?? current.segments[0]?.durationMs ?? 0,
        questions: bankFor(
          payload.questions,
          'anticipate',
          1,
          current.segments[0]?.questions ?? emptyQuestionBank(),
        ),
      },
      {
        ...(current.segments[1] ?? createEmptyAnticipateSegment()),
        media: uploaded['anticipate-2']?.media ?? current.segments[1]?.media ?? null,
        captions: captionsFor(uploadedCaptions, 'anticipate-2', current.segments[1]?.captions),
        landscapeMedia:
          uploaded['anticipate-2-landscape']?.media ?? current.segments[1]?.landscapeMedia ?? null,
        durationMs: uploaded['anticipate-2']?.durationMs ?? current.segments[1]?.durationMs ?? 0,
        questions: bankFor(
          payload.questions,
          'anticipate',
          2,
          current.segments[1]?.questions ?? emptyQuestionBank(),
        ),
      },
      {
        ...(current.segments[2] ?? createEmptyAnticipateSegment()),
        media: uploaded['anticipate-3']?.media ?? current.segments[2]?.media ?? null,
        captions: null,
        landscapeMedia: current.segments[2]?.landscapeMedia ?? null,
        durationMs: uploaded['anticipate-3']?.durationMs ?? current.segments[2]?.durationMs ?? 0,
        questions: emptyQuestionBank(),
      },
    ],
  }
  return buildPersistableAnticipateDefinition(working, true, enableThird)
}

function firstFilled(...values: Array<string | undefined | null>): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value
  }
  return ''
}

function importedCopyField(
  copy: Partial<Record<CopyField, string>>,
  field: CopyField,
  fallback: string,
): string {
  return field in copy ? (copy[field] ?? '') : fallback
}

function patchSee(
  current: SeeDefinition,
  payload: ParsedImportPackage,
  uploaded: Partial<Record<VideoSlotId, { media: MediaRef; durationMs: number }>>,
  uploadedCaptions: Partial<Record<VideoSlotId, MediaRef>> = {},
): SeeDefinition {
  const copy = payload.copy.observe ?? {}
  const meta = payload.mediaMetadata['observe-1']
  const xlsManeuver = firstFilled(copy.maneuver, meta?.maneuver)
  const xlsRoadway = firstFilled(copy.roadway, meta?.roadway)
  const xlsDensity = firstFilled(copy.traffic_density, meta?.trafficDensity)
  const xlsTimeOfDay = firstFilled(copy.time_of_day, meta?.timeOfDay)
  const xlsRoadConditions = firstFilled(copy.road_conditions, meta?.roadConditions)
  const xlsExplanation = firstFilled(copy.hazard_explanation, meta?.hazardExplanation)
  const durationSeconds =
    uploaded['observe-1'] && uploaded['observe-1'].durationMs > 0
      ? uploaded['observe-1'].durationMs / 1000
      : current.duration
  const observeQuestions = bankFor(
    payload.questions,
    'observe',
    1,
    current.hazards[0]?.questions ?? emptyQuestionBank(),
  )
  const hasObserveDetails = Boolean(
    uploaded['observe-coaching'] ||
      uploadedCaptions['observe-coaching'] ||
      uploaded['observe-coaching-landscape'] ||
      uploaded['observe-explanation'] ||
      observeQuestions.questions.length ||
      copy.hazard_name ||
      copy.core_competency ||
      xlsExplanation ||
      xlsManeuver ||
      xlsRoadway ||
      xlsDensity ||
      xlsTimeOfDay ||
      xlsRoadConditions ||
      meta?.hazardName ||
      meta?.coreCompetency ||
      copy.second_instruction ||
      copy.second_instruction_pill,
  )
  let hazards = current.hazards
  if (hasObserveDetails) {
    const first = hazards[0] ?? createEmptySeeHazard(1, 0, durationSeconds || 10)
    hazards = [
      {
        ...first,
        name: meta?.hazardName || copy.hazard_name || first.name,
        hazardType: meta?.coreCompetency || copy.core_competency || first.hazardType,
        explanation: xlsExplanation || first.explanation,
        explanationImage: uploaded['observe-explanation']?.media ?? first.explanationImage,
        missedVideo: uploaded['observe-coaching']?.media ?? first.missedVideo,
        missedVideoCaptions: captionsFor(
          uploadedCaptions,
          'observe-coaching',
          first.missedVideoCaptions,
        ),
        missedVideoLandscape:
          uploaded['observe-coaching-landscape']?.media ?? first.missedVideoLandscape,
        instructionText: importedCopyField(
          copy,
          'second_instruction',
          first.instructionText,
        ),
        instructionPill: importedCopyField(
          copy,
          'second_instruction_pill',
          first.instructionPill,
        ),
        maneuver: xlsManeuver || first.maneuver,
        roadway: xlsRoadway || first.roadway,
        trafficDensity: xlsDensity || first.trafficDensity,
        timeOfDay: xlsTimeOfDay || first.timeOfDay,
        roadConditions: xlsRoadConditions || first.roadConditions,
        questions: observeQuestions,
      },
      ...hazards.slice(1),
    ]
  }
  return {
    ...current,
    media: uploaded['observe-1']?.media ?? current.media,
    duration: durationSeconds,
    instructionText: importedCopyField(copy, 'instruction', current.instructionText),
    instructionPill: importedCopyField(copy, 'instruction_pill', current.instructionPill),
    instructionDesktopText: importedCopyField(
      copy,
      'instruction_desktop',
      current.instructionDesktopText,
    ),
    introAudio: uploaded['observe-summary-audio']?.media ?? current.introAudio,
    maneuver: xlsManeuver || current.maneuver,
    roadway: xlsRoadway || current.roadway,
    trafficDensity: xlsDensity || current.trafficDensity,
    timeOfDay: xlsTimeOfDay || current.timeOfDay,
    roadConditions: xlsRoadConditions || current.roadConditions,
    resultCopy: {
      successResult: importedCopyField(
        copy,
        'success_result',
        current.resultCopy?.successResult ?? DEFAULT_OBSERVE_RESULT_COPY.successResult,
      ),
      failScreen: importedCopyField(
        copy,
        'fail_screen',
        current.resultCopy?.failScreen ?? DEFAULT_OBSERVE_RESULT_COPY.failScreen,
      ),
      twoAttempts: importedCopyField(
        copy,
        '2_attempts',
        current.resultCopy?.twoAttempts ?? DEFAULT_OBSERVE_RESULT_COPY.twoAttempts,
      ),
      threeAttempts: importedCopyField(
        copy,
        '3_attempts',
        current.resultCopy?.threeAttempts ?? DEFAULT_OBSERVE_RESULT_COPY.threeAttempts,
      ),
      timeOut: importedCopyField(
        copy,
        'time_out',
        current.resultCopy?.timeOut ?? DEFAULT_OBSERVE_RESULT_COPY.timeOut,
      ),
      missed1Attempt: importedCopyField(
        copy,
        'missed_1_attempt',
        current.resultCopy?.missed1Attempt ?? DEFAULT_OBSERVE_RESULT_COPY.missed1Attempt,
      ),
      missed2Attempt: importedCopyField(
        copy,
        'missed_2_attempts',
        importedCopyField(
          copy,
          'missed_2_attempt',
          current.resultCopy?.missed2Attempt ?? DEFAULT_OBSERVE_RESULT_COPY.missed2Attempt,
        ),
      ),
      noClicksRemain: importedCopyField(
        copy,
        'no_clicks_remain',
        current.resultCopy?.noClicksRemain ?? DEFAULT_OBSERVE_RESULT_COPY.noClicksRemain,
      ),
    },
    hazards,
  }
}

const BLANK_RESULT_COPY = {
  successResult: '',
  failScreen: '',
  twoAttempts: '',
  threeAttempts: '',
  timeOut: '',
  missed1Attempt: '',
  missed2Attempt: '',
  noClicksRemain: '',
}

/** Text-only English comparison built from a lesson workbook. Media is ignored. */
export function buildEnglishReferenceFromWorkbook(payload: ParsedImportPackage): {
  title: string
  description: string
  mvp: InroadsMvpDefinition
  see: SeeDefinition
  process: ProcessDefinition
  anticipate: AnticipateDefinition
} {
  const lesson = payload.lesson
  const mvp: InroadsMvpDefinition = {
    ...createDefaultInroadsMvpDefinition('', '', ''),
    country: lesson.country.trim(),
    language: lesson.language.trim() || 'English',
    languageTag: lesson.languageTag.trim(),
    lessonTitle: lesson.cardTitle?.trim() || lesson.title.trim(),
    activityTemplate: lesson.template ?? '',
    landingText: lesson.landingText ?? '',
    tagline: lesson.tagline ?? '',
    lessonCompetency: lesson.lessonCompetency ?? '',
    sectionCompetencies: {
      observe: lesson.observeCompetency ?? '',
      process: lesson.processCompetency ?? '',
      anticipate: lesson.anticipateCompetency ?? '',
    },
    landingVoiceover: lesson.landingVoiceover ?? '',
    playerCopy: lesson.playerCopy,
    sku: lesson.sku ?? '',
    buttonLabel: lesson.button ?? '',
    submitLabel: lesson.submit ?? '',
    exampleButtonLabel: lesson.exampleButton ?? '',
    demoButtonLabel: lesson.demoButton ?? '',
    challengePassedLabel: lesson.challengePassed ?? '',
    challengeFailedLabel: lesson.challengeFailed ?? '',
    maneuverLabel: lesson.maneuverHeading ?? '',
    roadwayLabel: lesson.roadwayHeading ?? '',
    trafficDensityLabel: lesson.trafficDensityHeading ?? '',
    timeOfDayLabel: lesson.timeOfDayHeading ?? '',
    roadConditionsLabel: lesson.roadConditionsHeading ?? '',
    ptsLabel: lesson.pts ?? '',
    detectionLabel: lesson.detection ?? '',
    accuracyLabel: lesson.accuracy ?? '',
    coachingLabel: lesson.coaching ?? '',
    q1Label: lesson.q1 ?? '',
    q2Label: lesson.q2 ?? '',
    q3Label: lesson.q3 ?? '',
    q4Label: lesson.q4 ?? '',
    observeLabel: lesson.observation ?? '',
    processLabel: lesson.processSection ?? '',
    anticipateLabel: lesson.anticipation ?? '',
    resultsChrome: mergeResultsChrome(
      createDefaultInroadsMvpDefinition('', '', '').resultsChrome,
      lesson.resultsChrome,
    ),
  }
  const see = patchSee(
    {
      ...createDefaultSeeDefinition(),
      instructionText: '',
      instructionPill: '',
      instructionDesktopText: '',
      resultCopy: { ...BLANK_RESULT_COPY },
    },
    payload,
    {},
  )
  const process = patchProcess(
    {
      ...createDefaultProcessDefinition(),
      instructionText: '',
      instructionPill: '',
      instructionDesktopText: '',
      secondInstructionText: '',
      secondInstructionPill: '',
    },
    payload,
    {},
  )
  const anticipate = patchAnticipate(
    {
      ...createDefaultAnticipateDefinition(),
      instructionText: '',
      instructionPill: '',
      instructionDesktopText: '',
      secondInstructionText: '',
      secondInstructionPill: '',
    },
    payload,
    {},
  )
  return {
    title: lesson.title.trim(),
    description: lesson.description.trim(),
    mvp,
    see,
    process,
    anticipate,
  }
}

function activityIdForSlot(
  slot: VideoSlotId,
  parentId: string,
  seeId: string,
  processId: string,
  anticipateId: string,
): string {
  if (slot === 'intro' || slot === 'preview-image') return parentId
  if (slot.startsWith('observe')) return seeId
  if (slot.startsWith('process')) return processId
  return anticipateId
}

function mediaIdForSlot(
  slot: VideoSlotId,
  uploaded: Partial<Record<VideoSlotId, { media: MediaRef; durationMs: number }>>,
  mvpIntro: MediaRef | null,
  see: SeeDefinition,
  process: ProcessDefinition,
  anticipate: AnticipateDefinition,
  previewImage: MediaRef | null = null,
): string | null {
  const uploadedId = uploaded[slot]?.media.media_asset_id
  if (uploadedId) return uploadedId
  if (slot === 'preview-image') return previewImage?.media_asset_id ?? null
  if (slot === 'intro') return mvpIntro?.media_asset_id ?? null
  if (slot === 'observe-1') return see.media?.media_asset_id ?? null
  if (slot === 'observe-summary-audio') return see.introAudio?.media_asset_id ?? null
  if (slot === 'observe-coaching') return see.hazards[0]?.missedVideo?.media_asset_id ?? null
  if (slot === 'observe-coaching-landscape') {
    return see.hazards[0]?.missedVideoLandscape?.media_asset_id ?? null
  }
  if (slot === 'observe-explanation') {
    return see.hazards[0]?.explanationImage?.media_asset_id ?? null
  }
  if (slot === 'process-1') return process.segments[0]?.media?.media_asset_id ?? null
  if (slot === 'process-1-landscape') return process.segments[0]?.landscapeMedia?.media_asset_id ?? null
  if (slot === 'process-2') return process.segments[1]?.media?.media_asset_id ?? null
  if (slot === 'process-2-landscape') return process.segments[1]?.landscapeMedia?.media_asset_id ?? null
  if (slot === 'process-3') return process.segments[2]?.media?.media_asset_id ?? null
  if (slot === 'anticipate-1') return anticipate.segments[0]?.media?.media_asset_id ?? null
  if (slot === 'anticipate-1-landscape') {
    return anticipate.segments[0]?.landscapeMedia?.media_asset_id ?? null
  }
  if (slot === 'anticipate-2') return anticipate.segments[1]?.media?.media_asset_id ?? null
  if (slot === 'anticipate-2-landscape') {
    return anticipate.segments[1]?.landscapeMedia?.media_asset_id ?? null
  }
  if (slot === 'anticipate-3') return anticipate.segments[2]?.media?.media_asset_id ?? null
  return null
}

export type InroadsMvpSlotFile = {
  slot: ReplaceSlotId
  label: string
  kind: SlotMediaKind | 'workbook'
  hasFile: boolean
  filename: string | null
}

function workbookSlotFile(filename = 'Lesson, questions, and metadata'): InroadsMvpSlotFile {
  return {
    slot: WORKBOOK_REPLACE_ID,
    label: 'lesson.xlsx',
    kind: 'workbook',
    hasFile: true,
    filename,
  }
}

export async function listInroadsMvpSlotFiles(
  parentId: string,
): Promise<InroadsMvpSlotFile[]> {
  const parent = await loadActivityOrThrow(parentId)
  const mvp = readInroadsMvpDefinition(parent)
  if (!mvp) throw new Error('Inroads MVP definition was not found')

  const see = readSeeDefinition(await loadActivityOrThrow(mvp.seeActivityId))
  const process = readProcessDefinition(await loadActivityOrThrow(mvp.processActivityId))
  const anticipate = readAnticipateDefinition(
    await loadActivityOrThrow(mvp.anticipateActivityId),
  )
  const uploaded = {}

  const rows: InroadsMvpSlotFile[] = []
  for (const slot of TEMPLATE_FOLDER_SLOT_IDS) {
    const mediaId = mediaIdForSlot(
      slot,
      uploaded,
      mvp.introMedia,
      see,
      process,
      anticipate,
      mvp.previewImage,
    )
    let filename: string | null = null
    if (mediaId) {
      try {
        filename = mediaAssetDisplayName(await services.media.getAsset(mediaId))
      } catch {
        filename = 'Attached file'
      }
    }
    rows.push({
      slot,
      label: SLOT_FOLDER_LABELS[slot],
      kind: mediaKindForSlot(slot),
      hasFile: Boolean(mediaId),
      filename,
    })
    const landscape = landscapeSlotFor(slot)
    if (!landscape) continue
    const landscapeId = mediaIdForSlot(
      landscape,
      uploaded,
      mvp.introMedia,
      see,
      process,
      anticipate,
      mvp.previewImage,
    )
    let landscapeName: string | null = null
    if (landscapeId) {
      try {
        landscapeName = mediaAssetDisplayName(await services.media.getAsset(landscapeId))
      } catch {
        landscapeName = 'Attached file'
      }
    }
    rows.push({
      slot: landscape,
      label: SLOT_FOLDER_LABELS[landscape],
      kind: mediaKindForSlot(landscape),
      hasFile: Boolean(landscapeId),
      filename: landscapeName,
    })
  }
  return [workbookSlotFile(), ...rows]
}

export async function replaceInroadsMvpSlotFile(
  parentId: string,
  slot: VideoSlotId,
  file: File,
  onProgress?: ImportProgressFn,
): Promise<InroadsMvpSlotFile> {
  const parent = await loadActivityOrThrow(parentId)
  const mvp = readInroadsMvpDefinition(parent)
  if (!mvp) throw new Error('Inroads MVP definition was not found')

  const seeActivity = await loadActivityOrThrow(mvp.seeActivityId)
  const processActivity = await loadActivityOrThrow(mvp.processActivityId)
  const anticipateActivity = await loadActivityOrThrow(mvp.anticipateActivityId)
  const see = readSeeDefinition(seeActivity)
  const process = readProcessDefinition(processActivity)
  const anticipate = readAnticipateDefinition(anticipateActivity)
  const activityId = activityIdForSlot(
    slot,
    parentId,
    mvp.seeActivityId,
    mvp.processActivityId,
    mvp.anticipateActivityId,
  )

  if (isVttName(file.name) || file.type.toLowerCase() === 'text/vtt') {
    if (!slotSupportsCaptions(slot)) {
      throw new Error(`Captions are not supported for ${SLOT_FOLDER_LABELS[slot]}.`)
    }
    const captions = await uploadCaptionsSlot(activityId, slot, file, onProgress)
    onProgress?.('Saving…')
    if (slot === 'intro') {
      await saveIntroCaptions(mvp, captions, onProgress)
    } else if (slot.startsWith('observe')) {
      await services.persistence.save(
        writeSeeDefinition(seeActivity, applySeeSlotCaptions(see, slot, captions)),
      )
    } else if (slot.startsWith('process')) {
      await services.persistence.save(
        writeProcessDefinition(
          processActivity,
          applySegmentSlotCaptions(process, slot, captions, createEmptyProcessSegment),
        ),
      )
    } else {
      await services.persistence.save(
        writeAnticipateDefinition(
          anticipateActivity,
          applySegmentSlotCaptions(
            anticipate,
            slot,
            captions,
            createEmptyAnticipateSegment,
          ),
        ),
      )
    }
    return {
      slot,
      label: SLOT_FOLDER_LABELS[slot],
      kind: mediaKindForSlot(slot),
      hasFile: true,
      filename: file.name,
    }
  }

  if (!fileMatchesSlot(slot, file)) {
    throw new Error(
      `Choose a ${mediaKindForSlot(slot)} file for ${SLOT_FOLDER_LABELS[slot]}.`,
    )
  }

  const existingId = mediaIdForSlot(
    slot,
    {},
    mvp.introMedia,
    see,
    process,
    anticipate,
    mvp.previewImage,
  )
  let metadata: MediaClipMetadata | undefined
  if (existingId) {
    try {
      const existing = await services.media.getAsset(existingId)
      if (mediaClipMetadataHasContent(existing.metadata)) {
        metadata = existing.metadata
      }
    } catch {
      metadata = undefined
    }
  }

  const uploaded = await uploadSlot(activityId, slot, file, onProgress, metadata)

  onProgress?.('Saving…')
  if (slot === 'preview-image') {
    await services.persistence.save(
      writeInroadsMvpDefinition(parent, { ...mvp, previewImage: uploaded.media }),
    )
  } else if (slot === 'intro') {
    await services.persistence.save(
      writeInroadsMvpDefinition(parent, { ...mvp, introMedia: uploaded.media }),
    )
    await saveIntroMedia(mvp, uploaded.media, onProgress)
  } else if (slot.startsWith('observe')) {
    await services.persistence.save(
      writeSeeDefinition(seeActivity, applySeeSlotMedia(see, slot, uploaded)),
    )
  } else if (slot.startsWith('process')) {
    await services.persistence.save(
      writeProcessDefinition(
        processActivity,
        applySegmentSlotMedia(process, slot, uploaded, createEmptyProcessSegment),
      ),
    )
  } else {
    await services.persistence.save(
      writeAnticipateDefinition(
        anticipateActivity,
        applySegmentSlotMedia(
          anticipate,
          slot,
          uploaded,
          createEmptyAnticipateSegment,
        ),
      ),
    )
  }

  return {
    slot,
    label: SLOT_FOLDER_LABELS[slot],
    kind: mediaKindForSlot(slot),
    hasFile: true,
    filename: file.name,
  }
}

async function saveIntroCaptions(
  mvp: InroadsMvpDefinition,
  captions: MediaRef,
  onProgress?: ImportProgressFn,
): Promise<void> {
  if (!mvp.introductionActivityId) {
    onProgress?.(
      'Intro captions uploaded — link a Stand Alone Video to use them in playback.',
    )
    return
  }
  const introActivity = await loadActivityOrThrow(mvp.introductionActivityId)
  const intro = readIntroductionDefinition(introActivity)
  await services.persistence.save(
    writeIntroductionDefinition(introActivity, { ...intro, introCaptions: captions }),
  )
}

async function saveIntroMedia(
  mvp: InroadsMvpDefinition,
  media: MediaRef,
  onProgress?: ImportProgressFn,
): Promise<void> {
  if (!mvp.introductionActivityId) return
  const introActivity = await loadActivityOrThrow(mvp.introductionActivityId)
  const intro = readIntroductionDefinition(introActivity)
  await services.persistence.save(
    writeIntroductionDefinition(introActivity, { ...intro, introMedia: media }),
  )
  onProgress?.('Updated linked Stand Alone Video.')
}

async function saveEnglishTextReference(
  parentId: string,
  fileName: string,
  payload: ParsedImportPackage,
): Promise<void> {
  const built = buildEnglishReferenceFromWorkbook(payload)
  const parent = await loadActivityOrThrow(parentId)
  await services.persistence.save(
    writeInroadsMvpEnglishTextReference(parent, {
      fileName,
      title: built.title,
      description: built.description,
      mvp: built.mvp,
      see: built.see,
      process: built.process,
      anticipate: built.anticipate,
    }),
  )
}

export async function replaceInroadsMvpWorkbook(
  parentId: string,
  file: File,
  onProgress?: ImportProgressFn,
): Promise<{ file: InroadsMvpSlotFile; report: ImportPackageReport }> {
  onProgress?.('Reading lesson.xlsx…')
  const payload = await parseImportWorkbook(file, 'upload')
  const textPayload = await parseImportWorkbook(file, 'text')
  const report = await importInroadsMvpPackage(parentId, payload, onProgress)
  await saveEnglishTextReference(parentId, file.name, textPayload)
  return { file: workbookSlotFile(file.name), report }
}

function applySeeSlotMedia(
  current: SeeDefinition,
  slot: VideoSlotId,
  uploaded: { media: MediaRef; durationMs: number },
  captions?: MediaRef | null,
): SeeDefinition {
  if (slot === 'observe-1') {
    return {
      ...current,
      media: uploaded.media,
      duration:
        uploaded.durationMs > 0 ? uploaded.durationMs / 1000 : current.duration,
    }
  }
  if (slot === 'observe-summary-audio') {
    return { ...current, introAudio: uploaded.media }
  }
  const first = current.hazards[0] ?? createEmptySeeHazard(1, 0, current.duration || 10)
  const nextFirst =
    slot === 'observe-coaching' || slot === 'observe-coaching-landscape'
      ? {
          ...first,
          ...(slot === 'observe-coaching-landscape'
            ? { missedVideoLandscape: uploaded.media }
            : {
                missedVideo: uploaded.media,
                missedVideoCaptions:
                  captions !== undefined ? captions : first.missedVideoCaptions,
              }),
        }
      : { ...first, explanationImage: uploaded.media }
  return { ...current, hazards: [nextFirst, ...current.hazards.slice(1)] }
}

function applySeeSlotCaptions(
  current: SeeDefinition,
  slot: VideoSlotId,
  captions: MediaRef,
): SeeDefinition {
  if (slot === 'observe-coaching') {
    const first = current.hazards[0] ?? createEmptySeeHazard(1, 0, current.duration || 10)
    return {
      ...current,
      hazards: [{ ...first, missedVideoCaptions: captions }, ...current.hazards.slice(1)],
    }
  }
  return current
}

function segmentIndexForSlot(slot: VideoSlotId): number {
  const base = portraitSlotId(slot)
  if (base.endsWith('-3')) return 2
  if (base.endsWith('-2')) return 1
  return 0
}

function applySegmentSlotMedia<
  T extends {
    segments: Array<{
      media: MediaRef | null
      captions?: MediaRef | null
      landscapeMedia?: MediaRef | null
      durationMs: number
    }>
  },
>(
  current: T,
  slot: VideoSlotId,
  uploaded: { media: MediaRef; durationMs: number },
  empty: () => T['segments'][number],
  captions?: MediaRef | null,
): T {
  const index = segmentIndexForSlot(slot)
  const segments = [...current.segments]
  while (segments.length <= index) segments.push(empty())
  const existing = segments[index]
  segments[index] = isLandscapeVideoSlot(slot)
    ? {
        ...existing,
        landscapeMedia: uploaded.media,
      }
    : {
        ...existing,
        media: uploaded.media,
        captions: captions !== undefined ? captions : existing.captions ?? null,
        durationMs: uploaded.durationMs > 0 ? uploaded.durationMs : existing.durationMs,
      }
  return { ...current, segments }
}

function applySegmentSlotCaptions<
  T extends {
    segments: Array<{ captions?: MediaRef | null }>
  },
>(
  current: T,
  slot: VideoSlotId,
  captions: MediaRef,
  empty: () => T['segments'][number],
): T {
  const index = segmentIndexForSlot(slot)
  const segments = [...current.segments]
  while (segments.length <= index) segments.push(empty())
  const existing = segments[index]
  segments[index] = { ...existing, captions }
  return { ...current, segments }
}

export async function importInroadsMvpPackage(
  parentId: string,
  payload: ParsedImportPackage,
  onProgress?: ImportProgressFn,
): Promise<ImportPackageReport> {
  const warnings = [...payload.warnings]
  const parent = await loadActivityOrThrow(parentId)
  const mvp = readInroadsMvpDefinition(parent)
  if (!mvp) throw new Error('Inroads MVP definition was not found')

  const seeActivity = await loadActivityOrThrow(mvp.seeActivityId)
  const processActivity = await loadActivityOrThrow(mvp.processActivityId)
  const anticipateActivity = await loadActivityOrThrow(mvp.anticipateActivityId)

  const lessonTitle =
    payload.lesson.cardTitle?.trim() || payload.lesson.title.trim() || mvp.lessonTitle.trim()

  const uploaded: Partial<Record<VideoSlotId, { media: MediaRef; durationMs: number }>> = {}
  const uploadedCaptions: Partial<Record<VideoSlotId, MediaRef>> = {}
  const uploadedSlots: VideoSlotId[] = []
  const libraryOnlySlots: VideoSlotId[] = []

  const slots = Object.keys(payload.videos) as VideoSlotId[]
  const uploadFailures: string[] = []
  for (const slot of slots) {
    const file = payload.videos[slot]?.file
    if (!file) continue
    const activityId = activityIdForSlot(
      slot,
      parentId,
      mvp.seeActivityId,
      mvp.processActivityId,
      mvp.anticipateActivityId,
    )
    try {
      uploaded[slot] = await uploadSlot(
        activityId,
        slot,
        file,
        onProgress,
        payload.mediaMetadata[slot],
      )
      uploadedSlots.push(slot)
      if (LIBRARY_ONLY_SLOTS.includes(slot)) {
        libraryOnlySlots.push(slot)
        warnings.push(
          'Observe Coaching Video was added to the Observe media library. Attach it when you add a hazard.',
        )
      }
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Upload failed'
      uploadFailures.push(`${slot}: ${message}`)
    }
  }

  const captionSlots = Object.keys(payload.captions) as VideoSlotId[]
  for (const slot of captionSlots) {
    const file = payload.captions[slot]?.file
    if (!file) continue
    const activityId = activityIdForSlot(
      slot,
      parentId,
      mvp.seeActivityId,
      mvp.processActivityId,
      mvp.anticipateActivityId,
    )
    try {
      uploadedCaptions[slot] = await uploadCaptionsSlot(activityId, slot, file, onProgress)
      if (!uploadedSlots.includes(slot)) uploadedSlots.push(slot)
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Captions upload failed'
      uploadFailures.push(`${slot} captions: ${message}`)
    }
  }

  if (uploadFailures.length > 0 && uploadedSlots.length === 0 && slots.length > 0) {
    throw new Error(`Videos were found in the zip but none could be uploaded. ${uploadFailures.join(' ')}`)
  }
  warnings.push(...uploadFailures)

  onProgress?.('Saving Observe…')
  const nextSee = writeSeeDefinition(
    seeActivity,
    patchSee(readSeeDefinition(seeActivity), payload, uploaded, uploadedCaptions),
  )
  if (lessonTitle) {
    nextSee.metadata.title = `${lessonTitle} · Observe`
  }
  if (!nextSee.metadata.tags.includes(INROADS_MVP_CHILD_TAG)) {
    nextSee.metadata.tags = [...nextSee.metadata.tags, INROADS_MVP_CHILD_TAG]
  }
  await services.persistence.save(nextSee)

  onProgress?.('Saving Process…')
  const nextProcess = writeProcessDefinition(
    processActivity,
    patchProcess(readProcessDefinition(processActivity), payload, uploaded, uploadedCaptions),
  )
  if (lessonTitle) {
    nextProcess.metadata.title = `${lessonTitle} · Process`
  }
  if (!nextProcess.metadata.tags.includes(INROADS_MVP_CHILD_TAG)) {
    nextProcess.metadata.tags = [...nextProcess.metadata.tags, INROADS_MVP_CHILD_TAG]
  }
  await services.persistence.save(nextProcess)

  onProgress?.('Saving Anticipate…')
  const nextAnticipate = writeAnticipateDefinition(
    anticipateActivity,
    patchAnticipate(
      readAnticipateDefinition(anticipateActivity),
      payload,
      uploaded,
      uploadedCaptions,
    ),
  )
  if (lessonTitle) {
    nextAnticipate.metadata.title = `${lessonTitle} · Anticipate`
  }
  if (!nextAnticipate.metadata.tags.includes(INROADS_MVP_CHILD_TAG)) {
    nextAnticipate.metadata.tags = [...nextAnticipate.metadata.tags, INROADS_MVP_CHILD_TAG]
  }
  await services.persistence.save(nextAnticipate)

  onProgress?.('Saving lesson…')
  let nextParent: ActivityDefinition = writeInroadsMvpDefinition(parent, {
    ...mvp,
    introMedia: uploaded.intro?.media ?? mvp.introMedia,
    previewImage: uploaded['preview-image']?.media ?? mvp.previewImage,
    introShowOnFirstVisitOnly:
      payload.lesson.introFirstVisit ?? mvp.introShowOnFirstVisitOnly,
    country: payload.lesson.country.trim() || mvp.country,
    language: payload.lesson.language.trim() || mvp.language,
    languageTag: payload.lesson.languageTag.trim() || mvp.languageTag,
    sku: payload.lesson.sku != null ? payload.lesson.sku : mvp.sku,
    activityTemplate:
      payload.lesson.template != null ? payload.lesson.template : mvp.activityTemplate,
    landingText: payload.lesson.landingText != null ? payload.lesson.landingText : mvp.landingText,
    tagline: payload.lesson.tagline != null ? payload.lesson.tagline : mvp.tagline,
    lessonCompetency:
      payload.lesson.lessonCompetency != null
        ? payload.lesson.lessonCompetency
        : mvp.lessonCompetency,
    sectionCompetencies: {
      observe:
        payload.lesson.observeCompetency != null
          ? payload.lesson.observeCompetency
          : mvp.sectionCompetencies.observe,
      process:
        payload.lesson.processCompetency != null
          ? payload.lesson.processCompetency
          : mvp.sectionCompetencies.process,
      anticipate:
        payload.lesson.anticipateCompetency != null
          ? payload.lesson.anticipateCompetency
          : mvp.sectionCompetencies.anticipate,
    },
    landingVoiceover:
      payload.lesson.landingVoiceover != null
        ? payload.lesson.landingVoiceover
        : mvp.landingVoiceover,
    playerCopy:
      Object.keys(payload.lesson.playerCopy).length > 0
        ? { ...mvp.playerCopy, ...payload.lesson.playerCopy }
        : mvp.playerCopy,
    buttonLabel: payload.lesson.button != null ? payload.lesson.button : mvp.buttonLabel,
    submitLabel: payload.lesson.submit != null ? payload.lesson.submit : mvp.submitLabel,
    exampleButtonLabel:
      payload.lesson.exampleButton != null ? payload.lesson.exampleButton : mvp.exampleButtonLabel,
    demoButtonLabel:
      payload.lesson.demoButton != null ? payload.lesson.demoButton : mvp.demoButtonLabel,
    challengePassedLabel:
      payload.lesson.challengePassed != null
        ? payload.lesson.challengePassed
        : mvp.challengePassedLabel,
    challengeFailedLabel:
      payload.lesson.challengeFailed != null
        ? payload.lesson.challengeFailed
        : mvp.challengeFailedLabel,
    maneuverLabel:
      payload.lesson.maneuverHeading != null ? payload.lesson.maneuverHeading : mvp.maneuverLabel,
    roadwayLabel:
      payload.lesson.roadwayHeading != null ? payload.lesson.roadwayHeading : mvp.roadwayLabel,
    trafficDensityLabel:
      payload.lesson.trafficDensityHeading != null
        ? payload.lesson.trafficDensityHeading
        : mvp.trafficDensityLabel,
    timeOfDayLabel:
      payload.lesson.timeOfDayHeading != null ? payload.lesson.timeOfDayHeading : mvp.timeOfDayLabel,
    roadConditionsLabel:
      payload.lesson.roadConditionsHeading != null
        ? payload.lesson.roadConditionsHeading
        : mvp.roadConditionsLabel,
    ptsLabel: payload.lesson.pts != null ? payload.lesson.pts : mvp.ptsLabel,
    detectionLabel: payload.lesson.detection != null ? payload.lesson.detection : mvp.detectionLabel,
    accuracyLabel: payload.lesson.accuracy != null ? payload.lesson.accuracy : mvp.accuracyLabel,
    coachingLabel: payload.lesson.coaching != null ? payload.lesson.coaching : mvp.coachingLabel,
    q1Label: payload.lesson.q1 != null ? payload.lesson.q1 : mvp.q1Label,
    q2Label: payload.lesson.q2 != null ? payload.lesson.q2 : mvp.q2Label,
    q3Label: payload.lesson.q3 != null ? payload.lesson.q3 : mvp.q3Label,
    q4Label: payload.lesson.q4 != null ? payload.lesson.q4 : mvp.q4Label,
    observeLabel: payload.lesson.observation != null ? payload.lesson.observation : mvp.observeLabel,
    processLabel:
      payload.lesson.processSection != null ? payload.lesson.processSection : mvp.processLabel,
    anticipateLabel:
      payload.lesson.anticipation != null ? payload.lesson.anticipation : mvp.anticipateLabel,
    lessonTitle: lessonTitle || mvp.lessonTitle,
    resultsChrome: mergeResultsChrome(mvp.resultsChrome, payload.lesson.resultsChrome),
  })
  if (payload.lesson.description) {
    nextParent.metadata.description = payload.lesson.description
  }
  await services.persistence.save(nextParent)

  if (uploaded.intro?.media || uploadedCaptions.intro) {
    onProgress?.('Updating Stand Alone Video…')
    if (uploaded.intro?.media) {
      await saveIntroMedia(mvp, uploaded.intro.media)
    }
    if (uploadedCaptions.intro) {
      await saveIntroCaptions(mvp, uploadedCaptions.intro, onProgress)
    }
  }

  onProgress?.('Saving media metadata…')
  const seeSaved = readSeeDefinition(nextSee)
  const processSaved = readProcessDefinition(nextProcess)
  const anticipateSaved = readAnticipateDefinition(nextAnticipate)
  const savedMvp = readInroadsMvpDefinition(nextParent)
  let metadataSaved = 0
  for (const [slot, meta] of Object.entries(payload.mediaMetadata) as Array<
    [VideoSlotId, MediaClipMetadata]
  >) {
    if (!mediaClipMetadataHasContent(meta)) continue
    const mediaId = mediaIdForSlot(
      slot,
      uploaded,
      savedMvp?.introMedia ?? mvp.introMedia,
      seeSaved,
      processSaved,
      anticipateSaved,
      savedMvp?.previewImage ?? mvp.previewImage,
    )
    if (!mediaId) continue
    try {
      await services.media.updateAssetMetadata(mediaId, meta)
      metadataSaved += 1
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Failed to save metadata'
      warnings.push(`${slot}: ${message}`)
    }
  }
  const metadataRows = Object.values(payload.mediaMetadata).filter(
    (meta) => meta && mediaClipMetadataHasContent(meta),
  ).length
  if (metadataRows > 0 && metadataSaved === 0) {
    warnings.push(
      'The Metadata sheet was read, but none of it could be saved onto the media files yet. Import media first, then replace lesson.xlsx if needed.',
    )
  }

  if (payload.englishText) {
    await saveEnglishTextReference(parentId, payload.workbookFileName || 'lesson.xlsx', {
      ...payload.englishText,
      videos: {},
      captions: {},
      warnings: [],
      unusedFiles: [],
    })
  }

  return {
    uploadedSlots,
    libraryOnlySlots,
    metadataSaved,
    warnings,
    unusedFiles: payload.unusedFiles,
  }
}
