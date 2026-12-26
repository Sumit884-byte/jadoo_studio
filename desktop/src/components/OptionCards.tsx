import { cn } from "@/lib/utils";
import { ShineBorder } from "./magicui/shine-border";

interface Option<T extends string> {
  id: T;
  label: string;
  description: string;
}

interface Props<T extends string> {
  name: string;
  legend: string;
  value: T;
  options: Option<T>[];
  onChange: (id: T) => void;
  className?: string;
  shine?: boolean;
}

/** Radio group drawn as cards; native inputs keep arrow keys and screen readers working. */
export function OptionCards<T extends string>({
  name,
  legend,
  value,
  options,
  onChange,
  className,
  shine = false,
}: Props<T>) {
  return (
    <fieldset className={cn("grid gap-2", className)}>
      <legend className="sr-only">{legend}</legend>
      {options.map((option) => {
        const active = option.id === value;
        return (
          <label
            key={option.id}
            className={cn(
              "relative flex cursor-pointer flex-col gap-1 rounded-lg border bg-background p-3 transition-colors hover:border-input",
              "has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50",
              active && "border-primary bg-primary/10 hover:border-primary",
            )}
          >
            <input
              type="radio"
              name={name}
              className="sr-only"
              checked={active}
              onChange={() => onChange(option.id)}
            />
            <span className="text-sm font-medium">{option.label}</span>
            <span className="text-xs text-muted-foreground">{option.description}</span>
            {shine && active ? <ShineBorder shineColor={["#6ea0ff", "#4edea3"]} /> : null}
          </label>
        );
      })}
    </fieldset>
  );
}
