import JSZip from 'jszip'
import * as XLSX from 'xlsx'
import {
  ANSWER_COLUMNS,
  AUDIO_SLOT_IDS,
  COPY_FIELDS,
  COPY_SECTIONS,
  IMAGE_SLOT_IDS,
  LESSON_KEYS,
  QUESTION_SECTIONS,
  REQUIRED_VIDEO_SLOTS,
  SLOT_FOLDER_LABELS,
  COPY_SHEET_ALIASES,
  SHEET_NAMES,
  basename,
  canonicalizeLessonLanguage,
  fileNameIsLandscape,
  fileNameIsPortraitVideo,
  isLandscapeVideoSlot,
  isAudioName,
  isImageName,
  isMediaName,
  isVideoName,
  isVttName,
  isWorkbookName,
  matchMediaSlot,
  matchMediaSlotFromPath,
  isHazardTriggerExportName,
  shouldIgnoreZipPath,
  slotSupportsCaptions,
  videoMimeForName,
  type CopyField,
  type CopySection,
  type VideoSlotId,
} from '@/lib/inroadsMvp/packageSpec'
import {
  parseActivityTextSheet,
  type WorkbookTextSource,
} from '@/lib/inroadsMvp/parseActivityTextSheet'
import type { ResultsChrome } from '@/lib/lesson/resultsChrome'
import {
  parseExplanationWhenString,
  type ExplanationWhen,
  type ProcessQuestionKind,
} from '@/types/questions'
import {
  parseMediaClipMetadata,
  type MediaClipMetadata,
  type MediaLibraryFileKind,
} from '@/types/media'

export type ImportedVideoFile = {
  slot: VideoSlotId
  file: File
  zipPath: string
}

export type ImportedLessonFields = {
  title: string
  description: string
  introFirstVisit: boolean | null
  country: string
  language: string
  /** Locale written in the Language row, such as en-UK. Empty when that cell is blank. */
  languageTag: string
  /** Null when the Lesson sheet has no sku row. */
  sku: string | null
  /** Null when the workbook has no template row. */
  template: string | null
  /** Landing page title. Null when the workbook has no landing title row. */
  cardTitle: string | null
  /** Landing page body. Null when the workbook has no landing text row. */
  landingText: string | null
  /** Null when the workbook has no tagline row. */
  tagline: string | null
  /** Null when the workbook has no lesson competency row. */
  lessonCompetency: string | null
  /** Null when the workbook has no Observe competency row. */
  observeCompetency: string | null
  /** Null when the workbook has no Process competency row. */
  processCompetency: string | null
  /** Null when the workbook has no Anticipate competency row. */
  anticipateCompetency: string | null
  /** Null when the workbook has no landing voiceover row. */
  landingVoiceover: string | null
  /** Player strings keyed by global.player.* */
  playerCopy: Record<string, string>
  /** Null when the Lesson sheet has no button row. */
  button: string | null
  /** Null when the workbook has no Example button row. */
  exampleButton: string | null
  /** Null when the workbook has no Demo Instruction button row. */
  demoButton: string | null
  /** Null when the Lesson sheet has no submit row. */
  submit: string | null
  /** Null when the Lesson sheet has no challenge_passed row. */
  challengePassed: string | null
  /** Null when the Lesson sheet has no challenge_failed row. */
  challengeFailed: string | null
  /** Null when the Lesson sheet has no Maneuver heading row. */
  maneuverHeading: string | null
  /** Null when the Lesson sheet has no Roadway heading row. */
  roadwayHeading: string | null
  /** Null when the Lesson sheet has no Traffic Density heading row. */
  trafficDensityHeading: string | null
  /** Null when the Lesson sheet has no Time of Day heading row. */
  timeOfDayHeading: string | null
  /** Null when the Lesson sheet has no Road Conditions heading row. */
  roadConditionsHeading: string | null
  /** Null when the Lesson sheet has no pts row. */
  pts: string | null
  /** Null when the Lesson sheet has no Detection row. */
  detection: string | null
  /** Null when the Lesson sheet has no Accuracy row. */
  accuracy: string | null
  /** Null when the Lesson sheet has no Coaching row. */
  coaching: string | null
  /** Null when the Lesson sheet has no Q1 row. */
  q1: string | null
  /** Null when the Lesson sheet has no Q2 row. */
  q2: string | null
  /** Null when the Lesson sheet has no Q3 row. */
  q3: string | null
  /** Null when the Lesson sheet has no Q4 row. */
  q4: string | null
  /** Null when the Lesson sheet has no Observation row. */
  observation: string | null
  /** Null when the Lesson sheet has no Process section row. */
  processSection: string | null
  /** Null when the Lesson sheet has no Anticipation row. */
  anticipation: string | null
  /** Labels from the activity-text Challenge results and Progress screens. */
  resultsChrome: Partial<ResultsChrome>
}

