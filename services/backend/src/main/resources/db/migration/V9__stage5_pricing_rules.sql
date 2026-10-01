-- =====================================================================
-- V9: Stage 5 pricing configuration.
--
-- The payment service refuses to charge without a commission rule
-- (PRICING_NOT_CONFIGURED), which is the safe failure: booking a charge
-- with no configured split would either post a 100%-expert ledger entry
-- that books revenue at zero, or invent a commission in Java. Neither is
-- acceptable, so the rule rows have to exist.
--
-- These are the Wave 1 country defaults. Scope levels are the pricing
-- engine's resolution order: an expert override, then a subcategory rule,
-- then a category rule, then this country default. Adding or changing a
-- commission is a row in `pricing_rules`, never a code change.
-- Tax is 0 here: GST configuration is a counsel question before launch
-- and is recorded as open in STAGE_5_STATUS.md.
-- =====================================================================

INSERT INTO pricing_rules (country_code, currency, platform_fee_bps, tax_rate_bps, active)
SELECT cc.country_code, cc.currency, 2000, 0, TRUE
FROM country_config cc
WHERE NOT EXISTS (
  SELECT 1 FROM pricing_rules pr
  WHERE pr.country_code = cc.country_code
    AND pr.category_key IS NULL AND pr.subcategory_key IS NULL AND pr.expert_id IS NULL
    AND pr.active = TRUE
)
ON CONFLICT DO NOTHING;
