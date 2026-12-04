const state = {
  user: null,
  library: null,
  search: "",
  progress: { opened: {}, completions: [] },
  selectedSections: new Set(),
};

const elements = {
  loginView: document.querySelector("#loginView"),
  portalView: document.querySelector("#portalView"),
  loginForm: document.querySelector("#loginForm"),
  email: document.querySelector("#email"),
  loginError: document.querySelector("#loginError"),
  loginSuccess: document.querySelector("#loginSuccess"),
  registerLink: document.querySelector("#registerLink"),
  signOutButton: document.querySelector("#signOutButton"),
  publicLinks: document.querySelectorAll(".public-nav-link"),
  welcomeText: document.querySelector("#welcomeText"),
  evaluationsCount: document.querySelector("#evaluationsCount"),
  viewedCount: document.querySelector("#viewedCount"),
  availableCount: document.querySelector("#availableCount"),
  searchInput: document.querySelector("#searchInput"),
  sectionFilterButton: document.querySelector("#sectionFilterButton"),
  sectionFilterMenu: document.querySelector("#sectionFilterMenu"),
  clearFiltersButton: document.querySelector("#clearFiltersButton"),
  sectionList: document.querySelector("#sectionList"),
  emptyState: document.querySelector("#emptyState"),
  sourceNote: document.querySelector("#sourceNote"),
  loadingState: document.querySelector("#loadingState"),
};

function setAuthView(isAuthenticated) {
  elements.loginView.hidden = isAuthenticated;
  elements.portalView.hidden = !isAuthenticated;
  elements.signOutButton.hidden = !isAuthenticated;
  elements.publicLinks.forEach((link) => {
    link.hidden = isAuthenticated;
  });
}

async function requestJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    signal: options.signal || AbortSignal.timeout(45000),
    headers: {
      "Content-Type": "application/json",
      ...options.headers,
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "Request failed.");
    error.data = data;
    throw error;
  }
  return data;
}

function cleanUrlToken() {
  const url = new URL(window.location.href);
  if (!url.searchParams.has("token")) return;
  url.searchParams.delete("token");
  window.history.replaceState(
    {},
    document.title,
    `${url.pathname}${url.search}${url.hash}`,
  );
}

function sectionNames() {
  return (state.library?.sections || []).map((section) => section.name);
}

function renderSectionFilter() {
  elements.sectionFilterMenu.innerHTML = "";

  const allLabel = document.createElement("label");
  allLabel.className = "section-option";
  allLabel.innerHTML = `<input type="checkbox" value="__all__" ${state.selectedSections.size === 0 ? "checked" : ""}> All sections`;
  elements.sectionFilterMenu.append(allLabel);

  sectionNames().forEach((name) => {
    const label = document.createElement("label");
    label.className = "section-option";
    const checked = state.selectedSections.has(name) ? "checked" : "";
    label.innerHTML = `<input type="checkbox" value="${escapeAttribute(name)}" ${checked}> ${escapeHtml(name)}`;
    elements.sectionFilterMenu.append(label);
  });

  updateFilterButtonLabel();
}

function updateFilterButtonLabel() {
  const count = state.selectedSections.size;
  elements.sectionFilterButton.textContent = count
    ? `Filter by section (${count})`
    : "Filter by section (All)";
}

function setLoading(isLoading) {
  elements.loadingState.hidden = !isLoading;
  elements.sectionList.hidden = isLoading;
}

function matchesSearch(item, sectionName) {
  const value = state.search.trim().toLowerCase();
  if (!value) return true;
  return [sectionName, item.title, item.speaker, item.date]
    .join(" ")
    .toLowerCase()
    .includes(value);
}

function filteredSections() {
  return (state.library?.sections || [])
    .filter(
      (section) =>
        state.selectedSections.size === 0 ||
        state.selectedSections.has(section.name),
    )
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => matchesSearch(item, section.name)),
    }))
    .filter((section) => section.items.length);
}

