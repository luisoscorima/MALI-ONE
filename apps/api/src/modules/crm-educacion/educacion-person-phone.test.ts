import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { phoneKey } from './educacion-person-phone';

describe('phoneKey · una sola regla de teléfono', () => {
  it('el mismo número con o sin +51, espacios o guiones da la misma clave', () => {
    for (const raw of ['+51 987 654 321', '51987654321', '987-654-321', '+51987654321']) {
      assert.equal(phoneKey(raw), '987654321');
    }
  });
  it('números cortos o vacíos no reconocen a nadie', () => {
    assert.equal(phoneKey('12345'), null);
    assert.equal(phoneKey(''), null);
    assert.equal(phoneKey(null), null);
  });
});
