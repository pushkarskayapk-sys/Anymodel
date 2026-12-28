function showToast(message, isError = false, duration = 4500) {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'pointer-events-auto selectable-text px-3 py-2 rounded-xl border text-[11px] leading-snug shadow-xl transition-all duration-300 break-words';
  el.style.backgroundColor = 'var(--bg-panel)';
  el.style.borderColor = isError ? 'var(--accent-terra)' : 'var(--accent-primary)';
  el.style.color = 'var(--text-main)';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, duration);
}

function openCustomDialog({ title, desc = '', showInput = false, defaultValue = '', okText = 'Готово', altText = '', cancelText = 'Отмена' }) {
  return new Promise((resolve) => {
    const modal = document.getElementById('customDialogModal');
    const titleEl = document.getElementById('customDialogTitle');
    const descEl = document.getElementById('customDialogDesc');
    const inputEl = document.getElementById('customDialogInput');
    const cancelBtn = document.getElementById('customDialogCancelBtn');
    const altBtn = document.getElementById('customDialogAltBtn');
    const okBtn = document.getElementById('customDialogOkBtn');

    titleEl.textContent = title;
    descEl.textContent = desc;
    descEl.classList.toggle('hidden', !desc);
    inputEl.value = defaultValue;
    inputEl.classList.toggle('hidden', !showInput);
    if (showInput) setTimeout(() => { inputEl.focus(); inputEl.select(); }, 40);

    cancelBtn.textContent = cancelText;
    okBtn.textContent = okText;
    altBtn.textContent = altText;
    altBtn.classList.toggle('hidden', !altText);
    modal.classList.remove('hidden');
    modal.setAttribute('aria-hidden', 'false');

    const cleanup = (val) => {
      modal.classList.add('hidden');
      modal.setAttribute('aria-hidden', 'true');
      window.removeEventListener('keydown', onKeyDown);
      cancelBtn.onclick = altBtn.onclick = okBtn.onclick = null;
      resolve(val);
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); cleanup(null); }
      else if (e.key === 'Enter' && document.activeElement !== cancelBtn && document.activeElement !== altBtn) {
        e.preventDefault();
        cleanup(showInput ? inputEl.value.trim() : (altText ? 'ok' : true));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    cancelBtn.onclick = () => cleanup(null);
    altBtn.onclick = () => cleanup('alt');
    okBtn.onclick = () => cleanup(showInput ? inputEl.value.trim() : (altText ? 'ok' : true));
  });
}

function renderTopModelSelectors() {
  const chatSel = document.getElementById('chatModelSelect');
  const photoSel = document.getElementById('photoModelSelect');
  const videoSel = document.getElementById('videoModelSelect');
  const modeLabel = document.getElementById('directorModeLabel');
  if (!chatSel || !photoSel || !videoSel || !modeLabel) return;

  if (appSettings.directorProvider === 'google') {
    const gList = appSettings.googleModels.length ? appSettings.googleModels : GOOGLE_DIRECT_MODELS;
    if (!gList.some(m => m.id === appSettings.selectedGoogleModel)) appSettings.selectedGoogleModel = gList[0].id;
    modeLabel.textContent = `Режиссёр: Google (${appSettings.selectedGoogleModel})`;
    chatSel.innerHTML = gList.map(m =>
      `<option value="${escapeHtml(m.id)}">🧠 ${escapeHtml(m.name)} (${escapeHtml(m.priceLabel)}) · 👁️ видит фото</option>`
    ).join('');
    chatSel.value = appSettings.selectedGoogleModel;
  } else {
    const list = appSettings.chatModels;
    if (!list.length) {
      modeLabel.textContent = 'Режиссёр: AnyModel (загрузи каталог)';
      chatSel.innerHTML = `<option value="">🧠 Загрузи каталог AnyModel</option>`;
    } else {
      chatSel.innerHTML = list.map(m =>
        `<option value="${escapeHtml(m.id)}">🧠 ${escapeHtml(m.id)} (${escapeHtml(m.priceLabel)}) · ${m.supportsVision ? '👁️ видит фото' : '📝 только текст'}</option>`
      ).join('');
      if (list.some(m => m.id === appSettings.selectedChatModel)) chatSel.value = appSettings.selectedChatModel;
      const activeObj = list.find(m => m.id === chatSel.value) || list[0];
      modeLabel.textContent = `Режиссёр: ${activeObj.supportsVision ? '👁️' : '📝'} ${activeObj.name}`;
    }
  }

  photoSel.innerHTML = appSettings.imageModels.map(m =>
    `<option value="${escapeHtml(m.id)}">🖼️ ${escapeHtml(m.name)} (${escapeHtml(m.priceLabel)}) · ${m.supportsRef ? '📎 реф.' : '📝 текст'}</option>`
  ).join('');
  if (appSettings.imageModels.some(m => m.id === appSettings.selectedPhotoModel)) photoSel.value = appSettings.selectedPhotoModel;

  videoSel.innerHTML = appSettings.videoModels.map(m =>
    `<option value="${escapeHtml(m.id)}">🎬 ${escapeHtml(m.name)} (${escapeHtml(m.priceLabel)})</option>`
  ).join('');
  if (appSettings.videoModels.some(m => m.id === appSettings.selectedVideoModel)) videoSel.value = appSettings.selectedVideoModel;
}

function updateStoryDot() {
  const dot = document.getElementById('storyStatusDot');
  if (!dot) return;
  const has = Boolean(currentProject?.storyText?.trim());
  dot.classList.toggle('bg-emerald-500', has);
  dot.classList.toggle('bg-zinc-500', !has);
}

