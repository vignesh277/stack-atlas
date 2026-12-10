import React from "react";
import { lessons, modules } from "./course/catalog";
import { Icon } from "./Icons";

const tracks = [
  {
    id: "beginner",
    tag: "Beginner path",
    title: "Zero to Millions",
    desc: "Start with one machine and step through load balancing, statelessness, caching, replication, sharding, networking, and connection pools.",
    moduleIndices: [0, 1],
  },
  {
    id: "internals",
    tag: "Deep internals",
    title: "Storage & Distributed Systems",
    desc: "Master B-trees, LSM compaction, MVCC, write skew, quorum arithmetic, Raft leader elections, and fencing leases.",
    moduleIndices: [2, 3, 9],
  },
  {
    id: "reliability",
    tag: "Senior / Staff",
    title: "Production Reliability & Architecture",
    desc: "Modularity, cache stampedes, stream watermarks, circuit breakers, bulkheads, security, burn-rate SLOs, and a full Docker reliability lab.",
    moduleIndices: [4, 5, 6, 7, 10, 12, 13],
  },
  {
    id: "interviews",
    tag: "Interview prep",
    title: "System Design Interview Sprint",
    desc: "18 real-world architectures (URL shortener, chat, payments, RAG, LLM inference, proximity search, web crawler), 4 timed 45-minute mocks, and code review drills.",
    moduleIndices: [8, 11],
  },
];

const featuredLabs = [
  {
    title: "Architecture Playground",
    detail: "Compose nodes, inject faults & simulate 2s burst traffic",
    path: "/playground",
    tag: "Simulator",
  },
  {
    title: "Three-Voter Raft Cluster",
    detail: "Trigger elections, split-brain partitions & log repair",
    path: "/lesson/raft-consensus",
    tag: "Distributed",
  },
  {
    title: "B-Tree Page Split Lab",
    detail: "Step through internal separators and leaf splits",
    path: "/lesson/btree-pages",
    tag: "Storage",
  },
  {
    title: "45-Min Chat Interview Mock",
    detail: "Timed architecture design notes & rubric review",
    path: "/lesson/case-chat",
    tag: "Timed mock",
  },
  {
    title: "Docker Reliability Lab",
    detail: "FastAPI + PostgreSQL + Valkey fault profiles & ADR",
    path: "/lesson/catalog-reliability-project",
    tag: "Hands-on",
  },
];

type HomeProps = {
  done: string[];
  lastSlug: string;
  onGo: (path: string) => void;
};

