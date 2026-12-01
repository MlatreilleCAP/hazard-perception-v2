import { describe, expect, it } from 'vitest'
import { hazardTriggerFile } from '@/lib/inroadsMvp/hazardTriggerExport'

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
})
