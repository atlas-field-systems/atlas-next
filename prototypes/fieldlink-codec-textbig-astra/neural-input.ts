import { readFileSync, writeFileSync } from 'node:fs';
import { makeEvaluationCorpus } from './realistic-corpus.ts';
const corpus = makeEvaluationCorpus().flatMap(({record,type}) => {
  if (!['observation','task','taskStateReport'].includes(type)) return [];
  const {description,reason} = record as {description?: string; reason?: string};
  const text = description ?? reason;
  return text === undefined ? [] : [text];
});
const held = readFileSync('held-out.txt','utf8').split(/\r?\n/).filter(s => s && !s.startsWith('['));
writeFileSync('.models/input.json',JSON.stringify({held,corpus}));
