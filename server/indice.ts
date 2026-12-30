import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import type {
  Conversa, ConversaViva, Documento, DocumentoCompleto, Escritorio, Mensagem, Nota, PaginaConversas, ResultadoBusca,
} from '../compartilhado/tipos.ts';
import type { Acesso } from './acesso.ts';
import { type DocumentoLido, idDe, LeitorDocumentos } from './leitores/documentos.ts';
import { type Evento, interpretarLinha } from './leitores/transcricao.ts';
import { lerSessoesAbertas, type SessaoAberta } from './leitores/vivas.ts';
import { mascarar } from './mascarar.ts';
import { type Anexo, Vault } from './vault.ts';

const VERSAO = 3;
const BLOCO = 4 * 1024 * 1024;

const ESQUEMA = `
create table conversas (
  id text primary key, arquivo text not null unique, pasta text not null, pai text,
  lido integer not null default 0, tamanho integer not null default 0, mtime real not null default 0,
  titulo text, titulo_manual integer not null default 0, primeira text,
  cwd text, branch text, entrada text, slug text, inicio text, fim text,
  mensagens integer not null default 0
);
create index conversas_pai on conversas(pai);
create table mensagens (
  id integer primary key, conversa text not null, papel text not null, texto text not null, quando text
);
create index mensagens_conversa on mensagens(conversa, id);
create virtual table busca_mensagens using fts5(
  texto, content='mensagens', content_rowid='id', tokenize='unicode61 remove_diacritics 2'
);
create trigger mensagens_ai after insert on mensagens begin
  insert into busca_mensagens(rowid, texto) values (new.id, new.texto);
end;
create trigger mensagens_ad after delete on mensagens begin
  insert into busca_mensagens(busca_mensagens, rowid, texto) values ('delete', old.id, old.texto);
end;
create table documentos (
  num integer primary key, id text not null unique, tipo text not null, titulo text not null, descricao text not null,
  grupo text not null, invocacao text, caminho text not null, mtime real not null, corpo text not null, conversa text,
  pasta text, propriedades text not null
);
create virtual table busca_documentos using fts5(
  titulo, descricao, corpo, content='documentos', content_rowid='num', tokenize='unicode61 remove_diacritics 2'
);
create trigger documentos_ai after insert on documentos begin
  insert into busca_documentos(rowid, titulo, descricao, corpo) values (new.num, new.titulo, new.descricao, new.corpo);
end;
create trigger documentos_ad after delete on documentos begin
  insert into busca_documentos(busca_documentos, rowid, titulo, descricao, corpo)
  values ('delete', old.num, old.titulo, old.descricao, old.corpo);
end;
`;

export function abrirBanco(arquivo: string): DatabaseSync {
  if (arquivo !== ':memory:') mkdirSync(path.dirname(arquivo), { recursive: true });
  const db = new DatabaseSync(arquivo);
  db.exec('pragma journal_mode = wal; pragma synchronous = normal;');
  const versao = Number((db.prepare('pragma user_version').get() as { user_version: number }).user_version);
  if (versao !== VERSAO) {
    // O índice é só uma cópia derivada: em mudança de versão, refaz do zero.
    db.exec(`drop table if exists busca_mensagens; drop table if exists busca_documentos;
      drop table if exists mensagens; drop table if exists documentos; drop table if exists conversas;`);
    db.exec(ESQUEMA);
    db.exec(`pragma user_version = ${VERSAO}`);
  }
  return db;
}

/** Transforma o que foi digitado em consulta FTS segura: todas as palavras, por prefixo. */
export function consultaFts(q: string): string {
  return (q.match(/[\p{L}\p{N}]+/gu) ?? []).map((p) => `"${p}"*`).join(' ');
}

/** Conversas abertas pela equipe do próprio AI Office. */
const DA_EQUIPE = `coalesce(entrada, '') = 'ai-office'`;
const AUTOMATICA = `coalesce(entrada, '') like 'sdk%'`;
const NOME = (cwd: string | null) => (cwd ? path.win32.basename(cwd) || cwd : 'Sem pasta');

interface LinhaConversa {
  id: string; titulo: string | null; primeira: string | null; cwd: string | null; branch: string | null;
  inicio: string | null; fim: string | null; mensagens: number; automatica: number; pai: string | null; subagentes: number;
}

const COLUNAS = `c.id, c.titulo, c.primeira, c.cwd, c.branch, c.inicio, c.fim, c.mensagens, c.pai,
  coalesce(c.entrada, '') like 'sdk%' as automatica,
  (select count(*) from conversas s where s.pai = c.id) as subagentes`;

