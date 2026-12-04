import { readInroadsMvpDefinition } from '@/activities/inroadsMvpDefinition'
import { services } from '@/app/container'
import {
  languageFromWorkbookFileName,
  orderLessonFiles,
  planWorkbookImport,
  workbookLessonName,
  type ExistingLessonIdentity,
  type WorkbookLessonFile,
} from '@/lib/inroadsMvp/bulkWorkbookImport'
import { lessonVersionKey } from '@/lib/inroadsMvp/lessonVersions'
import { parseImportWorkbook } from '@/lib/inroadsMvp/parseImportPackage'
import {
  canonicalizeLessonCountry,
  canonicalizeLessonLanguage,
  isWorkbookName,
} from '@/lib/inroadsMvp/packageSpec'
import { isInroadsMvpActivity, isInroadsMvpChildActivity } from '@/types/inroadsMvp'
import { createBlankInroadsMvp, duplicateInroadsMvpVersion } from '@/services/createInroadsMvp'
import { replaceInroadsMvpWorkbook } from '@/services/inroadsMvpImport'
import {
  markDraftLanguageVariantsAvailable,
  setLessonQueuePlacement,
} from '@/services/publishInroadsMvp'
import { removeInroadsMvpParent } from '@/services/removeInroadsMvp'
import type { ActivitySummary } from '@/types/activity'

export type WorkbookCreateChoice =
  | { action: 'create' }
  | { action: 'add-language'; lessonId: string }
  | { action: 'replace'; lessonId: string }
  | { action: 'skip' }

export type WorkbookCreatePrompt = {
  fileName: string
  lessonName: string
  title: string
  country: string
  language: string
  localeMatches: ExistingLessonIdentity[]
  countryMatches: ExistingLessonIdentity[]
}

export type BulkWorkbookImportResult = {
  fileName: string
  lessonName: string
  language: string
  lessonId: string
  action: 'created' | 'added-language' | 'updated' | 'skipped'
}

export type BulkWorkbookImportFailure = {
  fileName: string
  message: string
}

export type BulkWorkbookImportReport = {
  results: BulkWorkbookImportResult[]
  failures: BulkWorkbookImportFailure[]
}

type PreparedWorkbook = {
  file: File
  lesson: WorkbookLessonFile
}

function errorMessage(cause: unknown, fallback: string): string {
  return cause instanceof Error ? cause.message : fallback
}

async function prepareWorkbook(file: File): Promise<PreparedWorkbook | BulkWorkbookImportFailure> {
  if (!isWorkbookName(file.name)) {
    return { fileName: file.name, message: 'Choose a .xls or .xlsx file.' }
  }
  let parsed
  try {
    parsed = await parseImportWorkbook(file)
  } catch (cause) {
    return { fileName: file.name, message: errorMessage(cause, 'Could not read the spreadsheet.') }
  }
  const lessonName = workbookLessonName(parsed.lesson.title, parsed.lesson.country)
  const language = languageFromWorkbookFileName(file.name)
  if (!lessonName) {
    return {
      fileName: file.name,
      message: 'The spreadsheet needs a title in C3 and a country in C2.',
    }
  }
  if (!language) {
    return {
      fileName: file.name,
      message: `Couldn't tell the language from "${file.name}". End the file name with the language, for example Lane Changes_Poland_English.xlsx.`,
    }
  }
  return {
    file,
    lesson: {
      fileName: file.name,
      lessonName,
      language,
      title: parsed.lesson.title.trim(),
      country: parsed.lesson.country.trim(),
      description: parsed.lesson.description.trim(),
      cardTitle: parsed.lesson.cardTitle?.trim() ?? '',
      sku: parsed.lesson.sku?.trim() ?? '',
    },
  }
}

function isFailure(
  value: PreparedWorkbook | BulkWorkbookImportFailure,
): value is BulkWorkbookImportFailure {
  return 'message' in value
}

async function loadExistingLessons(summaries: ActivitySummary[]): Promise<ExistingLessonIdentity[]> {
  const parents = summaries.filter(
    (item) => isInroadsMvpActivity(item.tags) && !isInroadsMvpChildActivity(item.tags),
  )
  const existing: ExistingLessonIdentity[] = []
  for (const summary of parents) {
    const activity = await services.persistence.getById(summary.id)
    const mvp = activity ? readInroadsMvpDefinition(activity) : null
    if (!activity || !mvp) continue
    existing.push({
      id: summary.id,
      title: activity.metadata.title.trim() || summary.title,
      lessonTitle: mvp.lessonTitle.trim(),
      country: canonicalizeLessonCountry(mvp.country),
      language: canonicalizeLessonLanguage(mvp.language) || 'English',
      sku: mvp.sku.trim(),
      createdAt: activity.metadata.createdAt,
    })
  }
  return existing
}

function rememberLesson(existing: ExistingLessonIdentity[], lesson: WorkbookLessonFile, id: string): void {
  existing.push({
    id,
    title: lesson.lessonName,
    lessonTitle: lesson.cardTitle || lesson.title,
    country: canonicalizeLessonCountry(lesson.country),
    language: canonicalizeLessonLanguage(lesson.language) || lesson.language,
    sku: lesson.sku ?? '',
  })
}

