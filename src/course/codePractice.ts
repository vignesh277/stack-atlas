import { code, dial } from "./unit.ts";
import { worked } from "./worked.ts";

const legacy = `def total(rows):
    x = 0
    for a in rows:
        if a[0] == 'paid':
            if a[1] > 0:
                x = x + (a[1] * a[2])
    return x
`;

const eligibility = code("Characterize and refactor a ledger report",
  "Read the legacy total function. Add characterization checks for paid rows, pending rows, zero quantity, and an empty ledger. Implement paid_total with descriptive names and preserve the legacy behavior. Each row is (status, quantity, unit_price_cents). Try the legacy function against the same examples.",
  "paid_total(rows)",
  "return sum(quantity * unit_price_cents\n           for status, quantity, unit_price_cents in rows\n           if status == 'paid' and quantity > 0)",
  [["paid_total([('paid',2,45),('pending',5,30),('paid',-1,45)])", "90"], ["paid_total([('paid',0,90),('paid',1,20)])", "20"], ["paid_total([])", "0"]],
  "Preserve which rows count. A behavior change such as accepting refunds belongs in a separate change.");

const review = code("Patch an unsafe reservation change",
  "Review the proposed patch in the editor. Return (status, remaining_stock). A reservation needs a positive integer quantity. Reject invalid input with 'invalid' and insufficient inventory with 'insufficient'. Exact depletion succeeds. Rejected requests leave stock untouched.",
  "reserve(stock, quantity)",
  "if type(quantity) is not int or quantity <= 0:\n    return ('invalid', stock)\nif quantity > stock:\n    return ('insufficient', stock)\nreturn ('reserved', stock - quantity)",
  [["reserve(10,-2)", "('invalid',10)"], ["reserve(10,0)", "('invalid',10)"], ["reserve(10,1.5)", "('invalid',10)"], ["reserve(10,True)", "('invalid',10)"], ["reserve(10,11)", "('insufficient',10)"], ["reserve(10,10)", "('reserved',0)"], ["reserve(10,1)", "('reserved',9)"]],
  "Separate validation from availability. Ask how the store checks availability and decrements inventory atomically.");

