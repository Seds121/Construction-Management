-- Helper functions used by column defaults and row-level security policies.

-- Time-ordered UUID v7 (RFC 9562). PostgreSQL 18 ships uuidv7(); this keeps 16 supported.
CREATE OR REPLACE FUNCTION uuid_generate_v7() RETURNS uuid
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  ts bytea := substring(int8send(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint) FROM 3);
  b bytea := uuid_send(gen_random_uuid());
BEGIN
  b := overlay(b PLACING ts FROM 1 FOR 6);
  b := set_byte(b, 6, (b'0111' || get_byte(b, 6)::bit(4))::bit(8)::int);
  RETURN encode(b, 'hex')::uuid;
END $$;
--> statement-breakpoint
-- The tenant of the current transaction, set by the API with set_config('app.company_id', ..., true).
CREATE OR REPLACE FUNCTION app_current_company() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.company_id', true), '')::uuid $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_current_user() RETURNS uuid
LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
