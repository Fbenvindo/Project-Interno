// Campo de texto com rascunho local: digitar não altera o projeto a cada tecla (o que
// redesenharia a folha/planta inteira); o valor é gravado ao sair do campo ou com Enter.
// Esc desfaz o que foi digitado.
import { useEffect, useState, type InputHTMLAttributes } from "react";

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "defaultValue"> & {
  value: string;
  onCommit: (v: string) => void;
};

export function DraftInput({ value, onCommit, onBlur, onKeyDown, ...rest }: Props) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      {...rest}
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={(e) => {
        if (draft !== value) onCommit(draft);
        onBlur?.(e);
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
        if (e.key === "Escape") {
          setDraft(value);
          const t = e.target as HTMLInputElement;
          requestAnimationFrame(() => t.blur());
        }
        onKeyDown?.(e);
      }}
    />
  );
}
