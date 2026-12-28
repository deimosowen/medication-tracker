// Loaded by the provisioning role. Permissions are granted after all objects exist.
export const mailTables = `
ALTER TABLE journal.accounts ADD COLUMN IF NOT EXISTS verified_email text;
ALTER TABLE journal.accounts ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
ALTER TABLE journal.accounts ADD COLUMN IF NOT EXISTS mail_epoch bigint NOT NULL DEFAULT 0;
ALTER TABLE journal.installation ADD COLUMN IF NOT EXISTS require_email boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX IF NOT EXISTS verified_addresses ON journal.accounts (verified_email)
 WHERE verified_email IS NOT NULL;

-- Only the digest of the random browser ticket and the ticket-bound code are stored.
CREATE TABLE IF NOT EXISTS journal.email_requests (
 ticket text PRIMARY KEY CHECK(length(ticket)=64),
 purpose text NOT NULL CHECK(purpose IN ('signup','reset','bind')),
 address text NOT NULL CHECK(length(address) BETWEEN 5 AND 254),
 uid uuid REFERENCES journal.accounts(id) ON DELETE CASCADE,
 mail_epoch bigint,
 bound_session text,
 proof text NOT NULL CHECK(length(proof)=64),
 attempts integer NOT NULL DEFAULT 0,
 expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes',
 CHECK ((uid IS NULL)=(purpose='signup')),
 CHECK ((bound_session IS NOT NULL)=(purpose='bind'))
);
CREATE INDEX IF NOT EXISTS email_expiry ON journal.email_requests(expires_at);
CREATE TABLE IF NOT EXISTS journal.mail_limits (
 recipient text NOT NULL,
 purpose text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS mail_by_recipient ON journal.mail_limits(recipient,created_at);
CREATE INDEX IF NOT EXISTS mail_by_time ON journal.mail_limits(created_at);
`

