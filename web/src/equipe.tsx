import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import type { Documento, Escritorio, EstadoTarefa, Pendencia, RespostaPendencia, ResumoTarefa, Tarefa } from '../../compartilhado/tipos.ts';
import { enviar, quando, usarDados } from './dados.ts';
import { agruparMensagens } from './mensagens.ts';
import { funcionarios, nomeFuncionario } from './mapa/planta.ts';
import { type Rota, rotas } from './rotas.ts';
import { Texto } from './texto.tsx';

export const ESTADOS: Record<EstadoTarefa, string> = {
  trabalhando: 'trabalhando', esperando: 'precisa de você', pronta: 'pronto', parada: 'parado', erro: 'falhou',
};

function Selo({ t }: { t: Pick<ResumoTarefa, 'estado'> }) {
  return <span className={`selo e-${t.estado}`}>{ESTADOS[t.estado]}</span>;
}

export function Equipe({ e, equipe }: { e: Escritorio; equipe: ResumoTarefa[] }) {
  const lista = funcionarios(e);
  const ativas = equipe.filter((t) => t.estado === 'trabalhando' || t.estado === 'esperando' || !t.vista);
  if (!lista.length) return <p className="aviso">{e.indexando ? 'Chamando a equipe…' : 'Você ainda não tem skills próprias.'}</p>;
  return (
    <>
      <p>Cada skill sua é um funcionário. Escolha um e escreva o que precisa: ele roda o Claude Code nesta máquina e usa o limite do seu plano.</p>
      {ativas.length > 0 && <><h3>Em andamento</h3><ListaTarefas tarefas={ativas} lista={lista} /></>}
      <h3>Funcionários</h3>
      <ul className="lista">
        {lista.map((f) => (
          <li key={f.id}><a className="item" href={rotas.funcionario(f.id)}><strong>{nomeFuncionario(f.titulo)}</strong><span className="descricao">{f.descricao}</span></a></li>
        ))}
      </ul>
    </>
  );
}

function ListaTarefas({ tarefas, lista }: { tarefas: ResumoTarefa[]; lista: Documento[] }) {
  return (
    <ul className="lista">
      {tarefas.map((t) => {
        const f = lista.find((x) => x.id === t.funcionario);
        return (
          <li key={t.id}>
            <a className="item" href={f ? rotas.funcionario(f.id, t.id) : rotas.conversa(t.id)}>
              <strong>{t.titulo}</strong>
              <small><Selo t={t} />{f && <span>{nomeFuncionario(f.titulo)}</span>}<span>{quando(t.atualizada)}</span></small>
            </a>
          </li>
        );
      })}
    </ul>
  );
}

interface Foto { nome: string; tipo: string; dados: string }
const TIPOS = ['image/png', 'image/jpeg', 'image/webp', 'image/gif'];

const lerFoto = (f: File) =>
  new Promise<Foto>((ok, falha) => {
    const r = new FileReader();
    r.onload = () => ok({ nome: f.name || 'imagem colada', tipo: f.type, dados: String(r.result).split(',')[1]! });
    r.onerror = () => falha(new Error('Não consegui ler a imagem.'));
    r.readAsDataURL(f);
  });

