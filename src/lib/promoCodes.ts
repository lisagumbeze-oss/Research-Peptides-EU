import {
  ACTIVE_SEASONAL_CAMPAIGN,
  isValidAnyPromoCode,
  normalizePromoCodeInput,
} from '../../shared/seasonalPromo';

export const PRIMARY_PROMO_CODE = 'PEPTIDE10';
export const SEASONAL_PROMO_CODE = ACTIVE_SEASONAL_CAMPAIGN.code;
export const PROMO_DISCOUNT_PERCENT = 10;

export function normalizePromoCode(input: string): string {
  return normalizePromoCodeInput(input);
}

export function isValidPromoCode(input: string): boolean {
  return isValidAnyPromoCode(input);
}
