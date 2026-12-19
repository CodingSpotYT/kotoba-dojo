#!/usr/bin/env python3
"""Rebuild dict/ from jmdict-simplified (jmdict-examples-eng-*.json).
Usage: python3 tools/build_dict.py path/to/jmdict-examples-eng-3.6.2.json
Output: dict/i<N>.json (headword index), dict/e<M>.json (entries), pos.json, meta.json
Source: https://github.com/scriptin/jmdict-simplified  (JMdict © EDRDG, CC BY-SA 4.0; examples: Tatoeba, CC BY 2.0 FR)
"""
import json, sys, os, collections
src = sys.argv[1]
d = json.load(open(src)); tags = d['tags']
IDX, ESZ = 64, 2500
index = collections.defaultdict(dict); ents = []; posused = set()
for e in d['words']:
    kjo, kno = e['kanji'], e['kana']
    common = any(k['common'] for k in kjo + kno)
    senses, ex = [], None
    for s in e['sense'][:5]:
        g = [x['text'] for x in s['gloss']][:4]
        if not g: continue
        posused.update(s['partOfSpeech']); senses.append([s['partOfSpeech'], g])
        if ex is None and common:
            for x in s['examples']:
                j = [t['text'] for t in x['sentences'] if t['lang'] == 'jpn']; en = [t['text'] for t in x['sentences'] if t['lang'] == 'eng']
                if j and en and len(j[0]) < 50: ex = [j[0], en[0]]; break
    if not senses: continue
    kj = [k['text'] for k in kjo if 'sK' not in k['tags']][:3]
    kn = [k['text'] for k in kno if 'sk' not in k.get('tags', [])][:3]
    if not kn: continue
    i = len(ents); ents.append([kj, kn, senses, ex] if ex else [kj, kn, senses])
    keys = set(kj)
    for k in kno:
        if not kjo or k['common'] or 'uk' in str(e['sense'][0]['misc']): keys.add(k['text'])
    for k in keys: index[ord(k[0]) % IDX].setdefault(k, []).append([i, 0 if common else 1])
os.makedirs('dict', exist_ok=True)
dump = lambda o: json.dumps(o, ensure_ascii=False, separators=(',', ':'))
for i, sh in index.items():
    for k in sh: sh[k] = [x[0] for x in sorted(sh[k], key=lambda x: x[1])]
    open(f'dict/i{i}.json', 'w').write(dump(sh))
for a in range(0, len(ents), ESZ): open(f'dict/e{a // ESZ}.json', 'w').write(dump(ents[a:a + ESZ]))
open('dict/pos.json', 'w').write(dump({k: tags[k] for k in posused if k in tags}))
json.dump({'idx': IDX, 'esz': ESZ}, open('dict/meta.json', 'w'))
print(len(ents), 'entries')
