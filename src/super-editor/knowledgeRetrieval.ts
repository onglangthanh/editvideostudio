import { SuperKnowledgeDoc, SuperMessageItem } from './types';

function normalizeViText(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'd')
    .toLowerCase();
}

function tokenize(text: string): Set<string> {
  const tokens = normalizeViText(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 2);
  return new Set(tokens);
}

/**
 * Retrieves only the most relevant facts & snippets for a specific message
 * instead of dumping entire raw documents into AI prompts.
 */
export function retrieveRelevantKnowledgeForMessage(
  message: Pick<
    SuperMessageItem,
    'title' | 'coreMessage' | 'targetAudience' | 'tags' | 'linkedKnowledgeIds'
  >,
  docs: SuperKnowledgeDoc[],
  maxFacts = 10
): {
  matchedDocs: SuperKnowledgeDoc[];
  relevantFacts: string[];
} {
  if (docs.length === 0) {
    return { matchedDocs: [], relevantFacts: [] };
  }

  const queryTokens = tokenize(
    `${message.title} ${message.coreMessage} ${message.targetAudience} ${message.tags.join(' ')}`
  );
  const linkedSet = new Set(message.linkedKnowledgeIds || []);

  const scoredDocs = docs.map((doc) => {
    let score = linkedSet.has(doc.id) ? 50 : 0;
    const docTokens = tokenize(
      `${doc.title} ${doc.summary} ${doc.keywords.join(' ')} ${doc.keyFacts.join(' ')}`
    );
    for (const tok of queryTokens) {
      if (docTokens.has(tok)) score += 3;
    }
    if (doc.keywords.some((k) => queryTokens.has(normalizeViText(k)))) {
      score += 6;
    }
    return { doc, score };
  });

  scoredDocs.sort((a, b) => b.score - a.score || b.doc.updatedAt - a.doc.updatedAt);

  const selectedDocs = scoredDocs
    .filter((d, idx) => d.score > 0 || idx < 2)
    .slice(0, 4)
    .map((d) => d.doc);

  const factCandidates: Array<{ fact: string; score: number }> = [];
  for (const doc of selectedDocs) {
    const isLinked = linkedSet.has(doc.id);
    for (const fact of doc.keyFacts) {
      const fTokens = tokenize(fact);
      let fScore = isLinked ? 10 : 1;
      for (const tok of queryTokens) {
        if (fTokens.has(tok)) fScore += 4;
      }
      factCandidates.push({ fact: `[${doc.title}] ${fact}`, score: fScore });
    }
  }

  factCandidates.sort((a, b) => b.score - a.score);
  const uniqueFacts: string[] = [];
  const seen = new Set<string>();
  for (const cand of factCandidates) {
    if (seen.has(cand.fact)) continue;
    seen.add(cand.fact);
    uniqueFacts.push(cand.fact);
    if (uniqueFacts.length >= maxFacts) break;
  }

  return {
    matchedDocs: selectedDocs,
    relevantFacts: uniqueFacts,
  };
}
