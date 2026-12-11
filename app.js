import { CONFIG } from './config.js';
import { decifrar } from './cripto.js';
import { iniciarNotas } from './notas.js';
import { Nuvem } from './nuvem.js';
import { prepararFoto, prepararVideo, ehVideo } from './midia.js';

// ---------------------------------------------------------------- utilidades
const $ = (s, r = document) => r.querySelector(s);
const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
const I = {
  voltar: svg('M15 5l-7 7 7 7'),
  trancar: svg('M7 11V8a5 5 0 0110 0v3M5 11h14v10H5z'),
  album: svg('M3 6h7l2 2h9v11H3z'),
  chat: svg('M4 5h16v11H9l-5 4z'),
  privado: svg('M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zm10-3a3 3 0 100 6 3 3 0 000-6z'),
  lixo: svg('M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13'),
  fechar: svg('M6 6l12 12M18 6L6 18'),
  menu: svg('M12 5h.01M12 12h.01M12 19h.01'),
  enviar: svg('M4 12l16-8-6 16-2-7z'),
  ant: svg('M15 5l-7 7 7 7'),
  prox: svg('M9 5l7 7-7 7'),
};

const app = $('#app'), conteudo = $('#conteudo'), abas = $('#abas'), fab = $('#fab');
const visor = $('#visor'), folhaEl = $('#folha'), fila = $('#fila'), carregandoEl = $('#carregando');
const cobertura = $('#cobertura'), seletor = $('#seletor');

const S = {
  nuvem: null, papel: null, aba: 'albuns', album: null,
  visor: null, conv: null, resposta: null,
  urls: new Map(), cheios: [], baixando: new Map(),
  escolhendo: false, filaEnvio: [], processando: false,
};

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 3500);
}

function carregando(msg) {
  carregandoEl.hidden = !msg;
  if (msg) $('span', carregandoEl).textContent = msg;
}

function urlDe(chave, criarBlob) {
  if (!S.urls.has(chave)) S.urls.set(chave, URL.createObjectURL(criarBlob()));
  return S.urls.get(chave);
}

function liberarUrl(chave) {
  const u = S.urls.get(chave);
  if (u) { URL.revokeObjectURL(u); S.urls.delete(chave); }
}

function msgErro(e) {
  const m = String((e && e.message) || e || '');
  if (/bandwidth/i.test(m)) return 'Limite de transferência do MEGA atingido. Tente mais tarde.';
  if (/ENOENT|EACCESS|EEXPIRED|-9\b|-16\b/i.test(m)) return 'Não foi possível entrar na conta de armazenamento.';
  if (/fetch|network|Failed/i.test(m)) return 'Sem conexão. Verifique a internet.';
  return m || 'Algo deu errado.';
}

// ---------------------------------------------------------------- folhas (diálogos)
function abrirFolha(html) {
  folhaEl.innerHTML = `<div class="f-fundo"></div><div class="f-painel">${html}</div>`;
  folhaEl.hidden = false;
  return new Promise((ok) => {
    const fechar = (v) => { folhaEl.hidden = true; folhaEl.innerHTML = ''; ok(v); };
    folhaEl.fechar = fechar;
    $('.f-fundo', folhaEl).onclick = () => fechar(null);
  });
}

function perguntar(titulo, valor = '', botao = 'Salvar') {
  const p = abrirFolha(`
    <h3>${esc(titulo)}</h3>
    <form class="f-form"><input class="f-campo" value="${esc(valor)}" maxlength="60" required>
    <div class="f-botoes"><button type="button" class="f-cancelar">Cancelar</button>
    <button class="f-ok">${esc(botao)}</button></div></form>`);
  const campo = $('.f-campo', folhaEl);
  setTimeout(() => campo.focus(), 50);
  $('.f-cancelar', folhaEl).onclick = () => folhaEl.fechar(null);
  $('.f-form', folhaEl).onsubmit = (e) => { e.preventDefault(); const v = campo.value.trim(); if (v) folhaEl.fechar(v); };
  return p;
}

