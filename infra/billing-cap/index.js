const functions = require('@google-cloud/functions-framework');

const PROJECT_ID = process.env.CAP_PROJECT_ID;
const CUTOFF_USD = Number(process.env.CAP_CUTOFF_USD || '0');
const BILLING_API = 'https://cloudbilling.googleapis.com/v1';
const RESOURCE_MANAGER_API = 'https://cloudresourcemanager.googleapis.com/v1';

async function accessToken() {
  const res = await fetch(
    'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
    { headers: { 'Metadata-Flavor': 'Google' } },
  );
  if (!res.ok) throw new Error(`metadata token request failed: ${res.status}`);
  return (await res.json()).access_token;
}

async function googleApi(method, url, token, body) {
  const res = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${url} -> ${res.status} ${text}`);
  return text ? JSON.parse(text) : {};
}

async function canUnlinkBilling(token) {
  const result = await googleApi('POST', `${RESOURCE_MANAGER_API}/projects/${PROJECT_ID}:testIamPermissions`, token, {
    permissions: ['resourcemanager.projects.deleteBillingAssignment'],
  });
  return (result.permissions || []).includes('resourcemanager.projects.deleteBillingAssignment');
}

functions.cloudEvent('stopBilling', async (cloudEvent) => {
  if (!PROJECT_ID) throw new Error('CAP_PROJECT_ID is not set');
  const raw = cloudEvent?.data?.message?.data;
  const payload = raw ? JSON.parse(Buffer.from(raw, 'base64').toString('utf8')) : {};
  const cost = Number(payload.costAmount);
  const budget = Number(payload.budgetAmount);
  const token = await accessToken();
  const permitted = await canUnlinkBilling(token);

  if (!Number.isFinite(cost) || !Number.isFinite(budget) || budget <= 0) {
    console.log(JSON.stringify({ action: 'ignored', reason: 'malformed budget payload', permitted }));
    return;
  }
  const cutoff = CUTOFF_USD > 0 ? Math.min(CUTOFF_USD, budget) : budget;
  if (cost < cutoff) {
    console.log(JSON.stringify({ action: 'none', cost, budget, cutoff, permitted, project: PROJECT_ID }));
    return;
  }

  const info = await googleApi('GET', `${BILLING_API}/projects/${PROJECT_ID}/billingInfo`, token);
  if (!info.billingEnabled) {
    console.log(JSON.stringify({ action: 'none', reason: 'billing already disabled', cost, budget }));
    return;
  }
  await googleApi('PUT', `${BILLING_API}/projects/${PROJECT_ID}/billingInfo`, token, { billingAccountName: '' });
  console.log(JSON.stringify({ action: 'billing_disabled', cost, budget, cutoff, project: PROJECT_ID }));
});
