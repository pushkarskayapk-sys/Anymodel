// =========================================================================
// ГЛОБАЛЬНЫЙ ПЕРЕХВАТЧИК ОШИБОК ДЛЯ ПЛАНШЕТА (чтобы можно было скринить)
// =========================================================================
(function initTabletErrorOverlay() {
  function showPersistentError(title, details) {
    let box = document.getElementById('globalErrorOverlay');
    if (!box) {
      box = document.createElement('div');
      box.id = 'globalErrorOverlay';
      box.style.cssText = [
        'position:fixed',
        'left:12px',
        'right:12px',
        'bottom:16px',
        'z-index:99999',
        'background:rgba(127,29,29,0.96)',
        'color:#fef2f2',
        'border:1px solid #f87171',
        'border-radius:12px',
        'padding:12px 14px',
        'font-family:Inter,system-ui,sans-serif',
        'font-size:13px',
        'line-height:1.4',
        'box-shadow:0 10px 30px rgba(0,0,0,0.45)',
        'max-height:45vh',
        'overflow:auto'
      ].join(';');
      box.innerHTML =
        '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">' +
        '  <strong style="color:#fecaca;font-size:14px;">⚠️ Поймана ошибка</strong>' +
        '  <div style="display:flex;gap:6px;">' +
        '    <button id="errCopyBtn" type="button" style="background:#991b1b;color:#fff;border:1px solid #fca5a5;border-radius:6px;padding:3px 8px;font-size:12px;">Копировать</button>' +
        '    <button id="errCloseBtn" type="button" style="background:#7f1d1d;color:#fff;border:1px solid #fca5a5;border-radius:6px;padding:3px 8px;font-size:12px;">✕</button>' +
        '  </div>' +
        '</div>' +
        '<div id="errOverlayBody" style="white-space:pre-wrap;word-break:break-word;font-family:monospace;font-size:12px;"></div>';
      document.body.appendChild(box);
      document.getElementById('errCloseBtn').onclick = () => box.remove();
      document.getElementById('errCopyBtn').onclick = () => {
        const txt = document.getElementById('errOverlayBody')?.textContent || '';
        navigator.clipboard?.writeText(txt).catch(() => {});
      };
    }
    const body = document.getElementById('errOverlayBody');
    const stamp = new Date().toLocaleTimeString('ru-RU');
    const entry = `[${stamp}] ${title}\n${details || ''}\n---\n`;
    if (body) body.textContent = entry + body.textContent;
  }

  window.addEventListener('error', (event) => {
    const loc = event.filename ? `${event.filename.split('/').pop()}:${event.lineno}:${event.colno}` : 'unknown';
    showPersistentError(event.message || 'JS Error', `Где: ${loc}`);
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = reason?.message || String(reason || 'Unhandled Promise Rejection');
    const stack = reason?.stack ? `\n${String(reason.stack).split('\n').slice(0, 3).join('\n')}` : '';
    showPersistentError('Ошибка в async-запросе', msg + stack);
  });

  window.showPersistentError = showPersistentError;
})();

async function loadAndRenderProject(projectId) {
  await flushAllPendingSaves();
  projectsList = await getAllProjectsFromDB();
  let proj = projectsList.find(p => p.id === projectId) || projectsList[0];
  if (!proj) {
    proj = createDefaultProject('Мой мультфильм');
    await saveProjectToDB(proj, { allowCreate: true });
    projectsList = [proj];
  } else {
    proj = normalizeProjectData(proj, proj.name || 'Мой мультфильм');
    syncProjectInList(proj);
  }
  currentProject = proj;
  chatAttachedImages = [];
  renderChatAttachmentsPreview();
  openRefDetailsIds.clear();
  openSceneDetailsIds.clear();
  safeStorageSet('sb_active_project_id', proj.id);
  const titleEl = document.getElementById('currentProjectTitle');
  if (titleEl) titleEl.textContent = proj.name;
  const storyEl = document.getElementById('storyTextarea');
  if (storyEl) storyEl.value = proj.storyText || '';
  const styleEl = document.getElementById('styleNotesTextarea');
  if (styleEl) styleEl.value = proj.styleNotes || '';
  updateStoryDot();
  syncChatBusyUI();
  renderInFrameStrip();
  renderChat();
  renderActiveWorkspaceView();
  renderProjectDropdownList();
}

