/** Saves a file through the browser's download. Nothing is stored by the app. */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  // Safari on iOS ignores a click on an <a> that isn't in the document, and revoking the object
  // URL synchronously can race the download starting — so attach, click, detach, then revoke
  // after a long delay: iOS asks the person first and reads the blob only after their tap.
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
