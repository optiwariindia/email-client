import crypto from 'crypto';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import type {
  AccountConnectionTestResult,
  AttachmentMeta,
  EmailAddress,
  FolderKey,
  MailAccountStored,
  MailMessage,
} from '../shared/types.ts';
import { decryptSecret } from './crypto.ts';
import { sanitizeFilename, validateMailHost } from './validation.ts';

function normalizeParsedAddresses(
  addrObj:
    | { value?: Array<{ name?: string; address?: string }> }
    | Array<{ value?: Array<{ name?: string; address?: string }> }>
    | undefined
): EmailAddress[] {
  if (!addrObj) return [];
  const groups = Array.isArray(addrObj) ? addrObj : [addrObj];
  const out: EmailAddress[] = [];
  for (const g of groups) {
    if (!g?.value) continue;
    for (const entry of g.value) {
      if (entry.address) {
        out.push(
          entry.name ? { name: entry.name, address: entry.address } : { address: entry.address }
        );
      }
    }
  }
  return out;
}

function buildSnippet(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 180);
}

function mapImapPathToFolder(path: string, specialUse?: string): FolderKey {
  if (specialUse === '\\Sent') return 'sent';
  if (specialUse === '\\Drafts') return 'drafts';
  if (specialUse === '\\Trash') return 'trash';
  if (specialUse === '\\Archive' || specialUse === '\\All') return 'archive';

  const lower = path.toLowerCase();
  if (lower === 'inbox') return 'inbox';
  if (lower.includes('sent')) return 'sent';
  if (lower.includes('draft')) return 'drafts';
  if (lower.includes('trash') || lower.includes('deleted') || lower.includes('bin')) return 'trash';
  if (lower.includes('archive')) return 'archive';
  return 'inbox';
}

function formatProtocolError(err: unknown, protocol: 'IMAP' | 'SMTP'): string {
  const raw = err instanceof Error ? err.message : `${protocol} operation failed`;
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';

  if (
    /self-signed|DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|ERR_TLS_CERT_ALTNAME_INVALID/i.test(
      `${code} ${raw}`
    )
  ) {
    return `${protocol} TLS certificate was not trusted (${raw}). If you trust this mail server, enable "Allow self-signed / custom TLS certificate" in Accounts & Settings.`;
  }

  if (/wrong version number/i.test(raw)) {
    const portHint =
      protocol === 'IMAP'
        ? 'Try unchecking "Use implicit TLS" (for STARTTLS) or switching between port 993 (implicit TLS) and port 143 (STARTTLS).'
        : 'Try toggling "Use implicit TLS" — use port 465 with implicit TLS or port 587 with STARTTLS.';
    return `${protocol} TLS handshake mismatch (${raw}). The server responded in plaintext (or a different protocol) when implicit TLS was expected. ${portHint}`;
  }

  if (/EAUTH|535|Authentication failed|Invalid login/i.test(`${code} ${raw}`)) {
    return `${protocol} authentication failed (${raw}). Verify your username, password/app password, and that ${protocol} auth is enabled on your mail server.`;
  }

  return raw;
}

