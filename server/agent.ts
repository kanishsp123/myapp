import { Type, type Content, type FunctionDeclaration } from '@google/genai';
import { getGeminiClient, generateTextEmbedding } from './gemini.ts';
import { getComplaintById, safeParseJson, writeAuditLog, type DbInstance } from './db.ts';
import { rankSimilarItems } from './similarity.ts';
import type { ComplaintCategory, ComplaintRecord, FoodSafetyGuideline, StaffMember } from '../src/types.ts';

const TRIAGE_MODEL = 'gemini-4-hydrogen';

const AGENT_TOOLS: FunctionDeclaration[] = [
  {
    name: 'classify_complaint',
    description:
      'Classify a college mess complaint into one of the four official categories (hygiene, quality, quantity, other), assign a severity from 1 (minor) to 5 (critical food safety hazard), and record concise triage reasoning.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        text: {
          type: Type.STRING,
          description: 'The complaint description text being classified.',
        },
        category: {
          type: Type.STRING,
          description: 'Predicted category: hygiene, quality, quantity, or other.',
        },
        severity: {
          type: Type.INTEGER,
          description: 'Severity rating from 1 (low) to 5 (critical health or safety hazard).',
        },
        reasoning: {
          type: Type.STRING,
          description: 'Brief 1-2 sentence rationale explaining the category and severity score.',
        },
      },
      required: ['text', 'category', 'severity', 'reasoning'],
    },
  },
  {
    name: 'find_similar_complaints',
    description:
      'Search historical mess complaints to find the top 3 most similar past reports using semantic embeddings and cosine similarity (with keyword fallback).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        text: {
          type: Type.STRING,
          description: 'Complaint text to search for similar past complaints.',
        },
      },
      required: ['text'],
    },
  },
  {
    name: 'lookup_food_safety_rules',
    description:
      'Retrieve relevant food-safety guidelines and mess SOPs from the knowledge base using RAG, returning rules with official source citations.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Food safety topic or issue description to look up in the guidelines.',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'assign_complaint',
    description:
      'Assign the complaint to the appropriate mess staff member based on its classified category.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: {
          type: Type.INTEGER,
          description: 'Numeric database ID of the complaint.',
        },
        staff_member: {
          type: Type.STRING,
          description: 'Name of the staff member to assign (e.g., Sunita Verma, Chef Vikram Singh, Manoj Tiwari, Kavita Joshi).',
        },
      },
      required: ['id', 'staff_member'],
    },
  },
  {
    name: 'draft_reply',
    description:
      'Save a polite, specific, action-oriented reply for the mess manager to review and approve before sending to the student.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        id: {
          type: Type.INTEGER,
          description: 'Numeric database ID of the complaint.',
        },
        reply_text: {
          type: Type.STRING,
          description: 'Polite, specific reply referencing the meal, corrective action, assigned staff member, and any cited FSG guideline code.',
        },
      },
      required: ['id', 'reply_text'],
    },
  },
];

function normalizeCategory(raw: unknown, fallback: ComplaintCategory): ComplaintCategory {
  const s = String(raw ?? '').toLowerCase().trim();
  if (s === 'hygiene' || s === 'quality' || s === 'quantity' || s === 'other') {
    return s;
  }
  return fallback;
}

function clampSeverity(raw: unknown): number {
  const n = Math.round(Number(raw));
  if (Number.isNaN(n)) return 3;
  return Math.max(1, Math.min(5, n));
}

export interface TriageRunResult {
  complaint: ComplaintRecord;
  summary: string | null;
  error: string | null;
}

