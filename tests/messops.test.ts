import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { createDatabase, type DbInstance } from '../server/db.ts';
import { seedDatabaseIfEmpty } from '../server/seed.ts';
import { createApp } from '../server/app.ts';
import { hashPassword, verifyPassword, signToken, verifyToken } from '../server/auth.ts';
import {
  cosineSimilarity,
  keywordSimilarity,
  rankSimilarItems,
  detectRecurringIssueClusters,
} from '../server/similarity.ts';

async function startTestServer(db: DbInstance) {
  const app = createApp(db, { runTriageOnCreate: false });
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

describe('Auth utilities (password hashing & JWT)', () => {
  it('hashes and verifies passwords with scrypt and random salt', () => {
    const hash1 = hashPassword('secure-pass-123');
    const hash2 = hashPassword('secure-pass-123');
    expect(hash1).not.toBe(hash2);
    expect(verifyPassword('secure-pass-123', hash1)).toBe(true);
    expect(verifyPassword('wrong-pass', hash1)).toBe(false);
  });

  it('signs and verifies JWT payloads cleanly', () => {
    const token = signToken({
      sub: 42,
      email: 'student@messops.edu',
      name: 'Aarav Sharma',
      role: 'student',
    });
    const decoded = verifyToken(token);
    expect(decoded.sub).toBe(42);
    expect(decoded.email).toBe('student@messops.edu');
    expect(decoded.role).toBe('student');
  });
});

describe('Similarity & Recurring Issue Detection', () => {
  it('computes accurate cosine similarity for embedding vectors', () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0, 5);
    expect(cosineSimilarity([1, 2, 3], [2, 4, 6])).toBeCloseTo(1, 5);
    expect(cosineSimilarity([1, 0], [1, 0, 0])).toBe(0);
    expect(cosineSimilarity([], [])).toBe(0);
  });

  it('ranks candidates using embeddings when present and falls back to keyword similarity otherwise', () => {
    const candidates = [
      { item: { id: 'A' }, text: 'oily plates and greasy trays at lunch', embedding: [0.95, 0.05, 0.0] },
      { item: { id: 'B' }, text: 'cold rice and lukewarm dal at dinner', embedding: [0.05, 0.95, 0.0] },
      { item: { id: 'C' }, text: 'breakfast poha ran out early', embedding: [0.0, 0.1, 0.99] },
    ];

    const semantic = rankSimilarItems('greasy trays', [0.98, 0.02, 0.0], candidates, 2);
    expect(semantic[0].item.id).toBe('A');
    expect(semantic[0].method).toBe('semantic');

    const fallback = rankSimilarItems('oily greasy trays at lunch counter', null, candidates, 2);
    expect(fallback[0].item.id).toBe('A');
    expect(fallback[0].method).toBe('keyword_fallback');
    expect(fallback[0].score).toBeGreaterThan(0.3);
  });

  it('computes strong keyword similarity on overlapping complaint descriptions', () => {
    const high = keywordSimilarity(
      'undercooked rice and lukewarm dal at dinner',
      'steamed rice was undercooked and dal was lukewarm'
    );
    const low = keywordSimilarity(
      'undercooked rice and lukewarm dal at dinner',
      'ceiling fan broken above tables'
    );
    expect(high).toBeGreaterThan(low);
    expect(high).toBeGreaterThan(0.35);
  });

  it('flags recurring-issue alerts when 3+ similar complaints appear within 7 days', () => {
    const now = new Date('2026-11-27T12:00:00Z');
    const alerts = detectRecurringIssueClusters(
      [
        {
          id: 1,
          complaint_code: 'MESS-2026-0001',
          category: 'hygiene',
          meal: 'lunch',
          description: 'Oily greasy steel trays stacked wet with soap residue',
          severity: 4,
          embedding: null,
          created_at: '2026-11-26 12:00:00',
        },
        {
          id: 2,
          complaint_code: 'MESS-2026-0002',
          category: 'hygiene',
          meal: 'dinner',
          description: 'Steel trays were stacked wet with greasy oily film and soap',
          severity: 4,
          embedding: null,
          created_at: '2026-11-25 19:00:00',
        },
        {
          id: 3,
          complaint_code: 'MESS-2026-0003',
          category: 'hygiene',
          meal: 'lunch',
          description: 'Wet greasy steel trays with detergent soap residue at counter',
          severity: 3,
          embedding: null,
          created_at: '2026-11-23 13:00:00',
        },
        {
          id: 4,
          complaint_code: 'MESS-2026-0004',
          category: 'hygiene',
          meal: 'lunch',
          description: 'Wet greasy steel trays from two weeks ago',
          severity: 3,
          embedding: null,
          created_at: '2026-11-10 13:00:00', // Outside 7-day window
        },
      ],
      { now, windowDays: 7, minClusterSize: 3 }
    );

    expect(alerts).toHaveLength(1);
    expect(alerts[0].count).toBe(3);
    expect(alerts[0].category).toBe('hygiene');
    expect(alerts[0].complaint_codes).not.toContain('MESS-2026-0004');
  });
});