export async function testAccountConnections(config: {
  imapHost: string;
  imapPort: number;
  imapSecure: boolean;
  imapUser: string;
  imapPassword: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPassword: string;
  allowSelfSignedTls?: boolean;
}): Promise<AccountConnectionTestResult> {
  const result: AccountConnectionTestResult = {
    imap: { ok: false, message: 'Not configured' },
    smtp: { ok: false, message: 'Not configured' },
  };

  const rejectUnauthorized = !config.allowSelfSignedTls;

  // Test IMAP
  if (config.imapHost) {
    const check = await validateMailHost(config.imapHost, config.imapPort);
    if (!check.ok) {
      result.imap = { ok: false, message: check.error || 'Blocked IMAP host' };
    } else {
      const start = Date.now();
      const client = new ImapFlow({
        host: config.imapHost,
        port: config.imapPort,
        secure: Boolean(config.imapSecure),
        tls: {
          servername: config.imapHost,
          rejectUnauthorized,
        },
        auth: {
          user: config.imapUser,
          pass: config.imapPassword,
        },
        logger: false,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
      });

      try {
        await client.connect();
        const boxes = await client.list();
        await client.logout();
        result.imap = {
          ok: true,
          message: `Connected (${boxes.length} mailboxes discovered)`,
          latencyMs: Date.now() - start,
          mailboxCount: boxes.length,
        };
      } catch (err) {
        result.imap = { ok: false, message: formatProtocolError(err, 'IMAP') };
        try {
          client.close();
        } catch {
          // ignore
        }
      }
    }
  }

  // Test SMTP
  if (config.smtpHost) {
    const check = await validateMailHost(config.smtpHost, config.smtpPort);
    if (!check.ok) {
      result.smtp = { ok: false, message: check.error || 'Blocked SMTP host' };
    } else {
      const start = Date.now();
      const transporter = nodemailer.createTransport({
        host: config.smtpHost,
        port: config.smtpPort,
        secure: Boolean(config.smtpSecure),
        tls: {
          servername: config.smtpHost,
          rejectUnauthorized,
        },
        auth:
          config.smtpUser || config.smtpPassword
            ? {
                user: config.smtpUser,
                pass: config.smtpPassword,
              }
            : undefined,
        connectionTimeout: 10000,
        greetingTimeout: 10000,
        socketTimeout: 12000,
      });

      try {
        await transporter.verify();
        result.smtp = {
          ok: true,
          message: 'SMTP transport verified and ready to send',
          latencyMs: Date.now() - start,
        };
      } catch (err) {
        result.smtp = { ok: false, message: formatProtocolError(err, 'SMTP') };
      } finally {
        transporter.close();
      }
    }
  }

  return result;
}

