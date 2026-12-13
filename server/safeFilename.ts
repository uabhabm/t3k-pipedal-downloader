/**
 * Same encoding PiPedal uses for TONE3000 folder and file names (vite/src/pipedal/SafeFilename.tsx),
 * so tones downloaded here land in the same folders PiPedal's own downloader would use,
 * and PiPedal's file browser decodes them for display.
 */
const WINDOWS_RESERVED = process.platform === 'win32' ? new Set(['<', '>', '"', '|', '?', '*']) : new Set<string>();

export function safeFilenameEncode(filename: string): string {
  let result = '';
  const bytes = (codePoint: number): number[] => Array.from(Buffer.from(String.fromCodePoint(codePoint), 'utf8'));

  for (const ch of filename) {
    const codePoint = ch.codePointAt(0)!;
    if (codePoint < 0x20 || ch === '/' || ch === '\\' || ch === ':' || WINDOWS_RESERVED.has(ch)) {
      result += '%' + codePoint.toString(16).padStart(2, '0');
    } else if (codePoint <= 0x7f) {
      result += ch;
    } else {
      for (const b of bytes(codePoint)) {
        result += '%' + b.toString(16).padStart(2, '0');
      }
    }
  }
  if (result.trim() === '' || result === '.' || result === '..') {
    result = result.replaceAll('.', '%2e').trim() || 'untitled';
  }
  return result;
}
