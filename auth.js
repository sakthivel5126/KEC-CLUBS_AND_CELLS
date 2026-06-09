// Admin Authentication System
// Integrates with PHP backend (api/admin.php) for credential validation + sessions.

const STORAGE_KEYS = {
    currentAdmin: 'kec.admin.current',
    isAuthenticated: 'kec.admin.authenticated'
};

const API_ENDPOINTS = {
    session: 'api/admin.php'
};

function isAuthenticated() {
    const authStatus = localStorage.getItem(STORAGE_KEYS.isAuthenticated);
    return authStatus === 'true';
}

function getCurrentAdmin() {
    try {
        const adminData = localStorage.getItem(STORAGE_KEYS.currentAdmin);
        return adminData ? JSON.parse(adminData) : null;
    } catch (e) {
        console.error('Error reading admin data:', e);
        return null;
    }
}

function setCurrentAdmin(adminData) {
    if (!adminData) return;
    localStorage.setItem(STORAGE_KEYS.currentAdmin, JSON.stringify(adminData));
    localStorage.setItem(STORAGE_KEYS.isAuthenticated, 'true');
}

function clearAdminSession() {
    localStorage.removeItem(STORAGE_KEYS.currentAdmin);
    localStorage.removeItem(STORAGE_KEYS.isAuthenticated);
}

async function login(email, password) {
    try {
        const response = await fetch(API_ENDPOINTS.session, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            credentials: 'include',
            body: JSON.stringify({ email, password })
        });

        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.success) {
            const message = payload.message || 'Invalid email or password.';
            return { success: false, message };
        }

        setCurrentAdmin(payload.admin);
        return { success: true, admin: payload.admin };
    } catch (error) {
        console.error('Login failed:', error);
        return { success: false, message: 'Unable to reach the server. Please try again.' };
    }
}

async function logout() {
    try {
        await fetch(API_ENDPOINTS.session, {
            method: 'DELETE',
            credentials: 'include'
        });
    } catch (error) {
        console.warn('Logout request failed:', error);
    }
    clearAdminSession();
}

function hasClubAccess(clubName) {
    const admin = getCurrentAdmin();
    if (!admin) return false;
    
    if (admin.role === 'super_admin') {
        return true;
    }
    
    return admin.club === clubName;
}

function requireAuth() {
    if (!isAuthenticated()) {
        window.location.href = 'login.html';
        return false;
    }
    return true;
}

async function refreshAdminSession() {
    try {
        const response = await fetch(API_ENDPOINTS.session, {
            method: 'GET',
            credentials: 'include'
        });
        const payload = await response.json().catch(() => ({}));
        if (response.ok && payload.success && payload.admin) {
            setCurrentAdmin(payload.admin);
            return payload.admin;
        }
        clearAdminSession();
        return null;
    } catch (error) {
        console.warn('Unable to refresh admin session:', error);
        return null;
    }
}

function attachAuthEventHandlers() {
    const loginForm = document.getElementById('adminLoginForm');
    const loginAlert = document.getElementById('loginAlert');
    const logoutLink = document.getElementById('logoutLink');

    if (loginForm) {
        loginForm.addEventListener('submit', async function(e) {
            e.preventDefault();

            const email = document.getElementById('inputEmail').value.trim();
            const password = document.getElementById('inputPassword').value;

            if (!email || !password) {
                showAlert(loginAlert, 'warning', 'Please enter both email and password');
                return;
            }

            showAlert(loginAlert, 'info', 'Authenticating...');

            const result = await login(email, password);

            if (result.success) {
                showAlert(loginAlert, 'success', 'Login successful! Redirecting...');
                setTimeout(() => {
                    window.location.href = 'adminpage.html';
                }, 800);
            } else {
                showAlert(loginAlert, 'danger', result.message);
            }
        });
    }

    if (logoutLink) {
        logoutLink.addEventListener('click', async function(e) {
            e.preventDefault();
            await logout();
            window.location.href = 'login.html';
        });
    }

    if (window.location.pathname.includes('login.html')) {
        if (isAuthenticated()) {
            window.location.href = 'adminpage.html';
        } else {
            refreshAdminSession().then(admin => {
                if (admin) {
                    window.location.href = 'adminpage.html';
                }
            });
        }
    }
}

function showAlert(alertElement, type, message) {
    if (!alertElement) return;
    
    alertElement.className = `alert alert-${type}`;
    alertElement.textContent = message;
    alertElement.classList.remove('d-none');
    
    setTimeout(() => {
        alertElement.classList.add('d-none');
    }, 5000);
}

function bootstrapAuth() {
    attachAuthEventHandlers();

    if (!isAuthenticated()) {
        refreshAdminSession();
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapAuth);
} else {
    bootstrapAuth();
}




