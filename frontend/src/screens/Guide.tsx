import { Illustration } from "../components/Illustration";
import { useTitle } from "../hooks";
import { GUIDE, GUIDE_NOTES } from "../guide";

interface GuideScreenProps {
  onReplay: () => void;
}

export function GuideScreen({ onReplay }: GuideScreenProps) {
  useTitle("How it works");

  return (
    <div className="wide guide">
      <div className="page-head">
        <h1 tabIndex={-1}>How it works</h1>
        <button onClick={onReplay}>Show the walkthrough again</button>
      </div>

      <p className="guide-lede">
        Listly turns a pile of photos into a listing for Kleinanzeigen and Vinted. Claude writes the
        text in your own chat. Products and photos are kept in a Notion database that both of you
        share, and Listly itself runs on your computer.
      </p>

      <div className="guide-columns">
        {GUIDE.map((step, index) => (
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
        {GUIDE_NOTES.map((note) => (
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