function Pedido({ rotulo, dica, foco, children, aoEnviar }: {
  rotulo: string; dica: string; foco?: boolean; children?: ReactNode; aoEnviar: (texto: string, imagens: { tipo: string; dados: string }[]) => Promise<void>;
}) {
  const [texto, definirTexto] = useState('');
  const [fotos, definirFotos] = useState<Foto[]>([]);
  const [erro, definirErro] = useState('');
  const [indo, definirIndo] = useState(false);
  const arquivo = useRef<HTMLInputElement>(null);

  const anexar = async (lista: Iterable<File>) => {
    const novas = [...lista].filter((f) => f.type.startsWith('image/'));
    if (!novas.length) return;
    if (novas.some((f) => !TIPOS.includes(f.type))) return definirErro('Use imagens PNG, JPG, WebP ou GIF.');
    if (novas.some((f) => f.size > 5e6 * 0.98)) return definirErro('Cada imagem pode ter até 5 MB.');
    if (fotos.length + novas.length > 5) return definirErro('Envie até 5 imagens por vez.');
    try {
      const lidas = await Promise.all(novas.map(lerFoto));
      definirFotos((a) => [...a, ...lidas]);
      definirErro('');
    } catch (x) {
      definirErro((x as Error).message);
    }
  };
  const mandar = async () => {
    if (indo || (!texto.trim() && !fotos.length)) return;
    definirIndo(true);
    try {
      await aoEnviar(texto, fotos.map(({ tipo, dados }) => ({ tipo, dados })));
      definirTexto('');
      definirFotos([]);
      definirErro('');
    } catch (x) {
      definirErro((x as Error).message);
    } finally {
      definirIndo(false);
    }
  };
  return (
    <form
      className="pedido" onSubmit={(x) => { x.preventDefault(); void mandar(); }}
      onDragOver={(x) => x.preventDefault()} onDrop={(x) => { x.preventDefault(); void anexar(x.dataTransfer.files); }}
    >
      <textarea
        aria-label={rotulo} placeholder={dica} rows={3} value={texto} autoFocus={foco} onChange={(x) => definirTexto(x.target.value)}
        onPaste={(x) => { if (x.clipboardData.files.length) { x.preventDefault(); void anexar(x.clipboardData.files); } }}
        onKeyDown={(x) => { if (x.key === 'Enter' && !x.shiftKey && !x.nativeEvent.isComposing) { x.preventDefault(); void mandar(); } }}
      />
      {fotos.length > 0 && (
        <ul className="fotos">
          {fotos.map((f, i) => (
            <li key={i}><img src={`data:${f.tipo};base64,${f.dados}`} alt={f.nome} /><button type="button" className="botao" aria-label={`Tirar ${f.nome}`} onClick={() => definirFotos(fotos.filter((_, k) => k !== i))}>Tirar</button></li>
          ))}
        </ul>
      )}
      <div className="acoes">
        <button type="submit" className="botao principal" disabled={indo || (!texto.trim() && !fotos.length)}>{indo ? 'Enviando…' : 'Enviar'}</button>
        <button type="button" className="botao" onClick={() => arquivo.current?.click()}>Anexar imagem</button>
        <input ref={arquivo} type="file" hidden multiple accept={TIPOS.join(',')} onChange={(x) => { void anexar(x.target.files ?? []); x.target.value = ''; }} />
        {children}
      </div>
      {erro && <p className="falha" role="alert">{erro}</p>}
    </form>
  );
}

const NOMES_CAMPO: Record<string, string> = {
  command: 'Comando', description: 'Para quê', file_path: 'Arquivo', content: 'Conteúdo', old_string: 'Trocar isto', new_string: 'Por isto',
  path: 'Pasta', pattern: 'Procurar', url: 'Endereço', query: 'Busca', prompt: 'Instrução',
};
const FERRAMENTAS: Record<string, string> = {
  Bash: 'rodar um comando', PowerShell: 'rodar um comando', Write: 'gravar um arquivo', Edit: 'editar um arquivo', Read: 'ler um arquivo',
  Glob: 'procurar arquivos', Grep: 'procurar em arquivos', WebFetch: 'abrir um site', WebSearch: 'pesquisar na web', NotebookEdit: 'editar um notebook',
};

