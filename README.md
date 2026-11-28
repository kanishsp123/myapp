# MessOps Agent

AI-powered complaint triage and food-quality monitoring system for a college hostel mess. Built with React, TypeScript, Tailwind CSS, Express, SQLite (`better-sqlite3`), and server-side Gemini API function calling + embeddings.

## Architecture

```mermaid
flowchart LR
  subgraph Client["Frontend (React + TypeScript + Tailwind)"]
    UI["Sidebar Workspace<br/>Student / Manager / Admin Views"]
    MemToken["In-Memory JWT<br/>Authorization: Bearer"]
  end

  subgraph Server["Backend (Node.js + Express REST API)"]
    Auth["JWT Auth + RBAC<br/>scrypt Password Hashing"]
    Routes["Validated REST Routes<br/>Zod + Multer Uploads + CSV"]
    Agent["Gemini Triage Agent<br/>gemini-4-hydrogen Function Calling"]
    Sim["Similarity & Clustering Engine<br/>gemini-embedding-2 + Keyword Fallback"]
  end

  subgraph Storage["SQLite (better-sqlite3)"]
    Tables[("users · staff_members<br/>complaints · food_safety_guidelines<br/>ai_trace_steps · audit_logs")]
    Uploads["data/uploads/<br/>Validated Photo Evidence"]
  end

  subgraph Gemini["Google Gemini API (Server-Side Only)"]
    LLM["gemini-4-hydrogen"]
    Emb["gemini-embedding-2"]
  end

  UI --> MemToken --> Auth --> Routes
  Routes --> Tables
  Routes --> Uploads
  Routes --> Agent
  Agent --> LLM
  Agent --> Sim --> Emb
  Agent --> Tables
```

## Database Schema (SQLite)

Foreign keys (`PRAGMA foreign_keys = ON`) and WAL mode are enabled with indexes on `complaint_code`, `status`, `category`, `severity`, `created_at`, `user_id`, `ai_trace_steps(complaint_id, step_order)`, and `audit_logs(created_at, entity_type, entity_id)`.

- **`users`**: `id`, `name`, `email (UNIQUE)`, `password_hash`, `role (student|manager|admin)`, `department`, `created_at`
- **`staff_members`**: `id`, `name`, `role_title`, `specialty_category`, `email (UNIQUE)`
- **`complaints`**: `id`, `complaint_code (UNIQUE)`, `user_id -> users.id`, `category`, `ai_category`, `meal`, `description`, `photo_path`, `severity (1-5)`, `status`, `assigned_staff_id -> staff_members.id`, `assigned_to_name`, `ai_reasoning`, `ai_draft_reply`, `approved_reply`, `reply_approved_by -> users.id`, `reply_approved_at`, `ai_error`, `embedding_json`, `created_at`, `updated_at`
- **`food_safety_guidelines`**: `id`, `code (UNIQUE)`, `title`, `category`, `content`, `source_reference`, `embedding_json`
- **`ai_trace_steps`**: `id`, `complaint_id -> complaints.id`, `step_order`, `tool_name`, `tool_args_json`, `tool_result_json`, `duration_ms`, `created_at`
- **`audit_logs`**: `id`, `actor_id -> users.id`, `actor_name`, `actor_role`, `action`, `entity_type`, `entity_id`, `details_json`, `created_at`

## AI Triage Agent Tools

On every new complaint, the server executes a multi-turn Gemini (`gemini-4-hydrogen`) function-calling loop with 5 tools and stores every invocation in `ai_trace_steps` and `audit_logs`:

1. `classify_complaint(text)` — predicts category, severity (1–5), and triage reasoning.
2. `find_similar_complaints(text)` — retrieves the top 3 past complaints using `gemini-embedding-2` cosine similarity (automatic keyword-search fallback if embeddings fail).
3. `lookup_food_safety_rules(query)` — RAG retrieval over the 8 seeded food-safety guidelines (`FSG-01`–`FSG-08`) with explicit source citations.
4. `assign_complaint(id, staff_member)` — assigns the complaint to the category-matched staff specialist.
5. `draft_reply(id)` — drafts a polite, specific response for manager approval.

## Setup & Running Locally

### Prerequisites
- Node.js 22+
- A `GEMINI_API_KEY` environment variable (server-side only)

### Local Development
```bash
npm install
cp .env.example .env
# Add your GEMINI_API_KEY to .env
npm run dev
```
The app starts on `http://localhost:3000` and automatically seeds 30 realistic complaints, 8 food-safety guidelines, 4 staff members, and 3 demo role accounts.

### Automated Tests
```bash
npm test
```

### Docker
```bash
export GEMINI_API_KEY="your-key-here"
docker compose up --build
```

## API Endpoints

| Method | Path | Role Access | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/login` | Public | Email & password sign-in (returns JWT) |
| `POST` | `/api/auth/register` | Public | Register a new student account |
| `POST` | `/api/auth/demo` | Public | Demo login for `student`, `manager`, or `admin` |
| `GET` | `/api/auth/me` | Authenticated | Current authenticated user profile |
| `POST` | `/api/complaints` | Authenticated | Submit complaint (JSON or multipart photo) + run AI triage agent |
| `GET` | `/api/complaints` | Authenticated | List complaints (students see own; managers/admins see all) |
| `GET` | `/api/complaints/track/:code` | Authenticated | Track complaint status & approved reply by unique ID |
| `GET` | `/api/complaints/:id` | Owner / Manager / Admin | Get full complaint record + AI reasoning trace |
| `PATCH` | `/api/complaints/:id` | Manager / Admin | Update status, severity, or assigned staff member |
| `POST` | `/api/complaints/:id/approve-reply` | Manager / Admin | Approve or edit AI-drafted reply |
| `POST` | `/api/complaints/:id/triage` | Manager / Admin | Re-run the Gemini AI triage agent on a complaint |
| `GET` | `/api/complaints/export.csv` | Manager / Admin | Export complaints as CSV |
| `GET` | `/api/dashboard` | Manager / Admin | Metrics by status/severity/category, weekly trend, 7-day recurring alerts |
| `GET` | `/api/search` | Authenticated | Semantic search across complaints with keyword fallback |
| `GET` | `/api/guidelines` | Authenticated | List the 8 seeded food-safety guidelines |
| `GET` | `/api/staff` | Authenticated | List mess staff members |
| `GET` | `/api/audit-logs` | Admin | View chronological audit trail of status & AI actions |
| `GET` | `/api/users` | Admin | List all registered users |
| `POST` | `/api/users` | Admin | Create a user with any role |
| `PATCH` | `/api/users/:id/role` | Admin | Update a user's role |
| `DELETE` | `/api/users/:id` | Admin | Remove a user account |
