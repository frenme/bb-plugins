// A transcript started during a pause, kept only if no more speech followed it.
export class EarlyTranscript {
  private pending: { speech: number; text: Promise<string> } | null = null;

  start(speech: number, transcribe: () => Promise<string>): void {
    const text = transcribe();
    // A later fresh transcription replaces this one, so its failure needs no handler.
    text.catch(() => undefined);
    this.pending = { speech, text };
  }

  // The early transcript when it already covers all `speech` frames of the utterance.
  take(speech: number): Promise<string> | null {
    const pending = this.pending;
    this.pending = null;
    return pending && pending.speech === speech ? pending.text : null;
  }

  clear(): void {
    this.pending = null;
  }
}
