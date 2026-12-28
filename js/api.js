async function extractServerErrorText(res) {
  try {
    const raw = await res.text();
    if (!raw) return res.statusText || 'Пустой ответ';
    try {
      const j = JSON.parse(raw);
      return j?.error?.message || j?.message || j?.detail || raw.slice(0, 200);
    } catch {
      return raw.slice(0, 200);
    }
  } catch {
    return res.statusText || 'Ошибка ответа';
  }
}

function getOrderedBaseUrls() {
  return resolvedAnymodelBaseUrl && ANYMODEL_BASE_URLS.includes(resolvedAnymodelBaseUrl)
    ? [resolvedAnymodelBaseUrl, ...ANYMODEL_BASE_URLS.filter(u => u !== resolvedAnymodelBaseUrl)]
    : [...ANYMODEL_BASE_URLS];
}

async function fetchAnymodelEndpoint(path, { method = 'GET', body = null, timeoutMs = 90000, specificBaseUrl = '' } = {}) {
  const apiKey = cleanKey(appSettings.anymodelKey);
  if (!apiKey) throw new Error('Введи AnyModel API Key в «🔑 Ключи API».');
  const urls = specificBaseUrl ? [specificBaseUrl] : getOrderedBaseUrls();
  let lastNetworkError = null, lastHttpResponse = null;

  for (const baseUrl of urls) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = { Authorization: `Bearer ${apiKey}` };
      const opts = { method, headers, signal: controller.signal };
      if (method !== 'GET' && body !== null) {
        headers['Content-Type'] = 'application/json';
        opts.body = typeof body === 'string' ? body : JSON.stringify(body);
      }
      const res = await fetch(`${baseUrl}${path}`, opts);
      clearTimeout(timer);
      if (res.ok) {
        resolvedAnymodelBaseUrl = baseUrl;
        safeStorageSet('sb_anymodel_base_url', baseUrl);
        return res;
      }
      lastHttpResponse = res;
      if (res.status === 401 || res.status === 403) return res;
      if (res.status !== 404 && !specificBaseUrl) return res;
    } catch (err) {
      clearTimeout(timer);
      lastNetworkError = err;
    }
  }
  if (lastHttpResponse) return lastHttpResponse;
  if (lastNetworkError?.name === 'AbortError') throw new Error(`Таймаут AnyModel (${Math.round(timeoutMs / 1000)} сек).`);
  throw lastNetworkError || new Error('Нет ответа от AnyModel');
}

function toValidNum(val) {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function detectVisionCapability(m) {
  if (m.supports_vision === true || m.vision === true || m.capabilities?.vision === true) return true;
  if (m.supports_vision === false || m.vision === false || m.capabilities?.vision === false) return false;
  const inMod = Array.isArray(m.architecture?.input_modalities)
    ? m.architecture.input_modalities
    : (Array.isArray(m.input_modalities) ? m.input_modalities : null);
  if (inMod?.length) return inMod.some(x => String(x).toLowerCase().includes('image'));
  const mod = String(m.modality || m.type || m.architecture?.modality || '').toLowerCase();
  if (mod.includes('image->') || mod.includes('+image') || mod.includes('vision') || mod.includes('multimodal')) return true;
  const idLower = String(m.id || '').toLowerCase();
  if (/(?:-text|-coder|-reasoning|-embed|-rerank)\b/i.test(idLower) && !/vl|vision/i.test(idLower)) return false;
  return /\b(?:gemini|gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|gpt-6|claude-(?:3|4|sonnet-4|opus-4|haiku-4)|qwen[\d.]*-?vl|qvq|grok-2-vision|grok-4|pixtral|llava|internvl|llama-3\.2[^\s/]*vision|llama-4|mistral-small-3|gemma-3n?(?!-1b)|glm-4(?:\.\d+)?v|kimi-vl|deepseek-vl|minicpm-v|phi-3\.5-vision|phi-4-multimodal)\b/i.test(idLower);
}

function formatChatPriceLabel(m) {
  const p = m.pricing || {};
  if (String(m.id || '').toLowerCase().includes(':free') || m.free === true || m.is_free === true) return '0₽';
  const per1m = toValidNum(m.price_per_1m ?? p.prompt_per_1m ?? p.input_per_1m);
  const per1k = toValidNum(m.price_per_1k ?? p.prompt_per_1k ?? p.input_per_1k);
  const raw = toValidNum(p.prompt ?? p.input ?? m.price);
  const per1MUsd = per1m !== null ? per1m : (per1k !== null ? per1k * 1000 : (raw === null ? null : (raw < 0.001 ? raw * 1000000 : (raw < 0.02 ? raw * 1000 : raw))));
  if (per1MUsd === 0) return '0₽';
  if (per1MUsd !== null && per1MUsd > 0) {
    const rub = per1MUsd * USD_TO_RUB;
    return rub < 1 ? `${rub.toFixed(1)}₽/1M` : `${Math.round(rub)}₽/1M`;
  }
  return 'по тарифу';
}

function formatMediaPriceLabel(m, defaultRub = 'по тарифу') {
  const p = m.pricing || {};
  if (String(m.id || '').toLowerCase().includes(':free') || m.free === true || m.is_free === true) return '0₽';
  const perImg = toValidNum(p.per_image);
  const perSec = toValidNum(p.per_second);
  const priceTok = toValidNum(m.price_tokens);
  const val = perImg !== null ? perImg : (perSec !== null ? perSec * 5 : priceTok);
  if (val === 0) return '0₽';
  if (val !== null && val > 0) {
    const rub = val > 100 ? (val / TOKENS_PER_USD) * USD_TO_RUB : val * USD_TO_RUB;
    return rub < 0.1 ? `~${rub.toFixed(2)}₽` : `~${rub.toFixed(1)}₽`;
  }
  return defaultRub;
}

function extractModelsArrayFromResponse(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.data)) return payload.data;
  if (Array.isArray(payload?.models)) return payload.models;
  if (payload && typeof payload === 'object') {
    const entries = Object.entries(payload).filter(([, v]) => v && typeof v === 'object');
    if (entries.length) return entries.map(([k, v]) => ({ id: v.id || k, ...v }));
  }
  return [];
}

