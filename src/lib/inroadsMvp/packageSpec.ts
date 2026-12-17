import { lessonCountryCode } from '@/lib/inroadsMvp/lessonCountries'
import { LANGUAGE_ALIASES } from '@/lib/inroadsMvp/lessonLanguages'

export { LESSON_LANGUAGE_OPTIONS } from '@/lib/inroadsMvp/lessonLanguages'
export {
  LESSON_COUNTRY_KEYWORDS,
  LESSON_COUNTRY_OPTIONS,
  canonicalizeLessonCountry,
  lessonCountryCode,
} from '@/lib/inroadsMvp/lessonCountries'

export const WORKBOOK_EXTENSIONS = ['.xls', '.xlsx'] as const

export const WORKBOOK_REPLACE_ID = 'workbook' as const
export type WorkbookReplaceId = typeof WORKBOOK_REPLACE_ID

export const WORKBOOK_FILE_ACCEPT =
  '.xls,.xlsx,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export const VIDEO_SLOT_IDS = [
  'preview-image',
  'intro',
  'observe-1',
  'observe-summary-audio',
  'observe-coaching',
  'observe-coaching-landscape',
  'observe-explanation',
  'process-1',
  'process-1-landscape',
  'process-2',
  'process-2-landscape',
  'process-3',
  'anticipate-1',
  'anticipate-1-landscape',
  'anticipate-2',
  'anticipate-2-landscape',
  'anticipate-3',
] as const

export type VideoSlotId = (typeof VIDEO_SLOT_IDS)[number]
export type ReplaceSlotId = VideoSlotId | WorkbookReplaceId

export const REQUIRED_VIDEO_SLOTS: readonly VideoSlotId[] = [
  'observe-1',
  'process-1',
  'anticipate-1',
]

export const LIBRARY_ONLY_SLOTS: readonly VideoSlotId[] = []

export const IMAGE_SLOT_IDS: readonly VideoSlotId[] = [
  'preview-image',
  'observe-explanation',
]
export const AUDIO_SLOT_IDS: readonly VideoSlotId[] = ['observe-summary-audio']

export type SlotMediaKind = 'video' | 'image' | 'audio'

export function mediaKindForSlot(slot: VideoSlotId): SlotMediaKind {
  if (IMAGE_SLOT_IDS.includes(slot)) return 'image'
  if (AUDIO_SLOT_IDS.includes(slot)) return 'audio'
  return 'video'
}

export function slotFileAccept(slot: VideoSlotId): string {
  const kind = mediaKindForSlot(slot)
  if (kind === 'image') {
    return 'image/jpeg,image/png,image/webp,image/gif,.jpg,.jpeg,.png,.webp,.gif'
  }
  if (kind === 'audio') {
    return 'audio/mpeg,audio/mp4,audio/wav,audio/ogg,.mp3,.m4a,.wav,.ogg'
  }
  return 'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov,text/vtt,.vtt'
}

export function fileMatchesSlot(slot: VideoSlotId, file: File): boolean {
  const kind = mediaKindForSlot(slot)
  const type = file.type.toLowerCase()
  if (kind === 'image') return isImageName(file.name) || type.startsWith('image/')
  if (kind === 'audio') return isAudioName(file.name) || type.startsWith('audio/')
  return isVideoName(file.name) || type.startsWith('video/')
}

export const TEMPLATE_FOLDER_SLOT_IDS: readonly VideoSlotId[] = [
  'preview-image',
  'observe-1',
  'observe-summary-audio',
  'observe-coaching',
  'observe-explanation',
  'process-1',
  'process-2',
  'anticipate-1',
  'anticipate-2',
]

/** Portrait slot for a landscape twin, or the slot itself when it is already portrait. */
const PORTRAIT_SLOT_BY_LANDSCAPE: Partial<Record<VideoSlotId, VideoSlotId>> = {
  'observe-coaching-landscape': 'observe-coaching',
  'process-1-landscape': 'process-1',
  'process-2-landscape': 'process-2',
  'anticipate-1-landscape': 'anticipate-1',
  'anticipate-2-landscape': 'anticipate-2',
}

