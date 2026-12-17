import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { horarioSinEdad, ofertaCodigo } from './sige-ofertas';

describe('ofertas de SIGE', () => {
  it('quita la edad del horario solo si viene delante', () => {
    assert.equal(horarioSinEdad('5 a 8 años - Básico MAR (15:30-16:50) JUE (15:30-16:50)', '5 a 8 años - Básico'),
      'MAR (15:30-16:50) JUE (15:30-16:50)');
    assert.equal(horarioSinEdad('LUN (09:00-10:20)', '5 a 8 años - Básico'), 'LUN (09:00-10:20)');
    assert.equal(horarioSinEdad('Adultos', 'Adultos'), 'Adultos');
  });

  it('arma el código con modalidad y mes/año de inicio', () => {
    const fechaInicio = new Date('2027-01-05T00:00:00Z');
    assert.equal(ofertaCodigo({ linea: 'CAC', curso: 'ORLI', sedeSlug: 'san-miguel', fechaInicio }), 'CAC-ORLI-P-0127');
    assert.equal(ofertaCodigo({ linea: 'CAC', curso: 'ORLI', sedeSlug: 'virtual', fechaInicio }), 'CAC-ORLI-V-0127');
    assert.equal(ofertaCodigo({ linea: 'CAC', curso: null, sedeSlug: 'virtual', fechaInicio }), null);
  });
});
