-- Migration: Add Owner Availability Check tracking columns, backfill, index, and auto-schedule trigger
-- Rent / Sale+Rent (listing_type IN (1, 2) or rent_price > 0) -> 14 days
-- Sale only (listing_type = 0 and no rent_price)               -> 30 days
-- Status codes: 1 = ACTIVE, 6 = ARCHIVED

ALTER TABLE public.properties_core
  ADD COLUMN IF NOT EXISTS last_verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS next_check_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS check_attempt_count INTEGER NOT NULL DEFAULT 0;

-- Backfill existing ACTIVE, non-deleted properties
UPDATE public.properties_core
SET
  last_verified_at = COALESCE(last_verified_at, updated_at, created_at, now()),
  next_check_at = COALESCE(
    next_check_at,
    COALESCE(last_verified_at, updated_at, created_at, now())
      + CASE
          WHEN listing_type IN (1, 2) THEN INTERVAL '14 days'
          ELSE INTERVAL '30 days'
        END
  )
WHERE status = 1
  AND deleted_at IS NULL
  AND (last_verified_at IS NULL OR next_check_at IS NULL);

-- Partial B-tree index for fast daily Inngest & Telegram queue lookups
CREATE INDEX IF NOT EXISTS idx_properties_core_next_check_active
  ON public.properties_core (next_check_at ASC)
  WHERE status = 1 AND deleted_at IS NULL AND next_check_at IS NOT NULL;

-- Trigger function: automatically schedule next_check_at on INSERT or reactivation to ACTIVE
CREATE OR REPLACE FUNCTION public.sync_property_owner_check_schedule()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  check_interval INTERVAL;
BEGIN
  check_interval := CASE
    WHEN NEW.listing_type IN (1, 2) THEN INTERVAL '14 days'
    ELSE INTERVAL '30 days'
  END;

  IF NEW.status = 1 AND NEW.deleted_at IS NULL THEN
    IF TG_OP = 'INSERT' THEN
      IF NEW.last_verified_at IS NULL THEN
        NEW.last_verified_at := COALESCE(NEW.updated_at, NEW.created_at, now());
      END IF;
      IF NEW.next_check_at IS NULL THEN
        NEW.next_check_at := NEW.last_verified_at + check_interval;
      END IF;
    ELSIF TG_OP = 'UPDATE' THEN
      -- Reactivated from ARCHIVED/DRAFT/deleted back to ACTIVE
      IF (OLD.status IS DISTINCT FROM 1 OR OLD.deleted_at IS NOT NULL) THEN
        NEW.check_attempt_count := 0;
        IF NEW.last_verified_at IS NULL OR NEW.last_verified_at IS NOT DISTINCT FROM OLD.last_verified_at THEN
          NEW.last_verified_at := now();
        END IF;
        IF NEW.next_check_at IS NULL OR NEW.next_check_at IS NOT DISTINCT FROM OLD.next_check_at THEN
          NEW.next_check_at := NEW.last_verified_at + check_interval;
        END IF;
      ELSIF NEW.next_check_at IS NULL THEN
        NEW.next_check_at := COALESCE(NEW.last_verified_at, NEW.updated_at, now()) + check_interval;
      END IF;
    END IF;
  ELSE
    -- Non-active or soft-deleted properties should not sit in the check queue
    NEW.next_check_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_property_owner_check_schedule ON public.properties_core;

CREATE TRIGGER trg_sync_property_owner_check_schedule
  BEFORE INSERT OR UPDATE OF status, deleted_at, listing_type, rent_price, last_verified_at, next_check_at
  ON public.properties_core
  FOR EACH ROW
  EXECUTE FUNCTION public.sync_property_owner_check_schedule();