export type ImportedCopy = Partial<
  Record<CopySection, Partial<Record<CopyField, string>>>
>

export type ImportedQuestionRow = {
  section: 'observe' | 'process' | 'anticipate'
  segment: 1 | 2
  kind: ProcessQuestionKind
  questionText: string
  explanation: string
  correctExplanation: string
  showExplanation: boolean | null
  explanationWhen: ExplanationWhen | null
  correctIndex: number
  answers: Array<{ text: string }>
}

export type ParsedImportPackage = {
  lesson: ImportedLessonFields
  copy: ImportedCopy
  questions: ImportedQuestionRow[]
  mediaMetadata: Partial<Record<VideoSlotId, MediaClipMetadata>>
  videos: Partial<Record<VideoSlotId, ImportedVideoFile>>
  /** Optional .vtt caption file per video slot (same folder as the video). */
  captions: Partial<Record<VideoSlotId, ImportedVideoFile>>
  warnings: string[]
  unusedFiles: string[]
  /** Text column parse, used as the English reference beside translated fields. */
  englishText?: Pick<ParsedImportPackage, 'lesson' | 'copy' | 'questions' | 'mediaMetadata'>
  workbookFileName?: string
}

function cellString(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>
    if (typeof record.text === 'string') return record.text.trim()
    if (Array.isArray(record.richText)) {
      return record.richText.map((part) => cellString(part)).join('').trim()
    }
    if (record.v != null && record.v !== record) return cellString(record.v)
  }
  return String(value).trim()
}

function normalizeHeader(value: unknown): string {
  return cellString(value)
    .toLowerCase()
    .replace(/[\s-]+/g, '_')
}

function parseBoolean(value: string): boolean | null {
  const raw = value.trim().toLowerCase()
  if (!raw) return null
  if (['true', 'yes', 'y', '1'].includes(raw)) return true
  if (['false', 'no', 'n', '0'].includes(raw)) return false
  return null
}

function parseExplanationWhenCell(
  value: string,
  kind: ProcessQuestionKind,
): ExplanationWhen | null {
  const parsed = parseExplanationWhenString(value)
  if (parsed) return parsed
  const flag = parseBoolean(value)
  if (flag === false) return 'never'
  if (flag === true) {
    if (kind === 'severity') return 'always'
    return 'incorrect'
  }
  return null
}

function findSheet(workbook: XLSX.WorkBook, name: string): XLSX.WorkSheet | null {
  const match = workbook.SheetNames.find(
    (sheet) => sheet.trim().toLowerCase() === name.toLowerCase(),
  )
  if (!match) return null
  return workbook.Sheets[match] ?? null
}

function sheetRows(sheet: XLSX.WorkSheet | null): unknown[][] {
  if (!sheet) return []
  return XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    defval: '',
    raw: false,
    blankrows: false,
  }) as unknown[][]
}

function sheetRecords(sheet: XLSX.WorkSheet | null): Array<Record<string, string>> {
  if (!sheet) return []
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
    blankrows: false,
  })
  return rows.map((row) => {
    const record: Record<string, string> = {}
    for (const [key, value] of Object.entries(row)) {
      const header = normalizeHeader(key)
      if (!header) continue
      record[header] = cellString(value)
    }
    return record
  })
}

