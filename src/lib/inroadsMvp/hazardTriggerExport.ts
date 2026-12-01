import { hazardTriggerTrajectories, type TrajectoryPoint } from '@/types/hazard'

/** One Observe hazard's tap zones, without lesson copy or media. */
export type HazardTriggerRecord = {
  id: string
  name: string
  startTime: number
  endTime: number
  radius: number
  /** First zone is the primary path. Later zones are extra tap areas. */
  zones: TrajectoryPoint[][]
}

export type HazardTriggerFile = {
  title: string
  country: string
  language: string
  hazards: HazardTriggerRecord[]
}

type TriggerHazard = {
  id: string
  name: string
  startTime: number
  endTime: number
  radius: number
  trajectory: TrajectoryPoint[]
  extraTrajectories?: TrajectoryPoint[][]
}

function point(value: TrajectoryPoint): TrajectoryPoint {
  const next: TrajectoryPoint = { time: value.time, x: value.x, y: value.y }
  if (typeof value.radius === 'number') next.radius = value.radius
  return next
}

export function hazardTriggerFile(input: {
  title: string
  country: string
  language: string
  hazards: readonly TriggerHazard[]
}): HazardTriggerFile {
  return {
    title: input.title,
    country: input.country,
    language: input.language,
    hazards: input.hazards.map((hazard) => ({
      id: hazard.id,
      name: hazard.name,
      startTime: hazard.startTime,
      endTime: hazard.endTime,
      radius: hazard.radius,
      zones: hazardTriggerTrajectories(hazard).map((zone) => zone.map(point)),
    })),
  }
}
