<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import {
  readIntroductionDefinition,
  writeIntroductionDefinition,
} from '@/activities/introductionDefinition'
import AuthorField from '@/components/author/AuthorField.vue'
import AuthorPillButton from '@/components/author/AuthorPillButton.vue'
import AuthorSelectField from '@/components/author/AuthorSelectField.vue'
import AuthorSectionHeader from '@/components/author/AuthorSectionHeader.vue'
import AuthorStatusChip from '@/components/author/AuthorStatusChip.vue'
import MediaUploadField from '@/components/author/MediaUploadField.vue'
import { canonicalActivityId } from '@/app/id'
import { services } from '@/app/container'
import { useQueueIdentity } from '@/composables/useQueueIdentity'
import { nextQueueHolders, reviewerAssignee } from '@/lib/lesson/queueAssignment'
import { duplicateIntroductionVersion } from '@/services/createIntroduction'
import { markDraftLanguageVariantsAvailable } from '@/services/publishInroadsMvp'
import { useStudioAccess } from '@/composables/useStudioAccess'
import { contentReadonlyMessage } from '@/lib/auth/roles'
import { useActivityStore } from '@/stores/activityStore'
import {
  canonicalizeLessonCountry,
  canonicalizeLessonLanguage,
  LESSON_COUNTRY_KEYWORDS,
  LESSON_COUNTRY_OPTIONS,
  LESSON_LANGUAGE_OPTIONS,
} from '@/lib/inroadsMvp/packageSpec'
import { lessonVersionKey, lessonVersionLabel } from '@/lib/inroadsMvp/lessonVersions'
import {
  isIntroductionActivity,
  type IntroductionDefinition,
} from '@/types/introduction'
import { lessonQueueStatus, lessonQueueStatusLabel } from '@/types/inroadsMvp'
import type { MediaRef } from '@/types/media'

const route = useRoute()
const router = useRouter()
const activities = useActivityStore()
const identity = useQueueIdentity()
const { canEditLesson } = useStudioAccess()

const loading = ref(true)
const loadError = ref<string | null>(null)
const saving = ref(false)
const publishing = ref(false)
const deleting = ref(false)
const creatingVersion = ref(false)
const submitting = ref(false)
const submitMenuOpen = ref(false)
const submitMenu = ref<HTMLElement | null>(null)
const newLanguageMenuOpen = ref(false)
const newLanguageMenu = ref<HTMLElement | null>(null)
const newLanguageQuery = ref('')
const newLanguageSearch = ref<HTMLInputElement | null>(null)
const saveMessage = ref<string | null>(null)
const title = ref('')
const videoTitle = ref('')
const description = ref('')
const titleError = ref<string | null>(null)
const introduction = ref<IntroductionDefinition | null>(null)

type IntroductionVersionOption = {
  id: string
  country: string
  language: string
  label: string
}

const versions = ref<IntroductionVersionOption[]>([])
let loadGeneration = 0

const activityId = computed(() => String(route.params.id ?? ''))
const isPublished = computed(
  () => activities.summaries.find((item) => item.id === activityId.value)?.published ?? false,
)
const statusLabel = computed(() =>
  lessonQueueStatusLabel(
    lessonQueueStatus(introduction.value?.reviewStatus, isPublished.value),
  ),
)
const editable = computed(() =>
  canEditLesson(activities.current?.metadata.authorId, isPublished.value),
)

const versionSelectOptions = computed(() => {
  if (!versions.value.length) {
    return [
      {
        value: activityId.value,
        label: lessonVersionLabel(country.value, language.value, isPublished.value),
      },
    ]
  }
  return versions.value.map((item) => ({ value: item.id, label: item.label }))
})

const availableNewLanguages = computed(() => {
  const used = new Set(
    versions.value
      .map((item) => canonicalizeLessonLanguage(item.language))
      .filter((item) => Boolean(item)),
  )
  const current = canonicalizeLessonLanguage(language.value)
  if (current) used.add(current)
  return LESSON_LANGUAGE_OPTIONS.filter((option) => !used.has(option))
})

