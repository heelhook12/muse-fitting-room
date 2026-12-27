import { useId } from "react";
import { wardrobeNames, type Wardrobe } from "./catalog";
import "./add-piece.css";

const options: Wardrobe[] = ["studio", "muse", "both"];

export function WardrobePicker({
  value,
  onChange,
}: {
  value: Wardrobe;
  onChange: (v: Wardrobe) => void;
}) {
  const hint = useId();
  return (
    <div className="wardrobePicker" role="group" aria-label="Available for" aria-describedby={hint}>
      <span>Available for</span>
      <div>
        {options.map((id) => (
          <button key={id} type="button" aria-pressed={value === id} onClick={() => onChange(id)}>
            {wardrobeNames[id]}
          </button>
        ))}
      </div>
      <small id={hint}>Both of you can switch models to see either wardrobe.</small>
    </div>
  );
}
