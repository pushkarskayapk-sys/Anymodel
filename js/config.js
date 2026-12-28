const DB_NAME = 'StoryboardStudioV4DB';
const DB_VERSION = 1;
const STORE_PROJECTS = 'projects';
const TOKENS_PER_USD = 20000000;
const USD_TO_RUB = 82;
const CARD_WIDTH_PX = 235;
const CARD_HEIGHT_EST_PX = 215;
const CARD_GAP_PX = 10;
const MAX_SCENE_INDEX = 100;
const MAX_OUTLINE_DRAFTS = 60;
const MAX_NEW_REFERENCES = 20;

function safeStorageGet(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function safeStorageSet(key, value) {
  try { localStorage.setItem(key, value); return true; } catch { return false; }
}
function safeStorageRemove(key) {
  try { localStorage.removeItem(key); return true; } catch { return false; }
}

const ANYMODEL_BASE_URLS = [
  'https://anymodel.org/v1',
  'https://anymodel.org/api/v1',
  'https://api.anymodel.org/v1'
];
const savedBaseUrl = safeStorageGet('sb_anymodel_base_url');
let resolvedAnymodelBaseUrl = ANYMODEL_BASE_URLS.includes(savedBaseUrl) ? savedBaseUrl : '';

const GOOGLE_DIRECT_MODELS = [
  { id: 'gemini-3.8-flash', name: 'gemini-3.8-flash', priceLabel: '0₽', supportsVision: true },
  { id: 'gemini-4-hydrogen', name: 'gemini-4-hydrogen', priceLabel: '0₽', supportsVision: true },
  { id: 'gemini-3.5-flash-lite', name: 'gemini-3.5-flash-lite', priceLabel: '0₽', supportsVision: true }
];

const FALLBACK_IMAGE_MODELS = [
  { id: 'am/flux.2-klein-4b', name: 'FLUX.2 Klein 4B', priceLabel: 'по тарифу', supportsRef: false },
  { id: 'anymedia/nano-banana-2', name: 'Nano Banana 2', priceLabel: '~1.3₽', supportsRef: true },
  { id: 'bytedance/seedream-3.0', name: 'Seedream 3.0', priceLabel: '~1.2₽', supportsRef: true },
  { id: 'xai/grok-imagine-image', name: 'Grok Imagine Image', priceLabel: '~1.7₽', supportsRef: true }
];

const FALLBACK_VIDEO_MODELS = [
  { id: 'xai/grok-imagine-video', name: 'Grok Imagine Video', priceLabel: '~2.5₽' },
  { id: 'bytedance/seedance-1-pro', name: 'Seedance 1 Pro', priceLabel: '~2.3₽' },
  { id: 'kling/kling-v2', name: 'Kling v2', priceLabel: '~3.6₽' }
];

let db = null;
let useMemoryFallback = false;
const memoryProjectsStore = new Map();
let projectsList = [];
let currentProject = null;
let activeWorkspaceView = 'references';
let canvasZoom = 1;
let activeCatalogRefreshPromise = null;
let activeGoogleCatalogPromise = null;
let chatAttachedImages = [];
let workingVideoPollPath = '';
let lastQuotaToastAt = 0;

const busyChatStateByProject = new Map();
const deletedProjectIds = new Set();
const openRefDetailsIds = new Set();
const openSceneDetailsIds = new Set();
const saveTimersByProjectId = new Map();

function cleanKey(val) { return String(val || '').trim(); }

function migrateExistingApiKeysOnce() {
  const migratedFlag = safeStorageGet('sb_keys_migrated_v1');
  let amKey = cleanKey(safeStorageGet('sb_anymodel_key'));
  let gemKey = cleanKey(safeStorageGet('sb_gemini_key'));

  if (migratedFlag !== '1') {
    if (!amKey) amKey = cleanKey(safeStorageGet('anymodel_api_key') || safeStorageGet('anymodelKey'));
    if (!gemKey) gemKey = cleanKey(safeStorageGet('gemini_api_key') || safeStorageGet('geminiKey'));
    for (const storageKey of ['am_studio_keys', 'studio_settings', 'storyboard_settings', 'api_keys']) {
      try {
        const raw = safeStorageGet(storageKey);
        if (!raw) continue;
        const obj = JSON.parse(raw);
        if (!amKey) amKey = cleanKey(obj?.anymodelKey || obj?.anymodel_api_key || obj?.anymodel || obj?.amKey);
        if (!gemKey) gemKey = cleanKey(obj?.geminiKey || obj?.gemini_api_key || obj?.gemini || obj?.googleKey);
      } catch {}
    }
    if (amKey) safeStorageSet('sb_anymodel_key', amKey);
    if (gemKey) safeStorageSet('sb_gemini_key', gemKey);
    safeStorageSet('sb_keys_migrated_v1', '1');
  }
  return { amKey, gemKey };
}

const initialKeys = migrateExistingApiKeysOnce();
const savedGoogleModel = safeStorageGet('sb_selected_google_model');

const appSettings = {
  theme: safeStorageGet('sb_theme') || 'dark',
  directorProvider: safeStorageGet('sb_director_provider') || 'anymodel',
  anymodelKey: initialKeys.amKey,
  geminiKey: initialKeys.gemKey,
  selectedChatModel: safeStorageGet('sb_selected_chat_model') || '',
  selectedGoogleModel: savedGoogleModel || GOOGLE_DIRECT_MODELS[0].id,
  googleModels: [...GOOGLE_DIRECT_MODELS],
  selectedPhotoModel: safeStorageGet('sb_photo_model') || 'am/flux.2-klein-4b',
  selectedVideoModel: safeStorageGet('sb_video_model') || 'xai/grok-imagine-video',
  chatModels: [],
  imageModels: [...FALLBACK_IMAGE_MODELS],
  videoModels: [...FALLBACK_VIDEO_MODELS]
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isSafeMediaUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const t = url.trim();
  return /^data:image\/(png|jpe?g|webp|gif);base64,/i.test(t) ||
         /^data:video\/(mp4|webm|ogg);base64,/i.test(t) ||
         /^blob:/i.test(t) ||
         /^https?:\/\//i.test(t);
}

function safeAttrUrl(url) { return isSafeMediaUrl(url) ? escapeHtml(url.trim()) : ''; }

function detectMediaExtension(url, isVideo = false) {
  const fallback = isVideo ? 'mp4' : 'jpg';
  if (!url || typeof url !== 'string') return fallback;
  const dm = url.match(/^data:(image|video)\/([a-zA-Z0-9+.-]+);base64,/i);
  if (dm) {
    const sub = dm[2].toLowerCase();
    if (sub === 'jpeg' || sub === 'jpg') return 'jpg';
    if (['png', 'webp', 'gif', 'mp4', 'webm', 'ogg'].includes(sub)) return sub;
  }
  try {
    const extMatch = new URL(url, window.location.href).pathname.match(/\.([a-zA-Z0-9]{2,5})$/);
    if (extMatch) {
      const ext = extMatch[1].toLowerCase();
      if (['jpg', 'jpeg', 'png', 'webp', 'gif', 'mp4', 'webm', 'mov', 'ogg'].includes(ext)) {
        return ext === 'jpeg' ? 'jpg' : ext;
      }
    }
  } catch {}
  return fallback;
}

function compressImageFile(file, maxSide = 800, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Ошибка чтения файла'));
    reader.onload = (e) => {
      const img = new Image();
      img.onerror = () => reject(new Error('Неверный формат изображения'));
      img.onload = () => {
        let w = img.width, h = img.height;
        if (w > maxSide || h > maxSide) {
          if (w > h) { h = Math.round((h * maxSide) / w); w = maxSide; }
          else { w = Math.round((w * maxSide) / h); h = maxSide; }
        }
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        const isPng = file?.type === 'image/png' || file?.type === 'image/webp';
        resolve(isPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  });
}

function compressDataUrl(dataUrl, maxSide = 800, quality = 0.82) {
  return new Promise((resolve) => {
    if (!dataUrl || !dataUrl.startsWith('data:image')) return resolve(dataUrl);
    const img = new Image();
    img.onerror = () => resolve(dataUrl);
    img.onload = () => {
      let w = img.width, h = img.height;
      const isTransparentCapable = /^data:image\/(?:png|webp|gif)/i.test(dataUrl);
      if (!isTransparentCapable && w <= maxSide && h <= maxSide && dataUrl.length < 360000) return resolve(dataUrl);
      if (w > h) { h = Math.round((h * maxSide) / w); w = maxSide; }
      else { w = Math.round((w * maxSide) / h); h = maxSide; }
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      resolve(isTransparentCapable ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality));
    };
    img.src = dataUrl;
  });
}

async function imageUrlToCompressedDataUrl(url, maxSide = 800, quality = 0.82) {
  if (!url) return '';
  if (url.startsWith('data:image')) return await compressDataUrl(url, maxSide, quality);
  if (/^(?:https?:|blob:)/i.test(url)) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const blob = await res.blob();
      const dataUrl = await new Promise((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result || ''));
        r.onerror = () => reject(new Error('Ошибка чтения картинки'));
        r.readAsDataURL(blob);
      });
      return await compressDataUrl(dataUrl, maxSide, quality);
    } catch {
      return url;
    }
  }
  throw new Error('Неподдерживаемый формат ссылки');
}

