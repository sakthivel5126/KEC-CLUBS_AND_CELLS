// ============================================================
// KEC Clubs & Cells - Admin Panel Controller (API-backed)
// ============================================================

let currentClubId = 'csi'; // current club slug
let currentClubObj = null;
let allClubs = [];
let clubMembers = [];
let clubEvents = [];
let clubAnnouncements = [];
let clubGallery = [];
let clubMessages = [];
let adminUsers = [];

let eventFilterState = 'all';
let galleryFilterState = 'all';
let pendingDelete = { type: '', id: '' };
let superAdminDashboardEl = null;
let coordinatorDashboardEl = null;
let registrationFormBuilderInitialized = false;
let loggedInAdmin = null;
let activeViewingEventRegistrations = { event: null, registrations: [] };

const DEFAULT_REGISTRATION_FIELDS = [
  { id: 'student_name', label: 'Student Name', type: 'text', required: true, locked: true },
  { id: 'roll_number', label: 'Roll Number', type: 'text', required: true, locked: true },
  { id: 'department', label: 'Department', type: 'text', required: true, locked: true },
  { id: 'class_section', label: 'Class Section', type: 'text', required: true, locked: true },
  { id: 'event_name', label: 'Event Name', type: 'text', required: true, locked: true }
];

const FORM_FIELD_TYPE_LABELS = {
  text: 'Short text',
  textarea: 'Paragraph',
  number: 'Number',
  date: 'Date',
  time: 'Time',
  datetime: 'Date & Time',
  checkbox: 'Checkboxes',
  radio: 'Radio buttons',
  select: 'Dropdown'
};

const CHOICE_FIELD_TYPES = ['checkbox', 'radio', 'select'];
let activeFormSchema = getDefaultFormSchema();
let draftFormSchema = null;

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showToast(message, type = 'success') {
  let container = document.getElementById('adminToastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'adminToastContainer';
    container.className = 'toast-container position-fixed bottom-0 end-0 p-3';
    container.style.zIndex = '1100';
    document.body.appendChild(container);
  }
  const bg = type === 'danger' ? 'bg-danger' : (type === 'warning' ? 'bg-warning text-dark' : 'bg-success');
  const toastEl = document.createElement('div');
  toastEl.className = `toast align-items-center text-white ${bg} border-0 show mb-2`;
  toastEl.setAttribute('role', 'alert');
  toastEl.innerHTML = `
    <div class="d-flex">
      <div class="toast-body">${esc(message)}</div>
      <button type="button" class="btn-close btn-close-white me-2 m-auto" aria-label="Close"></button>
    </div>
  `;
  toastEl.querySelector('.btn-close').addEventListener('click', () => toastEl.remove());
  container.appendChild(toastEl);
  setTimeout(() => toastEl.remove(), 4000);
}

async function apiRequest(url, options = {}) {
  const resp = await fetch(url, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options
  });
  const payload = await resp.json().catch(() => ({}));
  if (!resp.ok || !payload.success) {
    throw new Error(payload.message || `Request failed (${resp.status})`);
  }
  return payload;
}

function readImageAsDataUrl(file, maxWidth = 640) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxWidth / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => resolve(reader.result);
      img.src = reader.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ============================================================
// Form Builder Helpers
// ============================================================

function getDefaultFormSchema() {
  return { includeDefaults: true, customFields: [] };
}

function formBuilderNeedsOptions(type) {
  return CHOICE_FIELD_TYPES.includes(type);
}

function cloneFormSchema(schema) {
  return JSON.parse(JSON.stringify(schema || getDefaultFormSchema()));
}

