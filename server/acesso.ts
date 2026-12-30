// Única porta de leitura do app. Só expõe funções de leitura, só dentro das pastas
// permitidas, e nunca abre arquivos de credenciais.
import { type FileHandle, open, readdir, readFile, realpath, stat } from 'node:fs/promises';
import path from 'node:path';

const PROIBIDOS = [/^\.credentials/i, /\.key$/i, /\.pem$/i, /^\.env/i, /^id_(rsa|ed25519)/i];

function dentro(raiz: string, alvo: string): boolean {
  const rel = path.relative(raiz, alvo);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

export class Acesso {
  #raizes = new Map<string, { real: string | null; semOcultos: boolean }>();

  /** Com `semOcultos`, nada em pastas ou arquivos começados por ponto pode ser lido por esta raiz. */
  permitir(caminho: string, semOcultos = false): void {
    const p = path.resolve(caminho);
    if (!this.#raizes.has(p)) this.#raizes.set(p, { real: null, semOcultos });
  }

  #cabe(raiz: string, alvo: string, semOcultos: boolean): boolean {
    return dentro(raiz, alvo) && !(semOcultos && path.relative(raiz, alvo).split(path.sep).some((x) => x.startsWith('.')));
  }

  async #conferir(caminho: string): Promise<string> {
    const pedido = path.resolve(caminho);
    if (![...this.#raizes].some(([r, o]) => this.#cabe(r, pedido, o.semOcultos))) throw new Error('Caminho fora das pastas permitidas');
    // O caminho real também precisa estar permitido, para um link não levar a outro lugar.
    const real = await realpath(pedido);
    for (const [r, o] of this.#raizes) o.real ??= await realpath(r).catch(() => null);
    if (![...this.#raizes].some(([r, o]) => this.#cabe(o.real ?? r, real, o.semOcultos))) throw new Error('Caminho fora das pastas permitidas');
    for (const p of [pedido, real]) {
      if (PROIBIDOS.some((x) => x.test(path.basename(p)))) throw new Error('Arquivo de credencial não é lido');
    }
    return real;
  }

  async texto(caminho: string): Promise<string> {
    return (await readFile(await this.#conferir(caminho), 'utf8')).replace(/^\uFEFF/, '');
  }

  async bytes(caminho: string): Promise<Buffer> {
    return readFile(await this.#conferir(caminho));
  }

  async abrir(caminho: string): Promise<FileHandle> {
    return open(await this.#conferir(caminho), 'r');
  }

  /** Lista os nomes de uma pasta; vazia se ela não existir. */
  async nomes(pasta: string): Promise<{ nome: string; pasta: boolean; atalho: boolean }[]> {
    try {
      const itens = await readdir(await this.#conferir(pasta), { withFileTypes: true });
      return await Promise.all(
        itens.map(async (i) => {
          const atalho = i.isSymbolicLink();
          return { nome: i.name, pasta: atalho ? await this.#atalhoParaPasta(path.join(pasta, i.name)) : i.isDirectory(), atalho };
        }),
      );
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw e;
    }
  }

  /** Atalho para fora das pastas permitidas, ou quebrado, conta como inexistente. */
  async #atalhoParaPasta(caminho: string): Promise<boolean> {
    try {
      return (await stat(await this.#conferir(caminho))).isDirectory();
    } catch {
      return false;
    }
  }

  async info(caminho: string): Promise<{ tamanho: number; mtime: number } | null> {
    try {
      const s = await stat(await this.#conferir(caminho));
      return s.isFile() ? { tamanho: s.size, mtime: s.mtimeMs } : null;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw e;
    }
  }

  /** Arquivos com a extensão, em qualquer profundidade, sem entrar em pastas ocultas nem em atalhos. */
  async arquivos(pasta: string, ...exts: string[]): Promise<string[]> {
    const achados: string[] = [];
    for (const i of await this.nomes(pasta)) {
      const p = path.join(pasta, i.nome);
      if (i.pasta) {
        if (!i.nome.startsWith('.') && !i.atalho) achados.push(...(await this.arquivos(p, ...exts)));
      } else if (!i.atalho && exts.includes(path.extname(i.nome).toLowerCase())) achados.push(p);
    }
    return achados;
  }
}