function classifyCatalogModels(rawList) {
  const chat = [], images = [], videos = [];
  const imageRegex = /\b(?:flux|seedream|nano-banana|gpt-image|grok-imagine-image|midjourney|ideogram|recraft|imagen|dall-e|stable-diffusion|sdxl|kolors|hidream|bagel|omnigen|z-image|qwen-image)\b|gemini[\w.-]*-image/i;
  const videoRegex = /\b(?:grok-imagine-video|seedance|kling|veo|hailuo|wan(?:[-_.]?\d|\b)|luma|runway|sora|minimax-video|vidu|cogvideo|hunyuan-video|pika|mochi|ltx-video|ray-?\d|text-to-video|image-to-video|video-gen)\b/i;
  const ignoreRegex = /\b(?:whisper|tts|audio|speech|embed|embedding|embeddings|embedder|rerank|reranker|moderation|music|suno|udio)\b/i;

  rawList.forEach(item => {
    const id = cleanKey(item.id || item.name);
    if (!id) return;
    const lower = id.toLowerCase();
    const typeStr = String(item.type || item.modality || item.architecture?.modality || '').toLowerCase();
    const outMod = Array.isArray(item.architecture?.output_modalities)
      ? item.architecture.output_modalities.map(x => String(x).toLowerCase())
      : [];
    const shortName = item.name || id.split('/').pop() || id;
    const isVideo = outMod.includes('video') || typeStr === 'video' || typeStr.includes('->video') || videoRegex.test(lower);
    const isImage = !isVideo && (typeStr === 'image' || typeStr.includes('->image') || outMod.includes('image') || imageRegex.test(lower));

    if (isVideo && !videos.some(v => v.id === id)) {
      videos.push({ id, name: shortName, priceLabel: formatMediaPriceLabel(item, '~2.5₽') });
    } else if (isImage && !images.some(p => p.id === id)) {
      const explicitRef = item.supports_ref ?? item.supports_image_input ?? item.capabilities?.image_to_image;
      images.push({
        id,
        name: shortName,
        priceLabel: formatMediaPriceLabel(item, '~1.3₽'),
        supportsRef: explicitRef !== undefined ? Boolean(explicitRef) : !/flux\.2-klein/i.test(lower)
      });
    } else if (!ignoreRegex.test(lower) && !typeStr.includes('audio') && !typeStr.includes('embedding') && !chat.some(c => c.id === id)) {
      const priceLabel = formatChatPriceLabel(item);
      chat.push({ id, name: shortName, priceLabel, isFree: priceLabel === '0₽', supportsVision: detectVisionCapability(item) });
    }
  });

  chat.sort((a, b) => ((b.supportsVision ? 20 : 0) + (b.isFree ? 10 : 0)) - ((a.supportsVision ? 20 : 0) + (a.isFree ? 10 : 0)) || a.id.localeCompare(b.id));
  if (chat.length) {
    appSettings.chatModels = chat;
    if (!chat.some(c => c.id === appSettings.selectedChatModel)) {
      appSettings.selectedChatModel = chat[0].id;
      safeStorageSet('sb_selected_chat_model', appSettings.selectedChatModel);
    }
  }
  if (images.length) {
    appSettings.imageModels = images;
    if (!images.some(m => m.id === appSettings.selectedPhotoModel)) {
      appSettings.selectedPhotoModel = images[0].id;
      safeStorageSet('sb_photo_model', appSettings.selectedPhotoModel);
    }
  }
  if (videos.length) {
    appSettings.videoModels = videos;
    if (!videos.some(m => m.id === appSettings.selectedVideoModel)) {
      appSettings.selectedVideoModel = videos[0].id;
      safeStorageSet('sb_video_model', appSettings.selectedVideoModel);
    }
  }
}

