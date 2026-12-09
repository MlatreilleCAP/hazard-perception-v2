import { cloneJson } from '@/app/clone'
import { getInroadsScoringPoints } from '@/services/inroadsScoring'
import type { MediaRef } from '@/types/media'
import { inroadsQuestionBankMaxPoints } from '@/types/inroadsScoring'
import {
  emptyQuestionBank,
  readQuestionBank,
  withChallengeSeverityQuestion,
  type ProcessQuestionBank,
} from '@/types/questions'

export const ANTICIPATE_TAG = 'anticipate'
export const ANTICIPATE_NODE_TYPE = 'anticipate.scenario'

export const DEFAULT_ANTICIPATE_INSTRUCTION =
  'Watch the following video segment and answer questions. Your results will determine whether additional training is necessary.'

export const DEFAULT_ANTICIPATE_INSTRUCTION_PILL = 'Anticipate'

export type AnticipateSegmentIndex = 0 | 1 | 2

export interface AnticipateSegment {
  id: string
  media: MediaRef | null
  /** Closed captions (.vtt) for this segment. Shared by the portrait and landscape cuts. */
  captions: MediaRef | null
  /** Widescreen cut of this segment. The portrait file is used when this is empty. */
  landscapeMedia: MediaRef | null
  durationMs: number
  questions: ProcessQuestionBank
}

export interface AnticipateDefinition {
  version: 1
  /** Shown once over the paused first frame of Video 1. Empty skips the overlay. */
  instructionText: string
  /** Pill label on the Video 1 instruction card. Empty uses "Anticipate". */
  instructionPill: string
  /** Desktop-only instruction copy from lesson.xlsx. Unused in this demo player. */
  instructionDesktopText: string
  /** Shown once over the paused first frame of Video 2. Empty skips the overlay. */
  secondInstructionText: string
  /** Pill label on the Video 2 instruction card. Empty uses "Anticipate". */
  secondInstructionPill: string
  segments: AnticipateSegment[]
  secondSegmentScoreThreshold: number | null
  thirdSegmentScoreThreshold: null
}

export function createEmptyAnticipateSegment(): AnticipateSegment {
  return {
    id: crypto.randomUUID(),
    media: null,
    captions: null,
    landscapeMedia: null,
    durationMs: 0,
    questions: emptyQuestionBank(),
  }
}

export function createDefaultAnticipateDefinition(): AnticipateDefinition {
  return {
    version: 1,
    instructionText: DEFAULT_ANTICIPATE_INSTRUCTION,
    instructionPill: DEFAULT_ANTICIPATE_INSTRUCTION_PILL,
    instructionDesktopText: '',
    secondInstructionText: '',
    secondInstructionPill: DEFAULT_ANTICIPATE_INSTRUCTION_PILL,
    segments: [createEmptyAnticipateSegment()],
    secondSegmentScoreThreshold: null,
    thirdSegmentScoreThreshold: null,
  }
}

export function anticipateMaxScore(definition: AnticipateDefinition): number {
  const points = getInroadsScoringPoints()
  return definition.segments.slice(0, 2).reduce((sum, segment, index) => {
    const segmentNo = (index === 1 ? 2 : 1) as 1 | 2
    return sum + inroadsQuestionBankMaxPoints(points, 'anticipate', segmentNo, segment.questions)
  }, 0)
}

export function cloneAnticipateDefinition(
  definition: AnticipateDefinition,
): AnticipateDefinition {
  return cloneJson(definition)
}

export function normalizeAnticipateSegment(
  segment: AnticipateSegment | undefined,
  challenge = false,
): AnticipateSegment {
  const base = segment ?? createEmptyAnticipateSegment()
  const questions = readQuestionBank(base.questions)
  return {
    ...base,
    id: base.id || crypto.randomUUID(),
    media: base.media ?? null,
    captions: base.captions ?? null,
    landscapeMedia: base.landscapeMedia ?? null,
    durationMs: base.durationMs ?? 0,
    questions: challenge ? withChallengeSeverityQuestion(questions) : questions,
  }
}

export function normalizeAnticipateDefinition(
  definition: AnticipateDefinition,
): AnticipateDefinition {
  const segments = (definition.segments ?? []).map((segment, index) =>
    normalizeAnticipateSegment(segment, index === 0),
  )
  return {
    version: 1,
    instructionText:
      typeof definition.instructionText === 'string'
        ? definition.instructionText
        : '',
    instructionPill:
      typeof definition.instructionPill === 'string'
        ? definition.instructionPill
        : DEFAULT_ANTICIPATE_INSTRUCTION_PILL,
    instructionDesktopText:
      typeof definition.instructionDesktopText === 'string'
        ? definition.instructionDesktopText
        : '',
    secondInstructionText:
      typeof definition.secondInstructionText === 'string'
        ? definition.secondInstructionText
        : '',
    secondInstructionPill:
      typeof definition.secondInstructionPill === 'string'
        ? definition.secondInstructionPill
        : DEFAULT_ANTICIPATE_INSTRUCTION_PILL,
    segments: segments.length > 0 ? segments : [createEmptyAnticipateSegment()],
    secondSegmentScoreThreshold: definition.secondSegmentScoreThreshold ?? null,
    thirdSegmentScoreThreshold: null,
  }
}

export function buildPersistableAnticipateDefinition(
  definition: AnticipateDefinition,
  enableSecond: boolean,
  enableThird: boolean,
): AnticipateDefinition {
  const instructionText = definition.instructionText ?? ''
  const instructionPill =
    definition.instructionPill ?? DEFAULT_ANTICIPATE_INSTRUCTION_PILL
  const instructionDesktopText = definition.instructionDesktopText ?? ''
  const secondInstructionText = definition.secondInstructionText ?? ''
  const secondInstructionPill =
    definition.secondInstructionPill ?? DEFAULT_ANTICIPATE_INSTRUCTION_PILL
  const segment1 = normalizeAnticipateSegment(definition.segments[0], true)

  if (!enableSecond) {
    return {
      version: 1,
      instructionText,
      instructionPill,
      instructionDesktopText,
      secondInstructionText: '',
      secondInstructionPill: DEFAULT_ANTICIPATE_INSTRUCTION_PILL,
      segments: [segment1],
      secondSegmentScoreThreshold: null,
      thirdSegmentScoreThreshold: null,
    }
  }

  const segment2 = normalizeAnticipateSegment(definition.segments[1])
  if (!enableThird) {
    return {
      version: 1,
      instructionText,
      instructionPill,
      instructionDesktopText,
      secondInstructionText,
      secondInstructionPill,
      segments: [segment1, segment2],
      secondSegmentScoreThreshold: definition.secondSegmentScoreThreshold ?? 70,
      thirdSegmentScoreThreshold: null,
    }
  }

  const segment3 = normalizeAnticipateSegment(definition.segments[2])
  return {
    version: 1,
    instructionText,
    instructionPill,
    instructionDesktopText,
    secondInstructionText,
    secondInstructionPill,
    segments: [segment1, segment2, { ...segment3, questions: emptyQuestionBank() }],
    secondSegmentScoreThreshold: definition.secondSegmentScoreThreshold ?? 70,
    thirdSegmentScoreThreshold: null,
  }
}

export function isAnticipateActivity(tags: string[] | undefined): boolean {
  return Boolean(tags?.includes(ANTICIPATE_TAG))
}