function confirmar(texto, botao = 'Confirmar') {
  const p = abrirFolha(`<p class="f-texto">${esc(texto)}</p>
    <div class="f-botoes"><button class="f-cancelar">Cancelar</button><button class="f-ok perigo">${esc(botao)}</button></div>`);
  $('.f-cancelar', folhaEl).onclick = () => folhaEl.fechar(false);
  $('.f-ok', folhaEl).onclick = () => folhaEl.fechar(true);
  return p.then(Boolean);
}

function escolher(titulo, opcoes) {
  let grupo = null, html = '';
  opcoes.forEach((o, i) => {
    if (o.grupo && o.grupo !== grupo) { grupo = o.grupo; html += `<div class="f-grupo">${esc(grupo)}</div>`; }
    html += `<button class="f-opcao${o.perigo ? ' perigo' : ''}" data-i="${i}">${esc(o.rotulo)}</button>`;
  });
  const p = abrirFolha(`${titulo ? `<h3>${esc(titulo)}</h3>` : ''}<div class="f-opcoes">${html || '<p class="f-texto">Nenhuma opção.</p>'}</div>`);
  $('.f-opcoes', folhaEl).onclick = (e) => {
    const b = e.target.closest('.f-opcao');
    if (b) folhaEl.fechar(opcoes[+b.dataset.i].valor);
  };
  return p;
}

// ---------------------------------------------------------------- desbloqueio / trava
const notas = iniciarNotas($('#notas'), tentarSenha);

async function tentarSenha(senha) {
  const chaves = (CONFIG && CONFIG.chaves) || [];
  if (!chaves.length) return false;
  const res = await Promise.all(chaves.map((c) => decifrar(c, senha)));
  const cred = res.find(Boolean);
  if (!cred) return false;
  const papel = cred.papel === 'dono' ? 'dono' : 'par';
  if (S.suave && S.nuvem && papel === S.papel) { revelar(); return true; }
  if (S.suave) trancar();
  abrirApp(cred);
  return true;
}

// trava "suave": esconde tudo atrás das Notas, mas mantém envios/carregamentos rodando
function travarSuave() {
  S.suave = true;
  folhaEl.hidden = true;
  const v = $('video', visor); if (v) v.pause();
  visor.hidden = true;
  app.hidden = true;
  cobertura.hidden = true;
  notas.mostrar();
}

function revelar() {
  S.suave = false;
  notas.esconder();
  app.hidden = false;
  if (S.visor) visor.hidden = false;
  if (folhaEl.innerHTML) folhaEl.hidden = false;
  if (ocupado()) manterTelaAcesa(true);
  if (!ocupado()) aoTerminarTarefa();
}

async function abrirApp(cred) {
  S.papel = cred.papel === 'dono' ? 'dono' : 'par';
  notas.esconder();
  app.hidden = false;
  app.classList.toggle('dono', S.papel === 'dono');
  conteudo.innerHTML = '';
  carregando('Abrindo…');
  try {
    S.nuvem = await Nuvem.conectar(cred, aoMudar);
  } catch (e) {
    console.error(e);
    carregando(null);
    conteudo.innerHTML = `<div class="vazio"><p>${esc(msgErro(e))}</p>
      <button class="botao" id="tentar">Tentar de novo</button></div>`;
    $('#tentar').onclick = () => abrirApp(cred);
    return;
  }
  carregando(null);
  S.aba = 'albuns'; S.album = null;
  render();
}

function trancar() {
  S.suave = false;
  if (S.nuvem) S.nuvem.fechar();
  S.nuvem = null; S.album = null; S.visor = null; S.conv = null; S.resposta = null;
  S.filaEnvio = [];
  for (const k of [...S.urls.keys()]) liberarUrl(k);
  S.cheios = []; S.baixando.clear(); S.ignorarPop = false;
  manterTelaAcesa(false);
  conteudo.innerHTML = ''; abas.innerHTML = ''; $('#visor-midia').innerHTML = ''; $('#visor-conversa').innerHTML = '';
  visor.hidden = true; folhaEl.hidden = true; folhaEl.innerHTML = ''; fila.hidden = true;
  carregando(null);
  app.hidden = true;
  notas.mostrar();
  if (history.state) history.replaceState(null, '', location.pathname);
}