function parseBalanceTokens(data) {
  if (!data || typeof data !== 'object') return null;
  for (const v of [
    data.tokens, data.balance, data.credits, data.remaining_tokens,
    data.data?.tokens, data.data?.balance, data.data?.credits, data.data?.limit_remaining,
    data.user?.tokens, data.user?.balance
  ]) {
    if (v !== undefined && v !== null && !Number.isNaN(Number(v))) return Number(v);
  }
  return null;
}

async function refreshAnymodelCatalogAndBalance(silent = false) {
  if (activeCatalogRefreshPromise) return activeCatalogRefreshPromise;
  activeCatalogRefreshPromise = (async () => {
    const balEl = document.getElementById('headerBalanceText');
    const setBal = (txt) => { if (balEl) balEl.textContent = txt; };
    if (!cleanKey(appSettings.anymodelKey)) {
      appSettings.chatModels = [];
      appSettings.selectedChatModel = '';
      appSettings.imageModels = [...FALLBACK_IMAGE_MODELS];
      appSettings.videoModels = [...FALLBACK_VIDEO_MODELS];
      setBal('Нет ключа');
      renderTopModelSelectors();
      return;
    }
    let workingBase = '', catalogOk = false, authFailed = false;
    try {
      const res = await fetchAnymodelEndpoint('/models', { method: 'GET', timeoutMs: 15000 });
      if (res.status === 401 || res.status === 403) {
        authFailed = true;
        setBal('Ошибка ключа');
      } else if (res.ok) {
        workingBase = resolvedAnymodelBaseUrl;
        const rawList = extractModelsArrayFromResponse(await res.json());
        if (rawList.length) {
          classifyCatalogModels(rawList);
          catalogOk = true;
        }
      } else {
        setBal(`HTTP ${res.status}`);
      }
    } catch {
      setBal('Нет связи');
    }

    let balanceOk = false;
    if (!authFailed && workingBase) {
      for (const path of ['/user/balance', '/balance', '/auth/key', '/credits']) {
        try {
          const res = await fetchAnymodelEndpoint(path, { method: 'GET', timeoutMs: 5000, specificBaseUrl: workingBase });
          if (res.ok) {
            const tokens = parseBalanceTokens(await res.json());
            if (tokens !== null) {
              const rub = ((tokens / TOKENS_PER_USD) * USD_TO_RUB).toFixed(0);
              setBal(`${tokens.toLocaleString('ru-RU')} ток. · ~${rub} ₽`);
              balanceOk = true;
              break;
            }
          }
        } catch { continue; }
      }
    }
    if (!balanceOk && catalogOk) setBal('Активен');
    if (catalogOk && !silent) {
      showToast(`Каталог обновлён: чат (${appSettings.chatModels.length}), фото (${appSettings.imageModels.length}), видео (${appSettings.videoModels.length})`);
    }
    renderTopModelSelectors();
  })();
  try { await activeCatalogRefreshPromise; } finally { activeCatalogRefreshPromise = null; }
}

