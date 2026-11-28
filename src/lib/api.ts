import type {
  AuditLogEntry,
  ComplaintCategory,
  ComplaintRecord,
  ComplaintStatus,
  DashboardSummary,
  FoodSafetyGuideline,
  MealType,
  SearchResultItem,
  StaffMember,
  UserPublic,
  UserRole,
} from '../types.ts';

export class ApiError extends Error {
  status: number;
  code: string;
  details?: Array<{ path: string; message: string }>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Array<{ path: string; message: string }>
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

async function requestJson<T>(
  url: string,
  options: RequestInit = {},
  token?: string | null
): Promise<T> {
  const headers = new Headers(options.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(options.body instanceof FormData) && !headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, { ...options, headers });
  const contentType = res.headers.get('content-type') ?? '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const errObj = data?.error;
    throw new ApiError(
      res.status,
      errObj?.code ?? 'REQUEST_FAILED',
      errObj?.message ?? `Request failed with status ${res.status}`,
      errObj?.details
    );
  }

  return data as T;
}

export const api = {
  login: (email: string, password: string) =>
    requestJson<{ token: string; user: UserPublic }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  register: (payload: { name: string; email: string; password: string; department?: string }) =>
    requestJson<{ token: string; user: UserPublic }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  demoLogin: (role: UserRole) =>
    requestJson<{ token: string; user: UserPublic }>('/api/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ role }),
    }),

  getMe: (token: string) => requestJson<{ user: UserPublic }>('/api/auth/me', {}, token),

  getStaff: (token: string) => requestJson<{ staff: StaffMember[] }>('/api/staff', {}, token),

  getGuidelines: (token: string) =>
    requestJson<{ guidelines: FoodSafetyGuideline[] }>('/api/guidelines', {}, token),

  getDashboard: (token: string) => requestJson<DashboardSummary>('/api/dashboard', {}, token),

  getComplaints: (
    token: string,
    filters: {
      status?: string;
      category?: string;
      meal?: string;
      severity?: string;
      q?: string;
    } = {}
  ) => {
    const params = new URLSearchParams();
    for (const [k, v] of Object.entries(filters)) {
      if (v && v !== 'all') params.set(k, v);
    }
    const qs = params.toString();
    return requestJson<{ complaints: ComplaintRecord[] }>(
      `/api/complaints${qs ? `?${qs}` : ''}`,
      {},
      token
    );
  },

  getComplaint: (token: string, id: number) =>
    requestJson<{ complaint: ComplaintRecord }>(`/api/complaints/${id}`, {}, token),

  trackComplaint: (token: string, code: string) =>
    requestJson<{ complaint: ComplaintRecord }>(
      `/api/complaints/track/${encodeURIComponent(code.trim().toUpperCase())}`,
      {},
      token
    ),

  createComplaint: (
    token: string,
    payload: {
      category: ComplaintCategory;
      meal: MealType;
      description: string;
      photo?: File | null;
    }
  ) => {
    const form = new FormData();
    form.append('category', payload.category);
    form.append('meal', payload.meal);
    form.append('description', payload.description);
    if (payload.photo) {
      form.append('photo', payload.photo);
    }
    return requestJson<{
      complaint: ComplaintRecord;
      ai_summary: string | null;
      ai_error: string | null;
    }>(
      '/api/complaints',
      {
        method: 'POST',
        body: form,
      },
      token
    );
  },

  updateComplaint: (
    token: string,
    id: number,
    payload: {
      status?: ComplaintStatus;
      assigned_staff_id?: number | null;
      severity?: number;
    }
  ) =>
    requestJson<{ complaint: ComplaintRecord }>(
      `/api/complaints/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify(payload),
      },
      token
    ),

  approveReply: (
    token: string,
    id: number,
    payload: { reply_text: string; mark_status?: 'in_progress' | 'resolved' }
  ) =>
    requestJson<{ complaint: ComplaintRecord }>(
      `/api/complaints/${id}/approve-reply`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token
    ),

  rerunTriage: (token: string, id: number) =>
    requestJson<{
      complaint: ComplaintRecord;
      ai_summary: string | null;
      ai_error: string | null;
    }>(
      `/api/complaints/${id}/triage`,
      { method: 'POST' },
      token
    ),

  exportCsv: async (
    token: string,
    filters: { status?: string; category?: string } = {}
  ): Promise<void> => {
    const params = new URLSearchParams();
    if (filters.status && filters.status !== 'all') params.set('status', filters.status);
    if (filters.category && filters.category !== 'all') params.set('category', filters.category);
    const qs = params.toString();
    const res = await fetch(`/api/complaints/export.csv${qs ? `?${qs}` : ''}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const data = await res.json().catch(() => null);
      throw new ApiError(
        res.status,
        data?.error?.code ?? 'EXPORT_FAILED',
        data?.error?.message ?? 'Failed to export CSV.'
      );
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `messops-complaints-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  searchComplaints: (
    token: string,
    query: string,
    filters: { category?: string; meal?: string } = {}
  ) => {
    const params = new URLSearchParams({ q: query });
    if (filters.category && filters.category !== 'all') params.set('category', filters.category);
    if (filters.meal && filters.meal !== 'all') params.set('meal', filters.meal);
    return requestJson<{
      query: string;
      mode: 'semantic' | 'keyword_fallback';
      total: number;
      results: SearchResultItem[];
    }>(`/api/search?${params.toString()}`, {}, token);
  },

  getAuditLogs: (
    token: string,
    filters: { action?: string; entity_type?: string; limit?: number } = {}
  ) => {
    const params = new URLSearchParams();
    if (filters.action && filters.action !== 'all') params.set('action', filters.action);
    if (filters.entity_type && filters.entity_type !== 'all') params.set('entity_type', filters.entity_type);
    if (filters.limit) params.set('limit', String(filters.limit));
    const qs = params.toString();
    return requestJson<{ logs: AuditLogEntry[] }>(
      `/api/audit-logs${qs ? `?${qs}` : ''}`,
      {},
      token
    );
  },

  getUsers: (token: string) => requestJson<{ users: UserPublic[] }>('/api/users', {}, token),

  createUser: (
    token: string,
    payload: { name: string; email: string; password: string; role: UserRole; department?: string }
  ) =>
    requestJson<{ user: UserPublic }>(
      '/api/users',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      },
      token
    ),

  updateUserRole: (token: string, id: number, role: UserRole) =>
    requestJson<{ user: UserPublic }>(
      `/api/users/${id}/role`,
      {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      },
      token
    ),

  deleteUser: (token: string, id: number) =>
    requestJson<{ deleted: boolean; id: number }>(
      `/api/users/${id}`,
      { method: 'DELETE' },
      token
    ),
};
