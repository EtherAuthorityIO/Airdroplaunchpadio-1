import { emitGlobalActionError, safeErrorDetails } from '@/lib/error-feedback';

export async function uploadSignedImage(url: string, file: File, kind: 'logo' | 'banner' | 'token_logo' | 'gallery'): Promise<void> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': file.type },
      body: file,
    });
  } catch (error) {
    const failure = new Error(`${kind} image upload failed: ${safeErrorDetails(error)}`);
    emitGlobalActionError(failure);
    throw failure;
  }
  if (!response.ok) {
    const failure = new Error(`${kind} image upload failed (HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}).`);
    emitGlobalActionError(failure);
    throw failure;
  }
}

export async function uploadSignedProjectDocument(url: string, file: File): Promise<void> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/pdf' },
      body: file,
    });
  } catch (error) {
    const failure = new Error(`Project PDF upload failed: ${safeErrorDetails(error)}`);
    emitGlobalActionError(failure);
    throw failure;
  }
  if (!response.ok) {
    const failure = new Error(`Project PDF upload failed (HTTP ${response.status}${response.statusText ? ` ${response.statusText}` : ''}).`);
    emitGlobalActionError(failure);
    throw failure;
  }
}