export class Indice {
  db: DatabaseSync;
  acesso: Acesso;
  claude: string;
  documentos: LeitorDocumentos;
  indexando = false;
  vaultDisponivel = false;
  #abertas: SessaoAberta[] = [];
  #notas: DocumentoLido[] = [];
  #anexos: Anexo[] = [];
  #vault = new Vault([], []);
  /** Conversas que a equipe já mostra nas mesas dela. */
  daEquipe: () => Set<string> = () => new Set();
  #vaultLidoEm = 0;
  #sql = new Map<string, StatementSync>();

  constructor(db: DatabaseSync, acesso: Acesso, claude: string, vault: string | null) {
    this.db = db;
    this.acesso = acesso;
    this.claude = claude;
    for (const p of ['projects', 'plans', 'skills', 'commands', 'plugins', 'sessions', 'CLAUDE.md']) acesso.permitir(path.join(claude, p));
    // O instalador de skills guarda os arquivos aqui e põe um atalho em ~/.claude/skills.
    acesso.permitir(path.join(path.dirname(claude), '.agents', 'skills'));
    if (vault) acesso.permitir(vault, true);
    this.documentos = new LeitorDocumentos(acesso, claude, vault);
  }

  #q(sql: string): StatementSync {
    let s = this.#sql.get(sql);
    if (!s) this.#sql.set(sql, (s = this.db.prepare(sql)));
    return s;
  }

  #transacao(f: () => void): void {
    this.db.exec('begin');
    try {
      f();
      this.db.exec('commit');
    } catch (e) {
      this.db.exec('rollback');
      throw e;
    }
  }

  /** Atualiza tudo o que mudou. Devolve true se algo mudou. */
  async atualizar(): Promise<boolean> {
    if (this.indexando) return false;
    this.indexando = true;
    try {
      const a = await this.#conversas();
      const b = await this.#documentos();
      return a || b;
    } finally {
      this.indexando = false;
    }
  }

  async atualizarAbertas(): Promise<boolean> {
    const novas = await lerSessoesAbertas(this.acesso, this.claude);
    const mudou = JSON.stringify(novas) !== JSON.stringify(this.#abertas);
    this.#abertas = novas;
    return mudou;
  }

  async #conversas(): Promise<boolean> {
    const base = path.join(this.claude, 'projects');
    const vistos = new Set<string>();
    let mudou = false;
    for (const pasta of await this.acesso.nomes(base)) {
      if (!pasta.pasta) continue;
      for (const arq of await this.acesso.arquivos(path.join(base, pasta.nome), '.jsonl')) {
        const partes = path.relative(path.join(base, pasta.nome), arq).split(path.sep);
        const nome = path.basename(arq, '.jsonl');
        const pai = partes.length > 1 ? partes[0]! : null;
        // Fora da raiz da pasta, só os arquivos de subagente são conversas.
        if (pai && !(partes.includes('subagents') && nome.startsWith('agent-'))) continue;
        vistos.add(arq);
        try {
          if (await this.#conversa(arq, pasta.nome, pai ? `${pai}:${nome}` : nome, pai)) mudou = true;
        } catch (e) {
          console.error(`Não consegui ler ${path.basename(arq)}: ${(e as Error).message}`);
        }
      }
    }
    for (const c of this.#q('select id, arquivo from conversas').all() as { id: string; arquivo: string }[]) {
      if (vistos.has(c.arquivo)) continue;
      this.#transacao(() => this.#apagar(c.id));
      mudou = true;
    }
    return mudou;
  }

  #apagar(id: string): void {
    this.#q('delete from mensagens where conversa = ?').run(id);
    this.#q('delete from conversas where id = ?').run(id);
  }

  async #conversa(arq: string, pasta: string, id: string, pai: string | null): Promise<boolean> {
    const info = await this.acesso.info(arq);
    if (!info) return false;
    const antes = this.#q('select lido, tamanho, mtime from conversas where id = ?').get(id) as
      | { lido: number; tamanho: number; mtime: number }
      | undefined;
    if (antes && antes.tamanho === info.tamanho && antes.mtime === info.mtime) return false;

    // O arquivo só cresce; se encolheu, ou mudou sem crescer, foi reescrito e é lido de novo.
    let lido = antes?.lido ?? 0;
    if (!antes || info.tamanho <= antes.tamanho) {
      lido = 0;
      this.#transacao(() => {
        this.#apagar(id);
        this.#q('insert into conversas (id, arquivo, pasta, pai) values (?, ?, ?, ?)').run(id, arq, pasta, pai);
      });
    }

    const fh = await this.acesso.abrir(arq);
    try {
      let resto: Buffer = Buffer.alloc(0);
      let pos = lido;
      while (pos < info.tamanho) {
        const buf = Buffer.allocUnsafe(Math.min(BLOCO, info.tamanho - pos));
        const { bytesRead } = await fh.read(buf, 0, buf.length, pos);
        if (bytesRead === 0) break;
        pos += bytesRead;
        const junto = Buffer.concat([resto, buf.subarray(0, bytesRead)]);
        const fim = junto.lastIndexOf(10);
        if (fim < 0) {
          resto = junto;
          continue;
        }
        resto = junto.subarray(fim + 1);
        const eventos = junto.subarray(0, fim).toString('utf8').split('\n').map((l) => interpretarLinha(l, pai !== null));
        // Avança só até a última linha completa: a que está sendo escrita fica para depois.
        lido = pos - resto.length;
        this.#transacao(() => {
          for (const e of eventos) if (e) this.#aplicar(id, e);
          this.#q('update conversas set lido = ? where id = ?').run(lido, id);
        });
      }
    } finally {
      await fh.close();
    }
    this.#q('update conversas set tamanho = ?, mtime = ? where id = ?').run(info.tamanho, info.mtime, id);
    return true;
  }

  #aplicar(id: string, e: Evento): void {
    if (e.tipo === 'titulo') {
      this.#q('update conversas set titulo = ?, titulo_manual = ? where id = ? and (titulo_manual = 0 or ? = 1)')
        .run(e.titulo, e.manual ? 1 : 0, id, e.manual ? 1 : 0);
      return;
    }
    const falas = e.partes.filter((p) => p.papel !== 'ferramenta').length;
    const primeira = e.partes.find((p) => p.papel === 'voce')?.texto.slice(0, 120) ?? null;
    this.#q(`update conversas set
      cwd = coalesce(cwd, ?), branch = coalesce(?, branch), entrada = coalesce(entrada, ?), slug = coalesce(?, slug),
      primeira = coalesce(primeira, ?), inicio = coalesce(inicio, ?), fim = coalesce(?, fim), mensagens = mensagens + ?
      where id = ?`).run(e.cwd, e.branch, e.entrada, e.slug, primeira, e.quando, e.quando, falas, id);
    for (const p of e.partes) {
      this.#q('insert into mensagens (conversa, papel, texto, quando) values (?, ?, ?, ?)').run(id, p.papel, p.texto, e.quando);
    }
  }

  async #documentos(): Promise<boolean> {
    const linhas = this.#q(`select id, pasta, cwd, slug, ${AUTOMATICA} as automatica from conversas where pai is null order by inicio`)
      .all() as { id: string; pasta: string; cwd: string | null; slug: string | null; automatica: number }[];
    const cwds = [...new Set(linhas.filter((l) => l.cwd && !l.automatica).map((l) => l.cwd!))];
    for (const c of cwds) for (const p of ['CLAUDE.md', '.claude/skills', '.claude/commands']) this.acesso.permitir(path.join(c, p));
    const pastas = new Map(linhas.map((l) => [l.pasta, NOME(l.cwd)]));
    const slugs = new Map(linhas.filter((l) => l.slug).map((l) => [l.slug!, l.id]));

    // O vault pode estar no Google Drive, que é lento: relê no máximo uma vez por minuto.
    if (Date.now() - this.#vaultLidoEm > 60_000) {
      this.#vaultLidoEm = Date.now();
      try {
        const lido = await this.documentos.notasDoVault();
        this.vaultDisponivel = lido.notas.length > 0;
        if (this.vaultDisponivel) {
          this.#notas = lido.notas;
          this.#anexos = lido.anexos;
          this.#vault = new Vault(lido.notas.map((n) => ({ id: n.id, corpo: n.corpo, propriedades: n.propriedades, rel: `${n.pasta}/${path.basename(n.caminho)}` })), this.#anexos);
        }
      } catch {
        this.vaultDisponivel = false; // mantém as últimas notas lidas
      }
    }
    // Na pasta pessoal, <cwd>/.claude é a própria pasta global, que já é lida à parte.
    const comSkills = cwds.filter((c) => path.resolve(c, '.claude').toLowerCase() !== path.resolve(this.claude).toLowerCase());
    const lidos = [
      ...(await this.documentos.habilidades(comSkills)),
      ...(await this.documentos.memorias(pastas, cwds)),
      ...(await this.documentos.planos(new Set(linhas.map((l) => l.id)), slugs)),
      ...this.#notas,
    ];
    const novos = new Map(lidos.map((d) => [d.id, d]));
    const antes = new Map(
      (this.#q('select id, mtime, conversa, grupo, caminho from documentos').all() as { id: string; mtime: number; conversa: string | null; grupo: string; caminho: string }[])
        .map((d) => [d.id, d]),
    );
    let mudou = false;
    this.#transacao(() => {
      for (const id of antes.keys()) {
        if (novos.has(id)) continue;
        this.#q('delete from documentos where id = ?').run(id);
        mudou = true;
      }
      for (const d of novos.values()) {
        const a = antes.get(d.id);
        if (a && a.mtime === d.mtime && a.conversa === d.conversa && a.grupo === d.grupo && a.caminho === d.caminho) continue;
        this.#q('delete from documentos where id = ?').run(d.id);
        this.#q(`insert into documentos (id, tipo, titulo, descricao, grupo, invocacao, caminho, mtime, corpo, conversa, pasta, propriedades)
          values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(d.id, d.tipo, d.titulo, mascarar(d.descricao), d.grupo, d.invocacao, d.caminho, d.mtime, mascarar(d.corpo), d.conversa, d.pasta, mascarar(JSON.stringify(d.propriedades)));
        mudou = true;
      }
    });
    return mudou;
  }

  #montar(l: LinhaConversa): Conversa {
    const viva = this.#abertas.find((a) => a.id === l.id);
    const titulo = l.titulo || viva?.nome || l.primeira?.replace(/\s+/g, ' ') || 'Conversa sem título';
    return {
      id: l.id, titulo, projeto: idDe(l.cwd ?? ''), projetoNome: NOME(l.cwd), cwd: l.cwd ?? '', branch: l.branch,
      inicio: l.inicio, fim: l.fim, mensagens: l.mensagens, automatica: l.automatica === 1, pai: l.pai, subagentes: l.subagentes,
    };
  }

  vivas(): ConversaViva[] {
    const equipe = this.daEquipe();
    return this.#abertas.filter((a) => !equipe.has(a.id)).map((a) => {
      const c = this.#q('select titulo, cwd from conversas where id = ?').get(a.id) as { titulo: string | null; cwd: string | null } | undefined;
      const cwd = c?.cwd || a.cwd;
      return { id: a.id, nome: c?.titulo || a.nome || 'Conversa aberta', cwd, projeto: idDe(cwd), ocupada: a.ocupada };
    });
  }

  escritorio(): Escritorio {
    const projetos = this.#q(`select min(cwd) as cwd, count(*) as conversas, max(fim) as ultima from conversas
      where pai is null and not ${AUTOMATICA} and not ${DA_EQUIPE} and cwd is not null group by lower(cwd) order by ultima desc`)
      .all() as { cwd: string; conversas: number; ultima: string | null }[];
    const contar = (onde: string) => Number((this.#q(`select count(*) as n from conversas where ${onde}`).get() as { n: number }).n);
    return {
      projetos: projetos.map((p) => ({ id: idDe(p.cwd), nome: NOME(p.cwd), ...p })),
      documentos: (this.#q('select id, tipo, titulo, descricao, grupo, invocacao, caminho, mtime, conversa, pasta from documentos order by grupo, titulo')
        .all() as any[]).map(documento),
      meses: this.#q(`select substr(fim, 1, 7) as mes, count(*) as conversas from conversas
        where pai is null and not ${AUTOMATICA} and fim is not null group by mes order by mes desc`).all() as unknown as Escritorio['meses'],
      vivas: this.vivas(),
      totais: {
        conversas: contar(`pai is null and not ${AUTOMATICA}`),
        automaticas: contar(`pai is null and ${AUTOMATICA}`),
        subagentes: contar('pai is not null'),
      },
      indexando: this.indexando,
      vaultDisponivel: this.vaultDisponivel,
    };
  }

  conversas(f: { projeto?: string; mes?: string; q?: string; pai?: string; automaticas?: boolean; limite: number; pular: number }): PaginaConversas {
    const linhas = this.#q(`select ${COLUNAS} from conversas c
      where ${f.pai ? 'c.pai = ?' : `c.pai is null and (coalesce(c.entrada, '') like 'sdk%') = ?`} order by c.fim desc`)
      .all(f.pai ?? (f.automaticas ? 1 : 0)) as unknown as LinhaConversa[];
    const simples = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const q = simples(f.q ?? '').trim();
    const itens = linhas.map((l) => this.#montar(l)).filter(
      (c) => (!f.projeto || c.projeto === f.projeto) && (!f.mes || c.fim?.startsWith(f.mes)) && (!q || simples(`${c.titulo} ${c.projetoNome}`).includes(q)),
    );
    return { total: itens.length, itens: itens.slice(f.pular, f.pular + f.limite) };
  }

  conversa(id: string): Conversa | null {
    const l = this.#q(`select ${COLUNAS} from conversas c where c.id = ?`).get(id) as unknown as LinhaConversa | undefined;
    return l ? this.#montar(l) : null;
  }

  /** Depois de um ponto, antes de um ponto ou, sem nenhum, as últimas. Sempre em ordem cronológica. */
  mensagens(id: string, f: { depois?: number; antes?: number; limite: number }): Mensagem[] {
    if (f.depois !== undefined) {
      return this.#q('select id as seq, papel, texto, quando from mensagens where conversa = ? and id > ? order by id limit ?')
        .all(id, f.depois, f.limite) as unknown as Mensagem[];
    }
    const linhas = this.#q('select id as seq, papel, texto, quando from mensagens where conversa = ? and id < ? order by id desc limit ?')
      .all(id, f.antes ?? Number.MAX_SAFE_INTEGER, f.limite) as unknown as Mensagem[];
    return linhas.reverse();
  }

  documento(id: string): DocumentoCompleto | null {
    const d = this.#q('select * from documentos where id = ?').get(id) as any;
    return d ? { ...documento(d), corpo: d.corpo } : null;
  }

  nota(id: string): Nota | null {
    const d = this.#q("select * from documentos where id = ? and tipo = 'nota'").get(id) as any;
    if (!d) return null;
    const propriedades = JSON.parse(d.propriedades) as Record<string, unknown>;
    const citadaPor = this.#vault.citadaPor(id)
      .map((x) => this.#q('select id, titulo, pasta from documentos where id = ?').get(x) as unknown as Nota['citadaPor'][number])
      .filter(Boolean).sort((a, b) => a.titulo.localeCompare(b.titulo));
    return { ...documento(d), corpo: d.corpo, propriedades, ...this.#vault.ligar(d.corpo, propriedades), citadaPor };
  }

  anexo(id: string): string | null {
    return this.#vault.anexo(id);
  }

  buscar(q: string): ResultadoBusca[] {
    const fts = consultaFts(q);
    if (!fts) return [];
    const titulos = this.conversas({ q, limite: 8, pular: 0 }).itens;
    const saida: ResultadoBusca[] = titulos.map((c) => ({
      tipo: 'conversa', ref: c.id, titulo: c.titulo, detalhe: c.projetoNome, trecho: '',
    }));
    const docs = this.#q(`select d.id, d.tipo, d.titulo, d.grupo, d.descricao,
        snippet(busca_documentos, -1, char(1), char(2), '…', 14) as trecho
      from busca_documentos join documentos d on d.num = busca_documentos.rowid
      where busca_documentos match ? order by bm25(busca_documentos, 10, 4, 1) limit 20`).all(fts) as any[];
    for (const d of docs) saida.push({ tipo: d.tipo, ref: d.id, titulo: d.titulo, detalhe: d.grupo, trecho: d.trecho });

    const falas = this.#q(`select m.id as seq, m.conversa, snippet(busca_mensagens, 0, char(1), char(2), '…', 14) as trecho
      from busca_mensagens join mensagens m on m.id = busca_mensagens.rowid join conversas c on c.id = m.conversa
      where busca_mensagens match ? and c.pai is null
      order by coalesce(c.entrada, '') like 'sdk%', busca_mensagens.rank limit 300`).all(fts) as { seq: number; conversa: string; trecho: string }[];
    const vistas = new Map(saida.filter((r) => r.tipo === 'conversa').map((r) => [r.ref, r]));
    for (const f of falas) {
      const ja = vistas.get(f.conversa);
      if (ja) {
        if (!ja.trecho) Object.assign(ja, { trecho: f.trecho, seq: f.seq });
        continue;
      }
      if (vistas.size >= 25) continue;
      const c = this.conversa(f.conversa)!;
      const r: ResultadoBusca = {
        tipo: 'conversa', ref: c.id, titulo: c.titulo, detalhe: c.automatica ? 'Tarefa automática' : c.projetoNome, trecho: f.trecho, seq: f.seq,
      };
      vistas.set(c.id, r);
      saida.push(r);
    }
    return saida;
  }
}

function documento(d: any): Documento {
  return {
    id: d.id, tipo: d.tipo, titulo: d.titulo, descricao: d.descricao, grupo: d.grupo, invocacao: d.invocacao,
    caminho: d.caminho, alterado: new Date(d.mtime).toISOString(), conversa: d.conversa, pasta: d.pasta,
  };
}