$('#trancar').onclick = () => { if (ocupado()) travarSuave(); else trancar(); };

// ---------------------------------------------------------------- tela acesa durante envios e carregamentos
let travaTela = null;
const ocupado = () => S.processando || S.baixando.size > 0;

async function manterTelaAcesa(ligar) {
  try {
    if (ligar && !travaTela && navigator.wakeLock && !document.hidden) {
      travaTela = await navigator.wakeLock.request('screen');
      travaTela.addEventListener('release', () => { travaTela = null; });
    } else if (!ligar && travaTela) {
      await travaTela.release();
      travaTela = null;
    }
  } catch { /* aparelho sem suporte: segue normal */ }
}

// chamado quando um envio ou carregamento termina
function aoTerminarTarefa() {
  if (ocupado()) return;
  manterTelaAcesa(false);
  if (S.suave) trancar();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (app.hidden) return;
    if (S.escolhendo) cobertura.hidden = false;   // escolhendo arquivos: volta direto
    else if (ocupado()) travarSuave();            // tarefa rodando: esconde e pede a senha de novo
    else trancar();
  } else {
    cobertura.hidden = true;
    if (!app.hidden && ocupado()) manterTelaAcesa(true);
  }
});

window.addEventListener('focus', () => { setTimeout(() => { S.escolhendo = false; }, 1500); });

function aoMudar() {
  if (!S.nuvem) return;
  if (S.visor) {
    const f = S.visor.lista[S.visor.idx];
    if (!S.nuvem.porId(f.nodeId) || f.parent !== S.visor.pasta) {
      // a mídia aberta foi apagada ou movida por outra pessoa
      S.visor.lista = S.nuvem.midias(S.visor.pasta);
      if (!S.visor.lista.length) { fecharVisor(); render(); return; }
      S.visor.idx = Math.min(S.visor.idx, S.visor.lista.length - 1);
      mostrarMidia();
    }
  }
  if (S.conv) atualizarConversa();
  if (S.aba !== 'conversa') render();
}

// ---------------------------------------------------------------- navegação
history.scrollRestoration = 'manual';
window.addEventListener('popstate', () => {
  if (S.ignorarPop) { S.ignorarPop = false; return; }
  if (!folhaEl.hidden && folhaEl.fechar) { folhaEl.fechar(null); return; }
  if (S.visor) { fecharVisor(true); render(); return; }
  if (S.album) { S.album = null; render(); }
});

$('#voltar').onclick = () => history.back();

abas.addEventListener('click', (e) => {
  const b = e.target.closest('[data-aba]');
  if (!b || !S.nuvem) return;
  S.aba = b.dataset.aba; S.album = null;
  if (history.state) history.replaceState(null, '', location.pathname);
  conteudo.scrollTop = 0;
  render();
});

function abrirAlbum(pasta) {
  history.pushState({ a: 1 }, '');
  S.album = pasta;
  conteudo.scrollTop = 0;
  render();
}

// ---------------------------------------------------------------- renderização
const TITULOS = { albuns: 'Álbuns', conversa: 'Conversa', privado: 'Privado', excluidos: 'Excluídos' };

function raizAtual() { return S.aba === 'privado' ? S.nuvem.privado : S.nuvem.albuns; }

