import { useEffect, useRef, useState } from "react";

import { guideSteps } from "../guide";
import { markOnboardingDone } from "../onboarding";
import { useStorage } from "../storage";
import { Illustration } from "./Illustration";

/**
 * The walkthrough, one step at a time, on the first run. Finishing or skipping
 * both count as seen: someone who skipped it does not want it again next time,
 * and the guide page has the same words whenever they do.
 */
export function Onboarding({ onDone }: { onDone: () => void }) {
  const [index, setIndex] = useState(0);
  const steps = guideSteps(useStorage());
  const step = steps[index]!;
  const last = index === steps.length - 1;

  // Each step is read out from its beginning.
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), [index]);

  const finish = () => {
    markOnboardingDone();
    onDone();
  };

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") finish();
      if (event.key === "ArrowRight" && !last) setIndex((at) => at + 1);
      if (event.key === "ArrowLeft" && index > 0) setIndex((at) => at - 1);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  });

  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-label="How Listly works">
      <div className="onboarding-card">
        <Illustration kind={step.illustration} />

        <h2 className="onboarding-title" ref={heading} tabIndex={-1}>{step.title}</h2>
        {step.body.map((paragraph) => (
          <p key={paragraph} className="onboarding-body">
            {paragraph}
          </p>
        ))}

        <div className="onboarding-dots" aria-hidden="true">
          {steps.map((each, at) => (
            <span key={each.id} className={at === index ? "dot on" : "dot"} />
          ))}
        </div>

        <div className="onboarding-actions">
          <button className="quiet" onClick={finish}>
            Skip
          </button>
          {index > 0 && <button onClick={() => setIndex(index - 1)}>Back</button>}
          {last ? (
            <button className="primary" onClick={finish}>
              Start using Listly
            </button>
          ) : (
            <button className="primary" onClick={() => setIndex(index + 1)}>
              Next
            </button>
          )}
        </div>

        <p className="onboarding-footnote muted">
          Step {index + 1} of {steps.length}. All of this is in How it works, any time.
        </p>
      </div>
    </div>
  );
}
