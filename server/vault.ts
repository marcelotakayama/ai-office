// Ligações entre as notas do Obsidian: resolve [[links]], imagens e quem cita quem.
import { idDe } from './leitores/documentos.ts';

const chave = (t: string) => t.normalize('NFC').toLowerCase().replaceAll('\\', '/').replace(/^\.?\//, '').trim();
const semExt = (t: string) => t.replace(/\.md$/i, '');

/** Alvos de [[nota]], [[pasta/nota#seção|apelido]] e ![[imagem.png]], sem repetir, fora de código. */
export function extrairLinks(corpo: string): string[] {
  const limpo = corpo.replace(/```[\s\S]*?(?:```|$)/g, '').replace(/`[^`\n]*`/g, '');
  const alvos = [...limpo.matchAll(/\[\[([^\]|#\\]*)(?:#[^\]|\\]*)?(?:\\?\|[^\]]*)?\]\]/g)].map((m) => m[1]!.trim());
  return [...new Set(alvos.filter(Boolean))];
}

export class Resolvedor {
  #porCaminho = new Map<string, string>();
  #porNome = new Map<string, string>();

  /** `itens` liga o caminho dentro do vault ao id. Em nome repetido vale o caminho mais curto, como no Obsidian. */
  constructor(itens: { rel: string; id: string }[]) {
    for (const i of [...itens].sort((a, b) => a.rel.length - b.rel.length || a.rel.localeCompare(b.rel))) {
      const c = semExt(chave(i.rel));
      this.#porCaminho.set(c, i.id);
      // Guarda também os finais do caminho: [[maluvya/_index]] acha Dev/maluvya/_index.
      const partes = c.split('/');
      for (let k = 1; k < partes.length; k++) {
        const fim = partes.slice(k).join('/');
        if (!this.#porNome.has(fim)) this.#porNome.set(fim, i.id);
      }
    }
  }

  achar(alvo: string): string | null {
    const c = semExt(chave(alvo));
    return this.#porCaminho.get(c) ?? this.#porNome.get(c) ?? null;
  }
}

export interface NotaDoVault { id: string; rel: string; corpo: string; propriedades: Record<string, unknown> }
export interface Anexo { id: string; rel: string; caminho: string }

export const EXT_IMAGEM: Record<string, string> = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
};

export const idAnexo = (caminho: string) => idDe(`anexo:${caminho}`);

export class Vault {
  #notas: Resolvedor;
  #anexos: Resolvedor;
  #caminhos: Map<string, string>;
  #citadaPor = new Map<string, Set<string>>();

  constructor(notas: NotaDoVault[], anexos: Anexo[]) {
    this.#notas = new Resolvedor(notas);
    this.#anexos = new Resolvedor(anexos);
    this.#caminhos = new Map(anexos.map((a) => [a.id, a.caminho]));
    for (const n of notas) {
      for (const alvo of extrairLinks(`${n.corpo}\n${JSON.stringify(n.propriedades)}`)) {
        const id = this.#notas.achar(alvo);
        if (!id || id === n.id) continue;
        if (!this.#citadaPor.has(id)) this.#citadaPor.set(id, new Set());
        this.#citadaPor.get(id)!.add(n.id);
      }
    }
  }

  anexo(id: string): string | null {
    return this.#caminhos.get(id) ?? null;
  }

  citadaPor(id: string): string[] {
    return [...(this.#citadaPor.get(id) ?? [])];
  }

  /** Links e imagens de uma nota, já com os ids. O que não existe no vault fica de fora. */
  ligar(corpo: string, propriedades: Record<string, unknown>): { links: Record<string, string>; imagens: Record<string, string> } {
    const links: Record<string, string> = {};
    const imagens: Record<string, string> = {};
    const comuns = [...corpo.matchAll(/!\[[^\]]*\]\(<?([^)>]+)>?\)/g)].map((m) => {
      try {
        return decodeURI(m[1]!);
      } catch {
        return m[1]!;
      }
    });
    for (const alvo of [...extrairLinks(`${corpo}\n${JSON.stringify(propriedades)}`), ...comuns]) {
      const img = this.#anexos.achar(alvo);
      const nota = this.#notas.achar(alvo);
      if (img) imagens[alvo] = img;
      else if (nota) links[alvo] = nota;
    }
    return { links, imagens };
  }
}