const COPY_TEXT_COLUMNS = ['text', 'value', 'content', 'copy', 'instruction_text'] as const

function copyTextFromRecord(
  record: Record<string, string>,
  textSource: WorkbookTextSource,
): string {
  if (textSource === 'upload' && record.upload_text?.trim()) return record.upload_text.trim()
  for (const key of COPY_TEXT_COLUMNS) {
    const value = record[key]
    if (value) return value
  }
  return ''
}

function isCopyHeaderRow(row: unknown[]): boolean {
  const section = normalizeHeader(row[0])
  const field = normalizeHeader(row[1])
  const textColumn = normalizeHeader(row[2])
  if (section !== 'section' || field !== 'field') return false
  return COPY_TEXT_COLUMNS.includes(
    textColumn as (typeof COPY_TEXT_COLUMNS)[number],
  )
}

function copySheetRecords(
  sheet: XLSX.WorkSheet,
  textSource: WorkbookTextSource,
): Array<Record<string, string>> {
  const rows = sheetRows(sheet)
  if (rows.length === 0) return []

  const headerIndex = rows.findIndex((row) => isCopyHeaderRow(row))
  if (headerIndex < 0) {
    return sheetRecords(sheet)
  }

  const header = (rows[headerIndex] ?? []).map((cell) => normalizeHeader(cell))
  const textIndex = header.indexOf('text')
  const uploadIndex = header.indexOf('upload_text')
  const records: Array<Record<string, string>> = []
  for (let index = headerIndex + 1; index < rows.length; index += 1) {
    const row = rows[index] ?? []
    const section = cellString(row[0])
    const field = cellString(row[1])
    const reference = cellString(row[textIndex >= 0 ? textIndex : 2])
    const upload = uploadIndex >= 0 ? cellString(row[uploadIndex]) : ''
    const text =
      textSource === 'upload' && upload ? upload : reference
    if (!section && !field && !text) continue
    records.push({ section, field, text })
  }
  return records
}

function findCopySheet(workbook: XLSX.WorkBook): XLSX.WorkSheet | null {
  for (const name of COPY_SHEET_ALIASES) {
    const sheet = findSheet(workbook, name)
    if (sheet) return sheet
  }
  return null
}

function parseQuestionKind(raw: string): ProcessQuestionKind | null {
  const value = normalizeHeader(raw)
  if (!value) return null
  if (value === 'severity' || value.includes('severity')) return 'severity'
  if (value === 'branching' || value.includes('branching')) return 'theory'
  if (value === 'theory' || value.includes('theory')) return 'theory'
  return null
}

function bytesToVideoFile(path: string, bytes: Uint8Array): File {
  const name = basename(path)
  const copy = bytes.slice()
  const type = videoMimeForName(name)
  const blob = new Blob([copy], { type })
  return new File([blob], name, { type, lastModified: Date.now() })
}

function emptyLessonFields(): ImportedLessonFields {
  return {
    title: '',
    description: '',
    introFirstVisit: null,
    country: '',
    language: '',
    languageTag: '',
    sku: null,
    template: null,
    cardTitle: null,
    landingText: null,
    tagline: null,
    lessonCompetency: null,
    observeCompetency: null,
    processCompetency: null,
    anticipateCompetency: null,
    landingVoiceover: null,
    playerCopy: {},
    button: null,
    exampleButton: null,
    demoButton: null,
    submit: null,
    challengePassed: null,
    challengeFailed: null,
    maneuverHeading: null,
    roadwayHeading: null,
    trafficDensityHeading: null,
    timeOfDayHeading: null,
    roadConditionsHeading: null,
    pts: null,
    detection: null,
    accuracy: null,
    coaching: null,
    q1: null,
    q2: null,
    q3: null,
    q4: null,
    observation: null,
    processSection: null,
    anticipation: null,
    resultsChrome: {},
  }
}

