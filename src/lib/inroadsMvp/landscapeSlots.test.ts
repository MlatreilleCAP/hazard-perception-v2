import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { parseImportZip } from '@/lib/inroadsMvp/parseImportPackage'
import {
  fileNameIsLandscape,
  landscapeSlotFor,
  matchMediaSlotFromPath,
  withLandscapeSuffix,
} from '@/lib/inroadsMvp/packageSpec'

describe('landscape video slots', () => {
  it('treats a _PC file in the same folder as the landscape cut', () => {
    expect(fileNameIsLandscape('Lesson_PC.mp4')).toBe(true)
    expect(fileNameIsLandscape('Lesson_pc.mp4')).toBe(true)
    expect(fileNameIsLandscape('Lesson.mp4')).toBe(false)
    expect(withLandscapeSuffix('Lesson.mp4')).toBe('Lesson_PC.mp4')
    expect(withLandscapeSuffix('Lesson_pc.mp4')).toBe('Lesson_PC.mp4')
    expect(landscapeSlotFor('observe-1')).toBeNull()
    expect(matchMediaSlotFromPath('Process Lesson/lesson.mp4')).toBe('process-1')
    expect(matchMediaSlotFromPath('Process Lesson/lesson_PC.mp4')).toBe('process-1-landscape')
    expect(matchMediaSlotFromPath('Observe Coaching Video/coach.vtt')).toBe('observe-coaching')
    expect(matchMediaSlotFromPath('Observe Coaching Video/coach_PC.vtt')).toBe('observe-coaching')
    expect(matchMediaSlotFromPath('Observe Hazard Scenario/challenge_PC.mp4')).toBe('observe-1')
  })

  it('keeps a portrait file and a _PC file from the same folder', async () => {
    const zip = new JSZip()
    zip.file('Process Lesson/lesson.mp4', new Uint8Array([1]))
    zip.file('Process Lesson/lesson_PC.mp4', new Uint8Array([2]))
    zip.file('Process Lesson/lesson_PC.vtt', 'WEBVTT\n')
    zip.file('Observe Coaching Video/coach.mp4', new Uint8Array([3]))
    zip.file('Observe Coaching Video/coach_PC.mp4', new Uint8Array([4]))
    zip.file('Observe Coaching Video/coach.vtt', 'WEBVTT\n')
    zip.file('Observe Hazard Scenario/challenge.mp4', new Uint8Array([5]))
    zip.file('Observe Hazard Scenario/challenge_PC.mp4', new Uint8Array([6]))

    const blob = await zip.generateAsync({ type: 'blob' })
    const parsed = await parseImportZip(new File([blob], 'lesson.zip'), { requireWorkbook: false })

    expect(parsed.videos['process-1']?.zipPath).toBe('Process Lesson/lesson.mp4')
    expect(parsed.videos['process-1-landscape']?.zipPath).toBe('Process Lesson/lesson_PC.mp4')
    expect(parsed.captions['process-1-landscape']).toBeUndefined()
    expect(parsed.videos['observe-coaching']?.zipPath).toBe('Observe Coaching Video/coach.mp4')
    expect(parsed.videos['observe-coaching-landscape']?.zipPath).toBe(
      'Observe Coaching Video/coach_PC.mp4',
    )
    expect(parsed.captions['observe-coaching']?.zipPath).toBe('Observe Coaching Video/coach.vtt')
    expect(parsed.captions['observe-coaching-landscape']).toBeUndefined()
    expect(parsed.videos['observe-1']?.zipPath).toBe('Observe Hazard Scenario/challenge.mp4')
    expect(parsed.warnings.some((warning) => warning.includes('one video for both layouts'))).toBe(
      true,
    )
  })
})