function isProjectChatBusy(projectId) { return Boolean(projectId && busyChatStateByProject.has(projectId)); }
function setProjectChatBusy(projectId, text) {
  if (!projectId) return;
  if (text) busyChatStateByProject.set(projectId, { text }); else busyChatStateByProject.delete(projectId);
  syncChatBusyUI();
}
function syncChatBusyUI() {
  const indicator = document.getElementById('chatThinkingIndicator');
  const thinkingText = document.getElementById('chatThinkingText');
  const sendBtn = document.getElementById('sendChatBtn');
  if (!indicator || !thinkingText || !sendBtn) return;
  const state = currentProject ? busyChatStateByProject.get(currentProject.id) : null;
  indicator.classList.toggle('hidden', !state);
  sendBtn.disabled = Boolean(state);
  if (state) thinkingText.textContent = state.text || 'Режиссёр работает...';
}

function renderProjectDropdownList() {
  const container = document.getElementById('projectListContainer');
  if (!container) return;
  container.innerHTML = [...projectsList].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0)).map(p => {
    const isCur = p.id === currentProject?.id;
    return `<button type="button" data-proj-id="${escapeHtml(p.id)}"
      class="select-project-item w-full text-left px-2 py-1.5 rounded-lg text-[11px] flex items-center justify-between transition"
      style="background-color: ${isCur ? 'var(--accent-primary)' : 'var(--bg-card)'}; color: ${isCur ? 'var(--accent-primary-text)' : 'var(--text-main)'};">
      <span class="truncate font-medium">${escapeHtml(p.name)}</span>
      <span class="text-[10px] opacity-75 shrink-0 ml-2">${(p.sceneCards || []).length} сц.</span>
    </button>`;
  }).join('');
  container.querySelectorAll('.select-project-item').forEach(btn => {
    btn.onclick = async () => {
      document.getElementById('projectDropdown')?.classList.add('hidden');
      await loadAndRenderProject(btn.dataset.projId);
    };
  });
}

function updateRefCardStatusUI(projectId, refId, text) {
  if (currentProject?.id !== projectId) return;
  document.querySelectorAll(`[data-ref-card-id="${CSS.escape(refId)}"]`).forEach(card => {
    const ov = card.querySelector('.status-overlay'), lb = card.querySelector('.status-text');
    if (ov && lb) { lb.textContent = text; ov.classList.toggle('hidden', !text); }
  });
}

function updateSceneCardStatusUI(projectId, sceneId, text) {
  if (currentProject?.id !== projectId) return;
  document.querySelectorAll(`[data-scene-card-id="${CSS.escape(sceneId)}"]`).forEach(card => {
    const ov = card.querySelector('.status-overlay'), lb = card.querySelector('.status-text');
    if (ov && lb) { lb.textContent = text; ov.classList.toggle('hidden', !text); }
  });
}

function renderChatAttachmentsPreview() {
  const box = document.getElementById('chatAttachmentsPreview');
  if (!box) return;
  box.classList.toggle('hidden', !chatAttachedImages.length);
  box.innerHTML = chatAttachedImages.map((u, i) =>
    `<div class="relative w-10 h-10 rounded-lg overflow-hidden border shrink-0" style="border-color: var(--border-soft);">
      <img src="${safeAttrUrl(u)}" class="w-full h-full object-cover" />
      <button type="button" data-rm="${i}" class="absolute top-0 right-0 w-4 h-4 bg-black/75 text-white text-[9px]">×</button>
    </div>`
  ).join('');
  box.querySelectorAll('[data-rm]').forEach(b => {
    b.onclick = () => { chatAttachedImages.splice(Number(b.dataset.rm), 1); renderChatAttachmentsPreview(); };
  });
}

function renderChat() {
  const c = document.getElementById('chatMessages');
  if (!c) return;
  c.innerHTML = (currentProject?.chatHistory || []).map(m =>
    `<div class="flex flex-col ${m.role === 'user' ? 'items-end' : 'items-start'}">
      <div class="max-w-[94%] px-2.5 py-1.5 rounded-xl border whitespace-pre-wrap break-words text-[11.5px]"
        style="background-color: ${m.role === 'user' ? 'var(--accent-primary)' : 'var(--bg-card)'}; border-color: var(--border-soft); color: ${m.role === 'user' ? 'var(--accent-primary-text)' : 'var(--text-main)'};">
        ${escapeHtml(m.text)}
      </div>
    </div>`
  ).join('');
  c.scrollTop = c.scrollHeight;
}