const filteredNewLanguages = computed(() => {
  const term = newLanguageQuery.value.trim().toLowerCase()
  if (!term) return availableNewLanguages.value
  return availableNewLanguages.value.filter((option) => option.toLowerCase().includes(term))
})

watch(newLanguageMenuOpen, (isOpen) => {
  if (!isOpen) {
    newLanguageQuery.value = ''
    return
  }
  void nextTick(() => newLanguageSearch.value?.focus())
})

function selectOptions(options: readonly string[], current: string): string[] {
  if (!current.trim() || options.includes(current)) return [...options]
  return [current, ...options]
}

const country = computed({
  get: () => introduction.value?.country ?? '',
  set: (value: string) => {
    if (!introduction.value) return
    introduction.value = { ...introduction.value, country: value }
  },
})

const language = computed({
  get: () => introduction.value?.language ?? '',
  set: (value: string) => {
    if (!introduction.value) return
    introduction.value = { ...introduction.value, language: value }
  },
})

async function loadVersions(
  currentTitle: string,
  currentIntro: IntroductionDefinition,
): Promise<IntroductionVersionOption[]> {
  const key = lessonVersionKey(currentTitle)
  const siblings = activities.summaries.filter(
    (item) => isIntroductionActivity(item.tags) && lessonVersionKey(item.title) === key,
  )
  if (!siblings.some((item) => item.id === activityId.value)) {
    siblings.unshift({
      id: activityId.value,
      title: currentTitle,
      version: 0,
      updatedAt: '',
      published: false,
      tags: [],
      createdBy: null,
    })
  }
  const rows = await Promise.all(
    siblings.map(async (item) => {
      if (item.id === activityId.value) {
        return {
          id: item.id,
          country: currentIntro.country,
          language: currentIntro.language,
          label: lessonVersionLabel(
            currentIntro.country,
            currentIntro.language,
            item.published,
          ),
        }
      }
      try {
        const definition = await services.persistence.getById(item.id)
        const parsed = definition ? readIntroductionDefinition(definition) : null
        return {
          id: item.id,
          country: parsed?.country ?? '',
          language: parsed?.language ?? '',
          label: lessonVersionLabel(
            parsed?.country ?? '',
            parsed?.language ?? '',
            item.published,
          ),
        }
      } catch {
        return {
          id: item.id,
          country: '',
          language: '',
          label: lessonVersionLabel('', '', item.published),
        }
      }
    }),
  )
  return rows.sort((a, b) => a.label.localeCompare(b.label))
}

function onVersionSelect(nextId: string): void {
  if (!nextId || nextId === activityId.value) return
  void router.push(`/studio/stand-alone-video/${nextId}`)
}

function toggleNewLanguageMenu(): void {
  if (
    !editable.value ||
    creatingVersion.value ||
    saving.value ||
    publishing.value ||
    submitting.value ||
    deleting.value
  ) {
    return
  }
  submitMenuOpen.value = false
  newLanguageMenuOpen.value = !newLanguageMenuOpen.value
}

function toggleSubmitMenu(): void {
  if (!editable.value || saving.value || publishing.value || submitting.value || deleting.value) return
  newLanguageMenuOpen.value = false
  submitMenuOpen.value = !submitMenuOpen.value
}

function onNewLanguageMenuPointerDown(event: PointerEvent): void {
  if (!(event.target instanceof Node)) return
  if (newLanguageMenuOpen.value) {
    const el = newLanguageMenu.value
    if (!el || !el.contains(event.target)) newLanguageMenuOpen.value = false
  }
  if (submitMenuOpen.value) {
    const el = submitMenu.value
    if (!el || !el.contains(event.target)) submitMenuOpen.value = false
  }
}

async function createVersion(nextLanguage: string): Promise<void> {
  if (!editable.value || !introduction.value || creatingVersion.value) return
  const languageName = canonicalizeLessonLanguage(nextLanguage)
  if (!languageName || !(availableNewLanguages.value as readonly string[]).includes(languageName)) {
    return
  }
  newLanguageMenuOpen.value = false
  const saved = await saveIntro()
  if (!saved) return
  creatingVersion.value = true
  try {
    const nextId = await duplicateIntroductionVersion(activityId.value, languageName)
    await markDraftLanguageVariantsAvailable(nextId)
    await activities.refreshList()
    await router.push(`/studio/stand-alone-video/${nextId}`)
  } catch (cause) {
    window.alert(cause instanceof Error ? cause.message : 'Failed to create version')
  } finally {
    creatingVersion.value = false
  }
}

