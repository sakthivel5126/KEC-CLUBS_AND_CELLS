// Auto-update year
document.getElementById("year").textContent = new Date().getFullYear();



document.addEventListener('DOMContentLoaded', function() {
  const toggleBtn = document.getElementById('themeToggle');
  if (toggleBtn) {
    toggleBtn.addEventListener('click', function() {
      document.body.classList.toggle('night-theme');
      this.textContent = document.body.classList.contains('night-theme') ? '☀️' : '🌙';
    });
  }
  // Set footer year
  const yearSpan = document.getElementById('year');
  if (yearSpan) {
    yearSpan.textContent = new Date().getFullYear();
  }
});