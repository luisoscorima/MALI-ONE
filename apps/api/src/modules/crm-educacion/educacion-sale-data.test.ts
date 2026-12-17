import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { missingSaleData, personPlace } from './educacion-sale-data';

const complete = { name: 'Ana', lastName: 'Pérez', documentId: '72921560', phone: '+51999999999', email: 'ana@mail.pe' };

describe('missingSaleData', () => {
  it('acepta la ficha completa del contacto que estudia', () => {
    assert.deepEqual(missingSaleData(complete), []);
  });

  it('el participante usa celular y correo del contacto', () => {
    const child = { name: 'Luis', lastName: 'Pérez', documentId: 'CE0012345', phone: null, email: null };
    assert.deepEqual(missingSaleData(complete, child), []);
    assert.deepEqual(missingSaleData(complete, { ...child, email: 'inválido' }), []);
  });

  it('pide los datos del participante, no los del contacto', () => {
    const child = { name: 'Luis', lastName: null, documentId: '123', phone: null, email: null };
    assert.deepEqual(missingSaleData(complete, child), ['apellido', 'documento']);
  });

  it('marca celular y correo faltantes', () => {
    assert.deepEqual(missingSaleData({ ...complete, phone: ' ', email: 'sin-arroba' }), ['celular', 'correo']);
  });
});

describe('lugar de la persona', () => {
  it('un distrito de Lima fija el departamento Lima; otro departamento borra el distrito', () => {
    assert.deepEqual(personPlace('Miraflores', undefined), { district: 'Miraflores', department: 'Lima' });
    assert.throws(() => personPlace('Miraflores', 'Cusco'));
    assert.deepEqual(personPlace(undefined, 'Cusco'), { district: null, department: 'Cusco' });
    assert.deepEqual(personPlace(null, null), { district: null, department: null });
    // Lima sin distrito (provincias de Lima) conserva lo que hubiera; sin cambios, nada cambia.
    assert.deepEqual(personPlace(undefined, 'Lima'), { district: undefined, department: 'Lima' });
    assert.deepEqual(personPlace(undefined, undefined), { district: undefined, department: undefined });
  });
});
