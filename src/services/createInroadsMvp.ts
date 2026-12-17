import { createAnticipateActivity } from '@/activities/createAnticipateActivity'
import { createInroadsMvpActivity } from '@/activities/createInroadsMvpActivity'
import { createProcessActivity } from '@/activities/createProcessActivity'
import { createSeeActivity } from '@/activities/createSeeActivity'
import { readAnticipateDefinition, writeAnticipateDefinition } from '@/activities/anticipateDefinition'
import {
  readInroadsMvpDefinition,
  readInroadsMvpEnglishTextReference,
  writeInroadsMvpDefinition,
  writeInroadsMvpEnglishTextReference,
} from '@/activities/inroadsMvpDefinition'
import { readProcessDefinition, writeProcessDefinition } from '@/activities/processDefinition'
import { readSeeDefinition, writeSeeDefinition } from '@/activities/seeDefinition'
import { services } from '@/app/container'
import { canonicalizeLessonCountry, canonicalizeLessonLanguage } from '@/lib/inroadsMvp/packageSpec'
import { INROADS_MVP_CHILD_TAG } from '@/types/inroadsMvp'
import type { ActivityDefinition } from '@/types/activity'

export async function createBlankInroadsMvp(
  title: string,
  description = '',
  country = '',
  language = '',
): Promise<string> {
  const base = title.trim() || 'Inroads MVP'

  const see = createSeeActivity(`${base} · Observe`)
  see.metadata.tags = [...see.metadata.tags, INROADS_MVP_CHILD_TAG]
  const savedSee = await services.persistence.save(see)

  const process = createProcessActivity(`${base} · Process`)
  process.metadata.tags = [...process.metadata.tags, INROADS_MVP_CHILD_TAG]
  const savedProcess = await services.persistence.save(process)

  const anticipate = createAnticipateActivity(`${base} · Anticipate`)
  anticipate.metadata.tags = [...anticipate.metadata.tags, INROADS_MVP_CHILD_TAG]
  const savedAnticipate = await services.persistence.save(anticipate)

  const mvp = createInroadsMvpActivity(base, savedSee.id, savedProcess.id, savedAnticipate.id)
  mvp.metadata.description = description.trim()
  const definition = readInroadsMvpDefinition(mvp)
  const saved = await services.persistence.save(
    definition
      ? writeInroadsMvpDefinition(mvp, {
          ...definition,
          country: canonicalizeLessonCountry(country),
          language: canonicalizeLessonLanguage(language) || definition.language,
          reviewStatus: 'available',
          releaseBucketId: '',
        })
      : mvp,
  )
  return saved.id
}

export async function duplicateInroadsMvpVersion(
  sourceId: string,
  language = '',
  options?: { title?: string },
): Promise<string> {
  const parent = await loadActivityOrThrow(sourceId)
  const mvp = readInroadsMvpDefinition(parent)
  if (!mvp) throw new Error('Inroads MVP definition was not found')

  const titleOverride = options?.title?.trim() ?? ''
  const base = titleOverride || parent.metadata.title.trim() || 'Inroads MVP'
  const creatingLanguage = Boolean(language.trim())
  const seeSource = readSeeDefinition(await loadActivityOrThrow(mvp.seeActivityId))
  const processSource = readProcessDefinition(await loadActivityOrThrow(mvp.processActivityId))
  const anticipateSource = readAnticipateDefinition(
    await loadActivityOrThrow(mvp.anticipateActivityId),
  )

  const see = createSeeActivity(`${base} · Observe`)
  see.metadata.tags = [...see.metadata.tags, INROADS_MVP_CHILD_TAG]
  const savedSee = await services.persistence.save(writeSeeDefinition(see, seeSource))

  const process = createProcessActivity(`${base} · Process`)
  process.metadata.tags = [...process.metadata.tags, INROADS_MVP_CHILD_TAG]
  const savedProcess = await services.persistence.save(
    writeProcessDefinition(process, processSource),
  )

  const anticipate = createAnticipateActivity(`${base} · Anticipate`)
  anticipate.metadata.tags = [...anticipate.metadata.tags, INROADS_MVP_CHILD_TAG]
  const savedAnticipate = await services.persistence.save(
    writeAnticipateDefinition(anticipate, anticipateSource),
  )

  const copy = createInroadsMvpActivity(base, savedSee.id, savedProcess.id, savedAnticipate.id)
  copy.metadata.description = parent.metadata.description
  const next = writeInroadsMvpDefinition(copy, {
    ...mvp,
    language: creatingLanguage
      ? canonicalizeLessonLanguage(language)
      : titleOverride
        ? mvp.language
        : '',
    languageTag: creatingLanguage ? '' : mvp.languageTag,
    seeActivityId: savedSee.id,
    processActivityId: savedProcess.id,
    anticipateActivityId: savedAnticipate.id,
    reviewNotes: '',
    queueOrder: null,
    ...(creatingLanguage
      ? {
          reviewStatus: 'available' as const,
          assigneeId: '',
          assigneeName: '',
          progressAssigneeId: '',
          progressAssigneeName: '',
        }
      : {}),
  })
  const saved = await services.persistence.save(next)
  const reference = readInroadsMvpEnglishTextReference(parent)
  if (!reference) return saved.id
  const withReference = await services.persistence.save(
    writeInroadsMvpEnglishTextReference(saved, reference),
  )
  return withReference.id
}

export async function loadActivityOrThrow(id: string): Promise<ActivityDefinition> {
  const activity = await services.persistence.getById(id)
  if (!activity) throw new Error(`Activity ${id} was not found`)
  return activity
}
