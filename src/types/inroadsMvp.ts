import {
  canonicalizeLessonCountry,
  canonicalizeLessonLanguage,
} from '@/lib/inroadsMvp/packageSpec'
import { readReleaseBucketId } from '@/lib/lesson/releaseBuckets'
import {
  EMPTY_RESULTS_CHROME,
  readResultsChrome,
  type ResultsChrome,
} from '@/lib/lesson/resultsChrome'
import type { MediaRef } from '@/types/media'

export const INROADS_MVP_TAG = 'inroads-mvp'
export const INROADS_MVP_NODE_TYPE = 'inroads.mvp'
/** Marks Observe/Process/Anticipate activities owned by an Inroads MVP lesson. */
export const INROADS_MVP_CHILD_TAG = 'inroads-mvp-child'

export const LESSON_REVIEW_STATUSES = [
  'draft',
  'available',
  'in_progress',
  'review',
  'user_acceptance',
  'approval',
  'approved',
  'published',
] as const

export type LessonReviewStatus = (typeof LESSON_REVIEW_STATUSES)[number]

const LEGACY_LESSON_REVIEW_STATUSES: Record<string, LessonReviewStatus> = {
  ready_for_media: 'available',
  ready_for_review: 'review',
  changes_requested: 'in_progress',
}