function parseLessonSheet(
  workbook: XLSX.WorkBook,
  warnings: string[],
): ImportedLessonFields {
  const sheet = findSheet(workbook, SHEET_NAMES.lesson)
  if (!sheet) {
    warnings.push(`Missing "${SHEET_NAMES.lesson}" sheet.`)
    return emptyLessonFields()
  }

  const lesson: ImportedLessonFields = {
    title: '',
    description: '',
    introFirstVisit: null,
    country: '',
    language: '',
    languageTag: '',
    sku: null,
    template: null,
    cardTitle: null,
    landingText: null,
    tagline: null,
    lessonCompetency: null,
    observeCompetency: null,
    processCompetency: null,
    anticipateCompetency: null,
    landingVoiceover: null,
    playerCopy: {},
    button: null,
    exampleButton: null,
    demoButton: null,
    submit: null,
    challengePassed: null,
    challengeFailed: null,
    maneuverHeading: null,
    roadwayHeading: null,
    trafficDensityHeading: null,
    timeOfDayHeading: null,
    roadConditionsHeading: null,
    pts: null,
    detection: null,
    accuracy: null,
    coaching: null,
    q1: null,
    q2: null,
    q3: null,
    q4: null,
    observation: null,
    processSection: null,
    anticipation: null,
    resultsChrome: {},
  }
  const known = new Set<string>(LESSON_KEYS)

  for (const row of sheetRows(sheet)) {
    const key = normalizeHeader(row[0])
    if (!key || key === 'key') continue
    const value = cellString(row[1])
    // Legacy Lesson sheets may still include country or Q4; ignore without warning.
    if (key === 'country' || key === 'q4') continue
    if (!known.has(key)) {
      warnings.push(`Unknown Lesson key "${key}".`)
      continue
    }
    if (key === 'title') lesson.title = value
    else if (key === 'description') lesson.description = value
    else if (key === 'language') {
      lesson.languageTag = value.trim()
      lesson.language = canonicalizeLessonLanguage(value)
    }
    else if (key === 'sku') lesson.sku = value
    else if (key === 'button') lesson.button = value
    else if (key === 'submit') lesson.submit = value
    else if (key === 'challenge_passed') lesson.challengePassed = value
    else if (key === 'challenge_failed') lesson.challengeFailed = value
    else if (key === 'maneuver') lesson.maneuverHeading = value
    else if (key === 'roadway') lesson.roadwayHeading = value
    else if (key === 'traffic_density') lesson.trafficDensityHeading = value
    else if (key === 'time_of_day') lesson.timeOfDayHeading = value
    else if (key === 'road_conditions') lesson.roadConditionsHeading = value
    else if (key === 'pts') lesson.pts = value
    else if (key === 'detection') lesson.detection = value
    else if (key === 'accuracy') lesson.accuracy = value
    else if (key === 'coaching') lesson.coaching = value
    else if (key === 'q1') lesson.q1 = value
    else if (key === 'q2') lesson.q2 = value
    else if (key === 'q3') lesson.q3 = value
    else if (key === 'observation') lesson.observation = value
    else if (key === 'process') lesson.processSection = value
    else if (key === 'anticipation') lesson.anticipation = value
    else if (key === 'intro_first_visit') {
      const parsed = parseBoolean(value)
      if (value && parsed == null) {
        warnings.push(`Lesson intro_first_visit "${value}" is not true/false.`)
      }
      lesson.introFirstVisit = parsed
    }
  }

  return lesson
}

