// Sala do Obsidian: só leitura. Nada aqui grava no vault.
import { type ReactNode, useMemo, useState } from 'react';
import type { Documento, Escritorio, Nota } from '../../compartilhado/tipos.ts';
import { quando, simples, usarDados } from './dados.ts';
import { type Rota, rotas } from './rotas.ts';
import { Texto } from './texto.tsx';
import { montarArvore, paraMarkdown, type Pasta } from './vault.ts';

function Ramo({ p, aberta }: { p: Pasta; aberta: string }) {
  const contem = aberta === p.caminho || aberta.startsWith(`${p.caminho}/`);
  const link = <a href={rotas.sala('obsidian', { pasta: p.caminho })} aria-current={aberta === p.caminho ? 'page' : undefined}>{p.nome} <small>{p.total}</small></a>;
  if (!p.pastas.length) return <li className="folha">{link}</li>;
  return (
    <li>
      <details open={contem} key={String(contem)}>
        <summary>{link}</summary>
        <ul>{p.pastas.map((f) => <Ramo key={f.caminho} p={f} aberta={aberta} />)}</ul>
      </details>
    </li>
  );
}

function Migalhas({ pasta }: { pasta: string }) {
  const partes = pasta.split('/').filter(Boolean);
  return (
    <nav className="migalhas" aria-label="Pasta">
      <a href={rotas.sala('obsidian')}>Vault</a>
      {partes.map((p, i) => <span key={i}> / <a href={rotas.sala('obsidian', { pasta: partes.slice(0, i + 1).join('/') })}>{p}</a></span>)}
    </nav>
  );
}

function Cartoes({ notas, mostrarPasta }: { notas: Documento[]; mostrarPasta?: boolean }) {
  return (
    <ul className="cartoes">
      {notas.map((n) => (
        <li key={n.id}>
          <a href={rotas.nota(n.id)}>
            <strong>{n.titulo}</strong>
            {n.descricao && <span className="descricao">{n.descricao}</span>}
            <small>{mostrarPasta && n.pasta ? `${n.pasta} · ` : ''}{quando(n.alterado)}</small>
          </a>
        </li>
      ))}
    </ul>
  );
}

