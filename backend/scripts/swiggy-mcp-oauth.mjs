// =============================================================================
// backend/scripts/swiggy-mcp-oauth.mjs
// Interactive OAuth 2.1 + Dynamic Client Registration (RFC 7591) + PKCE helper
// for Swiggy MCP (https://mcp.swiggy.com/food & https://mcp.swiggy.com/dineout).
//
// Usage: node backend/scripts/swiggy-mcp-oauth.mjs
// Never prints access_token or refresh_token to stdout.
// =============================================================================

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const CALLBACK_PORT = 8789;
const REDIRECT_URI = `http://127.0.0.1:${CALLBACK_PORT}/callback`;
const OAUTH_META_URL = 'https://mcp.swiggy.com/.well-known/oauth-authorization-server';

function base64Url(buf) {
  return buf
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function upsertEnvFile(filePath, updates) {
  if (!fs.existsSync(filePath)) return;
  let content = fs.readFileSync(filePath, 'utf8');
  for (const [key, value] of Object.entries(updates)) {
    const regex = new RegExp(`^${key}=.*$`, 'm');
    if (regex.test(content)) {
      content = content.replace(regex, `${key}=${value}`);
    } else {
      content = content.trimEnd() + `\n${key}=${value}\n`;
    }
  }
  fs.writeFileSync(filePath, content, 'utf8');
}

async function main() {
  // 1. Discover OAuth metadata
  const metaRes = await fetch(OAUTH_META_URL);
  if (!metaRes.ok) {
    throw new Error(`Failed to fetch OAuth metadata: HTTP ${metaRes.status}`);
  }
  const meta = await metaRes.json();

  // 2. Dynamic Client Registration (public PKCE client)
  const regRes = await fetch(meta.registration_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      client_name: 'Swiggy Mess+ Local Dev',
      redirect_uris: [REDIRECT_URI],
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    }),
  });
  if (!regRes.ok) {
    throw new Error(
      `Dynamic client registration failed: HTTP ${regRes.status} ${await regRes.text()}`
    );
  }
  const reg = await regRes.json();
  const clientId = reg.client_id;
  if (!clientId) {
    throw new Error('Registration response did not include client_id.');
  }

  // 3. PKCE + CSRF state
  const codeVerifier = base64Url(crypto.randomBytes(32));
  const codeChallenge = base64Url(
    crypto.createHash('sha256').update(codeVerifier).digest()
  );
  const state = base64Url(crypto.randomBytes(16));

  const authUrl = new URL(meta.authorization_endpoint);
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('client_id', clientId);
  authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
  authUrl.searchParams.set('scope', 'mcp:tools mcp:resources mcp:prompts');
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');
  authUrl.searchParams.set('state', state);

  // 4. Local loopback server to capture the authorization code
  const codePromise = new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${CALLBACK_PORT}`);
      if (reqUrl.pathname !== '/callback') {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }
      const errParam = reqUrl.searchParams.get('error');
      const returnedState = reqUrl.searchParams.get('state');
      const code = reqUrl.searchParams.get('code');

      if (errParam) {
        res.writeHead(400, { 'Content-Type': 'text/html' });
        res.end(`<h3>Swiggy OAuth failed: ${errParam}</h3>`);
        server.close();
        reject(new Error(`OAuth error: ${errParam}`));
        return;
      }
      if (returnedState !== state || !code) {
        res.writeHead(400, { 'Content-Type': 'text/html' });
        res.end('<h3>Invalid state or missing code.</h3>');
        server.close();
        reject(new Error('Invalid OAuth state or missing authorization code.'));
        return;
      }

      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(
        '<h2>Swiggy MCP OAuth complete!</h2><p>You can close this tab and return to your terminal.</p>'
      );
      server.close();
      resolve(code);
    });

    server.listen(CALLBACK_PORT, '127.0.0.1', () => {
      console.log('\nOpen this URL in your browser to authorize Swiggy MCP:\n');
      console.log(authUrl.toString());
      console.log(`\nWaiting for callback on ${REDIRECT_URI} ...\n`);
    });
  });

  const code = await codePromise;

  // 5. Exchange code + code_verifier for tokens
  const tokenBody = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: clientId,
    code,
    redirect_uri: REDIRECT_URI,
    code_verifier: codeVerifier,
  });

  const tokenRes = await fetch(meta.token_endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenBody.toString(),
  });
  if (!tokenRes.ok) {
    throw new Error(
      `Token exchange failed: HTTP ${tokenRes.status} ${await tokenRes.text()}`
    );
  }
  const tokenData = await tokenRes.json();
  if (!tokenData.access_token) {
    throw new Error('Token response did not include access_token.');
  }

  // 6. Save tokens to backend/.env.local and backend/scripts/.env.local
  const updates = {
    SWIGGY_MCP_API_KEY: tokenData.access_token,
    SWIGGY_MCP_CLIENT_ID: clientId,
    ...(tokenData.refresh_token
      ? { SWIGGY_MCP_REFRESH_TOKEN: tokenData.refresh_token }
      : {}),
  };

  const backendDir = path.resolve(import.meta.dirname, '..');
  upsertEnvFile(path.join(backendDir, '.env.local'), updates);
  upsertEnvFile(path.join(import.meta.dirname, '.env.local'), updates);

  console.log('Saved SWIGGY_MCP_API_KEY, SWIGGY_MCP_CLIENT_ID, and refresh token to .env.local.');
  console.log('Restart your backend server (`npm --prefix backend run dev`) to activate live Swiggy Food & Dineout MCP.');
}

main().catch((err) => {
  console.error('Swiggy MCP OAuth setup failed:', err.message);
  process.exit(1);
});
