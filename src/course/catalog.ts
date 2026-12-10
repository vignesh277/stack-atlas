import { lessons as foundation } from "../content.ts";
import { networking } from "./networking.ts";
import { database } from "./database.ts";
import { distributed } from "./distributed.ts";
import { architecture } from "./architecture.ts";
import { caching, reliability } from "./operations.ts";
import { cases, streams } from "./cases.ts";
import { orderData } from "./orderData.ts";
import { consistency } from "./consistency.ts";
import { databaseDepth, resilience } from "./productionDepth.ts";
import { designPractice } from "./designPractice.ts";
import { runtimeProtocols, securityEngineering } from "./platforms.ts";
import { enrichedCases } from "./enrichedCases.ts";
import { fileStorage } from "./fileStorage.ts";
import { processingPractice } from "./processingPractice.ts";
import { codePractice } from "./codePractice.ts";
import { reliabilityProject } from "./reliabilityProject.ts";
import { cachePractice } from "./cachePractice.ts";
import { retrievalPractice } from "./retrievalPractice.ts";
import { reliabilityPractice } from "./reliabilityPractice.ts";
import { observability } from "./observability.ts";
import {
  apiContracts,
  serviceEdge,
  sketches,
  dataModelChoice,
  distributedTransactions,
  leaderless,
  eventSourcing,
  structuredLogging,
  proximityCase,
  crawlerCase,
} from "./coverage.ts";
const messaging = [
  distributed.find((l) => l.slug === "message-redelivery")!,
  streams,
  ...processingPractice,
  eventSourcing,
];
const advancedModules = [
  { title: "Networking and Backend Fundamentals", lessons: [...networking, ...runtimeProtocols, apiContracts, serviceEdge] },
  { title: "Database Internals", lessons: [...database, ...databaseDepth, ...retrievalPractice, sketches] },
  {
    title: "Distributed Systems",
    lessons: [
      ...distributed.filter((l) => l.slug !== "message-redelivery"),
      ...consistency,
      distributedTransactions,
      leaderless,
    ],
  },
  { title: "Software Architecture", lessons: [...architecture, ...designPractice] },
  { title: "Caching and Freshness", lessons: [...caching, ...cachePractice] },
  { title: "Messaging and Streaming", lessons: messaging },
  { title: "Reliability Engineering", lessons: [...reliability, ...resilience, ...reliabilityPractice] },
  { title: "Advanced Design Case Studies", lessons: [...cases, ...enrichedCases, fileStorage, proximityCase, crawlerCase] },
  { title: "Data Modeling and Transaction Correctness", lessons: [...orderData, dataModelChoice] },
  { title: "Security Engineering", lessons: securityEngineering },
  { title: "Code and Engineering Practice", lessons: codePractice },
  { title: "Build and Operate", lessons: [reliabilityProject] },
  { title: "Observability", lessons: [...observability, structuredLogging] },
];
export const modules = [
  { title: "From a Single Server to a Distributed System", lessons: foundation },
  ...advancedModules,
];
export const advanced = advancedModules.flatMap((m) => m.lessons);
export const lessons = modules.flatMap((m) => m.lessons);
export const unitFor = (slug: string) => advanced.find((l) => l.slug === slug);