function render() {
  if (!S.nuvem) return;
  const itensAba = [['albuns', I.album, 'Álbuns'], ['conversa', I.chat, 'Conversa']];
  if (S.papel === 'dono') itensAba.push(['privado', I.privado, 'Privado'], ['excluidos', I.lixo, 'Excluídos']);
  abas.innerHTML = itensAba.map(([id, ic, nome]) =>
    `<button data-aba="${id}" class="${S.aba === id ? 'ativa' : ''}">${ic}<span>${nome}</span></button>`).join('');

  $('#voltar').hidden = !S.album;
  $('#titulo').textContent = S.album ? S.album.name : TITULOS[S.aba];
  $('#acoes').innerHTML = '';
  fab.hidden = true;
  if (!S.visor) S.conv = null;

  if (S.aba === 'conversa') return renderConversaLivre();
  if (S.aba === 'excluidos') return renderGrade(S.nuvem.excluidos, true);
  if (S.album) {
    if (!S.nuvem.porId(S.album.nodeId)) { S.album = null; return render(); }
    return renderGrade(S.album, false);
  }
  return renderAlbuns(raizAtual());
}

function renderAlbuns(raiz) {
  const pastas = S.nuvem.subpastas(raiz);
  conteudo.className = 'conteudo';
  conteudo.innerHTML = pastas.length ? `<div class="albuns">${pastas.map((p) => {
    const ms = S.nuvem.midias(p);
    return `<button class="album" data-id="${p.nodeId}">
      <div class="capa">${ms[0] ? imgMini(ms[0]) : ''}</div>
      <strong>${esc(p.name)}</strong><small>${ms.length} ${ms.length === 1 ? 'item' : 'itens'}</small>
    </button>`;
  }).join('')}</div>` : `<div class="vazio"><p>${S.aba === 'privado' ? 'Nenhuma pasta oculta ainda.' : 'Nenhum álbum ainda.'}</p><p>Toque em + para criar.</p></div>`;
  conteudo.querySelectorAll('.album').forEach((b) => {
    b.onclick = () => abrirAlbum(S.nuvem.porId(b.dataset.id));
  });
  observarMinis();
  fab.hidden = false;
  fab.onclick = async () => {
    const nome = await perguntar(S.aba === 'privado' ? 'Nova pasta' : 'Novo álbum', '', 'Criar');
    if (!nome) return;
    try { await S.nuvem.criarAlbum(raiz, nome); render(); } catch (e) { toast(msgErro(e)); }
  };
}

function imgMini(f) {
  const chave = 'mini:' + f.nodeId;
  const src = S.urls.get(chave);
  return `<img data-mini="${f.nodeId}" ${src ? `src="${src}"` : ''} alt="">`;
}

function renderGrade(pasta, lixeira) {
  const ms = S.nuvem.midias(pasta);
  conteudo.className = 'conteudo';
  conteudo.innerHTML = ms.length ? `<div class="grade">${ms.map((f, i) => `
    <button class="item${S.nuvem.ehVideo(f) ? ' video' : ''}" data-i="${i}">${imgMini(f)}</button>`).join('')}</div>`
    : `<div class="vazio"><p>${lixeira ? 'Nada por aqui.' : 'Nenhuma foto ou vídeo ainda.'}</p>${lixeira ? '' : '<p>Toque em + para enviar.</p>'}</div>`;
  conteudo.querySelectorAll('.item').forEach((b) => {
    b.onclick = () => abrirVisor(pasta, +b.dataset.i, lixeira);
  });
  observarMinis();
  if (!lixeira) {
    fab.hidden = false;
    fab.onclick = () => escolherArquivos(pasta);
    $('#acoes').innerHTML = `<button id="menu-album" aria-label="Opções">${I.menu}</button>`;
    $('#menu-album').onclick = () => menuAlbum(pasta);
  }
}

async function menuAlbum(pasta) {
  const op = await escolher(pasta.name, [
    { rotulo: 'Renomear', valor: 'ren' },
    { rotulo: 'Excluir (só se estiver vazio)', valor: 'del', perigo: true },
  ]);
  try {
    if (op === 'ren') {
      const nome = await perguntar('Renomear', pasta.name);
      if (nome) { await S.nuvem.renomear(pasta, nome); render(); }
    } else if (op === 'del') {
      if (S.nuvem.midias(pasta).length) return toast('Esvazie o álbum antes de excluí-lo.');
      if (await confirmar(`Excluir "${pasta.name}"?`, 'Excluir')) {
        await S.nuvem.apagarAlbumVazio(pasta);
        history.back();
      }
    }
  } catch (e) { toast(msgErro(e)); }
}