function normalizeCustomField(field) {
  if (!field || typeof field !== 'object') return null;
  const label = (field.label || '').toString().trim();
  if (!label) return null;
  const type = FORM_FIELD_TYPE_LABELS[field.type] ? field.type : 'text';
  const normalized = {
    id: field.id || `custom_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    label,
    type,
    required: field.required !== undefined ? Boolean(field.required) : true
  };
  if (formBuilderNeedsOptions(type)) {
    const rawOptions = Array.isArray(field.options)
      ? field.options
      : typeof field.options === 'string'
        ? field.options.split(',')
        : [];
    normalized.options = rawOptions.map(o => (o ?? '').toString().trim()).filter(Boolean);
  }
  return normalized;
}

function parseFormSchemaValue(value) {
  if (!value) return getDefaultFormSchema();
  try {
    const parsed = typeof value === 'string' ? JSON.parse(value) : value;
    return {
      includeDefaults: parsed && parsed.includeDefaults !== false,
      customFields: Array.isArray(parsed?.customFields)
        ? parsed.customFields.map(normalizeCustomField).filter(Boolean)
        : []
    };
  } catch (_) {
    return getDefaultFormSchema();
  }
}

function getFieldTypeLabel(type) {
  return FORM_FIELD_TYPE_LABELS[type] || type;
}

function applyFormSchemaToUI(schema) {
  activeFormSchema = cloneFormSchema(schema);
  const hiddenInput = document.getElementById('eventFormSchema');
  if (hiddenInput) hiddenInput.value = JSON.stringify(activeFormSchema);
  renderFormFieldPreview(activeFormSchema);
}

function createFieldChipMarkup(field, isDefault) {
  const typeLabel = getFieldTypeLabel(field.type);
  const metaParts = [typeLabel];
  if (field.required) metaParts.push('Required');
  return `
    <span class="form-field-chip${isDefault ? ' bg-white shadow-sm' : ''}" title="${esc(typeLabel)}">
      ${esc(field.label)}
      <span class="field-type">${esc(metaParts.join(' • '))}</span>
    </span>
  `;
}

function renderFormFieldPreview(schema) {
  const previewEl = document.getElementById('formFieldPreview');
  if (!previewEl) return;
  const chips = [];
  DEFAULT_REGISTRATION_FIELDS.forEach(f => chips.push(createFieldChipMarkup(f, true)));
  (schema.customFields || []).forEach(f => chips.push(createFieldChipMarkup(f, false)));
  previewEl.innerHTML = chips.join('');
}

function renderFormBuilderListItem(field, isDefault) {
  const typeLabel = getFieldTypeLabel(field.type);
  const details = [typeLabel, field.required ? 'Required' : 'Optional'];
  if (formBuilderNeedsOptions(field.type) && field.options?.length) {
    details.push(`Options: ${field.options.join(', ')}`);
  }
  return `
    <div class="list-group-item d-flex justify-content-between align-items-start">
      <div>
        <div class="form-builder-field-header d-flex align-items-center gap-2 mb-1">
          <i class="bi ${isDefault ? 'bi-shield-lock' : 'bi-ui-checks'}"></i>
          <strong>${esc(field.label)}</strong>
          <span class="badge ${isDefault ? 'bg-secondary' : 'bg-primary'} form-builder-badge">${isDefault ? 'Default' : 'Custom'}</span>
        </div>
        <div class="small text-muted">${esc(details.join(' • '))}</div>
      </div>
      ${isDefault ? '' : `<button type="button" class="btn btn-sm btn-outline-danger" data-remove-field="${esc(field.id)}"><i class="bi bi-trash me-1"></i>Remove</button>`}
    </div>
  `;
}

function renderFormBuilderList(schema) {
  const listEl = document.getElementById('formBuilderFieldsList');
  if (!listEl) return;
  const items = DEFAULT_REGISTRATION_FIELDS.map(f => renderFormBuilderListItem(f, true));
  if (schema.customFields.length) {
    schema.customFields.forEach(f => items.push(renderFormBuilderListItem(f, false)));
  } else {
    items.push('<div class="list-group-item form-builder-empty text-center">No additional fields added yet.</div>');
  }
  listEl.innerHTML = items.join('');
}

function collectAllFormFields(schema) {
  const collected = [];
  if (!schema) return collected;
  if (schema.includeDefaults !== false) {
    DEFAULT_REGISTRATION_FIELDS.forEach(f => collected.push({ ...f, isDefault: true }));
  }
  if (Array.isArray(schema.customFields)) {
    schema.customFields.forEach(f => collected.push({ ...f, isDefault: false }));
  }
  return collected;
}

function schemaHasFields(schema) {
  return collectAllFormFields(schema).length > 0;
}

function handleFormBuilderTypeChange(type) {
  const wrapper = document.getElementById('formBuilderOptionsWrapper');
  const textarea = document.getElementById('formBuilderFieldOptions');
  if (!wrapper) return;
  const needsOptions = formBuilderNeedsOptions(type);
  wrapper.classList.toggle('d-none', !needsOptions);
  if (!needsOptions && textarea) {
    textarea.value = '';
    textarea.classList.remove('is-invalid');
  }
}

function resetFormBuilderAddFieldForm() {
  document.getElementById('formBuilderAddFieldForm')?.reset();
  document.getElementById('formBuilderFieldLabel')?.classList.remove('is-invalid');
  document.getElementById('formBuilderFieldOptions')?.classList.remove('is-invalid');
  const typeSelect = document.getElementById('formBuilderFieldType');
  if (typeSelect) {
    typeSelect.value = 'text';
    handleFormBuilderTypeChange('text');
  }
}

function openFormBuilderModal() {
  const modalEl = document.getElementById('formBuilderModal');
  if (!modalEl) return;
  draftFormSchema = cloneFormSchema(activeFormSchema);
  renderFormBuilderList(draftFormSchema);
  resetFormBuilderAddFieldForm();
  bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

function handleFormBuilderAddField(event) {
  event.preventDefault();
  if (!draftFormSchema) draftFormSchema = cloneFormSchema(activeFormSchema);

  const labelInput = document.getElementById('formBuilderFieldLabel');
  const typeSelect = document.getElementById('formBuilderFieldType');
  const optionsTextarea = document.getElementById('formBuilderFieldOptions');
  const requiredCheckbox = document.getElementById('formBuilderFieldRequired');

  const label = (labelInput?.value || '').trim();
  if (!label) {
    labelInput?.classList.add('is-invalid');
    return;
  }
  labelInput?.classList.remove('is-invalid');

  const type = typeSelect ? typeSelect.value : 'text';
  const required = requiredCheckbox ? requiredCheckbox.checked : false;
  let options = [];

  if (formBuilderNeedsOptions(type)) {
    options = (optionsTextarea?.value || '').split(',').map(o => o.trim()).filter(Boolean);
    if (!options.length) {
      optionsTextarea?.classList.add('is-invalid');
      return;
    }
    optionsTextarea?.classList.remove('is-invalid');
  }

  const field = normalizeCustomField({
    id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    label,
    type,
    required,
    options
  });
  if (!field) return;
  draftFormSchema.customFields.push(field);
  renderFormBuilderList(draftFormSchema);
  resetFormBuilderAddFieldForm();
  labelInput?.focus();
}

function removeCustomField(fieldId) {
  if (!draftFormSchema) return;
  draftFormSchema.customFields = draftFormSchema.customFields.filter(f => f.id !== fieldId);
  renderFormBuilderList(draftFormSchema);
}

function handleFormBuilderSave() {
  if (!draftFormSchema) draftFormSchema = cloneFormSchema(activeFormSchema);
  applyFormSchemaToUI(draftFormSchema);
  const modalEl = document.getElementById('formBuilderModal');
  if (modalEl) bootstrap.Modal.getOrCreateInstance(modalEl).hide();
}

function initializeRegistrationFormBuilder() {
  if (registrationFormBuilderInitialized) return;
  registrationFormBuilderInitialized = true;
  document.getElementById('openFormBuilderBtn')?.addEventListener('click', openFormBuilderModal);
  document.getElementById('formBuilderFieldType')?.addEventListener('change', e => handleFormBuilderTypeChange(e.target.value));
  document.getElementById('formBuilderAddFieldForm')?.addEventListener('submit', handleFormBuilderAddField);
  document.getElementById('formBuilderFieldsList')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-remove-field]');
    if (btn) removeCustomField(btn.getAttribute('data-remove-field'));
  });
  document.getElementById('formBuilderSaveBtn')?.addEventListener('click', handleFormBuilderSave);
  document.getElementById('formBuilderModal')?.addEventListener('hidden.bs.modal', () => {
    draftFormSchema = null;
    resetFormBuilderAddFieldForm();
  });
  applyFormSchemaToUI(activeFormSchema);
  handleFormBuilderTypeChange('text');
}

function resetEventFormBuilder() {
  applyFormSchemaToUI(getDefaultFormSchema());
}

// ============================================================
// Initialization & Auth
// ============================================================

document.addEventListener('DOMContentLoaded', async function() {
  superAdminDashboardEl = document.getElementById('superAdminDashboard');
  coordinatorDashboardEl = document.getElementById('coordinatorDashboard');

  const verifiedAdmin = await refreshAdminSession();
  if (!verifiedAdmin) {
    window.location.href = 'login.html';
    return;
  }

  loggedInAdmin = verifiedAdmin;
  updateAdminHeader(verifiedAdmin);
  setupEventListeners();
  initializeRegistrationFormBuilder();

  await fetchAllClubs();
  populateClubDropdowns();
  applyRoleBasedAccess(verifiedAdmin);
  await loadClubData(currentClubId);
});

async function fetchAllClubs() {
  try {
    const res = await apiRequest('api/clubs.php');
    allClubs = res.clubs || [];
  } catch (err) {
    console.error('Failed to load clubs:', err);
    allClubs = [];
  }
}

function populateClubDropdowns() {
  const clubSelector = document.getElementById('clubSelector');
  const msgClub = document.getElementById('superAdminMessageClub');
  const adminClub = document.getElementById('newAdminClub');

  if (clubSelector && allClubs.length) {
    clubSelector.innerHTML = allClubs.map(c => `<option value="${esc(c.slug)}">${esc(c.name)}</option>`).join('');
  }
  if (msgClub && allClubs.length) {
    msgClub.innerHTML = '<option value="">-- Choose Club --</option>' +
      allClubs.map(c => `<option value="${esc(c.slug)}">${esc(c.name)}</option>`).join('');
  }
  if (adminClub && allClubs.length) {
    adminClub.innerHTML = '<option value="">-- Select club --</option>' +
      allClubs.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
  }
}

function updateAdminHeader(admin) {
  const welcomeSpan = document.querySelector('.admin-header span.me-3');
  if (welcomeSpan) {
    welcomeSpan.textContent = `Welcome, ${admin.name}`;
  }
  const roleLabel = document.getElementById('sidebarRoleLabel');
  if (roleLabel) {
    roleLabel.textContent = admin.role === 'super_admin' ? 'Super Admin' : 'Club Coordinator';
  }
  const adminNameInput = document.getElementById('adminName');
  const adminEmailInput = document.getElementById('adminEmail');
  if (adminNameInput) adminNameInput.value = admin.name || '';
  if (adminEmailInput) adminEmailInput.value = admin.email || '';
}

function applyRoleBasedAccess(admin) {
  const clubSelectorContainer = document.getElementById('clubSelectorContainer');
  if (coordinatorDashboardEl) coordinatorDashboardEl.classList.remove('d-none');

  if (admin.role === 'sub_admin') {
    if (clubSelectorContainer) clubSelectorContainer.style.display = 'none';
    if (superAdminDashboardEl) superAdminDashboardEl.classList.add('d-none');

    const target = (admin.club || '').toLowerCase();
    const matched = allClubs.find(c => c.slug.toLowerCase() === target || c.name.toLowerCase() === target);
    currentClubId = matched ? matched.slug : (allClubs[0]?.slug || 'csi');
  } else {
    if (clubSelectorContainer) clubSelectorContainer.style.display = 'block';
    if (superAdminDashboardEl) superAdminDashboardEl.classList.remove('d-none');
    if (!allClubs.some(c => c.slug === currentClubId) && allClubs.length) {
      currentClubId = allClubs[0].slug;
    }
    loadSuperAdminOverview();
    loadAdminUsers();
  }
}

// ============================================================
// Club Data Loading & UI Rendering
// ============================================================

async function loadClubData(clubSlug) {
  currentClubId = clubSlug;
  const selector = document.getElementById('clubSelector');
  if (selector && selector.value !== clubSlug) selector.value = clubSlug;

  try {
    const [clubRes, memRes, evtRes, annRes, galRes, msgRes] = await Promise.all([
      apiRequest(`api/clubs.php?slug=${encodeURIComponent(clubSlug)}`),
      apiRequest(`api/members.php?clubSlug=${encodeURIComponent(clubSlug)}`),
      apiRequest(`api/events.php?clubSlug=${encodeURIComponent(clubSlug)}`),
      apiRequest(`api/announcements.php?clubSlug=${encodeURIComponent(clubSlug)}`),
      apiRequest(`api/gallery.php?clubSlug=${encodeURIComponent(clubSlug)}`),
      apiRequest(`api/messages.php?clubSlug=${encodeURIComponent(clubSlug)}`).catch(() => ({ messages: [] }))
    ]);

    currentClubObj = clubRes.club;
    clubMembers = memRes.members || [];
    clubEvents = evtRes.events || [];
    clubAnnouncements = annRes.announcements || [];
    clubGallery = galRes.items || [];
    clubMessages = msgRes.messages || [];

    updateClubUI(currentClubObj);
    renderMembersData();
    renderEventsData();
    renderAnnouncementsData();
    renderGalleryData();
    renderCoordinatorMessages();
    updateDashboardStats();
  } catch (err) {
    showToast(err.message || 'Failed to load club data', 'danger');
  }
}

function updateClubUI(club) {
  if (!club) return;
  document.getElementById('clubName').value = club.name || '';
  document.getElementById('clubDescription').value = club.description || '';
  document.getElementById('clubEmail').value = club.email || '';
  document.getElementById('facultyCoordinator').value = club.facultyCoordinator || '';
  document.getElementById('facultyCoordinatorPhone').value = club.facultyPhone || '';
  document.getElementById('facultyCoordinatorDepartment').value = club.facultyDepartment || '';
  document.getElementById('studentCoordinator').value = club.studentCoordinator || '';
  document.getElementById('studentCoordinatorPhone').value = club.studentPhone || '';
  document.getElementById('studentCoordinatorDepartment').value = club.studentDepartment || '';
  document.getElementById('facebookLink').value = club.facebookUrl || '';
  document.getElementById('instagramLink').value = club.instagramUrl || '';
  document.getElementById('linkedinLink').value = club.linkedinUrl || '';
  document.getElementById('publishClubInfo').checked = Boolean(club.published);

  setCoordinatorPhotoPreview('faculty', club.facultyPhoto);
  setCoordinatorPhotoPreview('student', club.studentPhoto);

  const autoApproveEl = document.getElementById('autoApproveMembers');
  const maxMembersEl = document.getElementById('maxMembers');
  if (autoApproveEl) autoApproveEl.value = club.autoApproveMembers ? 'yes' : 'no';
  if (maxMembersEl) maxMembersEl.value = club.maxMembers || 200;

  const titleEl = document.getElementById('currentClubTitle');
  if (titleEl) titleEl.textContent = `${club.name} Admin`;
}

function setCoordinatorPhotoPreview(kind, dataUrl) {
  const img = document.getElementById(kind === 'faculty' ? 'facultyPhotoImg' : 'studentPhotoImg');
  const placeholder = document.getElementById(kind === 'faculty' ? 'facultyPhotoPlaceholder' : 'studentPhotoPlaceholder');
  const removeBtn = document.getElementById(kind === 'faculty' ? 'removeFacultyPhoto' : 'removeStudentPhoto');
  if (!img || !placeholder || !removeBtn) return;

  if (dataUrl) {
    img.src = dataUrl;
    img.style.display = 'block';
    placeholder.style.display = 'none';
    removeBtn.style.display = 'inline-block';
    img.dataset.currentPhoto = dataUrl;
  } else {
    img.src = '';
    img.style.display = 'none';
    placeholder.style.display = 'block';
    removeBtn.style.display = 'none';
    img.dataset.currentPhoto = '';
  }
}

function updateDashboardStats() {
  const activeCount = clubMembers.filter(m => m.status === 'Active').length;
  const pendingCount = clubMembers.filter(m => m.status === 'Pending').length;
  const upcomingCount = clubEvents.filter(e => e.eventStatus === 'upcoming' || e.eventStatus === 'ongoing').length;
  const publishedCount =
    (currentClubObj?.published ? 1 : 0) +
    clubEvents.filter(e => e.published).length +
    clubAnnouncements.filter(a => a.published).length +
    clubGallery.filter(g => g.published).length;

  document.getElementById('activeMembersCount').textContent = activeCount;
  document.getElementById('upcomingEventsCount').textContent = upcomingCount;
  document.getElementById('publishedContentCount').textContent = publishedCount;
  document.getElementById('dashboardPublishedCount').textContent = publishedCount;

  const rMem = document.getElementById('recentMembersCountBadge');
  const rEvt = document.getElementById('recentEventsCountBadge');
  const rPen = document.getElementById('recentPendingCountBadge');
  if (rMem) rMem.textContent = activeCount;
  if (rEvt) rEvt.textContent = upcomingCount;
  if (rPen) rPen.textContent = pendingCount;
}

// ============================================================
// Members & Pending Registrations
// ============================================================

function getInitials(name) {
  return String(name || '?').split(/\s+/).filter(Boolean).map(n => n[0]).join('').toUpperCase().slice(0, 2);
}

function renderMembersData() {
  const pending = clubMembers.filter(m => m.status === 'Pending');
  const search = (document.getElementById('searchMembers')?.value || '').trim().toLowerCase();
  const roleFilter = document.getElementById('filterRole')?.value || '';

  const nonPending = clubMembers.filter(m => m.status !== 'Pending');
  const filtered = nonPending.filter(m => {
    if (roleFilter && m.role !== roleFilter) return false;
    if (search) {
      const hay = `${m.name} ${m.department} ${m.year} ${m.memberCode} ${m.role}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  // Pending card
  const pendingCard = document.getElementById('pendingRegistrationsCard');
  if (pendingCard) {
    pendingCard.innerHTML = pending.length
      ? pending.map(reg => `
        <div class="border rounded p-2 mb-2">
          <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
            <div>
              <strong>${esc(reg.name)}</strong>
              <div class="small text-muted">${esc(reg.department)} • Year: ${esc(reg.year)} • Role: ${esc(reg.role)}</div>
              ${reg.email ? `<div class="small text-muted">Email: ${esc(reg.email)}</div>` : ''}
              ${reg.phone ? `<div class="small text-muted">Phone: ${esc(reg.phone)}</div>` : ''}
            </div>
            <div class="text-end">
              <small class="text-muted d-block">Submitted: ${esc(reg.submittedAt || reg.joinDate)}</small>
              <div class="btn-group btn-group-sm mt-1">
                <button class="btn btn-success" onclick="approvePendingRegistration(${reg.id})">Approve</button>
                <button class="btn btn-outline-danger" onclick="rejectPendingRegistration(${reg.id})">Reject</button>
              </div>
            </div>
          </div>
        </div>
      `).join('')
      : '<p class="text-muted mb-0 small">No pending registrations.</p>';
  }

  // Executives grid
  const execs = nonPending.filter(m => m.role === 'Executive' || m.role === 'President' || m.role === 'Secretary');
  const execGrid = document.getElementById('executiveMembersGrid');
  if (execGrid) {
    execGrid.innerHTML = execs.length
      ? execs.map(exec => `
        <div class="col-md-6 col-lg-4">
          <div class="card h-100 member-card">
            <div class="card-body text-center">
              ${exec.photoUrl
                ? `<img src="${esc(exec.photoUrl)}" class="rounded-circle mb-3" style="width:64px;height:64px;object-fit:cover;">`
                : `<div class="member-avatar mb-3">${esc(getInitials(exec.name))}</div>`}
              <h6 class="card-title">${esc(exec.name)}</h6>
              <p class="card-text small text-muted mb-1">${esc(exec.role)}</p>
              <p class="card-text small mb-2">${esc(exec.department)} - ${esc(exec.year)} Year</p>
              <div class="d-flex justify-content-center gap-2">
                <button class="btn btn-sm btn-outline-primary" onclick="viewMember(${exec.id})">View</button>
                <button class="btn btn-sm btn-outline-success" onclick="editMember(${exec.id})">Edit</button>
                <button class="btn btn-sm btn-outline-danger" onclick="deleteMember(${exec.id})">Remove</button>
              </div>
            </div>
          </div>
        </div>
      `).join('')
      : '<div class="col-12"><p class="text-muted small mb-0">No executives added yet.</p></div>';
  }

  // Desktop members table
  const tbody = document.getElementById('membersTableBody');
  if (tbody) {
    tbody.innerHTML = filtered.length
      ? filtered.map(m => `
        <tr>
          <td>
            ${m.photoUrl
              ? `<img src="${esc(m.photoUrl)}" class="rounded-circle" style="width:36px;height:36px;object-fit:cover;">`
              : `<div class="member-avatar-small">${esc(getInitials(m.name))}</div>`}
          </td>
          <td>${esc(m.memberCode)}</td>
          <td>${esc(m.name)}</td>
          <td>${esc(m.department)}</td>
          <td>${esc(m.year)}</td>
          <td>${esc(m.role)}</td>
          <td><span class="badge bg-${m.status === 'Active' ? 'success' : 'secondary'}">${esc(m.status)}</span></td>
          <td>
            <div class="btn-group btn-group-sm">
              <button class="btn btn-outline-primary" onclick="viewMember(${m.id})">View</button>
              <button class="btn btn-outline-success" onclick="editMember(${m.id})">Edit</button>
              <button class="btn btn-outline-danger" onclick="deleteMember(${m.id})">Remove</button>
            </div>
          </td>
        </tr>
      `).join('')
      : '<tr><td colspan="8" class="text-center text-muted">No members found.</td></tr>';
  }

  // Mobile card view
  const cardView = document.getElementById('membersCardView');
  if (cardView) {
    cardView.innerHTML = filtered.map(m => `
      <div class="col-12">
        <div class="card shadow-sm">
          <div class="card-body d-flex justify-content-between align-items-center">
            <div>
              <h6 class="mb-1">${esc(m.name)} <small class="text-muted">(${esc(m.memberCode)})</small></h6>
              <div class="small text-muted">${esc(m.department)} • Year ${esc(m.year)} • ${esc(m.role)}</div>
            </div>
            <div class="btn-group btn-group-sm">
              <button class="btn btn-outline-primary" onclick="viewMember(${m.id})">View</button>
              <button class="btn btn-outline-success" onclick="editMember(${m.id})">Edit</button>
            </div>
          </div>
        </div>
      </div>
    `).join('');
  }

  // Recent members on Dashboard
  const recentTbody = document.getElementById('recentMembersTable');
  if (recentTbody) {
    const recent = nonPending.slice(0, 5);
    recentTbody.innerHTML = recent.length
      ? recent.map(m => `
        <tr>
          <td>${esc(m.name)}</td>
          <td>${esc(m.department)}</td>
          <td>${esc(m.year)}</td>
          <td>${esc(m.joinDate)}</td>
          <td>
            <button class="btn btn-sm btn-outline-primary action-btn" onclick="viewMember(${m.id})">View</button>
            <button class="btn btn-sm btn-outline-success action-btn" onclick="editMember(${m.id})">Edit</button>
          </td>
        </tr>
      `).join('')
      : '<tr><td colspan="5" class="text-center text-muted">No members yet.</td></tr>';
  }
}

async function approvePendingRegistration(memberId) {
  try {
    await apiRequest(`api/members.php?id=${memberId}`, {
      method: 'PUT',
      body: JSON.stringify({ status: 'Active' })
    });
    showToast('Member approved!');
    await loadClubData(currentClubId);
    if (loggedInAdmin?.role === 'super_admin') loadSuperAdminOverview();
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

async function rejectPendingRegistration(memberId) {
  try {
    await apiRequest(`api/members.php?id=${memberId}`, { method: 'DELETE' });
    showToast('Registration rejected.');
    await loadClubData(currentClubId);
    if (loggedInAdmin?.role === 'super_admin') loadSuperAdminOverview();
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

function viewMember(memberId) {
  const m = clubMembers.find(x => x.id === memberId);
  if (!m) return;
  document.getElementById('viewMemberId').textContent = m.memberCode;
  document.getElementById('viewMemberName').textContent = m.name;
  document.getElementById('viewMemberDepartment').textContent = m.department || '-';
  document.getElementById('viewMemberYear').textContent = m.year || '-';
  document.getElementById('viewMemberRole').textContent = m.role || '-';
  document.getElementById('viewMemberStatus').textContent = m.status || '-';
  document.getElementById('viewMemberEmail').textContent = m.email || '-';
  document.getElementById('viewMemberPhone').textContent = m.phone || '-';
  document.getElementById('viewMemberJoinedDate').textContent = m.joinDate || '-';
  document.getElementById('viewMemberPhoto').src = m.photoUrl || 'college-logo.jpg';
  document.getElementById('editFromViewBtn').setAttribute('data-member-id', String(m.id));
  bootstrap.Modal.getOrCreateInstance(document.getElementById('viewMemberModal')).show();
}

function editMember(memberId) {
  const m = clubMembers.find(x => x.id === memberId);
  if (!m) return;
  document.getElementById('editMemberId').value = m.id;
  document.getElementById('editMemberName').value = m.name || '';
  document.getElementById('editMemberDepartment').value = m.department || '';
  document.getElementById('editMemberYear').value = m.year || '';
  document.getElementById('editMemberRole').value = m.role || 'Member';
  document.getElementById('editMemberStatus').value = m.status || 'Active';
  document.getElementById('editMemberEmail').value = m.email || '';
  document.getElementById('editMemberPhone').value = m.phone || '';
  const photoImg = document.getElementById('editMemberPhoto');
  photoImg.src = m.photoUrl || 'college-logo.jpg';
  photoImg.dataset.pendingPhoto = m.photoUrl || '';
  bootstrap.Modal.getOrCreateInstance(document.getElementById('editMemberModal')).show();
}

function deleteMember(memberId) {
  pendingDelete = { type: 'member', id: memberId };
  document.getElementById('confirmDeleteMessage').textContent = 'Are you sure you want to remove this member?';
  bootstrap.Modal.getOrCreateInstance(document.getElementById('confirmDeleteModal')).show();
}

async function addNewMember() {
  const name = document.getElementById('newMemberName').value.trim();
  const department = document.getElementById('newMemberDepartment').value;
  const year = document.getElementById('newMemberYear').value;
  const role = document.getElementById('newMemberRole').value;
  if (!name || !department || !year || !role) {
    showToast('Please fill in all required fields', 'warning');
    return;
  }
  try {
    await apiRequest('api/members.php', {
      method: 'POST',
      body: JSON.stringify({
        adminAdd: true,
        clubSlug: currentClubId,
        name,
        department,
        year,
        role,
        status: 'Active'
      })
    });
    bootstrap.Modal.getInstance(document.getElementById('addMemberModal'))?.hide();
    document.getElementById('addMemberForm').reset();
    showToast('Member added successfully!');
    await loadClubData(currentClubId);
    if (loggedInAdmin?.role === 'super_admin') loadSuperAdminOverview();
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

async function saveMemberChanges() {
  const id = Number(document.getElementById('editMemberId').value);
  const name = document.getElementById('editMemberName').value.trim();
  const department = document.getElementById('editMemberDepartment').value;
  const year = document.getElementById('editMemberYear').value;
  const role = document.getElementById('editMemberRole').value;
  const status = document.getElementById('editMemberStatus').value;
  const email = document.getElementById('editMemberEmail').value.trim();
  const phone = document.getElementById('editMemberPhone').value.trim();
  const photoUrl = document.getElementById('editMemberPhoto')?.dataset?.pendingPhoto || null;

  if (!name || !department || !year || !role || !status) {
    showToast('Please fill in all required fields', 'warning');
    return;
  }

  try {
    await apiRequest(`api/members.php?id=${id}`, {
      method: 'PUT',
      body: JSON.stringify({ name, department, year, role, status, email, phone, photoUrl })
    });
    bootstrap.Modal.getInstance(document.getElementById('editMemberModal'))?.hide();
    showToast('Member updated successfully!');
    await loadClubData(currentClubId);
    if (loggedInAdmin?.role === 'super_admin') loadSuperAdminOverview();
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

function exportMembersCsv() {
  if (!clubMembers.length) {
    showToast('No members to export.', 'warning');
    return;
  }
  const headers = ['Code', 'Name', 'Department', 'Year', 'Role', 'Status', 'Email', 'Phone', 'Joined'];
  const rows = clubMembers.map(m => [
    m.memberCode, m.name, m.department, m.year, m.role, m.status, m.email, m.phone, m.joinDate
  ].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
  downloadCsv(`${currentClubId}_members.csv`, [headers.join(','), ...rows].join('\n'));
}

// ============================================================
// Events & Event Registrations
// ============================================================

function formatDate(dateString) {
  if (!dateString) return '-';
  const d = new Date(String(dateString).replace(' ', 'T'));
  if (isNaN(d)) return String(dateString);
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

function formatAudience(audience) {
  switch (audience) {
    case 'kec_only': return 'Only KEC Students';
    case 'outside_only': return 'Only Non-KEC Students';
    case 'both': return 'KEC & External Students';
    default: return 'All students';
  }
}

function formatEventTimeRange(startTime, endTime, fallback) {
  if (startTime && endTime) return `${startTime} - ${endTime}`;
  if (startTime) return startTime;
  return fallback || '-';
}

function renderEventsData() {
  const container = document.getElementById('eventsContainer');
  if (!container) return;

  const filtered = clubEvents.filter(evt => {
    if (eventFilterState === 'upcoming') return evt.eventStatus === 'upcoming' || evt.eventStatus === 'ongoing';
    if (eventFilterState === 'past') return evt.eventStatus === 'finished';
    return true;
  });

  if (!filtered.length) {
    container.innerHTML = '<div class="col-12"><p class="text-muted">No events found for this filter.</p></div>';
    return;
  }

  container.innerHTML = filtered.map(evt => {
    const statusClass = { upcoming: 'bg-success', ongoing: 'bg-info', finished: 'bg-secondary' }[evt.eventStatus] || 'bg-secondary';
    const statusText = (evt.eventStatus || 'upcoming').toUpperCase();
    const datePart = (evt.dateTime || '').slice(0, 10);
    const startPart = (evt.dateTime || '').slice(11, 16);
    const timeRange = formatEventTimeRange(startPart, evt.endTime, '');
    const schema = parseFormSchemaValue(evt.formSchema);
    const fieldsCount = collectAllFormFields(schema).length;

    return `
      <div class="col-md-6 col-lg-4 mb-4">
        <div class="club-card h-100">
          <div class="club-card-header d-flex justify-content-between align-items-center">
            <span>${esc(evt.title)}</span>
            <div>
              <span class="badge ${statusClass} me-1">${esc(statusText)}</span>
              <span class="publish-toggle" onclick="toggleEventPublish(${evt.id})" title="${evt.published ? 'Published' : 'Hidden'}">
                <i class="bi ${evt.published ? 'bi-eye text-success' : 'bi-eye-slash text-secondary'}"></i>
              </span>
            </div>
          </div>
          <div class="club-card-body">
            <p class="small text-muted mb-2">${esc(evt.description)}</p>
            <p class="small mb-1"><strong>Date:</strong> ${esc(formatDate(datePart))}</p>
            <p class="small mb-1"><strong>Time:</strong> ${esc(timeRange)}</p>
            <p class="small mb-1"><strong>Venue:</strong> ${esc(evt.venue || '-')}</p>
            <p class="small mb-1"><strong>Audience:</strong> ${esc(formatAudience(evt.audience))}</p>
            <p class="small mb-3"><strong>Form Fields:</strong> ${fieldsCount} • <strong>Registered:</strong> ${evt.registrationCount || 0}</p>
            <div class="d-flex flex-wrap gap-2">
              <button class="btn btn-sm btn-outline-primary flex-fill" onclick="viewEvent(${evt.id})">Details</button>
              <button class="btn btn-sm btn-outline-info flex-fill" onclick="viewEventRegistrations(${evt.id})">Registrations (${evt.registrationCount || 0})</button>
              <button class="btn btn-sm btn-outline-success flex-fill" onclick="editEvent(${evt.id})">Edit</button>
              <button class="btn btn-sm btn-outline-danger flex-fill" onclick="deleteEvent(${evt.id})">Delete</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');
}

async function toggleEventPublish(eventId) {
  const evt = clubEvents.find(e => e.id === eventId);
  if (!evt) return;
  try {
    await apiRequest(`api/events.php?id=${eventId}`, {
      method: 'PUT',
      body: JSON.stringify({ published: !evt.published })
    });
    showToast(evt.published ? 'Event unpublished.' : 'Event published!');
    await loadClubData(currentClubId);
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

function viewEvent(eventId) {
  const evt = clubEvents.find(e => e.id === eventId);
  if (!evt) return;
  const schema = parseFormSchemaValue(evt.formSchema);
  const fields = collectAllFormFields(schema);
  const fieldsList = fields.map(f => `<li class="list-group-item py-1 small">${esc(f.label)} <span class="text-muted">(${esc(getFieldTypeLabel(f.type))}${f.required ? ' • Required' : ''})</span></li>`).join('');

  const body = document.getElementById('viewEventDetailsBody');
  if (body) {
    body.innerHTML = `
      <h5 class="mb-2">${esc(evt.title)}</h5>
      <p class="text-muted">${esc(evt.description)}</p>
      <p class="mb-1"><strong>Date &amp; Time:</strong> ${esc(evt.dateTime)} ${evt.endTime ? 'to ' + esc(evt.endTime) : ''}</p>
      <p class="mb-1"><strong>Registration Due:</strong> ${esc(evt.registrationDueDate || '-')}</p>
      <p class="mb-1"><strong>Venue:</strong> ${esc(evt.venue || '-')}</p>
      <p class="mb-1"><strong>Audience:</strong> ${esc(formatAudience(evt.audience))}</p>
      <p class="mb-3"><strong>Expected Participants:</strong> ${esc(evt.expectedParticipants)}</p>
      <h6 class="small text-uppercase text-muted">Registration Form Fields</h6>
      <ul class="list-group">${fieldsList}</ul>
    `;
    bootstrap.Modal.getOrCreateInstance(document.getElementById('viewEventDetailsModal')).show();
  }
}

async function viewEventRegistrations(eventId) {
  const evt = clubEvents.find(e => e.id === eventId);
  if (!evt) return;
  try {
    const res = await apiRequest(`api/registrations.php?eventId=${eventId}`);
    const regs = res.registrations || [];
    activeViewingEventRegistrations = { event: evt, registrations: regs };

    document.getElementById('viewEventRegistrationsTitle').textContent = `Registrations: ${evt.title} (${regs.length})`;
    const container = document.getElementById('eventRegistrationsListContainer');

    if (!regs.length) {
      container.innerHTML = '<p class="text-muted mb-0">No student registrations submitted yet.</p>';
    } else {
      const schema = parseFormSchemaValue(evt.formSchema);
      const customLabels = (schema.customFields || []).map(f => f.label);
      container.innerHTML = `
        <div class="table-responsive">
          <table class="table table-sm table-striped align-middle">
            <thead>
              <tr>
                <th>Student</th>
                <th>Roll No</th>
                <th>Department</th>
                <th>Section</th>
                ${customLabels.map(l => `<th>${esc(l)}</th>`).join('')}
                <th>Submitted</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              ${regs.map(r => `
                <tr>
                  <td>${esc(r.studentName)}</td>
                  <td>${esc(r.rollNumber)}</td>
                  <td>${esc(r.department)}</td>
                  <td>${esc(r.classSection)}</td>
                  ${customLabels.map(l => `<td>${esc(r.answers?.[l] ?? '-')}</td>`).join('')}
                  <td class="small text-muted">${esc(r.submittedAt)}</td>
                  <td><button class="btn btn-sm btn-outline-danger" onclick="deleteEventRegistration(${r.id}, ${evt.id})"><i class="bi bi-trash"></i></button></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    }
    bootstrap.Modal.getOrCreateInstance(document.getElementById('viewEventRegistrationsModal')).show();
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

async function deleteEventRegistration(regId, eventId) {
  try {
    await apiRequest(`api/registrations.php?id=${regId}`, { method: 'DELETE' });
    showToast('Registration removed.');
    await loadClubData(currentClubId);
    await viewEventRegistrations(eventId);
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

function exportEventRegistrationsCsv() {
  const { event, registrations } = activeViewingEventRegistrations;
  if (!event || !registrations.length) {
    showToast('No registrations to export.', 'warning');
    return;
  }
  const schema = parseFormSchemaValue(event.formSchema);
  const customLabels = (schema.customFields || []).map(f => f.label);
  const headers = ['Student Name', 'Roll Number', 'Department', 'Section', ...customLabels, 'Submitted At'];
  const rows = registrations.map(r => [
    r.studentName, r.rollNumber, r.department, r.classSection,
    ...customLabels.map(l => r.answers?.[l] ?? ''),
    r.submittedAt
  ].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','));
  downloadCsv(`event_${event.id}_registrations.csv`, [headers.join(','), ...rows].join('\n'));
}

function editEvent(eventId) {
  const evt = clubEvents.find(e => e.id === eventId);
  if (!evt) return;
  document.getElementById('eventTitle').value = evt.title || '';
  document.getElementById('eventDescription').value = evt.description || '';
  document.getElementById('eventDate').value = (evt.dateTime || '').slice(0, 10);
  document.getElementById('eventStartTime').value = (evt.dateTime || '').slice(11, 16);
  document.getElementById('eventEndTime').value = evt.endTime || '';
  const dueEl = document.getElementById('eventRegDueDate');
  if (dueEl) dueEl.value = evt.registrationDueDate ? evt.registrationDueDate.slice(0, 16).replace(' ', 'T') : '';
  document.getElementById('eventAudience').value = evt.audience || 'both';
  document.getElementById('eventVenue').value = evt.venue || '';
  document.getElementById('eventParticipants').value = evt.expectedParticipants || 50;
  document.getElementById('publishEvent').checked = Boolean(evt.published);
  applyFormSchemaToUI(parseFormSchemaValue(evt.formSchema));

  document.getElementById('addEventModalLabel').textContent = 'Edit Event';
  document.getElementById('saveEventBtn').textContent = 'Update Event';
  document.getElementById('addEventModal').setAttribute('data-editing-id', String(eventId));
  bootstrap.Modal.getOrCreateInstance(document.getElementById('addEventModal')).show();
}

function deleteEvent(eventId) {
  pendingDelete = { type: 'event', id: eventId };
  document.getElementById('confirmDeleteMessage').textContent = 'Are you sure you want to delete this event and all its registrations?';
  bootstrap.Modal.getOrCreateInstance(document.getElementById('confirmDeleteModal')).show();
}

async function saveEvent() {
  const editingId = document.getElementById('addEventModal').getAttribute('data-editing-id');
  const title = document.getElementById('eventTitle').value.trim();
  const description = document.getElementById('eventDescription').value.trim();
  const date = document.getElementById('eventDate').value;
  const startTime = document.getElementById('eventStartTime').value;
  const endTime = document.getElementById('eventEndTime').value;
  const regDueRaw = document.getElementById('eventRegDueDate')?.value || '';
  const venue = document.getElementById('eventVenue').value.trim();
  const participantCount = parseInt(document.getElementById('eventParticipants').value, 10);
  const audience = document.getElementById('eventAudience').value;
  const published = document.getElementById('publishEvent').checked;
  const formSchema = parseFormSchemaValue(document.getElementById('eventFormSchema')?.value);

  if (!title || !description || !date || !startTime || !venue || !participantCount) {
    showToast('Please fill in all required event fields.', 'warning');
    return;
  }

  const eventDateTime = `${date}T${startTime}`;
  const registrationDueDate = regDueRaw || eventDateTime;
  const payload = {
    clubSlug: currentClubId,
    title,
    description,
    venue,
    audience,
    eventDateTime,
    endTime,
    registrationDueDate,
    expectedParticipants: participantCount,
    formSchema,
    published
  };

  try {
    if (editingId) {
      await apiRequest(`api/events.php?id=${editingId}`, { method: 'PUT', body: JSON.stringify(payload) });
      showToast('Event updated successfully!');
    } else {
      await apiRequest('api/events.php', { method: 'POST', body: JSON.stringify(payload) });
      showToast('Event created successfully!');
    }
    bootstrap.Modal.getInstance(document.getElementById('addEventModal'))?.hide();
    document.getElementById('addEventForm').reset();
    resetEventFormBuilder();
    await loadClubData(currentClubId);
    if (loggedInAdmin?.role === 'super_admin') loadSuperAdminOverview();
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

function filterEvents(filter, btnEl) {
  eventFilterState = filter || 'all';
  document.querySelectorAll('#events .btn-group .btn').forEach(b => b.classList.remove('active'));
  if (btnEl) btnEl.classList.add('active');
  renderEventsData();
}

// ============================================================
// Announcements
// ============================================================

function renderAnnouncementsData() {
  const container = document.getElementById('announcementsContainer');
  if (!container) return;
  const activeOnly = document.getElementById('showActiveOnly')?.checked;
  const items = activeOnly
    ? clubAnnouncements.filter(a => a.status === 'Active' || a.status === 'Upcoming')
    : clubAnnouncements;

  if (!items.length) {
    container.innerHTML = '<p class="text-muted">No announcements found.</p>';
    return;
  }

  container.innerHTML = items.map(a => `
    <div class="club-card mt-3">
      <div class="club-card-body">
        <div class="d-flex justify-content-between align-items-center mb-3 flex-wrap gap-2">
          <h5 class="mb-0">${esc(a.title)}</h5>
          <div>
            <span class="badge ${a.status === 'Active' ? 'bg-success' : (a.status === 'Upcoming' ? 'bg-info' : 'bg-secondary')} me-1">${esc(a.status)}</span>
            <span class="publish-toggle" onclick="toggleAnnouncementPublish(${a.id})" title="${a.published ? 'Published' : 'Hidden'}">
              <i class="bi ${a.published ? 'bi-eye text-success' : 'bi-eye-slash text-secondary'}"></i>
            </span>
          </div>
        </div>
        <p class="mb-2 announcement-content">${esc(a.content)}</p>
        <div class="d-flex justify-content-between align-items-center flex-wrap gap-2">
          <small class="text-muted">Posted: ${esc(formatDate(a.startDate))} | Expires: ${esc(formatDate(a.endDate))}</small>
          <div class="d-flex gap-2">
            <button class="btn btn-sm btn-outline-success" onclick="editAnnouncement(${a.id})">Edit</button>
            <button class="btn btn-sm btn-outline-danger" onclick="deleteAnnouncement(${a.id})">Delete</button>
          </div>
        </div>
      </div>
    </div>
  `).join('');
}

async function toggleAnnouncementPublish(id) {
  const a = clubAnnouncements.find(x => x.id === id);
  if (!a) return;
  try {
    await apiRequest(`api/announcements.php?id=${id}`, {
      method: 'PUT',
      body: JSON.stringify({ published: !a.published })
    });
    await loadClubData(currentClubId);
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

function editAnnouncement(id) {
  const a = clubAnnouncements.find(x => x.id === id);
  if (!a) return;
  document.getElementById('announcementEditingId').value = a.id;
  document.getElementById('announcementTitle').value = a.title;
  document.getElementById('announcementContent').value = a.content;
  document.getElementById('announcementStart').value = a.startDate;
  document.getElementById('announcementEnd').value = a.endDate;
  document.getElementById('publishAnnouncement').checked = Boolean(a.published);
  document.getElementById('publishAnnouncementBtn').textContent = 'Update Announcement';
  document.getElementById('announcementModalLabel').textContent = 'Edit Announcement';
  bootstrap.Modal.getOrCreateInstance(document.getElementById('announcementModal')).show();
}

function deleteAnnouncement(id) {
  pendingDelete = { type: 'announcement', id };
  document.getElementById('confirmDeleteMessage').textContent = 'Are you sure you want to delete this announcement?';
  bootstrap.Modal.getOrCreateInstance(document.getElementById('confirmDeleteModal')).show();
}

async function saveAnnouncement() {
  const editingId = document.getElementById('announcementEditingId').value;
  const title = document.getElementById('announcementTitle').value.trim();
  const content = document.getElementById('announcementContent').value.trim();
  const startDate = document.getElementById('announcementStart').value;
  const endDate = document.getElementById('announcementEnd').value;
  const published = document.getElementById('publishAnnouncement').checked;

  if (!title || !content || !startDate || !endDate) {
    showToast('Please fill in all announcement fields.', 'warning');
    return;
  }

  try {
    if (editingId) {
      await apiRequest(`api/announcements.php?id=${editingId}`, {
        method: 'PUT',
        body: JSON.stringify({ title, content, startDate, endDate, published })
      });
      showToast('Announcement updated!');
    } else {
      await apiRequest('api/announcements.php', {
        method: 'POST',
        body: JSON.stringify({ clubSlug: currentClubId, title, content, startDate, endDate, published })
      });
      showToast('Announcement published!');
    }
    bootstrap.Modal.getInstance(document.getElementById('announcementModal'))?.hide();
    document.getElementById('announcementForm').reset();
    document.getElementById('announcementEditingId').value = '';
    await loadClubData(currentClubId);
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

// ============================================================
// Gallery
// ============================================================

function renderGalleryData() {
  const container = document.getElementById('galleryContainer');
  if (!container) return;

  const items = galleryFilterState === 'all'
    ? clubGallery
    : clubGallery.filter(g => g.category === galleryFilterState);

  if (!items.length) {
    container.innerHTML = '<div class="col-12"><p class="text-muted">No gallery items found.</p></div>';
    return;
  }

  container.innerHTML = items.map(item => `
    <div class="col-md-6 col-lg-4 mb-4">
      <div class="card h-100">
        ${item.image
          ? `<img src="${esc(item.image)}" class="card-img-top" style="height:200px;object-fit:cover;" alt="${esc(item.title)}">`
          : `<div class="card-img-top bg-light d-flex align-items-center justify-content-center" style="height: 200px;"><i class="bi bi-image text-muted" style="font-size: 3rem;"></i></div>`}
        <div class="card-body">
          <span class="badge bg-light text-dark border mb-1">${esc(item.category)}</span>
          <h6 class="card-title">${esc(item.title)}</h6>
          <p class="card-text small text-muted">${esc(item.description)}</p>
          <div class="d-flex justify-content-between align-items-center">
            <small class="text-muted">${esc(formatDate(item.date))}</small>
            <div class="btn-group btn-group-sm">
              <span class="publish-toggle me-2" onclick="toggleGalleryPublish(${item.id})" title="${item.published ? 'Published' : 'Hidden'}">
                <i class="bi ${item.published ? 'bi-eye text-success' : 'bi-eye-slash text-secondary'}"></i>
              </span>
              <button class="btn btn-outline-primary" onclick="editGalleryItem(${item.id})">Edit</button>
              <button class="btn btn-outline-danger" onclick="deleteGalleryItem(${item.id})">Delete</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  `).join('');
}

async function toggleGalleryPublish(id) {
  const item = clubGallery.find(g => g.id === id);
  if (!item) return;
  try {
    await apiRequest(`api/gallery.php?id=${id}`, {
      method: 'PUT',
      body: JSON.stringify({ published: !item.published })
    });
    await loadClubData(currentClubId);
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

function editGalleryItem(id) {
  const item = clubGallery.find(g => g.id === id);
  if (!item) return;
  document.getElementById('galleryEditingId').value = item.id;
  document.getElementById('galleryTitle').value = item.title;
  document.getElementById('galleryDescription').value = item.description || '';
  document.getElementById('galleryCategory').value = item.category;
  document.getElementById('galleryDate').value = item.date;
  document.getElementById('publishGallery').checked = Boolean(item.published);
  const previewWrap = document.getElementById('galleryImagePreview');
  const previewImg = document.getElementById('galleryPreviewImg');
  if (item.image) {
    previewImg.src = item.image;
    previewImg.dataset.pendingImage = item.image;
    previewWrap.style.display = 'block';
  } else {
    previewWrap.style.display = 'none';
    previewImg.dataset.pendingImage = '';
  }
  document.getElementById('galleryModalLabel').textContent = 'Edit Gallery Item';
  document.getElementById('saveGalleryBtn').innerHTML = '<i class="bi bi-save me-1"></i>Update Image';
  bootstrap.Modal.getOrCreateInstance(document.getElementById('galleryModal')).show();
}

function deleteGalleryItem(id) {
  pendingDelete = { type: 'gallery', id };
  document.getElementById('confirmDeleteMessage').textContent = 'Are you sure you want to delete this gallery item?';
  bootstrap.Modal.getOrCreateInstance(document.getElementById('confirmDeleteModal')).show();
}

async function saveGalleryItem() {
  const editingId = document.getElementById('galleryEditingId').value;
  const title = document.getElementById('galleryTitle').value.trim();
  const description = document.getElementById('galleryDescription').value.trim();
  const category = document.getElementById('galleryCategory').value;
  const date = document.getElementById('galleryDate').value;
  const published = document.getElementById('publishGallery').checked;
  const image = document.getElementById('galleryPreviewImg')?.dataset?.pendingImage || null;

  if (!title || !category || !date) {
    showToast('Please fill in title, category, and date.', 'warning');
    return;
  }

  try {
    if (editingId) {
      await apiRequest(`api/gallery.php?id=${editingId}`, {
        method: 'PUT',
        body: JSON.stringify({ title, description, category, date, published, image })
      });
      showToast('Gallery item updated!');
    } else {
      await apiRequest('api/gallery.php', {
        method: 'POST',
        body: JSON.stringify({ clubSlug: currentClubId, title, description, category, date, published, image })
      });
      showToast('Gallery item added!');
    }
    bootstrap.Modal.getInstance(document.getElementById('galleryModal'))?.hide();
    document.getElementById('galleryForm').reset();
    document.getElementById('galleryImagePreview').style.display = 'none';
    document.getElementById('galleryPreviewImg').dataset.pendingImage = '';
    await loadClubData(currentClubId);
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

function filterGallery(filter, btnEl) {
  galleryFilterState = filter || 'all';
  document.querySelectorAll('#galleryFilterGroup .btn').forEach(b => b.classList.remove('active'));
  if (btnEl) btnEl.classList.add('active');
  renderGalleryData();
}

// ============================================================
// Club Info, Settings, & Delete Dispatcher
// ============================================================

async function saveClubInfo() {
  if (!currentClubObj) return;
  try {
    const payload = {
      name: document.getElementById('clubName').value.trim(),
      description: document.getElementById('clubDescription').value.trim(),
      email: document.getElementById('clubEmail').value.trim(),
      facultyCoordinator: document.getElementById('facultyCoordinator').value.trim(),
      facultyPhone: document.getElementById('facultyCoordinatorPhone').value.trim(),
      facultyDepartment: document.getElementById('facultyCoordinatorDepartment').value.trim(),
      facultyPhoto: document.getElementById('facultyPhotoImg')?.dataset?.currentPhoto || null,
      studentCoordinator: document.getElementById('studentCoordinator').value.trim(),
      studentPhone: document.getElementById('studentCoordinatorPhone').value.trim(),
      studentDepartment: document.getElementById('studentCoordinatorDepartment').value.trim(),
      studentPhoto: document.getElementById('studentPhotoImg')?.dataset?.currentPhoto || null,
      facebookUrl: document.getElementById('facebookLink').value.trim(),
      instagramUrl: document.getElementById('instagramLink').value.trim(),
      linkedinUrl: document.getElementById('linkedinLink').value.trim(),
      published: document.getElementById('publishClubInfo').checked
    };
    const res = await apiRequest(`api/clubs.php?id=${currentClubObj.id}`, {
      method: 'PUT',
      body: JSON.stringify(payload)
    });
    currentClubObj = res.club;
    updateClubUI(currentClubObj);
    updateDashboardStats();
    showToast('Club information saved!');
    if (loggedInAdmin?.role === 'super_admin') loadSuperAdminOverview();
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

async function saveSettings() {
  const name = document.getElementById('adminName').value.trim();
  const email = document.getElementById('adminEmail').value.trim();
  const currentPassword = document.getElementById('currentPassword').value;
  const newPassword = document.getElementById('newPassword').value;
  const confirmPassword = document.getElementById('confirmPassword').value;

  if (newPassword && newPassword !== confirmPassword) {
    showToast('New passwords do not match.', 'warning');
    return;
  }

  try {
    const adminRes = await apiRequest('api/admin.php', {
      method: 'PUT',
      body: JSON.stringify({ name, email, currentPassword, newPassword })
    });
    if (adminRes.admin) {
      loggedInAdmin = adminRes.admin;
      setCurrentAdmin(adminRes.admin);
      updateAdminHeader(adminRes.admin);
    }

    if (currentClubObj) {
      const autoApproveMembers = document.getElementById('autoApproveMembers').value === 'yes';
      const maxMembers = parseInt(document.getElementById('maxMembers').value, 10) || 200;
      await apiRequest(`api/clubs.php?id=${currentClubObj.id}`, {
        method: 'PUT',
        body: JSON.stringify({ autoApproveMembers, maxMembers })
      });
    }

    document.getElementById('currentPassword').value = '';
    document.getElementById('newPassword').value = '';
    document.getElementById('confirmPassword').value = '';
    showToast('Settings saved successfully!');
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

async function confirmDelete() {
  try {
    if (pendingDelete.type === 'member') {
      await apiRequest(`api/members.php?id=${pendingDelete.id}`, { method: 'DELETE' });
    } else if (pendingDelete.type === 'event') {
      await apiRequest(`api/events.php?id=${pendingDelete.id}`, { method: 'DELETE' });
    } else if (pendingDelete.type === 'announcement') {
      await apiRequest(`api/announcements.php?id=${pendingDelete.id}`, { method: 'DELETE' });
    } else if (pendingDelete.type === 'gallery') {
      await apiRequest(`api/gallery.php?id=${pendingDelete.id}`, { method: 'DELETE' });
    } else if (pendingDelete.type === 'admin_user') {
      await apiRequest(`api/admin-users.php?id=${pendingDelete.id}`, { method: 'DELETE' });
      await loadAdminUsers();
      bootstrap.Modal.getInstance(document.getElementById('confirmDeleteModal'))?.hide();
      showToast('Admin account deleted.');
      pendingDelete = { type: '', id: '' };
      return;
    } else if (pendingDelete.type === 'club') {
      await apiRequest(`api/clubs.php?id=${pendingDelete.id}`, { method: 'DELETE' });
      await fetchAllClubs();
      populateClubDropdowns();
      await loadSuperAdminOverview();
      bootstrap.Modal.getInstance(document.getElementById('confirmDeleteModal'))?.hide();
      showToast('Club deleted.');
      pendingDelete = { type: '', id: '' };
      return;
    }

    bootstrap.Modal.getInstance(document.getElementById('confirmDeleteModal'))?.hide();
    pendingDelete = { type: '', id: '' };
    showToast('Deleted successfully.');
    await loadClubData(currentClubId);
    if (loggedInAdmin?.role === 'super_admin') loadSuperAdminOverview();
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

// ============================================================
// Super Admin Overview, Club Creation, Admin Accounts, Messages
// ============================================================

async function loadSuperAdminOverview() {
  if (!loggedInAdmin || loggedInAdmin.role !== 'super_admin') return;

  try {
    const [clubsRes, membersRes, eventsRes] = await Promise.all([
      apiRequest('api/clubs.php'),
      apiRequest('api/members.php'),
      apiRequest('api/events.php')
    ]);
    allClubs = clubsRes.clubs || [];
    const allMembers = membersRes.members || [];
    const allEvents = eventsRes.events || [];

    const totalClubsEl = document.getElementById('totalClubsCount');
    const totalMembersEl = document.getElementById('totalMembersAcrossClubs');
    const upcomingEventsEl = document.getElementById('upcomingEventsAcrossClubs');
    const pendingApprovalsEl = document.getElementById('pendingApprovalsAcrossClubs');
    const tableBody = document.getElementById('superAdminClubsTableBody');

    let totalActiveMembers = 0;
    let totalUpcoming = 0;
    let totalPending = 0;
    const pieData = [];

    const rowsHtml = allClubs.map(club => {
      const cMembers = allMembers.filter(m => m.clubId === club.id && m.status === 'Active');
      const cPending = allMembers.filter(m => m.clubId === club.id && m.status === 'Pending');
      const cUpcoming = allEvents.filter(e => e.clubId === club.id && (e.eventStatus === 'upcoming' || e.eventStatus === 'ongoing'));

      totalActiveMembers += cMembers.length;
      totalPending += cPending.length;
      totalUpcoming += cUpcoming.length;
      pieData.push({ name: club.name, count: cMembers.length });

      return `
        <tr>
          <td class="fw-semibold">${esc(club.name)}</td>
          <td>${cMembers.length}</td>
          <td>${cUpcoming.length}</td>
          <td>${club.published ? '<span class="badge bg-success">Yes</span>' : '<span class="badge bg-secondary">No</span>'}</td>
          <td>
            <div class="btn-group btn-group-sm">
              <button class="btn btn-outline-primary" onclick="openClubDashboardFromSuperAdmin('${esc(club.slug)}')">Open</button>
              <button class="btn btn-outline-danger" onclick="deleteClubConfirm(${club.id}, '${esc(club.name)}')">Delete</button>
            </div>
          </td>
        </tr>
      `;
    }).join('');

    if (tableBody) tableBody.innerHTML = rowsHtml || '<tr><td colspan="5" class="text-center text-muted">No clubs found.</td></tr>';
    if (totalClubsEl) totalClubsEl.textContent = allClubs.length;
    if (totalMembersEl) totalMembersEl.textContent = totalActiveMembers;
    if (upcomingEventsEl) upcomingEventsEl.textContent = totalUpcoming;
    if (pendingApprovalsEl) pendingApprovalsEl.textContent = totalPending;

    const pieCanvas = document.getElementById('clubsMembersPie');
    if (pieCanvas && window.Chart) {
      const ctx = pieCanvas.getContext('2d');
      if (pieCanvas._membersChart) pieCanvas._membersChart.destroy();
      pieCanvas._membersChart = new Chart(ctx, {
        type: 'pie',
        data: {
          labels: pieData.map(c => c.name),
          datasets: [{
            data: pieData.map(c => c.count),
            backgroundColor: [
              '#0d6efd', '#198754', '#ffc107', '#dc3545', '#6f42c1',
              '#20c997', '#fd7e14', '#0dcaf0', '#6610f2', '#adb5bd',
              '#1982c4', '#8ac926', '#ff595e', '#6a4c93'
            ]
          }]
        },
        options: { plugins: { legend: { display: true, position: 'bottom' } } }
      });
    }
  } catch (err) {
    console.error('Super Admin overview error:', err);
  }
}

function openClubDashboardFromSuperAdmin(clubSlug) {
  loadClubData(clubSlug);
  switchToTab('#dashboard');
  coordinatorDashboardEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function deleteClubConfirm(clubId, clubName) {
  pendingDelete = { type: 'club', id: clubId };
  document.getElementById('confirmDeleteMessage').textContent = `Delete club "${clubName}" and all its events, members, announcements, and gallery items?`;
  bootstrap.Modal.getOrCreateInstance(document.getElementById('confirmDeleteModal')).show();
}

async function saveNewClub() {
  const name = document.getElementById('newClubNameInput').value.trim();
  const slug = document.getElementById('newClubSlugInput').value.trim().toLowerCase();
  const email = document.getElementById('newClubEmailInput').value.trim();
  const description = document.getElementById('newClubDescInput').value.trim();
  const facultyCoordinator = document.getElementById('newClubFacultyInput').value.trim();
  const studentCoordinator = document.getElementById('newClubStudentInput').value.trim();

  if (!name || !slug) {
    showToast('Club name and slug are required.', 'warning');
    return;
  }

  try {
    await apiRequest('api/clubs.php', {
      method: 'POST',
      body: JSON.stringify({ name, slug, email, description, facultyCoordinator, studentCoordinator, published: true })
    });
    bootstrap.Modal.getInstance(document.getElementById('addClubModal'))?.hide();
    document.getElementById('addClubForm').reset();
    showToast('Club created successfully!');
    await fetchAllClubs();
    populateClubDropdowns();
    await loadSuperAdminOverview();
  } catch (err) {
    showToast(err.message, 'danger');
  }
}

async function loadAdminUsers() {
  if (!loggedInAdmin || loggedInAdmin.role !== 'super_admin') return;
  const tbody = document.getElementById('adminUsersTableBody');
  const badge = document.getElementById('adminUsersCountBadge');
  try {
    const res = await apiRequest('api/admin-users.php');
    adminUsers = res.admins || [];
    if (badge) badge.textContent = `${adminUsers.length} admin${adminUsers.length === 1 ? '' : 's'}`;
    if (tbody) {
      tbody.innerHTML = adminUsers.length
        ? adminUsers.map(u => `
          <tr>
            <td>${esc(u.email)}</td>
            <td>${esc(u.name)}</td>
            <td><span class="badge ${u.role === 'super_admin' ? 'bg-danger' : 'bg-primary'}">${u.role === 'super_admin' ? 'Super Admin' : 'Coordinator'}</span></td>
            <td>${esc(u.club || '-')}</td>
            <td class="small text-muted">${esc((u.createdAt || '').slice(0, 10))}</td>
            <td class="text-end">
              ${u.id === loggedInAdmin.id
                ? '<span class="badge bg-light text-dark">You</span>'
                : `<button class="btn btn-sm btn-outline-danger" onclick="deleteAdminUser(${u.id})"><i class="bi bi-trash"></i></button>`}
            </td>
          </tr>
        `).join('')
        : '<tr><td colspan="6" class="text-center text-muted">No admin accounts found.</td></tr>';
    }
  } catch (err) {
    if (tbody) tbody.innerHTML = `<tr><td colspan="6" class="text-center text-danger">${esc(err.message)}</td></tr>`;
  }
}

function deleteAdminUser(id) {
  pendingDelete = { type: 'admin_user', id };
  document.getElementById('confirmDeleteMessage').textContent = 'Delete this admin account?';
  bootstrap.Modal.getOrCreateInstance(document.getElementById('confirmDeleteModal')).show();
}

async function createAdminUser(e) {
  e.preventDefault();
  const alertEl = document.getElementById('adminUsersAlert');
  const email = document.getElementById('newAdminEmail').value.trim();
  const name = document.getElementById('newAdminName').value.trim();
  const password = document.getElementById('newAdminPassword').value;
  const role = document.getElementById('newAdminRole').value;
  const club = role === 'super_admin' ? '' : document.getElementById('newAdminClub').value;

  try {
    await apiRequest('api/admin-users.php', {
      method: 'POST',
      body: JSON.stringify({ email, name, password, role, club })
    });
    if (alertEl) {
      alertEl.className = 'alert alert-success';
      alertEl.textContent = `Admin account created for ${email}`;
      alertEl.classList.remove('d-none');
      setTimeout(() => alertEl.classList.add('d-none'), 4000);
    }
    document.getElementById('createAdminForm').reset();
    document.getElementById('newAdminClub').disabled = false;
    await loadAdminUsers();
  } catch (err) {
    if (alertEl) {
      alertEl.className = 'alert alert-danger';
      alertEl.textContent = err.message;
      alertEl.classList.remove('d-none');
    }
  }
}

async function sendSuperAdminMessage() {
  const clubSlug = document.getElementById('superAdminMessageClub')?.value;
  const subject = document.getElementById('superAdminMessageSubject')?.value.trim();
  const body = document.getElementById('superAdminMessageBody')?.value.trim();
  const statusEl = document.getElementById('superAdminMessageStatus');
  const mailLink = document.getElementById('superAdminMailLink');

  if (!clubSlug || !subject || !body) {
    if (statusEl) statusEl.textContent = 'Please choose a club and fill subject and message.';
    return;
  }

  try {
    await apiRequest('api/messages.php', {
      method: 'POST',
      body: JSON.stringify({ clubSlug, subject, body })
    });
    if (statusEl) statusEl.textContent = 'Message sent to coordinator dashboard.';
    if (mailLink) {
      const club = allClubs.find(c => c.slug === clubSlug);
      mailLink.href = `mailto:${encodeURIComponent(club?.email || '')}?subject=${encodeURIComponent('[Clubs] ' + subject)}&body=${encodeURIComponent(body)}`;
    }
    document.getElementById('superAdminMessageSubject').value = '';
    document.getElementById('superAdminMessageBody').value = '';
    if (clubSlug === currentClubId) await loadClubData(currentClubId);
  } catch (err) {
    if (statusEl) statusEl.textContent = err.message;
  }
}

function renderCoordinatorMessages() {
  const container = document.getElementById('coordinatorMessagesContainer');
  if (!container) return;
  if (!clubMessages.length) {
    container.innerHTML = '<p class="text-muted mb-0 small">No messages yet.</p>';
    return;
  }
  container.innerHTML = clubMessages.map(msg => `
    <div class="mb-2 p-2 border rounded bg-light">
      <div class="d-flex justify-content-between">
        <strong class="small">${esc(msg.subject)}</strong>
        <small class="text-muted">${esc(msg.timestamp)}</small>
      </div>
      <p class="mb-0 small">${esc(msg.body)}</p>
    </div>
  `).join('');
}

// ============================================================
// Utilities & Event Listeners
// ============================================================

function switchToTab(tabId) {
  const tabLink = document.querySelector(`.nav-pills .nav-link[href="${tabId}"]`);
  if (tabLink) {
    document.querySelectorAll('.nav-pills .nav-link').forEach(i => i.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('show', 'active'));
    tabLink.classList.add('active');
    document.querySelector(tabId)?.classList.add('show', 'active');
  }
}

function viewPublicPage() {
  if (!currentClubObj) {
    window.open(`club.html?slug=${encodeURIComponent(currentClubId)}`, '_blank');
    return;
  }
  const url = currentClubObj.pageUrl || `club.html?slug=${encodeURIComponent(currentClubId)}`;
  window.open(url, '_blank');
}

function downloadCsv(filename, csvText) {
  const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function setupEventListeners() {
  document.getElementById('clubSelector')?.addEventListener('change', function() {
    loadClubData(this.value);
  });

  document.getElementById('clubInfoForm')?.addEventListener('submit', e => {
    e.preventDefault();
    saveClubInfo();
  });

  document.getElementById('settingsForm')?.addEventListener('submit', e => {
    e.preventDefault();
    saveSettings();
  });

  document.getElementById('resetSettingsBtn')?.addEventListener('click', () => {
    document.getElementById('settingsForm')?.reset();
    updateAdminHeader(loggedInAdmin);
  });

  document.getElementById('saveNewMemberBtn')?.addEventListener('click', addNewMember);
  document.getElementById('saveMemberBtn')?.addEventListener('click', saveMemberChanges);
  document.getElementById('saveEventBtn')?.addEventListener('click', saveEvent);
  document.getElementById('publishAnnouncementBtn')?.addEventListener('click', saveAnnouncement);
  document.getElementById('saveGalleryBtn')?.addEventListener('click', saveGalleryItem);
  document.getElementById('confirmDeleteBtn')?.addEventListener('click', confirmDelete);
  document.getElementById('exportMembersBtn')?.addEventListener('click', exportMembersCsv);
  document.getElementById('exportEventRegsCsvBtn')?.addEventListener('click', exportEventRegistrationsCsv);

  document.getElementById('searchMembers')?.addEventListener('input', renderMembersData);
  document.getElementById('filterRole')?.addEventListener('change', renderMembersData);
  document.getElementById('showActiveOnly')?.addEventListener('change', renderAnnouncementsData);

  document.getElementById('editFromViewBtn')?.addEventListener('click', function() {
    const id = Number(this.getAttribute('data-member-id'));
    bootstrap.Modal.getInstance(document.getElementById('viewMemberModal'))?.hide();
    if (id) editMember(id);
  });

  // Member photo upload in Edit modal
  document.getElementById('changeEditMemberPhoto')?.addEventListener('click', () => {
    document.getElementById('editMemberPhotoInput')?.click();
  });
  document.getElementById('editMemberPhotoInput')?.addEventListener('change', async function() {
    if (this.files?.[0]) {
      const dataUrl = await readImageAsDataUrl(this.files[0], 300);
      const img = document.getElementById('editMemberPhoto');
      img.src = dataUrl;
      img.dataset.pendingPhoto = dataUrl;
    }
  });

  // Coordinator photo uploads
  document.getElementById('facultyCoordinatorPhoto')?.addEventListener('change', async function() {
    if (this.files?.[0]) {
      const dataUrl = await readImageAsDataUrl(this.files[0], 320);
      setCoordinatorPhotoPreview('faculty', dataUrl);
    }
  });
  document.getElementById('removeFacultyPhoto')?.addEventListener('click', () => {
    document.getElementById('facultyCoordinatorPhoto').value = '';
    setCoordinatorPhotoPreview('faculty', null);
  });

  document.getElementById('studentCoordinatorPhoto')?.addEventListener('change', async function() {
    if (this.files?.[0]) {
      const dataUrl = await readImageAsDataUrl(this.files[0], 320);
      setCoordinatorPhotoPreview('student', dataUrl);
    }
  });
  document.getElementById('removeStudentPhoto')?.addEventListener('click', () => {
    document.getElementById('studentCoordinatorPhoto').value = '';
    setCoordinatorPhotoPreview('student', null);
  });

  // Gallery image upload preview
  document.getElementById('galleryImage')?.addEventListener('change', async function() {
    if (this.files?.[0]) {
      const dataUrl = await readImageAsDataUrl(this.files[0], 800);
      const previewImg = document.getElementById('galleryPreviewImg');
      previewImg.src = dataUrl;
      previewImg.dataset.pendingImage = dataUrl;
      document.getElementById('galleryImagePreview').style.display = 'block';
    }
  });

  // Super Admin controls
  document.getElementById('superAdminMessageForm')?.addEventListener('submit', e => {
    e.preventDefault();
    sendSuperAdminMessage();
  });
  document.getElementById('superAdminRefreshBtn')?.addEventListener('click', loadSuperAdminOverview);
  document.getElementById('createAdminForm')?.addEventListener('submit', createAdminUser);
  document.getElementById('newAdminRole')?.addEventListener('change', function() {
    const clubSelect = document.getElementById('newAdminClub');
    if (clubSelect) {
      const isSuper = this.value === 'super_admin';
      clubSelect.disabled = isSuper;
      clubSelect.required = !isSuper;
      if (isSuper) clubSelect.value = '';
    }
  });
  document.getElementById('generateAdminPasswordBtn')?.addEventListener('click', () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#';
    let pwd = '';
    for (let i = 0; i < 10; i++) pwd += chars[Math.floor(Math.random() * chars.length)];
    document.getElementById('newAdminPassword').value = pwd;
  });

  // Add Club modal
  document.getElementById('openAddClubModalBtn')?.addEventListener('click', () => {
    document.getElementById('addClubForm')?.reset();
    bootstrap.Modal.getOrCreateInstance(document.getElementById('addClubModal')).show();
  });
  document.getElementById('newClubNameInput')?.addEventListener('input', function() {
    const slugInput = document.getElementById('newClubSlugInput');
    if (slugInput && !slugInput.dataset.touched) {
      slugInput.value = this.value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    }
  });
  document.getElementById('newClubSlugInput')?.addEventListener('input', function() {
    this.dataset.touched = '1';
  });
  document.getElementById('saveNewClubBtn')?.addEventListener('click', saveNewClub);

  // Action buttons
  document.getElementById('addMemberBtn')?.addEventListener('click', () => {
    bootstrap.Modal.getOrCreateInstance(document.getElementById('addMemberModal')).show();
  });
  document.getElementById('addExecutiveBtn')?.addEventListener('click', () => {
    document.getElementById('newMemberRole').value = 'Executive';
    bootstrap.Modal.getOrCreateInstance(document.getElementById('addMemberModal')).show();
  });

  const openNewEventModal = () => {
    document.getElementById('addEventModalLabel').textContent = 'Add New Event';
    document.getElementById('saveEventBtn').textContent = 'Create Event';
    document.getElementById('addEventModal').removeAttribute('data-editing-id');
    document.getElementById('addEventForm').reset();
    resetEventFormBuilder();
    bootstrap.Modal.getOrCreateInstance(document.getElementById('addEventModal')).show();
  };
  document.getElementById('addEventBtn')?.addEventListener('click', openNewEventModal);
  document.getElementById('quickAddEventBtn')?.addEventListener('click', openNewEventModal);
  document.getElementById('manageEventsBtn')?.addEventListener('click', () => window.open('events.html', '_blank'));

  const openNewAnnModal = () => {
    document.getElementById('announcementEditingId').value = '';
    document.getElementById('announcementForm').reset();
    document.getElementById('publishAnnouncementBtn').textContent = 'Publish Announcement';
    document.getElementById('announcementModalLabel').textContent = 'Create New Announcement';
    bootstrap.Modal.getOrCreateInstance(document.getElementById('announcementModal')).show();
  };
  document.getElementById('createAnnouncementBtn')?.addEventListener('click', openNewAnnModal);
  document.getElementById('sendAnnouncementBtn')?.addEventListener('click', openNewAnnModal);

  document.getElementById('uploadGalleryBtn')?.addEventListener('click', () => {
    document.getElementById('galleryEditingId').value = '';
    document.getElementById('galleryForm').reset();
    document.getElementById('galleryImagePreview').style.display = 'none';
    document.getElementById('galleryPreviewImg').dataset.pendingImage = '';
    document.getElementById('galleryModalLabel').textContent = 'Upload Image';
    document.getElementById('saveGalleryBtn').innerHTML = '<i class="bi bi-upload me-1"></i>Publish Image';
    bootstrap.Modal.getOrCreateInstance(document.getElementById('galleryModal')).show();
  });

  document.getElementById('viewPublicPageBtn')?.addEventListener('click', viewPublicPage);
  document.getElementById('updateClubInfoBtn')?.addEventListener('click', () => switchToTab('#club-info'));

  document.querySelectorAll('#events .btn-group .btn').forEach(btn => {
    btn.addEventListener('click', function() {
      filterEvents(this.getAttribute('data-filter'), this);
    });
  });

  document.querySelectorAll('#galleryFilterGroup .btn').forEach(btn => {
    btn.addEventListener('click', function() {
      filterGallery(this.getAttribute('data-filter'), this);
    });
  });
}