async function load(): Promise<void> {
  const generation = ++loadGeneration
  loading.value = true
  loadError.value = null
  try {
    await activities.refreshList()
    await activities.load(activityId.value)
    if (generation !== loadGeneration) return
    const current = activities.current
    if (!current || !isIntroductionActivity(current.metadata.tags)) {
      introduction.value = null
      loadError.value = 'Stand Alone Video not found'
      return
    }
    title.value = current.metadata.title
    description.value = current.metadata.description
    introduction.value = readIntroductionDefinition(current)
    videoTitle.value = introduction.value.videoTitle.trim() || current.metadata.title
    const nextVersions = await loadVersions(current.metadata.title, introduction.value)
    if (generation !== loadGeneration) return
    versions.value = nextVersions
  } catch (cause) {
    if (generation !== loadGeneration) return
    introduction.value = null
    loadError.value = cause instanceof Error ? cause.message : 'Failed to load stand alone video'
  } finally {
    if (generation === loadGeneration) loading.value = false
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onNewLanguageMenuPointerDown)
  void identity.load()
  void load()
})

onUnmounted(() => {
  document.removeEventListener('pointerdown', onNewLanguageMenuPointerDown)
})

watch(activityId, () => {
  void load()
})

watch([country, language, isPublished], () => {
  const id = activityId.value
  versions.value = versions.value.map((item) =>
    item.id === id
      ? {
          ...item,
          country: country.value,
          language: language.value,
          label: lessonVersionLabel(country.value, language.value, isPublished.value),
        }
      : item,
  )
})

function setIntroMedia(media: MediaRef | null): void {
  if (!editable.value || !introduction.value) return
  introduction.value = { ...introduction.value, introMedia: media }
}

function setIntroMediaLandscape(media: MediaRef | null): void {
  if (!editable.value || !introduction.value) return
  introduction.value = { ...introduction.value, introMediaLandscape: media }
}

function setIntroCaptions(media: MediaRef | null): void {
  if (!editable.value || !introduction.value) return
  introduction.value = { ...introduction.value, introCaptions: media }
}

async function syncCountryToSiblingVersions(sharedCountry: string): Promise<void> {
  const nextCountry = canonicalizeLessonCountry(sharedCountry)
  for (const version of versions.value) {
    const siblingId = canonicalActivityId(version.id)
    if (!siblingId || siblingId === canonicalActivityId(activityId.value)) continue
    if (canonicalizeLessonCountry(version.country) === nextCountry) continue
    try {
      const definition = await services.persistence.getById(siblingId)
      const parsed = definition ? readIntroductionDefinition(definition) : null
      if (!definition || !parsed) continue
      if (canonicalizeLessonCountry(parsed.country) === nextCountry) continue
      const next = writeIntroductionDefinition(definition, { ...parsed, country: nextCountry })
      next.id = siblingId
      await services.persistence.save(next)
    } catch {
      // Keep saving the current version even if a sibling update fails.
    }
  }
}

async function saveIntro(): Promise<boolean> {
  if (!editable.value || !introduction.value) return false
  titleError.value = title.value.trim() ? null : 'Activity name is required'
  if (titleError.value) return false

  const id = canonicalActivityId(activityId.value)
  if (!id) {
    window.alert('This video could not be saved because its id is missing.')
    return false
  }

  saving.value = true
  saveMessage.value = null
  try {
    if (!activities.current || activities.current.id !== id) {
      await activities.load(id)
    }
    if (!activities.current || activities.current.id !== id || !introduction.value) return false
    introduction.value = {
      ...introduction.value,
      videoTitle: videoTitle.value.trim(),
    }
    const next = writeIntroductionDefinition(activities.current, introduction.value)
    next.id = id
    next.metadata = {
      ...next.metadata,
      title: title.value.trim(),
      description: description.value.trim(),
    }
    await activities.save(next)
    await syncCountryToSiblingVersions(introduction.value.country)
    versions.value = await loadVersions(next.metadata.title, introduction.value)
    saveMessage.value = 'Saved'
    window.setTimeout(() => {
      saveMessage.value = null
    }, 2000)
    return true
  } catch (cause) {
    window.alert(cause instanceof Error ? cause.message : 'Failed to save stand alone video')
    return false
  } finally {
    saving.value = false
  }
}