// ---------------------------------------------------------------- miniaturas (carregamento sob demanda)
const filaMini = [];
let ativosMini = 0;
const obsMini = new IntersectionObserver((ents) => {
  for (const e of ents) if (e.isIntersecting) { obsMini.unobserve(e.target); filaMini.push(e.target); }
  proximaMini();
}, { rootMargin: '300px' });

function observarMinis() {
  conteudo.querySelectorAll('img[data-mini]:not([src])').forEach((img) => obsMini.observe(img));
}

function proximaMini() {
  while (ativosMini < 4 && filaMini.length) {
    const img = filaMini.shift();
    if (!img.isConnected || !S.nuvem) continue;
    ativosMini++;
    carregarMini(img).finally(() => { ativosMini--; proximaMini(); });
  }
}

async function carregarMini(img) {
  const f = S.nuvem.porId(img.dataset.mini);
  if (!f) return;
  const u8 = await S.nuvem.miniatura(f);
  if (!S.nuvem) return;
  const url = u8 ? urlDe('mini:' + f.nodeId, () => new Blob([u8], { type: 'image/jpeg' })) : null;
  document.querySelectorAll(`img[data-mini="${f.nodeId}"]`).forEach((el) => {
    if (url) el.src = url; else el.parentElement.classList.add('sem-mini');
  });
}

// ---------------------------------------------------------------- envio de mídias
function escolherArquivos(pasta) {
  const comprimir = localStorage.getItem('comprimir') !== '0';
  abrirFolha(`
    <h3>Enviar para "${esc(pasta.name)}"</h3>
    <label class="f-chave"><span>Comprimir vídeos<small>Abre mais rápido. Desligue para enviar o original.</small></span>
      <input type="checkbox" id="chave-comprimir" ${comprimir ? 'checked' : ''}></label>
    <button class="botao largo" id="btn-escolher">Escolher fotos e vídeos</button>`);
  $('#chave-comprimir').onchange = (e) => localStorage.setItem('comprimir', e.target.checked ? '1' : '0');
  $('#btn-escolher').onclick = () => {
    folhaEl.fechar(null);
    S.escolhendo = true;
    seletor.value = '';
    seletor.onchange = () => {
      S.escolhendo = false;
      const arqs = [...seletor.files];
      if (arqs.length) enfileirar(arqs, pasta);
    };
    seletor.click();
  };
}

function enfileirar(arqs, pasta) {
  for (const a of arqs) S.filaEnvio.push({ a, pasta });
  if (!S.processando) processarFila();
}

function statusFila(texto, p) {
  fila.hidden = false;
  const rest = S.filaEnvio.length;
  $('.fila-texto', fila).textContent = `${texto}${p != null ? ` ${Math.round(p * 100)}%` : ''}${rest ? ` · mais ${rest}` : ''}`;
  $('.fila-barra i', fila).style.width = `${Math.round((p || 0) * 100)}%`;
}

async function processarFila() {
  S.processando = true;
  manterTelaAcesa(true);
  let ok = 0, falhas = 0;
  while (S.filaEnvio.length && S.nuvem) {
    const { a, pasta } = S.filaEnvio.shift();
    const video = ehVideo(a);
    try {
      statusFila(video ? 'Preparando vídeo' : 'Preparando foto', null);
      const comprimir = localStorage.getItem('comprimir') !== '0';
      const prep = video ? await prepararVideo(a, comprimir, (et, p) => statusFila(et, p)) : await prepararFoto(a);
      if (!S.nuvem) break;
      statusFila('Enviando', 0);
      await S.nuvem.enviar(pasta, prep, (p) => statusFila('Enviando', p));
      ok++;
    } catch (e) {
      console.error(e);
      falhas++;
      if (S.nuvem) toast('Falha ao enviar: ' + msgErro(e));
    }
  }
  S.processando = false;
  fila.hidden = true;
  if (S.nuvem) {
    if (ok) toast(`${ok} ${ok === 1 ? 'item enviado' : 'itens enviados'}${falhas ? ` · ${falhas} com falha` : ''}`);
    render();
  }
  aoTerminarTarefa();
}

