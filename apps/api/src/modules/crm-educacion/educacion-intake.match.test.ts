import assert from 'node:assert/strict';
import { test } from 'node:test';
import { matchOpenCycle } from './educacion-intake.service';
import { EducacionLeadEntryService } from './educacion-lead-entry.service';

test('una llegada se une al ciclo abierto del mismo curso o al que no tiene curso', () => {
  const dibujo = { id: 'a', interestCourse: 'Dibujo Básico' };
  const libre = { id: 'b', interestCourse: null };
  assert.equal(matchOpenCycle([dibujo], 'dibujo basico ')?.id, 'a');
  assert.equal(matchOpenCycle([dibujo], null)?.id, 'a');
  assert.equal(matchOpenCycle([dibujo, libre], 'Pintura')?.id, 'b');
  assert.ok(!matchOpenCycle([dibujo], 'Pintura'));
  assert.ok(!matchOpenCycle([], 'Pintura'));
});

test('importar no convierte un programa desconocido en «general»', async () => {
  const entry = new EducacionLeadEntryService({ educacionLeadSource: { findMany: async () => [] } } as never, {} as never);
  const result = await entry.import([{ phone: '900555003', name: 'Ana', category: 'Cursos de Arte' }]);
  assert.equal(result.created, 0);
  assert.match(result.invalid[0].reason, /Programa desconocido/);
});