function renderInFrameStrip() {
  const c = document.getElementById('inFrameChips');
  if (!c) return;
  const pinned = (currentProject?.referenceCards || []).filter(r => r.pinned);
  const moods = pinned.filter(r => r.type === 'moodboard');
  const ents = pinned.filter(r => r.type === 'hero' || r.type === 'location');
  if (!moods.length && !ents.length) {
    c.innerHTML = `<span class="text-[10px] opacity-55 px-1 whitespace-nowrap">нажми «🔒 Закрепить» на референсах</span>`;
    return;
  }
  const styleBadge = moods.length
    ? `<span class="h-[20px] px-1.5 rounded-md text-[10px] font-medium border whitespace-nowrap flex items-center" style="background-color: var(--bg-chip); border-color: var(--border-soft);">🎨 Стиль (${moods.length})</span>`
    : '';
  c.innerHTML = styleBadge + ents.map(e => {
    const on = currentProject.activeRefIds.includes(e.id);
    return `<button type="button" data-toggle-ref="${escapeHtml(e.id)}"
      class="toggle-inframe-chip h-[20px] px-1.5 rounded-md text-[10px] font-medium border whitespace-nowrap"
      style="background-color:${on ? 'var(--accent-primary)' : 'var(--bg-card)'};border-color:${on ? 'var(--accent-primary)' : 'var(--border-soft)'};color:${on ? 'var(--accent-primary-text)' : 'var(--text-muted)'};">
      ${e.type === 'hero' ? '🦊' : '🌲'} ${escapeHtml(e.name)}
    </button>`;
  }).join('');
  c.querySelectorAll('.toggle-inframe-chip').forEach(b => {
    b.onclick = () => {
      const i = currentProject.activeRefIds.indexOf(b.dataset.toggleRef);
      if (i === -1) currentProject.activeRefIds.push(b.dataset.toggleRef);
      else currentProject.activeRefIds.splice(i, 1);
      renderInFrameStrip();
      scheduleSaveProject(currentProject);
    };
  });
}

function openLightbox(url, isVideo = false) {
  if (!isSafeMediaUrl(url)) return;
  const modal = document.getElementById('lightboxModal'), content = document.getElementById('lightboxContent');
  if (!modal || !content) return;
  content.innerHTML = '';
  const el = document.createElement(isVideo ? 'video' : 'img');
  el.src = url;
  el.className = 'max-h-[86dvh] max-w-full rounded-xl ' + (isVideo ? '' : 'object-contain');
  if (isVideo) { el.controls = el.autoplay = el.loop = el.playsInline = true; }
  content.appendChild(el);
  modal.classList.remove('hidden');
}

function closeLightbox() {
  const content = document.getElementById('lightboxContent');
  if (content) {
    content.querySelectorAll('video').forEach(v => { try { v.pause(); v.removeAttribute('src'); v.load(); } catch {} });
    content.innerHTML = '';
  }
  document.getElementById('lightboxModal')?.classList.add('hidden');
}

function buildReferenceCardsHtml(refs) {
  if (!refs.length) {
    return `<div class="p-4 rounded-2xl border text-center max-w-[260px] mx-auto mt-4" style="background-color:var(--bg-panel);border-color:var(--border-soft);">Доска референсов пуста</div>`;
  }
  const metaMap = { moodboard: 'var(--badge-moodboard)', hero: 'var(--badge-hero)', location: 'var(--badge-location)' };
  return refs.map(ref => {
    const safeImg = safeAttrUrl(ref.image), isOpen = openRefDetailsIds.has(ref.id);
    return `<div data-ref-card-id="${escapeHtml(ref.id)}" class="w-[235px] rounded-[10px] border overflow-hidden flex flex-col shrink-0" style="background-color:var(--bg-card);border-color:var(--border-soft);">
      <div class="h-[26px] flex items-center justify-between gap-1 px-1.5 border-b" style="border-color:var(--border-soft);">
        <select data-ref-type="${escapeHtml(ref.id)}" class="bg-transparent text-[10px] font-semibold outline-none shrink-0" style="color:${metaMap[ref.type] || 'var(--text-main)'};">
          <option value="moodboard" ${ref.type === 'moodboard' ? 'selected' : ''}>🎨 Мудборд</option>
          <option value="hero" ${ref.type === 'hero' ? 'selected' : ''}>🦊 Герой</option>
          <option value="location" ${ref.type === 'location' ? 'selected' : ''}>🌲 Локация</option>
        </select>
        <input type="text" value="${escapeHtml(ref.name)}" data-ref-name="${escapeHtml(ref.id)}" class="min-w-0 flex-1 bg-transparent text-[10.5px] font-medium outline-none truncate px-1" />
        <button type="button" data-del-ref="${escapeHtml(ref.id)}" class="w-5 h-5 text-xs opacity-60 hover:opacity-100">×</button>
      </div>
      <div class="p-1.5 pb-1">
        <div class="relative aspect-video w-full rounded-[6px] flex items-center justify-center overflow-hidden" style="background-color:var(--bg-input);">
          ${safeImg ? `<img src="${safeImg}" data-zoom-ref="${escapeHtml(ref.id)}" class="w-full h-full object-cover cursor-zoom-in" />` : `<span class="text-[10px] opacity-55">Нет картинки</span>`}
          <div class="status-overlay ${ref.status ? '' : 'hidden'} absolute inset-0 bg-black/70 flex flex-col items-center justify-center text-white text-[10px]">
            <div class="w-4 h-4 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin mb-1"></div>
            <div class="status-text">${escapeHtml(ref.status)}</div>
          </div>
        </div>
      </div>
      <div class="px-1.5 pb-1.5 flex items-center gap-1">
        <button type="button" data-gen-ref="${escapeHtml(ref.id)}" title="Сгенерировать по промпту" class="h-[24px] px-1.5 rounded-[6px] border text-[10px] font-semibold" style="background-color:var(--bg-input);border-color:var(--border-soft);">✨</button>
        <label title="Загрузить картинку" class="h-[24px] px-1.5 rounded-[6px] border text-[10px] flex items-center cursor-pointer" style="background-color:var(--bg-input);border-color:var(--border-soft);">
          📁<input type="file" accept="image/*" data-upload-ref="${escapeHtml(ref.id)}" class="hidden" />
        </label>
        <button type="button" data-vision-ref="${escapeHtml(ref.id)}" title="Описать через ИИ" class="h-[24px] px-1.5 rounded-[6px] border text-[10px]" style="background-color:var(--bg-input);border-color:var(--border-soft);">👁️</button>
        <button type="button" data-pin-ref="${escapeHtml(ref.id)}" class="flex-1 h-[24px] px-1.5 rounded-[6px] border text-[10px] font-semibold truncate"
          style="background-color:${ref.pinned ? 'var(--accent-primary)' : 'var(--bg-input)'};border-color:${ref.pinned ? 'var(--accent-primary)' : 'var(--border-soft)'};color:${ref.pinned ? 'var(--accent-primary-text)' : 'var(--text-main)'};">
          ${ref.pinned ? '🔒 Закреплён' : 'Закрепить'}
        </button>
      </div>
      <details data-ref-details="${escapeHtml(ref.id)}" ${isOpen ? 'open' : ''} class="border-t text-[10px]" style="border-color:var(--border-soft);background-color:var(--bg-input);">
        <summary class="h-[21px] px-2 flex items-center gap-1 cursor-pointer"><span class="chevron-icon">▶</span><span>Описание и промпт</span></summary>
        <div class="p-2 pt-1 space-y-1.5">
          <textarea rows="2" data-ref-desc="${escapeHtml(ref.id)}" placeholder="Описание" class="w-full p-1.5 rounded border text-[10px] outline-none" style="background-color:var(--bg-card);border-color:var(--border-soft);">${escapeHtml(ref.description)}</textarea>
          <textarea rows="2" data-ref-prompt="${escapeHtml(ref.id)}" placeholder="Промпт (EN)" class="w-full p-1.5 rounded border text-[10px] outline-none" style="background-color:var(--bg-card);border-color:var(--border-soft);">${escapeHtml(ref.prompt)}</textarea>
        </div>
      </details>
    </div>`;
  }).join('');
}