function Permissao({ p, responder }: { p: Pendencia; responder: (r: Omit<RespostaPendencia, 'pendencia'>) => Promise<void> }) {
  const [indo, definirIndo] = useState(false);
  const [respostas, definirRespostas] = useState<Record<string, string[]>>({});
  const [outras, definirOutras] = useState<Record<string, string>>({});
  const mandar = (r: Omit<RespostaPendencia, 'pendencia'>) => {
    definirIndo(true);
    void responder(r).finally(() => definirIndo(false));
  };
  if (p.tipo === 'pergunta') {
    const final = Object.fromEntries((p.perguntas ?? []).map((q) => [q.question, [...(respostas[q.question] ?? []), ...(outras[q.question]?.trim() ? [outras[q.question]!.trim()] : [])].join(', ')]));
    return (
      <form className="pendencia" onSubmit={(x) => { x.preventDefault(); mandar({ decisao: 'permitir', respostas: final }); }}>
        {p.perguntas?.map((q) => (
          <fieldset key={q.question}>
            <legend>{q.question}</legend>
            {q.options.map((o) => (
              <label key={o.label}>
                <input
                  type={q.multiSelect ? 'checkbox' : 'radio'} name={q.question} checked={respostas[q.question]?.includes(o.label) ?? false}
                  onChange={(x) => {
                    const antes = respostas[q.question] ?? [];
                    definirRespostas({ ...respostas, [q.question]: q.multiSelect ? (x.target.checked ? [...antes, o.label] : antes.filter((a) => a !== o.label)) : [o.label] });
                    if (!q.multiSelect) definirOutras({ ...outras, [q.question]: '' });
                  }}
                />
                <span><strong>{o.label}</strong> <small>{o.description}</small></span>
              </label>
            ))}
            <input
              type="text" aria-label={`Outra resposta: ${q.question}`} placeholder="Outra resposta" value={outras[q.question] ?? ''}
              onChange={(x) => { definirOutras({ ...outras, [q.question]: x.target.value }); if (!q.multiSelect) definirRespostas({ ...respostas, [q.question]: [] }); }}
            />
          </fieldset>
        ))}
        <div className="acoes">
          <button type="submit" className="botao principal" disabled={indo || Object.values(final).some((r) => !r)}>Responder</button>
          <button type="button" className="botao" disabled={indo} onClick={() => mandar({ decisao: 'negar', motivo: 'O usuário preferiu não responder. Siga com o melhor padrão.' })}>Pular</button>
        </div>
      </form>
    );
  }
  return (
    <div className="pendencia" role="group" aria-label="Pedido de permissão">
      <strong>Posso {FERRAMENTAS[p.ferramenta] ?? `usar ${p.ferramenta}`}?</strong>
      <dl>{p.campos.map((c) => <div key={c.nome}><dt>{NOMES_CAMPO[c.nome] ?? c.nome}</dt><dd><pre>{c.valor}</pre></dd></div>)}</dl>
      {p.regras.length > 0 && <p className="regras">“Sempre nesta conversa” libera: {p.regras.map((r, i) => <code key={i}>{r}</code>)}</p>}
      <div className="acoes">
        <button type="button" className="botao principal" disabled={indo} onClick={() => mandar({ decisao: 'permitir' })}>Permitir</button>
        {p.regras.length > 0 && <button type="button" className="botao" disabled={indo} onClick={() => mandar({ decisao: 'sempre' })}>Sempre nesta conversa</button>}
        <button type="button" className="botao" disabled={indo} onClick={() => mandar({ decisao: 'negar' })}>Negar</button>
      </div>
    </div>
  );
}