async function refreshGoogleModelsCatalog(silent = true) {
  const geminiKey = cleanKey(appSettings.geminiKey);
  if (!geminiKey) { appSettings.googleModels = [...GOOGLE_DIRECT_MODELS]; return; }
  if (activeGoogleCatalogPromise) return activeGoogleCatalogPromise;
  activeGoogleCatalogPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(geminiKey)}`, { signal: controller.signal });
      if (!res.ok) return;
      const data = await res.json();
      const excluded = /embedding|imagen|veo|tts|aqa|bison|gecko|whisper|audio-only|learnlm/i;
      const live = (Array.isArray(data?.models) ? data.models : [])
        .filter(m => (m.supportedGenerationMethods || []).includes('generateContent') && /gemini/i.test(m.name || '') && !excluded.test(m.name || ''))
        .map(m => {
          const id = String(m.name).replace(/^models\//, '');
          return { id, name: id, priceLabel: 'по тарифу', supportsVision: true };
        });
      if (live.length) {
        live.sort((a, b) => b.id.localeCompare(a.id));
        appSettings.googleModels = live;
        if (!live.some(m => m.id === appSettings.selectedGoogleModel)) {
          appSettings.selectedGoogleModel = (live.find(m => /flash/i.test(m.id)) || live[0]).id;
          safeStorageSet('sb_selected_google_model', appSettings.selectedGoogleModel);
        }
        renderTopModelSelectors();
        if (!silent) showToast(`Каталог Google обновлён: ${live.length} мод.`);
      }
    } catch {} finally { clearTimeout(timer); }
  })();
  try { await activeGoogleCatalogPromise; } finally { activeGoogleCatalogPromise = null; }
}

function buildNormalizedHistory(chatHistory, limit = 12) {
  if (!Array.isArray(chatHistory)) return [];
  const filtered = chatHistory.filter(m => m && (m.role === 'user' || m.role === 'assistant') && m.text && !String(m.text).startsWith('⚠️')).slice(-limit);
  const merged = [];
  for (const m of filtered) {
    if (merged.length && merged[merged.length - 1].role === m.role) merged[merged.length - 1].text += '\n' + m.text;
    else merged.push({ role: m.role, text: String(m.text) });
  }
  while (merged.length && merged[0].role !== 'user') merged.shift();
  return merged;
}

async function callDirectorAI({ userPrompt, systemPrompt = '', history = [], imageDataUrls = [], requireVision = false }) {
  const isGoogle = appSettings.directorProvider === 'google';
  const compressedImages = [];
  for (const url of imageDataUrls) {
    if (url && isSafeMediaUrl(url)) {
      compressedImages.push(isGoogle ? await imageUrlToCompressedDataUrl(url, 800, 0.82) : await compressDataUrl(url, 800, 0.82));
    }
  }
  if (requireVision && imageDataUrls.length > 0 && !compressedImages.length) {
    throw new Error('Не удалось подготовить картинку.');
  }

  if (isGoogle) {
    const geminiKey = cleanKey(appSettings.geminiKey);
    if (!geminiKey) throw new Error('Введи Google AI Studio API Key в «🔑 Ключи API».');
    const modelId = appSettings.selectedGoogleModel || GOOGLE_DIRECT_MODELS[0].id;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelId)}:generateContent?key=${encodeURIComponent(geminiKey)}`;
    const contents = history.map(h => ({ role: h.role === 'assistant' ? 'model' : 'user', parts: [{ text: h.text }] }));
    const parts = compressedImages.map(d => {
      const m = d.match(/^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/);
      return m ? { inline_data: { mime_type: m[1], data: m[2] } } : null;
    }).filter(Boolean);
    if (contents.length && contents[contents.length - 1].role === 'user') {
      const prev = contents.pop();
      parts.unshift({ text: `${prev.parts[0].text}\n\n${userPrompt}` });
    } else {
      parts.unshift({ text: userPrompt });
    }
    contents.push({ role: 'user', parts });

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 90000);
    try {
      const payload = { contents };
      if (systemPrompt) payload.system_instruction = { parts: [{ text: systemPrompt }] };
      const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: controller.signal });
      if (!res.ok) throw new Error(`Google API (HTTP ${res.status}): ${await extractServerErrorText(res)}`);
      const data = await res.json();
      const text = (data?.candidates?.[0]?.content?.parts || []).filter(p => !p?.thought && typeof p?.text === 'string').map(p => p.text).join('').trim();
      if (!text) throw new Error('Пустой ответ Google AI Studio.');
      return text;
    } finally { clearTimeout(timer); }
  }

  if (!appSettings.chatModels.length) await refreshAnymodelCatalogAndBalance(true);
  const modelId = appSettings.selectedChatModel || appSettings.chatModels[0]?.id;
  if (!modelId) throw new Error('Не выбрана модель чата AnyModel.');

  const msgs = [];
  if (systemPrompt) msgs.push({ role: 'system', content: systemPrompt });
  for (const h of history) msgs.push({ role: h.role, content: h.text });
  let effectivePrompt = userPrompt;
  if (msgs.length && msgs[msgs.length - 1].role === 'user') {
    const prev = msgs.pop();
    effectivePrompt = `${prev.content}\n\n${userPrompt}`;
  }
  msgs.push({
    role: 'user',
    content: compressedImages.length
      ? [{ type: 'text', text: effectivePrompt }, ...compressedImages.map(u => ({ type: 'image_url', image_url: { url: u } }))]
      : effectivePrompt
  });

  const res = await fetchAnymodelEndpoint('/chat/completions', { method: 'POST', body: { model: modelId, messages: msgs, temperature: 0.5 }, timeoutMs: 90000 });
  if (!res.ok) throw new Error(`AnyModel [${modelId}] (HTTP ${res.status}): ${await extractServerErrorText(res)}`);
  const data = await res.json();
  const c = data?.choices?.[0]?.message?.content;
  const text = typeof c === 'string' ? c.trim() : (Array.isArray(c) ? c.map(p => p?.text || '').join('\n').trim() : '');
  if (!text) throw new Error('Пустой ответ от модели.');
  return text;
}