export function isLandscapeVideoSlot(slot: VideoSlotId): boolean {
  return slot in PORTRAIT_SLOT_BY_LANDSCAPE
}

export function portraitSlotId(slot: VideoSlotId): VideoSlotId {
  return PORTRAIT_SLOT_BY_LANDSCAPE[slot] ?? slot
}

/** Landscape file for this slot. Observe challenge has none — one panoramic file covers both layouts. */
export function landscapeSlotFor(slot: VideoSlotId): VideoSlotId | null {
  const portrait = portraitSlotId(slot)
  const match = (Object.entries(PORTRAIT_SLOT_BY_LANDSCAPE) as Array<[VideoSlotId, VideoSlotId]>).find(
    ([, base]) => base === portrait,
  )
  return match?.[0] ?? null
}

export const SHEET_NAMES = {
  lesson: 'Lesson',
  copy: 'Instructions',
  copyLegacy: 'Copy',
  questions: 'Questions',
  metadata: 'Metadata',
} as const

/** Workbook tabs that hold section | field | text copy rows. */
export const COPY_SHEET_ALIASES = [
  SHEET_NAMES.copy,
  SHEET_NAMES.copyLegacy,
  'Instruction',
] as const

export const LESSON_KEYS = [
  'title',
  'description',
  'sku',
  'intro_first_visit',
  'language',
  'button',
  'submit',
  'challenge_passed',
  'challenge_failed',
  'maneuver',
  'roadway',
  'traffic_density',
  'time_of_day',
  'road_conditions',
  'pts',
  'detection',
  'accuracy',
  'coaching',
  'q1',
  'q2',
  'q3',
  'observation',
  'process',
  'anticipation',
] as const

export function canonicalizeLessonLanguage(value: string): string {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const lower = trimmed.toLowerCase()
  const direct = LANGUAGE_ALIASES[lower]
  if (direct) return direct
  // Workbooks store a locale tag such as en-SE. The language is the first part.
  const primary = lower.split(/[-_]/)[0] ?? ''
  if (primary && primary !== lower) {
    const fromTag = LANGUAGE_ALIASES[primary]
    if (fromTag) return fromTag
  }
  return trimmed
}

/** ISO 639 language code, such as it for Italian. */
export function lessonLanguageCode(language: string): string {
  const canonical = canonicalizeLessonLanguage(language)
  if (!canonical) return ''
  const code = Object.entries(LANGUAGE_ALIASES).find(
    ([key, name]) => name === canonical && /^[a-z]{2}$/.test(key),
  )
  return code?.[0] ?? ''
}

/**
 * Locale for the Language row's Upload text cell: language code plus country code.
 * Italian in Italy is it-IT. English in the United Kingdom is en-UK.
 */
export function lessonUploadLocaleTag(language: string, country: string): string {
  const lang = lessonLanguageCode(language)
  const region = lessonCountryCode(country)
  if (lang && region) return `${lang}-${region}`
  return lang || lessonLanguageTag(language)
}

/** Locale written when a country is not known. English uses the workbook's en-US tag. */
export function lessonLanguageTag(language: string): string {
  const canonical = canonicalizeLessonLanguage(language)
  if (!canonical) return ''
  if (canonical === 'English') return 'en-US'
  return lessonLanguageCode(language) || canonical
}

export const COPY_SECTIONS = ['observe', 'process', 'anticipate'] as const
export type CopySection = (typeof COPY_SECTIONS)[number]

export const COPY_FIELDS = [
  'instruction',
  'instruction_pill',
  'instruction_desktop',
  'maneuver',
  'roadway',
  'traffic_density',
  'time_of_day',
  'road_conditions',
  'hazard_name',
  'core_competency',
  'hazard_explanation',
  'success_result',
  'fail_screen',
  '2_attempts',
  '3_attempts',
  'time_out',
  'missed_1_attempt',
  'missed_2_attempts',
  'missed_2_attempt',
  'no_clicks_remain',
  'second_instruction',
  'second_instruction_pill',
  'second_score_threshold',
] as const
export type CopyField = (typeof COPY_FIELDS)[number]

