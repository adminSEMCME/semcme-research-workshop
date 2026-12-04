const state = {
  sections: [],
  users: [],
  selectedSectionId: "",
  selectedItemId: "",
  expandedPostedSectionId: "",
  userSearch: "",
  institutionFilter: "",
  userSort: "lastName-asc",
};

const $ = (selector) => document.querySelector(selector);

const elements = {
  loginView: $("#loginView"),
  dashboard: $("#dashboard"),
  loginForm: $("#loginForm"),
  username: $("#username"),
  password: $("#password"),
  loginMessage: $("#loginMessage"),
  dashboardMessage: $("#dashboardMessage"),
  refreshButton: $("#refreshButton"),
  reconnectConstantContactButton: $("#reconnectConstantContactButton"),
  syncUsersButton: $("#syncUsersButton"),
  exportUsersButton: $("#exportUsersButton"),
  importButton: $("#importButton"),
  signOutButton: $("#signOutButton"),
  postedList: $("#postedList"),
  usersCount: $("#usersCount"),
  usersTableBody: $("#usersTableBody"),
  userSearchInput: $("#userSearchInput"),
  institutionFilterSelect: $("#institutionFilterSelect"),
  clearUserFiltersButton: $("#clearUserFiltersButton"),
  sectionForm: $("#sectionForm"),
  sectionSelect: $("#sectionSelect"),
  sectionName: $("#sectionName"),
  sectionSlug: $("#sectionSlug"),
  sectionOrder: $("#sectionOrder"),
  sectionDescription: $("#sectionDescription"),
  sectionVisible: $("#sectionVisible"),
  newSectionButton: $("#newSectionButton"),
  deleteSectionButton: $("#deleteSectionButton"),
  itemForm: $("#itemForm"),
  itemSelect: $("#itemSelect"),
  itemTitle: $("#itemTitle"),
  itemUrl: $("#itemUrl"),
  itemSource: $("#itemSource"),
  itemFile: $("#itemFile"),
  itemSpeaker: $("#itemSpeaker"),
  itemDate: $("#itemDate"),
  itemType: $("#itemType"),
  itemOrder: $("#itemOrder"),
  itemVisible: $("#itemVisible"),
  newItemButton: $("#newItemButton"),
  deleteItemButton: $("#deleteItemButton"),
};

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
    throw new Error(data.error || "Request failed.");
  }
  return data;
}

function message(value, type = "", target = elements.dashboardMessage) {
  target.textContent = value || "";
  target.className = `message ${type}`;
}

const usersMessage = (value, type = "") => message(value, type, $("#usersMessage"));
const sectionMessage = (value, type = "") => message(value, type, $("#sectionMessage"));
const resourceMessage = (value, type = "") => message(value, type, $("#resourceMessage"));

function loginMessage(value) {
  elements.loginMessage.textContent = value || "";
}

let busyCount = 0;

function setPageBusy(busy) {
  busyCount = Math.max(0, busyCount + (busy ? 1 : -1));
  document.body.classList.toggle("is-loading", busyCount > 0);
}

function setBusy(button, busy, text) {
  button.disabled = busy;
  button.classList.toggle("is-loading", busy);
  setPageBusy(busy);
  if (text) {
    if (!button.dataset.originalText) button.dataset.originalText = button.textContent;
    button.textContent = busy ? text : button.dataset.originalText;
  }
}

function activeSection() {
  return state.sections.find((section) => String(section.id) === String(state.selectedSectionId)) || null;
}

function activeItem() {
  return activeSection()?.items.find((item) => String(item.id) === String(state.selectedItemId)) || null;
}

function render() {
  renderSectionSelect();
  renderItemSelect();
  renderPostedList();
  renderUsers();
  fillSectionForm();
  fillItemForm();
}

