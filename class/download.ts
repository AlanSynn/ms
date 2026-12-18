// Saves a file through the browser's downloads. utils/project.ts has the app's
// copy; importing it would bring the whole project model into this small page.
export const downloadBlob = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  // Safari starts the download after this task; revoking at once can cancel it.
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
};
