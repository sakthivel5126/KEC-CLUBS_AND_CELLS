const CLUB_STORAGE_PREFIX = 'club_';
const LEGACY_EVENTS_KEY = 'kec.events.list.v1';

let cachedEvents = [];

function readLegacyEvents() {
  try {
    const raw = localStorage.getItem(LEGACY_EVENTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (error) {
    return [];
  }
}

function readClubEventsFromLocalStorage() {
  const events = [];
  Object.keys(localStorage)
    .filter(key => key.startsWith(CLUB_STORAGE_PREFIX) && key.endsWith('_data'))
    .forEach(key => {
      try {
        const data = JSON.parse(localStorage.getItem(key));
        if (data?.events && Array.isArray(data.events)) {
          const clubName = data.name || key.replace(CLUB_STORAGE_PREFIX, '').split('_')[0];
          data.events.forEach(evt => {
            events.push({ ...evt, clubName, isClubEvent: true });
          });
        }
      } catch (_) {}
    });
  return events;
}

async function fetchEventsFromApi() {
  try {
    const resp = await fetch('api/events.php?published=1', { credentials: 'include' });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok && data.success && Array.isArray(data.events)) {
      return data.events;
    }
  } catch (_) {}
  return null;
}

function normalizeEvent(eventData) {
  if (!eventData) return eventData;
  const normalized = { ...eventData };
  normalized.id = normalized.id || eventData.event_id || eventData.eventId || `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  normalized.clubName = normalized.clubName || normalized.club_name || '';
  normalized.name = normalized.title || normalized.name || normalized.event_name || '';
  normalized.description = normalized.description || '';
  normalized.venue = normalized.venue || '';

  if (!normalized.dateTime) {
    const datePart = normalized.event_datetime || normalized.eventDateTime || normalized.date || '';
    const timePart = normalized.startTime || normalized.time || '';
    normalized.dateTime = timePart ? `${datePart}T${timePart}` : datePart;
  }

  normalized.registrationDueDate = normalized.registrationDueDate || normalized.registration_due || normalized.registrationDue || normalized.registrationDeadline || normalized.dateTime || '';
  normalized.registrationUrl = normalized.registrationUrl || normalized.registration_url || normalized.registrationLink || '';

  normalized.eventStatus = normalized.eventStatus || calculateEventStatus(normalized.dateTime, normalized.registrationDueDate);
  normalized.registrationStatus = normalized.registrationStatus || calculateRegistrationStatus(normalized.registrationDueDate, normalized.dateTime);

  if (!normalized.formSchema || typeof normalized.formSchema !== 'object') {
    normalized.formSchema = { includeDefaults: true, customFields: [] };
  }
  return normalized;
}

function calculateEventStatus(eventDateTime) {
  const now = new Date();
  const eventDate = new Date(String(eventDateTime).replace(' ', 'T'));
  if (isNaN(eventDate)) return 'upcoming';

  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const eventDay = new Date(eventDate.getFullYear(), eventDate.getMonth(), eventDate.getDate()).getTime();

  if (today === eventDay) return 'ongoing';
  if (now > eventDate) return 'finished';
  return 'upcoming';
}

function calculateRegistrationStatus(registrationDueDate, eventDateTime) {
  const now = new Date();
  const regDueDate = new Date(String(registrationDueDate || eventDateTime).replace(' ', 'T'));
  if (!isNaN(regDueDate) && now > regDueDate) return 'closed';
  return 'open';
}

function getRegistrationStatusColor(status) {
  switch (status) {
    case 'open': return 'text-success fw-bold';
    case 'closed': return 'text-danger fw-bold';
    default: return 'text-muted';
  }
}

function getAudienceLabel(audience) {
  switch (audience) {
    case 'kec_only': return 'Only KEC Students';
    case 'outside_only': return 'Only Non-KEC Students';
    case 'students': return 'Students';
    case 'staff': return 'Staff';
    case 'both': return 'KEC & External Students';
    default: return 'All students';
  }
}

function getEventStatusColor(status) {
  switch (status) {
    case 'ongoing': return 'text-warning fw-bold';
    case 'upcoming': return 'text-success fw-bold';
    case 'finished': return 'text-secondary';
    default: return 'text-muted';
  }
}

function getStatusPriority(status) {
  switch (status) {
    case 'ongoing': return 1;
    case 'upcoming': return 2;
    case 'finished': return 3;
    default: return 4;
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function populateClubFilter(events) {
  const select = document.getElementById('eventsClubFilter');
  if (!select) return;
  const current = select.value;
  const clubs = [...new Set(events.map(e => e.clubName).filter(Boolean))].sort();
  select.innerHTML = '<option value="">All Clubs</option>' + clubs.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
  if (clubs.includes(current)) select.value = current;
}

function renderFilteredEvents() {
  const tbody = document.getElementById('eventsTbody');
  if (!tbody) return;

  const query = (document.getElementById('eventsSearchInput')?.value || '').trim().toLowerCase();
  const clubFilter = document.getElementById('eventsClubFilter')?.value || '';
  const statusFilter = document.getElementById('eventsStatusFilter')?.value || '';

  let events = cachedEvents.filter(evt => {
    if (clubFilter && evt.clubName !== clubFilter) return false;
    if (statusFilter && evt.eventStatus !== statusFilter) return false;
    if (query) {
      const hay = `${evt.clubName} ${evt.name} ${evt.description} ${evt.venue}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  events.sort((a, b) => {
    const pA = getStatusPriority(a.eventStatus);
    const pB = getStatusPriority(b.eventStatus);
    if (pA !== pB) return pA - pB;
    return new Date(String(a.dateTime).replace(' ', 'T')) - new Date(String(b.dateTime).replace(' ', 'T'));
  });

  if (!events.length) {
    tbody.innerHTML = '<tr><td colspan="11" class="text-center text-muted py-4">No matching events found.</td></tr>';
    return;
  }

  tbody.innerHTML = events.map(evt => {
    const eventDate = evt.dateTime ? new Date(String(evt.dateTime).replace(' ', 'T')) : null;
    const regDate = evt.registrationDueDate ? new Date(String(evt.registrationDueDate).replace(' ', 'T')) : null;
    const eventDateStr = eventDate && !isNaN(eventDate) ? eventDate.toLocaleDateString('en-IN', { year: 'numeric', month: 'short', day: 'numeric' }) : '-';
    const eventTimeStr = eventDate && !isNaN(eventDate) ? eventDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-';
    const regDateText = regDate && !isNaN(regDate) ? regDate.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : (evt.registrationDueDate || '-');
    const isClosed = evt.registrationStatus === 'closed';

    let regBtnHtml = '';
    if (evt.registrationUrl && /^https?:\/\//i.test(evt.registrationUrl)) {
      regBtnHtml = isClosed
        ? '<span class="badge bg-secondary">Closed</span>'
        : `<a href="${escapeHtml(evt.registrationUrl)}" target="_blank" rel="noopener" class="btn btn-sm btn-primary">Register</a>`;
    } else if (isClosed) {
      regBtnHtml = '<span class="badge bg-secondary">Closed</span>';
    } else {
      regBtnHtml = `<button class="btn btn-sm btn-primary" data-register-event="${escapeHtml(evt.id)}">Register</button>`;
    }

    return `
      <tr>
        <td class="fw-semibold">${escapeHtml(evt.clubName || '-')}</td>
        <td>${escapeHtml(evt.name || '-')}</td>
        <td class="small">${escapeHtml(evt.description || '-')}</td>
        <td>${escapeHtml(eventDateStr)}</td>
        <td>${escapeHtml(eventTimeStr)}</td>
        <td class="small">${escapeHtml(regDateText)}</td>
        <td><span class="${getEventStatusColor(evt.eventStatus)}">${escapeHtml((evt.eventStatus || '-').toUpperCase())}</span></td>
        <td><span class="${getRegistrationStatusColor(evt.registrationStatus)}">${escapeHtml((evt.registrationStatus || '-').toUpperCase())}</span></td>
        <td>${escapeHtml(getAudienceLabel(evt.audience))}</td>
        <td class="text-center">
          <button class="btn btn-sm btn-outline-primary" data-view-event="${escapeHtml(evt.id)}">View</button>
        </td>
        <td>${regBtnHtml}</td>
      </tr>`;
  }).join('');

  tbody.querySelectorAll('[data-view-event]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-view-event');
      const evt = cachedEvents.find(e => String(e.id) === String(id));
      if (evt) showEventDetails(evt);
    });
  });

  tbody.querySelectorAll('[data-register-event]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-register-event');
      const evt = cachedEvents.find(e => String(e.id) === String(id));
      if (evt) openEventRegistrationModal(evt);
    });
  });
}