function bindReferenceCardEvents(containerEl) {
  containerEl.querySelectorAll('[data-ref-details]').forEach(d => {
    d.ontoggle = () => d.open ? openRefDetailsIds.add(d.dataset.refDetails) : openRefDetailsIds.delete(d.dataset.refDetails);
  });
  containerEl.querySelectorAll('[data-ref-type]').forEach(sel => {
    sel.onchange = () => {
      const r = currentProject.referenceCards.find(x => x.id === sel.dataset.refType);
      if (!r) return;
      r.type = sel.value;
      if (r.type === 'moodboard') currentProject.activeRefIds = currentProject.activeRefIds.filter(id => id !== r.id);
      else if (r.pinned && !currentProject.activeRefIds.includes(r.id)) currentProject.activeRefIds.push(r.id);
      scheduleSaveProject(currentProject);
      renderInFrameStrip();
      updateSingleRefCardDOM(r.id);
    };
  });
  containerEl.querySelectorAll('[data-ref-name]').forEach(inp => {
    inp.oninput = () => {
      const r = currentProject.referenceCards.find(x => x.id === inp.dataset.refName);
      if (r) { r.name = inp.value; renderInFrameStrip(); scheduleSaveProject(currentProject); }
    };
  });
  containerEl.querySelectorAll('[data-del-ref]').forEach(b => {
    b.onclick = async () => {
      const id = b.dataset.delRef;
      if (!await openCustomDialog({ title: 'Удалить референс?', okText: 'Удалить' })) return;
      currentProject.referenceCards = currentProject.referenceCards.filter(x => x.id !== id);
      currentProject.activeRefIds = currentProject.activeRefIds.filter(x => x !== id);
      openRefDetailsIds.delete(id);
      await saveProjectToDB(currentProject);
      renderInFrameStrip();
      renderActiveWorkspaceView();
    };
  });
  containerEl.querySelectorAll('[data-gen-ref]').forEach(b => { b.onclick = () => generateReferenceCardImage(b.dataset.genRef, currentProject); });
  containerEl.querySelectorAll('[data-upload-ref]').forEach(inp => {
    inp.onchange = async (e) => {
      const f = e.target.files?.[0];
      const r = currentProject?.referenceCards.find(x => x.id === inp.dataset.uploadRef);
      if (f && r) {
        r.image = await compressImageFile(f, 800, 0.82);
        await saveProjectToDB(currentProject);
        updateSingleRefCardDOM(r.id);
      }
      e.target.value = '';
    };
  });
  containerEl.querySelectorAll('[data-vision-ref]').forEach(b => { b.onclick = () => describeReferenceWithVision(b.dataset.visionRef, currentProject); });
  containerEl.querySelectorAll('[data-pin-ref]').forEach(b => {
    b.onclick = () => {
      const r = currentProject.referenceCards.find(x => x.id === b.dataset.pinRef);
      if (!r) return;
      r.pinned = !r.pinned;
      if (r.pinned && r.type !== 'moodboard' && !currentProject.activeRefIds.includes(r.id)) currentProject.activeRefIds.push(r.id);
      else if (!r.pinned) currentProject.activeRefIds = currentProject.activeRefIds.filter(id => id !== r.id);
      scheduleSaveProject(currentProject);
      renderInFrameStrip();
      updateSingleRefCardDOM(r.id);
    };
  });
  containerEl.querySelectorAll('[data-ref-desc]').forEach(ta => {
    ta.oninput = () => {
      const r = currentProject.referenceCards.find(x => x.id === ta.dataset.refDesc);
      if (r) { r.description = ta.value; scheduleSaveProject(currentProject); }
    };
  });
  containerEl.querySelectorAll('[data-ref-prompt]').forEach(ta => {
    ta.oninput = () => {
      const r = currentProject.referenceCards.find(x => x.id === ta.dataset.refPrompt);
      if (r) { r.prompt = ta.value; scheduleSaveProject(currentProject); }
    };
  });
  containerEl.querySelectorAll('[data-zoom-ref]').forEach(img => {
    img.onclick = () => {
      const r = currentProject.referenceCards.find(x => x.id === img.dataset.zoomRef);
      if (r?.image) openLightbox(r.image, false);
    };
  });
}

