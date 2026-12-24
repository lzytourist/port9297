"use client";

/**
 * A plain monospace text editor. Tab inserts two spaces instead of leaving the field,
 * which is what people expect when editing code.
 */
export default function CodeEditor(props: {
  value: string;
  onChange?: (value: string) => void;
  readOnly?: boolean;
  ariaLabel: string;
  rows?: number;
}) {
  return (
    <textarea
      className="code-editor"
      aria-label={props.ariaLabel}
      value={props.value}
      readOnly={props.readOnly}
      rows={props.rows ?? 20}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      onChange={(e) => props.onChange?.(e.target.value)}
      onKeyDown={(e) => {
        if (e.key !== "Tab" || props.readOnly || e.shiftKey) return;
        e.preventDefault();
        const el = e.currentTarget;
        const { selectionStart: start, selectionEnd: end, value } = el;
        const next = `${value.slice(0, start)}  ${value.slice(end)}`;
        props.onChange?.(next);
        requestAnimationFrame(() => {
          el.selectionStart = el.selectionEnd = start + 2;
        });
      }}
    />
  );
}