function renderLibrary() {
  const sections = filteredSections();
  elements.sectionList.innerHTML = "";
  elements.emptyState.hidden = true;

  sections.forEach((section) => {
    const article = document.createElement("article");
    article.className = "workshop-section";
    article.id = section.id;
    article.dataset.lectureKey = section.lectureKey;
    const recording = section.items.find(isRecording);
    const materials = section.items.filter(item => item !== recording && item.type !== 'evaluation');
    const evaluation = section.items.find(item => item.type === 'evaluation');
    article.innerHTML = `
      <div class="section-heading">
        <h3>${escapeHtml(section.name)}</h3>
        <dl class="session-meta">
          <div><dt>Recorded</dt><dd>${escapeHtml(section.date || 'Not specified')}</dd></div>
          <div><dt>Presenter</dt><dd>
            <details class="presenter-details">
              <summary><span>${escapeHtml((section.presenter || 'Not specified').split(/\s+[\u2013\u2014-]\s*/)[0])}</span><span class="presenter-toggle" aria-hidden="true">+</span></summary>
              <p>${escapeHtml(section.presenterDetails || section.presenter || 'Not specified')}</p>
            </details>
          </dd></div>
        </dl>
      </div>
      ${recording ? renderRecordingPreview(recording, section) : '<div class="recording-card recording-unavailable">No video matches this search.</div>'}
      <div class="supporting-materials">
        ${materials.length ? `<details class="resource-details"><summary>Slides &amp; supporting materials <span>${materials.length}</span></summary><div class="material-list"></div></details>` : '<p>No additional materials</p>'}
      </div>
      <div class="lecture-footer"><div class="evaluation-slot"></div><div class="lecture-actions"></div></div>
    `;
    const list = article.querySelector('.material-list');
    materials.forEach(item => list.append(renderMaterialLink(item, section)));
    if (evaluation) article.querySelector('.evaluation-slot').append(renderMaterialLink(evaluation, section));
    elements.sectionList.append(article);
  });

  initializeVideoPlayers();
  updateLearningControls();

  const total = sections.reduce(
    (sum, section) => sum + section.items.length,
    0,
  );
  elements.emptyState.hidden = total > 0;
  if (total === 0) {
    elements.emptyState.hidden = false;
  }
}

function isRecording(item) {
  return item.embedUrl || ["recording", "video"].includes(String(item.type || "").toLowerCase());
}

function renderRecordingPreview(item, section) {
  const youtube = item.embedUrl && new URL(item.embedUrl).hostname === 'www.youtube.com';
  const src = youtube ? `${item.embedUrl}?enablejsapi=1&origin=${encodeURIComponent(location.origin)}&playsinline=1` : '';
  return `<div class="recording-card">
    <div class="recording-media" data-video-container>
      ${youtube ? `<iframe src="${escapeAttribute(src)}" data-youtube-material="${escapeAttribute(item.id)}" data-lecture="${escapeAttribute(section.lectureKey)}" title="${escapeAttribute(section.name)}" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>` : `<button type="button" class="open-video-button" data-open-material="${escapeAttribute(item.id)}" data-lecture="${escapeAttribute(section.lectureKey)}">Open video</button>`}
    </div>
    <div class="recording-body"><strong>${escapeHtml(item.title)}</strong><p class="learning-message" role="status"></p></div>
  </div>`;
}

let youtubeApi;
function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (youtubeApi) return youtubeApi;
  youtubeApi = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    const timeout = setTimeout(fail, 15000);
    function fail() {
      clearTimeout(timeout);
      script.remove();
      youtubeApi = null;
      reject(new Error('YouTube playback tracking is unavailable. Check your connection or allow YouTube in your browser?s content blocker, then retry.'));
    }
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timeout); resolve(window.YT); };
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = fail;
    document.head.append(script);
  });
  return youtubeApi;
}
function initializeVideoPlayers() {
  const frames = [...document.querySelectorAll('[data-youtube-material]')];
  if (!frames.length) return;
  loadYouTubeApi().then(YT => frames.forEach(frame => {
    if (!frame.isConnected || frame.dataset.trackingReady) return;
    frame.dataset.trackingReady = 'true';
    let saved = false;
    let saving = false;
    const key = frame.dataset.lecture;
    const material = frame.dataset.youtubeMaterial;
    const status = frame.closest('.workshop-section').querySelector('.learning-message');
    status.textContent = '';
    new YT.Player(frame, { events: {
      onStateChange: async event => {
        if (event.data !== YT.PlayerState.PLAYING || saved || saving) return;
        saving = true;
        try {
          await requestJson(`/api/learning/lectures/${encodeURIComponent(key)}/materials/${encodeURIComponent(material)}/open`, { method: 'POST' });
          saved = true;
          await refreshProgress();
          status.textContent = 'Video started. Your progress is saved.';
        } catch (error) {
          saved = false;
          status.textContent = `${error.message} Pause and play the video to retry saving progress.`;
        } finally { saving = false; }
      }
    }});
  })).catch(error => frames.forEach(frame => {
    if (!frame.isConnected) return;
    const status = frame.closest('.workshop-section').querySelector('.learning-message');
    status.textContent = error.message;
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'video-tracking-retry';
    retry.textContent = 'Retry tracking';
    retry.onclick = () => {
      document.querySelectorAll('.video-tracking-retry').forEach(button => { button.parentElement.textContent = 'Retrying video tracking?'; });
      initializeVideoPlayers();
    };
    status.append(retry);
  }));
}

