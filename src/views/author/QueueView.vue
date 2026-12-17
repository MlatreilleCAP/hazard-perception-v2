<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { RouterLink } from 'vue-router'
import { readInroadsMvpDefinition } from '@/activities/inroadsMvpDefinition'
import { readIntroductionDefinition } from '@/activities/introductionDefinition'
import AuthorSelectField from '@/components/author/AuthorSelectField.vue'
import availableIcon from '@/assets/queue/available.svg'
import inProgressIcon from '@/assets/queue/in-progress.svg'
import reviewIcon from '@/assets/queue/review.svg'
import { canonicalActivityId, createId } from '@/app/id'
import {
  formatReleaseDate,
  groupByReleaseBucket,
  readReleaseDate,
  type ReleaseBucket,
} from '@/lib/lesson/releaseBuckets'
import { services } from '@/app/container'
import { useQueueIdentity } from '@/composables/useQueueIdentity'
import { downloadBlob } from '@/lib/inroadsMvp/buildImportTemplate'
import { draftLanguageVariantIds } from '@/lib/inroadsMvp/languageQueueStatus'
import { lessonVersionKey } from '@/lib/inroadsMvp/lessonVersions'
import {
  APPROVER_NAME,
  MANAGING_EDITOR_NAME,
  approverAssignee,
  nextQueueHolders,
  reviewerAssignee,
} from '@/lib/lesson/queueAssignment'
import { exportIntroductionAssetsZip } from '@/services/exportIntroductionPackage'
import { removeInroadsMvpParent } from '@/services/removeInroadsMvp'
import { exportLessonTemplateZip } from '@/services/exportInroadsMvpPackage'
import { listQueueSnapshots } from '@/services/queueSnapshots'
import { loadReleaseBuckets, saveReleaseBuckets } from '@/services/releaseBuckets'
import {
  markDraftLanguageVariantsAvailable,
  publishInroadsMvpLesson,
  setLessonQueuePlacement,
  setLessonReviewNotes,
  unpublishInroadsMvpLesson,
} from '@/services/publishInroadsMvp'
import { useActivityStore } from '@/stores/activityStore'
import { isIntroductionActivity } from '@/types/introduction'
import {
  isInroadsMvpActivity,
  lessonQueueStatus,
  readQueueOrder,
  type LessonReviewStatus,
} from '@/types/inroadsMvp'

const activities = useActivityStore()
const identity = useQueueIdentity()

type QueueCard = {
  id: string
  kind: 'lesson' | 'video'
  title: string
  country: string
  language: string
  status: LessonReviewStatus
  assigneeId: string
  assigneeName: string
  progressAssigneeId: string
  progressAssigneeName: string
  reviewNotes: string
  addedAt: number
  queueOrder: number | null
  releaseBucketId: string
}

type BoardStatus = 'available' | 'in_progress' | 'review' | 'user_acceptance' | 'approval'
type SendBackStatus = 'in_progress' | 'review'

const BOARD: Array<{
  status: BoardStatus
  label: string
  icon: string
  action: 'Claim' | 'Submit' | 'Approve'
}> = [
  { status: 'available', label: 'Available', icon: availableIcon, action: 'Claim' },
  { status: 'in_progress', label: 'In Progress', icon: inProgressIcon, action: 'Submit' },
  { status: 'review', label: 'Review', icon: reviewIcon, action: 'Submit' },
  { status: 'user_acceptance', label: 'User Acceptance', icon: reviewIcon, action: 'Submit' },
  { status: 'approval', label: 'Approval', icon: reviewIcon, action: 'Approve' },
]

const QUEUE_TABS = [
  { id: 'project', label: 'Project Management' },
  { id: 'published', label: 'Published' },
] as const

type QueueTab = (typeof QUEUE_TABS)[number]['id']

const PUBLISHED_TYPES = [
  { id: 'all', label: 'All types' },
  { id: 'lesson', label: 'Lesson' },
  { id: 'video', label: 'Stand Alone Video' },
] as const

type PublishedType = (typeof PUBLISHED_TYPES)[number]['id']

const cards = ref<QueueCard[]>([])
const loading = ref(true)
const activeTab = ref<QueueTab>('project')
const publishedType = ref<PublishedType>('all')
const updatingId = ref<string | null>(null)
const reviewMenuId = ref<string | null>(null)
const kebabMenuId = ref<string | null>(null)
const deletingId = ref<string | null>(null)
const noteCardId = ref<string | null>(null)
const changesForId = ref<string | null>(null)
const changesDestination = ref<SendBackStatus>('in_progress')
const changesNote = ref('')
const republishingId = ref<string | null>(null)
const republishingAll = ref(false)
const republishAllProgress = ref('')
const unpublishingId = ref<string | null>(null)
const downloadingId = ref<string | null>(null)
const draggingId = ref<string | null>(null)
const dropStatus = ref<BoardStatus | null>(null)
const dropPlace = ref<{ id: string; place: 'before' | 'after' } | null>(null)
const dropBucketId = ref<string | null>(null)
const dropCountryKey = ref<string | null>(null)
const draggingCountry = ref<{ bucketId: string; country: string } | null>(null)
const releaseBuckets = ref<ReleaseBucket[]>([])
const openBuckets = ref(new Set<string>())
const seenBucketIds = ref(new Set<string>())
const bucketForm = ref<{ id: string | null; name: string; releaseDate: string } | null>(null)
const savingBuckets = ref(false)
const actionError = ref<string | null>(null)

function isOnPublishedTab(status: LessonReviewStatus): boolean {
  return status === 'published' || status === 'approved'
}

const projectCards = computed(() =>
  cards.value.filter((card) => BOARD.some((column) => column.status === card.status)),
)
const publishedCards = computed(() =>
  sortCards(cards.value.filter((card) => isOnPublishedTab(card.status))),
)
const visiblePublishedCards = computed(() => {
  if (publishedType.value === 'all') return publishedCards.value
  return publishedCards.value.filter((card) => card.kind === publishedType.value)
})

function publishedEmptyMessage(): string {
  if (publishedType.value === 'lesson') return 'No published lessons.'
  if (publishedType.value === 'video') return 'No published stand alone videos.'
  return 'Nothing published yet.'
}

function countFor(tab: QueueTab): number {
  return tab === 'published' ? publishedCards.value.length : projectCards.value.length
}

function localeLabel(card: QueueCard): string {
  const parts = [card.country, card.language].filter(Boolean)
  return parts.join(' - ') || 'Language not set'
}

function editorPath(card: QueueCard): string {
  return card.kind === 'video'
    ? `/studio/stand-alone-video/${card.id}`
    : `/studio/inroads-mvp/${card.id}`
}

function previewRoute(card: QueueCard): { path: string; query: Record<string, string> } {
  if (card.kind === 'video') {
    return { path: '/player', query: { activity: card.id, preview: '1', intro: '1' } }
  }
  return {
    path: '/player',
    query: { activity: card.id, preview: '1', mvp: '1', section: 'lesson' },
  }
}

const BOARD_STATUSES: BoardStatus[] = [
  'available',
  'in_progress',
  'review',
  'user_acceptance',
  'approval',
]

function isBoardStatus(status: LessonReviewStatus): status is BoardStatus {
  return BOARD_STATUSES.includes(status as BoardStatus)
}

function cardsFor(status: QueueCard['status']): QueueCard[] {
  return sortCards(cards.value.filter((card) => card.status === status))
}

function bucketIdFor(card: QueueCard): string {
  return releaseBuckets.value.some((bucket) => bucket.id === card.releaseBucketId)
    ? card.releaseBucketId
    : ''
}

function holderName(card: QueueCard): string {
  if (card.status === 'review') return MANAGING_EDITOR_NAME
  if (card.status === 'approval') return APPROVER_NAME
  return card.assigneeName
}

function canSubmitReview(): boolean {
  return identity.canReview.value || identity.canApprove.value
}

