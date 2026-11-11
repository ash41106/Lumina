// Create a login for Lumina and confirm it works. The app must be running (npm run dev).
// Usage: node tools/create-user.mjs <email> <password> ["Full Name"]
const [email, password, name = 'Lumina User'] = process.argv.slice(2);
const api = `http://127.0.0.1:${process.env.API_PORT || 8787}/api`;
if (!email || !password) { console.error('Usage: node tools/create-user.mjs <email> <password> ["Full Name"]'); process.exit(1); }
const post = async (path, body) => { const r = await fetch(api + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); return { status: r.status, json: await r.json().catch(() => ({})) }; };
try {
  const made = await post('/auth/signup', { name, email, password });
  if (made.status === 201) console.log(`Created account for ${email}`);
  else if (made.status === 409) console.log(`Account for ${email} already exists`);
  else { console.error(`Could not create the account: ${made.json.error || made.status}`); process.exit(1); }
  const login = await post('/auth/login', { email, password });
  if (login.status !== 200) { console.error(`Login check FAILED: ${login.json.error || login.status}`); process.exit(1); }
  console.log(`Login check passed: signed in as ${login.json.user.name} <${login.json.user.email}>`);
} catch { console.error('Cannot reach the Lumina API. Start the app first with: npm run dev'); process.exit(1); }
