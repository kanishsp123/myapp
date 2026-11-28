import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import type { AiTraceStep, ComplaintRecord } from '../src/types.ts';

export type DbInstance = Database.Database;

export function createDatabase(dbPath: string): DbInstance {
  if (dbPath !== ':memory:') {
    const dir = path.dirname(path.resolve(dbPath));
    fs.mkdirSync(dir, { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('foreign_keys = ON');
  if (dbPath !== ':memory:') {
    db.pragma('journal_mode = WAL');
  }

  initializeSchema(db);
  return db;
}

export function initializeSchema(db: DbInstance): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('student', 'manager', 'admin')),
      department TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS staff_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      role_title TEXT NOT NULL,
      specialty_category TEXT NOT NULL CHECK(specialty_category IN ('hygiene', 'quality', 'quantity', 'other')),
      email TEXT NOT NULL UNIQUE
    );

    CREATE TABLE IF NOT EXISTS food_safety_guidelines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      content TEXT NOT NULL,
      source_reference TEXT NOT NULL,
      embedding_json TEXT
    );

    CREATE TABLE IF NOT EXISTS complaints (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      complaint_code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      category TEXT NOT NULL CHECK(category IN ('hygiene', 'quality', 'quantity', 'other')),
      ai_category TEXT CHECK(ai_category IN ('hygiene', 'quality', 'quantity', 'other')),
      meal TEXT NOT NULL CHECK(meal IN ('breakfast', 'lunch', 'dinner')),
      description TEXT NOT NULL,
      photo_path TEXT,
      severity INTEGER CHECK(severity BETWEEN 1 AND 5),
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open', 'triaged', 'in_progress', 'resolved', 'dismissed')),
      assigned_staff_id INTEGER REFERENCES staff_members(id) ON DELETE SET NULL,
      assigned_to_name TEXT,
      ai_reasoning TEXT,
      ai_draft_reply TEXT,
      approved_reply TEXT,
      reply_approved_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reply_approved_at TEXT,
      ai_error TEXT,
      embedding_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ai_trace_steps (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      complaint_id INTEGER NOT NULL REFERENCES complaints(id) ON DELETE CASCADE,
      step_order INTEGER NOT NULL,
      tool_name TEXT NOT NULL,
      tool_args_json TEXT NOT NULL,
      tool_result_json TEXT NOT NULL,
      duration_ms INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      actor_name TEXT NOT NULL,
      actor_role TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details_json TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_complaints_code ON complaints(complaint_code);
    CREATE INDEX IF NOT EXISTS idx_complaints_status ON complaints(status);
    CREATE INDEX IF NOT EXISTS idx_complaints_category ON complaints(category);
    CREATE INDEX IF NOT EXISTS idx_complaints_severity ON complaints(severity);
    CREATE INDEX IF NOT EXISTS idx_complaints_created_at ON complaints(created_at);
    CREATE INDEX IF NOT EXISTS idx_complaints_user_id ON complaints(user_id);
    CREATE INDEX IF NOT EXISTS idx_ai_trace_complaint ON ai_trace_steps(complaint_id, step_order);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);
  `);
}

export function writeAuditLog(
  db: DbInstance,
  entry: {
    actor_id?: number | null;
    actor_name: string;
    actor_role: string;
    action: string;
    entity_type: string;
    entity_id: string;
    details?: Record<string, unknown> | null;
    created_at?: string;
  }
): void {
  const stmt = db.prepare(`
    INSERT INTO audit_logs (actor_id, actor_name, actor_role, action, entity_type, entity_id, details_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, COALESCE(?, datetime('now')))
  `);
  stmt.run(
    entry.actor_id ?? null,
    entry.actor_name,
    entry.actor_role,
    entry.action,
    entry.entity_type,
    entry.entity_id,
    entry.details ? JSON.stringify(entry.details) : null,
    entry.created_at ?? null
  );
}

export function generateComplaintCode(db: DbInstance): string {
  const year = new Date().getUTCFullYear();
  const row = db
    .prepare(`SELECT COUNT(*) as cnt FROM complaints WHERE complaint_code LIKE ?`)
    .get(`MESS-${year}-%`) as { cnt: number };
  let seq = (row?.cnt ?? 0) + 1;
  while (true) {
    const code = `MESS-${year}-${String(seq).padStart(4, '0')}`;
    const existing = db.prepare(`SELECT 1 FROM complaints WHERE complaint_code = ?`).get(code);
    if (!existing) {
      return code;
    }
    seq += 1;
  }
}

export function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function getTraceStepsForComplaint(db: DbInstance, complaintId: number): AiTraceStep[] {
  const rows = db
    .prepare(
      `SELECT id, complaint_id, step_order, tool_name, tool_args_json, tool_result_json, duration_ms, created_at
       FROM ai_trace_steps
       WHERE complaint_id = ?
       ORDER BY step_order ASC, id ASC`
    )
    .all(complaintId) as Array<{
    id: number;
    complaint_id: number;
    step_order: number;
    tool_name: string;
    tool_args_json: string;
    tool_result_json: string;
    duration_ms: number;
    created_at: string;
  }>;

  return rows.map((r) => ({
    id: r.id,
    complaint_id: r.complaint_id,
    step_order: r.step_order,
    tool_name: r.tool_name,
    tool_args: safeParseJson<Record<string, unknown>>(r.tool_args_json, {}),
    tool_result: safeParseJson<Record<string, unknown>>(r.tool_result_json, {}),
    duration_ms: r.duration_ms,
    created_at: r.created_at,
  }));
}

export function getComplaintById(
  db: DbInstance,
  complaintId: number,
  includeTrace = true
): ComplaintRecord | null {
  const row = db
    .prepare(
      `SELECT c.*, u.name AS reporter_name, u.email AS reporter_email,
              approver.name AS reply_approved_by_name
       FROM complaints c
       JOIN users u ON u.id = c.user_id
       LEFT JOIN users approver ON approver.id = c.reply_approved_by
       WHERE c.id = ?`
    )
    .get(complaintId) as (ComplaintRecord & { embedding_json?: string }) | undefined;

  if (!row) return null;

  const { embedding_json: _ignored, ...clean } = row;
  return {
    ...clean,
    trace_steps: includeTrace ? getTraceStepsForComplaint(db, row.id) : undefined,
  };
}
