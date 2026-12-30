import { useEffect, useRef, useState } from 'react';
import type { ResultadoBusca } from '../../compartilhado/tipos.ts';
import { pedir } from './dados.ts';
import { rotas } from './rotas.ts';

const TIPOS = { conversa: 'Conversa', habilidade: 'Skill', memoria: 'Memória', plano: 'Plano', nota: 'Nota' };

function Trecho({ t }: { t: string }) {
  return <>{t.split('\u0001').map((p, i) => {
    if (i === 0) return p;
    const [marcado, resto] = p.split('\u0002');
    return <span key={i}><mark>{marcado}</mark>{resto}</span>;
  })}</>;
}

export function Busca({ fechar }: { fechar: () => void }) {
  const [q, definirQ] = useState('');
  const [itens, definirItens] = useState<ResultadoBusca[] | null>(null);
  const [erro, definirErro] = useState('');
  const [sel, definirSel] = useState(0);
  const caixa = useRef<HTMLDialogElement>(null);
  const lista = useRef<HTMLUListElement>(null);

  useEffect(() => { caixa.current?.showModal(); }, []);
  useEffect(() => {
    if (!q.trim()) return definirItens(null);
    const c = new AbortController();
    const t = setTimeout(() => {
      pedir<ResultadoBusca[]>(`/api/busca?q=${encodeURIComponent(q)}`, c.signal).then(
        (r) => { definirItens(r); definirSel(0); definirErro(''); },
        (e: Error) => { if (!c.signal.aborted) definirErro(e.message); },
      );
    }, 120);
    return () => { clearTimeout(t); c.abort(); };
  }, [q]);
  useEffect(() => { lista.current?.children[sel]?.scrollIntoView({ block: 'nearest' }); }, [sel]);

  const abrir = (r: ResultadoBusca) => {
    location.hash = r.tipo === 'conversa' ? rotas.conversa(r.ref, r.seq) : r.tipo === 'nota' ? rotas.nota(r.ref) : rotas.doc(r.ref);
    fechar();
  };
  return (
    <dialog ref={caixa} className="busca" aria-label="Buscar no escritório" onClose={fechar} onClick={(e) => e.target === caixa.current && fechar()}>
      <input
        autoFocus type="text" role="combobox" aria-expanded={!!itens?.length} aria-controls="resultados" aria-activedescendant={itens?.length ? `r${sel}` : undefined}
        placeholder="Buscar em conversas, skills, notas, memórias e planos" aria-label="Buscar" value={q} onChange={(e) => definirQ(e.target.value)}
        onKeyDown={(e) => {
          if (!itens?.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); definirSel((sel + 1) % itens.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); definirSel((sel + itens.length - 1) % itens.length); }
          else if (e.key === 'Enter') { e.preventDefault(); abrir(itens[sel]!); }
        }}
      />
      {erro && <p className="aviso">{erro}</p>}
      {itens?.length === 0 && <p className="aviso">Nada encontrado para “{q}”.</p>}
      {!!itens?.length && (
        <ul id="resultados" role="listbox" ref={lista}>
          {itens.map((r, i) => (
            <li key={`${r.tipo}:${r.ref}`} id={`r${i}`} role="option" aria-selected={i === sel} onMouseMove={() => definirSel(i)} onClick={() => abrir(r)}>
              <span className="tipo">{TIPOS[r.tipo]}</span>
              <span><strong>{r.titulo}</strong> <small>{r.detalhe}</small>{r.trecho && <span className="trecho"><Trecho t={r.trecho} /></span>}</span>
            </li>
          ))}
        </ul>
      )}
    </dialog>
  );
}
