/** UTF-16 budgets retain whole Unicode scalars at both ends of a window. */
export function unicodeSafeSlice(text: string, start = 0, end = text.length): string {
  const low = (value: number) => value >= 0xdc00 && value <= 0xdfff
  const high = (value: number) => value >= 0xd800 && value <= 0xdbff
  const first = Math.max(0, Math.min(text.length, Math.floor(start)))
  const last = Math.max(first, Math.min(text.length, Math.floor(end)))
  const safeStart = low(text.charCodeAt(first)) && high(text.charCodeAt(first - 1)) ? first + 1 : first
  const safeEnd = high(text.charCodeAt(last - 1)) && low(text.charCodeAt(last)) ? last - 1 : last
  return text.slice(safeStart, Math.max(safeStart, safeEnd))
}