function renderSectionSelect() {
  elements.sectionSelect.innerHTML = [
    `<option value="">Create a new section</option>`,
    ...state.sections.map((section) => `<option value="${esc(section.id)}">${esc(section.name)}</option>`),
  ].join("");
  elements.sectionSelect.value = state.selectedSectionId || "";
}

function renderItemSelect() {
  const section = activeSection();
  const options = [`<option value="">Create a new resource</option>`];
  if (section) {
    options.push(...section.items.map((item) => `<option value="${esc(item.id)}">${esc(item.title)}</option>`));
  }
  elements.itemSelect.innerHTML = options.join("");
  elements.itemSelect.value = state.selectedItemId || "";
}

function renderPostedList() {
  if (!state.sections.length) {
    elements.postedList.innerHTML = `<p>No editable content has been added yet. Use Import original workshop to start from the saved original Research Workshop content.</p>`;
    return;
  }

  const expandedSection = state.sections.find((section) => String(section.id) === String(state.expandedPostedSectionId));
  const sectionButtons = state.sections.map((section) => `
    <button
      class="posted-section-button${String(section.id) === String(state.expandedPostedSectionId) ? " is-active" : ""}"
      type="button"
      data-review-section-id="${esc(section.id)}"
    >
      <strong>${esc(section.name)}</strong>
      <span>${section.items.length} item${section.items.length === 1 ? "" : "s"}</span>
    </button>
  `).join("");

  elements.postedList.innerHTML = `
    <div class="posted-section-picker">
      ${sectionButtons}
    </div>
    ${
      expandedSection
        ? `
          <section class="posted-section">
            <div class="posted-section-header">
              <h3>${esc(expandedSection.name)}</h3>
              <span>${expandedSection.items.length} item${expandedSection.items.length === 1 ? "" : "s"}</span>
            </div>
            ${
              expandedSection.items.length
                ? expandedSection.items.map((item) => `
                    <button class="posted-item" type="button" data-section-id="${esc(expandedSection.id)}" data-item-id="${esc(item.id)}">
                      <span class="pill">${esc(item.itemType || "resource")}</span>
                      <span>
                        <strong>${esc(item.title)}</strong>
                        <small>${esc([item.speaker, item.date].filter(Boolean).join(" - ") || item.url)}</small>
                      </span>
                    </button>
                  `).join("")
                : `<p class="posted-empty">No resources are currently posted in this section.</p>`
            }
          </section>
        `
        : `<p>Choose a section above to review its current resources.</p>`
    }
  `;
}

function fillSectionForm() {
  const section = activeSection();
  elements.sectionName.value = section?.name || "";
  elements.sectionSlug.value = section?.slug || "";
  elements.sectionOrder.value = section?.displayOrder ?? state.sections.length;
  elements.sectionDescription.value = section?.description || "";
  elements.sectionVisible.checked = section?.isVisible ?? true;
  elements.deleteSectionButton.disabled = !section;
}

function fillItemForm() {
  const item = activeItem();
  elements.itemTitle.value = item?.title || "";
  elements.itemUrl.value = item?.fileName ? '' : item?.url || '';
  elements.itemSource.value = item?.fileName ? 'file' : 'link';
  elements.itemFile.value = '';
  $('#itemFileCurrent').textContent = item?.fileName ? `Saved file: ${item.fileName}. Leave the file chooser empty to keep it, or select a replacement.` : 'No file saved yet.';
  updateResourceSource();
  elements.itemSpeaker.value = item?.speaker || "";
  elements.itemDate.value = item?.date || "";
  elements.itemType.value = item?.itemType || "resource";
  elements.itemOrder.value = item?.displayOrder ?? (activeSection()?.items.length || 0);
  elements.itemVisible.checked = item?.isVisible ?? true;
  elements.deleteItemButton.disabled = !item;
}

function updateResourceSource() {
  const fileMode = elements.itemSource.value === 'file';
  $('#itemUrlField').hidden = fileMode;
  $('#itemFileField').hidden = !fileMode;
  elements.itemUrl.required = !fileMode;
  elements.itemUrl.disabled = fileMode;
  elements.itemFile.required = fileMode && !activeItem()?.fileName;
  elements.itemFile.disabled = !fileMode;
}
elements.itemSource.addEventListener('change', updateResourceSource);

