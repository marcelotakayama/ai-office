import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { remarkDestaques, remarkQuebras } from './vault.ts';

// Imagens externas não são carregadas: abrir uma conversa ou nota não deve avisar site nenhum.
export function Texto({ children, quebras }: { children: string; quebras?: boolean }) {
  return (
    <div className="md">
      <Markdown
        remarkPlugins={quebras ? [remarkGfm, remarkDestaques, remarkQuebras] : [remarkGfm, remarkDestaques]}
        components={{
          img: ({ src, alt }) => {
            const [url, largura] = String(src ?? '').split('#');
            if (!url?.startsWith('/api/anexos/')) return <em>[imagem{alt ? `: ${alt}` : ''}]</em>;
            return <img src={url} alt={alt ?? ''} loading="lazy" style={largura ? { width: Number(largura) } : undefined} />;
          },
          a: ({ href, children }) => {
            if (href === '#marcado') return <mark>{children}</mark>;
            if (href === '#sem-nota') return <span className="sem-nota" title="Esta nota não existe no vault">{children}</span>;
            if (href?.startsWith('#/')) return <a href={href}>{children}</a>;
            return /^https?:/.test(href ?? '') ? <a href={href} target="_blank" rel="noreferrer noopener">{children}</a> : <span>{children}</span>;
          },
        }}
      >
        {children}
      </Markdown>
    </div>
  );
}
