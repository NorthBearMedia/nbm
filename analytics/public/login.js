document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const res = await fetch('/api/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password: document.getElementById('password').value }),
  });
  const data = await res.json().catch(() => ({}));
  // After signing in, go back to the Google watch page that asked for it.
  // Only that one shape of address is honoured, so a link can never send
  // the owner anywhere else.
  const next = new URLSearchParams(location.search).get('next') || '';
  if (res.ok) location.href = /^\/watch\/\d{1,9}$/.test(next) || /^\/send\/[A-Za-z0-9_-]+\.\d+\.[a-f0-9]{64}$/.test(next) ? next : '/';
  else document.getElementById('error').textContent = data.error || 'Login failed';
});
