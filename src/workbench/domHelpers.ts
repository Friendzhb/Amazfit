export function escapeHtml(raw: string): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderRingSpinnerSvg(
  sizeCls = 'w-3.5 h-3.5',
  colorCls = 'text-amber-400'
): string {
  return `<svg viewBox="0 0 24 24" fill="none" class="ui-ring-spinner ${sizeCls} ${colorCls} shrink-0" aria-hidden="true">
    <circle cx="12" cy="12" r="9" stroke="currentColor" stroke-opacity="0.22" stroke-width="2.5" />
    <path d="M12 3a9 9 0 0 1 8.48 6" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" />
    <path d="M5.64 5.64A9 9 0 0 1 12 3" stroke="currentColor" stroke-opacity="0.45" stroke-width="2.5" stroke-linecap="round" />
  </svg>`;
}

export function downloadTextArtifact(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

/**
 * Updates innerHTML of a container while preserving focused input/select cursor state
 * so live background push streams never interrupt user typing.
 */
export function preserveFocusedInputAcrossRender(
  container: HTMLElement,
  renderFn: () => void
): void {
  const active = document.activeElement;
  let activeId = '';
  let selStart: number | null = null;
  let selEnd: number | null = null;

  if (
    active instanceof HTMLElement &&
    active.id &&
    container.contains(active) &&
    (active instanceof HTMLInputElement ||
      active instanceof HTMLTextAreaElement ||
      active instanceof HTMLSelectElement)
  ) {
    activeId = active.id;
    if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
      try {
        selStart = active.selectionStart;
        selEnd = active.selectionEnd;
      } catch {
        selStart = null;
        selEnd = null;
      }
    }
  }

  renderFn();

  if (activeId) {
    const nextEl = document.getElementById(activeId);
    if (
      nextEl instanceof HTMLInputElement ||
      nextEl instanceof HTMLTextAreaElement ||
      nextEl instanceof HTMLSelectElement
    ) {
      nextEl.focus({ preventScroll: true });
      if (
        (nextEl instanceof HTMLInputElement || nextEl instanceof HTMLTextAreaElement) &&
        selStart !== null &&
        selEnd !== null
      ) {
        try {
          nextEl.setSelectionRange(selStart, selEnd);
        } catch {
          // Ignore input types like password/email where selectionRange may not apply
        }
      }
    }
  }
}
