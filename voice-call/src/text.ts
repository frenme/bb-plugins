const MAX_SPOKEN_CHARS = 1500;
const MAX_CHUNK_CHARS = 220;

// Drop what a voice should not read: code, links, markup.
export function toSpeech(markdown: string): string {
  const text = markdown
    .replace(/```[\s\S]*?```/g, ". ")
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

// Sentences grouped into short chunks, so the first one is ready quickly.
export function splitForSpeech(text: string): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const sentence of text.split(/(?<=[.!?…])\s+/)) {
    if (current && current.length + sentence.length + 1 > MAX_CHUNK_CHARS) {
      chunks.push(current);
      current = "";
    }
    current = current ? `${current} ${sentence}` : sentence;
  }
  if (current) chunks.push(current);
  return chunks;
}
