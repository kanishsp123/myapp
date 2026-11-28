import type { ComplaintCategory, MealType, RecurringAlert } from '../src/types.ts';

const STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'was', 'were', 'are',
  'have', 'has', 'had', 'not', 'but', 'very', 'too', 'they', 'their', 'there',
  'been', 'being', 'during', 'today', 'yesterday', 'mess', 'hall', 'food',
  'served', 'serving', 'students', 'student', 'please', 'about', 'into', 'over',
  'after', 'before', 'when', 'where', 'which', 'while', 'also', 'some', 'more',
  'than', 'just', 'like', 'even', 'only', 'much', 'many', 'most', 'could',
  'would', 'should', 'still', 'again', 'found', 'noticed', 'looks', 'looked',
]);

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length === 0 || a.length !== b.length) {
    return 0;
  }
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    const va = a[i];
    const vb = b[i];
    dot += va * vb;
    normA += va * va;
    normB += vb * vb;
  }
  if (normA === 0 || normB === 0) {
    return 0;
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 3 && !STOP_WORDS.has(t));
}

export function keywordSimilarity(query: string, candidateText: string): number {
  const qTokens = tokenize(query);
  const cTokens = tokenize(candidateText);
  if (qTokens.length === 0 || cTokens.length === 0) {
    return 0;
  }

  const qSet = new Set(qTokens);
  const cSet = new Set(cTokens);
  let overlap = 0;

  for (const qt of qSet) {
    if (cSet.has(qt)) {
      overlap += 1;
    } else {
      // Partial stem match for domain words (e.g. "undercooked" vs "cook")
      for (const ct of cSet) {
        if (qt.length >= 5 && ct.length >= 5 && (ct.startsWith(qt.slice(0, 5)) || qt.startsWith(ct.slice(0, 5)))) {
          overlap += 0.6;
          break;
        }
      }
    }
  }

  // Dice-like normalized similarity weighted toward query recall
  const queryCoverage = overlap / qSet.size;
  const jaccardLike = (2 * overlap) / (qSet.size + cSet.size);
  return Math.min(1, Number((0.65 * queryCoverage + 0.35 * jaccardLike).toFixed(4)));
}

export interface SimilarityCandidate<T> {
  item: T;
  text: string;
  embedding: number[] | null;
}

export interface RankedMatch<T> {
  item: T;
  score: number;
  method: 'semantic' | 'keyword_fallback';
}

