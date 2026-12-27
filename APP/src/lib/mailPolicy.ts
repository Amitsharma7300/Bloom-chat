export const MAIL_WORD_LIMIT = 200;
export function mailWords(subject: string, body: string) {
  return `${subject} ${body}`.trim().split(/\s+/u).filter(Boolean).length;
}
