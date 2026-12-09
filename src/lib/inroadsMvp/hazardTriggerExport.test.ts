import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { buildImportFolderZip } from '@/lib/inroadsMvp/buildImportTemplate'
import { hazardTriggerFile } from '@/lib/inroadsMvp/hazardTriggerExport'
import { parseImportZip } from '@/lib/inroadsMvp/parseImportPackage'

describe('hazardTriggerFile', () => {
  it('writes each hazard zone and leaves lesson copy out', () => {
    const file = hazardTriggerFile({
      title: 'Lane Changes',
      country: 'Canada',
      language: 'French',
      hazards: [
        {
          id: 'lane',
          name: 'Closing vehicle',
          startTime: 1.5,
          endTime: 4,
          radius: 8,
          trajectory: [
            { time: 1.5, x: 40, y: 50, radius: 8 },
            { time: 4, x: 55, y: 48 },
          ],
          extraTrajectories: [[{ time: 2, x: 10, y: 20 }]],
        },
      ],
    })

    expect(file).toEqual({
      title: 'Lane Changes',
      country: 'Canada',
      language: 'French',
      hazards: [
        {
          id: 'lane',
          name: 'Closing vehicle',
          startTime: 1.5,
          endTime: 4,
          radius: 8,
          zones: [
            [
              { time: 1.5, x: 40, y: 50, radius: 8 },
              { time: 4, x: 55, y: 48 },
            ],
            [{ time: 2, x: 10, y: 20 }],
          ],
        },
      ],
    })
    expect(JSON.stringify(file)).not.toContain('explanation')
  })

  it('rides along in a package zip and is skipped on import', async () => {
    const json = `${JSON.stringify({ title: 'Lane Changes', hazards: [] }, null, 2)}\n`
    const blob = await buildImportFolderZip(
      new Uint8Array([1]),
      [{ folder: 'Process Lesson', filename: 'lesson.mp4', data: new Uint8Array([2]) }],
      [{ filename: 'lane-changes-triggers.json', data: json }],
    )
    const zip = await JSZip.loadAsync(await blob.arrayBuffer())
    expect(await zip.file('lane-changes-triggers.json')?.async('string')).toBe(json)

    const parsed = await parseImportZip(new File([blob], 'lesson.zip'), { requireWorkbook: false })
    expect(parsed.unusedFiles).not.toContain('lane-changes-triggers.json')
    expect(parsed.warnings.join('\n')).not.toContain('triggers')
  })
})
