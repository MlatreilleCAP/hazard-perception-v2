export type InstructionBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'list'; items: string[] }

const BULLET_PREFIX = /^\s*[-*•]\s+/
const ORIENTATION_IF = /<#if\s+([\s\S]*?)>([\s\S]*?)<\/#if>/gi

/** Portrait phone preview. Landscape copy is the other branch of the same instruction. */
const PREVIEW_ORIENTATION = 'p'

/**
 * Show the portrait or landscape branch of an orientation conditional and drop the tags.
 * The wording inside each branch is left as written, so every language uses the same rule.
 */
export function resolveInstructionOrientation(
  text: string,
  orientation = PREVIEW_ORIENTATION,
): string {
  return text.replace(ORIENTATION_IF, (full, condition: string, body: string) => {
    const expected = orientationValue(condition)
    if (!expected) return full
    const elseAt = body.search(/<#else>/i)
    const whenMatch = elseAt === -1 ? body : body.slice(0, elseAt)
    const whenOther = elseAt === -1 ? '' : body.slice(elseAt + '<#else>'.length)
    return expected === orientation.trim().toLowerCase() ? whenMatch : whenOther
  })
}

function orientationValue(condition: string): string | null {
  const match = condition.match(/\$ctx\.orientation\s*==\s*(.+)\s*$/i)
  if (!match?.[1]) return null
  const value = match[1].trim().replace(/^["']+|["']+$/g, '').trim().toLowerCase()
  return value || null
}

export function parseInstructionBlocks(text: string): InstructionBlock[] {
  const lines = resolveInstructionOrientation(text).replace(/\r\n/g, '\n').split('\n')
  const blocks: InstructionBlock[] = []
  let paragraphLines: string[] = []
  let listItems: string[] = []

  function flushParagraph(): void {
    const joined = paragraphLines.join('\n').trim()
    paragraphLines = []
    if (joined) blocks.push({ type: 'paragraph', text: joined })
  }

  function flushList(): void {
    if (listItems.length === 0) return
    blocks.push({ type: 'list', items: listItems })
    listItems = []
  }

  for (const line of lines) {
    if (BULLET_PREFIX.test(line)) {
      flushParagraph()
      listItems.push(line.replace(BULLET_PREFIX, '').trimEnd())
      continue
    }
    flushList()
    paragraphLines.push(line)
  }

  flushList()
  flushParagraph()
  return blocks
}
