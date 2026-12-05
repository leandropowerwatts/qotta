/** Tudo que fica no aparelho: perfil do cliente, código do fornecedor,
 *  código do admin, itens já notificados e sons. Nada disso vai para o
 *  servidor além do necessário em cada chamada. */

const K = {
  client: 'qotta_client', // { id, name, phone }
  supplier: 'qotta_supplier', // { id, name, accessCode }
  adminCode: 'qotta_admin_code',
  seenQuotes: 'qotta_seen_quotes', // ids de orçamentos já notificados
  seenRequests: 'qotta_seen_requests', // ids de pedidos já notificados
};

export interface ClientProfile {
  id: string;
  name: string;
  phone: string;
}
export function getClient(): ClientProfile | null {
  try {
    return JSON.parse(localStorage.getItem(K.client) || 'null') as ClientProfile | null;
  } catch {
    return null;
  }
}
export function setClient(p: ClientProfile): void {
  localStorage.setItem(K.client, JSON.stringify(p));
}
export function clearClient(): void {
  localStorage.removeItem(K.client);
}

export interface SupplierProfile {
  id: string;
  name: string;
  accessCode: string;
}
export function getSupplier(): SupplierProfile | null {
  try {
    return JSON.parse(localStorage.getItem(K.supplier) || 'null') as SupplierProfile | null;
  } catch {
    return null;
  }
}
export function setSupplier(p: SupplierProfile): void {
  localStorage.setItem(K.supplier, JSON.stringify(p));
}
export function clearSupplier(): void {
  localStorage.removeItem(K.supplier);
}

export function getAdminCode(): string | null {
  return localStorage.getItem(K.adminCode);
}
export function setAdminCode(c: string): void {
  localStorage.setItem(K.adminCode, c);
}
export function clearAdminCode(): void {
  localStorage.removeItem(K.adminCode);
}

/* Itens já notificados — para não alertar duas vezes. */
function getSeen(key: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) || '[]') as string[]);
  } catch {
    return new Set();
  }
}
function setSeen(key: string, ids: Iterable<string>): void {
  localStorage.setItem(key, JSON.stringify([...getSeen(key), ...ids]));
}
export function getSeenQuotes(): Set<string> {
  return getSeen(K.seenQuotes);
}
export function markQuotesSeen(ids: string[]): void {
  setSeen(K.seenQuotes, ids);
}
export function getSeenRequests(): Set<string> {
  return getSeen(K.seenRequests);
}
export function markRequestsSeen(ids: string[]): void {
  setSeen(K.seenRequests, ids);
}

/** Lê um arquivo de imagem e devolve data URL, redimensionando para
 *  no máximo 1200px de lado para manter a foto leve (~base64 no banco). */
export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Não consegui ler a foto.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Arquivo não é uma imagem válida.'));
      img.onload = () => {
        const max = 1200;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/* ------------------------------------------------------------------ */
/* Sons (WebAudio)                                                     */
/* ------------------------------------------------------------------ */

let audioCtx: AudioContext | null = null;
function ctx(): AudioContext | null {
  try {
    audioCtx = audioCtx || new AudioContext();
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    return audioCtx;
  } catch {
    return null;
  }
}

function tone(
  ac: AudioContext,
  freq: number,
  startAt: number,
  duration: number,
  volume = 0.22,
): void {
  const osc = ac.createOscillator();
  const gain = ac.createGain();
  osc.type = 'sine';
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(volume, startAt + 0.02);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + duration);
  osc.connect(gain).connect(ac.destination);
  osc.start(startAt);
  osc.stop(startAt + duration + 0.05);
}

/** Clique curto e suave — tocado em todo toque em botão. */
export function clickSound(): void {
  const ac = ctx();
  if (!ac) return;
  tone(ac, 1200, ac.currentTime, 0.06, 0.08);
}

/** Jingle de alerta (estilo iFood) — diferente do clique: três notas
 *  ascendentes. Usado quando chega um novo orçamento / novo pedido. */
export function jingle(): void {
  const ac = ctx();
  if (!ac) return;
  const now = ac.currentTime;
  tone(ac, 659, now, 0.22);
  tone(ac, 784, now + 0.16, 0.22);
  tone(ac, 1047, now + 0.32, 0.35);
}

/** Fala a mensagem em pt-BR (quando o aparelho permitir). */
export function speak(text: string): void {
  try {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'pt-BR';
    u.rate = 1;
    window.speechSynthesis.speak(u);
  } catch {
    /* voz indisponível — o jingle e o banner continuam funcionando */
  }
}

/** Alerta completo de item novo: jingle + voz. */
export function notifyNew(text: string): void {
  jingle();
  speak(text);
}
