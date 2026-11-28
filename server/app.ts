import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import multer from 'multer';
import { z } from 'zod';
import {
  authenticate,
  hashPassword,
  requireRole,
  signToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth.ts';
import {
  generateComplaintCode,
  getComplaintById,
  safeParseJson,
  writeAuditLog,
  type DbInstance,
} from './db.ts';
import { runComplaintTriageAgent } from './agent.ts';
import { generateTextEmbedding } from './gemini.ts';
import { detectRecurringIssueClusters, rankSimilarItems } from './similarity.ts';
import type {
  AuditLogEntry,
  ComplaintCategory,
  ComplaintRecord,
  ComplaintStatus,
  DashboardSummary,
  FoodSafetyGuideline,
  MealType,
  StaffMember,
  UserPublic,
  UserRole,
} from '../src/types.ts';

const ALLOWED_IMAGE_MIME = new Map<string, string>([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
]);

function detectImageExtensionFromMagicBytes(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return '.jpg';
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return '.png';
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return '.webp';
  }
  return null;
}

function escapeCsvCell(value: unknown): string {
  let str = value == null ? '' : String(value);
  // Neutralize spreadsheet formula injection
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function sendError(
  res: Response,
  status: number,
  code: string,
  message: string,
  details?: unknown
): void {
  res.status(status).json({
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  });
}

function formatZodIssues(error: z.ZodError) {
  return error.issues.map((issue) => ({
    path: issue.path.join('.') || 'body',
    message: issue.message,
  }));
}

const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
});

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80),
  email: z.string().trim().email('Valid email is required'),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
  department: z.string().trim().max(100).optional(),
});

const demoLoginSchema = z.object({
  role: z.enum(['student', 'manager', 'admin']),
});

const createComplaintSchema = z.object({
  category: z.enum(['hygiene', 'quality', 'quantity', 'other']),
  meal: z.enum(['breakfast', 'lunch', 'dinner']),
  description: z
    .string()
    .trim()
    .min(10, 'Description must be at least 10 characters')
    .max(2000, 'Description cannot exceed 2000 characters'),
});

const updateComplaintSchema = z.object({
  status: z.enum(['open', 'triaged', 'in_progress', 'resolved', 'dismissed']).optional(),
  assigned_staff_id: z.number().int().positive().nullable().optional(),
  severity: z.number().int().min(1).max(5).optional(),
});

const approveReplySchema = z.object({
  reply_text: z.string().trim().min(10, 'Reply must be at least 10 characters').max(2000),
  mark_status: z.enum(['in_progress', 'resolved']).optional(),
});

const createUserSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.string().trim().email(),
  password: z.string().min(6).max(128),
  role: z.enum(['student', 'manager', 'admin']),
  department: z.string().trim().max(100).optional(),
});

const updateUserRoleSchema = z.object({
  role: z.enum(['student', 'manager', 'admin']),
});

export interface CreateAppOptions {
  uploadDir?: string;
  runTriageOnCreate?: boolean;
}