function renderOutlineView() {
  const c = document.getElementById('outlineListContainer');
  if (!c) return;
  const drafts = currentProject?.sceneDrafts || [];
  if (!drafts.length) {
    c.innerHTML = `<div class="p-4 rounded-2xl border text-center" style="background-color:var(--bg-panel);border-color:var(--border-soft);">План сцен пуст</div>`;
    return;
  }
  c.innerHTML = drafts.map((d, i) =>
    `<div class="p-2.5 rounded-xl border space-y-2" style="background-color:var(--bg-card);border-color:var(--border-soft);">
      <div class="flex items-center justify-between">
        <span class="text-[11px] font-bold px-2 py-0.5 rounded-md" style="background-color:var(--accent-gold-bg);color:var(--accent-gold-text);">Сцена ${i + 1}</span>
        <button type="button" data-del-draft="${escapeHtml(d.id)}" class="text-xs opacity-65 hover:opacity-100">×</button>
      </div>
      <textarea rows="2" data-draft-action="${escapeHtml(d.id)}" placeholder="Что происходит в сцене..." class="w-full p-2 rounded-lg border text-[11.5px] outline-none" style="background-color:var(--bg-input);border-color:var(--border-soft);">${escapeHtml(d.action)}</textarea>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        <textarea rows="2" data-draft-img="${escapeHtml(d.id)}" placeholder="Кадр (EN)" class="w-full p-1.5 rounded-lg border text-[10.5px] outline-none" style="background-color:var(--bg-input);border-color:var(--border-soft);">${escapeHtml(d.imagePrompt)}</textarea>
        <textarea rows="2" data-draft-vid="${escapeHtml(d.id)}" placeholder="Движение (EN)" class="w-full p-1.5 rounded-lg border text-[10.5px] outline-none" style="background-color:var(--bg-input);border-color:var(--border-soft);">${escapeHtml(d.videoPrompt)}</textarea>
      </div>
    </div>`
  ).join('');
  c.querySelectorAll('[data-draft-action]').forEach(ta => {
    ta.oninput = () => { const d = currentProject.sceneDrafts.find(x => x.id === ta.dataset.draftAction); if (d) { d.action = ta.value; scheduleSaveProject(currentProject); } };
  });
  c.querySelectorAll('[data-draft-img]').forEach(ta => {
    ta.oninput = () => { const d = currentProject.sceneDrafts.find(x => x.id === ta.dataset.draftImg); if (d) { d.imagePrompt = ta.value; scheduleSaveProject(currentProject); } };
  });
  c.querySelectorAll('[data-draft-vid]').forEach(ta => {
    ta.oninput = () => { const d = currentProject.sceneDrafts.find(x => x.id === ta.dataset.draftVid); if (d) { d.videoPrompt = ta.value; scheduleSaveProject(currentProject); } };
  });
  c.querySelectorAll('[data-del-draft]').forEach(b => {
    b.onclick = () => {
      currentProject.sceneDrafts = currentProject.sceneDrafts.filter(x => x.id !== b.dataset.delDraft);
      scheduleSaveProject(currentProject);
      renderActiveWorkspaceViewIfMatches(['outline']);
    };
  });
}