function canAct(card: QueueCard): boolean {
  if (updatingId.value) return false
  if (card.status === 'available') return true
  if (card.status === 'in_progress') {
    return !card.assigneeId || card.assigneeId === identity.userId.value
  }
  if (card.status === 'review') return canSubmitReview()
  if (card.status === 'user_acceptance') {
    if (!card.assigneeId) return true
    return card.assigneeId === identity.userId.value
  }
  if (card.status === 'approval') return identity.canApprove.value
  return false
}

function actionTitle(card: QueueCard): string | undefined {
  if (canAct(card)) return undefined
  if (card.status === 'in_progress' || card.status === 'user_acceptance') {
    return 'Only the person who claimed this lesson can submit it'
  }
  if (card.status === 'review') {
    return `Only ${MANAGING_EDITOR_NAME} or ${APPROVER_NAME} can submit these lessons`
  }
  if (card.status === 'approval') return `Only ${APPROVER_NAME} can approve lessons`
  return undefined
}

const changesCard = computed(
  () => cards.value.find((card) => card.id === changesForId.value) ?? null,
)
const canClearNotes = computed(() => identity.canApprove.value)
const canRepublish = computed(() => identity.canApprove.value)

function placementFor(status: BoardStatus | 'approved'): { id: string; name: string } | null {
  const actor = {
    id: identity.userId.value ?? '',
    name: identity.name.value,
    email: identity.email.value ?? '',
  }
  if (status === 'in_progress') {
    return { id: actor.id, name: actor.name || 'Unassigned' }
  }
  if (status === 'review') return reviewerAssignee(actor)
  if (status === 'approval' || status === 'approved') return approverAssignee(actor)
  return null
}

function orderKey(card: QueueCard): number {
  return card.queueOrder ?? card.addedAt
}

function sortCards(items: QueueCard[]): QueueCard[] {
  return [...items].sort((left, right) => {
    const delta = orderKey(left) - orderKey(right)
    if (delta !== 0) return delta
    return left.title.localeCompare(right.title)
  })
}

type QueueEntry =
  | {
      kind: 'bucket'
      key: string
      bucketId: string
      label: string
      dateLabel: string
      count: number
      named: boolean
    }
  | {
      kind: 'country'
      key: string
      countryKey: string
      groupKey: string
      bucketId: string
      label: string
      count: number
      nested: boolean
    }
  | { kind: 'card'; key: string; card: QueueCard; grouped: boolean; nested: boolean }

const openCountries = ref(new Set<string>())

function countryKey(country: string): string {
  return country.trim().toLowerCase() || '__none__'
}

function countryLabel(country: string): string {
  return country.trim() || 'No country'
}

function countryOpen(key: string): boolean {
  return openCountries.value.has(key)
}

