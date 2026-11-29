const MAX_QUICK_TASKS = 100
/** One task per non-empty line; list markers from Notion, Docs or chats are dropped. */
export function parseTaskLines(text:string):string[] {
  return text.split(/\r?\n/).map(line=>line.replace(/^\s*(?:[-*•–—]|\d+[.)]|\[[ xXхХ]?\])\s*/,'').trim().slice(0,255)).filter(Boolean).slice(0,MAX_QUICK_TASKS)
}
