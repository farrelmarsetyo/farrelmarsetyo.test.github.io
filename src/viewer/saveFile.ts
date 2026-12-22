/**
 * saveFile.ts: hands a file made in the browser (the viewer's picture) to the
 * visitor as a download.
 * Farrel: you do not need to open this folder.
 */

/** Starts the browser's "save file" for `blob` under `fileName`. Nothing is sent anywhere. */
export function saveBlob(blob: Blob, fileName: string): void {
  if (typeof document === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  // The browser has taken the file by the next task; let go of the memory a little later.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