function toggleCountry(key: string): void {
  const next = new Set(openCountries.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  openCountries.value = next
}

/** Available stays grouped by country, then title and language. */
function sortAvailableCards(items: QueueCard[]): QueueCard[] {
  return [...items].sort((left, right) => {
    const byCountry = (left.country || '\uffff').localeCompare(right.country || '\uffff')
    if (byCountry !== 0) return byCountry
    const byTitle = left.title.localeCompare(right.title)
    if (byTitle !== 0) return byTitle
    const byLanguage = left.language.localeCompare(right.language)
    if (byLanguage !== 0) return byLanguage
    return orderKey(left) - orderKey(right)
  })
}

function countryGroups(items: readonly QueueCard[]): Array<{ key: string; label: string; cards: QueueCard[] }> {
  const groups: Array<{ key: string; label: string; cards: QueueCard[] }> = []
  for (const card of items) {
    const key = countryKey(card.country)
    const current = groups[groups.length - 1]
    if (current && current.key === key) current.cards.push(card)
    else groups.push({ key, label: countryLabel(card.country), cards: [card] })
  }
  return groups
}

function revealBuckets(buckets: readonly ReleaseBucket[]): void {
  const seen = seenBucketIds.value
  const next = new Set(openBuckets.value)
  if (!seen.has('')) {
    seen.add('')
    next.add('')
  }
  for (const bucket of buckets) {
    if (seen.has(bucket.id)) continue
    seen.add(bucket.id)
    next.add(bucket.id)
  }
  openBuckets.value = next
}

function bucketOpen(id: string): boolean {
  return openBuckets.value.has(id)
}

function toggleBucket(id: string): void {
  const next = new Set(openBuckets.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  openBuckets.value = next
}

function beginBucketCreate(): void {
  if (savingBuckets.value) return
  bucketForm.value = { id: null, name: '', releaseDate: '' }
}

function beginBucketEdit(entry: Extract<QueueEntry, { kind: 'bucket' }>): void {
  if (!entry.named || savingBuckets.value) return
  const bucket = releaseBuckets.value.find((item) => item.id === entry.bucketId)
  if (!bucket) return
  bucketForm.value = { id: bucket.id, name: bucket.name, releaseDate: bucket.releaseDate }
}

function closeBucketForm(): void {
  if (savingBuckets.value) return
  bucketForm.value = null
}

function cardEntries(entry: QueueEntry): QueueCard[] {
  return entry.kind === 'card' ? [entry.card] : []
}

function pushCountryEntries(
  entries: QueueEntry[],
  items: readonly QueueCard[],
  bucketId: string,
  nested: boolean,
): void {
  for (const group of countryGroups(items)) {
    const key = nested ? `${bucketId}::${group.key}` : group.key
    entries.push({
      kind: 'country',
      key: `country-${bucketId || 'none'}-${group.key}`,
      countryKey: key,
      groupKey: group.key,
      bucketId,
      label: group.label,
      count: group.cards.length,
      nested,
    })
    if (!countryOpen(key)) continue
    for (const card of group.cards) {
      entries.push({ kind: 'card', key: card.id, card, grouped: true, nested })
    }
  }
}

function entriesFor(status: BoardStatus): QueueEntry[] {
  if (status !== 'available') {
    return cardsFor(status).map((card) => ({
      kind: 'card',
      key: card.id,
      card,
      grouped: false,
      nested: false,
    }))
  }
  const items = sortAvailableCards(cards.value.filter((card) => card.status === 'available'))
  const entries: QueueEntry[] = []
  if (releaseBuckets.value.length === 0) {
    pushCountryEntries(entries, items, '', false)
    return entries
  }
  for (const section of groupByReleaseBucket(items, releaseBuckets.value)) {
    const bucketId = section.bucket?.id ?? ''
    entries.push({
      kind: 'bucket',
      key: `bucket-${bucketId || 'unscheduled'}`,
      bucketId,
      label: section.bucket?.name ?? 'Unscheduled',
      dateLabel: section.bucket ? formatReleaseDate(section.bucket.releaseDate) : '',
      count: section.cards.length,
      named: section.bucket != null,
    })
    if (!bucketOpen(bucketId)) continue
    pushCountryEntries(entries, section.cards, bucketId, true)
  }
  return entries
}

function orderBetween(before: QueueCard | undefined, after: QueueCard | undefined): number {
  const left = before ? orderKey(before) : null
  const right = after ? orderKey(after) : null
  if (left != null && right != null) return left === right ? left + 1 : (left + right) / 2
  if (left != null) return left + 1000
  if (right != null) return right - 1000
  return Date.now()
}

function addedAtFrom(createdAt: string | undefined): number {
  const parsed = Date.parse(createdAt ?? '')
  return Number.isFinite(parsed) ? parsed : 0
}

function holdersForMove(
  previous: QueueCard,
  status: BoardStatus | 'approved',
): {
  assignee: { id: string; name: string } | null
  progressAssignee: { id: string; name: string } | null
} {
  const moved = nextQueueHolders({
    fromStatus: previous.status,
    toStatus: status,
    assignee: { id: previous.assigneeId, name: previous.assigneeName },
    progressAssignee: {
      id: previous.progressAssigneeId,
      name: previous.progressAssigneeName,
    },
    actor: {
      id: identity.userId.value ?? '',
      name: identity.name.value || 'Unassigned',
    },
  })
  let assignee = moved.assignee
  if (!assignee && (status === 'review' || status === 'approval' || status === 'approved')) {
    assignee = placementFor(status)
  }
  return { assignee, progressAssignee: moved.progressAssignee }
}

function canAdvance(previous: QueueCard, status: BoardStatus | 'approved'): boolean {
  if (status === previous.status) return true
  if (status === 'approved') return identity.canApprove.value
  if (status === 'user_acceptance') return canSubmitReview()
  if (status === 'approval' && previous.status === 'user_acceptance') {
    return previous.assigneeId === identity.userId.value
  }
  if (status === 'approval') return canSubmitReview()
  return true
}

function advanceError(previous: QueueCard, status: BoardStatus | 'approved'): string {
  if (status === 'approved') return `Only ${APPROVER_NAME} can approve lessons`
  if (previous.status === 'user_acceptance') {
    return 'Only the person who claimed this lesson can submit it'
  }
  return `Only ${MANAGING_EDITOR_NAME} or ${APPROVER_NAME} can submit these lessons`
}

async function moveCard(
  id: string,
  status: BoardStatus | 'approved',
  options?: { reviewNotes?: string },
): Promise<boolean> {
  const previous = cards.value.find((item) => item.id === id)
  if (!previous || previous.status === status || updatingId.value) return false
  if (!canAdvance(previous, status)) {
    actionError.value = advanceError(previous, status)
    return false
  }
  updatingId.value = id
  actionError.value = null
  reviewMenuId.value = null
  const { assignee, progressAssignee } = holdersForMove(previous, status)
  const reviewNotes =
    options?.reviewNotes !== undefined ? options.reviewNotes.trim() : previous.reviewNotes
  const without = cards.value.filter((item) => item.id !== id)
  cards.value = sortCards([
    ...without,
    {
      ...previous,
      status,
      assigneeId: assignee?.id ?? '',
      assigneeName: assignee?.name ?? '',
      progressAssigneeId: progressAssignee?.id ?? '',
      progressAssigneeName: progressAssignee?.name ?? '',
      reviewNotes,
    },
  ])
  try {
    await setLessonQueuePlacement(
      id,
      status,
      assignee,
      options?.reviewNotes,
      undefined,
      progressAssignee,
    )
    return true
  } catch (cause) {
    cards.value = sortCards([...cards.value.filter((item) => item.id !== id), previous])
    actionError.value = cause instanceof Error ? cause.message : 'Failed to update the lesson'
    return false
  } finally {
    updatingId.value = null
  }
}

function onDragStart(card: QueueCard, event: DragEvent): void {
  if (updatingId.value) {
    event.preventDefault()
    return
  }
  reviewMenuId.value = null
  noteCardId.value = null
  draggingId.value = card.id
  event.dataTransfer?.setData('text/plain', card.id)
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
}

function onDragEnd(): void {
  draggingId.value = null
  draggingCountry.value = null
  dropStatus.value = null
  dropPlace.value = null
  dropBucketId.value = null
  dropCountryKey.value = null
}

function onCountryDragStart(
  entry: Extract<QueueEntry, { kind: 'country' }>,
  event: DragEvent,
): void {
  if (updatingId.value) {
    event.preventDefault()
    return
  }
  reviewMenuId.value = null
  noteCardId.value = null
  draggingId.value = null
  draggingCountry.value = { bucketId: entry.bucketId, country: entry.groupKey }
  event.dataTransfer?.setData('text/plain', `country:${entry.countryKey}`)
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move'
}

function onDragOver(status: BoardStatus, event: DragEvent): void {
  if (draggingCountry.value) return
  const card = cards.value.find((item) => item.id === draggingId.value)
  if (!card) return
  const target = event.target
  if (target instanceof HTMLElement && target.closest('.queue-bucket, .queue-card')) return
  event.preventDefault()
  dropPlace.value = null
  dropBucketId.value = null
  dropStatus.value = card.status === status ? null : status
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
}

function onDragLeave(status: BoardStatus, event: DragEvent): void {
  const current = event.currentTarget
  const next = event.relatedTarget
  if (current instanceof Node && next instanceof Node && current.contains(next)) return
  if (dropStatus.value === status) dropStatus.value = null
  dropPlace.value = null
  dropBucketId.value = null
}

function onCardDragOver(card: QueueCard, event: DragEvent): void {
  if (draggingCountry.value) {
    if (card.status !== 'available' || bucketIdFor(card) === draggingCountry.value.bucketId) return
    event.preventDefault()
    event.stopPropagation()
    dropPlace.value = null
    dropBucketId.value = bucketIdFor(card)
    dropCountryKey.value = null
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    return
  }
  if (!draggingId.value || draggingId.value === card.id || !isBoardStatus(card.status)) return
  event.preventDefault()
  event.stopPropagation()
  const target = event.currentTarget
  if (!(target instanceof HTMLElement)) return
  const rect = target.getBoundingClientRect()
  const place = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after'
  dropPlace.value = { id: card.id, place }
  const dragged = cards.value.find((item) => item.id === draggingId.value)
  dropStatus.value = dragged && dragged.status !== card.status ? card.status : null
  dropBucketId.value = card.status === 'available' ? bucketIdFor(card) : null
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
}

function onBucketDragOver(bucketId: string, event: DragEvent): void {
  if (draggingCountry.value?.bucketId === bucketId) return
  if (!draggingId.value && !draggingCountry.value) return
  event.preventDefault()
  event.stopPropagation()
  dropPlace.value = null
  dropCountryKey.value = null
  dropBucketId.value = bucketId
  const dragged = cards.value.find((item) => item.id === draggingId.value)
  dropStatus.value = dragged && dragged.status !== 'available' ? 'available' : null
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
}

function onCountryDragOver(
  entry: Extract<QueueEntry, { kind: 'country' }>,
  event: DragEvent,
): void {
  if (draggingCountry.value) {
    if (draggingCountry.value.bucketId === entry.bucketId) return
    event.preventDefault()
    event.stopPropagation()
    dropPlace.value = null
    dropBucketId.value = entry.bucketId
    dropCountryKey.value = entry.countryKey
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
    return
  }
  if (entry.nested) onBucketDragOver(entry.bucketId, event)
}

function onCountryDrop(
  entry: Extract<QueueEntry, { kind: 'country' }>,
  event: DragEvent,
): void {
  if (draggingCountry.value) {
    event.preventDefault()
    event.stopPropagation()
    const country = draggingCountry.value
    onDragEnd()
    void moveCountry(country, entry.bucketId)
    return
  }
  if (entry.nested) onBucketDrop(entry.bucketId, event)
}

function onBucketDrop(bucketId: string, event: DragEvent): void {
  event.preventDefault()
  event.stopPropagation()
  const country = draggingCountry.value
  onDragEnd()
  if (country) {
    void moveCountry(country, bucketId)
    return
  }
  const id = draggedCardId(event)
  if (!id) return
  void placeCard(id, 'available', null, 'after', bucketId)
}

function draggedCardId(event: DragEvent): string {
  return (
    canonicalActivityId(draggingId.value) ||
    canonicalActivityId(event.dataTransfer?.getData('text/plain'))
  )
}

function onCardDrop(card: QueueCard, event: DragEvent): void {
  event.preventDefault()
  event.stopPropagation()
  if (draggingCountry.value) {
    const country = draggingCountry.value
    const bucketId = card.status === 'available' ? bucketIdFor(card) : ''
    onDragEnd()
    if (card.status === 'available') void moveCountry(country, bucketId)
    return
  }
  const id = draggedCardId(event)
  const place = dropPlace.value?.id === card.id ? dropPlace.value.place : 'before'
  onDragEnd()
  if (!id || !isBoardStatus(card.status)) return
  void placeCard(
    id,
    card.status,
    card.id,
    place,
    card.status === 'available' ? bucketIdFor(card) : undefined,
  )
}

function onDrop(status: BoardStatus, event: DragEvent): void {
  event.preventDefault()
  if (draggingCountry.value) {
    onDragEnd()
    return
  }
  const id = draggedCardId(event)
  onDragEnd()
  if (!id) return
  void placeCard(id, status, null, 'after')
}

function cardsInCountry(bucketId: string, country: string): QueueCard[] {
  return cards.value.filter(
    (card) =>
      card.status === 'available' &&
      bucketIdFor(card) === bucketId &&
      countryKey(card.country) === country,
  )
}

async function moveCountry(
  source: { bucketId: string; country: string },
  targetBucketId: string,
): Promise<void> {
  if (updatingId.value || source.bucketId === targetBucketId) return
  const moving = cardsInCountry(source.bucketId, source.country)
  if (moving.length === 0) return
  const previous = cards.value
  const movingIds = new Set(moving.map((card) => card.id))
  updatingId.value = moving[0]?.id ?? null
  actionError.value = null
  cards.value = cards.value.map((card) =>
    movingIds.has(card.id) ? { ...card, releaseBucketId: targetBucketId } : card,
  )
  const open = new Set(openCountries.value)
  open.add(
    releaseBuckets.value.length > 0 ? `${targetBucketId}::${source.country}` : source.country,
  )
  openCountries.value = open
  if (!openBuckets.value.has(targetBucketId)) {
    const buckets = new Set(openBuckets.value)
    buckets.add(targetBucketId)
    openBuckets.value = buckets
  }
  try {
    await mapPool(moving, QUEUE_LOAD_LIMIT, async (card) => {
      await setLessonQueuePlacement(
        card.id,
        'available',
        card.assigneeId || card.assigneeName
          ? { id: card.assigneeId, name: card.assigneeName }
          : null,
        undefined,
        card.queueOrder ?? undefined,
        card.progressAssigneeId || card.progressAssigneeName
          ? { id: card.progressAssigneeId, name: card.progressAssigneeName }
          : null,
        targetBucketId,
      )
    })
  } catch (cause) {
    cards.value = previous
    actionError.value = cause instanceof Error ? cause.message : 'Failed to move the country'
  } finally {
    updatingId.value = null
  }
}

async function placeCard(
  id: string,
  status: BoardStatus,
  targetId: string | null,
  place: 'before' | 'after',
  bucketId?: string,
): Promise<void> {
  const previous = cards.value.find((item) => item.id === id)
  if (!previous || updatingId.value || id === targetId) return
  if (status !== previous.status && !canAdvance(previous, status)) {
    actionError.value = advanceError(previous, status)
    return
  }
  const nextBucket =
    status === 'available' ? (bucketId ?? bucketIdFor(previous)) : previous.releaseBucketId
  const column = sortCards(
    cards.value.filter((item) => {
      if (item.status !== status || item.id === id) return false
      if (status === 'available' && bucketIdFor(item) !== nextBucket) return false
      return true
    }),
  )
  let index = column.length
  if (targetId) {
    const targetIndex = column.findIndex((item) => item.id === targetId)
    if (targetIndex < 0) return
    index = place === 'before' ? targetIndex : targetIndex + 1
  }
  const before = column[index - 1]
  const after = column[index]
  const bucketChanged = status === 'available' && previous.releaseBucketId !== nextBucket
  if (previous.status === status && !bucketChanged) {
    const current = sortCards(
      cards.value.filter((item) => item.status === status && bucketIdFor(item) === nextBucket),
    )
    const currentIndex = current.findIndex((item) => item.id === id)
    const sameNeighbors =
      (current[currentIndex - 1]?.id ?? null) === (before?.id ?? null) &&
      (current[currentIndex + 1]?.id ?? null) === (after?.id ?? null)
    if (sameNeighbors) return
  }
  const queueOrder = orderBetween(before, after)
  const { assignee, progressAssignee } =
    status === previous.status
      ? {
          assignee:
            previous.assigneeId || previous.assigneeName
              ? { id: previous.assigneeId, name: previous.assigneeName }
              : null,
          progressAssignee:
            previous.progressAssigneeId || previous.progressAssigneeName
              ? { id: previous.progressAssigneeId, name: previous.progressAssigneeName }
              : null,
        }
      : holdersForMove(previous, status)
  updatingId.value = id
  actionError.value = null
  reviewMenuId.value = null
  const without = cards.value.filter((item) => item.id !== id)
  cards.value = sortCards([
    ...without,
    {
      ...previous,
      status,
      assigneeId: assignee?.id ?? '',
      assigneeName: assignee?.name ?? '',
      progressAssigneeId: progressAssignee?.id ?? '',
      progressAssigneeName: progressAssignee?.name ?? '',
      queueOrder,
      releaseBucketId: status === 'available' ? nextBucket : previous.releaseBucketId,
    },
  ])
  try {
    await setLessonQueuePlacement(
      id,
      status,
      assignee,
      undefined,
      queueOrder,
      progressAssignee,
      status === 'available' ? nextBucket : undefined,
    )
    if (status === 'available') {
      try {
        const marked = await markDraftLanguageVariantsAvailable(id, nextBucket)
        const extras = (
          await Promise.all(marked.map((markedId) => availableCard(markedId)))
        ).filter((card): card is QueueCard => card != null)
        if (extras.length > 0) {
          cards.value = sortCards([...cards.value, ...extras])
        }
      } catch {
        // The moved lesson is already available. Sibling updates can retry on the next visit.
      }
    }
  } catch (cause) {
    cards.value = sortCards([...cards.value.filter((item) => item.id !== id), previous])
    actionError.value = cause instanceof Error ? cause.message : 'Failed to update the lesson'
  } finally {
    updatingId.value = null
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onDocumentPointerDown)
  document.addEventListener('keydown', onDocumentKeyDown)
})

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onDocumentPointerDown)
  document.removeEventListener('keydown', onDocumentKeyDown)
})

