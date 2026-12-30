import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { Conversa, Escritorio, ResumoTarefa } from '../../compartilhado/tipos.ts';
import { Busca } from './busca.tsx';
import { pedir, usarDados } from './dados.ts';
import './estilo.css';
import { Cena, criarJogo } from './mapa/cena.ts';
import { montarPlanta, type Objeto, objetoDaRota } from './mapa/planta.ts';
import { Painel, tituloDoPainel } from './paineis.tsx';
import { lerRota, SALAS, rotas } from './rotas.ts';

function usarHash(): string {
  const [h, definir] = useState(location.hash);
  useEffect(() => {
    const f = () => definir(location.hash);
    addEventListener('hashchange', f);
    return () => removeEventListener('hashchange', f);
  }, []);
  return h;
}

function App() {
  const hash = usarHash();
  const rota = useMemo(() => lerRota(hash), [hash]);
  const [versao, definirVersao] = useState(0);
  const [ligado, definirLigado] = useState(true);
  const [buscando, definirBuscando] = useState(false);
  const [perto, definirPerto] = useState<Objeto | null>(null);
  const { dados, erro } = usarDados<Escritorio>('/api/escritorio', versao);
  // Se uma atualização falhar, segue mostrando os últimos dados bons.
  const ultimo = useRef<Escritorio | null>(null);
  if (dados) ultimo.current = dados;
  const e = ultimo.current;
  const [versaoEquipe, definirVersaoEquipe] = useState(0);
  const equipeNova = usarDados<ResumoTarefa[]>('/api/equipe', versaoEquipe).dados;
  const ultimaEquipe = useRef<ResumoTarefa[]>([]);
  if (equipeNova) ultimaEquipe.current = equipeNova;
  const equipe = ultimaEquipe.current;

  useEffect(() => {
    const s = new EventSource('/api/eventos');
    s.addEventListener('mudou', () => definirVersao((v) => v + 1));
    s.addEventListener('equipe', () => definirVersaoEquipe((v) => v + 1));
    s.onopen = () => { definirLigado(true); definirVersao((v) => v + 1); definirVersaoEquipe((v) => v + 1); };
    s.onerror = () => definirLigado(false);
    return () => s.close();
  }, []);

  const lugar = useRef<HTMLDivElement>(null);
  const cena = useRef<Cena | null>(null);
  // Rota aberta pelo próprio avatar: ele já está lá, não precisa andar.
  const doAvatar = useRef('');
  const abrir = useCallback((h: string) => {
    doAvatar.current = h;
    location.hash = h;
  }, []);
  useEffect(() => {
    const c = new Cena({
      perto: definirPerto,
      interagir: (o) => o.rota && abrir(o.rota),
      pessoa: (p) => abrir(p.rota),
    });
    cena.current = c;
    const jogo = criarJogo(lugar.current!, c);
    return () => jogo.destroy(true);
  }, [abrir]);

  const planta = useMemo(() => (e ? montarPlanta(e, equipe) : null), [e, equipe]);
  const assinatura = useMemo(() => JSON.stringify(planta && [planta.objetos, planta.pessoas]), [planta]);
  useEffect(() => { if (planta) cena.current?.definir(planta); }, [assinatura]);

  const temPlanta = planta !== null;
  useEffect(() => {
    if (!planta || !e || !rota.tela) return;
    if (doAvatar.current === hash) return void (doAvatar.current = '');
    let valido = true;
    const ir = (projeto?: string) => {
      const o = objetoDaRota(planta, e, hash, projeto);
      if (valido && o) cena.current?.irPara(o);
    };
    if (rota.tela === 'conversa') pedir<Conversa>(`/api/conversas/${encodeURIComponent(rota.id)}`).then((c) => ir(c.projeto), () => {});
    else ir();
    return () => { valido = false; };
  }, [hash, temPlanta]);

  const fechar = useCallback(() => { location.hash = '#/'; }, []);
  useEffect(() => {
    const f = (ev: KeyboardEvent) => {
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        definirBuscando(true);
      } else if (ev.key === 'Escape' && !document.querySelector('dialog[open]')) fechar();
    };
    addEventListener('keydown', f);
    return () => removeEventListener('keydown', f);
  }, [fechar]);

  const corpo = useRef<HTMLDivElement>(null);
  useEffect(() => { corpo.current?.scrollTo(0, 0); }, [hash]);

  const largo = rota.tela === 'obsidian' || rota.tela === 'nota';
  const chamando = equipe.filter((t) => t.estado === 'esperando').length;
  return (
    <div className={`app${rota.tela ? ' com-painel' : ''}${largo ? ' largo' : ''}`}>
      <header>
        <h1>AI Office</h1>
        <nav aria-label="Salas">
          {SALAS.map((s) => <a key={s.id} href={rotas.sala(s.id)} aria-current={rota.tela === s.id ? 'page' : undefined}>{s.nome}{s.id === 'equipe' && chamando > 0 && <span className="contador" title="Pedidos esperando você">{chamando}</span>}</a>)}
        </nav>
        <button type="button" className="abrir-busca" onClick={() => definirBuscando(true)}>Buscar <kbd>Ctrl K</kbd></button>
      </header>
      <main>
        <div className="mapa" ref={lugar} aria-hidden="true" />
        <p className="dica">
          {perto ? <><kbd>E</kbd> abrir <strong>{perto.rotulo}</strong> · {perto.detalhe}</> : <>Ande com <kbd>WASD</kbd> ou clique no destino · role para dar zoom</>}
        </p>
        {(!ligado || (erro && !e)) && <p className="queda" role="status">Sem contato com o servidor do escritório. Tentando de novo…</p>}
        {e?.indexando && !e.totais.conversas && <p className="queda" role="status">Lendo suas conversas pela primeira vez…</p>}
      </main>
      {rota.tela && (
        <aside aria-label={tituloDoPainel(rota)}>
          <div className="topo">
            <button type="button" className="botao" onClick={() => history.back()}>Voltar</button>
            <span>{tituloDoPainel(rota)}</span>
            <button type="button" className="botao" onClick={fechar}>Fechar <kbd>Esc</kbd></button>
          </div>
          <div className="corpo" ref={corpo}>{e ? <Painel e={e} rota={rota} versao={versao} equipe={equipe} versaoEquipe={versaoEquipe} /> : <p className="aviso">Carregando…</p>}</div>
        </aside>
      )}
      {buscando && <Busca fechar={() => definirBuscando(false)} />}
    </div>
  );
}

createRoot(document.getElementById('raiz')!).render(<App />);
