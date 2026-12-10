const { randomUUID } = require('node:crypto');

class GeminiGrounding {
  constructor(includeSources) {
    this.includeSources = includeSources;
    this.queries = new Set();
    this.groundings = [];
    this.chunks = [];
  }

  read(payload) {
    const grounding = payload.candidates?.[0]?.groundingMetadata;
    if (!grounding) return;
    for (const query of grounding.webSearchQueries ?? []) {
      if (typeof query === 'string' && query.trim()) this.queries.add(query);
    }
    if (grounding.groundingChunks?.length) this.chunks = grounding.groundingChunks;
    if (grounding.groundingSupports?.length) {
      this.groundings.push({ supports: grounding.groundingSupports, chunks: this.chunks });
    }
  }

  result(text = '') {
    const sources = new Map();
    for (const chunk of [...this.groundings.flatMap(grounding => grounding.chunks), ...this.chunks]) {
      const web = chunk?.web;
      if (typeof web?.uri === 'string' && /^https?:\/\//i.test(web.uri)) sources.set(web.uri, web.title || web.uri);
    }
    if (!this.queries.size && !sources.size) return { annotations: [] };
    const queries = [...this.queries];
    const action = { type: 'search', ...(queries.length ? { query: queries[0], queries } : {}) };
    if (this.includeSources) action.sources = [...sources.keys()].map(url => ({ type: 'url', url }));
    const search = { id: `ws_${randomUUID()}`, type: 'web_search_call', status: 'completed', action };
    const annotations = [];
    const seen = new Set();
    const bytes = Buffer.from(text);
    for (const { supports, chunks } of this.groundings) {
      for (const support of supports) {
        const { startIndex = 0, endIndex, text: excerpt } = support.segment ?? {};
        if (!Number.isInteger(startIndex) || !Number.isInteger(endIndex) || startIndex < 0 || endIndex <= startIndex) continue;
        const matched = bytes.subarray(startIndex, endIndex).toString();
        let start = bytes.subarray(0, startIndex).toString().length;
        let end = start + matched.length;
        if (excerpt && matched !== excerpt) {
          start = text.indexOf(excerpt);
          if (start < 0 || text.indexOf(excerpt, start + 1) >= 0) continue;
          end = start + excerpt.length;
        } else if (endIndex > bytes.length || matched.includes('\uFFFD')) continue;
        for (const index of support.groundingChunkIndices ?? []) {
          const url = chunks[index]?.web?.uri;
          const key = JSON.stringify([start, end, url]);
          if (!sources.has(url) || seen.has(key)) continue;
          seen.add(key);
          annotations.push({ type: 'url_citation', start_index: [...text.slice(0, start)].length,
            end_index: [...text.slice(0, end)].length, url, title: sources.get(url) });
        }
      }
    }
    return { search, annotations };
  }
}

module.exports = { GeminiGrounding };
