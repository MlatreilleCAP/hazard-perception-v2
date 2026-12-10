import { describe, expect, it } from 'vitest'
import { normalizeIntroductionDefinition } from '@/types/introduction'

describe('stand alone video landscape media', () => {
  it('keeps the landscape video and the shared captions', () => {
    const intro = normalizeIntroductionDefinition({
      introMedia: { media_asset_id: 'portrait' },
      introMediaLandscape: { media_asset_id: 'landscape' },
      introCaptions: { media_asset_id: 'captions' },
    })
    expect(intro.introMedia?.media_asset_id).toBe('portrait')
    expect(intro.introMediaLandscape?.media_asset_id).toBe('landscape')
    expect(intro.introCaptions?.media_asset_id).toBe('captions')
  })

  it('leaves the landscape video empty when an older video has none', () => {
    const intro = normalizeIntroductionDefinition({
      introMedia: { media_asset_id: 'portrait' },
    })
    expect(intro.introMediaLandscape).toBeNull()
  })
})
