export type UserRole = 'student' | 'manager' | 'admin';

export type ComplaintCategory = 'hygiene' | 'quality' | 'quantity' | 'other';

export type MealType = 'breakfast' | 'lunch' | 'dinner';

export type ComplaintStatus = 'open' | 'triaged' | 'in_progress' | 'resolved' | 'dismissed';

export interface UserPublic {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  department: string | null;
  created_at: string;
}

export interface StaffMember {
  id: number;
  name: string;
  role_title: string;
  specialty_category: ComplaintCategory;
  email: string;
}

export interface FoodSafetyGuideline {
  id: number;
  code: string;
  title: string;
  category: string;
  content: string;
  source_reference: string;
}

export interface AiTraceStep {
  id: number;
  complaint_id: number;
  step_order: number;
  tool_name: string;
  tool_args: Record<string, unknown>;
  tool_result: Record<string, unknown>;
  duration_ms: number;
  created_at: string;
}

export interface ComplaintRecord {
  id: number;
  complaint_code: string;
  user_id: number;
  reporter_name?: string;
  reporter_email?: string;
  category: ComplaintCategory;
  ai_category: ComplaintCategory | null;
  meal: MealType;
  description: string;
  photo_path: string | null;
  severity: number | null;
  status: ComplaintStatus;
  assigned_staff_id: number | null;
  assigned_to_name: string | null;
  ai_reasoning: string | null;
  ai_draft_reply: string | null;
  approved_reply: string | null;
  reply_approved_by: number | null;
  reply_approved_by_name?: string | null;
  reply_approved_at: string | null;
  ai_error?: string | null;
  created_at: string;
  updated_at: string;
  trace_steps?: AiTraceStep[];
}

export interface AuditLogEntry {
  id: number;
  actor_id: number | null;
  actor_name: string;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string;
  details: Record<string, unknown> | null;
  created_at: string;
}

export interface RecurringAlert {
  id: string;
  title: string;
  category: ComplaintCategory;
  meal: MealType | 'mixed';
  count: number;
  avg_severity: number;
  window_days: number;
  complaint_codes: string[];
  latest_created_at: string;
  recommended_action: string;
}

export interface DashboardSummary {
  totals: {
    total: number;
    open: number;
    triaged: number;
    in_progress: number;
    resolved: number;
    dismissed: number;
    high_severity: number;
    pending_approval: number;
  };
  by_status: Array<{ status: ComplaintStatus; count: number }>;
  by_severity: Array<{ severity: number; count: number }>;
  by_category: Array<{ category: ComplaintCategory; count: number }>;
  weekly_trend: Array<{
    week_label: string;
    week_start: string;
    total: number;
    hygiene: number;
    quality: number;
    quantity: number;
    other: number;
  }>;
  recurring_alerts: RecurringAlert[];
  recent_high_priority: ComplaintRecord[];
}

export interface SearchResultItem {
  complaint: ComplaintRecord;
  score: number;
  method: 'semantic' | 'keyword_fallback';
}
