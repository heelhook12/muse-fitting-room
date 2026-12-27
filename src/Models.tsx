import { Check } from "lucide-react";
import { Sheet } from "./components";
import "./models.css";

type Model = { slot: number; revision: string };
type Props = {
  together?: () => void;
  chosen: string;
  items: Model[];
  localPhoto: string;
  choose: (id: string, slot?: number) => void;
  close: () => void;
};

const profiles = ["Studio portrait", "Muse portrait"];
const examples = [
  { id: "muse", name: "Muse", image: "/images/4.webp", detail: "Womenswear" },
  { id: "studio", name: "Studio", image: "/images/studio.webp", detail: "Menswear" },
];

// Portraits are prepared outside the app. An empty slot leaves its
// wardrobe available through the matching sample.
export function Models({ chosen, choose, items, localPhoto, together, close }: Props) {
  function portrait(id: string, name: string, image: string, slot?: number) {
    return (
      <button
        key={id}
        type="button"
        className="modelSelect"
        onClick={() => choose(id, slot)}
        aria-pressed={chosen === id}
      >
        <span className="modelHead">
          <img src={image} alt="" />
        </span>
        {name}
        {chosen === id && <Check size={18} />}
      </button>
    );
  }
  return (
    <Sheet title="Choose a model" onClose={close}>
      <div className="models">
        {items.map(({ slot, revision }) =>
          portrait(
            revision,
            profiles[slot],
            "/api/models/" + slot + "/" + encodeURIComponent(revision),
            slot,
          ),
        )}
        {localPhoto && portrait("local", "My photo on this device", localPhoto)}
        <div className="modelExamples">
          {examples.map(({ id, name, image, detail }) => (
            <button type="button" key={id} onClick={() => choose(id)} aria-pressed={chosen === id}>
              <img src={image} alt="" />
              <b>{name}</b>
              <small>{detail}</small>
              {chosen === id && (
                <span className="modelCheck">
                  <Check size={16} />
                </span>
              )}
            </button>
          ))}
        </div>
        <p>Switching models keeps each person’s outfit. Full-photo try-ons use a paid AI request.</p>
        {together && (
          <button type="button" className="outline block" onClick={together}>
            Dress both together
          </button>
        )}
      </div>
    </Sheet>
  );
}
