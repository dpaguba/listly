import { Illustration } from "../components/Illustration";
import { GUIDE, GUIDE_NOTES } from "../guide";

interface GuideScreenProps {
  onBack: () => void;
  onReplay: () => void;
}

export function GuideScreen({ onBack, onReplay }: GuideScreenProps) {
  return (
    <>
      <div className="row editor-header">
        <h1 className="editor-title">How it works</h1>
        <div className="spacer" />
        <button onClick={onReplay}>Show the walkthrough again</button>
        <button onClick={onBack}>Back</button>
      </div>

      <p className="guide-lede">
        Listly turns a pile of photos into a listing on Kleinanzeigen and Vinted. The writing is
        done by Claude, in your own chat; the posting is done by a real browser, signed in as you.
        Nothing leaves this machine, and nothing costs anything.
      </p>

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

      <h2>Worth knowing</h2>
      {GUIDE_NOTES.map((note) => (
        <section className="platform-block guide-note" key={note.title}>
          <h3>{note.title}</h3>
          {note.body.map((paragraph) => (
            <p key={paragraph} className="muted">
              {paragraph}
            </p>
          ))}
        </section>
      ))}
    </>
  );
}