function extractLastFrameFromVideo(videoUrl) {
  return new Promise((resolve, reject) => {
    if (!isSafeMediaUrl(videoUrl)) return reject(new Error('Некорректный адрес видео'));
    const video = document.createElement('video');
    let settled = false;
    const timer = setTimeout(() => finish(new Error('Таймаут захвата стоп-кадра')), 15000);
    const finish = (err, dataUrl) => {
      if (settled) return; settled = true; clearTimeout(timer);
      try { video.pause(); video.removeAttribute('src'); video.load(); } catch {}
      err ? reject(err) : resolve(dataUrl);
    };
    if (/^https?:\/\//i.test(videoUrl)) video.crossOrigin = 'anonymous';
    video.muted = true; video.playsInline = true; video.preload = 'auto';
    video.onloadedmetadata = () => {
      const dur = video.duration;
      video.currentTime = Number.isFinite(dur) && dur > 0 ? Math.max(0, dur - 0.08) : 4.0;
    };
    video.onseeked = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || 1280; canvas.height = video.videoHeight || 720;
        canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
        finish(null, canvas.toDataURL('image/jpeg', 0.85));
      } catch { finish(new Error('CORS заблокировал кадр из видео')); }
    };
    video.onerror = () => finish(new Error('Не удалось загрузить видео'));
    video.src = videoUrl;
  });
}

async function triggerFileDownload(url, filename) {
  if (!isSafeMediaUrl(url)) return showToast('Некорректная ссылка', true);
  if (/^data:|^blob:/i.test(url)) {
    const a = document.createElement('a'); a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove(); return;
  }
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = blobUrl; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  } catch {
    const a = document.createElement('a'); a.href = url; a.download = filename; a.target = '_blank';
    document.body.appendChild(a); a.click(); a.remove();
  }
}