function Conversa({ id, versao, f }: { id: string; versao: number; f: Documento }) {
  const { dados: t, erro } = usarDados<Tarefa>(`/api/equipe/tarefas/${encodeURIComponent(id)}`, versao);
  const [falha, definirFalha] = useState('');
  const fim = useRef<HTMLDivElement>(null);
  const url = `/api/equipe/tarefas/${encodeURIComponent(id)}`;
  const tamanho = t ? `${t.mensagens.length}:${t.pendencias.length}:${t.estado}` : '';
  useEffect(() => { fim.current?.scrollIntoView({ block: 'end' }); }, [tamanho]);
  // Quem está com a conversa aberta já viu a resposta.
  useEffect(() => { if (t && !t.vista) void enviar(`${url}/vista`).catch(() => {}); }, [t, url]);

  if (erro) return <p className="aviso">{erro}</p>;
  if (!t) return <p className="aviso">Abrindo a conversa…</p>;
  const ocupado = t.estado === 'trabalhando' || t.estado === 'esperando';
  return (
    <>
      <div className="mensagens">
        {!t.mensagens.length && <p className="aviso">As mensagens desta conversa não estão mais na máquina.</p>}
        {agruparMensagens(t.mensagens).map((b) =>
          'acoes' in b ? (
            <details key={b.seq} className="acoes-feitas"><summary>{b.acoes.length} {b.acoes.length === 1 ? 'ação' : 'ações'}</summary><ul>{b.acoes.map((a) => <li key={a.seq}>{a.texto}</li>)}</ul></details>
          ) : (
            <div key={b.seq} className={`fala ${b.papel}`}><small>{b.papel === 'voce' ? 'Você' : nomeFuncionario(f.titulo)}</small><Texto quebras={b.papel === 'voce'}>{b.texto}</Texto></div>
          ),
        )}
        {t.pendencias.map((p) => (
          <Permissao key={p.id} p={p} responder={(r) => enviar(`${url}/resposta`, { ...r, pendencia: p.id }).then(() => definirFalha(''), (x: Error) => definirFalha(x.message))} />
        ))}
        {t.erro && <p className="falha" role="alert">{t.erro}</p>}
        {falha && <p className="falha" role="alert">{falha}</p>}
      </div>
      {ocupado ? (
        <div className="acoes trabalhando" role="status">
          <Selo t={t} />
          <button type="button" className="botao" onClick={() => enviar(`${url}/parar`).catch((x: Error) => definirFalha(x.message))}>Parar</button>
        </div>
      ) : (
        <Pedido rotulo="Continuar a conversa" dica="Continuar a conversa" foco aoEnviar={(texto, imagens) => enviar(`${url}/mensagens`, { texto, imagens })} />
      )}
      <p className="caminho">Trabalhando em {t.cwd}</p>
      <div ref={fim} />
    </>
  );
}

export function PainelFuncionario({ e, equipe, rota, versaoEquipe }: { e: Escritorio; equipe: ResumoTarefa[]; rota: Rota; versaoEquipe: number }) {
  const f = funcionarios(e).find((x) => x.id === rota.id);
  const [projeto, definirProjeto] = useState('');
  const tarefa = rota.filtros.get('tarefa');
  const pedir = useCallback(async (texto: string, imagens: { tipo: string; dados: string }[]) => {
    const t = await enviar<Tarefa>('/api/equipe/tarefas', { funcionario: rota.id, texto, imagens, projeto: projeto || undefined });
    location.hash = rotas.funcionario(rota.id, t.id);
  }, [rota.id, projeto]);
  if (!f) return <p className="aviso">Esse funcionário não está mais na equipe.</p>;
  const nome = nomeFuncionario(f.titulo);
  const minhas = equipe.filter((t) => t.funcionario === f.id);
  return (
    <>
      <h2>{nome}</h2>
      <p className="descricao inteira">{f.descricao}</p>
      <div className="acoes">
        {tarefa && <a className="botao" href={rotas.funcionario(f.id)}>Novo pedido</a>}
        <a className="botao" href={rotas.doc(f.id)}>Ver a skill</a>
      </div>
      {tarefa ? <Conversa key={tarefa} id={tarefa} versao={versaoEquipe} f={f} /> : (
        <>
          <Pedido key={f.id} rotulo={`Pedido para ${nome}`} dica="O que você precisa? Dá para colar um print aqui." foco aoEnviar={pedir}>
            <label className="pasta">Pasta
              <select value={projeto} onChange={(x) => definirProjeto(x.target.value)}>
                <option value="">Pasta da equipe</option>
                {e.projetos.map((p) => <option key={p.id} value={p.id}>{p.nome}</option>)}
              </select>
            </label>
          </Pedido>
          {minhas.length > 0 && <><h3>Pedidos anteriores</h3><ListaTarefas tarefas={minhas} lista={[f]} /></>}
        </>
      )}
    </>
  );
}
