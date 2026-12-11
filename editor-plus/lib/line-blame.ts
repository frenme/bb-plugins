import type * as MonacoNs from "monaco-editor";

type Editor = MonacoNs.editor.IStandaloneCodeEditor;

export type BlameInfo = {
  author: string;
  timeSec: number;
  summary: string;
  committed: boolean;
};

const DEBOUNCE_MS = 150;

const UNITS: ReadonlyArray<[Intl.RelativeTimeFormatUnit, number]> = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
];

let nextEditorId = 0;

export function blameText(info: BlameInfo, nowMs = Date.now()): string {
  if (!info.committed) return "You, uncommitted changes";
  const ageSec = Math.max(0, nowMs / 1000 - info.timeSec);
  const unit = UNITS.find(([, size]) => ageSec >= size);
  const when =
    unit === undefined
      ? "just now"
      : new Intl.RelativeTimeFormat("en", { numeric: "auto" }).format(
          -Math.floor(ageSec / unit[1]),
          unit[0],
        );
  return `${info.author}, ${when} • ${info.summary}`;
}

function cssString(text: string): string {
  return `"${text.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/[\r\n]+/g, " ")}"`;
}

// Shows the last git author of the cursor line after its text, like GitLens.
// The text is a CSS ::after, so it never shifts columns or catches clicks.
export function attachLineBlame(
  editor: Editor,
  fetchBlame: (line: number) => Promise<BlameInfo | null>,
): () => void {
  const className = `editor-plus-blame-${nextEditorId++}`;
  const style = document.createElement("style");
  document.head.append(style);
  const decorations = editor.createDecorationsCollection();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request = 0;
  let shownLine: number | null = null;

  const clear = () => {
    shownLine = null;
    decorations.clear();
  };

  const show = (line: number, text: string) => {
    const model = editor.getModel();
    if (model === null || line > model.getLineCount()) return clear();
    style.textContent = `.${className}::after{content:${cssString(text)};margin-left:3em;opacity:.45;pointer-events:none;white-space:pre}`;
    const column = model.getLineMaxColumn(line);
    shownLine = line;
    decorations.set([
      {
        range: {
          startLineNumber: line,
          startColumn: column,
          endLineNumber: line,
          endColumn: column,
        },
        options: { showIfCollapsed: true, afterContentClassName: className },
      },
    ]);
  };

  const update = (line: number) => {
    const id = ++request;
    fetchBlame(line)
      .then((info) => {
        if (id !== request) return;
        if (info === null) return clear();
        show(line, blameText(info));
      })
      .catch(() => {
        if (id === request) clear();
      });
  };

  const schedule = () => {
    const line = editor.getPosition()?.lineNumber;
    clearTimeout(timer);
    if (line === undefined) return clear();
    if (line === shownLine) return;
    clear();
    timer = setTimeout(() => update(line), DEBOUNCE_MS);
  };

  const cursor = editor.onDidChangeCursorPosition(schedule);
  // Edits move lines, so blame the cursor line again.
  const content = editor.onDidChangeModelContent(() => {
    shownLine = null;
    schedule();
  });
  schedule();
  return () => {
    request++;
    clearTimeout(timer);
    cursor.dispose();
    content.dispose();
    decorations.clear();
    style.remove();
  };
}
