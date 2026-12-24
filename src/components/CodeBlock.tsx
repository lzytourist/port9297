"use client";

import CopyToClipboard from "@cloudscape-design/components/copy-to-clipboard";

/** A read-only code block with a copy button. */
export default function CodeBlock({ code, label }: { code: string; label: string }) {
  return (
    <div className="code-block">
      <div className="code-block-copy">
        <CopyToClipboard
          variant="icon"
          textToCopy={code}
          copyButtonAriaLabel={`Copy ${label}`}
          copySuccessText={`${label} copied`}
          copyErrorText="Couldn't copy"
        />
      </div>
      <pre aria-label={label}>{code}</pre>
    </div>
  );
}
