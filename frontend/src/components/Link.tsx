import type { AnchorHTMLAttributes, MouseEvent } from "react";

import { navigate } from "../router";

interface LinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  href: string;
  /** Replaces what a plain click does. A click for a new tab stays with the browser. */
  onFollow?: () => void;
}

/** A link inside the app. */
export function Link({ href, onFollow, ...rest }: LinkProps) {
  const onClick = (event: MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (onFollow) onFollow();
    else void navigate(href);
  };
  return <a href={href} onClick={onClick} {...rest} />;
}
