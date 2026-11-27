import type { Lesson } from "../content";
import type { Exercise } from "../exercises";
export type Experiment = {
  control: string;
  unit: string;
  min: number;
  max: number;
  initial: number;
  metric: string;
  output: string;
  model: (x: number) => number;
  explanation: string;
  sample: number;
  target: number;
  condition: "at least" | "at most";
  trade: string;
};
export function dial(
  control: string,
  unit: string,
  min: number,
  max: number,
  initial: number,
  metric: string,
  output: string,
  model: (x: number) => number,
  explanation: string,
  sample: number,
  condition: "at least" | "at most",
  target: number,
  trade: string,
): Experiment {
  return {
    control,
    unit,
    min,
    max,
    initial,
    metric,
    output,
    model,
    explanation,
    sample,
    condition,
    target,
    trade,
  };
}
export type Hop = [
  source: number,
  destination: number,
  protocol: string,
  description: string,
];
export interface Mechanism {
  actors: string[];
  normal: Hop[];
  variation: string;
  changed: Hop[];
}
export interface Unit extends Lesson {
  mechanism: Mechanism;
  experiment: Experiment;
  exercise: Exercise;
  supplement?: [string, string];
}
export function code(
  title: string,
  prompt: string,
  signature: string,
  body: string,
  checks: [string, string][],
  hint: string,
): Exercise {
  const header = "def " + signature + ":\n";
  return {
    title,
    prompt,
    starter: header + "    pass\n",
    solution:
      header +
      body
        .split("\n")
        .map((line) => "    " + line)
        .join("\n") +
      "\n",
    checks,
    hint,
  };
}
type Input = Omit<
  Unit,
  "summary" | "objectives" | "question" | "choices" | "correct" | "feedback"
> & {
  quiz: [string, string[], number, string];
  goals: string[];
  takeaway: string;
};
export function lesson({ quiz, goals, takeaway, ...data }: Input): Unit {
  return {
    ...data,
    objectives: goals,
    summary: takeaway,
    question: quiz[0],
    choices: quiz[1],
    correct: quiz[2],
    feedback: quiz[3],
  };
}
