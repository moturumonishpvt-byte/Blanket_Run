// Loaded only by build-rehearsal.mjs. No production sessions or credentials.
if (location.hostname !== '127.0.0.1') throw new Error('Local rehearsal only');
const key = 'blanket-run-rehearsal';
export async function signIn({ username }) {
  sessionStorage.setItem(key, username);
  return {isSignedIn: true};
}
export async function fetchAuthSession() {
  const name = sessionStorage.getItem(key);
  if (!name) return {};
  const payload = {sub: name, username: name, 'cognito:groups': [name.split(' ')[0] + 's']};
  return {tokens: {accessToken: {payload, toString: () => name}}};
}
export async function fetchUserAttributes() { return {name: sessionStorage.getItem(key)}; }
export async function signOut() { sessionStorage.removeItem(key); }
export async function confirmSignIn() { throw new Error('No passwords in rehearsal'); }