async function generateReferenceCardImage(refId, targetProj = currentProject, { skipBalanceRefresh = false } = {}) {
  const ref = targetProj?.referenceCards.find(r => r.id === refId);
  if (!ref || ref.status) return;
  if (!cleanKey(appSettings.anymodelKey)) return showToast('Введи AnyModel API Key в «🔑 Ключи API»', true);
  if (!ref.prompt?.trim()) return showToast('Заполни промпт в карточке референса', true);
  ref.status = 'Рисую референс...';
  updateRefCardStatusUI(targetProj.id, ref.id, ref.status);
  try {
    const styleImages = ref.type !== 'moodboard'
      ? targetProj.referenceCards.filter(r => r.pinned && r.type === 'moodboard' && r.image).map(r => r.image)
      : [];
    const { imageUrl, refsIgnored, refsIgnoredReason } = await requestAnymodelImage(ref.prompt, styleImages);
    if (deletedProjectIds.has(targetProj.id)) return;
    ref.image = imageUrl; ref.status = '';
    await saveProjectToDB(targetProj);
    if (currentProject?.id === targetProj.id) updateSingleRefCardDOM(ref.id);
    if (!skipBalanceRefresh) refreshAnymodelCatalogAndBalance(true);
    showToast(refsIgnored ? `⚠️ ${refsIgnoredReason} — «${ref.name}» готов!` : `«${ref.name}» готов!`, refsIgnored, 6500);
  } catch (err) {
    ref.status = '';
    if (!deletedProjectIds.has(targetProj.id)) {
      updateRefCardStatusUI(targetProj.id, ref.id, '');
      showToast(`Ошибка генерации: ${err.message}`, true, 6000);
    }
  }
}

async function describeReferenceWithVision(refId, targetProj = currentProject) {
  const ref = targetProj?.referenceCards.find(r => r.id === refId);
  if (!ref || ref.status) return;
  if (!ref.image) return showToast('Сначала загрузи или сгенерируй картинку', true);
  ref.status = 'Читаю фото...';
  updateRefCardStatusUI(targetProj.id, ref.id, ref.status);
  try {
    const desc = await callDirectorAI({
      userPrompt: 'Кратко опиши этот референс для мультфильма (2 предложения на русском и в скобках на английском).',
      imageDataUrls: [ref.image],
      requireVision: true
    });
    if (deletedProjectIds.has(targetProj.id)) return;
    ref.description = desc.trim(); ref.status = '';
    await saveProjectToDB(targetProj);
    if (currentProject?.id === targetProj.id) { openRefDetailsIds.add(ref.id); updateSingleRefCardDOM(ref.id); }
    showToast(`Описание для «${ref.name}» готово!`);
  } catch (err) {
    ref.status = '';
    if (!deletedProjectIds.has(targetProj.id)) {
      updateRefCardStatusUI(targetProj.id, ref.id, '');
      showToast(`Ошибка описания: ${err.message}`, true, 6000);
    }
  }
}

async function generateSceneCardImage(sceneId, targetProj = currentProject) {
  const scene = targetProj?.sceneCards.find(s => s.id === sceneId);
  if (!scene || scene.status) return;
  if (!cleanKey(appSettings.anymodelKey)) return showToast('Введи AnyModel API Key в «🔑 Ключи API»', true);
  if (!scene.imagePrompt?.trim()) return showToast('Сначала заполни «Кадр (EN)»', true);
  scene.status = 'Рисую кадр...';
  updateSceneCardStatusUI(targetProj.id, scene.id, scene.status);
  try {
    const bible = getPinnedVisualBibleContext(targetProj, scene);
    const { imageUrl, refsIgnored, refsIgnoredReason } = await requestAnymodelImage(scene.imagePrompt, bible.refImages);
    if (deletedProjectIds.has(targetProj.id)) return;
    scene.image = imageUrl; scene.activeMedia = 'image'; scene.status = '';
    await saveProjectToDB(targetProj);
    if (currentProject?.id === targetProj.id) updateSingleSceneCardDOM(scene.id);
    refreshAnymodelCatalogAndBalance(true);
    showToast(refsIgnored ? `⚠️ ${refsIgnoredReason} — «${scene.title}»: кадр готов!` : `«${scene.title}»: кадр готов!`, refsIgnored, 6500);
  } catch (err) {
    scene.status = '';
    if (!deletedProjectIds.has(targetProj.id)) {
      updateSceneCardStatusUI(targetProj.id, scene.id, '');
      showToast(`Ошибка кадра: ${err.message}`, true, 6000);
    }
  }
}

