// Camada de armazenamento: tudo o que fala com o MEGA fica aqui.
//
// Estrutura dentro da conta MEGA (compatível com a versão anterior do app):
//   <pasta>/<álbum>/...               mídias compartilhadas (álbuns direto na pasta principal)
//   <pasta>/.miniaturas/<id>.jpg      miniaturas
//   <pasta>/.privado/<pasta>/...      pastas ocultas (só o dono vê)
//   <pasta>/.excluidos/...            mídias apagadas (só o dono vê)
//   <pasta>/.conversas/<id>.json      comentários de cada mídia ("livre" = conversa livre)
// Pastas que começam com "." nunca aparecem como álbum.

const EXT_VIDEO = ['mp4', 'mov', 'm4v', 'webm', '3gp', 'mkv'];
const MIME = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp',
  heic: 'image/heic', heif: 'image/heif', avif: 'image/avif',
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', '3gp': 'video/3gpp', mkv: 'video/x-matroska',
};
const SEP = '~'; // separa a pasta de origem do nome nas mídias excluídas

import { cifrarRapido, decifrarRapido } from './cripto.js';

const ext = (nome) => (nome.split('.').pop() || '').toLowerCase();
const nomeReal = (nome) => (nome.includes(SEP) ? nome.slice(nome.indexOf(SEP) + 1) : nome);

export class Nuvem {
  static async conectar({ email, senha, pasta }, aoMudar) {
    const { Storage } = await import('./megajs.mjs');
    const chaveLocal = 'nt_s';
    const segredo = `${email}|${senha}|sessao`;
    let st = null;
    // 1) tenta reaproveitar a sessão salva (bem mais rápido que um login completo)
    try {
      const salvo = JSON.parse(localStorage.getItem(chaveLocal) || 'null');
      const sess = salvo && (await decifrarRapido(salvo, segredo));
      if (sess) {
        st = Storage.fromJSON({ ...sess, options: { keepalive: true } });
        await st.reload();
      }
    } catch (e) {
      console.warn('sessão salva não serviu', e);
      try { st && st.close(); } catch { /* ignora */ }
      st = null;
    }
    // 2) login completo e salva a sessão para as próximas vezes
    if (!st) {
      st = await new Storage({ email, password: senha, keepalive: true, autoload: true }).ready;
      try {
        const j = st.toJSON();
        const sess = { key: j.key, sid: j.sid, name: j.name, user: j.user }; // nunca guarda e-mail/senha
        localStorage.setItem(chaveLocal, JSON.stringify(await cifrarRapido(sess, segredo)));
      } catch { /* ignora */ }
    }
    const n = new Nuvem(st);
    await n.preparar(pasta || 'Arquivos');
    let t = null;
    const avisar = (f) => { clearTimeout(t); t = setTimeout(() => aoMudar && aoMudar(f), 350); };
    for (const ev of ['add', 'move', 'delete', 'update']) st.on(ev, avisar);
    return n;
  }

  constructor(st) {
    this.st = st;
    this.cacheMini = new Map();   // nodeId -> Promise<Uint8Array|null>
    this.cacheConversa = new Map(); // id -> { chave, msgs }
  }

  async pasta(pai, nome) {
    let f = (pai.children || []).find((c) => c.directory && c.name === nome);
    if (!f) f = await pai.mkdir(nome);
    return f;
  }

  async preparar(base) {
    this.base = await this.pasta(this.st.root, base);
    this.albuns = this.base;
    this.miniaturas = await this.pasta(this.base, '.miniaturas');
    this.privado = await this.pasta(this.base, '.privado');
    this.excluidos = await this.pasta(this.base, '.excluidos');
    this.conversas = await this.pasta(this.base, '.conversas');
  }

  fechar() { try { this.st.close(); } catch { /* ignora */ } }

