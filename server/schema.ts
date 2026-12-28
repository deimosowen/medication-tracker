import { mailFunctions, mailGrants } from './mail-schema.js'

// Only the provisioning role owns this schema and its migration history.
export const setupSchema = `
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
CREATE SCHEMA IF NOT EXISTS journal;
REVOKE ALL ON SCHEMA journal FROM PUBLIC;
GRANT USAGE ON SCHEMA journal TO journal_app,journal_auth;
REVOKE CREATE ON SCHEMA journal FROM journal_app,journal_auth;
CREATE TABLE IF NOT EXISTS journal.schema_migrations (
  version integer PRIMARY KEY CHECK (version > 0),
  name text NOT NULL UNIQUE,
  checksum text NOT NULL,
  applied_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON journal.schema_migrations FROM PUBLIC,journal_app,journal_auth;
`

// Immutable baseline. Add new table changes to the migration list instead.
export const journalTables = `
CREATE TABLE IF NOT EXISTS journal.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  login text NOT NULL UNIQUE CHECK(length(login) BETWEEN 3 AND 254 AND login=btrim(login)),
  verifier text NOT NULL,
  recovery_digest text UNIQUE,
  is_owner boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS only_one_owner ON journal.accounts (is_owner) WHERE is_owner;
CREATE TABLE IF NOT EXISTS journal.sessions (
  digest text PRIMARY KEY CHECK(length(digest)=64),
  context uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  uid uuid NOT NULL REFERENCES journal.accounts(id) ON DELETE CASCADE,
  seen_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '12 hours'
);
CREATE INDEX IF NOT EXISTS active_sessions ON journal.sessions(uid,expires_at);
CREATE TABLE IF NOT EXISTS journal.documents (
  uid uuid NOT NULL REFERENCES journal.accounts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK(kind IN ('journal','profile','overview')),
  rev bigint NOT NULL CHECK(rev>=0),
  body jsonb NOT NULL CHECK(jsonb_typeof(body)='object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(uid,kind)
);
CREATE TABLE IF NOT EXISTS journal.snapshots (
  uid uuid NOT NULL REFERENCES journal.accounts(id) ON DELETE CASCADE,
  label text NOT NULL,
  body jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(uid,label)
);
CREATE TABLE IF NOT EXISTS journal.installation (
  version integer PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES journal.accounts(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
`