async function loadAndRenderEvents() {
  const apiEvents = await fetchEventsFromApi();
  if (apiEvents !== null) {
    cachedEvents = apiEvents.map(normalizeEvent).filter(e => e.published !== false);
  } else {
    const localCombined = [...readLegacyEvents(), ...readClubEventsFromLocalStorage()];
    cachedEvents = localCombined.map(normalizeEvent).filter(e => e.published !== false);
  }
  populateClubFilter(cachedEvents);
  renderFilteredEvents();
}

function showEventDetails(eventData) {
  const viewModalEl = document.getElementById('viewEventModal');
  if (!viewModalEl) return;

  document.getElementById('viewEventClub').textContent = eventData.clubName || '-';
  document.getElementById('viewEventName').textContent = eventData.name || '-';
  document.getElementById('viewEventDescription').textContent = eventData.description || '-';
  const venueEl = document.getElementById('viewEventVenue');
  if (venueEl) venueEl.textContent = eventData.venue || '-';

  const dt = eventData.dateTime ? new Date(String(eventData.dateTime).replace(' ', 'T')) : null;
  document.getElementById('viewEventDate').textContent = dt && !isNaN(dt) ? dt.toLocaleDateString() : '-';
  document.getElementById('viewEventTime').textContent = dt && !isNaN(dt) ? dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '-';

  const regDt = eventData.registrationDueDate ? new Date(String(eventData.registrationDueDate).replace(' ', 'T')) : null;
  document.getElementById('viewEventRegDue').textContent = regDt && !isNaN(regDt) ? regDt.toLocaleString() : '-';
  document.getElementById('viewEventStatuses').textContent = `${(eventData.eventStatus || '-').toUpperCase()} | ${(eventData.registrationStatus || '-').toUpperCase()}`;
  document.getElementById('viewEventAudience').textContent = getAudienceLabel(eventData.audience);

  const regBtn = document.getElementById('viewModalRegisterBtn');
  if (regBtn) {
    if (eventData.registrationStatus === 'open') {
      regBtn.classList.remove('d-none');
      regBtn.onclick = () => {
        bootstrap.Modal.getInstance(viewModalEl)?.hide();
        if (eventData.registrationUrl && /^https?:\/\//i.test(eventData.registrationUrl)) {
          window.open(eventData.registrationUrl, '_blank', 'noopener');
        } else {
          openEventRegistrationModal(eventData);
        }
      };
    } else {
      regBtn.classList.add('d-none');
    }
  }

  bootstrap.Modal.getOrCreateInstance(viewModalEl).show();
}

