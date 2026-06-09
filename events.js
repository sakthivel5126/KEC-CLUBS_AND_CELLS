const CLUB_STORAGE_PREFIX = 'club_';
const LEGACY_EVENTS_KEY = 'kec.events.list.v1';

function readLegacyEvents() {
  try {
    const raw = localStorage.getItem(LEGACY_EVENTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch (error) {
    console.error('Failed to read legacy events from localStorage', error);
    return [];
  }
}

function readClubEvents() {
  const events = [];
  Object.keys(localStorage)
    .filter(key => key.startsWith(CLUB_STORAGE_PREFIX) && key.endsWith('_data'))
    .forEach(key => {
      try {
        const data = JSON.parse(localStorage.getItem(key));
        if (data?.events && Array.isArray(data.events)) {
          const clubName = data.name || key.replace(CLUB_STORAGE_PREFIX, '').split('_')[0];
          data.events.forEach(evt => {
            events.push({
              ...evt,
              clubName,
              isClubEvent: true
            });
          });
        }
      } catch (error) {
        console.warn('Skipping malformed club data entry', key, error);
      }
    });
  return events;
}

function getAllEventsForPublicView() {
  const combined = [...readLegacyEvents(), ...readClubEvents()];
  return combined
    .map(event => normalizeEvent(event))
    .filter(evt => evt.published !== false);
}

function normalizeEvent(eventData) {
  if (!eventData) return eventData;
  const normalized = { ...eventData };
  normalized.id = normalized.id || eventData.event_id || eventData.eventId || `evt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  normalized.clubName = normalized.clubName || normalized.club_name || '';
  normalized.name = normalized.name || normalized.event_name || normalized.title || '';
  normalized.description = normalized.description || '';

  if (!normalized.dateTime) {
    const datePart = normalized.event_datetime || normalized.eventDateTime || normalized.date || '';
    const timePart = normalized.time || '';
    normalized.dateTime = timePart ? `${datePart}T${timePart}` : datePart;
  }

  normalized.registrationDueDate = normalized.registrationDueDate || normalized.registration_due || normalized.registrationDue || normalized.registrationDeadline || normalized.dateTime || '';
  normalized.registrationUrl = normalized.registrationUrl || normalized.registration_url || normalized.registrationLink || '';

  normalized.eventStatus = normalized.eventStatus || calculateEventStatus(normalized.dateTime, normalized.registrationDueDate);
  normalized.registrationStatus = normalized.registrationStatus || calculateRegistrationStatus(normalized.registrationDueDate);
  return normalized;
}

function calculateEventStatus(eventDateTime, registrationDueDate) {
  const now = new Date();
  const eventDate = new Date(eventDateTime);
  const regDueDate = new Date(registrationDueDate);

  if (!isNaN(regDueDate) && now > regDueDate) {
    return 'finished';
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const eventDay = new Date(eventDate);
  eventDay.setHours(0, 0, 0, 0);

  if (!isNaN(eventDay) && today.getTime() === eventDay.getTime()) {
    return 'ongoing';
  }

  if (!isNaN(eventDate) && now > eventDate) {
    return 'finished';
  }

  return 'upcoming';
}

function calculateRegistrationStatus(registrationDueDate) {
  const now = new Date();
  const regDueDate = new Date(registrationDueDate);
  if (!isNaN(regDueDate) && now > regDueDate) {
    return 'closed';
  }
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

function renderEventsTable() {
  const tbody = document.getElementById('eventsTbody');
  if (!tbody) return;

  const events = getAllEventsForPublicView();

  events.sort((a, b) => {
    const priorityA = getStatusPriority(a.eventStatus);
    const priorityB = getStatusPriority(b.eventStatus);
    if (priorityA !== priorityB) return priorityA - priorityB;
    return new Date(a.dateTime) - new Date(b.dateTime);
  });

  if (!events.length) {
    tbody.innerHTML = '<tr><td colspan="11" class="text-center text-muted">No events available right now.</td></tr>';
    return;
  }

  tbody.innerHTML = events.map(evt => {
    const eventDate = evt.dateTime ? new Date(evt.dateTime) : null;
    const regDate = evt.registrationDueDate ? new Date(evt.registrationDueDate) : null;
    const eventDateStr = eventDate && !isNaN(eventDate) ? eventDate.toLocaleDateString() : '-';
    const eventTimeStr = eventDate && !isNaN(eventDate) ? eventDate.toLocaleTimeString() : '-';
    const regDateText = regDate && !isNaN(regDate) ? regDate.toLocaleString() : (evt.registrationDueDate || '-');
    const audienceText = getAudienceLabel(evt.audience);

    return `
      <tr>
        <td>${evt.clubName || '-'}</td>
        <td>${evt.name || '-'}</td>
        <td>${evt.description || '-'}</td>
        <td>${eventDateStr}</td>
        <td>${eventTimeStr}</td>
        <td>${regDateText}</td>
        <td><span class="${getEventStatusColor(evt.eventStatus)}">${(evt.eventStatus || '-').toUpperCase()}</span></td>
        <td><span class="${getRegistrationStatusColor(evt.registrationStatus)}">${(evt.registrationStatus || '-').toUpperCase()}</span></td>
        <td>${audienceText}</td>
        <td class="text-center">
          <button class="btn btn-sm btn-outline-primary" data-view-event="${evt.id}">View Details</button>
        </td>
        <td>
          ${evt.registrationUrl ? `<a href="${evt.registrationUrl}" target="_blank" rel="noopener" class="btn btn-sm btn-outline-primary">Register</a>` : '<span class="text-muted">N/A</span>'}
        </td>
      </tr>`;
  }).join('');

  tbody.querySelectorAll('[data-view-event]').forEach(button => {
    button.addEventListener('click', () => {
      const eventId = button.getAttribute('data-view-event');
      const eventData = events.find(e => e.id === eventId);
      if (eventData) {
        showEventDetails(eventData);
      }
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  const yearSpan = document.getElementById('year');
  if (yearSpan) yearSpan.textContent = new Date().getFullYear();
  renderEventsTable();
});

function showEventDetails(eventData) {
  const viewModalEl = document.getElementById('viewEventModal');
  if (!viewModalEl) return;

  const clubEl = document.getElementById('viewEventClub');
  const nameEl = document.getElementById('viewEventName');
  const descEl = document.getElementById('viewEventDescription');
  const dateEl = document.getElementById('viewEventDate');
  const timeEl = document.getElementById('viewEventTime');
  const regEl = document.getElementById('viewEventRegDue');
  const statusEl = document.getElementById('viewEventStatuses');
  const linkEl = document.querySelector('#viewEventRegLink a');
  const audienceEl = document.getElementById('viewEventAudience');

  if (clubEl) clubEl.textContent = eventData.clubName || '-';
  if (nameEl) nameEl.textContent = eventData.name || '-';
  if (descEl) descEl.textContent = eventData.description || '-';

  const dt = eventData.dateTime ? new Date(eventData.dateTime) : null;
  if (dateEl) dateEl.textContent = dt && !isNaN(dt) ? dt.toLocaleDateString() : '-';
  if (timeEl) timeEl.textContent = dt && !isNaN(dt) ? dt.toLocaleTimeString() : '-';

  const regDt = eventData.registrationDueDate ? new Date(eventData.registrationDueDate) : null;
  if (regEl) regEl.textContent = regDt && !isNaN(regDt) ? regDt.toLocaleString() : (eventData.registrationDueDate || '-');

  if (statusEl) statusEl.textContent = `${eventData.eventStatus?.toUpperCase() || '-'} | ${eventData.registrationStatus?.toUpperCase() || '-'}`;

  if (audienceEl) audienceEl.textContent = getAudienceLabel(eventData.audience);

  if (linkEl) {
    linkEl.href = eventData.registrationUrl || '#';
    linkEl.textContent = eventData.registrationUrl ? 'Open Form' : 'No Link';
    linkEl.classList.toggle('disabled', !eventData.registrationUrl);
  }

  const modalInstance = bootstrap.Modal.getOrCreateInstance(viewModalEl);
  modalInstance.show();
}