function Propriedade({ valor, nota }: { valor: unknown; nota: Nota }): ReactNode {
  if (Array.isArray(valor)) return <span className="fichas">{valor.map((v, i) => <span key={i} className="ficha"><Propriedade valor={v} nota={nota} /></span>)}</span>;
  if (valor === null || valor === undefined || valor === '') return <span className="vazio">vazio</span>;
  if (typeof valor === 'boolean') return valor ? 'sim' : 'não';
  if (typeof valor === 'object') return <code>{JSON.stringify(valor)}</code>;
  const link = /^\[\[([^\]|#]*)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]$/.exec(String(valor));
  if (!link) return String(valor);
  const texto = link[2] ?? link[1]!.split('/').at(-1);
  const id = nota.links[link[1]!.trim()];
  return id ? <a href={rotas.nota(id)}>{texto}</a> : texto;
}

function PainelNota({ id, versao }: { id: string; versao: number }) {
  const { dados: n, erro } = usarDados<Nota>(`/api/notas/${encodeURIComponent(id)}`, versao);
  const texto = useMemo(() => (n ? paraMarkdown(n.corpo, n) : ''), [n]);
  if (erro) return <p className="aviso">{erro}</p>;
  if (!n) return <p className="aviso">Abrindo a nota…</p>;
  const props = Object.entries(n.propriedades);
  const repeteTitulo = new RegExp(`^\\s*#\\s+${n.titulo.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'im');
  return (
    <article>
      <Migalhas pasta={n.pasta ?? ''} />
      <h2>{n.titulo}</h2>
      <p className="caminho">Alterada {quando(n.alterado)} · somente leitura</p>
      {props.length > 0 && (
        <details className="propriedades" open={props.length <= 5}>
          <summary>{props.length} {props.length === 1 ? 'propriedade' : 'propriedades'}</summary>
          <dl>{props.map(([k, v]) => <div key={k}><dt>{k}</dt><dd><Propriedade valor={v} nota={n} /></dd></div>)}</dl>
        </details>
      )}
      <Texto quebras>{texto.replace(repeteTitulo, '')}</Texto>
      {n.citadaPor.length > 0 && (
        <section className="citada">
          <h3>Citada em {n.citadaPor.length} {n.citadaPor.length === 1 ? 'nota' : 'notas'}</h3>
          <ul>{n.citadaPor.slice(0, 60).map((c) => <li key={c.id}><a href={rotas.nota(c.id)}>{c.titulo}</a> <small>{c.pasta}</small></li>)}</ul>
          {n.citadaPor.length > 60 && <small>e mais {n.citadaPor.length - 60}</small>}
        </section>
      )}
    </article>
  );
}

export function Obsidian({ e, rota, versao }: { e: Escritorio; rota: Rota; versao: number }) {
  const [q, definirQ] = useState('');
  const notas = useMemo(() => e.documentos.filter((d) => d.tipo === 'nota').sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR', { numeric: true })), [e]);
  const arvore = useMemo(() => montarArvore(notas.map((n) => n.pasta ?? '')), [notas]);
  const aberta = rota.tela === 'nota' ? notas.find((n) => n.id === rota.id) : undefined;
  const pasta = aberta ? (aberta.pasta ?? '') : (rota.filtros.get('pasta') ?? '');
  const raiz = rota.filtros.get('raiz') === '1';

  if (!notas.length) {
    return <p className="aviso">{e.indexando ? 'Lendo as notas…' : 'Não consegui ler o vault. Confira se o Google Drive está aberto e o caminho em config.local.json.'}</p>;
  }
  let conteudo: ReactNode;
  if (q.trim()) {
    const achadas = notas.filter((n) => simples(`${n.titulo} ${n.pasta} ${n.descricao}`).includes(simples(q.trim())));
    conteudo = (
      <>
        <h2>{achadas.length} {achadas.length === 1 ? 'nota' : 'notas'} com “{q.trim()}”</h2>
        <p className="caminho">Procura no título, na pasta e no resumo. Para procurar no texto todo, use Ctrl+K.</p>
        <Cartoes notas={achadas.slice(0, 100)} mostrarPasta />
      </>
    );
  } else if (rota.tela === 'nota') conteudo = <PainelNota key={rota.id} id={rota.id} versao={versao} />;
  else if (pasta || raiz) {
    const aqui = notas.filter((n) => n.pasta === pasta);
    const dentro = [...new Set(notas.filter((n) => n.pasta?.startsWith(`${pasta}/`)).map((n) => n.pasta!.slice(pasta.length + 1).split('/')[0]!))].sort();
    conteudo = (
      <>
        {pasta && <Migalhas pasta={pasta.split('/').slice(0, -1).join('/')} />}
        <h2>{pasta ? pasta.split('/').at(-1) : 'Notas na raiz'}</h2>
        {pasta && dentro.length > 0 && (
          <ul className="pastas">{dentro.map((d) => <li key={d}><a href={rotas.sala('obsidian', { pasta: `${pasta}/${d}` })}><strong>{d}</strong><small>{notas.filter((n) => `${n.pasta}/`.startsWith(`${pasta}/${d}/`)).length} notas</small></a></li>)}</ul>
        )}
        {aqui.length > 0 ? <Cartoes notas={aqui} /> : !dentro.length && <p className="aviso">Nenhuma nota nesta pasta.</p>}
      </>
    );
  } else {
    const recentes = [...notas].sort((a, b) => b.alterado.localeCompare(a.alterado)).slice(0, 12);
    const naRaiz = notas.filter((n) => !n.pasta).length;
    conteudo = (
      <>
        <h2>Suas notas</h2>
        <p className="caminho">{notas.length} notas · somente leitura</p>
        <ul className="pastas">
          {arvore.map((p) => <li key={p.caminho}><a href={rotas.sala('obsidian', { pasta: p.caminho })}><strong>{p.nome}</strong><small>{p.total} {p.total === 1 ? 'nota' : 'notas'}</small></a></li>)}
          {naRaiz > 0 && <li><a href={rotas.sala('obsidian', { raiz: '1' })}><strong>Raiz do vault</strong><small>{naRaiz} {naRaiz === 1 ? 'nota' : 'notas'}</small></a></li>}
        </ul>
        <h3>Alteradas por último</h3>
        <Cartoes notas={recentes} mostrarPasta />
      </>
    );
  }
  return (
    <div className="obsidian">
      <div className="arvore">
        <input type="search" aria-label="Filtrar notas" placeholder="Filtrar notas" value={q} onChange={(x) => definirQ(x.target.value)} />
        <nav aria-label="Pastas do vault" onClick={() => definirQ('')}><ul>{arvore.map((p) => <Ramo key={p.caminho} p={p} aberta={pasta} />)}</ul></nav>
      </div>
      <div className="leitura" onClick={(x) => (x.target as HTMLElement).closest('a') && definirQ('')}>{conteudo}</div>
    </div>
  );
}