function openEventRegistrationModal(eventData) {
  const modalEl = document.getElementById('registerEventModal');
  const fieldsContainer = document.getElementById('dynamicRegistrationFields');
  const alertEl = document.getElementById('registerEventAlert');
  if (!modalEl || !fieldsContainer) return;

  if (alertEl) alertEl.classList.add('d-none');
  document.getElementById('regModalEventId').value = eventData.id;
  document.getElementById('registerEventLabel').textContent = `Register: ${eventData.name}`;
  document.getElementById('registerEventSubtitle').textContent = `${eventData.clubName || 'Club'} • ${eventData.venue || 'KEC Campus'}`;

  const schema = eventData.formSchema || { includeDefaults: true, customFields: [] };
  const customFields = Array.isArray(schema.customFields) ? schema.customFields : [];

  let html = `
    <div class="col-md-6">
      <label class="form-label">Student Name <span class="text-danger">*</span></label>
      <input type="text" class="form-control" name="studentName" required placeholder="Full Name">
    </div>
    <div class="col-md-6">
      <label class="form-label">Roll Number <span class="text-danger">*</span></label>
      <input type="text" class="form-control" name="rollNumber" required placeholder="e.g. 23CSR001">
    </div>
    <div class="col-md-6">
      <label class="form-label">Department <span class="text-danger">*</span></label>
      <input type="text" class="form-control" name="department" required placeholder="e.g. CSE / IT / ECE">
    </div>
    <div class="col-md-6">
      <label class="form-label">Class Section <span class="text-danger">*</span></label>
      <input type="text" class="form-control" name="classSection" required placeholder="e.g. III Year - A">
    </div>
  `;

  customFields.forEach((field, idx) => {
    const fieldKey = `custom_${field.id || idx}`;
    const label = escapeHtml(field.label || `Question ${idx + 1}`);
    const reqAttr = field.required ? 'required' : '';
    const star = field.required ? ' <span class="text-danger">*</span>' : '';
    const opts = Array.isArray(field.options) ? field.options : [];

    if (field.type === 'textarea') {
      html += `<div class="col-12"><label class="form-label">${label}${star}</label><textarea class="form-control" rows="2" data-custom-label="${label}" name="${fieldKey}" ${reqAttr}></textarea></div>`;
    } else if (field.type === 'select') {
      html += `<div class="col-md-6"><label class="form-label">${label}${star}</label><select class="form-select" data-custom-label="${label}" name="${fieldKey}" ${reqAttr}><option value="">-- Select --</option>${opts.map(o => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`).join('')}</select></div>`;
    } else if (field.type === 'radio') {
      html += `<div class="col-12"><label class="form-label d-block">${label}${star}</label>${opts.map((o, oi) => `<div class="form-check form-check-inline"><input class="form-check-input" type="radio" data-custom-label="${label}" name="${fieldKey}" id="${fieldKey}_${oi}" value="${escapeHtml(o)}" ${reqAttr}><label class="form-check-label" for="${fieldKey}_${oi}">${escapeHtml(o)}</label></div>`).join('')}</div>`;
    } else if (field.type === 'checkbox') {
      html += `<div class="col-12"><label class="form-label d-block">${label}${star}</label>${opts.map((o, oi) => `<div class="form-check form-check-inline"><input class="form-check-input" type="checkbox" data-custom-checkbox="${label}" name="${fieldKey}" id="${fieldKey}_${oi}" value="${escapeHtml(o)}"><label class="form-check-label" for="${fieldKey}_${oi}">${escapeHtml(o)}</label></div>`).join('')}</div>`;
    } else {
      const inputType = field.type === 'datetime' ? 'datetime-local' : (['number', 'date', 'time'].includes(field.type) ? field.type : 'text');
      html += `<div class="col-md-6"><label class="form-label">${label}${star}</label><input type="${inputType}" class="form-control" data-custom-label="${label}" name="${fieldKey}" ${reqAttr}></div>`;
    }
  });

  fieldsContainer.innerHTML = html;
  bootstrap.Modal.getOrCreateInstance(modalEl).show();
}

async function submitDynamicRegistration() {
  const form = document.getElementById('dynamicEventRegistrationForm');
  const alertEl = document.getElementById('registerEventAlert');
  const btn = document.getElementById('submitEventRegistrationBtn');
  if (!form) return;

  if (!form.reportValidity()) return;

  const eventId = Number(document.getElementById('regModalEventId').value);
  const studentName = form.querySelector('[name="studentName"]').value.trim();
  const rollNumber = form.querySelector('[name="rollNumber"]').value.trim();
  const department = form.querySelector('[name="department"]').value.trim();
  const classSection = form.querySelector('[name="classSection"]').value.trim();

  const answers = {};
  form.querySelectorAll('[data-custom-label]').forEach(el => {
    const label = el.getAttribute('data-custom-label');
    if (el.type === 'radio') {
      if (el.checked) answers[label] = el.value;
    } else {
      answers[label] = el.value;
    }
  });

  const checkboxGroups = {};
  form.querySelectorAll('[data-custom-checkbox]').forEach(el => {
    const label = el.getAttribute('data-custom-checkbox');
    if (!checkboxGroups[label]) checkboxGroups[label] = [];
    if (el.checked) checkboxGroups[label].push(el.value);
  });
  Object.entries(checkboxGroups).forEach(([k, v]) => {
    answers[k] = v.join(', ');
  });

  btn.disabled = true;
  btn.textContent = 'Submitting...';

  try {
    const resp = await fetch('api/registrations.php', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId, studentName, rollNumber, department, classSection, answers })
    });
    const payload = await resp.json().catch(() => ({}));
    if (resp.ok && payload.success) {
      alertEl.className = 'alert alert-success';
      alertEl.textContent = payload.message || 'Registration confirmed!';
      alertEl.classList.remove('d-none');
      form.reset();
      await loadAndRenderEvents();
      setTimeout(() => {
        bootstrap.Modal.getInstance(document.getElementById('registerEventModal'))?.hide();
      }, 1500);
    } else {
      alertEl.className = 'alert alert-danger';
      alertEl.textContent = payload.message || 'Could not complete registration.';
      alertEl.classList.remove('d-none');
    }
  } catch (err) {
    alertEl.className = 'alert alert-danger';
    alertEl.textContent = 'Server unavailable. Please try again.';
    alertEl.classList.remove('d-none');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Submit Registration';
  }
}

async function initAuthButton() {
  const statusBadge = document.getElementById('authStatus');
  const authBtn = document.getElementById('authButton');
  if (!authBtn) return;

  try {
    const resp = await fetch('api/admin.php', { credentials: 'include' });
    const data = await resp.json().catch(() => ({}));
    if (resp.ok && data.success && data.admin) {
      if (statusBadge) {
        statusBadge.textContent = `Signed in: ${data.admin.name}`;
        statusBadge.className = 'badge rounded-pill bg-success';
      }
      authBtn.textContent = 'Admin Panel';
      authBtn.onclick = () => { window.location.href = 'adminpage.html'; };
      return;
    }
  } catch (_) {}

  if (statusBadge) {
    statusBadge.textContent = 'Public View';
    statusBadge.className = 'badge rounded-pill bg-secondary';
  }
  authBtn.textContent = 'Admin Sign In';
  authBtn.onclick = () => { window.location.href = 'login.html'; };
}

document.addEventListener('DOMContentLoaded', () => {
  const yearSpan = document.getElementById('year');
  if (yearSpan) yearSpan.textContent = new Date().getFullYear();

  initAuthButton();
  loadAndRenderEvents();

  document.getElementById('eventsSearchInput')?.addEventListener('input', renderFilteredEvents);
  document.getElementById('eventsClubFilter')?.addEventListener('change', renderFilteredEvents);
  document.getElementById('eventsStatusFilter')?.addEventListener('change', renderFilteredEvents);
  document.getElementById('submitEventRegistrationBtn')?.addEventListener('click', submitDynamicRegistration);
});