function renderMaterialLink(item, section) {
  const evaluation = item.type === 'evaluation';
  const link = document.createElement(evaluation ? 'button' : 'a');
  link.className = `material-link material-${escapeAttribute(String(item.type || "resource").toLowerCase())}`;
  link.dataset.lecture = section.lectureKey;
  if (evaluation) {
    link.type = 'button';
    link.dataset.evaluation = section.lectureKey;
  } else {
    link.href = item.url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.dataset.openMaterial = item.id;
  }
  link.innerHTML = `<span class="material-type">${escapeHtml(materialTypeLabel(item))}</span>
    <span class="material-text"><strong>${escapeHtml(item.title)}</strong>
    ${evaluation ? '<small class="evaluation-state"></small>' : ''}</span>`;
  return link;
}

function updateProgressSummary() {
  elements.evaluationsCount.textContent = new Set(state.progress.completions.map(c => c.lectureKey)).size;
  elements.viewedCount.textContent = Object.keys(state.progress.opened).length;
  elements.availableCount.textContent = (state.library?.sections || []).filter(s => s.items.some(isRecording)).length;
}

function updateLearningControls() {
  updateProgressSummary();
  document.querySelectorAll('[data-evaluation]').forEach(button => {
    const key = button.dataset.evaluation;
    const done = state.progress.completions.find(c => c.lectureKey === key);
    const unlocked = Boolean(state.progress.opened[key]);
    button.disabled = !unlocked || Boolean(done);
    button.querySelector('.evaluation-state').textContent = done ? 'Evaluation completed' : unlocked ? 'Ready to complete' : 'Play the video to unlock';
  });
  document.querySelectorAll('[data-lecture-key]').forEach(section => {
    const completion = state.progress.completions.find(c => c.lectureKey === section.dataset.lectureKey);
    section.querySelector('.lecture-actions').innerHTML = completion ? certificateLink(completion) : '';
  });
  const history = document.querySelector('#certificateHistory');
  history.hidden = !state.progress.completions.length;
  document.querySelector('#certificateList').innerHTML = state.progress.completions.map(c => `<li><span>${escapeHtml(c.lectureTitle)}</span>${certificateLink(c)}</li>`).join('');
}
function certificateLink(completion) {
  const date = new Date(completion.completedAt).toLocaleDateString('en-US', { timeZone: 'America/New_York' });
  return `<a class="certificate-download" href="${escapeAttribute(completion.downloadUrl)}">Download certificate</a><small>Completed ${escapeHtml(date)}</small>`;
}
async function refreshProgress() {
  state.progress = await requestJson('/api/learning/progress');
  updateLearningControls();
}
elements.sectionList.addEventListener('click', async event => {
  const evaluation = event.target.closest('[data-evaluation]');
  if (evaluation && !evaluation.disabled) {
    window.location.href = `/evaluation?lecture=${encodeURIComponent(evaluation.dataset.evaluation)}`;
    return;
  }
  const control = event.target.closest('[data-open-material]');
  if (!control) return;
  event.preventDefault();
  if (control.dataset.busy) return;
  control.dataset.busy = 'true';
  const section = control.closest('.workshop-section');
  const status = section.querySelector('.learning-message') || elements.sourceNote;
  const isInline = Boolean(control.closest('[data-video-container]'));
  // Open the tab during the click so the browser does not block it after the request.
  const tab = isInline ? null : window.open('about:blank', '_blank');
  if (tab) tab.opener = null;
  status.hidden = false;
  status.textContent = 'Opening material...';
  try {
    const data = await requestJson(`/api/learning/lectures/${encodeURIComponent(control.dataset.lecture)}/materials/${encodeURIComponent(control.dataset.openMaterial)}/open`, { method: 'POST' });
    if (isInline) {
      const container = control.closest('[data-video-container]');
      if (data.embedUrl) {
        container.innerHTML = `<iframe src="${escapeAttribute(data.embedUrl)}" title="Lecture recording" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe>`;
      } else {
        container.innerHTML = `<a href="${escapeAttribute(data.url)}" target="_blank" rel="noopener">Continue to recording</a>`;
      }
    } else if (tab) tab.location.href = data.url;
    else window.location.href = data.url;
    status.textContent = 'Material opened.';
    await refreshProgress();
  } catch (error) {
    if (tab) tab.close();
    status.textContent = error.message;
  } finally { delete control.dataset.busy; }
});
window.addEventListener('focus', () => { if (state.user) refreshProgress().catch(() => {}); });