async function availableCard(id: string): Promise<QueueCard | null> {
  const definition = await services.persistence.getById(id)
  if (!definition) return null
  const lesson = isInroadsMvpActivity(definition.metadata.tags)
  const mvp = lesson ? readInroadsMvpDefinition(definition) : null
  const intro =
    !lesson && isIntroductionActivity(definition.metadata.tags)
      ? readIntroductionDefinition(definition)
      : null
  const parsed = mvp ?? intro
  if (!parsed) return null
  return {
    id,
    kind: lesson ? 'lesson' : 'video',
    title: definition.metadata.title.trim(),
    country: parsed.country.trim(),
    language: parsed.language.trim(),
    status: 'available',
    assigneeId: '',
    assigneeName: '',
    progressAssigneeId: '',
    progressAssigneeName: '',
    reviewNotes: parsed.reviewNotes.trim(),
    addedAt: addedAtFrom(definition.metadata.createdAt),
    queueOrder: readQueueOrder(parsed.queueOrder),
    releaseBucketId: parsed.releaseBucketId,
  }
}

const QUEUE_LOAD_LIMIT = 8

async function mapPool<T, R>(
  items: readonly T[],
  limit: number,
  map: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      const item = items[index]
      if (item === undefined) return
      results[index] = await map(item)
    }
  })
  await Promise.all(workers)
  return results
}

