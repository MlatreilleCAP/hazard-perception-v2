import { readAnticipateDefinition } from '@/activities/anticipateDefinition'
import {
  readInroadsMvpDefinition,
  readInroadsMvpEnglishTextReference,
} from '@/activities/inroadsMvpDefinition'
import { readProcessDefinition } from '@/activities/processDefinition'
import { readSeeDefinition } from '@/activities/seeDefinition'
import { services } from '@/app/container'
import {
  buildImportFolderZip,
  buildSampleImportTemplateZip,
  buildWorkbookBytes,
  defaultImportWorkbookContent,
  slugForFilename,
  type ImportWorkbookContent,
  type ImportZipFolderFile,
  type ImportZipRootFile,
} from '@/lib/inroadsMvp/buildImportTemplate'
import { hazardTriggerFile } from '@/lib/inroadsMvp/hazardTriggerExport'
import { lessonVersionKey } from '@/lib/inroadsMvp/lessonVersions'
import {
  canonicalizeLessonCountry,
  canonicalizeLessonLanguage,
  SLOT_FOLDER_LABELS,
  TEMPLATE_FOLDER_SLOT_IDS,
  landscapeSlotFor,
  mediaKindForSlot,
  slotSupportsCaptions,
  withLandscapeSuffix,
  withPortraitSuffix,
  type VideoSlotId,
} from '@/lib/inroadsMvp/packageSpec'
import {
  DEFAULT_LESSON_BUTTON_LABEL,
  DEFAULT_LESSON_CHALLENGE_FAILED_LABEL,
  DEFAULT_LESSON_CHALLENGE_PASSED_LABEL,
  DEFAULT_LESSON_EXAMPLE_BUTTON_LABEL,
  DEFAULT_LESSON_RESULTS_LABELS,
  DEFAULT_LESSON_SUBMIT_LABEL,
  DEFAULT_OBSERVE_SUMMARY_HEADINGS,
} from '@/lib/lesson/buttonLabel'
import { loadActivityOrThrow } from '@/services/createInroadsMvp'
import {
  DEFAULT_ANTICIPATE_INSTRUCTION_PILL,
  type AnticipateDefinition,
} from '@/types/anticipate'
import type { ActivityDefinition } from '@/types/activity'
import { isInroadsMvpActivity, type InroadsMvpDefinition } from '@/types/inroadsMvp'
import { mediaAssetDisplayName } from '@/types/media'
import {
  DEFAULT_PROCESS_INSTRUCTION_PILL,
  type ProcessDefinition,
} from '@/types/process'
import {
  configuredSurveyQuestions,
  type ProcessQuestionBank,
  type ProcessSurveyQuestion,
} from '@/types/questions'
import {
  DEFAULT_SEE_INSTRUCTION_PILL,
  type SeeDefinition,
} from '@/types/see'

export type ExportLessonTemplateOptions = {
  includeMedia?: boolean
  /** Queue downloads of a published lesson pack the published snapshot. */
  source?: 'draft' | 'published'
  onProgress?: (message: string) => void
}

export async function exportInroadsMvpTemplateZip(parentId?: string): Promise<Blob> {
  if (!parentId) return buildImportFolderZip()
  return (await exportLessonTemplateZip(parentId)).blob
}

export async function exportSampleInroadsMvpTemplateZip(): Promise<Blob> {
  return buildSampleImportTemplateZip()
}

const WORKBOOK_MIME =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

/** Observe tap zones for this lesson version, as a standalone JSON file. */
export async function exportLessonHazardTriggers(
  parentId: string,
  source: 'draft' | 'published' = 'draft',
): Promise<{ blob: Blob; filename: string }> {
  const packed = await lessonHazardTriggerFile(parentId, source)
  return {
    blob: new Blob([packed.json], { type: 'application/json' }),
    filename: packed.filename,
  }
}

