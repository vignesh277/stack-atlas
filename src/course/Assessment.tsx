import React, { useState } from "react";
import { useSaved } from "../storage";
import type { Experiment } from "./unit";
export const display = (value: number) => Number(value.toFixed(2));
export function evaluate(e: Experiment, input: string, prediction: string) {
  const value = Number(input),
    predicted = Number(prediction);
  if (
    !input.trim() ||
    !prediction.trim() ||
    !Number.isInteger(value) ||
    value < e.min ||
    value > e.max ||
    !Number.isFinite(predicted)
  )
    return null;
  const actual = e.model(value);
  return {
    actual,
    meets:
      e.condition === "at most"
        ? actual <= e.target + 1e-9
        : actual >= e.target - 1e-9,
    accurate: Math.abs(actual - predicted) <= 0.011,
  };
}
export function Assessment({ slug, e }: { slug: string; e: Experiment }) {
  const [number, N] = useSaved("numeric-" + slug, ""),
    [design, D] = useSaved("decision-" + slug, { input: "", prediction: "" });
  const [reveal, R] = useState(false),
    [review, V] = useState(false);
  const result = evaluate(e, design.input, design.prediction);
  return (
    <div className="assessment">
      <h3>Numerical problem</h3>
      <p>
        {e.explanation} If {e.control.toLowerCase()} is {e.sample} {e.unit},
        calculate {e.metric.toLowerCase()} in {e.output}. Round to two decimals
        where needed.
      </p>
      <div className="controls">
        <label>
          Calculated result{" "}
          <input
            type="number"
            step="any"
            value={number}
            onChange={(ev) => {
              N(ev.target.value);
              R(false);
            }}
          />
        </label>
        <button disabled={!number.trim()} onClick={() => R(true)}>
          Check calculation
        </button>
      </div>
      {reveal && (
        <p role="status" className="feedback">
          <b>
            {Math.abs(Number(number) - e.model(e.sample)) <= 0.011
              ? "Correct. "
              : "Recheck your calculation. "}
          </b>
          At {e.sample} {e.unit}, the model gives {display(e.model(e.sample))}{" "}
          {e.output}.
        </p>
      )}
      <h3>Defend an operating point</h3>
      <p>
        Propose a value for {e.control.toLowerCase()} between {e.min} and{" "}
        {e.max} {e.unit}. The objective is {e.condition} {e.target} {e.output}.
        Predict the result before testing your design.
      </p>
      <div className="controls">
        <label>
          Proposed setting{" "}
          <input
            type="number"
            min={e.min}
            max={e.max}
            value={design.input}
            onChange={(ev) => {
              D({ ...design, input: ev.target.value });
              V(false);
            }}
          />
        </label>
        <label>
          Predicted {e.output}{" "}
          <input
            type="number"
            step="any"
            value={design.prediction}
            onChange={(ev) => {
              D({ ...design, prediction: ev.target.value });
              V(false);
            }}
          />
        </label>
        <button onClick={() => V(true)}>Test my reasoning</button>
      </div>
      {review && (
        <div className="feedback" role="status">
          {result ? (
            <>
              <b>
                {result.meets
                  ? "Your design meets the objective."
                  : "Your design misses the objective."}
              </b>
              <p>
                Your proposed setting produces {display(result.actual)}{" "}
                {e.output}.{" "}
                {result.accurate
                  ? "Your prediction agrees with the calculation."
                  : "Your prediction differs by " +
                    display(
                      Math.abs(Number(design.prediction) - result.actual),
                    ) +
                    " " +
                    e.output +
                    ". Revisit the assumptions above."}
              </p>
              <small>Written rationale · self-review</small>
              <p>{e.trade}</p>
            </>
          ) : (
            <p>
              Enter a whole-number setting in range and a numerical prediction.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