export const mailFunctions = `
CREATE OR REPLACE FUNCTION journal.email_policy() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT COALESCE((SELECT require_email FROM journal.installation LIMIT 1),false)
$$;
CREATE OR REPLACE FUNCTION journal.email_for_session(token text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
 SELECT a.verified_email FROM journal.sessions s JOIN journal.accounts a ON a.id=s.uid
 WHERE s.digest=token AND s.expires_at>now() AND s.seen_at>now()-interval '1 hour'
$$;

CREATE OR REPLACE FUNCTION journal.bump_mail_epoch() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,pg_temp AS $$
BEGIN
 IF NEW.verifier IS DISTINCT FROM OLD.verifier OR NEW.login IS DISTINCT FROM OLD.login
    OR NEW.verified_email IS DISTINCT FROM OLD.verified_email THEN
  NEW.mail_epoch:=OLD.mail_epoch+1;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS invalidate_mail ON journal.accounts;
CREATE TRIGGER invalidate_mail BEFORE UPDATE OF verifier,login,verified_email ON journal.accounts
 FOR EACH ROW EXECUTE FUNCTION journal.bump_mail_epoch();

CREATE OR REPLACE FUNCTION journal.issue_email(
 action text, destination text, address_key text, ticket_hash text, code_hash text, token text, expected text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE who uuid; epoch bigint; can_send boolean:=false;
BEGIN
 IF NOT journal.email_policy() OR action NOT IN ('signup','reset','bind')
    OR destination<>lower(destination) OR length(address_key)<>64 THEN RETURN 'skip'; END IF;
 IF action='bind' THEN
  SELECT a.id,a.mail_epoch INTO who,epoch
    FROM journal.sessions s JOIN journal.accounts a ON a.id=s.uid
    WHERE s.digest=token AND a.verifier=expected AND s.expires_at>now()
    AND s.seen_at>now()-interval '1 hour';
  IF who IS NULL THEN RETURN 'expired'; END IF;
  IF EXISTS(SELECT 1 FROM journal.accounts WHERE verified_email=destination
      OR (login=destination AND id<>who)) THEN RETURN 'unavailable'; END IF;
  can_send:=true;
 ELSIF action='signup' THEN
  can_send:=NOT EXISTS(SELECT 1 FROM journal.accounts WHERE login=destination OR verified_email=destination);
 ELSE
  SELECT id,mail_epoch INTO who,epoch FROM journal.accounts WHERE verified_email=destination;
  can_send:=who IS NOT NULL;
 END IF;

 PERFORM pg_advisory_xact_lock(426021,2);
 DELETE FROM journal.email_requests WHERE expires_at<=now();
 DELETE FROM journal.mail_limits WHERE created_at<now()-interval '24 hours';
 IF EXISTS (SELECT 1 FROM journal.mail_limits WHERE recipient=address_key
        AND purpose=action AND created_at>now()-interval '60 seconds')
    OR (SELECT count(*) FROM journal.mail_limits WHERE recipient=address_key
        AND created_at>now()-interval '1 hour')>=5
    OR (SELECT count(*) FROM journal.mail_limits WHERE recipient=address_key)>=12
    OR (SELECT count(*) FROM journal.mail_limits WHERE created_at>now()-interval '1 hour')>=120
    THEN RETURN 'skip'; END IF;
 IF NOT can_send THEN RETURN 'skip'; END IF;
 INSERT INTO journal.mail_limits(recipient,purpose) VALUES(address_key,action);
 INSERT INTO journal.email_requests(ticket,purpose,address,uid,mail_epoch,bound_session,proof)
 VALUES(ticket_hash,action,destination,who,epoch,CASE WHEN action='bind' THEN token END,code_hash);
 RETURN 'send';
END $$;

CREATE OR REPLACE FUNCTION journal.complete_email(
 action text, ticket_hash text, code_hash text, token text, new_verifier text,
 empty_journal jsonb, empty_profile jsonb, empty_overview jsonb
) RETURNS TABLE(account_id uuid,previous_email text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS $$
DECLARE item journal.email_requests%ROWTYPE; who uuid; previous text;
BEGIN
 IF NOT journal.email_policy() THEN RETURN; END IF;
 SELECT * INTO item FROM journal.email_requests WHERE ticket=ticket_hash AND purpose=action FOR UPDATE;
 IF NOT FOUND OR item.expires_at<=clock_timestamp() OR item.attempts>=5 THEN RETURN; END IF;
 IF action='bind' AND item.bound_session IS DISTINCT FROM token THEN RETURN; END IF;
 IF item.proof IS DISTINCT FROM code_hash THEN
   UPDATE journal.email_requests SET attempts=attempts+1 WHERE ticket=ticket_hash;
   RETURN;
 END IF;
 IF action<>'bind' AND (new_verifier IS NULL OR length(new_verifier)<60) THEN RETURN; END IF;
 PERFORM pg_advisory_xact_lock(426021,3);
 IF action='signup' THEN
   IF EXISTS(SELECT 1 FROM journal.accounts WHERE login=item.address OR verified_email=item.address) THEN RETURN; END IF;
   INSERT INTO journal.accounts(login,verified_email,email_verified_at,verifier)
     VALUES(item.address,item.address,now(),new_verifier) RETURNING id INTO who;
   INSERT INTO journal.documents(uid,kind,rev,body) VALUES
     (who,'journal',0,empty_journal),(who,'profile',0,empty_profile),(who,'overview',0,empty_overview);
 ELSIF action='reset' THEN
   UPDATE journal.accounts SET verifier=new_verifier,recovery_digest=NULL
   WHERE id=item.uid AND verified_email=item.address AND mail_epoch=item.mail_epoch
   RETURNING id,verified_email INTO who,previous;
   IF who IS NULL THEN RETURN; END IF;
   DELETE FROM journal.sessions WHERE uid=who;
 ELSIF action='bind' THEN
   SELECT a.id,a.verified_email INTO who,previous
   FROM journal.sessions s JOIN journal.accounts a ON a.id=s.uid
   WHERE s.digest=token AND s.uid=item.uid AND a.mail_epoch=item.mail_epoch
     AND s.expires_at>now() AND s.seen_at>now()-interval '1 hour' FOR UPDATE OF a,s;
   IF who IS NULL OR EXISTS (SELECT 1 FROM journal.accounts WHERE id<>who AND
          (login=item.address OR verified_email=item.address)) THEN RETURN; END IF;
   UPDATE journal.accounts SET verified_email=item.address,email_verified_at=now(),
    login=CASE WHEN position('@' IN login)>0 THEN item.address ELSE login END WHERE id=who;
   DELETE FROM journal.sessions WHERE uid=who AND digest<>token;
 ELSE
   RETURN;
 END IF;
 DELETE FROM journal.email_requests WHERE ticket=ticket_hash;
 RETURN QUERY SELECT who,previous;
END $$;
`
export const mailGrants = `
GRANT EXECUTE ON FUNCTION journal.email_policy(),journal.email_for_session(text),
 journal.issue_email(text,text,text,text,text,text,text),
 journal.complete_email(text,text,text,text,text,jsonb,jsonb,jsonb) TO journal_auth;
`
