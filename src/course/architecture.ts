import { lesson, dial, code } from "./unit.ts";
export const architecture = [
  lesson({
    slug: "module-boundaries",
    title: "Service boundaries and change coupling",
    overview:
      "The catalog and pricing teams edit the same release whenever a discount rule changes. Trace the dependency before deciding whether pricing needs a module boundary or its own deployable service.",
    why: "When a pricing rule leaks into handlers, reports and clients, even a small change can require a coordinated release. A contract gives the rule one owner.",
    goals: [
      "Separate logical boundaries from deployment boundaries",
      "Measure the network cost of extracting a service",
    ],
    terms: ["Cohesion", "Coupling", "Contract"],
    internal:
      "Give the catalog a price-quote interface that accepts a product and buyer context and returns a versioned quote. In a modular monolith the adapter can call pricing in process. Replacing it with an RPC adapter preserves that interface but introduces timeouts, partial failure and compatibility between independently deployed versions.",
    production:
      "Own the pricing data with the pricing capability. Test the public contract against old and new consumers. Trace calls per product page: an interface designed for one local call per item can turn into an expensive network loop.",
    failure:
      "If pricing times out, serving inventory may still be possible. Checkout must use the agreed price policy, which can differ from the browse page’s stale-price policy.",
    tradeoff:
      "Local calls simplify debugging and transactions. Independent deployment can isolate changes and scaling, while introducing integration and operating costs.",
    mechanism: {
      actors: ["Catalog", "Quote API", "Pricing", "Rule store"],
      normal: [
        [0, 1, "Batch quote", "Ask for a page of product quotes in one call."],
        [
          1,
          2,
          "Contract",
          "Validate the context and requested contract version.",
        ],
        [2, 3, "Read", "Fetch the rule set for this buyer."],
        [2, 1, "Quote", "Compute prices and attach a rule version."],
        [1, 0, "Response", "Return quotes for the full page."],
      ],
      variation: "Chatty service boundary",
      changed: [
        [0, 1, "Quote item 1", "Start a separate RPC for one item."],
        [1, 2, "Calculate", "Compute one quote."],
        [1, 0, "Return", "Wait for the first response."],
        [
          0,
          1,
          "Quote item 2",
          "Pay another network round trip before continuing.",
        ],
      ],
    },
    experiment: dial(
      "Sequential RPCs",
      "calls",
      1,
      20,
      5,
      "Page latency",
      "ms",
      (x) => 18 + 8 * x,
      "The page needs 18 ms local work. Each serial pricing RPC adds 8 ms. Ignore concurrency and variance.",
      6,
      "at most",
      50,
      "Describe how a batched contract changes payload size and the failure boundary.",
    ),
    quiz: [
      "Which change introduces a new partial-failure boundary?",
      [
        "Moving a function to another source file",
        "Calling an independently deployed pricing service",
        "Renaming a local variable",
      ],
      1,
      "A network hop lets the caller remain healthy while the callee or connection fails.",
    ],
    challenge:
      "Choose a pricing contract for a twenty-item page. Identify which changes can ship without releasing the caller.",
    takeaway:
      "Place boundaries around responsibilities; cost the communication they introduce.",
    exercise: code(
      "Batch quote lookups",
      "Return the number of RPCs needed for items products with a positive batch size. A partial final batch needs one RPC.",
      "calls(items, batch)",
      "return (items + batch - 1) // batch",
      [
        ["calls(20,8)", "3"],
        ["calls(0,8)", "0"],
      ],
      "Use ceiling division.",
    ),
  }),
  lesson({
    slug: "event-architecture",
    title: "Orchestration and event choreography",
    overview:
      "An order must reserve inventory and arrange shipment. Compare an explicit coordinator with services reacting to durable events.",
    why: "A single transaction rarely covers inventory, shipping and their outside providers. A workflow needs durable progress and a way to handle a partially completed order.",
    goals: [
      "Identify the owner of workflow state",
      "Trace compensation after a rejected shipment",
    ],
    terms: ["Orchestrator", "Choreography", "Compensation"],
    internal:
      "An orchestrator persists an order state, issues a reserve command, and records the resulting state before requesting shipment. If shipment permanently fails, it can command a release. In choreography, each service publishes a fact and another reacts. Correlation IDs tie the events together. In both designs a compensation is a new business action that can itself fail.",
    production:
      "Persist intent alongside local business state, make command handlers idempotent, and record which step is waiting. Use a reconciler for orders stuck beyond a deadline.",
    failure:
      "If reserve succeeds but the acknowledgement is lost, retrying with a new operation ID can reserve twice. Recover using the original command identity.",
    tradeoff:
      "Orchestration makes step ownership explicit. Choreography can decouple publishers from consumers, but the overall workflow becomes harder to inspect.",
    mechanism: {
      actors: ["Order", "Coordinator", "Inventory", "Shipping"],
      normal: [
        [0, 1, "Start", "Persist order O7 as pending."],
        [1, 2, "Reserve", "Reserve two items using command O7-R."],
        [2, 1, "Reserved", "Record the reservation identifier."],
        [1, 3, "Ship", "Submit shipment O7-S."],
        [3, 1, "Accepted", "Record shipment and complete the order."],
      ],
      variation: "Shipping rejects the order",
      changed: [
        [1, 2, "Reserve", "Reserve stock for O7."],
        [2, 1, "Reserved", "Persist success."],
        [1, 3, "Ship", "Request delivery."],
        [3, 1, "Rejected", "The address is outside the delivery area."],
        [
          1,
          2,
          "Compensate",
          "Release the reservation using its original identifier.",
        ],
      ],
    },
    experiment: dial(
      "Orders started",
      "orders/s",
      1,
      100,
      40,
      "Compensations",
      "releases/s",
      (x) => x * 0.1,
      "Every order reserves successfully. Ten percent of shipping requests permanently fail and each triggers one release.",
      70,
      "at most",
      6,
      "Explain why a release backlog affects available stock even if order intake is healthy.",
    ),
    quiz: [
      "A compensation times out. Which state should the coordinator persist?",
      [
        "Completed unconditionally",
        "Forget the order",
        "Release pending with a retryable identity",
      ],
      2,
      "Persist the unresolved business action so it can be retried or reconciled.",
    ],
    challenge:
      "Design the failure state for a rejected shipment. Explain who owns retries and stock reconciliation.",
    takeaway:
      "Distributed workflows require a durable account of which business actions have taken effect.",
    exercise: code(
      "Choose the next command",
      "For a reserved order return ship, release or finish depending on shipping status pending, rejected or accepted.",
      "next_command(status)",
      'return {"pending":"ship", "rejected":"release", "accepted":"finish"}[status]',
      [
        ['next_command("rejected")', '"release"'],
        ['next_command("accepted")', '"finish"'],
        ['next_command("pending")', '"ship"'],
      ],
      "Model the failure transition explicitly.",
    ),
  }),
];