async function lessonHazardTriggerFile(
  parentId: string,
  source: 'draft' | 'published',
): Promise<{ filename: string; json: string }> {
  const parent = await loadLessonForExport(parentId, source)
  const mvp = readInroadsMvpDefinition(parent)
  if (!mvp) throw new Error('Inroads MVP definition was not found')
  const see = readSeeDefinition(await loadLessonForExport(mvp.seeActivityId, source))
  const title = mvp.lessonTitle.trim() || parent.metadata.title
  const file = hazardTriggerFile({
    title,
    country: canonicalizeLessonCountry(mvp.country),
    language: canonicalizeLessonLanguage(mvp.language),
    hazards: see.hazards,
  })
  return {
    filename: `${slugForFilename(title)}-triggers.json`,
    json: `${JSON.stringify(file, null, 2)}\n`,
  }
}

export async function exportLessonWorkbook(
  parentId: string,
  options: { onProgress?: (message: string) => void } = {},
): Promise<{ blob: Blob; filename: string }> {
  options.onProgress?.('Building workbook…')
  const packed = await buildLessonWorkbookBytes(parentId)
  return {
    blob: workbookBlob(packed.bytes),
    filename: `${slugForFilename(packed.upload.title)}.xlsx`,
  }
}

export async function exportSampleLessonWorkbook(): Promise<Blob> {
  return workbookBlob(await buildWorkbookBytes(defaultImportWorkbookContent()))
}

function workbookBlob(bytes: Uint8Array): Blob {
  return new Blob([bytes.slice()], { type: WORKBOOK_MIME })
}

export async function exportLessonTemplateZip(
  parentId: string,
  options: ExportLessonTemplateOptions = {},
): Promise<{ blob: Blob; filename: string }> {
  const includeMedia = options.includeMedia === true
  const source = options.source ?? 'draft'
  options.onProgress?.(includeMedia ? 'Building workbook…' : 'Building template…')
  const packed = await buildLessonWorkbookBytes(parentId, source)
  const content = packed.upload
  const bytes = packed.bytes
  const folderFiles = includeMedia
    ? await collectLessonMediaFiles(parentId, source, options.onProgress)
    : []
  const rootFiles: ImportZipRootFile[] = []
  if (includeMedia) {
    options.onProgress?.('Packing hazard triggers…')
    const triggers = await lessonHazardTriggerFile(parentId, source)
    rootFiles.push({ filename: triggers.filename, data: triggers.json })
  }
  const suffix = includeMedia ? 'package' : 'template'
  return {
    blob: await buildImportFolderZip(bytes, folderFiles, rootFiles),
    filename: `${slugForFilename(content.title)}-${suffix}.zip`,
  }
}

async function collectLessonMediaFiles(
  parentId: string,
  source: 'draft' | 'published',
  onProgress?: (message: string) => void,
): Promise<ImportZipFolderFile[]> {
  const parent = await loadLessonForExport(parentId, source)
  const mvp = readInroadsMvpDefinition(parent)
  if (!mvp) throw new Error('Inroads MVP definition was not found')

  const see = readSeeDefinition(await loadLessonForExport(mvp.seeActivityId, source))
  const process = readProcessDefinition(await loadLessonForExport(mvp.processActivityId, source))
  const anticipate = readAnticipateDefinition(
    await loadLessonForExport(mvp.anticipateActivityId, source),
  )
  const files: ImportZipFolderFile[] = []
  for (const folderSlot of TEMPLATE_FOLDER_SLOT_IDS) {
    const slots = [folderSlot, landscapeSlotFor(folderSlot)].filter(
      (slot): slot is VideoSlotId => slot != null,
    )
    for (const slot of slots) {
    const folder = SLOT_FOLDER_LABELS[folderSlot]
    const landscape = slot !== folderSlot
    const mediaId = mediaIdForSlot(slot, mvp, see, process, anticipate)
    let mediaBasename = ''
    if (mediaId) {
      onProgress?.(`Packing ${landscape ? `${folder} (_PC_web)` : folder}…`)
      try {
        const asset = await services.media.getAsset(mediaId)
        const packedName = safeZipFilename(mediaAssetDisplayName(asset), `${slot}-media`)
        const filename = landscape
          ? withLandscapeSuffix(packedName)
          : mediaKindForSlot(slot) === 'video'
            ? withPortraitSuffix(packedName)
            : packedName
        mediaBasename = filename.replace(/\.[^.]+$/, '')
        files.push({
          folder,
          filename,
          data: await services.media.getBlob(mediaId),
        })
      } catch (cause) {
        throw new Error(
          cause instanceof Error
            ? `Failed to include ${folder}: ${cause.message}`
            : `Failed to include ${folder}`,
        )
      }
    }

    if (!slotSupportsCaptions(slot)) continue
    const captionsId = captionsIdForSlot(slot, see, process, anticipate)
    if (!captionsId) continue
    onProgress?.(`Packing captions for ${landscape ? `${folder} (_PC_web)` : folder}…`)
    try {
      const asset = await services.media.getAsset(captionsId)
      const captionsName = safeZipFilename(
        mediaAssetDisplayName(asset),
        mediaBasename ? `${mediaBasename}.vtt` : `${slot}.vtt`,
      )
      const vttName = captionsName.toLowerCase().endsWith('.vtt')
        ? captionsName
        : `${captionsName}.vtt`
      const filename = landscape ? withLandscapeSuffix(vttName) : vttName
      files.push({
        folder,
        filename,
        data: await services.media.getBlob(captionsId),
      })
    } catch (cause) {
      throw new Error(
        cause instanceof Error
          ? `Failed to include captions for ${folder}: ${cause.message}`
          : `Failed to include captions for ${folder}`,
      )
    }
    }
  }
  return files
}

