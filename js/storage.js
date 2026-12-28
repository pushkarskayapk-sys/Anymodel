function initDatabase() {
  return new Promise((resolve) => {
    if (!window.indexedDB) { useMemoryFallback = true; return resolve(null); }
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        if (!e.target.result.objectStoreNames.contains(STORE_PROJECTS)) {
          e.target.result.createObjectStore(STORE_PROJECTS, { keyPath: 'id' });
        }
      };
      req.onsuccess = (e) => { db = e.target.result; resolve(db); };
      req.onerror = () => { useMemoryFallback = true; resolve(null); };
    } catch {
      useMemoryFallback = true;
      resolve(null);
    }
  });
}

function getAllProjectsFromDB() {
  return new Promise((resolve) => {
    if (useMemoryFallback || !db) return resolve(Array.from(memoryProjectsStore.values()));
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readonly');
      const req = tx.objectStore(STORE_PROJECTS).getAll();
      req.onsuccess = () => resolve((req.result || []).filter(p => !deletedProjectIds.has(p.id)));
      req.onerror = () => resolve(Array.from(memoryProjectsStore.values()));
    } catch {
      resolve(Array.from(memoryProjectsStore.values()));
    }
  });
}

function syncProjectInList(project) {
  if (!project?.id || deletedProjectIds.has(project.id)) return;
  const idx = projectsList.findIndex(p => p.id === project.id);
  if (idx === -1) projectsList.push(project); else projectsList[idx] = project;
}

function notifyStorageError(err) {
  const now = Date.now();
  if (now - lastQuotaToastAt < 8000) return;
  lastQuotaToastAt = now;
  const isQuota = err?.name === 'QuotaExceededError' || /quota/i.test(String(err?.message || ''));
  showToast(
    isQuota
      ? '⚠️ Хранилище переполнено — сохранено в памяти. Экспортируй проект в .json.'
      : `⚠️ Ошибка сохранения: ${err?.message || ''}`,
    true,
    7000
  );
}

function saveProjectToDB(project, { allowCreate = false } = {}) {
  return new Promise((resolve) => {
    if (!project?.id || deletedProjectIds.has(project.id)) return resolve(false);
    project.updatedAt = Date.now();
    memoryProjectsStore.set(project.id, project);
    syncProjectInList(project);
    if (useMemoryFallback || !db) return resolve(true);
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      const store = tx.objectStore(STORE_PROJECTS);
      const putNow = () => {
        if (deletedProjectIds.has(project.id)) return;
        const req = store.put(project);
        req.onerror = () => notifyStorageError(req.error);
      };
      if (allowCreate) putNow();
      else {
        const k = store.getKey(project.id);
        k.onsuccess = () => { if (k.result !== undefined) putNow(); };
        k.onerror = putNow;
      }
      tx.oncomplete = () => resolve(!deletedProjectIds.has(project.id));
      tx.onerror = tx.onabort = () => { notifyStorageError(tx.error); resolve(false); };
    } catch (err) {
      notifyStorageError(err);
      resolve(false);
    }
  });
}

function deleteProjectFromDB(projectId) {
  return new Promise((resolve) => {
    deletedProjectIds.add(projectId);
    memoryProjectsStore.delete(projectId);
    projectsList = projectsList.filter(p => p.id !== projectId);
    busyChatStateByProject.delete(projectId);
    if (saveTimersByProjectId.has(projectId)) {
      clearTimeout(saveTimersByProjectId.get(projectId).timer);
      saveTimersByProjectId.delete(projectId);
    }
    if (useMemoryFallback || !db) return resolve();
    try {
      const tx = db.transaction(STORE_PROJECTS, 'readwrite');
      tx.objectStore(STORE_PROJECTS).delete(projectId);
      tx.oncomplete = tx.onerror = resolve;
    } catch {
      resolve();
    }
  });
}

