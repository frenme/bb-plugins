const MAX_SPOKEN_CHARS = 1500;
const MAX_CHUNK_CHARS = 220;

// A list item read as its own sentence: "- Fix it" becomes "Fix it."
const LIST_ITEM = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+(.+)$/gm;
const asSentence = (_line: string, item: string) => (/[.!?:;…]$/.test(item.trim()) ? item : `${item.trim()}.`);

// What a voice should read: no code, links or markup.
export function toSpeech(markdown: string): string {
  const text = markdown
    .replace(/```[\s\S]*?```/g, ". ")
    .replace(LIST_ITEM, asSentence)
    .replace(/`([^`]*)`/g, "$1")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    .replace(/^#{1,6}\s*/gm, "")
    .replace(/[*_>|~]/g, "")
    .replace(/\s+/g, " ")
    .replace(/^[-\s.]+/, "")
    .trim();
  return text.length > MAX_SPOKEN_CHARS ? `${text.slice(0, MAX_SPOKEN_CHARS)}…` : text;
}

// Sentences grouped into short chunks, so the first is ready quickly.
export function splitForSpeech(text: string): string[] {
  const chunks: string[] = [];
  let current = "";
  // A chunk is passed to the speech engine as an argument, so it must not start with a dash.
  for (const sentence of text.split(/(?<=[.!?…])\s+/).map((part) => part.replace(/^[-–—\s]+/, "")).filter(Boolean)) {
    if (current && current.length + sentence.length + 1 > MAX_CHUNK_CHARS) {
      chunks.push(current);
      current = "";
    }
    current = current ? `${current} ${sentence}` : sentence;
  }
  if (current) chunks.push(current);
  return chunks;
}