  // ---------- listagens ----------
  subpastas(raiz) {
    return (raiz.children || []).filter((c) => c.directory && !c.name.startsWith('.'))
      .sort((a, b) => a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }));
  }

  midias(pasta) {
    return (pasta.children || []).filter((c) => !c.directory)
      .sort((a, b) => this.data(b) - this.data(a));
  }

  data(f) {
    const n = parseInt(nomeReal(f.name), 10);
    return Number.isFinite(n) && n > 1e12 ? n : (f.timestamp || 0) * 1000;
  }

  ehVideo(f) { return EXT_VIDEO.includes(ext(f.name)); }
  mime(f) { return MIME[ext(f.name)] || 'application/octet-stream'; }
  porId(id) { return this.st.files[id] || null; }

  // ---------- álbuns ----------
  async criarAlbum(raiz, nome) { return raiz.mkdir(nome.trim()); }
  async renomear(pasta, nome) { return pasta.rename(nome.trim()); }
  async apagarAlbumVazio(pasta) {
    if ((pasta.children || []).length) throw new Error('O álbum não está vazio.');
    return pasta.delete(true);
  }

  // ---------- envio / download ----------
  async enviar(pasta, { ext: e, dados, mini }, aoProgresso) {
    const nome = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${e}`;
    const up = pasta.upload({ name: nome, size: dados.length }, dados);
    up.on('progress', (p) => aoProgresso && aoProgresso(p.bytesUploaded / (p.bytesTotal || 1)));
    const arq = await up.complete;
    if (mini) {
      try {
        const m = this.miniaturas.upload({ name: `${arq.nodeId}.jpg`, size: mini.length }, mini);
        await m.complete;
        this.cacheMini.set(arq.nodeId, Promise.resolve(mini));
      } catch (e2) { console.warn('miniatura', e2); }
    }
    return arq;
  }

  baixar(f, aoProgresso) {
    return new Promise((ok, erro) => {
      const partes = [];
      const s = f.download({});
      s.on('data', (d) => partes.push(d));
      s.on('progress', (p) => aoProgresso && aoProgresso(p.bytesLoaded / (p.bytesTotal || 1)));
      s.on('error', erro);
      s.on('end', () => ok(new Blob(partes, { type: this.mime(f) })));
    });
  }

  miniatura(f) {
    if (!this.cacheMini.has(f.nodeId)) {
      const arq = (this.miniaturas.children || []).find((c) => c.name === `${f.nodeId}.jpg`);
      this.cacheMini.set(f.nodeId, arq ? arq.downloadBuffer({}).catch(() => null) : Promise.resolve(null));
    }
    return this.cacheMini.get(f.nodeId);
  }

  // ---------- excluir / restaurar / mover ----------
  async excluir(f) {
    const origem = f.parent ? f.parent.nodeId : '';
    await f.rename(`${origem}${SEP}${nomeReal(f.name)}`);
    await f.moveTo(this.excluidos);
  }

  async restaurar(f) {
    const origemId = f.name.includes(SEP) ? f.name.slice(0, f.name.indexOf(SEP)) : '';
    let destino = origemId && this.st.files[origemId];
    if (!destino || !destino.directory) {
      destino = this.subpastas(this.albuns)[0] || (await this.criarAlbum(this.albuns, 'Restaurados'));
    }
    await f.rename(nomeReal(f.name));
    await f.moveTo(destino);
  }

  async apagarDeVez(f) {
    const id = f.nodeId;
    await f.delete(true);
    const extras = [
      ...(this.miniaturas.children || []).filter((c) => c.name === `${id}.jpg`),
      ...(this.conversas.children || []).filter((c) => c.name === `${id}.json`),
    ];
    for (const x of extras) x.delete(true).catch(() => {});
    this.cacheMini.delete(id);
    this.cacheConversa.delete(id);
  }

  async mover(f, destino) { await f.moveTo(destino); }

  // ---------- conversas ----------
  arquivosConversa(id) {
    return (this.conversas.children || []).filter((c) => c.name === `${id}.json`);
  }

  async lerConversa(id) {
    const arqs = this.arquivosConversa(id);
    const chave = arqs.map((a) => a.nodeId).sort().join(',');
    const c = this.cacheConversa.get(id);
    if (c && c.chave === chave) return c.msgs;
    const listas = await Promise.all(arqs.map(async (a) => {
      try { return JSON.parse(new TextDecoder().decode(await a.downloadBuffer({}))); } catch { return []; }
    }));
    const porId = new Map();
    for (const l of listas) for (const m of (Array.isArray(l) ? l : [])) porId.set(m.id, m);
    const msgs = [...porId.values()].sort((a, b) => a.ts - b.ts);
    this.cacheConversa.set(id, { chave, msgs });
    return msgs;
  }

  qtdComentarios(id) {
    const c = this.cacheConversa.get(id);
    return c ? c.msgs.length : null;
  }

  async enviarMensagem(id, msg) {
    const antigos = this.arquivosConversa(id);
    const msgs = await this.lerConversa(id);
    const todas = [...msgs.filter((m) => m.id !== msg.id), msg].sort((a, b) => a.ts - b.ts);
    const dados = new TextEncoder().encode(JSON.stringify(todas));
    const up = this.conversas.upload({ name: `${id}.json`, size: dados.length }, dados);
    const novo = await up.complete;
    for (const a of antigos) a.delete(true).catch(() => {});
    this.cacheConversa.set(id, { chave: novo.nodeId, msgs: todas });
    return todas;
  }
}
