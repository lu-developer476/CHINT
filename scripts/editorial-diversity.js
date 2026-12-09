const DEFAULT_CATEGORIES = ['inteligencia-artificial', 'ciencia', 'tecnologia', 'biotecnologia', 'humanidad', 'naturaleza', 'futuro'];

function categoryCountsFromContent(articles = [], drafts = []) {
  const counts = Object.fromEntries(DEFAULT_CATEGORIES.map(category => [category, 0]));
  for (const article of articles) {
    if (article?.status === 'published' && Object.hasOwn(counts, article.category)) counts[article.category]++;
  }
  for (const draft of drafts) {
    const category = draft?.category || draft?.draft?.category;
    if (draft && !String(draft.status || '').startsWith('rejected') && Object.hasOwn(counts, category)) counts[category]++;
  }
  return counts;
}

function selectBalancedCandidates(candidates = [], baseCounts = {}, limit = 1) {
  const remaining = [...candidates];
  const counts = { ...Object.fromEntries(DEFAULT_CATEGORIES.map(category => [category, 0])), ...baseCounts };
  const selected = [];
  const max = Math.max(0, Math.floor(Number(limit) || 0));
  while (remaining.length && selected.length < max) {
    remaining.sort((a, b) => {
      const categoryA = DEFAULT_CATEGORIES.includes(a?.category) ? a.category : 'ciencia';
      const categoryB = DEFAULT_CATEGORIES.includes(b?.category) ? b.category : 'ciencia';
      return (counts[categoryA] || 0) - (counts[categoryB] || 0) ||
        (Number(b?.priorityScore) || 0) - (Number(a?.priorityScore) || 0) ||
        String(b?.publishedAt || '').localeCompare(String(a?.publishedAt || ''));
    });
    const next = remaining.shift();
    selected.push(next);
    const category = DEFAULT_CATEGORIES.includes(next?.category) ? next.category : 'ciencia';
    counts[category] = (counts[category] || 0) + 1;
  }
  return selected;
}

module.exports = { DEFAULT_CATEGORIES, categoryCountsFromContent, selectBalancedCandidates };