export const QUESTION_KIND_VALUES = ['severity', 'theory'] as const
export const QUESTION_SECTIONS = ['observe', 'process', 'anticipate'] as const
export const ANSWER_COLUMNS = ['a', 'b', 'c', 'd', 'e', 'f'] as const

export const QUESTION_HEADERS = [
  'section',
  'segment',
  'kind',
  'question_text',
  'explanation',
  'correct_explanation',
  'show_explanation',
  'correct',
  'a_text',
  'a_points',
  'b_text',
  'b_points',
  'c_text',
  'c_points',
  'd_text',
  'd_points',
  'e_text',
  'e_points',
  'f_text',
  'f_points',
] as const

export const HIDDEN_QUESTION_HEADERS = [
  'segment',
  'a_points',
  'b_points',
  'c_points',
  'd_text',
  'd_points',
  'e_text',
  'e_points',
  'f_text',
  'f_points',
] as const

const SKIP_PATH_PATTERN = /(^|\/)(\.|__macosx)/i

export const SLOT_FOLDER_LABELS: Record<VideoSlotId, string> = {
  'preview-image': 'Preview Image',
  intro: 'Intro Video',
  'observe-1': 'Observe Hazard Scenario',
  'observe-summary-audio': 'Hazard Summary Audio',
  'observe-coaching': 'Observe Coaching Video',
  'observe-coaching-landscape': 'Observe Coaching Video (_PC_web)',
  'observe-explanation': 'Observe Explanation Image',
  'process-1': 'Process Lesson',
  'process-1-landscape': 'Process Lesson (_PC_web)',
  'process-2': 'Process Coaching Video',
  'process-2-landscape': 'Process Coaching Video (_PC_web)',
  'process-3': 'Process Video 3',
  'anticipate-1': 'Anticipate Lesson',
  'anticipate-1-landscape': 'Anticipate Lesson (_PC_web)',
  'anticipate-2': 'Anticipate Coaching Video',
  'anticipate-2-landscape': 'Anticipate Coaching Video (_PC_web)',
  'anticipate-3': 'Anticipate Video 3',
}

export function basename(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
  return parts[parts.length - 1] ?? path
}

export function parentFolderName(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
  if (parts.length < 2) return ''
  return parts[parts.length - 2] ?? ''
}

export function shouldIgnoreZipPath(path: string): boolean {
  const normalized = path.replace(/\\/g, '/')
  if (SKIP_PATH_PATTERN.test(normalized)) return true
  return basename(normalized).startsWith('~$')
}

/** Observe tap-zone JSON written into a full package. Not lesson media. */
export function isHazardTriggerExportName(path: string): boolean {
  const name = basename(path).toLowerCase()
  return name === 'triggers.json' || name.endsWith('-triggers.json')
}

export function isWorkbookName(filename: string): boolean {
  const name = basename(filename).toLowerCase()
  if (name.startsWith('~$')) return false
  return WORKBOOK_EXTENSIONS.some((ext) => name.endsWith(ext))
}

export function isVideoName(filename: string): boolean {
  return /\.(mp4|webm|mov)$/i.test(basename(filename))
}

export function isImageName(filename: string): boolean {
  return /\.(jpe?g|png|webp|gif)$/i.test(basename(filename))
}

export function isAudioName(filename: string): boolean {
  return /\.(mp3|m4a|wav|ogg)$/i.test(basename(filename))
}

export function isVttName(filename: string): boolean {
  return /\.vtt$/i.test(basename(filename))
}

export function isMediaName(filename: string): boolean {
  return isVideoName(filename) || isImageName(filename) || isAudioName(filename)
}

/** Video slots that may include a sibling .vtt captions file in the same folder. */
export function slotSupportsCaptions(slot: VideoSlotId): boolean {
  // Lesson/scenario clips are interactive or silent; captions belong on coaching videos.
  // Portrait and landscape share that one file, so the _PC_web cut has no captions of its own.
  if (isLandscapeVideoSlot(slot)) return false
  return slot === 'observe-coaching' || slot === 'process-2' || slot === 'anticipate-2'
}

export function captionsFileAccept(): string {
  return 'text/vtt,.vtt'
}

