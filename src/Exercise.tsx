import React, { useEffect, useRef, useState } from "react";
import { exercises, withChecks } from "./exercises";
import "./exercise.css";

type CodeEditor = {
  getValue(): string;
  setValue?(value: string): void;
  onDidChangeModelContent(listener: () => void): { dispose(): void };
  dispose(): void;
};
type Monaco = {
  editor: {
    create(el: HTMLElement, options: Record<string, unknown>): CodeEditor;
  };
};
type Loader = ((
  names: string[],
  success: () => void,
  fail: (reason: unknown) => void,
) => void) & { config(options: unknown): void };
const page = window as unknown as {
  monaco?: Monaco;
  require?: Loader;
  stackAtlasPythonWorker?: string;
};
const localAsset = (name: string) => new URL(name, document.baseURI).href;
let editorReady: Promise<Monaco | undefined> | undefined;
function loadEditor() {
  return (editorReady ??= (async () => {
    if (location.protocol === "file:") return;
    const config = await (
      await fetch(localAsset("runtime/editor-config.json"))
    ).json();
    if (!config.monaco) return;
    if (page.monaco) return page.monaco;
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement("script");
      script.src = localAsset("editor/vs/loader.js");
      script.onload = () => resolve();
      script.onerror = reject;
      document.head.append(script);
    });
    const loader = page.require;
    if (!loader) throw new Error("Editor loader unavailable");
    loader.config({ paths: { vs: localAsset("editor/vs") } });
    await new Promise<void>((resolve, reject) =>
      loader(["vs/editor/editor.main"], resolve, reject),
    );
    return page.monaco;
  })().catch(() => undefined));
}