function buildSceneCardsHtml(scenes) {
  if (!scenes.length) {
    return `<div class="p-4 rounded-2xl border text-center max-w-[250px] mx-auto mt-4" style="background-color:var(--bg-panel);border-color:var(--border-soft);">Карточек сцен пока нет</div>`;
  }
  return scenes.map((sc, idx) => {
    const safeVideo = safeAttrUrl(sc.video), safeImage = safeAttrUrl(sc.image);
    const showVideo = Boolean(safeVideo && sc.activeMedia === 'video');
    const hasBoth = Boolean(safeImage && safeVideo);
    const dlUrl = showVideo ? safeVideo : safeImage;
    const ext = dlUrl ? detectMediaExtension(showVideo ? sc.video : sc.image, showVideo) : '';
    const isOpen = openSceneDetailsIds.has(sc.id);
    const mediaHtml = showVideo
      ? `<video src="${safeVideo}" muted loop playsinline autoplay class="w-full h-full object-cover"></video>`
      : (safeImage
          ? `<img src="${safeImage}" data-zoom-scene-img="${escapeHtml(sc.id)}" class="w-full h-full object-cover cursor-zoom-in" />`
          : `<span class="text-[10px] opacity-55">Пустой кадр</span>`);

    return `<div data-scene-card-id="${escapeHtml(sc.id)}" class="w-[235px] rounded-[10px] border overflow-hidden flex flex-col shrink-0" style="background-color:var(--bg-card);border-color:var(--border-soft);">
      <div class="h-[26px] flex items-center justify-between gap-1 px-2 border-b" style="border-color:var(--border-soft);">
        <span data-scene-badge class="text-[10px] font-bold px-1.5 py-0.5 rounded shrink-0" style="background-color:var(--accent-primary);color:var(--accent-primary-text);">Сцена ${idx + 1}</span>
        <input type="text" value="${escapeHtml(sc.title)}" data-scene-title="${escapeHtml(sc.id)}" class="min-w-0 flex-1 bg-transparent text-[10.5px] font-medium outline-none truncate px-1" />
        <button type="button" data-delete-scene="${escapeHtml(sc.id)}" class="w-5 h-5 text-xs opacity-60 hover:opacity-100">×</button>
      </div>
      <div class="p-1.5 pb-1">
        <div class="relative aspect-video w-full rounded-[6px] flex items-center justify-center overflow-hidden" style="background-color:var(--bg-input);">
          ${mediaHtml}
          ${hasBoth ? `<div class="absolute top-1 left-1 flex gap-0.5 bg-black/65 p-0.5 rounded z-10">
            <button type="button" data-media-mode="${escapeHtml(sc.id)}:image" class="px-1 py-0.5 rounded text-[9px] ${!showVideo ? 'bg-emerald-600 text-white' : 'text-white/75'}">🖼️</button>
            <button type="button" data-media-mode="${escapeHtml(sc.id)}:video" class="px-1 py-0.5 rounded text-[9px] ${showVideo ? 'bg-emerald-600 text-white' : 'text-white/75'}">🎬 Видео</button>
          </div>` : ''}
          ${dlUrl ? `<div class="absolute top-1 right-1 flex gap-0.5 z-10">
            <button type="button" data-zoom-scene="${escapeHtml(sc.id)}" class="w-5 h-5 rounded bg-black/60 text-white text-[9.5px]">🔍</button>
            <button type="button" data-dl-scene="${escapeHtml(sc.id)}" data-dl-idx="${idx + 1}" title="Скачать .${escapeHtml(ext)}" class="w-5 h-5 rounded bg-black/60 text-white text-[9.5px]">⬇️</button>
          </div>` : ''}
          <div class="status-overlay ${sc.status ? '' : 'hidden'} absolute inset-0 bg-black/70 flex flex-col items-center justify-center text-white text-[10px]">
            <div class="w-4 h-4 border-2 border-emerald-400 border-t-transparent rounded-full animate-spin mb-1"></div>
            <div class="status-text">${escapeHtml(sc.status)}</div>
          </div>
        </div>
      </div>
      <div class="px-1.5 pb-1.5 flex items-center gap-1">
        <button type="button" data-gen-img="${escapeHtml(sc.id)}" title="Сгенерировать кадр" class="h-[24px] px-1.5 rounded-[6px] border text-[10px] font-semibold" style="background-color:var(--bg-input);border-color:var(--border-soft);">✨</button>
        <label title="Загрузить кадр" class="h-[24px] px-1.5 rounded-[6px] border text-[10px] flex items-center cursor-pointer" style="background-color:var(--bg-input);border-color:var(--border-soft);">
          📁<input type="file" accept="image/*" data-upload-scene="${escapeHtml(sc.id)}" class="hidden" />
        </label>
        <button type="button" data-gen-vid="${escapeHtml(sc.id)}" title="Оживить в видео" class="flex-1 h-[24px] px-1.5 rounded-[6px] border text-[10px] font-semibold" style="background-color:var(--bg-input);border-color:var(--border-soft);">🎬 Оживить</button>
        <button type="button" data-continue-scene="${escapeHtml(sc.id)}" title="Продолжить со стоп-кадра" class="w-[25px] h-[24px] rounded-[6px] border text-[10px]" style="background-color:var(--bg-input);border-color:var(--border-soft);">⏭</button>
      </div>
      <details data-scene-details="${escapeHtml(sc.id)}" ${isOpen ? 'open' : ''} class="border-t text-[10px]" style="border-color:var(--border-soft);background-color:var(--bg-input);">
        <summary class="h-[21px] px-2 flex items-center gap-1 cursor-pointer"><span class="chevron-icon">▶</span><span>Промпты</span></summary>
        <div class="p-2 pt-1 space-y-1.5">
          <textarea rows="2" data-img-prompt="${escapeHtml(sc.id)}" placeholder="Кадр (EN)" class="w-full p-1.5 rounded border text-[10px] outline-none" style="background-color:var(--bg-card);border-color:var(--border-soft);">${escapeHtml(sc.imagePrompt)}</textarea>
          <textarea rows="2" data-vid-prompt="${escapeHtml(sc.id)}" placeholder="Движение (EN). Для Seedance укажи @image1 и @audio1" class="w-full p-1.5 rounded border text-[10px] outline-none" style="background-color:var(--bg-card);border-color:var(--border-soft);">${escapeHtml(sc.videoPrompt)}</textarea>
          <div class="pt-1 border-t space-y-1" style="border-color:var(--border-soft);">
            <div class="flex items-center gap-1">
              <label class="flex-1 h-[22px] px-1.5 rounded border text-[9.5px] flex items-center justify-center gap-1 cursor-pointer truncate" style="background-color:var(--bg-card);border-color:var(--border-soft);" title="Загрузить MP3/WAV/M4A для липсинка в Seedance">
                <span>${sc.audio ? '🎵 ' + escapeHtml(sc.audioName || 'Аудио готово') : '🎤 Аудио для Seedance (@audio1)'}</span>
                <input type="file" accept="audio/*,.mp3,.wav,.m4a" data-upload-scene-audio="${escapeHtml(sc.id)}" class="hidden" />
              </label>
              ${sc.audio ? `<button type="button" data-clear-scene-audio="${escapeHtml(sc.id)}" title="Убрать аудио" class="w-[22px] h-[22px] rounded border text-[10px] opacity-75 hover:opacity-100" style="background-color:var(--bg-card);border-color:var(--border-soft);">×</button>` : ''}
            </div>
            ${sc.audio ? `<audio src="${sc.audio}" controls class="w-full h-[26px]"></audio>` : ''}
          </div>
        </div>
      </details>
    </div>`;
  }).join('');
}

