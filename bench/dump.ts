/* Écrit les scénarios rendus (audio float32 48 kHz + vérité terrain JSON) pour prototypage. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SampleSet, render } from './render';
import { scenarios } from './scenarios';

const out = process.argv[2] ?? '/tmp/benchdump';
const sets = (process.argv[3] ?? 'FluidR3_GM,MusyngKite,FatBoy,Salamander').split(',');
mkdirSync(out, { recursive: true });
for (const s of sets) {
  const set = new SampleSet(s);
  for (const sc of scenarios(1)) {
    const sig = render(set, sc.notes, sc.total, sc.render);
    const base = join(out, `${s}__${sc.name.replace(/[:]/g, '_')}`);
    writeFileSync(`${base}.f32`, Buffer.from(sig.buffer));
    writeFileSync(`${base}.json`, JSON.stringify(sc.notes));
  }
  console.log('ok', s);
}