describe('API Auth & Role-Based Access Control (RBAC)', () => {
  let db: DbInstance;
  let srv: Awaited<ReturnType<typeof startTestServer>>;

  beforeEach(async () => {
    db = createDatabase(':memory:');
    seedDatabaseIfEmpty(db);
    srv = await startTestServer(db);
  });

  afterEach(async () => {
    await srv.close();
    db.close();
  });

  async function loginAs(role: 'student' | 'manager' | 'admin'): Promise<string> {
    const res = await fetch(`${srv.baseUrl}/api/auth/demo`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role }),
    });
    expect(res.status).toBe(200);
    const data = (await res.json()) as { token: string };
    return data.token;
  }

  it('rejects unauthenticated requests to protected endpoints', async () => {
    const res = await fetch(`${srv.baseUrl}/api/complaints`);
    expect(res.status).toBe(401);
    const body = (await res.json()) as { error: { code: string } };
    expect(body.error.code).toBe('UNAUTHORIZED');
  });

  it('supports credential login and rejects invalid passwords', async () => {
    const okRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'manager@messops.edu', password: 'manager123' }),
    });
    expect(okRes.status).toBe(200);

    const badRes = await fetch(`${srv.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'manager@messops.edu', password: 'wrongpassword' }),
    });
    expect(badRes.status).toBe(401);
  });

  it('enforces RBAC: student cannot access manager dashboard, CSV export, or admin audit logs', async () => {
    const studentToken = await loginAs('student');
    const headers = { Authorization: `Bearer ${studentToken}` };

    const dashRes = await fetch(`${srv.baseUrl}/api/dashboard`, { headers });
    expect(dashRes.status).toBe(403);

    const csvRes = await fetch(`${srv.baseUrl}/api/complaints/export.csv`, { headers });
    expect(csvRes.status).toBe(403);

    const auditRes = await fetch(`${srv.baseUrl}/api/audit-logs`, { headers });
    expect(auditRes.status).toBe(403);

    const usersRes = await fetch(`${srv.baseUrl}/api/users`, { headers });
    expect(usersRes.status).toBe(403);
  });

  it('enforces RBAC: manager can access dashboard & CSV export, but cannot access admin user management or audit logs', async () => {
    const managerToken = await loginAs('manager');
    const headers = { Authorization: `Bearer ${managerToken}` };

    const dashRes = await fetch(`${srv.baseUrl}/api/dashboard`, { headers });
    expect(dashRes.status).toBe(200);
    const dash = (await dashRes.json()) as { totals: { total: number }; recurring_alerts: unknown[] };
    expect(dash.totals.total).toBe(30);
    expect(dash.recurring_alerts.length).toBeGreaterThanOrEqual(2);

    const csvRes = await fetch(`${srv.baseUrl}/api/complaints/export.csv`, { headers });
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers.get('content-type')).toContain('text/csv');

    const auditRes = await fetch(`${srv.baseUrl}/api/audit-logs`, { headers });
    expect(auditRes.status).toBe(403);

    const usersRes = await fetch(`${srv.baseUrl}/api/users`, { headers });
    expect(usersRes.status).toBe(403);
  });

  it('enforces RBAC: admin can access audit logs and manage user roles', async () => {
    const adminToken = await loginAs('admin');
    const headers = {
      Authorization: `Bearer ${adminToken}`,
      'Content-Type': 'application/json',
    };

    const auditRes = await fetch(`${srv.baseUrl}/api/audit-logs`, { headers });
    expect(auditRes.status).toBe(200);
    const auditBody = (await auditRes.json()) as { logs: unknown[] };
    expect(auditBody.logs.length).toBeGreaterThan(0);

    const usersRes = await fetch(`${srv.baseUrl}/api/users`, { headers });
    expect(usersRes.status).toBe(200);
    const usersBody = (await usersRes.json()) as { users: Array<{ id: number; email: string; role: string }> };
    const student = usersBody.users.find((u) => u.email === 'meera.k@messops.edu')!;
    expect(student).toBeDefined();

    const patchRes = await fetch(`${srv.baseUrl}/api/users/${student.id}/role`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify({ role: 'manager' }),
    });
    expect(patchRes.status).toBe(200);
    const patchBody = (await patchRes.json()) as { user: { role: string } };
    expect(patchBody.user.role).toBe('manager');
  });

  it('validates complaint submission inputs and allows tracking by unique complaint ID', async () => {
    const studentToken = await loginAs('student');
    const headers = {
      Authorization: `Bearer ${studentToken}`,
      'Content-Type': 'application/json',
    };

    // Too short description -> structured 400 validation error
    const badRes = await fetch(`${srv.baseUrl}/api/complaints`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ category: 'hygiene', meal: 'lunch', description: 'short' }),
    });
    expect(badRes.status).toBe(400);
    const badBody = (await badRes.json()) as { error: { code: string; details: unknown[] } };
    expect(badBody.error.code).toBe('VALIDATION_ERROR');
    expect(badBody.error.details.length).toBeGreaterThan(0);

    // Valid complaint submission
    const okRes = await fetch(`${srv.baseUrl}/api/complaints`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        category: 'quality',
        meal: 'dinner',
        description: 'The chapatis served at Counter 1 were half-raw and cold.',
      }),
    });
    expect(okRes.status).toBe(201);
    const okBody = (await okRes.json()) as { complaint: { complaint_code: string } };
    expect(okBody.complaint.complaint_code).toMatch(/^MESS-\d{4}-\d{4}$/);

    // Track by unique complaint ID
    const trackRes = await fetch(`${srv.baseUrl}/api/complaints/track/${okBody.complaint.complaint_code}`, {
      headers,
    });
    expect(trackRes.status).toBe(200);
    const trackBody = (await trackRes.json()) as { complaint: { complaint_code: string } };
    expect(trackBody.complaint.complaint_code).toBe(okBody.complaint.complaint_code);
  });
});
