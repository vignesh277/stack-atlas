# Stack Atlas deep-dive writing guide

Each lesson gets one markdown file `src/course/deepDives/<slug>.md`. It is rendered in a
new lesson section titled **"Explained step by step"**, placed right after the lesson's
short overview and *before* the interactive diagrams. Its job: turn a 200-word expert
summary into a real lesson that a beginner can follow and an experienced engineer still
learns from.

## Audience and voice
- **Beginner-first, expert-deep.** Define every term the first time it appears, in plain
  words. Then go deep: real numbers, real systems, edge cases.
- Second person ("you"), confident, concrete. Short paragraphs (2–5 sentences).
- Keep the course's running scenario: a **product catalog / online shop** (product pages,
  prices, `GET /products/42`, checkout). Reuse the lesson's own numbers where they exist.
- Refer to the interactive parts where useful: "the explorer below", "the simulation
  further down", "the Python exercise at the end".
- **Original writing only.** Do not copy or closely paraphrase text from any book or
  website. Do not quote books. Never write the phrases "Book references", "Reading shelf"
  or "Chapter coverage".
- Technically precise. If you simplify, say so. Prefer "typically" over false absolutes.

## Length
**1,300–1,900 words.** Not shorter. Depth matters more than breadth.

## Required structure (use exactly these `##` headings, in this order)

```
## The problem in plain words
## Key terms
## How it works, step by step
## Worked example
## How real systems do it
## Edge cases and misconceptions
## Explaining it in an interview
```

Section guidance:
1. **The problem in plain words** — an everyday analogy plus the concrete shop situation
   that forces this design. Why would a team care? What breaks without it?
2. **Key terms** — a bullet list, 4–8 items, format: `- **Term** — one or two sentence
   plain definition.`
3. **How it works, step by step** — the core mechanism as a numbered list and/or `###`
   sub-sections. Explain *why* each rule exists, not only what it is. This is the longest
   section.
4. **Worked example** — real numbers, computed step by step (latency budgets, capacity,
   hit rates, quorum sizes, etc.). A small pipe table is welcome. Show the arithmetic.
5. **How real systems do it** — 3–5 concrete products (e.g. PostgreSQL, MySQL, Redis,
   NGINX, HAProxy, AWS ALB, Kafka, etcd, Cassandra, DynamoDB, CloudFront) and the
   specific knobs/behaviors that matter. Be accurate; omit anything you're unsure of.
6. **Edge cases and misconceptions** — bullets formatted `- **Misconception:** … **Reality:** …`
   or `- **Edge case:** …`. 4–6 items.
7. **Explaining it in an interview** — one paragraph "2-minute answer", then
   `### Likely follow-up questions` with 3–4 `- **Q:** … **A:** …` bullets.

## Supported markdown (nothing else renders)
- `##` and `###` headings, blank-line separated paragraphs
- `- ` bullets and `1. ` numbered lists (one line per item)
- `> ` a single callout line (use for one key insight per lesson, max 2)
- triple-backtick code fences (short: config, pseudo-code, math)
- simple pipe tables with a header row and `|---|` separator
- inline `**bold**`, `*italic*`, `` `code` ``
- No links, images, HTML, nested lists, or LaTeX.
