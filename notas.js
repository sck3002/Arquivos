// Tela de disfarce: um bloco de notas que funciona de verdade (salvo só neste aparelho).
// Para abrir as mídias: digitar a senha na pesquisa e tocar em "pesquisar"/Enter.

const CHAVE = 'notas_v1';
const $ = (s, r = document) => r.querySelector(s);
const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function ler() {
  try {
    const l = JSON.parse(localStorage.getItem(CHAVE));
    if (Array.isArray(l)) return l;
  } catch { /* ignora */ }
  const agora = Date.now();
  const iniciais = [
    { id: 'n1', titulo: 'Mercado', texto: 'Arroz\nFeijão\nCafé\nLeite\nPão de forma\nBananas', ts: agora - 86400000 },
    { id: 'n2', titulo: 'Ideias', texto: 'Organizar a garagem no sábado\nVer preço de prateleira', ts: agora - 3 * 86400000 },
  ];
  salvar(iniciais);
  return iniciais;
}
function salvar(l) { try { localStorage.setItem(CHAVE, JSON.stringify(l)); } catch { /* ignora */ } }

const dataCurta = (ts) => new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });

export function iniciarNotas(raiz, tentarSenha) {
  let notas = ler();
  let editando = null;
  let filtro = '';

  raiz.innerHTML = `
    <section class="n-lista">
      <header class="n-topo"><h1>Notas</h1></header>
      <form class="n-busca" autocomplete="off">
        <input type="search" name="q" placeholder="Pesquisar notas" enterkeyhint="search"
          autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false">
      </form>
      <div class="n-itens"></div>
      <button class="n-fab" aria-label="Nova nota">+</button>
    </section>
    <section class="n-editor" hidden>
      <header class="n-topo">
        <button class="n-voltar" aria-label="Voltar">‹</button>
        <span class="n-data"></span>
        <button class="n-apagar" aria-label="Apagar">Apagar</button>
      </header>
      <input class="n-titulo" placeholder="Título">
      <textarea class="n-texto" placeholder="Nota"></textarea>
    </section>`;

  const lista = $('.n-lista', raiz), editor = $('.n-editor', raiz);
  const itens = $('.n-itens', raiz), busca = $('.n-busca input', raiz);

  function render() {
    const f = filtro.toLowerCase();
    const vis = notas.filter((n) => !f || (n.titulo + ' ' + n.texto).toLowerCase().includes(f))
      .sort((a, b) => b.ts - a.ts);
    itens.innerHTML = vis.length ? vis.map((n) => `
      <button class="n-card" data-id="${n.id}">
        <strong>${esc(n.titulo || 'Sem título')}</strong>
        <span>${esc(n.texto.slice(0, 120))}</span>
        <small>${dataCurta(n.ts)}</small>
      </button>`).join('') : `<p class="n-vazio">${f ? 'Nenhuma nota encontrada' : 'Nenhuma nota'}</p>`;
  }

  function abrir(n) {
    editando = n;
    $('.n-titulo', raiz).value = n.titulo;
    $('.n-texto', raiz).value = n.texto;
    $('.n-data', raiz).textContent = dataCurta(n.ts);
    lista.hidden = true; editor.hidden = false;
  }

  function fechar() {
    if (editando) {
      editando.titulo = $('.n-titulo', raiz).value.trim();
      editando.texto = $('.n-texto', raiz).value;
      if (!editando.titulo && !editando.texto.trim()) notas = notas.filter((n) => n !== editando);
      else if (!notas.includes(editando)) notas.push(editando);
      salvar(notas);
    }
    editando = null; editor.hidden = true; lista.hidden = false; render();
  }

  itens.addEventListener('click', (e) => {
    const c = e.target.closest('.n-card');
    if (c) abrir(notas.find((n) => n.id === c.dataset.id));
  });
  $('.n-fab', raiz).onclick = () => abrir({ id: 'n' + Date.now(), titulo: '', texto: '', ts: Date.now() });
  $('.n-voltar', raiz).onclick = fechar;
  $('.n-apagar', raiz).onclick = () => {
    notas = notas.filter((n) => n !== editando); salvar(notas); editando = null; fechar();
  };
  for (const el of [$('.n-titulo', raiz), $('.n-texto', raiz)]) {
    el.addEventListener('input', () => { if (editando) editando.ts = Date.now(); });
  }

  busca.addEventListener('input', () => { filtro = busca.value; render(); });
  $('.n-busca', raiz).addEventListener('submit', async (e) => {
    e.preventDefault();
    const v = busca.value;
    if (!v) return;
    busca.blur();
    if (await tentarSenha(v)) { busca.value = ''; filtro = ''; render(); }
  });

  render();
  return { mostrar() { raiz.hidden = false; }, esconder() { raiz.hidden = true; } };
}