function materialTypeLabel(item) {
  const type = String(item.type || "resource").toLowerCase();
  const labels = {
    recording: "Recording",
    video: "Recording",
    slides: "Slides",
    handout: "Handout",
    evaluation: "Evaluation",
    pdf: "PDF",
    link: "Link",
    resource: "Resource",
  };
  return labels[type] || "Resource";
}

function updateLibrarySummary() {
  updateProgressSummary();

  const searchActive = state.search.trim() || state.selectedSections.size;
  elements.sourceNote.textContent = state.library?.warning || "";
  elements.sourceNote.hidden = !state.library?.warning && !searchActive;
  if (searchActive && !state.library?.warning) {
    elements.sourceNote.textContent = "Filters are active.";
  }
  elements.sourceNote.classList.toggle(
    "warning",
    Boolean(state.library?.warning),
  );
}

async function loadLibrary() {
  setLoading(true);
  try {
    [state.library, state.progress] = await Promise.all([requestJson("/api/library"), requestJson("/api/learning/progress")]);
    renderSectionFilter();
    updateLibrarySummary();
    renderLibrary();
  } finally {
    setLoading(false);
  }
}

async function showPortal(user) {
  state.user = user;
  elements.welcomeText.textContent = `Welcome back, ${user.name || user.email}.`;
  await loadLibrary();
  setAuthView(true);
}

async function bootstrap() {
  const settings = await requestJson("/api/public-settings").catch(() => ({}));
  if (settings.registrationUrl)
    elements.registerLink.href = settings.registrationUrl;

  const token = new URLSearchParams(window.location.search).get("token");
  if (token) {
    try {
      const user = await requestJson(
        `/api/verify-magic-link?token=${encodeURIComponent(token)}`,
      );
      cleanUrlToken();
      await showPortal(user);
      return;
    } catch (error) {
      cleanUrlToken();
      elements.loginError.textContent = error.message;
    }
  }

  try {
    const user = await requestJson("/api/me");
    await showPortal(user);
  } catch {
    setAuthView(false);
  }
}

elements.loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  elements.loginError.textContent = "";
  elements.loginSuccess.textContent = "";
  const button = elements.loginForm.querySelector("button");
  button.disabled = true;

  try {
    const data = await requestJson("/api/request-magic-link", {
      method: "POST",
      body: JSON.stringify({ email: elements.email.value }),
    });
    elements.loginSuccess.textContent = data.message;
  } catch (error) {
    if (error.data?.registrationUrl) {
      elements.registerLink.href = error.data.registrationUrl;
      elements.loginError.innerHTML = `${escapeHtml(error.message)} <a href="${escapeAttribute(error.data.registrationUrl)}" target="_blank" rel="noopener">Register here</a>, then sign in again.`;
    } else {
      elements.loginError.textContent = error.message;
    }
  } finally {
    button.disabled = false;
  }
});

elements.signOutButton.addEventListener("click", async () => {
  await requestJson("/api/logout", { method: "POST" }).catch(() => {});
  state.user = null;
  state.library = null;
  setAuthView(false);
});

elements.searchInput.addEventListener("input", () => {
  state.search = elements.searchInput.value;
  renderLibrary();
  updateLibrarySummary();
});

elements.sectionFilterButton.addEventListener("click", () => {
  const isOpen = !elements.sectionFilterMenu.hidden;
  elements.sectionFilterMenu.hidden = isOpen;
  elements.sectionFilterButton.setAttribute("aria-expanded", String(!isOpen));
});

elements.sectionFilterMenu.addEventListener("change", (event) => {
  const input = event.target;
  if (!(input instanceof HTMLInputElement)) return;

  if (input.value === "__all__") {
    state.selectedSections.clear();
  } else if (input.checked) {
    state.selectedSections.add(input.value);
  } else {
    state.selectedSections.delete(input.value);
  }

  renderSectionFilter();
  renderLibrary();
  updateLibrarySummary();
});

elements.clearFiltersButton.addEventListener("click", () => {
  state.search = "";
  state.selectedSections.clear();
  elements.searchInput.value = "";
  renderSectionFilter();
  renderLibrary();
  updateLibrarySummary();
});

document.addEventListener("click", (event) => {
  if (elements.sectionFilterMenu.hidden) return;
  if (
    elements.sectionFilterMenu.contains(event.target) ||
    elements.sectionFilterButton.contains(event.target)
  )
    return;
  elements.sectionFilterMenu.hidden = true;
  elements.sectionFilterButton.setAttribute("aria-expanded", "false");
});

function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function escapeAttribute(value) {
  return escapeHtml(value).replaceAll("`", "&#096;");
}

bootstrap();
