import { useEffect, useState } from "react";
import type { OnMount } from "@monaco-editor/react";

type CodeEditor = Parameters<OnMount>[0];

interface Match { line: number; column: number; length: number; text: string }

const LIMIT = 1000;

function buildRegex(query: string, caseSensitive: boolean, word: boolean, regex: boolean): RegExp {
  let source = regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (word) source = "\\b(?:" + source + ")\\b";
  return new RegExp(source, caseSensitive ? "gm" : "gim");
}

function findMatches(text: string, pattern: RegExp): Match[] {
  const matches: Match[] = [];
  const lines = text.split("\n");
  for (let index = 0; index < lines.length && matches.length < LIMIT; index++) {
    const line = lines[index]!;
    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while (matches.length < LIMIT && (match = pattern.exec(line)) !== null) {
      if (match[0] === "") { pattern.lastIndex++; continue; }
      matches.push({ line: index + 1, column: match.index + 1, length: match[0].length, text: line });
    }
  }
  return matches;
}

export function SearchReplace({ editor, onClose }: { editor: CodeEditor | null; onClose(): void }) {
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [word, setWord] = useState(false);
  const [regex, setRegex] = useState(false);
  const [result, setResult] = useState<{ matches: Match[]; summary: string }>({ matches: [], summary: "Ketik kata yang dicari." });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const sub = editor?.onDidChangeModelContent(() => setRevision(n => n + 1));
    return () => sub?.dispose();
  }, [editor]);

  useEffect(() => {
    const timer = setTimeout(() => {
      if (!query) return setResult({ matches: [], summary: "Ketik kata yang dicari." });
      try {
        const matches = findMatches(editor?.getValue() ?? "", buildRegex(query, caseSensitive, word, regex));
        const summary = matches.length ? `${matches.length} hasil${matches.length === LIMIT ? " (dipotong di 1000)" : ""}` : "Tidak ada hasil.";
        setResult({ matches, summary });
      } catch (err) {
        setResult({ matches: [], summary: "Pola tidak valid: " + (err instanceof Error ? err.message : String(err)) });
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, caseSensitive, word, regex, revision, editor]);

  const replaceAll = () => {
    const model = editor?.getModel();
    if (!editor || !model || !result.matches.length) return;
    if (!window.confirm(`Ganti semua hasil dengan "${replacement}"?`)) return;
    const pattern = buildRegex(query, caseSensitive, word, regex);
    const text = model.getValue();
    const next = regex ? text.replace(pattern, replacement) : text.replace(pattern, () => replacement);
    editor.pushUndoStop();
    editor.executeEdits("replace-all", [{ range: model.getFullModelRange(), text: next }]);
    editor.pushUndoStop();
  };

  const reveal = (match: Match) => {
    onClose();
    const range = { startLineNumber: match.line, startColumn: match.column, endLineNumber: match.line, endColumn: match.column + match.length };
    editor?.setSelection(range);
    editor?.revealRangeInCenter(range);
    editor?.focus();
  };

  const toggle = (label: string, title: string, on: boolean, set: (next: boolean) => void) => (
    <button type="button" title={title} className={"jf-btn " + (on ? "jf-btn--primary" : "jf-btn--ghost")} onClick={() => set(!on)}>{label}</button>
  );

  return (
    <div className="jf-search">
      <div className="jf-bar">
        <span className="jf-bar__grow">Cari &amp; Ganti</span>
        <button type="button" className="jf-btn jf-btn--ghost" aria-label="Tutup" onClick={onClose}>✕</button>
      </div>
      <div className="jf-bar">
        <input className="jf-input jf-bar__grow" autoFocus placeholder="Cari…" value={query} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={e => setQuery(e.target.value)} />
        {toggle("Aa", "Besar/kecil huruf", caseSensitive, setCaseSensitive)}
        {toggle("Kata", "Kata utuh", word, setWord)}
        {toggle(".*", "Regex", regex, setRegex)}
      </div>
      <div className="jf-bar">
        <input className="jf-input jf-bar__grow" placeholder="Ganti dengan…" value={replacement} autoCapitalize="off" autoCorrect="off" spellCheck={false} onChange={e => setReplacement(e.target.value)} />
        <button type="button" className="jf-btn jf-btn--primary" disabled={!result.matches.length} onClick={replaceAll}>Ganti Semua</button>
      </div>
      <div className="jf-panel__hint">{result.summary}</div>
      <div className="jf-search__results">
        {result.matches.slice(0, 200).map(match => {
          const start = match.column - 1;
          const end = start + match.length;
          return (
            <button type="button" className="jf-search__row" key={`${match.line}:${match.column}`} onClick={() => reveal(match)}>
              <small>{match.line}</small>
              <span>{match.text.slice(Math.max(0, start - 40), start).trimStart()}<mark>{match.text.slice(start, end)}</mark>{match.text.slice(end, end + 120)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