export function videoMimeForName(filename: string): string {
  const ext = basename(filename).split('.').pop()?.toLowerCase()
  if (ext === 'webm') return 'video/webm'
  if (ext === 'mov') return 'video/quicktime'
  if (ext === 'png') return 'image/png'
  if (ext === 'webp') return 'image/webp'
  if (ext === 'gif') return 'image/gif'
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg'
  if (ext === 'mp3') return 'audio/mpeg'
  if (ext === 'm4a') return 'audio/mp4'
  if (ext === 'wav') return 'audio/wav'
  if (ext === 'ogg') return 'audio/ogg'
  if (ext === 'vtt') return 'text/vtt'
  return 'video/mp4'
}

export function normalizeLabel(value: string): string {
  return value
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/** Map a folder or file label such as "Observe Coaching Video" to a slot. */
export function matchMediaSlot(label: string): VideoSlotId | null {
  const n = normalizeLabel(label)
  if (!n) return null
  for (const slot of VIDEO_SLOT_IDS) {
    if (isLandscapeVideoSlot(slot)) continue
    if (normalizeLabel(SLOT_FOLDER_LABELS[slot]) === n) return slot
  }
  return matchBaseSlotLabel(n)
}

function matchBaseSlotLabel(n: string): VideoSlotId | null {
  if (!n) return null
  if (/^preview( image)?$/.test(n)) return 'preview-image'
  if (/^intro( video)?$/.test(n)) return 'intro'
  if (/^observe explanation( image)?$/.test(n)) return 'observe-explanation'
  if (/^hazard summary audio$/.test(n)) return 'observe-summary-audio'
  if (/^observe coaching( video)?( meta)?$/.test(n)) return 'observe-coaching'
  if (/^observe( hazard)?( scenario)?$/.test(n) && n !== 'observe') {
    if (/hazard|scenario/.test(n)) return 'observe-1'
  }
  if (/^observe( video)?( 1)?$/.test(n)) return 'observe-1'
  if (/^process( coaching( video)?| video 2)$/.test(n)) return 'process-2'
  if (/^process video 3$/.test(n)) return 'process-3'
  if (/^process lesson( video)?$/.test(n)) return 'process-1'
  if (/^process( video)?( 1)?$/.test(n)) return 'process-1'
  if (/^anticipate( coaching( video)?| video 2)$/.test(n)) return 'anticipate-2'
  if (/^anticipate video 3$/.test(n)) return 'anticipate-3'
  if (/^anticipate lesson( video)?$/.test(n)) return 'anticipate-1'
  if (/^anticipate( video)?( 1)?$/.test(n)) return 'anticipate-1'
  return null
}

const PORTRAIT_VIDEO_SUFFIX = '_web.mp4'
const LANDSCAPE_VIDEO_SUFFIX = '_PC_web.mp4'

/** True when the file name ends with _web.mp4 and is not the _PC_web landscape cut. */
export function fileNameIsPortraitVideo(filename: string): boolean {
  const name = basename(filename).toLowerCase()
  return name.endsWith(PORTRAIT_VIDEO_SUFFIX) && !name.endsWith(LANDSCAPE_VIDEO_SUFFIX.toLowerCase())
}

/** True when the file name ends with _PC_web.mp4, the landscape cut in the same folder. */
export function fileNameIsLandscape(filename: string): boolean {
  return basename(filename).toLowerCase().endsWith(LANDSCAPE_VIDEO_SUFFIX.toLowerCase())
}

function withVideoEnding(filename: string, ending: string): string {
  const name = filename.trim()
  const lower = name.toLowerCase()
  if (lower.endsWith(LANDSCAPE_VIDEO_SUFFIX.toLowerCase())) {
    return `${name.slice(0, -LANDSCAPE_VIDEO_SUFFIX.length)}${ending}`
  }
  if (lower.endsWith(PORTRAIT_VIDEO_SUFFIX)) {
    return `${name.slice(0, -PORTRAIT_VIDEO_SUFFIX.length)}${ending}`
  }
  if (lower.endsWith('.mp4')) return `${name.slice(0, -'.mp4'.length)}${ending}`
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  return `${stem}${ending}`
}

/** Ensure an exported portrait file name ends with _web.mp4. */
export function withPortraitSuffix(filename: string): string {
  return withVideoEnding(filename, PORTRAIT_VIDEO_SUFFIX)
}

/** Ensure an exported landscape file name ends with _PC_web.mp4. */
export function withLandscapeSuffix(filename: string): string {
  return withVideoEnding(filename, LANDSCAPE_VIDEO_SUFFIX)
}

/** Prefer a named folder in the path; fall back to the file name (e.g. Intro Video.mp4). */
export function matchMediaSlotFromPath(path: string): VideoSlotId | null {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean)
  const file = parts[parts.length - 1] ?? ''
  let slot: VideoSlotId | null = null
  for (let i = parts.length - 2; i >= 0; i--) {
    const matched = matchMediaSlot(parts[i] ?? '')
    if (matched) {
      slot = portraitSlotId(matched)
      break
    }
  }
  if (!slot && file) {
    const label = basename(file)
      .replace(/_pc_web\.mp4$/i, '')
      .replace(/_web\.mp4$/i, '')
    slot = matchMediaSlot(label || file)
  }
  if (!slot) return null
  slot = portraitSlotId(slot)
  // _PC_web.mp4 marks the landscape video. _web.mp4 is the portrait cut.
  // Captions stay on the portrait slot and are shared.
  if (!fileNameIsLandscape(file) || isVttName(file)) return slot
  return landscapeSlotFor(slot) ?? slot
}

