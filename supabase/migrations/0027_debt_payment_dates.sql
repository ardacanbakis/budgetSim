-- 0027: a debt's payments on the days the paperwork says.
--
-- A custom schedule (0014) holds each payment's amount and puts them a month
-- apart from a month after borrowing. Plenty of loans don't: a first payment
-- two months out (a grace period), a skipped month, a bigger last one on a
-- different day. custom_dates holds the day of each payment, in order, for
-- those; null keeps the monthly days, which is every debt written before.
--
-- A database where this hasn't run yet still saves every debt whose payments
-- are monthly; only a plan with its own days needs it. Idempotent: re-running
-- is safe.

alter table loans add column if not exists custom_dates jsonb;