export function createApp(db: DbInstance, options: CreateAppOptions = {}) {
  const app = express();
  const uploadDir = path.resolve(options.uploadDir ?? path.join(process.cwd(), 'data', 'uploads'));
  fs.mkdirSync(uploadDir, { recursive: true });
  const shouldAutoTriage = options.runTriageOnCreate ?? true;

  app.use(express.json({ limit: '1mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
      fileSize: 5 * 1024 * 1024, // 5MB max
      files: 1,
    },
    fileFilter: (_req, file, cb) => {
      if (!ALLOWED_IMAGE_MIME.has(file.mimetype)) {
        cb(new Error('Only JPEG, PNG, and WebP images are supported.'));
        return;
      }
      cb(null, true);
    },
  });

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'messops-agent' });
  });

  // ==========================
  // AUTH ROUTES
  // ==========================
  app.post('/api/auth/login', (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid login input.', formatZodIssues(parsed.error));
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const row = db
      .prepare(`SELECT id, name, email, password_hash, role, department, created_at FROM users WHERE lower(email) = ?`)
      .get(email) as (UserPublic & { password_hash: string }) | undefined;

    if (!row || !verifyPassword(parsed.data.password, row.password_hash)) {
      sendError(res, 401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
      return;
    }

    const token = signToken({ sub: row.id, email: row.email, name: row.name, role: row.role });
    const { password_hash: _ph, ...user } = row;
    res.json({ token, user });
  });

  app.post('/api/auth/register', (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid registration input.', formatZodIssues(parsed.error));
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const existing = db.prepare(`SELECT id FROM users WHERE lower(email) = ?`).get(email);
    if (existing) {
      sendError(res, 409, 'EMAIL_EXISTS', 'An account with this email already exists.');
      return;
    }

    const passwordHash = hashPassword(parsed.data.password);
    const info = db
      .prepare(`INSERT INTO users (name, email, password_hash, role, department) VALUES (?, ?, ?, 'student', ?)`)
      .run(parsed.data.name, email, passwordHash, parsed.data.department ?? 'Campus Hostel');

    const user = db
      .prepare(`SELECT id, name, email, role, department, created_at FROM users WHERE id = ?`)
      .get(Number(info.lastInsertRowid)) as UserPublic;

    writeAuditLog(db, {
      actor_id: user.id,
      actor_name: user.name,
      actor_role: user.role,
      action: 'USER_REGISTERED',
      entity_type: 'user',
      entity_id: String(user.id),
      details: { email: user.email },
    });

    const token = signToken({ sub: user.id, email: user.email, name: user.name, role: user.role });
    res.status(201).json({ token, user });
  });

  app.post('/api/auth/demo', (req, res) => {
    const parsed = demoLoginSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Choose a valid demo role: student, manager, or admin.');
      return;
    }

    const demoEmailMap: Record<UserRole, string> = {
      student: 'student@messops.edu',
      manager: 'manager@messops.edu',
      admin: 'admin@messops.edu',
    };

    const user = db
      .prepare(`SELECT id, name, email, role, department, created_at FROM users WHERE lower(email) = ?`)
      .get(demoEmailMap[parsed.data.role]) as UserPublic | undefined;

    if (!user) {
      sendError(res, 404, 'DEMO_ACCOUNT_MISSING', `Demo account for ${parsed.data.role} is not available.`);
      return;
    }

    const token = signToken({ sub: user.id, email: user.email, name: user.name, role: user.role });
    res.json({ token, user });
  });

  app.get('/api/auth/me', authenticate, (req: AuthenticatedRequest, res) => {
    const user = db
      .prepare(`SELECT id, name, email, role, department, created_at FROM users WHERE id = ?`)
      .get(req.user!.sub) as UserPublic | undefined;

    if (!user) {
      sendError(res, 404, 'USER_NOT_FOUND', 'Account no longer exists.');
      return;
    }
    res.json({ user });
  });

  // ==========================
  // UPLOADED PHOTO SERVING (Path-confined)
  // ==========================
  app.get('/api/uploads/:filename', (req, res) => {
    const { filename } = req.params;
    if (!/^[a-f0-9-]{36}\.(jpg|png|webp)$/.test(filename)) {
      sendError(res, 400, 'INVALID_FILENAME', 'Invalid image filename.');
      return;
    }
    const resolved = path.resolve(uploadDir, filename);
    if (!resolved.startsWith(uploadDir + path.sep) || !fs.existsSync(resolved)) {
      sendError(res, 404, 'FILE_NOT_FOUND', 'Uploaded image not found.');
      return;
    }
    res.sendFile(resolved);
  });

  // ==========================
  // REFERENCE DATA (Staff & Guidelines)
  // ==========================
  app.get('/api/staff', authenticate, (_req, res) => {
    const staff = db
      .prepare(`SELECT id, name, role_title, specialty_category, email FROM staff_members ORDER BY id ASC`)
      .all() as StaffMember[];
    res.json({ staff });
  });

  app.get('/api/guidelines', authenticate, (_req, res) => {
    const guidelines = db
      .prepare(`SELECT id, code, title, category, content, source_reference FROM food_safety_guidelines ORDER BY code ASC`)
      .all() as FoodSafetyGuideline[];
    res.json({ guidelines });
  });

  // ==========================
  // COMPLAINTS ROUTES
  // ==========================
  app.post(
    '/api/complaints',
    authenticate,
    (req, res, next) => {
      const contentType = req.headers['content-type'] ?? '';
      if (contentType.includes('multipart/form-data')) {
        upload.single('photo')(req, res, (err) => {
          if (err) {
            sendError(res, 400, 'UPLOAD_ERROR', err instanceof Error ? err.message : 'Invalid file upload.');
            return;
          }
          next();
        });
      } else {
        next();
      }
    },
    async (req: AuthenticatedRequest, res) => {
      const parsed = createComplaintSchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, 400, 'VALIDATION_ERROR', 'Invalid complaint details.', formatZodIssues(parsed.error));
        return;
      }

      let photoPath: string | null = null;
      if (req.file) {
        const ext = detectImageExtensionFromMagicBytes(req.file.buffer);
        if (!ext) {
          sendError(res, 400, 'INVALID_IMAGE', 'Uploaded file is not a valid JPEG, PNG, or WebP image.');
          return;
        }
        const safeFilename = `${crypto.randomUUID()}${ext}`;
        const destination = path.resolve(uploadDir, safeFilename);
        if (!destination.startsWith(uploadDir + path.sep)) {
          sendError(res, 400, 'UPLOAD_PATH_ERROR', 'Invalid upload destination.');
          return;
        }
        fs.writeFileSync(destination, req.file.buffer);
        photoPath = `/api/uploads/${safeFilename}`;
      }

      const code = generateComplaintCode(db);
      const info = db
        .prepare(`
          INSERT INTO complaints (complaint_code, user_id, category, meal, description, photo_path, status)
          VALUES (?, ?, ?, ?, ?, ?, 'open')
        `)
        .run(code, req.user!.sub, parsed.data.category, parsed.data.meal, parsed.data.description, photoPath);

      const complaintId = Number(info.lastInsertRowid);

      writeAuditLog(db, {
        actor_id: req.user!.sub,
        actor_name: req.user!.name,
        actor_role: req.user!.role,
        action: 'COMPLAINT_CREATED',
        entity_type: 'complaint',
        entity_id: code,
        details: {
          category: parsed.data.category,
          meal: parsed.data.meal,
          has_photo: Boolean(photoPath),
        },
      });

      if (shouldAutoTriage) {
        const triage = await runComplaintTriageAgent(db, complaintId, {
          id: req.user!.sub,
          name: req.user!.name,
          role: req.user!.role,
        });
        res.status(201).json({
          complaint: triage.complaint,
          ai_summary: triage.summary,
          ai_error: triage.error,
        });
        return;
      }

      const complaint = getComplaintById(db, complaintId, true)!;
      res.status(201).json({ complaint, ai_summary: null, ai_error: null });
    }
  );

  app.get('/api/complaints/export.csv', authenticate, requireRole('manager', 'admin'), (req: AuthenticatedRequest, res) => {
    const statusFilter = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : null;
    const categoryFilter = typeof req.query.category === 'string' && req.query.category !== 'all' ? req.query.category : null;

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (statusFilter) {
      conditions.push('c.status = ?');
      params.push(statusFilter);
    }
    if (categoryFilter) {
      conditions.push('c.category = ?');
      params.push(categoryFilter);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT c.complaint_code, c.created_at, u.name AS reporter_name, c.category, c.ai_category,
                c.meal, c.severity, c.status, c.assigned_to_name, c.description, c.approved_reply
         FROM complaints c
         JOIN users u ON u.id = c.user_id
         ${whereClause}
         ORDER BY c.created_at DESC`
      )
      .all(...params) as Array<Record<string, unknown>>;

    const headers = [
      'complaint_code',
      'created_at',
      'reporter_name',
      'category',
      'ai_category',
      'meal',
      'severity',
      'status',
      'assigned_to',
      'description',
      'approved_reply',
    ];

    const lines = [
      headers.join(','),
      ...rows.map((r) =>
        [
          r.complaint_code,
          r.created_at,
          r.reporter_name,
          r.category,
          r.ai_category,
          r.meal,
          r.severity,
          r.status,
          r.assigned_to_name,
          r.description,
          r.approved_reply,
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];

    writeAuditLog(db, {
      actor_id: req.user!.sub,
      actor_name: req.user!.name,
      actor_role: req.user!.role,
      action: 'COMPLAINTS_EXPORTED_CSV',
      entity_type: 'complaint',
      entity_id: 'export',
      details: { row_count: rows.length, status: statusFilter ?? 'all', category: categoryFilter ?? 'all' },
    });

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="messops-complaints.csv"');
    res.send(lines.join('\n'));
  });

  app.get('/api/complaints/track/:code', authenticate, (req: AuthenticatedRequest, res) => {
    const code = req.params.code.trim().toUpperCase();
    if (!/^MESS-\d{4}-\d{4,}$/.test(code)) {
      sendError(res, 400, 'INVALID_COMPLAINT_CODE', 'Complaint ID must follow the format MESS-YYYY-0001.');
      return;
    }

    const row = db
      .prepare(
        `SELECT c.id, c.complaint_code, c.user_id, c.category, c.ai_category, c.meal, c.description,
                c.photo_path, c.severity, c.status, c.assigned_to_name, c.ai_reasoning,
                c.approved_reply, c.reply_approved_at, c.created_at, c.updated_at,
                u.name AS reporter_name
         FROM complaints c
         JOIN users u ON u.id = c.user_id
         WHERE upper(c.complaint_code) = ?`
      )
      .get(code) as ComplaintRecord | undefined;

    if (!row) {
      sendError(res, 404, 'COMPLAINT_NOT_FOUND', `No complaint found with ID ${code}.`);
      return;
    }

    const isPrivilegedOrOwner =
      req.user!.role === 'manager' || req.user!.role === 'admin' || req.user!.sub === row.user_id;

    if (isPrivilegedOrOwner) {
      const full = getComplaintById(db, row.id, true)!;
      res.json({ complaint: full });
      return;
    }

    // For another student tracking by ID, return status & approved reply without private reporter PII
    res.json({
      complaint: {
        ...row,
        reporter_name: 'Student Reporter',
        ai_draft_reply: null,
      },
    });
  });

  app.get('/api/complaints', authenticate, (req: AuthenticatedRequest, res) => {
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (req.user!.role === 'student') {
      conditions.push('c.user_id = ?');
      params.push(req.user!.sub);
    }

    const status = typeof req.query.status === 'string' && req.query.status !== 'all' ? req.query.status : null;
    const category = typeof req.query.category === 'string' && req.query.category !== 'all' ? req.query.category : null;
    const meal = typeof req.query.meal === 'string' && req.query.meal !== 'all' ? req.query.meal : null;
    const severity = typeof req.query.severity === 'string' && req.query.severity !== 'all' ? Number(req.query.severity) : null;
    const q = typeof req.query.q === 'string' ? req.query.q.trim() : '';

    if (status) {
      conditions.push('c.status = ?');
      params.push(status);
    }
    if (category) {
      conditions.push('c.category = ?');
      params.push(category);
    }
    if (meal) {
      conditions.push('c.meal = ?');
      params.push(meal);
    }
    if (severity && Number.isInteger(severity) && severity >= 1 && severity <= 5) {
      conditions.push('c.severity = ?');
      params.push(severity);
    }
    if (q) {
      conditions.push('(c.complaint_code LIKE ? OR c.description LIKE ? OR c.assigned_to_name LIKE ?)');
      const like = `%${q}%`;
      params.push(like, like, like);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = db
      .prepare(
        `SELECT c.id, c.complaint_code, c.user_id, u.name AS reporter_name, u.email AS reporter_email,
                c.category, c.ai_category, c.meal, c.description, c.photo_path, c.severity, c.status,
                c.assigned_staff_id, c.assigned_to_name, c.ai_reasoning, c.ai_draft_reply,
                c.approved_reply, c.reply_approved_by, approver.name AS reply_approved_by_name,
                c.reply_approved_at, c.ai_error, c.created_at, c.updated_at
         FROM complaints c
         JOIN users u ON u.id = c.user_id
         LEFT JOIN users approver ON approver.id = c.reply_approved_by
         ${whereClause}
         ORDER BY c.created_at DESC, c.id DESC`
      )
      .all(...params) as ComplaintRecord[];

    res.json({ complaints: rows });
  });

  app.get('/api/complaints/:id', authenticate, (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      sendError(res, 400, 'INVALID_ID', 'Complaint ID must be a positive integer.');
      return;
    }

    const complaint = getComplaintById(db, id, true);
    if (!complaint) {
      sendError(res, 404, 'COMPLAINT_NOT_FOUND', 'Complaint not found.');
      return;
    }

    if (req.user!.role === 'student' && complaint.user_id !== req.user!.sub) {
      sendError(res, 403, 'FORBIDDEN', 'Students can only view full details of their own complaints.');
      return;
    }

    res.json({ complaint });
  });

  app.patch('/api/complaints/:id', authenticate, requireRole('manager', 'admin'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      sendError(res, 400, 'INVALID_ID', 'Invalid complaint ID.');
      return;
    }

    const parsed = updateComplaintSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid update fields.', formatZodIssues(parsed.error));
      return;
    }

    const existing = getComplaintById(db, id, false);
    if (!existing) {
      sendError(res, 404, 'COMPLAINT_NOT_FOUND', 'Complaint not found.');
      return;
    }

    const nextStatus = parsed.data.status ?? existing.status;
    const nextSeverity = parsed.data.severity ?? existing.severity;
    let nextStaffId = existing.assigned_staff_id;
    let nextStaffName = existing.assigned_to_name;

    if (parsed.data.assigned_staff_id !== undefined) {
      if (parsed.data.assigned_staff_id === null) {
        nextStaffId = null;
        nextStaffName = null;
      } else {
        const staff = db
          .prepare(`SELECT id, name FROM staff_members WHERE id = ?`)
          .get(parsed.data.assigned_staff_id) as { id: number; name: string } | undefined;
        if (!staff) {
          sendError(res, 400, 'STAFF_NOT_FOUND', 'Selected staff member does not exist.');
          return;
        }
        nextStaffId = staff.id;
        nextStaffName = staff.name;
      }
    }

    db.prepare(`
      UPDATE complaints
      SET status = ?, severity = ?, assigned_staff_id = ?, assigned_to_name = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nextStatus, nextSeverity, nextStaffId, nextStaffName, id);

    if (nextStatus !== existing.status) {
      writeAuditLog(db, {
        actor_id: req.user!.sub,
        actor_name: req.user!.name,
        actor_role: req.user!.role,
        action: 'STATUS_CHANGED',
        entity_type: 'complaint',
        entity_id: existing.complaint_code,
        details: { from: existing.status, to: nextStatus },
      });
    }

    if (nextStaffId !== existing.assigned_staff_id) {
      writeAuditLog(db, {
        actor_id: req.user!.sub,
        actor_name: req.user!.name,
        actor_role: req.user!.role,
        action: 'STAFF_ASSIGNED',
        entity_type: 'complaint',
        entity_id: existing.complaint_code,
        details: { from: existing.assigned_to_name, to: nextStaffName },
      });
    }

    if (nextSeverity !== existing.severity) {
      writeAuditLog(db, {
        actor_id: req.user!.sub,
        actor_name: req.user!.name,
        actor_role: req.user!.role,
        action: 'SEVERITY_UPDATED',
        entity_type: 'complaint',
        entity_id: existing.complaint_code,
        details: { from: existing.severity, to: nextSeverity },
      });
    }

    res.json({ complaint: getComplaintById(db, id, true) });
  });

  app.post(
    '/api/complaints/:id/approve-reply',
    authenticate,
    requireRole('manager', 'admin'),
    (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        sendError(res, 400, 'INVALID_ID', 'Invalid complaint ID.');
        return;
      }

      const parsed = approveReplySchema.safeParse(req.body);
      if (!parsed.success) {
        sendError(res, 400, 'VALIDATION_ERROR', 'Invalid reply payload.', formatZodIssues(parsed.error));
        return;
      }

      const existing = getComplaintById(db, id, false);
      if (!existing) {
        sendError(res, 404, 'COMPLAINT_NOT_FOUND', 'Complaint not found.');
        return;
      }

      const nextStatus = parsed.data.mark_status ?? (existing.status === 'open' || existing.status === 'triaged' ? 'in_progress' : existing.status);

      db.prepare(`
        UPDATE complaints
        SET approved_reply = ?,
            reply_approved_by = ?,
            reply_approved_at = datetime('now'),
            status = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(parsed.data.reply_text, req.user!.sub, nextStatus, id);

      writeAuditLog(db, {
        actor_id: req.user!.sub,
        actor_name: req.user!.name,
        actor_role: req.user!.role,
        action: 'REPLY_APPROVED',
        entity_type: 'complaint',
        entity_id: existing.complaint_code,
        details: {
          edited_from_draft: parsed.data.reply_text !== existing.ai_draft_reply,
          new_status: nextStatus,
        },
      });

      res.json({ complaint: getComplaintById(db, id, true) });
    }
  );

  app.post(
    '/api/complaints/:id/triage',
    authenticate,
    requireRole('manager', 'admin'),
    async (req: AuthenticatedRequest, res) => {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        sendError(res, 400, 'INVALID_ID', 'Invalid complaint ID.');
        return;
      }

      const existing = getComplaintById(db, id, false);
      if (!existing) {
        sendError(res, 404, 'COMPLAINT_NOT_FOUND', 'Complaint not found.');
        return;
      }

      const triage = await runComplaintTriageAgent(db, id, {
        id: req.user!.sub,
        name: req.user!.name,
        role: req.user!.role,
      });

      res.json({
        complaint: triage.complaint,
        ai_summary: triage.summary,
        ai_error: triage.error,
      });
    }
  );

  // ==========================
  // MANAGER DASHBOARD
  // ==========================
  app.get('/api/dashboard', authenticate, requireRole('manager', 'admin'), (_req, res) => {
    const allRows = db
      .prepare(
        `SELECT c.id, c.complaint_code, c.user_id, u.name AS reporter_name, c.category, c.ai_category,
                c.meal, c.description, c.photo_path, c.severity, c.status, c.assigned_staff_id,
                c.assigned_to_name, c.ai_reasoning, c.ai_draft_reply, c.approved_reply,
                c.reply_approved_by, c.reply_approved_at, c.ai_error, c.embedding_json,
                c.created_at, c.updated_at
         FROM complaints c
         JOIN users u ON u.id = c.user_id
         ORDER BY c.created_at DESC`
      )
      .all() as Array<ComplaintRecord & { embedding_json: string | null }>;

    const statusCounts: Record<ComplaintStatus, number> = {
      open: 0,
      triaged: 0,
      in_progress: 0,
      resolved: 0,
      dismissed: 0,
    };
    const categoryCounts: Record<ComplaintCategory, number> = {
      hygiene: 0,
      quality: 0,
      quantity: 0,
      other: 0,
    };
    const severityCounts: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };

    let highSeverity = 0;
    let pendingApproval = 0;

    for (const r of allRows) {
      statusCounts[r.status] = (statusCounts[r.status] ?? 0) + 1;
      categoryCounts[r.category] = (categoryCounts[r.category] ?? 0) + 1;
      if (r.severity && r.severity >= 1 && r.severity <= 5) {
        severityCounts[r.severity] += 1;
        if (r.severity >= 4 && r.status !== 'resolved' && r.status !== 'dismissed') {
          highSeverity += 1;
        }
      }
      if (r.ai_draft_reply && !r.approved_reply && r.status !== 'dismissed') {
        pendingApproval += 1;
      }
    }

    // Build 6-week trend buckets ending this week
    const now = new Date();
    const dayOfWeek = (now.getUTCDay() + 6) % 7; // Monday = 0
    const currentWeekMonday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - dayOfWeek));

    const weeks = Array.from({ length: 6 }, (_, i) => {
      const start = new Date(currentWeekMonday);
      start.setUTCDate(start.getUTCDate() - (5 - i) * 7);
      const end = new Date(start);
      end.setUTCDate(end.getUTCDate() + 7);
      const label = start.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
      return {
        week_label: `Wk of ${label}`,
        week_start: start.toISOString().slice(0, 10),
        startMs: start.getTime(),
        endMs: end.getTime(),
        total: 0,
        hygiene: 0,
        quality: 0,
        quantity: 0,
        other: 0,
      };
    });

    for (const r of allRows) {
      const ts = Date.parse(r.created_at.includes('T') ? r.created_at : `${r.created_at.replace(' ', 'T')}Z`);
      if (Number.isNaN(ts)) continue;
      for (const w of weeks) {
        if (ts >= w.startMs && ts < w.endMs) {
          w.total += 1;
          w[r.category] += 1;
          break;
        }
      }
    }

    const recurringAlerts = detectRecurringIssueClusters(
      allRows.map((r) => ({
        id: r.id,
        complaint_code: r.complaint_code,
        category: r.category,
        meal: r.meal,
        description: r.description,
        severity: r.severity,
        embedding: safeParseJson<number[] | null>(r.embedding_json, null),
        created_at: r.created_at,
      })),
      { now, windowDays: 7, minClusterSize: 3 }
    );

    const recentHighPriority = allRows
      .filter((r) => r.status !== 'resolved' && r.status !== 'dismissed')
      .sort((a, b) => (b.severity ?? 0) - (a.severity ?? 0) || b.created_at.localeCompare(a.created_at))
      .slice(0, 6)
      .map(({ embedding_json: _e, ...clean }) => clean);

    const summary: DashboardSummary = {
      totals: {
        total: allRows.length,
        open: statusCounts.open,
        triaged: statusCounts.triaged,
        in_progress: statusCounts.in_progress,
        resolved: statusCounts.resolved,
        dismissed: statusCounts.dismissed,
        high_severity: highSeverity,
        pending_approval: pendingApproval,
      },
      by_status: (Object.keys(statusCounts) as ComplaintStatus[]).map((status) => ({
        status,
        count: statusCounts[status],
      })),
      by_severity: [1, 2, 3, 4, 5].map((severity) => ({
        severity,
        count: severityCounts[severity],
      })),
      by_category: (Object.keys(categoryCounts) as ComplaintCategory[]).map((category) => ({
        category,
        count: categoryCounts[category],
      })),
      weekly_trend: weeks.map(({ startMs: _s, endMs: _e, ...rest }) => rest),
      recurring_alerts: recurringAlerts,
      recent_high_priority: recentHighPriority,
    };

    res.json(summary);
  });

  // ==========================
  // SEMANTIC SEARCH
  // ==========================
  app.get('/api/search', authenticate, async (req: AuthenticatedRequest, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
    if (query.length < 2) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Search query must be at least 2 characters.');
      return;
    }

    const category = typeof req.query.category === 'string' && req.query.category !== 'all' ? req.query.category : null;
    const meal = typeof req.query.meal === 'string' && req.query.meal !== 'all' ? req.query.meal : null;

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (category) {
      conditions.push('c.category = ?');
      params.push(category);
    }
    if (meal) {
      conditions.push('c.meal = ?');
      params.push(meal);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const rows = db
      .prepare(
        `SELECT c.id, c.complaint_code, c.user_id, u.name AS reporter_name, c.category, c.ai_category,
                c.meal, c.description, c.photo_path, c.severity, c.status, c.assigned_staff_id,
                c.assigned_to_name, c.ai_reasoning, c.ai_draft_reply, c.approved_reply,
                c.reply_approved_by, c.reply_approved_at, c.ai_error, c.embedding_json,
                c.created_at, c.updated_at
         FROM complaints c
         JOIN users u ON u.id = c.user_id
         ${whereClause}
         ORDER BY c.created_at DESC`
      )
      .all(...params) as Array<ComplaintRecord & { embedding_json: string | null }>;

    const queryEmbedding = await generateTextEmbedding(query);

    // Lazily enrich up to 8 missing complaint embeddings when Gemini embeddings are active
    let enrichedCount = 0;
    const candidates = [];
    for (const row of rows) {
      let emb = safeParseJson<number[] | null>(row.embedding_json, null);
      if (!emb && queryEmbedding && enrichedCount < 8) {
        emb = await generateTextEmbedding(`${row.category} ${row.meal}: ${row.description}`);
        if (emb) {
          enrichedCount += 1;
          db.prepare(`UPDATE complaints SET embedding_json = ? WHERE id = ?`).run(JSON.stringify(emb), row.id);
        }
      }

      const { embedding_json: _ignored, ...clean } = row;
      const sanitized: ComplaintRecord =
        req.user!.role === 'student' && row.user_id !== req.user!.sub
          ? { ...clean, reporter_name: 'Student Reporter', ai_draft_reply: null }
          : clean;

      candidates.push({
        item: sanitized,
        text: `${row.complaint_code} ${row.category} ${row.meal} ${row.description} ${row.ai_reasoning ?? ''} ${row.approved_reply ?? ''}`,
        embedding: emb,
      });
    }

    const ranked = rankSimilarItems(query, queryEmbedding, candidates, 15, 0.05);
    const searchMode = ranked.some((r) => r.method === 'semantic') ? 'semantic' : 'keyword_fallback';

    res.json({
      query,
      mode: searchMode,
      total: ranked.length,
      results: ranked.map((r) => ({
        complaint: r.item,
        score: r.score,
        method: r.method,
      })),
    });
  });

  // ==========================
  // ADMIN ROUTES: AUDIT LOGS & USERS
  // ==========================
  app.get('/api/audit-logs', authenticate, requireRole('admin'), (req, res) => {
    const actionFilter = typeof req.query.action === 'string' && req.query.action !== 'all' ? req.query.action : null;
    const entityFilter = typeof req.query.entity_type === 'string' && req.query.entity_type !== 'all' ? req.query.entity_type : null;
    const limitRaw = Number(req.query.limit ?? 100);
    const limit = Number.isInteger(limitRaw) ? Math.max(1, Math.min(250, limitRaw)) : 100;

    const conditions: string[] = [];
    const params: unknown[] = [];
    if (actionFilter) {
      conditions.push('action = ?');
      params.push(actionFilter);
    }
    if (entityFilter) {
      conditions.push('entity_type = ?');
      params.push(entityFilter);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    params.push(limit);

    const rows = db
      .prepare(
        `SELECT id, actor_id, actor_name, actor_role, action, entity_type, entity_id, details_json, created_at
         FROM audit_logs
         ${whereClause}
         ORDER BY created_at DESC, id DESC
         LIMIT ?`
      )
      .all(...params) as Array<{
      id: number;
      actor_id: number | null;
      actor_name: string;
      actor_role: string;
      action: string;
      entity_type: string;
      entity_id: string;
      details_json: string | null;
      created_at: string;
    }>;

    const logs: AuditLogEntry[] = rows.map((r) => ({
      id: r.id,
      actor_id: r.actor_id,
      actor_name: r.actor_name,
      actor_role: r.actor_role,
      action: r.action,
      entity_type: r.entity_type,
      entity_id: r.entity_id,
      details: safeParseJson<Record<string, unknown> | null>(r.details_json, null),
      created_at: r.created_at,
    }));

    res.json({ logs });
  });

  app.get('/api/users', authenticate, requireRole('admin'), (_req, res) => {
    const users = db
      .prepare(`SELECT id, name, email, role, department, created_at FROM users ORDER BY created_at DESC, id ASC`)
      .all() as UserPublic[];
    res.json({ users });
  });

  app.post('/api/users', authenticate, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const parsed = createUserSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Invalid user data.', formatZodIssues(parsed.error));
      return;
    }

    const email = parsed.data.email.toLowerCase();
    const existing = db.prepare(`SELECT id FROM users WHERE lower(email) = ?`).get(email);
    if (existing) {
      sendError(res, 409, 'EMAIL_EXISTS', 'A user with this email already exists.');
      return;
    }

    const passwordHash = hashPassword(parsed.data.password);
    const info = db
      .prepare(`INSERT INTO users (name, email, password_hash, role, department) VALUES (?, ?, ?, ?, ?)`)
      .run(parsed.data.name, email, passwordHash, parsed.data.role, parsed.data.department ?? null);

    const user = db
      .prepare(`SELECT id, name, email, role, department, created_at FROM users WHERE id = ?`)
      .get(Number(info.lastInsertRowid)) as UserPublic;

    writeAuditLog(db, {
      actor_id: req.user!.sub,
      actor_name: req.user!.name,
      actor_role: req.user!.role,
      action: 'USER_CREATED',
      entity_type: 'user',
      entity_id: String(user.id),
      details: { email: user.email, role: user.role },
    });

    res.status(201).json({ user });
  });

  app.patch('/api/users/:id/role', authenticate, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      sendError(res, 400, 'INVALID_ID', 'Invalid user ID.');
      return;
    }

    const parsed = updateUserRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      sendError(res, 400, 'VALIDATION_ERROR', 'Role must be student, manager, or admin.');
      return;
    }

    if (id === req.user!.sub && parsed.data.role !== 'admin') {
      sendError(res, 400, 'SELF_DEMOTION_BLOCKED', 'Admins cannot demote their own active account.');
      return;
    }

    const existing = db
      .prepare(`SELECT id, name, email, role, department, created_at FROM users WHERE id = ?`)
      .get(id) as UserPublic | undefined;

    if (!existing) {
      sendError(res, 404, 'USER_NOT_FOUND', 'User not found.');
      return;
    }

    db.prepare(`UPDATE users SET role = ? WHERE id = ?`).run(parsed.data.role, id);

    writeAuditLog(db, {
      actor_id: req.user!.sub,
      actor_name: req.user!.name,
      actor_role: req.user!.role,
      action: 'USER_ROLE_UPDATED',
      entity_type: 'user',
      entity_id: String(id),
      details: { email: existing.email, from: existing.role, to: parsed.data.role },
    });

    const updated = db
      .prepare(`SELECT id, name, email, role, department, created_at FROM users WHERE id = ?`)
      .get(id) as UserPublic;
    res.json({ user: updated });
  });

  app.delete('/api/users/:id', authenticate, requireRole('admin'), (req: AuthenticatedRequest, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) {
      sendError(res, 400, 'INVALID_ID', 'Invalid user ID.');
      return;
    }

    if (id === req.user!.sub) {
      sendError(res, 400, 'SELF_DELETE_BLOCKED', 'You cannot delete your own active admin account.');
      return;
    }

    const existing = db
      .prepare(`SELECT id, email, role FROM users WHERE id = ?`)
      .get(id) as { id: number; email: string; role: string } | undefined;

    if (!existing) {
      sendError(res, 404, 'USER_NOT_FOUND', 'User not found.');
      return;
    }

    db.prepare(`DELETE FROM users WHERE id = ?`).run(id);

    writeAuditLog(db, {
      actor_id: req.user!.sub,
      actor_name: req.user!.name,
      actor_role: req.user!.role,
      action: 'USER_DELETED',
      entity_type: 'user',
      entity_id: String(id),
      details: { email: existing.email, role: existing.role },
    });

    res.json({ deleted: true, id });
  });

  // Unmatched API routes -> structured JSON 404
  app.use('/api', (_req, res) => {
    sendError(res, 404, 'NOT_FOUND', 'API endpoint not found.');
  });

  // Express error boundary for JSON API routes
  app.use((err: unknown, req: Request, res: Response, next: NextFunction) => {
    if (req.path.startsWith('/api')) {
      console.error('[MessOps API Error]', err);
      sendError(res, 500, 'INTERNAL_ERROR', 'An unexpected server error occurred.');
      return;
    }
    next(err);
  });

  return app;
}