async function selectedResourceFile() {
  if (elements.itemSource.value !== 'file') return null;
  const file = elements.itemFile.files[0];
  if (!file) return null;
  if (!file.size || file.size > 20 * 1024 * 1024) throw new Error('Choose a nonempty file no larger than 20 MB. Use a link for larger files.');
  const upload = await requestJson('/api/admin/resource-uploads', { method: 'POST', body: JSON.stringify({ name: file.name, totalBytes: file.size }) });
  try {
    for (let offset = 0; offset < file.size; offset += 2 * 1024 * 1024) {
      const chunk = file.slice(offset, offset + 2 * 1024 * 1024);
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('The file could not be read. Please select it again.'));
        reader.onload = () => resolve(String(reader.result).split(',')[1]);
        reader.readAsDataURL(chunk);
      });
      const result = await requestJson(`/api/admin/resource-uploads/${upload.id}`, { method: 'PUT', body: JSON.stringify({ offset, data }) });
      elements.itemForm.querySelector('button[type="submit"]').textContent = `Uploading ${Math.round(result.received / file.size * 100)}%...`;
    }
    return upload.id;
  } catch (error) {
    await requestJson(`/api/admin/resource-uploads/${upload.id}`, { method: 'DELETE' }).catch(() => {});
    throw error;
  }
}

function fillCampaignForm(settings) {
  $('#campaignEventId').value = settings.eventId || '';
  $('#campaignTrackKey').value = settings.trackKey || '';
  $('#campaignRegistrationUrl').value = settings.registrationUrl || '';
}

$('#campaignForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (!confirm('Save this registration campaign? Existing users will be checked against its registrant list on their next sign-in or protected request. Users registered only for the previous event will no longer have access.')) return;
  const button = event.currentTarget.querySelector('button[type="submit"]');
  const status = $('#campaignStatus');
  const payload = { eventId: $('#campaignEventId').value, trackKey: $('#campaignTrackKey').value, registrationUrl: $('#campaignRegistrationUrl').value };
  setBusy(button, true, 'Checking campaign...');
  status.className = 'message';
  status.textContent = 'Checking the Constant Contact registrant list...';
  try {
    const settings = await requestJson('/api/admin/registration-settings', { method: 'PUT', body: JSON.stringify(payload) });
    fillCampaignForm(settings);
    status.className = 'message success';
    status.textContent = 'Campaign saved. Sync users below, then test sign-in with a registrant from the new event.';
  } catch (error) {
    status.className = 'message error';
    status.textContent = error.message;
  } finally { setBusy(button, false, 'Save campaign'); }
});

