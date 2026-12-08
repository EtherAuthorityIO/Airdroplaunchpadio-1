import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { EditorContent, useEditor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { TableKit } from '@tiptap/extension-table';
import { AlertCircle, Bold, Check, Eye, FileText, Heading2, Italic, Link2, List, ListOrdered, LoaderCircle, Paperclip, Save, Table2, Trash2, Underline } from 'lucide-react';
import {
  getGetAdminOfficialInformationQueryKey,
  getGetPublicOfficialInformationQueryKey,
  useCompleteAdminOfficialRoadmapUpload,
  useCreateAdminOfficialRoadmapUpload,
  useDeleteAdminOfficialRoadmap,
  useGetAdminOfficialInformation,
  useUpdateAdminOfficialAirdropDetails,
  useUpdateAdminOfficialRoadmap,
  useUpdateAdminOfficialTokenDetails,
} from '@workspace/api-client-react';
import { safeErrorDetails } from '@/lib/error-feedback';
import { AdminGuidance } from '@/components/admin-guidance';

type Feedback = { type: 'success' | 'error'; message: string; details?: string } | null;
const MAX_PDF_BYTES = 20 * 1024 * 1024;
const editorExtensions = [
  StarterKit.configure({
    heading: { levels: [2, 3] },
    code: false,
    codeBlock: false,
    link: {
      openOnClick: false,
      autolink: true,
      protocols: ['http', 'https', 'mailto'],
      defaultProtocol: 'https',
      HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
      isAllowedUri: (url, context) => /^(https?:|mailto:|\/(?!\/))/i.test(url) && context.defaultValidate(url),
    },
  }),
  TableKit.configure({ table: { resizable: false } }),
];

function DraftReadOnly({ html, label }: { html: string; label: string }) {
  const editor = useEditor({ extensions: editorExtensions, content: html || '', editable: false, immediatelyRender: true, editorProps: { attributes: { class: 'official-prose official-draft-preview', 'aria-label': `${label} draft preview` } } });
  useEffect(() => {
    if (editor && editor.getHTML() !== (html || '')) editor.commands.setContent(html || '', { emitUpdate: false });
  }, [editor, html]);
  if (!editor) return <div className="skeleton h-32 rounded-xl" />;
  return <div className="rounded-xl border border-border bg-background p-4 sm:p-6"><EditorContent editor={editor} /></div>;
}

function RichContentEditor({ value, onChange, label, testId }: { value: string; onChange: (html: string) => void; label: string; testId: string }) {
  const changeRef = useRef(onChange);
  const [linkError, setLinkError] = useState('');
  changeRef.current = onChange;
  const editor = useEditor({
    extensions: editorExtensions,
    content: value,
    immediatelyRender: true,
    editorProps: { attributes: { class: 'official-prose min-h-[220px] outline-none', role: 'textbox', 'aria-label': label, 'aria-multiline': 'true', 'data-testid': testId } },
    onUpdate: ({ editor: current }) => changeRef.current(current.getHTML()),
  });
  useEffect(() => {
    if (editor && editor.getHTML() !== (value || '')) editor.commands.setContent(value || '', { emitUpdate: false });
  }, [editor, value]);
  if (!editor) return <div role="status" className="skeleton h-56 rounded-b-xl" />;
  const tools = [
    { name: 'Bold', icon: Bold, active: editor.isActive('bold'), run: () => editor.chain().focus().toggleBold().run() },
    { name: 'Italic', icon: Italic, active: editor.isActive('italic'), run: () => editor.chain().focus().toggleItalic().run() },
    { name: 'Underline', icon: Underline, active: editor.isActive('underline'), run: () => editor.chain().focus().toggleUnderline().run() },
    { name: 'Heading', icon: Heading2, active: editor.isActive('heading'), run: () => editor.chain().focus().toggleHeading({ level: 2 }).run() },
    { name: 'Bulleted list', icon: List, active: editor.isActive('bulletList'), run: () => editor.chain().focus().toggleBulletList().run() },
    { name: 'Numbered list', icon: ListOrdered, active: editor.isActive('orderedList'), run: () => editor.chain().focus().toggleOrderedList().run() },
    { name: 'Insert table', icon: Table2, active: editor.isActive('table'), run: () => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() },
    { name: 'Hyperlink', icon: Link2, active: editor.isActive('link'), run: () => {
      const current = editor.getAttributes('link').href as string | undefined;
      const url = window.prompt('Enter an https://, http:// or mailto: link', current ?? 'https://');
      if (url === null) return;
      if (!url.trim()) {
        editor.chain().focus().extendMarkRange('link').unsetLink().run();
        setLinkError('');
      } else if (/^(https?:\/\/|mailto:)/i.test(url.trim())) {
        const chain = editor.chain().focus();
        if (editor.state.selection.empty && !editor.isActive('link')) {
          chain.insertContent({ type: 'text', text: url.trim(), marks: [{ type: 'link', attrs: { href: url.trim() } }] }).run();
        } else {
          chain.extendMarkRange('link').setLink({ href: url.trim() }).run();
        }
        setLinkError('');
      } else {
        setLinkError('Use a complete http://, https:// or mailto: link.');
      }
    } },
  ];
  return <div className="overflow-hidden rounded-xl border border-border bg-background">
    <div className="flex flex-wrap gap-1 border-b border-border bg-secondary/35 p-2" role="toolbar" aria-label={`${label} formatting`}>
      {tools.map(({ name, icon: Icon, active, run }) => <button key={name} type="button" title={name} aria-label={name} aria-pressed={active} onMouseDown={(event) => event.preventDefault()} onClick={run} className={`grid h-9 w-9 place-items-center rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? 'bg-[#17302f] text-[#ced14e]' : 'text-foreground/75 hover:bg-secondary'}`} data-testid={`${testId}-tool-${name.toLowerCase().replaceAll(' ', '-')}`}><Icon className="h-4 w-4" /></button>)}
    </div>
    <div className="max-h-[460px] min-h-[240px] overflow-y-auto p-4 sm:p-6"><EditorContent editor={editor} /></div>
    {linkError && <p role="alert" className="border-t border-destructive/20 px-4 py-2 text-xs text-destructive">{linkError}</p>}
    <div className="border-t border-border/70 px-4 py-2 font-mono text-[9px] text-muted-foreground">Supports headings, paragraphs, emphasis, lists, tables and hyperlinks</div>
  </div>;
}

function ContentSection({ name, title, active, value, onActive, onValue, onSave, onDelete, pending, feedback, preview, onPreview }: {
  name: 'token' | 'airdrop'; title: string; active: boolean; value: string; onActive: (value: boolean) => void;
  onValue: (value: string) => void; onSave: () => void; onDelete: () => void; pending: boolean; feedback: Feedback;
  preview: boolean; onPreview: () => void;
}) {
  return <section className="rounded-2xl border border-border/80 bg-card p-4 sm:p-5" data-testid={`admin-official-${name}-editor`}>
    <header className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div><p className="font-mono text-[9px] uppercase tracking-[.16em] text-primary">Official content</p><h3 className="font-display mt-1 text-xl font-bold">{title}</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">Draft changes stay private until saved. The public page only receives published content.</p></div>
      <label className="inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold">
        <input type="checkbox" checked={active} onChange={(event) => onActive(event.target.checked)} className="accent-primary" data-testid={`toggle-official-${name}-active`} />
        {active ? 'Published' : 'Hidden'}
      </label>
    </header>
    <RichContentEditor value={value} onChange={onValue} label={`${title} content`} testId={`editor-official-${name}`} />
    {preview && <div className="mt-4" data-testid={`preview-official-${name}`}><p className="mb-2 font-mono text-[9px] uppercase tracking-[.16em] text-primary">Unsaved preview · admin only</p><DraftReadOnly html={value} label={title} /></div>}
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onPreview} aria-expanded={preview} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3.5 text-xs font-semibold hover:bg-secondary" data-testid={`button-preview-official-${name}`}><Eye className="h-4 w-4" />{preview ? 'Close preview' : 'Preview draft'}</button>
        {(value.trim() || active) && <button type="button" onClick={onDelete} disabled={pending} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-destructive/25 px-3.5 text-xs font-semibold text-destructive hover:bg-destructive/5 disabled:opacity-50" data-testid={`button-delete-official-${name}`}><Trash2 className="h-4 w-4" />Delete content</button>}
      </div>
      <button type="button" onClick={onSave} disabled={pending} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-4 text-xs font-bold text-primary-foreground disabled:opacity-50" data-testid={`button-save-official-${name}`}>{pending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{pending ? 'Saving…' : `Save ${active ? 'and publish' : 'as hidden'}`}</button>
    </div>
    {feedback && <div role={feedback.type === 'error' ? 'alert' : 'status'} className={`mt-3 rounded-lg border p-3 text-xs ${feedback.type === 'error' ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'border-primary/20 bg-primary/5 text-primary'}`} data-testid={`status-official-${name}-${feedback.type}`}><p>{feedback.message}</p>{feedback.details && <p className="mt-1 break-words">{feedback.details}</p>}</div>}
  </section>;
}

export default function OfficialInformationAdmin() {
  const client = useQueryClient();
  const admin = useGetAdminOfficialInformation({ query: { queryKey: getGetAdminOfficialInformationQueryKey() } });
  const updateToken = useUpdateAdminOfficialTokenDetails();
  const updateAirdrop = useUpdateAdminOfficialAirdropDetails();
  const updateRoadmap = useUpdateAdminOfficialRoadmap();
  const deleteRoadmap = useDeleteAdminOfficialRoadmap();
  const createUpload = useCreateAdminOfficialRoadmapUpload();
  const completeUpload = useCompleteAdminOfficialRoadmapUpload();
  const [tokenHtml, setTokenHtml] = useState('');
  const [airdropHtml, setAirdropHtml] = useState('');
  const [tokenActive, setTokenActive] = useState(false);
  const [airdropActive, setAirdropActive] = useState(false);
  const [roadmapTitle, setRoadmapTitle] = useState('');
  const [roadmapActive, setRoadmapActive] = useState(false);
  const [preview, setPreview] = useState<'token' | 'airdrop' | null>(null);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [copied, setCopied] = useState(false);
  const [copyMessage, setCopyMessage] = useState('');
  const [uploading, setUploading] = useState(false);
  const initializedVersion = useRef<number | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const data = admin.data;
    if (!data || initializedVersion.current === data.version) return;
    initializedVersion.current = data.version;
    setTokenHtml(data.tokenDetailsHtml);
    setAirdropHtml(data.airdropDetailsHtml);
    setTokenActive(data.tokenDetailsIsActive);
    setAirdropActive(data.airdropDetailsIsActive);
    setRoadmapTitle(data.roadmapTitle);
    setRoadmapActive(data.roadmapIsActive);
  }, [admin.data]);

  const refresh = async () => Promise.all([
    client.invalidateQueries({ queryKey: getGetAdminOfficialInformationQueryKey() }),
    client.invalidateQueries({ queryKey: getGetPublicOfficialInformationQueryKey() }),
  ]);
  const reportError = (message: string, error: unknown) => {
    setCopied(false);
    setCopyMessage('');
    setFeedback({ type: 'error', message, details: safeErrorDetails(error) });
  };
  const reportSuccess = (message: string) => setFeedback({ type: 'success', message });
  const copyError = async () => {
    if (!feedback || feedback.type !== 'error') return;
    try {
      await navigator.clipboard.writeText([feedback.message, feedback.details].filter(Boolean).join('\n'));
      setCopied(true); setCopyMessage('Error details copied.');
    } catch {
      setCopied(false); setCopyMessage('Clipboard unavailable. Select the error details above to copy them.');
    }
  };
  const copyLoadError = async () => {
    try {
      await navigator.clipboard.writeText(safeErrorDetails(admin.error));
      setCopyMessage('Error details copied.');
    } catch {
      setCopyMessage('Clipboard unavailable. Select the error details above to copy them.');
    }
  };
  const saveToken = () => {
    if (!admin.data) return;
    updateToken.mutate({ data: { html: tokenHtml, isActive: tokenActive, expectedVersion: admin.data.version } }, {
      onSuccess: async () => { await refresh(); reportSuccess(tokenActive ? 'Token information saved and published.' : 'Token information saved and hidden.'); },
      onError: (error) => reportError('Token information could not be saved.', error),
    });
  };
  const deleteToken = () => {
    if (!admin.data || !window.confirm('Delete the saved official token information?')) return;
    updateToken.mutate({ data: { html: '', isActive: false, expectedVersion: admin.data.version } }, {
      onSuccess: async () => { await refresh(); reportSuccess('Token information removed.'); },
      onError: (error) => reportError('Token information could not be removed.', error),
    });
  };
  const saveAirdrop = () => {
    if (!admin.data) return;
    updateAirdrop.mutate({ data: { html: airdropHtml, isActive: airdropActive, expectedVersion: admin.data.version } }, {
      onSuccess: async () => { await refresh(); reportSuccess(airdropActive ? 'Airdrop information saved and published.' : 'Airdrop information saved and hidden.'); },
      onError: (error) => reportError('Airdrop information could not be saved.', error),
    });
  };
  const deleteAirdrop = () => {
    if (!admin.data || !window.confirm('Delete the saved official airdrop information?')) return;
    updateAirdrop.mutate({ data: { html: '', isActive: false, expectedVersion: admin.data.version } }, {
      onSuccess: async () => { await refresh(); reportSuccess('Airdrop information removed.'); },
      onError: (error) => reportError('Airdrop information could not be removed.', error),
    });
  };
  const saveRoadmap = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!admin.data) return;
    updateRoadmap.mutate({ data: { title: roadmapTitle.trim(), isActive: roadmapActive, expectedVersion: admin.data.version } }, {
      onSuccess: async () => { await refresh(); reportSuccess('Roadmap settings saved.'); },
      onError: (error) => reportError('Roadmap settings could not be saved.', error),
    });
  };
  const uploadPdf = async (file?: File) => {
    if (!file || !admin.data) return;
    if ((file.type && file.type !== 'application/pdf') || !file.name.toLowerCase().endsWith('.pdf')) {
      reportError('Choose a PDF document. The server also verifies the PDF signature before attaching it.', new Error('Selected file is not a PDF.'));
      return;
    }
    if (file.size < 1 || file.size > MAX_PDF_BYTES) {
      reportError('The PDF must be 20 MB or smaller.', new Error(`Selected file size: ${file.size} bytes.`));
      return;
    }
    if (!roadmapTitle.trim()) {
      reportError('Enter a roadmap title before uploading the PDF.', new Error('Roadmap title is required.'));
      return;
    }
    setUploading(true);
    setFeedback(null);
    try {
      const upload = await createUpload.mutateAsync({ data: { fileName: file.name, contentType: 'application/pdf', size: file.size } });
      const response = await fetch(upload.uploadURL, { method: 'PUT', headers: { 'Content-Type': 'application/pdf' }, body: file });
      if (!response.ok) throw new Error(`Storage upload failed with status ${response.status}.`);
      await completeUpload.mutateAsync({ uploadId: upload.uploadId, data: { title: roadmapTitle.trim(), expectedVersion: admin.data.version } });
      await refresh();
      reportSuccess('Roadmap PDF uploaded and attached. The server verified its PDF signature.');
    } catch (error) {
      reportError('Roadmap PDF upload could not be completed. Existing published information is unchanged.', error);
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  };
  const removeRoadmap = () => {
    if (!admin.data || !window.confirm('Remove the current roadmap PDF?')) return;
    deleteRoadmap.mutate({ data: { expectedVersion: admin.data.version } }, {
      onSuccess: async () => { await refresh(); reportSuccess('Roadmap PDF removed.'); },
      onError: (error) => reportError('Roadmap PDF could not be removed.', error),
    });
  };

  return <section className="mt-8 overflow-hidden rounded-2xl border border-card-border bg-card shadow-sm" data-testid="section-admin-official-information">
    <header className="bg-[#173f45] px-5 py-6 text-[#f3f4e8] sm:px-7">
      <p className="font-mono text-[10px] uppercase tracking-[.18em] text-[#b5d7c8]">Official campaign / publishing desk</p>
      <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
        <div><h2 className="font-display text-2xl font-bold sm:text-3xl">Official information CMS</h2><p className="mt-2 max-w-2xl text-sm leading-6 text-[#d0e1d8]">Manage the public roadmap and official token and airdrop information. Changes use the current version and only published sections appear to visitors.</p></div>
        {admin.data && <span className="rounded-full border border-white/20 bg-white/5 px-3 py-1.5 font-mono text-[10px] text-[#e1e7df]" data-testid="status-official-information-version">Version {admin.data.version}</span>}
      </div>
    </header>
    <div className="px-4 pt-4 sm:px-6">
      <AdminGuidance
        purpose="Edit the official token, airdrop, and roadmap information maintained by the publishing team."
        scope="Published sections and roadmap settings are shown on the public Official Information destination; drafts remain private until their publish state is enabled."
        confirm="Save each content section or roadmap settings separately. Upload or remove the roadmap PDF with its own action; the interface reports success only after the API completes."
      />
    </div>
    {admin.isLoading ? <div role="status" aria-label="Loading official information settings" className="space-y-4 p-5"><div className="skeleton h-24 rounded-xl" /><div className="skeleton h-56 rounded-xl" /><div className="skeleton h-56 rounded-xl" /></div>
      : admin.isError || !admin.data ? <div role="alert" className="p-5 text-sm text-destructive" data-testid="error-admin-official-information"><AlertCircle className="mr-2 inline h-4 w-4" />Official information settings could not load. <button type="button" onClick={() => void admin.refetch()} className="font-semibold underline" data-testid="button-retry-admin-official-information">Retry</button><p className="mt-2 break-words font-mono text-[10px]" data-testid="details-admin-official-information-error">{safeErrorDetails(admin.error)}</p><button type="button" onClick={() => void copyLoadError()} className="mt-2 rounded-md border border-destructive/25 px-2.5 py-1.5 text-xs font-semibold" data-testid="button-copy-admin-official-info-load-error">Copy details</button>{copyMessage && <p role="status" className="mt-1 text-[10px]">{copyMessage}</p>}</div>
        : <div className="space-y-5 p-4 sm:p-6">
          <section className="rounded-2xl border border-border/80 bg-background/50 p-4 sm:p-5" data-testid="admin-official-roadmap">
            <div className="mb-4 flex items-start gap-3"><span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary"><FileText className="h-5 w-5" /></span><div><h3 className="font-display text-xl font-bold">Roadmap PDF</h3><p className="mt-1 text-xs leading-5 text-muted-foreground">PDF only · up to 20 MB · the server checks the PDF signature before publishing.</p></div></div>
            <form onSubmit={saveRoadmap} className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" data-testid="form-official-roadmap">
              <label className="block text-xs font-semibold text-muted-foreground">Roadmap title<input required maxLength={180} value={roadmapTitle} onChange={(event) => setRoadmapTitle(event.target.value)} className="blog-input mt-1.5" data-testid="input-official-roadmap-title" /></label>
              <label className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-border px-3 text-xs font-semibold"><input type="checkbox" checked={roadmapActive} onChange={(event) => setRoadmapActive(event.target.checked)} className="accent-primary" data-testid="toggle-official-roadmap-active" />{roadmapActive ? 'Published' : 'Hidden'}</label>
              <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
                <button type="submit" disabled={updateRoadmap.isPending || !roadmapTitle.trim()} className="blog-btn-primary" data-testid="button-save-official-roadmap">{updateRoadmap.isPending ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}{updateRoadmap.isPending ? 'Saving…' : 'Save roadmap settings'}</button>
                <input ref={fileInput} type="file" accept="application/pdf,.pdf" className="sr-only" onChange={(event) => void uploadPdf(event.target.files?.[0])} data-testid="input-official-roadmap-pdf" />
                <button type="button" disabled={uploading || createUpload.isPending || completeUpload.isPending} onClick={() => fileInput.current?.click()} className="blog-btn" data-testid="button-upload-official-roadmap">{uploading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <Paperclip className="h-4 w-4" />}{uploading ? 'Uploading…' : admin.data.roadmapFileName ? 'Replace PDF' : 'Choose PDF'}</button>
              </div>
            </form>
            {admin.data.roadmapFileName && <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-3">
              <div className="flex min-w-0 items-center gap-3"><span className="grid h-9 w-9 place-items-center rounded-lg bg-secondary text-primary"><FileText className="h-4 w-4" /></span><span className="min-w-0"><span className="block truncate text-xs font-bold">{admin.data.roadmapFileName}</span><span className="mt-1 block font-mono text-[9px] text-muted-foreground">Admin-only preview</span></span></div>
              <div className="flex flex-wrap gap-2">
                {admin.data.roadmapPreviewUrl && <a href={admin.data.roadmapPreviewUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-semibold hover:bg-secondary" data-testid="link-admin-roadmap-preview"><Eye className="h-3.5 w-3.5" />Preview PDF</a>}
                <button type="button" onClick={removeRoadmap} disabled={deleteRoadmap.isPending} className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-destructive/25 px-3 text-xs font-semibold text-destructive hover:bg-destructive/5 disabled:opacity-50" data-testid="button-remove-official-roadmap">{deleteRoadmap.isPending ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}{deleteRoadmap.isPending ? 'Removing…' : 'Remove PDF'}</button>
              </div>
            </div>}
          </section>
          <ContentSection name="token" title="Token information" active={tokenActive} value={tokenHtml} onActive={setTokenActive} onValue={setTokenHtml} onSave={saveToken} onDelete={deleteToken} pending={updateToken.isPending} feedback={feedback?.type === 'error' && feedback.message.startsWith('Token') ? feedback : null} preview={preview === 'token'} onPreview={() => setPreview(preview === 'token' ? null : 'token')} />
          <ContentSection name="airdrop" title="Airdrop information" active={airdropActive} value={airdropHtml} onActive={setAirdropActive} onValue={setAirdropHtml} onSave={saveAirdrop} onDelete={deleteAirdrop} pending={updateAirdrop.isPending} feedback={feedback?.type === 'error' && feedback.message.startsWith('Airdrop') ? feedback : null} preview={preview === 'airdrop'} onPreview={() => setPreview(preview === 'airdrop' ? null : 'airdrop')} />
          {feedback && <div role={feedback.type === 'error' ? 'alert' : 'status'} className={`rounded-xl border p-4 text-xs ${feedback.type === 'error' ? 'border-destructive/30 bg-destructive/5 text-destructive' : 'border-primary/20 bg-primary/5 text-primary'}`} data-testid={`status-admin-official-information-${feedback.type}`}>
            <p className="font-semibold">{feedback.message}</p>{feedback.details && <p className="mt-1 break-words font-mono text-[10px]">{feedback.details}</p>}
            {feedback.type === 'error' && <><button type="button" onClick={() => void copyError()} className="mt-3 inline-flex items-center gap-1.5 rounded-md border border-destructive/25 px-2.5 py-1.5 font-semibold" data-testid="button-copy-admin-official-info-error"><Check className="h-3 w-3" />{copied ? 'Copied' : 'Copy details'}</button>{copyMessage && <p role="status" className="mt-1">{copyMessage}</p>}</>}
          </div>}
        </div>}
  </section>;
}
