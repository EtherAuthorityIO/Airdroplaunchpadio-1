import { useCallback, useEffect, useRef, useState } from 'react';
import { BarChart3, ExternalLink, Newspaper, PenSquare, Tags } from 'lucide-react';
import { useUser } from '@/lib/app-auth';
import { getListAdminBlogCategoriesQueryKey, useListAdminBlogCategories } from '@workspace/api-client-react';
import PostList from './post-list';
import PostEditor from './post-editor';
import CategoryManager from './category-manager';
import BlogAnalytics from './blog-analytics';
import { AdminGuidance } from '@/components/admin-guidance';

type View = 'posts' | 'categories' | 'analytics';
interface Session { key: number; id: string | null }

/** Admin › Blog Management. Lazy-loaded from the operations panel. */
export default function BlogManagement() {
  const { user } = useUser();
  const [view, setView] = useState<View>('posts');
  const [session, setSession] = useState<Session | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  const nextKey = useRef(1);
  const editorRef = useRef<HTMLDivElement>(null);
  const categories = useListAdminBlogCategories({ query: { queryKey: getListAdminBlogCategoriesQueryKey() } });

  const guard = useCallback((message: string) => !dirtyRef.current || window.confirm(message), []);
  const open = useCallback((id: string | null) => {
    if (session && session.id === id && id !== null) return;
    if (!guard('You have unsaved changes in the open post. Leave without saving?')) return;
    setDirty(false);
    setSession({ key: nextKey.current++, id });
    setCurrentId(id);
    setView('posts');
  }, [guard, session]);
  const close = useCallback(() => {
    if (!guard('Close this post and discard unsaved changes?')) return;
    setDirty(false); setSession(null); setCurrentId(null);
  }, [guard]);

  useEffect(() => { if (session) editorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [session]);
  const defaultAuthor = user?.fullName?.trim() || '';

  return <section className="overflow-hidden rounded-2xl border border-card-border bg-card shadow-sm" data-testid="section-blog-management">
    <header className="relative overflow-hidden bg-[#17302f] text-[#eef3e4]">
      <div className="hero-grid pointer-events-none absolute inset-0" aria-hidden="true" />
      <div className="relative flex flex-wrap items-end justify-between gap-4 p-5 sm:px-6">
        <div>
          <p className="font-mono text-[9px] uppercase tracking-[.18em] text-[#d9dc7a]">Editorial desk · /blog</p>
          <h3 className="font-display mt-1.5 text-2xl font-bold">Blog Management</h3>
          <p className="mt-1 max-w-xl text-xs leading-5 text-[#c9dbd5]">Write guidance that helps cautious participants understand campaigns. Drafts stay private; only published, active posts appear publicly.</p>
        </div>
        <a href="/blog" target="_blank" rel="noopener noreferrer" className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/20 bg-white/5 px-3.5 text-xs font-bold transition hover:bg-white/10" data-testid="link-open-public-blog"><ExternalLink className="h-3.5 w-3.5" />Open public blog</a>
      </div>
      <nav aria-label="Blog management sections" className="relative flex gap-1 overflow-x-auto px-3 sm:px-5">
        {([['posts', 'Posts', Newspaper], ['categories', 'Categories', Tags], ['analytics', 'Analytics', BarChart3]] as const).map(([key, name, Icon]) => <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)} className={`inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-t-xl px-4 text-xs font-bold transition-colors ${view === key ? 'bg-card text-foreground' : 'text-[#c9dbd5] hover:text-white'}`} data-testid={`tab-blog-${key}`}><Icon className="h-3.5 w-3.5" />{name}{key === 'posts' && dirty && <span className="blog-dirty-dot ml-1" aria-label="unsaved changes" />}</button>)}
      </nav>
    </header>
    <div className="px-4 pt-4 sm:px-6">
      <AdminGuidance
        purpose="Manage editorial posts, categories, and blog analytics from one Admin workspace."
        scope="Post status and active state determine the existing public blog output; categories organize posts and analytics are read-only."
        confirm="Save or publish from the post editor after reviewing its draft. Category and analytics views use their own existing controls; unsaved post edits are guarded when leaving."
      />
    </div>

    {/* Editor stays mounted while browsing Categories/Analytics so unsaved edits are never dropped. */}
    <div className={view === 'posts' ? 'grid min-h-[70vh] lg:grid-cols-[340px_minmax(0,1fr)]' : 'hidden'}>
      <div className="border-b border-border/70 lg:max-h-[calc(100dvh-6rem)] lg:border-b-0 lg:border-r lg:sticky lg:top-0">
        <PostList categories={categories.data ?? []} selectedId={currentId} lockedId={dirty ? currentId : null} onSelect={(id) => open(id)} onNew={() => open(null)} />
      </div>
      <div ref={editorRef} className="min-w-0 scroll-mt-4">
        {session ? <PostEditor key={session.key} initialPostId={session.id} categories={categories.data ?? []} defaultAuthor={defaultAuthor}
          onIdAssigned={(id) => setCurrentId(id)} onDirtyChange={setDirty} onClose={close}
          onDeleted={() => { setDirty(false); setSession(null); setCurrentId(null); }} onManageCategories={() => setView('categories')} />
          : <div className="grid h-full min-h-[50vh] place-items-center p-8 text-center" data-testid="blog-editor-idle">
            <div className="max-w-sm">
              <span className="mx-auto grid h-16 w-16 place-items-center rounded-2xl bg-[#ced14e]/25 text-[#17302f]"><PenSquare className="h-7 w-7" /></span>
              <p className="font-display mt-5 text-xl font-bold">Choose a post or start a new one</p>
              <p className="mt-2 text-xs leading-5 text-muted-foreground">The editor saves drafts on demand, uploads banners straight to storage, and previews the exact public template before anything goes live.</p>
              <button type="button" onClick={() => open(null)} className="blog-btn-primary mt-5" data-testid="button-start-new-post"><PenSquare className="h-4 w-4" />New post</button>
            </div>
          </div>}
      </div>
    </div>
    {view === 'categories' && <CategoryManager categories={categories.data ?? []} loading={categories.isLoading} error={categories.isError ? categories.error : null} onRetry={() => void categories.refetch()} />}
    {view === 'analytics' && <BlogAnalytics onOpenPost={(id) => open(id)} />}
  </section>;
}