// Reconcile roles, functions, policies and grants after all migrations.
// These are repeatable so a restored database can reapply its access rules.
export const runtimeSchema = `
-- The app cannot read the account directory or the session table directly.
-- An authenticated session digest is set for a single transaction on one connection.
CREATE OR REPLACE FUNCTION journal.actor() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT uid FROM journal.sessions WHERE digest=nullif(current_setting('journal.session',true),'')
 AND expires_at>statement_timestamp() AND seen_at>statement_timestamp()-interval '1 hour'
$$;
ALTER TABLE journal.documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal.documents FORCE ROW LEVEL SECURITY;
ALTER TABLE journal.snapshots ENABLE ROW LEVEL SECURITY;
ALTER TABLE journal.snapshots FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS own_document ON journal.documents;
CREATE POLICY own_document ON journal.documents FOR ALL TO journal_app
 USING (uid=(SELECT journal.actor())) WITH CHECK (uid=(SELECT journal.actor()));
DROP POLICY IF EXISTS own_snapshot ON journal.snapshots;
CREATE POLICY own_snapshot ON journal.snapshots FOR ALL TO journal_app
 USING (uid=(SELECT journal.actor())) WITH CHECK (uid=(SELECT journal.actor()));

-- Count and size limits apply only to new snapshots. Imported history is immutable.
CREATE OR REPLACE FUNCTION journal.trim_snapshots() RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 WITH ranked AS (
   SELECT uid,label,
     row_number() OVER newest AS pos,
     sum(pg_column_size(body)) OVER newest AS bytes
   FROM journal.snapshots WHERE uid=(SELECT journal.actor()) AND label NOT LIKE 'legacy/%'
   WINDOW newest AS (ORDER BY created_at DESC,label DESC ROWS UNBOUNDED PRECEDING)
 )
 DELETE FROM journal.snapshots s USING ranked r
 WHERE s.uid=r.uid AND s.label=r.label AND (r.pos>30 OR (r.pos>1 AND r.bytes>104857600))
$$;
${mailFunctions}
CREATE OR REPLACE FUNCTION journal.credentials(who text)
RETURNS TABLE(id uuid,verifier text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT a.id,a.verifier FROM journal.accounts a WHERE a.login=who OR a.verified_email=who
$$;
CREATE OR REPLACE FUNCTION journal.register(who text,pass text,empty_journal jsonb,empty_profile jsonb,empty_overview jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE new_id uuid;
BEGIN
 IF lower(who)='owner' OR journal.email_policy() THEN RETURN NULL; END IF;
 INSERT INTO journal.accounts(login,verifier) VALUES(who,pass)
 ON CONFLICT(login) DO NOTHING RETURNING id INTO new_id;
 IF new_id IS NOT NULL THEN
  INSERT INTO journal.documents(uid,kind,rev,body) VALUES
    (new_id,'journal',0,empty_journal),(new_id,'profile',0,empty_profile),(new_id,'overview',0,empty_overview);
 END IF;
 RETURN new_id;
END $$;
CREATE OR REPLACE FUNCTION journal.start_session(who uuid,expected text,token text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 PERFORM 1 FROM journal.accounts WHERE id=who AND verifier=expected FOR UPDATE;
 IF NOT FOUND THEN RETURN false; END IF;
 DELETE FROM journal.sessions WHERE expires_at<=now() OR seen_at<=now()-interval '1 hour';
 DELETE FROM journal.sessions WHERE digest IN
   (SELECT digest FROM journal.sessions WHERE uid=who ORDER BY expires_at DESC OFFSET 11);
 INSERT INTO journal.sessions(uid,digest) VALUES(who,token);
 RETURN true;
END $$;
CREATE OR REPLACE FUNCTION journal.lookup_session(token text,touch boolean)
RETURNS TABLE(id uuid,login text,owner boolean,context uuid,expires double precision,recovery boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF touch THEN
  UPDATE journal.sessions SET seen_at=now() WHERE digest=token AND expires_at>now()
   AND seen_at>now()-interval '1 hour' AND seen_at<now()-interval '15 seconds';
 END IF;
 RETURN QUERY SELECT a.id,a.login,a.is_owner,s.context,
  extract(epoch FROM least(s.expires_at,s.seen_at+interval '1 hour'))::double precision*1000,
  a.recovery_digest IS NOT NULL
 FROM journal.sessions s JOIN journal.accounts a ON a.id=s.uid
 WHERE s.digest=token AND s.expires_at>now() AND s.seen_at>now()-interval '1 hour';
END $$;
CREATE OR REPLACE FUNCTION journal.end_session(token text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 DELETE FROM journal.sessions WHERE digest=token
$$;
CREATE OR REPLACE FUNCTION journal.edit_account(token text,expected text,field text,replacement text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE who uuid;
BEGIN
 SELECT a.id INTO who FROM journal.sessions s JOIN journal.accounts a ON a.id=s.uid
 WHERE s.digest=token AND a.verifier=expected AND s.expires_at>now() AND s.seen_at>now()-interval '1 hour'
 FOR UPDATE OF a,s;
 IF who IS NULL THEN RETURN false; END IF;
 IF field='recovery' THEN
  UPDATE journal.accounts SET recovery_digest=replacement WHERE id=who;
  RETURN true;
 ELSIF field='password' THEN
  UPDATE journal.accounts SET verifier=replacement,recovery_digest=NULL WHERE id=who;
 ELSIF field='login' THEN
  IF lower(replacement)='owner' AND NOT EXISTS (SELECT 1 FROM journal.accounts WHERE id=who AND is_owner)
   THEN RETURN false; END IF;
  IF journal.email_policy() AND position('@' IN replacement)>0 AND NOT EXISTS
    (SELECT 1 FROM journal.accounts WHERE id=who AND verified_email=replacement) THEN RETURN false; END IF;
  UPDATE journal.accounts SET login=replacement WHERE id=who;
 ELSE
  RETURN false;
 END IF;
 DELETE FROM journal.sessions WHERE uid=who;
 RETURN true;
END $$;
CREATE OR REPLACE FUNCTION journal.recover(who text,proof text,new_verifier text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE target uuid;
BEGIN
 UPDATE journal.accounts SET verifier=new_verifier,recovery_digest=NULL
 WHERE (login=who OR verified_email=who) AND recovery_digest=proof RETURNING id INTO target;
 IF target IS NOT NULL THEN DELETE FROM journal.sessions WHERE uid=target; END IF;
 RETURN target;
END $$;
REVOKE ALL ON ALL TABLES IN SCHEMA journal FROM PUBLIC,journal_app,journal_auth;
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA journal FROM PUBLIC,journal_app,journal_auth;
GRANT EXECUTE ON FUNCTION journal.actor(),journal.trim_snapshots() TO journal_app;
GRANT EXECUTE ON FUNCTION journal.credentials(text),journal.register(text,text,jsonb,jsonb,jsonb),
 journal.start_session(uuid,text,text),journal.lookup_session(text,boolean),
 journal.end_session(text),journal.edit_account(text,text,text,text),journal.recover(text,text,text)
 TO journal_auth;
GRANT SELECT,UPDATE(rev,body,updated_at) ON journal.documents TO journal_app;
GRANT SELECT,INSERT ON journal.snapshots TO journal_app;
${mailGrants}
`
