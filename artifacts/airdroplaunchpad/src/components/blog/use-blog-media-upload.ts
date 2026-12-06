import { useCallback, useRef, useState } from 'react';
import { useConfirmAdminBlogMedia, useRequestAdminBlogMediaUpload } from '@workspace/api-client-react';
import type { BlogMedia, BlogUploadInputContentType } from '@workspace/api-client-react';
import { checkImageDimensions, checkImageFile, safeErrorDetails } from './blog-utils';

export type UploadPhase = 'idle' | 'checking' | 'requesting' | 'uploading' | 'verifying' | 'done' | 'error';
export type UploadKind = 'banner' | 'inline' | 'social';

export interface UploadState { phase: UploadPhase; message: string; details: string; warning: string; fileName: string }
const IDLE: UploadState = { phase: 'idle', message: '', details: '', warning: '', fileName: '' };

export const PHASE_LABEL: Record<UploadPhase, string> = {
  idle: '', checking: 'Checking image…', requesting: 'Reserving secure upload…', uploading: 'Uploading to storage…', verifying: 'Verifying image on server…', done: 'Uploaded and verified.', error: 'Upload failed.',
};

/** Reads natural dimensions locally so oversized/odd images are caught before upload. */
export function readImageSize(file: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { resolve({ width: img.naturalWidth, height: img.naturalHeight }); URL.revokeObjectURL(url); };
    img.onerror = () => { reject(new Error('This file could not be decoded as an image.')); URL.revokeObjectURL(url); };
    img.src = url;
  });
}

/**
 * request presigned slot → PUT bytes straight to storage (exact Content-Type) → confirm.
 * Confirm decodes the raster server-side and returns the real BlogMedia record.
 */
export function useBlogMediaUpload(kind: UploadKind) {
  const [state, setState] = useState<UploadState>(IDLE);
  const request = useRequestAdminBlogMediaUpload({ mutation: { meta: { suppressGlobalError: true } } });
  const confirm = useConfirmAdminBlogMedia({ mutation: { meta: { suppressGlobalError: true } } });
  const requestRef = useRef(request.mutateAsync);
  requestRef.current = request.mutateAsync;
  const confirmRef = useRef(confirm.mutateAsync);
  confirmRef.current = confirm.mutateAsync;

  const upload = useCallback(async (file: File, getPostId: () => Promise<string | null>): Promise<BlogMedia | null> => {
    const fail = (message: string, details = '') => { setState({ phase: 'error', message, details, warning: '', fileName: file.name }); return null; };
    setState({ ...IDLE, phase: 'checking', message: PHASE_LABEL.checking, fileName: file.name });
    const basic = checkImageFile(file);
    if (!basic.ok) return fail(basic.error ?? 'This file cannot be used.');
    let size: { width: number; height: number };
    try { size = await readImageSize(file); } catch (error) { return fail('This file could not be read as an image.', safeErrorDetails(error)); }
    const dims = checkImageDimensions(size.width, size.height, kind);
    if (!dims.ok) return fail(dims.error ?? 'Image dimensions are not supported.');
    const warning = dims.warning ?? '';

    let postId: string | null;
    try { postId = await getPostId(); } catch (error) { return fail('The draft must be saved before uploading.', safeErrorDetails(error)); }
    if (!postId) return fail('Save the draft first — images are attached to a saved post.');

    try {
      setState((s) => ({ ...s, phase: 'requesting', message: PHASE_LABEL.requesting, warning }));
      const slot = await requestRef.current({ postId, data: { name: file.name.slice(0, 200) || 'image', contentType: file.type as BlogUploadInputContentType, size: file.size } });
      setState((s) => ({ ...s, phase: 'uploading', message: PHASE_LABEL.uploading }));
      const put = await fetch(slot.uploadURL, { method: 'PUT', body: file, headers: { 'Content-Type': file.type } });
      if (!put.ok) return fail('Storage rejected the upload. Nothing was attached to the post.', `Storage responded ${put.status} ${put.statusText}`.trim());
      setState((s) => ({ ...s, phase: 'verifying', message: PHASE_LABEL.verifying }));
      const media = await confirmRef.current({ mediaId: slot.mediaId });
      setState({ phase: 'done', message: `${media.name} uploaded (${media.width}×${media.height}).`, details: '', warning, fileName: file.name });
      return media;
    } catch (error) {
      return fail('The image could not be uploaded or verified.', safeErrorDetails(error));
    }
  }, [kind]);

  const reset = useCallback(() => setState(IDLE), []);
  const busy = state.phase === 'checking' || state.phase === 'requesting' || state.phase === 'uploading' || state.phase === 'verifying';
  return { state, upload, reset, busy };
}