export async function runComplaintTriageAgent(
  db: DbInstance,
  complaintId: number,
  actor?: { id: number | null; name: string; role: string }
): Promise<TriageRunResult> {
  const existing = db
    .prepare(`SELECT * FROM complaints WHERE id = ?`)
    .get(complaintId) as (ComplaintRecord & { embedding_json?: string | null }) | undefined;

  if (!existing) {
    throw new Error(`Complaint ${complaintId} not found`);
  }

  writeAuditLog(db, {
    actor_id: actor?.id ?? null,
    actor_name: actor?.name ?? 'MessOps AI Agent',
    actor_role: actor?.role ?? 'system',
    action: 'AI_TRIAGE_STARTED',
    entity_type: 'complaint',
    entity_id: existing.complaint_code,
    details: { complaint_id: complaintId, model: TRIAGE_MODEL },
  });

  // Clear previous trace steps if re-running triage
  db.prepare(`DELETE FROM ai_trace_steps WHERE complaint_id = ?`).run(complaintId);
  db.prepare(`UPDATE complaints SET ai_error = NULL, updated_at = datetime('now') WHERE id = ?`).run(complaintId);

  // Compute and store embedding for this complaint upfront (for similarity + future semantic search)
  const complaintEmbedding = await generateTextEmbedding(
    `${existing.category} ${existing.meal}: ${existing.description}`
  );
  if (complaintEmbedding) {
    db.prepare(`UPDATE complaints SET embedding_json = ? WHERE id = ?`).run(
      JSON.stringify(complaintEmbedding),
      complaintId
    );
  }

  const staffList = db.prepare(`SELECT * FROM staff_members ORDER BY id ASC`).all() as StaffMember[];
  const staffDirectoryText = staffList
    .map((s) => `- ${s.name} (${s.role_title}) — handles category: ${s.specialty_category}`)
    .join('\n');

  let stepOrder = 0;
  const insertTraceStmt = db.prepare(`
    INSERT INTO ai_trace_steps (complaint_id, step_order, tool_name, tool_args_json, tool_result_json, duration_ms)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  const recordStep = (
    toolName: string,
    args: Record<string, unknown>,
    result: Record<string, unknown>,
    durationMs: number
  ) => {
    stepOrder += 1;
    insertTraceStmt.run(
      complaintId,
      stepOrder,
      toolName,
      JSON.stringify(args),
      JSON.stringify(result),
      durationMs
    );
    writeAuditLog(db, {
      actor_id: null,
      actor_name: 'MessOps AI Agent',
      actor_role: 'system',
      action: 'AI_TOOL_CALL',
      entity_type: 'complaint',
      entity_id: existing.complaint_code,
      details: { step: stepOrder, tool: toolName, duration_ms: durationMs },
    });
  };

  let latestClassifiedCategory: ComplaintCategory = existing.category;
  let latestCitedCodes: string[] = [];
  let latestAssignedStaffName: string | null = null;

  async function executeTool(
    toolName: string,
    args: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    const start = Date.now();

    if (toolName === 'classify_complaint') {
      const category = normalizeCategory(args.category, existing!.category);
      const severity = clampSeverity(args.severity);
      const reasoning = String(args.reasoning ?? 'Classified based on complaint description and food-safety impact.').trim();
      latestClassifiedCategory = category;

      db.prepare(`
        UPDATE complaints
        SET ai_category = ?, severity = ?, ai_reasoning = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(category, severity, reasoning, complaintId);

      const result = {
        complaint_code: existing!.complaint_code,
        category,
        severity,
        reasoning,
      };
      recordStep(toolName, { text: String(args.text ?? existing!.description) }, result, Date.now() - start);
      return result;
    }

    if (toolName === 'find_similar_complaints') {
      const queryText = String(args.text ?? existing!.description);
      const queryEmbedding = complaintEmbedding ?? (await generateTextEmbedding(queryText));

      const pastRows = db
        .prepare(
          `SELECT id, complaint_code, category, meal, description, severity, status, embedding_json, created_at
           FROM complaints
           WHERE id != ?
           ORDER BY created_at DESC`
        )
        .all(complaintId) as Array<{
        id: number;
        complaint_code: string;
        category: ComplaintCategory;
        meal: string;
        description: string;
        severity: number | null;
        status: string;
        embedding_json: string | null;
        created_at: string;
      }>;

      const candidates = pastRows.map((row) => ({
        item: row,
        text: `${row.category} ${row.meal} ${row.description}`,
        embedding: safeParseJson<number[] | null>(row.embedding_json, null),
      }));

      const ranked = rankSimilarItems(queryText, queryEmbedding, candidates, 3, 0.05);
      const usedMethod = ranked.some((r) => r.method === 'semantic')
        ? 'semantic'
        : 'keyword_fallback';

      const result = {
        method: usedMethod,
        total_searched: pastRows.length,
        matches: ranked.map((m) => ({
          complaint_code: m.item.complaint_code,
          category: m.item.category,
          meal: m.item.meal,
          severity: m.item.severity,
          status: m.item.status,
          similarity: m.score,
          description: m.item.description,
          created_at: m.item.created_at,
        })),
      };
      recordStep(toolName, { text: queryText }, result, Date.now() - start);
      return result;
    }

    if (toolName === 'lookup_food_safety_rules') {
      const query = String(args.query ?? existing!.description);
      const queryEmbedding = await generateTextEmbedding(query);

      const guidelines = db
        .prepare(`SELECT id, code, title, category, content, source_reference, embedding_json FROM food_safety_guidelines`)
        .all() as Array<FoodSafetyGuideline & { embedding_json: string | null }>;

      // Lazily populate guideline embeddings if Gemini embeddings are working
      const candidates = [];
      for (const g of guidelines) {
        let emb = safeParseJson<number[] | null>(g.embedding_json, null);
        if (!emb && queryEmbedding) {
          emb = await generateTextEmbedding(`${g.code} ${g.title} (${g.category}): ${g.content}`);
          if (emb) {
            db.prepare(`UPDATE food_safety_guidelines SET embedding_json = ? WHERE id = ?`).run(
              JSON.stringify(emb),
              g.id
            );
          }
        }
        candidates.push({
          item: g,
          text: `${g.code} ${g.title} ${g.category} ${g.content}`,
          embedding: emb,
        });
      }

      const ranked = rankSimilarItems(query, queryEmbedding, candidates, 2, 0.01);
      // Fallback: if lexical overlap was 0, return guidelines matching classified category
      const selected =
        ranked.length > 0
          ? ranked
          : guidelines
              .filter((g) => g.category === latestClassifiedCategory)
              .slice(0, 2)
              .map((g) => ({ item: g, score: 0.35, method: 'keyword_fallback' as const }));

      latestCitedCodes = selected.map((s) => s.item.code);

      const result = {
        retrieval_method: selected.some((s) => s.method === 'semantic')
          ? 'rag_embedding'
          : 'rag_keyword_fallback',
        citations: selected.map((s) => ({
          code: s.item.code,
          title: s.item.title,
          relevance_score: s.score,
          source_reference: s.item.source_reference,
          snippet: s.item.content,
        })),
      };
      recordStep(toolName, { query }, result, Date.now() - start);
      return result;
    }

    if (toolName === 'assign_complaint') {
      const requestedName = String(args.staff_member ?? '').trim();
      let staff =
        staffList.find((s) => s.name.toLowerCase() === requestedName.toLowerCase()) ??
        staffList.find((s) => s.name.toLowerCase().includes(requestedName.toLowerCase()) && requestedName.length > 2) ??
        staffList.find((s) => s.specialty_category === latestClassifiedCategory) ??
        staffList[0];

      if (!staff) {
        const result = { assigned: false, error: 'No staff members configured.' };
        recordStep(toolName, { id: complaintId, staff_member: requestedName }, result, Date.now() - start);
        return result;
      }

      latestAssignedStaffName = staff.name;
      db.prepare(`
        UPDATE complaints
        SET assigned_staff_id = ?, assigned_to_name = ?, updated_at = datetime('now')
        WHERE id = ?
      `).run(staff.id, staff.name, complaintId);

      const result = {
        assigned: true,
        complaint_id: complaintId,
        staff_id: staff.id,
        staff_member: staff.name,
        role_title: staff.role_title,
        specialty_category: staff.specialty_category,
      };
      recordStep(toolName, { id: complaintId, staff_member: staff.name }, result, Date.now() - start);
      return result;
    }

    if (toolName === 'draft_reply') {
      const providedReply = String(args.reply_text ?? '').trim();
      const draft =
        providedReply.length >= 20
          ? providedReply
          : `Thank you for reporting this ${existing!.meal} ${latestClassifiedCategory} issue (${existing!.complaint_code}). We have assigned ${latestAssignedStaffName ?? 'our mess operations team'} to investigate and resolve it promptly${latestCitedCodes.length > 0 ? ` in accordance with ${latestCitedCodes.join(', ')}` : ''}.`;

      db.prepare(`
        UPDATE complaints
        SET ai_draft_reply = ?,
            status = CASE WHEN status = 'open' THEN 'triaged' ELSE status END,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(draft, complaintId);

      const result = {
        complaint_id: complaintId,
        draft_reply: draft,
        status: 'pending_manager_approval',
      };
      recordStep(toolName, { id: complaintId }, result, Date.now() - start);
      return result;
    }

    const unknownResult = { error: `Unknown tool: ${toolName}` };
    recordStep(toolName, args, unknownResult, Date.now() - start);
    return unknownResult;
  }

  try {
    const ai = getGeminiClient();

    const systemInstruction = `You are MessOps Agent, an automated food-quality and complaint triage specialist for a college hostel mess.
For every new complaint you MUST run ALL FIVE tools in a logical workflow before writing your final summary:
1. Call classify_complaint(text, category, severity, reasoning) to determine official category (hygiene | quality | quantity | other), severity (1-5), and concise reasoning.
2. Call find_similar_complaints(text) to check whether similar complaints occurred recently.
3. Call lookup_food_safety_rules(query) to retrieve the exact applicable food-safety guideline(s) and source citations.
4. Call assign_complaint(id, staff_member) choosing the exact staff member from this directory whose specialty matches the classified category:
${staffDirectoryText}
5. Call draft_reply(id, reply_text) to store a polite, specific, manager-ready reply for the student that cites the applicable FSG guideline code(s) (e.g. FSG-03) and names the assigned staff member or team.

Always execute all 5 tools. Do not skip any tool. Keep your final summary concise (2-3 sentences).`;

    const userPrompt = `Triage this newly submitted college mess complaint:
- Database ID: ${existing.id}
- Complaint Code: ${existing.complaint_code}
- Student-selected Category: ${existing.category}
- Meal: ${existing.meal}
- Description: "${existing.description}"
${existing.photo_path ? '- Photo Evidence: Attached by student.' : '- Photo Evidence: None.'}

Run all 5 triage tools in order and then summarize your findings.`;

    const contents: Content[] = [{ role: 'user', parts: [{ text: userPrompt }] }];
    let finalSummary: string | null = null;

    // Allow up to 8 tool-calling turns to complete all 5 tools cleanly
    for (let turn = 0; turn < 8; turn++) {
      const response = await ai.models.generateContent({
        model: TRIAGE_MODEL,
        contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: AGENT_TOOLS }],
        },
      });

      const modelContent = response.candidates?.[0]?.content;
      const functionCalls = response.functionCalls;

      if (modelContent) {
        contents.push(modelContent);
      }

      if (!functionCalls || functionCalls.length === 0) {
        finalSummary = response.text?.trim() ?? null;
        break;
      }

      const responseParts = [];
      for (const call of functionCalls) {
        const toolName = call.name ?? 'unknown';
        const args = (call.args ?? {}) as Record<string, unknown>;
        const toolOutput = await executeTool(toolName, args);
        responseParts.push({
          functionResponse: {
            id: call.id,
            name: toolName,
            response: toolOutput,
          },
        });
      }

      contents.push({
        role: 'user',
        parts: responseParts,
      });
    }

    // Ensure status transitions to 'triaged' if it is still 'open'
    db.prepare(`
      UPDATE complaints
      SET status = CASE WHEN status = 'open' THEN 'triaged' ELSE status END,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(complaintId);

    writeAuditLog(db, {
      actor_id: null,
      actor_name: 'MessOps AI Agent',
      actor_role: 'system',
      action: 'AI_TRIAGE_COMPLETED',
      entity_type: 'complaint',
      entity_id: existing.complaint_code,
      details: {
        tools_executed: stepOrder,
        classified_category: latestClassifiedCategory,
        assigned_to: latestAssignedStaffName,
        citations: latestCitedCodes,
      },
    });

    const updated = getComplaintById(db, complaintId, true)!;
    return { complaint: updated, summary: finalSummary, error: null };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI triage failed unexpectedly.';
    db.prepare(`UPDATE complaints SET ai_error = ?, updated_at = datetime('now') WHERE id = ?`).run(
      message,
      complaintId
    );
    writeAuditLog(db, {
      actor_id: null,
      actor_name: 'MessOps AI Agent',
      actor_role: 'system',
      action: 'AI_TRIAGE_FAILED',
      entity_type: 'complaint',
      entity_id: existing.complaint_code,
      details: { error: message },
    });

    const updated = getComplaintById(db, complaintId, true)!;
    return { complaint: updated, summary: null, error: message };
  }
}