export function rankSimilarItems<T>(
  queryText: string,
  queryEmbedding: number[] | null,
  candidates: Array<SimilarityCandidate<T>>,
  topK = 3,
  minScore = 0.05
): Array<RankedMatch<T>> {
  const scored: Array<RankedMatch<T>> = candidates.map((candidate) => {
    if (
      queryEmbedding &&
      queryEmbedding.length > 0 &&
      candidate.embedding &&
      candidate.embedding.length === queryEmbedding.length
    ) {
      const semanticScore = Math.max(0, cosineSimilarity(queryEmbedding, candidate.embedding));
      return {
        item: candidate.item,
        score: Number(semanticScore.toFixed(4)),
        method: 'semantic' as const,
      };
    }

    const kwScore = keywordSimilarity(queryText, candidate.text);
    return {
      item: candidate.item,
      score: Number(kwScore.toFixed(4)),
      method: 'keyword_fallback' as const,
    };
  });

  return scored
    .filter((entry) => entry.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
}

export interface ClusterableComplaint {
  id: number;
  complaint_code: string;
  category: ComplaintCategory;
  meal: MealType;
  description: string;
  severity: number | null;
  embedding: number[] | null;
  created_at: string;
}

export function detectRecurringIssueClusters(
  complaints: ClusterableComplaint[],
  options: {
    now?: Date;
    windowDays?: number;
    minClusterSize?: number;
    semanticThreshold?: number;
    keywordThreshold?: number;
  } = {}
): RecurringAlert[] {
  const now = options.now ?? new Date();
  const windowDays = options.windowDays ?? 7;
  const minClusterSize = options.minClusterSize ?? 3;
  const semanticThreshold = options.semanticThreshold ?? 0.72;
  const keywordThreshold = options.keywordThreshold ?? 0.24;

  const cutoffMs = now.getTime() - windowDays * 24 * 60 * 60 * 1000;
  const recent = complaints.filter((c) => {
    const parsed = Date.parse(c.created_at.includes('T') ? c.created_at : `${c.created_at.replace(' ', 'T')}Z`);
    return !Number.isNaN(parsed) && parsed >= cutoffMs;
  });

  const clusters: ClusterableComplaint[][] = [];

  for (const complaint of recent) {
    let assignedCluster: ClusterableComplaint[] | null = null;
    let bestScore = -1;

    for (const cluster of clusters) {
      const anchor = cluster[0];
      if (anchor.category !== complaint.category) {
        continue;
      }

      let similarity = 0;
      let threshold = keywordThreshold;

      if (
        complaint.embedding &&
        anchor.embedding &&
        complaint.embedding.length === anchor.embedding.length &&
        complaint.embedding.length > 0
      ) {
        similarity = cosineSimilarity(complaint.embedding, anchor.embedding);
        threshold = semanticThreshold;
      } else {
        similarity = keywordSimilarity(complaint.description, anchor.description);
      }

      if (similarity >= threshold && similarity > bestScore) {
        bestScore = similarity;
        assignedCluster = cluster;
      }
    }

    if (assignedCluster) {
      assignedCluster.push(complaint);
    } else {
      clusters.push([complaint]);
    }
  }

  const recommendations: Record<ComplaintCategory, string> = {
    hygiene: 'Trigger immediate kitchen & dining sanitation audit and verify food-handling compliance.',
    quality: 'Inspect batch cooking temperature, ingredient freshness logs, and conduct chef tasting sign-off.',
    quantity: 'Recalibrate serving ladles and review headcount forecasting for peak meal hours.',
    other: 'Review dining hall service operations and floor supervisor shift checklist.',
  };

  return clusters
    .filter((cluster) => cluster.length >= minClusterSize)
    .map((cluster, idx) => {
      // Derive top 3 recurring keywords across cluster descriptions for a clear human-readable title
      const tokenFreq = new Map<string, number>();
      for (const item of cluster) {
        const uniqueTokens = new Set(tokenize(item.description));
        for (const t of uniqueTokens) {
          tokenFreq.set(t, (tokenFreq.get(t) ?? 0) + 1);
        }
      }
      const topTerms = [...tokenFreq.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([term]) => term.charAt(0).toUpperCase() + term.slice(1));

      const meals = new Set(cluster.map((c) => c.meal));
      const meal: MealType | 'mixed' = meals.size === 1 ? [...meals][0] : 'mixed';
      const severities = cluster.map((c) => c.severity ?? 3);
      const avgSeverity = Number(
        (severities.reduce((sum, s) => sum + s, 0) / severities.length).toFixed(1)
      );
      const sortedByDate = [...cluster].sort((a, b) => b.created_at.localeCompare(a.created_at));
      const category = cluster[0].category;

      return {
        id: `cluster-${category}-${idx + 1}`,
        title:
          topTerms.length > 0
            ? `Recurring ${category} issue: ${topTerms.join(', ')}`
            : `Recurring ${category} complaints (${cluster.length} reports)`,
        category,
        meal,
        count: cluster.length,
        avg_severity: avgSeverity,
        window_days: windowDays,
        complaint_codes: sortedByDate.map((c) => c.complaint_code),
        latest_created_at: sortedByDate[0].created_at,
        recommended_action: recommendations[category],
      };
    })
    .sort((a, b) => b.count - a.count || b.avg_severity - a.avg_severity);
}