function normalizeProjectData(raw, fallbackName = 'Мой мультфильм') {
  const obj = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
  const referenceCards = Array.isArray(obj.referenceCards)
    ? obj.referenceCards.filter(r => r && typeof r === 'object').map((r, i) => ({
        id: String(r.id || ('ref_' + Date.now() + '_' + i)),
        type: ['moodboard', 'hero', 'location'].includes(r.type) ? r.type : 'moodboard',
        name: String(r.name || `Референс ${i + 1}`),
        image: isSafeMediaUrl(r.image) ? r.image : '',
        prompt: String(r.prompt || ''),
        description: String(r.description || ''),
        pinned: Boolean(r.pinned),
        status: ''
      }))
    : [];
  const validIds = new Set(referenceCards.map(r => r.id));

  return {
    id: String(obj.id || ('proj_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6))),
    name: String(obj.name || fallbackName).trim() || fallbackName,
    updatedAt: Number(obj.updatedAt) || Date.now(),
    storyText: String(obj.storyText || ''),
    styleNotes: String(obj.styleNotes || ''),
    referenceCards,
    activeRefIds: Array.isArray(obj.activeRefIds) ? obj.activeRefIds.filter(id => validIds.has(id)) : [],
    sceneDrafts: Array.isArray(obj.sceneDrafts)
      ? obj.sceneDrafts.filter(d => d && typeof d === 'object').map((d, i) => ({
          id: String(d.id || ('draft_' + Date.now() + '_' + i)),
          action: String(d.action || ''),
          participantIds: Array.isArray(d.participantIds) ? d.participantIds.filter(id => validIds.has(id)) : null,
          imagePrompt: String(d.imagePrompt || ''),
          videoPrompt: String(d.videoPrompt || '')
        }))
      : [],
    sceneCards: Array.isArray(obj.sceneCards)
      ? obj.sceneCards.filter(s => s && typeof s === 'object').map((s, i) => ({
          id: String(s.id || ('scene_' + Date.now() + '_' + i)),
          title: String(s.title || `Сцена ${i + 1}`),
          image: isSafeMediaUrl(s.image) ? s.image : '',
          video: isSafeMediaUrl(s.video) ? s.video : '',
          activeMedia: s.activeMedia === 'video' ? 'video' : 'image',
          imagePrompt: String(s.imagePrompt || ''),
          videoPrompt: String(s.videoPrompt || ''),
          participantIds: Array.isArray(s.participantIds) ? s.participantIds.filter(id => validIds.has(id)) : null,
          status: ''
        }))
      : [],
    chatHistory: Array.isArray(obj.chatHistory)
      ? obj.chatHistory.filter(m => m && (m.role === 'user' || m.role === 'assistant')).map(m => ({
          role: m.role,
          text: String(m.text || '')
        }))
      : []
  };
}

function createDefaultProject(name = 'Мой мультфильм') {
  return {
    id: 'proj_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
    name,
    updatedAt: Date.now(),
    storyText: '',
    styleNotes: '',
    referenceCards: [],
    activeRefIds: [],
    sceneDrafts: [],
    sceneCards: [{
      id: 'scene_' + Date.now(),
      title: 'Сцена 1',
      image: '',
      video: '',
      activeMedia: 'image',
      imagePrompt: '',
      videoPrompt: '',
      participantIds: null,
      status: ''
    }],
    chatHistory: [{
      role: 'assistant',
      text: 'Привет! Загрузи сказку в «📖 Сюжет», попроси мудборд, героев или локации — карточки появятся на холсте.'
    }]
  };
}

function scheduleSaveProject(project = currentProject) {
  if (!project?.id || deletedProjectIds.has(project.id)) return;
  const pid = project.id;
  if (saveTimersByProjectId.has(pid)) clearTimeout(saveTimersByProjectId.get(pid).timer);
  const timer = setTimeout(() => {
    saveTimersByProjectId.delete(pid);
    saveProjectToDB(project);
  }, 250);
  saveTimersByProjectId.set(pid, { timer, project });
}

async function flushAllPendingSaves() {
  const pending = Array.from(saveTimersByProjectId.values());
  saveTimersByProjectId.clear();
  for (const e of pending) {
    clearTimeout(e.timer);
    await saveProjectToDB(e.project);
  }
}
