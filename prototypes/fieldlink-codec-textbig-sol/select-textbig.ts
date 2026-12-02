// This entry point reads the training corpus validation splits only.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { Reader, Writer } from './bits.ts';
import { budgets, settings, staticCodec, StaticTable, type TableName } from './static-textbig.ts';
import { readStaticText, writeStaticText } from './text-codec.ts';

const sources = ['wiki', 'noaa'].map(source =>
  readFileSync(new URL('./.models/' + source + '-validation.txt', import.meta.url), 'utf8').trimEnd().split('\n'));
const utf8 = new TextEncoder();
const totals = sources.map(notes => notes.reduce((sum, note) => sum + utf8.encode(note).length, 0));
const selected = budgets.map(budget => {
  const names: TableName[] = [budget, `${budget}-char`];
  const scores = names.flatMap(name => {
    const table = new StaticTable(name);
    return settings.filter(setting => Boolean(setting.words) === (name === budget)).map(setting => {
      const codec = staticCodec(table, setting);
      const ratios = sources.map((notes, i) => notes.reduce((sum, note) => {
        const writer = new Writer();
        writeStaticText(writer, codec, note, true);
        const bytes = writer.done();
        assert.equal(readStaticText(new Reader(bytes), codec, true), note);
        return sum + bytes.length;
      }, 0) / totals[i]);
      return {table: name, setting: setting.name, ratios, mean: (ratios[0] + ratios[1]) / 2};
    });
  }).sort((a, b) => a.mean - b.mean);
  console.log(budget, ...scores.map(({setting, mean}) => setting + '=' + (100 * mean).toFixed(3) + '%'));
  return {budget, winner: scores[0], scores};
});
writeFileSync(new URL('./textbig-selected.json', import.meta.url), JSON.stringify(selected, null, 2) + '\n');