function bindSceneCardEvents(containerEl) {
  containerEl.querySelectorAll('[data-scene-details]').forEach(d => {
    d.ontoggle = () => d.open ? openSceneDetailsIds.add(d.dataset.sceneDetails) : openSceneDetailsIds.delete(d.dataset.sceneDetails);
  });
  containerEl.querySelectorAll('[data-scene-title]').forEach(inp => {
    inp.oninput = () => { const s = currentProject.sceneCards.find(x => x.id === inp.dataset.sceneTitle); if (s) { s.title = inp.value; scheduleSaveProject(currentProject); } };
  });
  containerEl.querySelectorAll('[data-delete-scene]').forEach(b => {
    b.onclick = async () => {
      const id = b.dataset.deleteScene;
      if (!await openCustomDialog({ title: 'Удалить сцену?', okText: 'Удалить' })) return;
      currentProject.sceneCards = currentProject.sceneCards.filter(x => x.id !== id);
      openSceneDetailsIds.delete(id);
      await saveProjectToDB(currentProject);
      renderActiveWorkspaceView();
    };
  });
  containerEl.querySelectorAll('[data-upload-scene]').forEach(inp => {
    inp.onchange = async (e) => {
      const f = e.target.files?.[0];
      const s = currentProject?.sceneCards.find(x => x.id === inp.dataset.uploadScene);
      if (f && s) {
        s.image = await compressImageFile(f, 1024, 0.85);
        s.activeMedia = 'image';
        await saveProjectToDB(currentProject);
        updateSingleSceneCardDOM(s.id);
      }
      e.target.value = '';
    };
  });
  containerEl.querySelectorAll('[data-gen-img]').forEach(b => { b.onclick = () => generateSceneCardImage(b.dataset.genImg, currentProject); });
  containerEl.querySelectorAll('[data-gen-vid]').forEach(b => { b.onclick = () => animateSceneCardVideo(b.dataset.genVid, currentProject); });
  containerEl.querySelectorAll('[data-continue-scene]').forEach(b => { b.onclick = () => continueSceneFromLastFrame(b.dataset.continueScene, currentProject); });
  containerEl.querySelectorAll('[data-media-mode]').forEach(b => {
    b.onclick = () => {
      const [id, mode] = b.dataset.mediaMode.split(':');
      const s = currentProject.sceneCards.find(x => x.id === id);
      if (s) { s.activeMedia = mode; scheduleSaveProject(currentProject); updateSingleSceneCardDOM(s.id); }
    };
  });
  containerEl.querySelectorAll('[data-zoom-scene]').forEach(b => {
    b.onclick = () => {
      const s = currentProject.sceneCards.find(x => x.id === b.dataset.zoomScene);
      if (s?.video && s.activeMedia === 'video') openLightbox(s.video, true);
      else if (s?.image) openLightbox(s.image, false);
    };
  });
  containerEl.querySelectorAll('[data-dl-scene]').forEach(b => {
    b.onclick = () => {
      const s = currentProject.sceneCards.find(x => x.id === b.dataset.dlScene);
      if (!s) return;
      const isVid = Boolean(s.video && s.activeMedia === 'video');
      const u = isVid ? s.video : s.image;
      triggerFileDownload(u, `scene_${b.dataset.dlIdx}.${detectMediaExtension(u, isVid)}`);
    };
  });
  containerEl.querySelectorAll('[data-zoom-scene-img]').forEach(img => {
    img.onclick = () => {
      const s = currentProject.sceneCards.find(x => x.id === img.dataset.zoomSceneImg);
      if (s?.image) openLightbox(s.image, false);
    };
  });
  containerEl.querySelectorAll('[data-img-prompt]').forEach(ta => {
    ta.oninput = () => { const s = currentProject.sceneCards.find(x => x.id === ta.dataset.imgPrompt); if (s) { s.imagePrompt = ta.value; scheduleSaveProject(currentProject); } };
  });
  containerEl.querySelectorAll('[data-vid-prompt]').forEach(ta => {
    ta.oninput = () => { const s = currentProject.sceneCards.find(x => x.id === ta.dataset.vidPrompt); if (s) { s.videoPrompt = ta.value; scheduleSaveProject(currentProject); } };
  });
  containerEl.querySelectorAll('[data-upload-scene-audio]').forEach(inp => {
    inp.onchange = async (e) => {
      const f = e.target.files?.[0];
      const s = currentProject?.sceneCards.find(x => x.id === inp.dataset.uploadSceneAudio);
      if (f && s) {
        if (f.size > 15 * 1024 * 1024) {
          showToast('Аудио слишком большое (лучше до 15 МБ)', true, 5000);
          e.target.value = '';
          return;
        }
        const reader = new FileReader();
        reader.onload = async () => {
          s.audio = String(reader.result || '');
          s.audioName = f.name;
          await saveProjectToDB(currentProject);
          openSceneDetailsIds.add(s.id);
          updateSingleSceneCardDOM(s.id);
          showToast(`Аудио «${f.name}» прикреплено к сцене (@audio1)`);
        };
        reader.readAsDataURL(f);
      }
      e.target.value = '';
    };
  });
  containerEl.querySelectorAll('[data-clear-scene-audio]').forEach(b => {
    b.onclick = async () => {
      const s = currentProject?.sceneCards.find(x => x.id === b.dataset.clearSceneAudio);
      if (!s) return;
      s.audio = '';
      s.audioName = '';
      await saveProjectToDB(currentProject);
      updateSingleSceneCardDOM(s.id);
    };
  });
}

