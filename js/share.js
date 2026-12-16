// Hands a file to another app. On iPad this opens the share sheet; where the
// browser cannot share files it becomes an ordinary download.
// Call it straight from a tap with the file already built: Safari only opens
// the share sheet while it still counts the tap as "just happened".

export function makeFile(bytesOrBlob, name, type = 'application/octet-stream') {
  return new File([bytesOrBlob], name, { type });
}

export function canShareFiles(file) {
  try {
    return !!(navigator.canShare && navigator.canShare({ files: [file] }));
  } catch {
    return false;
  }
}

export function download(file) {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function deliver(file) {
  if (canShareFiles(file)) {
    try {
      await navigator.share({ files: [file] });
      return 'shared';
    } catch (err) {
      if (err && err.name === 'AbortError') return 'cancelled';
    }
  }
  download(file);
  return 'downloaded';
}