function extractJsonFromText(rawText) {
  const text = String(rawText || '').trim();
  const fm = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [
    fm?.[1]?.trim(),
    text.replace(/```json/gi, '').replace(/```/g, '').trim()
  ].filter(Boolean);
  for (const cand of candidates) {
    const i = cand.indexOf('{'), j = cand.lastIndexOf('}');
    if (i !== -1 && j > i) {
      try { return JSON.parse(cand.slice(i, j + 1)); } catch {}
    }
  }
  return null;
}

async function requestAnymodelImage(promptText, referenceImages = []) {
  const modelObj = appSettings.imageModels.find(m => m.id === appSettings.selectedPhotoModel) || appSettings.imageModels[0];
  if (!modelObj) throw new Error('Не выбрана модель фото.');
  const hasRefs = referenceImages.filter(r => r && isSafeMediaUrl(r)).length > 0;
  let refsIgnored = false, refsIgnoredReason = '';
  const compressedRefs = [];

  if (hasRefs && !modelObj.supportsRef) {
    refsIgnored = true;
    refsIgnoredReason = `модель «${modelObj.name}» не поддерживает референсы`;
  } else if (modelObj.supportsRef && hasRefs) {
    for (const r of referenceImages.slice(0, 3)) {
      if (r && isSafeMediaUrl(r)) compressedRefs.push(await compressDataUrl(r, 800, 0.82));
    }
  }

  const basePayload = { model: modelObj.id, prompt: promptText.trim(), aspect_ratio: '16:9', n: 1 };
  const send = (p) => fetchAnymodelEndpoint('/images/generations', { method: 'POST', body: p, timeoutMs: 90000 });
  const errs = [];
  let res = compressedRefs.length ? await send({ ...basePayload, image_urls: compressedRefs }) : await send(basePayload);
  if (compressedRefs.length && !res.ok && (res.status === 400 || res.status === 422)) {
    errs.push(`image_urls (${await extractServerErrorText(res)})`);
    res = await send({ ...basePayload, reference_images: compressedRefs });
  }
  if (compressedRefs.length && !res.ok && (res.status === 400 || res.status === 422)) {
    res = await send(basePayload);
    if (res.ok) {
      refsIgnored = true;
      refsIgnoredReason = 'сервер отклонил референсы';
    }
  }
  if (!res.ok) throw new Error([...errs, `HTTP ${res.status}: ${await extractServerErrorText(res)}`].join(' | '));
  const data = await res.json();
  const item = data?.data?.[0] || data?.images?.[0] || data || {};
  const imageUrl = item.b64_json
    ? `data:image/png;base64,${item.b64_json}`
    : (isSafeMediaUrl(item.url) ? item.url : '');
  if (!imageUrl) throw new Error('Сервер не вернул изображение');
  return { imageUrl, refsIgnored, refsIgnoredReason };
}

