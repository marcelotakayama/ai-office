const M = '••••••';

const TOKENS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\b(?:sbp|sb_secret|sb_publishable|sk_live|sk_test|rk_live|whsec|npm|figd|glpat)[_-][A-Za-z0-9_-]{16,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bAIza[0-9A-Za-z_-]{30,}/g,
  /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g,
];

/** Esconde tokens reconhecíveis. É uma rede de segurança: segredos sem formato conhecido passam. */
export function mascarar(texto: string): string {
  let t = texto;
  for (const r of TOKENS) t = t.replace(r, M);
  t = t.replace(/\b([a-z][a-z0-9+.-]*:\/\/[^\s:/@]+:)[^\s@/]+@/gi, `$1${M}@`);
  t = t.replace(/\b(bearer\s+)[A-Za-z0-9._~+/=-]{16,}/gi, `$1${M}`);
  // senha=..., "api_key": "..."; o valor precisa ter dígito para não esconder código comum.
  return t.replace(
    /((?:password|passwd|senha|secret|token|api[_-]?key|access[_-]?key)["']?\s*[:=]\s*["']?)(?=[^\s"',;]*\d)[^\s"',;(){}]{8,}/gi,
    `$1${M}`,
  );
}