function cardFromSnapshot(
  id: string,
  kind: QueueCard['kind'],
  published: boolean,
  fallbackTitle: string,
  snapshot: {
    createdAt: string
    country: string
    language: string
    reviewStatus: QueueCard['status'] | undefined
    assigneeId: string
    assigneeName: string
    progressAssigneeId: string
    progressAssigneeName: string
    reviewNotes: string
    queueOrder: number | null
    releaseBucketId: string
  } | undefined,
): QueueCard {
  return {
    id,
    kind,
    title: fallbackTitle,
    country: snapshot?.country ?? '',
    language: snapshot?.language ?? '',
    status: lessonQueueStatus(snapshot?.reviewStatus, published),
    assigneeId: snapshot?.assigneeId ?? '',
    assigneeName: snapshot?.assigneeName ?? '',
    progressAssigneeId: snapshot?.progressAssigneeId ?? '',
    progressAssigneeName: snapshot?.progressAssigneeName ?? '',
    reviewNotes: snapshot?.reviewNotes ?? '',
    addedAt: addedAtFrom(snapshot?.createdAt),
    queueOrder: snapshot?.queueOrder ?? null,
    releaseBucketId: snapshot?.releaseBucketId ?? '',
  }
}

function visibleOnQueue(card: QueueCard): boolean {
  return isBoardStatus(card.status) || isOnPublishedTab(card.status)
}

/** Draft languages of a lesson already in Available join the board without another full scan. */
async function promoteLoadedDrafts(loaded: QueueCard[]): Promise<void> {
  const groups = new Map<string, QueueCard[]>()
  for (const card of loaded) {
    const key = `${card.kind}:${lessonVersionKey(card.title)}`
    const group = groups.get(key)
    if (group) group.push(card)
    else groups.set(key, [card])
  }
  const drafts: QueueCard[] = []
  for (const group of groups.values()) {
    const ids = new Set(
      draftLanguageVariantIds(group.map((card) => ({ id: card.id, status: card.status }))),
    )
    const source = group.find((card) => card.status === 'available' && !ids.has(card.id))
    for (const card of group) {
      if (ids.has(card.id)) drafts.push({ ...card, releaseBucketId: source?.releaseBucketId ?? '' })
    }
  }
  if (drafts.length === 0) return
  const promoted: QueueCard[] = []
  await mapPool(drafts, QUEUE_LOAD_LIMIT, async (card) => {
    try {
      await setLessonQueuePlacement(
        card.id,
        'available',
        null,
        undefined,
        undefined,
        null,
        card.releaseBucketId || undefined,
      )
      promoted.push({
        ...card,
        status: 'available',
        assigneeId: '',
        assigneeName: '',
        progressAssigneeId: '',
        progressAssigneeName: '',
      })
    } catch {
      // The board is already visible. A failed draft can retry on the next visit.
    }
  })
  if (promoted.length === 0) return
  const ids = new Set(promoted.map((card) => card.id))
  cards.value = sortCards([...cards.value.filter((card) => !ids.has(card.id)), ...promoted])
}

onMounted(async () => {
  loading.value = true
  try {
    const [loadedBuckets] = await Promise.all([
      loadReleaseBuckets(),
      activities.refreshList(),
      identity.load(),
    ])
    releaseBuckets.value = loadedBuckets
    revealBuckets(loadedBuckets)
    const jobs = [
      ...activities.summaries
        .filter((item) => isInroadsMvpActivity(item.tags))
        .map((item) => ({
          id: item.id,
          kind: 'lesson' as const,
          published: item.published,
          title: item.title,
        })),
      ...activities.summaries
        .filter((item) => isIntroductionActivity(item.tags))
        .map((item) => ({
          id: item.id,
          kind: 'video' as const,
          published: item.published,
          title: item.title,
        })),
    ]
    const snapshots = await listQueueSnapshots(jobs.map((job) => job.id))
    const loaded = jobs.map((job) =>
      cardFromSnapshot(job.id, job.kind, job.published, job.title, snapshots.get(job.id)),
    )
    cards.value = sortCards(loaded.filter(visibleOnQueue))
    loading.value = false
    await promoteLoadedDrafts(loaded)
  } catch (cause) {
    actionError.value = cause instanceof Error ? cause.message : 'Failed to load the queue'
  } finally {
    loading.value = false
  }
})

function onDocumentPointerDown(event: PointerEvent): void {
  const target = event.target
  if (!(target instanceof Node)) return
  if (reviewMenuId.value) {
    const menu = document.querySelector(`[data-review-menu="${reviewMenuId.value}"]`)
    if (!menu?.contains(target)) reviewMenuId.value = null
  }
  if (kebabMenuId.value) {
    const menu = document.querySelector(`[data-kebab-menu="${kebabMenuId.value}"]`)
    if (!menu?.contains(target)) kebabMenuId.value = null
  }
  if (noteCardId.value) {
    const note = document.querySelector(`[data-note-popover="${noteCardId.value}"]`)
    if (!note?.contains(target)) noteCardId.value = null
  }
}

function onDocumentKeyDown(event: KeyboardEvent): void {
  if (event.key !== 'Escape') return
  reviewMenuId.value = null
  kebabMenuId.value = null
  noteCardId.value = null
  if (!updatingId.value) changesForId.value = null
  closeBucketForm()
}

async function republishCard(card: QueueCard): Promise<void> {
  if (card.kind === 'video') {
    await services.persistence.publish(card.id)
  } else {
    await publishInroadsMvpLesson(card.id)
  }
  if (card.status !== 'published') {
    const assignee = approverAssignee({
      id: identity.userId.value ?? '',
      name: identity.name.value,
      email: identity.email.value ?? '',
    })
    await setLessonQueuePlacement(card.id, 'published', assignee)
    cards.value = cards.value.map((item) =>
      item.id === card.id
        ? {
            ...item,
            status: 'published',
            assigneeId: assignee.id,
            assigneeName: assignee.name,
          }
        : item,
    )
  }
}

async function republish(card: QueueCard): Promise<void> {
  if (
    !canRepublish.value ||
    republishingAll.value ||
    republishingId.value ||
    unpublishingId.value ||
    !isOnPublishedTab(card.status)
  ) {
    return
  }
  republishingId.value = card.id
  actionError.value = null
  try {
    await republishCard(card)
    await activities.refreshList()
  } catch (cause) {
    actionError.value = cause instanceof Error ? cause.message : 'Failed to re-publish'
  } finally {
    republishingId.value = null
  }
}

async function republishAll(): Promise<void> {
  if (
    !canRepublish.value ||
    republishingAll.value ||
    republishingId.value ||
    unpublishingId.value
  ) {
    return
  }
  const targets = publishedCards.value.slice()
  if (targets.length === 0) return
  republishingAll.value = true
  actionError.value = null
  const failures: string[] = []
  try {
    for (let index = 0; index < targets.length; index += 1) {
      const card = targets[index]
      if (!card) continue
      republishAllProgress.value = `Re-publishing ${index + 1} of ${targets.length}…`
      try {
        await republishCard(card)
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : 'Failed to re-publish'
        failures.push(`${card.title}: ${message}`)
      }
    }
    if (failures.length === 1) {
      actionError.value = failures[0] ?? 'Failed to re-publish'
    } else if (failures.length > 1) {
      actionError.value = `${failures.length} items could not be re-published. ${failures[0]}`
    }
    await activities.refreshList()
  } finally {
    republishingAll.value = false
    republishAllProgress.value = ''
  }
}

async function unpublish(card: QueueCard): Promise<void> {
  if (
    !canRepublish.value ||
    republishingAll.value ||
    republishingId.value ||
    unpublishingId.value ||
    !isOnPublishedTab(card.status)
  ) {
    return
  }
  unpublishingId.value = card.id
  actionError.value = null
  try {
    if (card.kind === 'video') {
      await services.persistence.unpublish(card.id)
    } else {
      await unpublishInroadsMvpLesson(card.id)
    }
    await setLessonQueuePlacement(card.id, 'available', null, undefined, undefined, null)
    cards.value = cards.value.map((item) =>
      item.id === card.id
        ? {
            ...item,
            status: 'available',
            assigneeId: '',
            assigneeName: '',
            progressAssigneeId: '',
            progressAssigneeName: '',
          }
        : item,
    )
    await activities.refreshList()
  } catch (cause) {
    actionError.value = cause instanceof Error ? cause.message : 'Failed to unpublish'
  } finally {
    unpublishingId.value = null
  }
}