async function animateSceneCardVideo(sceneId, targetProj = currentProject) {
  const scene = targetProj?.sceneCards.find(s => s.id === sceneId);
  if (!scene || scene.status) return;
  if (!cleanKey(appSettings.anymodelKey)) return showToast('Введи AnyModel API Key в «🔑 Ключи API»', true);
  if (!scene.image) return showToast('Сначала нужен стартовый кадр', true);
  scene.status = 'Запуск видео...';
  updateSceneCardStatusUI(targetProj.id, scene.id, scene.status);
  try {
    const start = await compressDataUrl(scene.image, 1024, 0.85);
    const isSeedance = /seedance/i.test(appSettings.selectedVideoModel || '');
    const hasAudio = Boolean(scene.audio);
    let prompt = (scene.videoPrompt || scene.imagePrompt || 'Gentle natural animation, 24fps').trim();
    if (isSeedance && hasAudio) {
      if (!/@image1/i.test(prompt)) prompt = `@image1 ${prompt}`;
      if (!/@audio1/i.test(prompt)) prompt = `${prompt} (speaking/singing in sync with @audio1)`;
    }
    const sendV = (extra) => fetchAnymodelEndpoint('/videos/generations', {
      method: 'POST',
      body: { model: appSettings.selectedVideoModel, prompt, duration: 5, aspect_ratio: '16:9', ...extra },
      timeoutMs: 60000
    });
    const errs = [];
    let res;
    if (isSeedance) {
      const refPayload = { reference_images: [start] };
      if (hasAudio) refPayload.reference_audios = [scene.audio];
      res = await sendV(refPayload);
      if (!res.ok && (res.status === 400 || res.status === 422)) {
        errs.push(`reference_images/audios (${res.status})`);
        res = await sendV({ image_url: start });
      }
    } else {
      res = await sendV({ image_url: start });
      if (!res.ok && (res.status === 400 || res.status === 422)) {
        errs.push(`image_url (${res.status})`);
        res = await sendV({ first_frame_image: start });
      }
      if (!res.ok && (res.status === 400 || res.status === 422)) {
        errs.push(`first_frame_image (${res.status})`);
        res = await sendV({ image: start });
      }
    }
    if (!res.ok) throw new Error([...errs, `HTTP ${res.status}: ${await extractServerErrorText(res)}`].join(' | '));
    const data = await res.json();
    let videoUrl = data.video_url || data.url || data.output?.url || data.data?.[0]?.url || '';
    if (!videoUrl) {
      const taskId = data.id || data.task_id || data.data?.id;
      if (!taskId) throw new Error('Сервер не вернул ни видео, ни ID задачи');
      videoUrl = await pollVideoTaskUntilDone(taskId, (txt) => {
        scene.status = txt;
        updateSceneCardStatusUI(targetProj.id, scene.id, txt);
      });
    }
    if (!isSafeMediaUrl(videoUrl)) throw new Error('Некорректная ссылка на видео');
    if (deletedProjectIds.has(targetProj.id)) return;
    scene.video = videoUrl; scene.activeMedia = 'video'; scene.status = '';
    await saveProjectToDB(targetProj);
    if (currentProject?.id === targetProj.id) updateSingleSceneCardDOM(scene.id);
    refreshAnymodelCatalogAndBalance(true);
    showToast(`«${scene.title}»: видео готово!`);
  } catch (err) {
    scene.status = '';
    if (!deletedProjectIds.has(targetProj.id)) {
      updateSceneCardStatusUI(targetProj.id, scene.id, '');
      showToast(`Ошибка видео: ${err.message}`, true, 6500);
    }
  }
}

async function continueSceneFromLastFrame(sceneId, targetProj = currentProject) {
  const idx = targetProj?.sceneCards.findIndex(s => s.id === sceneId) ?? -1;
  if (idx === -1) return;
  const src = targetProj.sceneCards[idx];
  if (src.status) return;
  src.status = 'Стоп-кадр...';
  updateSceneCardStatusUI(targetProj.id, src.id, src.status);
  try {
    let nextFrame = src.image;
    if (src.video) { try { nextFrame = await extractLastFrameFromVideo(src.video); } catch {} }
    if (deletedProjectIds.has(targetProj.id)) return;
    const pos = targetProj.sceneCards.findIndex(s => s.id === sceneId);
    const insertAt = pos === -1 ? targetProj.sceneCards.length : pos + 1;
    targetProj.sceneCards.splice(insertAt, 0, {
      id: 'scene_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
      title: `Сцена ${insertAt + 1} (продолж.)`,
      image: nextFrame || '',
      video: '',
      activeMedia: 'image',
      imagePrompt: src.imagePrompt || '',
      videoPrompt: '',
      participantIds: Array.isArray(src.participantIds) ? [...src.participantIds] : null,
      status: ''
    });
    src.status = '';
    await saveProjectToDB(targetProj);
    if (currentProject?.id === targetProj.id) renderActiveWorkspaceViewIfMatches(['scenes', 'all']);
    showToast(`Создана Сцена ${insertAt + 1} со стоп-кадром!`);
  } finally {
    src.status = '';
    if (!deletedProjectIds.has(targetProj.id)) updateSceneCardStatusUI(targetProj.id, src.id, '');
  }
}

