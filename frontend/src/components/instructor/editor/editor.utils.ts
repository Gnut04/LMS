export function extractVideoDurationFromFile(file: File): Promise<number | undefined> {
  return new Promise((resolve) => {
    const tempUrl = URL.createObjectURL(file);
    const vid = document.createElement('video');
    vid.preload = 'metadata';
    const cleanup = () => {
      URL.revokeObjectURL(tempUrl);
      vid.removeAttribute('src');
      vid.load();
    };
    vid.onloadedmetadata = () => {
      const dur = Math.round(vid.duration);
      cleanup();
      resolve(Number.isFinite(dur) && dur > 0 ? dur : undefined);
    };
    vid.onerror = () => {
      cleanup();
      resolve(undefined);
    };
    vid.src = tempUrl;
  });
}