async function downloadAssets(card: QueueCard): Promise<void> {
  if (!isOnPublishedTab(card.status) || downloadingId.value) return
  downloadingId.value = card.id
  actionError.value = null
  const source = card.status === 'published' ? 'published' : 'draft'
  try {
    const packed =
      card.kind === 'video'
        ? await exportIntroductionAssetsZip(card.id, source)
        : await exportLessonTemplateZip(card.id, {
            includeMedia: true,
            source,
          })
    downloadBlob(packed.blob, packed.filename)
  } catch (cause) {
    actionError.value = cause instanceof Error ? cause.message : 'Failed to download'
  } finally {
    downloadingId.value = null
  }
}

function actionLabel(card: QueueCard, action: string): string {
  if (updatingId.value === card.id) return 'Saving…'
  if (card.status === 'user_acceptance' && !card.assigneeId) return 'Claim'
  return action
}

function act(card: QueueCard): void {
  if (!canAct(card)) return
  if (card.status === 'available') void moveCard(card.id, 'in_progress')
  else if (card.status === 'in_progress') void moveCard(card.id, 'review')
  else if (card.status === 'user_acceptance') void claimUserAcceptance(card)
  else if (card.status === 'approval') void moveCard(card.id, 'approved')
}

async function claimUserAcceptance(card: QueueCard): Promise<void> {
  if (card.status !== 'user_acceptance' || card.assigneeId || updatingId.value) return
  const { assignee, progressAssignee } = nextQueueHolders({
    fromStatus: 'user_acceptance',
    toStatus: 'user_acceptance',
    assignee: null,
    progressAssignee: {
      id: card.progressAssigneeId,
      name: card.progressAssigneeName,
    },
    actor: {
      id: identity.userId.value ?? '',
      name: identity.name.value || 'Unassigned',
    },
  })
  updatingId.value = card.id
  actionError.value = null
  const previous = card
  cards.value = cards.value.map((item) =>
    item.id === card.id
      ? {
          ...item,
          assigneeId: assignee?.id ?? '',
          assigneeName: assignee?.name ?? '',
          progressAssigneeId: progressAssignee?.id ?? '',
          progressAssigneeName: progressAssignee?.name ?? '',
        }
      : item,
  )
  try {
    await setLessonQueuePlacement(
      card.id,
      'user_acceptance',
      assignee,
      undefined,
      undefined,
      progressAssignee,
    )
  } catch (cause) {
    cards.value = cards.value.map((item) => (item.id === card.id ? previous : item))
    actionError.value = cause instanceof Error ? cause.message : 'Failed to claim the lesson'
  } finally {
    updatingId.value = null
  }
}

function toggleKebab(card: QueueCard): void {
  kebabMenuId.value = kebabMenuId.value === card.id ? null : card.id
}

async function deleteQueueItem(card: QueueCard): Promise<void> {
  kebabMenuId.value = null
  if (deletingId.value) return
  const message =
    card.kind === 'lesson'
      ? `Remove "${card.title}" and its Observe, Process, and Anticipate sections from authoring and training? The records will be kept in the database.`
      : `Remove "${card.title}" from authoring and training? The record will be kept in the database.`
  if (!window.confirm(message)) return
  deletingId.value = card.id
  actionError.value = null
  try {
    if (card.kind === 'lesson') await removeInroadsMvpParent(card.id)
    else await activities.remove(card.id)
    cards.value = cards.value.filter((item) => item.id !== card.id)
    await activities.refreshList()
  } catch (cause) {
    actionError.value = cause instanceof Error ? cause.message : 'Failed to remove this item'
  } finally {
    deletingId.value = null
  }
}

function toggleReviewMenu(card: QueueCard): void {
  if (!canAct(card)) return
  noteCardId.value = null
  reviewMenuId.value = reviewMenuId.value === card.id ? null : card.id
}

function chooseUserAcceptance(card: QueueCard): void {
  reviewMenuId.value = null
  void moveCard(card.id, 'user_acceptance', { reviewNotes: '' })
}

function chooseApproval(card: QueueCard): void {
  reviewMenuId.value = null
  void moveCard(card.id, 'approval', { reviewNotes: '' })
}

function openChanges(card: QueueCard, destination: SendBackStatus): void {
  reviewMenuId.value = null
  noteCardId.value = null
  changesForId.value = card.id
  changesDestination.value = destination
  changesNote.value = ''
}

function closeChanges(): void {
  if (updatingId.value) return
  changesForId.value = null
  changesDestination.value = 'in_progress'
  changesNote.value = ''
}

async function submitChanges(): Promise<void> {
  const card = changesCard.value
  const note = changesNote.value.trim()
  if (!card || !note) return
  const saved = await moveCard(card.id, changesDestination.value, {
    reviewNotes: note,
  })
  if (!saved) return
  changesForId.value = null
  changesNote.value = ''
}

function toggleNote(card: QueueCard): void {
  reviewMenuId.value = null
  noteCardId.value = noteCardId.value === card.id ? null : card.id
}

async function saveBucketForm(): Promise<void> {
  const form = bucketForm.value
  if (!form || savingBuckets.value) return
  const name = form.name.trim()
  const releaseDate = readReleaseDate(form.releaseDate)
  if (!name || !releaseDate) {
    actionError.value = 'Enter a name and a release date.'
    return
  }
  const next = form.id
    ? releaseBuckets.value.map((bucket) =>
        bucket.id === form.id ? { id: bucket.id, name, releaseDate } : bucket,
      )
    : [...releaseBuckets.value, { id: createId(), name, releaseDate }]
  savingBuckets.value = true
  actionError.value = null
  try {
    releaseBuckets.value = await saveReleaseBuckets(next)
    revealBuckets(releaseBuckets.value)
    bucketForm.value = null
  } catch (cause) {
    actionError.value = cause instanceof Error ? cause.message : 'Failed to save the release'
  } finally {
    savingBuckets.value = false
  }
}

async function removeBucket(): Promise<void> {
  const id = bucketForm.value?.id
  if (!id || savingBuckets.value) return
  const remaining = releaseBuckets.value.filter((bucket) => bucket.id !== id)
  const affected = cards.value.filter((card) => card.releaseBucketId === id)
  const previousBuckets = releaseBuckets.value
  const previousCards = cards.value
  savingBuckets.value = true
  actionError.value = null
  releaseBuckets.value = remaining
  cards.value = cards.value.map((card) =>
    card.releaseBucketId === id ? { ...card, releaseBucketId: '' } : card,
  )
  try {
    releaseBuckets.value = await saveReleaseBuckets(remaining)
    await mapPool(affected, QUEUE_LOAD_LIMIT, async (card) => {
      await setLessonQueuePlacement(
        card.id,
        card.status,
        card.assigneeId || card.assigneeName
          ? { id: card.assigneeId, name: card.assigneeName }
          : null,
        undefined,
        card.queueOrder ?? undefined,
        card.progressAssigneeId || card.progressAssigneeName
          ? { id: card.progressAssigneeId, name: card.progressAssigneeName }
          : null,
        '',
      )
    })
    bucketForm.value = null
  } catch (cause) {
    releaseBuckets.value = previousBuckets
    cards.value = previousCards
    actionError.value = cause instanceof Error ? cause.message : 'Failed to remove the release'
  } finally {
    savingBuckets.value = false
  }
}

async function clearNote(card: QueueCard): Promise<void> {
  if (!identity.canApprove.value || updatingId.value || !card.reviewNotes) return
  updatingId.value = card.id
  actionError.value = null
  const previous = cards.value
  noteCardId.value = null
  cards.value = cards.value.map((item) =>
    item.id === card.id ? { ...item, reviewNotes: '' } : item,
  )
  try {
    await setLessonReviewNotes(card.id, '')
  } catch (cause) {
    cards.value = previous
    noteCardId.value = card.id
    actionError.value = cause instanceof Error ? cause.message : 'Failed to clear the note'
  } finally {
    updatingId.value = null
  }
}
</script>