// ---------------------------------------------------------------- visor
function abrirVisor(pasta, idx, lixeira) {
  S.visor = { pasta, lista: S.nuvem.midias(pasta), idx, lixeira };
  history.pushState({ v: 1 }, '');
  visor.hidden = false;
  mostrarMidia();
}

function fecharVisor(porHistorico) {
  if (!S.visor) return;
  const midia = $('#visor-midia');
  const v = $('video', midia); if (v) v.pause();
  midia.innerHTML = ''; $('#visor-conversa').innerHTML = '';
  S.visor = null; S.conv = null; S.resposta = null;
  visor.hidden = true;
  if (!porHistorico && history.state && history.state.v) { S.ignorarPop = true; history.back(); }
}

$('#visor-fechar').onclick = () => { fecharVisor(); render(); };
$('#visor-ant').onclick = () => passar(-1);
$('#visor-prox').onclick = () => passar(1);
$('#visor-menu').onclick = () => menuMidia();

function passar(d) {
  if (!S.visor) return;
  const n = S.visor.idx + d;
  if (n < 0 || n >= S.visor.lista.length) return;
  S.visor.idx = n;
  mostrarMidia();
}

(() => {
  let x0 = null, y0 = 0;
  const m = $('#visor-midia');
  m.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; }, { passive: true });
  m.addEventListener('touchend', (e) => {
    if (x0 == null) return;
    const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) passar(dx < 0 ? 1 : -1);
  });
})();

function baixarCheio(f, aoProgresso) {
  if (!S.baixando.has(f.nodeId)) {
    const p = S.nuvem.baixar(f, (x) => { const cb = S.baixando.get(f.nodeId)?.cb; if (cb) cb(x); })
      .finally(() => { S.baixando.delete(f.nodeId); aoTerminarTarefa(); });
    S.baixando.set(f.nodeId, Object.assign(p, { cb: aoProgresso }));
    manterTelaAcesa(true);
  } else {
    S.baixando.get(f.nodeId).cb = aoProgresso;
  }
  return S.baixando.get(f.nodeId);
}

function guardarCheio(chave) {
  S.cheios = S.cheios.filter((c) => c !== chave);
  S.cheios.push(chave);
  while (S.cheios.length > 4) liberarUrl(S.cheios.shift());
}

