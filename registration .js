(function(){
  const STORAGE_PREFIX = 'club_registrations:';

  function byId(id){ return document.getElementById(id); }

  function loadRegistrations(club){
    try{
      const raw = localStorage.getItem(STORAGE_PREFIX + club);
      return raw ? JSON.parse(raw) : [];
    }catch(_){ return []; }
  }

  function saveRegistrations(club, list){
    localStorage.setItem(STORAGE_PREFIX + club, JSON.stringify(list));
  }

  function handleSubmit(e, club){
    e.preventDefault();
    const name = byId('reg_name')?.value?.trim();
    const email = byId('reg_email')?.value?.trim();
    const dept = byId('reg_department')?.value;
    const year = byId('reg_year')?.value;
    const phone = byId('reg_phone')?.value?.trim();
    const role = byId('reg_role')?.value || 'Member';

    if(!name || !dept || !year){
      alert('Please fill required fields (Name, Department, Year).');
      return;
    }

    const entry = {
      id: 'P' + Date.now(),
      name,
      email: email || '',
      department: dept,
      year,
      phone: phone || '',
      role,
      club,
      status: 'Pending',
      submittedAt: new Date().toISOString()
    };

    const list = loadRegistrations(club);
    list.push(entry);
    saveRegistrations(club, list);

    const form = e.target.closest('form');
    if(form) form.reset();

    const msg = byId('reg_success');
    if(msg){
      msg.style.display = 'block';
      setTimeout(()=>{ msg.style.display = 'none'; }, 2000);
    }

    // Auto-hide the form section if present
    const section = document.getElementById('join-us');
    if(section){
      setTimeout(()=>{
        section.style.display = 'none';
        // restore button text if we changed it
        const openBtn = document.getElementById('openRegBtn');
        if (openBtn) {
          openBtn.disabled = false;
          openBtn.textContent = 'Register';
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }, 800);
    }
  }

  // Public init
  window.initRegistrationForm = function(club){
    const form = byId('clubRegistrationForm');
    const clubField = byId('reg_club');
    if(clubField) clubField.value = club;
    if(form){
      form.addEventListener('submit', function(e){
        const openBtn = document.getElementById('openRegBtn');
        if (openBtn) { openBtn.disabled = true; openBtn.textContent = 'Submitting...'; }
        handleSubmit(e, club);
      });
    }
  }

  // Expose helper for admin page
  window.__getPendingRegistrationsForClub = function(club){
    return loadRegistrations(club);
  }

  window.__consumeRegistration = function(club, pendingId){
    const list = loadRegistrations(club);
    const idx = list.findIndex(r => r.id === pendingId);
    if(idx >= 0){
      list.splice(idx,1);
      saveRegistrations(club, list);
      return true;
    }
    return false;
  }
})();
