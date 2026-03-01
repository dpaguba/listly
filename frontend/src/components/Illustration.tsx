import type { Illustration as Kind } from "../guide";

/**
 * Line drawings for the walkthrough. They take their colours from the theme,
 * so they follow it rather than being two sets of pictures.
 */
export function Illustration({ kind }: { kind: Kind }) {
  return (
    <svg
      className="illustration"
      viewBox="0 0 240 140"
      role="presentation"
      aria-hidden="true"
      fill="none"
    >
      {kind === "photos" && <Photos />}
      {kind === "prompt" && <Prompt />}
      {kind === "answer" && <Answer />}
      {kind === "signin" && <SignIn />}
      {kind === "publish" && <Publish />}
    </svg>
  );
}

function Photos() {
  return (
    <>
      <rect className="edge" x="34" y="30" width="76" height="76" rx="8" />
      <rect className="edge" x="54" y="22" width="76" height="76" rx="8" />
      <rect className="fill" x="74" y="14" width="76" height="76" rx="8" />
      <path className="edge" d="M82 74l16-18 12 13 9-8 15 17" />
      <circle className="accent-fill" cx="132" cy="34" r="6" />
      <path className="accent" d="M170 52v36M152 70h36" strokeLinecap="round" />
    </>
  );
}

function Prompt() {
  return (
    <>
      <rect className="fill" x="20" y="18" width="86" height="104" rx="8" />
      <path className="edge" d="M34 40h58M34 56h58M34 72h44M34 88h52M34 104h30" strokeLinecap="round" />
      <path className="accent" d="M118 70h30m0 0-9-9m9 9-9 9" strokeLinecap="round" />
      <path className="fill" d="M162 34h56a8 8 0 0 1 8 8v42a8 8 0 0 1-8 8h-32l-14 14v-14h-10a8 8 0 0 1-8-8V42a8 8 0 0 1 8-8Z" />
      <path className="accent" d="M172 54h36M172 70h24" strokeLinecap="round" />
    </>
  );
}

function Answer() {
  return (
    <>
      <path className="accent" d="M46 30c-10 0-14 4-14 14v10c0 8-4 12-10 12 6 0 10 4 10 12v10c0 10 4 14 14 14" strokeLinecap="round" />
      <path className="accent" d="M74 30c10 0 14 4 14 14v10c0 8 4 12 10 12-6 0-10 4-10 12v10c0 10-4 14-14 14" strokeLinecap="round" />
      <path className="edge" d="M112 70h26m0 0-9-9m9 9-9 9" strokeLinecap="round" />
      <rect className="fill" x="152" y="24" width="72" height="92" rx="8" />
      <rect className="accent-fill" x="164" y="38" width="48" height="10" rx="5" />
      <rect className="accent-fill" x="164" y="58" width="34" height="10" rx="5" />
      <rect className="accent-fill" x="164" y="78" width="44" height="10" rx="5" />
      <rect className="edge" x="164" y="98" width="20" height="6" rx="3" />
    </>
  );
}

function SignIn() {
  return (
    <>
      <rect className="fill" x="30" y="24" width="180" height="92" rx="8" />
      <path className="edge" d="M30 46h180" />
      <circle className="edge" cx="46" cy="35" r="3.5" />
      <circle className="edge" cx="58" cy="35" r="3.5" />
      <circle className="edge" cx="70" cy="35" r="3.5" />
      <circle className="accent" cx="120" cy="74" r="13" />
      <path className="accent" d="M99 100c4-11 11-16 21-16s17 5 21 16" strokeLinecap="round" />
      <path className="accent-fill" d="M160 66h18a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4h-18a4 4 0 0 1-4-4V70a4 4 0 0 1 4-4Z" />
      <path className="edge" d="M162 66v-6a7 7 0 0 1 14 0v6" strokeLinecap="round" />
    </>
  );
}

function Publish() {
  return (
    <>
      <rect className="fill" x="20" y="24" width="150" height="92" rx="8" />
      <path className="edge" d="M20 46h150" />
      <circle className="edge" cx="36" cy="35" r="3.5" />
      <rect className="accent-fill" x="36" y="60" width="80" height="9" rx="4.5" />
      <rect className="accent-fill" x="36" y="78" width="110" height="9" rx="4.5" />
      <rect className="accent-fill" x="36" y="96" width="62" height="9" rx="4.5" />
      <circle className="accent" cx="192" cy="70" r="24" />
      <path className="accent" d="M181 70l8 8 15-17" strokeLinecap="round" strokeLinejoin="round" />
    </>
  );
}
