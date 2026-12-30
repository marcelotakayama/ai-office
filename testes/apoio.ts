import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Acesso } from '../server/acesso.ts';
import { abrirBanco, Indice } from '../server/indice.ts';

export const ID1 = '11111111-1111-4111-8111-111111111111';
export const ID2 = '22222222-2222-4222-8222-222222222222';

export const linha = (o: object) => `${JSON.stringify(o)}\n`;
export const fala = (tipo: 'user' | 'assistant', texto: string, extra: object = {}) =>
  linha({
    parentUuid: null, isSidechain: false, type: tipo, message: { role: tipo, content: tipo === 'user' ? texto : [{ type: 'text', text: texto }] },
    timestamp: '2026-12-20T10:00:00.000Z', cwd: 'C:\\codigo\\loja', entrypoint: 'cli', gitBranch: 'main', ...extra,
  });

export function criarCasa(): { claude: string; vault: string; escrever: (rel: string, texto: string) => string } {
  const raiz = mkdtempSync(path.join(tmpdir(), 'ai-office-'));
  const claude = path.join(raiz, '.claude');
  const vault = path.join(raiz, 'vault');
  const escrever = (rel: string, texto: string) => {
    const p = path.join(raiz, rel);
    mkdirSync(path.dirname(p), { recursive: true });
    writeFileSync(p, texto);
    return p;
  };
  escrever('.claude/.credentials.json', '{"segredo":"nao-pode-vazar"}');
  escrever('.claude/CLAUDE.md', '# Regras\n\nSempre em português.');
  escrever(`.claude/projects/C--codigo-loja/${ID1}.jsonl`,
    fala('user', 'Como faço a migração do banco?') +
    linha({ type: 'ai-title', aiTitle: 'Migração do banco', sessionId: ID1 }) +
    fala('assistant', 'Primeiro crie uma decisão registrada.'));
  escrever(`.claude/projects/C--codigo-loja/${ID1}/subagents/agent-abc.jsonl`, fala('user', 'Procure os arquivos', { isSidechain: true }));
  escrever(`.claude/projects/C--codigo-auto/${ID2}.jsonl`, fala('user', 'Tarefa de auditoria', { entrypoint: 'sdk-cli', cwd: 'C:\\codigo\\auto' }));
  escrever('.claude/projects/C--codigo-loja/memory/preferencias.md', '---\nname: preferencias\ndescription: gosta de testes\n---\nTexto');
  escrever(`.claude/plans/${ID1}-drafts/plan-for-review.md`, '# Plano: Loja nova\n\n- passo');
  escrever('.claude/skills/resumir/SKILL.md', '---\nname: resumir\ndescription: Resume textos\n---\n# Resumir');
  escrever('.claude/skills/.trash/velha/SKILL.md', '---\nname: velha\n---\n');
  escrever('.claude/skills/quebrada/SKILL.md', '---\nname: quebrada\ndescription: Use quando: pedirem: algo\n---\ncorpo');
  escrever('.claude/commands/publicar.md', '---\ndescription: Publica\n---\nfaça');
  escrever('vault/Dev/loja/_index.md', '---\nrepo: loja\n---\n# loja\n');
  escrever('vault/Diario/2026-12-20.md', '# privado');
  return { claude, vault, escrever };
}

export function criarIndice(claude: string, vault: string | null = null): Indice {
  return new Indice(abrirBanco(':memory:'), new Acesso(), claude, vault);
}