async function importOneWorkbook(
  item: PreparedWorkbook,
  existing: ExistingLessonIdentity[],
  decide: ((prompt: WorkbookCreatePrompt) => Promise<WorkbookCreateChoice>) | undefined,
  onProgress?: (message: string) => void,
): Promise<BulkWorkbookImportResult> {
  const { file, lesson } = item
  const plan = planWorkbookImport(lesson, existing)
  let targetId = ''
  let action: BulkWorkbookImportResult['action'] = 'updated'

  if (plan.type === 'update') {
    targetId = plan.lessonId
    onProgress?.(`Updating ${lesson.language} on ${lesson.lessonName}…`)
    await replaceInroadsMvpWorkbook(targetId, file, onProgress)
    return {
      fileName: lesson.fileName,
      lessonName: lesson.lessonName,
      language: lesson.language,
      lessonId: targetId,
      action: 'updated',
    }
  }

  if (!decide) {
    throw new Error(
      `${lesson.lessonName} (${lesson.language}) is not in the studio yet. Choose whether to create it.`,
    )
  }
  const choice = await decide({
    fileName: lesson.fileName,
    lessonName: lesson.lessonName,
    title: lesson.title,
    country: lesson.country,
    language: lesson.language,
    localeMatches: plan.localeMatches,
    countryMatches: plan.countryMatches,
  })
  if (choice.action === 'skip') {
    return {
      fileName: lesson.fileName,
      lessonName: lesson.lessonName,
      language: lesson.language,
      lessonId: '',
      action: 'skipped',
    }
  }

  let createdId = ''
  try {
    if (choice.action === 'replace') {
      if (!plan.localeMatches.some((match) => match.id === choice.lessonId)) {
        throw new Error('Choose one of the matching activities to replace.')
      }
      targetId = choice.lessonId
      action = 'updated'
      onProgress?.(`Updating ${lesson.language} on ${lesson.lessonName}…`)
    } else if (choice.action === 'add-language') {
      if (!plan.countryMatches.some((match) => match.id === choice.lessonId)) {
        throw new Error('Choose an activity in this country to add the language to.')
      }
      onProgress?.(`Adding ${lesson.language} to ${lesson.lessonName}…`)
      createdId = await duplicateInroadsMvpVersion(choice.lessonId, lesson.language)
      targetId = createdId
      action = 'added-language'
    } else {
      onProgress?.(`Creating ${lesson.lessonName}…`)
      createdId = await createBlankInroadsMvp(
        lesson.lessonName,
        lesson.description,
        lesson.country,
        lesson.language,
      )
      targetId = createdId
      action = 'created'
    }
    await replaceInroadsMvpWorkbook(targetId, file, onProgress)
    if (createdId) {
      await setLessonQueuePlacement(createdId, 'available', null, undefined, undefined, null, '')
      rememberLesson(existing, lesson, createdId)
    }
  } catch (cause) {
    if (createdId) {
      try {
        await removeInroadsMvpParent(createdId)
      } catch {
        // The import failed; ignore cleanup errors.
      }
    }
    throw cause
  }

  return {
    fileName: lesson.fileName,
    lessonName: lesson.lessonName,
    language: lesson.language,
    lessonId: targetId,
    action,
  }
}

export async function importInroadsMvpWorkbooks(
  files: File[],
  summaries: ActivitySummary[],
  onProgress?: (message: string) => void,
  decide?: (prompt: WorkbookCreatePrompt) => Promise<WorkbookCreateChoice>,
): Promise<BulkWorkbookImportReport> {
  const results: BulkWorkbookImportResult[] = []
  const failures: BulkWorkbookImportFailure[] = []
  const existingLessons = await loadExistingLessons(summaries)
  const groups = new Map<string, PreparedWorkbook[]>()
  const groupOrder: string[] = []

  for (const file of files) {
    onProgress?.(`Reading ${file.name}…`)
    const prepared = await prepareWorkbook(file)
    if (isFailure(prepared)) {
      failures.push(prepared)
      continue
    }
    const key = lessonVersionKey(prepared.lesson.lessonName)
    const group = groups.get(key)
    if (group) {
      group.push(prepared)
    } else {
      groups.set(key, [prepared])
      groupOrder.push(key)
    }
  }

  for (const key of groupOrder) {
    const group = groups.get(key) ?? []
    const first = group[0]
    if (!first) continue
    const rank = new Map(
      orderLessonFiles(group.map((entry) => entry.lesson)).map((lesson, index) => [lesson, index]),
    )
    const ordered = [...group].sort(
      (left, right) => (rank.get(left.lesson) ?? 0) - (rank.get(right.lesson) ?? 0),
    )
    let lessonId = ''
    for (const item of ordered) {
      try {
        const result = await importOneWorkbook(item, existingLessons, decide, onProgress)
        results.push(result)
        if (result.action !== 'skipped') lessonId = result.lessonId
      } catch (cause) {
        failures.push({
          fileName: item.lesson.fileName,
          message: errorMessage(cause, `Failed to import ${item.lesson.fileName}`),
        })
      }
    }
    if (lessonId) await markDraftLanguageVariantsAvailable(lessonId)
  }

  return { results, failures }
}
