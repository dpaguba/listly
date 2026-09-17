import { Icon } from "./Icon";

export function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="back" onClick={onClick}>
      <Icon name="left" />
      Back
    </button>
  );
}
