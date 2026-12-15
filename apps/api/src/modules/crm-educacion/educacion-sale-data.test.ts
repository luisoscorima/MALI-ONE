import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { missingSaleData } from './educacion-sale-data';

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
