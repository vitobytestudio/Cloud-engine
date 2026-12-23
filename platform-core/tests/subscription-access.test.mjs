import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getPromotionEndTime,
  resolveMerchantAccess,
  YEAR_END_PROMOTION_ENDS_AT,
  YEAR_END_PROMOTION_ENDS_AT_ISO,
} from '../subscription-access.js';

const eligible = {
  status: 'trial',
  store_created_at: '2026-12-01T12:00:00.000Z',
  trial_ends_at: '2026-12-08T12:00:00.000Z',
};

test('year-end offer ends at midnight at the start of January 11 in Oran (UTC+1)', () => {
  assert.equal(YEAR_END_PROMOTION_ENDS_AT_ISO, '2027-01-10T23:00:00.000Z');
  assert.equal(getPromotionEndTime(), Date.parse('2027-01-10T23:00:00.000Z'));
  assert.equal(getPromotionEndTime({ MERCHANT_PROMOTION_END_AT: '2027-01-10T23:00:00.000Z' }), YEAR_END_PROMOTION_ENDS_AT);
  assert.equal(getPromotionEndTime({ MERCHANT_PROMOTION_END_AT: 'not-a-date' }), YEAR_END_PROMOTION_ENDS_AT);
});

test('eligible existing accounts keep full dashboard access through the offer even after trial expiry', () => {
  const access = resolveMerchantAccess(eligible, Date.parse('2027-01-10T22:59:59.999Z'));
  assert.equal(access.accessAllowed, true);
  assert.equal(access.promotionActive, true);
  assert.equal(access.accessEndsAt, YEAR_END_PROMOTION_ENDS_AT_ISO);
  assert.equal(access.trialIsCurrent, false);
});

test('access closes precisely at the offer deadline unless a paid subscription is still active', () => {
  const atBoundary = resolveMerchantAccess(eligible, YEAR_END_PROMOTION_ENDS_AT);
  assert.equal(atBoundary.accessAllowed, false);
  assert.equal(atBoundary.promotionActive, false);
  assert.equal(atBoundary.accessEndsAt, YEAR_END_PROMOTION_ENDS_AT_ISO);
  const paid = resolveMerchantAccess({
    ...eligible,
    status: 'active',
    subscription_id: 'subscription-1',
    subscription_starts_at: '2026-12-01T00:00:00.000Z',
    subscription_ends_at: '2027-02-01T00:00:00.000Z',
  }, YEAR_END_PROMOTION_ENDS_AT);
  assert.equal(paid.accessAllowed, true);
  assert.equal(paid.accessEndsAt, '2027-02-01T00:00:00.000Z');
});

test('promotion fails closed for records without a valid creation timestamp', () => {
  const access = resolveMerchantAccess({ ...eligible, store_created_at: null }, Date.parse('2026-12-15T00:00:00.000Z'));
  assert.equal(access.promotionActive, false);
  assert.equal(access.accessAllowed, false);
});

test('suspended and cancelled accounts never receive promotional or trial access', () => {
  for (const status of ['suspended', 'cancelled']) {
    const access = resolveMerchantAccess({ ...eligible, status }, Date.parse('2026-12-15T00:00:00.000Z'));
    assert.equal(access.accessAllowed, false, status);
    assert.equal(access.promotionActive, false, status);
    assert.equal(access.trialIsCurrent, false, status);
  }
});

test('trial access for stores created before the offer cannot outlast the promotion deadline', () => {
  const access = resolveMerchantAccess({
    ...eligible,
    trial_ends_at: '2027-02-01T00:00:00.000Z',
  }, YEAR_END_PROMOTION_ENDS_AT - 1);
  assert.equal(access.accessAllowed, true);
  assert.equal(access.accessEndsAt, YEAR_END_PROMOTION_ENDS_AT_ISO);
  const postOfferSignup = resolveMerchantAccess({
    ...eligible,
    store_created_at: YEAR_END_PROMOTION_ENDS_AT_ISO,
    trial_ends_at: '2027-01-18T00:00:00.000Z',
  }, YEAR_END_PROMOTION_ENDS_AT);
  assert.equal(postOfferSignup.accessAllowed, true);
  assert.equal(postOfferSignup.accessEndsAt, '2027-01-18T00:00:00.000Z');
});
