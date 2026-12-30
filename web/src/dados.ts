import { useEffect, useState } from 'react';

export async function pedir<T>(url: string, sinal?: AbortSignal): Promise<T> {
  const r = await fetch(url, { signal: sinal });
  if (!r.ok) throw new Error(r.status === 404 ? 'Não encontrado. Pode ter sido apagado.' : 'O servidor do escritório não respondeu.');
  return r.json() as Promise<T>;
}

/** Busca uma URL e refaz quando ela ou a versão dos dados muda, mantendo o que já está na tela. */
export function usarDados<T>(url: string, versao = 0): { dados: T | null; erro: string | null } {
  const [estado, definir] = useState<{ url: string; dados: T | null; erro: string | null }>({ url, dados: null, erro: null });
  useEffect(() => {
    const c = new AbortController();
    pedir<T>(url, c.signal).then(
      (dados) => definir({ url, dados, erro: null }),
      (e: Error) => { if (!c.signal.aborted) definir({ url, dados: null, erro: e.message }); },
    );
    return () => c.abort();
  }, [url, versao]);
  return estado.url === url ? estado : { dados: null, erro: null };
}

const relativo = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto' });
export function quando(iso: string | null): string {
  if (!iso) return '';
  const min = (Date.parse(iso) - Date.now()) / 60_000;
  if (min > -60) return relativo.format(Math.round(min), 'minute');
  if (min > -60 * 24) return relativo.format(Math.round(min / 60), 'hour');
  if (min > -60 * 24 * 7) return relativo.format(Math.round(min / 1440), 'day');
  return new Date(iso).toLocaleDateString('pt-BR', { day: 'numeric', month: 'short', year: 'numeric' });
}

export async function enviar<T = unknown>(url: string, corpo: object = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
  } catch {
    throw new Error('Sem contato com o servidor do escritório.');
  }
  const dados = await r.json().catch(() => null);
  if (!r.ok) throw new Error(dados?.erro ?? 'O servidor do escritório recusou o pedido.');
  return dados as T;
}

/** Texto sem acento e em minúsculas, para comparar. */
export const simples = (t: string) => t.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
