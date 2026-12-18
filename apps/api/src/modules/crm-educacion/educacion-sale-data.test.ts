import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cartShares, documentProblem, invoiceProblem, missingReportData, missingSaleData, personPlace } from './educacion-sale-data';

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

describe('missingReportData', () => {
  it('pide además tipo de documento y género del alumno, no los del contacto', () => {
    const contact = { ...complete, documentType: 'dni', gender: 'femenino' };
    assert.deepEqual(missingReportData(contact), []);
    assert.deepEqual(missingReportData(contact, { ...contact, documentType: null, gender: null }), ['tipo de documento', 'género']);
  });
});

describe('documento y factura', () => {
  it('el DNI tiene 8 dígitos; CE y pasaporte, 8 a 12 letras o números', () => {
    assert.equal(documentProblem('dni', '72921560'), null);
    assert.ok(documentProblem('dni', '7292156A'));
    assert.equal(documentProblem('pasaporte', 'AB123456'), null);
    assert.ok(documentProblem('ce', 'C-123'));
    assert.equal(documentProblem(null, 'x'), null);
  });

  it('la factura pide RUC válido y razón social; la boleta no', () => {
    assert.equal(invoiceProblem('boleta', null, null), null);
    assert.equal(invoiceProblem('factura', '20123456789', 'MALI SAC'), null);
    assert.ok(invoiceProblem('factura', '30123456789', 'MALI SAC'));
    assert.ok(invoiceProblem('factura', '20123456789', ' '));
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

describe('carrito', () => {
  it('reparte el importe por curso sin perder céntimos', () => {
    assert.deepEqual(cartShares(100, 3), [33.34, 33.33, 33.33]);
    assert.deepEqual(cartShares(300, 2), [150, 150]);
    assert.equal(cartShares(99.99, 4).reduce((a, b) => a + b, 0).toFixed(2), '99.99');
  });
});
