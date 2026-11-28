/** Saves a blob through a temporary object URL and an <a download> click. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  // Revoking straight away can cancel the download in some browsers; give it a moment.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** The PRD's file name for a render: cairn-<seed>.png. */
export function renderFileName(seed: number): string {
  return `cairn-${seed >>> 0}.png`;
}
