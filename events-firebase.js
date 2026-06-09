// Firebase Firestore integration for events
// This replaces localStorage with cloud database

// Wait for Firebase to be available
function waitForFirebase() {
  return new Promise((resolve, reject) => {
    let attempts = 0;
    const maxAttempts = 50; // 5 seconds max wait
    
    const checkFirebase = () => {
      attempts++;
      if (window.db && window.collection && window.addDoc && window.getDocs) {
        resolve();
      } else if (attempts >= maxAttempts) {
        console.warn('Firebase not available, falling back to localStorage');
        reject(new Error('Firebase not available'));
      } else {
        setTimeout(checkFirebase, 100);
      }
    };
    
    checkFirebase();
  });
}

// Firestore operations with localStorage fallback
async function saveEventToFirestore(eventData) {
  try {
    await waitForFirebase();
    const eventsCollection = collection(window.db, 'events');
    const docRef = await addDoc(eventsCollection, {
      ...eventData,
      createdAt: new Date(),
      updatedAt: new Date()
    });
    console.log('Event saved to Firestore with ID:', docRef.id);
    return docRef.id;
  } catch (error) {
    console.warn('Firestore save failed, using localStorage fallback:', error);
    // Fallback to localStorage
    const events = JSON.parse(localStorage.getItem('kec.events.list.v1') || '[]');
    events.push({ ...eventData, id: Date.now().toString() });
    localStorage.setItem('kec.events.list.v1', JSON.stringify(events));
    return 'localStorage';
  }
}

async function loadEventsFromFirestore() {
  try {
    await waitForFirebase();
    const eventsCollection = collection(window.db, 'events');
    const q = query(eventsCollection, orderBy('createdAt', 'desc'));
    const querySnapshot = await getDocs(q);
    
    const events = [];
    querySnapshot.forEach((doc) => {
      events.push({
        id: doc.id,
        ...doc.data()
      });
    });
    
    console.log('Loaded events from Firestore:', events.length);
    return events;
  } catch (error) {
    console.warn('Firestore load failed, using localStorage fallback:', error);
    // Fallback to localStorage
    const events = JSON.parse(localStorage.getItem('kec.events.list.v1') || '[]');
    console.log('Loaded events from localStorage:', events.length);
    return events;
  }
}

// Status calculation functions (same as before)
function calculateEventStatus(eventDateTime, registrationDueDate) {
  const now = new Date();
  const eventDate = new Date(eventDateTime);
  const regDueDate = new Date(registrationDueDate);
  
  // Check if registration is still open
  if (now > regDueDate) {
    return 'finished'; // Registration closed
  }
  
  // Check if event is ongoing (same day as event)
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const eventDay = new Date(eventDate);
  eventDay.setHours(0, 0, 0, 0);
  
  if (today.getTime() === eventDay.getTime()) {
    return 'ongoing'; // Event is today
  }
  
  // Check if event has passed
  if (now > eventDate) {
    return 'finished'; // Event date passed
  }
  
  return 'upcoming'; // Future event
}

function calculateRegistrationStatus(registrationDueDate) {
  const now = new Date();
  const regDueDate = new Date(registrationDueDate);
  
  if (now > regDueDate) {
    return 'closed'; // Registration deadline passed
  }
  
  return 'open'; // Registration still open
}

function getRegistrationStatusColor(status) {
  switch(status) {
    case 'open': return 'text-success fw-bold'; // Green/Bold
    case 'closed': return 'text-danger fw-bold'; // Red/Bold
    default: return 'text-muted';
  }
}

function getEventStatusColor(status) {
  switch(status) {
    case 'ongoing': return 'text-warning fw-bold'; // Orange/Bold
    case 'upcoming': return 'text-success fw-bold'; // Green/Bold  
    case 'finished': return 'text-secondary'; // Gray
    default: return 'text-muted';
  }
}

function getStatusPriority(status) {
  switch(status) {
    case 'ongoing': return 1; // Highest priority
    case 'upcoming': return 2; // Medium priority
    case 'finished': return 3; // Lowest priority
    default: return 4;
  }
}

function renderSignedInState() {
  // Creation button is always enabled as requested
}