async function openPreview(): Promise<void> {
  if (!activityId.value) return
  if (editable.value) {
    const saved = await saveIntro()
    if (!saved) return
  }
  if (activities.current) {
    activities.stagePreview(activities.current)
  }
  await router.push({
    path: '/player',
    query: {
      activity: activityId.value,
      preview: '1',
      intro: '1',
    },
  })
}

async function submitVideo(
  status: 'available' | 'in_progress' | 'review',
): Promise<void> {
  if (!editable.value || !introduction.value) return
  submitMenuOpen.value = false
  const reviewer = reviewerAssignee({
    id: identity.userId.value ?? '',
    name: identity.name.value,
    email: identity.email.value ?? '',
  })
  const held = nextQueueHolders({
    fromStatus: introduction.value.reviewStatus,
    toStatus: status,
    assignee: { id: introduction.value.assigneeId, name: introduction.value.assigneeName },
    progressAssignee: {
      id: introduction.value.progressAssigneeId,
      name: introduction.value.progressAssigneeName,
    },
    actor: { id: identity.userId.value ?? '', name: identity.name.value },
  })
  const assignee =
    status === 'review' && !held.assignee
      ? { id: reviewer.id, name: reviewer.name }
      : {
          id: held.assignee?.id ?? '',
          name: held.assignee?.name ?? '',
        }
  introduction.value = {
    ...introduction.value,
    reviewStatus: status,
    assigneeId: assignee.id,
    assigneeName: assignee.name,
    progressAssigneeId: held.progressAssignee?.id ?? '',
    progressAssigneeName: held.progressAssignee?.name ?? '',
  }
  submitting.value = true
  try {
    if (!(await saveIntro())) return
    if (status === 'available') await markDraftLanguageVariantsAvailable(activityId.value)
    saveMessage.value =
      status === 'available'
        ? 'Marked available'
        : status === 'in_progress'
          ? 'Marked in progress'
          : 'Sent for review'
  } catch (cause) {
    window.alert(
      cause instanceof Error ? cause.message : 'Failed to submit stand alone video',
    )
  } finally {
    submitting.value = false
  }
}

async function publish(): Promise<void> {
  if (!editable.value) return
  if (!introduction.value?.introMedia?.media_asset_id) {
    window.alert('Add a video before publishing.')
    return
  }
  publishing.value = true
  try {
    const saved = await saveIntro()
    if (!saved || !activities.current) return
    await activities.publish(activities.current.id)
    saveMessage.value = 'Published'
  } catch (cause) {
    window.alert(cause instanceof Error ? cause.message : 'Failed to publish stand alone video')
  } finally {
    publishing.value = false
  }
}

async function deleteVersion(id: string): Promise<void> {
  if (!editable.value || !id || deleting.value) return
  const target = versions.value.find((item) => item.id === id)
  const label =
    target?.label ??
    lessonVersionLabel(country.value, language.value, isPublished.value)
  const hasSibling = versions.value.some((item) => item.id !== id)
  const message = hasSibling
    ? `Remove the ${label} version? Other versions of this stand alone video will stay.`
    : 'This is the only version. Remove the stand alone video from authoring and training?'
  if (!window.confirm(message)) return

  const siblingId = versions.value.find((item) => item.id !== id)?.id ?? ''
  deleting.value = true
  try {
    await activities.remove(id)
    await activities.refreshList()
    if (id !== activityId.value) {
      versions.value = versions.value.filter((item) => item.id !== id)
      deleting.value = false
      return
    }
    await router.push(
      siblingId ? `/studio/stand-alone-video/${siblingId}` : '/studio/stand-alone-video',
    )
  } catch (cause) {
    deleting.value = false
    window.alert(cause instanceof Error ? cause.message : 'Failed to remove version')
  }
}

