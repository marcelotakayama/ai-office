import { GRUPO_CONTA } from '../../compartilhado/equipe.ts';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { parse } from 'yaml';
import type { TipoDocumento } from '../../compartilhado/tipos.ts';
import type { Acesso } from '../acesso.ts';
import { type Anexo, EXT_IMAGEM, idAnexo } from '../vault.ts';

export interface DocumentoLido {
  id: string;
  tipo: TipoDocumento;
  titulo: string;
  descricao: string;
  grupo: string;
  invocacao: string | null;
  caminho: string;
  mtime: number;
  corpo: string;
  conversa: string | null;
  pasta: string | null;
  propriedades: Record<string, unknown>;
}

export const idDe = (texto: string) => createHash('sha256').update(texto.toLowerCase()).digest('hex').slice(0, 16);

export function separarFrontmatter(texto: string): { dados: Record<string, unknown>; corpo: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(texto);
  if (!m) return { dados: {}, corpo: texto };
  const corpo = texto.slice(m[0].length);
  try {
    const dados = parse(m[1]!);
    return { dados: dados && typeof dados === 'object' ? dados : {}, corpo };
  } catch {
    // Há skills com YAML inválido (dois-pontos sem aspas): aproveita as linhas simples.
    const dados: Record<string, unknown> = {};
    for (const l of m[1]!.split(/\r?\n/)) {
      const c = /^([\w-]+):\s+(.+)$/.exec(l);
      if (c) dados[c[1]!] = c[2]!.replace(/^(["'])(.*)\1$/, '$2');
    }
    return { dados, corpo };
  }
}

const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const primeiroTitulo = (corpo: string) => /^#\s+(.+)$/m.exec(corpo)?.[1]?.trim() ?? '';

/** Primeira linha de texto corrido da nota, sem marcação. */
export function resumir(corpo: string): string {
  const linha = corpo.replace(/%%[\s\S]*?%%/g, '').split(/\r?\n/).map((l) => l.trim())
    .find((l) => l && !/^(#|---|\||```|!\[|>\s*\[!)/.test(l)) ?? '';
  return linha.replace(/!?\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/^[>\-*\d.\s]+|[*`_]/g, '').slice(0, 160);
}

export class LeitorDocumentos {
  acesso: Acesso;
  claude: string;
  vault: string | null;
  #lidos = new Map<string, { mtime: number; dados: Record<string, unknown>; corpo: string }>();

  constructor(acesso: Acesso, claude: string, vault: string | null) {
    this.acesso = acesso;
    this.claude = claude;
    this.vault = vault;
  }

  async #ler(
    caminho: string,
    montar: (d: Record<string, unknown>, corpo: string) => Partial<DocumentoLido> & Pick<DocumentoLido, 'tipo' | 'titulo' | 'grupo'>,
  ): Promise<DocumentoLido[]> {
    const info = await this.acesso.info(caminho);
    if (!info) return [];
    // Só abre de novo o que mudou: no Google Drive cada leitura custa.
    let lido = this.#lidos.get(caminho);
    if (lido?.mtime !== info.mtime) this.#lidos.set(caminho, (lido = { mtime: info.mtime, ...separarFrontmatter(await this.acesso.texto(caminho)) }));
    const { dados, corpo } = lido!;
    return [
      { id: idDe(caminho), descricao: '', invocacao: null, conversa: null, pasta: null, propriedades: {}, caminho, mtime: info.mtime, corpo, ...montar(dados, corpo) },
    ];
  }

  /** `donas`: skills criadas pela pessoa em meio às do Claude; vão para o grupo dela, com id que não depende da pasta. */
  async #skills(pasta: string, grupo: string, prefixo: string, donas?: Set<string>): Promise<DocumentoLido[]> {
    const saida: DocumentoLido[] = [];
    for (const i of await this.acesso.nomes(pasta)) {
      if (!i.pasta || i.nome.startsWith('.') || i.nome === 'synced') continue;
      saida.push(
        ...(await this.#ler(path.join(pasta, i.nome, 'SKILL.md'), (d) => {
          const nome = texto(d.name) || i.nome;
          const dona = donas?.has(i.nome) || grupo === GRUPO_CONTA;
          return {
            tipo: 'habilidade', titulo: nome, ...(dona ? { id: idDe(`conta:${nome}`) } : {}),
            descricao: texto(d.description), grupo: dona ? GRUPO_CONTA : grupo, invocacao: `/${prefixo}${nome}`,
          };
        })),
      );
    }
    return saida;
  }

  async #comandos(pasta: string, grupo: string, prefixo: string): Promise<DocumentoLido[]> {
    const saida: DocumentoLido[] = [];
    for (const arq of await this.acesso.arquivos(pasta, '.md')) {
      const nome = path.basename(arq, '.md');
      saida.push(
        ...(await this.#ler(arq, (d) => ({
          tipo: 'habilidade',
          titulo: nome,
          descricao: texto(d.description),
          grupo,
          invocacao: `/${prefixo}${nome}${d['argument-hint'] ? ` ${String(d['argument-hint'])}` : ''}`,
        }))),
      );
    }
    return saida;
  }

  async #json(caminho: string): Promise<any> {
    try {
      return JSON.parse(await this.acesso.texto(caminho));
    } catch {
      return null;
    }
  }

  async #plugin(pasta: string, nome: string, grupo: string): Promise<DocumentoLido[]> {
    return [
      ...(await this.#skills(path.join(pasta, 'skills'), grupo, `${nome}:`)),
      ...(await this.#comandos(path.join(pasta, 'commands'), grupo, `${nome}:`)),
    ];
  }

  async habilidades(projetos: string[]): Promise<DocumentoLido[]> {
    const c = this.claude;
    const saida = [
      ...(await this.#skills(path.join(c, 'skills'), 'Suas skills', '')),
      ...(await this.#comandos(path.join(c, 'commands'), 'Seus comandos', '')),
    ];
    for (const conta of await this.acesso.nomes(path.join(c, 'skills', 'synced'))) {
      if (!conta.pasta) continue;
      const pasta = path.join(c, 'skills', 'synced', conta.nome);
      const lista = (await this.#json(path.join(pasta, 'manifest.json')))?.skills;
      const donas = new Set<string>((Array.isArray(lista) ? lista : []).filter((s) => s?.isOwn === true).map((s) => String(s.name)));
      saida.push(...(await this.#skills(pasta, 'Skills do Claude', 'anthropic-skills:', donas)));
    }
    const instalados = (await this.#json(path.join(c, 'plugins', 'installed_plugins.json')))?.plugins ?? {};
    for (const [chave, versoes] of Object.entries<any>(instalados)) {
      const pasta = Array.isArray(versoes) ? versoes.at(-1)?.installPath : null;
      if (typeof pasta !== 'string') continue;
      // Um plugin instalado fora de ~/.claude/plugins não está na lista permitida: fica de fora.
      saida.push(...(await this.#plugin(pasta, chave.split('@')[0]!, 'Plugins').catch(() => [])));
    }
    const sinc = path.join(c, 'plugins', 'synced');
    for (const conta of await this.acesso.nomes(sinc)) {
      if (!conta.pasta || conta.nome.startsWith('.')) continue;
      for (const p of await this.acesso.nomes(path.join(sinc, conta.nome))) {
        if (!p.pasta || p.nome.startsWith('.')) continue;
        const pasta = path.join(sinc, conta.nome, p.nome);
        const nome = texto((await this.#json(path.join(pasta, '.claude-plugin', 'plugin.json')))?.name) || p.nome.replace(/~.*$/, '');
        const meta = await this.#json(`${pasta}.meta.json`);
        saida.push(...(await this.#plugin(pasta, nome, meta?.marketplace_kind === 'account_uploads' ? GRUPO_CONTA : 'Plugins')));
      }
    }
    for (const p of projetos) {
      const grupo = `Projeto ${path.basename(p)}`;
      saida.push(...(await this.#skills(path.join(p, '.claude', 'skills'), grupo, '')));
      saida.push(...(await this.#comandos(path.join(p, '.claude', 'commands'), grupo, '')));
    }
    return saida;
  }

  /** `pastas` liga o nome da pasta em ~/.claude/projects ao nome do projeto. */
  async memorias(pastas: Map<string, string>, projetos: string[]): Promise<DocumentoLido[]> {
    const saida: DocumentoLido[] = [];
    const base = path.join(this.claude, 'projects');
    for (const p of await this.acesso.nomes(base)) {
      if (!p.pasta) continue;
      const grupo = `Memórias: ${pastas.get(p.nome) ?? p.nome}`;
      for (const arq of await this.acesso.arquivos(path.join(base, p.nome, 'memory'), '.md')) {
        saida.push(
          ...(await this.#ler(arq, (d) => ({
            tipo: 'memoria',
            titulo: texto(d.name) || path.basename(arq, '.md'),
            descricao: texto(d.description),
            grupo,
          }))),
        );
      }
    }
    const instrucoes: [string, string][] = [[path.join(this.claude, 'CLAUDE.md'), 'CLAUDE.md global']];
    for (const p of projetos) instrucoes.push([path.join(p, 'CLAUDE.md'), `CLAUDE.md de ${path.basename(p)}`]);
    for (const [arq, titulo] of instrucoes) {
      saida.push(...(await this.#ler(arq, (_, c) => ({ tipo: 'memoria', titulo, descricao: primeiroTitulo(c), grupo: 'Instruções' }))));
    }
    return saida;
  }

  async notasDoVault(): Promise<{ notas: DocumentoLido[]; anexos: Anexo[] }> {
    if (!this.vault) return { notas: [], anexos: [] };
    const vault = this.vault;
    const notas: DocumentoLido[] = [];
    for (const arq of await this.acesso.arquivos(vault, '.md')) {
      const partes = path.relative(vault, arq).split(path.sep);
      const nome = path.basename(arq, '.md');
      notas.push(
        ...(await this.#ler(arq, (d, c) => ({
          tipo: 'nota',
          titulo: nome === '_index' ? `Visão geral de ${partes.at(-2) ?? 'vault'}` : nome,
          descricao: resumir(c),
          grupo: partes.length > 1 ? partes[0]! : 'Raiz do vault',
          pasta: partes.slice(0, -1).join('/'),
          propriedades: d,
        }))),
      );
    }
    const anexos = (await this.acesso.arquivos(vault, ...Object.keys(EXT_IMAGEM)))
      .map((caminho) => ({ id: idAnexo(caminho), caminho, rel: path.relative(vault, caminho).replaceAll('\\', '/') }));
    return { notas, anexos };
  }

  /** `slugs` liga o apelido de uma conversa ao id dela. */
  async planos(conversas: Set<string>, slugs: Map<string, string>): Promise<DocumentoLido[]> {
    const base = path.join(this.claude, 'plans');
    const saida: DocumentoLido[] = [];
    for (const arq of await this.acesso.arquivos(base, '.md')) {
      const id = /[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/.exec(path.relative(base, arq))?.[0];
      const conversa = id && conversas.has(id) ? id : (slugs.get(path.basename(arq, '.md')) ?? null);
      saida.push(
        ...(await this.#ler(arq, (_, c) => ({
          tipo: 'plano',
          titulo: primeiroTitulo(c).replace(/^Plano:\s*/i, '') || path.basename(arq, '.md'),
          grupo: 'Planos',
          conversa,
        }))),
      );
    }
    return saida;
  }
}
