import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createHash } from 'node:crypto';

const fingerprint = (code) => createHash('sha256').update(code).digest('hex');
export function validHost(row) {
  return (
    typeof row?.id === 'string' &&
    /^[\w-]{43}$/.test(row.id) &&
    typeof row.hash === 'string' &&
    /^[a-f0-9]{64}$/.test(row.hash)
  );
}

export function openRegistry(file, capacity = 100) {
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA busy_timeout=1500;
    CREATE TABLE IF NOT EXISTS invitations (
      fingerprint TEXT PRIMARY KEY, expires INTEGER NOT NULL, bound TEXT
    ) STRICT;
    CREATE TABLE IF NOT EXISTS computers (
      id TEXT PRIMARY KEY, hash TEXT NOT NULL, created INTEGER NOT NULL, revoked INTEGER
    ) STRICT;
  `);
  function transact(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  return {
    issue(minutes = 15) {
      if (!Number.isInteger(minutes) || minutes < 1 || minutes > 1440)
        throw Error('Invalid lifetime');
      return transact(() => {
        const now = Date.now();
        db.prepare('DELETE FROM invitations WHERE expires<=?').run(now);
        const pending = db
          .prepare('SELECT count(*) AS n FROM invitations WHERE bound IS NULL')
          .get().n;
        if (pending >= capacity) throw Error('Invitation limit');
        const code = 'HH2-' + randomBytes(24).toString('base64url');
        db.prepare('INSERT INTO invitations (fingerprint,expires) VALUES (?,?)').run(
          fingerprint(code),
          now + minutes * 60000,
        );
        return code;
      });
    },
    enroll(row, legacy) {
      if (
        !validHost(row) ||
        typeof row.invite !== 'string' ||
        !/^HH2-[\w-]{32}$/.test(row.invite) ||
        legacy.has(row.id)
      )
        return false;
      return transact(() => {
        const now = Date.now(),
          key = fingerprint(row.invite);
        const ticket = db
          .prepare('SELECT bound FROM invitations WHERE fingerprint=? AND expires>?')
          .get(key, now);
        if (!ticket) return false;
        const existing = db.prepare('SELECT hash,revoked FROM computers WHERE id=?').get(row.id);
        // Allow retry after a lost response only for the original binding.
        if (existing)
          return ticket.bound === row.id && existing.hash === row.hash && existing.revoked === null;
        if (
          ticket.bound ||
          legacy.size +
            db.prepare('SELECT count(*) AS n FROM computers WHERE revoked IS NULL').get().n >=
            capacity
        )
          return false;
        db.prepare('INSERT INTO computers (id,hash,created) VALUES (?,?,?)').run(
          row.id,
          row.hash,
          now,
        );
        db.prepare('UPDATE invitations SET bound=? WHERE fingerprint=?').run(row.id, key);
        return true;
      });
    },
    active() {
      return db.prepare('SELECT id,hash FROM computers WHERE revoked IS NULL').all();
    },
    revoke(id) {
      return (
        db
          .prepare('UPDATE computers SET revoked=? WHERE id=? AND revoked IS NULL')
          .run(Date.now(), id).changes === 1
      );
    },
    close() {
      db.close();
    },
  };
}
