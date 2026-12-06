import { useEffect, useRef, useState, type ReactNode } from 'react';
import { EditorContent, useEditor, useEditorState } from '@tiptap/react';
import type { Editor } from '@tiptap/react';
import {
  AlignCenter, AlignJustify, AlignLeft, AlignRight, Bold, Columns3, Film, Heading1, Heading2, Heading3, ImagePlus, Italic, Link2, List, ListOrdered,
  Minus, Palette, Pilcrow, Quote, Redo2, Rows3, Strikethrough, Table2, Trash2, Underline, Undo2, Unlink, X,
} from 'lucide-react';
import type { BlogMedia } from '@workspace/api-client-react';
import { blogExtensions } from './editor-extensions';
import { normalizeLink, toEmbedUrl } from './blog-utils';
import { Callout } from './feedback';
import { PHASE_LABEL, type UploadState } from './use-blog-media-upload';

const SWATCHES = [
  { name: 'Ink', value: '#1f2e31' }, { name: 'Harbour teal', value: '#367069' }, { name: 'Deep teal', value: '#17302f' },
  { name: 'Olive signal', value: '#7a7c12' }, { name: 'Ochre', value: '#a7701c' }, { name: 'Brick', value: '#b63545' }, { name: 'Slate', value: '#5c6e70' },
];

type Panel = null | 'link' | 'video' | 'image' | 'color';

function ToolButton({ label, active, disabled, onClick, children, testId }: { label: string; active?: boolean; disabled?: boolean; onClick: () => void; children: ReactNode; testId?: string }) {
  return <button type="button" title={label} aria-label={label} aria-pressed={active ?? undefined} disabled={disabled} onMouseDown={(event) => event.preventDefault()} onClick={onClick}
    className={`grid h-8 w-8 shrink-0 place-items-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-30 ${active ? 'bg-[#17302f] text-[#ced14e]' : 'text-foreground/75 hover:bg-secondary hover:text-foreground'}`}
    data-testid={testId}>{children}</button>;
}
const Sep = () => <span className="mx-1 h-5 w-px shrink-0 bg-border" aria-hidden="true" />;

export interface RichEditorProps {
  initialHtml: string;
  onChange: (html: string) => void;
  onUploadImage: (file: File) => Promise<BlogMedia | null>;
  uploadState: UploadState;
  uploadBusy: boolean;
  error?: string;
}

export default function RichEditor({ initialHtml, onChange, onUploadImage, uploadState, uploadBusy, error }: RichEditorProps) {
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const editor = useEditor({
    extensions: blogExtensions,
    content: initialHtml || '',
    immediatelyRender: true,
    editorProps: { attributes: { class: 'blog-prose blog-editor-surface', 'aria-label': 'Article content', 'aria-multiline': 'true', role: 'textbox', 'data-testid': 'editor-content' } },
    onUpdate: ({ editor: instance }) => onChangeRef.current(instance.getHTML()),
  });
  if (!editor) return null;
  return <EditorFrame editor={editor} onUploadImage={onUploadImage} uploadState={uploadState} uploadBusy={uploadBusy} error={error} />;
}

