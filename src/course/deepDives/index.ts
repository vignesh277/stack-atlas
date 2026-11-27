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
};