function formatDate(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function normalize(value) {
  return String(value || "").trim().toLowerCase();
}

function userInstitution(user) {
  return user.memberInstitution || user.institution || "";
}

function userLastName(user) {
  const explicit = String(user.lastName || '').trim();
  if (explicit) return explicit;
  const name = String(user.name || '').trim();
  if (!name || name.includes('@')) return '';
  return name.split(/\s+/).at(-1) || '';
}

function filteredUsers() {
  const search = normalize(state.userSearch);
  const institution = normalize(state.institutionFilter);

  return (state.users || []).filter((user) => {
    const userInstitutionValue = normalize(userInstitution(user));
    const searchable = [
      user.name,
      user.email,
      user.memberInstitution,
      user.institution,
      user.degree,
      user.roleTitle,
    ].map(normalize).join(" ");

    return (!search || searchable.includes(search)) && (!institution || userInstitutionValue === institution);
  }).sort((a, b) => {
    const [field, direction] = state.userSort.split('-');
    const value = user => field === 'login' ? Date.parse(user.lastLoginAt)
      : normalize(field === 'institution' ? userInstitution(user) : userLastName(user));
    const left = value(a), right = value(b);
    const missing = v => field === 'login' ? !Number.isFinite(v) : !v;
    if (missing(left) !== missing(right)) return missing(left) ? 1 : -1;
    const comparison = missing(left) ? 0 : field === 'login' ? left - right : left.localeCompare(right);
    return comparison * (direction === 'desc' ? -1 : 1)
      || normalize(a.name).localeCompare(normalize(b.name)) || normalize(a.email).localeCompare(normalize(b.email));
  });
}

function renderInstitutionFilter() {
  const institutions = [...new Set((state.users || []).map(userInstitution).filter(Boolean))]
    .sort((a, b) => a.localeCompare(b));

  elements.institutionFilterSelect.innerHTML = [
    `<option value="">All institutions</option>`,
    ...institutions.map((institution) => `<option value="${esc(institution)}">${esc(institution)}</option>`),
  ].join("");

  const selectedInstitution = institutions.find((institution) => normalize(institution) === normalize(state.institutionFilter));
  state.institutionFilter = selectedInstitution || "";
  elements.institutionFilterSelect.value = state.institutionFilter;
}

function renderUsers() {
  const [sortField, sortDirection] = state.userSort.split('-');
  for (const [id, field, label] of [['sortUsers', 'lastName', 'User'], ['sortInstitution', 'institution', 'Institution'], ['sortLastLogin', 'login', 'Last login']]) {
    const button = $(`#${id}`);
    const active = sortField === field;
    button.closest('th').setAttribute('aria-sort', active ? (sortDirection === 'asc' ? 'ascending' : 'descending') : 'none');
    const order = field === 'login' ? (sortDirection === 'desc' ? 'newest first' : 'oldest first') : (sortDirection === 'asc' ? 'A to Z' : 'Z to A');
    button.textContent = active ? `${label} (${order})` : label;
    button.title = `Sort by ${field === 'lastName' ? 'last name' : label.toLowerCase()}; click again to reverse`;
  }
  const users = state.users || [];
  renderInstitutionFilter();
  const visibleUsers = filteredUsers();
  elements.usersCount.textContent = users.length === visibleUsers.length
    ? `${users.length} user${users.length === 1 ? "" : "s"}`
    : `${visibleUsers.length} of ${users.length} users`;

  if (!users.length) {
    elements.usersTableBody.innerHTML = `<tr><td colspan="5">No users synced yet.</td></tr>`;
    return;
  }

  if (!visibleUsers.length) {
    elements.usersTableBody.innerHTML = `<tr><td colspan="5">No users match the current filters.</td></tr>`;
    return;
  }

  elements.usersTableBody.innerHTML = visibleUsers.map((user) => `
    <tr>
      <td>
        <strong>${esc(user.name || user.email)}</strong>
        <small>${esc(user.email)}</small>
      </td>
      <td>${esc(userInstitution(user) || "-")}</td>
      <td>${esc(user.degree || "-")}</td>
      <td><span class="truncated-role" title="${esc(user.roleTitle || "-")}">${esc(user.roleTitle || "-")}</span></td>
      <td>${esc(formatDate(user.lastLoginAt))}</td>
    </tr>
  `).join("");
}

function csvCell(value) {
  const text = String(value ?? "").replace(/\r?\n/g, " ").trim();
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadCsv(filename, rows) {
  const blob = new Blob([rows.map((row) => row.map(csvCell).join(",")).join("\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function exportVisibleUsers() {
  const users = filteredUsers();
  downloadCsv("research-workshop-users.csv", [
    ["Name", "Email", "Institution", "Degree", "Role/Title", "Last login"],
    ...users.map((user) => [
      user.name || "",
      user.email || "",
      userInstitution(user) || "",
      user.degree || "",
      user.roleTitle || "",
      formatDate(user.lastLoginAt),
    ]),
  ]);
  usersMessage(`Exported ${users.length} user${users.length === 1 ? "" : "s"}.`, "success");
}

async function loadLibrary() {
  const data = await requestJson("/api/admin/library");
  state.sections = data.sections || [];
  if (state.selectedSectionId && !activeSection()) state.selectedSectionId = "";
  if (!state.selectedSectionId && state.sections[0]) state.selectedSectionId = String(state.sections[0].id);
  if (state.selectedItemId && !activeItem()) state.selectedItemId = "";
  if (
    state.expandedPostedSectionId &&
    !state.sections.some((section) => String(section.id) === String(state.expandedPostedSectionId))
  ) {
    state.expandedPostedSectionId = "";
  }
  render();
}

async function loadDashboardData() {
  const [libraryData, usersData, settings] = await Promise.all([
    requestJson("/api/admin/library"),
    requestJson("/api/admin/users"),
    requestJson("/api/admin/registration-settings"),
  ]);

  fillCampaignForm(settings);
  state.sections = libraryData.sections || [];
  state.users = usersData.users || [];
  if (state.selectedSectionId && !activeSection()) state.selectedSectionId = "";
  if (!state.selectedSectionId && state.sections[0]) state.selectedSectionId = String(state.sections[0].id);
  if (state.selectedItemId && !activeItem()) state.selectedItemId = "";
  if (
    state.expandedPostedSectionId &&
    !state.sections.some((section) => String(section.id) === String(state.expandedPostedSectionId))
  ) {
    state.expandedPostedSectionId = "";
  }
  render();
}

async function showDashboard() {
  elements.loginView.hidden = true;
  elements.dashboard.hidden = false;
  await loadDashboardData();
  const params = new URLSearchParams(window.location.search);
  const ccStatus = params.get("cc");
  if (ccStatus === "connected") {
    usersMessage("Constant Contact connected successfully.", "success");
  } else if (ccStatus === "failed") {
    const reason = params.get("reason");
    usersMessage(`Constant Contact could not be connected.${reason ? ` ${reason}` : " Please try again."}`, "error");
  }
  if (ccStatus) window.history.replaceState({}, document.title, "/admin");
}

elements.loginForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  loginMessage("");
  const button = elements.loginForm.querySelector("button");
  setBusy(button, true, "Signing in...");
  try {
    await requestJson("/api/admin/login", {
      method: "POST",
      body: JSON.stringify({
        username: elements.username.value,
        password: elements.password.value,
      }),
    });
    await showDashboard();
  } catch (error) {
    loginMessage(error.message);
  } finally {
    setBusy(button, false, "Sign in");
  }
});

elements.refreshButton.addEventListener("click", async () => {
  setBusy(elements.refreshButton, true, "Refreshing...");
  try {
    await loadDashboardData();
    message("Dashboard data refreshed.", "success");
  } catch (error) {
    message(error.message, "error");
  } finally {
    setBusy(elements.refreshButton, false, "Refresh data");
  }
});

elements.syncUsersButton.addEventListener("click", async () => {
  setBusy(elements.syncUsersButton, true, "Syncing...");
  usersMessage("Fetching registered users from Constant Contact...");
  let savedCount = null;
  try {
    const data = await requestJson("/api/admin/users/sync", { method: "POST" });
    state.users = data.users || [];
    renderUsers();
    savedCount = data.synced || 0;
    const emails = data.profileEmails || [];
    for (let offset = 0; offset < emails.length; offset += 2) {
      usersMessage(`Saved ${savedCount} registered users. Checking profile details ${offset + 1} through ${Math.min(offset + 2, emails.length)} of ${emails.length}...`);
      const profiles = await requestJson('/api/admin/users/sync-profiles', {
        method: 'POST', body: JSON.stringify({ emails: emails.slice(offset, offset + 2) }),
      });
      state.users = profiles.users || state.users;
      renderUsers();
    }
    const registrationsFound = data.registrationsFound ?? data.synced ?? 0;
    usersMessage(
      `Synced ${data.synced || 0} registered user${data.synced === 1 ? "" : "s"} from Constant Contact. Found ${registrationsFound} registration${registrationsFound === 1 ? "" : "s"} across ${data.tracksChecked || 1} track${data.tracksChecked === 1 ? "" : "s"}.`,
      data.synced ? "success" : "error",
    );
  } catch (error) {
    const reason = error.name === 'TimeoutError' ? 'The request took too long. Please try again.' : error.message;
    usersMessage(savedCount === null ? reason : `Saved ${savedCount} registered users, but profile details could not finish. ${reason}`, "error");
  } finally {
    setBusy(elements.syncUsersButton, false, "Sync users");
  }
});

elements.reconnectConstantContactButton.addEventListener("click", () => {
  window.location.href = "/api/admin/constant-contact/connect";
});

elements.userSearchInput.addEventListener("input", () => {
  state.userSearch = elements.userSearchInput.value;
  renderUsers();
});

elements.institutionFilterSelect.addEventListener("change", () => {
  state.institutionFilter = elements.institutionFilterSelect.value;
  renderUsers();
});

for (const [id, field] of [['sortUsers', 'lastName'], ['sortInstitution', 'institution'], ['sortLastLogin', 'login']]) {
  $(`#${id}`).addEventListener('click', () => {
    const [current, direction] = state.userSort.split('-');
    const next = current === field ? (direction === 'asc' ? 'desc' : 'asc') : (field === 'login' ? 'desc' : 'asc');
    state.userSort = `${field}-${next}`;
    renderUsers();
  });
}

elements.clearUserFiltersButton.addEventListener("click", () => {
  state.userSearch = "";
  state.institutionFilter = "";
  elements.userSearchInput.value = "";
  elements.institutionFilterSelect.value = "";
  renderUsers();
});

elements.exportUsersButton.addEventListener("click", () => {
  setBusy(elements.exportUsersButton, true, "Exporting...");
  try {
    exportVisibleUsers();
  } catch (error) {
    usersMessage(error.message, "error");
  } finally {
    setBusy(elements.exportUsersButton, false, "Export CSV");
  }
});

elements.importButton.addEventListener("click", async () => {
  if (!confirm("Reset the editable workshop materials back to the saved original content? This will replace the current sections and resources shown in the admin editor.")) return;
  setBusy(elements.importButton, true, "Importing...");
  try {
    const data = await requestJson("/api/admin/library/import-source", { method: "POST" });
    state.sections = data.sections || [];
    state.selectedSectionId = state.sections[0] ? String(state.sections[0].id) : "";
    state.selectedItemId = "";
    state.expandedPostedSectionId = "";
    render();
    message("Original workshop materials imported. Future edits can be managed here.", "success");
  } catch (error) {
    message(error.message, "error");
  } finally {
    setBusy(elements.importButton, false, "Import original workshop");
  }
});

elements.signOutButton.addEventListener("click", async () => {
  await requestJson("/api/admin/logout", { method: "POST" }).catch(() => {});
  window.location.reload();
});

elements.sectionSelect.addEventListener("change", () => {
  state.selectedSectionId = elements.sectionSelect.value;
  state.selectedItemId = "";
  render();
});

elements.itemSelect.addEventListener("change", () => {
  state.selectedItemId = elements.itemSelect.value;
  fillItemForm();
});

elements.newSectionButton.addEventListener("click", () => {
  state.selectedSectionId = "";
  state.selectedItemId = "";
  render();
});

elements.newItemButton.addEventListener("click", () => {
  state.selectedItemId = "";
  renderItemSelect();
  fillItemForm();
});

elements.sectionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!confirm("Save this section?")) return;
  const payload = {
    name: elements.sectionName.value,
    slug: elements.sectionSlug.value,
    description: elements.sectionDescription.value,
    displayOrder: elements.sectionOrder.value,
    isVisible: elements.sectionVisible.checked,
  };
  const section = activeSection();
  const url = section ? `/api/admin/library/sections/${section.id}` : "/api/admin/library/sections";
  const method = section ? "PUT" : "POST";
  try {
    const result = await requestJson(url, { method, body: JSON.stringify(payload) });
    state.selectedSectionId = String(result.section.id);
    await loadLibrary();
    sectionMessage("Section saved.", "success");
  } catch (error) {
    sectionMessage(error.message, "error");
  }
});