export default function Home({ done, lastSlug, onGo }: HomeProps) {
  const doneSet = new Set(done);
  const completedCount = lessons.filter((l) => doneSet.has(l.slug)).length;
  const pct = Math.round((completedCount / lessons.length) * 100);
  const resumeLesson =
    lessons.find((l) => l.slug === lastSlug) ?? lessons[0];
  const hasProgress = completedCount > 0 || resumeLesson.slug !== lessons[0].slug;

  return (
    <article className="home">
      <section id="overview" className="homeHero">
        <div className="kicker">
          <Icon name="compass" size={14} /> Interactive System Design Studio
        </div>
        <h1>
          Learn system design by tracing requests, injecting failures, and
          running live code.
        </h1>
        <p className="lead">
          112 interactive lessons across 14 modules—taking you from a single
          host to Raft consensus, storage internals, production reliability,
          and timed system design interviews, running 100% locally in your
          browser.
        </p>
        <div className="homeActions">
          <button
            className="primary"
            onClick={() => onGo("/lesson/" + resumeLesson.slug)}
          >
            {hasProgress
              ? `Continue: ${resumeLesson.title}`
              : "Start Module 01: Single Server"}
            <Icon name="arrow" size={15} />
          </button>
          <button onClick={() => onGo("/playground")}>
            <Icon name="grid" size={15} /> Open Playground
          </button>
          <button onClick={() => onGo("/lesson/case-chat")}>
            <Icon name="time" size={15} /> 45-Min Timed Mock
          </button>
        </div>
        <div className="homeStats">
          <div>
            <b>{lessons.length}</b>
            <span>Interactive lessons</span>
          </div>
          <div>
            <b>{modules.length}</b>
            <span>Engineering modules</span>
          </div>
          <div>
            <b>Python 3.14</b>
            <span>In-browser WASM checks</span>
          </div>
          <div>
            <b>
              {completedCount}/{lessons.length} ({pct}%)
            </b>
            <span>Your progress</span>
          </div>
        </div>
      </section>

      <section className="homeSection">
        <div className="homeSectionHead">
          <div>
            <div className="kicker">Learning tracks</div>
            <h2>Choose where to start</h2>
          </div>
          <span className="fine">
            New to system design? Pick Zero to Millions. Preparing for senior
            interviews? Jump into Internals or Sprint.
          </span>
        </div>
        <div className="trackGrid">
          {tracks.map((track) => {
            const trackLessons = track.moduleIndices.flatMap(
              (idx) => modules[idx].lessons,
            );
            const trackDone = trackLessons.filter((l) =>
              doneSet.has(l.slug),
            ).length;
            const trackPct = Math.round(
              (trackDone / trackLessons.length) * 100,
            );
            const nextLesson =
              trackLessons.find((l) => !doneSet.has(l.slug)) ??
              trackLessons[0];
            return (
              <div className="trackCard" key={track.id}>
                <div className="trackTop">
                  <span className="trackTag">{track.tag}</span>
                  <span className="trackCount">
                    {trackDone}/{trackLessons.length} done
                  </span>
                </div>
                <h3>{track.title}</h3>
                <p>{track.desc}</p>
                <div className="trackBar" aria-hidden="true">
                  <i style={{ width: `${trackPct}%` }} />
                </div>
                <button onClick={() => onGo("/lesson/" + nextLesson.slug)}>
                  {trackDone > 0 && trackDone < trackLessons.length
                    ? "Resume track"
                    : "Explore track"}
                  <Icon name="arrow" size={14} />
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="homeSection">
        <div className="homeSectionHead">
          <div>
            <div className="kicker">Interactive labs</div>
            <h2>Flagship simulations &amp; timed mocks</h2>
          </div>
        </div>
        <div className="featuredLabs">
          {featuredLabs.map((lab) => (
            <button
              key={lab.path}
              className="labPillCard"
              onClick={() => onGo(lab.path)}
            >
              <span className="trackTag">{lab.tag}</span>
              <strong>{lab.title}</strong>
              <small>{lab.detail}</small>
            </button>
          ))}
        </div>
      </section>

      <section className="homeSection">
        <div className="homeSectionHead">
          <div>
            <div className="kicker">Full syllabus</div>
            <h2>All 14 modules</h2>
          </div>
        </div>
        <div className="atlasGrid">
          {modules.map((mod, mIdx) => {
            const modNo = String(mIdx + 1).padStart(2, "0");
            const modDone = mod.lessons.filter((l) =>
              doneSet.has(l.slug),
            ).length;
            const modPct = Math.round((modDone / mod.lessons.length) * 100);
            const firstTarget =
              mod.lessons.find((l) => !doneSet.has(l.slug)) ?? mod.lessons[0];
            return (
              <article className="atlasCard" key={mod.title}>
                <div className="atlasHead">
                  <span className="moduleTag">Module {modNo}</span>
                  <span className="moduleCount">
                    {modDone}/{mod.lessons.length} complete
                  </span>
                </div>
                <h3>{mod.title}</h3>
                <div className="trackBar" aria-hidden="true">
                  <i style={{ width: `${modPct}%` }} />
                </div>
                <details>
                  <summary>
                    Browse {mod.lessons.length}{" "}
                    {mod.lessons.length === 1 ? "lesson" : "lessons"}
                  </summary>
                  <ul className="atlasLessons">
                    {mod.lessons.map((lesson, lIdx) => (
                      <li key={lesson.slug}>
                        <a href={"#/lesson/" + lesson.slug}>
                          <span>
                            {doneSet.has(lesson.slug) ? (
                              <Icon name="check" size={13} />
                            ) : (
                              String(lIdx + 1).padStart(2, "0")
                            )}
                          </span>
                          {lesson.title}
                        </a>
                      </li>
                    ))}
                  </ul>
                </details>
                <div className="atlasFoot">
                  <button onClick={() => onGo("/lesson/" + firstTarget.slug)}>
                    Open module <Icon name="arrow" size={14} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </article>
  );
}