async function mostrarMidia() {
  const vz = S.visor;
  if (!vz) return;
  const f = vz.lista[vz.idx];
  const midia = $('#visor-midia');
  const antigo = $('video', midia); if (antigo) antigo.pause();
  $('#visor-pos').textContent = `${vz.idx + 1} / ${vz.lista.length}`;
  $('#visor-ant').disabled = vz.idx === 0;
  $('#visor-prox').disabled = vz.idx === vz.lista.length - 1;
  $('#visor-data').textContent = new Date(S.nuvem.data(f)).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });

  // comentários (não existem na lixeira)
  if (vz.lixeira) { $('#visor-conversa').innerHTML = ''; S.conv = null; } else montarConversa($('#visor-conversa'), f.nodeId);

  const chave = 'cheio:' + f.nodeId;
  const video = S.nuvem.ehVideo(f);
  const mostrar = (url) => {
    midia.innerHTML = video
      ? `<video src="${url}" controls playsinline autoplay></video>`
      : `<img src="${url}" alt="">`;
  };
  if (S.urls.has(chave)) { guardarCheio(chave); mostrar(S.urls.get(chave)); return; }

  const miniUrl = S.urls.get('mini:' + f.nodeId);
  midia.innerHTML = `${miniUrl ? `<img class="previa" src="${miniUrl}" alt="">` : ''}
    <div class="progresso"><span>Carregando…</span><div class="fila-barra"><i></i></div></div>`;
  try {
    const blob = await baixarCheio(f, (p) => {
      if (S.visor !== vz || vz.lista[vz.idx] !== f) return;
      const pr = $('.progresso', midia);
      if (pr) { $('span', pr).textContent = `Carregando ${Math.round(p * 100)}%`; $('i', pr).style.width = `${p * 100}%`; }
    });
    if (!S.nuvem) return;
    urlDe(chave, () => blob);
    guardarCheio(chave);
    if (S.visor === vz && vz.lista[vz.idx] === f) mostrar(S.urls.get(chave));
  } catch (e) {
    console.error(e);
    if (S.visor === vz && vz.lista[vz.idx] === f) midia.innerHTML = `<div class="progresso"><span>${esc(msgErro(e))}</span></div>`;
  }
}

async function menuMidia() {
  const vz = S.visor;
  if (!vz) return;
  const f = vz.lista[vz.idx];
  const ops = vz.lixeira
    ? [{ rotulo: 'Restaurar', valor: 'restaurar' }, { rotulo: 'Apagar de vez', valor: 'apagar', perigo: true }]
    : [{ rotulo: 'Mover para…', valor: 'mover' }, { rotulo: 'Excluir', valor: 'excluir', perigo: true }];
  const op = await escolher('', ops);
  if (!op) return;
  try {
    if (op === 'mover') {
      const destinos = S.nuvem.subpastas(S.nuvem.albuns).map((p) => ({ rotulo: p.name, valor: p, grupo: 'Álbuns' }));
      if (S.papel === 'dono') {
        destinos.push(...S.nuvem.subpastas(S.nuvem.privado).map((p) => ({ rotulo: p.name, valor: p, grupo: 'Privado' })));
      }
      const dest = await escolher('Mover para', destinos.filter((d) => d.valor !== vz.pasta));
      if (!dest) return;
      await S.nuvem.mover(f, dest);
      toast(`Movido para "${dest.name}"`);
    } else if (op === 'excluir') {
      if (!(await confirmar('Excluir esta mídia?', 'Excluir'))) return;
      await S.nuvem.excluir(f);
      toast('Excluído');
    } else if (op === 'restaurar') {
      await S.nuvem.restaurar(f);
      toast('Restaurado');
    } else if (op === 'apagar') {
      if (!(await confirmar('Apagar de vez? Não dá para desfazer.', 'Apagar'))) return;
      await S.nuvem.apagarDeVez(f);
      liberarUrl('cheio:' + f.nodeId); liberarUrl('mini:' + f.nodeId);
      toast('Apagado');
    }
    // tira a mídia da lista atual
    if (S.visor !== vz) return;
    vz.lista = vz.lista.filter((x) => x !== f);
    if (!vz.lista.length) { fecharVisor(); render(); return; }
    vz.idx = Math.min(vz.idx, vz.lista.length - 1);
    mostrarMidia();
  } catch (e) { toast(msgErro(e)); }
}

// ---------------------------------------------------------------- conversas
function renderConversaLivre() {
  conteudo.className = 'conteudo cheio';
  conteudo.innerHTML = '<div class="conv-livre"></div>';
  montarConversa($('.conv-livre', conteudo), 'livre');
}

