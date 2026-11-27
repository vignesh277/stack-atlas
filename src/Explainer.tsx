import React from "react";

// Minimal, safe markdown renderer for long-form lesson explanations.
// Supported: ## / ### headings, paragraphs, - and 1. lists, > callouts,
// ``` code fences, | pipe | tables |, **bold**, *italic* and `code`.

type Block =
  | { kind: "h"; level: 2 | 3; text: string }
  | { kind: "p"; text: string }
  | { kind: "ul" | "ol"; items: string[] }
  | { kind: "quote"; text: string }
  | { kind: "code"; text: string }
  | { kind: "table"; head: string[]; rows: string[][] };

export function slugify(text: string) {
  return text
    .toLowerCase()
    .replace(/[`*]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function parse(source: string): Block[] {
  const lines = source.replace(/\r/g, "").split("\n");
  const blocks: Block[] = [];
  let i = 0;
  const cells = (row: string) =>
    row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
  while (i < lines.length) {
    const line = lines[i];
    const t = line.trim();
    if (!t) {
      i++;
      continue;
    }
    if (t.startsWith("```")) {
      const body: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) body.push(lines[i++]);
      i++;
      blocks.push({ kind: "code", text: body.join("\n") });
      continue;
    }
    const heading = /^(#{2,3})\s+(.*)$/.exec(t);
    if (heading) {
      blocks.push({ kind: "h", level: heading[1].length as 2 | 3, text: heading[2] });
      i++;
      continue;
    }
    if (t.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        const r = lines[i++].trim();
        if (!/^\|[\s:|-]+\|$/.test(r)) rows.push(cells(r));
      }
      blocks.push({ kind: "table", head: rows[0] ?? [], rows: rows.slice(1) });
      continue;
    }
    if (t.startsWith(">")) {
      const body: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">"))
        body.push(lines[i++].trim().replace(/^>\s?/, ""));
      blocks.push({ kind: "quote", text: body.join(" ") });
      continue;
    }
    const bullet = /^[-*]\s+/, numbered = /^\d+[.)]\s+/;
    if (bullet.test(t) || numbered.test(t)) {
      const ordered = numbered.test(t);
      const marker = ordered ? numbered : bullet;
      const items: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (marker.test(cur)) items.push(cur.replace(marker, ""));
        else if (cur && !bullet.test(cur) && !numbered.test(cur) && /^\s{2,}/.test(lines[i]))
          items[items.length - 1] += " " + cur;
        else break;
        i++;
      }
      blocks.push({ kind: ordered ? "ol" : "ul", items });
      continue;
    }
    const para: string[] = [];
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (!cur || /^(#{2,3}\s|```|\||>|[-*]\s|\d+[.)]\s)/.test(cur)) break;
      para.push(cur);
      i++;
    }
    blocks.push({ kind: "p", text: para.join(" ") });
  }
  return blocks;
}

function inline(text: string, key = "i"): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g;
  let last = 0,
    m: RegExpExecArray | null,
    n = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    const k = key + "-" + n++;
    if (tok.startsWith("`")) out.push(<code key={k}>{tok.slice(1, -1)}</code>);
    else if (tok.startsWith("**")) out.push(<strong key={k}>{inline(tok.slice(2, -2), k)}</strong>);
    else out.push(<em key={k}>{inline(tok.slice(1, -1), k)}</em>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export function outline(source: string) {
  return parse(source)
    .filter((b): b is Extract<Block, { kind: "h" }> => b.kind === "h" && b.level === 2)
    .map((b) => ({ id: "x-" + slugify(b.text), text: b.text.replace(/[`*]/g, "") }));
}

export function readingMinutes(source: string) {
  return Math.max(1, Math.round(source.split(/\s+/).filter(Boolean).length / 220));
}

export function Explainer({ source }: { source: string }) {
  const blocks = parse(source);
  return (
    <div className="explainer">
      {blocks.map((b, i) => {
        const k = "b" + i;
        switch (b.kind) {
          case "h":
            return b.level === 2 ? (
              <h3 key={k} id={"x-" + slugify(b.text)}>{inline(b.text, k)}</h3>
            ) : (
              <h4 key={k}>{inline(b.text, k)}</h4>
            );
          case "p":
            return <p key={k}>{inline(b.text, k)}</p>;
          case "ul":
            return (
              <ul key={k}>
                {b.items.map((it, j) => <li key={j}>{inline(it, k + j)}</li>)}
              </ul>
            );
          case "ol":
            return (
              <ol key={k}>
                {b.items.map((it, j) => <li key={j}>{inline(it, k + j)}</li>)}
              </ol>
            );
          case "quote":
            return (
              <aside key={k} className="explainerNote">
                {inline(b.text, k)}
              </aside>
            );
          case "code":
            return <pre key={k} className="explainerCode">{b.text}</pre>;
          case "table":
            return (
              <div key={k} className="explainerTable">
                <table>
                  <thead>
                    <tr>{b.head.map((h, j) => <th key={j}>{inline(h, k + "h" + j)}</th>)}</tr>
                  </thead>
                  <tbody>
                    {b.rows.map((r, j) => (
                      <tr key={j}>
                        {r.map((c, x) => <td key={x}>{inline(c, k + j + "c" + x)}</td>)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}