export const IMPORT_README = `Inroads MVP import
==================

Upload one zip that contains:
  - lesson.xls or lesson.xlsx (workbook)
  - one portrait video per named folder, ending in _web.mp4
  - an optional landscape video in that same folder, ending in _PC_web.mp4
  - optional .vtt closed-caption file in the same folder as each video

Download template is that zip with lesson.xlsx and the named folders already created.
Put one video in each folder you want filled. On import, the workbook and those videos
are applied to the builder together (Observe, Process, and Anticipate slots).
Put a .vtt next to a video (same folder; same basename preferred) to attach captions.
Portrait and landscape share that captions file.
Portrait videos end in _web.mp4, for example Lesson_web.mp4.
Only landscape videos end in _PC_web.mp4, for example Lesson_PC_web.mp4.
A full package also includes a {lesson}-triggers.json file of the Observe hazard tap zones.
That file is not imported.

Folder names (case-insensitive):

  Preview Image/             (JPG, PNG, WebP, or GIF — demo tile and title screen)
  Observe Hazard Scenario/
  Hazard Summary Audio/       (MP3, M4A, WAV, or OGG — plays after the learner taps Continue)
  Observe Coaching Video/     (Coach_web.mp4, optional Coach_PC_web.mp4)
  Observe Explanation Image/  (JPG, PNG, WebP, or GIF)
  Process Lesson/             (Lesson_web.mp4, optional Lesson_PC_web.mp4)
  Process Coaching Video/     (Process Video 2; Coaching_web.mp4, optional Coaching_PC_web.mp4)
  Anticipate Lesson/          (Lesson_web.mp4, optional Lesson_PC_web.mp4)
  Anticipate Coaching Video/  (Anticipate Video 2; Coaching_web.mp4, optional Coaching_PC_web.mp4)

Observe Hazard Scenario is a single panoramic _web.mp4 file. It is used for both layouts.
Landscape _PC_web.mp4 files are optional. A lesson can keep only the portrait video.

Required folders: none. Videos in the named folders are optional.

Workbook
--------
One sheet named "Activity text".
Columns: Key | Screen | Element | Text | Upload text | When
Text is the source copy. Upload text is what this lesson version uses.
The Key column is the stable id. Leave Key and When as they are.
Mark the correct choice as "Answer A (correct)" (B, C, …).
Language is a locale tag such as en-US. Older workbooks without a Key column still import.

Draw additional tap hazards in the Observe editor after import if needed.

Videos: .mp4, .webm, or .mov
Images: .jpg, .jpeg, .png, .webp, .gif
Audio: .mp3, .m4a, .wav, or .ogg
`
