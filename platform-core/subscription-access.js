// Midnight immediately after January 10 in Oran (UTC+1); the offer includes that full local day.
export const YEAR_END_PROMOTION_ENDS_AT = Date.parse('2027-01-10T23:00:00.000Z');
export const YEAR_END_PROMOTION_ENDS_AT_ISO = new Date(YEAR_END_PROMOTION_ENDS_AT).toISOString();

export function getPromotionEndTime(env = {}) {
  const configuredEnd = Date.parse(env.MERCHANT_PROMOTION_END_AT || '');
  return Number.isFinite(configuredEnd) ? configuredEnd : YEAR_END_PROMOTION_ENDS_AT;
}

export function resolveMerchantAccess(account, nowMs = Date.now(), promotionEndsAt = YEAR_END_PROMOTION_ENDS_AT) {
  const status = account.status;
  const suspended = ['suspended', 'cancelled'].includes(status);
  const createdAt = Date.parse(account.store_created_at || '');
  const eligibleForPromotion = Number.isFinite(createdAt) && createdAt < promotionEndsAt;
  const promotionActive = !suspended && eligibleForPromotion && nowMs < promotionEndsAt;
  const storedTrialEnd = Date.parse(account.trial_ends_at || '');
  const trialEndsAt = eligibleForPromotion ? Math.min(storedTrialEnd, promotionEndsAt) : storedTrialEnd;
  const trialIsCurrent = !suspended && status === 'trial' && Number.isFinite(trialEndsAt) && trialEndsAt > nowMs;
  const subscriptionStartsAt = Date.parse(account.subscription_starts_at || '');
  const subscriptionEndsAt = Date.parse(account.subscription_ends_at || '');
  const subscriptionIsCurrent = !suspended && status === 'active' && Boolean(account.subscription_id)
    && Number.isFinite(subscriptionStartsAt) && subscriptionStartsAt <= nowMs
    && Number.isFinite(subscriptionEndsAt) && subscriptionEndsAt > nowMs;
  const validEndTimes = [
    promotionActive ? promotionEndsAt : 0,
    trialIsCurrent ? trialEndsAt : 0,
    subscriptionIsCurrent ? subscriptionEndsAt : 0,
  ].filter(value => value > nowMs);
  const accessAllowed = validEndTimes.length > 0;
  const accessEndsAt = accessAllowed
    ? new Date(Math.max(...validEndTimes)).toISOString()
    : eligibleForPromotion && nowMs >= promotionEndsAt
      ? new Date(promotionEndsAt).toISOString()
      : account.last_subscription_ends_at || (Number.isFinite(trialEndsAt) ? new Date(trialEndsAt).toISOString() : null);
  return { accessAllowed, accessEndsAt, promotionActive, trialIsCurrent, subscriptionIsCurrent };
}