export const codePractice = [
  worked({
    slug: "refactor-ledger",
    title: "Refactoring · Preserve behavior behind a service boundary",
    overview: "Clean up a ledger calculation whose field positions and nested checks hide the business rule. Preserve the observable result while changing the implementation.",
    why: "Combining a cleanup with a rule change makes review and rollback harder. Existing clients may depend on awkward edge cases.",
    inside: "Run characterization checks against the original function. Name concepts drawn from the domain, simplify one condition at a time and run the same checks after each change. Compare return values and any exceptions or external effects that belong to the contract.",
    operate: "Separate behavior-changing patches from refactors when practical. Exercise a representative sample or compare old and new read-only results before rollout.",
    failure: "Treating a negative quantity as a refund silently changes old reports. A test covering only a single valid paid row would miss the difference.",
    trade: "A small behavior-preserving change is simpler to verify. A larger redesign can remove more duplication but has a wider compatibility surface.",
    terms: ["Characterization test", "Behavior preservation", "Refactoring"],
    goals: ["Identify the existing rule before editing", "Write edge cases first", "Explain a behavior change as a separate patch"],
    actors: ["Ledger inputs", "Legacy calculation", "Tests", "Refactored calculation"],
    normal: [[0, 1, "Run examples", "Collect totals for paid, pending and empty inputs."], [1, 2, "Pin behavior", "Record expected values, including invalid quantities."], [2, 3, "Repeat", "Check the refactored implementation at the same boundary."]],
    variation: "Cleanup changes a business rule",
    alternate: [[0, 3, "Negative quantity", "A broad sum treats a previously ignored row as a refund."], [3, 2, "Mismatch", "The regression changes a historical total."], [2, 3, "Narrow patch", "Preserve the old rule and propose refunds separately."]],
    experiment: dial("Characterization cases", "cases", 1, 12, 4, "Feedback time", "ms", (count) => 10 + 3 * count, "One 10 ms setup and 3 ms per independent synchronous case. No network calls.", 7, "at most", 40, "Choose four cases with different observable outcomes before adding redundant examples."),
    quiz: ["Which check best detects a rule change in this refactor?", ["The new variable names are longer", "A negative paid quantity remains excluded from the total", "The code uses a generator expression"], 1, "Characterization checks pin observable behavior across different implementations."],
    exercise: { ...eligibility, starter: legacy + "\ndef paid_total(rows):\n    pass\n", solution: legacy + "\n" + eligibility.solution },
    challenge: "Write a short review summary that lists the characterized cases, explains why the patch preserves behavior, and links the proposed refund change to a separate acceptance criterion.",
    summary: "Freeze observable behavior before improving the implementation structure.",
  }),
  worked({
    slug: "test-reservation-contract",
    title: "Testing · Catch boundary bugs with contract checks",
    overview: "Build a small suite that catches plausible mistakes in a reservation rule, including exact depletion, refused oversells and invalid zero requests.",
    why: "A green happy-path test misses updates that accept oversells or mutate inventory after a rejection.",
    inside: "Define a function contract in outcomes and remaining inventory. Write one example for each equivalence class or boundary. Run the same checks against intentionally flawed implementations to see whether changes such as >= versus > are detected.",
    operate: "Use unit checks for the pure decision, database integration tests for atomic concurrent updates, and an acceptance test for the customer-visible rejection. State the behavior each test asserts.",
    failure: "Mocks that always return a successful write can hide an inventory race. A real database test needs two competing transactions, a controlled fixture and an assertion on committed outcomes.",
    trade: "Unit checks are fast with precise failures. Integration checks cost setup time and validate the schema and transaction behavior that unit checks cannot observe.",
    terms: ["Boundary case", "Mutation check", "Acceptance test"],
    goals: ["Design tests from a contract", "Catch representative mutants", "Choose the right layer for a race test"],
    actors: ["Contract", "Unit suite", "Implementation", "Database suite"],
    normal: [[0, 1, "Name outcomes", "List success, invalid input and insufficient stock."], [1, 2, "Run boundaries", "Check exact depletion and verify refusal leaves stock unchanged."], [0, 3, "Concurrent check", "Verify two transactions cannot oversell the final unit."]],
    variation: "Off-by-one condition",
    alternate: [[2, 1, "Mutation", "Reject quantity equal to available stock."], [1, 2, "Fail", "The exact-depletion case reports the difference."], [1, 0, "Document", "Retain the case as part of the public contract."]],
    experiment: dial("Database integration cases", "cases", 0, 20, 4, "Suite runtime", "ms", (count) => 200 + 75 * count, "Unit suite takes 200 ms. Each database case adds 75 ms sequentially with a shared initialized database.", 12, "at most", 1000, "Choose which assertions need a running database."),
    quiz: ["Which test verifies atomicity under contention?", ["Call a mocked repository twice in sequence", "Race two real transactions against one unit and inspect commits", "Assert the implementation uses a function named reserve"], 1, "Atomicity depends on the write path and the database's actual behavior."],
    exercise: code("Write boundary tests that catch mutations", "Write a check_suite(reserve) function. It returns True only if the candidate passes your checks for normal success, exact depletion, oversized refusal and invalid zero quantity. The candidate returns (status, remaining_stock), with status 'reserved', 'insufficient' or 'invalid'.", "check_suite(reserve)", "cases = [(3,1,('reserved',2)), (3,3,('reserved',0)),\n         (3,4,('insufficient',3)), (3,0,('invalid',3))]\nreturn all(reserve(stock, quantity) == expected\n           for stock, quantity, expected in cases)", [["check_suite(lambda s,q: ('invalid',s) if q <= 0 else ('insufficient',s) if q > s else ('reserved',s-q))", "True"], ["check_suite(lambda s,q: ('invalid',s) if q <= 0 else ('insufficient',s) if q >= s else ('reserved',s-q))", "False"], ["check_suite(lambda s,q: ('invalid',s) if q < 0 else ('insufficient',s) if q > s else ('reserved',s-q))", "False"], ["check_suite(lambda s,q: ('invalid',s) if q <= 0 else ('insufficient',0) if q > s else ('reserved',s-q))", "False"]], "Each check should verify status and stock. Target one boundary per failing implementation."),
    challenge: "Write the setup, synchronization point and assertions for two independent requests trying to reserve the final unit. Include what changes if one request is retried with the same idempotency key.",
    summary: "Use fast contract checks to catch rule bugs, then verify concurrent behavior at the real persistence boundary.",
  }),
  worked({
    slug: "review-reservation-change",
    title: "Code review · Find an invariant violation before merge",
    overview: "Review a reservation patch that only checks whether quantity exceeds stock. Negative quantities increase inventory and zero quantities report a successful reservation.",
    why: "A review anchors feedback in a reproducible outcome. The author can then assess the impact, implement a fix and add a regression check.",
    inside: "Start with the accepted request contract. Trace the proposed code for a concrete example. Document the input, actual result, expected result and impact. Propose a regression test and a minimal change. Inspect the database operation separately for concurrent lost updates.",
    operate: "Prioritize data integrity and customer-impacting failures. Ask the author to show the updating statement or transaction and to include rollback or migration notes when persistent data might already be affected.",
    failure: "A local validation fix can leave an oversell race if concurrent requests both read the old quantity and overwrite it. A guarded atomic update checks available inventory at mutation time.",
    trade: "One guarded update is simple for a single row. A reservation across several inventory rows needs a transaction that protects the wider invariant.",
    terms: ["Invariant", "Blocking review comment", "Guarded update"],
    goals: ["Reproduce a defect with a minimal case", "Write actionable peer feedback", "Check the persistence boundary"],
    actors: ["Author", "Reviewer", "Regression check", "Database"],
    normal: [[0, 1, "Open patch", "Present the changed function and contract."], [1, 2, "Add boundary", "Prove that quantity −2 increases stock from 10 to 12."], [0, 3, "Verify patch", "Reject invalid input and check the committed mutation path."]],
    variation: "Local guards only",
    alternate: [[0, 3, "Read stock", "Two callers each read one available unit."], [0, 3, "Blind write", "Both record a reservation based on the old value."], [3, 1, "Audit", "Two successful reservations violate the stock invariant."]],
    experiment: dial("Review reproduction cases", "cases", 1, 12, 3, "Review evidence time", "min", (count) => 2 + 2 * count, "Two minutes to understand the contract and two to reproduce each independent case.", 5, "at most", 12, "Prioritize cases that could corrupt stock over naming preferences."),
    quiz: ["Which review comment provides actionable evidence?", ["This feels fragile", "For stock 10 and quantity −2 this reports success and raises stock to 12. Reject nonpositive quantities and add a regression case.", "Use the same formatting as the other file"], 1, "Reproduction, impact and the expected behavior give the author a concrete issue to fix."],
    exercise: { ...review, starter: "def reserve(stock, quantity):\n    if quantity > stock:\n        return ('insufficient', stock)\n    return ('reserved', stock - quantity)\n" },
    challenge: "Write one blocking review comment for the validation bug and a second for the concurrency gap. Give a reproducible case and acceptance criterion for each.",
    summary: "Review an invariant by following a concrete input to its observable result and checking how the state change is committed.",
  }),
];
