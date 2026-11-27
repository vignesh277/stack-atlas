import React, { useEffect, useRef, useState } from "react";
import { lessons, modules, unitFor } from "./course/catalog";
import { Mechanism, ExperimentLab } from "./course/Mechanism";
import { Assessment } from "./course/Assessment";
import { foundationAssessments } from "./course/foundation-assessments";
import { hasInterviewMock, InterviewMock } from "./course/InterviewMock";
import { ProjectDownload } from "./course/ProjectDownload";
import { reliabilityProject } from "./course/reliabilityProject";
import { Icon } from "./Icons";
import { Studio, Disclosure, Formula } from "./Visuals";
import { useSaved, read, put } from "./storage";
import Labs from "./Labs";
import Comparisons, { LessonComparison } from "./Comparisons";
import Exercise from "./Exercise";
import Playground from "./Playground";
import Home from "./Home";
import { fieldNotes } from "./course/fieldNotes";
import { deepDives } from "./course/deepDives";
import { Explainer, outline, readingMinutes } from "./Explainer";
import "./style.css";
const headings = [
  ["overview", "Concept overview"],
  ["purpose", "Why it exists"],
  ["explained", "Explained step by step"],
  ["architecture", "Visual architecture"],
  ["execution", "Step-by-step execution"],
  ["internal", "Internal working"],
  ["lab", "Interactive simulation"],
  ["production", "Production engineering"],
  ["failures", "Failure scenarios"],
  ["tradeoffs", "Architecture trade-offs"],
  ["implementation", "Practical implementation"],
  ["quiz", "Knowledge assessment"],
  ["summary", "Summary"],
];
const drawerWidths = { left: "(max-width: 939px)", right: "(max-width: 1199px)" };
type Drawer = keyof typeof drawerWidths;
const short = [
  "Single-server architecture",
  "Separate app and database",
  "Introduce a load balancer",
  "Horizontal scaling",
  "Stateless app servers",
  "Redis caching",
  "Database replication",
  "Database partitioning",
  "Component failures",
  "Scale to millions",
];
const formulae = [
  String.raw`T_{cold}=T_{DNS}+T_{connect}+T_{request}`,
  String.raw`C_{pool}\approx \lambda T_{query}`,
  String.raw`\rho_i=\lambda_i/\mu_i`,
  String.raw`C_{app}=N\mu`,
  String.raw`P_{same}=1/N`,
  String.raw`E[T]=T_c+(1-h)T_{db}`,
  String.raw`L=t_{apply}-t_{commit}`,
  String.raw`s(k)=\mathrm{owner}(\mathrm{clockwiseSuccessor}(h(k)))`,
  String.raw`A_{attempts}\leq1+R`,
  String.raw`\lambda_{peak}=\frac{U\times r\times f}{86400}`,
];
const equations = [
  "Sum lookup, connection and application times on a cold request.",
  "Mean occupied connections are approximately arrivals per second times seconds per query at steady state.",
  "Instance utilization equals its offered rate divided by its service capacity.",
  "N identical independent instances each offer capacity μ, before shared bottlenecks.",
  "With independent uniform routing, a subsequent request reaches its original instance with probability 1/N.",
  "Every lookup pays cache latency. A fraction 1 − h also pays database latency. Fill cost is excluded.",
  "Replication lag measures time from primary commit to application of that update at the replica.",
  "Use the first ring token at or clockwise after the hash. Wrap to the first token after the end. Both the request trace and the lab start with two shards and four tokens per shard.",
  "Allowing R retries bounds attempts per request. Concurrent retrying clients can still overload a dependency.",
  "U active users making r daily requests produce a mean requests/second. Multiply by peak factor f.",
];
function route() {
  const path = location.hash.slice(1);
  if (!path || path === "/" || path === "/coverage") return "/";
  return path;
}
export default function App() {
  const [path, H] = useState(route),
    [theme, T] = useSaved("theme", "light"),
    [done, C] = useSaved<string[]>("completed", []),
    [marks, B] = useSaved<string[]>("bookmarks", []);
  const [query, Q] = useState(""),
    [drawer, D] = useState<Drawer | "">(""),
    [savedOnly, F] = useState(false),
    [active, A] = useState("overview"),
    [readProgress, setReadProgress] = useState(0),
    [copiedLink, setCopiedLink] = useState(false),
    [isOfflineFile, setIsOfflineFile] = useState(false),
    search = useRef<HTMLInputElement>(null),
    curriculum = useRef<HTMLElement>(null),
    curriculumToggle = useRef<HTMLButtonElement>(null),
    contentsToggle = useRef<HTMLButtonElement>(null),
    contents = useRef<HTMLElement>(null),
    focusSearchOnOpen = useRef(false),
    shareTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const idx = lessons.findIndex((l) => path === "/lesson/" + l.slug),
    home = path === "/",
    play = path === "/playground",
    l = lessons[idx],
    savedLast = read("last-lesson", lessons[0].slug),
    lastValidSlug = lessons.some((item) => item.slug === savedLast)
      ? savedLast
      : lessons[0].slug,
    pct = Math.round(
      (done.filter((s) => lessons.some((l) => l.slug === s)).length /
        lessons.length) *
        100,
    );
  const unit = l && unitFor(l.slug);
  const deepDive = l ? deepDives[l.slug] : undefined;
  const toc = headings.filter(([id]) => id !== "explained" || deepDive);
  const moduleIndex = Math.max(
    0,
    modules.findIndex((m) => m.lessons.some((t) => t.slug === l?.slug)),
  );
  const currentModule = modules[moduleIndex];
  const moduleNo = String(moduleIndex + 1).padStart(2, "0");
  const lessonNo = String(
    currentModule.lessons.findIndex((t) => t.slug === l?.slug) + 1,
  ).padStart(2, "0");
  const related = idx + 1 < lessons.length ? idx + 1 : idx - 1;
  function go(p: string) {
    location.hash = p;
    D("");
    Q("");
    window.scrollTo(0, 0);
  }
  function jump(id: string) {
    D("");
    const section = document.getElementById(id);
    if (drawer && section) {
      requestAnimationFrame(() => {
        section.tabIndex = -1;
        section.focus({ preventScroll: true });
        section.scrollIntoView({ block: "start" });
      });
    } else {
      section?.scrollIntoView({ block: "start" });
    }
    A(id);
  }
  function closeDrawer() {
    D("");
    (drawer === "left" ? curriculumToggle : contentsToggle).current?.focus();
  }
  useEffect(() => {
    const f = () => {
      H(route());
      D("");
      A("overview");
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", theme === "dark" ? "#17241e" : "#faf9f5");
  }, [theme]);
  useEffect(() => {
    setIsOfflineFile(window.location.protocol === "file:");
    return () => clearTimeout(shareTimer.current);
  }, []);
  useEffect(() => {
    if (!l) {
      setReadProgress(0);
      return;
    }
    const updateProgress = () => {
      const max =
        document.documentElement.scrollHeight - window.innerHeight;
      setReadProgress(
        max > 0 ? Math.min(100, Math.max(0, (window.scrollY / max) * 100)) : 0,
      );
    };
    updateProgress();
    window.addEventListener("scroll", updateProgress, { passive: true });
    window.addEventListener("resize", updateProgress);
    return () => {
      window.removeEventListener("scroll", updateProgress);
      window.removeEventListener("resize", updateProgress);
    };
  }, [path, Boolean(l)]);
  useEffect(() => {
    document.title = home
      ? "Stack Atlas · Interactive System Design Course"
      : (l?.title || (play ? "Architecture playground" : "Lesson unavailable")) +
        " · Stack Atlas";
    if (!l) return;
    put("last-lesson", l.slug);
    const sections = Array.from(document.querySelectorAll("#main section[id]"));
    let observer: IntersectionObserver;
    const trackSections = () => {
      observer?.disconnect();
      const top = (document.querySelector(".top")?.clientHeight ?? 0) + 16;
      const bottom = Math.max(0, Math.min(Math.round(innerHeight * 0.56), innerHeight - top - 80));
      const visible = new Set<Element>();
      observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target);
          else visible.delete(entry.target);
        }
        const current = sections.find((section) => visible.has(section));
        if (current) A(current.id);
      }, { rootMargin: `-${top}px 0px -${bottom}px 0px` });
      for (const section of sections) observer.observe(section);
    };
    trackSections();
    window.addEventListener("resize", trackSections);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", trackSections);
    };
  }, [path]);
  useEffect(() => {
    if (!drawer) return;
    const breakpoint = window.matchMedia(drawerWidths[drawer]);
    const sync = () => {
      if (!breakpoint.matches) D("");
    };
    sync();
    breakpoint.addEventListener("change", sync);
    if (breakpoint.matches) {
      if (drawer === "left") {
        (focusSearchOnOpen.current ? search : curriculum).current?.focus({ preventScroll: true });
        focusSearchOnOpen.current = false;
      } else {
        const selected = contents.current?.querySelector<HTMLButtonElement>("nav .active");
        (selected ?? contents.current?.querySelector<HTMLButtonElement>("nav button"))?.focus({ preventScroll: true });
      }
    }
    return () => breakpoint.removeEventListener("change", sync);
  }, [drawer]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape" && drawer) closeDrawer();
      const target = e.target as HTMLElement | null;
      const typing =
        !target ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
        target.isContentEditable ||
        Boolean(target.closest?.(".monaco-editor"));
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "/") {
        e.preventDefault();
        if (window.matchMedia(drawerWidths.left).matches && drawer !== "left") {
          focusSearchOnOpen.current = true;
          D("left");
        } else if (drawer === "right") {
          D("");
          requestAnimationFrame(() => search.current?.focus());
        } else {
          search.current?.focus();
        }
      } else if (e.key === "[" && l && idx > 0) {
        e.preventDefault();
        go("/lesson/" + lessons[idx - 1].slug);
      } else if (e.key === "]" && l && idx < lessons.length - 1) {
        e.preventDefault();
        go("/lesson/" + lessons[idx + 1].slug);
      } else if (e.key === "t") {
        e.preventDefault();
        T(theme === "light" ? "dark" : "light");
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [drawer, idx, l, theme]);
  const nav = lessons
    .map((t, i) => ({ t, i }))
    .filter(
      ({ t }) =>
        (query.trim() ||
          savedOnly ||
          currentModule.lessons.some((v) => v.slug === t.slug)) &&
        (!savedOnly || marks.includes(t.slug)) &&
        (t.title + " " + t.terms.join(" ") + " " + t.overview)
          .toLowerCase()
          .includes(query.toLowerCase()),
    );
  const moduleDoneCount = currentModule.lessons.filter((t) =>
    done.includes(t.slug),
  ).length;
  function shareLesson() {
    navigator.clipboard?.writeText(window.location.href).then(() => {
      setCopiedLink(true);
      clearTimeout(shareTimer.current);
      shareTimer.current = setTimeout(() => setCopiedLink(false), 1800);
    }).catch(() => {});
  }
  const toggleComplete = () =>
    C(
      done.includes(l.slug)
        ? done.filter((s) => s !== l.slug)
        : [...done, l.slug],
    );
  return (
    <>
      <a
        className="skip"
        href="#main"
        tabIndex={drawer ? -1 : undefined}
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        Skip to lesson
      </a>
      <header className="top">
        <div className="topInner">
          <div className="brand select-none">
            <button
              className="mobile icon"
              aria-label={drawer === "left" ? "Close curriculum" : "Open curriculum"}
              aria-controls="curriculum"
              aria-expanded={drawer === "left"}
              ref={curriculumToggle}
              onClick={() => drawer === "left" ? closeDrawer() : D("left")}
            >
              <Icon name="menu" />
            </button>
            <a
              className="brandLink"
              href="#/"
              onClick={() => D("")}
              aria-label="Stack Atlas overview"
            >
              <span className="brandMark">
                <Icon name="stack" size={24} />
              </span>
              <strong>Stack Atlas</strong>
            </a>
          </div>
          <nav className="topNav">
            <button
              className={home ? "chosen" : ""}
              onClick={() => go("/")}
            >
              <Icon name="compass" /> Overview
            </button>
            <button
              className={!home && !play ? "chosen" : ""}
              onClick={() => go("/lesson/" + lastValidSlug)}
            >
              <Icon name="book" /> Course
            </button>
            <button
              className={play ? "chosen" : ""}
              onClick={() => go("/playground")}
            >
              <Icon name="grid" /> Playground
            </button>
          </nav>
          <div className="topTools">
            <span className="local">
              <i /> {isOfflineFile ? "Offline edition" : `${lessons.length} lessons · Interactive`}
            </span>
            <button
              className="icon"
              aria-label="Toggle light and dark theme"
              title={theme === "light" ? "Switch to dark mode" : "Switch to light mode"}
              onClick={() => T(theme === "light" ? "dark" : "light")}
            >
              <Icon name={theme === "light" ? "moon" : "sun"} />
            </button>
            {l && (
              <button
                className="mobile tocButton icon"
                aria-label="Lesson contents"
                aria-controls="lesson-contents"
                aria-expanded={drawer === "right"}
                ref={contentsToggle}
                onClick={() => drawer === "right" ? closeDrawer() : D("right")}
              >
                <Icon name="panel" />
              </button>
            )}
          </div>
        </div>
        {l && (
          <div
            className="readProgress"
            aria-hidden="true"
            style={{ width: `${readProgress}%` }}
          />
        )}
      </header>
      {drawer && (
        <button
          className="scrim"
          aria-label="Close navigation"
          tabIndex={-1}
          onClick={closeDrawer}
        />
      )}
      <div className={"layout " + (play || home ? "wide" : "")}>
        <aside
          id="curriculum"
          aria-label="Course curriculum"
          ref={curriculum}
          tabIndex={-1}
          inert={drawer === "right"}
          className={"left " + (drawer === "left" ? "open" : "")}
        >
          <div className="sideTop">
            <div className="sideCaption">Learning workspace</div>
            <h2>System design</h2>
            <div className="search">
              <Icon name="search" size={16} />
              <input
                ref={search}
                aria-label="Search lessons"
                placeholder="Search lessons"
                value={query}
                onChange={(e) => Q(e.target.value)}
              />
              {query ? (
                <button
                  type="button"
                  className="searchClear"
                  aria-label="Clear search"
                  onClick={() => {
                    Q("");
                    search.current?.focus();
                  }}
                >
                  <Icon name="close" size={13} />
                </button>
              ) : (
                <kbd>/</kbd>
              )}
            </div>
          </div>
          <div className="courseFilter">
            <button
              className={!savedOnly ? "filterOn" : ""}
              onClick={() => F(false)}
            >
              Curriculum
            </button>
            <button
              className={savedOnly ? "filterOn" : ""}
              onClick={() => F(true)}
            >
              <Icon name="save" size={13} /> Saved
            </button>
          </div>
          <div className="moduleInfo">
            <label className="moduleTag" htmlFor="module-select">
              Course module
            </label>
            <select
              id="module-select"
              value={moduleIndex}
              onChange={(e) => {
                F(false);
                go(
                  "/lesson/" + modules[Number(e.target.value)].lessons[0].slug,
                );
              }}
            >
              {modules.map((m, i) => (
                <option key={m.title} value={i}>
                  {String(i + 1).padStart(2, "0")} · {m.title}
                </option>
              ))}
            </select>
            <div className="moduleTitleRow">
              <strong>{currentModule.title}</strong>
              <span className="moduleCount">
                {moduleDoneCount}/{currentModule.lessons.length}
              </span>
            </div>
          </div>
          <nav className="lessonNav">
            {nav.map(({ t, i }) => {
              const ownerIdx = modules.findIndex((m) =>
                m.lessons.some((v) => v.slug === t.slug),
              );
              const ownerPos =
                modules[ownerIdx].lessons.findIndex((v) => v.slug === t.slug) + 1;
              return (
                <a
                  key={t.slug}
                  href={"#/lesson/" + t.slug}
                  aria-current={idx === i ? "page" : undefined}
                  onClick={() => D("")}
                >
                  <span className="navNo">
                    {done.includes(t.slug) ? (
                      <Icon name="check" size={14} />
                    ) : (
                      String(ownerPos).padStart(2, "0")
                    )}
                  </span>
                  <span className="navTitle">{short[i] ?? t.title}</span>
                  {(query.trim() || savedOnly) && (
                    <span className="searchModTag">
                      M{String(ownerIdx + 1).padStart(2, "0")}
                    </span>
                  )}
                </a>
              );
            })}
            {!nav.length && (
              <p>
                {savedOnly
                  ? "No matching bookmarks."
                  : "No lessons match this search."}
              </p>
            )}
          </nav>
          <button
            className={"sidePlay " + (play ? "filterOn" : "")}
            onClick={() => go("/playground")}
          >
            <Icon name="grid" /> Architecture playground{" "}
            <Icon name="chev" size={14} />
          </button>
          <div className="progress">
            <div>
              <span>Course progress</span>
              <b>{pct}%</b>
            </div>
            <progress value={pct} max="100" />
            <small>
              {lessons.filter((t) => done.includes(t.slug)).length} of{" "}
              {lessons.length} lessons complete
            </small>
            <div className="keyHints" aria-hidden="true">
              <span><kbd>/</kbd> search</span>
              <span><kbd>[</kbd><kbd>]</kbd> lesson</span>
              <span><kbd>t</kbd> theme</span>
            </div>
          </div>
        </aside>
        <main id="main" tabIndex={-1} inert={Boolean(drawer)} key={path}>
          {home ? (
            <Home done={done} lastSlug={lastValidSlug} onGo={go} />
          ) : play ? (
            <Playground />
          ) : l ? (
            <>
              <div className="crumb">
                <Icon name="book" size={14} /> Course <span>/</span> Module{" "}
                {moduleNo} <span>/</span> Lesson {lessonNo}
              </div>
              <div className="lessonHeading">
                <span className="kicker">
                  Module {moduleNo} <i /> Lesson {lessonNo} of{" "}
                  {currentModule.lessons.length}
                </span>
                <div className="lessonActions">
                  <button
                    className="shareBtn"
                    aria-label="Copy link to this lesson"
                    title="Copy link to share"
                    onClick={shareLesson}
                  >
                    <Icon name={copiedLink ? "check" : "share"} size={15} />
                    <span>{copiedLink ? "Copied" : "Share"}</span>
                  </button>
                  <button
                    className={
                      "bookmark icon " + (marks.includes(l.slug) ? "marked" : "")
                    }
                    aria-pressed={marks.includes(l.slug)}
                    aria-label="Bookmark lesson"
                    title={marks.includes(l.slug) ? "Remove bookmark" : "Bookmark lesson"}
                    onClick={() =>
                      B(
                        marks.includes(l.slug)
                          ? marks.filter((s) => s !== l.slug)
                          : [...marks, l.slug],
                      )
                    }
                  >
                    <Icon name="save" />
                  </button>
                </div>
              </div>
              <section id="overview">
                <h1>{l.title}</h1>
                <p className="lead">{l.overview}</p>
                {hasInterviewMock(l.slug) && (
                  <button onClick={() => jump("implementation")}>
                    Open the 45-minute mock <Icon name="arrow" size={15} />
                  </button>
                )}
                <Disclosure label="Learning objectives">
                  <ul>
                    {l.objectives.map((v) => (
                      <li key={v}>{v}</li>
                    ))}
                  </ul>
                </Disclosure>
              </section>
              <section id="purpose">
                <Disclosure label="Why it exists">
                  <p>{l.why}</p>
                </Disclosure>
              </section>
              {deepDive && (
                <section id="explained" className="explainedSection">
                  <div className="kicker">
                    <Icon name="book" size={15} /> Lesson · {readingMinutes(deepDive)} min read
                  </div>
                  <h2>Explained step by step</h2>
                  <nav className="explainerOutline" aria-label="Explanation outline">
                    {outline(deepDive).map((o, n) => (
                      <a
                        key={o.id}
                        href={"#" + o.id}
                        onClick={(e) => {
                          e.preventDefault();
                          document.getElementById(o.id)?.scrollIntoView({ block: "start" });
                        }}
                      >
                        <span>{String(n + 1).padStart(2, "0")}</span>
                        {o.text}
                      </a>
                    ))}
                  </nav>
                  <Explainer source={deepDive} />
                  <aside className="explainerNext">
                    <strong>Now see it run.</strong> The explorer below animates this
                    request path. Disable components and replay the trace to test what
                    you just read.
                  </aside>
                </section>
              )}
              {unit ? <Mechanism unit={unit} /> : <Studio index={idx} />}
              {idx === 6 && (
                <a className="readingLink" href="#/lesson/replication-log">
                  Follow the write from primary commit to replica visibility →
                </a>
              )}
              <section id="internal">
                <h2>Internal working</h2>
                <p>{l.internal}</p>
                {!unit && (
                  <div className="equation">
                    <Formula tex={formulae[idx]} />
                    <p>{equations[idx]}</p>
                  </div>
                )}
              </section>
              <section id="lab">
                <div className="kicker">
                  <Icon name="route" size={15} /> Experiment
                </div>
                <h2>Interactive simulation</h2>
                {unit ? <ExperimentLab unit={unit} /> : <Labs index={idx} />}
              </section>
              <section id="production">
                <h2>Production engineering</h2>
                <p>{l.production}</p>
                {unit?.supplement && (
                  <a className="readingLink" href={unit.supplement[1]}>
                    {unit.supplement[0]}
                  </a>
                )}
              </section>
              <section id="failures">
                <h2>Failure scenarios</h2>
                <p>{l.failure}</p>
                {fieldNotes[l.slug] && (
                  <aside className="fieldNote" aria-label="Production field note">
                    <div className="fieldNoteHead">
                      <Icon name="bolt" size={14} />
                      <span>Field note · Incident anatomy</span>
                    </div>
                    <h3>{fieldNotes[l.slug].title}</h3>
                    <p className="fieldNoteContext">{fieldNotes[l.slug].context}</p>
                    <dl className="fieldNoteGrid">
                      <div>
                        <dt>Symptom</dt>
                        <dd>{fieldNotes[l.slug].symptom}</dd>
                      </div>
                      <div>
                        <dt>Root cause</dt>
                        <dd>{fieldNotes[l.slug].cause}</dd>
                      </div>
                      <div>
                        <dt>Production fix</dt>
                        <dd>{fieldNotes[l.slug].mitigation}</dd>
                      </div>
                      <div>
                        <dt>Early signal</dt>
                        <dd>{fieldNotes[l.slug].signal}</dd>
                      </div>
                    </dl>
                  </aside>
                )}
                <button onClick={() => jump("architecture")}>
                  {unit
                    ? "Compare execution scenarios"
                    : "Inject a failure in the explorer"}{" "}
                  <Icon name="arrow" size={15} />
                </button>
              </section>
              <section id="tradeoffs">
                <h2>Architecture trade-offs</h2>
                <p>{l.tradeoff}</p>
                {unit ? (
                  <Disclosure label={"Compare normal execution with: " + unit.mechanism.variation}>
                    <LessonComparison unit={unit} />
                  </Disclosure>
                ) : (
                  <Disclosure label="Open visual comparison">
                    <Comparisons index={idx} />
                  </Disclosure>
                )}
              </section>
              <section id="implementation">
                <h2>Practical implementation</h2>
                <InterviewMock slug={l.slug} />
                {l.slug === reliabilityProject.slug && <ProjectDownload />}
                <Exercise index={idx} task={unit?.exercise} slug={l.slug} />
              </section>
              <section id="quiz">
                <h2>Knowledge assessment</h2>
                <Quiz index={idx} />
                <Assessment
                  slug={l.slug}
                  e={unit?.experiment ?? foundationAssessments[idx]}
                />
              </section>
              <section id="summary">
                <h2>Summary</h2>
                <p>{l.summary}</p>
                <div className="controls">
                  <button
                    className={done.includes(l.slug) ? "" : "primary"}
                    aria-pressed={done.includes(l.slug)}
                    onClick={toggleComplete}
                  >
                    <Icon name="check" />
                    {done.includes(l.slug)
                      ? "Completed"
                      : "Mark lesson complete"}
                  </button>
                  {done.includes(l.slug) && idx < lessons.length - 1 && (
                    <button
                      className="primary"
                      onClick={() => go("/lesson/" + lessons[idx + 1].slug)}
                    >
                      Next: {short[idx + 1] ?? lessons[idx + 1].title}
                      <Icon name="arrow" size={15} />
                    </button>
                  )}
                  {idx === 9 && (
                    <button onClick={() => go("/playground")}>
                      Open final design exercise <Icon name="arrow" />
                    </button>
                  )}
                </div>
                <div className="paging">
                  {idx > 0 ? (
                    <a className="pagingPrev" href={"#/lesson/" + lessons[idx - 1].slug}>
                      <small>Previous lesson</small>
                      <span>← {short[idx - 1] ?? lessons[idx - 1].title}</span>
                    </a>
                  ) : <span />}
                  {idx < lessons.length - 1 && (
                    <a className="pagingNext" href={"#/lesson/" + lessons[idx + 1].slug}>
                      <small>Next lesson</small>
                      <span>{short[idx + 1] ?? lessons[idx + 1].title} →</span>
                    </a>
                  )}
                </div>
              </section>
            </>
          ) : (
            <>
              <h1>Lesson unavailable</h1>
              <a href={"#/lesson/" + lessons[0].slug}>Open the first lesson</a>
            </>
          )}
        </main>
        {l && (
          <aside
            id="lesson-contents"
            aria-label="Lesson contents"
            ref={contents}
            inert={drawer === "left"}
            className={"right " + (drawer === "right" ? "open" : "")}
          >
            <div className="sideCaption">
              <Icon name="panel" size={14} /> On this page
            </div>
            <nav>
              {toc.map(([id, title], i) => (
                <button
                  key={id}
                  className={active === id ? "active" : ""}
                  onClick={() => jump(id)}
                >
                  <span>{String(i + 1).padStart(2, "0")}</span>
                  {title}
                </button>
              ))}
            </nav>
            <div className="railPanel">
              <div className="sideCaption">Key terminology</div>
              <div className="chips">
                {l.terms.map((w) => (
                  <span key={w}>{w}</span>
                ))}
              </div>
            </div>
            <div className="railPanel">
              <div className="sideCaption">Related lesson</div>
              <a href={"#/lesson/" + lessons[related].slug}>
                {short[related] ?? lessons[related].title} →
              </a>
            </div>
          </aside>
        )}
      </div>
    </>
  );
}
function Quiz({ index }: { index: number }) {
  const l = lessons[index],
    [answer, A] = useSaved<number | null>("answer-" + l.slug, null),
    [reason, R] = useSaved("reason-" + l.slug, "");
  return (
    <>
      <h3>{l.question}</h3>
      <div className="answers">
        {l.choices.map((c, i) => (
          <button key={c} aria-pressed={answer === i} onClick={() => A(i)}>
            <span>{String.fromCharCode(65 + i)}</span>
            {c}
          </button>
        ))}
      </div>
      {answer !== null && (
        <p
          role="status"
          className={
            "feedback " + (answer === l.correct ? "is-correct" : "is-wrong")
          }
        >
          <b>{answer === l.correct ? "Correct. " : "Try again. "}</b>
          {l.feedback}
        </p>
      )}
      <h3>Design challenge</h3>
      <p>{l.challenge}</p>
      <textarea
        aria-label="Your design reasoning"
        placeholder="Record your reasoning…"
        value={reason}
        onChange={(e) => R(e.target.value)}
      />
    </>
  );
}