function montarConversa(cont, id) {
  S.resposta = null;
  cont.innerHTML = `
    <div class="msgs"><p class="msgs-vazio">Carregando…</p></div>
    <div class="resp" hidden><span></span><button type="button" aria-label="Cancelar">${I.fechar}</button></div>
    <form class="digitar">
      <textarea rows="1" placeholder="${id === 'livre' ? 'Mensagem' : 'Comentar'}" enterkeyhint="enter"></textarea>
      <button aria-label="Enviar">${I.enviar}</button>
    </form>`;
  S.conv = { id, cont };
  const ta = $('textarea', cont);
  ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(ta.scrollHeight, 120) + 'px'; });
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) $('.digitar', cont).requestSubmit(); });
  $('.resp button', cont).onclick = () => definirResposta(null);
  $('.msgs', cont).addEventListener('click', (e) => {
    const b = e.target.closest('.bolha');
    if (b && !b.classList.contains('pendente')) definirResposta(b.dataset.id);
  });
  $('.digitar', cont).onsubmit = (e) => { e.preventDefault(); enviarMensagem(); };
  atualizarConversa(true);
}

function definirResposta(mid) {
  const c = S.conv;
  if (!c) return;
  S.resposta = mid;
  const bar = $('.resp', c.cont);
  const m = mid && (c.msgs || []).find((x) => x.id === mid);
  bar.hidden = !m;
  if (m) { $('span', bar).textContent = m.t.slice(0, 80); $('textarea', c.cont).focus(); }
}

function horaMsg(ts) {
  const d = new Date(ts), hoje = new Date();
  const h = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === hoje.toDateString() ? h : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${h}`;
}

function desenharMsgs(c, msgs, pendentes = []) {
  const box = $('.msgs', c.cont);
  const perto = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const todas = [...msgs, ...pendentes];
  const porId = new Map(todas.map((m) => [m.id, m]));
  box.innerHTML = todas.length ? todas.map((m) => {
    const r = m.r && porId.get(m.r);
    return `<div class="bolha ${m.a === S.papel ? 'minha' : 'outra'}${pendentes.includes(m) ? ' pendente' : ''}" data-id="${m.id}">
      ${r ? `<div class="citacao">${esc(r.t.slice(0, 80))}</div>` : ''}
      <div class="txt">${esc(m.t)}</div><small>${horaMsg(m.ts)}</small></div>`;
  }).join('') : `<p class="msgs-vazio">${c.id === 'livre' ? 'Nenhuma mensagem ainda.' : 'Nenhum comentário.'}</p>`;
  if (perto || pendentes.length) box.scrollTop = box.scrollHeight;
}

async function atualizarConversa(primeira) {
  const c = S.conv;
  if (!c || !S.nuvem) return;
  try {
    const msgs = await S.nuvem.lerConversa(c.id);
    if (S.conv !== c) return;
    c.msgs = msgs;
    desenharMsgs(c, msgs, c.pendentes || []);
    if (primeira) { const box = $('.msgs', c.cont); box.scrollTop = box.scrollHeight; }
  } catch (e) {
    if (S.conv === c) $('.msgs', c.cont).innerHTML = `<p class="msgs-vazio">${esc(msgErro(e))}</p>`;
  }
}

async function enviarMensagem() {
  const c = S.conv;
  if (!c) return;
  const ta = $('textarea', c.cont);
  const t = ta.value.trim();
  if (!t) return;
  const msg = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), ts: Date.now(), a: S.papel, t, r: S.resposta || null };
  ta.value = ''; ta.style.height = 'auto';
  definirResposta(null);
  c.pendentes = [...(c.pendentes || []), msg];
  desenharMsgs(c, c.msgs || [], c.pendentes);
  try {
    const msgs = await S.nuvem.enviarMensagem(c.id, msg);
    c.pendentes = c.pendentes.filter((m) => m !== msg);
    if (S.conv === c) { c.msgs = msgs; desenharMsgs(c, msgs, c.pendentes); }
  } catch (e) {
    c.pendentes = c.pendentes.filter((m) => m !== msg);
    if (S.conv === c) { desenharMsgs(c, c.msgs || [], c.pendentes); if (!ta.value) ta.value = t; }
    toast('Não enviou: ' + msgErro(e));
  }
}

// ---------------------------------------------------------------- service worker
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