export async function syncImapMailbox(
  account: MailAccountStored,
  existingRemoteKeys: Set<string>,
  maxPerFolder = 35
): Promise<MailMessage[]> {
  if (account.mode !== 'imap_smtp' || !account.imapHost) {
    return [];
  }

  const hostCheck = await validateMailHost(account.imapHost, account.imapPort);
  if (!hostCheck.ok) {
    throw new Error(hostCheck.error || 'IMAP host rejected');
  }

  const imapPassword = decryptSecret(account.imapPasswordEnc || account.smtpPasswordEnc);
  const client = new ImapFlow({
    host: account.imapHost,
    port: account.imapPort,
    secure: Boolean(account.imapSecure),
    tls: {
      servername: account.imapHost,
      rejectUnauthorized: !account.allowSelfSignedTls,
    },
    auth: {
      user: account.imapUser || account.email,
      pass: imapPassword,
    },
    logger: false,
    connectionTimeout: 10000,
    greetingTimeout: 10000,
  });

  const fetchedMessages: MailMessage[] = [];

  try {
    await client.connect();
    const mailboxes = await client.list();

    // Prioritize INBOX + standard special-use folders
    const targetBoxes: Array<{ path: string; folder: FolderKey }> = [];
    const seenFolders = new Set<FolderKey>();

    for (const box of mailboxes) {
      const mapped = mapImapPathToFolder(box.path, box.specialUse);
      if (box.path.toUpperCase() === 'INBOX' && !seenFolders.has('inbox')) {
        seenFolders.add('inbox');
        targetBoxes.push({ path: box.path, folder: 'inbox' });
      } else if (
        (box.specialUse === '\\Sent' ||
          box.specialUse === '\\Drafts' ||
          box.specialUse === '\\Trash' ||
          box.specialUse === '\\Archive') &&
        !seenFolders.has(mapped)
      ) {
        seenFolders.add(mapped);
        targetBoxes.push({ path: box.path, folder: mapped });
      }
    }

    if (targetBoxes.length === 0) {
      targetBoxes.push({ path: 'INBOX', folder: 'inbox' });
    }

    for (const target of targetBoxes) {
      let lock;
      try {
        lock = await client.getMailboxLock(target.path);
        const total = client.mailbox ? client.mailbox.exists : 0;
        if (!total || total === 0) continue;

        const startSeq = Math.max(1, total - maxPerFolder + 1);
        const range = `${startSeq}:${total}`;

        for await (const msg of client.fetch(range, {
          uid: true,
          flags: true,
          envelope: true,
          source: true,
          internalDate: true,
        })) {
          const remoteKey = `${target.path}:${msg.uid}`;
          if (existingRemoteKeys.has(remoteKey)) continue;

          const parsed = msg.source ? await simpleParser(msg.source) : null;
          const fromList = normalizeParsedAddresses(parsed?.from);
          const toList = normalizeParsedAddresses(parsed?.to);
          const ccList = normalizeParsedAddresses(parsed?.cc);

          const textBody = parsed?.text || '';
          const htmlBody = typeof parsed?.html === 'string' ? parsed.html : undefined;
          const subject = parsed?.subject || msg.envelope?.subject || '(No subject)';
          const messageIdHeader = parsed?.messageId || msg.envelope?.messageId || undefined;
          const inReplyTo = parsed?.inReplyTo || undefined;
          const references = Array.isArray(parsed?.references)
            ? parsed.references
            : parsed?.references
            ? [parsed.references]
            : [];

          const threadSeed =
            references[0] ||
            inReplyTo ||
            messageIdHeader ||
            subject.replace(/^(re|fwd|fw):\s*/i, '').toLowerCase();
          const threadId = crypto
            .createHash('sha1')
            .update(`${account.id}:${threadSeed}`)
            .digest('hex')
            .slice(0, 16);

          const attachments: AttachmentMeta[] = (parsed?.attachments || [])
            .slice(0, 10)
            .map((att) => ({
              id: crypto.randomUUID(),
              filename: sanitizeFilename(att.filename || 'attachment'),
              contentType: att.contentType || 'application/octet-stream',
              size: att.size || att.content?.length || 0,
              contentBase64:
                att.content && att.content.length <= 1_500_000
                  ? att.content.toString('base64')
                  : undefined,
            }));

          const flags = msg.flags || new Set<string>();
          const dateVal =
            parsed?.date ||
            (msg.internalDate instanceof Date ? msg.internalDate : new Date());

          fetchedMessages.push({
            id: crypto.randomUUID(),
            accountId: account.id,
            remoteUid: msg.uid,
            remoteFolder: target.path,
            messageIdHeader,
            inReplyTo,
            references,
            threadId,
            folder: target.folder,
            from: fromList[0] || { address: 'unknown@sender.local' },
            to: toList,
            cc: ccList,
            subject,
            snippet: buildSnippet(
              textBody || (htmlBody ? htmlBody.replace(/<[^>]+>/g, ' ') : '')
            ),
            textBody,
            htmlBody,
            date: dateVal.toISOString(),
            isRead: flags.has('\\Seen'),
            isStarred: flags.has('\\Flagged'),
            attachments,
            syncStatus: 'synced',
            updatedAt: new Date().toISOString(),
          });
        }
      } finally {
        lock?.release();
      }
    }
  } catch (err) {
    throw new Error(formatProtocolError(err, 'IMAP'));
  } finally {
    try {
      await client.logout();
    } catch {
      client.close();
    }
  }

  return fetchedMessages;
}