async function remove(): Promise<void> {
  if (!editable.value || !activities.current) return
  if (
    !window.confirm(
      'Remove this stand alone video from authoring and training? The record will be kept in the database.',
    )
  ) {
    return
  }
  await deleteVersion(activityId.value)
}
</script>

<template>
  <div class="author-page">
    <div v-if="loading" class="author-page-inner">
      <p class="author-muted">Loading stand alone video…</p>
    </div>

    <div v-else-if="!introduction" class="author-page-inner author-stack-sm">
      <p class="author-error">{{ loadError ?? activities.error ?? 'Stand Alone Video not found' }}</p>
      <RouterLink to="/studio/stand-alone-video">Back to list</RouterLink>
    </div>

    <div v-else class="author-page-inner author-stack">
      <div class="author-header-row">
        <div class="author-header-left">
          <RouterLink to="/studio/stand-alone-video" class="author-back" aria-label="Back">
            <svg viewBox="0 0 16 16" width="16" height="16" fill="none">
              <path
                d="M10 3.5 5.5 8 10 12.5"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </RouterLink>
          <h1 class="author-header-title">
            <span v-if="editable" class="author-header-title-sizer">
              <span class="author-header-title-measure" aria-hidden="true">{{
                title || 'Activity name'
              }}</span>
              <input
                v-model="title"
                class="author-header-title-input"
                type="text"
                aria-label="Activity name"
                placeholder="Activity name"
                :aria-invalid="titleError ? true : undefined"
              />
            </span>
            <span v-else>{{ title.trim() || 'Activity name' }}</span>
          </h1>
          <AuthorStatusChip :label="statusLabel" />
          <p v-if="titleError" class="author-error">{{ titleError }}</p>
        </div>
        <div class="mvp-header-actions">
          <AuthorPillButton
            variant="ghost"
            :disabled="saving || publishing || submitting || deleting || creatingVersion"
            @click="openPreview"
          >
            Preview
          </AuthorPillButton>
          <div v-if="editable" ref="submitMenu" class="author-menu mvp-submit-menu">
            <AuthorPillButton
              variant="primary"
              :disabled="saving || publishing || submitting || deleting || creatingVersion"
              :aria-expanded="submitMenuOpen"
              aria-haspopup="menu"
              @click="toggleSubmitMenu"
            >
              {{ submitting ? 'Submitting…' : 'Submit' }}
            </AuthorPillButton>
            <div v-if="submitMenuOpen" class="author-menu-panel" role="menu" aria-label="Submit">
              <button
                type="button"
                class="author-menu-item"
                role="menuitem"
                @click="submitVideo('available')"
              >
                Available
              </button>
              <button
                type="button"
                class="author-menu-item"
                role="menuitem"
                @click="submitVideo('in_progress')"
              >
                In progress
              </button>
              <button
                type="button"
                class="author-menu-item"
                role="menuitem"
                @click="submitVideo('review')"
              >
                Review
              </button>
            </div>
          </div>
          <AuthorPillButton
            v-if="editable"
            variant="white"
            :disabled="saving || publishing || submitting || deleting || creatingVersion"
            @click="publish"
          >
            {{ publishing ? 'Publishing…' : 'Publish' }}
          </AuthorPillButton>
          <div v-if="editable" ref="newLanguageMenu" class="author-menu mvp-new-language-menu">
            <AuthorPillButton
              variant="white"
              :disabled="
                saving ||
                publishing ||
                submitting ||
                deleting ||
                creatingVersion ||
                availableNewLanguages.length === 0
              "
              :aria-expanded="newLanguageMenuOpen"
              aria-haspopup="menu"
              @click="toggleNewLanguageMenu"
            >
              {{ creatingVersion ? 'Creating…' : 'New Language' }}
            </AuthorPillButton>
            <div
              v-if="newLanguageMenuOpen"
              class="author-menu-panel"
              role="menu"
              aria-label="New language"
            >
              <input
                ref="newLanguageSearch"
                v-model="newLanguageQuery"
                type="search"
                class="author-select-search"
                placeholder="Search"
                aria-label="Search languages"
                @click.stop
                @keydown.stop
              />
              <p v-if="filteredNewLanguages.length === 0" class="author-select-empty">No matches.</p>
              <button
                v-for="option in filteredNewLanguages"
                :key="option"
                type="button"
                class="author-menu-item"
                role="menuitem"
                @click="createVersion(option)"
              >
                {{ option }}
              </button>
            </div>
          </div>
        </div>
      </div>

      <p v-if="!editable" class="author-readonly-banner">
        {{ contentReadonlyMessage('video', isPublished) }}
      </p>

      <div class="mvp-section-bar intro-language-bar">
        <div class="mvp-section-language">
          <AuthorSelectField
            :id="`${activityId}-version`"
            :model-value="activityId"
            label="Now Editing"
            :options="versionSelectOptions"
            :disabled="creatingVersion || deleting"
            :removable="editable"
            @update:model-value="onVersionSelect"
            @remove="deleteVersion"
          />
        </div>
      </div>

      <section class="author-stack-sm">
        <AuthorSectionHeader title="Details" />
        <AuthorField
          :id="`${activityId}-video-title`"
          v-model="videoTitle"
          label="Title"
          placeholder="Title"
          :disabled="!editable"
        />
        <p class="author-muted">This title is independent of the activity name in the header and queue.</p>
        <AuthorField
          :id="`${activityId}-description`"
          v-model="description"
          label="Description"
          multiline
          :rows="2"
          placeholder="What this video covers"
          :disabled="!editable"
        />
        <AuthorField
          :id="`${activityId}-country`"
          v-model="country"
          label="Country"
          placeholder="Select country"
          :options="selectOptions(LESSON_COUNTRY_OPTIONS, country)"
          :option-keywords="LESSON_COUNTRY_KEYWORDS"
          searchable
          :disabled="!editable"
        />
        <AuthorField
          :id="`${activityId}-language`"
          v-model="language"
          label="Language"
          placeholder="Select language"
          :options="selectOptions(LESSON_LANGUAGE_OPTIONS, language)"
          :disabled="!editable"
          searchable
        />
      </section>

      <section class="author-stack-sm">
        <AuthorSectionHeader title="Video" />
        <p class="author-muted">
          Plays on its own, or before Observe, Process, and Anticipate when attached to a lesson.
          The landscape video uses the same closed captions.
        </p>
        <MediaUploadField
          :id="`${activityId}-intro-video`"
          :key="introduction.introMedia?.media_asset_id ?? 'intro-empty'"
          :activity-id="activityId"
          label="Video"
          :model-value="introduction.introMedia"
          :readonly="!editable"
          @update:model-value="setIntroMedia"
        />
        <MediaUploadField
          :id="`${activityId}-intro-video-landscape`"
          :key="introduction.introMediaLandscape?.media_asset_id ?? 'intro-landscape-empty'"
          :activity-id="activityId"
          label="Landscape video"
          :model-value="introduction.introMediaLandscape"
          :readonly="!editable"
          @update:model-value="setIntroMediaLandscape"
        />
        <MediaUploadField
          :id="`${activityId}-intro-captions`"
          :key="introduction.introCaptions?.media_asset_id ?? 'intro-captions-empty'"
          :activity-id="activityId"
          label="Closed captions"
          kind="captions"
          :model-value="introduction.introCaptions"
          :readonly="!editable"
          @update:model-value="setIntroCaptions"
        />
      </section>

      <div v-if="editable" class="author-actions">
        <AuthorPillButton
          variant="primary"
          :disabled="saving || publishing || submitting || deleting || creatingVersion"
          @click="saveIntro"
        >
          {{ saving ? 'Saving…' : 'Save' }}
        </AuthorPillButton>
        <AuthorPillButton
          variant="ghost"
          :disabled="saving || publishing || submitting || deleting || creatingVersion"
          @click="remove"
        >
          {{ deleting ? 'Removing…' : 'Remove' }}
        </AuthorPillButton>
        <p v-if="saveMessage" class="author-success">{{ saveMessage }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.intro-language-bar {
  justify-content: flex-end;
}
</style>