async function handleSendChat() {
  if (!currentProject || isProjectChatBusy(currentProject.id)) return;
  const input = document.getElementById('chatInput');
  if (!input) return;
  const text = input.value.trim();
  const attachedNow = [...chatAttachedImages];
  if (!text && !attachedNow.length) return;
  const targetProj = currentProject;
  const historyBefore = buildNormalizedHistory(targetProj.chatHistory, 12);
  targetProj.chatHistory.push({ role: 'user', text: attachedNow.length ? `${text || '(Фото)'} [📎 ${attachedNow.length}]` : text });
  input.value = ''; input.style.height = 'auto';
  chatAttachedImages = [];
  renderChatAttachmentsPreview();
  renderChat();
  await saveProjectToDB(targetProj);
  setProjectChatBusy(targetProj.id, 'Режиссёр формирует карточки...');
  try {
    const raw = await callDirectorAI({
      systemPrompt: buildDirectorSystemPrompt(targetProj),
      history: historyBefore,
      userPrompt: text || '(Анализ фото)',
      imageDataUrls: attachedNow,
      requireVision: attachedNow.length > 0
    });
    if (deletedProjectIds.has(targetProj.id)) return;
    const parsed = extractJsonFromText(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      targetProj.chatHistory.push({ role: 'assistant', text: String(parsed.reply || 'Готово!') });
      if (Array.isArray(parsed.newReferences) && parsed.newReferences.length) {
        const created = parsed.newReferences.slice(0, MAX_NEW_REFERENCES).map((item, idx) => {
          const ref = {
            id: 'ref_' + Date.now() + '_' + idx,
            type: ['moodboard', 'hero', 'location'].includes(item.type) ? item.type : 'moodboard',
            name: item.name || 'Референс',
            image: '',
            prompt: item.prompt || '',
            description: '',
            pinned: false,
            status: ''
          };
          targetProj.referenceCards.push(ref);
          return item.autoGenerate !== false && ref.prompt ? ref : null;
        }).filter(Boolean);
        await saveProjectToDB(targetProj);
        if (currentProject?.id === targetProj.id) { switchWorkspaceView('references'); renderChat(); }
        for (const r of created) {
          if (!deletedProjectIds.has(targetProj.id)) await generateReferenceCardImage(r.id, targetProj, { skipBalanceRefresh: true });
        }
      }
      if (Array.isArray(parsed.outlineDrafts) && parsed.outlineDrafts.length) {
        targetProj.sceneDrafts = parsed.outlineDrafts.slice(0, MAX_OUTLINE_DRAFTS).map((d, i) => ({
          id: 'draft_' + Date.now() + '_' + i,
          action: String(d.action || `Сцена ${i + 1}`),
          participantIds: null,
          imagePrompt: String(d.imagePrompt || ''),
          videoPrompt: String(d.videoPrompt || '')
        }));
        await saveProjectToDB(targetProj);
        if (currentProject?.id === targetProj.id) switchWorkspaceView('outline');
      }
      if (Array.isArray(parsed.sceneUpdates) && parsed.sceneUpdates.length) {
        parsed.sceneUpdates.slice(0, MAX_OUTLINE_DRAFTS).forEach(upd => {
          const num = Number(upd.sceneIndex);
          if (!Number.isFinite(num) || num < 1 || num > MAX_SCENE_INDEX) return;
          const idx = Math.floor(num) - 1;
          while (targetProj.sceneCards.length <= idx) {
            targetProj.sceneCards.push({
              id: 'scene_' + Date.now() + '_' + targetProj.sceneCards.length,
              title: `Сцена ${targetProj.sceneCards.length + 1}`,
              image: '',
              video: '',
              activeMedia: 'image',
              imagePrompt: '',
              videoPrompt: '',
              participantIds: null,
              status: ''
            });
          }
          if (upd.title) targetProj.sceneCards[idx].title = String(upd.title);
          if (upd.imagePrompt) targetProj.sceneCards[idx].imagePrompt = String(upd.imagePrompt);
          if (upd.videoPrompt) targetProj.sceneCards[idx].videoPrompt = String(upd.videoPrompt);
        });
        await saveProjectToDB(targetProj);
        if (currentProject?.id === targetProj.id) switchWorkspaceView('scenes');
      }
    } else {
      targetProj.chatHistory.push({ role: 'assistant', text: raw });
    }
    await saveProjectToDB(targetProj);
    if (currentProject?.id === targetProj.id) renderChat();
  } catch (err) {
    if (!deletedProjectIds.has(targetProj.id)) {
      targetProj.chatHistory.push({ role: 'assistant', text: `⚠️ ${err.message}` });
      await saveProjectToDB(targetProj);
      if (currentProject?.id === targetProj.id) renderChat();
    }
  } finally {
    setProjectChatBusy(targetProj.id, '');
  }
}

async function splitStoryIntoEditableOutline() {
  const targetProj = currentProject;
  if (!targetProj?.storyText?.trim()) {
    showToast('Сначала впиши текст в «📖 Сюжет»', true);
    document.getElementById('storyModal')?.classList.remove('hidden');
    return;
  }
  try {
    const raw = await callDirectorAI({
      userPrompt: `Разбей сюжет на сцены по 5 сек. Верни JSON {"scenes":[{"action":"","imagePrompt":"","videoPrompt":""}]}:\n${targetProj.storyText}`
    });
    const parsed = extractJsonFromText(raw);
    if (!parsed?.scenes?.length) throw new Error('Не удалось разобрать сцены');
    if ((targetProj.sceneDrafts || []).length) {
      const ok = await openCustomDialog({ title: 'Заменить план сцен?', desc: 'Текущий план будет заменён.', okText: 'Заменить' });
      if (!ok) return;
    }
    targetProj.sceneDrafts = parsed.scenes.slice(0, MAX_OUTLINE_DRAFTS).map((s, i) => ({
      id: 'draft_' + Date.now() + '_' + i,
      action: String(s.action || `Сцена ${i + 1}`),
      participantIds: null,
      imagePrompt: String(s.imagePrompt || ''),
      videoPrompt: String(s.videoPrompt || '')
    }));
    await saveProjectToDB(targetProj);
    if (currentProject?.id === targetProj.id) {
      document.getElementById('storyModal')?.classList.add('hidden');
      switchWorkspaceView('outline');
    }
  } catch (err) {
    showToast(`Ошибка: ${err.message}`, true);
  }
}

