/**
 * Based on the discussion at https://github.com/expressive-code/expressive-code/issues/153#issuecomment-2282218684
 */
import { definePlugin } from "@expressive-code/core";

export function pluginLanguageBadge() {
	return definePlugin({
		name: "Language Badge",
		baseStyles: () => `
      .frame:not(.has-title, .is-terminal) > pre[data-language]::before {
        position: absolute;
        inset-inline-start: 0.75rem;
        inset-block-start: 0.75rem;
        max-inline-size: calc(100% - 10rem);
        overflow: hidden;
        text-overflow: ellipsis;
        content: attr(data-language);
        font-family: "JetBrains Mono Variable", ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace;
        font-size: 0.75rem;
        font-weight: 650;
        text-transform: uppercase;
        color: var(--muted);
        pointer-events: none;
      }
    `,
	});
}
