export async function resizeProjectImage(file: File, kind: 'logo' | 'banner' | 'token_logo' | 'gallery'): Promise<File> {
  const maxEdge = kind === 'logo' || kind === 'token_logo' ? 1024 : kind === 'banner' ? 2400 : 1800;
  if (typeof createImageBitmap !== 'function') {
    throw new Error('This browser cannot prepare image previews. Try a current version of Chrome, Firefox, Safari, or Edge.');
  }

  const bitmap = await createImageBitmap(file);
  try {
    if (bitmap.width <= maxEdge && bitmap.height <= maxEdge) return file;

    const scale = Math.min(maxEdge / bitmap.width, maxEdge / bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new Error('The browser could not prepare this image.');
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (value) => value ? resolve(value) : reject(new Error('The browser could not resize this image.')),
        file.type,
      );
    });
    return new File([blob], file.name, { type: file.type, lastModified: file.lastModified });
  } finally {
    bitmap.close();
  }
}
