import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Conversa, Documento, DocumentoCompleto, Escritorio, Mensagem, PaginaConversas, ResumoTarefa } from '../../compartilhado/tipos.ts';
import { pedir, quando, simples, usarDados } from './dados.ts';
import { Equipe, PainelFuncionario } from './equipe.tsx';
import { agrupar, funcionarios, nomeFuncionario, nomeMes } from './mapa/planta.ts';
import { type Rota, rotas, SALAS } from './rotas.ts';
import { agruparMensagens } from './mensagens.ts';
import { Obsidian } from './obsidian.tsx';
import { Texto } from './texto.tsx';

interface Props { e: Escritorio; rota: Rota; versao: number; equipe: ResumoTarefa[]; versaoEquipe: number }

function Copiar({ texto, children }: { texto: string; children: ReactNode }) {
  const [estado, definir] = useState<'' | 'ok' | 'erro'>('');
  useEffect(() => {
    if (!estado) return;
    const t = setTimeout(() => definir(''), 2000);
    return () => clearTimeout(t);
  }, [estado]);
  return (
    <button type="button" className="botao" onClick={() => navigator.clipboard.writeText(texto).then(() => definir('ok'), () => definir('erro'))}>
      <span aria-live="polite">{estado === 'ok' ? 'Copiado' : estado === 'erro' ? 'Não consegui copiar' : children}</span>
    </button>
  );
}

const Aviso = ({ children }: { children: ReactNode }) => <p className="aviso">{children}</p>;

export function comandoRetomar(c: Pick<Conversa, 'id' | 'cwd'>): string {
  const pasta = c.cwd ? `Set-Location -LiteralPath '${c.cwd.replaceAll("'", "''")}'; ` : '';
  return `${pasta}claude --resume ${c.id}`;
}

function ItemConversa({ c, e, mostrarProjeto }: { c: Conversa; e: Escritorio; mostrarProjeto?: boolean }) {
  const viva = e.vivas.find((v) => v.id === c.id);
  return (
    <li>
      <a className="item" href={rotas.conversa(c.id)}>
        <strong>{c.titulo}</strong>
        <small>
          {viva && <span className={viva.ocupada ? 'selo ativo' : 'selo'}>{viva.ocupada ? 'trabalhando' : 'aberta'}</span>}
          {mostrarProjeto && <span>{c.projetoNome}</span>}
          <span>{quando(c.fim)}</span>
          <span>{c.mensagens} mensagens</span>
          {c.subagentes > 0 && <span>{c.subagentes} subagentes</span>}
        </small>
      </a>
    </li>
  );
}

function ListaConversas({ e, versao, filtros, mostrarProjeto }: { e: Escritorio; versao: number; filtros: Record<string, string>; mostrarProjeto?: boolean }) {
  const [limite, definirLimite] = useState(50);
  const { dados, erro } = usarDados<PaginaConversas>(`/api/conversas?${new URLSearchParams({ ...filtros, limite: String(limite) })}`, versao);
  if (erro) return <Aviso>{erro}</Aviso>;
  if (!dados) return <Aviso>Abrindo a gaveta…</Aviso>;
  if (!dados.total) return <Aviso>Nenhuma conversa com esses filtros.</Aviso>;
  return (
    <>
      <ul className="lista">{dados.itens.map((c) => <ItemConversa key={c.id} c={c} e={e} mostrarProjeto={mostrarProjeto} />)}</ul>
      {dados.total > dados.itens.length && limite < 200 && (
        <button type="button" className="botao" onClick={() => definirLimite(200)}>Mostrar mais ({dados.total - dados.itens.length})</button>
      )}
    </>
  );
}

function Trabalho({ e }: Props) {
  if (!e.projetos.length) return <Aviso>{e.indexando ? 'Lendo suas conversas…' : 'Nenhum projeto com conversas ainda.'}</Aviso>;
  return (
    <ul className="lista">
      {e.projetos.map((p) => (
        <li key={p.id}>
          <a className="item" href={rotas.projeto(p.id)}>
            <strong>{p.nome}</strong>
            <small><span>{p.conversas} {p.conversas === 1 ? 'conversa' : 'conversas'}</span><span>{quando(p.ultima)}</span></small>
            <small className="caminho">{p.cwd}</small>
          </a>
        </li>
      ))}
    </ul>
  );
}

