/**
 * Defensive limits for the public contract. They prevent an accidentally large
 * MCP invocation from multiplying text across perspectives and exhausting memory
 * before the tokenizer applies its token truncation.
 */
export const MAX_QUESTION_CHARS = 16_000;
export const MAX_CODE_CHARS = 100_000;
export const MAX_LABEL_CHARS = 256;
export const MAX_DOCUMENT_ID_CHARS = 512;
export const MAX_NOTES_CHARS = 4_000;
export const MAX_VERSION_ITEMS = 16;

export function assertInputLength(value: unknown, label: string, maxChars: number): void {
  if (value === undefined || value === null) return;
  const length = String(value).length;
  if (length > maxChars) {
    throw new Error(`${label} exceeds the maximum allowed ${maxChars} characters (received: ${length}).`);
  }
}
