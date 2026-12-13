import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { classifyTreasurySettlementStatus } from './treasury-settlement.util';

describe('classifyTreasurySettlementStatus', () => {
  it('marca Liquidada/Pagado como positive', () => {
    assert.equal(classifyTreasurySettlementStatus('Liquidada'), 'positive');
    assert.equal(classifyTreasurySettlementStatus('Pagado'), 'positive');
  });

  it('marca Autorizada/processing como authorized', () => {
    for (const status of ['Autorizada', 'authorized', 'Processing', 'In Process']) {
      assert.equal(classifyTreasurySettlementStatus(status), 'authorized', status);
    }
  });

  it('deja Por pagar/pending/mediation en in_progress', () => {
    for (const status of ['Por pagar', 'pending', 'action_required', 'in_mediation']) {
      assert.equal(classifyTreasurySettlementStatus(status), 'in_progress', status);
    }
  });

  it('rechaza negativos', () => {
    assert.equal(classifyTreasurySettlementStatus('Denegada'), 'negative');
  });
});
