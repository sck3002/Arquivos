// Preparação das mídias antes do envio: compressão e miniaturas.

const FOTO_MAX = 1920;     // lado maior das fotos, em px
const FOTO_QUALIDADE = 0.82;
const MINI_MAX = 360;      // lado maior das miniaturas
const VIDEO_MAX = 1280;    // lado maior dos vídeos comprimidos (720p)

const extDe = (nome) => (nome.split('.').pop() || '').toLowerCase();
const bytes = async (blob) => new Uint8Array(await blob.arrayBuffer());

function paraBlob(canvas, tipo, q) {
  return new Promise((ok) => canvas.toBlob(ok, tipo, q));
}

function desenhar(fonte, w, h, max) {
  const esc = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * esc));
  c.height = Math.max(1, Math.round(h * esc));
  c.getContext('2d').drawImage(fonte, 0, 0, c.width, c.height);
  return c;
}

export async function prepararFoto(arquivo) {
  const original = { ext: extDe(arquivo.name) || 'jpg', dados: await bytes(arquivo), mini: null };
  let bmp;
  try { bmp = await createImageBitmap(arquivo, { imageOrientation: 'from-image' }); } catch { return original; }
  const miniBlob = await paraBlob(desenhar(bmp, bmp.width, bmp.height, MINI_MAX), 'image/jpeg', 0.7);
  original.mini = miniBlob ? await bytes(miniBlob) : null;
  if (arquivo.type === 'image/gif') return original; // mantém animação
  const blob = await paraBlob(desenhar(bmp, bmp.width, bmp.height, FOTO_MAX), 'image/jpeg', FOTO_QUALIDADE);
  bmp.close && bmp.close();
  if (!blob || blob.size >= arquivo.size) return original;
  return { ext: 'jpg', dados: await bytes(blob), mini: original.mini };
}

async function miniaturaVideo(arquivo) {
  const url = URL.createObjectURL(arquivo);
  try {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
    await new Promise((ok, erro) => {
      const t = setTimeout(() => erro(new Error('tempo')), 8000);
      v.onloadeddata = () => { v.currentTime = Math.min(1, (v.duration || 2) / 2); };
      v.onseeked = () => { clearTimeout(t); ok(); };
      v.onerror = () => { clearTimeout(t); erro(new Error('vídeo')); };
    });
    const blob = await paraBlob(desenhar(v, v.videoWidth, v.videoHeight, MINI_MAX), 'image/jpeg', 0.7);
    return blob ? await bytes(blob) : null;
  } catch { return null; } finally { URL.revokeObjectURL(url); }
}

async function comprimirVideo(arquivo, aoProgresso) {
  const MB = await import('./mediabunny.mjs');
  const input = new MB.Input({ source: new MB.BlobSource(arquivo), formats: MB.ALL_FORMATS });
  const output = new MB.Output({
    format: new MB.Mp4OutputFormat({ fastStart: 'in-memory' }),
    target: new MB.BufferTarget(),
  });
  const conv = await MB.Conversion.init({
    input, output, showWarnings: false,
    video: async (track) => {
      const w = await track.getDisplayWidth();
      const h = await track.getDisplayHeight();
      const esc = Math.min(1, VIDEO_MAX / Math.max(w, h));
      const par = (x) => Math.max(2, Math.round((x * esc) / 2) * 2);
      return {
        codec: 'avc', quality: MB.QUALITY_MEDIUM,
        width: par(w), height: par(h), fit: 'fill',
        allowTransformationMetadata: false, forceTranscode: true,
      };
    },
    // áudio: copiado como está (vídeos de celular já vêm em AAC, que é leve)
  });
  const perdeuFaixa = conv.discardedTracks.some((d) => d.reason !== 'discarded_by_user');
  if (!conv.isValid || perdeuFaixa) throw new Error('Este aparelho não consegue comprimir este vídeo.');
  conv.onProgress = (p) => aoProgresso && aoProgresso(p);
  await conv.execute();
  return new Uint8Array(output.target.buffer);
}

export async function prepararVideo(arquivo, comprimir, aoEtapa) {
  const mini = await miniaturaVideo(arquivo);
  if (comprimir) {
    try {
      const dados = await comprimirVideo(arquivo, (p) => aoEtapa('Comprimindo', p));
      if (dados.length < arquivo.size * 0.9) return { ext: 'mp4', dados, mini };
    } catch (e) {
      console.warn('compressão', e);
      aoEtapa('Sem compressão', 0);
    }
  }
  return { ext: extDe(arquivo.name) || 'mp4', dados: await bytes(arquivo), mini };
}

export const ehVideo = (arquivo) => arquivo.type.startsWith('video/')
  || ['mp4', 'mov', 'm4v', 'webm', '3gp', 'mkv'].includes(extDe(arquivo.name));