elements.deleteSectionButton.addEventListener("click", async () => {
  const section = activeSection();
  if (!section) return;
  if (!confirm(`Delete "${section.name}" and all resources in this section?`)) return;
  try {
    await requestJson(`/api/admin/library/sections/${section.id}`, { method: "DELETE" });
    state.selectedSectionId = "";
    state.selectedItemId = "";
    await loadLibrary();
    sectionMessage("Section deleted.", "success");
  } catch (error) {
    sectionMessage(error.message, "error");
  }
});

elements.itemForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const section = activeSection();
  if (!section) {
    resourceMessage("Choose or create a section before saving a resource.", "error");
    return;
  }
  if (!confirm("Save this resource?")) return;
  const payload = {
    sourceMode: elements.itemSource.value,
    sectionId: section.id,
    title: elements.itemTitle.value,
    url: elements.itemUrl.value,
    speaker: elements.itemSpeaker.value,
    date: elements.itemDate.value,
    itemType: elements.itemType.value,
    displayOrder: elements.itemOrder.value,
    isVisible: elements.itemVisible.checked,
  };
  const item = activeItem();
  const url = item ? `/api/admin/library/items/${item.id}` : "/api/admin/library/items";
  const method = item ? "PUT" : "POST";
  const button = elements.itemForm.querySelector('button[type="submit"]');
  setBusy(button, true, 'Saving resource...');
  resourceMessage('Saving resource...');
  try {
    payload.uploadId = await selectedResourceFile();
    const result = await requestJson(url, { method, body: JSON.stringify(payload) });
    state.selectedItemId = String(result.item.id);
    await loadLibrary();
    resourceMessage("Resource saved.", "success");
  } catch (error) {
    resourceMessage(error.message, "error");
  } finally {
    if (payload.uploadId) await requestJson(`/api/admin/resource-uploads/${payload.uploadId}`, { method: 'DELETE' }).catch(() => {});
    setBusy(button, false, "Save resource");
  }
});