function PainelProjeto(props: Props) {
  const { e, rota } = props;
  const p = e.projetos.find((x) => x.id === rota.id);
  if (!p) return <Aviso>Esse projeto não tem conversas suas.</Aviso>;
  const relacionados = e.documentos.filter((d) => (d.tipo === 'memoria' && (d.grupo.endsWith(`: ${p.nome}`) || d.titulo === `CLAUDE.md de ${p.nome}`)) || d.pasta === `Dev/${p.nome}`);
  return (
    <>
      <p className="caminho">{p.cwd}</p>
      <h3>Conversas</h3>
      <ListaConversas e={e} versao={props.versao} filtros={{ projeto: p.id }} />
      {relacionados.length > 0 && <><h3>Memória e notas do projeto</h3><ListaDocs docs={relacionados} /></>}
    </>
  );
}

function Arquivo({ e, rota, versao }: Props) {
  const [q, definirQ] = useState('');
  const automaticas = rota.filtros.get('automaticas') === '1';
  const filtros: Record<string, string> = {};
  for (const k of ['mes', 'projeto', 'automaticas']) if (rota.filtros.get(k)) filtros[k] = rota.filtros.get(k)!;
  if (q) filtros.q = q;
  const mudar = (k: string, v: string) => {
    const f: Record<string, string> = Object.fromEntries(rota.filtros);
    if (v) f[k] = v;
    else delete f[k];
    location.hash = rotas.sala('arquivo', f);
  };
  return (
    <>
      <div className="filtros">
        <label>Título ou projeto<input type="search" value={q} onChange={(x) => definirQ(x.target.value)} /></label>
        <label>Mês
          <select value={rota.filtros.get('mes') ?? ''} onChange={(x) => mudar('mes', x.target.value)}>
            <option value="">Todos</option>
            {e.meses.map((m) => <option key={m.mes} value={m.mes}>{nomeMes(m.mes)}</option>)}
          </select>
        </label>
        {!automaticas && (
          <label>Projeto
            <select value={rota.filtros.get('projeto') ?? ''} onChange={(x) => mudar('projeto', x.target.value)}>
              <option value="">Todos</option>
              {e.projetos.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
            </select>
          </label>
        )}
      </div>
      <label className="marcar">
        <input type="checkbox" checked={automaticas} onChange={(x) => (location.hash = rotas.sala('arquivo', x.target.checked ? { automaticas: '1' } : {}))} />
        Ver só as automáticas ({e.totais.automaticas}), abertas por scripts e auditorias
      </label>
      <ListaConversas e={e} versao={versao} filtros={filtros} mostrarProjeto={!automaticas} />
    </>
  );
}

function ListaDocs({ docs }: { docs: Documento[] }) {
  return (
    <ul className="lista">
      {docs.map((d) => (
        <li key={d.id}>
          <a className="item" href={d.tipo === 'nota' ? rotas.nota(d.id) : rotas.doc(d.id)}>
            <strong>{d.titulo}</strong>
            {d.descricao && <span className="descricao">{d.descricao}</span>}
            <small>{d.tipo === 'habilidade' ? <code>{d.invocacao}</code> : <span>{quando(d.alterado)}</span>}</small>
          </a>
        </li>
      ))}
    </ul>
  );
}

function Estantes({ e, rota, tipo }: Props & { tipo: 'habilidade' | 'memoria' }) {
  const [q, definirQ] = useState('');
  const sala = tipo === 'habilidade' ? 'biblioteca' : 'memoria';
  const grupo = rota.filtros.get('grupo');
  const grupos = agrupar(e, tipo);
  const docs = e.documentos.filter((d) => d.tipo === tipo && (!grupo || d.grupo === grupo) && simples(`${d.titulo} ${d.descricao}`).includes(simples(q)));
  return (
    <>
      <div className="filtros">
        <label>Filtrar<input type="search" value={q} onChange={(x) => definirQ(x.target.value)} /></label>
        <label>Estante
          <select value={grupo ?? ''} onChange={(x) => (location.hash = rotas.sala(sala, x.target.value ? { grupo: x.target.value } : {}))}>
            <option value="">Todas</option>
            {grupos.map((g) => <option key={g.grupo} value={g.grupo}>{g.grupo} ({g.total})</option>)}
          </select>
        </label>
      </div>
      {!docs.length && <Aviso>Nada nesta estante com esse filtro.</Aviso>}
      {grupos.map((g) => {
        const itens = docs.filter((d) => d.grupo === g.grupo);
        return itens.length > 0 && <section key={g.grupo}><h3>{g.grupo}</h3><ListaDocs docs={itens} /></section>;
      })}
    </>
  );
}

function Planos({ e }: Props) {
  const docs = e.documentos.filter((d) => d.tipo === 'plano').sort((a, b) => b.alterado.localeCompare(a.alterado));
  return docs.length ? <ListaDocs docs={docs} /> : <Aviso>Nenhum plano salvo ainda.</Aviso>;
}

function PainelDoc({ e, rota, versao }: Props) {
  const { dados: d, erro } = usarDados<DocumentoCompleto>(`/api/documentos/${encodeURIComponent(rota.id)}`, versao);
  if (erro) return <Aviso>{erro}</Aviso>;
  if (!d) return <Aviso>Pegando o documento…</Aviso>;
  return (
    <>
      <h2>{d.titulo}</h2>
      {d.descricao && <p className="descricao inteira">{d.descricao}</p>}
      <div className="acoes">
        {funcionarios(e).some((f) => f.id === d.id) && <a className="botao principal" href={rotas.funcionario(d.id)}>Pedir para {nomeFuncionario(d.titulo)}</a>}
        {d.invocacao && <Copiar texto={d.invocacao.split(' ')[0]!}>Copiar {d.invocacao.split(' ')[0]}</Copiar>}
        {d.conversa && <a className="botao" href={rotas.conversa(d.conversa)}>Abrir a conversa</a>}
        <Copiar texto={d.caminho}>Copiar caminho</Copiar>
      </div>
      <p className="caminho">{d.grupo} · alterado {quando(d.alterado)}<br />{d.caminho}</p>
      <hr />
      <Texto>{d.corpo}</Texto>
    </>
  );
}

const PAGINA = 100;

function Mensagens({ id, em, versao }: { id: string; em: number | null; versao: number }) {
  const [lista, definir] = useState<Mensagem[] | null>(null);
  const [haAntes, definirAntes] = useState(false);
  const [haDepois, definirDepois] = useState(false);
  const [erro, definirErro] = useState<string | null>(null);
  const fim = useRef<HTMLDivElement>(null);
  const alvo = useRef<HTMLDivElement & HTMLDetailsElement>(null);
  const posicionar = useRef(true);
  const url = `/api/conversas/${encodeURIComponent(id)}/mensagens`;

  useEffect(() => {
    const c = new AbortController();
    const falhou = (x: Error) => { if (!c.signal.aborted) definirErro(x.message); };
    (async () => {
      const antes = await pedir<Mensagem[]>(`${url}?limite=${em ? 20 : PAGINA}${em ? `&antes=${em}` : ''}`, c.signal);
      const depois = em ? await pedir<Mensagem[]>(`${url}?depois=${em - 1}&limite=${PAGINA}`, c.signal) : [];
      definir([...antes, ...depois]);
      definirAntes(antes.length === (em ? 20 : PAGINA));
      definirDepois(depois.length === PAGINA);
      posicionar.current = true;
    })().catch(falhou);
    return () => c.abort();
  }, [url, em]);

  // Ao abrir, mostra o fim da conversa ou a mensagem achada na busca.
  useLayoutEffect(() => {
    if (!lista || !posicionar.current) return;
    posicionar.current = false;
    (alvo.current ?? (em ? null : fim.current))?.scrollIntoView({ block: em ? 'center' : 'end' });
  }, [lista, em]);

  // Chegou coisa nova: acrescenta, se a tela já está no fim da conversa.
  useEffect(() => {
    if (!lista || haDepois || !versao) return;
    const c = new AbortController();
    pedir<Mensagem[]>(`${url}?depois=${lista.at(-1)?.seq ?? 0}&limite=${PAGINA}`, c.signal)
      .then((n) => n.length && definir((l) => [...(l ?? []), ...n.filter((m) => m.seq > (l?.at(-1)?.seq ?? 0))]), () => {});
    return () => c.abort();
  }, [versao]);

  const blocos = useMemo(() => agruparMensagens(lista ?? []), [lista]);

  if (erro) return <Aviso>{erro}</Aviso>;
  if (!lista) return <Aviso>Abrindo a conversa…</Aviso>;
  if (!lista.length) return <Aviso>Esta conversa não tem mensagens de texto.</Aviso>;
  const mais = async (lado: 'antes' | 'depois') => {
    try {
      const n = await pedir<Mensagem[]>(`${url}?limite=${PAGINA}&${lado}=${lado === 'antes' ? lista[0]!.seq : lista.at(-1)!.seq}`);
      definir((l) => (lado === 'antes' ? [...n, ...l!] : [...l!, ...n]));
      (lado === 'antes' ? definirAntes : definirDepois)(n.length === PAGINA);
    } catch (x) {
      definirErro((x as Error).message);
    }
  };
  return (
    <div className="mensagens">
      {haAntes && <button type="button" className="botao" onClick={() => mais('antes')}>Mostrar anteriores</button>}
      {blocos.map((b) =>
        'acoes' in b ? (
          <details key={b.seq} ref={b.acoes.some((a) => a.seq === em) ? alvo : undefined} className="acoes-feitas" open={b.acoes.some((a) => a.seq === em)}>
            <summary>{b.acoes.length} {b.acoes.length === 1 ? 'ação' : 'ações'}</summary>
            <ul>{b.acoes.map((a) => <li key={a.seq}>{a.texto}</li>)}</ul>
          </details>
        ) : (
          <div key={b.seq} ref={b.seq === em ? alvo : undefined} className={`fala ${b.papel}${b.seq === em ? ' alvo' : ''}`}>
            <small>{b.papel === 'voce' ? 'Você' : 'Claude'} · {b.quando ? new Date(b.quando).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : ''}</small>
            <Texto quebras={b.papel === 'voce'}>{b.texto}</Texto>
          </div>
        ),
      )}
      {haDepois && <button type="button" className="botao" onClick={() => mais('depois')}>Mostrar seguintes</button>}
      <div ref={fim} />
    </div>
  );
}

function PainelConversa({ e, rota, versao }: Props) {
  const { dados: c, erro } = usarDados<Conversa>(`/api/conversas/${encodeURIComponent(rota.id)}`, versao);
  const { dados: subs } = usarDados<PaginaConversas>(`/api/conversas?${new URLSearchParams({ pai: rota.id, limite: '200' })}`, versao);
  if (erro) return <Aviso>{erro}</Aviso>;
  if (!c) return <Aviso>Abrindo a conversa…</Aviso>;
  const viva = e.vivas.find((v) => v.id === c.id);
  const plano = e.documentos.filter((d) => d.conversa === c.id);
  return (
    <>
      <h2>{c.titulo}</h2>
      <p className="caminho">
        {c.projetoNome}{c.branch && ` · ${c.branch}`} · {c.mensagens} mensagens · {quando(c.fim)}<br />{c.cwd}
      </p>
      <div className="acoes">
        {c.pai ? <a className="botao" href={rotas.conversa(c.pai)}>Voltar à conversa principal</a>
          : viva ? <span className={viva.ocupada ? 'selo ativo' : 'selo'}>{viva.ocupada ? 'trabalhando agora' : 'aberta em um terminal'}</span>
            : <Copiar texto={comandoRetomar(c)}>Copiar comando para retomar</Copiar>}
        {plano.map((p) => <a key={p.id} className="botao" href={rotas.doc(p.id)}>Ver o plano</a>)}
      </div>
      {!!subs?.total && (
        <details className="subagentes"><summary>{subs.total} {subs.total === 1 ? 'subagente' : 'subagentes'}</summary>
          <ul className="lista">{subs.itens.map((s) => <ItemConversa key={s.id} c={s} e={e} />)}</ul>
        </details>
      )}
      <Mensagens key={rota.id} id={rota.id} em={Number(rota.filtros.get('em')) || null} versao={versao} />
    </>
  );
}

export function tituloDoPainel(rota: Rota): string {
  if (rota.tela === 'projeto') return 'Projeto';
  if (rota.tela === 'conversa') return 'Conversa';
  if (rota.tela === 'doc') return 'Documento';
  if (rota.tela === 'nota') return 'Obsidian';
  if (rota.tela === 'funcionario') return 'Equipe';
  return SALAS.find((s) => s.id === rota.tela)?.nome ?? '';
}

export function Painel(props: Props) {
  switch (props.rota.tela) {
    case 'trabalho': return <Trabalho {...props} />;
    case 'projeto': return <><h2>{props.e.projetos.find((p) => p.id === props.rota.id)?.nome ?? 'Projeto'}</h2><PainelProjeto {...props} /></>;
    case 'arquivo': return <Arquivo {...props} />;
    case 'biblioteca': return <Estantes {...props} tipo="habilidade" />;
    case 'memoria': return <Estantes {...props} tipo="memoria" />;
    case 'equipe': return <Equipe e={props.e} equipe={props.equipe} />;
    case 'funcionario': return <PainelFuncionario {...props} />;
    case 'obsidian':
    case 'nota': return <Obsidian {...props} />;
    case 'planos': return <Planos {...props} />;
    case 'doc': return <PainelDoc {...props} />;
    case 'conversa': return <PainelConversa {...props} />;
    default: return null;
  }
}
