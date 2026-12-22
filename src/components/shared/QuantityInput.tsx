import { useEffect, useState, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";

/**
 * A whole number of at least 1 that can be emptied while it is being typed.
 * Falling back to 1 on every keystroke turned "clear, type 3" into 13.
 */
export function QuantityInput({
  value,
  onValueChange,
  ...props
}: { value: number; onValueChange: (value: number) => void } & Omit<ComponentProps<typeof Input>, "value" | "onChange" | "type">) {
  const [text, setText] = useState(String(value ?? 1));
  useEffect(() => {
    setText((prev) => (parseInt(prev, 10) === value ? prev : String(value ?? 1)));
  }, [value]);
  return (
    <Input
      {...props}
      type="text"
      inputMode="numeric"
      value={text}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const digits = e.target.value.replace(/\D/g, "").slice(0, 5);
        setText(digits);
        const n = parseInt(digits, 10);
        if (n >= 1) onValueChange(n);
      }}
      onBlur={() => setText(String(value ?? 1))}
    />
  );
}
