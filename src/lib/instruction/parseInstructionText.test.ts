import { describe, expect, it } from 'vitest'
import {
  parseInstructionBlocks,
  resolveInstructionOrientation,
} from '@/lib/instruction/parseInstructionText'

const ENGLISH =
  'The primary hazard could be in front, behind, or to either side. <#if $ctx.orientation==""p"">Drag the screen from side to side to scan the road and mirrors, then tap<#else>Tap</#if> or click it as soon as you spot it.'

describe('portrait instruction conditionals', () => {
  it('shows the portrait wording and hides the orientation tags', () => {
    expect(resolveInstructionOrientation(ENGLISH)).toBe(
      'The primary hazard could be in front, behind, or to either side. Drag the screen from side to side to scan the road and mirrors, then tap or click it as soon as you spot it.',
    )
  })

  it('uses the same portrait branch for every language', () => {
    const dutch =
      'Het gevaar kan voor, achter of naast je zijn. <#if $ctx.orientation=="p">Sleep het scherm heen en weer en tik<#else>Tik</#if> zodra je het ziet.'
    expect(resolveInstructionOrientation(dutch)).toBe(
      'Het gevaar kan voor, achter of naast je zijn. Sleep het scherm heen en weer en tik zodra je het ziet.',
    )
    expect(parseInstructionBlocks(dutch)[0]).toEqual({
      type: 'paragraph',
      text: 'Het gevaar kan voor, achter of naast je zijn. Sleep het scherm heen en weer en tik zodra je het ziet.',
    })
  })

  it('leaves instruction text that has no orientation tag unchanged', () => {
    expect(resolveInstructionOrientation('Watch the road.')).toBe('Watch the road.')
  })
})
