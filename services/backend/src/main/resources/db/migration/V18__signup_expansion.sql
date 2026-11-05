-- Signup expansion: customer bio and expert portfolio link.
--
-- Customer side: the signup form now captures an optional short bio (interests
-- already exists from V1 as user_profiles.interests TEXT[] NOT NULL DEFAULT '{}').
-- Free text, never parsed; covered by the DSAR export/erasure paths like the
-- rest of user_profiles.
--
-- Expert side: the 4-step funnel's PROFILE step accepts an optional portfolio
-- link, persisted per-locale next to headline and bio so the public profile can
-- render it wherever it renders the rest of the expert's own words.

ALTER TABLE user_profiles ADD COLUMN bio TEXT;

ALTER TABLE expert_translations ADD COLUMN portfolio_url TEXT;