function initPaneResizer() {
  const resizer = document.getElementById('paneResizer'), chatPane = document.getElementById('chatPane');
  if (!resizer || !chatPane) return;
  let dragging = false;
  const onMove = (x) => { if (dragging) chatPane.style.width = `${Math.max(175, Math.min(Math.min(window.innerWidth * 0.65, 520), x))}px`; };
  const stopDrag = () => { dragging = false; };
  resizer.addEventListener('mousedown', (e) => { dragging = true; e.preventDefault(); });
  window.addEventListener('mousemove', (e) => onMove(e.clientX));
  window.addEventListener('mouseup', stopDrag);
  resizer.addEventListener('touchstart', () => { dragging = true; }, { passive: true });
  window.addEventListener('touchmove', (e) => { if (dragging && e.touches?.[0]) { e.preventDefault(); onMove(e.touches[0].clientX); } }, { passive: false });
  window.addEventListener('touchend', stopDrag);
  window.addEventListener('touchcancel', stopDrag);
}

function bindEvents() {
  initPaneResizer();
  switchWorkspaceView('references');
  const fsBtn = document.getElementById('fullscreenToggleBtn');
  if (fsBtn) fsBtn.onclick = () => {
    const docEl = document.documentElement;
    if (!document.fullscreenElement) (docEl.requestFullscreen || docEl.webkitRequestFullscreen)?.call(docEl).catch?.(() => {});
    else (document.exitFullscreen || document.webkitExitFullscreen)?.call(document).catch?.(() => {});
  };
  const closeLbBtn = document.getElementById('closeLightboxBtn');
  if (closeLbBtn) closeLbBtn.onclick = closeLightbox;
  const lbModal = document.getElementById('lightboxModal');
  if (lbModal) lbModal.onclick = (e) => { if (e.target.id === 'lightboxModal') closeLightbox(); };
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!document.getElementById('customDialogModal')?.classList.contains('hidden')) return;
    for (const id of ['lightboxModal', 'storyModal', 'settingsModal']) {
      const el = document.getElementById(id);
      if (el && !el.classList.contains('hidden')) {
        if (id === 'lightboxModal') closeLightbox();
        else el.classList.add('hidden');
        return;
      }
    }
  });
  const flushLeave = () => {
    saveTimersByProjectId.forEach(e => { clearTimeout(e.timer); saveProjectToDB(e.project); });
    saveTimersByProjectId.clear();
  };
  window.addEventListener('beforeunload', flushLeave);
  window.addEventListener('pagehide', flushLeave);

  const themeBtn = document.getElementById('themeToggleBtn');
  if (themeBtn) themeBtn.onclick = () => {
    appSettings.theme = appSettings.theme === 'dark' ? 'light' : 'dark';
    applyTheme(appSettings.theme);
  };
  const clearChatBtn = document.getElementById('clearChatBtn');
  if (clearChatBtn) clearChatBtn.onclick = async () => {
    if (!currentProject) return;
    currentProject.chatHistory = [{ role: 'assistant', text: 'Чат очищен.' }];
    await saveProjectToDB(currentProject);
    renderChat();
  };
  const chatImgInp = document.getElementById('chatImageInput');
  if (chatImgInp) chatImgInp.onchange = async (e) => {
    for (const f of Array.from(e.target.files || []).slice(0, 3 - chatAttachedImages.length)) {
      chatAttachedImages.push(await compressImageFile(f, 800, 0.82));
    }
    renderChatAttachmentsPreview();
    e.target.value = '';
  };
  document.querySelectorAll('.workspace-tab-btn').forEach(b => { b.onclick = () => switchWorkspaceView(b.dataset.view); });
  document.querySelectorAll('[data-add-ref]').forEach(b => {
    b.onclick = () => {
      if (!currentProject) return;
      currentProject.referenceCards.push({
        id: 'ref_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
        type: b.dataset.addRef,
        name: `Референс ${currentProject.referenceCards.length + 1}`,
        image: '',
        prompt: '',
        description: '',
        pinned: false,
        status: ''
      });
      scheduleSaveProject(currentProject);
      renderActiveWorkspaceViewIfMatches(['references', 'all']);
    };
  });
  const uploadNewRef = document.getElementById('uploadNewRefInput');
  if (uploadNewRef) uploadNewRef.onchange = async (e) => {
    if (!currentProject) return;
    for (const f of Array.from(e.target.files || [])) {
      currentProject.referenceCards.push({
        id: 'ref_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
        type: 'moodboard',
        name: f.name.replace(/\.[^/.]+$/, ''),
        image: await compressImageFile(f, 800, 0.82),
        prompt: '',
        description: '',
        pinned: false,
        status: ''
      });
    }
    await saveProjectToDB(currentProject);
    renderActiveWorkspaceViewIfMatches(['references', 'all']);
    e.target.value = '';
  };
  const addOutlineBtn = document.getElementById('addOutlineRowBtn');
  if (addOutlineBtn) addOutlineBtn.onclick = () => {
    if (!currentProject) return;
    currentProject.sceneDrafts.push({ id: 'draft_' + Date.now(), action: '', participantIds: null, imagePrompt: '', videoPrompt: '' });
    scheduleSaveProject(currentProject);
    renderActiveWorkspaceViewIfMatches(['outline']);
  };
  const aiOutlineBtn = document.getElementById('aiGenerateOutlineBtn');
  const modalSplitBtn = document.getElementById('modalSplitStoryBtn');
  if (aiOutlineBtn) aiOutlineBtn.onclick = splitStoryIntoEditableOutline;
  if (modalSplitBtn) modalSplitBtn.onclick = splitStoryIntoEditableOutline;
  const commitBtn = document.getElementById('commitOutlineToScenesBtn');
  if (commitBtn) commitBtn.onclick = async () => {
    if (!currentProject) return;
    const drafts = currentProject.sceneDrafts || [];
    if (!drafts.length) return showToast('В плане сцен пусто', true);
    currentProject.sceneCards = drafts.map((d, i) => ({
      id: 'scene_' + Date.now() + '_' + i,
      title: d.action ? d.action.slice(0, 38) : `Сцена ${i + 1}`,
      image: '',
      video: '',
      activeMedia: 'image',
      imagePrompt: d.imagePrompt || '',
      videoPrompt: d.videoPrompt || '',
      participantIds: null,
      status: ''
    }));
    await saveProjectToDB(currentProject);
    switchWorkspaceView('scenes');
  };

  const projDropdown = document.getElementById('projectDropdown'), switcherBtn = document.getElementById('projectSwitcherBtn');
  if (switcherBtn && projDropdown) {
    switcherBtn.onclick = (e) => { e.stopPropagation(); renderProjectDropdownList(); projDropdown.classList.toggle('hidden'); };
    document.addEventListener('click', (e) => { if (!projDropdown.contains(e.target) && !switcherBtn.contains(e.target)) projDropdown.classList.add('hidden'); });
  }
  const newProjBtn = document.getElementById('newProjectBtn');
  if (newProjBtn) newProjBtn.onclick = async () => {
    projDropdown?.classList.add('hidden');
    const name = await openCustomDialog({ title: 'Новый проект', showInput: true, defaultValue: `Мультфильм ${projectsList.length + 1}`, okText: 'Создать' });
    if (!name) return;
    const p = createDefaultProject(name);
    await saveProjectToDB(p, { allowCreate: true });
    await loadAndRenderProject(p.id);
  };
  const dupProjBtn = document.getElementById('duplicateProjectBtn');
  if (dupProjBtn) dupProjBtn.onclick = async () => {
    projDropdown?.classList.add('hidden');
    if (!currentProject) return;
    await flushAllPendingSaves();
    const copy = normalizeProjectData(JSON.parse(JSON.stringify(currentProject)), `${currentProject.name} (Серия 2)`);
    copy.id = 'proj_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
    copy.storyText = '';
    copy.sceneDrafts = [];
    copy.sceneCards = [{ id: 'scene_' + Date.now(), title: 'Сцена 1', image: '', video: '', activeMedia: 'image', imagePrompt: '', videoPrompt: '', participantIds: null, status: '' }];
    await saveProjectToDB(copy, { allowCreate: true });
    await loadAndRenderProject(copy.id);
  };
  const renProjBtn = document.getElementById('renameProjectBtn');
  if (renProjBtn) renProjBtn.onclick = async () => {
    projDropdown?.classList.add('hidden');
    if (!currentProject) return;
    const name = await openCustomDialog({ title: 'Переименовать', showInput: true, defaultValue: currentProject.name, okText: 'Сохранить' });
    if (!name) return;
    currentProject.name = name;
    await saveProjectToDB(currentProject);
    const titleEl = document.getElementById('currentProjectTitle');
    if (titleEl) titleEl.textContent = name;
    renderProjectDropdownList();
  };
  const expProjBtn = document.getElementById('exportProjectBtn');
  if (expProjBtn) expProjBtn.onclick = async () => {
    projDropdown?.classList.add('hidden');
    if (!currentProject) return;
    await flushAllPendingSaves();
    const url = URL.createObjectURL(new Blob([JSON.stringify(currentProject, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `${currentProject.name.replace(/[^\wа-яА-ЯёЁ0-9_-]+/g, '_') || 'project'}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  const impProjInp = document.getElementById('importProjectInput');
  if (impProjInp) impProjInp.onchange = async (e) => {
    projDropdown?.classList.add('hidden');
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const imp = normalizeProjectData(JSON.parse(await f.text()), f.name.replace(/\.json$/i, ''));
      imp.id = 'proj_' + Date.now();
      await saveProjectToDB(imp, { allowCreate: true });
      await loadAndRenderProject(imp.id);
    } catch {
      showToast('Битый JSON-файл', true);
    }
    e.target.value = '';
  };
  const delProjBtn = document.getElementById('deleteProjectBtn');
  if (delProjBtn) delProjBtn.onclick = async () => {
    projDropdown?.classList.add('hidden');
    if (!currentProject) return;
    if (!await openCustomDialog({ title: 'Удалить проект?', okText: 'Удалить' })) return;
    await deleteProjectFromDB(currentProject.id);
    const rem = await getAllProjectsFromDB();
    if (rem.length) await loadAndRenderProject(rem[0].id);
    else {
      const fr = createDefaultProject('Мой мультфильм');
      await saveProjectToDB(fr, { allowCreate: true });
      await loadAndRenderProject(fr.id);
    }
  };

  const storyModal = document.getElementById('storyModal');
  const openStoryBtn = document.getElementById('openStoryModalBtn');
  const closeStoryBtn = document.getElementById('closeStoryModalBtn');
  if (openStoryBtn && storyModal) openStoryBtn.onclick = () => storyModal.classList.remove('hidden');
  if (closeStoryBtn && storyModal) closeStoryBtn.onclick = () => storyModal.classList.add('hidden');
  if (storyModal) storyModal.onclick = (e) => { if (e.target.id === 'storyModal') storyModal.classList.add('hidden'); };
  const storyTa = document.getElementById('storyTextarea');
  if (storyTa) storyTa.oninput = (e) => { if (!currentProject) return; currentProject.storyText = e.target.value; updateStoryDot(); scheduleSaveProject(currentProject); };
  const styleTa = document.getElementById('styleNotesTextarea');
  if (styleTa) styleTa.oninput = (e) => { if (!currentProject) return; currentProject.styleNotes = e.target.value; scheduleSaveProject(currentProject); };

  const settingsModal = document.getElementById('settingsModal');
  const openSettingsBtn = document.getElementById('openSettingsBtn');
  const closeSettingsBtn = document.getElementById('closeSettingsBtn');
  if (openSettingsBtn && settingsModal) openSettingsBtn.onclick = () => {
    document.querySelectorAll('input[name="directorProvider"]').forEach(r => { r.checked = r.value === appSettings.directorProvider; });
    const amInp = document.getElementById('anymodelKeyInput');
    const gemInp = document.getElementById('geminiKeyInput');
    if (amInp) amInp.value = appSettings.anymodelKey;
    if (gemInp) gemInp.value = appSettings.geminiKey;
    settingsModal.classList.remove('hidden');
  };
  if (closeSettingsBtn && settingsModal) closeSettingsBtn.onclick = () => settingsModal.classList.add('hidden');
  if (settingsModal) settingsModal.onclick = (e) => { if (e.target.id === 'settingsModal') settingsModal.classList.add('hidden'); };
  const saveSettingsBtn = document.getElementById('saveSettingsBtn');
  if (saveSettingsBtn) saveSettingsBtn.onclick = async () => {
    appSettings.directorProvider = document.querySelector('input[name="directorProvider"]:checked')?.value || 'anymodel';
    const prevAm = cleanKey(appSettings.anymodelKey), prevGem = cleanKey(appSettings.geminiKey);
    const newAm = cleanKey(document.getElementById('anymodelKeyInput')?.value || '');
    const newGem = cleanKey(document.getElementById('geminiKeyInput')?.value || '');
    appSettings.anymodelKey = newAm; appSettings.geminiKey = newGem;
    safeStorageSet('sb_director_provider', appSettings.directorProvider);
    safeStorageSet('sb_anymodel_key', newAm);
    safeStorageSet('sb_gemini_key', newGem);
    safeStorageSet('sb_keys_migrated_v1', '1');
    if (!newAm || newAm !== prevAm) {
      resolvedAnymodelBaseUrl = ''; workingVideoPollPath = '';
      safeStorageRemove('sb_anymodel_base_url');
      safeStorageRemove('sb_selected_chat_model');
      appSettings.chatModels = []; appSettings.selectedChatModel = '';
      appSettings.imageModels = [...FALLBACK_IMAGE_MODELS];
      appSettings.videoModels = [...FALLBACK_VIDEO_MODELS];
    }
    if (newGem !== prevGem) appSettings.googleModels = [...GOOGLE_DIRECT_MODELS];
    settingsModal?.classList.add('hidden');
    renderTopModelSelectors();
    await refreshAnymodelCatalogAndBalance(!newAm);
    if (newGem && (newGem !== prevGem || appSettings.directorProvider === 'google')) {
      await refreshGoogleModelsCatalog(appSettings.directorProvider !== 'google');
    }
  };
  const refreshBalBtn = document.getElementById('refreshBalanceBtn');
  if (refreshBalBtn) refreshBalBtn.onclick = async () => {
    await refreshAnymodelCatalogAndBalance(false);
    if (appSettings.directorProvider === 'google' && cleanKey(appSettings.geminiKey)) await refreshGoogleModelsCatalog(false);
  };

  const chatSel = document.getElementById('chatModelSelect');
  if (chatSel) chatSel.onchange = (e) => {
    if (appSettings.directorProvider === 'google') {
      appSettings.selectedGoogleModel = e.target.value;
      safeStorageSet('sb_selected_google_model', e.target.value);
    } else {
      appSettings.selectedChatModel = e.target.value;
      safeStorageSet('sb_selected_chat_model', e.target.value);
    }
    renderTopModelSelectors();
  };
  const photoSel = document.getElementById('photoModelSelect');
  if (photoSel) photoSel.onchange = (e) => { appSettings.selectedPhotoModel = e.target.value; safeStorageSet('sb_photo_model', e.target.value); };
  const videoSel = document.getElementById('videoModelSelect');
  if (videoSel) videoSel.onchange = (e) => { appSettings.selectedVideoModel = e.target.value; safeStorageSet('sb_video_model', e.target.value); };

  document.querySelectorAll('.quick-cmd-btn').forEach(b => {
    b.onclick = () => {
      const inp = document.getElementById('chatInput');
      if (inp) { inp.value = b.dataset.quick; inp.focus(); }
    };
  });
  const chatInput = document.getElementById('chatInput');
  if (chatInput) {
    chatInput.oninput = () => { chatInput.style.height = 'auto'; chatInput.style.height = Math.min(72, chatInput.scrollHeight) + 'px'; };
    chatInput.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        if (currentProject && !isProjectChatBusy(currentProject.id)) handleSendChat();
      }
    };
  }
  const sendChatBtn = document.getElementById('sendChatBtn');
  if (sendChatBtn) sendChatBtn.onclick = handleSendChat;

  const zoomOutBtn = document.getElementById('zoomOutBtn');
  if (zoomOutBtn) zoomOutBtn.onclick = () => { canvasZoom = Math.max(0.5, Number((canvasZoom - 0.1).toFixed(2))); applyZoomUI(); };
  const zoomInBtn = document.getElementById('zoomInBtn');
  if (zoomInBtn) zoomInBtn.onclick = () => { canvasZoom = Math.min(1.5, Number((canvasZoom + 0.1).toFixed(2))); applyZoomUI(); };
  const fitCanvasBtn = document.getElementById('fitCanvasBtn');
  if (fitCanvasBtn) fitCanvasBtn.onclick = () => {
    const vp = document.getElementById('canvasViewport');
    const availW = Math.max(220, (vp?.clientWidth || 500) - 24);
    const availH = Math.max(180, (vp?.clientHeight || 420) - 48);
    const count = Math.max(1, (currentProject?.sceneCards || []).length);
    let best = 0.5;
    for (let z = 1.0; z >= 0.5; z -= 0.05) {
      const cols = Math.max(1, Math.floor((availW + CARD_GAP_PX * z) / ((CARD_WIDTH_PX + CARD_GAP_PX) * z)));
      const rows = Math.ceil(count / cols);
      if (Math.min(count, cols) * CARD_WIDTH_PX * z <= availW && rows * CARD_HEIGHT_EST_PX * z <= availH) { best = z; break; }
    }
    canvasZoom = Number(best.toFixed(2));
    applyZoomUI();
  };
  const addSceneBtn = document.getElementById('addSceneBtn');
  if (addSceneBtn) addSceneBtn.onclick = () => {
    if (!currentProject) return;
    currentProject.sceneCards.push({
      id: 'scene_' + Date.now() + '_' + Math.random().toString(36).slice(2, 5),
      title: `Сцена ${currentProject.sceneCards.length + 1}`,
      image: '',
      video: '',
      activeMedia: 'image',
      imagePrompt: '',
      videoPrompt: '',
      participantIds: null,
      status: ''
    });
    scheduleSaveProject(currentProject);
    renderActiveWorkspaceViewIfMatches(['scenes', 'all']);
  };
  const batchFramesInp = document.getElementById('batchFramesInput');
  if (batchFramesInp) batchFramesInp.onchange = async (e) => {
    if (!currentProject) return;
    const files = Array.from(e.target.files || []).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    if (!files.length) return;
    for (let i = 0; i < files.length; i++) {
      currentProject.sceneCards.push({
        id: 'scene_' + Date.now() + '_' + i,
        title: files[i].name.replace(/\.[^/.]+$/, ''),
        image: await compressImageFile(files[i], 1024, 0.85),
        video: '',
        activeMedia: 'image',
        imagePrompt: '',
        videoPrompt: '',
        participantIds: null,
        status: ''
      });
    }
    await saveProjectToDB(currentProject);
    switchWorkspaceView('scenes');
    e.target.value = '';
  };
  const downloadAllBtn = document.getElementById('downloadAllBtn');
  if (downloadAllBtn) downloadAllBtn.onclick = async () => {
    const entries = (currentProject?.sceneCards || []).map((sc, i) => {
      const hasVid = isSafeMediaUrl(sc.video), hasImg = isSafeMediaUrl(sc.image);
      if (!hasVid && !hasImg) return null;
      const isVid = (sc.activeMedia === 'video' && hasVid) || (!hasImg && hasVid);
      const url = isVid ? sc.video : sc.image;
      return { url, filename: `scene_${i + 1}.${detectMediaExtension(url, isVid)}` };
    }).filter(Boolean);
    if (!entries.length) return showToast('Нет готовых кадров или видео', true);
    for (const en of entries) await triggerFileDownload(en.url, en.filename);
  };
}

window.addEventListener('DOMContentLoaded', async () => {
  applyTheme(appSettings.theme);
  await initDatabase();
  if (useMemoryFallback) showToast('IndexedDB недоступен — проекты хранятся только до закрытия вкладки.', true, 6500);
  bindEvents();
  renderTopModelSelectors();
  await loadAndRenderProject(safeStorageGet('sb_active_project_id'));
  await refreshAnymodelCatalogAndBalance(true);
  if (cleanKey(appSettings.geminiKey)) refreshGoogleModelsCatalog(true);
});