function getPinnedVisualBibleContext(project = currentProject, scene = null) {
  const refs = project?.referenceCards || [];
  const pinned = refs.filter(r => r.pinned);
  const pinnedMoodboards = pinned.filter(r => r.type === 'moodboard');
  const allowed = Array.isArray(scene?.participantIds) ? scene.participantIds : (project?.activeRefIds || []);
  const activeHeroes = pinned.filter(r => r.type === 'hero' && allowed.includes(r.id));
  const activeLocations = pinned.filter(r => r.type === 'location' && allowed.includes(r.id));
  const refImages = [];
  for (const img of [...activeHeroes.map(h => h.image), ...activeLocations.map(l => l.image), ...pinnedMoodboards.map(m => m.image)].filter(Boolean)) {
    if (refImages.length < 3 && !refImages.includes(img)) refImages.push(img);
  }
  return { pinnedMoodboards, activeHeroes, activeLocations, refImages };
}

async function pollVideoTaskUntilDone(taskId, onTick) {
  const enc = encodeURIComponent(taskId);
  const paths = workingVideoPollPath
    ? [workingVideoPollPath, workingVideoPollPath === '/videos/' ? '/videos/generations/' : '/videos/']
    : ['/videos/', '/videos/generations/'];
  let activePath = paths[0], errs = 0;

  for (let attempt = 1; attempt <= 45; attempt++) {
    onTick(`Видео (${attempt * 4}с)...`);
    await new Promise(r => setTimeout(r, 4000));
    try {
      let res = await fetchAnymodelEndpoint(`${activePath}${enc}`, { method: 'GET', timeoutMs: 20000 });
      if (res.status === 404 && attempt <= 3) {
        const alt = paths.find(p => p !== activePath);
        if (alt) {
          const altRes = await fetchAnymodelEndpoint(`${alt}${enc}`, { method: 'GET', timeoutMs: 20000 });
          if (altRes.ok || altRes.status !== 404) { activePath = alt; res = altRes; }
        }
        if (res.status === 404 && attempt < 3) continue;
      }
      if ([401, 403, 404].includes(res.status)) {
        throw new Error(`Статус видео (HTTP ${res.status}): ${await extractServerErrorText(res)}`);
      }
      if (!res.ok) {
        if (++errs >= 5) throw new Error(`HTTP ${res.status}`);
        continue;
      }
      errs = 0;
      workingVideoPollPath = activePath;
      const data = await res.json();
      const payload = data?.data && typeof data.data === 'object' && !Array.isArray(data.data) ? data.data : data;
      const st = String(payload.status || payload.state || '').toLowerCase();
      if (['completed', 'succeeded', 'done', 'success', 'finished'].includes(st)) {
        const u = payload.video_url || payload.url || payload.output?.url || payload.data?.[0]?.url || data?.video_url || data?.url;
        if (!u || !isSafeMediaUrl(u)) throw new Error('Нет ссылки на видео');
        return u;
      }
      if (['failed', 'error', 'cancelled', 'canceled'].includes(st)) {
        throw new Error(payload.error?.message || data?.error?.message || 'Ошибка рендера видео');
      }
    } catch (err) {
      if (/HTTP 401|HTTP 403|HTTP 404|Ошибка рендера|Нет ссылки/.test(err.message)) throw err;
      if (++errs >= 5) throw err;
    }
  }
  throw new Error('Время ожидания видео истекло');
}

function buildDirectorSystemPrompt(project) {
  const bible = getPinnedVisualBibleContext(project);
  const styleText = [project.styleNotes?.trim(), ...bible.pinnedMoodboards.map(m => m.description).filter(Boolean)].filter(Boolean).join('; ') || 'Не задан';
  return [
    'Ты — режиссёр-мультипликатор. Отвечай по-русски кратко и по делу.',
    `Стиль: ${styleText}`,
    `Герои: ${bible.activeHeroes.map(h => h.name).join(', ') || 'нет'}`,
    `Локации: ${bible.activeLocations.map(l => l.name).join(', ') || 'нет'}`,
    `Сюжет: ${project.storyText?.trim() || 'не заполнен'}`,
    'Верни СТРОГО JSON: {"reply":"...","newReferences":[],"outlineDrafts":[],"sceneUpdates":[]}'
  ].join('\n');
}
