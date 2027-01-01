-- The owner's library: films, series, books and games. One owner per deployment, so no user_id.
CREATE TABLE library_items (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  media_type       TEXT NOT NULL CHECK (media_type IN ('movie', 'tv', 'book', 'game')),
  external_id      TEXT NOT NULL CHECK (external_id <> ''),
  title            TEXT NOT NULL CHECK (title <> ''),
  title_sort       TEXT GENERATED ALWAYS AS (lower(title)) STORED,
  year             SMALLINT,
  image_url        TEXT,
  backdrop_url     TEXT,
  -- 0 to 10 whatever scale the source uses; the API converts it.
  catalogue_score  NUMERIC(3, 1) CHECK (catalogue_score BETWEEN 0 AND 10),
  details          JSONB NOT NULL,
  -- NUMERIC(3, 1) rounds a second decimal silently; the API rejects it before it gets here.
  user_rating      NUMERIC(3, 1) CHECK (user_rating BETWEEN 1 AND 10),
  user_note        TEXT CHECK (user_note <> ''),
  is_consumed      BOOLEAN NOT NULL DEFAULT false,
  added_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (media_type, external_id)
);

-- The API uses updated_at to notice that an item changed between reading and writing it, so
-- it must move on every update, including two within one transaction clock tick.
CREATE FUNCTION touch_library_item()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := greatest(clock_timestamp(), OLD.updated_at + interval '1 microsecond');
  RETURN NEW;
END;
$$;

CREATE TRIGGER library_items_touch
  BEFORE UPDATE ON library_items
  FOR EACH ROW EXECUTE FUNCTION touch_library_item();

-- Only the API reaches this table. Row-level security with no policies closes it to every
-- role that does not bypass it, and the grants say the same thing again.
ALTER TABLE library_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE library_items FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE library_items TO service_role;
REVOKE ALL ON FUNCTION touch_library_item() FROM PUBLIC, anon, authenticated;