function captionsIdForSlot(
  slot: VideoSlotId,
  see: SeeDefinition,
  process: ProcessDefinition,
  anticipate: AnticipateDefinition,
): string | null {
  if (slot === 'observe-coaching') {
    return see.hazards[0]?.missedVideoCaptions?.media_asset_id ?? null
  }
  if (slot === 'process-2') return process.segments[1]?.captions?.media_asset_id ?? null
  if (slot === 'anticipate-2') return anticipate.segments[1]?.captions?.media_asset_id ?? null
  return null
}

function safeZipFilename(name: string, fallback: string): string {
  const cleaned = name
    .trim()
    .replace(/[\\/]+/g, '-')
    .replace(/[^\w.\- ()[\]]+/g, '_')
    .replace(/^\.+/, '')
  return cleaned || fallback
}

async function loadLessonForExport(
  id: string,
  source: 'draft' | 'published',
): Promise<ActivityDefinition> {
  if (source === 'draft') return loadActivityOrThrow(id)
  const published = await services.persistence.getPublished(id)
  if (!published) throw new Error(`Published activity ${id} was not found`)
  return published
}

async function findEnglishSiblingId(title: string, excludeId: string): Promise<string | null> {
  const key = lessonVersionKey(title)
  if (!key) return null
  const summaries = await services.persistence.list('authoring')
  const candidates = summaries
    .filter(
      (item) =>
        item.id !== excludeId &&
        isInroadsMvpActivity(item.tags) &&
        lessonVersionKey(item.title) === key,
    )
    .sort((left, right) => Number(right.published) - Number(left.published))
  for (const item of candidates) {
    const definition = await services.persistence.getById(item.id)
    const parsed = definition ? readInroadsMvpDefinition(definition) : null
    if (parsed && canonicalizeLessonLanguage(parsed.language) === 'English') return item.id
  }
  return null
}

async function englishWorkbookContent(
  parentId: string,
  source: 'draft' | 'published',
  upload: ImportWorkbookContent,
): Promise<ImportWorkbookContent> {
  const parent = await loadLessonForExport(parentId, source)
  const mvp = readInroadsMvpDefinition(parent)
  if (!mvp || (canonicalizeLessonLanguage(mvp.language) || 'English') === 'English') {
    return upload
  }

  const siblingId = await findEnglishSiblingId(parent.metadata.title, parentId)
  if (siblingId) {
    try {
      return await lessonWorkbookContent(siblingId, source)
    } catch {
      if (source === 'published') {
        try {
          return await lessonWorkbookContent(siblingId, 'draft')
        } catch {
          // Use the stored English reference, or the lesson text, below.
        }
      }
    }
  }

  const reference = readInroadsMvpEnglishTextReference(parent)
  if (!reference) return upload
  return workbookContentFromParts(
    {
      title: reference.title,
      cardTitle: reference.mvp.lessonTitle.trim() || reference.title,
      description: reference.description,
    },
    reference.mvp,
    reference.see,
    reference.process,
    reference.anticipate,
  )
}