function highlighted(source: string) {
  return source
    .split(
      /(#[^\n]*|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\b(?:and|as|def|else|for|from|if|import|in|is|None|not|or|pass|return|True|False|while)\b|\b\d[\d_.]*\b)/g,
    )
    .map((part, i) => {
      if (i % 2 === 0) return part;
      const style = part.startsWith("#")
        ? "comment"
        : /^['"]/.test(part)
          ? "string"
          : /^\d/.test(part)
            ? "number"
            : "keyword";
      return (
        <span key={i} className={"py-" + style}>
          {part}
        </span>
      );
    });
}

type Props = {
  index: number;
  task?: (typeof exercises)[number];
  slug?: string;
};
function PythonLab({ index, task, slug }: Props) {
  const exercise = task ?? exercises[index];
  const key = "system-design:python:v1:" + (task ? (slug ?? index) : index);
  const fileName = (slug ?? "catalog-lesson-" + (index + 1)) + ".py";
  const [source, setSource] = useState(() => {
    try {
      return localStorage.getItem(key) ?? exercise.starter;
    } catch {
      return exercise.starter;
    }
  });
  const [status, setStatus] = useState("Ready");
  const [busy, setBusy] = useState(false);
  const [output, setOutput] = useState("");
  const [rich, setRich] = useState(false);
  const [copiedSolution, setCopiedSolution] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const plain = useRef<HTMLPreElement>(null);
  const editorRef = useRef<CodeEditor | undefined>(undefined);
  const latest = useRef(source);
  const runtime = useRef<Worker | null>(null);
  const workerUrl = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const copyTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  latest.current = source;

  useEffect(() => {
    try {
      localStorage.setItem(key, source);
    } catch {
      /* Editing still works without persistent storage. */
    }
  }, [key, source]);

  useEffect(() => {
    let disposed = false;
    let editor: CodeEditor | undefined;
    let listener: { dispose(): void } | undefined;
    loadEditor().then((monaco) => {
      if (!monaco || disposed || !host.current) return;
      editor = monaco.editor.create(host.current, {
        value: latest.current,
        language: "python",
        theme: "vs-dark",
        ariaLabel: "Python exercise source",
        automaticLayout: true,
        fontSize: 14,
        tabSize: 4,
        minimap: { enabled: false },
        scrollBeyondLastLine: false,
        wordWrap: "on",
        tabFocusMode: true,
        accessibilitySupport: "auto",
      });
      editorRef.current = editor;
      listener = editor.onDidChangeModelContent(() =>
        setSource(editor!.getValue()),
      );
      setRich(true);
    });
    return () => {
      disposed = true;
      editorRef.current = undefined;
      listener?.dispose();
      editor?.dispose();
      runtime.current?.terminate();
      if (workerUrl.current) URL.revokeObjectURL(workerUrl.current);
      clearTimeout(timer.current);
      clearTimeout(copyTimer.current);
    };
  }, []);

  function finish(label: string, report: string) {
    clearTimeout(timer.current);
    runtime.current?.terminate();
    runtime.current = null;
    setBusy(false);
    setStatus(label);
    setOutput(report);
  }

  function run() {
    setOutput("");
    setStatus("Loading Python…");
    setBusy(true);
    try {
      if (page.stackAtlasPythonWorker && !workerUrl.current) {
        workerUrl.current = URL.createObjectURL(
          new Blob([page.stackAtlasPythonWorker], { type: "text/javascript" }),
        );
      }
      const worker = new Worker(
        workerUrl.current ?? localAsset("runtime/exercise-worker.mjs"),
        { type: "module" },
      );
      runtime.current = worker;
      timer.current = setTimeout(
        () =>
          finish(
            "Runtime timed out",
            "The browser could not load Python in time. Try again or download the exercise.",
          ),
        60000,
      );
      worker.onmessage = ({ data }) => {
        if (data.state === "running") {
          setStatus("Running checks…");
          clearTimeout(timer.current);
          timer.current = setTimeout(
            () =>
              finish(
                "Stopped",
                "Execution exceeded 10 seconds. Check loops and try again.",
              ),
            10000,
          );
        } else {
          const label =
            data.state === "error"
              ? "Runtime error"
              : data.code === 0
                ? "Checks passed"
                : "Review output";
          finish(label, data.output || "The program exited without output.");
        }
      };
      worker.onerror = () =>
        finish(
          "Runtime unavailable",
          "Serve the course locally with npm run dev. You can also download and run this exercise with Python 3.",
        );
      worker.postMessage({ source: withChecks(source, exercise) });
    } catch (error) {
      finish("Runtime unavailable", String(error));
    }
  }

  function download() {
    const blob = new Blob([withChecks(source, exercise)], {
      type: "text/x-python",
    });
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = fileName;
    link.click();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
  }

  function resetStarter() {
    if (busy) finish("Reset to starter", "");
    else {
      setStatus("Reset to starter");
      setOutput("");
    }
    setSource(exercise.starter);
    if (editorRef.current && editorRef.current.getValue() !== exercise.starter) {
      editorRef.current.setValue?.(exercise.starter);
    }
  }

  function copySolution() {
    navigator.clipboard?.writeText(exercise.solution).then(() => {
      setCopiedSolution(true);
      clearTimeout(copyTimer.current);
      copyTimer.current = setTimeout(() => setCopiedSolution(false), 1800);
    }).catch(() => {});
  }

  return (
    <div className="python-lab">
      <h3>{exercise.title}</h3>
      <p>{exercise.prompt}</p>
      <p className="py-example">
        <strong>Example</strong> <code>{exercise.checks[0][0]}</code> →{" "}
        <code>{exercise.checks[0][1]}</code>
      </p>
      <div className="py-frame">
        <div className="py-caption">
          <span>{fileName}</span>
          <span>Python 3.14</span>
        </div>
        <div
          className="py-host"
          ref={host}
          style={{ height: rich ? 200 : 0 }}
        />
        {!rich && (
          <div className="py-plain">
            <pre aria-hidden="true" ref={plain}>
              {highlighted(source)}
              {"\n"}
            </pre>
            <textarea
              aria-label="Python exercise source"
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              value={source}
              onChange={(event) => setSource(event.target.value)}
              onScroll={(event) => {
                if (plain.current) {
                  plain.current.scrollTop = event.currentTarget.scrollTop;
                  plain.current.scrollLeft = event.currentTarget.scrollLeft;
                }
              }}
            />
          </div>
        )}
        <div className="py-toolbar">
          <button
            type="button"
            onClick={busy ? () => finish("Stopped", "Run cancelled.") : run}
          >
            {busy ? "Stop run" : "▶ Run checks"}
          </button>
          <button type="button" onClick={resetStarter}>
            Reset starter
          </button>
          <button type="button" onClick={download}>
            Download .py
          </button>
          <span role="status">{status}</span>
        </div>
      </div>
      {output && (
        <pre className="py-output" tabIndex={0}>
          {output}
        </pre>
      )}
      <details>
        <summary>Hint</summary>
        <p>{exercise.hint}</p>
      </details>
      <details>
        <summary>Worked implementation</summary>
        <div className="py-worked-wrap">
          <div className="py-worked-head">
            <span>Reference solution</span>
            <button type="button" className="py-copy" onClick={copySolution}>
              {copiedSolution ? "Copied" : "Copy solution"}
            </button>
          </div>
          <pre className="py-worked">{highlighted(exercise.solution)}</pre>
        </div>
      </details>
    </div>
  );
}
export default function Exercise(props: Props) {
  return <PythonLab key={props.slug ?? props.index} {...props} />;
}