elements.deleteItemButton.addEventListener("click", async () => {
  const item = activeItem();
  if (!item) return;
  if (!confirm(`Delete "${item.title}"?`)) return;
  try {
    await requestJson(`/api/admin/library/items/${item.id}`, { method: "DELETE" });
    state.selectedItemId = "";
    await loadLibrary();
    resourceMessage("Resource deleted.", "success");
  } catch (error) {
    resourceMessage(error.message, "error");
  }
});

elements.postedList.addEventListener("click", (event) => {
  const sectionButton = event.target.closest("[data-review-section-id]");
  if (sectionButton) {
    state.expandedPostedSectionId = sectionButton.dataset.reviewSectionId || "";
    state.selectedSectionId = state.expandedPostedSectionId;
    state.selectedItemId = "";
    render();
    return;
  }

  const itemButton = event.target.closest("[data-item-id]");
  if (!itemButton) return;
  state.selectedSectionId = itemButton.dataset.sectionId || "";
  state.selectedItemId = itemButton.dataset.itemId || "";
  state.expandedPostedSectionId = state.selectedSectionId;
  render();
  document.querySelector(".accent-panel").scrollIntoView({ behavior: "smooth", block: "start" });
});

async function bootstrap() {
  try {
    await requestJson("/api/admin/me");
    await showDashboard();
  } catch {
    elements.loginView.hidden = false;
    elements.dashboard.hidden = true;
  }
}

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

bootstrap();