function updateSingleRefCardDOM(refId) {
  updateWorkspaceCounters();
  if (!currentProject || !['references', 'all'].includes(activeWorkspaceView)) return;
  const ref = currentProject.referenceCards.find(r => r.id === refId);
  if (!ref) return;
  const oldEl = document.getElementById(activeWorkspaceView === 'all' ? 'allReferencesMirror' : 'referencesGrid')?.querySelector(`[data-ref-card-id="${CSS.escape(refId)}"]`);
  if (!oldEl) return renderActiveWorkspaceView();
  const t = document.createElement('div');
  t.innerHTML = buildReferenceCardsHtml([ref]);
  const n = t.firstElementChild;
  if (n) { oldEl.replaceWith(n); bindReferenceCardEvents(n); }
}

function updateSingleSceneCardDOM(sceneId) {
  updateWorkspaceCounters();
  if (!currentProject || !['scenes', 'all'].includes(activeWorkspaceView)) return;
  const idx = currentProject.sceneCards.findIndex(s => s.id === sceneId);
  if (idx === -1) return;
  const sc = currentProject.sceneCards[idx];
  const oldEl = document.getElementById(activeWorkspaceView === 'all' ? 'allScenesMirror' : 'scenesGrid')?.querySelector(`[data-scene-card-id="${CSS.escape(sceneId)}"]`);
  if (!oldEl) return renderActiveWorkspaceView();
  const t = document.createElement('div');
  t.innerHTML = buildSceneCardsHtml([sc]);
  const n = t.firstElementChild;
  if (n) {
    const badge = n.querySelector('[data-scene-badge]');
    if (badge) badge.textContent = `Сцена ${idx + 1}`;
    const dl = n.querySelector('[data-dl-scene]');
    if (dl) dl.dataset.dlIdx = String(idx + 1);
    oldEl.replaceWith(n);
    bindSceneCardEvents(n);
  }
}

function renderActiveWorkspaceViewIfMatches(allowed) {
  updateWorkspaceCounters();
  if (allowed.includes(activeWorkspaceView)) renderActiveWorkspaceView();
}

function updateWorkspaceCounters() {
  const r = document.getElementById('countRefsBadge');
  const o = document.getElementById('countOutlineBadge');
  const s = document.getElementById('countScenesBadge');
  if (r) r.textContent = (currentProject?.referenceCards || []).length;
  if (o) o.textContent = (currentProject?.sceneDrafts || []).length;
  if (s) s.textContent = (currentProject?.sceneCards || []).length;
}

function applyZoomUI() {
  const label = document.getElementById('zoomLabel');
  const sg = document.getElementById('scenesGrid');
  const am = document.getElementById('allScenesMirror');
  if (label) label.textContent = `${Math.round(canvasZoom * 100)}%`;
  if (sg) sg.style.zoom = String(canvasZoom);
  if (am) am.style.zoom = String(canvasZoom);
}

function renderActiveWorkspaceView() {
  if (!currentProject) return;
  updateWorkspaceCounters();
  ['referencesGrid', 'outlineListContainer', 'scenesGrid', 'allReferencesMirror', 'allScenesMirror'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = '';
  });
  if (activeWorkspaceView === 'references') {
    const g = document.getElementById('referencesGrid');
    if (g) { g.innerHTML = buildReferenceCardsHtml(currentProject.referenceCards); bindReferenceCardEvents(g); }
  } else if (activeWorkspaceView === 'outline') {
    renderOutlineView();
  } else if (activeWorkspaceView === 'scenes') {
    const g = document.getElementById('scenesGrid');
    if (g) { g.innerHTML = buildSceneCardsHtml(currentProject.sceneCards); bindSceneCardEvents(g); }
  } else if (activeWorkspaceView === 'all') {
    const r = document.getElementById('allReferencesMirror'), s = document.getElementById('allScenesMirror');
    if (r) { r.innerHTML = buildReferenceCardsHtml(currentProject.referenceCards); bindReferenceCardEvents(r); }
    if (s) { s.innerHTML = buildSceneCardsHtml(currentProject.sceneCards); bindSceneCardEvents(s); }
  }
  applyZoomUI();
}

function switchWorkspaceView(viewName) {
  activeWorkspaceView = viewName;
  document.querySelectorAll('.workspace-tab-btn').forEach(btn => {
    const on = btn.dataset.view === viewName;
    btn.style.backgroundColor = on ? 'var(--accent-primary)' : 'var(--bg-card)';
    btn.style.borderColor = on ? 'var(--accent-primary)' : 'var(--border-soft)';
    btn.style.color = on ? 'var(--accent-primary-text)' : 'var(--text-main)';
  });
  ['references', 'outline', 'scenes', 'all'].forEach(v =>
    document.getElementById(`viewPanel-${v}`)?.classList.toggle('hidden', v !== viewName)
  );
  document.getElementById('scenesBottomDock')?.classList.toggle('hidden', viewName !== 'scenes' && viewName !== 'all');
  renderActiveWorkspaceView();
}

function applyTheme(theme) {
  document.documentElement.classList.toggle('dark', theme === 'dark');
  const btn = document.getElementById('themeToggleBtn');
  if (btn) btn.textContent = theme === 'dark' ? '🌙' : '☀️';
  safeStorageSet('sb_theme', theme);
}