<template>
  <div class="author-page queue-page">
    <div class="author-page-inner author-stack-sm">
      <div class="author-page-header">
        <div>
          <h1>Queue</h1>
        </div>
      </div>

      <nav class="mvp-section-nav" aria-label="Queue">
        <button
          v-for="tab in QUEUE_TABS"
          :key="tab.id"
          type="button"
          class="mvp-section-tab"
          :class="{ active: activeTab === tab.id }"
          :aria-pressed="activeTab === tab.id"
          @click="activeTab = tab.id"
        >
          {{ tab.label }}{{ loading ? '' : ` (${countFor(tab.id)})` }}
        </button>
      </nav>

      <p v-if="activities.error" class="author-error">{{ activities.error }}</p>
      <p v-if="actionError" class="author-error">{{ actionError }}</p>
      <p v-if="loading" class="author-muted">Loading lessons…</p>

      <div v-else-if="activeTab === 'project'" class="queue-board">
        <section
          v-for="column in BOARD"
          :key="column.status"
          class="queue-column"
          :class="{
            'is-available': column.status === 'available',
            'is-drop-target': dropStatus === column.status,
          }"
          @dragover="onDragOver(column.status, $event)"
          @dragleave="onDragLeave(column.status, $event)"
          @drop="onDrop(column.status, $event)"
        >
          <h2 class="queue-column-title">
            <img :src="column.icon" alt="" />
            {{ column.label }}
          </h2>
          <div class="queue-column-cards">
            <template v-for="entry in entriesFor(column.status)" :key="entry.key">
            <div
              v-if="entry.kind === 'bucket'"
              class="queue-country queue-bucket"
              :class="{ 'is-drop-target': dropBucketId === entry.bucketId }"
              :aria-expanded="bucketOpen(entry.bucketId)"
              @dragover="onBucketDragOver(entry.bucketId, $event)"
              @drop="onBucketDrop(entry.bucketId, $event)"
            >
              <button
                type="button"
                class="queue-bucket-toggle"
                :aria-expanded="bucketOpen(entry.bucketId)"
                :aria-label="`${bucketOpen(entry.bucketId) ? 'Collapse' : 'Expand'} ${entry.label}`"
                @click="toggleBucket(entry.bucketId)"
              >
                <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                  <path
                    d="M4.5 6.5 8 10l3.5-3.5"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </button>
              <span class="queue-bucket-copy">
                <button
                  v-if="entry.named"
                  type="button"
                  class="queue-bucket-name"
                  @click="beginBucketEdit(entry)"
                >
                  {{ entry.label }}
                </button>
                <span v-else class="queue-bucket-name">{{ entry.label }}</span>
                <span v-if="entry.dateLabel" class="queue-bucket-date">{{ entry.dateLabel }}</span>
              </span>
              <span class="queue-country-count">{{ entry.count }}</span>
            </div>
            <button
              v-else-if="entry.kind === 'country'"
              type="button"
              class="queue-country"
              :class="{
                'is-nested': entry.nested,
                'is-dragging':
                  draggingCountry?.bucketId === entry.bucketId &&
                  draggingCountry?.country === entry.groupKey,
                'is-drop-target': dropCountryKey === entry.countryKey,
              }"
              :aria-expanded="countryOpen(entry.countryKey)"
              :draggable="updatingId === null"
              @click="toggleCountry(entry.countryKey)"
              @dragstart="onCountryDragStart(entry, $event)"
              @dragend="onDragEnd"
              @dragover="onCountryDragOver(entry, $event)"
              @drop="onCountryDrop(entry, $event)"
            >
              <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                <path
                  d="M4.5 6.5 8 10l3.5-3.5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                />
              </svg>
              <span>{{ entry.label }}</span>
              <span class="queue-country-count">{{ entry.count }}</span>
            </button>
            <template v-else>
            <article
              v-for="card in cardEntries(entry)"
              :key="card.id"
              class="queue-card"
              :aria-label="card.title"
              :class="{
                'is-grouped': entry.kind === 'card' && entry.grouped,
                'is-nested': entry.kind === 'card' && entry.nested,
                'is-available': column.status === 'available',
                'is-dragging': draggingId === card.id,
                'is-open': reviewMenuId === card.id || noteCardId === card.id || kebabMenuId === card.id,
                'is-drop-before': dropPlace?.id === card.id && dropPlace.place === 'before',
                'is-drop-after': dropPlace?.id === card.id && dropPlace.place === 'after',
              }"
              :draggable="updatingId !== card.id"
              @dragstart="onDragStart(card, $event)"
              @dragend="onDragEnd"
              @dragover="onCardDragOver(card, $event)"
              @drop="onCardDrop(card, $event)"
            >
              <div class="queue-card-copy">
                <div class="queue-card-heading">
                  <RouterLink
                    :to="editorPath(card)"
                    class="queue-card-title"
                    draggable="false"
                  >
                    {{ card.title }}
                  </RouterLink>
                  <div
                    v-if="card.reviewNotes"
                    class="queue-note"
                    :data-note-popover="card.id"
                  >
                    <button
                      type="button"
                      class="queue-card-note"
                      aria-label="Review notes"
                      :aria-expanded="noteCardId === card.id"
                      draggable="false"
                      @pointerdown.stop
                      @click.stop="toggleNote(card)"
                    >
                      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                        <path
                          d="M6.2 8.6 10.7 4a2.1 2.1 0 0 1 3 3L8.6 12.2a3.1 3.1 0 0 1-4.4-4.4l5.2-5.1a4 4 0 0 1 5.6 5.7l-4.3 4.3"
                          fill="none"
                          stroke="currentColor"
                          stroke-width="1.2"
                          stroke-linecap="round"
                          stroke-linejoin="round"
                        />
                      </svg>
                    </button>
                    <div
                      v-if="noteCardId === card.id"
                      class="queue-note-popover"
                      role="dialog"
                      aria-label="Review notes"
                    >
                      <p>{{ card.reviewNotes }}</p>
                      <button
                        v-if="canClearNotes"
                        type="button"
                        class="queue-note-clear"
                        :disabled="updatingId === card.id"
                        draggable="false"
                        @pointerdown.stop
                        @click.stop="clearNote(card)"
                      >
                        Clear
                      </button>
                    </div>
                  </div>
                </div>
                <div class="author-menu queue-kebab" :data-kebab-menu="card.id" @pointerdown.stop>
                  <button
                    type="button"
                    class="author-menu-btn"
                    aria-label="More actions"
                    aria-haspopup="menu"
                    :aria-expanded="kebabMenuId === card.id"
                    draggable="false"
                    @click.stop="toggleKebab(card)"
                  >
                    <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
                      <circle cx="8" cy="3.5" r="1.25" />
                      <circle cx="8" cy="8" r="1.25" />
                      <circle cx="8" cy="12.5" r="1.25" />
                    </svg>
                  </button>
                  <div
                    v-if="kebabMenuId === card.id"
                    class="author-menu-panel"
                    role="menu"
                    aria-label="Queue item"
                  >
                    <button
                      type="button"
                      class="author-menu-item danger"
                      role="menuitem"
                      :disabled="deletingId === card.id"
                      @click="deleteQueueItem(card)"
                    >
                      {{ deletingId === card.id ? 'Deleting…' : 'Delete' }}
                    </button>
                  </div>
                </div>
                <p class="queue-card-locale">{{ localeLabel(card) }}</p>
              </div>
              <div
                class="queue-card-actions"
                :class="{
                  'is-claim': column.status === 'available' || (column.status === 'user_acceptance' && !card.assigneeId),
                }"
              >
                <span v-if="holderName(card)" class="queue-pill is-name">{{ holderName(card) }}</span>
                <div
                  v-if="column.status === 'review' || (column.status === 'user_acceptance' && card.assigneeId)"
                  class="author-menu queue-review-menu"
                  :data-review-menu="card.id"
                  @pointerdown.stop
                >
                  <button
                    type="button"
                    class="queue-pill"
                    :disabled="!canAct(card)"
                    :title="actionTitle(card)"
                    :aria-expanded="reviewMenuId === card.id"
                    aria-haspopup="menu"
                    draggable="false"
                    @click.stop="toggleReviewMenu(card)"
                  >
                    {{ updatingId === card.id ? 'Saving…' : 'Submit' }}
                  </button>
                  <div
                    v-if="reviewMenuId === card.id"
                    class="author-menu-panel queue-review-menu-panel"
                    role="menu"
                    :aria-label="column.status === 'review' ? 'Review' : 'User Acceptance'"
                  >
                    <template v-if="column.status === 'review'">
                      <button
                        type="button"
                        class="author-menu-item"
                        role="menuitem"
                        @click="chooseUserAcceptance(card)"
                      >
                        Send for UAT
                      </button>
                      <button
                        type="button"
                        class="author-menu-item"
                        role="menuitem"
                        @click="openChanges(card, 'in_progress')"
                      >
                        Send back
                      </button>
                    </template>
                    <template v-else>
                      <button
                        type="button"
                        class="author-menu-item"
                        role="menuitem"
                        @click="chooseApproval(card)"
                      >
                        Send to approval
                      </button>
                      <button
                        type="button"
                        class="author-menu-item"
                        role="menuitem"
                        @click="openChanges(card, 'review')"
                      >
                        Send back to Review
                      </button>
                    </template>
                  </div>
                </div>
                <button
                  v-else
                  type="button"
                  class="queue-pill"
                  :disabled="!canAct(card)"
                  :title="actionTitle(card)"
                  @click="act(card)"
                >
                  {{ actionLabel(card, column.action) }}
                </button>
              </div>
            </article>
            </template>
            </template>
          </div>
          <button
            v-if="column.status === 'available'"
            type="button"
            class="queue-add-release"
            @click="beginBucketCreate"
          >
            Add release
          </button>
        </section>
      </div>

      <section v-else class="author-list-card">
        <div class="author-list-card-head">
          <h2>Published</h2>
          <span class="author-count">{{ visiblePublishedCards.length }}</span>
          <button
            v-if="canRepublish"
            type="button"
            class="author-pill author-pill-white queue-republish-all"
            :disabled="
              publishedCards.length === 0 ||
              republishingAll ||
              republishingId !== null ||
              unpublishingId !== null
            "
            @click="republishAll"
          >
            {{ republishingAll ? republishAllProgress || 'Re-publishing…' : 'Re-publish all' }}
          </button>
          <AuthorSelectField
            id="queue-published-type"
            class="queue-type-filter"
            :class="{ 'is-grouped': canRepublish }"
            :model-value="publishedType"
            label="Type"
            :options="PUBLISHED_TYPES.map((option) => ({ value: option.id, label: option.label }))"
            @update:model-value="publishedType = $event as PublishedType"
          />
        </div>
        <div v-if="visiblePublishedCards.length === 0" class="author-list-empty">
          <p class="author-muted">{{ publishedEmptyMessage() }}</p>
        </div>
        <ul v-else class="author-list">
          <li v-for="card in visiblePublishedCards" :key="card.id" class="author-list-row">
            <div class="queue-row-main">
              <div style="min-width: 0; flex: 1">
                <RouterLink :to="editorPath(card)" class="author-list-title">
                  {{ card.title }}
                </RouterLink>
                <p class="author-list-sub">{{ localeLabel(card) }}</p>
              </div>
              <button
                v-if="canRepublish"
                type="button"
                class="author-pill author-pill-white"
                :disabled="republishingAll || republishingId !== null || unpublishingId !== null"
                @click="republish(card)"
              >
                {{ republishingId === card.id ? 'Re-publishing…' : 'Re-publish' }}
              </button>
              <button
                v-if="canRepublish"
                type="button"
                class="author-pill author-pill-white"
                :disabled="republishingAll || republishingId !== null || unpublishingId !== null"
                @click="unpublish(card)"
              >
                {{ unpublishingId === card.id ? 'Unpublishing…' : 'Unpublish' }}
              </button>
              <button
                type="button"
                class="author-pill author-pill-white"
                :disabled="downloadingId === card.id"
                @click="downloadAssets(card)"
              >
                {{ downloadingId === card.id ? 'Downloading…' : 'Download' }}
              </button>
              <RouterLink class="author-pill author-pill-white" :to="previewRoute(card)">
                Preview
              </RouterLink>
              <div class="author-menu queue-kebab" :data-kebab-menu="card.id">
                <button
                  type="button"
                  class="author-menu-btn"
                  aria-label="More actions"
                  aria-haspopup="menu"
                  :aria-expanded="kebabMenuId === card.id"
                  @click.stop="toggleKebab(card)"
                >
                  <svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true">
                    <circle cx="8" cy="3.5" r="1.25" />
                    <circle cx="8" cy="8" r="1.25" />
                    <circle cx="8" cy="12.5" r="1.25" />
                  </svg>
                </button>
                <div
                  v-if="kebabMenuId === card.id"
                  class="author-menu-panel"
                  role="menu"
                  aria-label="Queue item"
                >
                  <button
                    type="button"
                    class="author-menu-item danger"
                    role="menuitem"
                    :disabled="deletingId === card.id"
                    @click="deleteQueueItem(card)"
                  >
                    {{ deletingId === card.id ? 'Deleting…' : 'Delete' }}
                  </button>
                </div>
              </div>
            </div>
          </li>
        </ul>
      </section>

      <div
        v-if="bucketForm"
        class="queue-notes-backdrop"
        @click.self="closeBucketForm"
      >
        <form class="queue-notes-panel" @submit.prevent="saveBucketForm">
          <h2>{{ bucketForm.id ? 'Edit release' : 'New release' }}</h2>
          <p v-if="bucketForm.id">Activities in this release stay together. Removing it returns them to Unscheduled.</p>
          <p v-else>Name this release and set the date activities in it are planned for.</p>
          <label>
            Name
            <input v-model="bucketForm.name" type="text" required maxlength="80" autofocus />
          </label>
          <label>
            Release date
            <input v-model="bucketForm.releaseDate" type="date" required />
          </label>
          <div class="queue-notes-actions">
            <button
              v-if="bucketForm.id"
              type="button"
              class="author-pill author-pill-ghost queue-bucket-remove"
              :disabled="savingBuckets"
              @click="removeBucket"
            >
              Remove
            </button>
            <button type="button" class="author-pill author-pill-ghost" @click="closeBucketForm">
              Cancel
            </button>
            <button
              type="submit"
              class="author-pill author-pill-primary"
              :disabled="savingBuckets || !bucketForm.name.trim() || !bucketForm.releaseDate"
            >
              {{ savingBuckets ? 'Saving…' : 'Save' }}
            </button>
          </div>
        </form>
      </div>

      <div
        v-if="changesCard"
        class="queue-notes-backdrop"
        @click.self="closeChanges"
        @keydown.esc="closeChanges"
      >
        <form class="queue-notes-panel" @submit.prevent="submitChanges">
          <h2>{{ changesDestination === 'review' ? 'Send back to Review' : 'Send back' }}</h2>
          <p>{{ changesCard.title }}</p>
          <label>
            Notes
            <textarea
              v-model="changesNote"
              rows="5"
              required
              autofocus
              placeholder="What needs to change?"
            />
          </label>
          <div class="queue-notes-actions">
            <button type="button" class="author-pill author-pill-ghost" @click="closeChanges">
              Cancel
            </button>
            <button
              type="submit"
              class="author-pill author-pill-primary"
              :disabled="!changesNote.trim() || updatingId === changesCard.id"
            >
              {{ updatingId === changesCard.id ? 'Saving…' : 'Send back' }}
            </button>
          </div>
        </form>
      </div>
    </div>
  </div>
</template>