function parseCopySheet(
  workbook: XLSX.WorkBook,
  warnings: string[],
  textSource: WorkbookTextSource,
): ImportedCopy {
  const sheet = findCopySheet(workbook)
  if (!sheet) {
    warnings.push(
      `Missing Instructions sheet (expected one of: ${COPY_SHEET_ALIASES.join(', ')}).`,
    )
    return {}
  }

  const records = copySheetRecords(sheet, textSource)
  const copy: ImportedCopy = {}
  const knownSections = new Set<string>(COPY_SECTIONS)
  const knownFields = new Set<string>(COPY_FIELDS)

  if (records.length === 0) {
    warnings.push('Instructions sheet needs section, field, and text columns.')
    return {}
  }

  for (const record of records) {
    let section = normalizeHeader(record.section)
    if (section === 'see') section = 'observe'
    let field = normalizeHeader(record.field)
    if (field === 'missed_2_attempt') field = 'missed_2_attempts'
    const text = copyTextFromRecord(record, textSource)
    if (!section && !field && !text) continue
    if (!knownSections.has(section)) {
      warnings.push(`Unknown Copy section "${section || '(empty)'}".`)
      continue
    }
    if (!knownFields.has(field)) {
      warnings.push(`Unknown Copy field "${field || '(empty)'}" for ${section}.`)
      continue
    }
    const previous = copy[section as CopySection]?.[field as CopyField] ?? ''
    copy[section as CopySection] = {
      ...copy[section as CopySection],
      [field as CopyField]: text || previous,
    }
  }

  return copy
}

function parseQuestionsSheet(
  workbook: XLSX.WorkBook,
  warnings: string[],
): ImportedQuestionRow[] {
  const sheet = findSheet(workbook, SHEET_NAMES.questions)
  if (!sheet) {
    warnings.push(`Missing "${SHEET_NAMES.questions}" sheet.`)
    return []
  }

  const records = sheetRecords(sheet)
  const questions: ImportedQuestionRow[] = []
  records.forEach((record, index) => {
    const line = index + 2
    let section = normalizeHeader(record.section)
    if (section === 'see') section = 'observe'
    const questionText = record.question_text || record.question || ''
    const kindRaw = normalizeHeader(record.kind)
    if (kindRaw === 'branching' || kindRaw.includes('branching')) {
      warnings.push(`Questions row ${line}: branching is no longer supported; imported as theory.`)
    }
    const kind = parseQuestionKind(record.kind)
    const segmentRaw = record.segment ?? ''
    const hasAnswers = ANSWER_COLUMNS.some(
      (letter) => Boolean(record[`${letter}_text`] || record[letter]),
    )
    if (!section && !record.kind && !questionText && !hasAnswers) return

    if (!QUESTION_SECTIONS.includes(section as (typeof QUESTION_SECTIONS)[number])) {
      warnings.push(`Questions row ${line}: section must be observe, process, or anticipate.`)
      return
    }

    const inferredKind: ProcessQuestionKind | null =
      kind ??
      (['low', 'medium', 'high'].includes(normalizeHeader(record.a_text ?? '')) &&
      ['low', 'medium', 'high'].includes(normalizeHeader(record.b_text ?? ''))
        ? 'severity'
        : questionText
          ? 'theory'
          : null)
    if (!inferredKind) {
      warnings.push(`Questions row ${line}: kind must be severity or theory.`)
      return
    }

    const segmentNum = Number.parseInt(segmentRaw, 10)
    const segment: 1 | 2 = segmentNum === 2 ? 2 : 1
    if (segmentRaw && segmentNum !== 1 && segmentNum !== 2) {
      warnings.push(`Questions row ${line}: segment must be 1 or 2.`)
      return
    }

    const answers = ANSWER_COLUMNS.map((letter) => ({
      text: record[`${letter}_text`] || record[letter] || '',
    })).filter((answer) => answer.text.length > 0)

    if (answers.length < 2) {
      warnings.push(`Questions row ${line}: need at least two answers.`)
      return
    }

    const lastLetter = ANSWER_COLUMNS[answers.length - 1]?.toUpperCase() ?? 'F'
    const correctRaw = (record.correct || record.answer || 'A').toUpperCase()
    const correctIndex = ANSWER_COLUMNS.indexOf(
      correctRaw.toLowerCase() as (typeof ANSWER_COLUMNS)[number],
    )
    if (correctIndex < 0 || correctIndex >= answers.length) {
      warnings.push(`Questions row ${line}: correct must be A–${lastLetter}.`)
      return
    }

    questions.push({
      section: section as 'observe' | 'process' | 'anticipate',
      segment,
      kind: inferredKind,
      questionText,
      explanation: record.explanation ?? '',
      correctExplanation: record.correct_explanation ?? '',
      showExplanation: parseBoolean(record.show_explanation ?? ''),
      explanationWhen: parseExplanationWhenCell(record.show_explanation ?? '', inferredKind),
      correctIndex,
      answers,
    })
  })

  return questions
}