async function buildLessonWorkbookBytes(
  parentId: string,
  source: 'draft' | 'published' = 'draft',
): Promise<{ upload: ImportWorkbookContent; bytes: Uint8Array }> {
  const upload = await lessonWorkbookContent(parentId, source)
  const english = await englishWorkbookContent(parentId, source, upload)
  return { upload, bytes: await buildWorkbookBytes(upload, english) }
}

async function lessonWorkbookContent(
  parentId: string,
  source: 'draft' | 'published' = 'draft',
): Promise<ImportWorkbookContent> {
  const parent = await loadLessonForExport(parentId, source)
  const mvp = readInroadsMvpDefinition(parent)
  if (!mvp) throw new Error('Inroads MVP definition was not found')

  const see = readSeeDefinition(await loadLessonForExport(mvp.seeActivityId, source))
  const process = readProcessDefinition(await loadLessonForExport(mvp.processActivityId, source))
  const anticipate = readAnticipateDefinition(
    await loadLessonForExport(mvp.anticipateActivityId, source),
  )
  return workbookContentFromParts(
    {
      title: parent.metadata.title,
      cardTitle: mvp.lessonTitle.trim() || parent.metadata.title,
      description: parent.metadata.description,
    },
    mvp,
    see,
    process,
    anticipate,
  )
}