async function renderEventsTable() {
  const tbody = document.getElementById('eventsTbody');
  
  try {
    // Show loading state
    tbody.innerHTML = '<tr><td colspan="8" class="text-center">Loading events...</td></tr>';
    
    const events = await loadEventsFromFirestore();
    
    if (!Array.isArray(events)) {
      tbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted">No events found</td></tr>';
      return;
    }

    // Calculate status for each event and sort by priority
    events.forEach(evt => {
      if (!evt.eventStatus) {
        evt.eventStatus = calculateEventStatus(evt.dateTime, evt.registrationDueDate);
      }
      if (!evt.registrationStatus) {
        evt.registrationStatus = calculateRegistrationStatus(evt.registrationDueDate);
      }
    });

    // Sort by status priority (ongoing → upcoming → finished)
    events.sort((a, b) => {
      const priorityA = getStatusPriority(a.eventStatus);
      const priorityB = getStatusPriority(b.eventStatus);
      if (priorityA !== priorityB) return priorityA - priorityB;
      
      // If same status, sort by date
      return new Date(a.dateTime) - new Date(b.dateTime);
    });

    tbody.innerHTML = '';
    
    if (events.length === 0) {
      tbody.innerHTML = '<tr><td colspan="8" class="text-center text-muted">No events found</td></tr>';
      return;
    }
    
    events.forEach((evt) => {
      const tr = document.createElement('tr');
      const tdClub = document.createElement('td');
      const tdName = document.createElement('td');
      const tdDesc = document.createElement('td');
      const tdDate = document.createElement('td');
      const tdRegDue = document.createElement('td');
      const tdEventStatus = document.createElement('td');
      const tdRegStatus = document.createElement('td');
      const tdReg = document.createElement('td');

      tdClub.textContent = evt.clubName || '';
      tdName.textContent = evt.name;
      tdDesc.textContent = evt.description;
      
      const dt = new Date(evt.dateTime);
      tdDate.textContent = isNaN(dt.getTime()) ? evt.dateTime : dt.toLocaleString();
      
      const regDt = new Date(evt.registrationDueDate);
      tdRegDue.textContent = isNaN(regDt.getTime()) ? evt.registrationDueDate : regDt.toLocaleString();
      
      // Event Status with color coding
      tdEventStatus.innerHTML = `<span class="${getEventStatusColor(evt.eventStatus)}">${evt.eventStatus.toUpperCase()}</span>`;
      
      // Registration Status with color coding
      tdRegStatus.innerHTML = `<span class="${getRegistrationStatusColor(evt.registrationStatus)}">${evt.registrationStatus.toUpperCase()}</span>`;

      const link = document.createElement('a');
      link.href = evt.registrationUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.className = 'btn btn-sm btn-outline-primary';
      link.textContent = 'Register';
      tdReg.appendChild(link);

      tr.appendChild(tdClub);
      tr.appendChild(tdName);
      tr.appendChild(tdDesc);
      tr.appendChild(tdDate);
      tr.appendChild(tdRegDue);
      tr.appendChild(tdEventStatus);
      tr.appendChild(tdRegStatus);
      tr.appendChild(tdReg);
      tbody.appendChild(tr);
    });
  } catch (error) {
    console.error('Error rendering events:', error);
    tbody.innerHTML = '<tr><td colspan="8" class="text-center text-danger">Error loading events</td></tr>';
  }
}

function showAlert(el, type, message) {
  el.className = `alert alert-${type}`;
  el.textContent = message;
  el.classList.remove('d-none');
}

function hideAlert(el) {
  el.classList.add('d-none');
}

document.addEventListener('DOMContentLoaded', function () {
  // Footer year
  const yearSpan = document.getElementById('year');
  if (yearSpan) yearSpan.textContent = new Date().getFullYear();

  // Initial render
  renderSignedInState();
  renderEventsTable();

  // Add Done button functionality for datetime inputs
  const dateTimeInput = document.getElementById('eventDateTime');
  const doneButton = document.getElementById('dateTimeDone');
  const regDueInput = document.getElementById('registrationDueDate');
  const regDoneButton = document.getElementById('regDateDone');
  
  if (dateTimeInput && doneButton) {
    doneButton.addEventListener('click', () => {
      const next = document.getElementById('registrationDueDate');
      if (next) next.focus();
    });
    
    dateTimeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const next = document.getElementById('registrationDueDate');
        if (next) next.focus();
      }
    });
  }
  
  if (regDueInput && regDoneButton) {
    regDoneButton.addEventListener('click', () => {
      const next = document.getElementById('eventDescription');
      if (next) next.focus();
    });
    
    regDueInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const next = document.getElementById('eventDescription');
        if (next) next.focus();
      }
    });
  }

  // Create event form
  const createEventForm = document.getElementById('createEventForm');
  const createEventAlert = document.getElementById('createEventAlert');
  
  createEventForm.addEventListener('submit', async function (e) {
    e.preventDefault();

    const clubName = document.getElementById('clubName').value.trim();
    const name = document.getElementById('eventName').value.trim();
    const dateTime = document.getElementById('eventDateTime').value.trim();
    const registrationDueDate = document.getElementById('registrationDueDate').value.trim();
    const description = document.getElementById('eventDescription').value.trim();
    const registrationUrl = document.getElementById('eventRegistrationUrl').value.trim();

    if (!clubName || !name || !dateTime || !registrationDueDate || !description || !registrationUrl) {
      showAlert(createEventAlert, 'warning', 'Please fill in all fields.');
      return;
    }

    try {
      const url = new URL(registrationUrl);
      if (!/^https?:$/i.test(url.protocol)) throw new Error('Invalid protocol');
    } catch (_) {
      showAlert(createEventAlert, 'warning', 'Enter a valid registration URL (starts with http/https).');
      return;
    }

    try {
      const eventStatus = calculateEventStatus(dateTime, registrationDueDate);
      const registrationStatus = calculateRegistrationStatus(registrationDueDate);
      
      const eventData = { 
        clubName, 
        name, 
        dateTime, 
        registrationDueDate,
        description, 
        registrationUrl, 
        eventStatus,
        registrationStatus,
        createdBy: 'Anonymous'
      };
      
      await saveEventToFirestore(eventData);
      
      createEventForm.reset();
      showAlert(createEventAlert, 'success', 'Event added successfully to database!');
      
      // Refresh the events table
      await renderEventsTable();
      
      // close modal after brief delay
      setTimeout(() => {
        const modalEl = document.getElementById('createEventModal');
        const instance = bootstrap.Modal.getInstance(modalEl);
        if (instance) instance.hide();
        hideAlert(createEventAlert);
      }, 2000);
      
    } catch (error) {
      console.error('Error saving event:', error);
      showAlert(createEventAlert, 'danger', 'Error saving event. Please try again.');
    }
  });
});