function libraryKindForSlot(slot: VideoSlotId): MediaLibraryFileKind {
  if (IMAGE_SLOT_IDS.includes(slot)) return 'image'
  if (AUDIO_SLOT_IDS.includes(slot)) return 'audio'
  return 'video'
}

function parseMetadataSheet(
  workbook: XLSX.WorkBook,
  warnings: string[],
  textSource: WorkbookTextSource,
): Partial<Record<VideoSlotId, MediaClipMetadata>> {
  const sheet = findSheet(workbook, SHEET_NAMES.metadata)
  if (!sheet) return {}

  const records = sheetRecords(sheet)
  const raw: Partial<Record<VideoSlotId, Array<{ name: string; text: string }>>> = {}
  for (const record of records) {
    const folder =
      record.video_folder || record.folder || record.video || record.clip || ''
    const name =
      record.metadata_name || record.name || record.field || record.metadata || ''
    const reference = record.metadata_text || record.text || record.value || ''
    const text =
      textSource === 'upload' && record.upload_text?.trim()
        ? record.upload_text.trim()
        : reference
    if (!folder && !name && !text) continue
    const slot = matchMediaSlot(folder)
    if (!slot) {
      warnings.push(`Metadata folder "${folder || '(empty)'}" does not match a media folder.`)
      continue
    }
    if (!name) {
      warnings.push(`Metadata row for ${folder} is missing Metadata Name.`)
      continue
    }
    raw[slot] = [...(raw[slot] ?? []), { name, text }]
  }

  const mediaMetadata: Partial<Record<VideoSlotId, MediaClipMetadata>> = {}
  for (const [slot, sheetRowsForSlot] of Object.entries(raw) as Array<
    [VideoSlotId, Array<{ name: string; text: string }>]
  >) {
    mediaMetadata[slot] = parseMediaClipMetadata({
      libraryKind: libraryKindForSlot(slot),
      rows: sheetRowsForSlot,
    })
  }
  if (Object.keys(mediaMetadata).length === 0 && records.length > 0) {
    warnings.push('Metadata sheet has rows, but none matched a media folder.')
  }
  return mediaMetadata
}

export function parseWorkbookBytes(
  bytes: Uint8Array,
  warnings: string[],
  textSource: WorkbookTextSource = 'text',
): Pick<ParsedImportPackage, 'lesson' | 'copy' | 'questions' | 'mediaMetadata'> {
  const workbook = XLSX.read(bytes, { type: 'array' })
  const activityText = parseActivityTextSheet(workbook, textSource, warnings)
  if (activityText) {
    return {
      ...activityText,
      mediaMetadata: {},
    }
  }
  return {
    lesson: parseLessonSheet(workbook, warnings),
    copy: parseCopySheet(workbook, warnings, textSource),
    questions: parseQuestionsSheet(workbook, warnings),
    mediaMetadata: parseMetadataSheet(workbook, warnings, textSource),
  }
}

export async function parseImportWorkbook(
  file: File,
  textSource: WorkbookTextSource = 'text',
): Promise<ParsedImportPackage> {
  if (!isWorkbookName(file.name)) {
    throw new Error('Choose lesson.xls or lesson.xlsx.')
  }
  const warnings: string[] = []
  const bytes = new Uint8Array(await file.arrayBuffer())
  return {
    ...parseWorkbookBytes(bytes, warnings, textSource),
    videos: {},
    captions: {},
    warnings,
    unusedFiles: [],
  }
}

function zipBasenameStem(path: string): string {
  return basename(path).replace(/\.[^.]+$/, '').toLowerCase()
}

