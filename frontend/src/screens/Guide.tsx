import { Illustration } from "../components/Illustration";
import { useTitle } from "../hooks";
import { guideLede, guideNotes, guideSteps } from "../guide";
import { useStorage } from "../storage";

interface GuideScreenProps {
  onReplay: () => void;
}

export function GuideScreen({ onReplay }: GuideScreenProps) {
  const storage = useStorage();
  useTitle("How it works");

  return (
    <div className="wide guide">
      <div className="page-head">
        <h1 tabIndex={-1}>How it works</h1>
        <button onClick={onReplay}>Show the walkthrough again</button>
      </div>

      <p className="guide-lede">
        {guideLede(storage)}
      </p>

      <div className="guide-columns">
        {guideSteps(storage).map((step, index) => (
          <section className="guide-step" key={step.id}>
            <Illustration kind={step.illustration} />
            <div>
              <h2 className="guide-step-title">
                <span className="guide-step-number">{index + 1}</span>
                {step.title}
              </h2>
              {step.body.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </div>
          </section>
        ))}
      </div>

      <h2>Worth knowing</h2>
      <div className="guide-columns">
        {guideNotes(storage).map((note) => (
          <section className="guide-note" key={note.title}>
            <h3>{note.title}</h3>
            {note.body.map((paragraph) => (
              <p key={paragraph} className="muted">
                {paragraph}
              </p>
            ))}
          </section>
        ))}
      </div>
    </div>
  );
}
