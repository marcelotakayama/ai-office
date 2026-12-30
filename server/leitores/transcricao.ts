// Interpreta uma linha do .jsonl de conversa. O formato é interno do Claude Code e muda
// entre versões: linha desconhecida é ignorada, nunca é erro.
import { mascarar } from '../mascarar.ts';

export type Evento =
  | { tipo: 'titulo'; titulo: string; manual: boolean }
  | {
      tipo: 'mensagem';
      quando: string | null;
      cwd: string | null;
      branch: string | null;
      entrada: string | null;
      slug: string | null;
      partes: { papel: 'voce' | 'claude' | 'ferramenta'; texto: string }[];
    };

const LIMITE = 20_000;
const cortar = (t: string) => (t.length > LIMITE ? `${t.slice(0, LIMITE)}\n\n[mensagem cortada]` : t);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

const entidades = (t: string) =>
  t.replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#34;', '"').replaceAll('&#39;', "'").replaceAll('&amp;', '&');

/** Tira do texto do usuário as marcações que o Claude Code acrescenta. */
export function limparEntrada(texto: string): string {
  if (/^\s*<(task-notification|local-command-stdout|local-command-caveat)/.test(texto)) return '';
  if (/^\s*<wake\s/.test(texto)) {
    // Conversas de projeto do app de desktop: a fala vem dentro de <message from="human">.
    const falas = [...texto.matchAll(/<message\b([^>]*)>([\s\S]*?)<\/message>/g)]
      .filter((m) => /\bfrom="human"/.test(m[1]!) && /\btrigger="true"/.test(m[1]!));
    return falas.map((m) => entidades(m[2]!).trim()).filter(Boolean).join('\n\n');
  }
  const comando = /<command-name>([^<]*)<\/command-name>/.exec(texto);
  if (comando) {
    const args = /<command-args>([\s\S]*?)<\/command-args>/.exec(texto)?.[1] ?? '';
    return `${comando[1]} ${args}`.trim();
  }
  return texto
    .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
    .replace(/<\/?pasted_content[^>]*>/g, '')
    .trim();
}

export function resumoFerramenta(nome: string, entrada: unknown): string {
  const e = (entrada ?? {}) as Record<string, unknown>;
  const detalhe =
    str(e.description) ?? str(e.file_path) ?? str(e.pattern) ?? str(e.skill) ?? str(e.query) ?? str(e.command) ?? '';
  const linha = detalhe.replace(/\s+/g, ' ').slice(0, 160);
  return linha ? `${nome}: ${linha}` : nome;
}

const INUTIL =
  /^\{"type":"(?!ai-title|custom-title|user|assistant)/;

export function interpretarLinha(linha: string, subagente = false): Evento | null {
  if (!linha || INUTIL.test(linha.slice(0, 40))) return null;
  let o: Record<string, any>;
  try {
    o = JSON.parse(linha);
  } catch {
    return null;
  }
  if (o.type === 'ai-title' || o.type === 'custom-title') {
    const titulo = str(o.aiTitle) ?? str(o.customTitle) ?? str(o.title);
    return titulo ? { tipo: 'titulo', titulo: mascarar(titulo), manual: o.type === 'custom-title' } : null;
  }
  if (o.type !== 'user' && o.type !== 'assistant') return null;
  if (o.isMeta || o.isCompactSummary || (o.isSidechain && !subagente)) return null;

  const conteudo = o.message?.content;
  const blocos: any[] = typeof conteudo === 'string' ? [{ type: 'text', text: conteudo }] : Array.isArray(conteudo) ? conteudo : [];
  const partes: { papel: 'voce' | 'claude' | 'ferramenta'; texto: string }[] = [];
  for (const b of blocos) {
    if (b?.type === 'text' && typeof b.text === 'string') {
      const texto = o.type === 'user' ? limparEntrada(b.text) : b.text.trim();
      if (texto) partes.push({ papel: o.type === 'user' ? 'voce' : 'claude', texto: mascarar(cortar(texto)) });
    } else if (b?.type === 'image' && o.type === 'user') partes.push({ papel: 'voce', texto: '[imagem]' });
    else if (b?.type === 'tool_use') {
      partes.push({ papel: 'ferramenta', texto: mascarar(resumoFerramenta(String(b.name), b.input)) });
    }
  }
  return {
    tipo: 'mensagem',
    quando: str(o.timestamp),
    cwd: str(o.cwd),
    branch: str(o.gitBranch),
    entrada: str(o.entrypoint),
    slug: str(o.slug),
    partes,
  };
}
