// Criptografia das credenciais (AES-GCM com chave derivada da senha via PBKDF2).
const te = new TextEncoder();
const td = new TextDecoder();
const b64 = (u8) => btoa(String.fromCharCode(...u8));
const ub64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function chave(senha, sal, n) {
  const base = await crypto.subtle.importKey('raw', te.encode(senha), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: sal, iterations: n, hash: 'SHA-256' },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']
  );
}

export async function cifrar(obj, senha, n = 310000) {
  const sal = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const k = await chave(senha, sal, n);
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, te.encode(JSON.stringify(obj))));
  return { n, s: b64(sal), i: b64(iv), c: b64(c) };
}

export async function decifrar(pac, senha) {
  try {
    const k = await chave(senha, ub64(pac.s), pac.n);
    const p = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(pac.i) }, k, ub64(pac.c));
    return JSON.parse(td.decode(p));
  } catch {
    return null;
  }
}

// Sessão do MEGA guardada no aparelho, cifrada com um segredo que só existe
// depois que a senha do app abre a credencial (sem senha, não dá para ler).
async function chaveSegredo(segredo) {
  const h = await crypto.subtle.digest('SHA-256', te.encode(segredo));
  return crypto.subtle.importKey('raw', h, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function cifrarRapido(obj, segredo) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await chaveSegredo(segredo), te.encode(JSON.stringify(obj))));
  return { i: b64(iv), c: b64(c) };
}

export async function decifrarRapido(pac, segredo) {
  try {
    const p = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: ub64(pac.i) }, await chaveSegredo(segredo), ub64(pac.c));
    return JSON.parse(td.decode(p));
  } catch {
    return null;
  }
}
