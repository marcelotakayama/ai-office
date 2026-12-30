// Converte a sintaxe própria do Obsidian em Markdown comum, para o mesmo leitor dos outros painéis.
import type { Nota } from '../../compartilhado/tipos.ts';
import { rotas } from './rotas.ts';

const IMAGEM = /\.(png|jpe?g|gif|webp|svg)$/i;

/** Aplica `f` fora de blocos e trechos de código. */
function foraDeCodigo(t: string, f: (t: string) => string): string {
  return t.split(/(```[\s\S]*?(?:```|$)|`[^`\n]*`)/).map((p, i) => (i % 2 ? p : f(p))).join('');
}
const escapar = (t: string) => t.replace(/([\\[\]*_`<>|])/g, '\\$1');

export function paraMarkdown(corpo: string, nota: Pick<Nota, 'links' | 'imagens'>): string {
  return foraDeCodigo(corpo, (t) =>
    t
      .replace(/%%[\s\S]*?%%/g, '')
      .replace(/==([^=\n]+)==/g, '[$1](#marcado)')
      .replace(/(!?)\[\[([^\]|#\\]*)(#[^\]|\\]*)?(?:\\?\|([^\]]*))?\]\]/g, (_, bang: string, alvoBruto: string, secao = '', apelido?: string) => {
        const alvo = alvoBruto.trim();
        if (bang && nota.imagens[alvo]) return `![${escapar(alvo)}](/api/anexos/${nota.imagens[alvo]}${/^\d+/.test(apelido ?? '') ? `#${parseInt(apelido!, 10)}` : ''})`;
        if (bang && IMAGEM.test(alvo)) return `*(imagem não encontrada: ${escapar(alvo)})*`;
        const texto = escapar(apelido?.trim() || (alvo ? alvo.split('/').at(-1)! : secao.replace(/^#+/, '')));
        return nota.links[alvo] ? `[${texto}](${rotas.nota(nota.links[alvo])})` : `[${texto}](#sem-nota)`;
      }),
  );
}

export interface Pasta { nome: string; caminho: string; total: number; pastas: Pasta[] }

/** Árvore de pastas a partir dos caminhos das notas, com o total de notas em cada uma. */
export function montarArvore(caminhos: string[]): Pasta[] {
  const raiz: Pasta = { nome: '', caminho: '', total: 0, pastas: [] };
  for (const c of caminhos) {
    let atual = raiz;
    for (const nome of c.split('/').filter(Boolean)) {
      let p = atual.pastas.find((x) => x.nome === nome);
      if (!p) atual.pastas.push((p = { nome, caminho: atual.caminho ? `${atual.caminho}/${nome}` : nome, total: 0, pastas: [] }));
      p.total++;
      atual = p;
    }
  }
  const ordenar = (p: Pasta) => {
    p.pastas.sort((a, b) => a.nome.localeCompare(b.nome));
    p.pastas.forEach(ordenar);
  };
  ordenar(raiz);
  return raiz.pastas;
}

/** Destaques do Obsidian: "> [!dica]- Título" vira atributos que o leitor desenha como caixa. */
export function remarkDestaques() {
  return (arvore: any) => {
    const andar = (n: any) => {
      if (n.type === 'blockquote') {
        const texto = n.children[0]?.type === 'paragraph' ? n.children[0].children[0] : null;
        const m = texto?.type === 'text' ? /^\[!([\w-]+)\]([+-]?)[ \t]*/.exec(texto.value) : null;
        if (m) {
          const par = n.children[0];
          texto.value = texto.value.slice(m[0].length);
          // O título é só a primeira linha; o resto do parágrafo continua como conteúdo.
          const titulo: any[] = [];
          const resto: any[] = [];
          let passou = false;
          for (const f of par.children) {
            if (passou) resto.push(f);
            else if (f.type === 'break') passou = true;
            else if (f.type === 'text' && f.value.includes('\n')) {
              const i = f.value.indexOf('\n');
              if (i) titulo.push({ ...f, value: f.value.slice(0, i) });
              if (i + 1 < f.value.length) resto.push({ ...f, value: f.value.slice(i + 1) });
              passou = true;
            } else if (f.type !== 'text' || f.value) titulo.push(f);
          }
          const tipo = m[1]!.toLowerCase();
          if (!titulo.length) titulo.push({ type: 'text', value: tipo[0]!.toUpperCase() + tipo.slice(1) });
          n.children = [
            { type: 'paragraph', data: { hName: m[2] ? 'summary' : 'p', hProperties: { className: ['destaque-titulo'] } }, children: titulo },
            ...(resto.length ? [{ ...par, children: resto }] : []),
            ...n.children.slice(1),
          ];
          n.data = { hName: m[2] ? 'details' : 'div', hProperties: { className: ['destaque', `d-${tipo}`], ...(m[2] === '+' ? { open: true } : {}) } };
        }
      }
      n.children?.forEach(andar);
    };
    andar(arvore);
  };
}

/** No Obsidian, e no que a pessoa digita, uma quebra de linha simples aparece como quebra. */
export function remarkQuebras() {
  return (arvore: any) => {
    const andar = (n: any) => {
      if (!n.children) return;
      n.children = n.children.flatMap((f: any) =>
        f.type === 'text' && f.value.includes('\n')
          ? f.value.split('\n').flatMap((v: string, i: number) => [...(i ? [{ type: 'break' }] : []), ...(v ? [{ type: 'text', value: v }] : [])])
          : [f]);
      n.children.forEach(andar);
    };
    andar(arvore);
  };
}
