import { bagStyles } from "./catalog";

type Props = { value: number; onChange: (choice: number) => void };
function Selector({ value, onChange, title, options }: { title: string; options: string[][] } & Props) {
  return (
    <div className="wearOptions" role="group" aria-label={title}>
      <span>{title}</span>
      <div>
        {options.map(([label, description], i) => (
          <button
            key={label}
            type="button"
            title={description}
            aria-label={description}
            aria-pressed={value === i}
            onClick={() => onChange(i)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
export function ClosurePicker(props: Props) {
  return (
    <Selector
      {...props}
      title="Jacket"
      options={[
        ["Open", "Open jacket"],
        ["⅓", "One-third buttoned"],
        ["½", "Half buttoned"],
        ["Full", "Fully buttoned"],
      ]}
    />
  );
}
export function TopPicker(props: Props) {
  return (
    <Selector
      {...props}
      title="Top"
      options={[
        ["Tucked", "Tucked"],
        ["Untucked", "Untucked"],
      ]}
    />
  );
}
export function SockPicker(props: Props) {
  return (
    <Selector
      {...props}
      title="Socks"
      options={[
        ["Upright", "Upright socks"],
        ["Scrunched", "Scrunched socks"],
      ]}
    />
  );
}
export function BagPicker(props: Props) {
  return <Selector {...props} title="Bag" options={bagStyles.map((label) => [label, label])} />;
}