function EditorFrame({ editor, onUploadImage, uploadState, uploadBusy, error }: { editor: Editor } & Omit<RichEditorProps, 'initialHtml' | 'onChange'>) {
  const [panel, setPanel] = useState<Panel>(null);
  const [linkValue, setLinkValue] = useState('');
  const [videoValue, setVideoValue] = useState('');
  const [imageAlt, setImageAlt] = useState('');
  const [imageCaption, setImageCaption] = useState('');
  const [customColor, setCustomColor] = useState('#367069');
  const [panelError, setPanelError] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const s = useEditorState({
    editor,
    selector: ({ editor: ed }) => ({
      h1: ed.isActive('heading', { level: 1 }), h2: ed.isActive('heading', { level: 2 }), h3: ed.isActive('heading', { level: 3 }), p: ed.isActive('paragraph'),
      bold: ed.isActive('bold'), italic: ed.isActive('italic'), underline: ed.isActive('underline'), strike: ed.isActive('strike'),
      left: ed.isActive({ textAlign: 'left' }), center: ed.isActive({ textAlign: 'center' }), right: ed.isActive({ textAlign: 'right' }), justify: ed.isActive({ textAlign: 'justify' }),
      bullet: ed.isActive('bulletList'), ordered: ed.isActive('orderedList'), quote: ed.isActive('blockquote'), link: ed.isActive('link'), table: ed.isActive('table'),
      color: (ed.getAttributes('textStyle').color as string | undefined) ?? '', undo: ed.can().undo(), redo: ed.can().redo(),
      words: ed.state.doc.textContent.trim() ? ed.state.doc.textContent.trim().split(/\s+/).length : 0,
    }),
  });

  useEffect(() => { if (panel !== 'link') return; setLinkValue((editor.getAttributes('link').href as string | undefined) ?? ''); }, [panel, editor]);
  const toggle = (next: Panel) => { setPanelError(''); setPanel((current) => current === next ? null : next); };
  const chain = () => editor.chain().focus();

  const applyLink = () => {
    if (!linkValue.trim()) { chain().extendMarkRange('link').unsetLink().run(); setPanel(null); return; }
    const href = normalizeLink(linkValue);
    if (!href) { setPanelError('Use an https://, http:// or mailto: link.'); return; }
    if (editor.state.selection.empty && !editor.isActive('link')) chain().insertContent({ type: 'text', text: linkValue.trim(), marks: [{ type: 'link', attrs: { href } }] }).run();
    else chain().extendMarkRange('link').setLink({ href }).run();
    setPanel(null);
  };
  const applyVideo = () => {
    const src = toEmbedUrl(videoValue);
    if (!src) { setPanelError('Paste a YouTube or Vimeo video link, e.g. https://youtu.be/… or https://vimeo.com/123456789'); return; }
    chain().insertVideoEmbed({ src }).run();
    setVideoValue(''); setPanel(null);
  };
  const pickImage = async (file: File | undefined) => {
    if (!file) return;
    const media = await onUploadImage(file);
    if (fileRef.current) fileRef.current.value = '';
    if (!media) return;
    chain().insertFigure({ src: media.url, alt: imageAlt.trim() || media.name.replace(/\.[a-z0-9]+$/i, ''), caption: imageCaption.trim(), width: media.width, height: media.height }).run();
    setImageAlt(''); setImageCaption(''); setPanel(null);
  };
  const blockValue = s.h1 ? 'h1' : s.h2 ? 'h2' : s.h3 ? 'h3' : 'p';

  return <div className={`overflow-hidden rounded-2xl border bg-card transition-colors focus-within:border-primary/60 ${error ? 'border-destructive/60' : 'border-card-border'}`}>
    <div role="toolbar" aria-label="Formatting" className="sticky top-0 z-10 flex items-center gap-0.5 overflow-x-auto border-b border-border/80 bg-[#f6f9f7]/95 px-2 py-1.5 backdrop-blur">
      <ToolButton label="Undo" disabled={!s.undo} onClick={() => chain().undo().run()} testId="tool-undo"><Undo2 className="h-4 w-4" /></ToolButton>
      <ToolButton label="Redo" disabled={!s.redo} onClick={() => chain().redo().run()} testId="tool-redo"><Redo2 className="h-4 w-4" /></ToolButton>
      <Sep />
      <ToolButton label="Paragraph" active={blockValue === 'p'} onClick={() => chain().setParagraph().run()} testId="tool-paragraph"><Pilcrow className="h-4 w-4" /></ToolButton>
      <ToolButton label="Heading 1" active={s.h1} onClick={() => chain().toggleHeading({ level: 1 }).run()} testId="tool-h1"><Heading1 className="h-4 w-4" /></ToolButton>
      <ToolButton label="Heading 2" active={s.h2} onClick={() => chain().toggleHeading({ level: 2 }).run()} testId="tool-h2"><Heading2 className="h-4 w-4" /></ToolButton>
      <ToolButton label="Heading 3" active={s.h3} onClick={() => chain().toggleHeading({ level: 3 }).run()} testId="tool-h3"><Heading3 className="h-4 w-4" /></ToolButton>
      <Sep />
      <ToolButton label="Bold" active={s.bold} onClick={() => chain().toggleBold().run()} testId="tool-bold"><Bold className="h-4 w-4" /></ToolButton>
      <ToolButton label="Italic" active={s.italic} onClick={() => chain().toggleItalic().run()} testId="tool-italic"><Italic className="h-4 w-4" /></ToolButton>
      <ToolButton label="Underline" active={s.underline} onClick={() => chain().toggleUnderline().run()} testId="tool-underline"><Underline className="h-4 w-4" /></ToolButton>
      <ToolButton label="Strikethrough" active={s.strike} onClick={() => chain().toggleStrike().run()} testId="tool-strike"><Strikethrough className="h-4 w-4" /></ToolButton>
      <ToolButton label="Text colour" active={panel === 'color' || Boolean(s.color)} onClick={() => toggle('color')} testId="tool-color"><span className="relative"><Palette className="h-4 w-4" /><span className="absolute -bottom-1 left-0 right-0 h-0.5 rounded" style={{ background: s.color || 'transparent' }} /></span></ToolButton>
      <Sep />
      <ToolButton label="Align left" active={s.left} onClick={() => chain().setTextAlign('left').run()} testId="tool-align-left"><AlignLeft className="h-4 w-4" /></ToolButton>
      <ToolButton label="Align centre" active={s.center} onClick={() => chain().setTextAlign('center').run()} testId="tool-align-center"><AlignCenter className="h-4 w-4" /></ToolButton>
      <ToolButton label="Align right" active={s.right} onClick={() => chain().setTextAlign('right').run()} testId="tool-align-right"><AlignRight className="h-4 w-4" /></ToolButton>
      <ToolButton label="Justify" active={s.justify} onClick={() => chain().setTextAlign('justify').run()} testId="tool-align-justify"><AlignJustify className="h-4 w-4" /></ToolButton>
      <Sep />
      <ToolButton label="Bulleted list" active={s.bullet} onClick={() => chain().toggleBulletList().run()} testId="tool-bullet"><List className="h-4 w-4" /></ToolButton>
      <ToolButton label="Numbered list" active={s.ordered} onClick={() => chain().toggleOrderedList().run()} testId="tool-ordered"><ListOrdered className="h-4 w-4" /></ToolButton>
      <ToolButton label="Blockquote" active={s.quote} onClick={() => chain().toggleBlockquote().run()} testId="tool-quote"><Quote className="h-4 w-4" /></ToolButton>
      <ToolButton label="Horizontal separator" onClick={() => chain().setHorizontalRule().run()} testId="tool-hr"><Minus className="h-4 w-4" /></ToolButton>
      <Sep />
      <ToolButton label="Link" active={s.link || panel === 'link'} onClick={() => toggle('link')} testId="tool-link"><Link2 className="h-4 w-4" /></ToolButton>
      {s.link && <ToolButton label="Remove link" onClick={() => chain().extendMarkRange('link').unsetLink().run()} testId="tool-unlink"><Unlink className="h-4 w-4" /></ToolButton>}
      <ToolButton label="Insert image with caption" active={panel === 'image'} onClick={() => toggle('image')} testId="tool-image"><ImagePlus className="h-4 w-4" /></ToolButton>
      <ToolButton label="Embed YouTube or Vimeo video" active={panel === 'video'} onClick={() => toggle('video')} testId="tool-video"><Film className="h-4 w-4" /></ToolButton>
      <ToolButton label="Insert table" onClick={() => chain().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} testId="tool-table"><Table2 className="h-4 w-4" /></ToolButton>
      {s.table && <>
        <ToolButton label="Add row below" onClick={() => chain().addRowAfter().run()} testId="tool-row-add"><Rows3 className="h-4 w-4" /></ToolButton>
        <ToolButton label="Add column right" onClick={() => chain().addColumnAfter().run()} testId="tool-col-add"><Columns3 className="h-4 w-4" /></ToolButton>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => chain().deleteRow().run()} className="h-8 shrink-0 rounded-md px-2 text-[10px] font-semibold hover:bg-secondary">− Row</button>
        <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => chain().deleteColumn().run()} className="h-8 shrink-0 rounded-md px-2 text-[10px] font-semibold hover:bg-secondary">− Col</button>
        <ToolButton label="Delete table" onClick={() => chain().deleteTable().run()} testId="tool-table-delete"><Trash2 className="h-4 w-4" /></ToolButton>
      </>}
    </div>

    {panel && <div className="blog-panel-in border-b border-border/80 bg-[#fbfcf8] px-3 py-3">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {panel === 'link' && <form onSubmit={(e) => { e.preventDefault(); applyLink(); }} className="flex flex-wrap items-end gap-2">
            <label className="min-w-[220px] flex-1 text-[11px] font-semibold text-muted-foreground">Link address<input autoFocus value={linkValue} onChange={(e) => setLinkValue(e.target.value)} placeholder="https://project.example/docs" className="blog-input mt-1" data-testid="input-editor-link" /></label>
            <button type="submit" className="blog-btn-primary" data-testid="button-apply-link">{linkValue.trim() ? 'Apply link' : 'Remove link'}</button>
            <p className="w-full text-[10px] text-muted-foreground">External links open in a new tab with rel=“noopener nofollow”. Select text first to link it, or the address is inserted as text.</p>
          </form>}
          {panel === 'video' && <form onSubmit={(e) => { e.preventDefault(); applyVideo(); }} className="flex flex-wrap items-end gap-2">
            <label className="min-w-[220px] flex-1 text-[11px] font-semibold text-muted-foreground">YouTube or Vimeo link<input autoFocus value={videoValue} onChange={(e) => setVideoValue(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" className="blog-input mt-1" data-testid="input-editor-video" /></label>
            <button type="submit" className="blog-btn-primary" data-testid="button-insert-video">Embed video</button>
            <p className="w-full text-[10px] text-muted-foreground">Converted to a privacy-enhanced youtube-nocookie.com or player.vimeo.com embed. Other providers are not supported.</p>
          </form>}
          {panel === 'image' && <div className="grid gap-2 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
            <label className="text-[11px] font-semibold text-muted-foreground">Alt text (describes the image)<input value={imageAlt} onChange={(e) => setImageAlt(e.target.value)} maxLength={200} placeholder="Screenshot of the claim page" className="blog-input mt-1" data-testid="input-image-alt" /></label>
            <label className="text-[11px] font-semibold text-muted-foreground">Caption (editable later)<input value={imageCaption} onChange={(e) => setImageCaption(e.target.value)} maxLength={300} placeholder="Optional caption" className="blog-input mt-1" data-testid="input-image-caption" /></label>
            <button type="button" disabled={uploadBusy} onClick={() => fileRef.current?.click()} className="blog-btn-primary" data-testid="button-choose-inline-image">{uploadBusy ? PHASE_LABEL[uploadState.phase] : 'Choose image…'}</button>
            <input ref={fileRef} type="file" accept="image/webp,image/png,image/jpeg" className="sr-only" tabIndex={-1} onChange={(e) => void pickImage(e.target.files?.[0])} data-testid="input-inline-image-file" />
            <p className="text-[10px] text-muted-foreground sm:col-span-3">WebP, PNG or JPG · up to 5 MB · max 40 megapixels. Recommended width 1200–1600 px. The image is stored with this post and verified before insertion.</p>
          </div>}
          {panel === 'color' && <div className="flex flex-wrap items-center gap-2">
            {SWATCHES.map((sw) => <button key={sw.value} type="button" title={sw.name} aria-label={`${sw.name} text`} onMouseDown={(e) => e.preventDefault()} onClick={() => chain().setColor(sw.value).run()} className={`h-7 w-7 rounded-full border-2 transition-transform hover:scale-110 ${s.color === sw.value ? 'border-[#ced14e] ring-2 ring-[#17302f]' : 'border-white shadow'}`} style={{ background: sw.value }} />)}
            <label className="ml-1 inline-flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">Custom<input type="color" value={customColor} onChange={(e) => setCustomColor(e.target.value)} className="h-7 w-9 cursor-pointer rounded border border-border bg-transparent" /></label>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => chain().setColor(customColor).run()} className="h-7 rounded-md border border-border px-2 text-[11px] font-semibold hover:bg-secondary">Apply</button>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => chain().unsetColor().run()} className="h-7 rounded-md px-2 text-[11px] font-semibold text-muted-foreground hover:bg-secondary">Reset colour</button>
          </div>}
          {panelError && <p role="alert" className="mt-2 text-[11px] font-semibold text-destructive">{panelError}</p>}
        </div>
        <button type="button" aria-label="Close panel" onClick={() => setPanel(null)} className="grid h-7 w-7 place-items-center rounded-md text-muted-foreground hover:bg-secondary"><X className="h-4 w-4" /></button>
      </div>
    </div>}

    {uploadState.phase !== 'idle' && (panel === 'image' || uploadState.phase === 'error' || uploadBusy) && <div className="border-b border-border/80 px-3 py-2">
      <Callout tone={uploadState.phase === 'error' ? 'error' : uploadState.phase === 'done' ? 'success' : 'pending'} title={uploadState.phase === 'done' ? uploadState.message : uploadState.message || PHASE_LABEL[uploadState.phase]} details={uploadState.details || undefined} testId="status-inline-upload">{uploadState.warning || undefined}</Callout>
    </div>}

    <div className="max-h-[70vh] min-h-[360px] overflow-y-auto px-5 py-6 sm:px-8"><EditorContent editor={editor} /></div>
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 bg-muted/30 px-4 py-2 font-mono text-[10px] text-muted-foreground">
      <span data-testid="text-word-count">{s.words.toLocaleString()} words · ~{Math.max(1, Math.round(s.words / 220))} min read</span>
      {error ? <span role="alert" className="font-sans text-[11px] font-semibold text-destructive">{error}</span> : <span>Saved as clean HTML; the server sanitises on save.</span>}
    </div>
  </div>;
}
