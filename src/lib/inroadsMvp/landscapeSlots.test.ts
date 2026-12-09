import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { parseImportZip } from '@/lib/inroadsMvp/parseImportPackage'
import {
  fileNameIsLandscape,
  fileNameIsPortraitVideo,
  landscapeSlotFor,
  matchMediaSlotFromPath,
  withLandscapeSuffix,
  withPortraitSuffix,
} from '@/lib/inroadsMvp/packageSpec'

describe('landscape video slots', () => {
  it('treats _web.mp4 as portrait and only _PC_web.mp4 as landscape', () => {
    expect(fileNameIsPortraitVideo('Lesson_web.mp4')).toBe(true)
    expect(fileNameIsPortraitVideo('Lesson_PC_web.mp4')).toBe(false)
    expect(fileNameIsPortraitVideo('Lesson.mp4')).toBe(false)
    expect(fileNameIsLandscape('Lesson_PC_web.mp4')).toBe(true)
    expect(fileNameIsLandscape('Lesson_pc_web.MP4')).toBe(true)
    expect(fileNameIsLandscape('Lesson_web.mp4')).toBe(false)
    expect(withPortraitSuffix('Lesson.mp4')).toBe('Lesson_web.mp4')
    expect(withPortraitSuffix('Lesson_web.mp4')).toBe('Lesson_web.mp4')
    expect(withLandscapeSuffix('Lesson_web.mp4')).toBe('Lesson_PC_web.mp4')
    expect(withLandscapeSuffix('Lesson_pc_web.mp4')).toBe('Lesson_PC_web.mp4')
    expect(landscapeSlotFor('observe-1')).toBeNull()
    expect(matchMediaSlotFromPath('Process Lesson/lesson_web.mp4')).toBe('process-1')
    expect(matchMediaSlotFromPath('Process Lesson/lesson_PC_web.mp4')).toBe('process-1-landscape')
    expect(matchMediaSlotFromPath('Observe Coaching Video/coach.vtt')).toBe('observe-coaching')
    expect(matchMediaSlotFromPath('Observe Hazard Scenario/challenge_PC_web.mp4')).toBe('observe-1')
  })

  it('keeps a portrait _web file and a _PC_web file from the same folder', async () => {
    const zip = new JSZip()
    zip.file('Process Lesson/lesson.mp4', new Uint8Array([9]))
    zip.file('Process Lesson/lesson_web.mp4', new Uint8Array([1]))
    zip.file('Process Lesson/lesson_PC_web.mp4', new Uint8Array([2]))
    zip.file('Process Lesson/lesson_PC.vtt', 'WEBVTT\n')
    zip.file('Observe Coaching Video/coach_web.mp4', new Uint8Array([3]))
    zip.file('Observe Coaching Video/coach_PC_web.mp4', new Uint8Array([4]))
    zip.file('Observe Coaching Video/coach.vtt', 'WEBVTT\n')
    zip.file('Observe Hazard Scenario/challenge_web.mp4', new Uint8Array([5]))
    zip.file('Observe Hazard Scenario/challenge_PC_web.mp4', new Uint8Array([6]))

    const blob = await zip.generateAsync({ type: 'blob' })
    const parsed = await parseImportZip(new File([blob], 'lesson.zip'), { requireWorkbook: false })

    expect(parsed.videos['process-1']?.zipPath).toBe('Process Lesson/lesson_web.mp4')
    expect(parsed.videos['process-1-landscape']?.zipPath).toBe('Process Lesson/lesson_PC_web.mp4')
    expect(parsed.captions['process-1-landscape']).toBeUndefined()
    expect(parsed.videos['observe-coaching']?.zipPath).toBe('Observe Coaching Video/coach_web.mp4')
    expect(parsed.videos['observe-coaching-landscape']?.zipPath).toBe(
      'Observe Coaching Video/coach_PC_web.mp4',
    )
    expect(parsed.captions['observe-coaching']?.zipPath).toBe('Observe Coaching Video/coach.vtt')
    expect(parsed.captions['observe-coaching-landscape']).toBeUndefined()
    expect(parsed.videos['observe-1']?.zipPath).toBe('Observe Hazard Scenario/challenge_web.mp4')
    expect(parsed.unusedFiles).toContain('Process Lesson/lesson.mp4')
    expect(parsed.warnings.some((warning) => warning.includes('one portrait video'))).toBe(true)
  })
})
