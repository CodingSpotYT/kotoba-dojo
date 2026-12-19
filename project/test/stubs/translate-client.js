const mem = new Map();
export const translator = {
  peek: (t) => mem.get(t),
  async translate(texts) {
    return texts.map((t) => {
      if (!mem.has(t)) mem.set(t, t.replace(/[A-Za-z][^⟦]*?/g, (m) => m)); // identity stub; DOM tests do not enable translation
      return mem.get(t);
    });
  },
  async translateToEnglish(texts) {
    return texts.map((t) => t === '今日は学校に行きます。' ? 'I go to school today.' : 'EN:' + t);
  },
  status: async () => ({ engine: 'stub', availability: 'available', ready: true }),
  prepare: async () => ({ engine: 'stub', ready: true }),
  clearMemory: () => mem.clear(),
};
