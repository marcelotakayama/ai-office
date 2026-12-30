// Os "funcionários": cada skill sua atende pedidos rodando o Claude Code por trás.
// Nada é liberado sozinho: o que o Claude Code perguntaria no terminal vira uma pergunta na tela.
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { CanUseTool, Options, PermissionResult, PermissionUpdate, SDKMessage, SDKUserMessage, SlashCommand } from '@anthropic-ai/claude-agent-sdk';
import type { EstadoTarefa, Mensagem, Pendencia, RespostaPendencia, ResumoTarefa, Tarefa } from '../compartilhado/tipos.ts';
import { resumoFerramenta } from './leitores/transcricao.ts';

export interface Imagem { tipo: 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif'; dados: string }

/** Parte do `query` do SDK que é usada aqui; os testes passam uma versão falsa. */
export type Executar = (p: { prompt: AsyncIterable<SDKUserMessage>; options: Options }) => AsyncIterable<SDKMessage> & { interrupt(): Promise<unknown>; supportedCommands(): Promise<Pick<SlashCommand, 'name' | 'aliases'>[]> };

export interface OpcoesEquipe {
  arquivo: string;
  /** Pasta em que os funcionários trabalham quando nenhum projeto é escolhido. */
  pasta: string;
  vault: string | null;
  executavel?: string;
  executar?: Executar;
  historico(id: string): Mensagem[];
  avisar(): void;
  ocioso?: number;
}

interface Registro { id: string; funcionario: string; titulo: string; cwd: string; criada: string; atualizada: string }
interface Aberta { pendencia: Pendencia; resolver(r: PermissionResult): void; entrada: Record<string, unknown>; sugestoes: PermissionUpdate[] }

const MAXIMO = 4;
const SEM_TEXTO = 'Veja a imagem.';
const agora = () => new Date().toISOString();

export class ErroEquipe extends Error {
  codigo: number;
  constructor(codigo: number, mensagem: string) {
    super(mensagem);
    this.codigo = codigo;
  }
}

/** Fila de mensagens que o SDK consome enquanto a sessão está aberta. */
class Fila implements AsyncIterable<SDKUserMessage> {
  #itens: SDKUserMessage[] = [];
  #acordar: (() => void) | null = null;
  #fim = false;
  /** Chamada da skill, posta antes do texto da primeira mensagem. */
  prefixo = '';
  por(m: SDKUserMessage): void {
    this.#itens.push(m);
    this.#acordar?.();
  }
  fechar(): void {
    this.#fim = true;
    this.#acordar?.();
  }
  async *[Symbol.asyncIterator](): AsyncGenerator<SDKUserMessage> {
    for (;;) {
      while (this.#itens.length) {
        const m = this.#itens.shift()!;
        if (this.prefixo) {
          const c = m.message.content;
          if (typeof c === 'string') m.message.content = (this.prefixo + c).trim();
          else for (const b of c) if (b.type === 'text') b.text = (this.prefixo + (b.text === SEM_TEXTO ? '' : b.text)).trim();
          this.prefixo = '';
        }
        yield m;
      }
      if (this.#fim) return;
      await new Promise<void>((r) => (this.#acordar = r));
      this.#acordar = null;
    }
  }
}

class Sessao {
  fila = new Fila();
  aborto = new AbortController();
  liberar!: () => void;
  #liberada = new Promise<void>((r) => (this.liberar = r));
  /** A fila só começa a ser lida depois que o comando da skill foi conferido. */
  entrada: AsyncIterable<SDKUserMessage> = this.#entrada();
  async *#entrada(): AsyncGenerator<SDKUserMessage> {
    await this.#liberada;
    yield* this.fila;
  }
  abertas = new Map<string, Aberta>();
  interromper: () => Promise<unknown> = async () => {};
  relogio: NodeJS.Timeout | null = null;
}

/** Regras sugeridas pelo Claude Code, sempre limitadas a esta sessão. */
function soNaSessao(sugestoes: PermissionUpdate[] | undefined): PermissionUpdate[] {
  return (sugestoes ?? [])
    .filter((s) => (s.type === 'addRules' && s.behavior === 'allow') || s.type === 'addDirectories' || (s.type === 'setMode' && s.mode === 'acceptEdits'))
    .map((s) => ({ ...s, destination: 'session' }) as PermissionUpdate);
}

function descreverRegras(regras: PermissionUpdate[]): string[] {
  return regras.flatMap((r) => {
    if (r.type === 'addRules') return r.rules.map((x) => (x.ruleContent ? `${x.toolName}: ${x.ruleContent}` : `${x.toolName}: qualquer uso`));
    if (r.type === 'addDirectories') return r.directories.map((d) => `Acesso à pasta ${d}`);
    return ['Editar arquivos da pasta de trabalho e do vault sem perguntar'];
  });
}

export class Equipe {
  #o: OpcoesEquipe;
  #registros: Registro[];
  #tarefas = new Map<string, Tarefa>();
  #sessoes = new Map<string, Sessao>();
  #seq = 0;

  constructor(o: OpcoesEquipe) {
    this.#o = o;
    let lidos: unknown = [];
    if (existsSync(o.arquivo)) {
      try {
        lidos = JSON.parse(readFileSync(o.arquivo, 'utf8'));
      } catch {
        // Lista estragada: guarda uma cópia e recomeça. As conversas continuam no Arquivo.
        renameSync(o.arquivo, `${o.arquivo}.estragado`);
      }
    }
    this.#registros = Array.isArray(lidos) ? (lidos as Registro[]) : [];
  }

  #salvar(): void {
    mkdirSync(path.dirname(this.#o.arquivo), { recursive: true });
    const temp = `${this.#o.arquivo}.tmp`;
    writeFileSync(temp, JSON.stringify(this.#registros, null, 1));
    renameSync(temp, this.#o.arquivo);
  }

  ids(): Set<string> {
    return new Set(this.#registros.map((r) => r.id));
  }

  listar(): ResumoTarefa[] {
    return this.#registros
      .map((r) => {
        const t = this.#tarefas.get(r.id);
        return { ...r, estado: t?.estado ?? ('pronta' as EstadoTarefa), vista: t?.vista ?? true, pendencias: t?.pendencias.length ?? 0 };
      })
      .sort((a, b) => b.atualizada.localeCompare(a.atualizada));
  }

  tarefa(id: string): Tarefa | null {
    const t = this.#tarefas.get(id);
    if (t) return t;
    const r = this.#registros.find((x) => x.id === id);
    return r ? { ...r, estado: 'pronta', vista: true, pendencias: [], erro: null, mensagens: this.#o.historico(id) } : null;
  }

  pedir(p: { funcionario: string; comandos: string[]; texto: string; imagens: Imagem[]; cwd?: string }): Tarefa {
    this.#abrirVaga();
    const cwd = p.cwd ?? this.#o.pasta;
    if (!p.cwd) mkdirSync(cwd, { recursive: true });
    const r: Registro = {
      id: randomUUID(), funcionario: p.funcionario, titulo: p.texto.replace(/\s+/g, ' ').trim().slice(0, 80) || 'Pedido com imagem',
      cwd, criada: agora(), atualizada: agora(),
    };
    this.#registros.push(r);
    this.#salvar();
    const t: Tarefa = { ...r, estado: 'trabalhando', vista: true, pendencias: [], erro: null, mensagens: [] };
    this.#tarefas.set(r.id, t);
    this.#ligar(t, false, p.comandos);
    this.#enviar(t, p.texto, p.imagens);
    return t;
  }

  continuar(id: string, texto: string, imagens: Imagem[]): Tarefa {
    const t = this.tarefa(id);
    if (!t) throw new ErroEquipe(404, 'Conversa não encontrada.');
    if (t.estado === 'trabalhando' || t.estado === 'esperando') throw new ErroEquipe(409, 'Espere a resposta ou pare o pedido atual.');
    if (!this.#sessoes.has(id)) {
      this.#abrirVaga();
      this.#tarefas.set(id, t);
      this.#ligar(t, true);
    }
    this.#enviar(t, texto, imagens);
    return t;
  }

  responder(id: string, r: RespostaPendencia): Tarefa {
    const t = this.#tarefas.get(id);
    const s = this.#sessoes.get(id);
    const a = s?.abertas.get(r.pendencia);
    if (!t || !s || !a) throw new ErroEquipe(409, 'Essa pergunta já foi respondida ou expirou.');
    if (r.decisao === 'negar') a.resolver({ behavior: 'deny', message: r.motivo?.trim() || 'O usuário não permitiu esta ação.' });
    else if (a.pendencia.tipo === 'pergunta') a.resolver({ behavior: 'allow', updatedInput: { ...a.entrada, answers: r.respostas ?? {} } });
    else {
      a.resolver({ behavior: 'allow', updatedInput: a.entrada, ...(r.decisao === 'sempre' ? { updatedPermissions: a.sugestoes } : {}) });
    }
    return t;
  }

  async parar(id: string): Promise<void> {
    const t = this.#tarefas.get(id);
    const s = this.#sessoes.get(id);
    if (!t || !s) return;
    t.estado = 'parada';
    for (const a of s.abertas.values()) a.resolver({ behavior: 'deny', message: 'O usuário parou o pedido.', interrupt: true });
    this.#mudou(t);
    // Se a interrupção não for atendida, encerra o processo.
    const limite = setTimeout(() => this.#encerrar(id), 5000);
    await s.interromper().catch(() => this.#encerrar(id));
    clearTimeout(limite);
  }

  vista(id: string): void {
    const t = this.#tarefas.get(id);
    if (!t || t.vista) return;
    t.vista = true;
    this.#o.avisar();
  }

  encerrarTudo(): void {
    for (const id of [...this.#sessoes.keys()]) this.#encerrar(id);
  }

  #encerrar(id: string): void {
    const s = this.#sessoes.get(id);
    if (!s) return;
    this.#sessoes.delete(id);
    if (s.relogio) clearTimeout(s.relogio);
    s.fila.fechar();
    s.liberar();
    s.aborto.abort();
  }

  /** Limita quantos Claudes rodam juntos, fechando antes os que estão parados. */
  #abrirVaga(): void {
    if (this.#sessoes.size < MAXIMO) return;
    const parada = [...this.#sessoes.keys()].find((id) => !['trabalhando', 'esperando'].includes(this.#tarefas.get(id)?.estado ?? ''));
    if (!parada) throw new ErroEquipe(409, `Já há ${MAXIMO} funcionários trabalhando. Espere um terminar.`);
    this.#encerrar(parada);
  }

  #mudou(t: Tarefa): void {
    t.atualizada = agora();
    this.#o.avisar();
  }

  #falar(t: Tarefa, papel: Mensagem['papel'], texto: string): void {
    // Números altos e crescentes, para não colidir com os que vêm do índice.
    this.#seq = Math.max(this.#seq + 1, (t.mensagens.at(-1)?.seq ?? 0) + 1);
    t.mensagens.push({ seq: this.#seq, papel, texto, quando: agora() });
  }

  #enviar(t: Tarefa, texto: string, imagens: Imagem[]): void {
    const s = this.#sessoes.get(t.id)!;
    if (s.relogio) clearTimeout(s.relogio);
    s.relogio = null;
    const fotos = imagens.length ? `[${imagens.length} ${imagens.length === 1 ? 'imagem' : 'imagens'}]` : '';
    this.#falar(t, 'voce', [texto, fotos].filter(Boolean).join('\n\n'));
    t.estado = 'trabalhando';
    t.erro = null;
    t.vista = true;
    s.fila.por({
      type: 'user',
      parent_tool_use_id: null,
      message: {
        role: 'user',
        content: imagens.length
          ? [...imagens.map((i) => ({ type: 'image' as const, source: { type: 'base64' as const, media_type: i.tipo, data: i.dados } })), { type: 'text' as const, text: texto || SEM_TEXTO }]
          : texto,
      },
    });
    this.#mudou(t);
    this.#registrar(t);
  }

  #registrar(t: Tarefa): void {
    const r = this.#registros.find((x) => x.id === t.id);
    if (r) r.atualizada = t.atualizada;
    this.#salvar();
  }

  /** Com `comandos`, a primeira mensagem chama a skill; sem, retoma uma conversa. */
  #ligar(t: Tarefa, retomar: boolean, comandos?: string[]): void {
    const s = new Sessao();
    this.#sessoes.set(t.id, s);
    void this.#rodar(t, s, retomar, comandos);
  }

  #perguntar(t: Tarefa, s: Sessao): CanUseTool {
    return (ferramenta, entrada, o) =>
      new Promise((resolver) => {
        const id = randomUUID();
        const sugestoes = soNaSessao(o.suggestions);
        const perguntas = ferramenta === 'AskUserQuestion' && Array.isArray(entrada.questions) ? (entrada.questions as Pendencia['perguntas']) : undefined;
        const terminar = (r: PermissionResult) => {
          if (!s.abertas.delete(id)) return;
          t.pendencias = [...s.abertas.values()].map((a) => a.pendencia);
          if (t.estado === 'esperando' && !t.pendencias.length) t.estado = 'trabalhando';
          this.#mudou(t);
          resolver(r);
        };
        s.abertas.set(id, {
          entrada, sugestoes, resolver: terminar,
          pendencia: {
            id, tipo: perguntas ? 'pergunta' : 'permissao', ferramenta, perguntas,
            campos: perguntas ? [] : Object.entries(entrada).map(([nome, v]) => ({ nome, valor: typeof v === 'string' ? v : JSON.stringify(v, null, 2) })),
            regras: descreverRegras(sugestoes),
          },
        });
        o.signal.addEventListener('abort', () => terminar({ behavior: 'deny', message: 'Cancelado.' }), { once: true });
        t.pendencias = [...s.abertas.values()].map((a) => a.pendencia);
        t.estado = 'esperando';
        this.#mudou(t);
      });
  }

  async #rodar(t: Tarefa, s: Sessao, retomar: boolean, comandos?: string[]): Promise<void> {
    try {
      await null; // uma falha imediata não pode estourar em quem fez o pedido
      const executar = this.#o.executar ?? ((await import('@anthropic-ai/claude-agent-sdk')).query as Executar);
      const q = executar({
        prompt: s.entrada,
        options: {
          cwd: t.cwd,
          ...(retomar ? { resume: t.id } : { sessionId: t.id }),
          abortController: s.aborto,
          pathToClaudeCodeExecutable: this.#o.executavel,
          systemPrompt: { type: 'preset', preset: 'claude_code' },
          settingSources: ['user', 'project', 'local'],
          permissionMode: 'default',
          // As skills consultam o vault o tempo todo: ler é livre, gravar continua perguntando.
          additionalDirectories: this.#o.vault ? [this.#o.vault] : [],
          canUseTool: this.#perguntar(t, s),
          env: { ...process.env, CLAUDE_CODE_ENTRYPOINT: 'ai-office' },
        },
      });
      s.interromper = () => q.interrupt();
      if (comandos) {
        // O endereço das skills da conta muda com a sincronização: confere na hora qual existe.
        const ha = await q.supportedCommands();
        const comando = comandos.find((c) => ha.some((x) => x.name === c || x.aliases?.includes(c)));
        if (!comando) throw new Error(`O Claude Code não encontrou a skill ${comandos.at(-1)}. Ela pode ter sido removida ou ainda estar sincronizando; tente de novo em um minuto.`);
        s.fila.prefixo = `/${comando} `;
      }
      s.liberar();
      for await (const m of q) this.#receber(t, s, m);
      if (this.#sessoes.get(t.id) === s && t.estado === 'trabalhando') throw new Error('O Claude Code encerrou antes de responder.');
    } catch (e) {
      if (this.#sessoes.get(t.id) === s && t.estado !== 'parada') {
        t.estado = 'erro';
        t.erro = (e as Error).message;
        t.vista = false;
        this.#mudou(t);
      }
    } finally {
      for (const a of s.abertas.values()) a.resolver({ behavior: 'deny', message: 'Sessão encerrada.' });
      if (this.#sessoes.get(t.id) === s) this.#encerrar(t.id);
    }
  }

  #receber(t: Tarefa, s: Sessao, m: SDKMessage): void {
    if (this.#sessoes.get(t.id) !== s) return;
    if (m.type === 'assistant' && !m.parent_tool_use_id) {
      // Um subagente em segundo plano pode fazer o Claude voltar a falar depois de terminar.
      if (t.estado === 'pronta') t.estado = 'trabalhando';
      if (s.relogio) clearTimeout(s.relogio);
      s.relogio = null;
      for (const b of m.message.content) {
        if (b.type === 'text' && b.text.trim()) this.#falar(t, 'claude', b.text.trim());
        else if (b.type === 'tool_use') this.#falar(t, 'ferramenta', resumoFerramenta(b.name, b.input));
      }
      this.#mudou(t);
    } else if (m.type === 'result') {
      if (t.estado !== 'parada') {
        const falhou = m.is_error;
        t.estado = falhou ? 'erro' : 'pronta';
        t.erro = falhou ? ('errors' in m && m.errors.join('\n')) || ('result' in m && m.result) || 'O pedido falhou.' : null;
        // Comandos locais respondem só no resultado, sem mensagem do Claude.
        if (!falhou && 'result' in m && m.result && t.mensagens.at(-1)?.papel === 'voce') this.#falar(t, 'claude', m.result);
        t.vista = false;
      }
      this.#mudou(t);
      this.#registrar(t);
      if (s.relogio) clearTimeout(s.relogio);
      // Fica aberta um tempo: a próxima mensagem sai mais rápido e as permissões da conversa valem.
      s.relogio = setTimeout(() => this.#encerrar(t.id), this.#o.ocioso ?? 10 * 60_000);
      s.relogio.unref();
    } else if (s.relogio) s.relogio.refresh();
  }
}