function workbookContentFromParts(
  meta: { title: string; cardTitle?: string; description: string },
  mvp: InroadsMvpDefinition,
  see: SeeDefinition,
  process: ProcessDefinition,
  anticipate: AnticipateDefinition,
): ImportWorkbookContent {
  const hazard = see.hazards[0]
  const questions: ImportWorkbookContent['questions'] = []
  for (const item of see.hazards) {
    pushQuestions(questions, 'observe', 1, item.questions)
  }
  pushQuestions(questions, 'process', 1, process.segments[0]?.questions)
  pushQuestions(questions, 'process', 2, process.segments[1]?.questions)
  pushQuestions(questions, 'anticipate', 1, anticipate.segments[0]?.questions)
  pushQuestions(questions, 'anticipate', 2, anticipate.segments[1]?.questions)

  const country = canonicalizeLessonCountry(mvp.country) || 'Canada'
  const language = canonicalizeLessonLanguage(mvp.language) || 'English'

  return {
    title: meta.title,
    description: meta.description,
    template: mvp.activityTemplate,
    cardTitle: meta.cardTitle?.trim() || mvp.lessonTitle,
    landingText: mvp.landingText,
    tagline: mvp.tagline,
    lessonCompetency: mvp.lessonCompetency,
    observeCompetency: mvp.sectionCompetencies.observe,
    processCompetency: mvp.sectionCompetencies.process,
    anticipateCompetency: mvp.sectionCompetencies.anticipate,
    landingVoiceover: mvp.landingVoiceover,
    playerCopy: mvp.playerCopy,
    introFirstVisit: mvp.introShowOnFirstVisitOnly,
    country,
    language,
    languageTag: mvp.languageTag.trim(),
    sku: mvp.sku,
    buttonLabel: filledOrDefault(mvp.buttonLabel, DEFAULT_LESSON_BUTTON_LABEL),
    submitLabel: filledOrDefault(mvp.submitLabel, DEFAULT_LESSON_SUBMIT_LABEL),
    exampleButtonLabel: filledOrDefault(
      mvp.exampleButtonLabel,
      DEFAULT_LESSON_EXAMPLE_BUTTON_LABEL,
    ),
    demoButtonLabel: filledOrDefault(mvp.demoButtonLabel, 'Begin'),
    challengePassedLabel: filledOrDefault(
      mvp.challengePassedLabel,
      DEFAULT_LESSON_CHALLENGE_PASSED_LABEL,
    ),
    challengeFailedLabel: filledOrDefault(
      mvp.challengeFailedLabel,
      DEFAULT_LESSON_CHALLENGE_FAILED_LABEL,
    ),
    maneuverHeading: filledOrDefault(
      mvp.maneuverLabel,
      DEFAULT_OBSERVE_SUMMARY_HEADINGS.maneuver,
    ),
    roadwayHeading: filledOrDefault(mvp.roadwayLabel, DEFAULT_OBSERVE_SUMMARY_HEADINGS.roadway),
    trafficDensityHeading: filledOrDefault(
      mvp.trafficDensityLabel,
      DEFAULT_OBSERVE_SUMMARY_HEADINGS.trafficDensity,
    ),
    timeOfDayHeading: filledOrDefault(
      mvp.timeOfDayLabel,
      DEFAULT_OBSERVE_SUMMARY_HEADINGS.timeOfDay,
    ),
    roadConditionsHeading: filledOrDefault(
      mvp.roadConditionsLabel,
      DEFAULT_OBSERVE_SUMMARY_HEADINGS.roadConditions,
    ),
    ptsLabel: filledOrDefault(mvp.ptsLabel, DEFAULT_LESSON_RESULTS_LABELS.pts),
    detectionLabel: filledOrDefault(mvp.detectionLabel, DEFAULT_LESSON_RESULTS_LABELS.detection),
    accuracyLabel: filledOrDefault(mvp.accuracyLabel, DEFAULT_LESSON_RESULTS_LABELS.accuracy),
    coachingLabel: filledOrDefault(mvp.coachingLabel, DEFAULT_LESSON_RESULTS_LABELS.coaching),
    q1Label: filledOrDefault(mvp.q1Label, DEFAULT_LESSON_RESULTS_LABELS.q1),
    q2Label: filledOrDefault(mvp.q2Label, DEFAULT_LESSON_RESULTS_LABELS.q2),
    q3Label: filledOrDefault(mvp.q3Label, DEFAULT_LESSON_RESULTS_LABELS.q3),
    q4Label: filledOrDefault(mvp.q4Label, DEFAULT_LESSON_RESULTS_LABELS.q4),
    observationLabel: filledOrDefault(mvp.observeLabel, DEFAULT_LESSON_RESULTS_LABELS.observe),
    processSectionLabel: filledOrDefault(mvp.processLabel, DEFAULT_LESSON_RESULTS_LABELS.process),
    anticipationLabel: filledOrDefault(
      mvp.anticipateLabel,
      DEFAULT_LESSON_RESULTS_LABELS.anticipate,
    ),
    observe: {
      instruction: see.instructionText,
      instructionPill: filledOrDefault(see.instructionPill, DEFAULT_SEE_INSTRUCTION_PILL),
      instructionDesktop: see.instructionDesktopText,
      maneuver: firstFilled(see.maneuver, hazard?.maneuver),
      roadway: firstFilled(see.roadway, hazard?.roadway),
      trafficDensity: firstFilled(see.trafficDensity, hazard?.trafficDensity),
      timeOfDay: firstFilled(see.timeOfDay, hazard?.timeOfDay),
      roadConditions: firstFilled(see.roadConditions, hazard?.roadConditions),
      hazardName: hazard?.name ?? '',
      coreCompetency: hazard?.hazardType ?? '',
      hazardExplanation: hazard?.explanation ?? '',
      successResult: see.resultCopy.successResult,
      failScreen: see.resultCopy.failScreen,
      twoAttempts: see.resultCopy.twoAttempts,
      threeAttempts: see.resultCopy.threeAttempts,
      timeOut: see.resultCopy.timeOut,
      missed1Attempt: see.resultCopy.missed1Attempt,
      missed2Attempt: see.resultCopy.missed2Attempt,
      noClicksRemain: see.resultCopy.noClicksRemain,
      secondInstruction: hazard?.instructionText ?? '',
      secondInstructionPill: filledOrDefault(
        hazard?.instructionPill,
        DEFAULT_SEE_INSTRUCTION_PILL,
      ),
    },
    process: {
      instruction: process.instructionText,
      instructionPill: filledOrDefault(process.instructionPill, DEFAULT_PROCESS_INSTRUCTION_PILL),
      instructionDesktop: process.instructionDesktopText,
      secondInstruction: process.secondInstructionText,
      secondInstructionPill: filledOrDefault(
        process.secondInstructionPill,
        DEFAULT_PROCESS_INSTRUCTION_PILL,
      ),
      secondScoreThreshold: thresholdText(process.secondSegmentScoreThreshold, 100),
    },
    anticipate: {
      instruction: anticipate.instructionText,
      instructionPill: filledOrDefault(
        anticipate.instructionPill,
        DEFAULT_ANTICIPATE_INSTRUCTION_PILL,
      ),
      instructionDesktop: anticipate.instructionDesktopText,
      secondInstruction: anticipate.secondInstructionText,
      secondInstructionPill: filledOrDefault(
        anticipate.secondInstructionPill,
        DEFAULT_ANTICIPATE_INSTRUCTION_PILL,
      ),
      secondScoreThreshold: thresholdText(anticipate.secondSegmentScoreThreshold, 100),
    },
    questions,
    resultsChrome: mvp.resultsChrome,
  }
}

