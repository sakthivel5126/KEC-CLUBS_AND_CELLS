(function(){
  const STORAGE_PREFIX = 'club_registrations:';

  function byId(id){ return document.getElementById(id); }

  function normalizeSlug(club){
    return String(club || '').trim().toLowerCase();
  }

  function loadRegistrations(club){
    try{
      const raw = localStorage.getItem(STORAGE_PREFIX + normalizeSlug(club));
      return raw ? JSON.parse(raw) : [];
    }catch(_){ return []; }
  }

  function saveRegistrations(club, list){
    localStorage.setItem(STORAGE_PREFIX + normalizeSlug(club), JSON.stringify(list));
  }

  async function handleSubmit(e, club){
    e.preventDefault();
    const clubSlug = normalizeSlug(club);
    const name = byId('reg_name')?.value?.trim();
    const email = byId('reg_email')?.value?.trim();
    const dept = byId('reg_department')?.value;
    const year = byId('reg_year')?.value;
    const phone = byId('reg_phone')?.value?.trim();
    const role = byId('reg_role')?.value || 'Member';
    const openBtn = byId('openRegBtn');
    const submitBtn = e.target.querySelector('button[type="submit"]');

    if(!name || !dept || !year){
      alert('Please fill required fields (Name, Department, Year).');
      if (openBtn) { openBtn.disabled = false; openBtn.textContent = 'Register'; }
      return;
    }

    if (submitBtn) submitBtn.disabled = true;

    let savedViaApi = false;
    let serverMessage = '';
    let apiErrorMessage = '';
    let receivedHttpResponse = false;
    try {
      const resp = await fetch('api/members.php', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clubSlug,
          name,
          email: email || '',
          department: dept,
          year,
          phone: phone || '',
          role
        })
      });
      receivedHttpResponse = true;
      const payload = await resp.json().catch(() => ({}));
      if (resp.ok && payload.success) {
        savedViaApi = true;
        serverMessage = payload.message || 'Thanks! Your registration has been submitted.';
      } else {
        apiErrorMessage = payload.message || 'Unable to submit registration. Please check your details and try again.';
      }
    } catch (_) {
      // Network error: fall back to localStorage below when running offline
    }

    if (receivedHttpResponse && !savedViaApi) {
      if (submitBtn) submitBtn.disabled = false;
      if (openBtn) { openBtn.disabled = false; openBtn.textContent = 'Register'; }
      const msg = byId('reg_success');
      if (msg) {
        msg.className = 'alert alert-danger mt-3 mb-0';
        msg.textContent = apiErrorMessage;
        msg.style.display = 'block';
        setTimeout(() => { msg.style.display = 'none'; msg.className = 'alert alert-success mt-3 mb-0'; }, 5000);
      } else {
        alert(apiErrorMessage);
      }
      return;
    }

    if (!savedViaApi) {
      const entry = {
        id: 'P' + Date.now(),
        name,
        email: email || '',
        department: dept,
        year,
        phone: phone || '',
        role,
        club: clubSlug,
        status: 'Pending',
        submittedAt: new Date().toISOString()
      };
      const list = loadRegistrations(clubSlug);
      list.push(entry);
      saveRegistrations(clubSlug, list);
    }

    const form = e.target.closest('form');
    if(form) form.reset();
    if (submitBtn) submitBtn.disabled = false;

    const msg = byId('reg_success');
    if(msg){
      if (serverMessage) msg.textContent = serverMessage;
      msg.style.display = 'block';
      setTimeout(()=>{ msg.style.display = 'none'; }, 3000);
    }

    const section = document.getElementById('join-us');
    if(section){
      setTimeout(()=>{
        section.style.display = 'none';
        if (openBtn) {
          openBtn.disabled = false;
          openBtn.textContent = 'Register';
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }, 1200);
    }
  }

  // Public init
  window.initRegistrationForm = function(club){
    const form = byId('clubRegistrationForm');
    const clubField = byId('reg_club');
    if(clubField) clubField.value = normalizeSlug(club);
    if(form){
      form.addEventListener('submit', function(e){
        const openBtn = document.getElementById('openRegBtn');
        if (openBtn) { openBtn.disabled = true; openBtn.textContent = 'Submitting...'; }
        handleSubmit(e, club);
      });
    }
  }

  window.__getPendingRegistrationsForClub = function(club){
    return loadRegistrations(club);
  }

  window.__consumeRegistration = function(club, pendingId){
    const slug = normalizeSlug(club);
    const list = loadRegistrations(slug);
    const idx = list.findIndex(r => r.id === pendingId);
    if(idx >= 0){
      list.splice(idx,1);
      saveRegistrations(slug, list);
      return true;
    }
    return false;
  }
})();