export function readQueueOrder(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

export function readLessonReviewStatus(value: unknown): LessonReviewStatus | undefined {
  if (typeof value !== 'string') return undefined
  if (LESSON_REVIEW_STATUSES.includes(value as LessonReviewStatus)) {
    return value as LessonReviewStatus
  }
  return LEGACY_LESSON_REVIEW_STATUSES[value]
}

/** An explicit review status wins over a live publish. A lesson with no status still shows as published. */
export function lessonQueueStatus(
  reviewStatus: LessonReviewStatus | undefined,
  published: boolean,
): LessonReviewStatus {
  if (reviewStatus && reviewStatus !== 'published') return reviewStatus
  if (reviewStatus === 'published' || published) return 'published'
  return 'draft'
}

const LESSON_REVIEW_STATUS_LABELS: Record<LessonReviewStatus, string> = {
  draft: 'DRAFT',
  available: 'AVAILABLE',
  in_progress: 'IN PROGRESS',
  review: 'REVIEW',
  user_acceptance: 'USER ACCEPTANCE',
  approval: 'APPROVAL',
  approved: 'APPROVED',
  published: 'PUBLISHED',
}

export function lessonQueueStatusLabel(status: LessonReviewStatus): string {
  return LESSON_REVIEW_STATUS_LABELS[status]
}

export type SectionCompetencies = {
  observe: string
  process: string
  anticipate: string
}

export function readSectionCompetencies(value: unknown): SectionCompetencies {
  const raw = value && typeof value === 'object' ? (value as Partial<SectionCompetencies>) : {}
  return {
    observe: typeof raw.observe === 'string' ? raw.observe.trim() : '',
    process: typeof raw.process === 'string' ? raw.process.trim() : '',
    anticipate: typeof raw.anticipate === 'string' ? raw.anticipate.trim() : '',
  }
}

export type InroadsMvpDefinition = {
  version: 1
  /** Absent until someone sets a queue status. A live publish stays published until then. */
  reviewStatus?: LessonReviewStatus
  /** Reviewer notes shown on In progress queue rows. */
  reviewNotes: string
  /** User who currently holds this lesson in the queue. */
  assigneeId: string
  /** Name shown on the queue card for the current holder. */
  assigneeName: string
  /** User who first had this lesson in progress. Restored when it is sent back. */
  progressAssigneeId: string
  /** Name from the original in-progress holder. Restored when it is sent back. */
  progressAssigneeName: string
  /** Manual position in a queue column. Unset cards sort by the date they were added. */
  queueOrder: number | null
  /** Release-date bucket in the Available column. Empty means unscheduled. */
  releaseBucketId: string
  /** Name on the project management board. Independent of the English lesson title. */
  projectTitle: string
  /** Title on demo preview cards. Independent of the activity name. */
  lessonTitle: string
  /** Section 1 — intro clip before Observe / Process / Anticipate. */
  introMedia: MediaRef | null
  introShowOnFirstVisitOnly: boolean
  /** Stand Alone Video activity id; when empty, no intro plays before Observe. */
  introductionActivityId: string
  /** Stand Alone Video whose example clip plays from the Observe Example button. */
  exampleActivityId: string
  /** Cover image for the home demo tile and lesson title card. */
  previewImage: MediaRef | null
  country: string
  language: string
  /**
   * Locale from the uploaded workbook's Language Upload text cell, such as en-UK.
   * The language name above is for the studio. This tag is written back on download.
   */
  languageTag: string
  /** Product identifier for this lesson, imported from the Lesson sheet. */
  sku: string
  /** Workbook template id, such as INR-MVP. */
  activityTemplate: string
  /** Landing page body under the lesson title. */
  landingText: string
  /** Short line under the lesson title, from the workbook Tagline row. */
  tagline: string
  /** Lesson-level competency code. Empty when the workbook row is blank. */
  lessonCompetency: string
  /** Competency code for Observe, Process, and Anticipate. */
  sectionCompetencies: SectionCompetencies
  /** Spoken landing-page line. May include ${driver.name}. */
  landingVoiceover: string
  /** Player strings from the workbook that do not have their own lesson field. */
  playerCopy: Record<string, string>
  /** Label for every learner Continue / Start button in this lesson. */
  buttonLabel: string
  /** Label for every severity-question Submit button in this lesson. */
  submitLabel: string
  /** Label for the Observe instruction Example button. */
  exampleButtonLabel: string
  /** Label for the demo catalog Start button. */
  demoButtonLabel: string
  /** Final results heading when the lesson is passed. */
  challengePassedLabel: string
  /** Final results heading when the lesson is failed. */
  challengeFailedLabel: string
  /** Observe clip-intro heading for the maneuver row. */
  maneuverLabel: string
  /** Observe clip-intro heading for the roadway row. */
  roadwayLabel: string
  /** Observe clip-intro heading for the traffic density row. */
  trafficDensityLabel: string
  /** Observe clip-intro heading for the time of day row. */
  timeOfDayLabel: string
  /** Observe clip-intro heading for the road conditions row. */
  roadConditionsLabel: string
  /** Final results suffix after a section score, e.g. "40 pts". */
  ptsLabel: string
  /** Final results Observe metric label. */
  detectionLabel: string
  /** Final results Observe metric label. */
  accuracyLabel: string
  /** Final results coaching metric label. */
  coachingLabel: string
  /** Final results label for the first question metric. */
  q1Label: string
  /** Final results label for the second question metric. */
  q2Label: string
  /** Final results label for the third question metric. */
  q3Label: string
  /** Final results label for the coaching question, shown with a + ahead. */
  q4Label: string
  /** Final results Observe section title. */
  observeLabel: string
  /** Final results Process section title. */
  processLabel: string
  /** Final results Anticipate section title. */
  anticipateLabel: string
  /** Results and progress labels filled from the activity-text Upload text column. */
  resultsChrome: ResultsChrome
  /** Section 2 — Observe activity id. */
  seeActivityId: string
  /** Section 3 — Process activity id. */
  processActivityId: string
  /** Section 4 — Anticipate activity id. */
  anticipateActivityId: string
}

export function isInroadsMvpActivity(tags: string[] | null | undefined): boolean {
  return Array.isArray(tags) && tags.includes(INROADS_MVP_TAG)
}

export function isInroadsMvpChildActivity(tags: string[] | null | undefined): boolean {
  return Array.isArray(tags) && tags.includes(INROADS_MVP_CHILD_TAG)
}

export function createDefaultInroadsMvpDefinition(
  seeActivityId: string,
  processActivityId: string,
  anticipateActivityId: string,
): InroadsMvpDefinition {
  return {
    version: 1,
    reviewStatus: 'draft',
    reviewNotes: '',
    assigneeId: '',
    assigneeName: '',
    progressAssigneeId: '',
    progressAssigneeName: '',
    queueOrder: null,
    releaseBucketId: '',
    projectTitle: '',
    lessonTitle: '',
    introMedia: null,
    introShowOnFirstVisitOnly: true,
    introductionActivityId: '',
    exampleActivityId: '',
    previewImage: null,
    country: 'Canada',
    language: 'English',
    languageTag: '',
    sku: '',
    activityTemplate: '',
    landingText: '',
    tagline: '',
    lessonCompetency: '',
    sectionCompetencies: { observe: '', process: '', anticipate: '' },
    landingVoiceover: '',
    playerCopy: {},
    buttonLabel: '',
    submitLabel: '',
    exampleButtonLabel: '',
    demoButtonLabel: '',
    challengePassedLabel: '',
    challengeFailedLabel: '',
    maneuverLabel: '',
    roadwayLabel: '',
    trafficDensityLabel: '',
    timeOfDayLabel: '',
    roadConditionsLabel: '',
    ptsLabel: '',
    detectionLabel: '',
    accuracyLabel: '',
    coachingLabel: '',
    q1Label: '',
    q2Label: '',
    q3Label: '',
    q4Label: '',
    observeLabel: '',
    processLabel: '',
    anticipateLabel: '',
    resultsChrome: { ...EMPTY_RESULTS_CHROME },
    seeActivityId,
    processActivityId,
    anticipateActivityId,
  }
}

export function cloneInroadsMvpDefinition(
  definition: InroadsMvpDefinition,
): InroadsMvpDefinition {
  return {
    version: 1,
    reviewStatus: readLessonReviewStatus(definition.reviewStatus),
    reviewNotes: definition.reviewNotes.trim(),
    assigneeId: definition.assigneeId.trim(),
    assigneeName: definition.assigneeName.trim(),
    progressAssigneeId: (definition.progressAssigneeId ?? '').trim(),
    progressAssigneeName: (definition.progressAssigneeName ?? '').trim(),
    queueOrder: readQueueOrder(definition.queueOrder),
    releaseBucketId: readReleaseBucketId(definition.releaseBucketId),
    projectTitle: definition.projectTitle.trim(),
    lessonTitle: definition.lessonTitle.trim(),
    introMedia: definition.introMedia
      ? { media_asset_id: definition.introMedia.media_asset_id }
      : null,
    introShowOnFirstVisitOnly: definition.introShowOnFirstVisitOnly !== false,
    introductionActivityId: definition.introductionActivityId.trim(),
    exampleActivityId: definition.exampleActivityId.trim(),
    previewImage: definition.previewImage
      ? { media_asset_id: definition.previewImage.media_asset_id }
      : null,
    country: canonicalizeLessonCountry(definition.country),
    language: canonicalizeLessonLanguage(definition.language),
    languageTag: (definition.languageTag ?? '').trim(),
    sku: definition.sku.trim(),
    activityTemplate: (definition.activityTemplate ?? '').trim(),
    landingText: (definition.landingText ?? '').trim(),
    tagline: (definition.tagline ?? '').trim(),
    lessonCompetency: (definition.lessonCompetency ?? '').trim(),
    sectionCompetencies: readSectionCompetencies(definition.sectionCompetencies),
    landingVoiceover: (definition.landingVoiceover ?? '').trim(),
    playerCopy: readPlayerCopy(definition.playerCopy),
    buttonLabel: definition.buttonLabel.trim(),
    submitLabel: definition.submitLabel.trim(),
    exampleButtonLabel: (definition.exampleButtonLabel ?? '').trim(),
    demoButtonLabel: (definition.demoButtonLabel ?? '').trim(),
    challengePassedLabel: definition.challengePassedLabel.trim(),
    challengeFailedLabel: definition.challengeFailedLabel.trim(),
    maneuverLabel: definition.maneuverLabel.trim(),
    roadwayLabel: definition.roadwayLabel.trim(),
    trafficDensityLabel: definition.trafficDensityLabel.trim(),
    timeOfDayLabel: definition.timeOfDayLabel.trim(),
    roadConditionsLabel: definition.roadConditionsLabel.trim(),
    ptsLabel: definition.ptsLabel.trim(),
    detectionLabel: definition.detectionLabel.trim(),
    accuracyLabel: definition.accuracyLabel.trim(),
    coachingLabel: definition.coachingLabel.trim(),
    q1Label: definition.q1Label.trim(),
    q2Label: definition.q2Label.trim(),
    q3Label: definition.q3Label.trim(),
    q4Label: definition.q4Label.trim(),
    observeLabel: definition.observeLabel.trim(),
    processLabel: definition.processLabel.trim(),
    anticipateLabel: definition.anticipateLabel.trim(),
    resultsChrome: readResultsChrome(definition.resultsChrome),
    seeActivityId: definition.seeActivityId,
    processActivityId: definition.processActivityId,
    anticipateActivityId: definition.anticipateActivityId,
  }
}

export function normalizeInroadsMvpDefinition(
  raw: Partial<InroadsMvpDefinition> | null | undefined,
): InroadsMvpDefinition | null {
  if (!raw || typeof raw !== 'object') return null
  const seeActivityId =
    typeof raw.seeActivityId === 'string' ? raw.seeActivityId.trim() : ''
  const processActivityId =
    typeof raw.processActivityId === 'string' ? raw.processActivityId.trim() : ''
  const anticipateActivityId =
    typeof raw.anticipateActivityId === 'string' ? raw.anticipateActivityId.trim() : ''
  if (!seeActivityId || !processActivityId || !anticipateActivityId) return null

  const introRaw = raw.introMedia
  let introMedia: MediaRef | null = null
  if (introRaw && typeof introRaw === 'object') {
    const id = (introRaw as { media_asset_id?: unknown }).media_asset_id
    if (typeof id === 'string' && id.trim()) {
      introMedia = { media_asset_id: id.trim() }
    }
  }

  const previewRaw = raw.previewImage
  let previewImage: MediaRef | null = null
  if (previewRaw && typeof previewRaw === 'object') {
    const id = (previewRaw as { media_asset_id?: unknown }).media_asset_id
    if (typeof id === 'string' && id.trim()) {
      previewImage = { media_asset_id: id.trim() }
    }
  }

  return {
    version: 1,
    reviewStatus: readLessonReviewStatus(raw.reviewStatus),
    reviewNotes: typeof raw.reviewNotes === 'string' ? raw.reviewNotes.trim() : '',
    assigneeId: typeof raw.assigneeId === 'string' ? raw.assigneeId.trim() : '',
    assigneeName: typeof raw.assigneeName === 'string' ? raw.assigneeName.trim() : '',
    progressAssigneeId:
      typeof raw.progressAssigneeId === 'string' ? raw.progressAssigneeId.trim() : '',
    progressAssigneeName:
      typeof raw.progressAssigneeName === 'string' ? raw.progressAssigneeName.trim() : '',
    queueOrder: readQueueOrder(raw.queueOrder),
    releaseBucketId: readReleaseBucketId(raw.releaseBucketId),
    projectTitle: typeof raw.projectTitle === 'string' ? raw.projectTitle.trim() : '',
    lessonTitle: typeof raw.lessonTitle === 'string' ? raw.lessonTitle.trim() : '',
    introMedia,
    introShowOnFirstVisitOnly: raw.introShowOnFirstVisitOnly !== false,
    introductionActivityId:
      typeof raw.introductionActivityId === 'string' ? raw.introductionActivityId.trim() : '',
    exampleActivityId:
      typeof raw.exampleActivityId === 'string' ? raw.exampleActivityId.trim() : '',
    previewImage,
    country: canonicalizeLessonCountry(
      typeof raw.country === 'string' ? raw.country : '',
    ),
    language: canonicalizeLessonLanguage(
      typeof raw.language === 'string' ? raw.language : '',
    ),
    languageTag: typeof raw.languageTag === 'string' ? raw.languageTag.trim() : '',
    sku: typeof raw.sku === 'string' ? raw.sku.trim() : '',
    activityTemplate: typeof raw.activityTemplate === 'string' ? raw.activityTemplate.trim() : '',
    landingText: typeof raw.landingText === 'string' ? raw.landingText.trim() : '',
    tagline: typeof raw.tagline === 'string' ? raw.tagline.trim() : '',
    lessonCompetency: typeof raw.lessonCompetency === 'string' ? raw.lessonCompetency.trim() : '',
    sectionCompetencies: readSectionCompetencies(raw.sectionCompetencies),
    landingVoiceover: typeof raw.landingVoiceover === 'string' ? raw.landingVoiceover.trim() : '',
    playerCopy: readPlayerCopy(raw.playerCopy),
    buttonLabel: typeof raw.buttonLabel === 'string' ? raw.buttonLabel.trim() : '',
    submitLabel: typeof raw.submitLabel === 'string' ? raw.submitLabel.trim() : '',
    exampleButtonLabel:
      typeof raw.exampleButtonLabel === 'string' ? raw.exampleButtonLabel.trim() : '',
    demoButtonLabel: typeof raw.demoButtonLabel === 'string' ? raw.demoButtonLabel.trim() : '',
    challengePassedLabel:
      typeof raw.challengePassedLabel === 'string' ? raw.challengePassedLabel.trim() : '',
    challengeFailedLabel:
      typeof raw.challengeFailedLabel === 'string' ? raw.challengeFailedLabel.trim() : '',
    maneuverLabel: typeof raw.maneuverLabel === 'string' ? raw.maneuverLabel.trim() : '',
    roadwayLabel: typeof raw.roadwayLabel === 'string' ? raw.roadwayLabel.trim() : '',
    trafficDensityLabel:
      typeof raw.trafficDensityLabel === 'string' ? raw.trafficDensityLabel.trim() : '',
    timeOfDayLabel: typeof raw.timeOfDayLabel === 'string' ? raw.timeOfDayLabel.trim() : '',
    roadConditionsLabel:
      typeof raw.roadConditionsLabel === 'string' ? raw.roadConditionsLabel.trim() : '',
    ptsLabel: typeof raw.ptsLabel === 'string' ? raw.ptsLabel.trim() : '',
    detectionLabel: typeof raw.detectionLabel === 'string' ? raw.detectionLabel.trim() : '',
    accuracyLabel: typeof raw.accuracyLabel === 'string' ? raw.accuracyLabel.trim() : '',
    coachingLabel: typeof raw.coachingLabel === 'string' ? raw.coachingLabel.trim() : '',
    q1Label: typeof raw.q1Label === 'string' ? raw.q1Label.trim() : '',
    q2Label: typeof raw.q2Label === 'string' ? raw.q2Label.trim() : '',
    q3Label: typeof raw.q3Label === 'string' ? raw.q3Label.trim() : '',
    q4Label: typeof raw.q4Label === 'string' ? raw.q4Label.trim() : '',
    observeLabel: typeof raw.observeLabel === 'string' ? raw.observeLabel.trim() : '',
    processLabel: typeof raw.processLabel === 'string' ? raw.processLabel.trim() : '',
    anticipateLabel: typeof raw.anticipateLabel === 'string' ? raw.anticipateLabel.trim() : '',
    resultsChrome: readResultsChrome(raw.resultsChrome),
    seeActivityId,
    processActivityId,
    anticipateActivityId,
  }
}

export function readPlayerCopy(value: unknown): Record<string, string> {
  if (!value || typeof value !== 'object') return {}
  const next: Record<string, string> = {}
  for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
    if (!key.startsWith('global.player.') || typeof item !== 'string') continue
    const text = item.trim()
    if (text) next[key] = text
  }
  return next
}

export const INROADS_MVP_SECTIONS = [
  { id: 'lesson', label: 'Lesson' },
  { id: 'see', label: 'Observe' },
  { id: 'process', label: 'Process' },
  { id: 'anticipate', label: 'Anticipate' },
  { id: 'results', label: 'Results' },
] as const

export type InroadsMvpSectionId = (typeof INROADS_MVP_SECTIONS)[number]['id']