function pickCaptionForSlot(
  slot: VideoSlotId,
  candidates: ImportedVideoFile[],
  video: ImportedVideoFile | undefined,
  warnings: string[],
  unusedFiles: string[],
): ImportedVideoFile | null {
  if (candidates.length === 0) return null
  let chosen = candidates[0] ?? null
  if (video) {
    const videoStem = zipBasenameStem(video.zipPath)
    const matched = candidates.find((item) => zipBasenameStem(item.zipPath) === videoStem)
    if (matched) chosen = matched
  }
  for (const item of candidates) {
    if (item.zipPath === chosen?.zipPath) continue
    unusedFiles.push(item.zipPath)
    warnings.push(
      `Ignoring extra captions file ${item.zipPath} for ${SLOT_FOLDER_LABELS[slot]} (already using ${chosen?.zipPath}).`,
    )
  }
  return chosen
}

export type ParseImportZipOptions = {
  /** When false, a workbook in the zip is ignored and lesson text stays unchanged. */
  requireWorkbook?: boolean
}

export async function parseImportZip(
  zipFile: File,
  options: ParseImportZipOptions = {},
): Promise<ParsedImportPackage> {
  const requireWorkbook = options.requireWorkbook !== false
  const warnings: string[] = []
  const unusedFiles: string[] = []
  const videos: Partial<Record<VideoSlotId, ImportedVideoFile>> = {}
  const captionCandidates: Partial<Record<VideoSlotId, ImportedVideoFile[]>> = {}
  let workbookBytes: Uint8Array | null = null
  let workbookPath = ''

  const zip = await JSZip.loadAsync(zipFile)
  for (const entry of Object.values(zip.files)) {
    if (entry.dir) continue
    const path = entry.name
    if (shouldIgnoreZipPath(path) || isHazardTriggerExportName(path)) continue

    if (isWorkbookName(path)) {
      if (!requireWorkbook) {
        unusedFiles.push(path)
        warnings.push(
          `Ignored ${path}. Choose Text file or Full package to update the spreadsheet.`,
        )
        continue
      }
      const name = basename(path).toLowerCase()
      const isCanonical = name === 'lesson.xlsx' || name === 'lesson.xls'
      const haveCanonical = workbookPath
        ? /lesson\.xlsx?$/i.test(basename(workbookPath))
        : false
      if (workbookBytes && (haveCanonical || !isCanonical)) {
        warnings.push(`Ignoring extra workbook ${path} (already using ${workbookPath}).`)
        unusedFiles.push(path)
        continue
      }
      workbookPath = path
      workbookBytes = await entry.async('uint8array')
      continue
    }

    if (isVttName(path)) {
      const slot = matchMediaSlotFromPath(path)
      if (slot === 'intro') {
        unusedFiles.push(path)
        warnings.push(`Ignored ${path}. The Intro Video folder is not part of the template.`)
        continue
      }
      if (!slot || !slotSupportsCaptions(slot)) {
        unusedFiles.push(path)
        warnings.push(
          slot
            ? `Captions file ${path} cannot be used for ${SLOT_FOLDER_LABELS[slot]}.`
            : `Captions file ${path} was not in a named video folder, so it was not added.`,
        )
        continue
      }
      const bytes = await entry.async('uint8array')
      const list = captionCandidates[slot] ?? []
      list.push({
        slot,
        zipPath: path,
        file: bytesToVideoFile(path, bytes),
      })
      captionCandidates[slot] = list
      continue
    }

    if (!isMediaName(path)) {
      unusedFiles.push(path)
      continue
    }

    const slot = matchMediaSlotFromPath(path)
    if (slot === 'intro') {
      unusedFiles.push(path)
      warnings.push(`Ignored ${path}. The Intro Video folder is not part of the template.`)
      continue
    }
    if (!slot) {
      unusedFiles.push(path)
      warnings.push(
        `File ${path} was not in a named folder, so it was not added to the builder.`,
      )
      continue
    }
    if (IMAGE_SLOT_IDS.includes(slot) && !isImageName(path)) {
      unusedFiles.push(path)
      warnings.push(`${SLOT_FOLDER_LABELS[slot]} needs a JPG, PNG, WebP, or GIF (${path}).`)
      continue
    }
    if (slot === 'observe-summary-audio' && !isAudioName(path)) {
      unusedFiles.push(path)
      warnings.push(`Hazard Summary Audio needs an MP3, M4A, WAV, or OGG (${path}).`)
      continue
    }
    if (
      !IMAGE_SLOT_IDS.includes(slot) &&
      slot !== 'observe-summary-audio' &&
      !isVideoName(path)
    ) {
      unusedFiles.push(path)
      warnings.push(`${SLOT_FOLDER_LABELS[slot]} needs a video file (${path}).`)
      continue
    }
    if (isVideoName(path)) {
      if (fileNameIsLandscape(path) && !isLandscapeVideoSlot(slot)) {
        unusedFiles.push(path)
        warnings.push(
          `Observe Hazard Scenario uses one portrait video for both layouts. Ignored ${path}.`,
        )
        continue
      }
      if (!fileNameIsLandscape(path) && !fileNameIsPortraitVideo(path)) {
        unusedFiles.push(path)
        warnings.push(
          `${path} was skipped. Portrait videos end in _web.mp4 and landscape videos end in _PC_web.mp4.`,
        )
        continue
      }
    }
    if (videos[slot]) {
      warnings.push(
        `Ignoring extra file ${path} for ${slot} (already using ${videos[slot]?.zipPath}).`,
      )
      unusedFiles.push(path)
      continue
    }
    const bytes = await entry.async('uint8array')
    videos[slot] = {
      slot,
      zipPath: path,
      file: bytesToVideoFile(path, bytes),
    }
  }

  const parsed = requireWorkbook
    ? workbookBytes
      ? parseWorkbookBytes(workbookBytes, warnings, 'upload')
      : null
    : null
  const englishText =
    requireWorkbook && workbookBytes ? parseWorkbookBytes(workbookBytes, [], 'text') : undefined

  if (requireWorkbook && !workbookBytes) {
    throw new Error('Zip must include lesson.xls or lesson.xlsx.')
  }

  const missing = requireWorkbook ? REQUIRED_VIDEO_SLOTS.filter((slot) => !videos[slot]) : []
  if (missing.length > 0) {
    warnings.push(
      `No video in ${missing.map((slot) => SLOT_FOLDER_LABELS[slot]).join(', ')}.`,
    )
  }

  if (videos['process-3'] && !videos['process-2']) {
    warnings.push('Process Video 3 was ignored because Process Coaching Video / Video 2 is missing.')
    delete videos['process-3']
    delete captionCandidates['process-3']
  }
  if (videos['anticipate-3'] && !videos['anticipate-2']) {
    warnings.push(
      'Anticipate Video 3 was ignored because Anticipate Coaching Video / Video 2 is missing.',
    )
    delete videos['anticipate-3']
    delete captionCandidates['anticipate-3']
  }

  const captions: Partial<Record<VideoSlotId, ImportedVideoFile>> = {}
  for (const [slotKey, candidates] of Object.entries(captionCandidates) as Array<
    [VideoSlotId, ImportedVideoFile[]]
  >) {
    const chosen = pickCaptionForSlot(
      slotKey,
      candidates,
      videos[slotKey],
      warnings,
      unusedFiles,
    )
    if (chosen) captions[slotKey] = chosen
  }

  if (!parsed) {
    if (Object.keys(videos).length === 0 && Object.keys(captions).length === 0) {
      throw new Error('Zip has no media files in the named folders.')
    }
    return {
      lesson: emptyLessonFields(),
      copy: {},
      questions: [],
      mediaMetadata: {},
      videos,
      captions,
      warnings,
      unusedFiles,
    }
  }

  return {
    ...parsed,
    videos,
    captions,
    warnings,
    unusedFiles,
    englishText,
    workbookFileName: basename(workbookPath),
  }
}