function pushQuestions(
  out: ImportWorkbookContent['questions'],
  section: 'observe' | 'process' | 'anticipate',
  segment: 1 | 2,
  bank: ProcessQuestionBank | undefined,
): void {
  for (const question of configuredSurveyQuestions(bank)) {
    out.push({ section, segment, question: cloneQuestion(question) })
  }
}

function cloneQuestion(question: ProcessSurveyQuestion): ProcessSurveyQuestion {
  return {
    ...question,
    answers: question.answers.map((answer) => ({ ...answer })),
  }
}

function firstFilled(...values: Array<string | null | undefined>): string {
  for (const value of values) {
    if (typeof value === 'string' && value.trim()) return value
  }
  return ''
}

/** Write the on-screen fallback when the stored field is blank. */
function filledOrDefault(
  value: string | null | undefined,
  fallback: string,
): string {
  if (typeof value === 'string' && value.trim()) return value
  return fallback
}

function thresholdText(
  value: number | null | undefined,
  fallback: number,
): string {
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return String(fallback)
}

function mediaIdForSlot(
  slot: VideoSlotId,
  mvp: InroadsMvpDefinition,
  see: SeeDefinition,
  process: ProcessDefinition,
  anticipate: AnticipateDefinition,
): string | null {
  if (slot === 'preview-image') return mvp.previewImage?.media_asset_id ?? null
  if (slot === 'observe-1') return see.media?.media_asset_id ?? null
  if (slot === 'observe-summary-audio') return see.introAudio?.media_asset_id ?? null
  if (slot === 'observe-coaching') return see.hazards[0]?.missedVideo?.media_asset_id ?? null
  if (slot === 'observe-coaching-landscape') {
    return see.hazards[0]?.missedVideoLandscape?.media_asset_id ?? null
  }
  if (slot === 'observe-explanation') return see.hazards[0]?.explanationImage?.media_asset_id ?? null
  if (slot === 'process-1') return process.segments[0]?.media?.media_asset_id ?? null
  if (slot === 'process-1-landscape') return process.segments[0]?.landscapeMedia?.media_asset_id ?? null
  if (slot === 'process-2') return process.segments[1]?.media?.media_asset_id ?? null
  if (slot === 'process-2-landscape') return process.segments[1]?.landscapeMedia?.media_asset_id ?? null
  if (slot === 'anticipate-1') return anticipate.segments[0]?.media?.media_asset_id ?? null
  if (slot === 'anticipate-1-landscape') {
    return anticipate.segments[0]?.landscapeMedia?.media_asset_id ?? null
  }
  if (slot === 'anticipate-2') return anticipate.segments[1]?.media?.media_asset_id ?? null
  if (slot === 'anticipate-2-landscape') {
    return anticipate.segments[1]?.landscapeMedia?.media_asset_id ?? null
  }
  return null
}