export async function pushImapFlagUpdate(
  account: MailAccountStored,
  message: MailMessage,
  update: { isRead?: boolean; isStarred?: boolean; deleteRemote?: boolean }
): Promise<void> {
  if (
    account.mode !== 'imap_smtp' ||
    !account.imapHost ||
    !message.remoteUid ||
    !message.remoteFolder
  ) {
    return;
  }

  const hostCheck = await validateMailHost(account.imapHost, account.imapPort);
  if (!hostCheck.ok) return;

  let imapPassword = '';
  try {
    imapPassword = decryptSecret(account.imapPasswordEnc || account.smtpPasswordEnc);
  } catch {
    return;
  }

  const client = new ImapFlow({
    host: account.imapHost,
    port: account.imapPort,
    secure: Boolean(account.imapSecure),
    tls: {
      servername: account.imapHost,
      rejectUnauthorized: !account.allowSelfSignedTls,
    },
    auth: {
      user: account.imapUser || account.email,
      pass: imapPassword,
    },
    logger: false,
    connectionTimeout: 8000,
  });

  try {
    await client.connect();
    const lock = await client.getMailboxLock(message.remoteFolder);
    try {
      const uidRange = String(message.remoteUid);
      if (typeof update.isRead === 'boolean') {
        if (update.isRead) {
          await client.messageFlagsAdd(uidRange, ['\\Seen'], { uid: true });
        } else {
          await client.messageFlagsRemove(uidRange, ['\\Seen'], { uid: true });
        }
      }
      if (typeof update.isStarred === 'boolean') {
        if (update.isStarred) {
          await client.messageFlagsAdd(uidRange, ['\\Flagged'], { uid: true });
        } else {
          await client.messageFlagsRemove(uidRange, ['\\Flagged'], { uid: true });
        }
      }
      if (update.deleteRemote) {
        await client.messageDelete(uidRange, { uid: true });
      }
    } finally {
      lock.release();
    }
  } catch {
    // Non-fatal: local state stays updated and can reconcile on next sync
  } finally {
    try {
      await client.logout();
    } catch {
      client.close();
    }
  }
}

export async function sendViaSmtp(
  account: MailAccountStored,
  draft: {
    to: EmailAddress[];
    cc?: EmailAddress[];
    bcc?: EmailAddress[];
    subject: string;
    textBody: string;
    htmlBody?: string;
    inReplyTo?: string;
    references?: string[];
    attachments?: AttachmentMeta[];
  }
): Promise<{ messageId: string }> {
  if (account.mode !== 'imap_smtp' || !account.smtpHost) {
    // Local sandbox mailbox delivery
    return {
      messageId: `<${crypto.randomUUID()}@patralaya.local>`,
    };
  }

  const hostCheck = await validateMailHost(account.smtpHost, account.smtpPort);
  if (!hostCheck.ok) {
    throw new Error(hostCheck.error || 'SMTP host rejected');
  }

  const smtpPassword = decryptSecret(account.smtpPasswordEnc || account.imapPasswordEnc);
  const smtpUser = account.smtpUser || account.imapUser || account.email;

  const transporter = nodemailer.createTransport({
    host: account.smtpHost,
    port: account.smtpPort,
    secure: Boolean(account.smtpSecure),
    tls: {
      servername: account.smtpHost,
      rejectUnauthorized: !account.allowSelfSignedTls,
    },
    auth:
      smtpUser || smtpPassword
        ? {
            user: smtpUser,
            pass: smtpPassword,
          }
        : undefined,
    connectionTimeout: 12000,
    greetingTimeout: 12000,
    socketTimeout: 18000,
  });

  try {
    const info = await transporter.sendMail({
      from: account.displayName
        ? `"${account.displayName.replace(/"/g, '')}" <${account.email}>`
        : account.email,
      to: draft.to.map((a) => (a.name ? `"${a.name}" <${a.address}>` : a.address)),
      cc: draft.cc?.map((a) => (a.name ? `"${a.name}" <${a.address}>` : a.address)),
      bcc: draft.bcc?.map((a) => (a.name ? `"${a.name}" <${a.address}>` : a.address)),
      subject: draft.subject,
      text: draft.textBody,
      html: draft.htmlBody || undefined,
      inReplyTo: draft.inReplyTo,
      references: draft.references,
      attachments: (draft.attachments || [])
        .filter((a) => a.contentBase64)
        .map((a) => ({
          filename: sanitizeFilename(a.filename),
          content: Buffer.from(a.contentBase64!, 'base64'),
          contentType: a.contentType,
        })),
    });

    return {
      messageId: info.messageId || `<${crypto.randomUUID()}@patralaya.local>`,
    };
  } catch (err) {
    throw new Error(formatProtocolError(err, 'SMTP'));
  } finally {
    transporter.close();
  }
}
