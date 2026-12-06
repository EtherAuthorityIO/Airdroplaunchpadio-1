import { Node, mergeAttributes } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import TextAlign from '@tiptap/extension-text-align';
import { Color, TextStyle } from '@tiptap/extension-text-style';
import { TableKit } from '@tiptap/extension-table';
import { isAllowedEmbedSrc, isBlogMediaUrl } from './blog-utils';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    figure: { insertFigure: (attrs: { src: string; alt?: string; caption?: string; width?: number; height?: number }) => ReturnType };
    videoEmbed: { insertVideoEmbed: (attrs: { src: string; title?: string }) => ReturnType };
  }
}

/**
 * Image with an editable caption. Serialises to clean semantic HTML:
 * <figure><img src alt width height><figcaption>…</figcaption></figure>
 */
export const Figure = Node.create({
  name: 'figure',
  group: 'block',
  content: 'inline*',
  draggable: true,
  isolating: true,
  addAttributes() {
    return {
      src: { default: null },
      alt: { default: '' },
      width: { default: null },
      height: { default: null },
    };
  },
  parseHTML() {
    return [
      {
        tag: 'figure',
        contentElement: 'figcaption',
        getAttrs: (node) => {
          const img = (node as HTMLElement).querySelector('img');
          const src = img?.getAttribute('src') ?? '';
          if (!isBlogMediaUrl(src)) return false;
          return { src, alt: img?.getAttribute('alt') ?? '', width: Number(img?.getAttribute('width')) || null, height: Number(img?.getAttribute('height')) || null };
        },
      },
      {
        // A bare image from older content becomes a figure with an empty caption.
        tag: 'img[src]',
        getAttrs: (node) => {
          const src = (node as HTMLElement).getAttribute('src') ?? '';
          return isBlogMediaUrl(src) ? { src, alt: (node as HTMLElement).getAttribute('alt') ?? '' } : false;
        },
      },
    ];
  },
  renderHTML({ node }) {
    const { src, alt, width, height } = node.attrs as { src: string; alt: string; width: number | null; height: number | null };
    const img: Record<string, string> = { src, alt: alt ?? '', loading: 'lazy' };
    if (width) img.width = String(width);
    if (height) img.height = String(height);
    return ['figure', {}, ['img', img], ['figcaption', 0]];
  },
  addCommands() {
    return {
      insertFigure: ({ src, alt = '', caption = '', width, height }) => ({ commands }) => {
        if (!isBlogMediaUrl(src)) return false;
        return commands.insertContent({ type: this.name, attrs: { src, alt, width: width ?? null, height: height ?? null }, content: caption ? [{ type: 'text', text: caption }] : [] });
      },
    };
  },
});

/** YouTube (nocookie) / Vimeo player iframes only. */
export const VideoEmbed = Node.create({
  name: 'videoEmbed',
  group: 'block',
  atom: true,
  draggable: true,
  addAttributes() {
    return { src: { default: null }, title: { default: 'Embedded video' } };
  },
  parseHTML() {
    return [{
      tag: 'iframe[src]',
      getAttrs: (node) => {
        const src = (node as HTMLElement).getAttribute('src') ?? '';
        return isAllowedEmbedSrc(src) ? { src, title: (node as HTMLElement).getAttribute('title') || 'Embedded video' } : false;
      },
    }];
  },
  renderHTML({ node }) {
    return ['div', { class: 'video-embed' }, ['iframe', mergeAttributes({
      src: node.attrs.src, title: node.attrs.title, loading: 'lazy', allowfullscreen: 'true', frameborder: '0',
      allow: 'accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen', referrerpolicy: 'strict-origin-when-cross-origin',
    })]];
  },
  addCommands() {
    return {
      insertVideoEmbed: ({ src, title }) => ({ commands }) => isAllowedEmbedSrc(src)
        ? commands.insertContent({ type: this.name, attrs: { src, title: title || 'Embedded video' } })
        : false,
    };
  },
});

export const blogExtensions = [
  StarterKit.configure({
    heading: { levels: [1, 2, 3] },
    code: false,
    codeBlock: false,
    link: {
      openOnClick: false,
      autolink: true,
      protocols: ['http', 'https', 'mailto'],
      defaultProtocol: 'https',
      HTMLAttributes: { rel: 'noopener noreferrer nofollow', target: '_blank' },
      isAllowedUri: (url, ctx) => /^(https?:|mailto:|\/(?!\/))/i.test(url) && ctx.defaultValidate(url),
    },
  }),
  TextStyle,
  Color,
  TextAlign.configure({ types: ['heading', 'paragraph'] }),
  TableKit.configure({ table: { resizable: false } }),
  Figure,
  VideoEmbed,
];
