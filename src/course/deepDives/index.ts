import singleServer from "./single-server.md?raw";
import separateDatabase from "./separate-database.md?raw";
import loadBalancer from "./load-balancer.md?raw";
import horizontalScaling from "./horizontal-scaling.md?raw";
import statelessServers from "./stateless-servers.md?raw";
import redisCaching from "./redis-caching.md?raw";
import databaseReplication from "./database-replication.md?raw";
import databasePartitioning from "./database-partitioning.md?raw";
import componentFailures from "./component-failures.md?raw";
import millionsOfUsers from "./millions-of-users.md?raw";
import raftConsensus from "./raft-consensus.md?raw";
import apiContracts from "./api-contracts.md?raw";
import serviceEdge from "./service-edge.md?raw";
import probabilisticSketches from "./probabilistic-sketches.md?raw";
import dataModelChoice from "./data-model-choice.md?raw";
import distributedTransactions from "./distributed-transactions.md?raw";
import leaderlessReplication from "./leaderless-replication.md?raw";
import eventSourcingCqrs from "./event-sourcing-cqrs.md?raw";
import structuredLogging from "./structured-logging.md?raw";
import caseProximity from "./case-proximity.md?raw";
import caseWebCrawler from "./case-web-crawler.md?raw";

// Long-form explanations, one markdown file per lesson slug.
// Lessons without an entry fall back to their concise sections.
export const deepDives: Record<string, string> = {
  "single-server": singleServer,
  "separate-database": separateDatabase,
  "load-balancer": loadBalancer,
  "horizontal-scaling": horizontalScaling,
  "stateless-servers": statelessServers,
  "redis-caching": redisCaching,
  "database-replication": databaseReplication,
  "database-partitioning": databasePartitioning,
  "component-failures": componentFailures,
  "millions-of-users": millionsOfUsers,
  "raft-consensus": raftConsensus,
  "api-contracts": apiContracts,
  "service-edge": serviceEdge,
  "probabilistic-sketches": probabilisticSketches,
  "data-model-choice": dataModelChoice,
  "distributed-transactions": distributedTransactions,
  "leaderless-replication": leaderlessReplication,
  "event-sourcing-cqrs": eventSourcingCqrs,
  "structured-logging": structuredLogging,
  "case-proximity": caseProximity,
  "case-web-crawler": caseWebCrawler,
};
