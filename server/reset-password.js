import './env.js';
import readline from 'node:readline';
import { hashPassword } from 'better-auth/crypto';

const MIN_PASSWORD_LENGTH = 8;

function printUsage() {
  console.log('Usage: npm run auth:reset-password [-- --email <user-email>]');
  console.log('');
  console.log('Resets the password for a single StudyFlow account after interactive confirmation.');
}

function parseEmailArg(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      return { help: true, email: '' };
    }
    if (arg.startsWith('--email=')) {
      return { help: false, email: arg.slice('--email='.length).trim() };
    }
    if (arg === '--email' && argv[i + 1]) {
      return { help: false, email: argv[i + 1].trim() };
    }
  }
  return { help: false, email: '' };
}

let nonTtyLineIterator = null;

async function readNonTtyLine(promptLabel) {
  process.stdout.write(promptLabel);
  if (!nonTtyLineIterator) {
    const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
    nonTtyLineIterator = rl[Symbol.asyncIterator]();
  }
  const next = await nonTtyLineIterator.next();
  return next.done ? '' : String(next.value);
}

function promptText(question) {
  if (!process.stdin.isTTY) {
    return readNonTtyLine(question).then((line) => line.trim());
  }
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });
  return new Promise((resolve) => {
    rl.question(question, (answer) => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

function promptHidden(question) {
  if (!process.stdin.isTTY) {
    return readNonTtyLine(question);
  }

  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    let value = '';

    stdout.write(question);
    const wasRaw = Boolean(stdin.isRaw);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(wasRaw);
      stdin.pause();
    };

    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          cleanup();
          stdout.write('\n');
          resolve(value);
          return;
        }
        if (ch === '\u0003') {
          cleanup();
          stdout.write('\n');
          reject(new Error('Password reset cancelled.'));
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (value.length > 0) {
            value = value.slice(0, -1);
            stdout.write('\b \b');
          }
          continue;
        }
        value += ch;
        stdout.write('*');
      }
    };

    stdin.on('data', onData);
  });
}

async function resetAccountPassword(email, newPassword) {
  const { pool } = await import('./db.js');
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const userResult = await client.query(
      'SELECT id FROM "user" WHERE LOWER(email) = LOWER($1) LIMIT 1',
      [email]
    );

    if (userResult.rows.length === 0) {
      await client.query('ROLLBACK');
      console.error('No account found for that email address.');
      process.exitCode = 1;
      return;
    }

    const userId = userResult.rows[0].id;
    const hashedPassword = await hashPassword(newPassword);

    const accountUpdate = await client.query(
      `UPDATE account
       SET password = $1, "updatedAt" = NOW()
       WHERE "userId" = $2 AND "providerId" = 'credential'`,
      [hashedPassword, userId]
    );

    if (accountUpdate.rowCount === 0) {
      await client.query(
        `INSERT INTO account (id, "accountId", "providerId", "userId", password, "createdAt", "updatedAt")
         VALUES (gen_random_uuid()::text, $1, 'credential', $1, $2, NOW(), NOW())`,
        [userId, hashedPassword]
      );
    }

    await client.query('DELETE FROM session WHERE "userId" = $1', [userId]);
    await client.query('COMMIT');

    console.log('Password updated successfully. You can now sign in with your new password.');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
    await pool.end();
  }
}

async function main() {
  const { help, email: initialEmail } = parseEmailArg(process.argv.slice(2));
  if (help) {
    printUsage();
    return;
  }

  const email = initialEmail || await promptText('Account email: ');
  if (!email || !email.includes('@')) {
    console.error('Please enter a valid account email.');
    process.exitCode = 1;
    return;
  }

  const newPassword = await promptHidden(`New password (min ${MIN_PASSWORD_LENGTH} characters): `);
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    console.error(`Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
    process.exitCode = 1;
    return;
  }

  const confirmPassword = await promptHidden('Confirm new password: ');
  if (newPassword !== confirmPassword) {
    console.error('Passwords do not match. No changes were made.');
    process.exitCode = 1;
    return;
  }

  await resetAccountPassword(email, newPassword);
}

main().catch((error) => {
  console.error(error.message || 'Failed to reset password.');
  process.exitCode = 1;
});
